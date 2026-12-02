// @ts-nocheck
// 自動產生，請勿手改：python -X utf8 supabase/bundle_api.py
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const E = (() => {
// 花商投資教室 2.0 引擎：純函式，不碰 DOM。瀏覽器與 node --test 共用。
// 時間點 i（0–8）＝ pack.dates[pack.start + i]。在時間點 i 下單、以 i 的價格成交；推進到 i+1 才結算損益。

const ROUNDS = 8;
const EPS = 1e-9;

const at = (pack, i) => pack.start + i;
const isLocal = (pack, p) => p.currency === pack.currency.code;
const fxAt = (pack, ccy, i) => (ccy === pack.currency.code ? 1 : pack.fx[ccy][at(pack, i)]);
// 當地貨幣報價
const price = (pack, p, i) => {
  const v = p.px[at(pack, i)];
  return v == null ? null : v * fxAt(pack, p.currency, i);
};
const product = (pack, id) => pack.products.find((p) => p.id === id);
// 可以買零碎單位的商品（以金額下單）
const fractional = (p) => !["stock", "etf"].includes(p.kind);

function feeKey(pack, p) {
  if ((p.kind === "stock" || p.kind === "etf") && !isLocal(pack, p) && pack.fees.foreign_stock) return "foreign_stock";
  return p.kind;
}

// 一筆成交的費用（當地貨幣）。費率表欄位皆可省略：rate（雙邊）、min、tax（賣出）、buy、sell、per_trade（per_trade_ccy 計）
// 1929 年紐約證交所：依股價級距每股收費 [下限, 上限, 每股]，$250 以上每多 $50 加 0.05
function perShare(sched, px) {
  for (const [lo, hi, fee] of sched) if (px >= lo && px < hi) return fee;
  const top = sched[sched.length - 1];
  if (px < sched[0][0]) return sched[0][2];
  return top[2] + 0.05 * Math.ceil((px - top[1]) / 50);
}

function feeFor(pack, p, side, amount, i, qty = null) {
  let f = pack.fees[feeKey(pack, p)] || {};
  // 制度在劇本中途改變：changes: [{from: "1989-04-01", tax: 0.003}]，依成交日期套用
  if (f.changes) { const d = pack.dates[at(pack, i)]; f = [...f.changes].sort((x, y) => (x.from < y.from ? -1 : 1)).filter((c) => c.from <= d).reduce((a, c) => ({ ...a, ...c }), f); }
  let fee = 0;
  if (f.schedule_per_share && qty > 0) {
    const fx = fxAt(pack, p.currency, i);
    const pxNative = amount / qty / fx;
    const c = perShare(f.schedule_per_share, pxNative) * qty * fx;
    fee += amount >= 15 * fx ? Math.max((f.min || 0) * fx, c) : c;
    const tax = side === "sell" && f.transfer_tax_per_share ? f.transfer_tax_per_share * qty * fx : 0;
    return { fee: round2(fee), tax: round2(tax) };
  }
  if (f.rate) fee += Math.max(f.min || 0, amount * f.rate);
  else if (f.min) fee += f.min;
  if (side === "buy" && f.buy) fee += amount * f.buy;
  if (side === "sell" && f.sell) fee += amount * f.sell;
  if (f.per_trade) fee += f.per_trade * (f.per_trade_ccy ? fxAt(pack, f.per_trade_ccy, i) : 1);
  const tax = side === "sell" && f.tax ? amount * f.tax : 0;
  return { fee: round2(fee), tax: round2(tax) };
}

const round2 = (x) => Math.round(x * 100) / 100;

function newGame(pack, opts = {}) {
  return {
    code: pack.code,
    mode: opts.mode || "live", // live | sandbox（平行時空，不計分）
    i: 0,
    cash: pack.capital,
    hold: {}, // id -> 數量
    basis: {}, // id -> 累計成本（當地貨幣，含費用），算平均成本用
    values: [pack.capital], // 每個時間點的總資產；[0] 為開局前本金
    feesPaid: 0,
    taxPaid: 0,
    trades: [], // {i, id, side, qty, px, amount, fee, tax}
    submits: [], // {i, reason, auto}
    judgments: {}, // "i-j" -> 'signal' | 'noise'
    viewed: {}, // id -> 第一次看公司卡的時間點
    trapAnswers: {}, // id -> 文字
    weightsLog: [], // 每次送出後各產業比重
    done: false,
  };
}

function holdingsValue(pack, st, i = st.i) {
  let v = 0;
  for (const [id, q] of Object.entries(st.hold)) {
    const p = product(pack, id);
    v += q * (price(pack, p, i) || 0);
  }
  return v;
}
const totalValue = (pack, st, i = st.i) => st.cash + holdingsValue(pack, st, i);

// 檢查並試算一籃委託。orders: [{id, side:'buy'|'sell', qty}]（qty 為數量；零碎商品可為小數）
function preview(pack, st, orders, opts = {}) {
  const i = st.i;
  const errors = [];
  const lines = [];
  let cash = st.cash;
  const hold = { ...st.hold };
  const sorted = [...orders].sort((a, b) => (a.side === b.side ? 0 : a.side === "sell" ? -1 : 1));
  for (const o of sorted) {
    const p = product(pack, o.id);
    if (!p) { errors.push(`找不到商品 ${o.id}`); continue; }
    const px = price(pack, p, i);
    if (!px) { errors.push(`${p.alias} 目前無法交易`); continue; }
    let qty = Number(o.qty);
    if (!(qty > 0)) continue;
    if (!fractional(p)) qty = Math.floor(qty);
    else qty = Math.floor(qty * 10000) / 10000;
    if (!(qty > 0)) continue;
    const amount = round2(qty * px);
    const { fee, tax } = feeFor(pack, p, o.side, amount, i, qty);
    if (o.side === "sell") {
      if ((hold[o.id] || 0) + EPS < qty) { errors.push(`${p.alias} 庫存不足`); continue; }
      hold[o.id] = (hold[o.id] || 0) - qty;
      cash += amount - fee - tax;
    } else {
      hold[o.id] = (hold[o.id] || 0) + qty;
      cash -= amount + fee;
      if (p.category === "trap" && !(opts.trapAnswers && (opts.trapAnswers[o.id] || "").trim().length >= 10))
        errors.push(`購買「${p.alias}」前，請先用一句話說明它靠什麼賺錢（至少 10 字）`);
    }
    lines.push({ id: o.id, side: o.side, qty, px, amount, fee, tax });
  }
  if (cash < -EPS) errors.push("現金不足，這間教室沒有借錢這回事");
  // 比特幣上限
  const cap = opts.cryptoCap ?? 10;
  let total = cash, crypto = 0;
  for (const [id, q] of Object.entries(hold)) {
    const p = product(pack, id);
    const v = q * (price(pack, p, i) || 0);
    total += v;
    if (p.category === "crypto") crypto += v;
  }
  if (crypto > EPS && total > 0 && (crypto / total) * 100 > cap + 1e-6)
    errors.push(`高波動資產持有上限為總資產 ${cap}%`);
  return { ok: errors.length === 0, errors, lines, cashAfter: cash, holdAfter: hold, totalAfter: total };
}

function sectorWeights(pack, hold, cash, i) {
  const w = {};
  let total = cash;
  for (const [id, q] of Object.entries(hold)) {
    if (q <= EPS) continue;
    const p = product(pack, id);
    const v = q * (price(pack, p, i) || 0);
    w[p.sector] = (w[p.sector] || 0) + v;
    total += v;
  }
  for (const k in w) w[k] = total > 0 ? (w[k] / total) * 100 : 0;
  return w;
}

// 送出本回合委託（鎖定）。回傳新狀態；不合法時丟出錯誤。
function submit(pack, st, orders, { reason = "", auto = false, cryptoCap = 10 } = {}) {
  if (st.done) throw new Error("劇本已結束");
  if (st.submits.some((s) => s.i === st.i)) throw new Error("本回合已送出");
  const pv = preview(pack, st, auto ? [] : orders, { trapAnswers: st.trapAnswers, cryptoCap });
  if (!pv.ok) throw new Error(pv.errors.join("；"));
  const n = structuredClone(st);
  for (const l of pv.lines) {
    const p = product(pack, l.id);
    if (l.side === "buy") {
      n.basis[l.id] = (n.basis[l.id] || 0) + l.amount + l.fee;
    } else {
      const before = st.hold[l.id] || 0;
      n.basis[l.id] = before > 0 ? (n.basis[l.id] || 0) * (1 - l.qty / before) : 0;
    }
    n.feesPaid += l.fee;
    n.taxPaid += l.tax;
    n.trades.push({ i: st.i, ...l, sector: p.sector, category: p.category });
  }
  n.cash = round2(pv.cashAfter);
  n.hold = {};
  for (const [id, q] of Object.entries(pv.holdAfter)) if (q > EPS) n.hold[id] = q;
  for (const id of Object.keys(n.basis)) if (!n.hold[id]) delete n.basis[id];
  n.submits.push({ i: st.i, reason: auto ? "" : reason.trim(), auto });
  n.weightsLog.push({ i: st.i, w: sectorWeights(pack, n.hold, n.cash, st.i) });
  return n;
}

// 推進到下一時間點：利息、配息、重新估值。回傳 {state, report}
function advance(pack, st) {
  if (!st.submits.some((s) => s.i === st.i)) throw new Error("本回合尚未送出");
  const i = st.i, j = i + 1;
  const n = structuredClone(st);
  const before = totalValue(pack, st, i);
  const d0 = new Date(pack.dates[at(pack, i)]), d1 = new Date(pack.dates[at(pack, j)]);
  const days = (d1 - d0) / 86400000;
  const interest = round2(st.cash * ((pack.cash_rate[at(pack, i)] || 0) / 100) * (days / 365));
  let dividends = 0;
  const contrib = [];
  for (const [id, q] of Object.entries(st.hold)) {
    const p = product(pack, id);
    const dv = (p.div[at(pack, j)] || 0) * q * fxAt(pack, p.currency, j);
    dividends += dv;
    const v0 = q * (price(pack, p, i) || 0), v1 = q * (price(pack, p, j) || 0);
    contrib.push({ id, v0, v1, pnl: v1 - v0 + dv, ret: v0 > 0 ? ((v1 + dv) / v0 - 1) * 100 : 0 });
  }
  n.cash = round2(st.cash + interest + dividends);
  n.i = j;
  const after = totalValue(pack, n, j);
  n.values.push(after);
  if (j >= ROUNDS) n.done = true;
  contrib.sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl));
  return {
    state: n,
    report: { from: i, to: j, before, after, pnl: after - before, pct: before > 0 ? (after / before - 1) * 100 : 0, interest, dividends, contrib },
  };
}

