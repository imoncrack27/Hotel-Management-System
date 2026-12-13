import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { _t as t } from "../routes.js";
import { ownerOnly } from "../auth.js";
import {
  buildReport,
  range,
  reportBook,
  reservationsBook,
  paymentsBook,
} from "../reports.js";

const H = {
  ymdAt: t.ymdAt,
  addDays: t.addDays,
  today: () => "2026-12-13",
  payInfo: t.payInfo,
};
const GH1 = { _id: "r1", number: "GH1", type: "Guest House" },
  GH2 = { _id: "r2", number: "GH2", type: "Guest House" },
  MS1 = { _id: "r3", number: "MS1", type: "Mountain Suite" };
const bk = (o) => ({
  kind: "night",
  status: "checked_out",
  rate: 1000,
  extra: 0,
  guests: 1,
  payments: [],
  createdAt: "2026-12-01T00:00:00Z",
  ...o,
});
const p = (date, amount, method = "cash", more = {}) => ({
  date,
  amount,
  method,
  at: date + "T04:00:00Z",
  staff: "Ana",
  receiptNo: "JMV-000001",
  ...more,
});
// b1: two payments, checked out. b2: walk-in, part-paid, still staying. b3: future reservation.
// c1: cancelled, deposit kept. c2: cancelled, deposit refunded.
const b1 = bk({
  guest: "Maria",
  room: GH1,
  checkIn: "2026-12-09",
  checkOut: "2026-12-11",
  checkedInAt: "2026-12-09T06:00:00Z",
  checkedOutAt: "2026-12-11T03:00:00Z",
  payments: [p("2026-12-09", 1000), p("2026-12-10", 1000, "gcash")],
});
const b2 = bk({
  guest: "Ben",
  room: MS1,
  status: "checked_in",
  rate: 3500,
  checkIn: "2026-12-11",
  checkOut: "2026-12-14",
  walkIn: true,
  createdAt: "2026-12-11T02:00:00Z",
  checkedInAt: "2026-12-11T02:00:00Z",
  payments: [p("2026-12-11", 5000, "card")],
});
const b3 = bk({
  guest: "Cara",
  room: GH2,
  status: "reserved",
  checkIn: "2026-12-20",
  checkOut: "2026-12-21",
  createdAt: "2026-12-12T02:00:00Z",
});
const c1 = bk({
  guest: "Dan",
  room: GH1,
  status: "cancelled",
  retained: true,
  checkIn: "2026-12-15",
  checkOut: "2026-12-16",
  createdAt: "2026-12-10T02:00:00Z",
  payments: [p("2026-12-12", 800)],
});
const c2 = bk({
  guest: "Eve",
  room: GH2,
  status: "cancelled",
  checkIn: "2026-12-18",
  checkOut: "2026-12-19",
  payments: [
    p("2026-12-10", 500),
    p("2026-12-12", -500, "cash", { reference: "Refund" }),
  ],
});
const data = {
  rooms: [GH1, GH2, MS1],
  active: [b1, b2, b3],
  payBks: [b1, b2, c1, c2],
  created: [b2, b3, c1],
  now: "2026-12-13",
};

test("report: revenue comes from real payments, including refunds and multiple payments", () => {
  const r = buildReport(data, "2026-12-10", "2026-12-12", H);
  assert.deepEqual(
    [r.revenue.gross, r.revenue.refunds, r.revenue.net],
    [7300, 500, 6800]
  );
  assert.deepEqual(
    r.revenue.byDay.map((d) => d.amount),
    [1500, 5000, 300]
  );
  assert.deepEqual(
    Object.fromEntries(r.revenue.byType.map((x) => [x.name, x.amount])),
    { "Guest House": 1800, "Mountain Suite": 5000 }
  );
  assert.deepEqual(
    Object.fromEntries(r.revenue.byMethod.map((x) => [x.name, x.amount])),
    { GCash: 1000, Card: 5000, Cash: 800 }
  );
});

test("report: check-ins, check-outs, bookings, walk-ins, occupancy and balances", () => {
  const r = buildReport(data, "2026-12-10", "2026-12-12", H);
  assert.deepEqual(r.counts, {
    checkIns: 1,
    checkOuts: 1,
    reservations: 2,
    walkIns: 1,
    bookings: 3,
    cancelled: 1,
  });
  assert.deepEqual(r.occupancy, { roomNights: 3, available: 9, rate: 33 });
  assert.equal(r.outstanding.total, 5500); // Ben still owes 5,500; Maria is fully paid
  assert.deepEqual(
    r.outstanding.items.map((i) => i.guest),
    ["Ben"]
  );
  const day = buildReport(data, "2026-12-12", "2026-12-12", H); // a single day works as a daily report
  assert.equal(day.revenue.net, 300);
  assert.equal(day.occupancy.roomNights, 1);
});

