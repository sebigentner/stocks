import { PriceChart, TICKER_COLORS, drawSparkline } from "./chart.js";

const TIMEFRAME_LABELS = {
  gesamt: "GESAMT",
  ytd: "YTD",
  "3m": "3 MONATE",
  "1m": "1 MONAT",
  "1w": "1 WOCHE",
};

const OFFICIAL_PRODUCTS = {
  BITO: {
    issuer: "PROSHARES",
    url: "https://www.proshares.com/our-etfs/strategic/bito",
  },
  IEFA: {
    issuer: "ISHARES",
    url: "https://www.ishares.com/us/products/239623/ishares-core-msci-eafe-etf",
  },
  IEMG: {
    issuer: "ISHARES",
    url: "https://www.ishares.com/us/products/244051/ishares-core-msci-emerging-markets-etf",
  },
  QQQ: {
    issuer: "INVESCO",
    url: "https://www.invesco.com/qqq-etf/en/home.html",
  },
};

const state = {
  data: null,
  activeSymbol: "QQQ",
  timeframe: "3m",
  compareMode: false,
  newsFilter: "ALL",
  alignedCompare: null,
};

let chart = null;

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

function formatGermanDate(unixSec, withTime = false) {
  const d = new Date(unixSec * 1000);
  const dateStr = `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
  if (!withTime) return dateStr;
  return `${dateStr} · ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatIsoToGerman(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} · ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}`;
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

function formatVolume(vol) {
  if (!vol) return "—";
  if (vol >= 1e9) return `${(vol / 1e9).toFixed(2).replace(".", ",")} Mrd.`;
  if (vol >= 1e6) return `${(vol / 1e6).toFixed(2).replace(".", ",")} Mio.`;
  return vol.toLocaleString("de-DE");
}

function buildAlignedComparison(timeframe) {
  const symbols = state.data.symbols;
  // Determine latest common start timestamp so multi-ETF % comparison shares the same baseline
  let commonStart = 0;
  for (const sym of symbols) {
    const pts = state.data.tickers[sym]?.series?.[timeframe] ?? [];
    if (pts.length) {
      commonStart = Math.max(commonStart, pts[0].t);
    }
  }

  // Use the reference series with points >= commonStart (shortest length after commonStart)
  let baseSeries = null;
  for (const sym of symbols) {
    const filtered = (state.data.tickers[sym]?.series?.[timeframe] ?? []).filter(
      (p) => p.t >= commonStart
    );
    if (!baseSeries || (filtered.length > 1 && filtered.length < baseSeries.length)) {
      baseSeries = filtered;
    }
  }
  if (!baseSeries || baseSeries.length < 2) return {};

  const aligned = {};
  for (const sym of symbols) {
    const raw = state.data.tickers[sym]?.series?.[timeframe] ?? [];
    if (!raw.length) continue;

    // Nearest point lookup by timestamp
    let rIdx = 0;
    const mapped = baseSeries.map((refPt) => {
      while (
        rIdx + 1 < raw.length &&
        Math.abs(raw[rIdx + 1].t - refPt.t) <= Math.abs(raw[rIdx].t - refPt.t)
      ) {
        rIdx += 1;
      }
      return { t: refPt.t, c: raw[rIdx].c };
    });

    const baseVal = mapped[0].c || 1;
    aligned[sym] = mapped.map((pt) => ({
      t: pt.t,
      c: pt.c,
      pct: ((pt.c - baseVal) / baseVal) * 100,
    }));
  }
  return aligned;
}

function renderTickerStrip() {
  const strip = document.getElementById("ticker-strip");
  strip.innerHTML = "";

  for (const sym of state.data.symbols) {
    const t = state.data.tickers[sym];
    const pStats = t.periodStats[state.timeframe];
    const isDayGain = t.dayChangePct >= 0;
    const isPeriodGain = pStats.changePct >= 0;

    const product = {
      issuer: t.issuer ? t.issuer.toUpperCase() : OFFICIAL_PRODUCTS[sym]?.issuer || "ETF",
      url: safeHttpUrl(t.officialUrl || OFFICIAL_PRODUCTS[sym]?.url || "#"),
    };

    const card = document.createElement("div");
    card.setAttribute("role", "button");
    card.tabIndex = 0;
    card.className = `ticker-card${sym === state.activeSymbol ? " is-selected" : ""}`;
    card.setAttribute("aria-pressed", sym === state.activeSymbol ? "true" : "false");
    card.innerHTML = `
      <div class="card-top">
        <div>
          <div class="card-symbol-row">
            <div class="card-symbol">${escapeHtml(t.symbol)}</div>
            <a
              class="card-official-link"
              href="${escapeHtml(product.url)}"
              target="_blank"
              rel="noopener noreferrer"
              title="Offizielle Produktseite bei ${escapeHtml(product.issuer)} öffnen"
            >
              ${escapeHtml(product.issuer)} ↗
            </a>
          </div>
          <div class="card-category">${escapeHtml(t.category)}</div>
        </div>
        <span class="delta-pill ${isDayGain ? "is-gain" : "is-loss"}">
          ${formatSigned(t.dayChangePct, " %")}
        </span>
      </div>
      <div class="card-middle">
        <div>
          <div class="card-price">${formatPrice(t.price)}</div>
          <div class="card-subdelta">
            ${TIMEFRAME_LABELS[state.timeframe]}:
            <strong class="${isPeriodGain ? "is-gain" : "is-loss"}">
              ${formatSigned(pStats.changePct, " %")}
            </strong>
          </div>
          <a
            class="card-detail-link"
            href="./${encodeURIComponent(t.symbol.toLowerCase())}.html"
            title="Zusammensetzung & Top 10 Beteiligungen für ${escapeHtml(t.symbol)} öffnen"
          >
            ZUSAMMENSETZUNG →
          </a>
        </div>
        <canvas class="sparkline-canvas" aria-hidden="true"></canvas>
      </div>
    `;

    card.querySelector(".card-official-link").addEventListener("click", (e) => {
      e.stopPropagation();
    });
    card.querySelector(".card-detail-link").addEventListener("click", (e) => {
      e.stopPropagation();
    });

    const selectCard = () => {
      state.activeSymbol = sym;
      state.compareMode = false;
      renderAll();
    };

    card.addEventListener("click", selectCard);
    card.addEventListener("keydown", (e) => {
      if (e.target !== card) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectCard();
      }
    });

    strip.appendChild(card);
    const sparkCanvas = card.querySelector("canvas");
    drawSparkline(sparkCanvas, t.series[state.timeframe], isPeriodGain);
  }
}

function renderHeroAndStats() {
  const t = state.data.tickers[state.activeSymbol];
  const pStats = t.periodStats[state.timeframe];

  const product = {
    issuer: t.issuer ? t.issuer.toUpperCase() : OFFICIAL_PRODUCTS[t.symbol]?.issuer || "ETF",
    url: safeHttpUrl(t.officialUrl || OFFICIAL_PRODUCTS[t.symbol]?.url || "#"),
  };

  document.getElementById("active-symbol").textContent = t.symbol;
  document.getElementById("active-exchange").textContent = t.exchange;
  document.getElementById("active-category").textContent = t.category;
  const detailBtn = document.getElementById("active-detail-link");
  detailBtn.href = `./${encodeURIComponent(t.symbol.toLowerCase())}.html`;
  const officialBadge = document.getElementById("active-official-link");
  officialBadge.href = product.url;
  officialBadge.textContent = `${product.issuer} ↗`;
  officialBadge.title = `Offizielle Produktseite (${t.symbol}) bei ${product.issuer} öffnen`;

  const nameLink = document.getElementById("active-name-link");
  nameLink.href = product.url;
  nameLink.title = `Offizielle Produktseite (${t.symbol}) öffnen`;
  document.getElementById("active-hover-tag").textContent = `${product.issuer} PRODUKTSEITE ↗`;
  document.getElementById("active-name").textContent = t.name;
  document.getElementById("active-currency").textContent = t.currency;
  document.getElementById("active-price").textContent = formatPrice(t.price);

  const dayEl = document.getElementById("active-day-delta");
  dayEl.className = `delta-value ${t.dayChangeAbs >= 0 ? "is-gain" : "is-loss"}`;
  dayEl.textContent = `${formatSigned(t.dayChangeAbs, " $")} (${formatSigned(t.dayChangePct, " %")})`;

  document.getElementById("period-delta-label").textContent =
    `ZEITRAUM [${TIMEFRAME_LABELS[state.timeframe]}]`;
  const periodEl = document.getElementById("active-period-delta");
  periodEl.className = `delta-value ${pStats.changeAbs >= 0 ? "is-gain" : "is-loss"}`;
  periodEl.textContent = `${formatSigned(pStats.changeAbs, " $")} (${formatSigned(
    pStats.changePct,
    " %"
  )})`;

  // Key stats
  document.getElementById("stat-prev-close").textContent = formatPrice(t.previousClose);
  document.getElementById("stat-day-range").textContent =
    `${formatPrice(t.dayLow)} – ${formatPrice(t.dayHigh)}`;
  document.getElementById("stat-period-range").textContent =
    `${formatPrice(pStats.low)} – ${formatPrice(pStats.high)}`;
  document.getElementById("stat-volume").textContent = formatVolume(t.volume);

  const low52 = t.fiftyTwoWeekLow;
  const high52 = t.fiftyTwoWeekHigh;
  const span52 = high52 - low52 || 1;
  const pct52 = Math.max(0, Math.min(100, ((t.price - low52) / span52) * 100));
  document.getElementById("stat-52w-text").textContent =
    `${formatPrice(low52)} — ${formatPrice(t.price)} (${pct52.toFixed(0)}%) — ${formatPrice(high52)}`;
  document.getElementById("stat-52w-fill").style.width = `${pct52}%`;
  document.getElementById("stat-52w-marker").style.left = `${pct52}%`;
}

function updateHud(hoverIdx) {
  const t = state.data.tickers[state.activeSymbol];
  const points = t.series[state.timeframe] ?? [];
  const withTime = state.timeframe === "1w";

  if (state.compareMode && state.alignedCompare) {
    const syms = Object.keys(state.alignedCompare);
    if (!syms.length) return;
    const refPts = state.alignedCompare[syms[0]];
    const idx = hoverIdx !== null ? hoverIdx : refPts.length - 1;
    const pt = refPts[idx];
    document.getElementById("hud-date").textContent = formatGermanDate(pt.t, withTime);
    document.getElementById("hud-price-label").textContent = "FOKUS (" + state.activeSymbol + ")";
    const activePt = state.alignedCompare[state.activeSymbol]?.[idx];
    document.getElementById("hud-price").textContent = activePt ? formatPrice(activePt.c) : "—";
    document.getElementById("hud-delta").textContent = activePt
      ? formatSigned(activePt.pct, " %")
      : "—";
    document.getElementById("hud-range").textContent = syms
      .map((s) => `${s} ${formatSigned(state.alignedCompare[s][idx].pct, "%", 1)}`)
      .join(" · ");
    return;
  }

  if (!points.length) return;
  const idx = hoverIdx !== null ? hoverIdx : points.length - 1;
  const pt = points[idx];
  const startPrice = points[0].c;
  const deltaAbs = pt.c - startPrice;
  const deltaPct = startPrice ? (deltaAbs / startPrice) * 100 : 0;

  document.getElementById("hud-date").textContent = formatGermanDate(pt.t, withTime);
  document.getElementById("hud-price-label").textContent = "KURS";
  document.getElementById("hud-price").textContent = formatPrice(pt.c);
  const hudDelta = document.getElementById("hud-delta");
  hudDelta.className = `mono-value ${deltaAbs >= 0 ? "is-gain" : "is-loss"}`;
  hudDelta.textContent = `${formatSigned(deltaAbs, " $")} (${formatSigned(deltaPct, " %")})`;
  document.getElementById("hud-range").textContent =
    `${formatPrice(pt.l)} – ${formatPrice(pt.h)}`;
}

function renderChart() {
  const legendEl = document.getElementById("compare-legend");
  const compareBtn = document.getElementById("btn-compare");
  compareBtn.setAttribute("aria-pressed", state.compareMode ? "true" : "false");

  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.tf === state.timeframe);
  });

  if (state.compareMode) {
    state.alignedCompare = buildAlignedComparison(state.timeframe);
    const palette = TICKER_COLORS;
    legendEl.hidden = false;
    legendEl.innerHTML = Object.keys(state.alignedCompare)
      .map((sym) => {
        const pts = state.alignedCompare[sym];
        const endPct = pts.length ? pts[pts.length - 1].pct : 0;
        const startDate = pts.length ? formatGermanDate(pts[0].t, state.timeframe === "1w") : "";
        return `
          <span class="legend-item" title="Vergleich ab ${startDate}">
            <span class="legend-swatch" style="background:${palette[sym]}"></span>
            <span>${sym} (${formatSigned(endPct, " %")})</span>
          </span>
        `;
      })
      .join("");

    chart.setState({
      compareMode: true,
      alignedSeries: state.alignedCompare,
      timeframe: state.timeframe,
      formatDate: formatGermanDate,
      formatPrice,
    });
  } else {
    state.alignedCompare = null;
    legendEl.hidden = true;
    legendEl.innerHTML = "";
    const t = state.data.tickers[state.activeSymbol];
    chart.setState({
      compareMode: false,
      points: t.series[state.timeframe],
      timeframe: state.timeframe,
      formatDate: formatGermanDate,
      formatPrice,
    });
  }

  updateHud(null);
}

function renderMatrix() {
  const tbody = document.getElementById("matrix-body");
  const cols = ["1w", "1m", "3m", "ytd", "gesamt"];
  tbody.innerHTML = "";

  for (const sym of state.data.symbols) {
    const t = state.data.tickers[sym];
    const tr = document.createElement("tr");
    if (sym === state.activeSymbol) tr.className = "is-row-active";

    const cells = [
      `<td><button type="button" class="matrix-cell-btn" data-sym="${sym}" data-tf="${state.timeframe}">${sym}</button></td>`,
      `<td class="${t.dayChangePct >= 0 ? "is-gain" : "is-loss"}">${formatSigned(t.dayChangePct, "%", 2)}</td>`,
    ];

    for (const tf of cols) {
      const pct = t.periodStats[tf]?.changePct ?? 0;
      cells.push(
        `<td class="${pct >= 0 ? "is-gain" : "is-loss"}">
          <button type="button" class="matrix-cell-btn" data-sym="${sym}" data-tf="${tf}">
            ${formatSigned(pct, "%", 1)}
          </button>
        </td>`
      );
    }

    tr.innerHTML = cells.join("");
    tbody.appendChild(tr);
  }

  tbody.querySelectorAll(".matrix-cell-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeSymbol = btn.dataset.sym;
      state.timeframe = btn.dataset.tf;
      state.compareMode = false;
      renderAll();
    });
  });
}

function renderNews() {
  document.querySelectorAll("#news-filters .mini-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.news === state.newsFilter);
  });

  const filtered = state.data.news.filter((item) => {
    if (state.newsFilter === "ALL") return true;
    return (
      item.symbol === state.newsFilter ||
      (Array.isArray(item.relatedTickers) && item.relatedTickers.includes(state.newsFilter))
    );
  });

  document.getElementById("news-count").textContent = `${filtered.length} MELDUNGEN`;
  const list = document.getElementById("news-list");

  if (!filtered.length) {
    list.innerHTML = `<div class="empty-state">KEINE NEWS FÜR DIESEN FILTER GEFUNDEN.</div>`;
    return;
  }

  list.innerHTML = filtered
    .slice(0, 20)
    .map(
      (item) => `
      <a class="news-card" href="${escapeHtml(safeHttpUrl(item.link))}" target="_blank" rel="noopener noreferrer">
        <div class="news-meta">
          <span class="news-ticker">${escapeHtml(item.symbol)}</span>
          <span>${escapeHtml(formatGermanDate(item.publishedAt, true))}</span>
        </div>
        <h3 class="news-title">${escapeHtml(item.title)}</h3>
        <div class="news-publisher">
          <span>${escapeHtml(item.publisher)}</span>
          <span aria-hidden="true">↗</span>
        </div>
      </a>
    `
    )
    .join("");
}

function renderAll() {
  renderTickerStrip();
  renderHeroAndStats();
  renderChart();
  renderMatrix();
  renderNews();
}

async function loadData(bustCache = false) {
  const statusEl = document.getElementById("last-updated");
  statusEl.textContent = "SYNCHRONISIERE…";
  const url = bustCache ? `./data/market-data.json?t=${Date.now()}` : "./data/market-data.json";
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  state.data = await res.json();
  statusEl.textContent = `${formatIsoToGerman(state.data.generatedAt)} UHR`;
  renderAll();
  return state.data;
}

let activeSyncRunId = 0;

function sleepMs(ms) {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  return new Promise((resolve) => setTimeout(resolve, reducedMotion ? 0 : ms));
}

function formatTerminalTime() {
  const now = new Date();
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
}

function appendTerminalLine(logEl, kind, tag, text, withCursor = false) {
  logEl.querySelectorAll(".hacker-cursor").forEach((c) => c.remove());

  const li = document.createElement("li");
  li.className = `hacker-line is-${kind}`;

  const tsSpan = document.createElement("span");
  tsSpan.className = "hacker-line-ts";
  tsSpan.textContent = `[${formatTerminalTime()}]`;

  const tagSpan = document.createElement("span");
  tagSpan.className = "hacker-line-tag";
  tagSpan.textContent = tag;

  const textSpan = document.createElement("span");
  textSpan.className = "hacker-line-text";
  textSpan.textContent = text;

  if (withCursor) {
    const cursor = document.createElement("span");
    cursor.className = "hacker-cursor";
    cursor.setAttribute("aria-hidden", "true");
    textSpan.appendChild(cursor);
  }

  li.append(tsSpan, tagSpan, textSpan);
  logEl.appendChild(li);
  logEl.scrollTop = logEl.scrollHeight;
}

const GH_REPO = "sebigentner/stocks";
const GH_WORKFLOW = "deploy-pages.yml";
const PAT_STORAGE_KEY = "stocks_gh_pat";

function getStoredPat() {
  try {
    return localStorage.getItem(PAT_STORAGE_KEY)?.trim() || "";
  } catch {
    return "";
  }
}

function updatePatBarUi() {
  const input = document.getElementById("pat-input");
  const clearBtn = document.getElementById("btn-pat-clear");
  const pat = getStoredPat();
  if (!input || !clearBtn) return;
  if (pat) {
    input.value = "";
    input.placeholder = "PAT aktiv (gespeichert in localStorage)";
    clearBtn.hidden = false;
  } else {
    input.placeholder = "github_pat_... (nur lokal im Browser)";
    clearBtn.hidden = true;
  }
}

async function triggerAndWaitWorkflow(pat, logEl, runId, setProgress) {
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${pat}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const startedAt = Date.now() - 15000;

  const dispatchRes = await fetch(
    `https://api.github.com/repos/${GH_REPO}/actions/workflows/${GH_WORKFLOW}/dispatches`,
    {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main" }),
    }
  );
  if (!dispatchRes.ok) {
    throw new Error(`GitHub Dispatch HTTP ${dispatchRes.status}`);
  }
  appendTerminalLine(logEl, "ok", "[OK]", "workflow_dispatch akzeptiert (204)", true);
  setProgress(30);

  let targetRun = null;
  let lastStatus = "";
  for (let attempt = 0; attempt < 45; attempt += 1) {
    await sleepMs(2500);
    if (runId !== activeSyncRunId) return null;

    const runsRes = await fetch(
      `https://api.github.com/repos/${GH_REPO}/actions/workflows/${GH_WORKFLOW}/runs?event=workflow_dispatch&per_page=5`,
      { headers }
    );
    if (!runsRes.ok) {
      throw new Error(`Actions Poll HTTP ${runsRes.status}`);
    }
    const runsData = await runsRes.json();
    const candidate = (runsData.workflow_runs || []).find(
      (r) => new Date(r.created_at).getTime() >= startedAt
    );

    if (candidate) {
      targetRun = candidate;
      const stateLabel = candidate.conclusion
        ? `${candidate.status}:${candidate.conclusion}`
        : candidate.status;
      if (stateLabel !== lastStatus) {
        lastStatus = stateLabel;
        appendTerminalLine(
          logEl,
          candidate.status === "completed" ? "ok" : "step",
          "[CI]",
          `run #${candidate.run_number ?? candidate.id} -> ${stateLabel}`,
          true
        );
      }
      if (candidate.status === "in_progress") setProgress(55);
      if (candidate.status === "completed") {
        if (candidate.conclusion !== "success") {
          throw new Error(`Workflow beendet mit ${candidate.conclusion}`);
        }
        setProgress(75);
        return candidate;
      }
    }
  }
  throw new Error("Workflow-Timeout (>110s)");
}

