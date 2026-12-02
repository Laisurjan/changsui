// 手刻 SVG 折線圖，含「戰爭迷霧」：fogFrom 之後畫斜線霧區，不畫任何資料。
const W = 640, H = 260, L = 56, R = 14, T = 14, B = 30;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function niceTicks(min, max, n = 4) {
  if (min === max) { min -= 1; max += 1; }
  const step0 = (max - min) / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const t = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) t.push(+v.toFixed(10));
  return t;
}

export function fmtAxis(v) {
  const a = Math.abs(v);
  if (a >= 1e8) return (v / 1e8).toFixed(a >= 1e9 ? 0 : 1) + "億";
  if (a >= 1e4) return (v / 1e4).toFixed(a >= 1e5 ? 0 : 1) + "萬";
  if (a >= 100) return Math.round(v).toLocaleString("zh-TW");
  if (a >= 1) return v.toFixed(1);
  return v.toFixed(3);
}

// series: [{name, color, pts:[{t:Date, y:number|null}], dash?}]
export function lineChart({ series, x0, x1, fogFrom = null, hideDates = false, marks = [], height = H, unit = "" }) {
  const ys = series.flatMap((s) => s.pts.map((p) => p.y)).filter((y) => y != null && isFinite(y));
  if (!ys.length) return `<div class="chart-empty">還沒有資料</div>`;
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.05 || 1;
  lo = Math.max(0, lo - pad); hi += pad;
  const ticks = niceTicks(lo, hi);
  lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1]);
  const t0 = +x0, t1 = +x1;
  const X = (t) => L + ((+t - t0) / (t1 - t0 || 1)) * (W - L - R);
  const Y = (y) => T + (1 - (y - lo) / (hi - lo || 1)) * (height - T - B);
  let g = "";
  for (const v of ticks) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${L - 6}" y="${Y(v) + 4}" class="ax" text-anchor="end">${fmtAxis(v)}</text>`;
  if (!hideDates) {
    const y0 = new Date(t0).getFullYear(), y1 = new Date(t1).getFullYear();
    const every = Math.max(1, Math.ceil((y1 - y0 + 1) / 7));
    for (let y = y0; y <= y1 + 1; y++) {
      const t = new Date(y, 0, 1);
      if (+t < t0 || +t > t1 || (y - y0) % every) continue;
      g += `<line x1="${X(t)}" x2="${X(t)}" y1="${T}" y2="${height - B}" class="grid v"/><text x="${X(t)}" y="${height - 10}" class="ax" text-anchor="middle">${y}</text>`;
    }
  }
  let fog = "";
  if (fogFrom && +fogFrom < t1) {
    const fx = X(fogFrom);
    fog = `<rect x="${fx}" y="${T}" width="${W - R - fx}" height="${height - T - B}" fill="url(#fog)" class="fog"/><text x="${(fx + W - R) / 2}" y="${(T + height - B) / 2}" class="fogtx" text-anchor="middle">未來　看不見</text>`;
  }
  let lines = "";
  for (const s of series) {
    let d = "", pen = false, last = null;
    for (const p of s.pts) {
      if (p.y == null || !isFinite(p.y)) { pen = false; continue; }
      d += `${pen ? "L" : "M"}${X(p.t).toFixed(1)} ${Y(p.y).toFixed(1)}`;
      pen = true; last = p;
    }
    lines += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2.2}" stroke-linejoin="round" stroke-linecap="round" ${s.dash ? `stroke-dasharray="${s.dash}"` : `class="draw" pathLength="1"`}><title>${esc(s.name)}</title></path>`;
    if (last && s.dot !== false) lines += `<circle class="tip" cx="${X(last.t)}" cy="${Y(last.y)}" r="3.6" fill="${s.color}"/>`;
  }
  let mk = "";
  for (const m of marks) mk += `<line x1="${X(m.t)}" x2="${X(m.t)}" y1="${T}" y2="${height - B}" class="mark"/><text x="${X(m.t) + 3}" y="${T + 11}" class="mk">${esc(m.label)}</text>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${height}" role="img" aria-label="走勢圖">
<defs><pattern id="fog" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" class="fogbg"/><line x1="0" y1="0" x2="0" y2="8" class="fogln"/></pattern></defs>
${g}${mk}${lines}${fog}</svg>`;
}

// 迷你走勢（儀表板用）
export function spark(values, { w = 120, h = 34, color = "currentColor" } = {}) {
  const v = values.filter((x) => x != null && isFinite(x));
  if (v.length < 2) return "";
  const lo = Math.min(...v), hi = Math.max(...v);
  const pts = values.map((x, i) => (x == null ? null : [(i / (values.length - 1)) * (w - 4) + 2, h - 3 - ((x - lo) / (hi - lo || 1)) * (h - 6)])).filter(Boolean);
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="${color}" stroke-width="1.8"/></svg>`;
}
