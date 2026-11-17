// ai-bot.mjs
// Price watcher + LLM decision, with the Gemini key fetched from 1Claw.
// The model only chooses swap or hold. 1Claw guardrails decide whether money moves.
// Built to minimize 1Claw requests: the key is cached, AI calls are throttled.
//
// Run:  node --env-file=.env ai-bot.mjs

import { createClient } from "@1claw/sdk";

// ---------- Config ----------

const VAULT_ID = "1bcb1872-020b-40c1-b939-536813dc6e61";
const SECRET_PATH = "api-keys/gemini";
const MODEL = "gemini-3.1-flash-lite";
const CHECK_INTERVAL_MS = 30_000;

const TRIGGER_PERCENT = Number(process.env.TRIGGER_PERCENT ?? 1);
const KEY_CACHE_MS = Number(process.env.KEY_CACHE_HOURS ?? 6) * 3_600_000;
const MIN_MS_BETWEEN_AI_CALLS =
  Number(process.env.MIN_MINUTES_BETWEEN_AI_CALLS ?? 5) * 60_000;
const MAX_AI_CALLS_PER_DAY = Number(process.env.MAX_AI_CALLS_PER_DAY ?? 15);

const AGENT_ID = process.env.ONECLAW_AGENT_ID;
const ALLOWED_TO = process.env.ALLOWED_TO;
const TX_VALUE = process.env.TX_VALUE ?? "0.001";
const ENABLE_TX = process.env.ENABLE_TX?.trim().toLowerCase() === "true";

// Fail fast with a clear message instead of a vague error later.
for (const name of ["ONECLAW_API_KEY", "ONECLAW_AGENT_ID", "ALLOWED_TO"]) {
  if (!process.env[name]?.trim()) {
    console.error(`Missing ${name} in .env. Did you run with --env-file=.env ?`);
    process.exit(1);
  }
}

// ---------- Terminal colors (auto-disabled for pipes and NO_COLOR) ----------

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const teal = paint("38;5;43");
const brandRed = paint("38;2;223;23;26");
const white = paint("37");
const dim = paint("2");
const green = paint("32");
const yellow = paint("33");
const red = paint("31");

// ---------- 1Claw client ----------

const vault = createClient({
  baseUrl: process.env.ONECLAW_BASE_URL ?? "https://api.1claw.co",
  apiKey: process.env.ONECLAW_API_KEY,
});

// ---------- Gemini key: read from the vault, cached in memory ----------

let cachedKey = null;
let cachedAt = 0;
let vaultReads = 0;

async function getGeminiKey({ forceRefresh = false } = {}) {
  const fresh = cachedKey && Date.now() - cachedAt < KEY_CACHE_MS;
  if (fresh && !forceRefresh) return cachedKey;

  const res = await vault.secrets.get(VAULT_ID, SECRET_PATH);
  vaultReads++;
  console.log("  " + dim(`(1Claw vault read #${vaultReads} this run)`));

  if (res.error || !res.data?.value) {
    throw new Error(`Could not read Gemini key from vault: ${JSON.stringify(res.error)}`);
  }
  cachedKey = res.data.value;
  cachedAt = Date.now();
  return cachedKey;
}

// ---------- Gemini call ----------

async function callGemini(apiKey, prompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", maxOutputTokens: 1000 },
    }),
  });
  return { ok: response.ok, status: response.status, body: await response.text() };
}

async function askModel(oldPrice, newPrice, percentChange) {
  const prompt = `You are a cautious DeFi trading assistant on a testnet.
ETH moved from $${oldPrice} to $${newPrice} (${percentChange.toFixed(2)}%) in the last check.
Decide whether to swap or hold.
Reply with ONLY a JSON object in this shape:
{"action": "swap" or "hold", "reason": "one short sentence"}`;

  let result = await callGemini(await getGeminiKey(), prompt);

  // If Google rejects the key (for example after a rotation), refresh from the vault ONCE.
  const badKey =
    !result.ok &&
    (result.status === 401 ||
      result.status === 403 ||
      (result.status === 400 && /api key/i.test(result.body)));
  if (badKey) {
    console.log("  " + yellow("Gemini rejected the key, refreshing it from the vault once..."));
    result = await callGemini(await getGeminiKey({ forceRefresh: true }), prompt);
  }

  if (!result.ok) {
    throw new Error(`LLM call failed: ${result.status} ${result.body}`);
  }

  const data = JSON.parse(result.body);
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  try {
    return JSON.parse(text);
  } catch {
    // A garbled reply must never trigger a trade, so default to hold.
    return { action: "hold", reason: `Could not parse model reply: ${text.slice(0, 80)}` };
  }
}

// Only retry temporary Google overloads (never 429 quota errors).
async function withRetry(fn, attempts = 2) {
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      const transient = /\b(500|503)\b/.test(err.message);
      if (!transient || i === attempts) throw err;
      const waitMs = 3000;
      console.log("  " + yellow(`LLM busy, retrying in ${waitMs / 1000}s (attempt ${i}/${attempts})...`));
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

// ---------- AI call throttling ----------

let aiDay = new Date().toISOString().slice(0, 10);
let aiCallsToday = 0;
let lastAiCallAt = 0;

function aiBlockedReason() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== aiDay) {
    aiDay = today;
    aiCallsToday = 0;
  }
  if (aiCallsToday >= MAX_AI_CALLS_PER_DAY) return "daily AI call cap reached";
  if (Date.now() - lastAiCallAt < MIN_MS_BETWEEN_AI_CALLS) return "cooldown between AI calls";
  return null;
}

