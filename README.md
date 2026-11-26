# DeFi bot example

A small ETH price watcher that asks Gemini whether to swap or hold after a price move. When enabled, it submits a fixed-value Sepolia transaction through 1Claw; server-side 1Claw guardrails still apply. Transactions are disabled by default.

## Project layout

- `src/` contains the bot and standalone price watcher.
- `scripts/` contains vault checks and the test transaction command.
- 1Claw reference documentation lives at https://docs.1claw.co.
- `.env.example` and `package.json` remain at the project root.

## Requirements

- Node.js 20.6 or newer (for `--env-file`)
- npm
- A 1Claw API key and agent configured for Sepolia
- A Gemini API key stored at `api-keys/gemini` in the configured 1Claw vault

## Setup

```sh
npm install
cp .env.example .env
```

Fill in `ONECLAW_API_KEY`, `ONECLAW_AGENT_ID`, and `ALLOWED_TO` in `.env`. Keep `.env` private; it is ignored by Git. Use `.env.example` as the shareable configuration template.

## Run

```sh
npm start
```

The bot starts in dry-run mode. Set `ENABLE_TX=true` in `.env` only when you want it to submit transactions on Sepolia. `TX_VALUE` defaults to `0.001`; `ALLOWED_TO` fixes the recipient. Review these values and your 1Claw policy before enabling submissions.

Other commands:

```sh
npm run watch:price
npm run check:vault
npm run check:secret
npm run send:test -- allowed
```

The `send:test` command can submit transactions. Its scenarios include `allowed`, `bad-recipient`, and `too-big`; use it only with a testnet agent and review the scenario before running it.

## Configuration

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `ONECLAW_API_KEY` | Yes | — | Authenticates with 1Claw |
| `ONECLAW_AGENT_ID` | Yes | — | Agent used for transaction submission |
| `ALLOWED_TO` | Yes | — | Fixed transaction recipient |
| `ONECLAW_BASE_URL` | No | `https://api.1claw.co` | 1Claw API endpoint |
| `TRIGGER_PERCENT` | No | `1` | ETH price move that triggers an AI decision |
| `KEY_CACHE_HOURS` | No | `6` | In-memory cache duration for the Gemini key |
| `MIN_MINUTES_BETWEEN_AI_CALLS` | No | `5` | Minimum delay between Gemini calls |
| `MAX_AI_CALLS_PER_DAY` | No | `15` | Daily Gemini call limit |
| `TX_VALUE` | No | `0.001` | Fixed Sepolia transfer amount |
| `ENABLE_TX` | No | `false` | Enables transaction submission when exactly `true` |
