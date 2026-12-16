const OFFICIAL_PRODUCTS = {
  BITO: {
    issuer: "PROSHARES",
    url: "https://www.proshares.com/our-etfs/strategic/bito",
    page: "./bito.html",
  },
  IEFA: {
    issuer: "ISHARES",
    url: "https://www.ishares.com/us/products/239623/ishares-core-msci-eafe-etf",
    page: "./iefa.html",
  },
  IEMG: {
    issuer: "ISHARES",
    url: "https://www.ishares.com/us/products/244051/ishares-core-msci-emerging-markets-etf",
    page: "./iemg.html",
  },
  QQQ: {
    issuer: "INVESCO",
    url: "https://www.invesco.com/qqq-etf/en/home.html",
    page: "./qqq.html",
  },
};

const SECTOR_LABELS_DE = {
  technology: "Technologie",
  financial_services: "Finanzdienstleistungen",
  communication_services: "Kommunikation",
  consumer_cyclical: "Zyklischer Konsum",
  consumer_defensive: "Basiskonsum",
  healthcare: "Gesundheitswesen",
  industrials: "Industrie",
  energy: "Energie",
  basic_materials: "Grundstoffe",
  realestate: "Immobilien",
  utilities: "Versorger",
};

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHttpUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "#";
  } catch {
    return "#";
  }
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatIsoToGerman(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} · ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}`;
}

function formatRelativeAge(isoString) {
  const ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "gerade eben";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `vor ${diffMin} Min.`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `vor ${diffHr} Std.`;
  return `vor ${Math.floor(diffHr / 24)} T.`;
}

function updateDetailTimestamp(isoString) {
  const el = document.getElementById("detail-updated");
  if (!el || !isoString) return;
  const age = formatRelativeAge(isoString);
  el.textContent = age
    ? `${formatIsoToGerman(isoString)} UHR (${age})`
    : `${formatIsoToGerman(isoString)} UHR`;
}

function formatPrice(val) {
  return `$${Number(val).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatSigned(val, suffix = "", decimals = 2) {
  const num = Number(val);
  const sign = num >= 0 ? "+" : "";
  return `${sign}${num.toLocaleString("de-DE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}${suffix}`;
}

function formatAssets(val) {
  if (!val) return "—";
  if (val >= 1e9) return `$${(val / 1e9).toFixed(2).replace(".", ",")} Mrd.`;
  if (val >= 1e6) return `$${(val / 1e6).toFixed(1).replace(".", ",")} Mio.`;
  return formatPrice(val);
}

function resolveTargetSymbol(symbols) {
  const bodySym = document.body.dataset.symbol?.toUpperCase();
  if (bodySym && symbols.includes(bodySym)) return bodySym;
  const params = new URLSearchParams(window.location.search);
  const querySym = (params.get("symbol") || "QQQ").toUpperCase();
  return symbols.includes(querySym) ? querySym : symbols[0];
}

function renderHero(ticker) {
  const comp = ticker.composition || {};
  const ytdStats = ticker.periodStats?.ytd;
  const product = {
    issuer: ticker.issuer
      ? ticker.issuer.toUpperCase()
      : OFFICIAL_PRODUCTS[ticker.symbol]?.issuer || "ETF",
    url: safeHttpUrl(ticker.officialUrl || OFFICIAL_PRODUCTS[ticker.symbol]?.url || "#"),
  };

  document.title = `STOCKS // ${ticker.symbol} — Zusammensetzung & Top 10`;
  document.getElementById("nav-symbol").textContent = ticker.symbol;
  document.getElementById("detail-symbol").textContent = ticker.symbol;
  document.getElementById("detail-exchange").textContent = ticker.exchange;
  document.getElementById("detail-category").textContent = comp.categoryName || ticker.category;
  document.getElementById("detail-name").textContent = ticker.name;
  document.getElementById("detail-focus").textContent = ticker.focus || comp.legalType || "";
  document.getElementById("detail-currency").textContent = ticker.currency;
  document.getElementById("detail-price").textContent = formatPrice(ticker.price);

  const officialBtn = document.getElementById("detail-official-link");
  officialBtn.href = product.url;
  officialBtn.textContent = `${product.issuer} PRODUKTSEITE ↗`;

  const dayEl = document.getElementById("detail-day-delta");
  dayEl.className = `delta-value ${ticker.dayChangeAbs >= 0 ? "is-gain" : "is-loss"}`;
  dayEl.textContent = `${formatSigned(ticker.dayChangeAbs, " $")} (${formatSigned(
    ticker.dayChangePct,
    " %"
  )})`;

  const ytdEl = document.getElementById("detail-ytd-delta");
  if (ytdStats) {
    ytdEl.className = `delta-value ${ytdStats.changeAbs >= 0 ? "is-gain" : "is-loss"}`;
    ytdEl.textContent = `${formatSigned(ytdStats.changeAbs, " $")} (${formatSigned(
      ytdStats.changePct,
      " %"
    )})`;
  }

  document.getElementById("kpi-ter").textContent =
    comp.expenseRatioPct != null
      ? `${comp.expenseRatioPct.toFixed(2).replace(".", ",")} %`
      : "—";
  document.getElementById("kpi-aum").textContent = formatAssets(comp.totalAssets);
  document.getElementById("kpi-top10").textContent =
    comp.top10WeightPct != null && comp.holdings?.length
      ? `${comp.top10WeightPct.toFixed(2).replace(".", ",")} %`
      : "—";
  document.getElementById("kpi-yield").textContent =
    comp.yieldPct != null ? `${comp.yieldPct.toFixed(2).replace(".", ",")} %` : "—";

  const pe = comp.equityHoldingsMetrics?.priceToEarnings;
  const pb = comp.equityHoldingsMetrics?.priceToBook;
  document.getElementById("kpi-valuation").textContent =
    pe > 0 || pb > 0
      ? `${pe > 0 ? pe.toFixed(1).replace(".", ",") : "—"} / ${
          pb > 0 ? pb.toFixed(1).replace(".", ",") : "—"
        }`
      : "FUTURES / N/A";

  document.getElementById("kpi-52w").textContent = `${formatPrice(
    ticker.fiftyTwoWeekLow
  )} – ${formatPrice(ticker.fiftyTwoWeekHigh)}`;
}

function renderComposition(ticker) {
  const comp = ticker.composition || { holdings: [], sectors: [], assetAllocation: {} };
  const holdings = comp.holdings ?? [];
  const isFuturesBito =
    ticker.symbol === "BITO" && holdings.some((h) => h.exposureValue || h.marketValue);

  const top10Pct = comp.top10WeightPct ?? 0;
  const maxHoldingPct = Math.max(...holdings.map((h) => h.weightPct ?? 0), 1);

  document.getElementById("holdings-title").textContent = isFuturesBito
    ? "FONDS-ZUSAMMENSETZUNG (FUTURES & COLLATERAL)"
    : `TOP ${holdings.length || 10} BETEILIGUNGEN`;

  document.getElementById("holdings-concentration-tag").textContent = isFuturesBito
    ? `EXPOSURE: ${top10Pct.toFixed(2).replace(".", ",")} %`
    : `TOP-${holdings.length} ANTEIL: ${top10Pct.toFixed(2).replace(".", ",")} %`;

  document.getElementById("holdings-summary-fill").style.width = `${Math.max(
    0,
    Math.min(100, top10Pct)
  )}%`;

  const remaining = Math.max(0, 100 - top10Pct);
  document.getElementById("holdings-caption").textContent = isFuturesBito
    ? "BITO bildet Bitcoin-Exposure über regulierte CME-/Coinbase-Futures und Swaps ab, besichert durch Geldmarkt-Collateral (IQMM) und Cash."
    : `Die Top ${holdings.length} Einzelpositionen machen ${top10Pct
        .toFixed(2)
        .replace(".", ",")} % des Portfolios aus; ${remaining
        .toFixed(2)
        .replace(".", ",")} % verteilen sich auf weitere Positionen.`;

  const thead = document.getElementById("holdings-thead");
  const tbody = document.getElementById("holdings-tbody");

  if (!holdings.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty-state">KEINE BETEILIGUNGSDATEN VERFÜGBAR.</td></tr>`;
  } else if (isFuturesBito) {
    thead.innerHTML = `
      <tr>
        <th>#</th>
        <th>TICKER</th>
        <th>INSTRUMENT / BESCHREIBUNG</th>
        <th>EXPOSURE / WERT</th>
        <th>GEWICHTUNG</th>
      </tr>
    `;
    tbody.innerHTML = holdings
      .map((h, idx) => {
        const w = h.weightPct;
        const barWidth = w != null ? Math.min(100, (w / maxHoldingPct) * 100) : 0;
        const valText = h.exposureValue ? `$${h.exposureValue}` : h.marketValue || "—";
        const weightLabel = w != null ? `${w.toFixed(2).replace(".", ",")} %` : "COLLATERAL";
        return `
          <tr>
            <td class="rank-cell">${pad2(idx + 1)}</td>
            <td><span class="holding-symbol">${escapeHtml(h.symbol)}</span></td>
            <td class="holding-name">${escapeHtml(h.name)}</td>
            <td class="mono-value">${escapeHtml(valText)}</td>
            <td class="weight-cell">
              <div class="weight-wrap">
                <span class="mono-value">${weightLabel}</span>
                <div class="weight-track" aria-hidden="true">
                  <div class="weight-bar" style="width:${barWidth}%"></div>
                </div>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  } else {
    thead.innerHTML = `
      <tr>
        <th>#</th>
        <th>TICKER</th>
        <th>POSITION / UNTERNEHMEN</th>
        <th>ANTEIL</th>
      </tr>
    `;
    tbody.innerHTML = holdings
      .map((h, idx) => {
        const w = h.weightPct ?? 0;
        const barWidth = Math.min(100, (w / maxHoldingPct) * 100);
        return `
          <tr>
            <td class="rank-cell">${pad2(idx + 1)}</td>
            <td><span class="holding-symbol">${escapeHtml(h.symbol)}</span></td>
            <td class="holding-name">${escapeHtml(h.name)}</td>
            <td class="weight-cell">
              <div class="weight-wrap">
                <span class="mono-value">${w.toFixed(2).replace(".", ",")} %</span>
                <div class="weight-track" aria-hidden="true">
                  <div class="weight-bar" style="width:${barWidth}%"></div>
                </div>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  const sectorsContainer = document.getElementById("sector-bars");
  const sectors = comp.sectors ?? [];
  if (sectors.length > 0) {
    document.getElementById("sectors-title").textContent = "SEKTOR-GEWICHTUNG";
    document.getElementById("sectors-tag").textContent = `${sectors.length} SEKTOREN`;
    const maxSec = Math.max(...sectors.map((s) => s.weightPct), 1);
    sectorsContainer.innerHTML = sectors
      .map((sec) => {
        const label = SECTOR_LABELS_DE[sec.key] || sec.key;
        const widthPct = Math.min(100, (sec.weightPct / maxSec) * 100);
        return `
          <div class="sector-row">
            <div class="sector-head">
              <span class="sector-name">${escapeHtml(label)}</span>
              <span class="mono-value">${sec.weightPct.toFixed(2).replace(".", ",")} %</span>
            </div>
            <div class="sector-track" aria-hidden="true">
              <div class="sector-fill" style="width:${widthPct}%"></div>
            </div>
          </div>
        `;
      })
      .join("");
  } else {
    document.getElementById("sectors-title").textContent = "ASSET-ALLOKATION";
    document.getElementById("sectors-tag").textContent = "DERIVATE & CASH";
    const alloc = comp.assetAllocation || {};
    const rows = [
      { label: "Futures / Sonstige Derivate", pct: alloc.otherPct ?? 0 },
      { label: "Cash & Geldmarkt-Collateral", pct: alloc.cashPct ?? 0 },
      { label: "Anleihen / Treasuries", pct: alloc.bondPct ?? 0 },
      { label: "Aktien", pct: alloc.stockPct ?? 0 },
    ].filter((r) => r.pct > 0);

    if (!rows.length) {
      sectorsContainer.innerHTML = `<div class="empty-state">KEINE SEKTOR-AUFSCHLÜSSELUNG VERFÜGBAR.</div>`;
    } else {
      const maxAlloc = Math.max(...rows.map((r) => r.pct), 1);
      sectorsContainer.innerHTML = rows
        .map((r) => {
          const widthPct = Math.min(100, (r.pct / maxAlloc) * 100);
          return `
            <div class="sector-row">
              <div class="sector-head">
                <span class="sector-name">${escapeHtml(r.label)}</span>
                <span class="mono-value">${r.pct.toFixed(2).replace(".", ",")} %</span>
              </div>
              <div class="sector-track" aria-hidden="true">
                <div class="sector-fill" style="width:${widthPct}%"></div>
              </div>
            </div>
          `;
        })
        .join("");
    }
  }
}

const MARKET_CACHE_KEY = "stocks_market_cache_v1";
const CLIENT_CACHE_TTL_MS = 5 * 60 * 1000;

async function loadDetailMarketData() {
  try {
    const raw = localStorage.getItem(MARKET_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.payload && Date.now() - parsed.savedAt < CLIENT_CACHE_TTL_MS) {
        return parsed.payload;
      }
    }
  } catch {
    // Ignore storage errors
  }

  let res;
  try {
    res = await fetch(`./api/market-data?t=${Date.now()}`);
  } catch {
    res = null;
  }
  if (!res || !res.ok) {
    res = await fetch(`./data/market-data.json?t=${Date.now()}`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const payload = await res.json();
  try {
    localStorage.setItem(
      MARKET_CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), payload })
    );
  } catch {
    // Ignore quota errors
  }
  return payload;
}

async function init() {
  try {
    const data = await loadDetailMarketData();
    const symbol = resolveTargetSymbol(data.symbols);
    const ticker = data.tickers[symbol];

    updateDetailTimestamp(data.generatedAt);
    setInterval(() => updateDetailTimestamp(data.generatedAt), 15000);

    renderHero(ticker);
    renderComposition(ticker);
  } catch (err) {
    document.getElementById("detail-updated").textContent = `FEHLER: ${err.message}`;
    document.getElementById("detail-name").textContent =
      "Zusammensetzung konnte nicht geladen werden.";
  }
}

init();
