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
    issuer: "ProShares",
    officialUrl: "https://www.proshares.com/our-etfs/strategic/bito",
  },
  {
    symbol: "IEFA",
    category: "DEVELOPED MARKETS EX-US",
    focus: "MSCI EAFE Large/Mid/Small Cap",
    issuer: "iShares",
    officialUrl: "https://www.ishares.com/us/products/239623/ishares-core-msci-eafe-etf",
  },
  {
    symbol: "IEMG",
    category: "EMERGING MARKETS ETF",
    focus: "MSCI Emerging Markets IMI",
    issuer: "iShares",
    officialUrl:
      "https://www.ishares.com/us/products/244051/ishares-core-msci-emerging-markets-etf",
  },
  {
    symbol: "QQQ",
    category: "US TECH / NASDAQ-100",
    focus: "Invesco QQQ Trust Series 1",
    issuer: "Invesco",
    officialUrl: "https://www.invesco.com/qqq-etf/en/home.html",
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
    issuer: tickerMeta.issuer,
    officialUrl: tickerMeta.officialUrl,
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

async function getYahooCrumbSession() {
  try {
    const cookieRes = await fetch("https://fc.yahoo.com", {
      headers: HEADERS,
      redirect: "manual",
    });
    const setCookies = cookieRes.headers.getSetCookie?.() ?? [];
    const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");
    const crumbRes = await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb", {
      headers: { ...HEADERS, ...(cookieHeader ? { Cookie: cookieHeader } : {}) },
    });
    if (!crumbRes.ok) return null;
    const crumb = (await crumbRes.text()).trim();
    return crumb ? { cookieHeader, crumb } : null;
  } catch (err) {
    console.warn(`Yahoo crumb session failed: ${err.message}`);
    return null;
  }
}

