#!/bin/bash
set -e

APP_NAME="alexa-claude-skill"
FLY_REGION="dfw"
SKILL_PACKAGE_DIR="skill-package"
SKILL_ID_FILE=".skill-id"

if [ -f .env ]; then
  export $(grep -v '^#' .env | xargs)
fi

echo ""
echo "=========================================="
echo "  Deploy Alexa Claude Skill"
echo "  Fly.io + ASK CLI"
echo "=========================================="
echo ""

# --- Verificaciones ---

if ! command -v flyctl &> /dev/null; then
  echo "ERROR: flyctl no instalado. Corré: brew install flyctl"
  exit 1
fi

if ! command -v ask &> /dev/null; then
  echo "ERROR: ask-cli no instalado. Corré: npm install -g ask-cli"
  exit 1
fi

if ! flyctl auth whoami &> /dev/null 2>&1; then
  echo "ERROR: No logueado en Fly.io. Corré: flyctl auth login"
  exit 1
fi

if ! ask configure list 2>/dev/null | grep -q "default"; then
  echo "ERROR: ASK CLI no configurado. Corré: ask configure"
  exit 1
fi

if [ -z "$ANTHROPIC_API_KEY" ]; then
  echo "ERROR: Falta ANTHROPIC_API_KEY"
  echo "  export ANTHROPIC_API_KEY=sk-ant-..."
  exit 1
fi

echo "[OK] Todas las dependencias verificadas"
echo ""

# --- PASO 1: Deploy a Fly.io ---

echo ">>> PASO 1: Deploy a Fly.io"

if ! flyctl apps list 2>/dev/null | grep -q "$APP_NAME"; then
  echo "    Creando app $APP_NAME..."
  flyctl apps create "$APP_NAME" --machines
else
  echo "    App $APP_NAME ya existe"
fi

echo "    Configurando ANTHROPIC_API_KEY..."
flyctl secrets set ANTHROPIC_API_KEY="$ANTHROPIC_API_KEY" -a "$APP_NAME" --stage

echo "    Deploying container..."
flyctl deploy -a "$APP_NAME"

FLY_URL="https://${APP_NAME}.fly.dev"
echo "    Fly.io listo: $FLY_URL"
echo ""

# --- PASO 2: Crear o actualizar Alexa Skill ---

echo ">>> PASO 2: Configurando Alexa Skill"

# Actualizar endpoint en skill.json con la URL real
sed -i.bak "s|\"uri\": \".*\"|\"uri\": \"${FLY_URL}\"|" "$SKILL_PACKAGE_DIR/skill.json"
rm -f "$SKILL_PACKAGE_DIR/skill.json.bak"

if [ -f "$SKILL_ID_FILE" ]; then
  SKILL_ID=$(cat "$SKILL_ID_FILE")
  echo "    Actualizando skill existente: $SKILL_ID"

  ask smapi update-skill-manifest \
    --skill-id "$SKILL_ID" \
    --manifest "file:$SKILL_PACKAGE_DIR/skill.json" \
    --stage development

  echo "    Esperando a que el skill se actualice..."
  sleep 5

  ask smapi set-interaction-model \
    --skill-id "$SKILL_ID" \
    --locale "es-MX" \
    --interaction-model "file:$SKILL_PACKAGE_DIR/interactionModels/custom/es-MX.json" \
    --stage development

else
  echo "    Creando skill nueva..."

  CREATE_OUTPUT=$(ask smapi create-skill-for-vendor \
    --manifest "file:$SKILL_PACKAGE_DIR/skill.json" 2>&1)

  SKILL_ID=$(echo "$CREATE_OUTPUT" | grep -o '"skillId"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | grep -o 'amzn1[^"]*')

  if [ -z "$SKILL_ID" ]; then
    echo "ERROR: No se pudo obtener el Skill ID"
    echo "$CREATE_OUTPUT"
    exit 1
  fi

  echo "$SKILL_ID" > "$SKILL_ID_FILE"
  echo "    Skill creada: $SKILL_ID"
  echo "    (guardado en $SKILL_ID_FILE)"

  echo "    Esperando a que la skill se cree..."
  sleep 10

  echo "    Subiendo interaction model..."
  ask smapi set-interaction-model \
    --skill-id "$SKILL_ID" \
    --locale "es-MX" \
    --interaction-model "file:$SKILL_PACKAGE_DIR/interactionModels/custom/es-MX.json" \
    --stage development
fi

echo "    Esperando build del interaction model..."
for i in {1..12}; do
  STATUS=$(ask smapi get-skill-status --skill-id "$SKILL_ID" 2>/dev/null | grep -o '"status"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | grep -o '[A-Z_]*$' || echo "UNKNOWN")
  if [ "$STATUS" = "SUCCEEDED" ] || [ "$STATUS" = "SUCCESSFUL" ]; then
    echo "    Build completado"
    break
  fi
  if [ "$STATUS" = "FAILED" ]; then
    echo "ERROR: Build del modelo falló"
    ask smapi get-skill-status --skill-id "$SKILL_ID"
    exit 1
  fi
  echo "    Status: $STATUS - esperando... ($i/12)"
  sleep 10
done

# --- PASO 3: Habilitar testing ---

echo ""
echo ">>> PASO 3: Habilitando testing"

ask smapi set-skill-enablement \
  --skill-id "$SKILL_ID" \
  --stage development 2>/dev/null || true

echo ""
echo "=========================================="
echo "  DEPLOY COMPLETO"
echo "=========================================="
echo ""
echo "  Fly.io:    $FLY_URL"
echo "  Skill ID:  $SKILL_ID"
echo ""
echo "  Probá en https://developer.amazon.com/alexa/console/ask"
echo "  o en tu Alexa: \"Alexa, abrí asistente inteligente\""
echo ""