async function runHackerSyncSequence() {
  const runId = ++activeSyncRunId;
  const logEl = document.getElementById("sync-terminal-log");
  const progressFill = document.getElementById("sync-progress-fill");
  const progressText = document.getElementById("sync-progress-text");
  const statusPill = document.getElementById("sync-overall-status");
  const pat = getStoredPat();

  logEl.innerHTML = "";
  progressFill.style.width = "0%";
  progressText.textContent = "0%";
  statusPill.classList.remove("is-error");
  statusPill.textContent = "[ SYNCING… ]";

  const setProgress = (pct) => {
    progressFill.style.width = `${pct}%`;
    progressText.textContent = `${pct}%`;
  };

  try {
    const epoch = Date.now();
    appendTerminalLine(
      logEl,
      "cmd",
      "$",
      pat
        ? `./sync_daemon.sh --mode=repo-push --target=${GH_REPO}`
        : `./sync_daemon.sh --mode=snapshot --bust=${epoch}`,
      true
    );
    await sleepMs(140);
    if (runId !== activeSyncRunId) return;

    let dataUrl = `./data/market-data.json?t=${epoch}`;
    let fetchOptions = {};
    if (pat) {
      appendTerminalLine(logEl, "step", "[01/05]", `DISPATCH ${GH_WORKFLOW} (ref=main)`, true);
      setProgress(15);
      await triggerAndWaitWorkflow(pat, logEl, runId, setProgress);
      if (runId !== activeSyncRunId) return;
      dataUrl = `https://api.github.com/repos/${GH_REPO}/contents/data/market-data.json?ref=main&t=${Date.now()}`;
      fetchOptions = {
        headers: {
          Accept: "application/vnd.github.raw+json",
          Authorization: `Bearer ${pat}`,
          "X-GitHub-Api-Version": "2022-11-28",
        },
      };
      appendTerminalLine(logEl, "step", "[02/05]", "FETCH  GitHub API contents/data/market-data.json", true);
    } else {
      appendTerminalLine(logEl, "step", "[01/05]", `INIT   cache-buster ?t=${epoch}`, true);
      setProgress(15);
      await sleepMs(160);
      if (runId !== activeSyncRunId) return;
      appendTerminalLine(logEl, "step", "[02/05]", "FETCH  GET ./data/market-data.json", true);
      setProgress(40);
    }

    const t0 = performance.now();
    const res = await fetch(dataUrl, fetchOptions);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const payload = await res.json();
    const fetchMs = Math.round(performance.now() - t0);
    if (runId !== activeSyncRunId) return;
    appendTerminalLine(
      logEl,
      "ok",
      "[OK]",
      `200 (${fetchMs} ms) · ${payload.source ?? "Yahoo Finance"}`,
      true
    );

    const symbols = Array.isArray(payload.symbols) ? payload.symbols : [];
    const totalNews = Array.isArray(payload.news) ? payload.news.length : 0;
    const totalPoints = symbols.reduce(
      (sum, sym) => sum + (payload.tickers?.[sym]?.series?.gesamt?.length ?? 0),
      0
    );
    appendTerminalLine(
      logEl,
      "step",
      "[03/05]",
      `VERIFY ${symbols.length} ETFs · ${totalPoints} pts · ${totalNews} news`,
      true
    );
    setProgress(82);
    await sleepMs(160);
    if (runId !== activeSyncRunId) return;

    state.data = payload;
    document.getElementById("last-updated").textContent = `${formatIsoToGerman(payload.generatedAt)} UHR`;
    renderAll();
    appendTerminalLine(
      logEl,
      "step",
      "[04/05]",
      `RENDER strip · sparklines · chart · matrix · news (${state.activeSymbol}/${state.timeframe.toUpperCase()})`,
      true
    );
    setProgress(94);
    await sleepMs(140);
    if (runId !== activeSyncRunId) return;

    appendTerminalLine(
      logEl,
      "ok",
      "[05/05]",
      pat
        ? `READY  repo + UI synced (${formatIsoToGerman(payload.generatedAt)})`
        : `READY  stand ${formatIsoToGerman(payload.generatedAt)} (für Repo-Commit GH_PAT setzen)`,
      true
    );
    setProgress(100);
    statusPill.textContent = "[ SYNC OK ]";
  } catch (err) {
    if (runId !== activeSyncRunId) return;
    document.getElementById("last-updated").textContent = `FEHLER (${err.message})`;
    statusPill.classList.add("is-error");
    statusPill.textContent = "[ SYNC FEHLER ]";
    appendTerminalLine(logEl, "err", "[ERR]", err.message, true);
  }
}

