#!/usr/bin/env node
/**
 * Zero-dependency market & macro data collector for Global Liquidity Monitor.
 * - Always fetches daily market anchors from Yahoo Finance public chart API.
 * - When FRED_API_KEY is provided (weekly/monthly mode), also fetches Fed H.4.1
 *   plumbing (WALCL, WTREGEN, RRPONTSYD, WRESBAL), IG/HY yields & OAS, and M2.
 * - Saves normalized snapshot to data/latest-snapshot.json.
 * - Optionally updates the timestamp badge in index.html if --touch-timestamp is passed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SNAPSHOT_PATH = path.join(ROOT, 'data', 'latest-snapshot.json');
const HTML_PATH = path.join(ROOT, 'index.html');

const args = process.argv.slice(2);
const mode = args.includes('--mode') ? args[args.indexOf('--mode') + 1] : 'daily';
const touchTimestamp = args.includes('--touch-timestamp');

const YAHOO_TICKERS = {
  us10y: '^TNX',        // 10-Year US Treasury Yield (%)
  dxy: 'DX-Y.NYB',      // US Dollar Index
  usdjpy: 'JPY=X',      // USD/JPY
  gold: 'GC=F',         // COMEX Gold Futures ($/oz)
  silver: 'SI=F',       // COMEX Silver Futures ($/oz)
  brent: 'BZ=F',        // Brent Crude ($/bbl)
  wti: 'CL=F',          // WTI Crude ($/bbl)
  copper: 'HG=F',       // COMEX Copper ($/lb)
  btc: 'BTC-USD',       // Bitcoin ($/BTC)
  vix: '^VIX',          // CBOE VIX Spot
  sox: '^SOX',          // Philadelphia Semiconductor Index
  gld: 'GLD',           // SPDR Gold Shares ETF
  ibit: 'IBIT',         // iShares Bitcoin Trust ETF
  lqd: 'LQD',           // iShares IG Corporate Bond ETF
  hyg: 'HYG'            // iShares HY Corporate Bond ETF
};

const FRED_SERIES = {
  fedAssets: 'WALCL',           // Fed Total Assets ($ Millions)
  tga: 'WTREGEN',               // Treasury General Account ($ Millions)
  onRrp: 'RRPONTSYD',           // Overnight Reverse Repo ($ Billions)
  bankReserves: 'WRESBAL',      // Bank Reserves ($ Billions)
  igOas: 'BAMLC0A0CM',          // US IG Corporate OAS (%)
  hyOas: 'BAMLH0A0HYM2',        // US HY Corporate OAS (%)
  igYield: 'BAMLC0A0CMEY',      // US IG Effective Yield (%)
  hyYield: 'BAMLH0A0HYM2EY',    // US HY Effective Yield (%)
  usM2: 'M2SL',                 // US M2 Money Stock ($ Billions)
  mortgage30y: 'MORTGAGE30US'   // 30-Year Fixed Mortgage Rate (%)
};

async function fetchYahoo(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GlobalLiquidityMonitor/1.0)' }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${symbol}`);
  const json = await res.json();
  const result = json?.chart?.result?.[0];
  const meta = result?.meta;
  const closes = (result?.indicators?.quote?.[0]?.close || []).filter(v => typeof v === 'number');
  const price = meta?.regularMarketPrice ?? closes.at(-1) ?? null;
  const prev = closes.length >= 2 ? closes.at(-2) : (meta?.chartPreviousClose ?? null);
  const changePct = (price !== null && prev) ? +(((price - prev) / prev) * 100).toFixed(2) : null;
  return {
    symbol,
    price: price !== null ? +Number(price).toFixed(2) : null,
    changePct,
    currency: meta?.currency || 'USD',
    asOf: meta?.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null
  };
}

async function fetchFred(seriesId, apiKey) {
  const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&api_key=${apiKey}&file_type=json&sort_order=desc&limit=5`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`FRED HTTP ${res.status} for ${seriesId}`);
  const json = await res.json();
  const obs = (json?.observations || []).find(o => o.value && o.value !== '.');
  return obs ? { seriesId, value: Number(obs.value), date: obs.date } : null;
}

function formatBeijingDate(date) {
  const fmt = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  return fmt.format(date).replace(/\//g, '-');
}

async function main() {
  const now = new Date();
  const snapshot = {
    mode,
    fetchedAtUtc: now.toISOString(),
    fetchedAtBeijing: formatBeijingDate(now),
    market: {},
    fred: {},
    errors: []
  };

  console.log(`[sync_market_data] Running in "${mode}" mode at ${snapshot.fetchedAtBeijing} CST...`);

  await Promise.all(
    Object.entries(YAHOO_TICKERS).map(async ([key, sym]) => {
      try {
        snapshot.market[key] = await fetchYahoo(sym);
      } catch (err) {
        snapshot.errors.push(`Yahoo ${sym}: ${err.message}`);
      }
    })
  );

  // Convert COMEX copper $/lb -> approximate $/metric ton for convenience
  if (snapshot.market.copper?.price) {
    snapshot.market.copper.approxUsdPerTon = Math.round(snapshot.market.copper.price * 2204.62);
  }

  const fredKey = process.env.FRED_API_KEY;
  if (fredKey && (mode === 'weekly' || args.includes('--with-fred'))) {
    await Promise.all(
      Object.entries(FRED_SERIES).map(async ([key, sid]) => {
        try {
          snapshot.fred[key] = await fetchFred(sid, fredKey);
        } catch (err) {
          snapshot.errors.push(`FRED ${sid}: ${err.message}`);
        }
      })
    );

    // Derive Fed Net Liquidity ($ Trillions) if core components fetched
    const walclT = snapshot.fred.fedAssets ? snapshot.fred.fedAssets.value / 1e6 : null;
    const tgaT = snapshot.fred.tga ? snapshot.fred.tga.value / 1e6 : null;
    const rrpT = snapshot.fred.onRrp ? snapshot.fred.onRrp.value / 1e3 : null;
    if (walclT !== null && tgaT !== null && rrpT !== null) {
      snapshot.fred.derivedNetLiquidityTrillion = +(walclT - tgaT - rrpT).toFixed(3);
    }
  } else if (mode === 'weekly') {
    console.log('[sync_market_data] FRED_API_KEY not set; weekly FRED plumbing fetch skipped (AI search will cover if enabled).');
  }

  fs.mkdirSync(path.dirname(SNAPSHOT_PATH), { recursive: true });
  fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  console.log(`[sync_market_data] Saved snapshot to ${SNAPSHOT_PATH} (${Object.keys(snapshot.market).length} market tickers, ${Object.keys(snapshot.fred).length} FRED series, ${snapshot.errors.length} warnings).`);

  // Safe deterministic timestamp update when running without AI rewrite
  if (touchTimestamp && fs.existsSync(HTML_PATH)) {
    let html = fs.readFileSync(HTML_PATH, 'utf8');
    const updated = html.replace(
      /数据基准期：[^<]+/,
      `数据基准期：${snapshot.fetchedAtBeijing} CST（自动同步：${mode === 'weekly' ? '周月频深修' : '日频快刷'}）`
    );
    if (updated !== html) {
      fs.writeFileSync(HTML_PATH, updated, 'utf8');
      console.log('[sync_market_data] Updated index.html data timestamp.');
    }
  }
}

main().catch(err => {
  console.error('[sync_market_data] Fatal error:', err);
  process.exit(1);
});
