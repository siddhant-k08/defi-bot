// check-vault.mjs
// Connects to 1Claw as the defi-bot agent and lists the vaults it can see.

import { createClient } from "@1claw/sdk";

const client = createClient({
  baseUrl: process.env.ONECLAW_BASE_URL ?? "https://api.1claw.co",
  apiKey: process.env.ONECLAW_API_KEY,
});

const vaults = await client.vault.list();
console.log(JSON.stringify(vaults, null, 2));