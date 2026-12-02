// 伺服器端：學生可見資料包不得洩漏未來與真名；收盤與排名正確
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as C from "../../supabase/functions/_shared/core.js";
import * as E from "../js/engine.js";

const dir = new URL("../packs/", import.meta.url);
const idx = fs.existsSync(new URL("index.json", dir)) ? JSON.parse(fs.readFileSync(new URL("index.json", dir))) : [];

test("伺服器端引擎與前端引擎是同一份", () => {
  const a = fs.readFileSync(new URL("../js/engine.js", import.meta.url), "utf8");
  const b = fs.readFileSync(new URL("../../supabase/functions/_shared/engine.js", import.meta.url), "utf8");
  assert.equal(a, b, "請執行 cp game/js/engine.js supabase/functions/_shared/engine.js");
});

test("平移 400 年不改變天數與月日", () => {
  const a = new Date("2008-02-29"), b = new Date("2008-09-15");
  const a2 = new Date(C.shiftDate("2008-02-29")), b2 = new Date(C.shiftDate("2008-09-15"));
  assert.equal(b - a, b2 - a2);
  assert.equal(C.shiftDate("2008-02-29"), "2408-02-29");
  assert.equal(C.maskYears("創 1982 年以來最大、1920–21 年的蕭條、比 2008 還慘、證交所 2007-07-31、1929 夏天、收 1999 點"),
    "創 某 年以來最大、某些 年的蕭條、比 某年 還慘、證交所 7 月 31 日、某年 夏天、收 1999 點");
});

