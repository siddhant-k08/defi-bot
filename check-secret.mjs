// check-secret.mjs
// Tries to read the Gemini key from the vault as the defi-bot agent.
// Prints whether it worked, but never the key itself.

import { createClient } from "@1claw/sdk";

const VAULT_ID = "279a0fd0-c692-46ef-99a0-f1fcb7447631";

const client = createClient({
  baseUrl: process.env.ONECLAW_BASE_URL ?? "https://api.1claw.co",
  apiKey: process.env.ONECLAW_API_KEY,
});

const res = await client.secrets.get(VAULT_ID, "api-keys/gemini");

console.log("status:", res.meta?.status);
console.log("error:", res.error);
console.log("value found:", Boolean(res.data?.value));
console.log("value length:", res.data?.value?.length);