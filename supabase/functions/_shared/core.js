// 伺服器端純函式：裁切學生可見的資料包、收盤結算、揭曉排名。node 與 Deno 共用，可單元測試。
import * as E from "./engine.js";

// ---------- 年份隱藏 ----------
// 平移 400 年：公曆以 400 年為週期，星期、閏年完全相同，天數計算與月日顯示都不變，但看不到真實年份
export const SHIFT_YEARS = 400;
export function shiftDate(s) {
  if (typeof s !== "string") return s;
  return s.replace(/^(\d{4})(?=$|-)/, (y) => String(+y + SHIFT_YEARS));
}
// 遮年份：完整日期改成月日；劇本年代前後範圍內的四位數年份一律遮成「某年」（價格、點數等數字不動）
const UNIT_AFTER = /^\s*(點|元|美元|日圓|韓元|萬|億|桶|股|人|公克|盎司|名|件|家|檔|%|‰)/;
export function maskYears(t, lo = 1800, hi = 2029) {
  if (typeof t !== "string") return t;
  return t
    .replace(/(?<!\d)(1[89]\d\d|20[0-2]\d)-(\d{2})-(\d{2})(?!\d)/g, (_, y, m, d) => `${+m} 月 ${+d} 日`)
    .replace(/(?<!\d)(1[89]\d\d|20[0-2]\d)-(\d{2})(?![\d-])/g, (all, y, m) => (+m >= 1 && +m <= 12 ? `${+m} 月` : all))
    .replace(/(?<![\d.,])(1[89]\d\d|20[0-2]\d)(\s*[–-]\s*\d{2,4})?(?![\d.,%])/g, (all, y, rng, off, str) => {
      const after = str.slice(off + all.length);
      if (+y < lo || +y > hi || UNIT_AFTER.test(after)) return all;
      return /^\s*年/.test(after) ? (rng ? "某些" : "某") : "某年";
    });
}
// 20 年區間：起點取 5 的倍數、涵蓋整個劇本、不超過今年，依劇本代碼固定挑一個（不置中，學生無法算出確切年份）
export function yearRange(code, y0, y1, nowYear = new Date().getFullYear()) {
  const opts = [];
  for (let lo = Math.ceil((y1 - 20) / 5) * 5; lo <= y0; lo += 5) if (lo + 20 <= nowYear) opts.push(lo);
  const h = [...code].reduce((a, c) => a + c.charCodeAt(0), 0);
  const lo = opts.length ? opts[h % opts.length] : y0;
  return `${lo}–${lo + 20} 年間`;
}
export const hidesYears = (pack, settings = {}) => pack.fog === "blind" || (pack.fog === "half" && !settings.showYears);

// 遞迴移除出處與真名欄位、遮年份
function scrub(v, hide, lo, hi) {
  if (Array.isArray(v)) return v.map((x) => scrub(x, hide, lo, hi));
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      if (["cite", "sources", "secret", "real_who", "lag_note", "salary_cite"].includes(k)) continue;
      o[k] = ["date", "from", "dates", "blind_label"].includes(k) ? x : scrub(x, hide, lo, hi); // blind_label（某國，1970 年代）是刻意給的線索，不遮
    }
    return o;
  }
  return hide ? maskYears(v, lo, hi) : v;
}

