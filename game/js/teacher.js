// 花商投資教室 2.0 老師控制台：班級與名單、劇本資料、開場次、課堂控制（倒數、號外、收盤、投影）、開榜、匯出、學期總榜
import { CONFIG } from "./config.js";
import { BADGES, TEACHER_BADGES, BOT_STYLES } from "./engine.js";
import { avatar, AVCLIP } from "./art.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const app = $("#app");
const store = {
  get(k, d = null) { try { const v = localStorage.getItem("cs2t." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("cs2t." + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem("cs2t." + k); } catch {} },
};
const CAT = { stock: "股票", fund: "基金", bond: "債券", hedge: "避險", trap: "結構型", crypto: "高波動", cash: "現金" };
const CATC = { stock: "var(--c1)", fund: "var(--c3)", bond: "var(--c5)", hedge: "var(--c4)", trap: "var(--seal)", crypto: "var(--c6)", cash: "var(--c7)" };
const NPCAV = { dca: { skin: 0, hair: 4, hc: 0, acc: 1, bg: 2, shirt: 0 }, allin: { skin: 1, hair: 0, hc: 3, acc: 2, bg: 1, shirt: 2 }, cash: { skin: 3, hair: 2, hc: 4, acc: 1, bg: 3, shirt: 3 }, scam: { skin: 2, hair: 1, hc: 1, acc: 0, bg: 5, shirt: 1 } };

const joinUrl = (code) => `${location.origin}${location.pathname.replace(/[^/]*$/, "")}?c=${code}`;
const qrSvg = (text, cell = 6) => { try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: cell, margin: 2, scalable: true }); } catch { return ""; } };

const T = { edit: null, tab: "session", ov: null, classId: store.get("classId"), sessionId: store.get("sessionId"), sess: null, students: null, proj: false, ask: "", semester: null, msg: "" };
let refreshId = 0, tickId = 0;

// ---------- 登入（Supabase Auth，密碼由老師自己輸入） ----------
async function auth(grant, body) {
  const r = await fetch(`${CONFIG.SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: CONFIG.ANON_KEY }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || j.msg || "登入失敗");
  store.set("auth", { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in - 60) * 1000, email: j.user?.email });
}
async function token() {
  const a = store.get("auth");
  if (!a) throw Object.assign(new Error("請先登入"), { status: 401 });
  if (Date.now() > a.exp) await auth("refresh_token", { refresh_token: a.refresh });
  return store.get("auth").access;
}
async function api(action, body = {}) {
  const r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/api`, { method: "POST", headers: { "Content-Type": "application/json", apikey: CONFIG.ANON_KEY, Authorization: `Bearer ${await token()}` }, body: JSON.stringify({ action, ...body }) });
  const j = await r.json().catch(() => ({ error: "伺服器回應異常" }));
  if (!r.ok || j.error) throw Object.assign(new Error(j.error || "發生錯誤"), { status: r.status });
  return j;
}

function viewLogin(msg = "") {
  app.innerHTML = `<main class="wrap tmain" style="max-width:520px">
    <div class="row"><span class="seal-mark">商</span><h1>花商控制台</h1></div>
    <form class="card" id="lf" style="display:grid;gap:12px">
      <label class="field">老師帳號 email<input name="email" type="email" autocomplete="username"></label>
      <label class="field">密碼<input name="pw" type="password" autocomplete="current-password"></label>
      ${msg ? `<p class="errs">${esc(msg)}</p>` : ""}
      <button class="btn" type="submit">登入</button>
    </form>
    <p class="muted small">老師帳號在 Supabase 後台的 Authentication 建立，並把 email 加進 teachers 資料表。</p></main>`;
  $("#lf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { await auth("password", { email: f.get("email"), password: f.get("pw") }); await boot(); } catch (err) { viewLogin(err.message); }
  });
}

// ---------- 主框架 ----------
async function boot() {
  if (!CONFIG.SUPABASE_URL) { app.innerHTML = `<main class="wrap tmain"><p class="card">尚未設定 Supabase（game/js/config.js）。</p></main>`; return; }
  if (!store.get("auth")) return viewLogin();
  try { T.ov = await api("t_overview"); } catch (e) { if (e.status === 401 || e.status === 403) { store.del("auth"); return viewLogin(e.message); } return fail(e); }
  if (T.classId && !T.ov.classes.some((c) => c.id === T.classId)) T.classId = null;
  if (!T.classId && T.ov.classes[0]) T.classId = T.ov.classes[0].id;
  render();
}
function fail(e) { app.innerHTML = `<main class="wrap tmain"><p class="card errs">${esc(e.message)}</p><button class="btn" data-a="reload">重新整理</button></main>`; }
const cls = () => T.ov.classes.find((c) => c.id === T.classId);
const packTitle = (code) => { const p = T.ov.packs.find((x) => x.code === code); return p ? p.title : code; };

