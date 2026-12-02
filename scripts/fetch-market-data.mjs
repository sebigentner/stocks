#!/usr/bin/env node

/**
 * Fetches live quote, historical OHLC/close series, and news for tracked ETFs
 * from Yahoo Finance and writes a static snapshot to data/market-data.json.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = resolve(__dirname, "../data/market-data.json");

const TICKERS = [
  {
    symbol: "BITO",
    category: "CRYPTO FUTURES ETF",
    focus: "Bitcoin Futures & Strategy Exposure",
  },
  {
    symbol: "IEFA",
    category: "DEVELOPED MARKETS EX-US",
    focus: "MSCI EAFE Large/Mid/Small Cap",
  },
  {
    symbol: "IEMG",
    category: "EMERGING MARKETS ETF",
    focus: "MSCI Emerging Markets IMI",
  },
  {
    symbol: "QQQ",
    category: "US TECH / NASDAQ-100",
    focus: "Invesco QQQ Trust Series 1",
  },
];

const TIMEFRAMES = [
  { key: "1w", label: "1 WOCHE" },
  { key: "1m", label: "1 MONAT" },
  { key: "3m", label: "3 MONATE" },
  { key: "ytd", label: "YTD" },
  { key: "gesamt", label: "GESAMT" },
];

const HEADERS = {
  "User-Agent": "Mozilla/5.0",
};

const sleep = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));

async function fetchWithRetry(url, { asText = false, retries = 4 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const targetUrl =
      attempt % 2 === 1 ? url.replace("query1.finance.yahoo.com", "query2.finance.yahoo.com") : url;
    try {
      const res = await fetch(targetUrl, { headers: HEADERS });
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`HTTP ${res.status} for ${targetUrl}`);
        await sleep(600 * (attempt + 1));
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${targetUrl}`);
      }
      return asText ? res.text() : res.json();
    } catch (err) {
      lastError = err;
      await sleep(500 * (attempt + 1));
    }
  }
  throw lastError;
}

async function fetchJson(url) {
  return fetchWithRetry(url, { asText: false });
}

function normalizeSeries(result) {
  const timestamps = result.timestamp ?? [];
  const quote = result.indicators?.quote?.[0] ?? {};
  const closes = quote.close ?? [];
  const highs = quote.high ?? [];
  const lows = quote.low ?? [];
  const volumes = quote.volume ?? [];

  const points = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const close = closes[i];
    if (close === null || close === undefined || Number.isNaN(close)) {
      continue;
    }
    points.push({
      t: timestamps[i],
      c: Number(close.toFixed(4)),
      h: highs[i] != null ? Number(highs[i].toFixed(4)) : Number(close.toFixed(4)),
      l: lows[i] != null ? Number(lows[i].toFixed(4)) : Number(close.toFixed(4)),
      v: volumes[i] != null ? Math.round(volumes[i]) : 0,
    });
  }
  return points;
}

function computePeriodStats(points, currentPrice) {
  if (!points.length) {
    return {
      startPrice: currentPrice,
      endPrice: currentPrice,
      changeAbs: 0,
      changePct: 0,
      high: currentPrice,
      low: currentPrice,
    };
  }
  const startPrice = points[0].c;
  const endPrice = currentPrice ?? points[points.length - 1].c;
  const changeAbs = endPrice - startPrice;
  const changePct = startPrice !== 0 ? (changeAbs / startPrice) * 100 : 0;

  let high = -Infinity;
  let low = Infinity;
  for (const p of points) {
    if (p.h > high) high = p.h;
    if (p.l < low) low = p.l;
  }
  if (!Number.isFinite(high)) high = endPrice;
  if (!Number.isFinite(low)) low = endPrice;

  return {
    startPrice: Number(startPrice.toFixed(4)),
    endPrice: Number(endPrice.toFixed(4)),
    changeAbs: Number(changeAbs.toFixed(4)),
    changePct: Number(changePct.toFixed(3)),
    high: Number(high.toFixed(4)),
    low: Number(low.toFixed(4)),
  };
}

async function fetchTickerData(tickerMeta) {
  const { symbol } = tickerMeta;
  const baseChartUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`;

  const [res1w, res1y, resMax] = [
    await fetchJson(`${baseChartUrl}?range=5d&interval=1h`),
    (await sleep(150), await fetchJson(`${baseChartUrl}?range=1y&interval=1d`)),
    (await sleep(150), await fetchJson(`${baseChartUrl}?range=max&interval=1wk`)),
  ];

  const r1w = res1w?.chart?.result?.[0];
  const r1y = res1y?.chart?.result?.[0];
  const rMax = resMax?.chart?.result?.[0];
  if (!r1w || !r1y || !rMax) {
    throw new Error(`Missing chart result for ${symbol}`);
  }

  const latestMeta = r1w.meta;
  const points1w = normalizeSeries(r1w);
  const points1y = normalizeSeries(r1y);
  const pointsMax = normalizeSeries(rMax);

  const nowSec = points1y.length ? points1y[points1y.length - 1].t : Math.floor(Date.now() / 1000);
  const latestDate = new Date(nowSec * 1000);
  const cutoff1m = Math.floor(
    Date.UTC(latestDate.getUTCFullYear(), latestDate.getUTCMonth() - 1, latestDate.getUTCDate()) /
      1000
  );
  const cutoff3m = Math.floor(
    Date.UTC(latestDate.getUTCFullYear(), latestDate.getUTCMonth() - 3, latestDate.getUTCDate()) /
      1000
  );
  const cutoffYtd = Math.floor(Date.UTC(latestDate.getUTCFullYear(), 0, 1) / 1000);

  const series = {
    "1w": points1w,
    "1m": points1y.filter((p) => p.t >= cutoff1m),
    "3m": points1y.filter((p) => p.t >= cutoff3m),
    ytd: points1y.filter((p) => p.t >= cutoffYtd),
    gesamt: pointsMax,
  };

  const currentPrice = latestMeta.regularMarketPrice;
  const periodStats = {};
  for (const tf of TIMEFRAMES) {
    periodStats[tf.key] = computePeriodStats(series[tf.key], currentPrice);
  }

  const price = Number((latestMeta.regularMarketPrice ?? 0).toFixed(2));
  const prevClose = Number(
    (latestMeta.previousClose ?? latestMeta.chartPreviousClose ?? price).toFixed(2)
  );
  const dayChangeAbs = Number((price - prevClose).toFixed(2));
  const dayChangePct =
    prevClose !== 0 ? Number(((dayChangeAbs / prevClose) * 100).toFixed(2)) : 0;

  return {
    symbol,
    name: latestMeta.longName || latestMeta.shortName || symbol,
    shortName: latestMeta.shortName || symbol,
    category: tickerMeta.category,
    focus: tickerMeta.focus,
    exchange: latestMeta.fullExchangeName || latestMeta.exchangeName || "US",
    currency: latestMeta.currency || "USD",
    price,
    previousClose: prevClose,
    dayChangeAbs,
    dayChangePct,
    dayHigh: Number((latestMeta.regularMarketDayHigh ?? price).toFixed(2)),
    dayLow: Number((latestMeta.regularMarketDayLow ?? price).toFixed(2)),
    fiftyTwoWeekHigh: Number((latestMeta.fiftyTwoWeekHigh ?? price).toFixed(2)),
    fiftyTwoWeekLow: Number((latestMeta.fiftyTwoWeekLow ?? price).toFixed(2)),
    volume: latestMeta.regularMarketVolume ?? 0,
    marketTime: latestMeta.regularMarketTime ?? Math.floor(Date.now() / 1000),
    series,
    periodStats,
  };
}

function decodeXml(str) {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function parseRssItems(xml, symbol) {
  const items = [];
  const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
  for (const block of itemMatches.slice(0, 8)) {
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
    const pubDateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
    const guidMatch = block.match(/<guid[^>]*>([\s\S]*?)<\/guid>/);
    if (!titleMatch || !linkMatch) continue;
    const publishedMs = pubDateMatch ? Date.parse(pubDateMatch[1]) : Date.now();
    items.push({
      id: guidMatch ? decodeXml(guidMatch[1]) : `${symbol}-${linkMatch[1].slice(-24)}`,
      symbol,
      relatedTickers: [symbol],
      title: decodeXml(titleMatch[1]),
      publisher: "Yahoo Finance RSS",
      link: decodeXml(linkMatch[1]),
      publishedAt: Number.isFinite(publishedMs)
        ? Math.floor(publishedMs / 1000)
        : Math.floor(Date.now() / 1000),
      type: "STORY",
    });
  }
  return items;
}

async function fetchTickerNews(symbol) {
  const searchUrl = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(symbol)}&quotesCount=0&newsCount=8`;
  try {
    const data = await fetchJson(searchUrl);
    const items = data?.news ?? [];
    if (items.length > 0) {
      return items
        .filter((item) => item?.title && item?.link)
        .map((item) => ({
          id: item.uuid || `${symbol}-${item.providerPublishTime || item.title.slice(0, 24)}`,
          symbol,
          relatedTickers: Array.isArray(item.relatedTickers) ? item.relatedTickers : [symbol],
          title: item.title.trim(),
          publisher: item.publisher || "Market Wire",
          link: item.link,
          publishedAt: item.providerPublishTime || Math.floor(Date.now() / 1000),
          type: item.type || "STORY",
        }));
    }
  } catch (err) {
    console.warn(`\n  search API fallback to RSS for ${symbol}: ${err.message}`);
  }

  try {
    const rssUrl = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(symbol)}&region=US&lang=en-US`;
    const xml = await fetchWithRetry(rssUrl, { asText: true, retries: 2 });
    return parseRssItems(xml, symbol);
  } catch (rssErr) {
    console.warn(`\n  RSS fallback failed for ${symbol}: ${rssErr.message}`);
    return [];
  }
}

async function main() {
  const tickers = {};
  const allNews = [];

  for (const tickerMeta of TICKERS) {
    process.stdout.write(`Fetching ${tickerMeta.symbol}... `);
    const tickerData = await fetchTickerData(tickerMeta);
    await sleep(250);
    const newsItems = await fetchTickerNews(tickerMeta.symbol);
    await sleep(250);
    tickers[tickerMeta.symbol] = tickerData;
    allNews.push(...newsItems);
    console.log(
      `OK ($${tickerData.price}, ${tickerData.dayChangePct >= 0 ? "+" : ""}${tickerData.dayChangePct}%, ${newsItems.length} news)`
    );
  }

  // Deduplicate news by link/id and sort newest first
  const seen = new Set();
  const dedupedNews = [];
  for (const item of allNews.sort((a, b) => b.publishedAt - a.publishedAt)) {
    const key = item.link || item.id;
    if (seen.has(key)) continue;
    seen.add(key);
    dedupedNews.push(item);
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    source: "Yahoo Finance (v8/chart & v1/search)",
    symbols: TICKERS.map((t) => t.symbol),
    timeframes: TIMEFRAMES.map((tf) => ({ key: tf.key, label: tf.label })),
    tickers,
    news: dedupedNews,
  };

  await mkdir(dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, JSON.stringify(payload, null, 2), "utf8");
  console.log(`Wrote ${OUTPUT_PATH} (${dedupedNews.length} unique news items)`);
}

main().catch((err) => {
  console.error("Failed to fetch market data:", err);
  process.exit(1);
});
