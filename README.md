# Alexa Claude Assistant

A personal Alexa Custom Skill that uses Claude AI (Anthropic) to answer voice questions in Argentine Spanish. Deployed on Fly.io with persistent conversation memory and web search capabilities.

## Features

- **Claude AI responses** via Anthropic API (Claude Haiku 4.5)
- **Web search** — Claude automatically searches the internet when needed for current information
- **Conversation memory** — remembers context within a session and across sessions
- **Email responses** — send the last answer to your email via voice command
- **Multi-turn conversations** — ask follow-up questions naturally
- **Argentine Spanish** — responses tuned for natural Argentine Spanish speech

## Architecture

- **Runtime**: Node.js 20 + Express
- **Alexa SDK**: ask-sdk-core + ask-sdk-express-adapter
- **AI**: Anthropic Claude Haiku 4.5 with web search tool
- **Hosting**: Fly.io (HTTPS endpoint, not AWS Lambda)
- **Persistence**: JSON file on Fly.io volume
- **Email**: Nodemailer + Gmail SMTP

## Setup

### Prerequisites

- [Fly.io CLI](https://fly.io/docs/hands-on/install-flyctl/)
- [ASK CLI](https://developer.amazon.com/en-US/docs/alexa/smapi/quick-start-alexa-skills-kit-command-line-interface.html) (`npm install -g ask-cli`)
- Anthropic API key
- Gmail App Password (optional, for email feature)

### Environment

Create a `.env` file:

```
ANTHROPIC_API_KEY=your-api-key-here
GMAIL_APP_PASSWORD=your-gmail-app-password
```

### Deploy

```bash
./deploy.sh
```

This single command:
1. Deploys the container to Fly.io
2. Sets secrets from `.env`
3. Updates the Alexa skill manifest and interaction model
4. Enables testing

## Usage

Open the skill:
> "Alexa, abrí asistente inteligente"

Ask questions using a carrier word:
> "bueno qué es la fotosíntesis"
> "contame sobre la revolución de mayo"
> "cómo está el clima hoy"
> "dónde queda Machu Picchu"

Send the last response by email:
> "mandame eso por mail"

## License

MIT
