// 花商投資教室 2.0 學生端：時代導入 → 8 回合交易 → 翻牌 → 開榜 → 覆盤
// 連線模式（config.js 有 Supabase 設定）：全班同步，老師收盤；資料由伺服器每回合只給「到今天為止」的部分。
// 單機模式（沒有設定）：讀本機 game/packs/，供老師備課與開發測試。
import * as E from "./engine.js";
import { CONFIG } from "./config.js";
import { avatar, guide, AFEI, AVCLIP, SKIN, HAIRC, BGS, SHIRT, HAIRS, ACCS } from "./art.js";
import { lineChart, spark } from "./chart.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const app = $("#app");

// ---------- 儲存（全部包 try/catch：私密視窗可能沒有 localStorage） ----------
const store = {
  get(k, d = null) { try { const v = localStorage.getItem("cs2." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("cs2." + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem("cs2." + k); } catch {} },
  clearAll() { try { Object.keys(localStorage).filter((k) => k.startsWith("cs2.")).forEach((k) => localStorage.removeItem(k)); } catch {} },
};

const rnd = (n) => Math.floor(Math.random() * n);
const ONLINE = !!CONFIG.SUPABASE_URL;
async function api(action, body = {}) {
  let r;
  try {
    r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/api`, { method: "POST", headers: { "Content-Type": "application/json", apikey: CONFIG.ANON_KEY, Authorization: `Bearer ${CONFIG.ANON_KEY}` }, body: JSON.stringify({ action, token: store.get("token"), ...body }) });
  } catch { throw Object.assign(new Error("連不上伺服器，請檢查網路"), { status: 0 }); }
  const j = await r.json().catch(() => ({ error: "伺服器回應異常" }));
  if (!r.ok || j.error) throw Object.assign(new Error(j.error || "發生錯誤"), { status: r.status });
  return j;
}
async function pollSession(id) {
  const r = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/sessions_public?id=eq.${encodeURIComponent(id)}&select=*`, { headers: { apikey: CONFIG.ANON_KEY, Authorization: `Bearer ${CONFIG.ANON_KEY}` }, cache: "no-store" });
  if (!r.ok) throw new Error("poll");
  return (await r.json())[0];
}
const S = {
  view: "home",
  index: [],
  profile: store.get("profile") || { nick: "", av: { skin: rnd(4), hair: rnd(5), hc: rnd(5), acc: rnd(4), bg: rnd(6), shirt: rnd(4) } },
  settings: Object.assign({ timer: 240, cryptoCap: 10, trap: true, sound: false, showYears: false }, store.get("settings") || {}),
  pack: null, game: null, npcs: [], basket: [], sel: null, tab: "news", side: "buy", qty: "",
  m: "main", deadline: 0, report: null, flipped: new Set(), rankShown: 0, rankBy: "steady", yearShown: false,
  toast: null, extraShown: {}, reasonDraft: "", reasonTag: "",
  online: null, // {id, round, status, deadline, extra_at, submitted}
  me: null, lobby: null, ranking: null, badgesOnline: [], reflection: "", deep: null, fullPack: null,
  login: null, // {code, name, seats, seat, loading}
  board: null, boardTab: "week", fresh: false, // fresh：剛收盤，下一個交易畫面要播漲跌動畫
};
let pollId = 0;
let timerId = 0, toastId = 0, extraId = 0;

// ---------- 格式 ----------
const cur = () => S.pack.currency;
const money = (v, d = 0) => `${(+v).toLocaleString("zh-TW", { minimumFractionDigits: d, maximumFractionDigits: d })} ${cur().unit}`;
const fmtPx = (v) => (v == null ? "—" : v === 0 ? "0" : v >= 1000 ? Math.round(v).toLocaleString("zh-TW") : v >= 10 ? v.toFixed(2) : v >= 1 ? v.toFixed(3) : v.toPrecision(3));
const pct = (v, d = 2) => (v == null || !isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(d)}%`);
const dir = (v) => (v > 1e-9 ? "up" : v < -1e-9 ? "down" : "flat");
const blind = () => S.pack.fog === "blind";
// 遊戲進行中隱藏年份（防止學生拿年份去查答案）：全盲一律隱藏；半盲預設隱藏，老師可在課堂設定改顯示；明牌不隱藏
const hy = () => (S.pack.partial ? S.pack.hidden_years && !S.yearShown : blind() || (S.pack.fog === "half" && !S.settings.showYears && !S.yearShown));
function yearRange(code, y0, y1) {
  const opts = [];
  for (let lo = Math.ceil((y1 - 20) / 5) * 5; lo <= y0; lo += 5) if (lo + 20 <= new Date().getFullYear()) opts.push(lo);
  const h = [...code].reduce((a, c) => a + c.charCodeAt(0), 0);
  const lo = opts.length ? opts[h % opts.length] : y0;
  return `${lo}–${lo + 20} 年間`;
}
const packRange = (p) => p.year_range || yearRange(p.code, new Date(p.dates[p.start]).getFullYear(), new Date(p.dates[p.start + 8]).getFullYear());
// 月日（不含年）：「2007-07-17」→「7 月 17 日」、「2007-06」→「6 月」
const md = (d) => { const m = String(d || "").match(/^\d{4}-(\d{2})(?:-(\d{2}))?/); return m ? `${+m[1]} 月${m[2] ? ` ${+m[2]} 日` : ""}` : ""; };
// 把文字裡的西元年遮成「某年」，例如「1987 年 1 月」→「某年 1 月」、「1920–21 年」→「某些年」
const my = (t) => (hy() ? String(t ?? "").replace(/(1[89]\d\d|20[0-2]\d)\s*[–-]\s*\d{2,4}\s*年/g, "某些年").replace(/(1[89]\d\d|20[0-2]\d)(?=\s*年)/g, "某").replace(/(1[89]\d\d|20[0-2]\d)(?=\s*(以來|還|的))/g, "某年") : String(t ?? ""));
function dlabel(gi) {
  const p = S.pack;
  if (hy()) {
    const r = gi - p.start;
    if (r < 0) return "開局前";
    if (r === 0) return `開局・${md(p.dates[gi])}`;
    const m = Math.round((new Date(p.dates[gi]) - new Date(p.dates[p.start])) / (30.44 * 86400000));
    return `第 ${r} 回合・${md(p.dates[gi])}（開局後 ${m} 個月）`;
  }
  const d = new Date(p.dates[gi]);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}
const ym = (s) => { const d = new Date(s); return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`; };
const qtyLabel = (p, q) => (E.fractional(p) ? `${(+q).toLocaleString("zh-TW", { maximumFractionDigits: 4 })} ${p.unit_label}` : p.unit > 1 && q % p.unit === 0 ? `${q / p.unit} ${p.unit_label}` : `${(+q).toLocaleString("zh-TW")} 股`);
const NPCAV = { dca: { skin: 0, hair: 4, hc: 0, acc: 1, bg: 2, shirt: 0 }, allin: { skin: 1, hair: 0, hc: 3, acc: 2, bg: 1, shirt: 2 }, cash: { skin: 3, hair: 2, hc: 4, acc: 1, bg: 3, shirt: 3 }, scam: { skin: 2, hair: 1, hc: 1, acc: 0, bg: 5, shirt: 1 } };
const TAGS = ["看好前景", "擔心風險", "跟著新聞", "分散配置", "便宜就買", "先觀望"];
const CAT = { stock: "股票", fund: "基金", bond: "債券", hedge: "避險與其他", trap: "結構型商品", crypto: "高波動資產" };
const CATC = { stock: "var(--c1)", fund: "var(--c3)", bond: "var(--c5)", hedge: "var(--c4)", trap: "var(--seal)", crypto: "var(--c6)", cash: "var(--c7)" };

// ---------- 載入 ----------
async function loadIndex() {
  try {
    const r = await fetch("packs/index.json", { cache: "no-cache" });
    S.index = r.ok ? await r.json() : [];
  } catch { S.index = []; }
}
async function loadPack(code) {
  const r = await fetch(`packs/${code}.json`, { cache: "no-cache" });
  if (!r.ok) throw new Error("劇本載入失敗");
  const p = await r.json();
  // 老師設定：陷阱商品、比特幣上限 0% 時整檔不顯示
  p.products = p.products.filter((x) => !(x.category === "trap" && !S.settings.trap) && !(x.category === "crypto" && S.settings.cryptoCap === 0));
  return p;
}

// ---------- 首頁 ----------
function viewHome() {
  const recs = Object.fromEntries(S.index.map((s) => [s.code, store.get("rec." + s.code)]));
  const runs = Object.fromEntries(S.index.map((s) => [s.code, store.get("run." + s.code)]));
  const pr = S.profile;
  const total = S.index.reduce((a, s) => a + (recs[s.code] ? 1 : 0), 0);
  app.innerHTML = `<main class="wrap home">
  <div class="hero">${guide("ceo", "happy", 120)}
    <div style="display:grid;gap:10px">
      <div style="display:flex;gap:12px;align-items:center"><span class="seal-mark">商</span><h1>花商投資教室</h1></div>
      <div class="bubble"><b>顧霆琛・花商集團總裁</b><p>每一個劇本，都是一段真的發生過的歷史。你只會知道當時的人知道的事。結局？走完，我才告訴你。</p></div>
    </div>
  </div>
  <section class="card profile">
    ${avatar(pr.av, 56)}
    <label>暱稱 <input id="nick" maxlength="8" value="${esc(pr.nick)}" placeholder="最多 8 字"></label>
    <button class="btn ghost sm" data-act="avedit">換造型</button>
    <span class="muted small">已完成 ${total}／${S.index.length} 個劇本</span>
    <span style="margin-left:auto;display:flex;gap:8px"><button class="btn ghost sm" data-act="settings">⚙ 課堂設定</button></span>
    <div id="avbox" class="hide" style="width:100%"></div>
  </section>
  <h2>選擇劇本</h2>
  ${S.index.length ? "" : `<p class="card">找不到劇本資料。請先執行 <code>python -X utf8 data/tools/sync_packs.py</code> 把驗證通過的資料包複製到 <code>game/packs/</code>。</p>`}
  <div class="scen-grid">${S.index.map((s, k) => {
    const rec = recs[s.code], run = runs[s.code];
    const st = rec ? `<span class="st done">已完成　穩健分 ${rec.steady.toFixed(1)}</span>` : run ? `<span class="st">進行中・第 ${run.game.i} 回合</span>` : "";
    return `<button class="scen" data-act="pick" data-code="${s.code}" style="--sc:${s.color || "#24407a"}">
      ${st}<div class="yr">${hideCard(s, rec) ? `<span style="font-size:26px">${esc((() => { const [a, b = a] = s.period.split("–").map(Number); return yearRange(s.code, a, b); })())}</span>` : esc(s.period)}<small>劇本 ${k + 1}・${esc(hideCard(s, rec) ? (s.fog === "blind" ? s.blind_label : "未知的年代") : s.title)}</small></div>
      <div class="body"><div>${esc(s.hook || "")}</div><div class="who">身分：${esc(s.who)}・本金 ${Number(s.capital).toLocaleString("zh-TW")} ${esc(s.unit)}${s.fog === "open" ? "・明牌" : s.fog === "blind" ? "・全盲" : ""}</div></div>
    </button>`;
  }).join("")}</div>
  <p class="foot">價格、新聞與公司資料皆取自真實歷史並附出處，商品名稱在劇本結束前經過改寫。漲跌顏色依台灣慣例，紅漲綠跌。本遊戲不使用真實金錢。士鈞老師設計</p>
</main>`;
  $("#nick").addEventListener("input", (e) => { S.profile.nick = e.target.value.slice(0, 8); store.set("profile", S.profile); });
}

// ---------- 連線模式：登入（班級連結＋座號＋自設 PIN） ----------
// 老師給的連結長這樣：…/game/?c=班級代碼。學生不用打代碼，點自己的座號、第一次自己設 PIN。
const urlCode = () => { try { return (new URLSearchParams(location.search).get("c") || "").trim().toUpperCase(); } catch { return ""; } };
const loginShell = (say, body) => `<main class="wrap home loginpage">
  <div class="hero">${guide("ceo", "calm", 104)}<div style="display:grid;gap:10px"><div style="display:flex;gap:12px;align-items:center"><span class="seal-mark">商</span><h1>花商投資教室</h1></div>
    <div class="bubble"><b>顧霆琛</b><p>${say}</p></div></div></div>${body}
  <p class="foot">PIN 只有你自己知道，忘記了請找老師重設。士鈞老師設計</p></main>`;

async function loadRoster(code, msg = "") {
  S.login = { code, loading: true };
  viewLogin();
  try {
    const r = await api("roster", { classCode: code });
    S.login = { code, name: r.name, seats: r.seats };
    viewLogin(msg);
  } catch (e) { S.login = { code: "", manual: true }; viewLogin(e.message); }
}

function viewLogin(msg = "") {
  const L = S.login || (S.login = { code: "" });
  const last = store.get("lastLogin") || {};
  const err = msg ? `<p class="errs" role="alert">${esc(msg)}</p>` : "";
  // 1. 還不知道是哪一班：網址有帶代碼就直接用，否則用上次的，都沒有才請學生輸入
  if (!L.seats && !L.loading) {
    const code = L.manual ? "" : urlCode() || last.cls || "";
    if (code) { loadRoster(code); return; }
    app.innerHTML = loginShell("掃老師投影的 QR code，這是最快的路。掃不了？那就輸入黑板上的班級代碼。", `<form class="card" id="codef" style="display:grid;gap:12px">
      <label class="lbl">班級代碼<input name="cls" class="bigin" autocomplete="off" autocapitalize="characters" maxlength="8" placeholder="6 個英數字"></label>${err}
      <button class="btn seal" type="submit">下一步</button></form>`);
    $("#codef").addEventListener("submit", (e) => { e.preventDefault(); const c = new FormData(e.target).get("cls").trim().toUpperCase(); if (c) loadRoster(c); });
    return;
  }
  if (L.loading) { app.innerHTML = loginShell("別急。我正在找你的班級。", `<p class="card muted">載入中…</p>`); return; }
  // 2. 選座號
  if (!L.seat) {
    app.innerHTML = loginShell("我的時光機，不載來路不明的人。點你的座號。", `<section class="card" style="display:grid;gap:12px">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap"><h2>${esc(L.name)}</h2><button class="btn ghost sm" data-act="lgclass">不是這一班</button></div>${err}
      ${L.seats.length ? `<div class="seatgrid">${L.seats.map((x) => `<button class="seatbtn ${x.taken ? "taken" : ""} ${String(last.seat) === String(x.seat) && last.cls === L.code ? "last" : ""}" data-act="lgseat" data-v="${x.seat}"><b>${x.seat}</b><span>${esc(x.nickname || (x.taken ? "已啟用" : "\u00a0"))}</span></button>`).join("")}</div>
      <p class="muted small">找不到自己的座號請跟老師說。${last.cls === L.code && last.seat ? `這台裝置上次登入的是 ${esc(last.seat)} 號。` : ""}</p>` : `<p class="muted">老師還沒有建立這一班的名單。</p>`}</section>`);
    return;
  }
  // 3. PIN：第一次是設定，之後是輸入
  const me = L.seats.find((x) => x.seat === L.seat) || { seat: L.seat };
  const first = !me.taken;
  app.innerHTML = loginShell(first ? "第一次來？設一組只有你知道的 PIN。記好，下次我只認它。" : "你回來了。輸入你的 PIN。", `<form class="card" id="pinf" style="display:grid;gap:14px">
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap"><h2>${esc(L.name)}・${me.seat} 號${me.nickname ? `　${esc(me.nickname)}` : ""}</h2><button class="btn ghost sm" type="button" data-act="lgback">換座號</button></div>
    <label class="lbl">${first ? "設定 PIN（4 到 6 位數字）" : "PIN"}<input name="pin" class="bigin pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off"></label>
    ${first ? `<label class="lbl">再輸入一次<input name="pin2" class="bigin pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off"></label>` : ""}${err}
    <button class="btn seal" type="submit">${first ? "設定並登入" : "登入"}</button></form>`);
  $("#pinf [name=pin]").focus();
  $("#pinf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), pin = String(f.get("pin")).trim();
    if (!/^\d{4,6}$/.test(pin)) return viewLogin("PIN 要是 4 到 6 位數字");
    if (first && pin !== String(f.get("pin2")).trim()) return viewLogin("兩次輸入的 PIN 不一樣");
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true; btn.textContent = "登入中…";
    try {
      const r = await api("login", { classCode: L.code, seat: L.seat, pin });
      store.set("token", r.token); store.set("lastLogin", { cls: L.code, seat: L.seat }); S.login = null;
      await openLobby();
    } catch (err2) {
      if (err2.status === 409) return loadRoster(L.code, err2.message); // 座號剛被別人設定
      viewLogin(err2.message);
    }
  });
}

