# Deploy: Alexa Skill con Claude Haiku en Fly.io

## Estructura

```
alexaskill/
├── package.json
├── Dockerfile
├── fly.toml
├── deploy.sh                  ← Script que hace todo
├── .dockerignore
├── src/
│   └── index.js
└── skill-package/
    ├── skill.json             ← Manifest de la skill
    └── interactionModels/
        └── custom/
            └── es-MX.json     ← Interaction model
```

## Setup único (ya hecho)

```bash
npm install -g ask-cli
ask configure           # login con Amazon Developer (abre browser)
```

## Deploy completo (un solo comando)

```bash
export ANTHROPIC_API_KEY=sk-ant-tu-key
./deploy.sh
```

El script hace todo automáticamente:
1. Crea app en Fly.io (si no existe)
2. Configura ANTHROPIC_API_KEY como secret
3. Deploya el container
4. Crea la Alexa Skill (si no existe) o la actualiza
5. Sube el interaction model
6. Habilita testing en Development

## Re-deploy (después de cambios)

```bash
./deploy.sh
```

El script detecta si la skill ya existe (guarda el ID en `.skill-id`) y la actualiza.

## Probar

- Alexa Developer Console: https://developer.amazon.com/alexa/console/ask
- Por voz: "Alexa, abrí asistente inteligente"
- En el test simulator: "abrí asistente inteligente"