// ---------- Price check ----------

async function fetchEthPrice() {
  const url =
    "https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd";
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Price fetch failed: ${response.status}`);
  const data = await response.json();
  return data.ethereum.usd;
}

// ---------- Swap (a small testnet transfer, signed by 1Claw) ----------

// The model only chooses swap or hold. The recipient, amount and chain are fixed here,
// so even a fooled model cannot pick where the money goes. 1Claw's guardrails
// check the request again on the server before anything is signed.
async function submitSwap() {
  const intent = { to: ALLOWED_TO, value: TX_VALUE, chain: "sepolia" };

  if (!ENABLE_TX) {
    console.log("  " + yellow("▸ DRY RUN, would submit:"), intent);
    return;
  }

  const res = await vault.agents.submitTransaction(AGENT_ID, intent);
  if (res.error) {
    console.log(
      "  " + red("✖ 1Claw refused") + ` (${res.meta?.status}):`,
      JSON.stringify(res, null, 2)
    );
  } else {
    console.log("  " + green("✔ Submitted:") + ` ${res.data.status}, tx ${res.data.tx_hash}`);
  }
}

// ---------- Startup banner ----------

const GLYPHS = {
  "1": [" ██ ", "███ ", " ██ ", " ██ ", "████"],
  C: [" █████", "██    ", "██    ", "██    ", " █████"],
  L: ["██   ", "██   ", "██   ", "██   ", "█████"],
  A: [" ████ ", "██  ██", "██████", "██  ██", "██  ██"],
  W: ["██     ██", "██     ██", "██  █  ██", "██ ███ ██", " ███ ███ "],
};

const short = (s, head = 6, tail = 4) =>
  s && s.length > head + tail + 1 ? `${s.slice(0, head)}…${s.slice(-tail)}` : s ?? "not set";

function printBanner() {
  console.log();
  [0, 1, 2, 3, 4].forEach((row) => {
    const one = GLYPHS["1"][row];
    const claw = ["C", "L", "A", "W"].map((k) => GLYPHS[k][row]).join("  ");
    console.log("  " + brandRed(one) + "  " + white(claw));
  });
  console.log("  " + dim("Secure infrastructure for AI agents"));
  console.log();

  const plain = (s) => s;
  const rows = [
    ["Mode", ENABLE_TX ? "LIVE (testnet)" : "DRY RUN", ENABLE_TX ? green : yellow],
    ["Chain", "sepolia", teal],
    ["Agent", AGENT_ID ? `${AGENT_ID.slice(0, 8)}…` : "not set", plain],
    ["Recipient", short(ALLOWED_TO), plain],
    ["Trigger", `price move of ${TRIGGER_PERCENT}% or more`, plain],
    ["AI limits", `${MAX_AI_CALLS_PER_DAY}/day, ${MIN_MS_BETWEEN_AI_CALLS / 60000} min apart`, plain],
    ["Key cache", `${KEY_CACHE_MS / 3_600_000} h`, plain],
    ["Model", MODEL, plain],
  ];

  const width = Math.max(...rows.map(([, value]) => 10 + value.length)) + 2;
  console.log("  " + dim("╭" + "─".repeat(width + 2) + "╮"));
  for (const [label, value, color] of rows) {
    const pad = " ".repeat(width - 10 - value.length);
    console.log("  " + dim("│") + " " + dim(label.padEnd(10)) + color(value) + pad + " " + dim("│"));
  }
  console.log("  " + dim("╰" + "─".repeat(width + 2) + "╯"));
  console.log();
  console.log("  " + dim(`Watching ETH every ${CHECK_INTERVAL_MS / 1000}s. Press Ctrl+C to stop.`));
  console.log();
}

// ---------- Main loop ----------

let lastPrice = null;
let busy = false;

async function tick() {
  if (busy) {
    console.log("  " + dim("(previous check still running, skipping)"));
    return;
  }
  busy = true;
  try {
    const price = await fetchEthPrice();
    const timestamp = new Date().toISOString();

    if (lastPrice === null) {
      console.log(`[${timestamp}] ETH $${price} -> baseline`);
      lastPrice = price;
      return;
    }

    const percentChange = ((price - lastPrice) / lastPrice) * 100;
    const triggered = Math.abs(percentChange) >= TRIGGER_PERCENT;

    if (!triggered) {
      console.log(`[${timestamp}] ETH $${price} (${percentChange.toFixed(2)}%) -> hold`);
    } else {
      const blocked = aiBlockedReason();
      if (blocked) {
        console.log(
          `[${timestamp}] ETH $${price} (${percentChange.toFixed(2)}%) -> triggered, skipping AI (${blocked})`
        );
      } else {
        aiCallsToday++;
        lastAiCallAt = Date.now();
        console.log(
          `[${timestamp}] ETH $${price} (${percentChange.toFixed(2)}%) -> asking the AI (${aiCallsToday}/${MAX_AI_CALLS_PER_DAY} today)...`
        );
        const decision = await withRetry(() => askModel(lastPrice, price, percentChange));
        console.log("  " + teal("◆ AI says:") + ` ${decision.action} | ${decision.reason}`);
        if (decision.action === "swap") {
          await submitSwap();
        }
      }
    }

    lastPrice = price;
  } catch (err) {
    console.error(red("✖ Error during tick:"), err.message);
  } finally {
    busy = false;
  }
}

printBanner();
tick();
setInterval(tick, CHECK_INTERVAL_MS);