async function openLobby() {
  stopPoll(); clearInterval(timerId);
  try {
    const [r, board] = await Promise.all([api("me"), api("board").catch(() => null)]);
    S.me = r.me; S.lobby = r; S.board = board;
    S.profile = { nick: r.me.nickname || "", av: r.me.avatar || S.profile.av };
    S.view = "lobby"; render();
  } catch (e) {
    if (e.status === 401) { store.del("token"); S.login = null; S.view = "login"; return render(); }
    app.innerHTML = `<main class="wrap home"><p class="card errs">${esc(e.message)}</p><button class="btn" data-act="home">重新整理</button></main>`;
  }
}

function viewLobby() {
  const L = S.lobby, pr = S.profile;
  const running = L.sessions.filter((s) => s.status === "running"), done = L.sessions.filter((s) => s.status !== "running");
  const card = (s) => `<button class="scen" data-act="enter" data-id="${s.id}" style="--sc:${s.status === "running" ? "#c23d2b" : "#24407a"}">
    <span class="st ${s.status === "running" ? "" : "done"}">${s.status === "running" ? `進行中・第 ${s.round + 1} 回合` : s.result ? `第 ${s.result.rank} 名・穩健分 ${s.result.steady.toFixed(1)}` : "已結束"}</span>
    <div class="yr"><span style="font-size:${s.range ? 40 : 30}px">${esc(s.range || (s.fog === "blind" ? "？？？？" : "未知的年代"))}</span><small>${esc(s.title || "時光機已就位")}</small></div>
    <div class="body"><div class="who">身分：${esc(s.who)}</div><div>${s.status === "running" ? "點這裡進入" : "翻牌、開榜與覆盤"}</div></div></button>`;
  app.innerHTML = `<main class="wrap home">
  <div class="hero">${guide("ceo", "happy", 100)}<div style="display:grid;gap:10px"><div style="display:flex;gap:12px;align-items:center"><span class="seal-mark">商</span><h1>花商投資教室</h1></div>
    <div class="bubble"><b>顧霆琛</b><p>${running.length ? "時光機已經為你發動了。點進去，別讓我等。" : "現在沒有進行中的劇本。去回顧之前的覆盤，我要看到你有進步。"}</p></div></div></div>
  <section class="card profile">
    ${avatar(pr.av, 56)}
    <span><b>${esc(L.cls.name)}・${L.me.seat} 號</b></span>
    <label>暱稱 <input id="nick" maxlength="8" value="${esc(pr.nick)}" placeholder="最多 8 字"></label>
    <button class="btn ghost sm" data-act="avedit">換造型</button>
    <span style="margin-left:auto"><button class="btn ghost sm" data-act="logout">登出</button></span>
    <div id="avbox" class="hide" style="width:100%"></div>
  </section>
  ${running.length ? `<h2>進行中</h2><div class="scen-grid">${running.map(card).join("")}</div>` : ""}
  ${boardBlock()}
  <h2>已完成的劇本</h2>
  ${done.length ? `<div class="scen-grid">${done.map(card).join("")}</div>` : `<p class="muted">還沒有完成的劇本。</p>`}
  <p class="foot">價格、新聞與公司資料皆取自真實歷史並附出處，商品名稱在劇本結束前經過改寫。漲跌顏色依台灣慣例，紅漲綠跌。本遊戲不使用真實金錢。士鈞老師設計</p></main>`;
  let tm = 0;
  $("#nick").addEventListener("input", (e) => { S.profile.nick = e.target.value.slice(0, 8); clearTimeout(tm); tm = setTimeout(saveProfile, 600); });
}
// 排行榜：本週榜（最近一次揭曉的劇本）與學期積分榜。前三名上頒獎台，其餘列表；長條依分數長出來
function boardBlock() {
  const B = S.board;
  if (!B || (!B.week && !B.semester?.length)) return "";
  const tab = B.week ? S.boardTab : "semester";
  const who = (r) => (r.npc ? NPCAV[r.type] || NPCAV.dca : r.avatar || NPCAV.dca);
  let rows, val, unit, note, title;
  if (tab === "week") {
    rows = B.week.rows; val = (r) => r.steady; unit = "穩健分"; title = `本週榜：${esc(B.week.title)}`;
    note = "穩健分＝累積報酬 − 一半的最大回撤。「當年的人」與虛擬學生上榜但不占名次。";
  } else {
    rows = B.semester.map((r, k) => ({ ...r, rank: k + 1 })); val = (r) => r.total; unit = "積分"; title = `學期積分榜（已完成 ${B.count} 個劇本）`;
    note = "每個劇本依名次給分：25、18、15、12、10、8、6、4、2、1。";
  }
  const humans = rows.filter((r) => r.rank != null);
  const top = humans.slice(0, 3);
  const max = Math.max(1, ...rows.map((r) => Math.abs(val(r))));
  const me = rows.find((r) => r.me);
  const fmt = (r) => (tab === "week" ? val(r).toFixed(1) : val(r));
  return `<section class="card board">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h2>${title}</h2>
      ${B.week ? `<span class="seg"><button aria-pressed="${tab === "week"}" data-act="boardtab" data-v="week">本週榜</button><button aria-pressed="${tab === "semester"}" data-act="boardtab" data-v="semester">學期積分</button></span>` : ""}</div>
    ${me && me.rank ? `<p class="mine">你目前第 <b class="num">${me.rank}</b> 名（共 ${humans.length} 人）・${unit} <b class="num">${fmt(me)}</b></p>` : ""}
    <div class="podium">${[1, 0, 2].map((k) => { const r = top[k]; return r ? `<div class="pod p${k + 1} ${r.me ? "me" : ""}" style="--d:${k * 0.15}s">${avatar(who(r), k === 0 ? 68 : 54)}<b>${esc(r.name)}</b><span class="num">${fmt(r)}</span><i>${k + 1}</i></div>` : `<div class="pod p${k + 1} none"></div>`; }).join("")}</div>
    <ol class="blist">${rows.map((r, k) => `<li class="${r.me ? "me" : ""} ${r.rank == null ? "ghost" : ""}" style="--d:${Math.min(k, 14) * 0.04}s"><span class="pos num">${r.rank ?? "－"}</span>${avatar(who(r), 30)}<span class="nm">${esc(r.name)}${r.npc ? `<small>當年的人</small>` : r.bot ? `<small>虛擬・${esc(E.BOT_STYLES[r.bot]?.name || "")}</small>` : ""}</span>
      <span class="bar"><i class="${val(r) < 0 ? "neg" : ""}" style="--w:${(Math.abs(val(r)) / max * 100).toFixed(1)}%"></i></span><span class="num v">${fmt(r)}</span></li>`).join("")}</ol>
    <p class="muted small">${note}</p></section>`;
}
const saveProfile = () => (ONLINE ? api("profile", { nickname: S.profile.nick, avatar: S.profile.av }).catch(() => {}) : store.set("profile", S.profile));

