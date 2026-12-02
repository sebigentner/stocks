/**
 * High-DPI Canvas chart & sparkline engine for KRYO.ETF.
 */

export const TICKER_COLORS = {
  BITO: "#0047ff",
  IEFA: "#007799",
  IEMG: "#6d28d9",
  QQQ: "#0f172a",
};

export const TICKER_COLORS_DARK = {
  BITO: "#38bdf8",
  IEFA: "#2dd4bf",
  IEMG: "#a78bfa",
  QQQ: "#f8fafc",
};

function readCssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function drawSparkline(canvas, points, isPositive) {
  if (!canvas || !points || points.length < 2) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(rect.width || 96, 60);
  const height = Math.max(rect.height || 34, 24);

  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  const values = points.map((p) => p.c);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  const pad = 3;
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;

  const color = isPositive ? readCssVar("--gain") : readCssVar("--loss");
  ctx.beginPath();
  values.forEach((val, idx) => {
    const x = pad + (idx / (values.length - 1)) * plotW;
    const y = pad + plotH - ((val - min) / span) * plotH;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const lastX = pad + plotW;
  const lastY = pad + plotH - ((values[values.length - 1] - min) / span) * plotH;
  ctx.fillStyle = color;
  ctx.fillRect(lastX - 2, lastY - 2, 4, 4);
}

export class PriceChart {
  constructor(canvas, onHover) {
    this.canvas = canvas;
    this.onHover = onHover;
    this.hoverIndex = null;
    this.state = null;

    this._handleMove = this._handleMove.bind(this);
    this._handleLeave = this._handleLeave.bind(this);
    this._handleResize = this._handleResize.bind(this);

    canvas.addEventListener("mousemove", this._handleMove);
    canvas.addEventListener("mouseleave", this._handleLeave);
    canvas.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches[0]) {
          this._handleMove(e.touches[0]);
        }
      },
      { passive: true }
    );
    canvas.addEventListener("touchend", this._handleLeave);
    window.addEventListener("resize", this._handleResize);
  }

  setState(nextState) {
    this.state = nextState;
    this.hoverIndex = null;
    this.render();
  }

  _handleResize() {
    if (this.state) this.render();
  }

  _handleMove(evt) {
    if (!this.state || !this._layout) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = evt.clientX - rect.left;
    const { padLeft, plotW, count } = this._layout;
    if (count < 2) return;

    const clamped = Math.max(0, Math.min(plotW, x - padLeft));
    const idx = Math.round((clamped / plotW) * (count - 1));
    if (idx !== this.hoverIndex) {
      this.hoverIndex = idx;
      this.render();
      this.onHover?.(idx);
    }
  }

  _handleLeave() {
    if (this.hoverIndex !== null) {
      this.hoverIndex = null;
      this.render();
      this.onHover?.(null);
    }
  }

  render() {
    if (!this.state) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(rect.width, 280);
    const height = Math.max(rect.height, 200);

    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    const ctx = this.canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    if (this.state.compareMode) {
      this._renderCompare(ctx, width, height);
    } else {
      this._renderSingle(ctx, width, height);
    }
  }

  _renderSingle(ctx, width, height) {
    const { points, timeframe, formatDate, formatPrice } = this.state;
    if (!points || points.length < 2) return;

    const padLeft = 10;
    const padRight = 72;
    const padTop = 18;
    const padBottom = 28;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    this._layout = { padLeft, plotW, count: points.length };

    const closes = points.map((p) => p.c);
    const minVal = Math.min(...closes);
    const maxVal = Math.max(...closes);
    const padding = (maxVal - minVal) * 0.08 || maxVal * 0.02 || 1;
    const yMin = minVal - padding;
    const yMax = maxVal + padding;
    const ySpan = yMax - yMin || 1;

    const toX = (i) => padLeft + (i / (points.length - 1)) * plotW;
    const toY = (v) => padTop + plotH - ((v - yMin) / ySpan) * plotH;

    const hairline = readCssVar("--border-hairline");
    const muted = readCssVar("--ink-muted");
    const ink = readCssVar("--ink-primary");
    const gain = readCssVar("--gain");
    const loss = readCssVar("--loss");
    const isDark = document.documentElement.getAttribute("data-theme") === "cryo";

    const startVal = closes[0];
    const endVal = closes[closes.length - 1];
    const lineColor = endVal >= startVal ? gain : loss;

    // Horizontal gridlines & right price ticks
    ctx.font = `600 10px ${readCssVar("--font-mono")}`;
    ctx.textBaseline = "middle";
    const steps = 4;
    for (let s = 0; s <= steps; s += 1) {
      const val = yMin + (s / steps) * ySpan;
      const y = Math.round(toY(val)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.strokeStyle = hairline;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = muted;
      ctx.textAlign = "left";
      ctx.fillText(formatPrice(val), padLeft + plotW + 8, y);
    }

    // Period start baseline
    const baseY = Math.round(toY(startVal)) + 0.5;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padLeft, baseY);
    ctx.lineTo(padLeft + plotW, baseY);
    ctx.strokeStyle = muted;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Bottom X-axis labels
    ctx.fillStyle = muted;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const tickCount = Math.min(5, points.length);
    for (let t = 0; t < tickCount; t += 1) {
      const idx = Math.round((t / (tickCount - 1)) * (points.length - 1));
      const x = toX(idx);
      const label = formatDate(points[idx].t, timeframe === "1w");
      if (t === 0) ctx.textAlign = "left";
      else if (t === tickCount - 1) ctx.textAlign = "right";
      else ctx.textAlign = "center";
      ctx.fillText(label, x, padTop + plotH + 8);
    }

    // Translucent cold wash under curve
    const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    grad.addColorStop(
      0,
      endVal >= startVal
        ? isDark
          ? "rgba(34, 197, 94, 0.22)"
          : "rgba(0, 118, 74, 0.16)"
        : isDark
          ? "rgba(244, 63, 94, 0.22)"
          : "rgba(198, 26, 26, 0.16)"
    );
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");

    ctx.beginPath();
    points.forEach((p, idx) => {
      const x = toX(idx);
      const y = toY(p.c);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(toX(points.length - 1), padTop + plotH);
    ctx.lineTo(toX(0), padTop + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Main price line
    ctx.beginPath();
    points.forEach((p, idx) => {
      const x = toX(idx);
      const y = toY(p.c);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Active crosshair or latest endpoint square
    const focusIdx = this.hoverIndex !== null ? this.hoverIndex : points.length - 1;
    const fx = toX(focusIdx);
    const fy = toY(points[focusIdx].c);

    if (this.hoverIndex !== null) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(fx, padTop);
      ctx.lineTo(fx, padTop + plotH);
      ctx.moveTo(padLeft, fy);
      ctx.lineTo(padLeft + plotW, fy);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = lineColor;
    ctx.fillRect(fx - 4, fy - 4, 8, 8);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(fx - 4, fy - 4, 8, 8);
  }

  _renderCompare(ctx, width, height) {
    const { alignedSeries, timeframe, formatDate } = this.state;
    const symbols = Object.keys(alignedSeries);
    if (!symbols.length) return;
    const count = alignedSeries[symbols[0]].length;
    if (count < 2) return;

    const padLeft = 10;
    const padRight = 72;
    const padTop = 18;
    const padBottom = 28;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    this._layout = { padLeft, plotW, count };

    let minPct = 0;
    let maxPct = 0;
    for (const sym of symbols) {
      for (const pt of alignedSeries[sym]) {
        if (pt.pct < minPct) minPct = pt.pct;
        if (pt.pct > maxPct) maxPct = pt.pct;
      }
    }
    const spanPad = (maxPct - minPct) * 0.08 || 2;
    const yMin = minPct - spanPad;
    const yMax = maxPct + spanPad;
    const ySpan = yMax - yMin || 1;

    const toX = (i) => padLeft + (i / (count - 1)) * plotW;
    const toY = (v) => padTop + plotH - ((v - yMin) / ySpan) * plotH;

    const hairline = readCssVar("--border-hairline");
    const muted = readCssVar("--ink-muted");
    const ink = readCssVar("--ink-primary");
    const isDark = document.documentElement.getAttribute("data-theme") === "cryo";
    const palette = isDark ? TICKER_COLORS_DARK : TICKER_COLORS;

    // Gridlines
    ctx.font = `600 10px ${readCssVar("--font-mono")}`;
    ctx.textBaseline = "middle";
    const steps = 4;
    for (let s = 0; s <= steps; s += 1) {
      const val = yMin + (s / steps) * ySpan;
      const y = Math.round(toY(val)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.strokeStyle = hairline;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = muted;
      ctx.textAlign = "left";
      ctx.fillText(`${val >= 0 ? "+" : ""}${val.toFixed(1)}%`, padLeft + plotW + 8, y);
    }

    // 0% baseline
    const zeroY = Math.round(toY(0)) + 0.5;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padLeft, zeroY);
    ctx.lineTo(padLeft + plotW, zeroY);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // X-axis dates
    const refSeries = alignedSeries[symbols[0]];
    ctx.fillStyle = muted;
    ctx.textBaseline = "top";
    const tickCount = Math.min(5, count);
    for (let t = 0; t < tickCount; t += 1) {
      const idx = Math.round((t / (tickCount - 1)) * (count - 1));
      const x = toX(idx);
      const label = formatDate(refSeries[idx].t, timeframe === "1w");
      if (t === 0) ctx.textAlign = "left";
      else if (t === tickCount - 1) ctx.textAlign = "right";
      else ctx.textAlign = "center";
      ctx.fillText(label, x, padTop + plotH + 8);
    }

    // Series lines
    for (const sym of symbols) {
      const pts = alignedSeries[sym];
      const color = palette[sym] || ink;
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const x = toX(idx);
        const y = toY(p.pct);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      const focusIdx = this.hoverIndex !== null ? this.hoverIndex : count - 1;
      const fx = toX(focusIdx);
      const fy = toY(pts[focusIdx].pct);
      ctx.fillStyle = color;
      ctx.fillRect(fx - 3.5, fy - 3.5, 7, 7);
    }

    if (this.hoverIndex !== null) {
      const fx = toX(this.hoverIndex);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(fx, padTop);
      ctx.lineTo(fx, padTop + plotH);
      ctx.stroke();
      ctx.restore();
    }
  }
}
