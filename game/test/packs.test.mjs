// 用真實資料包跑隨機玩家，確認 9 個劇本都能完整走完、不會出現負現金或 NaN
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as E from "../js/engine.js";

const dir = new URL("../packs/", import.meta.url);
const idx = fs.existsSync(new URL("index.json", dir)) ? JSON.parse(fs.readFileSync(new URL("index.json", dir))) : [];
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

for (const meta of idx) {
  test(`劇本 ${meta.code} 隨機玩家 30 次`, () => {
    const p = JSON.parse(fs.readFileSync(new URL(`${meta.code}.json`, dir)));
    for (const pr of p.products) if (pr.category === "trap") void 0;
    for (let run = 0; run < 30; run++) {
      let st = E.newGame(p);
      for (const pr of p.products) if (pr.category === "trap") st.trapAnswers[pr.id] = "銀行說保本又穩定配息";
      for (let k = 0; k < 8; k++) {
        const orders = [];
        for (const [id, q] of Object.entries(st.hold)) if (rnd() < 0.3) orders.push({ id, side: "sell", qty: E.fractional(E.product(p, id)) ? q * rnd() : Math.floor(q * rnd()) });
        const live = p.products.filter((x) => (E.price(p, x, st.i) || 0) > 0 && x.category !== "crypto");
        for (let n = 0; n < 3; n++) {
          const x = live[Math.floor(rnd() * live.length)];
          const budget = st.cash * 0.25 * rnd();
          const qty = budget / E.price(p, x, st.i);
          if (qty >= 1 || E.fractional(x)) orders.push({ id: x.id, side: "buy", qty: E.fractional(x) ? qty * 0.97 : Math.floor(qty * 0.97) });
        }
        const pv = E.preview(p, st, orders, { trapAnswers: st.trapAnswers });
        st = E.submit(p, st, pv.ok ? orders : [], { reason: "隨機" });
        st = E.advance(p, st).state;
        assert.ok(st.cash >= -1e-6, "現金為負");
        assert.ok(isFinite(E.totalValue(p, st)), "總資產非數字");
      }
      const m = E.metrics(p, st);
      assert.ok(isFinite(m.steady));
    }
    for (const n of p.npcs) {
      const r = E.simulateNPC(p, n);
      assert.ok(isFinite(r.value) && r.state.done);
    }
  });
}
