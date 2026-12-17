import ExcelJS from "exceljs";

// Reports and Excel exports. Revenue always comes from the individual payment records, never from booking totals.
const PAYLABEL = {
  paid: "Fully paid",
  partial: "Partially paid",
  unpaid: "Unpaid",
  overpaid: "Refund due",
  refunded: "Refunded",
  kept: "Deposit kept",
  none: "",
};
const STATUS = {
  reserved: "Reserved",
  checked_in: "Checked in",
  checked_out: "Checked out",
  cancelled: "Cancelled",
  no_show: "No-show",
};
const METHOD = {
  cash: "Cash",
  gcash: "GCash",
  card: "Card",
  bank: "Bank transfer",
  other: "Other",
};
const CUR = '"₱"#,##0.00',
  DATE = "dd mmm yyyy",
  DT = "dd mmm yyyy hh:mm";
const asDate = (s) => new Date(s + "T00:00:00Z"); // a calendar date with no time zone, as Excel expects
const wall = (d) => new Date(+new Date(d) + 8 * 36e5); // an instant, shown as the lodge's clock time
const pretty = (s) =>
  asDate(s).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const valid = (d) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d || "") && !isNaN(Date.parse(d));

const round2 = (n) => Math.round(n * 100) / 100;
// Money collected between two lodge dates, worked out from the individual payment records. Refunds are negative payments.
// Advances and part-payments count on the day they were taken. Unpaid balances never count.
export function collected(payBks, from, to) {
  const byDay = {},
    byMethod = {},
    byType = {};
  let gross = 0,
    refunds = 0;
  for (const b of payBks)
    for (const p of b.payments || []) {
      if (!(p.date >= from && p.date <= to)) continue;
      if (p.amount > 0) gross += p.amount;
      else refunds -= p.amount;
      byDay[p.date] = (byDay[p.date] || 0) + p.amount;
      const m = p.method || "cash",
        ty = b.room?.type || "Unknown";
      byMethod[m] = (byMethod[m] || 0) + p.amount;
      byType[ty] = byType[ty] || { amount: 0, count: 0 };
      byType[ty].amount += p.amount;
      byType[ty].count++;
    }
  return {
    gross: round2(gross),
    refunds: round2(refunds),
    net: round2(gross - refunds),
    byDay,
    byMethod: Object.entries(byMethod)
      .map(([k, amount]) => ({ name: METHOD[k] || k, amount: round2(amount) }))
      .sort((a, b) => b.amount - a.amount),
    byType: Object.entries(byType)
      .map(([name, v]) => ({ name, count: v.count, amount: round2(v.amount) }))
      .sort((a, b) => b.amount - a.amount),
  };
}

export function range(q, H) {
  const t = H.today(),
    from = q.from || t.slice(0, 8) + "01",
    to = q.to || t;
  if (!valid(from) || !valid(to)) throw new Error("Choose valid dates.");
  if (to < from)
    throw new Error("The end date must not be before the start date.");
  if (Date.parse(to) - Date.parse(from) > 366 * 864e5)
    throw new Error("Choose a range of one year or less.");
  return { from, to };
}

// data: { rooms, active (reserved, checked-in and checked-out bookings), payBks (bookings with payments), created (bookings made), now }
export function buildReport(
  { rooms, active, payBks, created, now },
  from,
  to,
  H,
) {
  const inRange = (d) => d >= from && d <= to,
    days = [];
  for (let d = from; d <= to; d = H.addDays(d, 1)) days.push(d);
  const pay = collected(payBks, from, to);
  // Older bookings have no check-in time on record, so their planned dates are used.
  const inDay = (b) =>
    b.checkedInAt ? H.ymdAt(+new Date(b.checkedInAt)) : b.checkIn;
  const outDay = (b) =>
    b.checkedOutAt ? H.ymdAt(+new Date(b.checkedOutAt)) : b.checkOut;
  const checkIns = active.filter(
    (b) => b.status !== "reserved" && inRange(inDay(b)),
  ).length;
  const checkOuts = active.filter(
    (b) => b.status === "checked_out" && inRange(outDay(b)),
  ).length;
  const made = created.filter((b) => inRange(H.ymdAt(+new Date(b.createdAt))));
  const walkIns = made.filter((b) => b.walkIn).length;
  // Room occupancy: each room counts once per day it was in use (booked days that are still ahead count too).
  const used = new Set();
  for (const b of active) {
    if (b.status === "reserved" && b.checkIn < now) continue; // never arrived
    const rid = String(b.room?._id || b.room);
    if (b.kind === "short") {
      if (inRange(b.checkIn)) used.add(rid + b.checkIn);
      continue;
    }
    for (let d = b.checkIn; d < b.checkOut && d <= to; d = H.addDays(d, 1))
      if (d >= from) used.add(rid + d);
  }
  const available = rooms.length * days.length;
  const owing = active
    .filter((b) => b.status !== "reserved" && b.checkIn <= to)
    .map((b) => ({ b, i: H.payInfo(b) }))
    .filter((x) => x.i.balance > 0)
    .sort((x, y) => y.i.balance - x.i.balance);
  return {
    from,
    to,
    days: days.length,
    revenue: {
      net: pay.net,
      gross: pay.gross,
      refunds: pay.refunds,
      byDay: days.map((date) => ({
        date,
        amount: round2(pay.byDay[date] || 0),
      })),
      byMethod: pay.byMethod,
      byType: pay.byType,
    },
    counts: {
      checkIns,
      checkOuts,
      reservations: made.length - walkIns,
      walkIns,
      bookings: made.length,
      cancelled: made.filter(
        (b) => b.status === "cancelled" || b.status === "no_show",
      ).length,
    },
    occupancy: {
      roomNights: used.size,
      available,
      rate: available ? Math.round((used.size / available) * 100) : 0,
    },
    outstanding: {
      total: owing.reduce((s, x) => s + x.i.balance, 0),
      count: owing.length,
      items: owing
        .slice(0, 50)
        .map(({ b, i }) => ({
          guest: b.guest,
          room: b.room?.number || "",
          checkIn: b.checkIn,
          checkOut: b.checkOut,
          total: i.total,
          paid: i.paid,
          balance: i.balance,
        })),
    },
  };
}

