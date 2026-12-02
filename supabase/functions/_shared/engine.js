// 花商投資教室 2.0 引擎：純函式，不碰 DOM。瀏覽器與 node --test 共用。
// 時間點 i（0–8）＝ pack.dates[pack.start + i]。在時間點 i 下單、以 i 的價格成交；推進到 i+1 才結算損益。

export const ROUNDS = 8;
const EPS = 1e-9;

export const at = (pack, i) => pack.start + i;
export const isLocal = (pack, p) => p.currency === pack.currency.code;
export const fxAt = (pack, ccy, i) => (ccy === pack.currency.code ? 1 : pack.fx[ccy][at(pack, i)]);
// 當地貨幣報價
export const price = (pack, p, i) => {
  const v = p.px[at(pack, i)];
  return v == null ? null : v * fxAt(pack, p.currency, i);
};
export const product = (pack, id) => pack.products.find((p) => p.id === id);
// 可以買零碎單位的商品（以金額下單）
export const fractional = (p) => !["stock", "etf"].includes(p.kind);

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

export function feeFor(pack, p, side, amount, i, qty = null) {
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

export function newGame(pack, opts = {}) {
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

export function holdingsValue(pack, st, i = st.i) {
  let v = 0;
  for (const [id, q] of Object.entries(st.hold)) {
    const p = product(pack, id);
    v += q * (price(pack, p, i) || 0);
  }
  return v;
}
export const totalValue = (pack, st, i = st.i) => st.cash + holdingsValue(pack, st, i);

// 檢查並試算一籃委託。orders: [{id, side:'buy'|'sell', qty}]（qty 為數量；零碎商品可為小數）
export function preview(pack, st, orders, opts = {}) {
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

export function sectorWeights(pack, hold, cash, i) {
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
export function submit(pack, st, orders, { reason = "", auto = false, cryptoCap = 10 } = {}) {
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
export function advance(pack, st) {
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
export function metrics(pack, st) {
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

export function judgeScore(pack, st) {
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

export function simulateNPC(pack, npc) {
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
export const BOT_STYLES = {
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
export function botOrders(pack, st, style) {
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
export function botSubmit(pack, st, style) {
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
export const BADGES = {
  calm: { name: "冷靜的手", desc: "跌最深的那一回合，沒有賣出任何部位" },
  look: { name: "先看再買", desc: "每一筆買進前，都先看過那檔商品的公司卡" },
  spread: { name: "分散", desc: "全程沒有任何單一產業超過總資產一半" },
  thrift: { name: "成本意識", desc: "手續費與稅加起來低於本金 1%" },
  noscam: { name: "抗拒阿飆", desc: "每一則詐騙訊息都判為雜訊，也沒有買陷阱商品" },
  beatdca: { name: "擊敗定期定額", desc: "劇本終值高於定期定額的上班族" },
  buyback: { name: "敢買回來", desc: "在谷底或谷底後一回合有淨買進" },
};

export function badges(pack, st, npcResults = []) {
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
export const TEACHER_BADGES = {
  detective: { name: "偵探", desc: "在某檔商品出事前就減碼，理由提到負債、估值或「看不懂」" },
  consistent: { name: "言行一致", desc: "反思寫的策略，和實際操作一致" },
  bestreason: { name: "最佳理由", desc: "老師或全班票選的最佳理由" },
};

// 學期積分（F1 式）
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
