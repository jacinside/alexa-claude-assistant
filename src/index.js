const fs = require("fs");
const path = require("path");
const express = require("express");
const Alexa = require("ask-sdk-core");
const { ExpressAdapter } = require("ask-sdk-express-adapter");
const Anthropic = require("@anthropic-ai/sdk").default;
const nodemailer = require("nodemailer");

const anthropic = new Anthropic();

const EMAIL_TO = "jacinside@gmail.com";
const mailer = process.env.GMAIL_APP_PASSWORD
  ? nodemailer.createTransport({
      service: "gmail",
      auth: { user: EMAIL_TO, pass: process.env.GMAIL_APP_PASSWORD },
    })
  : null;

const MEMORY_DIR = "/data";
const MEMORY_FILE = path.join(MEMORY_DIR, "memory.json");
const MAX_ALEXA_CHARS = 6000;
const MAX_HISTORY_TURNS = 5;
const MAX_PREV_MESSAGES = 10;
const CLAUDE_TIMEOUT_MS = 7500;

function loadMemory() {
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      return JSON.parse(fs.readFileSync(MEMORY_FILE, "utf8"));
    }
  } catch (e) {
    console.error("[MEMORY] load error:", e.message);
  }
  return { lastConversation: [] };
}

function saveMemory(history) {
  try {
    const data = { lastConversation: history.slice(-MAX_PREV_MESSAGES) };
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(data), "utf8");
  } catch (e) {
    console.error("[MEMORY] save error:", e.message);
  }
}

function buildSystemPrompt() {
  let prompt =
    "Respondé siempre en español argentino, de forma breve, clara y natural " +
    "para ser leído en voz alta por Alexa. Usá máximo 2 o 3 frases salvo que " +
    "el usuario pida más detalle.";

  const mem = loadMemory();
  if (mem.lastConversation.length > 0) {
    const summary = mem.lastConversation
      .map((m) => (m.role === "user" ? `Javier: ${m.content}` : `Vos: ${m.content}`))
      .join("\n");
    prompt +=
      "\n\nEsta es la conversación anterior con Javier (por si retoma el tema):\n" +
      summary;
  }

  return prompt;
}

function truncateForAlexa(text) {
  if (text.length <= MAX_ALEXA_CHARS) return text;
  const truncated = text.substring(0, MAX_ALEXA_CHARS);
  const lastPeriod = truncated.lastIndexOf(".");
  if (lastPeriod > MAX_ALEXA_CHARS * 0.5) {
    return truncated.substring(0, lastPeriod + 1);
  }
  return truncated + "...";
}

function getAttrs(handlerInput) {
  return handlerInput.attributesManager.getSessionAttributes() || {};
}

function setAttrs(handlerInput, attrs) {
  handlerInput.attributesManager.setSessionAttributes(attrs);
}

function getHistory(handlerInput) {
  return getAttrs(handlerInput).history || [];
}

function updateHistory(handlerInput, history) {
  const attrs = getAttrs(handlerInput);
  attrs.history = history.slice(-MAX_HISTORY_TURNS * 2);
  setAttrs(handlerInput, attrs);
  saveMemory(history);
}

async function askClaude(question, history) {
  const messages = [...history, { role: "user", content: question }];
  const response = await anthropic.messages.create(
    {
      model: "claude-haiku-4-5-20251001",
      max_tokens: 300,
      system: buildSystemPrompt(),
      messages,
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 1 }],
    },
    { timeout: CLAUDE_TIMEOUT_MS }
  );
  const textBlock = response.content.find((block) => block.type === "text");
  return textBlock ? textBlock.text : "No pude encontrar una respuesta.";
}

const LaunchRequestHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "LaunchRequest"
    );
  },
  handle(handlerInput) {
    const mem = loadMemory();
    let speech =
      "Hola Javier, soy tu asistente inteligente. Preguntame lo que quieras. " +
      "Empezá diciendo: bueno, antes de tu pregunta.";
    if (mem.lastConversation.length > 0) {
      const lastQ = mem.lastConversation.filter((m) => m.role === "user").pop();
      if (lastQ) {
        speech =
          "Hola Javier. La última vez hablamos sobre " +
          lastQ.content +
          ". ¿Querés seguir con eso o preguntarme algo nuevo? " +
          "Acordate de empezar con: bueno, antes de tu pregunta.";
      }
    }
    return handlerInput.responseBuilder
      .speak(speech)
      .reprompt("¿En qué te puedo ayudar?")
      .withShouldEndSession(false)
      .getResponse();
  },
};

const AskClaudeIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "AskClaudeIntent"
    );
  },
  async handle(handlerInput) {
    const question =
      handlerInput.requestEnvelope.request.intent.slots.question.value;

    if (!question) {
      return handlerInput.responseBuilder
        .speak("No entendí tu pregunta. ¿Podés repetirla?")
        .reprompt("¿Qué querés preguntarme?")
        .withShouldEndSession(false)
        .getResponse();
    }

    try {
      const start = Date.now();
      const history = getHistory(handlerInput);
      const answer = await askClaude(question, history);
      console.log(`[CLAUDE] ${Date.now() - start}ms`);
      const truncated = truncateForAlexa(answer);
      history.push({ role: "user", content: question });
      history.push({ role: "assistant", content: answer });
      updateHistory(handlerInput, history);
      return handlerInput.responseBuilder
        .speak(truncated + ". ¿Algo más?")
        .reprompt("¿Tenés otra pregunta?")
        .withShouldEndSession(false)
        .getResponse();
    } catch (error) {
      console.error("[ERROR]", error.message);
      return handlerInput.responseBuilder
        .speak("Disculpá, tuve un problema. ¿Podés intentar de nuevo?")
        .reprompt("¿Querés preguntarme algo?")
        .withShouldEndSession(false)
        .getResponse();
    }
  },
};

const SendEmailIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "SendEmailIntent"
    );
  },
  async handle(handlerInput) {
    if (!mailer) {
      return handlerInput.responseBuilder
        .speak("El envío de mail no está configurado todavía.")
        .reprompt("¿Querés preguntarme algo?")
        .withShouldEndSession(false)
        .getResponse();
    }

    const history = getHistory(handlerInput);
    const lastAssistant = [...history]
      .reverse()
      .find((m) => m.role === "assistant");
    const lastUser = [...history].reverse().find((m) => m.role === "user");

    if (!lastAssistant) {
      return handlerInput.responseBuilder
        .speak("No tengo ninguna respuesta para mandarte. Preguntame algo primero.")
        .reprompt("¿Qué querés preguntarme?")
        .withShouldEndSession(false)
        .getResponse();
    }

    try {
      const subject = lastUser
        ? `Asistente Inteligente: ${lastUser.content}`
        : "Respuesta del Asistente Inteligente";
      await mailer.sendMail({
        from: `Asistente Inteligente <${EMAIL_TO}>`,
        to: EMAIL_TO,
        subject,
        text: lastAssistant.content,
        html: `<p><strong>Tu pregunta:</strong> ${lastUser?.content || ""}</p><hr><p>${lastAssistant.content}</p>`,
      });
      console.log("[EMAIL] sent");
      return handlerInput.responseBuilder
        .speak("Listo, te mandé la respuesta por mail. ¿Algo más?")
        .reprompt("¿Tenés otra pregunta?")
        .withShouldEndSession(false)
        .getResponse();
    } catch (error) {
      console.error("[EMAIL] error:", error.message);
      return handlerInput.responseBuilder
        .speak("No pude mandar el mail. ¿Querés intentar de nuevo?")
        .reprompt("¿Querés preguntarme algo?")
        .withShouldEndSession(false)
        .getResponse();
    }
  },
};

const HelpIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === "AMAZON.HelpIntent"
    );
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak(
        'Podés hacerme cualquier pregunta. Empezá diciendo: bueno, seguido de tu pregunta. Por ejemplo: bueno qué es la fotosíntesis.'
      )
      .reprompt("¿Qué querés preguntarme?")
      .withShouldEndSession(false)
      .getResponse();
  },
};

const CancelAndStopIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      (Alexa.getIntentName(handlerInput.requestEnvelope) ===
        "AMAZON.CancelIntent" ||
        Alexa.getIntentName(handlerInput.requestEnvelope) ===
          "AMAZON.StopIntent")
    );
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("¡Chau Javier! Cuando quieras, acá estoy.")
      .withShouldEndSession(true)
      .getResponse();
  },
};

const FallbackIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === "IntentRequest" &&
      Alexa.getIntentName(handlerInput.requestEnvelope) ===
        "AMAZON.FallbackIntent"
    );
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak("No te entendí. Empezá con la palabra: bueno, antes de tu pregunta.")
      .reprompt("¿Qué querés preguntarme?")
      .withShouldEndSession(false)
      .getResponse();
  },
};

const SessionEndedRequestHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) ===
      "SessionEndedRequest"
    );
  },
  handle(handlerInput) {
    const r = handlerInput.requestEnvelope.request;
    console.log(
      `[SESSION_END] reason=${r.reason} error=${JSON.stringify(r.error || null)}`
    );
    return handlerInput.responseBuilder.getResponse();
  },
};

const ErrorHandler = {
  canHandle() {
    return true;
  },
  handle(handlerInput, error) {
    console.error("[UNHANDLED]", error.message);
    return handlerInput.responseBuilder
      .speak("Ups, algo salió mal. ¿Podés intentar de nuevo?")
      .reprompt("¿Querés intentar con otra pregunta?")
      .withShouldEndSession(false)
      .getResponse();
  },
};

const LogRequestInterceptor = {
  process(handlerInput) {
    const r = handlerInput.requestEnvelope.request;
    const intent = r.intent?.name || r.type;
    const q = r.intent?.slots?.question?.value || "";
    console.log(`[REQ] ${r.type} ${intent} q="${q}"`);
  },
};

const LogResponseInterceptor = {
  process(handlerInput, response) {
    if (response) {
      console.log(
        `[RES] shouldEnd=${response.shouldEndSession} hasReprompt=${!!response.reprompt}`
      );
    }
  },
};

const skill = Alexa.SkillBuilders.custom()
  .addRequestInterceptors(LogRequestInterceptor)
  .addResponseInterceptors(LogResponseInterceptor)
  .addRequestHandlers(
    LaunchRequestHandler,
    AskClaudeIntentHandler,
    SendEmailIntentHandler,
    HelpIntentHandler,
    CancelAndStopIntentHandler,
    FallbackIntentHandler,
    SessionEndedRequestHandler
  )
  .addErrorHandlers(ErrorHandler)
  .create();

const adapter = new ExpressAdapter(skill, false, false);

const app = express();

app.post("/", adapter.getRequestHandlers());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Alexa skill server running on port ${port}`);
});
