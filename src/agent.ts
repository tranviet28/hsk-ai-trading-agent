/**
 * HSK AI Trading Agent
 * Off-chain autonomous signal agent for HSKAITradingVault on HashKey Chain (Chain ID 133).
 *
 * Strategy:
 *   1. Fetch real-time price from CoinMarketCap / CoinGecko API.
 *   2. Apply a simple momentum + RSI filter to decide signal direction.
 *   3. Submit price signal on-chain via `submitSignal(pair, priceE8)`.
 *   4. Scan active orders; call `batchTrigger(orderIds)` if any threshold crossed.
 *
 * Run: npx ts-node src/agent.ts
 */

import { ethers } from "ethers";

// ── Config ────────────────────────────────────────────────────────────────────

const HSK_RPC     = process.env.HSK_RPC     ?? "https://testnet.hsk.xyz";
const PRIVATE_KEY = process.env.AGENT_KEY   ?? "";          // AI agent EOA
const VAULT_ADDR  = process.env.VAULT_ADDR  ?? "";          // HSKAITradingVault address
const CMC_API_KEY = process.env.CMC_API_KEY ?? "";          // CoinMarketCap API key
const POLL_MS     = parseInt(process.env.POLL_MS ?? "15000", 10); // 15s default

// Tracked pairs: { symbol, pairAddress (used as on-chain pair identifier), cmcId }
const TRACKED_PAIRS = [
  { symbol: "BTC",  pairAddr: "0x0000000000000000000000000000000000000001", cmcId: 1    },
  { symbol: "ETH",  pairAddr: "0x0000000000000000000000000000000000000002", cmcId: 1027 },
  { symbol: "HSK",  pairAddr: "0x0000000000000000000000000000000000000003", cmcId: 28457 },
];

// Minimal ABI for HSKAITradingVault
const VAULT_ABI = [
  "function submitSignal(address pair, uint256 priceE8) external",
  "function batchTrigger(uint256[] calldata orderIds) external",
  "function wouldTrigger(uint256 orderId) external view returns (bool, string)",
  "function nextOrderId() external view returns (uint256)",
  "function orders(uint256) external view returns (address trader, address token, uint256 amount, uint256 stopLossE8, uint256 takeProfitE8, bool active, uint64 createdAt)",
  "event OrderCreated(uint256 indexed orderId, address indexed trader, address token, uint256 stopLossE8, uint256 takeProfitE8)",
  "event OrderTriggered(uint256 indexed orderId, uint256 execPriceE8, string triggerType)",
];

// ── Price Feed ────────────────────────────────────────────────────────────────

interface PriceMap { [symbol: string]: number }

async function fetchPrices(symbols: string[]): Promise<PriceMap> {
  const ids = TRACKED_PAIRS.filter(p => symbols.includes(p.symbol)).map(p => p.cmcId);
  const url = `https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest?id=${ids.join(",")}&convert=USD`;

  const res = await fetch(url, {
    headers: {
      "X-CMC_PRO_API_KEY": CMC_API_KEY,
      "Accept": "application/json",
    },
  });

  if (!res.ok) {
    // Fallback: CoinGecko (free, no key)
    return fetchPricesCoinGecko(symbols);
  }

  const json = await res.json() as { data: Record<string, { symbol: string; quote: { USD: { price: number } } }> };
  const result: PriceMap = {};
  for (const item of Object.values(json.data)) {
    result[item.symbol] = item.quote.USD.price;
  }
  return result;
}