function render() {
  clearInterval(refreshId); clearInterval(tickId);
  const tabs = [["session", "課堂"], ["class", "班級與名單"], ["packs", "劇本資料"], ["semester", "學期總榜"]];
  app.innerHTML = `<header class="tnav"><span class="seal-mark" style="margin:6px 10px;width:34px;height:34px;font-size:20px">商</span>
    ${tabs.map(([k, t]) => `<button data-a="tab" data-v="${k}" aria-selected="${T.tab === k}">${t}</button>`).join("")}
    <span style="margin-left:auto;display:flex;align-items:center;gap:8px;padding:0 12px">
      <select id="clsSel" style="border:1px solid var(--line);border-radius:8px;background:var(--bg);padding:6px">${T.ov.classes.map((c) => `<option value="${c.id}" ${c.id === T.classId ? "selected" : ""}>${esc(c.name)}（${c.code}）</option>`).join("") || "<option>尚無班級</option>"}</select>
      <button class="btn ghost sm" data-a="logout">登出</button></span></header>
  <main class="wrap tmain" id="tm"></main>`;
  $("#clsSel").addEventListener("change", (e) => { T.classId = e.target.value; store.set("classId", T.classId); T.students = null; T.semester = null; render(); });
  ({ session: viewSessions, class: viewClass, packs: viewPacks, semester: viewSemester })[T.tab]();
}

// ---------- 課堂：場次列表與控制台 ----------
function viewSessions() {
  const el = $("#tm");
  if (!T.classId) { el.innerHTML = `<p class="card">先到「班級與名單」建立班級。</p>`; return; }
  const list = T.ov.sessions.filter((s) => s.class_id === T.classId);
  if (T.sessionId && list.some((s) => s.id === T.sessionId)) return viewControl();
  el.innerHTML = `<section class="card" style="display:grid;gap:12px"><h2>開新場次</h2>
    <div class="row"><label class="field">劇本<select id="newCode">${T.ov.packs.map((p) => `<option value="${p.code}">${esc(p.title)}（${p.code}）</option>`).join("")}</select></label>
    <button class="btn" data-a="newSession" ${T.ov.packs.length ? "" : "disabled"}>建立場次</button></div>
    <p class="muted small">建立後學生登入就會看到這個劇本。倒數、年份隱藏等設定沿用班級設定。</p></section>
  <section class="card"><h2>場次</h2>${list.length ? `<table class="t"><thead><tr><th>劇本</th><th>狀態</th><th>回合</th><th>建立時間</th><th></th></tr></thead><tbody>${list.map((s) => `<tr><td>${esc(packTitle(s.code))}</td><td>${s.status === "running" ? "進行中" : "已揭曉"}</td><td class="n">${s.round}/8</td><td>${new Date(s.created_at).toLocaleString("zh-TW")}</td><td><button class="btn sm" data-a="open" data-id="${s.id}">開啟</button></td></tr>`).join("")}</tbody></table>` : `<p class="muted">還沒有場次。</p>`}</section>`;
}

async function loadSession() { T.sess = await api("t_session", { sessionId: T.sessionId }); }

async function viewControl() {
  const el = $("#tm");
  if (!T.sess || T.sess.session.id !== T.sessionId) { el.innerHTML = `<p class="muted">載入中…</p>`; try { await loadSession(); } catch (e) { return fail(e); } }
  drawControl();
  refreshId = setInterval(async () => { try { await loadSession(); drawControl(); } catch {} }, 4000);
  tickId = setInterval(tick, 500);
}

function tick() {
  const s = T.sess?.session, left = s?.deadline ? Math.max(0, Math.ceil((new Date(s.deadline) - Date.now()) / 1000)) : null;
  const txt = left == null ? "--:--" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  document.querySelectorAll("[data-time]").forEach((e) => { e.textContent = txt; e.classList.toggle("hurry", left != null && left <= 30); });
}