// 進入場次：進行中就從伺服器拿「到今天為止」的資料；揭曉後拿完整資料
async function enterSession(id, quiet = false) {
  const r = await api("state", { sessionId: id });
  const ses = r.session;
  S.settings = { ...S.settings, ...ses.settings };
  S.online = { id, round: ses.round, status: ses.status, deadline: ses.deadline, extra_at: ses.extra_at };
  S.mode = "live"; S.pack = r.pack; S.game = r.state; S.report = r.report;
  S.sel = S.sel && E.product(S.pack, S.sel) ? S.sel : S.pack.products[0].id;
  if (ses.status === "running") {
    S.npcs = [];
    const ob = store.get(`ob.${id}.${ses.round}`) || {};
    S.basket = ob.basket || []; S.reasonTag = ob.tag || ""; S.reasonDraft = ob.reason || "";
    if (!quiet) { S.view = ses.round === 0 && !S.game.submits.length && !store.get("intro." + id) ? "intro" : "play"; S.tab = "news"; S.yearShown = false; }
    startPoll();
  } else {
    stopPoll();
    S.fullPack = r.pack; S.ranking = r.ranking; S.badgesOnline = r.badges || []; S.reflection = r.reflection || ""; S.deep = r.deep;
    S.npcs = S.pack.npcs.map((n) => E.simulateNPC(S.pack, n));
    if (!quiet) { S.flipped = new Set(); S.rankShown = 0; S.yearShown = false; S.view = store.get("seen." + id) ? "debrief" : "reveal"; if (S.view === "debrief") S.yearShown = true; }
  }
  return r;
}

function startPoll() {
  stopPoll();
  pollId = setInterval(async () => {
    if (!S.online || S.mode !== "live") return;
    let row;
    try { row = await pollSession(S.online.id); } catch { return; }
    if (!row) return;
    if (row.round !== S.online.round || row.status !== S.online.status) {
      const r0 = S.online.round;
      stopPoll();
      const r = await enterSession(S.online.id, true).catch(() => null);
      if (!r) return startPoll();
      if (S.settings.sound) bell();
      const sub = r.state.submits.find((x) => x.i === r0);
      // 揭曉後的資料包是完整的，可以直接顯示收盤結果
      showSettle(r0, r.report, !!sub?.auto);
      return;
    }
    if (row.deadline !== S.online.deadline) { S.online.deadline = row.deadline; beginRound(); }
    if (row.extra_at && row.extra_at !== S.online.extra_at) {
      S.online.extra_at = row.extra_at;
      const ex = S.pack.rounds[S.game.i]?.extra;
      if (ex) { S.extraShown[S.game.i] = true; showToast(`<b>號外</b>${esc(my(ex.t))}`); if (S.view === "play" && S.tab === "news") renderMain(); }
    }
  }, 3000);
}
function stopPoll() { clearInterval(pollId); pollId = 0; }

// 首頁卡片：完成前不透露年份與標題（明牌劇本除外）
const hideCard = (s, rec) => !rec && (s.fog === "blind" || (s.fog === "half" && !S.settings.showYears));

function avEditor() {
  const a = S.profile.av;
  const g = (k, label, opts) => `<div class="opts"><span class="muted small" style="width:3em">${label}</span>${opts.map((o, i) => `<button class="opt ${o.t ? "txt" : ""}" aria-pressed="${a[k] === i}" data-act="av" data-k="${k}" data-v="${i}">${o.t ? esc(o.t) : `<span class="sw" style="background:${o.c}"></span>`}</button>`).join("")}</div>`;
  return `<div style="display:grid;gap:8px;margin-top:8px">${g("skin", "膚色", SKIN.map((c) => ({ c })))}${g("hair", "髮型", HAIRS.map((t) => ({ t })))}${g("hc", "髮色", HAIRC.map((c) => ({ c })))}${g("acc", "配件", ACCS.map((t) => ({ t })))}${g("shirt", "上衣", SHIRT.map((c) => ({ c })))}${g("bg", "背景", BGS.map((c) => ({ c })))}</div>`;
}

function settingsModal() {
  const s = S.settings;
  const sel = (k, opts) => `<span class="seg">${opts.map(([v, t]) => `<button aria-pressed="${s[k] === v}" data-act="set" data-k="${k}" data-v="${JSON.stringify(v)}">${t}</button>`).join("")}</span>`;
  modal(`<h2>課堂設定</h2>
  <div style="display:grid;gap:14px">
    <div>遊戲中顯示年份　${sel("showYears", [[false, "隱藏（建議）"], [true, "顯示"]])}<p class="muted small">隱藏時，開場只給 20 年區間，新聞只顯示月日，內文年份遮成「某年」，翻牌時才揭曉確切年份。明牌劇本不受影響。</p></div>
    <div>每回合倒數　${sel("timer", [[0, "不倒數"], [180, "3 分"], [240, "4 分"], [300, "5 分"], [480, "8 分"]])}<p class="muted small">倒數歸零仍未送出，本回合視為觀望，持股不變。</p></div>
    <div>高波動資產上限　${sel("cryptoCap", [[0, "0%（不顯示）"], [5, "5%"], [10, "10%"]])}</div>
    <div>陷阱商品（只在 2008 劇本）　${sel("trap", [[true, "開"], [false, "關"]])}</div>
    <div>收盤鐘聲　${sel("sound", [[false, "關"], [true, "開"]])}</div>
    <div style="border-top:1px dashed var(--line);padding-top:12px"><button class="btn ghost sm" data-act="wipe1">清除這台裝置的所有紀錄</button> <span id="wipeask"></span></div>
  </div>
  <div style="text-align:right"><button class="btn" data-act="close">完成</button></div>`);
}

// ---------- 通用 modal ----------
function modal(html) {
  closeModal();
  const o = document.createElement("div");
  o.className = "overlay";
  o.id = "overlay";
  o.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(o);
}
function closeModal() { $("#overlay")?.remove(); }

// ---------- 開始劇本 ----------
async function pick(code) {
  const meta = S.index.find((s) => s.code === code);
  const run = store.get("run." + code), rec = store.get("rec." + code);
  if (run) return startPlay(code, run);
  if (rec) {
    modal(`<h2>${esc(meta.fog === "blind" && !rec ? meta.blind_label : meta.title)}：已完成</h2>
      <p>正式成績只算第一次。你可以回顧覆盤，或進入「平行時空」重玩（不計分、不進排行榜），看看如果當時做了不同決定會怎樣。</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end"><button class="btn ghost" data-act="close">取消</button><button class="btn ghost" data-act="review" data-code="${code}">回顧覆盤</button><button class="btn" data-act="sandbox" data-code="${code}">進入平行時空</button></div>`);
    return;
  }
  S.pack = await loadPack(code);
  S.mode = "live";
  S.view = "intro";
  render();
}

function viewIntro() {
  const p = S.pack, id = p.identity, it = p.intro;
  const months = id.salary ? Math.round(p.capital / id.salary) : null;
  app.innerHTML = `<main class="wrap intro">
  <div class="timewarp">${hy() ? `<span style="font-size:.55em">${packRange(p)}的某一天</span>` : new Date(p.dates[p.start]).getFullYear()}</div>
  <div class="hero">${guide("ceo", "calm", 104)}<div class="bubble"><b>顧霆琛</b><p>${esc(my(p.rounds[0].sui.before))}</p></div></div>
  <div class="igrid">
    <section class="card idcard"><h2>你的身分</h2><dl>
      <dt>身分</dt><dd>${esc(id.who)}${id.age ? `，${id.age} 歲` : ""}</dd>
      ${id.job ? `<dt>工作</dt><dd>${esc(my(id.job))}</dd>` : ""}
      ${id.salary ? `<dt>月薪</dt><dd class="num">${money(id.salary)}</dd>` : ""}
      <dt>本金</dt><dd><b class="num">${money(p.capital)}</b>${months ? `<span class="muted small">（約 ${months} 個月薪水）</span>` : ""}</dd>
      ${p.cpi_multiplier?.value && !hy() ? `<dt>換算</dt><dd class="small">當年 1 ${esc(cur().unit)}約等於今天 ${p.cpi_multiplier.value} ${esc(cur().unit)}</dd>` : ""}
    </dl><p style="margin-top:10px">${esc(my(id.story || ""))}</p></section>
    <section class="card"><h2>${hy() ? "那一年的頭條" : "這時候的頭條"}</h2><ul class="hl">${(it.headlines || []).map((h) => `<li><div class="d">${esc(hy() ? md(h.date) : h.date)}</div>${esc(my(h.t))}</li>`).join("")}</ul></section>
    <section class="card"><h2>當時的物價</h2><ul class="hl">${(it.prices || []).map((x) => `<li><b>${esc(my(x.item))}</b>　<span class="num">${esc(my(x.price))}</span></li>`).join("")}</ul>
      ${(it.pop || []).length ? `<h3 style="margin-top:14px">大家在聊</h3><ul class="hl">${it.pop.map((x) => `<li>${esc(my(x))}</li>`).join("")}</ul>` : ""}
      ${it.media ? `<h3 style="margin-top:14px">消息從哪裡來</h3><p>${esc(my(it.media))}</p>` : ""}</section>
  </div>
  <section class="card"><h2>規則</h2><ul style="margin:8px 0 0;padding-left:1.3em;display:grid;gap:4px">
    <li>共 8 回合，每回合約 4 分鐘：讀新聞、看盤、下單，點一個理由標籤後送出。送出就不能改。</li>
    <li>所有委託以當回合收盤價成交，付真實的手續費與交易稅。沒有融資、沒有借錢。</li>
    <li>成績看<b>穩健分＝累積報酬 − 0.5 × 最大回撤</b>。賺很多但中途大跌，分數也會被扣。</li>
    <li>${S.mode === "sandbox" ? "這是平行時空：不計分、不進排行榜。" : "正式成績只算第一次，關掉網頁也會從原處接續。"}</li>
  </ul></section>
  <div style="display:flex;gap:10px;justify-content:flex-end"><button class="btn ghost" data-act="home">回首頁</button><button class="btn seal" data-act="go">搭上時光機，出發</button></div>
</main>`;
}

function startPlay(code, run) {
  return (async () => {
    S.pack = S.online ? S.fullPack : await loadPack(code);
    if (run) {
      S.game = run.game; S.basket = run.basket || []; S.mode = run.game.mode; S.reasonDraft = run.reason || ""; S.reasonTag = run.tag || "";
    } else {
      S.game = E.newGame(S.pack, { mode: S.mode }); S.basket = []; S.reasonDraft = ""; S.reasonTag = "";
    }
    S.npcs = S.pack.npcs.map((n) => E.simulateNPC(S.pack, n));
    S.sel = S.sel && E.product(S.pack, S.sel) ? S.sel : S.pack.products[0].id;
    S.tab = "news"; S.view = S.game.done ? "reveal" : "play";
    S.flipped = new Set(); S.rankShown = 0; S.yearShown = false; S.extraShown = {};
    beginRound();
    render();
  })();
}
const saveRun = () => {
  if (S.online && S.mode === "live") return store.set(`ob.${S.online.id}.${S.online.round}`, { basket: S.basket, tag: S.reasonTag, reason: S.reasonDraft });
  if (S.game && !S.game.done) store.set((S.game.mode === "sandbox" ? "sand." : "run.") + S.pack.code, { game: S.game, basket: S.basket, reason: S.reasonDraft, tag: S.reasonTag });
};