async function fetchPricesCoinGecko(symbols: string[]): Promise<PriceMap> {
  const idMap: Record<string, string> = { BTC: "bitcoin", ETH: "ethereum", HSK: "hashkey-token" };
  const ids = symbols.map(s => idMap[s] ?? s.toLowerCase()).join(",");
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd`;

  const res = await fetch(url);
  const json = await res.json() as Record<string, { usd: number }>;

  const result: PriceMap = {};
  for (const sym of symbols) {
    const geckoId = idMap[sym] ?? sym.toLowerCase();
    if (json[geckoId]) result[sym] = json[geckoId].usd;
  }
  return result;
}

// ── Momentum / RSI Signal Filter ──────────────────────────────────────────────

class SignalFilter {
  private history: Map<string, number[]> = new Map();
  private readonly window = 14;

  update(symbol: string, price: number): { rsi: number; trend: "UP" | "DOWN" | "NEUTRAL" } {
    if (!this.history.has(symbol)) this.history.set(symbol, []);
    const hist = this.history.get(symbol)!;
    hist.push(price);
    if (hist.length > this.window + 1) hist.shift();
    if (hist.length < 2) return { rsi: 50, trend: "NEUTRAL" };

    // Simple RSI calculation
    let gains = 0, losses = 0;
    for (let i = 1; i < hist.length; i++) {
      const delta = hist[i] - hist[i - 1];
      if (delta > 0) gains += delta;
      else losses -= delta;
    }
    const periods = hist.length - 1;
    const avgGain = gains / periods;
    const avgLoss = losses / periods;
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    const rsi = 100 - 100 / (1 + rs);

    const recent  = hist[hist.length - 1];
    const prev    = hist[hist.length - 2];
    const trend   = recent > prev * 1.001 ? "UP" : recent < prev * 0.999 ? "DOWN" : "NEUTRAL";

    return { rsi, trend };
  }
}

// ── Main Agent Loop ───────────────────────────────────────────────────────────

async function main() {
  if (!PRIVATE_KEY) { console.error("[AGENT] AGENT_KEY not set"); process.exit(1); }
  if (!VAULT_ADDR)  { console.error("[AGENT] VAULT_ADDR not set"); process.exit(1); }

  const provider = new ethers.JsonRpcProvider(HSK_RPC);
  const wallet   = new ethers.Wallet(PRIVATE_KEY, provider);
  const vault    = new ethers.Contract(VAULT_ADDR, VAULT_ABI, wallet);
  const filter   = new SignalFilter();

  console.log(`[AGENT] Started. Wallet: ${wallet.address}, Vault: ${VAULT_ADDR}`);
  console.log(`[AGENT] Network: HSK Chain ID 133 | RPC: ${HSK_RPC}`);
  console.log(`[AGENT] Polling every ${POLL_MS / 1000}s for pairs: ${TRACKED_PAIRS.map(p => p.symbol).join(", ")}`);

  while (true) {
    try {
      // 1. Fetch prices
      const prices = await fetchPrices(TRACKED_PAIRS.map(p => p.symbol));

      for (const pair of TRACKED_PAIRS) {
        const price = prices[pair.symbol];
        if (!price || !isFinite(price)) continue;

        const priceE8 = BigInt(Math.round(price * 1e8));
        const { rsi, trend } = filter.update(pair.symbol, price);

        console.log(`[SIGNAL] ${pair.symbol}: $${price.toFixed(2)} | RSI: ${rsi.toFixed(1)} | Trend: ${trend}`);

        // 2. Submit on-chain signal (rate-limited by contract to 5s)
        try {
          const tx = await vault.submitSignal(pair.pairAddr, priceE8);
          await tx.wait(1);
          console.log(`[TX] Signal submitted for ${pair.symbol} at $${price.toFixed(2)} | tx: ${tx.hash}`);
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          if (!msg.includes("too fast")) console.warn(`[WARN] submitSignal: ${msg}`);
        }
      }

      // 3. Scan active orders → batch trigger
      const nextId = Number(await vault.nextOrderId());
      const toTrigger: bigint[] = [];

      for (let id = 1; id < nextId && toTrigger.length < 20; id++) {
        try {
          const [would] = await vault.wouldTrigger(id);
          if (would) toTrigger.push(BigInt(id));
        } catch { /* order may not exist */ }
      }

      if (toTrigger.length > 0) {
        console.log(`[TRIGGER] Triggering ${toTrigger.length} order(s): [${toTrigger.join(",")}]`);
        const tx = await vault.batchTrigger(toTrigger);
        await tx.wait(1);
        console.log(`[TX] batchTrigger done | tx: ${tx.hash}`);
      }

    } catch (err) {
      console.error("[AGENT] Loop error:", err instanceof Error ? err.message : err);
    }

    await new Promise(r => setTimeout(r, POLL_MS));
  }
}

main().catch(err => { console.error("[FATAL]", err); process.exit(1); });
