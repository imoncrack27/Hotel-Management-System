import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { Room, Booking, RoomLog, Counter } from "../models.js";
import { auth } from "../auth.js";
import { buildReport } from "../reports.js";
import api, { _t as t } from "../routes.js";

process.env.JWT_SECRET = "test-secret";
const T = t.today(),
  day = (n) => t.addDays(T, n);
const H = {
  ymdAt: t.ymdAt,
  addDays: t.addDays,
  today: () => T,
  payInfo: t.payInfo,
};
// The reported case: 3 nights at 999 = 2,997, with a 500 advance. Booked from 2 days ago to tomorrow, so checking out today is one night early.
const stay = (o) => ({
  _id: "b1",
  guest: "Maria",
  status: "checked_in",
  kind: "night",
  rate: 999,
  extra: 0,
  guests: 2,
  room: "r1",
  checkIn: day(-2),
  checkOut: day(1),
  payments: [
    {
      _id: "p1",
      date: T,
      amount: 500,
      method: "cash",
      receiptNo: "JMV-000001",
      staff: "Ana",
    },
  ],
  save: async () => {},
  ...o,
});

test("the booked balance is the same everywhere: 2,997 less a 500 advance is 2,497", () => {
  const b = stay({});
  const co = t.checkoutBill(b, T);
  assert.deepEqual(
    [co.total, co.paid, co.balance, co.nights],
    [2997, 500, 2497, 3],
  ); // check-out screen
  assert.equal(t.payInfo(b).balance, 2497); // booking list, edit and take payment
  assert.equal(
    t.receiptData(
      { ...b, room: { number: "GH1", type: "Guest House" } },
      b.payments[0],
    ).balance,
    2497,
  ); // receipt
  const rep = buildReport(
    {
      rooms: [{}],
      active: [{ ...b, room: { number: "GH1" } }],
      payBks: [],
      created: [],
      now: T,
    },
    day(-2),
    T,
    H,
  );
  assert.equal(rep.outstanding.items[0].balance, 2497); // reports
});

test("leaving early is an explicit choice that is only offered when it applies", () => {
  const co = t.checkoutBill(stay({}), T);
  assert.deepEqual(
    [co.early.nights, co.early.total, co.early.balance, co.early.checkOut],
    [2, 1998, 1498, T],
  ); // the 1,498 that was showing before
  assert.equal(t.checkoutBill(stay({ checkOut: T }), T).early, null); // leaving on the booked day
  assert.equal(t.checkoutBill(stay({ checkOut: day(-1) }), T).early, null); // overstay: nothing to shorten
  assert.equal(
    t.checkoutBill(
      stay({ kind: "short", rate: 400, hours: 3, checkIn: T, checkOut: T }),
      T,
    ).early,
    null,
  );
  assert.equal(
    t.checkoutBill(stay({ checkIn: T, checkOut: day(3) }), T).early.nights,
    1,
  ); // same-day check-out is at least one night
});

test("extra-guest charges are included in both options", () => {
  const co = t.checkoutBill(stay({ extra: 300 }), T); // 3 nights x 1,299
  assert.deepEqual(
    [co.total, co.balance, co.early.total, co.early.balance],
    [3897, 3397, 2598, 2098],
  );
});

// ---- the real routes, with the database stubbed
let doc, flagged;
Booking.findById = async () => doc;
Counter.findOneAndUpdate = async () => ({ seq: 9 });
RoomLog.create = async () => ({});
Room.updateOne = async () => ({});
Room.findByIdAndUpdate = async (id, u) => {
  flagged = u;
  return {};
};
async function call(method, path, body) {
  const app = express();
  app.use(express.json());
  app.use("/api", auth, api);
  const srv = app.listen(0);
  const res = await fetch(
    `http://127.0.0.1:${srv.address().port}/api/bookings/b1/${path}`,
    {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization:
          "Bearer " +
          jwt.sign({ id: "u", name: "Ana", role: "staff" }, "test-secret"),
      },
      body: body && JSON.stringify(body),
    },
  );
  srv.close();
  return { status: res.status, data: await res.json() };
}

test("the bill endpoint shows the booked balance first, and the early option separately", async () => {
  doc = stay({});
  const r = await call("GET", "bill");
  assert.deepEqual(
    [r.data.total, r.data.balance, r.data.early.balance],
    [2997, 2497, 1498],
  );
});

test("checking out by default charges the full booked stay and keeps the booked dates", async () => {
  doc = stay({});
  flagged = null;
  const tooMuch = await call("POST", "check-out", { collect: 2498 });
  assert.equal(tooMuch.status, 400);
  assert.match(tooMuch.data.error, /balance of 2497/);
  const r = await call("POST", "check-out", {
    collect: 2497,
    method: "gcash",
    reference: "GC1",
  });
  assert.equal(r.status, 200);
  assert.deepEqual(
    [r.data.total, r.data.paid, r.data.balance],
    [2997, 2997, 0],
  );
  assert.equal(doc.checkOut, day(1)); // dates untouched, the room is not freed early
  assert.equal(doc.status, "checked_out");
  assert.equal(flagged.flag, "cleaning");
  assert.deepEqual(
    [
      doc.payments.length,
      doc.payments[1].amount,
      doc.payments[1].method,
      doc.payments[1].staff,
    ],
    [2, 2497, "gcash", "Ana"],
  );
});

test("charging only the nights used shortens the stay and the balance", async () => {
  doc = stay({});
  const tooMuch = await call("POST", "check-out", {
    collect: 2497,
    earlyCheckout: true,
  });
  assert.equal(tooMuch.status, 400);
  assert.match(tooMuch.data.error, /balance of 1498/);
  const r = await call("POST", "check-out", {
    collect: 1498,
    earlyCheckout: true,
  });
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.total, r.data.balance], [1998, 0]);
  assert.equal(doc.checkOut, T);
});

test("leaving a balance unpaid is allowed, and still shows as owing afterwards", async () => {
  doc = stay({});
  const r = await call("POST", "check-out", { collect: 0 });
  assert.equal(r.status, 200);
  assert.equal(r.data.balance, 2497);
  assert.deepEqual(
    [t.payInfo(doc).state, t.payInfo(doc).balance],
    ["partial", 2497],
  );
});