function wireSyncDialog() {
  const dialog = document.getElementById("sync-dialog");
  if (!dialog) return;

  updatePatBarUi();

  document.getElementById("btn-pat-save")?.addEventListener("click", () => {
    const input = document.getElementById("pat-input");
    const val = input?.value?.trim();
    if (!val) return;
    localStorage.setItem(PAT_STORAGE_KEY, val);
    updatePatBarUi();
  });

  document.getElementById("btn-pat-clear")?.addEventListener("click", () => {
    localStorage.removeItem(PAT_STORAGE_KEY);
    updatePatBarUi();
  });

  // Fallback for browsers without <dialog closedby="any"> support
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    let pressedOutside = false;
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dialog.addEventListener("pointerdown", (e) => {
      pressedOutside = isOutside(e);
    });
    dialog.addEventListener("pointerup", (e) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
    });
  }

  dialog.addEventListener("close", () => {
    dialog.returnValue = "";
  });

  document.getElementById("btn-sync-rerun")?.addEventListener("click", () => {
    runHackerSyncSequence();
  });
}

function wireControls() {
  wireSyncDialog();

  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.timeframe = btn.dataset.tf;
      renderAll();
    });
  });

  document.getElementById("btn-compare").addEventListener("click", () => {
    state.compareMode = !state.compareMode;
    renderChart();
  });

  document.querySelectorAll("#news-filters .mini-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.newsFilter = btn.dataset.news;
      renderNews();
    });
  });

  document.getElementById("btn-refresh").addEventListener("click", () => {
    const dialog = document.getElementById("sync-dialog");
    if (dialog && typeof dialog.showModal === "function") {
      if (!dialog.open) {
        dialog.showModal();
      }
      runHackerSyncSequence();
    } else {
      loadData(true).catch((err) => {
        document.getElementById("last-updated").textContent = `FEHLER (${err.message})`;
      });
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    const key = e.key.toLowerCase();
    const symMap = { 1: "BITO", 2: "IEFA", 3: "IEMG", 4: "QQQ" };
    const tfMap = { g: "gesamt", y: "ytd", d: "3m", m: "1m", w: "1w" };

    if (symMap[key]) {
      state.activeSymbol = symMap[key];
      state.compareMode = false;
      renderAll();
    } else if (tfMap[key]) {
      state.timeframe = tfMap[key];
      renderAll();
    } else if (key === "v") {
      state.compareMode = !state.compareMode;
      renderChart();
    }
  });
}

async function init() {
  chart = new PriceChart(document.getElementById("price-chart"), updateHud);
  wireControls();
  try {
    await loadData(false);
  } catch (err) {
    document.getElementById("last-updated").textContent = `FEHLER: ${err.message}`;
    document.getElementById("active-name").textContent =
      "Marktdaten konnten nicht geladen werden.";
  }
}

init();
