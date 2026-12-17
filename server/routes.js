import { Router } from "express";
import { randomUUID } from "crypto";
import { Room, Booking, Counter, RoomLog, DeletionLog } from "./models.js";
import { h, ownerOnly } from "./auth.js";
import { mountReports, collected } from "./reports.js";

const r = Router();
const LIVE = ["reserved", "checked_in"];
// The lodge runs on Philippine time (UTC+8, no daylight saving), whatever time zone the server is in.
const ymdAt = (ms) => new Date(ms + 8 * 36e5).toISOString().slice(0, 10); // instant -> lodge date (YYYY-MM-DD)
const today = () => ymdAt(Date.now());
const addDays = (s, n) =>
  new Date(Date.parse(s + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const addDay = (s) => addDays(s, 1);
const okDates = (a, b) =>
  /^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(b) && b > a;
const pick = (o, keys) =>
  Object.fromEntries(
    keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]),
  );
const rx = (s) =>
  new RegExp(String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

// Night stays run from CHECKIN_TIME (arrival day) to CHECKOUT_TIME (departure day). Short stays run from their start time for 3, 6 or 12 hours.
const IN_T = process.env.CHECKIN_TIME || "14:00",
  OUT_T = process.env.CHECKOUT_TIME || "12:00";
const at = (d, t) => new Date(`${d}T${t}:00+08:00`).getTime();
const span = (b) =>
  b.kind === "short"
    ? [at(b.checkIn, b.startTime), at(b.checkIn, b.startTime) + b.hours * 36e5]
    : [at(b.checkIn, IN_T), at(b.checkOut, OUT_T)];
const okTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || "");
const shortOk = (b) =>
  /^\d{4}-\d{2}-\d{2}$/.test(b.checkIn) &&
  okTime(b.startTime) &&
  [3, 6, 12].includes(+b.hours);
const finish = (b) => {
  if (b.kind === "short") b.checkOut = ymdAt(span(b)[1]);
  return b;
}; // a short stay can end after midnight
const upcoming = (b) =>
  b.kind === "short" ? span(b)[1] > Date.now() : b.checkOut > today();
const extraFor = (room, b) =>
  b.kind === "short"
    ? 0
    : Math.max(0, (+b.guests || 1) - (room.includedGuests ?? 2)) *
      (room.extraPerson || 0);
// Returns a message if the guest count is not allowed for this room, or '' if it is fine.
const guestCheck = (room, guests) => {
  const g = Number(guests ?? 1);
  if (!Number.isInteger(g) || g < 1)
    return "Enter the number of guests (at least 1).";
  return room.maxGuests > 0 && g > room.maxGuests
    ? `This room fits up to ${room.maxGuests} guests.`
    : "";
};

// A room is free if no live booking overlaps the stay (compared by exact time).
const clash = (s, bks) =>
  bks.some((x) => {
    const [a, b] = span(x);
    return a < s[1] && s[0] < b;
  });
const free = async (room, b, skip) =>
  !clash(
    span(b),
    await Booking.find({
      room,
      status: { $in: LIVE },
      ...(skip && { _id: { $ne: skip } }),
    }).lean(),
  );