// 第 0 點的資產：開局前本金。values 長度 = 走過的時間點 + 1
function metrics(pack, st) {
  const v = st.values;
  const last = st.i === 0 && st.submits.length === 0 ? pack.capital : v[v.length - 1];
  const cum = (last / pack.capital - 1) * 100;
  let peak = v[0], mdd = 0;
  for (const x of v) {
    if (x > peak) peak = x;
    mdd = Math.max(mdd, peak > 0 ? ((peak - x) / peak) * 100 : 0);
  }
  return { value: last, cum, mdd, steady: cum - 0.5 * mdd };
}

function judgeScore(pack, st) {
  let right = 0, total = 0;
  for (let i = 0; i <= Math.min(st.i, ROUNDS); i++) {
    (pack.rounds[i]?.news || []).forEach((x, j) => {
      const c = st.judgments[`${i}-${j}`];
      if (!c) { total++; return; }
      total++;
      if ((x.type === "signal") === (c === "signal")) right++;
    });
  }
  return { right, total, pct: total ? (right / total) * 100 : 0 };
}

// ---- 時代 NPC ----
function npcOrders(pack, npc, st) {
  const r = npc.rule || {};
  const i = st.i;
  const buyAmount = (id, amount) => {
    const p = product(pack, id);
    const px = p && price(pack, p, i);
    if (!px) return [];
    const est = feeFor(pack, p, "buy", amount, i, Math.max(1, Math.floor(amount / px)));
    let qty = (amount - est.fee - 1) / px;
    if (!fractional(p)) qty = Math.floor(qty);
    return qty > 0 ? [{ id, side: "buy", qty }] : [];
  };
  if (npc.type === "dca" && r.product) return buyAmount(r.product, Math.min(st.cash, r.amount_per_round || pack.capital / ROUNDS));
  if (npc.type === "allin" && r.product && i === 0) return buyAmount(r.product, st.cash);
  if (npc.type === "scam" && r.actions && r.actions[String(i)]) {
    const a = r.actions[String(i)];
    if (a.buy) return buyAmount(a.buy, st.cash * ((a.pct ?? 100) / 100));
    if (a.sell === "all") return Object.entries(st.hold).map(([id, q]) => ({ id, side: "sell", qty: q * ((a.pct ?? 100) / 100) }));
    if (a.sell && st.hold[a.sell]) return [{ id: a.sell, side: "sell", qty: st.hold[a.sell] * ((a.pct ?? 100) / 100) }];
  }
  return [];
}