function drawControl() {
  if (T.proj) return drawProjector();
  const { session: s, meta, pack: p, prep, roster, stats } = T.sess;
  const el = $("#tm");
  const real = roster.filter((x) => !x.bot), nbot = roster.length - real.length;
  const sub = real.filter((r) => r.submitted).length;
  const r = s.status === "running" ? p.rounds[s.round] : null;
  const head = `<div class="row" style="justify-content:space-between"><div><button class="btn ghost sm" data-a="back">← 場次列表</button> <b style="font-size:20px;margin-left:8px">${esc(meta.title)}</b> <span class="muted">${esc(meta.period)}</span></div>
    <div class="row"><button class="btn ghost sm" data-a="proj">投影模式</button>${s.status !== "running" ? `<button class="btn ghost sm" data-a="export">匯出 CSV</button>` : ""}<button class="btn ghost sm" data-a="delSession">${T.ask === "del" ? `<span class="danger-ask">確定刪除這個場次？</span>` : "刪除場次"}</button></div></div>`;
  if (s.status !== "running") { el.innerHTML = head + rankingBlock(); return; }
  el.innerHTML = head + `<div class="ctrl">
    <section class="card" style="display:grid;gap:12px">
      <div class="row" style="justify-content:space-between"><h2>第 ${s.round + 1} 回合（共 8）・${esc(prep.label)}</h2><span class="muted">${esc(prep.date)}</span></div>
      <div class="row" style="gap:18px"><span class="bigtime" data-time>--:--</span>
        <button class="btn" data-a="timer" data-v="${s.settings.timer || 240}">開始倒數 ${Math.round((s.settings.timer || 240) / 60)} 分</button>
        <button class="btn ghost" data-a="timer" data-v="60">+60 秒</button>
        <button class="btn ghost" data-a="timer" data-v="0">停止倒數</button></div>
      <div class="row"><b style="font-size:20px">已送出 ${sub}／${real.length}</b>${r.extra ? `<button class="btn ghost" data-a="extra" ${s.extra_at ? "disabled" : ""}>${s.extra_at ? "號外已推送" : "推送號外"}</button>` : ""}
        <button class="btn seal" data-a="close" style="margin-left:auto">${T.ask === "close" ? "再按一次確定收盤" : s.round === 7 ? "最後收盤・揭曉" : "收盤，進入下一回合"}</button></div>
      <div class="seats">${real.map((x) => `<span class="seat ${x.submitted ? "ok" : ""} ${x.joined ? "" : "off"}" title="${esc(x.nickname)}">${x.seat}</span>`).join("")}${roster.filter((x) => x.bot).map((x) => `<span class="seat bot" title="${esc(BOT_STYLES[x.bot]?.desc || "")}">${esc(x.nickname)}</span>`).join("")}</div>
      <p class="muted small">藍色＝已送出；灰色淡＝還沒登入。收盤時沒送出的人視為觀望。${nbot ? `虛線框是 ${nbot} 位虛擬學生，收盤時自動下單。` : ""}</p>
    </section>
    <section class="card" style="display:grid;gap:10px"><h2>備課：本回合新聞類型（只有老師看得到）</h2>
      <ul class="news">${r.news.map((n, j) => `<li><div class="src"><span class="tag ${prep.news[j]}">${prep.news[j] === "signal" ? "訊號" : prep.news[j] === "scam" ? "詐騙" : "雜訊"}</span><span>${esc(n.src)}</span></div><div>${esc(n.t)}</div></li>`).join("")}</ul>
      ${r.extra ? `<div class="extra"><b>號外</b><p>${esc(r.extra.t)}</p></div>` : ""}
      <div class="quotebox"><p>穗穗開場：${esc(r.sui.before)}</p></div>
    </section></div>
    ${stats ? statsBlock(stats) : ""}
    <section class="card"><h2>學生理由（本回合已送出者）</h2><table class="t"><thead><tr><th>座號</th><th>暱稱</th><th>理由</th><th>累積</th></tr></thead><tbody>${real.filter((x) => x.submitted).map((x) => `<tr><td>${x.seat}</td><td>${esc(x.nickname)}</td><td>${esc(x.reason)}</td><td class="n">${x.cum != null ? x.cum.toFixed(1) + "%" : ""}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">還沒有人送出</td></tr>`}</tbody></table></section>`;
  tick();
}

function statsBlock(st) {
  return `<section class="card" style="display:grid;gap:10px"><h2>上一回合全班動向（匿名）</h2>
    <div class="row" style="gap:28px"><span>買進 <b style="font-size:24px">${st.buyers}</b> 人</span><span>賣出 <b style="font-size:24px">${st.sellers}</b> 人</span>
    ${st.mostBought ? `<span>最多人買：<b>${esc(st.mostBought)}</b></span>` : ""}${st.mostSold ? `<span>最多人賣：<b>${esc(st.mostSold)}</b></span>` : ""}</div>
    <div class="mixbar">${Object.entries(st.mix).filter(([, v]) => v > 0.5).map(([k, v]) => `<i style="width:${v}%;background:${CATC[k]}" title="${CAT[k]}"></i>`).join("")}</div>
    <div class="legend">${Object.entries(st.mix).filter(([, v]) => v > 0.5).map(([k, v]) => `<span style="--c:${CATC[k]}">${CAT[k]} ${v.toFixed(0)}%</span>`).join("")}</div></section>`;
}

