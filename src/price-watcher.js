const CHECK_INTERVAL_MS = 30_000; // 30 secs
const MOVE_THRESHOLD_PERCENT = 1; // trigger if price moves more than 1%

let lastPrice = null;

async function fetchEthPrice() {
    // CoinGecko's simple price endpoint, free, no key required.
    const url = "https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd";
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`Price fetch failed with status ${response.status}`);
    }

    const data = await response.json();
    return data.ethereum.usd;
}

function decideAction(oldPrice, newPrice) {
    if (oldPrice === null) {
        return "baseline"; // first check, nothing to compare yet
    }

    const percentChange = ((newPrice - oldPrice) / oldPrice) * 100;

    if (Math.abs(percentChange) >= MOVE_THRESHOLD_PERCENT) {
        const direction = percentChange > 0 ? "up" : "down";
        return `trigger (${direction} ${percentChange.toFixed(2)}%)`;
    }

    return "hold";
} 

async function tick() {
    try {
        const price = await fetchEthPrice();
        const action = decideAction(lastPrice, price);

        const timestamp = new Date().toISOString();
        console.log(`[${timestamp}] ETH price: $${price} -> ${action}`);

        if (action.startsWith("trigger")) {
            console.log("  >> Would submit a swap here in a later version.");
        }

        lastPrice = price;
    } catch (err) {
        console.error("Error during price check:", err.message);
    }
}

console.log("Starting price watcher. Press Ctrl+C to stop.\n");
tick(); // run immediately once
setInterval(tick, CHECK_INTERVAL_MS);