// 學生在第 round 個時間點能看到的資料包：未來的價格、指標、新聞一律切掉
export function visiblePack(pack, round, settings = {}) {
  const n = pack.start + round + 1; // dates[0..n-1]
  const hide = hidesYears(pack, settings);
  const cut = (arr) => (Array.isArray(arr) ? arr.slice(0, n) : arr);
  const p = {
    code: hide ? "hidden" : pack.code, title: hide ? "" : pack.title, fog: pack.fog, blind_label: pack.blind_label || "",
    country: pack.fog === "blind" ? "" : pack.country, currency: pack.currency, capital: pack.capital,
    identity: pack.identity, cpi_multiplier: hide ? null : pack.cpi_multiplier, intro: pack.intro,
    fees: pack.fees, start: pack.start, dates: cut(pack.dates),
    fx: Object.fromEntries(Object.entries(pack.fx).map(([k, v]) => [k, cut(v)])),
    cash_rate: cut(pack.cash_rate),
    indicators: pack.indicators.map((x) => ({ ...x, values: cut(x.values) })),
    products: pack.products.map((x) => ({ ...x, px: cut(x.px), div: cut(x.div) })),
    rounds: pack.rounds.slice(0, round + 1).map((r, i) => ({
      ...r,
      // 本回合新聞的類型（訊號／雜訊／詐騙）收盤後才公布
      news: r.news.map((x) => (i === round ? { ...x, type: undefined } : x)),
    })),
    span_months: Math.round((new Date(pack.dates[pack.start + 8]) - new Date(pack.dates[pack.start])) / (30.44 * 86400000)),
    hidden_years: hide,
    partial: true,
  };
  // 遮罩範圍：開局前 60 年到結束後 5 年（涵蓋劇本裡提到的歷史對照年份）
  const y0 = +pack.dates[pack.start].slice(0, 4), y1 = +pack.dates[pack.start + 8].slice(0, 4);
  const out = scrub(p, hide, y0 - 60, y1 + 5);
  // 20 年區間是刻意給學生的線索，放在遮罩之後
  out.year_range = hide ? yearRange(pack.code, y0, y1) : null;
  if (hide) {
    out.dates = out.dates.map(shiftDate);
    for (const r of out.rounds) {
      r.date = shiftDate(r.date);
      for (const x of r.news) x.date = shiftDate(x.date);
      if (r.quote) r.quote.date = shiftDate(r.quote.date);
    }
    for (const h of out.intro?.headlines || []) h.date = shiftDate(h.date);
    for (const x of out.products) if (x.card?.quote) x.card.quote.date = shiftDate(x.card.quote.date);
    for (const f of Object.values(out.fees || {})) if (f && Array.isArray(f.changes)) for (const c of f.changes) c.from = shiftDate(c.from);
  }
  return out;
}

// 學生拿到自己的狀態時，也要把 trades 裡的資料保持一致（狀態裡沒有日期，不需平移）
export const publicState = (st) => st;

// ---------- 收盤 ----------
// states: { studentId: game }；回傳 { states, reports }
// bots: { studentId: 風格 }，虛擬學生在這裡由伺服器替他下單
export function closeRound(pack, states, settings = {}, bots = {}) {
  const out = {}, reports = {};
  for (const [sid, st0] of Object.entries(states)) {
    let st = st0;
    if (!st.submits.some((s) => s.i === st.i)) st = bots[sid] ? E.botSubmit(pack, st, bots[sid]) : E.submit(pack, st, [], { auto: true, cryptoCap: settings.cryptoCap ?? 10 });
    const { state, report } = E.advance(pack, st);
    out[sid] = state;
    reports[sid] = report;
  }
  return { states: out, reports };
}

