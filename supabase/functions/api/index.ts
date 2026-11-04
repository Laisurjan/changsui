// @ts-nocheck
// 花商投資教室 2.0 API：學生與老師的所有讀寫都經過這裡。資料表對前端全關，這支函式用 service role 存取。
// 學生以「班級代碼＋座號＋PIN」登入取得 token；老師以 Supabase Auth 登入，email 須在 teachers 表。
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import * as E from "../_shared/engine.js";
import * as C from "../_shared/core.js";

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
  return await q(db.from("students").select("id, class_id, seat, nickname, avatar").eq("id", t.student_id).single());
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
  const studs = await q(db.from("students").select("id, seat, nickname, avatar").eq("class_id", s.class_id).order("seat"));
  const plays = await q(db.from("plays").select("student_id, state, badges, teacher_badges, reflection, deep").eq("session_id", s.id));
  const by = Object.fromEntries(plays.map((x) => [x.student_id, x]));
  return { studs, by };
}

// ---------- 學生 ----------
const S = {
  async login({ classCode, seat, secret, newPin }) {
    need(classCode && seat && secret, "請輸入班級代碼、座號與密碼");
    const cls = await q(db.from("classes").select("id, name").eq("code", String(classCode).trim().toUpperCase()).maybeSingle());
    need(cls, "找不到這個班級代碼");
    const st = await q(db.from("students").select("*").eq("class_id", cls.id).eq("seat", +seat).maybeSingle());
    need(st, "這個座號不在名單上");
    need(!st.locked_until || new Date(st.locked_until) < new Date(), "連續輸錯太多次，請 15 分鐘後再試，或請老師重設");
    let ok;
    if (!st.pin_hash) {
      ok = String(secret).trim() === st.init_code;
      if (ok) {
        need(/^\d{4,6}$/.test(newPin || ""), "第一次登入，請設定 4 到 6 位數字的 PIN", 428);
        await q(db.from("students").update({ pin_hash: await hashPin(newPin), fails: 0, locked_until: null }).eq("id", st.id));
      }
    } else ok = await checkPin(String(secret), st.pin_hash);
    if (!ok) {
      const fails = st.fails + 1;
      await q(db.from("students").update({ fails, locked_until: fails >= 5 ? new Date(Date.now() + 15 * 60000).toISOString() : null }).eq("id", st.id));
      throw new Fail(fails >= 5 ? "連續輸錯 5 次，已鎖定 15 分鐘" : `密碼不正確（還可以再試 ${5 - fails} 次）`, 401);
    }
    await q(db.from("students").update({ fails: 0, locked_until: null }).eq("id", st.id));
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

  async t_classSettings({ classId, settings }) {
    await q(db.from("classes").update({ settings }).eq("id", classId));
    return { ok: true };
  },

  async t_importStudents({ classId, rows }) {
    need(Array.isArray(rows) && rows.length, "名單是空的");
    const existing = await q(db.from("students").select("seat, init_code").eq("class_id", classId));
    const codes = Object.fromEntries(existing.map((x) => [x.seat, x.init_code]));
    const up = rows.filter((r) => +r.seat > 0).map((r) => ({ class_id: classId, seat: +r.seat, nickname: String(r.nickname || "").slice(0, 8), init_code: String(r.init_code || codes[+r.seat] || randDigits(6)) }));
    await q(db.from("students").upsert(up, { onConflict: "class_id,seat" }));
    return T.t_students({ classId });
  },

  async t_students({ classId }) {
    const list = await q(db.from("students").select("id, seat, nickname, init_code, pin_hash, locked_until").eq("class_id", classId).order("seat"));
    return { students: list.map((x) => ({ id: x.id, seat: x.seat, nickname: x.nickname, init_code: x.init_code, has_pin: !!x.pin_hash, locked: !!x.locked_until && new Date(x.locked_until) > new Date() })) };
  },

  async t_resetPin({ studentId }) {
    const init_code = randDigits(6);
    await q(db.from("students").update({ pin_hash: null, fails: 0, locked_until: null, init_code }).eq("id", studentId));
    await q(db.from("tokens").delete().eq("student_id", studentId));
    return { init_code };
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
      return { id: x.id, seat: x.seat, nickname: x.nickname, avatar: x.avatar, joined: !!st, submitted: !!st?.submits.some((y) => y.i === s.round && !y.auto), value: m?.value, cum: m?.cum, mdd: m?.mdd, steady: m?.steady, reason: st?.submits.find((y) => y.i === s.round)?.reason || "", badges: by[x.id]?.badges || [], teacher_badges: by[x.id]?.teacher_badges || [], reflection: by[x.id]?.reflection || "" };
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
    const { states: next, reports } = C.closeRound(p, states, s.settings);
    const nr = s.round + 1;
    const done = nr >= 8;
    const patch = { round: nr, extra_at: null, deadline: !done && s.settings.timer > 0 ? new Date(Date.now() + s.settings.timer * 1000).toISOString() : null };
    let rank = null;
    if (done) {
      rank = C.ranking(p, studs.map((x) => ({ id: x.id, name: x.nickname || `${x.seat} 號`, avatar: x.avatar, state: next[x.id] })));
      Object.assign(patch, { status: "revealed", ranking: { rows: rank.rows }, revealed_at: new Date().toISOString() });
    }
    // 以「回合仍是 round」為條件更新，避免重複收盤
    const upd = await q(db.from("sessions").update(patch).eq("id", s.id).eq("round", s.round).select("id"));
    need(upd.length === 1, "回合已經推進過了");
    const rows = studs.map((x) => ({ session_id: s.id, student_id: x.id, state: next[x.id], report: reports[x.id], badges: rank ? rank.badges[x.id] : by[x.id]?.badges ?? null, updated_at: new Date().toISOString() }));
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
      rows.push({ seat: x.seat, nickname: x.nickname, rank: rk?.rank ?? "", points: rk?.points ?? "", value: Math.round(m.value), cum: m.cum.toFixed(2), mdd: m.mdd.toFixed(2), steady: m.steady.toFixed(2), judge: `${j.right}/${j.total}`, badges: [...(pl.badges || []), ...(pl.teacher_badges || [])].map((b) => E.BADGES[b]?.name || b).join("、"), reasons: st.submits.map((y) => `R${y.i + 1}:${y.auto ? "未提交" : y.reason}`).join("｜"), reflection: pl.reflection || "", deep: pl.deep?.text || "" });
    }
    return { title: p.title, rows };
  },

  async t_semester({ classId }) {
    const sessions = await q(db.from("sessions").select("id, code, ranking, created_at").eq("class_id", classId).eq("status", "revealed").order("created_at"));
    const studs = await q(db.from("students").select("id, seat, nickname").eq("class_id", classId).order("seat"));
    const table = studs.map((x) => {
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
