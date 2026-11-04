// node --test game/test/
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../js/engine.js";

const pack = () => ({
  code: "test",
  currency: { code: "TWD", name: "新台幣", unit: "元" },
  capital: 100000,
  fees: {
    stock: { rate: 0.001425, min: 20, tax: 0.003 },
    fund: { buy: 0.01, sell: 0 },
    trap: {},
  },
  dates: ["2007-06-30", "2007-07-31", "2007-08-31", "2007-09-30", "2007-10-31", "2007-11-30", "2007-12-31", "2008-01-31", "2008-02-29", "2008-03-31"],
  start: 1,
  fx: { USD: [30, 30, 30, 32, 32, 32, 32, 32, 32, 32] },
  cash_rate: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  rounds: Array.from({ length: 9 }, (_, i) => ({ round: i, news: [{ type: i === 2 ? "scam" : "signal" }, { type: "noise" }] })),
  hints: { crash_round: 2, bottom_round: 2 },
  products: [
    { id: "a", alias: "甲", kind: "stock", category: "stock", sector: "電子", currency: "TWD", unit: 1000, px: [9, 10, 12, 6, 6, 6, 6, 6, 6, 6], div: [0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0] },
    { id: "b", alias: "乙", kind: "fund", category: "fund", sector: "美國大盤", currency: "USD", unit: 1, px: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10], div: Array(10).fill(0) },
    { id: "t", alias: "連動債", kind: "trap", category: "trap", sector: "結構商品", currency: "TWD", unit: 1, px: [100, 100, 100, 5, 5, 5, 5, 5, 5, 5], div: Array(10).fill(0) },
  ],
});

test("台股買進：手續費 0.1425%、最低 20 元", () => {
  const p = pack();
  const st = E.submit(p, E.newGame(p), [{ id: "a", side: "buy", qty: 2000 }], { reason: "測試" });
  assert.equal(st.cash, 100000 - 20000 - 28.5);
  const small = E.feeFor(p, p.products[0], "buy", 1000, 0);
  assert.equal(small.fee, 20);
});

test("賣出扣證交稅，推進後損益與回撤", () => {
  const p = pack();
  let st = E.submit(p, E.newGame(p), [{ id: "a", side: "buy", qty: 2000 }], { reason: "買" });
  let r = E.advance(p, st);
  st = r.state;
  assert.equal(st.values[1], 79971.5 + 24000);
  assert.ok(Math.abs(r.report.pnl - (103971.5 - 99971.5)) < 1e-6);
  st = E.submit(p, st, [{ id: "a", side: "sell", qty: 2000 }], { reason: "賣" });
  assert.equal(st.cash, 79971.5 + 24000 - 34.2 - 72);
  st = E.advance(p, st).state;
  const m = E.metrics(p, st);
  assert.ok(Math.abs(m.value - 103865.3) < 1e-6);
  assert.ok(Math.abs(m.mdd - ((103971.5 - 103865.3) / 103971.5) * 100) < 1e-9);
  assert.ok(Math.abs(m.steady - (m.cum - 0.5 * m.mdd)) < 1e-12);
});

test("外幣基金以匯率換算、申購費 1%，匯率變動反映在估值", () => {
  const p = pack();
  let st = E.submit(p, E.newGame(p), [{ id: "b", side: "buy", qty: 100 }], { reason: "買美國" });
  assert.equal(st.cash, 100000 - 30000 - 300);
  st = E.advance(p, st).state; // 匯率 30
  st = E.submit(p, st, [], { reason: "觀望一下" });
  st = E.advance(p, st).state; // 匯率 32
  assert.equal(E.totalValue(p, st), 69700 + 100 * 10 * 32);
});

test("配息入現金", () => {
  const p = pack();
  let st = E.submit(p, E.newGame(p), [{ id: "a", side: "buy", qty: 1000 }], { reason: "存股" });
  st = E.advance(p, st).state;
  st = E.submit(p, st, [], { reason: "續抱不動" });
  const before = st.cash;
  st = E.advance(p, st).state; // dates[3] 配 0.5
  assert.equal(st.cash, before + 500);
});

test("現金不足拒絕；同回合不能送兩次", () => {
  const p = pack();
  assert.throws(() => E.submit(p, E.newGame(p), [{ id: "a", side: "buy", qty: 20000 }]), /現金不足/);
  const st = E.submit(p, E.newGame(p), [], { reason: "先觀望" });
  assert.throws(() => E.submit(p, st, []), /已送出/);
});

test("陷阱商品要先回答問題", () => {
  const p = pack();
  const g = E.newGame(p);
  assert.throws(() => E.submit(p, g, [{ id: "t", side: "buy", qty: 100 }]), /說明/);
  g.trapAnswers.t = "銀行說保本保息，每年配息很穩定";
  const st = E.submit(p, g, [{ id: "t", side: "buy", qty: 100 }], { reason: "理專推薦" });
  assert.equal(st.hold.t, 100);
});

test("股票取整數股、基金可小數", () => {
  const p = pack();
  const pv = E.preview(p, E.newGame(p), [{ id: "a", side: "buy", qty: 10.7 }, { id: "b", side: "buy", qty: 1.23456 }]);
  assert.equal(pv.lines.find((l) => l.id === "a").qty, 10);
  assert.equal(pv.lines.find((l) => l.id === "b").qty, 1.2345);
});

test("NPC 定期定額與全押跑完 8 回合", () => {
  const p = pack();
  const dca = E.simulateNPC(p, { type: "dca", rule: { product: "b", amount_per_round: 10000 } });
  assert.equal(dca.state.done, true);
  assert.equal(dca.state.values.length, 9);
  const all = E.simulateNPC(p, { type: "allin", rule: { product: "a" } });
  assert.equal(all.state.hold.a, 9985);
  const cash = E.simulateNPC(p, { type: "cash", rule: {} });
  assert.equal(cash.value, 100000);
});

test("徽章：冷靜、成本、抗拒阿飆", () => {
  const p = pack();
  let st = E.newGame(p);
  for (let k = 0; k < 8; k++) {
    st.judgments[`${k}-0`] = k === 2 ? "noise" : "signal";
    st = E.submit(p, st, k === 0 ? [{ id: "a", side: "buy", qty: 1000 }] : [], { reason: "持有不動" });
    st = E.advance(p, st).state;
  }
  const b = E.badges(p, st, []);
  assert.ok(b.includes("calm"));
  assert.ok(b.includes("thrift"));
  assert.ok(b.includes("noscam"));
  assert.ok(!b.includes("look"));
});

test("1929 每股級距佣金與轉讓稅", () => {
  const p = pack();
  p.fees.stock = { min: 1, schedule_per_share: [[0.5, 1, 0.03], [1, 10, 0.075], [10, 25, 0.125], [25, 50, 0.15], [50, 75, 0.175], [75, 100, 0.2], [100, 200, 0.25], [200, 250, 0.3]], transfer_tax_per_share: 0.04 };
  const x = p.products[0];
  assert.deepEqual(E.feeFor(p, x, "buy", 100 * 150, 0, 100), { fee: 25, tax: 0 });
  assert.deepEqual(E.feeFor(p, x, "sell", 100 * 320, 0, 100), { fee: 40, tax: 4 }); // 0.30 + 0.05×2
  assert.deepEqual(E.feeFor(p, x, "buy", 2 * 12, 0, 2), { fee: 1, tax: 0 }); // 最低 1 元
});
