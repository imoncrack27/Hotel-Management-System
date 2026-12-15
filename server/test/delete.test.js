import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { Room, Booking, RoomLog, DeletionLog } from "../models.js";
import { auth } from "../auth.js";
import api, { _t as t } from "../routes.js";

process.env.JWT_SECRET = "test-secret";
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
const paid = [
  {
    date: "2026-12-13",
    amount: 500,
    method: "cash",
    receiptNo: "JMV-000007",
    staff: "Ana",
  },
  {
    date: "2026-12-14",
    amount: 700,
    method: "gcash",
    receiptNo: "JMV-000008",
    staff: "Ana",
  },
];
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

test("staff rule: only a new reservation with no payments", () => {
  assert.equal(t.canStaffDelete(booking({})), true);
  assert.equal(t.canStaffDelete(booking({ payments: paid })), false);
  assert.equal(
    t.canStaffDelete(booking({ createdAt: new Date(Date.now() - 2 * 864e5) })),
    false,
  );
  assert.equal(t.canStaffDelete(booking({ status: "checked_in" })), false);
});

test("staff can delete a fresh, unpaid reservation, and the deletion is logged", async () => {
  stub(booking({}));
  const r = await remove("staff");
  assert.equal(r.status, 200);
  assert.equal(seen.deleted, true);
  assert.deepEqual(
    [seen.logs[0].by, seen.logs[0].kind, seen.logs[0].summary],
    ["Ana", "booking", "Maria, room GH1, 2026-12-20 to 2026-12-22"],
  );
  assert.equal(seen.events.length, 1); // the room's history notes it
});

test("staff cannot delete paid, old or checked-in bookings", async () => {
  for (const o of [
    { payments: paid },
    { createdAt: new Date(Date.now() - 3 * 864e5) },
    { status: "checked_in" },
  ]) {
    stub(booking(o));
    const r = await remove("staff");
    assert.equal(r.status, 400);
    assert.match(r.data.error, /Only the owner/);
    assert.equal(seen.deleted, false);
    assert.equal(seen.logs.length, 0);
  }
});

test("the owner must give a reason to delete a booking that has payments, and the log keeps the payment trail", async () => {
  stub(booking({ payments: paid, status: "checked_in" }));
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
});

test("deleting a booking that is already gone gives a clear message", async () => {
  stub(null);
  const r = await remove("owner", { reason: "x" });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /no longer exists/);
});