async function load(Booking, Room, from, to, H) {
  const lo = new Date(Date.parse(from + "T00:00:00+08:00")),
    hi = new Date(Date.parse(to + "T00:00:00+08:00") + 864e5);
  const [rooms, active, payBks, created] = await Promise.all([
    Room.find().select("number type").lean(),
    Booking.find({ status: { $in: ["reserved", "checked_in", "checked_out"] } })
      .populate("room", "number type")
      .lean(),
    Booking.find({ "payments.date": { $gte: from, $lte: to } })
      .populate("room", "number type")
      .lean(),
    Booking.find({ createdAt: { $gte: lo, $lt: hi } }).lean(),
  ]);
  return { rooms, active, payBks, created, now: H.today() };
}

function addSheet(wb, name, cols, rows) {
  const ws = wb.addWorksheet(name);
  ws.columns = cols.map(([header, width]) => ({ header, width }));
  ws.addRows(rows);
  ws.eachRow((row, i) => {
    if (i > 1)
      cols.forEach(([, , fmt], j) => {
        if (fmt) row.getCell(j + 1).numFmt = fmt;
      });
  });
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return ws;
}
const newBook = () => {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Jade Mountain View";
  return wb;
};

export function reportBook(rep) {
  const wb = newBook(),
    { revenue: v, counts: c, occupancy: o, outstanding: out } = rep;
  const rows = [
    ["Period", `${pretty(rep.from)} to ${pretty(rep.to)}`],
    ["Payments collected (after refunds)", v.net, CUR],
    ["Payments received", v.gross, CUR],
    ["Refunds given", v.refunds, CUR],
    ["Check-ins", c.checkIns],
    ["Check-outs", c.checkOuts],
    ["New reservations", c.reservations],
    ["Walk-in bookings", c.walkIns],
    ["Total bookings", c.bookings],
    ["Cancelled or no-show", c.cancelled],
    ["Room occupancy", o.rate / 100, "0%"],
    ["Room-nights sold", o.roomNights],
    ["Room-nights available", o.available],
    ["Outstanding balances", out.total, CUR],
    ["Guests with a balance", out.count],
  ];
  const s = addSheet(
    wb,
    "Summary",
    [
      ["Measure", 36],
      ["Value", 26],
    ],
    rows.map((r) => r.slice(0, 2)),
  );
  rows.forEach(([, , fmt], i) => {
    s.getCell(i + 2, 2).alignment = { horizontal: "right" };
    if (fmt) s.getCell(i + 2, 2).numFmt = fmt;
  });
  addSheet(
    wb,
    "Revenue by day",
    [
      ["Date", 16, DATE],
      ["Collected", 16, CUR],
    ],
    v.byDay.map((d) => [asDate(d.date), d.amount]),
  );
  addSheet(
    wb,
    "By room type",
    [
      ["Room type", 22],
      ["Payments", 12],
      ["Collected", 16, CUR],
    ],
    v.byType.map((t) => [t.name, t.count, t.amount]),
  );
  addSheet(
    wb,
    "By payment method",
    [
      ["Method", 22],
      ["Collected", 16, CUR],
    ],
    v.byMethod.map((m) => [m.name, m.amount]),
  );
  addSheet(
    wb,
    "Outstanding balances",
    [
      ["Guest", 26],
      ["Room", 10],
      ["Check-in", 14, DATE],
      ["Check-out", 14, DATE],
      ["Total", 14, CUR],
      ["Paid", 14, CUR],
      ["Balance due", 14, CUR],
    ],
    out.items.map((i) => [
      i.guest,
      i.room,
      asDate(i.checkIn),
      asDate(i.checkOut),
      i.total,
      i.paid,
      i.balance,
    ]),
  );
  return wb;
}