function simulateNPC(pack, npc) {
  let st = newGame(pack);
  for (const p of pack.products) if (p.category === "trap") st.trapAnswers[p.id] = "照著理專和群組的話買，聽說保本又穩";
  for (let k = 0; k < ROUNDS; k++) {
    const act = npc.type === "scam" && npc.rule?.actions?.[String(k)];
    if (act && act.lost_cash) st.cash = Math.max(0, st.cash - act.lost_cash * (act.ccy ? fxAt(pack, act.ccy, k) : 1)); // 匯給詐騙集團、拿不回來的錢
    let orders = npcOrders(pack, npc, st);
    // 現金不足時逐步縮量，確保 NPC 不會卡住
    for (let t = 0; t < 8; t++) {
      const pv = preview(pack, st, orders, { trapAnswers: st.trapAnswers, cryptoCap: 100 });
      if (pv.ok) break;
      orders = orders.map((o) => ({ ...o, qty: fractional(product(pack, o.id)) ? o.qty * 0.9 : Math.floor(o.qty * 0.9) })).filter((o) => o.qty > 0);
    }
    st = submit(pack, st, orders, { reason: npc.desc || "", cryptoCap: 100 });
    st = advance(pack, st).state;
  }
  return { npc, state: st, ...metrics(pack, st) };
}

// ---- 虛擬學生（老師在名單加入、可選理財風格）----
// 和真人一樣逐回合下單，只用「到今天為止」的價格；不碰陷阱商品與高波動資產。
const BOT_STYLES = {
  dca: { name: "定期定額", desc: "每回合固定拿一筆錢買基金，不看新聞" },
  spread: { name: "分散配置", desc: "股票、基金、債券、避險各放一些，之後不動" },
  safe: { name: "保守存錢", desc: "大部分留現金和債券，只買一點基金" },
  chase: { name: "追高", desc: "上回合哪兩檔漲最多，就全部換過去" },
  dip: { name: "逢低買進", desc: "每回合撿上回合跌最多的兩檔" },
  allin: { name: "重押一檔", desc: "開局就把錢全押在一檔股票，抱到最後" },
};
function buyOrder(pack, id, amount, i) {
  const p = product(pack, id);
  const px = p && price(pack, p, i);
  if (!px || !(amount > 0)) return [];
  const est = feeFor(pack, p, "buy", amount, i, Math.max(1, Math.floor(amount / px)));
  let qty = (amount - est.fee - 1) / px;
  if (!fractional(p)) qty = Math.floor(qty);
  return qty > 0 ? [{ id, side: "buy", qty }] : [];
}
// 上一個時間點到現在的漲跌（開局時用開局前最後一筆歷史價）
function lastRet(pack, p, i) {
  const a = at(pack, i);
  if (a < 1 || p.px[a - 1] == null) return null;
  const prev = p.px[a - 1] * (isLocal(pack, p) ? 1 : pack.fx[p.currency][a - 1]);
  const now = price(pack, p, i);
  return prev > 0 && now != null ? now / prev - 1 : null;
}
function botOrders(pack, st, style) {
  const i = st.i;
  const ok = pack.products.filter((p) => !["trap", "crypto"].includes(p.category) && price(pack, p, i) > 0);
  const cat = (c) => ok.filter((p) => p.category === c);
  const split = (list, amount) => list.flatMap((p) => buyOrder(pack, p.id, amount / list.length, i));
  const funds = cat("fund").length ? cat("fund") : cat("stock");
  const sellAll = () => Object.entries(st.hold).filter(([id]) => price(pack, product(pack, id), i) > 0).map(([id, q]) => ({ id, side: "sell", qty: q }));
  const ranked = ok.map((p) => ({ p, r: lastRet(pack, p, i) })).filter((x) => x.r != null).sort((a, b) => b.r - a.r);
  if (style === "dca") return split(funds.slice(0, 2), Math.min(st.cash, pack.capital / ROUNDS));
  if (style === "spread" && i === 0) return [["stock", 0.35], ["fund", 0.3], ["bond", 0.2], ["hedge", 0.1]].flatMap(([c, w]) => split(cat(c).slice(0, 4), pack.capital * w));
  if (style === "safe" && i === 0) return [...split(cat("bond").slice(0, 2), pack.capital * 0.3), ...split(funds.slice(0, 1), pack.capital * 0.1)];
  if (style === "allin" && i === 0) { const s = cat("stock").map((p) => ({ p, r: lastRet(pack, p, i) ?? 0 })).sort((a, b) => b.r - a.r)[0]; return s ? buyOrder(pack, s.p.id, st.cash * 0.98, i) : []; }
  if (style === "chase" && ranked.length >= 2) {
    const top = ranked.slice(0, 2).map((x) => x.p.id);
    if (Object.keys(st.hold).length && Object.keys(st.hold).every((id) => top.includes(id))) return [];
    const total = totalValue(pack, st, i);
    return [...sellAll(), ...top.flatMap((id) => buyOrder(pack, id, total * 0.46, i))];
  }
  if (style === "dip" && ranked.length >= 2) return split(ranked.slice(-2).map((x) => x.p), st.cash * 0.3);
  return [];
}
// 替虛擬學生送出本回合；現金不足時逐步縮量，真的不行就觀望
function botSubmit(pack, st, style) {
  let orders = botOrders(pack, st, style);
  const shrink = (o) => { const f = fractional(product(pack, o.id)); return { ...o, qty: f ? o.qty * 0.9 : Math.floor(o.qty * 0.9) }; };
  for (let t = 0; t < 10 && orders.length; t++) {
    if (preview(pack, st, orders, { trapAnswers: st.trapAnswers, cryptoCap: 100 }).ok) break;
    orders = orders.map((o) => (o.side === "buy" ? shrink(o) : o)).filter((o) => o.qty > 0);
  }
  if (!preview(pack, st, orders, { trapAnswers: st.trapAnswers, cryptoCap: 100 }).ok) orders = [];
  return submit(pack, st, orders, { reason: BOT_STYLES[style]?.desc || "", cryptoCap: 100 });
}