// One booking at a time per room: take a short lease on the room, re-check availability, save, release.
// This works on any MongoDB setup (no transactions needed) and across several server instances.
const withRoomLock = async (roomId, fn) => {
  const token = randomUUID();
  for (let i = 0; i < 25; i++) {
    const got = await Room.findOneAndUpdate(
      {
        _id: roomId,
        $or: [{ lockUntil: null }, { lockUntil: { $lt: new Date() } }],
      },
      { lockToken: token, lockUntil: new Date(Date.now() + 10000) },
    );
    if (got) {
      try {
        return await fn();
      } finally {
        await Room.updateOne(
          { _id: roomId, lockToken: token },
          { lockToken: null, lockUntil: null },
        );
      }
    }
    if (!(await Room.exists({ _id: roomId })))
      throw new Error("Room not found.");
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(
    "Someone else is booking this room right now. Please try again.",
  );
};
const blocked = async (room) =>
  room.flag === "cleaning"
    ? "This room still needs cleaning. Mark it clean first."
    : room.flag
      ? "This room is under maintenance."
      : (await Booking.exists({ room: room._id, status: "checked_in" }))
        ? "A guest is still checked in."
        : "";

// Billing: nights x rate, minus payments. Early check-out shortens the stay.
// If a night stay ends before its booked check-out date: the date it would end on (today, but at least one night). Otherwise null.
const earlyOut = (b, T = today()) =>
  b.kind !== "short" && b.checkOut > T
    ? T > b.checkIn
      ? T
      : addDay(b.checkIn)
    : null;
const nightsOf = (b, out = b.checkOut) =>
  b.kind === "short"
    ? 0
    : Math.round((Date.parse(out) - Date.parse(b.checkIn)) / 864e5);
const totalOf = (b, out = b.checkOut) =>
  b.kind === "short" ? b.rate : nightsOf(b, out) * (b.rate + (b.extra || 0));
const bill = (b, out = b.checkOut) => {
  const total = totalOf(b, out),
    paid = (b.payments || []).reduce((s, p) => s + p.amount, 0);
  return {
    nights: nightsOf(b, out),
    hours: b.kind === "short" ? b.hours : 0,
    total,
    paid,
    balance: total - paid,
  };
};

// ---- Payments: every payment is its own record (amount, time, method, reference, staff, receipt number). Nothing is overwritten.
const METHODS = ["cash", "gcash", "card", "bank", "other"];
const staffName = (req) => req?.user?.name || "Staff";
const nextReceipt = async () =>
  "JMV-" +
  String(
    (
      await Counter.findOneAndUpdate(
        { _id: "receipt" },
        { $inc: { seq: 1 } },
        { upsert: true, new: true },
      )
    ).seq,
  ).padStart(6, "0");
const addPayment = async (bk, amount, body, req) => {
  const method = body.method || "cash";
  if (!METHODS.includes(method)) throw new Error("Choose a payment method.");
  bk.payments.push({
    date: today(),
    at: new Date(),
    amount,
    method,
    reference: String(body.reference || "")
      .trim()
      .slice(0, 80),
    staff: staffName(req),
    receiptNo: await nextReceipt(),
  });
  return bk.payments[bk.payments.length - 1];
};
// Housekeeping history for a room, plus who last changed it.
const roomEvent = async (roomId, to, action, req) => {
  await RoomLog.create({ room: roomId, to, action, by: staffName(req) });
  await Room.updateOne(
    { _id: roomId },
    { statusBy: staffName(req), statusAt: new Date() },
  );
};

// What check-out costs. The main figures are for the stay as booked, the same total shown everywhere else in the app.
// "early" is only offered when the guest leaves before the booked check-out date, and staff must choose it.
const checkoutBill = (b, T = today()) => {
  const out = earlyOut(b, T);
  return {
    checkOut: b.checkOut,
    ...bill(b),
    early: out ? { checkOut: out, ...bill(b, out) } : null,
  };
};

// The one place that decides what a booking costs and whether it is paid.
// Cancelled and no-show bookings cost nothing, so any money still held is a refund due, or a deposit the lodge kept.
const payInfo = (b) => {
  const closed = b.status === "cancelled" || b.status === "no_show",
    pays = b.payments || [];
  const paid = pays.reduce((s, p) => s + p.amount, 0),
    refunded = -pays
      .filter((p) => p.amount < 0)
      .reduce((s, p) => s + p.amount, 0);
  const total = closed ? 0 : totalOf(b),
    balance = total - paid;
  const state = closed
    ? paid > 0
      ? b.retained
        ? "kept"
        : "overpaid"
      : refunded > 0
        ? "refunded"
        : "none"
    : balance < 0
      ? "overpaid"
      : balance === 0
        ? "paid"
        : paid <= 0
          ? "unpaid"
          : "partial";
  return { total, paid, balance, state };
};
const withPay = (b) => ({ ...b, pay: payInfo(b) }),
  wp = (b) => (b ? withPay(b) : null);

// What a guest receipt shows for one payment: guest-facing details only, nothing internal.
const receiptData = (bk, p) => {
  const i = bk.payments.findIndex((x) => String(x._id) === String(p._id));
  const paidTo = bk.payments.slice(0, i + 1).reduce((s, x) => s + x.amount, 0),
    { total } = payInfo(bk);
  return {
    lodge: "Jade Mountain View",
    receiptNo: p.receiptNo,
    issuedAt: p.at || null,
    date: p.date,
    guest: bk.guest,
    room: bk.room?.number
      ? { number: bk.room.number, type: bk.room.type }
      : null,
    kind: bk.kind,
    checkIn: bk.checkIn,
    checkOut: bk.checkOut,
    startTime: bk.startTime || null,
    hours: bk.hours || null,
    nights: nightsOf(bk),
    cancelled: bk.status === "cancelled" || bk.status === "no_show",
    total,
    amount: p.amount,
    paidToDate: paidTo,
    balance: total - paidTo,
    method: p.method || "cash",
    reference: p.reference || "",
    staff: p.staff || "",
  };
};

// Which bookings belong in each dashboard list, for lodge date T. Only reserved and checked-in bookings can appear.
export const classify = (bks, T) => {
  const res = bks.filter((b) => b.status === "reserved"),
    inn = bks.filter((b) => b.status === "checked_in");
  return {
    arrivals: res.filter((b) => b.checkIn === T),
    tomorrow: res.filter((b) => b.checkIn === addDays(T, 1)),
    departures: inn.filter((b) => b.checkOut === T),
    late: res.filter((b) => b.checkIn < T), // were due earlier and never arrived
    overdue: inn.filter((b) => b.checkOut < T), // should already have left
  };
};

const snapshot = () =>
  Promise.all([
    Room.find()
      .select("-lockToken -lockUntil")
      .sort({ floor: 1, number: 1 })
      .collation({ locale: "en", numericOrdering: true })
      .lean(),
    Booking.find({ status: { $in: LIVE } })
      .sort({ checkIn: 1 })
      .lean(),
  ]);
function state(room, bks) {
  if (room.flag === "maintenance") return "maintenance";
  const T = today(),
    mine = bks.filter((b) => String(b.room) === String(room._id));
  if (mine.some((b) => b.status === "checked_in")) return "occupied";
  if (room.flag === "cleaning") return "cleaning";
  if (
    mine.some((b) => b.status === "reserved" && b.checkIn <= T && upcoming(b))
  )
    return "reserved";
  return "available";
}

// ---------- Rooms ----------
r.get(
  "/rooms",
  h(async (_, res) => {
    const [rooms, bks] = await snapshot(),
      T = today();
    const done = await Booking.find({ status: "checked_out" })
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean();
    res.json(
      rooms.map((x) => {
        const mine = bks.filter((b) => String(b.room) === String(x._id));
        return {
          ...x,
          status: state(x, bks),
          current: wp(mine.find((b) => b.status === "checked_in")),
          next: wp(mine.find((b) => b.status === "reserved" && upcoming(b))),
          last: wp(done.find((b) => String(b.room) === String(x._id))),
        };
      }),
    );
  }),
);

r.get(
  "/rooms/available",
  h(async (req, res) => {
    const q = {
      ...req.query,
      kind: req.query.kind === "short" ? "short" : "night",
    };
    if (q.kind === "short" ? !shortOk(q) : !okDates(q.checkIn, q.checkOut))
      throw new Error("Check the dates and times.");
    const s = span(finish(q)),
      live = await Booking.find({ status: { $in: LIVE } }).lean();
    const busy = live.filter((x) => clash(s, [x])).map((x) => String(x.room));
    const rooms = await Room.find({ flag: { $ne: "maintenance" } })
      .select("-lockToken -lockUntil")
      .sort({ floor: 1, number: 1 })
      .lean();
    res.json(
      rooms.filter(
        (r) =>
          !busy.includes(String(r._id)) &&
          (q.kind !== "short" || r["rate" + q.hours] > 0),
      ),
    );
  }),
);

const roomFields = [
  "number",
  "floor",
  "type",
  "rate",
  "rate3",
  "rate6",
  "rate12",
  "includedGuests",
  "extraPerson",
  "maxGuests",
];
r.post(
  "/rooms",
  ownerOnly,
  h(async (req, res) =>
    res.status(201).json(await Room.create(pick(req.body, roomFields))),
  ),
);
r.put(
  "/rooms/:id",
  ownerOnly,
  h(async (req, res) =>
    res.json(
      await Room.findByIdAndUpdate(req.params.id, pick(req.body, roomFields), {
        new: true,
        runValidators: true,
      }),
    ),
  ),
);

r.patch(
  "/rooms/:id/flag",
  h(async (req, res) => {
    const flag = req.body.flag || "";
    if (!["", "cleaning", "maintenance"].includes(flag))
      throw new Error("Unknown room status.");
    if (
      flag === "maintenance" &&
      (await Booking.exists({ room: req.params.id, status: "checked_in" }))
    )
      throw new Error("Check the guest out before setting maintenance.");
    const room = await Room.findByIdAndUpdate(
      req.params.id,
      { flag },
      { new: true, runValidators: true },
    );
    if (!room) throw new Error("Room not found.");
    await roomEvent(
      room._id,
      flag || "available",
      flag === "cleaning"
        ? "Marked for cleaning"
        : flag === "maintenance"
          ? "Set to maintenance"
          : "Marked clean and ready",
      req,
    );
    res.json(room);
  }),
);

r.get(
  "/rooms/:id/log",
  h(async (req, res) =>
    res.json(
      await RoomLog.find({ room: req.params.id })
        .sort({ at: -1 })
        .limit(12)
        .lean(),
    ),
  ),
);

r.delete(
  "/rooms/:id",
  ownerOnly,
  h(async (req, res) => {
    if (await Booking.exists({ room: req.params.id }))
      throw new Error("This room has bookings. Set it to maintenance instead.");
    const gone = await Room.findByIdAndDelete(req.params.id);
    if (gone)
      await DeletionLog.create({
        kind: "room",
        by: staffName(req),
        summary: `${gone.number} (${gone.type})`,
      });
    res.json({ ok: true });
  }),
);

// ---------- Bookings ----------
// Filters: ?status=reserved,checked_in  ?from=2026-11-01&to=2026-12-01 (overlap, for the calendar)  ?q=guest or phone
r.get(
  "/bookings",
  h(async (req, res) => {
    const { status, from, to, q } = req.query,
      f = {};
    if (status) f.status = { $in: status.split(",") };
    if (from && to) {
      f.checkIn = { $lt: to };
      f.checkOut = { $gte: from };
    }
    if (q) f.$or = [{ guest: rx(q) }, { phone: rx(q) }];
    res.json(
      (
        await Booking.find(f)
          .populate("room", "number type includedGuests extraPerson maxGuests")
          .sort({ checkIn: 1 })
          .lean()
      ).map(withPay),
    );
  }),
);

r.post(
  "/bookings",
  h(async (req, res) => {
    const b = pick(req.body, [
      "guest",
      "phone",
      "room",
      "kind",
      "checkIn",
      "checkOut",
      "startTime",
      "hours",
      "guests",
      "rate",
      "notes",
    ]);
    if (b.kind === "short") {
      if (!shortOk(b))
        throw new Error("Choose a date, a start time, and 3, 6 or 12 hours.");
      b.hours = +b.hours;
      finish(b);
    } else {
      b.kind = "night";
      if (!okDates(b.checkIn, b.checkOut))
        throw new Error("Check-out must be after check-in.");
    }
    const room = await Room.findById(b.room);
    if (!room) throw new Error("Room not found.");
    if (room.flag === "maintenance")
      throw new Error("Room is under maintenance.");
    {
      const gc = guestCheck(room, b.guests);
      if (gc) throw new Error(gc);
    }
    const walkIn = !!req.body.walkIn,
      advance = Number(req.body.advance) || 0;
    if (advance < 0) throw new Error("The advance payment cannot be negative.");
    if (walkIn && b.checkIn !== today())
      throw new Error("A walk-in must start today.");
    const full = {
      ...b,
      rate: b.rate ?? (b.kind === "short" ? room["rate" + b.hours] : room.rate),
      extra: extraFor(room, b),
    };
    if (!(full.rate >= 0) || (b.kind === "short" && !(full.rate > 0)))
      throw new Error(
        "This room has no price for that stay. Set it under Rooms.",
      );
    if (advance > totalOf(full))
      throw new Error(
        `The advance cannot be more than the total of ${totalOf(full)}.`,
      );
    const bk = await withRoomLock(room._id, async () => {
      if (!(await free(room._id, b)))
        throw new Error("Room is already booked for that time.");
      if (walkIn) {
        const m = await blocked(room);
        if (m) throw new Error(m);
      }
      const doc = new Booking({
        ...full,
        walkIn,
        checkedInAt: walkIn ? new Date() : undefined,
        status: walkIn ? "checked_in" : "reserved",
        payments: [],
      });
      if (advance > 0) await addPayment(doc, advance, req.body, req);
      await doc.save();
      if (walkIn)
        await roomEvent(
          room._id,
          "occupied",
          "Walk-in checked in: " + doc.guest,
          req,
        );
      return doc;
    });
    res.status(201).json(withPay(bk.toObject()));
  }),
);

r.put(
  "/bookings/:id",
  h(async (req, res) => {
    const bk = await Booking.findById(req.params.id);
    if (!bk || !LIVE.includes(bk.status))
      throw new Error("Only reserved or checked-in bookings can be edited.");
    const d = pick(req.body, [
      "guest",
      "phone",
      "room",
      "checkIn",
      "checkOut",
      "startTime",
      "hours",
      "guests",
      "rate",
      "notes",
    ]);
    const n = { ...bk.toObject(), ...d };
    if (n.kind === "short") {
      if (!shortOk(n))
        throw new Error("Choose a date, a start time, and 3, 6 or 12 hours.");
      d.hours = n.hours = +n.hours;
      d.checkOut = n.checkOut = finish(n).checkOut;
    } else if (!okDates(n.checkIn, n.checkOut))
      throw new Error("Check-out must be after check-in.");
    const room = await Room.findById(n.room);
    if (!room) throw new Error("Room not found.");
    if (room.flag === "maintenance" && String(n.room) !== String(bk.room))
      throw new Error("Room is under maintenance.");
    d.extra = extraFor(room, n);
    {
      const gc = guestCheck(room, n.guests);
      if (gc) throw new Error(gc);
    }
    const saved = await withRoomLock(room._id, async () => {
      if (!(await free(room._id, n, bk._id)))
        throw new Error("Room is already booked for that time.");
      Object.assign(bk, d);
      return bk.save();
    });
    res.json(withPay(saved.toObject()));
  }),
);

r.post(
  "/bookings/:id/check-in",
  h(async (req, res) => {
    const bk = await Booking.findById(req.params.id);
    if (!bk || bk.status !== "reserved")
      throw new Error("Only reserved bookings can be checked in.");
    if (bk.checkIn > today())
      throw new Error("This guest is not due until " + bk.checkIn + ".");
    if (!upcoming(bk))
      throw new Error(
        "This stay has already ended. Mark it as a no-show instead.",
      );
    const m = await blocked(await Room.findById(bk.room));
    if (m) throw new Error(m);
    bk.status = "checked_in";
    bk.checkedInAt = new Date();
    await bk.save();
    await roomEvent(bk.room, "occupied", "Guest checked in: " + bk.guest, req);
    res.json(withPay(bk.toObject()));
  }),
);

// Preview the bill before checking out (early departures are billed to today).
r.get(
  "/bookings/:id/bill",
  h(async (req, res) => {
    const bk = await Booking.findById(req.params.id);
    if (!bk) throw new Error("Booking not found.");
    res.json(
      bk.status === "checked_in"
        ? checkoutBill(bk)
        : { checkOut: bk.checkOut, ...bill(bk), early: null },
    );
  }),
);

r.post(
  "/bookings/:id/check-out",
  h(async (req, res) => {
    const bk = await Booking.findById(req.params.id);
    if (!bk || bk.status !== "checked_in")
      throw new Error("Only checked-in guests can be checked out.");
    if (req.body.earlyCheckout === true) {
      const out = earlyOut(bk);
      if (out) bk.checkOut = out;
    } // only when staff chose to charge the nights used
    const collect = Number(req.body.collect) || 0,
      owed = bill(bk).balance;
    if (collect < 0)
      throw new Error("The amount collected cannot be negative.");
    if (collect > owed)
      throw new Error(
        `The amount collected is more than the balance of ${owed}.`,
      );
    const payment =
      collect > 0 ? await addPayment(bk, collect, req.body, req) : null;
    bk.status = "checked_out";
    bk.checkedOutAt = new Date();
    await bk.save();
    await Room.findByIdAndUpdate(bk.room, { flag: "cleaning" });
    await roomEvent(
      bk.room,
      "cleaning",
      "Guest checked out, room needs cleaning: " + bk.guest,
      req,
    );
    res.json({ booking: bk, payment, ...bill(bk) });
  }),
);

// Cancel, or mark a no-show. If money was paid, the request must say whether to refund it or keep it.
const closeOut = (status) =>
  h(async (req, res) => {
    const bk = await Booking.findById(req.params.id);
    if (!bk || bk.status !== "reserved")
      throw new Error(
        "Only reserved bookings can be cancelled or marked as no-show.",
      );
    if (status === "no_show" && bk.checkIn > today())
      throw new Error(
        "A booking can only be a no-show once its check-in day has come.",
      );
    const paid = bill(bk).paid;
    if (paid > 0) {
      if (req.body.refund === true)
        await addPayment(
          bk,
          -paid,
          {
            method: req.body.method,
            reference:
              "Refund: " +
              (status === "no_show" ? "no-show" : "cancelled booking"),
          },
          req,
        );
      else if (req.body.refund === false) bk.retained = true;
      else
        throw new Error(
          "Choose whether to refund the advance payment or keep it.",
        );
    }
    bk.status = status;
    await bk.save();
    res.json(withPay(bk.toObject()));
  });
r.post("/bookings/:id/cancel", closeOut("cancelled"));
r.post("/bookings/:id/no-show", closeOut("no_show"));

// Money collected on one lodge date. Uses the same function as the Reports, so the two always agree.
const collectedOn = async (d) =>
  collected(
    await Booking.find({ "payments.date": d }).select("payments").lean(),
    d,
    d,
  );

// ---------- Dashboard ----------
r.get(
  "/dashboard",
  h(async (_, res) => {
    const T = today(),
      [rooms, bks] = await snapshot();
    const counts = {
      available: 0,
      reserved: 0,
      occupied: 0,
      cleaning: 0,
      maintenance: 0,
    };
    rooms.forEach((x) => counts[state(x, bks)]++);
    const usable = rooms.length - counts.maintenance;
    const money = await collectedOn(T);
    const live = await Booking.find({ status: { $in: LIVE } })
      .populate("room", "number type includedGuests extraPerson maxGuests")
      .lean();
    const L = classify(live, T);
    res.json({
      date: T,
      revenue: money.net,
      revenueDetail: {
        gross: money.gross,
        refunds: money.refunds,
        byMethod: money.byMethod,
      },
      totalRooms: rooms.length,
      counts,
      occupancy: usable ? Math.round((counts.occupied / usable) * 100) : 0,
      arrivals: L.arrivals.map(withPay),
      tomorrow: L.tomorrow.map(withPay),
      departures: L.departures.map(withPay),
      attention: [...L.late, ...L.overdue].map(withPay),
    });
  }),
);

// Record a payment, or a refund (negative amount). Payments can never exceed the balance.
r.post(
  "/bookings/:id/payments",
  h(async (req, res) => {
    const bk = await Booking.findById(req.params.id),
      amount = Number(req.body.amount);
    if (!bk) throw new Error("Booking not found.");
    if (!amount) throw new Error("Enter an amount.");
    const closed = bk.status === "cancelled" || bk.status === "no_show",
      { paid } = bill(bk),
      total = closed ? 0 : totalOf(bk);
    if (closed && amount > 0)
      throw new Error(
        "This booking is closed, so only refunds can be recorded.",
      );
    if (paid + amount < 0)
      throw new Error("A refund cannot be more than what was paid.");
    if (paid + amount > total)
      throw new Error(`That is more than the balance of ${total - paid}.`);
    const payment = await addPayment(bk, amount, req.body, req);
    await bk.save();
    res.json({ booking: withPay(bk.toObject()), payment, ...bill(bk) });
  }),
);

// Permanently delete a booking made by mistake (a duplicate or wrong entry).
// The owner can delete any booking. Staff can delete an active booking (reserved or checked in) as long as every payment on it was taken today.
// Staff must always give a reason; older paid records, finished stays and cancelled bookings are for the owner.
const canStaffDelete = (b) =>
  (b.status === "reserved" || b.status === "checked_in") &&
  (b.payments || []).every((p) => p.date === today());
r.delete(
  "/bookings/:id",
  h(async (req, res) => {
    const bk = await Booking.findById(req.params.id).populate(
      "room",
      "number type",
    );
    if (!bk)
      throw new Error("This booking no longer exists. Refresh the page.");
    const reason = String(req.body?.reason || "")
        .trim()
        .slice(0, 120),
      owner = !req.user?.role || req.user.role === "owner";
    if (!owner && !canStaffDelete(bk))
      throw new Error(
        "Only the owner can delete this booking. Staff can delete a reserved or checked-in booking whose payments were all taken today.",
      );
    if (!owner && reason.length < 3)
      throw new Error("Please give a reason for deleting this booking.");
    if (bk.payments.length && reason.length < 3)
      throw new Error(
        "Please give a reason, because this booking has payments.",
      );
    const info = payInfo(bk);
    await withRoomLock(bk.room._id, async () => {
      await DeletionLog.create({
        kind: "booking",
        by: staffName(req),
        reason,
        status: bk.status,
        total: totalOf(bk),
        paid: info.paid,
        summary: `${bk.guest}, room ${bk.room.number}, ${bk.checkIn} to ${bk.checkOut}`,
        payments: bk.payments.map((p) => ({
          date: p.date,
          amount: p.amount,
          method: p.method,
          receiptNo: p.receiptNo,
          staff: p.staff,
        })),
      });
      await bk.deleteOne();
    });
    await roomEvent(
      bk.room._id,
      "removed",
      "Booking deleted: " + bk.guest,
      req,
    ); // room and calendar status follow the remaining bookings
    res.json({ ok: true, removedPayments: bk.payments.length });
  }),
);
r.get(
  "/deleted",
  ownerOnly,
  h(async (_, res) =>
    res.json(await DeletionLog.find().sort({ at: -1 }).limit(50).lean()),
  ),
);

// A guest receipt for one payment. Older payments get their receipt number the first time one is printed.
r.get(
  "/bookings/:id/receipt/:pid",
  h(async (req, res) => {
    const bk = await Booking.findById(req.params.id).populate(
        "room",
        "number type",
      ),
      p = bk?.payments.id(req.params.pid);
    if (!p) throw new Error("Payment not found.");
    if (!p.receiptNo) {
      p.receiptNo = await nextReceipt();
      await bk.save();
    }
    res.json(receiptData(bk, p));
  }),
);

// ---------- Backup ----------
r.get(
  "/backup",
  ownerOnly,
  h(async (_, res) => {
    const [rooms, bookings] = await Promise.all([
      Room.find().select("-lockToken -lockUntil").lean(),
      Booking.find().lean(),
    ]);
    res.json({
      app: "lodgedesk",
      version: 1,
      createdAt: new Date().toISOString(),
      rooms,
      bookings,
    });
  }),
);

mountReports(r, {
  Booking,
  Room,
  ownerOnly,
  h,
  ymdAt,
  addDays,
  today,
  payInfo,
});
export const _t = {
  ymdAt,
  today,
  addDays,
  span,
  clash,
  payInfo,
  totalOf,
  withRoomLock,
  extraFor,
  guestCheck,
  addPayment,
  receiptData,
  METHODS,
  canStaffDelete,
  collectedOn,
  checkoutBill,
  earlyOut,
};
export default r;