function parsePctString(str) {
  if (!str || str === "--") return null;
  const num = Number.parseFloat(str.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(num) ? num : null;
}

async function fetchProSharesBitoHoldings() {
  try {
    const html = await fetchWithRetry("https://www.proshares.com/our-etfs/strategic/bito", {
      asText: true,
      retries: 2,
    });
    const tableMatch = html.match(/<table id="holdings"[\s\S]*?<\/table>/);
    if (!tableMatch) return [];
    const rows = tableMatch[0].match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? [];
    const holdings = [];
    for (const row of rows.slice(1)) {
      const cells = (row.match(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g) ?? []).map((cell) =>
        decodeXml(cell.replace(/<[^>]+>/g, "").replace(/\s+/g, " "))
      );
      if (cells.length < 6) continue;
      const [weightStr, ticker, description, exposureValue, marketValue, contracts] = cells;
      const weightPct = parsePctString(weightStr);
      holdings.push({
        symbol: ticker && ticker !== "--" ? ticker : "FUT/COLLAT",
        name: description,
        weightPct,
        exposureValue: exposureValue && exposureValue !== "--" ? exposureValue : null,
        marketValue: marketValue && marketValue !== "--" ? marketValue : null,
        contracts: contracts && contracts !== "--" ? contracts : null,
      });
    }
    return holdings;
  } catch (err) {
    console.warn(`\n  ProShares BITO holdings fetch warning: ${err.message}`);
    return [];
  }
}

async function fetchComposition(symbol, session) {
  let summary = null;
  if (session) {
    try {
      const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(
        symbol
      )}?modules=topHoldings,fundProfile,summaryDetail&crumb=${encodeURIComponent(
        session.crumb
      )}`;
      const res = await fetch(url, {
        headers: {
          ...HEADERS,
          ...(session.cookieHeader ? { Cookie: session.cookieHeader } : {}),
        },
      });
      if (res.ok) {
        const json = await res.json();
        summary = json?.quoteSummary?.result?.[0] ?? null;
      }
    } catch (err) {
      console.warn(`\n  quoteSummary warning for ${symbol}: ${err.message}`);
    }
  }

  const th = summary?.topHoldings ?? {};
  const fp = summary?.fundProfile ?? {};
  const sd = summary?.summaryDetail ?? {};

  let holdings = (th.holdings ?? []).slice(0, 10).map((h) => ({
    symbol: h.symbol || "—",
    name: h.holdingName || h.symbol || "—",
    weightPct:
      h.holdingPercent?.raw != null ? Number((h.holdingPercent.raw * 100).toFixed(2)) : null,
  }));

  if (symbol === "BITO") {
    const proSharesHoldings = await fetchProSharesBitoHoldings();
    if (proSharesHoldings.length > 0) {
      holdings = proSharesHoldings.slice(0, 10);
    }
  }

  const sectors = (th.sectorWeightings ?? [])
    .map((entry) => {
      const [key, val] = Object.entries(entry)[0] ?? [];
      if (!key || val?.raw == null) return null;
      return {
        key,
        weightPct: Number((val.raw * 100).toFixed(2)),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.weightPct - a.weightPct);

  const assetAllocation = {
    stockPct: th.stockPosition?.raw != null ? Number((th.stockPosition.raw * 100).toFixed(2)) : 0,
    bondPct: th.bondPosition?.raw != null ? Number((th.bondPosition.raw * 100).toFixed(2)) : 0,
    cashPct: th.cashPosition?.raw != null ? Number((th.cashPosition.raw * 100).toFixed(2)) : 0,
    otherPct: th.otherPosition?.raw != null ? Number((th.otherPosition.raw * 100).toFixed(2)) : 0,
  };

  const top10WeightPct = Number(
    holdings.reduce((acc, item) => acc + (item.weightPct ?? 0), 0).toFixed(2)
  );

  return {
    family: fp.family || null,
    categoryName: fp.categoryName || null,
    legalType: fp.legalType || "ETF",
    expenseRatioPct:
      fp.feesExpensesInvestment?.annualReportExpenseRatio?.raw != null
        ? Number((fp.feesExpensesInvestment.annualReportExpenseRatio.raw * 100).toFixed(2))
        : null,
    turnoverPct:
      fp.feesExpensesInvestment?.annualHoldingsTurnover?.raw != null
        ? Number((fp.feesExpensesInvestment.annualHoldingsTurnover.raw * 100).toFixed(2))
        : null,
    totalAssets: sd.totalAssets?.raw ?? null,
    yieldPct: sd.yield?.raw != null ? Number((sd.yield.raw * 100).toFixed(2)) : null,
    equityHoldingsMetrics:
      sd.trailingPE?.raw || th.equityHoldings
        ? {
            priceToEarnings:
              sd.trailingPE?.raw != null
                ? Number(sd.trailingPE.raw.toFixed(2))
                : th.equityHoldings?.priceToEarnings?.raw > 0 &&
                    th.equityHoldings.priceToEarnings.raw < 1
                  ? Number((1 / th.equityHoldings.priceToEarnings.raw).toFixed(2))
                  : null,
            priceToBook:
              th.equityHoldings?.priceToBook?.raw > 0 && th.equityHoldings.priceToBook.raw < 1
                ? Number((1 / th.equityHoldings.priceToBook.raw).toFixed(2))
                : th.equityHoldings?.priceToBook?.raw > 1
                  ? Number(th.equityHoldings.priceToBook.raw.toFixed(2))
                  : null,
          }
        : null,
    top10WeightPct,
    holdings,
    sectors,
    assetAllocation,
  };
}

export async function fetchAllMarketData({ quiet = false } = {}) {
  const tickers = {};
  const allNews = [];
  const session = await getYahooCrumbSession();

  for (const tickerMeta of TICKERS) {
    if (!quiet) process.stdout.write(`Fetching ${tickerMeta.symbol}... `);
    const tickerData = await fetchTickerData(tickerMeta);
    await sleep(200);
    const composition = await fetchComposition(tickerMeta.symbol, session);
    await sleep(200);
    const newsItems = await fetchTickerNews(tickerMeta.symbol);
    await sleep(200);
    tickers[tickerMeta.symbol] = {
      ...tickerData,
      composition,
    };
    allNews.push(...newsItems);
    if (!quiet) {
      console.log(
        `OK ($${tickerData.price}, ${tickerData.dayChangePct >= 0 ? "+" : ""}${tickerData.dayChangePct}%, ${composition.holdings.length} holdings, ${newsItems.length} news)`
      );
    }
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

  return {
    generatedAt: new Date().toISOString(),
    source: "Yahoo Finance (v8/chart & v1/search)",
    symbols: TICKERS.map((t) => t.symbol),
    timeframes: TIMEFRAMES.map((tf) => ({ key: tf.key, label: tf.label })),
    tickers,
    news: dedupedNews,
  };
}

async function main() {
  const payload = await fetchAllMarketData();
  await mkdir(dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, JSON.stringify(payload, null, 2), "utf8");
  console.log(`Wrote ${OUTPUT_PATH} (${payload.news.length} unique news items)`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error("Failed to fetch market data:", err);
    process.exit(1);
  });
}
