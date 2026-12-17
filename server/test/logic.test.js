import test from "node:test";
import assert from "node:assert/strict";
import { Room, Counter } from "../models.js";
import routes, { _t as t, classify } from "../routes.js";

const D = (s) => Date.parse(s);
const B = (o) => ({
  kind: "night",
  rate: 1000,
  extra: 0,
  payments: [],
  status: "reserved",
  ...o,
});

test("the lodge date follows Manila time, not UTC", () => {
  assert.equal(t.ymdAt(D("2026-12-12T15:59:00Z")), "2026-12-12");
  assert.equal(t.ymdAt(D("2026-12-12T16:00:00Z")), "2026-12-13"); // midnight in Manila
  assert.equal(t.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(
    t.span(B({ checkIn: "2026-12-13", checkOut: "2026-12-14" }))[0],
    D("2026-12-13T06:00:00Z"),
  ); // 14:00 in Manila
});

test("dashboard lists: today, tomorrow, departures, attention", () => {
  const T = "2026-12-13",
    day = (n) => t.addDays(T, n);
  const L = classify(
    [
      B({ _id: "arrive", checkIn: T, checkOut: day(1) }),
      B({ _id: "tomorrow", checkIn: day(1), checkOut: day(2) }),
      B({
        _id: "cancelled",
        checkIn: T,
        checkOut: day(1),
        status: "cancelled",
      }),
      B({ _id: "noshow", checkIn: T, checkOut: day(1), status: "no_show" }),
      B({ _id: "leave", checkIn: day(-3), checkOut: T, status: "checked_in" }),
      B({
        _id: "overdue",
        checkIn: day(-3),
        checkOut: day(-1),
        status: "checked_in",
      }),
      B({ _id: "late", checkIn: day(-2), checkOut: day(-1) }),
      B({
        _id: "old",
        checkIn: day(-9),
        checkOut: day(-8),
        status: "checked_out",
      }),
      B({ _id: "future", checkIn: day(5), checkOut: day(6) }),
    ],
    T,
  );
  const ids = (k) => L[k].map((x) => x._id);
  assert.deepEqual(ids("arrivals"), ["arrive"]);
  assert.deepEqual(ids("tomorrow"), ["tomorrow"]);
  assert.deepEqual(ids("departures"), ["leave"]);
  assert.deepEqual(ids("late"), ["late"]);
  assert.deepEqual(ids("overdue"), ["overdue"]);
});

test("double-booking rules", () => {
  const a = B({ checkIn: "2026-12-13", checkOut: "2026-12-14" });
  const sameDayNext = B({ checkIn: "2026-12-14", checkOut: "2026-12-15" });
  const overlap = B({ checkIn: "2026-12-13", checkOut: "2026-12-15" });
  const short = B({
    kind: "short",
    checkIn: "2026-12-14",
    startTime: "12:00",
    hours: 3,
  }); // 12:00 to 15:00
  assert.equal(t.clash(t.span(sameDayNext), [a]), false); // one guest leaves, another arrives the same day
  assert.equal(t.clash(t.span(overlap), [a]), true);
  assert.equal(t.clash(t.span(short), [a]), false); // starts when the first guest leaves
  assert.equal(t.clash(t.span(short), [sameDayNext]), true); // runs into the 14:00 arrival
});

test("payment status and totals", () => {
  const p = (...a) => a.map((amount) => ({ amount }));
  const night = (o) =>
    B({
      checkIn: "2026-12-13",
      checkOut: "2026-12-15",
      rate: 1000,
      extra: 300,
      ...o,
    }); // 2 nights x 1300
  assert.deepEqual(t.payInfo(night()), {
    total: 2600,
    paid: 0,
    balance: 2600,
    state: "unpaid",
  });
  assert.equal(t.payInfo(night({ payments: p(1000) })).state, "partial");
  assert.equal(t.payInfo(night({ payments: p(1000, 1600) })).state, "paid");
  assert.equal(t.payInfo(night({ payments: p(3000) })).state, "overpaid");
  assert.equal(
    t.payInfo(night({ payments: p(1000, -1000), status: "cancelled" })).state,
    "refunded",
  );
  assert.equal(
    t.payInfo(night({ payments: p(1000), status: "no_show", retained: true }))
      .state,
    "kept",
  );
  assert.equal(
    t.payInfo(night({ payments: p(1000), status: "cancelled" })).state,
    "overpaid",
  ); // refund still due
  assert.equal(
    t.payInfo(B({ kind: "short", rate: 400, payments: p(400) })).state,
    "paid",
  );
  assert.equal(t.totalOf(B({ kind: "short", rate: 400 })), 400);
});

test("the room lock lets one booking in at a time", async () => {
  let held = null;
  Room.findOneAndUpdate = async (q, u) => {
    if (held && held.until > Date.now()) return null;
    held = { token: u.lockToken, until: u.lockUntil.getTime() };
    return { _id: "r" };
  };
  Room.updateOne = async (q) => {
    if (held && held.token === q.lockToken) held = null;
    return {};
  };
  Room.exists = async () => true;
  let inside = 0,
    most = 0,
    done = 0;
  await Promise.all(
    Array.from({ length: 6 }, () =>
      t.withRoomLock("r", async () => {
        inside++;
        most = Math.max(most, inside);
        await new Promise((r) => setTimeout(r, 15));
        inside--;
        done++;
      }),
    ),
  );
  assert.equal(most, 1);
  assert.equal(done, 6);
  assert.ok(routes);
});

test("receipts show guest-safe details, with totals as of that payment", () => {
  const pays = [
    {
      _id: "p1",
      amount: 1000,
      method: "cash",
      staff: "Ana",
      receiptNo: "JMV-000001",
      date: "2026-12-13",
    },
    {
      _id: "p2",
      amount: 600,
      method: "gcash",
      reference: "GC123",
      staff: "Ben",
      receiptNo: "JMV-000002",
      date: "2026-12-14",
    },
  ];
  const bk = B({
    _id: "secret-id",
    guest: "Maria",
    room: { number: "GH1", type: "Guest House" },
    checkIn: "2026-12-13",
    checkOut: "2026-12-15",
    rate: 1000,
    extra: 300,
    payments: pays,
    status: "checked_in",
  });
  const a = t.receiptData(bk, pays[0]),
    c = t.receiptData(bk, pays[1]);
  assert.deepEqual(
    [a.total, a.paidToDate, a.balance, a.room.number],
    [2600, 1000, 1600, "GH1"],
  );
  assert.deepEqual(
    [c.amount, c.paidToDate, c.balance, c.method, c.reference, c.staff],
    [600, 1600, 1000, "gcash", "GC123", "Ben"],
  );
  assert.equal(a.lodge, "Jade Mountain View");
  assert.ok(!JSON.stringify(a).includes("secret-id"));
});

test("every payment keeps its method, reference, staff member and receipt number", async () => {
  let seq = 0;
  Counter.findOneAndUpdate = async () => ({ seq: ++seq });
  const bk = { payments: [] };
  const p1 = await t.addPayment(
    bk,
    500,
    { method: "gcash", reference: " REF1 " },
    { user: { name: "Ana" } },
  );
  const p2 = await t.addPayment(bk, 200, {}, { user: { name: "Ben" } });
  assert.deepEqual(
    [p1.method, p1.reference, p1.staff, p1.receiptNo],
    ["gcash", "REF1", "Ana", "JMV-000001"],
  );
  assert.deepEqual(
    [p2.method, p2.staff, p2.receiptNo],
    ["cash", "Ben", "JMV-000002"],
  );
  assert.equal(bk.payments.length, 2);
  await assert.rejects(
    t.addPayment(bk, 100, { method: "bitcoin" }, {}),
    /payment method/,
  );
});

test("capacity and extra-guest charges (Mountain Suite: good for 4, extra guest 500)", () => {
  const ms = { includedGuests: 4, extraPerson: 500, maxGuests: 6 },
    gh = { includedGuests: 2, extraPerson: 300 };
  assert.equal(t.extraFor(ms, { guests: 4 }), 0);
  assert.equal(t.extraFor(ms, { guests: 5 }), 500);
  assert.equal(t.extraFor(ms, { guests: 6 }), 1000);
  assert.equal(t.extraFor(ms, { guests: 6, kind: "short" }), 0);
  assert.equal(t.extraFor(gh, { guests: 3 }), 300);
  const stay = {
    kind: "night",
    rate: 3500,
    extra: t.extraFor(ms, { guests: 5 }),
    checkIn: "2026-12-13",
    checkOut: "2026-12-15",
    payments: [],
  };
  assert.equal(t.totalOf(stay), 8000); // 2 nights x (3,500 + 500)
  assert.match(t.guestCheck(ms, 7), /up to 6/);
  assert.equal(t.guestCheck(ms, 6), "");
  assert.equal(t.guestCheck({ includedGuests: 4 }, 12), ""); // no maximum set means no limit
  assert.match(t.guestCheck(ms, 0), /at least 1/);
});
