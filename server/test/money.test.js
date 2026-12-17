import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { Room, Booking, Counter } from "../models.js";
import { auth } from "../auth.js";
import { buildReport, collected } from "../reports.js";
import api, { _t as t } from "../routes.js";

process.env.JWT_SECRET = "test-secret";
const T = t.today(),
  LAST_WEEK = t.addDays(T, -7),
  YESTERDAY = t.addDays(T, -1);
const pay = (date, amount, method = "cash") => ({ date, amount, method });
const bk = (o, room = { type: "Guest House" }) => ({
  status: "reserved",
  kind: "night",
  rate: 1000,
  extra: 0,
  room,
  payments: [],
  ...o,
});
// b1: advance paid last week, balance collected today by GCash. b2: advance taken today for a future stay.
// b3: part-payments today. b4: cancelled, deposit kept, part refunded today. b5: owes 5,000, nothing paid.
const b1 = bk({
  status: "checked_out",
  payments: [pay(LAST_WEEK, 1000), pay(T, 500, "gcash")],
});
const b2 = bk({ payments: [pay(T, 800)] }, { type: "Mountain Suite" });
const b3 = bk({
  status: "checked_in",
  payments: [pay(T, 300), pay(T, 200, "card")],
});
const b4 = bk({
  status: "cancelled",
  retained: true,
  payments: [pay(YESTERDAY, 400), pay(T, -150)],
});
const b5 = bk({ rate: 5000, checkIn: T, checkOut: t.addDays(T, 1) });
const all = [b1, b2, b3, b4, b5];

test("money collected counts only payments taken today", () => {
  const m = collected(all, T, T);
  assert.deepEqual([m.gross, m.refunds, m.net], [1800, 150, 1650]); // 500 + 800 + 300 + 200 received, 150 refunded
  assert.deepEqual(
    Object.fromEntries(m.byMethod.map((x) => [x.name, x.amount])),
    { Cash: 950, GCash: 500, Card: 200 },
  );
  assert.equal(collected([b5], T, T).net, 0); // an unpaid balance is never money collected
  assert.equal(collected([b1], T, T).net, 500); // last week's advance is not today's money
  assert.equal(collected([b1], LAST_WEEK, LAST_WEEK).net, 1000); // ...it belongs to the day it was taken
});

test("a refund larger than the day's payments gives a negative total, not a wrong one", () => {
  assert.equal(collected([bk({ payments: [pay(T, -300)] })], T, T).net, -300);
});

test("amounts are added exactly, and payments with no method count as cash", () => {
  const m = collected(
    [
      bk({
        payments: [
          { date: T, amount: 0.1 },
          { date: T, amount: 0.2 },
        ],
      }),
    ],
    T,
    T,
  );
  assert.equal(m.net, 0.3);
  assert.equal(m.byMethod[0].name, "Cash");
});

test("the Reports page shows the same figure as the dashboard for the same day", () => {
  const rep = buildReport(
    { rooms: [], active: [], payBks: all, created: [], now: T },
    T,
    T,
    { ymdAt: t.ymdAt, addDays: t.addDays, today: () => T, payInfo: t.payInfo },
  );
  assert.deepEqual(
    [rep.revenue.net, rep.revenue.gross, rep.revenue.refunds],
    [1650, 1800, 150],
  );
  assert.deepEqual(rep.revenue.byDay, [{ date: T, amount: 1650 }]);
});

test("a payment taken just after midnight in Manila belongs to the new day", async () => {
  const realNow = Date.now;
  let seq = 0;
  Counter.findOneAndUpdate = async () => ({ seq: ++seq });
  try {
    Date.now = () => Date.parse("2026-12-12T16:30:00Z"); // 00:30 on 13 December in Manila
    const b = { payments: [] },
      p = await t.addPayment(b, 500, {}, { user: { name: "Ana" } });
    assert.equal(p.date, "2026-12-13");
    Date.now = () => Date.parse("2026-12-12T15:30:00Z"); // 23:30 on 12 December in Manila
    assert.equal((await t.addPayment(b, 100, {}, {})).date, "2026-12-12");
  } finally {
    Date.now = realNow;
  }
});

test("the dashboard endpoint returns the collected amount and its breakdown", async () => {
  const chain = (rows) => {
    const q = {
      select: () => q,
      populate: () => q,
      sort: () => q,
      collation: () => q,
      lean: async () => rows,
    };
    return q;
  };
  Room.find = () =>
    chain([
      { _id: "r1", flag: "" },
      { _id: "r2", flag: "" },
    ]);
  Booking.find = (f) => chain(f["payments.date"] ? [b1, b2, b3, b4] : []); // what the database returns for "payments dated today"
  const app = express();
  app.use(express.json());
  app.use("/api", auth, api);
  const srv = app.listen(0);
  const res = await fetch(
    `http://127.0.0.1:${srv.address().port}/api/dashboard`,
    {
      headers: {
        Authorization:
          "Bearer " +
          jwt.sign({ id: "u", name: "X", role: "staff" }, "test-secret"),
      },
    },
  );
  const d = await res.json();
  srv.close();
  assert.equal(res.status, 200);
  assert.deepEqual(
    [d.revenue, d.revenueDetail.gross, d.revenueDetail.refunds],
    [1650, 1800, 150],
  );
  assert.deepEqual(
    d.revenueDetail.byMethod.map((x) => x.name),
    ["Cash", "GCash", "Card"],
  );
  assert.equal(d.date, T);
});