// ---------- 每回合名次（收盤後給學生看的即時榜）----------
// players: [{id, name, avatar, bot}]；prev／next: 收盤前後的狀態。依總資產排序，名次只算真人。
// 回傳 { studentId: {rank, n, delta, top:[{name, avatar, cum, bot, me}]} }；只含名字與報酬率，不洩漏任何未來資訊
export function standings(pack, players, prev, next) {
  const order = (states) => {
    const list = players.filter((x) => states[x.id]).map((x) => ({ ...x, value: E.metrics(pack, states[x.id]).value })).sort((a, b) => b.value - a.value);
    let k = 0;
    const rank = {};
    for (const x of list) if (!x.bot) rank[x.id] = ++k;
    return { list, rank, n: k };
  };
  const a = order(prev), b = order(next);
  const out = {};
  for (const x of players) {
    if (x.bot || !b.rank[x.id]) continue;
    const mine = b.list.findIndex((y) => y.id === x.id);
    // 前五名，加上自己前後各一位
    const idx = [...new Set([0, 1, 2, 3, 4, mine - 1, mine, mine + 1])].filter((k) => k >= 0 && k < b.list.length).sort((p, q) => p - q);
    out[x.id] = {
      rank: b.rank[x.id], n: b.n, delta: a.rank[x.id] ? a.rank[x.id] - b.rank[x.id] : 0,
      top: idx.map((k) => { const y = b.list[k]; return { name: y.name, avatar: y.avatar || null, bot: !!y.bot, rank: y.bot ? null : b.rank[y.id], cum: (y.value / pack.capital - 1) * 100, me: y.id === x.id }; }),
    };
  }
  return out;
}

// ---------- 揭曉排名 ----------
// players: [{id, name, avatar, state, bot}]；回傳依穩健分排序的全班＋虛擬學生＋NPC 名單與每人的徽章
// 名次與積分只算真人：虛擬學生（bot）與當年的人（npc）都上榜但不占名次
export function ranking(pack, players) {
  const npcs = pack.npcs.map((n) => E.simulateNPC(pack, n));
  const rows = [
    ...players.map((pl) => ({ id: pl.id, name: pl.name, avatar: pl.avatar, npc: false, ...(pl.bot ? { bot: pl.bot } : {}), ...E.metrics(pack, pl.state), judge: E.judgeScore(pack, pl.state) })),
    ...npcs.map((r) => ({ id: "npc-" + r.npc.id, name: r.npc.name, desc: r.npc.desc, type: r.npc.type, npc: true, value: r.value, cum: r.cum, mdd: r.mdd, steady: r.steady, values: r.state.values })),
  ];
  rows.sort((a, b) => b.steady - a.steady);
  let k = 0;
  for (const r of rows) if (!r.npc && !r.bot) r.rank = ++k;
  for (const r of rows) if (!r.npc && !r.bot) r.points = E.POINTS[r.rank - 1] || 0;
  const badges = Object.fromEntries(players.filter((pl) => !pl.bot).map((pl) => [pl.id, E.badges(pack, pl.state, npcs)]));
  return { rows, badges };
}

// 全班匿名統計（投影用）
export function classStats(pack, states, round) {
  const list = Object.values(states);
  const submitted = list.filter((s) => s.submits.some((x) => x.i === round)).length;
  const trades = list.flatMap((s) => s.trades.filter((t) => t.i === round));
  const buyers = new Set(), sellers = new Set(), cnt = {};
  for (const [k, s] of Object.entries(states)) for (const t of s.trades.filter((t) => t.i === round)) (t.side === "buy" ? buyers : sellers).add(k);
  for (const t of trades) cnt[t.id] = (cnt[t.id] || 0) + (t.side === "buy" ? 1 : -1);
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
  const mix = { stock: 0, fund: 0, bond: 0, hedge: 0, trap: 0, crypto: 0, cash: 0 };
  for (const s of list) {
    const tot = E.totalValue(pack, s, s.i) || 1;
    mix.cash += s.cash / tot;
    for (const [id, q] of Object.entries(s.hold)) { const p = E.product(pack, id); mix[p.category] += (q * (E.price(pack, p, s.i) || 0)) / tot; }
  }
  for (const k in mix) mix[k] = list.length ? (mix[k] / list.length) * 100 : 0;
  return {
    total: list.length, submitted,
    buyers: buyers.size, sellers: sellers.size,
    mostBought: top[0] && top[0][1] > 0 ? E.product(pack, top[0][0]).alias : null,
    mostSold: top.length && top[top.length - 1][1] < 0 ? E.product(pack, top[top.length - 1][0]).alias : null,
    mix,
  };
}