// ---- 行為徽章（系統判定）----
const BADGES = {
  calm: { name: "冷靜的手", desc: "跌最深的那一回合，沒有賣出任何部位" },
  look: { name: "先看再買", desc: "每一筆買進前，都先看過那檔商品的公司卡" },
  spread: { name: "分散", desc: "全程沒有任何單一產業超過總資產一半" },
  thrift: { name: "成本意識", desc: "手續費與稅加起來低於本金 1%" },
  noscam: { name: "抗拒阿飆", desc: "每一則詐騙訊息都判為雜訊，也沒有買陷阱商品" },
  beatdca: { name: "擊敗定期定額", desc: "劇本終值高於定期定額的上班族" },
  buyback: { name: "敢買回來", desc: "在谷底或谷底後一回合有淨買進" },
};

function badges(pack, st, npcResults = []) {
  const got = [];
  const h = pack.hints || {};
  const tradesAt = (i) => st.trades.filter((t) => t.i === i);
  if (h.crash_round != null && st.i >= h.crash_round && !tradesAt(h.crash_round).some((t) => t.side === "sell")) got.push("calm");
  const buys = st.trades.filter((t) => t.side === "buy");
  if (buys.length && buys.every((t) => st.viewed[t.id] != null && st.viewed[t.id] <= t.i)) got.push("look");
  if (st.weightsLog.length && st.weightsLog.every((x) => Object.values(x.w).every((v) => v <= 50 + 1e-6))) got.push("spread");
  if (st.feesPaid + st.taxPaid < pack.capital * 0.01) got.push("thrift");
  let scamOk = true, scamSeen = 0;
  pack.rounds.forEach((r, i) => r.news.forEach((x, j) => {
    if (x.type === "scam" && i <= st.i) { scamSeen++; if (st.judgments[`${i}-${j}`] !== "noise") scamOk = false; }
  }));
  if (scamSeen && scamOk && !st.trades.some((t) => t.category === "trap")) got.push("noscam");
  const dca = npcResults.find((r) => r.npc.type === "dca");
  if (dca && st.done && metrics(pack, st).value > dca.value) got.push("beatdca");
  if (h.bottom_round != null) {
    const net = (i) => tradesAt(i).reduce((s, t) => s + (t.side === "buy" ? t.amount : -t.amount), 0);
    if (net(h.bottom_round) > 0 || (h.bottom_round + 1 < ROUNDS && net(h.bottom_round + 1) > 0)) got.push("buyback");
  }
  return got;
}

// 老師頒發的徽章（需要讀理由與反思才能判斷，系統只列候選）
const TEACHER_BADGES = {
  detective: { name: "偵探", desc: "在某檔商品出事前就減碼，理由提到負債、估值或「看不懂」" },
  consistent: { name: "言行一致", desc: "反思寫的策略，和實際操作一致" },
  bestreason: { name: "最佳理由", desc: "老師或全班票選的最佳理由" },
};

// 學期積分（F1 式）
const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

return { ROUNDS, at, isLocal, fxAt, price, product, fractional, feeFor, newGame, holdingsValue, totalValue, preview, sectorWeights, submit, advance, metrics, judgeScore, simulateNPC, BOT_STYLES, botOrders, botSubmit, BADGES, badges, TEACHER_BADGES, POINTS };
})();