// Guest names, rooms, dates, amounts and statuses. No phone numbers, ids, passwords or tokens.
export function reservationsBook(bks, H) {
  const wb = newBook();
  addSheet(
    wb,
    "Reservations",
    [
      ["Guest", 26],
      ["Room", 10],
      ["Room type", 18],
      ["Stay type", 12],
      ["Check-in", 14, DATE],
      ["Check-out", 14, DATE],
      ["Start time", 11],
      ["Length", 12],
      ["Guests", 8],
      ["Booked as", 14],
      ["Status", 14],
      ["Booked on", 18, DT],
      ["Total", 14, CUR],
      ["Paid", 14, CUR],
      ["Balance due", 14, CUR],
      ["Payment status", 16],
    ],
    bks.map((b) => {
      const i = H.payInfo(b),
        n = Math.round(
          (Date.parse(b.checkOut) - Date.parse(b.checkIn)) / 864e5,
        );
      return [
        b.guest,
        b.room?.number || "",
        b.room?.type || "",
        b.kind === "short" ? "Short stay" : "Overnight",
        asDate(b.checkIn),
        asDate(b.checkOut),
        b.startTime || "",
        b.kind === "short"
          ? `${b.hours} hours`
          : `${n} night${n === 1 ? "" : "s"}`,
        b.guests || 1,
        b.walkIn ? "Walk-in" : "Reservation",
        STATUS[b.status] || b.status,
        b.createdAt ? wall(b.createdAt) : "",
        i.total,
        i.paid,
        Math.max(i.balance, 0),
        PAYLABEL[i.state] || "",
      ];
    }),
  );
  return wb;
}

export function paymentsBook(bks, from, to, H) {
  const rows = [];
  for (const b of bks) {
    const i = H.payInfo(b);
    for (const p of b.payments)
      if (p.date >= from && p.date <= to)
        rows.push([
          p.at ? +new Date(p.at) : Date.parse(p.date + "T00:00:00+08:00"),
          [
            p.at ? wall(p.at) : asDate(p.date),
            p.receiptNo || "",
            b.guest,
            b.room?.number || "",
            p.amount < 0 ? "Refund" : "Payment",
            p.amount,
            METHOD[p.method] || "Cash",
            p.reference || "",
            p.staff || "",
            STATUS[b.status] || b.status,
            PAYLABEL[i.state] || "",
          ],
        ]);
  }
  const wb = newBook();
  addSheet(
    wb,
    "Payments",
    [
      ["Date and time", 18, DT],
      ["Receipt no.", 14],
      ["Guest", 26],
      ["Room", 10],
      ["Type", 10],
      ["Amount", 14, CUR],
      ["Method", 14],
      ["Reference", 22],
      ["Received by", 18],
      ["Booking status", 14],
      ["Payment status", 16],
    ],
    rows.sort((a, b) => a[0] - b[0]).map((r) => r[1]),
  );
  return wb;
}

export function mountReports(
  r,
  { Booking, Room, ownerOnly, h, ymdAt, addDays, today, payInfo },
) {
  const H = { ymdAt, addDays, today, payInfo },
    withRoom = (q) => q.populate("room", "number type");
  const file = (kind, build) =>
    r.get(
      `/export/${kind}.xlsx`,
      ownerOnly,
      h(async (req, res) => {
        const { from, to } = range(req.query, H),
          buf = await (await build(from, to)).xlsx.writeBuffer();
        res.set({
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="jade-mountain-${kind}_${from}_to_${to}.xlsx"`,
        });
        res.send(Buffer.from(buf));
      }),
    );
  r.get(
    "/reports",
    ownerOnly,
    h(async (req, res) => {
      const { from, to } = range(req.query, H);
      res.json(
        buildReport(await load(Booking, Room, from, to, H), from, to, H),
      );
    }),
  );
  file("report", async (from, to) =>
    reportBook(
      buildReport(await load(Booking, Room, from, to, H), from, to, H),
    ),
  );
  file("reservations", async (from, to) =>
    reservationsBook(
      await withRoom(
        Booking.find({ checkIn: { $lte: to }, checkOut: { $gte: from } }).sort({
          checkIn: 1,
        }),
      ).lean(),
      H,
    ),
  );
  file("payments", async (from, to) =>
    paymentsBook(
      await withRoom(
        Booking.find({ "payments.date": { $gte: from, $lte: to } }),
      ).lean(),
      from,
      to,
      H,
    ),
  );
}