for (const meta of idx) {
  test(`劇本 ${meta.code}：每個回合的可見資料包都不洩漏未來與真名`, () => {
    const p = JSON.parse(fs.readFileSync(new URL(`${meta.code}.json`, dir)));
    const names = p.products.flatMap((x) => [x.secret.real_name, x.secret.ticker]).filter((s) => s && s.length >= 3);
    for (let r = 0; r <= 8; r++) {
      const v = C.visiblePack(p, r, {});
      const json = JSON.stringify(v);
      assert.equal(v.dates.length, p.start + r + 1);
      for (const x of v.products) assert.equal(x.px.length, p.start + r + 1);
      assert.equal(v.rounds.length, r + 1);
      assert.ok(!json.includes('"secret"') && !json.includes('"cite"') && !json.includes("debrief") && !json.includes('"npcs"'));
      assert.ok(v.rounds[r].news.every((x) => x.type === undefined), "本回合新聞類型不可提前公布");
      if (p.fog !== "open") for (const nm of names) assert.ok(!json.includes(`"${nm}"`), `出現真名 ${nm}`);
      if (C.hidesYears(p)) {
        const y0 = +p.dates[p.start].slice(0, 4), y1 = +p.dates[p.start + 8].slice(0, 4);
        const strip = json.replace(/"(date|from)":"\d{4}-[\d-]+"/g, "").replace(/"dates":\[[^\]]*\]/, "").replace(/"year_range":"[^"]*"/, "").replace(/"blind_label":"[^"]*"/, ""); // 兩者都是刻意給的年代線索
        const yrs = [...strip.matchAll(/(?<![\d.,])(1[89]\d\d|20[0-2]\d)(?![\d.,%])/g)]
          .filter((m) => +m[1] >= y0 - 60 && +m[1] <= y1 + 5 && !/^\s*(點|元|美元|日圓|韓元|萬|億|桶|股|人|公克|盎司|名|件|家|檔)/.test(strip.slice(m.index + 4)))
          .map((m) => strip.slice(Math.max(0, m.index - 20), m.index + 10));
        assert.deepEqual(yrs, [], `可見資料包出現年份：${yrs.slice(0, 3).join(" ／ ")}`);
        assert.ok(v.dates.every((d) => +d.slice(0, 4) > 2100), "日期應已平移");
      }
      // 可見資料包仍能讓引擎試算本回合下單
      const st = E.newGame(v);
      const x = v.products.find((q) => (E.price(v, q, 0) || 0) > 0 && q.category !== "trap");
      assert.ok(E.preview(v, st, [{ id: x.id, side: "buy", qty: 1 }]).lines.length === 1);
    }
  });

  test(`劇本 ${meta.code}：收盤與排名`, () => {
    const p = JSON.parse(fs.readFileSync(new URL(`${meta.code}.json`, dir)));
    let states = { a: E.newGame(p), b: E.newGame(p) };
    const x = p.products.find((q) => q.category === "fund");
    states.a = E.submit(p, states.a, [{ id: x.id, side: "buy", qty: 10 }], { reason: "分散配置" });
    for (let r = 0; r < 8; r++) states = C.closeRound(p, states).states;
    assert.ok(states.a.done && states.b.done);
    assert.ok(states.b.submits.every((s) => s.auto));
    const { rows, badges } = C.ranking(p, [{ id: "a", name: "甲", state: states.a }, { id: "b", name: "乙", state: states.b }]);
    assert.equal(rows.length, 2 + p.npcs.length);
    assert.deepEqual(rows.filter((r) => !r.npc).map((r) => r.rank).sort(), [1, 2]);
    assert.ok(Array.isArray(badges.a));
  });

  test(`劇本 ${meta.code}：虛擬學生六種風格都能走完，上榜但不占名次`, () => {
    const p = JSON.parse(fs.readFileSync(new URL(`${meta.code}.json`, dir)));
    const styles = Object.keys(E.BOT_STYLES);
    const bots = Object.fromEntries(styles.map((s) => ["bot-" + s, s]));
    const who = [{ id: "a", name: "甲" }, { id: "b", name: "乙" }, ...styles.map((s) => ({ id: "bot-" + s, name: s, bot: s }))];
    let states = Object.fromEntries(who.map((x) => [x.id, E.newGame(p)]));
    const fund = p.products.find((q) => q.category === "fund");
    states.a = E.submit(p, states.a, [{ id: fund.id, side: "buy", qty: 10 }], { reason: "分散配置" });
    for (let r = 0; r < 8; r++) {
      // 虛擬學生只能看到「到今天為止」的資料：用裁切後的資料包算出來的委託必須和完整資料包一樣
      const v = C.visiblePack(p, r, { showYears: true });
      for (const s of styles) assert.deepEqual(E.botOrders(v, states["bot-" + s], s), E.botOrders(p, states["bot-" + s], s), `${s} 第 ${r} 回合用到了未來資料`);
      const next = C.closeRound(p, states, {}, bots).states;
      const st = C.standings(p, who, states, next);
      assert.deepEqual(Object.keys(st).sort(), ["a", "b"], "虛擬學生沒有自己的名次報告");
      assert.deepEqual([st.a.rank, st.b.rank].sort(), [1, 2]);
      assert.equal(st.a.n, 2);
      assert.ok(st.a.top.some((x) => x.me) && st.a.top.length <= 8);
      states = next;
    }
    for (const s of styles) {
      const b = states["bot-" + s];
      assert.ok(b.done && b.submits.every((x) => !x.auto), `${s} 沒走完`);
      assert.ok(b.cash >= -1e-6, `${s} 現金為負`);
      assert.ok(!b.trades.some((t) => ["trap", "crypto"].includes(t.category)), `${s} 買了陷阱或高波動商品`);
    }
    for (const s of ["dca", "spread", "chase", "dip", "allin"]) assert.ok(states["bot-" + s].trades.length > 0, `${s} 完全沒有交易`);
    const { rows, badges } = C.ranking(p, who.map((x) => ({ ...x, state: states[x.id] })));
    assert.equal(rows.length, who.length + p.npcs.length);
    assert.deepEqual(rows.filter((r) => r.rank != null).map((r) => r.id).sort(), ["a", "b"]);
    assert.ok(rows.filter((r) => r.bot).every((r) => r.rank == null && r.points == null));
    assert.deepEqual(Object.keys(badges).sort(), ["a", "b"]);
  });
}