const C = (() => {
// 伺服器端純函式：裁切學生可見的資料包、收盤結算、揭曉排名。node 與 Deno 共用，可單元測試。

// ---------- 年份隱藏 ----------
// 平移 400 年：公曆以 400 年為週期，星期、閏年完全相同，天數計算與月日顯示都不變，但看不到真實年份
const SHIFT_YEARS = 400;
function shiftDate(s) {
  if (typeof s !== "string") return s;
  return s.replace(/^(\d{4})(?=$|-)/, (y) => String(+y + SHIFT_YEARS));
}
// 遮年份：完整日期改成月日；劇本年代前後範圍內的四位數年份一律遮成「某年」（價格、點數等數字不動）
const UNIT_AFTER = /^\s*(點|元|美元|日圓|韓元|萬|億|桶|股|人|公克|盎司|名|件|家|檔|%|‰)/;
function maskYears(t, lo = 1800, hi = 2029) {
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
function yearRange(code, y0, y1, nowYear = new Date().getFullYear()) {
  const opts = [];
  for (let lo = Math.ceil((y1 - 20) / 5) * 5; lo <= y0; lo += 5) if (lo + 20 <= nowYear) opts.push(lo);
  const h = [...code].reduce((a, c) => a + c.charCodeAt(0), 0);
  const lo = opts.length ? opts[h % opts.length] : y0;
  return `${lo}–${lo + 20} 年間`;
}
const hidesYears = (pack, settings = {}) => pack.fog === "blind" || (pack.fog === "half" && !settings.showYears);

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
function visiblePack(pack, round, settings = {}) {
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
const publicState = (st) => st;

// ---------- 收盤 ----------
// states: { studentId: game }；回傳 { states, reports }
// bots: { studentId: 風格 }，虛擬學生在這裡由伺服器替他下單
function closeRound(pack, states, settings = {}, bots = {}) {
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
function standings(pack, players, prev, next) {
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
function ranking(pack, players) {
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
function classStats(pack, states, round) {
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

return { SHIFT_YEARS, shiftDate, maskYears, yearRange, hidesYears, visiblePack, publicState, closeRound, standings, ranking, classStats };
})();


// 花商投資教室 2.0 API：學生與老師的所有讀寫都經過這裡。資料表對前端全關，這支函式用 service role 存取。
// 學生以「班級連結（內含班級代碼）＋座號＋自設 PIN」登入取得 token；老師以 Supabase Auth 登入，email 須在 teachers 表。

const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
class Fail extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const need = (cond, msg, status = 400) => { if (!cond) throw new Fail(msg, status); };
const q = async (p) => { const { data, error } = await p; if (error) throw new Fail(error.message, 500); return data; };

// ---------- PIN 與 token ----------
const enc = new TextEncoder();
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function pbkdf2(pin, salt, iter = 100000) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
}
async function hashPin(pin) { const salt = crypto.getRandomValues(new Uint8Array(16)); return `pbkdf2$100000$${b64(salt)}$${b64(await pbkdf2(pin, salt))}`; }
async function checkPin(pin, stored) {
  const [, iter, salt, hash] = stored.split("$");
  const h = b64(await pbkdf2(pin, unb64(salt), +iter));
  return h.length === hash.length && h === hash;
}
const randHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const randCode = (n, chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789") => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => chars[b % chars.length]).join("");
const randDigits = (n) => randCode(n, "0123456789");

async function student(token) {
  need(token, "請先登入", 401);
  const t = await q(db.from("tokens").select("student_id, expires_at").eq("token", token).maybeSingle());
  need(t && new Date(t.expires_at) > new Date(), "登入已過期，請重新登入", 401);
  return await q(db.from("students").select("id, class_id, seat, nickname, avatar, bot").eq("id", t.student_id).single());
}
async function teacher(req) {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  need(jwt, "請先登入老師帳號", 401);
  const { data, error } = await db.auth.getUser(jwt);
  need(!error && data?.user?.email, "老師登入已過期", 401);
  const ok = await q(db.from("teachers").select("email").eq("email", data.user.email.toLowerCase()).maybeSingle());
  need(ok, "這個帳號不是老師帳號", 403);
  return data.user.email;
}

// ---------- 共用 ----------
const packCache = new Map();
async function pack(code) {
  if (packCache.has(code)) return packCache.get(code);
  const r = await q(db.from("packs").select("data").eq("code", code).single());
  packCache.set(code, r.data);
  return r.data;
}
// 依場次設定調整資料包：陷阱商品關閉、高波動上限 0% 時整檔移除
function tuned(p, settings = {}) {
  const products = p.products.filter((x) => !(x.category === "trap" && settings.trap === false) && !(x.category === "crypto" && settings.cryptoCap === 0));
  return products.length === p.products.length ? p : { ...p, products };
}
async function sessionCtx(sessionId) {
  const s = await q(db.from("sessions").select("*").eq("id", sessionId).single());
  return { s, p: tuned(await pack(s.code), s.settings) };
}
function newState(p, round) {
  let st = E.newGame(p);
  for (let k = 0; k < round; k++) st = C.closeRound(p, { x: st }).states.x; // 中途加入：前面的回合視為全現金觀望
  return st;
}
async function playOf(p, s, studentId, create = true) {
  let pl = await q(db.from("plays").select("*").eq("session_id", s.id).eq("student_id", studentId).maybeSingle());
  if (!pl && create) {
    pl = { session_id: s.id, student_id: studentId, state: newState(p, s.status === "running" ? s.round : 8) };
    await q(db.from("plays").insert(pl));
  }
  return pl;
}
const metaOf = (p) => ({ code: p.code, title: p.title, fog: p.fog, blind_label: p.blind_label || "", period: `${p.dates[p.start].slice(0, 4)}–${p.dates[p.start + 8].slice(0, 4)}`, who: p.identity.who, capital: p.capital, unit: p.currency.unit });
const showTitle = (p, s) => s.status !== "running" || !C.hidesYears(p, s.settings);

async function allStates(s, p) {
  const studs = await q(db.from("students").select("id, seat, nickname, avatar, bot").eq("class_id", s.class_id).order("seat"));
  const plays = await q(db.from("plays").select("student_id, state, badges, teacher_badges, reflection, deep").eq("session_id", s.id));
  const by = Object.fromEntries(plays.map((x) => [x.student_id, x]));
  return { studs, by };
}

// ---------- 學生 ----------
const S = {
  // 登入畫面用：班級名稱與座號清單（不含虛擬學生）。taken＝已經有人設過 PIN
  async roster({ classCode }) {
    need(classCode, "請輸入班級代碼");
    const cls = await q(db.from("classes").select("id, name").eq("code", String(classCode).trim().toUpperCase()).maybeSingle());
    need(cls, "找不到這個班級，請確認老師給的連結或代碼", 404);
    const list = await q(db.from("students").select("seat, nickname, pin_hash, bot").eq("class_id", cls.id).order("seat"));
    return { name: cls.name, seats: list.filter((x) => !x.bot).map((x) => ({ seat: x.seat, nickname: x.nickname, taken: !!x.pin_hash })) };
  },

  // 第一次登入：直接設定自己的 PIN（4–6 位數字）；之後用同一組 PIN。忘記了請老師按「重設 PIN」
  async login({ classCode, seat, pin, secret, newPin }) {
    pin = String(pin ?? newPin ?? secret ?? "").trim();
    need(classCode && seat && pin, "請選座號並輸入 PIN");
    const cls = await q(db.from("classes").select("id, name").eq("code", String(classCode).trim().toUpperCase()).maybeSingle());
    need(cls, "找不到這個班級代碼");
    const st = await q(db.from("students").select("*").eq("class_id", cls.id).eq("seat", +seat).maybeSingle());
    need(st && !st.bot, "這個座號不在名單上");
    need(!st.locked_until || new Date(st.locked_until) < new Date(), "連續輸錯太多次，請 15 分鐘後再試，或請老師重設");
    if (!st.pin_hash) {
      need(/^\d{4,6}$/.test(pin), "PIN 要是 4 到 6 位數字");
      // 以「還沒有 PIN」為條件寫入，兩個人同時搶同一個座號時只有一個會成功
      const set = await q(db.from("students").update({ pin_hash: await hashPin(pin), fails: 0, locked_until: null }).eq("id", st.id).is("pin_hash", null).select("id"));
      need(set.length === 1, "這個座號剛剛被別人設定了 PIN，如果不是你，請找老師重設", 409);
    } else if (!(await checkPin(pin, st.pin_hash))) {
      const fails = st.fails + 1;
      await q(db.from("students").update({ fails, locked_until: fails >= 5 ? new Date(Date.now() + 15 * 60000).toISOString() : null }).eq("id", st.id));
      throw new Fail(fails >= 5 ? "連續輸錯 5 次，已鎖定 15 分鐘" : `PIN 不正確（還可以再試 ${5 - fails} 次）`, 401);
    } else await q(db.from("students").update({ fails: 0, locked_until: null }).eq("id", st.id));
    const token = randHex(32);
    await q(db.from("tokens").insert({ token, student_id: st.id, expires_at: new Date(Date.now() + 180 * 86400000).toISOString() }));
    return { token };
  },

  async me({ token }) {
    const me = await student(token);
    const cls = await q(db.from("classes").select("id, name, code").eq("id", me.class_id).single());
    const sessions = await q(db.from("sessions").select("id, code, status, round, settings, ranking, created_at").eq("class_id", me.class_id).order("created_at", { ascending: false }));
    const out = [];
    for (const s of sessions) {
      const p = await pack(s.code);
      const mine = s.ranking?.rows?.find((r) => r.id === me.id);
      out.push({ id: s.id, status: s.status, round: s.round, created_at: s.created_at, fog: p.fog, title: showTitle(p, s) ? p.title : "", range: C.hidesYears(p, s.settings) && s.status === "running" ? null : metaOf(p).period, who: p.identity.who, result: mine ? { rank: mine.rank, steady: mine.steady, cum: mine.cum, points: mine.points } : null });
    }
    return { me, cls, sessions: out };
  },

  // 大廳的排行榜：最近一次揭曉的劇本（本週榜）＋學期積分榜。只有名字、頭像、名次與分數
  async board({ token }) {
    const me = await student(token);
    const sessions = await q(db.from("sessions").select("id, code, ranking, revealed_at, created_at").eq("class_id", me.class_id).eq("status", "revealed").order("created_at"));
    const studs = await q(db.from("students").select("id, seat, nickname, avatar, bot").eq("class_id", me.class_id).order("seat"));
    const last = sessions[sessions.length - 1];
    const week = last ? {
      title: (await pack(last.code)).title, at: last.revealed_at,
      rows: (last.ranking?.rows || []).map((r) => ({ name: r.name, avatar: r.avatar || null, npc: !!r.npc, bot: r.bot || null, type: r.type || null, rank: r.rank ?? null, points: r.points ?? null, steady: r.steady, cum: r.cum, me: r.id === me.id })),
    } : null;
    const semester = studs.filter((x) => !x.bot).map((x) => {
      const per = sessions.map((s) => s.ranking?.rows?.find((r) => r.id === x.id) || null);
      return { name: x.nickname || `${x.seat} 號`, avatar: x.avatar, me: x.id === me.id, played: per.filter(Boolean).length, total: per.reduce((a, r) => a + (r?.points || 0), 0), best: per.reduce((a, r) => (r && (a == null || r.rank < a) ? r.rank : a), null) };
    }).sort((a, b) => b.total - a.total || (a.best ?? 99) - (b.best ?? 99));
    return { week, semester, count: sessions.length };
  },

  async profile({ token, nickname, avatar }) {
    const me = await student(token);
    await q(db.from("students").update({ nickname: String(nickname || "").slice(0, 8), avatar }).eq("id", me.id));
    return { ok: true };
  },

  async state({ token, sessionId }) {
    const me = await student(token);
    const { s, p } = await sessionCtx(sessionId);
    need(s.class_id === me.class_id, "這不是你班上的場次", 403);
    const pl = await playOf(p, s, me.id);
    const pub = { id: s.id, status: s.status, round: s.round, deadline: s.deadline, extra_at: s.extra_at, settings: s.settings };
    if (s.status === "running") {
      return { session: pub, pack: C.visiblePack(p, s.round, s.settings), state: pl.state, report: pl.report };
    }
    // 揭曉後：完整資料包（含真名、出處、覆盤）、全班排名、自己的徽章
    return { session: pub, pack: p, state: pl.state, report: pl.report, ranking: s.ranking, badges: [...(pl.badges || []), ...(pl.teacher_badges || [])], reflection: pl.reflection, deep: pl.deep };
  },

  async submit({ token, sessionId, orders = [], reason = "", judgments = {}, viewed = {}, trapAnswers = {} }) {
    const me = await student(token);
    const { s, p } = await sessionCtx(sessionId);
    need(s.class_id === me.class_id, "這不是你班上的場次", 403);
    need(s.status === "running", "這個場次已經結束");
    need(!s.deadline || Date.now() < new Date(s.deadline).getTime() + 5000, "倒數已結束，本回合視為觀望");
    const pl = await playOf(p, s, me.id);
    let st = pl.state;
    need(st.i === s.round, "回合已經變了，請重新整理");
    // 只接受到本回合為止的判讀與看卡紀錄
    for (const [k, v] of Object.entries(judgments)) if (+k.split("-")[0] <= s.round && ["signal", "noise"].includes(v)) st.judgments[k] = v;
    for (const [id, i] of Object.entries(viewed)) if (st.viewed[id] == null && E.product(p, id) && +i <= s.round) st.viewed[id] = +i;
    for (const [id, t] of Object.entries(trapAnswers)) if (E.product(p, id)?.category === "trap") st.trapAnswers[id] = String(t).slice(0, 200);
    try {
      st = E.submit(p, st, orders.slice(0, 40), { reason: String(reason).slice(0, 200), cryptoCap: s.settings.cryptoCap ?? 10 });
    } catch (e) { throw new Fail(e.message); }
    await q(db.from("plays").update({ state: st, updated_at: new Date().toISOString() }).eq("session_id", s.id).eq("student_id", me.id));
    return { state: st };
  },

  async reflect({ token, sessionId, reflection, deep }) {
    const me = await student(token);
    const patch = { updated_at: new Date().toISOString() };
    if (reflection != null) patch.reflection = String(reflection).slice(0, 300);
    if (deep != null) patch.deep = { round: +deep.round || 0, text: String(deep.text || "").slice(0, 1000) };
    await q(db.from("plays").update(patch).eq("session_id", sessionId).eq("student_id", me.id));
    return { ok: true };
  },
};

// ---------- 老師 ----------
const T = {
  async t_overview() {
    const classes = await q(db.from("classes").select("id, name, code, settings, created_at").order("created_at"));
    const sessions = await q(db.from("sessions").select("id, class_id, code, status, round, created_at").order("created_at", { ascending: false }));
    const packs = await q(db.from("packs").select("code, data->title, data->fog, data->blind_label, data->identity->who, data->capital, data->currency->unit"));
    return { classes, sessions, packs };
  },

  async t_uploadPack({ pack: p }) {
    need(p && p.code && Array.isArray(p.products) && p.rounds?.length === 9 && p.dates?.length === p.start + 9, "資料包格式不正確");
    await q(db.from("packs").upsert({ code: p.code, data: p, updated_at: new Date().toISOString() }));
    packCache.delete(p.code);
    return { code: p.code, title: p.title };
  },

  async t_createClass({ name }) {
    need(name, "請輸入班級名稱");
    for (let k = 0; k < 5; k++) {
      const code = randCode(6);
      const { data, error } = await db.from("classes").insert({ name, code, settings: { timer: 240, cryptoCap: 10, trap: true, showYears: false } }).select().single();
      if (!error) return data;
    }
    throw new Fail("建立失敗，請再試一次", 500);
  },

  async t_renameClass({ classId, name }) {
    need(String(name || "").trim(), "請輸入班級名稱");
    await q(db.from("classes").update({ name: String(name).trim().slice(0, 40) }).eq("id", classId));
    return { ok: true };
  },

  // 刪除班級：名單、場次、所有紀錄一起刪除（資料表設了 on delete cascade），無法復原
  async t_deleteClass({ classId, confirm }) {
    const cls = await q(db.from("classes").select("name").eq("id", classId).single());
    need(confirm === cls.name, "請輸入完整的班級名稱確認刪除");
    await q(db.from("classes").delete().eq("id", classId));
    return { ok: true };
  },

  async t_classSettings({ classId, settings }) {
    await q(db.from("classes").update({ settings }).eq("id", classId));
    return { ok: true };
  },

  async t_importStudents({ classId, rows }) {
    need(Array.isArray(rows) && rows.length, "名單是空的");
    const existing = await q(db.from("students").select("seat, init_code").eq("class_id", classId));
    const codes = Object.fromEntries(existing.map((x) => [x.seat, x.init_code]));
    const up = rows.filter((r) => +r.seat > 0 && +r.seat < 900).map((r) => ({ class_id: classId, seat: +r.seat, nickname: String(r.nickname || "").slice(0, 8), init_code: codes[+r.seat] ?? "" }));
    need(up.length, "名單是空的（座號要是 1 到 899）");
    await q(db.from("students").upsert(up, { onConflict: "class_id,seat" }));
    return T.t_students({ classId });
  },

  async t_students({ classId }) {
    const list = await q(db.from("students").select("id, seat, nickname, pin_hash, locked_until, bot").eq("class_id", classId).order("seat"));
    return { students: list.map((x) => ({ id: x.id, seat: x.seat, nickname: x.nickname, bot: x.bot || null, has_pin: !!x.pin_hash, locked: !!x.locked_until && new Date(x.locked_until) > new Date() })) };
  },

  // 清掉 PIN 與登入狀態；學生下次登入時自己重新設定
  async t_resetPin({ studentId }) {
    await q(db.from("students").update({ pin_hash: null, fails: 0, locked_until: null }).eq("id", studentId));
    await q(db.from("tokens").delete().eq("student_id", studentId));
    return { ok: true };
  },

  async t_updateStudent({ studentId, seat, nickname }) {
    const patch = {};
    if (seat != null) { need(Number.isInteger(+seat) && +seat > 0 && +seat < 900, "座號要是 1 到 899 的整數"); patch.seat = +seat; }
    if (nickname != null) patch.nickname = String(nickname).slice(0, 8);
    need(Object.keys(patch).length, "沒有要修改的內容");
    const { error } = await db.from("students").update(patch).eq("id", studentId);
    need(!error, error?.code === "23505" ? "這個座號已經有人了" : error?.message, 400);
    return { ok: true };
  },

  // 刪除學生：他在所有場次的紀錄一起刪除；已揭曉的榜單不會重算
  async t_deleteStudent({ studentId }) {
    await q(db.from("students").delete().eq("id", studentId));
    return { ok: true };
  },

  // 虛擬學生：座號從 901 起，不能登入，收盤時由伺服器依風格下單；上榜但不占名次
  async t_addBot({ classId, style, name }) {
    need(E.BOT_STYLES[style], "沒有這種理財風格");
    const cur = await q(db.from("students").select("seat").eq("class_id", classId).gte("seat", 901).order("seat", { ascending: false }).limit(1));
    need(!cur.length || cur[0].seat < 920, "虛擬學生最多 20 位");
    const k = Object.keys(E.BOT_STYLES).indexOf(style);
    const avatar = { skin: k % 4, hair: (k * 2 + 1) % 5, hc: (k + 2) % 5, acc: (k + 1) % 4, bg: k % 6, shirt: (k + 3) % 4 };
    await q(db.from("students").insert({ class_id: classId, seat: cur.length ? cur[0].seat + 1 : 901, nickname: String(name || E.BOT_STYLES[style].name).slice(0, 8), init_code: "", bot: style, avatar }));
    return T.t_students({ classId });
  },

  async t_createSession({ classId, code, settings }) {
    const cls = await q(db.from("classes").select("settings").eq("id", classId).single());
    await pack(code);
    const s = await q(db.from("sessions").insert({ class_id: classId, code, settings: { ...cls.settings, ...(settings || {}) } }).select().single());
    return s;
  },

  async t_session({ sessionId }) {
    const { s, p } = await sessionCtx(sessionId);
    const { studs, by } = await allStates(s, p);
    const states = Object.fromEntries(studs.filter((x) => by[x.id]).map((x) => [x.id, by[x.id].state]));
    const roster = studs.map((x) => {
      const st = by[x.id]?.state;
      const m = st ? E.metrics(p, st) : null;
      return { id: x.id, seat: x.seat, nickname: x.nickname, avatar: x.avatar, bot: x.bot || null, joined: !!st, submitted: !!st?.submits.some((y) => y.i === s.round && !y.auto), value: m?.value, cum: m?.cum, mdd: m?.mdd, steady: m?.steady, reason: st?.submits.find((y) => y.i === s.round)?.reason || "", badges: by[x.id]?.badges || [], teacher_badges: by[x.id]?.teacher_badges || [], reflection: by[x.id]?.reflection || "" };
    });
    const stats = s.round > 0 && Object.keys(states).length ? C.classStats(p, states, s.round - 1) : null;
    return { session: s, meta: metaOf(p), pack: s.status === "running" ? C.visiblePack(p, s.round, s.settings) : p, prep: s.status === "running" ? { news: p.rounds[s.round].news.map((x) => x.type), label: p.rounds[s.round].label, date: p.rounds[s.round].date } : null, roster, stats };
  },

  async t_timer({ sessionId, seconds }) {
    const s = await q(db.from("sessions").select("deadline").eq("id", sessionId).single());
    const base = s.deadline && new Date(s.deadline) > new Date() && seconds === 60 ? new Date(s.deadline).getTime() : Date.now();
    const deadline = seconds > 0 ? new Date(base + seconds * 1000).toISOString() : null;
    await q(db.from("sessions").update({ deadline }).eq("id", sessionId));
    return { deadline };
  },

  async t_extra({ sessionId }) {
    await q(db.from("sessions").update({ extra_at: new Date().toISOString() }).eq("id", sessionId));
    return { ok: true };
  },

  async t_close({ sessionId, round }) {
    const { s, p } = await sessionCtx(sessionId);
    need(s.status === "running", "這個場次已經結束");
    need(round === s.round, "回合已經推進過了");
    const { studs, by } = await allStates(s, p);
    const states = {};
    for (const x of studs) states[x.id] = by[x.id]?.state || newState(p, s.round);
    const bots = Object.fromEntries(studs.filter((x) => x.bot).map((x) => [x.id, x.bot]));
    const { states: next, reports } = C.closeRound(p, states, s.settings, bots);
    const who = studs.map((x) => ({ id: x.id, name: x.nickname || `${x.seat} 號`, avatar: x.avatar, bot: x.bot || null }));
    const stand = C.standings(p, who, states, next);
    for (const id of Object.keys(stand)) reports[id] = { ...reports[id], standing: stand[id] };
    const nr = s.round + 1;
    const done = nr >= 8;
    const patch = { round: nr, extra_at: null, deadline: !done && s.settings.timer > 0 ? new Date(Date.now() + s.settings.timer * 1000).toISOString() : null };
    let rank = null;
    if (done) {
      rank = C.ranking(p, studs.map((x) => ({ id: x.id, name: x.nickname || `${x.seat} 號`, avatar: x.avatar, bot: x.bot || null, state: next[x.id] })));
      Object.assign(patch, { status: "revealed", ranking: { rows: rank.rows }, revealed_at: new Date().toISOString() });
    }
    // 以「回合仍是 round」為條件更新，避免重複收盤
    const upd = await q(db.from("sessions").update(patch).eq("id", s.id).eq("round", s.round).select("id"));
    need(upd.length === 1, "回合已經推進過了");
    const rows = studs.map((x) => ({ session_id: s.id, student_id: x.id, state: next[x.id], report: reports[x.id], badges: rank ? rank.badges[x.id] ?? null : by[x.id]?.badges ?? null, updated_at: new Date().toISOString() }));
    await q(db.from("plays").upsert(rows, { onConflict: "session_id,student_id" }));
    return { round: nr, status: done ? "revealed" : "running" };
  },

  async t_badge({ sessionId, studentId, badge, on }) {
    const pl = await q(db.from("plays").select("teacher_badges").eq("session_id", sessionId).eq("student_id", studentId).single());
    const set = new Set(pl.teacher_badges || []);
    on ? set.add(badge) : set.delete(badge);
    await q(db.from("plays").update({ teacher_badges: [...set] }).eq("session_id", sessionId).eq("student_id", studentId));
    return { teacher_badges: [...set] };
  },

  async t_export({ sessionId }) {
    const { s, p } = await sessionCtx(sessionId);
    const { studs, by } = await allStates(s, p);
    const rows = [];
    for (const x of studs) {
      const pl = by[x.id];
      if (!pl) continue;
      const st = pl.state, m = E.metrics(p, st), j = E.judgeScore(p, st);
      const rk = s.ranking?.rows?.find((r) => r.id === x.id);
      rows.push({ seat: x.bot ? "虛擬" : x.seat, nickname: x.bot ? `${x.nickname}（${E.BOT_STYLES[x.bot]?.name || x.bot}）` : x.nickname, rank: rk?.rank ?? "", points: rk?.points ?? "", value: Math.round(m.value), cum: m.cum.toFixed(2), mdd: m.mdd.toFixed(2), steady: m.steady.toFixed(2), judge: `${j.right}/${j.total}`, badges: [...(pl.badges || []), ...(pl.teacher_badges || [])].map((b) => E.BADGES[b]?.name || b).join("、"), reasons: st.submits.map((y) => `R${y.i + 1}:${y.auto ? "未提交" : y.reason}`).join("｜"), reflection: pl.reflection || "", deep: pl.deep?.text || "" });
    }
    return { title: p.title, rows };
  },

  async t_semester({ classId }) {
    const sessions = await q(db.from("sessions").select("id, code, ranking, created_at").eq("class_id", classId).eq("status", "revealed").order("created_at"));
    const studs = await q(db.from("students").select("id, seat, nickname, bot").eq("class_id", classId).order("seat"));
    const table = studs.filter((x) => !x.bot).map((x) => {
      const per = sessions.map((s) => s.ranking?.rows?.find((r) => r.id === x.id) || null);
      return { seat: x.seat, nickname: x.nickname, per: per.map((r) => (r ? { rank: r.rank, points: r.points, steady: r.steady } : null)), total: per.reduce((a, r) => a + (r?.points || 0), 0) };
    });
    table.sort((a, b) => b.total - a.total);
    const titles = [];
    for (const s of sessions) titles.push((await pack(s.code)).title);
    return { titles, table };
  },

  async t_deleteSession({ sessionId }) {
    await q(db.from("sessions").delete().eq("id", sessionId));
    return { ok: true };
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const body = await req.json();
    const a = body.action;
    if (S[a]) return json(await S[a](body));
    if (T[a]) { await teacher(req); return json(await T[a](body)); }
    throw new Fail("未知的動作");
  } catch (e) {
    return json({ error: e.message || String(e) }, e.status || 500);
  }
});