function rankingBlock() {
  const { session: s, roster } = T.sess;
  const rows = s.ranking?.rows || [];
  const by = Object.fromEntries(roster.map((x) => [x.id, x]));
  return `<section class="card scroll"><h2>開榜（穩健分排序，當年的人與虛擬學生不占名次）</h2><table class="t"><thead><tr><th>名次</th><th>投資人</th><th>累積</th><th>回撤</th><th>穩健分</th><th>積分</th><th>徽章</th><th>老師頒發</th></tr></thead><tbody>
    ${rows.map((r) => { const x = by[r.id]; return `<tr><td class="n">${r.npc || r.bot ? "－" : r.rank}</td><td><span class="person">${avatar(r.npc ? NPCAV[r.type] || NPCAV.dca : r.avatar || NPCAV.dca, 30)}<span><b>${esc(r.name)}</b>${r.npc ? `<br><span class="muted small">${esc(r.desc)}</span>` : r.bot ? `<br><span class="muted small">虛擬學生・${esc(BOT_STYLES[r.bot]?.name || r.bot)}</span>` : x ? `<br><span class="muted small">${x.seat} 號</span>` : ""}</span></span></td>
      <td class="n">${r.cum.toFixed(1)}%</td><td class="n">${r.mdd.toFixed(1)}%</td><td class="n"><b>${r.steady.toFixed(1)}</b></td><td class="n">${r.npc || r.bot ? "" : r.points}</td>
      <td>${x && !r.bot ? (x.badges || []).map((b) => BADGES[b]?.name || b).join("、") : ""}</td>
      <td>${x && !r.bot ? Object.entries(TEACHER_BADGES).map(([k, v]) => `<label style="white-space:nowrap;margin-right:8px"><input type="checkbox" data-badge="${k}" data-sid="${r.id}" ${x.teacher_badges.includes(k) ? "checked" : ""}> ${v.name}</label>`).join("") : ""}</td></tr>`; }).join("")}
    </tbody></table></section>
    <section class="card"><h2>反思（學生寫完會即時出現）</h2><table class="t"><thead><tr><th>座號</th><th>暱稱</th><th>一句話快反思</th></tr></thead><tbody>${roster.filter((x) => x.reflection).map((x) => `<tr><td>${x.seat}</td><td>${esc(x.nickname)}</td><td>${esc(x.reflection)}</td></tr>`).join("") || `<tr><td colspan="3" class="muted">還沒有</td></tr>`}</tbody></table>
    <p class="muted small">覆盤週的長篇反思請用「匯出 CSV」查看。</p></section>`;
}

// 投影模式：倒數、新聞、全班動向；不顯示新聞類型
function drawProjector() {
  const { session: s, meta, pack: p, roster, stats } = T.sess;
  let box = $("#proj");
  if (!box) { box = document.createElement("div"); box.id = "proj"; box.className = "proj"; document.body.appendChild(box); }
  const real = roster.filter((x) => !x.bot);
  const sub = real.filter((r) => r.submitted).length;
  if (s.status !== "running") {
    box.innerHTML = `<button class="btn ghost close" data-a="proj">離開投影</button><h1>${esc(meta.title)}：揭曉</h1><p>請大家在自己的畫面翻牌、開榜。</p>${statsBlock(stats || { buyers: 0, sellers: 0, mix: {} })}`;
    return;
  }
  const r = p.rounds[s.round];
  const label = p.hidden_years ? `第 ${s.round + 1} 回合` : `第 ${s.round + 1} 回合・${esc(T.sess.prep.date)}`;
  box.innerHTML = `<button class="btn ghost close" data-a="proj">離開投影</button>
    <div class="row" style="justify-content:space-between"><h1>${label}</h1><span style="font-size:32px">已送出 <b class="num" style="font-size:48px">${sub}</b>／${real.length}</span></div>
    <div class="ptime" data-time>--:--</div>
    <ul class="pnews">${r.news.map((n) => `<li><small>${esc(n.src)}</small>${esc(n.t)}</li>`).join("")}${r.extra && s.extra_at ? `<li style="border-color:var(--seal)"><small style="color:var(--seal)">號外</small>${esc(r.extra.t)}</li>` : ""}</ul>
    ${stats ? `<div class="pstat"><span>上回合買進<b>${stats.buyers}</b></span><span>賣出<b>${stats.sellers}</b></span>${stats.mostBought ? `<span>最多人買<b style="font-size:36px">${esc(stats.mostBought)}</b></span>` : ""}</div>` : ""}`;
  tick();
}