test("report dates are validated", () => {
  assert.deepEqual(range({ from: "2026-12-01", to: "2026-12-13" }, H), {
    from: "2026-12-01",
    to: "2026-12-13",
  });
  assert.deepEqual(range({}, H), { from: "2026-12-01", to: "2026-12-13" });
  assert.throws(
    () => range({ from: "2026-12-13", to: "2026-12-01" }, H),
    /before/
  );
  assert.throws(
    () => range({ from: "nope", to: "2026-12-01" }, H),
    /valid dates/
  );
  assert.throws(
    () => range({ from: "2025-01-01", to: "2026-12-01" }, H),
    /one year/
  );
});

test("Excel files have real dates, currency formats and nothing sensitive", async () => {
  const rep = buildReport(data, "2026-12-10", "2026-12-12", H);
  const read = async (wb) => {
    const x = new ExcelJS.Workbook();
    await x.xlsx.load(await wb.xlsx.writeBuffer());
    return x;
  };
  const r = await read(reportBook(rep));
  assert.deepEqual(
    r.worksheets.map((w) => w.name),
    [
      "Summary",
      "Revenue by day",
      "By room type",
      "By payment method",
      "Outstanding balances",
    ]
  );
  assert.equal(r.getWorksheet("Summary").getRow(3).getCell(2).value, 6800); // same figure as the screen
  const day = r.getWorksheet("Revenue by day").getRow(2);
  assert.ok(day.getCell(1).value instanceof Date);
  assert.match(day.getCell(2).numFmt, /₱/);
  const res = await read(reservationsBook([b1, b2, c1], H)),
    sheet = res.getWorksheet("Reservations");
  assert.equal(sheet.rowCount, 4);
  assert.equal(sheet.getRow(2).getCell(16).value, "Fully paid");
  assert.equal(sheet.getRow(3).getCell(15).value, 5500); // Ben's balance due
  const pay = await read(
    paymentsBook([b1, b2, c1, c2], "2026-12-10", "2026-12-12", H)
  );
  assert.equal(pay.getWorksheet("Payments").rowCount, 6); // header + 5 payments in range
  assert.equal(
    pay.getWorksheet("Payments").getRow(6).getCell(5).value,
    "Refund"
  );
  const all = JSON.stringify(
    [...r.worksheets, ...res.worksheets, ...pay.worksheets].map((w) =>
      w.getSheetValues()
    )
  );
  assert.ok(!/password|token|secret|phone/i.test(all));
});

test("only the owner can open financial routes", () => {
  const run = (user) => {
    let out;
    ownerOnly(
      { user },
      { status: (c) => ({ json: () => (out = c) }) },
      () => (out = "ok")
    );
    return out;
  };
  assert.equal(run({ role: "owner" }), "ok");
  assert.equal(run({}), "ok"); // a login from before roles existed is the owner
  assert.equal(run({ role: "staff" }), 403);
  assert.equal(run(undefined), "ok");
});

import express from "express";
import jwt from "jsonwebtoken";
import { auth } from "../auth.js";
import api from "../routes.js";

test("financial and admin routes refuse staff accounts and anonymous visitors", async () => {
  process.env.JWT_SECRET = "test-secret";
  const app = express();
  app.use(express.json());
  app.use("/api", auth, api);
  const srv = app.listen(0),
    base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = (path, method, role) =>
    fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(role && {
          Authorization:
            "Bearer " + jwt.sign({ id: "u", name: "X", role }, "test-secret"),
        }),
      },
      body: method === "GET" ? undefined : "{}",
    }).then((r) => r.status);
  for (const [path, method] of [
    ["/reports", "GET"],
    ["/export/report.xlsx", "GET"],
    ["/export/reservations.xlsx", "GET"],
    ["/export/payments.xlsx", "GET"],
    ["/backup", "GET"],
    ["/rooms", "POST"],
  ]) {
    assert.equal(await call(path, method, "staff"), 403, "staff on " + path);
    assert.equal(await call(path, method, null), 401, "anonymous on " + path);
  }
  srv.close();
});
