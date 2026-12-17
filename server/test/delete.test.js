import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { Room, Booking, RoomLog, DeletionLog } from "../models.js";
import { auth } from "../auth.js";
import api, { _t as t } from "../routes.js";

process.env.JWT_SECRET = "test-secret";
const TODAY = t.today(),
  YESTERDAY = t.addDays(TODAY, -1);
const booking = (o) => ({
  _id: "b1",
  guest: "Maria",
  status: "reserved",
  kind: "night",
  rate: 1000,
  extra: 0,
  checkIn: "2026-12-20",
  checkOut: "2026-12-22",
  createdAt: new Date(),
  payments: [],
  room: { _id: "r1", number: "GH1", type: "Guest House" },
  ...o,
});
const pay = (date, amount, receiptNo) => ({
  date,
  amount,
  method: "cash",
  receiptNo,
  staff: "Ana",
});
let seen;
function stub(bk) {
  seen = { deleted: false, logs: [], events: [] };
  Booking.findById = () => ({
    populate: async () =>
      bk && {
        ...bk,
        deleteOne: async () => {
          seen.deleted = true;
        },
      },
  });
  DeletionLog.create = async (d) => seen.logs.push(d);
  RoomLog.create = async (d) => seen.events.push(d);
  Room.findOneAndUpdate = async () => ({});
  Room.updateOne = async () => ({});
  Room.exists = async () => true;
}
async function remove(role, body) {
  const app = express();
  app.use(express.json());
  app.use("/api", auth, api);
  const srv = app.listen(0),
    name = role === "staff" ? "Ana" : "Boss";
  const res = await fetch(
    `http://127.0.0.1:${srv.address().port}/api/bookings/b1`,
    {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization:
          "Bearer " + jwt.sign({ id: "u", name, role }, "test-secret"),
      },
      body: JSON.stringify(body || {}),
    },
  );
  srv.close();
  return { status: res.status, data: await res.json() };
}

test("staff rule: active bookings whose payments were all taken today", () => {
  assert.equal(t.canStaffDelete(booking({})), true); // reserved, no payments, any age
  assert.equal(
    t.canStaffDelete(booking({ createdAt: new Date(Date.now() - 9 * 864e5) })),
    true,
  );
  assert.equal(
    t.canStaffDelete(booking({ payments: [pay(TODAY, 500, "A")] })),
    true,
  ); // paid today
  assert.equal(
    t.canStaffDelete(
      booking({ status: "checked_in", payments: [pay(TODAY, 500, "A")] }),
    ),
    true,
  ); // a walk-in made by mistake
  assert.equal(
    t.canStaffDelete(booking({ payments: [pay(YESTERDAY, 500, "A")] })),
    false,
  ); // an older payment needs the owner
  assert.equal(
    t.canStaffDelete(
      booking({ payments: [pay(TODAY, 500, "A"), pay(YESTERDAY, 500, "B")] }),
    ),
    false,
  );
  for (const status of ["checked_out", "cancelled", "no_show"])
    assert.equal(t.canStaffDelete(booking({ status })), false);
});

test("staff can delete a mistaken booking with a reason, and the deletion is logged", async () => {
  stub(booking({ payments: [pay(TODAY, 500, "JMV-000001")] }));
  let r = await remove("staff", { reason: "Duplicate" });
  assert.equal(r.status, 200);
  assert.equal(seen.deleted, true);
  assert.equal(r.data.removedPayments, 1);
  assert.deepEqual(
    [seen.logs[0].by, seen.logs[0].reason, seen.logs[0].payments[0].receiptNo],
    ["Ana", "Duplicate", "JMV-000001"],
  );
  assert.equal(seen.events.length, 1);
  stub(booking({}));
  r = await remove("staff"); // no reason given
  assert.equal(r.status, 400);
  assert.match(r.data.error, /reason/);
  assert.equal(seen.deleted, false);
});

test("staff cannot delete older paid records or finished bookings", async () => {
  for (const o of [
    { payments: [pay(YESTERDAY, 500, "A")] },
    { status: "checked_out" },
    { status: "cancelled" },
  ]) {
    stub(booking(o));
    const r = await remove("staff", { reason: "Duplicate" });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /Only the owner/);
    assert.equal(seen.deleted, false);
    assert.equal(seen.logs.length, 0);
  }
});

test("the owner can delete any booking; payments need a reason, and the log keeps the payment trail", async () => {
  stub(
    booking({
      status: "checked_out",
      payments: [
        pay(YESTERDAY, 500, "JMV-000007"),
        pay(TODAY, 700, "JMV-000008"),
      ],
    }),
  );
  let r = await remove("owner");
  assert.equal(r.status, 400);
  assert.match(r.data.error, /reason/);
  assert.equal(seen.deleted, false);
  r = await remove("owner", { reason: "Duplicate entry" });
  assert.equal(r.status, 200);
  assert.equal(r.data.removedPayments, 2);
  assert.equal(seen.deleted, true);
  const log = seen.logs[0];
  assert.deepEqual(
    [log.by, log.reason, log.paid, log.total],
    ["Boss", "Duplicate entry", 1200, 2000],
  );
  assert.deepEqual(
    log.payments.map((p) => p.receiptNo),
    ["JMV-000007", "JMV-000008"],
  );
  stub(booking({}));
  assert.equal((await remove("owner")).status, 200); // an unpaid booking needs no reason from the owner
});

test("deleting a booking that is already gone gives a clear message", async () => {
  stub(null);
  const r = await remove("owner", { reason: "x" });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /no longer exists/);
});