// ---------- 班級與名單 ----------
async function viewClass() {
  const el = $("#tm"), c = cls();
  const set = c?.settings || {};
  const sel = (k, opts) => `<span class="seg">${opts.map(([v, t]) => `<button aria-pressed="${set[k] === v}" data-a="cset" data-k="${k}" data-v='${JSON.stringify(v)}'>${t}</button>`).join("")}</span>`;
  el.innerHTML = `<section class="card" style="display:grid;gap:10px"><h2>建立新班級</h2><div class="row"><label class="field">班級名稱<input id="cname" placeholder="例：商三甲 彈性課程"></label><button class="btn" data-a="newClass">建立</button></div></section>
  ${c ? `<section class="card" style="display:grid;gap:14px">
    <div class="row" style="justify-content:space-between"><h2>${T.ask === "rename" ? `<input id="rname" value="${esc(c.name)}" maxlength="40" style="font:inherit;border:1px solid var(--line);border-radius:8px;background:var(--bg);padding:4px 10px;width:min(20em,60vw)">` : esc(c.name)}</h2>
      <div class="row">${T.ask === "rename" ? `<button class="btn sm" data-a="renameSave">儲存</button><button class="btn ghost sm" data-a="askOff">取消</button>` : `<button class="btn ghost sm" data-a="rename">改名</button><button class="btn ghost sm danger" data-a="delClass">刪除班級</button>`}</div></div>
    ${T.ask === "delClass" ? `<div class="dangerbox"><b>刪除「${esc(c.name)}」會連同名單、所有場次與學生紀錄一起刪除，無法復原。</b><div class="row" style="margin-top:8px"><input id="delname" placeholder="輸入完整班級名稱確認" style="border:1px solid var(--seal);border-radius:8px;background:var(--bg);padding:8px 10px;width:min(20em,60vw)"><button class="btn seal sm" data-a="delClassGo">永久刪除</button><button class="btn ghost sm" data-a="askOff">取消</button></div></div>` : ""}
    <div class="joinbox"><div class="qr">${qrSvg(joinUrl(c.code))}</div>
      <div style="display:grid;gap:8px;min-width:0"><b>學生加入方式</b>
        <span>掃 QR code 或打開連結 → 點自己的座號 → 第一次自己設 4 到 6 位數 PIN。不用發任何代碼。</span>
        <code class="joinurl">${esc(joinUrl(c.code))}</code>
        <div class="row"><button class="btn sm" data-a="projJoin">投影加入畫面</button><button class="btn ghost sm" data-a="copyJoin">複製連結</button><span class="muted small">手動輸入用的班級代碼：<b class="num" style="color:var(--seal);font-size:18px">${c.code}</b></span></div></div></div>
    <div>每回合倒數　${sel("timer", [[0, "不倒數"], [180, "3 分"], [240, "4 分"], [300, "5 分"]])}</div>
    <div>遊戲中顯示年份　${sel("showYears", [[false, "隱藏（建議）"], [true, "顯示"]])}</div>
    <div>高波動資產上限　${sel("cryptoCap", [[0, "0%"], [5, "5%"], [10, "10%"]])}　陷阱商品　${sel("trap", [[true, "開"], [false, "關"]])}</div>
    <p class="muted small">設定在「建立新場次」時套用，進行中的場次不受影響。</p></section>
  <section class="card" style="display:grid;gap:10px"><h2>加入學生</h2>
    <p class="muted small">每行一位：<code>座號,暱稱</code>。暱稱可以留白讓學生自己取。已存在的座號只會更新暱稱。</p>
    <textarea id="roster" style="min-height:110px" placeholder="1,小明&#10;2,&#10;3,阿華"></textarea>
    <div class="row"><button class="btn" data-a="import">加入名單</button><button class="btn ghost" data-a="genSeats">快速產生 1 到 N 號</button><input id="nseats" type="number" min="1" max="60" value="35" style="width:5em;border:1px solid var(--line);border-radius:8px;background:var(--bg);padding:6px"></div></section>
  <section class="card" style="display:grid;gap:10px"><h2>虛擬學生</h2>
    <p class="muted small">由電腦依固定的理財風格下單，和全班一起上榜但不占名次、不拿積分。適合拿來對照：「什麼都不看的定期定額，贏過幾個人？」場次進行中才加入的，前面的回合視為全現金觀望。</p>
    <div class="row"><label class="field">理財風格<select id="botStyle">${Object.entries(BOT_STYLES).map(([k, v]) => `<option value="${k}">${v.name}：${v.desc}</option>`).join("")}</select></label>
      <label class="field">名字（選填，最多 8 字）<input id="botName" maxlength="8" placeholder="預設用風格名稱"></label><button class="btn" data-a="addBot">加入虛擬學生</button></div></section>
  <section class="card" id="rosterBox"><p class="muted">載入名單中…</p></section>` : ""}`;
  if (!c) return;
  try { T.students = (await api("t_students", { classId: c.id })).students; } catch (e) { return fail(e); }
  drawRoster();
}
function drawRoster() {
  const box = $("#rosterBox"); if (!box) return;
  const real = T.students.filter((x) => !x.bot), bots = T.students.filter((x) => x.bot);
  const act = (x) => T.ask === "delStu:" + x.id ? `<span class="danger-ask">連同他的遊戲紀錄一起刪除？</span> <button class="btn seal sm" data-a="delStuGo" data-id="${x.id}">刪除</button> <button class="btn ghost sm" data-a="askOffR">取消</button>` : T.edit === x.id ? `<button class="btn sm" data-a="saveStu" data-id="${x.id}">儲存</button> <button class="btn ghost sm" data-a="editOff">取消</button>` : `<button class="btn ghost sm" data-a="editStu" data-id="${x.id}">修改</button> ${x.bot ? "" : `<button class="btn ghost sm" data-a="resetPin" data-id="${x.id}">${T.ask === "reset:" + x.id ? "確定重設？" : "重設 PIN"}</button>`} <button class="btn ghost sm danger" data-a="delStu" data-id="${x.id}">刪除</button>`;
  const inp = (id, v, w, extra = "") => `<input id="${id}" value="${esc(v)}" ${extra} style="width:${w};border:1px solid var(--brand);border-radius:6px;background:var(--bg);padding:3px 8px;font:inherit">`;
  box.innerHTML = `<h2>名單（${real.length} 人${bots.length ? `＋${bots.length} 位虛擬學生` : ""}）</h2>
    <div class="scroll"><table class="t"><thead><tr><th>座號</th><th>暱稱</th><th>狀態</th><th></th></tr></thead><tbody>
    ${real.map((x) => `<tr><td>${T.edit === x.id ? inp("eSeat", x.seat, "4.5em", 'type="number" min="1" max="899"') : x.seat}</td><td>${T.edit === x.id ? inp("eNick", x.nickname, "9em", 'maxlength="8"') : esc(x.nickname)}</td><td>${x.locked ? `<span class="danger-ask">鎖定中（連錯 5 次）</span>` : x.has_pin ? "已設 PIN" : `<span class="muted">尚未登入</span>`}</td><td style="white-space:nowrap">${act(x)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">還沒有學生，先在上面加入名單。</td></tr>`}
    ${bots.map((x) => `<tr><td><span class="tag">虛擬</span></td><td>${T.edit === x.id ? inp("eNick", x.nickname, "9em", 'maxlength="8"') : esc(x.nickname)}</td><td><span class="muted">${esc(BOT_STYLES[x.bot]?.name || x.bot)}：${esc(BOT_STYLES[x.bot]?.desc || "")}</span></td><td style="white-space:nowrap">${act(x)}</td></tr>`).join("")}
    </tbody></table></div>`;
}

// ---------- 劇本資料 ----------
function viewPacks() {
  $("#tm").innerHTML = `<section class="card" style="display:grid;gap:10px"><h2>上傳劇本資料包</h2>
    <p class="muted small">選擇本機 <code>data/&lt;劇本&gt;/pack.json</code>（可一次選多個）。資料包只存在伺服器，學生拿不到完整內容。</p>
    <input type="file" id="pf" accept=".json,application/json" multiple><div id="upmsg" class="small"></div></section>
  <section class="card"><h2>伺服器上的劇本（${T.ov.packs.length}）</h2><table class="t"><thead><tr><th>代碼</th><th>標題</th><th>迷霧</th><th>身分</th><th>本金</th></tr></thead><tbody>${T.ov.packs.map((p) => `<tr><td>${p.code}</td><td>${esc(p.title)}</td><td>${p.fog === "open" ? "明牌" : p.fog === "blind" ? "全盲" : "半盲"}</td><td>${esc(p.who)}</td><td class="n">${Number(p.capital).toLocaleString("zh-TW")} ${esc(p.unit)}</td></tr>`).join("")}</tbody></table></section>`;
  $("#pf").addEventListener("change", async (e) => {
    const msg = $("#upmsg"); msg.textContent = "上傳中…";
    const out = [];
    for (const f of e.target.files) {
      try { const p = JSON.parse(await f.text()); const r = await api("t_uploadPack", { pack: p }); out.push(`✔ ${r.code} ${r.title}`); }
      catch (err) { out.push(`✘ ${f.name}：${err.message}`); }
    }
    msg.innerHTML = out.map(esc).join("<br>");
    T.ov = await api("t_overview");
    setTimeout(render, 1500);
  });
}

// ---------- 學期總榜 ----------
async function viewSemester() {
  const el = $("#tm");
  if (!T.classId) { el.innerHTML = `<p class="card">先建立班級。</p>`; return; }
  el.innerHTML = `<p class="muted">計算中…</p>`;
  try { T.semester = await api("t_semester", { classId: T.classId }); } catch (e) { return fail(e); }
  const { titles, table } = T.semester;
  el.innerHTML = `<section class="card scroll"><h2>學期積分（每個劇本依名次給分：25、18、15、12、10、8、6、4、2、1）</h2>
    <table class="t"><thead><tr><th>排名</th><th>座號</th><th>暱稱</th>${titles.map((t) => `<th>${esc(t)}</th>`).join("")}<th>總積分</th></tr></thead><tbody>
    ${table.map((r, k) => `<tr><td class="n">${k + 1}</td><td>${r.seat}</td><td>${esc(r.nickname)}</td>${r.per.map((x) => `<td class="n">${x ? `${x.points}<span class="muted small">（第 ${x.rank}）</span>` : "—"}</td>`).join("")}<td class="n"><b>${r.total}</b></td></tr>`).join("")}</tbody></table></section>`;
}

// ---------- CSV ----------
function downloadCSV(name, rows) {
  const head = ["座號", "暱稱", "名次", "積分", "終值", "累積報酬%", "最大回撤%", "穩健分", "新聞判讀", "徽章", "每回合理由", "快反思", "反思寫作"];
  const keys = ["seat", "nickname", "rank", "points", "value", "cum", "mdd", "steady", "judge", "badges", "reasons", "reflection", "deep"];
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = "﻿" + [head.map(q).join(","), ...rows.map((r) => keys.map((k) => q(r[k])).join(","))].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- 事件 ----------
document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-a]");
  if (!t) return;
  const a = t.dataset.a, v = t.dataset.v;
  try {
    switch (a) {
      case "reload": return boot();
      case "logout": store.del("auth"); return viewLogin();
      case "tab": T.tab = v; T.ask = ""; return render();
      case "newClass": { const name = $("#cname").value.trim(); if (!name) return; const c = await api("t_createClass", { name }); T.classId = c.id; store.set("classId", c.id); T.ov = await api("t_overview"); return render(); }
      case "cset": { const c = cls(); c.settings = { ...c.settings, [t.dataset.k]: JSON.parse(v) }; await api("t_classSettings", { classId: c.id, settings: c.settings }); return viewClass(); }
      case "genSeats": { const n = Math.min(60, Math.max(1, +$("#nseats").value || 0)); $("#roster").value = Array.from({ length: n }, (_, k) => `${k + 1},`).join("\n"); return; }
      case "import": {
        const rows = $("#roster").value.split(/\r?\n/).map((l) => l.split(/[,，\t]/).map((x) => x.trim())).filter((x) => /^\d+$/.test(x[0])).map(([seat, nickname]) => ({ seat: +seat, nickname }));
        T.students = (await api("t_importStudents", { classId: T.classId, rows })).students; $("#roster").value = ""; return drawRoster();
      }
      case "resetPin": {
        if (T.ask !== "reset:" + t.dataset.id) { T.ask = "reset:" + t.dataset.id; return drawRoster(); }
        T.ask = ""; await api("t_resetPin", { studentId: t.dataset.id });
        T.students = (await api("t_students", { classId: T.classId })).students; drawRoster();
        return alertBox("已重設。請這位學生重新打開連結、點自己的座號，設定一組新的 PIN。");
      }
      case "askOff": T.ask = ""; return viewClass();
      case "askOffR": T.ask = ""; return drawRoster();
      case "rename": T.ask = "rename"; await viewClass(); $("#rname")?.focus(); return;
      case "renameSave": { const name = $("#rname").value.trim(); if (!name) return; await api("t_renameClass", { classId: T.classId, name }); T.ask = ""; T.ov = await api("t_overview"); return render(); }
      case "delClass": T.ask = "delClass"; await viewClass(); $("#delname")?.focus(); return;
      case "delClassGo": {
        await api("t_deleteClass", { classId: T.classId, confirm: $("#delname").value.trim() });
        T.ask = ""; T.classId = null; T.sessionId = null; T.students = null; store.del("classId"); store.del("sessionId");
        T.ov = await api("t_overview"); if (T.ov.classes[0]) T.classId = T.ov.classes[0].id; return render();
      }
      case "copyJoin": { try { await navigator.clipboard.writeText(joinUrl(cls().code)); t.textContent = "已複製"; } catch { alertBox(esc(joinUrl(cls().code))); } return; }
      case "projJoin": {
        const c = cls(); $("#proj")?.remove();
        const box = document.createElement("div"); box.id = "proj"; box.className = "proj join";
        box.innerHTML = `<button class="btn ghost close" data-a="projJoinOff">關閉</button><h1>${esc(c.name)}・加入花商投資教室</h1>
          <div class="joinbig"><div class="qr">${qrSvg(joinUrl(c.code), 10)}</div><ol><li>用手機或平板掃 QR code</li><li>點自己的座號</li><li>設定 4 到 6 位數字的 PIN<br><small>只有你知道，下次登入要用</small></li></ol></div>
          <p class="joinurl">${esc(joinUrl(c.code))}</p>`;
        document.body.appendChild(box); return;
      }
      case "projJoinOff": $("#proj")?.remove(); return;
      case "addBot": { T.students = (await api("t_addBot", { classId: T.classId, style: $("#botStyle").value, name: $("#botName").value.trim() })).students; $("#botName").value = ""; return drawRoster(); }
      case "editStu": T.edit = t.dataset.id; T.ask = ""; drawRoster(); $("#eNick")?.focus(); return;
      case "editOff": T.edit = null; return drawRoster();
      case "saveStu": {
        const body = { studentId: t.dataset.id, nickname: $("#eNick").value.trim() };
        if ($("#eSeat")) body.seat = +$("#eSeat").value;
        await api("t_updateStudent", body); T.edit = null;
        T.students = (await api("t_students", { classId: T.classId })).students; return drawRoster();
      }
      case "delStu": T.ask = "delStu:" + t.dataset.id; T.edit = null; return drawRoster();
      case "delStuGo": await api("t_deleteStudent", { studentId: t.dataset.id }); T.ask = ""; T.students = (await api("t_students", { classId: T.classId })).students; return drawRoster();
      case "newSession": { const s = await api("t_createSession", { classId: T.classId, code: $("#newCode").value }); T.ov = await api("t_overview"); T.sessionId = s.id; store.set("sessionId", s.id); T.sess = null; return render(); }
      case "open": T.sessionId = t.dataset.id; store.set("sessionId", T.sessionId); T.sess = null; return render();
      case "back": T.sessionId = null; store.del("sessionId"); T.ov = await api("t_overview"); return render();
      case "timer": { const r = await api("t_timer", { sessionId: T.sessionId, seconds: +v }); T.sess.session.deadline = r.deadline; return drawControl(); }
      case "extra": await api("t_extra", { sessionId: T.sessionId }); await loadSession(); return drawControl();
      case "close": {
        if (T.ask !== "close") { T.ask = "close"; drawControl(); setTimeout(() => { if (T.ask === "close") { T.ask = ""; drawControl(); } }, 4000); return; }
        T.ask = ""; t.disabled = true; t.textContent = "收盤中…";
        await api("t_close", { sessionId: T.sessionId, round: T.sess.session.round });
        await loadSession(); return drawControl();
      }
      case "proj": T.proj = !T.proj; if (!T.proj) $("#proj")?.remove(); else { try { await document.documentElement.requestFullscreen?.(); } catch {} } return drawControl();
      case "export": { const r = await api("t_export", { sessionId: T.sessionId }); return downloadCSV(`花商_${r.title}_${new Date().toISOString().slice(0, 10)}.csv`, r.rows); }
      case "delSession": {
        if (T.ask !== "del") { T.ask = "del"; return drawControl(); }
        T.ask = ""; await api("t_deleteSession", { sessionId: T.sessionId }); T.sessionId = null; store.del("sessionId"); T.ov = await api("t_overview"); return render();
      }
    }
  } catch (err) { alertBox(esc(err.message)); }
});
document.addEventListener("change", async (e) => {
  const c = e.target.closest("[data-badge]");
  if (!c) return;
  try { await api("t_badge", { sessionId: T.sessionId, studentId: c.dataset.sid, badge: c.dataset.badge, on: c.checked }); await loadSession(); } catch (err) { alertBox(esc(err.message)); }
});
document.addEventListener("keydown", (e) => { if (e.key !== "Escape") return; if (T.proj) { T.proj = false; $("#proj")?.remove(); drawControl(); } else $("#proj.join")?.remove(); });

function alertBox(html) {
  $("#tbox")?.remove();
  const o = document.createElement("div");
  o.className = "overlay"; o.id = "tbox";
  o.innerHTML = `<div class="modal"><p>${html}</p><div style="text-align:right"><button class="btn" onclick="this.closest('.overlay').remove()">知道了</button></div></div>`;
  document.body.appendChild(o);
}

document.body.insertAdjacentHTML("afterbegin", AVCLIP);
boot();
