// send-test.mjs
// Submits test transactions through the 1Claw Intents API.
// Usage: node --env-file=.env send-test.mjs <allowed | bad-recipient | too-big>

import { createClient } from "@1claw/sdk";

const client = createClient({
  baseUrl: process.env.ONECLAW_BASE_URL ?? "https://api.1claw.co",
  apiKey: process.env.ONECLAW_API_KEY,
});

const agentId = process.env.ONECLAW_AGENT_ID;
const ALLOWED_TO = process.env.ALLOWED_TO;
const NOT_ALLOWED_TO = "0x000000000000000000000000000000000000dEaD";

const scenarios = {
  allowed: { to: ALLOWED_TO, value: "0.001", chain: "sepolia" },
  "bad-recipient": { to: NOT_ALLOWED_TO, value: "0.001", chain: "sepolia" },
  "too-big": { to: ALLOWED_TO, value: "0.5", chain: "sepolia" },
};

const name = process.argv[2];
if (!scenarios[name]) {
  console.error("Usage: node --env-file=.env send-test.mjs <allowed | bad-recipient | too-big>");
  process.exit(1);
}

console.log(`Scenario: ${name}`, scenarios[name]);
const res = await client.agents.submitTransaction(agentId, scenarios[name]);
console.log(JSON.stringify(res, null, 2));