function beginRound() {
  clearInterval(timerId); clearTimeout(extraId);
  if (S.view !== "play") return;
  if (S.online) {
    S.deadline = S.online.deadline ? new Date(S.online.deadline).getTime() : 0;
    if (S.deadline) timerId = setInterval(tick, 500);
    const el = $("#timer"); if (el) el.classList.toggle("hide", !S.deadline);
    if (S.online.extra_at && S.pack.rounds[S.game.i]?.extra) S.extraShown[S.game.i] = true;
    return;
  }
  if (S.settings.timer > 0) {
    S.deadline = Date.now() + S.settings.timer * 1000;
    timerId = setInterval(tick, 500);
  } else S.deadline = 0;
  const ex = S.pack.rounds[S.game.i]?.extra;
  if (ex && !S.extraShown[S.game.i]) extraId = setTimeout(() => { S.extraShown[S.game.i] = true; showToast(`<b>號外</b>${esc(ex.t)}`); if (S.tab === "news") renderMain(); }, 25000);
}
function tick() {
  const el = $("#timer");
  const left = Math.max(0, Math.ceil((S.deadline - Date.now()) / 1000));
  if (el) { el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`; el.classList.toggle("hurry", left <= 30); }
  if (left <= 0) {
    clearInterval(timerId);
    if (S.online) { if (!submittedNow()) showToast("<b>時間到</b>本回合沒有送出的人，視為觀望。等老師收盤。"); updateSubmit(); }
    else doSubmit(true);
  }
}
// 數字滾動：從 from 滾到 to。使用者要求減少動態時直接顯示結果
const calm = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
function countUp(el, from, to, fmt, ms = 1100) {
  if (!el) return;
  if (calm() || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// 上一個時間點的當地貨幣報價（行情滾動的起點）
function prevPx(p, i = g().i) {
  const a = S.pack.start + i - 1;
  if (a < 0 || p.px[a] == null) return null;
  return p.px[a] * (p.currency === cur().code ? 1 : S.pack.fx[p.currency][a]);
}
// 跑馬燈：所有商品這一回合的漲跌，依漲跌幅由大到小
function tickerHTML() {
  const p = S.pack;
  const items = p.products.map((x) => ({ x, ch: chg(x), px: E.price(p, x, g().i) })).filter((o) => o.ch != null && o.px > 0).sort((a, b) => b.ch - a.ch);
  if (!items.length) return "";
  const one = items.map((o) => `<span class="${dir(o.ch)}"><b>${esc(o.x.alias)}</b>${o.ch > 0 ? "▲" : o.ch < 0 ? "▼" : "－"}${Math.abs(o.ch).toFixed(1)}%</span>`).join("");
  return `<div class="ticker" aria-hidden="true"><div class="track" style="--n:${items.length}">${one}${one}</div></div>`;
}
function showToast(html) {
  clearTimeout(toastId);
  $("#toast")?.remove();
  const t = document.createElement("div");
  t.className = "toast"; t.id = "toast"; t.innerHTML = html; t.setAttribute("role", "status");
  document.body.appendChild(t);
  toastId = setTimeout(() => t.remove(), 9000);
}

// ---------- 交易畫面 ----------
const g = () => S.game;
const gi = () => S.pack.start + g().i;
function chg(p, i = g().i) {
  const a = S.pack.start + i;
  const now = E.price(S.pack, p, i);
  const prevIdx = a - 1;
  if (prevIdx < 0) return null;
  const pv = p.px[prevIdx] == null ? null : p.px[prevIdx] * (p.currency === cur().code ? 1 : S.pack.fx[p.currency][prevIdx]);
  return pv ? (now / pv - 1) * 100 : null;
}

function viewPlay() {
  const p = S.pack, st = g(), m = E.metrics(p, st);
  const prev = st.values.length >= 2 ? st.values[st.values.length - 2] : p.capital;
  const roundPnl = st.i === 0 ? 0 : (m.value / prev - 1) * 100;
  const lbl = p.rounds[st.i].label;
  app.innerHTML = `<div class="topbar"><div class="wrap">
    <div class="era"><span class="seal-mark" style="width:32px;height:32px;font-size:19px">商</span><b>${esc(dlabel(gi()))}</b><span class="muted">${esc(blind() ? p.blind_label : hy() ? packRange(p) : p.title)}・${esc(my(lbl))}</span></div>
    <div class="pips" aria-label="回合進度">${Array.from({ length: 9 }, (_, k) => `<span class="pip ${k < st.i ? "done" : k === st.i ? "now" : ""}"></span>`).join("")}</div>
    <div class="kpis">
      ${S.deadline || S.online ? `<span class="timer ${S.deadline ? "" : "hide"}" id="timer">--:--</span>` : ""}
      <div class="kpi"><span>總資產</span><b>${money(m.value)}</b></div>
      <div class="kpi"><span>上回合</span><b class="${dir(roundPnl)}">${st.i ? pct(roundPnl) : "—"}</b></div>
      <div class="kpi"><span>累積</span><b class="${dir(m.cum)}">${pct(m.cum)}</b></div>
      <button class="btn ghost sm" data-act="passbook">存摺</button>
      ${S.mode === "sandbox" ? `<span class="tag scam">平行時空</span>` : ""}
    </div></div>${tickerHTML()}</div>
  <div class="wrap desk" data-m="${S.m}">
    <aside class="col c-quotes"><details open class="card" style="padding:0"><summary class="small muted" style="padding:8px 14px;cursor:pointer">行情表（${p.products.length} 檔）</summary><div class="qlist" id="qlist"></div></details></aside>
    <section class="col c-main"><div class="card" id="main"></div></section>
    <aside class="col c-order">
      <div class="card panel" id="basket"></div>
      <div class="card panel"><h2>本回合理由</h2>
        <div class="quick" id="tags">${TAGS.map((t) => `<button data-act="tag" data-v="${t}" aria-pressed="${S.reasonTag === t}">${t}</button>`).join("")}</div>
        <textarea id="reason" maxlength="200" style="min-height:52px;margin-top:8px" placeholder="想多寫一句也可以（選填）">${esc(S.reasonDraft)}</textarea>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;gap:8px;flex-wrap:wrap"><span class="muted small" id="rcount"></span><button class="btn seal" id="submit" data-act="submit"></button></div>
      </div>
      <div class="card panel" id="holdings"></div>
    </aside>
  </div>
  <nav class="mtabs" role="tablist">${[["quotes", "行情"], ["main", "看盤"], ["order", "下單"]].map(([k, t]) => `<button role="tab" aria-selected="${S.m === k}" data-act="mtab" data-v="${k}">${t}</button>`).join("")}</nav>
  <div class="suibar"><div class="wrap">${guide("ceo", "calm", 70)}<div class="bubble"><b>顧霆琛</b><p>${esc(my(p.rounds[st.i].sui.before))}</p></div></div></div>`;
  renderQuotes(); renderMain(); renderBasket(); renderHoldings(); updateSubmit();
  S.fresh = false;
  $("#reason").addEventListener("input", (e) => { S.reasonDraft = e.target.value; updateSubmit(); saveRun(); });
  if (S.deadline) tick();
}

function renderQuotes() {
  const p = S.pack, el = $("#qlist");
  if (!el) return;
  const cats = ["stock", "fund", "bond", "hedge", "trap", "crypto"];
  let k = 0;
  el.innerHTML = cats.map((c) => {
    const list = p.products.filter((x) => x.category === c);
    if (!list.length) return "";
    return `<h3>${CAT[c]}</h3>` + list.map((x) => {
      const px = E.price(p, x, g().i), ch = chg(x);
      const dead = px === 0;
      return `<button class="qrow ${dead ? "dead" : ""} ${S.fresh && !dead && ch ? "flash-" + dir(ch) : ""}" data-act="sel" data-id="${x.id}" aria-current="${S.sel === x.id}" style="--d:${(k++ * 0.045).toFixed(2)}s">
        <span class="nm">${esc(x.alias)}${g().hold[x.id] ? `<i class="own" title="持有中"></i>` : ""}</span><span class="pr" ${S.fresh && !dead ? `data-roll="${x.id}"` : ""}>${dead ? "下市" : fmtPx(px)}</span>
        <span class="sec">${esc(x.sector)}${x.currency !== cur().code ? `・${blind() ? "外幣" : esc(x.currency)}` : ""}</span><span class="ch ${dir(ch)}">${dead ? "" : pct(ch)}</span></button>`;
    }).join("");
  }).join("");
  // 剛收盤：報價從上一回合的數字滾到現在
  el.querySelectorAll("[data-roll]").forEach((e, n) => { const x = E.product(p, e.dataset.roll), a = prevPx(x), b = E.price(p, x, g().i); if (a != null && b != null) setTimeout(() => countUp(e, a, b, fmtPx, 900), n * 45); });
}

function stars(val, key, x) {
  if (val == null) return `<span class="stars"><i>☆☆☆☆☆</i></span>`;
  const peers = S.pack.products.filter((y) => y.category === x.category && y.card?.[key] != null).map((y) => y.card[key]).sort((a, b) => a - b);
  const rank = peers.length > 1 ? peers.indexOf(val) / (peers.length - 1) : 0.5;
  const n = Math.max(1, Math.min(5, Math.round(rank * 4) + 1));
  return `<span class="stars">${"★".repeat(n)}<i>${"★".repeat(5 - n)}</i></span>`;
}

function renderMain() {
  const el = $("#main");
  if (!el) return;
  const p = S.pack, x = E.product(p, S.sel), r = p.rounds[g().i];
  const unjudged = r.news.some((_, j) => !g().judgments[`${g().i}-${j}`]);
  const tabs = [["news", "新聞"], ["chart", "走勢"], ["card", "公司卡"], ["dash", "儀表板"]];
  let body = "";
  if (S.tab === "news") {
    const ex = r.extra && S.extraShown[g().i] ? `<div class="extra"><b>號外</b><p>${esc(my(r.extra.t))}</p></div>` : "";
    const q = r.quote ? `<div class="quotebox"><p>「${esc(my(r.quote.t))}」</p><small class="muted">── ${esc(r.quote.who)}，${esc(hy() ? md(r.quote.date) : r.quote.date)}</small></div>` : "";
    const older = g().i > 0 ? `<details class="oldnews"><summary>之前的新聞</summary><ul class="news" style="margin-top:10px">${p.rounds.slice(0, g().i).map((rr, k) => rr.news.map((n) => `<li><div class="src">${esc(dlabel(p.start + k))}・${esc(n.src)}</div><div>${esc(my(n.t))}</div></li>`).join("")).reverse().join("")}</ul></details>` : "";
    body = `<h2 style="margin-bottom:10px">${esc(dlabel(gi()))}・${esc(my(r.label))}</h2>${ex}<ul class="news">${r.news.map((n, j) => {
      const c = g().judgments[`${g().i}-${j}`];
      return `<li><div class="src"><span>${esc(n.src)}</span><span>${esc(hy() ? md(n.date) : n.date)}</span></div><div class="t">${esc(my(n.t))}</div>
      <div class="judge"><span class="muted">你的判斷：</span><button class="jbtn" aria-pressed="${c === "signal"}" data-act="judge" data-j="${j}" data-v="signal">會影響市場</button><button class="jbtn" aria-pressed="${c === "noise"}" data-act="judge" data-j="${j}" data-v="noise">雜訊</button></div></li>`;
    }).join("")}</ul>${q}${older}`;
  } else if (S.tab === "dash") {
    body = `<h2 style="margin-bottom:10px">總經儀表板</h2><div class="dash">${p.indicators.map((ind) => {
      const vals = ind.values.slice(0, gi() + 1);
      let k = vals.length - 1; while (k >= 0 && vals[k] == null) k--;
      const v = k >= 0 ? vals[k] : null;
      let k2 = k - 1; while (k2 >= 0 && vals[k2] == null) k2--;
      const d = v != null && k2 >= 0 ? v - vals[k2] : null;
      return `<div class="ind"><span>${esc(ind.name)}</span><b>${v == null ? "未公布" : fmtPx(v)}<small class="muted" style="font-size:13px"> ${esc(ind.unit || "")}</small></b>
        <span class="${d == null ? "" : dir(d)}">${d == null ? "" : `較前次 ${d > 0 ? "+" : ""}${fmtPx(Math.abs(d)) === "0" ? "0" : (d > 0 ? "" : "−") + fmtPx(Math.abs(d))}`}</span>${spark(vals)}</div>`;
    }).join("")}</div><p class="muted small" style="margin-top:10px">只顯示到今天為止已經公布的數字。</p>`;
  } else {
    const px = E.price(p, x, g().i), ch = chg(x), dead = px === 0;
    const head = `<div class="phead"><h2>${esc(x.alias)}</h2><span class="tag">${esc(x.sector)}</span><span class="tag">${CAT[x.category]}</span>${x.currency !== cur().code ? `<span class="tag">${blind() ? "外幣" : esc(x.currency)} 計價</span>` : ""}
      <span style="margin-left:auto;text-align:right"><span class="px">${dead ? "下市" : fmtPx(px)}</span> <span class="${dir(ch)} num">${dead ? "" : pct(ch)}</span><br><span class="muted small">當地貨幣報價（${esc(cur().name)}）</span></span></div><p class="desc">${esc(my(x.desc))}</p>`;
    if (S.tab === "chart") {
      const pts = p.dates.slice(0, gi() + 1).map((d, k) => ({ t: new Date(d), y: x.px[k] == null ? null : x.px[k] * (x.currency === cur().code ? 1 : p.fx[x.currency][k]) }));
      const chart = lineChart({ series: [{ name: x.alias, color: "var(--brand)", pts }], x0: new Date(p.dates[0]), x1: p.partial ? new Date(+new Date(p.dates[p.start]) + p.span_months * 30.44 * 86400000) : new Date(p.dates[p.dates.length - 1]), fogFrom: new Date(p.dates[gi()]), hideDates: hy(), marks: [{ t: new Date(p.dates[p.start]), label: "開局" }] });
      body = head + chart;
    } else {
      if (g().viewed[x.id] == null) { g().viewed[x.id] = g().i; saveRun(); }
      const c = x.card || {};
      const row = (k, name, unit, fmt = (v) => v) => `<div class="stat"><span>${name}</span>${stars(c[k], k, x)}<span>${c[k] == null ? `<span class="na">當年未公開</span>` : `<span class="v">${fmt(c[k])}</span> ${unit}`}</span></div>`;
      let stats = "";
      if (c.bond) stats = `<div class="stat"><span>票面利率</span><span></span><span class="v">${c.bond.coupon ?? "—"}%</span></div><div class="stat"><span>到期</span><span></span><span class="v">${c.bond.maturity ?? "—"}</span></div><div class="stat"><span>信用評等</span><span></span><span class="v">${esc(c.bond.rating ?? "—")}</span></div>`;
      else if (c.fund) stats = `<div class="stat"><span>費用率</span><span></span><span class="v">${c.fund.fee ?? "—"}%</span></div><div class="stat"><span>追蹤</span><span></span><span>${esc(c.fund.tracks ?? "—")}</span></div>`;
      else if (["stock", "etf"].includes(x.kind)) stats = row("pe", "本益比", "倍") + row("de", "負債倍數", "倍") + row("yield", "殖利率", "%") + row("growth", "營收成長", "%", (v) => (v > 0 ? "+" : "") + v);
      body = head + `<div class="gcard"><header><b>${esc(x.alias)}</b><span class="muted small">${esc(x.sector)}${c.founded ? `・${esc(hy() ? String(c.founded).replace(/^.*?(成立[^，,]*)$/, "$1") : c.founded)}` : ""}</span></header>
        ${stats || `<p class="muted small">這類商品沒有財報能力值，請看商品說明與走勢。</p>`}
        ${c.quote ? `<blockquote>「${esc(my(c.quote.t))}」<small>── ${esc(c.quote.who)}，${esc(hy() ? md(c.quote.date) : c.quote.date)}</small></blockquote>` : ""}
        <span class="muted small">資料基準：${esc(hy() ? "開局時已公布的最新資料" : c.as_of || "—")}。星等只是同類商品中的高低排名，不代表好壞。</span></div>`;
    }
    body += orderBox(x, dead);
  }
  el.innerHTML = `<div class="ptabs" role="tablist">${tabs.map(([k, t]) => `<button class="ptab" role="tab" aria-selected="${S.tab === k}" data-act="tab" data-v="${k}">${t}${k === "news" && unjudged ? `<span class="dot"></span>` : ""}</button>`).join("")}</div>${body}`;
  const qi = $("#qty");
  if (qi) qi.addEventListener("input", (e) => { S.qty = e.target.value; updateEst(); });
  updateEst();
}

function orderBox(x, dead) {
  if (dead) return `<div class="order"><p class="muted">這檔商品已經下市，無法交易。持有的部位只剩紀念價值。</p></div>`;
  const frac = E.fractional(x), own = g().hold[x.id] || 0, cap = S.pack.capital;
  const quick = S.side === "sell"
    ? [[own / 2, "一半"], [own, "全部"]]
    : frac ? [[cap * 0.02, ""], [cap * 0.05, ""], [cap * 0.1, ""]] : x.unit > 1 ? [[x.unit, `+1 ${x.unit_label}`], [x.unit * 5, `+5 ${x.unit_label}`], [100, "+100 股"]] : [[1, "+1"], [10, "+10"], [100, "+100"]];
  const unitHint = S.side === "sell" ? (frac ? `賣出數量（${x.unit_label}）` : "賣出股數") : frac ? `買進金額（${cur().unit}）` : `買進股數${x.unit > 1 ? `（1 ${x.unit_label}＝${x.unit.toLocaleString()} 股，可買零股）` : ""}`;
  return `<div class="order">
    <div class="orow"><span class="seg"><button aria-pressed="${S.side === "buy"}" data-act="side" data-v="buy">買進</button><button aria-pressed="${S.side === "sell"}" data-act="side" data-v="sell" ${own ? "" : "disabled"}>賣出</button></span>
      <span class="muted small">持有 ${own ? qtyLabel(x, own) : "0"}</span></div>
    <label class="orow"><span class="small">${unitHint}</span><input id="qty" inputmode="decimal" value="${esc(S.qty)}" autocomplete="off"></label>
    <div class="quick">${quick.map(([v, t]) => `<button data-act="quick" data-v="${v}" data-add="${S.side === "buy" && !frac ? 1 : 0}">${t || money(v)}</button>`).join("")}</div>
    <div class="orow"><span class="small muted" id="est"></span><button class="btn sm" data-act="addorder" style="margin-left:auto">加入委託籃</button></div>
  </div>`;
}

function orderQty(x) {
  const v = parseFloat(String(S.qty).replace(/,/g, ""));
  if (!(v > 0)) return 0;
  const px = E.price(S.pack, x, g().i);
  if (S.side === "buy" && E.fractional(x)) {
    const f = E.feeFor(S.pack, x, "buy", v, g().i);
    return Math.max(0, (v - f.fee) / px);
  }
  return v;
}
function updateEst() {
  const el = $("#est"); if (!el) return;
  const x = E.product(S.pack, S.sel), q = orderQty(x);
  if (!q) { el.textContent = ""; return; }
  const px = E.price(S.pack, x, g().i), amt = (E.fractional(x) ? q : Math.floor(q)) * px;
  const f = E.feeFor(S.pack, x, S.side, amt, g().i, E.fractional(x) ? null : Math.floor(q));
  el.textContent = `約 ${qtyLabel(x, E.fractional(x) ? +q.toFixed(4) : Math.floor(q))}，${money(amt)}，費用 ${money(f.fee + f.tax)}`;
}

function renderBasket() {
  const el = $("#basket"); if (!el) return;
  const p = S.pack, pv = E.preview(p, g(), S.basket, { trapAnswers: g().trapAnswers, cryptoCap: S.settings.cryptoCap });
  const fees = pv.lines.reduce((s, l) => s + l.fee + l.tax, 0);
  const cats = {}; let tot = pv.cashAfter;
  for (const [id, q] of Object.entries(pv.holdAfter)) { const x = E.product(p, id); const v = q * (E.price(p, x, g().i) || 0); cats[x.category] = (cats[x.category] || 0) + v; tot += v; }
  cats.cash = Math.max(0, pv.cashAfter);
  const trapBuys = S.basket.filter((o) => o.side === "buy" && E.product(p, o.id).category === "trap");
  el.innerHTML = `<h2>委託籃 <span class="muted small">${S.basket.length} 筆</span></h2>
    ${pv.lines.length ? pv.lines.map((l) => { const x = E.product(p, l.id); return `<div class="bline"><span class="sd ${l.side}">${l.side === "buy" ? "買" : "賣"}</span><span>${esc(x.alias)}<br><span class="muted small">${qtyLabel(x, l.qty)} × ${fmtPx(l.px)}</span></span><span class="num">${money(l.amount)}</span><button class="x" data-act="rmorder" data-id="${l.id}" data-side="${l.side}" aria-label="移除">×</button></div>`; }).join("") : `<p class="muted small">還沒有委託。不買不賣也是一種決定，而且不用付手續費。</p>`}
    <div class="sum"><span>目前現金</span><span class="num">${money(g().cash)}</span><span>預估手續費與稅</span><span class="num">${money(fees)}</span><span><b>送出後現金</b></span><span class="num"><b class="${pv.cashAfter < 0 ? "down" : ""}">${money(pv.cashAfter)}</b></span></div>
    <div class="stackbar">${Object.entries(cats).filter(([, v]) => v > 0).map(([k, v]) => `<i style="width:${(v / tot) * 100}%;background:${CATC[k]}" title="${k === "cash" ? "現金" : CAT[k]}"></i>`).join("")}</div>
    <div class="legend">${Object.entries(cats).filter(([, v]) => v > 0).map(([k, v]) => `<span style="--c:${CATC[k]}">${k === "cash" ? "現金" : CAT[k]} ${((v / tot) * 100).toFixed(0)}%</span>`).join("")}</div>
    ${trapBuys.map((o) => `<div style="margin-top:10px"><label class="small"><b>購買前請回答：</b>你能用一句話說明「${esc(E.product(p, o.id).alias)}」靠什麼賺錢嗎？<textarea data-trap="${o.id}" maxlength="120">${esc(g().trapAnswers[o.id] || "")}</textarea></label></div>`).join("")}
    ${pv.errors.length ? `<div class="errs">${pv.errors.map((e) => `<span>・${esc(e)}</span>`).join("")}</div>` : ""}`;
  el.querySelectorAll("textarea[data-trap]").forEach((t) => t.addEventListener("input", (e) => {
    g().trapAnswers[e.target.dataset.trap] = e.target.value; updateSubmit(); saveRun();
    const v = E.preview(S.pack, g(), S.basket, { trapAnswers: g().trapAnswers, cryptoCap: S.settings.cryptoCap });
    const box = el.querySelector(".errs");
    if (box) box.innerHTML = v.errors.map((m) => `<span>・${esc(m)}</span>`).join("");
  }));
  updateSubmit();
}

function renderHoldings() {
  const el = $("#holdings"); if (!el) return;
  const p = S.pack, ids = Object.keys(g().hold);
  el.innerHTML = `<h2>庫存</h2>${ids.length ? `<table class="htable"><thead><tr><th>商品</th><th>數量</th><th>市值</th><th>損益</th></tr></thead><tbody>${ids.map((id) => {
    const x = E.product(p, id), q = g().hold[id], v = q * (E.price(p, x, g().i) || 0), b = g().basis[id] || 0, r = b ? (v / b - 1) * 100 : 0;
    return `<tr data-act="sel" data-id="${id}" class="${v === 0 ? "wall" : ""}"><td>${esc(x.alias)}${v === 0 ? "（壁紙）" : ""}</td><td class="num">${qtyLabel(x, q)}</td><td class="num">${money(v)}</td><td class="num ${dir(r)}">${pct(r, 1)}</td></tr>`;
  }).join("")}</tbody></table>` : `<p class="muted small">目前全部是現金。</p>`}`;
}

const submittedNow = () => !!S.online && S.game.submits.some((x) => x.i === S.game.i);
function updateSubmit() {
  const b = $("#submit"); if (!b) return;
  if (S.online) {
    if (submittedNow()) { b.disabled = true; b.textContent = "已送出，等待老師收盤"; const rc = $("#rcount"); if (rc) rc.innerHTML = `<span class="stamp" style="font-size:18px">已鎖定</span>`; return; }
    if (S.deadline && Date.now() > S.deadline) { b.disabled = true; b.textContent = "時間到，等待收盤"; return; }
  }
  const pv = E.preview(S.pack, g(), S.basket, { trapAnswers: g().trapAnswers, cryptoCap: S.settings.cryptoCap });
  const rc = $("#rcount"); if (rc) rc.textContent = S.reasonTag ? `理由：${S.reasonTag}` : "請先選一個理由";
  b.disabled = !pv.ok || !S.reasonTag;
  b.textContent = S.online ? (S.basket.length ? "送出委託" : "本回合觀望・送出") : S.basket.length ? "送出委託・收盤" : "本回合觀望・收盤";
}

// ---------- 送出與收盤 ----------
async function doSubmitOnline() {
  const b = $("#submit"); if (b) { b.disabled = true; b.textContent = "送出中…"; }
  try {
    const r = await api("submit", { sessionId: S.online.id, orders: S.basket, reason: [S.reasonTag, S.reasonDraft.trim()].filter(Boolean).join("："), judgments: g().judgments, viewed: g().viewed, trapAnswers: g().trapAnswers });
    S.game = r.state; S.basket = []; S.qty = "";
    store.del(`ob.${S.online.id}.${S.online.round}`);
    renderQuotes(); renderBasket(); renderHoldings(); renderMain(); updateSubmit();
    showToast("<b>已送出</b>委託已鎖定，等老師收盤就會揭曉結果。");
  } catch (e) { showToast(`<b>無法送出</b>${esc(e.message)}`); updateSubmit(); }
}

function doSubmit(auto = false) {
  if (S.online) return doSubmitOnline();
  clearInterval(timerId); clearTimeout(extraId);
  let st;
  try {
    st = E.submit(S.pack, g(), auto ? [] : S.basket, { reason: [S.reasonTag, S.reasonDraft.trim()].filter(Boolean).join("：" ), auto, cryptoCap: S.settings.cryptoCap });
  } catch (e) {
    if (auto) st = E.submit(S.pack, g(), [], { auto: true, cryptoCap: S.settings.cryptoCap });
    else { showToast(`<b>無法送出</b>${esc(e.message)}`); return; }
  }
  const r0 = st.i;
  const { state, report } = E.advance(S.pack, st);
  S.game = state; S.basket = []; S.reasonDraft = ""; S.reasonTag = ""; S.qty = ""; S.report = report;
  if (state.done) finishRun(); else saveRun();
  if (S.settings.sound) bell();
  showSettle(r0, report, auto);
}

function bell() {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)();
    [880, 660].forEach((f, k) => { const o = a.createOscillator(), gn = a.createGain(); o.frequency.value = f; gn.gain.setValueAtTime(0.2, a.currentTime + k * 0.25); gn.gain.exponentialRampToValueAtTime(0.001, a.currentTime + k * 0.25 + 1.2); o.connect(gn).connect(a.destination); o.start(a.currentTime + k * 0.25); o.stop(a.currentTime + k * 0.25 + 1.3); });
  } catch {}
}

function showSettle(r0, rep, auto) {
  const p = S.pack, r1 = rep.to, round = p.rounds[r1];
  const mood = rep.pct > 0.5 ? "happy" : rep.pct < -1 ? "worry" : "calm";
  const dead = p.products.filter((x) => (x.px[p.start + r0] || 0) > 0 && x.px[p.start + r1] === 0);
  const verdicts = p.rounds[r0].news.map((n, j) => {
    const c = g().judgments[`${r0}-${j}`];
    const ok = c && (n.type === "signal") === (c === "signal");
    return `<div><span class="tag ${n.type}">${n.type === "signal" ? "會影響市場" : n.type === "scam" ? "詐騙" : "雜訊"}</span><span>${c ? (ok ? "✔ 判斷正確" : "✘ 判斷有誤") : "未判斷"}</span><span class="muted small" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(my(n.t))}</span></div>`;
  }).join("");
  // 全市場這一回合的漲跌：每檔一格，紅漲綠跌，顏色深淺依幅度，依序亮起
  const moves = p.products.map((x) => { const a = E.price(p, x, r0), b = E.price(p, x, r1); return { x, ch: a > 0 && b != null ? (b / a - 1) * 100 : null, own: !!g().hold[x.id] || rep.contrib.some((c) => c.id === x.id) }; }).filter((o) => o.ch != null).sort((a, b) => b.ch - a.ch);
  const big = Math.max(5, ...moves.map((o) => Math.abs(o.ch)));
  const heat = `<div><h3 style="margin-bottom:6px">這一回合的市場</h3><div class="heat">${moves.map((o, k) => `<div class="tile ${dir(o.ch)} ${o.own ? "own" : ""}" style="--a:${(0.14 + 0.7 * Math.min(1, Math.abs(o.ch) / big)).toFixed(2)};--d:${(0.25 + k * 0.05).toFixed(2)}s"><span>${esc(o.x.alias)}</span><b class="num">${o.ch <= -99.9 ? "下市" : pct(o.ch, 1)}</b></div>`).join("")}</div>${moves.some((o) => o.own) ? `<p class="muted small" style="margin-top:4px">粗框是你持有的。</p>` : ""}</div>`;
  // 全班名次（連線模式，收盤時由伺服器算好）
  const sd = rep.standing;
  const stand = sd ? `<div class="standing"><div class="srank"><span class="muted small">全班目前</span><div>第 <b class="num">${sd.rank}</b> 名<small>／${sd.n} 人</small></div>
      <span class="sdelta ${sd.delta > 0 ? "up" : sd.delta < 0 ? "down" : "flat"}">${sd.delta > 0 ? `▲ 進步 ${sd.delta} 名` : sd.delta < 0 ? `▼ 退後 ${-sd.delta} 名` : "名次不變"}</span></div>
    <ol class="slist">${sd.top.map((t, k) => `${k > 0 && sd.top[k - 1].rank != null && t.rank != null && t.rank - sd.top[k - 1].rank > 1 ? `<li class="gap">⋮</li>` : ""}<li class="${t.me ? "me" : ""} ${t.bot ? "ghost" : ""}" style="--d:${(0.5 + k * 0.08).toFixed(2)}s"><span class="num pos">${t.rank ?? "－"}</span>${avatar(t.avatar || NPCAV.dca, 26)}<span class="nm">${esc(t.name)}${t.bot ? "<small>虛擬</small>" : ""}</span><span class="num ${dir(t.cum)}">${pct(t.cum, 1)}</span></li>`).join("")}</ol></div>` : "";
  modal(`<div class="jump"><span>${esc(dlabel(p.start + r0))}</span><span class="arrow">→</span><span>${esc(dlabel(p.start + r1))}</span></div>
    <h2>${esc(my(round.label))}</h2>
    ${auto ? `<p class="tag scam">倒數結束，本回合視為觀望</p>` : ""}
    ${dead.map((x) => `<div class="delist"><span style="font-size:28px">■</span><div><b>${esc(x.alias)}　下市</b><div class="small">持有的股票變成壁紙。</div></div></div>`).join("")}
    <div class="settletop ${dir(rep.pnl)}"><div><span class="muted small">本回合損益</span><div class="bigpnl ${dir(rep.pnl)}" id="spnl">${rep.pnl >= 0 ? "+" : "−"}${money(0)}</div><span class="${dir(rep.pct)} num" id="spct">${pct(0)}</span>${rep.dividends ? `<span class="muted small">　含配息 ${money(rep.dividends)}</span>` : ""}${rep.interest ? `<span class="muted small">　利息 ${money(rep.interest)}</span>` : ""}
        <div class="muted" style="margin-top:4px">總資產 <b class="num" style="color:var(--ink);font-size:20px" id="stot">${money(rep.before)}</b></div></div>${stand}</div>
    ${heat}
    ${rep.contrib.length ? `<div><h3 style="margin-bottom:6px">你的持股</h3><table class="contrib"><tbody>${rep.contrib.slice(0, 6).map((c) => `<tr><td>${esc(E.product(p, c.id).alias)}</td><td class="num ${dir(c.ret)}">${pct(c.ret, 1)}</td><td class="num ${dir(c.pnl)}">${c.pnl >= 0 ? "+" : "−"}${money(Math.abs(c.pnl))}</td></tr>`).join("")}</tbody></table></div>` : ""}
    <div><h3 style="margin-bottom:6px">新聞判讀揭曉</h3><div class="vlist">${verdicts}</div></div>
    <div style="display:flex;gap:12px;align-items:flex-end">${guide("sec", mood, 84)}<div class="bubble"><b>沈墨寒・總裁特助</b><p>${esc(my(round.sui.after))}</p></div></div>
    <div style="text-align:right"><button class="btn seal" data-act="continue">${g().done ? "劇本結束，翻牌" : "下一回合"}</button></div>`);
  countUp($("#spnl"), 0, rep.pnl, (v) => `${rep.pnl >= 0 ? "+" : "−"}${money(Math.abs(v))}`, 1200);
  countUp($("#spct"), 0, rep.pct, (v) => pct(v), 1200);
  countUp($("#stot"), rep.before, rep.after, (v) => money(v), 1200);
  S.fresh = true;
  const md_ = $(".modal"); if (md_) { md_.scrollTop = 0; requestAnimationFrame(() => { md_.scrollTop = 0; }); }
}

function finishRun() {
  if (S.online && S.mode === "live") return;
  const p = S.pack, st = g(), m = E.metrics(p, st);
  if (st.mode === "sandbox") { store.del("sand." + p.code); return; }
  store.del("run." + p.code);
  const b = E.badges(p, st, S.npcs);
  store.set("rec." + p.code, { ...m, badges: b, judge: E.judgeScore(p, st), nick: S.profile.nick, finishedAt: new Date().toISOString(), game: st, reflection: "" });
}

// ---------- 翻牌 ----------
function viewReveal() {
  const p = S.pack, st = g();
  const yr = `${new Date(p.dates[p.start]).getFullYear()}–${new Date(p.dates[p.start + 8]).getFullYear()}`;
  const ret = (x) => { const a = E.price(p, x, 0), b = E.price(p, x, 8); return a ? (b / a - 1) * 100 : null; };
  app.innerHTML = `<main class="wrap reveal">
    <div class="hero">${guide("sec", "excited", 106)}<div class="bubble"><b>沈墨寒・總裁特助</b><p>${esc(my(p.rounds[8].sui.after))}　現在，請把每一張牌翻過來。顧總在等。</p></div></div>
    ${hy() || S.yearShown ? `<section class="card" style="text-align:center;display:grid;gap:10px;justify-items:center">${S.yearShown ? `<div class="yearreveal">${yr}</div><h2>${esc(p.title)}</h2>` : `<h2>${blind() ? "你剛剛走過的，是哪一年、哪個國家？" : "你剛剛走過的，是哪一年？"}</h2><button class="btn seal" data-act="year">揭曉年代</button>`}</section>` : ""}
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h2>翻牌：這 ${p.products.length} 檔商品的真實身分</h2><button class="btn ghost sm" data-act="flipall">全部翻開</button></div>
    <div class="flipgrid">${p.products.map((x) => {
      const on = S.flipped.has(x.id), r = ret(x), own = st.trades.some((t) => t.id === x.id);
      return `<button class="flip ${on ? "on" : ""}" data-act="flip" data-id="${x.id}" aria-label="${esc(x.alias)}"><div class="in">
        <div class="face front"><small>${esc(x.sector)}${own ? "・你交易過" : ""}</small><b>${esc(x.alias)}</b><small style="margin-top:auto">點一下翻牌</small></div>
        <div class="face back"><b>${esc(x.secret.real_name)}</b><span class="tk">${esc(x.secret.ticker || "")}</span><span class="r ${dir(r)}">劇本期間 ${pct(r, 1)}</span><span class="fate">${esc(x.secret.fate)}</span></div></div></button>`;
    }).join("")}</div>
    <div style="text-align:right"><button class="btn seal" data-act="torank" ${S.flipped.size < p.products.length ? "disabled" : ""}>開榜</button></div>
  </main>`;
}

// ---------- 開榜 ----------
function rankRows() {
  const p = S.pack;
  if (S.online && S.mode === "live" && S.ranking) {
    const rows = S.ranking.rows.map((r) => ({ me: r.id === S.me?.id, name: r.name, av: r.npc ? NPCAV[r.type] || NPCAV.dca : r.avatar || NPCAV.dca, desc: r.npc ? r.desc : r.bot ? `虛擬學生・${E.BOT_STYLES[r.bot]?.name || ""}` : r.id === S.me?.id ? "你" : "同學", value: r.value, cum: r.cum, mdd: r.mdd, steady: r.steady, npc: r.npc || !!r.bot }));
    rows.sort((a, b) => b[S.rankBy] - a[S.rankBy]);
    return rows;
  }
  const me = { me: true, name: S.profile.nick || "我", av: S.profile.av, desc: S.mode === "sandbox" ? "平行時空的你" : "你", ...E.metrics(p, g()) };
  const rows = [me, ...S.npcs.map((r) => ({ name: r.npc.name, av: NPCAV[r.npc.type], desc: r.npc.desc, value: r.value, cum: r.cum, mdd: r.mdd, steady: r.steady }))];
  rows.sort((a, b) => b[S.rankBy] - a[S.rankBy]);
  return rows;
}
function viewRank() {
  const rows = rankRows(), n = rows.length, shown = S.rankShown;
  const all = shown >= n;
  const myRank = rows.filter((r) => !r.npc).findIndex((r) => r.me) + 1;
  const humans = rows.filter((r) => !r.npc).length;
  const b = S.mode === "sandbox" ? E.badges(S.pack, g(), S.npcs) : S.online ? S.badgesOnline : store.get("rec." + S.pack.code)?.badges || [];
  const rec = S.online ? { reflection: S.reflection } : store.get("rec." + S.pack.code);
  if (S.online) store.set("seen." + S.online.id, 1);
  app.innerHTML = `<main class="wrap reveal">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h1>開榜</h1>
      <span class="seg"><button aria-pressed="${S.rankBy === "steady"}" data-act="rankby" data-v="steady">穩健分</button><button aria-pressed="${S.rankBy === "cum"}" data-act="rankby" data-v="cum">累積報酬</button></span></div>
    <p class="muted">${S.online && S.mode === "live" ? "全班同學、虛擬學生和「當年的人」一起上榜（只有同學占名次）。" : "和你一起走過這段歷史的，還有四位「當年的人」。"}名次從最後一名開始揭曉。</p>
    <div class="card scroll"><table class="rank"><thead><tr><th>名次</th><th>投資人</th><th>累積報酬</th><th>最大回撤</th><th>穩健分</th><th>終值</th></tr></thead><tbody>
    ${rows.map((r, k) => { const vis = k >= n - shown; const pos = rows.slice(0, k + 1).filter((x) => !x.npc).length; return `<tr class="${r.me ? "me" : ""} ${vis ? "show" : "hidden"}"><td class="pos">${vis ? (r.npc ? "－" : pos) : "?"}</td><td><span class="person">${avatar(r.av, 36)}<span><b>${esc(r.name)}</b><br><span class="muted small">${esc(r.desc)}</span></span></span></td>
      <td class="num ${dir(r.cum)}">${pct(r.cum, 1)}</td><td class="num down">${r.mdd.toFixed(1)}%</td><td class="num"><b>${r.steady.toFixed(1)}</b></td><td class="num">${money(r.value)}</td></tr>`; }).join("")}
    </tbody></table></div>
    ${all ? `<section class="card" style="display:grid;gap:12px"><h2>你是第 ${myRank} 名（共 ${humans} 位${S.online && S.mode === "live" ? "同學" : ""}）</h2>
      <h3>行為徽章</h3><div class="badges">${Object.entries({ ...E.BADGES, ...(S.online ? E.TEACHER_BADGES : {}) }).map(([k, v]) => `<div class="badge ${b.includes(k) ? "" : "off"}"><span class="md">${b.includes(k) ? "★" : "・"}</span><span><b>${v.name}</b><br><span class="small muted">${v.desc}</span></span></div>`).join("")}</div>
      ${S.mode === "live" ? `<label><b>一句話快反思：</b>這個劇本裡，你最想對開局時的自己說什麼？<textarea id="refl" maxlength="300">${esc(rec?.reflection || "")}</textarea></label>` : ""}
      <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap"><button class="btn ghost" data-act="home">回首頁</button><button class="btn" data-act="todebrief">覆盤</button></div></section>`
      : `<div style="text-align:center"><button class="btn seal" data-act="nextrank">揭曉${shown === n - 1 ? "第一名" : "下一名"}</button></div>`}
  </main>`;
  let rt = 0;
  $("#refl")?.addEventListener("input", (e) => {
    if (S.online) { S.reflection = e.target.value; clearTimeout(rt); rt = setTimeout(() => api("reflect", { sessionId: S.online.id, reflection: S.reflection }).catch(() => {}), 800); return; }
    const r = store.get("rec." + S.pack.code); if (r) { r.reflection = e.target.value; store.set("rec." + S.pack.code, r); }
  });
}

// ---------- 覆盤 ----------
function passbookTable(st) {
  const p = S.pack;
  let rows = "";
  for (let i = 0; i < Math.max(st.i, 0) && i < 8; i++) {
    const tr = st.trades.filter((t) => t.i === i), sub = st.submits.find((s) => s.i === i);
    const v0 = i === 0 ? p.capital : st.values[i], v1 = st.values[i + 1];
    const cost = tr.reduce((s, t) => s + t.fee + t.tax, 0);
    rows += `<tr><td class="num">${String(i + 1).padStart(2, "0")}</td><td>${esc(dlabel(p.start + i))}<br><span class="muted small">${esc(p.rounds[i].label)}</span></td><td>${tr.length ? tr.map((t) => `<span class="${t.side === "buy" ? "up" : "down"}">${t.side === "buy" ? "買" : "賣"}</span> ${esc(E.product(p, t.id).alias)} ${qtyLabel(E.product(p, t.id), t.qty)}`).join("<br>") : `<span class="muted">${sub?.auto ? "未提交" : "觀望"}</span>`}</td>
      <td class="num">${cost ? money(cost) : ""}</td><td class="num ${dir(v1 - v0)}">${v1 - v0 >= 0 ? "+" : "−"}${money(Math.abs(v1 - v0))}</td><td class="num">${money(v1)}</td></tr>
      <tr class="why"><td></td><td colspan="5">${sub?.auto ? "（未提交）" : esc(sub?.reason || "")}</td></tr>`;
  }
  return `<div class="scroll"><table class="pb"><thead><tr><th>回合</th><th>日期</th><th>交易</th><th>手續費與稅</th><th>損益</th><th>餘額</th></tr></thead><tbody>${rows || `<tr><td colspan="6" class="muted">還沒有紀錄</td></tr>`}</tbody></table></div>`;
}

// 覆盤週的完整理由寫作：挑一個回合，寫當時為什麼這樣做、現在怎麼看
function deepWriting(p) {
  const rec = S.online ? { deep: S.deep } : store.get("rec." + p.code), d = rec.deep || { round: 0, text: "" };
  return `<section class="card" style="display:grid;gap:10px"><h2>反思寫作</h2>
    <p>挑一個你最在意的回合，寫下：當時看到了什麼、為什麼那樣做、現在知道結局後，會不會改？（至少 100 字）</p>
    <label>回合 <select id="deepr" style="border:1px solid var(--line);border-radius:8px;background:var(--bg);padding:6px 10px">${p.rounds.slice(0, 8).map((r, k) => `<option value="${k}" ${d.round === k ? "selected" : ""}>${esc(dlabel(p.start + k))}・${esc(r.label)}</option>`).join("")}</select></label>
    <textarea id="deept" maxlength="1000" style="min-height:140px">${esc(d.text)}</textarea>
    <span class="muted small" id="deepn">${d.text.trim().length} 字（${S.online ? "自動儲存，老師看得到" : "自動儲存在這台裝置"}）</span></section>`;
}

function viewDebrief() {
  const p = S.pack, st = g(), d = p.debrief;
  const t = (k) => new Date(p.dates[p.start + k]);
  const pal = ["var(--c3)", "var(--c6)", "var(--c7)", "var(--seal)"];
  const series = [{ name: S.profile.nick || "我", color: "var(--brand)", width: 3.2, pts: [{ t: t(0), y: p.capital }, ...st.values.slice(1).map((v, k) => ({ t: t(k + 1), y: v }))] },
    ...S.npcs.map((r, k) => ({ name: r.npc.name, color: pal[k % 4], dash: "5 4", width: 1.8, pts: [{ t: t(0), y: p.capital }, ...r.state.values.slice(1).map((v, j) => ({ t: t(j + 1), y: v }))] }))];
  const j = E.judgeScore(p, st);
  app.innerHTML = `<main class="wrap debrief">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h1>覆盤：${esc(p.title)}</h1><div style="display:flex;gap:8px"><button class="btn ghost" data-act="home">回首頁</button><button class="btn" data-act="sandbox" data-code="${p.code}">平行時空：重玩一次</button></div></div>
    <section class="card"><h2>你和當年的人：總資產走勢</h2>${lineChart({ series, x0: t(0), x1: t(8), hideDates: false })}
      <div class="legend">${series.map((s) => `<span style="--c:${s.color}">${esc(s.name)}</span>`).join("")}</div></section>
    <div class="dgrid">
      <section class="card"><h2>真實經過</h2><p style="white-space:pre-line;margin-top:8px">${esc(d.truth)}</p>
        ${(d.timeline_truth || []).length ? `<h3 style="margin-top:14px">後來才知道的事</h3><ul class="hl">${d.timeline_truth.map((x) => `<li><div class="d">${esc(x.date)}</div>${esc(x.t)}</li>`).join("")}</ul>` : ""}</section>
      <section class="card"><h2>課堂概念</h2><div class="theory" style="margin-top:8px">${d.theory.map((x) => `<div><b>${esc(x.n)}</b><p>${esc(x.t)}</p></div>`).join("")}</div>
        <h3 style="margin-top:14px">討論</h3><ol style="padding-left:1.3em;display:grid;gap:4px">${(d.questions || []).map((q) => `<li>${esc(q)}</li>`).join("")}</ol></section>
    </div>
    <section class="card"><h2>八回合新聞，揭曉類型　<span class="muted small">你的判讀 ${j.right}／${j.total}</span></h2>
      <ul class="news" style="margin-top:10px">${p.rounds.map((r, k) => r.news.map((n, jj) => { const c = st.judgments[`${k}-${jj}`]; return `<li><div class="src"><span class="tag ${n.type}">${n.type === "signal" ? "訊號" : n.type === "scam" ? "詐騙" : "雜訊"}</span><span>${esc(ym(n.date))}・${esc(n.src)}</span>${c ? `<span>你判：${c === "signal" ? "會影響市場" : "雜訊"}${(n.type === "signal") === (c === "signal") ? " ✔" : " ✘"}</span>` : ""}</div><div>${esc(n.t)}</div><div class="muted small">出處：${esc(n.cite)}</div></li>`; }).join("")).join("")}</ul></section>
    ${S.mode === "live" && (S.online || store.get("rec." + p.code)) ? deepWriting(p) : ""}
    <section class="card"><h2>存摺明細</h2>${passbookTable(st)}</section>
    <section class="card"><h2>資料來源</h2><ul class="small" style="padding-left:1.2em">${(d.sources || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ul></section>
  </main>`;
}

function bindDeep() {
  const r = $("#deepr"), t = $("#deept");
  if (!r) return;
  let dt = 0;
  const save = () => {
    const n = t.value.trim().length, note = `${n} 字${n < 100 ? "（至少 100 字）" : ""}`;
    if (S.online) {
      S.deep = { round: +r.value, text: t.value };
      clearTimeout(dt); dt = setTimeout(() => api("reflect", { sessionId: S.online.id, deep: S.deep }).then(() => { $("#deepn").textContent = `${note}（已儲存，老師看得到）`; }).catch(() => { $("#deepn").textContent = `${note}（儲存失敗，請檢查網路）`; }), 800);
      $("#deepn").textContent = `${note}（儲存中…）`; return;
    }
    const rec = store.get("rec." + S.pack.code); if (!rec) return; rec.deep = { round: +r.value, text: t.value }; store.set("rec." + S.pack.code, rec); $("#deepn").textContent = `${note}（自動儲存在這台裝置）`;
  };
  r.addEventListener("change", save); t.addEventListener("input", save);
}

// ---------- 年代視覺主題（僅依畫面已可見資訊，不洩漏隱藏年份） ----------
function eraOf(p) {
  if (!p) return "";
  if (p.fog === "blind" && hy()) return "retro";
  const src = hy() ? packRange(p) : String(new Date(p.dates[p.start]).getFullYear());
  const m = String(src).match(/\d{4}/);
  const y = m ? +m[0] : 2000;
  if (y < 1945) return "classic";
  if (y < 1978) return "retro";
  if (y < 1995) return "crt";
  if (y < 2008) return "floor";
  return "modern";
}

// ---------- render ----------
function render() {
  closeModal();
  window.scrollTo(0, 0);
  const inGame = ["intro", "play", "reveal", "rank", "debrief"].includes(S.view);
  document.documentElement.dataset.view = S.view;
  document.documentElement.dataset.era = inGame ? eraOf(S.pack) : "";
  ({ home: viewHome, login: viewLogin, lobby: viewLobby, intro: viewIntro, play: viewPlay, reveal: viewReveal, rank: viewRank, debrief: viewDebrief })[S.view]();
  if (S.view === "debrief") bindDeep();
}

// ---------- 事件 ----------
document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-act]");
  if (!t) { if (e.target.id === "overlay" && !g()?.submits) closeModal(); return; }
  const a = t.dataset.act, v = t.dataset.v;
  switch (a) {
    case "pick": return pick(t.dataset.code);
    case "home": clearInterval(timerId); stopPoll(); if (ONLINE) { S.mode = "live"; S.online = null; return openLobby(); } S.view = "home"; await loadIndex(); return render();
    case "enter": try { await enterSession(t.dataset.id); render(); if (S.view === "play") beginRound(); } catch (err) { showToast(`<b>無法進入</b>${esc(err.message)}`); } return;
    case "logout": store.del("token"); S.me = null; S.login = null; S.view = "login"; return render();
    case "lgseat": S.login.seat = +v; return viewLogin();
    case "lgback": S.login.seat = null; return loadRoster(S.login.code);
    case "lgclass": store.del("lastLogin"); try { history.replaceState(null, "", location.pathname); } catch {} S.login = { code: "", manual: true }; return viewLogin();
    case "boardtab": S.boardTab = v; { const el = $(".board"); if (el) el.outerHTML = boardBlock(); } return;
    case "go":
      if (S.online && S.mode === "live") { store.set("intro." + S.online.id, 1); S.view = "play"; render(); return beginRound(); }
      return startPlay(S.pack.code, null);
    case "settings": return settingsModal();
    case "set": S.settings[t.dataset.k] = JSON.parse(v); store.set("settings", S.settings); return settingsModal();
    case "wipe1": $("#wipeask").innerHTML = `<button class="btn seal sm" data-act="wipe2">確定清除</button>`; return;
    case "wipe2": store.clearAll(); closeModal(); return render();
    case "close": closeModal(); if (S.view === "home") render(); return;
    case "avedit": { const b = $("#avbox"); b.classList.toggle("hide"); b.innerHTML = avEditor(); return; }
    case "av": S.profile.av[t.dataset.k] = +v; saveProfile(); render(); { const b = $("#avbox"); b.classList.remove("hide"); b.innerHTML = avEditor(); } return;
    case "sandbox": {
      closeModal(); S.mode = "sandbox"; stopPoll();
      if (S.online) { const sand = store.get("sand." + S.fullPack.code); S.pack = S.fullPack; if (sand) return startPlay(null, sand); S.yearShown = true; S.view = "intro"; return render(); }
      const sand = store.get("sand." + t.dataset.code);
      if (sand) return startPlay(t.dataset.code, sand);
      S.pack = await loadPack(t.dataset.code); S.view = "intro"; return render();
    }
    case "review": { closeModal(); const rec = store.get("rec." + t.dataset.code); S.pack = await loadPack(t.dataset.code); S.game = rec.game; S.mode = "live"; S.npcs = S.pack.npcs.map((n) => E.simulateNPC(S.pack, n)); S.yearShown = true; S.view = "debrief"; return render(); }
    case "sel": S.sel = t.dataset.id; S.qty = ""; S.side = "buy"; if (S.tab === "news" || S.tab === "dash") S.tab = "chart"; if (window.innerWidth < 768) { S.m = "main"; $(".desk").dataset.m = "main"; document.querySelectorAll(".mtabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.v === "main")); } renderQuotes(); renderMain(); return;
    case "tab": S.tab = v; return renderMain();
    case "mtab": S.m = v; $(".desk").dataset.m = v; document.querySelectorAll(".mtabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.v === v)); window.scrollTo(0, 0); return;
    case "judge": if (submittedNow()) return; g().judgments[`${g().i}-${t.dataset.j}`] = v; saveRun(); return renderMain();
    case "side": S.side = v; S.qty = ""; return renderMain();
    case "quick": {
      const x = E.product(S.pack, S.sel);
      const add = t.dataset.add === "1";
      const val = +v;
      S.qty = String(add ? (parseFloat(S.qty) || 0) + val : E.fractional(x) && S.side === "sell" ? +val.toFixed(4) : Math.round(val));
      const qi = $("#qty"); if (qi) qi.value = S.qty; return updateEst();
    }
    case "addorder": {
      const x = E.product(S.pack, S.sel); let q = orderQty(x);
      if (!E.fractional(x)) q = Math.floor(q);
      if (!(q > 0)) return showToast(`<b>請輸入數量</b>${S.side === "buy" && E.fractional(x) ? "這類商品以金額下單。" : "股票以股數下單。"}`);
      const ex = S.basket.find((o) => o.id === x.id && o.side === S.side);
      if (ex) ex.qty += q; else S.basket.push({ id: x.id, side: S.side, qty: q });
      S.qty = ""; saveRun(); renderBasket(); renderMain();
      if (window.innerWidth < 768) showToast(`<b>已加入委託籃</b>${esc(x.alias)}，到「下單」分頁送出。`);
      return;
    }
    case "rmorder": S.basket = S.basket.filter((o) => !(o.id === t.dataset.id && o.side === t.dataset.side)); saveRun(); return renderBasket();
    case "tag": S.reasonTag = v; document.querySelectorAll("#tags button").forEach((x) => x.setAttribute("aria-pressed", x.dataset.v === v)); saveRun(); return updateSubmit();
    case "submit": return doSubmit(false);
    case "continue": closeModal(); if (g().done) { S.view = "reveal"; S.flipped = new Set(); S.rankShown = 0; S.yearShown = false; return render(); } S.tab = "news"; S.view = "play"; render(); beginRound(); return;
    case "passbook": return modal(`<h2>存摺明細</h2>${passbookTable(g())}<div style="text-align:right"><button class="btn" data-act="closem">關閉</button></div>`);
    case "closem": return closeModal();
    case "flip": S.flipped.add(t.dataset.id); t.classList.add("on"); { const b = $('[data-act="torank"]'); if (b) b.disabled = S.flipped.size < S.pack.products.length; } return;
    case "flipall": S.pack.products.forEach((x, k) => setTimeout(() => { S.flipped.add(x.id); const el = document.querySelector(`.flip[data-id="${x.id}"]`); el?.classList.add("on"); if (S.flipped.size === S.pack.products.length) $('[data-act="torank"]').disabled = false; }, k * 120)); return;
    case "year": S.yearShown = true; return render();
    case "torank": S.yearShown = true; S.view = "rank"; S.rankShown = 0; return render();
    case "nextrank": S.rankShown++; return viewRank();
    case "rankby": S.rankBy = v; return viewRank();
    case "todebrief": if (S.online) store.set("seen." + S.online.id, 1); S.view = "debrief"; return render();
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#overlay") && !$('[data-act="continue"]')) closeModal(); });

document.body.insertAdjacentHTML("afterbegin", AVCLIP);
if (ONLINE) {
  // 網址帶了別班的代碼：以連結為準，重新登入
  const uc = urlCode(), ll = store.get("lastLogin");
  if (uc && ll && ll.cls !== uc) store.del("token");
  if (store.get("token")) await openLobby(); else { S.view = "login"; render(); }
} else {
  await loadIndex();
  render();
}
