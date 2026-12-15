import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, today, addDays, fd, money, nights, LABEL, isOwner } from "./lib";

export const Pill = ({ s, label }) => (
  <span className="pill" data-s={s === "no_show" ? "cancelled" : s}>
    {label || LABEL[s]}
  </span>
);
export const Modal = ({ title, close, children }) => (
  <div
    className="mb"
    onMouseDown={(e) => e.target === e.currentTarget && close()}
  >
    <div className="md">
      <h2>{title}</h2>
      {children}
    </div>
  </div>
);
const Field = ({ label, wide, ...p }) => (
  <label className={wide ? "w" : ""}>
    {label}
    <input {...p} />
  </label>
);
const nowHM = () =>
  new Date().toLocaleTimeString("en-GB", {
    timeZone: "Asia/Manila",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const stay = (b) =>
  b.kind === "short"
    ? `${fd(b.checkIn)}, ${b.startTime} · ${b.hours}-hour stay`
    : `${fd(b.checkIn)} to ${fd(b.checkOut)} · ${nights(b)} night${nights(b) > 1 ? "s" : ""}${b.extra > 0 ? ` · ${b.guests} guests (+${money(b.extra)} per night extra)` : ""}`;

// Money on a booking. The server works these out (b.pay); the fallback keeps an older server working.
export const calc = (b) => {
  if (b.pay)
    return { total: b.pay.total, paid: b.pay.paid, bal: b.pay.balance };
  const total =
      b.kind === "short" ? b.rate : nights(b) * (b.rate + (b.extra || 0)),
    paid = b.payments.reduce((s, p) => s + p.amount, 0);
  return { total, paid, bal: total - paid };
};
// [state, label] for the payment label, or null when there is nothing to show
export const payStatus = (b) => {
  const { paid, bal } = calc(b),
    closed = b.status === "cancelled" || b.status === "no_show";
  const s =
    b.pay?.state ??
    (closed
      ? paid > 0
        ? "kept"
        : "none"
      : bal < 0
        ? "overpaid"
        : bal === 0
          ? "paid"
          : paid <= 0
            ? "unpaid"
            : "partial");
  return (
    {
      paid: ["paid", "Fully paid"],
      partial: ["partial", "Partially paid"],
      unpaid: ["unpaid", "Unpaid"],
      overpaid: ["overpaid", `Refund due ${money(-bal)}`],
      refunded: ["refunded", "Refunded"],
      kept: ["kept", `Deposit kept ${money(paid)}`],
    }[s] || null
  );
};
export const owes = (ps) => !!ps && (ps[0] === "partial" || ps[0] === "unpaid");
const PAYCOLOR = {
  paid: "available",
  partial: "reserved",
  unpaid: "maintenance",
  overpaid: "occupied",
  refunded: "checked_out",
  kept: "cleaning",
};
export const PayPill = ({ ps }) => <Pill s={PAYCOLOR[ps[0]]} label={ps[1]} />;
const subPay = (b) => {
  const { paid, bal } = calc(b);
  return (
    (paid > 0 ? " · Paid " + money(paid) : "") +
    (bal > 0 ? " · Due " + money(bal) : "")
  );
};

export function BookingRow({ b, ctx, cal }) {
  const [modal, setModal] = useState(null); // 'pay' | 'cancel' | 'no-show'
  const ps = payStatus(b),
    live = b.status === "reserved" || b.status === "checked_in";
  const swap = cal && b.status === "reserved" && owes(ps); // in the calendar, "Balance due" takes the place of "Reserved"
  const pill = swap ? ["unpaid", `Balance due ${money(calc(b).bal)}`] : ps;
  const post = (a, msg) =>
    ctx.run(() => api(`/bookings/${b._id}/${a}`, { method: "POST" }), msg);
  const due = b.status === "reserved" && b.checkIn <= today();
  return (
    <>
      <div className="row">
        <div className="rn">{b.room?.number}</div>
        <div className="rm">
          <b>{b.guest}</b>
          <span>
            {swap ? "Reserved · " : ""}
            {stay(b)}
            {b.phone ? " · " + b.phone : ""}
            {subPay(b)}
          </span>
        </div>
        <div className="pills">
          {!swap && <Pill s={b.status} />}
          {pill && <PayPill ps={pill} />}
        </div>
        <div className="acts">
          {due && (
            <button
              className="btn sm"
              onClick={() => post("check-in", "Checked in")}
            >
              Check in
            </button>
          )}
          {due && (
            <button
              className="btn sm ghost"
              onClick={() => setModal("no-show")}
            >
              No-show
            </button>
          )}
          {b.status === "reserved" && (
            <button className="btn sm ghost" onClick={() => setModal("cancel")}>
              Cancel
            </button>
          )}
          {b.status === "checked_in" && (
            <button
              className="btn sm"
              onClick={() => ctx.open({ type: "out", b })}
            >
              Check out
            </button>
          )}
          {live && (
            <button
              className="btn sm ghost"
              onClick={() => ctx.open({ type: "booking", b })}
            >
              Edit
            </button>
          )}
          {(owes(ps) || ps?.[0] === "overpaid" || ps?.[0] === "kept") && (
            <button className="btn sm ghost" onClick={() => setModal("pay")}>
              {owes(ps) ? "Take payment" : "Record refund"}
            </button>
          )}
          <button className="btn sm ghost" onClick={() => setModal("history")}>
            Payments
          </button>
          {!live && canDelete(b) && (
            <button
              className="btn sm ghost"
              style={DELETE_BTN}
              onClick={() => setModal("delete")}
            >
              Delete
            </button>
          )}
        </div>
      </div>
      {modal === "history" && (
        <HistoryModal
          b={b}
          ctx={ctx}
          onClose={() => setModal(null)}
          onPay={() => setModal("pay")}
        />
      )}
      {modal === "pay" && (
        <PayModal b={b} ctx={ctx} onClose={() => setModal(null)} />
      )}
      {modal === "delete" && (
        <DeleteBooking b={b} ctx={ctx} onClose={() => setModal(null)} />
      )}
      {(modal === "cancel" || modal === "no-show") && (
        <CloseModal
          b={b}
          kind={modal}
          ctx={ctx}
          onClose={() => setModal(null)}
        />
      )}
    </>
  );
}
export const List = ({ items, ctx, cal }) =>
  items.length ? (
    items.map((b) => <BookingRow key={b._id} b={b} ctx={ctx} cal={cal} />)
  ) : (
    <p className="mute">Nothing here.</p>
  );

const METHODS = [
  ["cash", "Cash"],
  ["gcash", "GCash"],
  ["card", "Card"],
  ["bank", "Bank transfer"],
  ["other", "Other"],
];
const methodName = (m) => (METHODS.find((x) => x[0] === m) || [0, "Cash"])[1];
const when = (p) =>
  p.at
    ? new Date(p.at).toLocaleString("en-PH", {
        timeZone: "Asia/Manila",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : fd(p.date);

// Payment method and reference number, shared by every payment form.
function PayFields({ v, set }) {
  return (
    <>
      <label>
        Payment method
        <select
          value={v.method}
          onChange={(e) => set("method", e.target.value)}
        >
          {METHODS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <Field
        label="Reference no. or note (optional)"
        maxLength="80"
        value={v.reference}
        onChange={(e) => set("reference", e.target.value)}
      />
    </>
  );
}

// The audit trail: every payment and refund in the order it happened, with totals.
export function HistoryModal({ b, ctx, onClose, onPay }) {
  const [rc, setRc] = useState(null),
    { total, paid, bal } = calc(b),
    ps = payStatus(b);
  const list = [...b.payments].sort((x, y) =>
    String(x.at || x.date).localeCompare(String(y.at || y.date)),
  );
  return (
    <>
      <Modal title={`Payments: ${b.guest}`} close={onClose}>
        {list.length ? (
          list.map((p) => (
            <div
              key={p._id}
              className="row"
              style={{ gridTemplateColumns: "1fr auto" }}
            >
              <div className="rm">
                <b>
                  {p.amount < 0
                    ? "Refund " + money(-p.amount)
                    : money(p.amount)}
                </b>
                <span>
                  {when(p)} · {methodName(p.method)}
                  {p.reference ? " · " + p.reference : ""} · received by{" "}
                  {p.staff || "staff"}
                  {p.receiptNo ? " · " + p.receiptNo : ""}
                </span>
              </div>
              <button className="btn sm ghost" onClick={() => setRc(p._id)}>
                Receipt
              </button>
            </div>
          ))
        ) : (
          <p className="mute">No payments recorded yet.</p>
        )}
        <div className="sum" style={{ marginTop: 12 }}>
          <span>
            Total {money(total)} · Received {money(paid)}
          </span>
          <b>
            {bal > 0
              ? "Remaining balance " + money(bal)
              : bal < 0
                ? "Refund due " + money(-bal)
                : "Nothing owing"}
          </b>
        </div>
        <div className="acts">
          <button className="btn ghost" onClick={onClose}>
            Close
          </button>
          {(owes(ps) || ps?.[0] === "overpaid") && (
            <button className="btn" onClick={onPay}>
              {owes(ps) ? "Take payment" : "Record refund"}
            </button>
          )}
        </div>
      </Modal>
      {rc && <ReceiptModal bid={b._id} pid={rc} onClose={() => setRc(null)} />}
    </>
  );
}

// A printable receipt. Works for 80 mm thermal printers and for A4 or Letter paper.
export function ReceiptModal({ bid, pid, onClose }) {
  const [r, setR] = useState(null),
    [err, setErr] = useState(""),
    [paper, setPaper] = useState("thermal"),
    [root, setRoot] = useState(null);
  useEffect(() => {
    api(`/bookings/${bid}/receipt/${pid}`)
      .then(setR)
      .catch((e) => setErr(e.message));
  }, []);
  useEffect(() => {
    const d = document.createElement("div");
    d.id = "print-root";
    document.body.appendChild(d);
    setRoot(d);
    return () => d.remove();
  }, []);
  const css = `#print-root{display:none}
.rc{font:12px/1.5 "Courier New",monospace;color:#000;background:#fff;margin:0 auto}.rc.thermal{width:72mm}.rc.a4{width:115mm;font-size:13px}
.rc img{display:block;margin:0 auto 4px;max-width:34mm;filter:grayscale(1) contrast(1.3)}.rc h3{text-align:center;margin:0;font-size:15px}
.rc .c{text-align:center}.rc hr{border:0;border-top:1px dashed #000;margin:6px 0}.rc .l{display:flex;justify-content:space-between;gap:10px}.rc .t{font-weight:700}
@page{size:${paper === "thermal" ? "80mm auto" : "A4"};margin:${paper === "thermal" ? "3mm" : "15mm"}}
@media print{#root{display:none!important}#print-root{display:block!important}}`;
  const Body = () => {
    const L = (a, c, k) => (
      <div className={"l " + (k || "")}>
        <span>{a}</span>
        <span>{c}</span>
      </div>
    );
    const issued = r.issuedAt
      ? new Date(r.issuedAt).toLocaleString("en-PH", {
          timeZone: "Asia/Manila",
          dateStyle: "medium",
          timeStyle: "short",
        })
      : fd(r.date);
    return (
      <div className={"rc " + paper}>
        <img src="/logo.png" alt="" />
        <h3>Jade Mountain View</h3>
        <div className="c">
          {r.amount < 0 ? "REFUND RECEIPT" : "PAYMENT RECEIPT"}
        </div>
        <hr />
        {L("Receipt no.", r.receiptNo)}
        {L("Date", issued)}
        <hr />
        {L("Guest", r.guest)}
        {r.room && L("Room", `${r.room.number} (${r.room.type})`)}
        {r.kind === "short" ? (
          L("Stay", `${fd(r.checkIn)}, ${r.startTime}, ${r.hours} hours`)
        ) : (
          <>
            {L("Check-in", fd(r.checkIn))}
            {L("Check-out", fd(r.checkOut))}
          </>
        )}
        {r.cancelled && <div className="c">Booking cancelled</div>}
        <hr />
        {L("Total amount", money(r.total))}
        {L(
          r.amount < 0 ? "Amount refunded" : "Amount paid",
          money(Math.abs(r.amount)),
          "t",
        )}
        {L("Paid to date", money(r.paidToDate))}
        {L("Balance", money(Math.max(r.balance, 0)), "t")}
        <hr />
        {L("Method", methodName(r.method))}
        {r.reference && L("Reference", r.reference)}
        {L("Received by", r.staff || "")}
        <hr />
        <div className="c">Thank you for staying with us!</div>
      </div>
    );
  };
  return (
    <>
      <Modal title="Receipt" close={onClose}>
        {err && <p className="err">{err}</p>}
        {r ? (
          <>
            <style>{css}</style>
            <div
              style={{
                background: "#fff",
                color: "#000",
                padding: 10,
                borderRadius: 10,
                overflow: "auto",
              }}
            >
              <Body />
            </div>
            <div className="acts">
              <select
                style={{ width: "auto" }}
                value={paper}
                onChange={(e) => setPaper(e.target.value)}
              >
                <option value="thermal">80 mm receipt</option>
                <option value="a4">A4 or Letter</option>
              </select>
              <button className="btn ghost" onClick={onClose}>
                Close
              </button>
              <button className="btn" onClick={() => window.print()}>
                Print
              </button>
            </div>
          </>
        ) : (
          !err && <p className="mute">Loading...</p>
        )}
      </Modal>
      {root && r && createPortal(<Body />, root)}
    </>
  );
}

export function PayModal({ b, ctx, onClose }) {
  const { total, paid, bal } = calc(b),
    refund = bal < 0;
  const [amt, setAmt] = useState(Math.abs(bal) || ""),
    [v, setV] = useState({ method: "cash", reference: "" }),
    [done, setDone] = useState(null);
  const go = async () => {
    try {
      const r = await api(`/bookings/${b._id}/payments`, {
        method: "POST",
        body: { amount: refund ? -amt : +amt, ...v },
      });
      ctx.toast(refund ? "Refund recorded" : "Payment recorded");
      setDone(r.payment._id);
    } catch (e) {
      ctx.toast(e.message, true);
    }
  };
  if (done)
    return (
      <ReceiptModal
        bid={b._id}
        pid={done}
        onClose={() => {
          ctx.bump();
          onClose();
          ctx.close();
        }}
      />
    );
  return (
    <Modal title={refund ? "Record refund" : "Take payment"} close={onClose}>
      <div className="sum">
        <span>{b.guest}</span>
        <span>Total {money(total)}</span>
        <span>Paid {money(paid)}</span>
        <b>{refund ? "Refund due " + money(-bal) : "Balance " + money(bal)}</b>
      </div>
      <div className="f">
        <Field
          label={refund ? "Refund amount" : "Amount received"}
          type="number"
          min="1"
          max={Math.abs(bal)}
          value={amt}
          onChange={(e) => setAmt(e.target.value)}
        />
        <PayFields v={v} set={(k, x) => setV((o) => ({ ...o, [k]: x }))} />
      </div>
      <div className="acts">
        <button className="btn ghost" onClick={onClose}>
          Go back
        </button>
        <button className="btn" onClick={go}>
          {refund ? "Record refund" : "Record payment"}
        </button>
      </div>
    </Modal>
  );
}

// Who may delete a booking: the owner always; staff only a new, unpaid reservation (the server checks the same rule).
const canDelete = (b) =>
  isOwner() ||
  (b.status === "reserved" &&
    !b.payments.length &&
    Date.now() - Date.parse(b.createdAt) <= 864e5);
const DELETE_BTN = { color: "var(--mt)" };

// One confirmation for every permanent deletion.
export function DeleteModal({
  title,
  children,
  needReason,
  onConfirm,
  onClose,
}) {
  const [reason, setReason] = useState(""),
    [tick, setTick] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const ready = !busy && (!needReason || (tick && reason.trim().length >= 3));
  const go = async () => {
    setBusy(true);
    setErr("");
    try {
      await onConfirm(reason.trim());
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <Modal title={title} close={onClose}>
      <div
        style={{
          background: "var(--mtbg)",
          color: "var(--mt)",
          borderRadius: 12,
          padding: "10px 12px",
          fontWeight: 700,
          marginBottom: 10,
        }}
      >
        This deletes the record permanently. It cannot be undone.
      </div>
      {children}
      <div className="f" style={{ marginTop: 10 }}>
        <Field
          wide
          label={needReason ? "Reason (required)" : "Reason (optional)"}
          maxLength="120"
          placeholder="For example: duplicate entry"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        {needReason && (
          <label className="w chk">
            <input
              type="checkbox"
              checked={tick}
              onChange={(e) => setTick(e.target.checked)}
            />{" "}
            I understand the payments will be removed from the records and from
            revenue reports.
          </label>
        )}
      </div>
      <p className="err">{err}</p>
      <div className="acts">
        <button className="btn ghost" onClick={onClose}>
          No, keep it
        </button>
        <button
          className="btn"
          style={{ background: "var(--mt)", color: "#fff" }}
          disabled={!ready}
          onClick={go}
        >
          {busy ? "Deleting..." : "Delete permanently"}
        </button>
      </div>
    </Modal>
  );
}
export function DeleteBooking({ b, ctx, onClose }) {
  const { paid } = calc(b),
    n = b.payments.length;
  const go = async (reason) => {
    await api(`/bookings/${b._id}`, { method: "DELETE", body: { reason } });
    ctx.toast("Booking deleted");
    ctx.bump();
    onClose();
    ctx.close();
  };
  return (
    <DeleteModal
      title={`Delete ${b.guest}'s booking?`}
      needReason={n > 0}
      onConfirm={go}
      onClose={onClose}
    >
      <div className="sum">
        <span>
          <b>{b.guest}</b> · room {b.room?.number} · {stay(b)} ·{" "}
          {LABEL[b.status]}
        </span>
        {n > 0 ? (
          <span>
            <b>
              {n} payment{n > 1 ? "s" : ""} totalling {money(paid)}
            </b>{" "}
            will be removed, and receipts for them can no longer be printed.
          </span>
        ) : (
          <span>No payments are recorded for this booking.</span>
        )}
        {b.status === "checked_in" && (
          <span>
            This guest is checked in. The room will show as free afterwards.
          </span>
        )}
        <span className="mute">
          The room, calendar and reports update automatically. A short entry
          stays in Reports under Deleted records.
        </span>
      </div>
    </DeleteModal>
  );
}

export function CloseModal({ b, kind, ctx, onClose }) {
  const paid = calc(b).paid,
    noShow = kind === "no-show";
  const go = (refund) =>
    ctx.run(
      async () => {
        await api(`/bookings/${b._id}/${kind}`, {
          method: "POST",
          body: paid > 0 ? { refund } : {},
        });
        onClose();
        ctx.close();
      },
      noShow ? "Marked as no-show" : "Reservation cancelled",
    );
  return (
    <Modal
      title={
        noShow
          ? `Mark ${b.guest} as a no-show?`
          : `Cancel ${b.guest}'s reservation?`
      }
      close={onClose}
    >
      <p className="mute">
        The room becomes free for those dates.
        {paid > 0
          ? ` ${money(paid)} has been paid. What should happen to it?`
          : ""}
      </p>
      <div className="acts">
        <button className="btn ghost" onClick={onClose}>
          Go back
        </button>
        {paid > 0 ? (
          <>
            <button className="btn ghost" onClick={() => go(false)}>
              Keep {money(paid)}
            </button>
            <button className="btn" onClick={() => go(true)}>
              Refund {money(paid)}
            </button>
          </>
        ) : (
          <button className="btn" onClick={() => go()}>
            Confirm
          </button>
        )}
      </div>
    </Modal>
  );
}

export function BookingForm({ b, pre, ctx }) {
  const start = pre?.checkIn || today();
  const [f, setF] = useState(
    b
      ? {
          kind: b.kind || "night",
          startTime: b.startTime || "",
          hours: b.hours || 3,
          guest: b.guest,
          phone: b.phone || "",
          checkIn: b.checkIn,
          checkOut: b.checkOut,
          room: b.room._id,
          rate: b.rate,
          guests: b.guests,
          notes: b.notes || "",
        }
      : {
          kind: "night",
          startTime: nowHM(),
          hours: 3,
          guest: "",
          phone: "",
          checkIn: start,
          checkOut: addDays(start, 1),
          room: pre?.room || "",
          rate: "",
          guests: 1,
          notes: "",
          advance: 0,
          method: "cash",
          reference: "",
          walkIn: false,
        },
  );
  const short = f.kind === "short",
    price = (r) => (short ? r["rate" + f.hours] : r.rate),
    key = useRef(f.kind + f.hours);
  const [rooms, setRooms] = useState([]),
    [err, setErr] = useState(""),
    [paying, setPaying] = useState(false),
    [rcpt, setRcpt] = useState(null),
    [del, setDel] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  // Only rooms that are free for the chosen dates are offered.
  useEffect(() => {
    if (
      short
        ? !(f.checkIn && f.startTime)
        : !(f.checkIn && f.checkOut > f.checkIn)
    ) {
      setRooms([]);
      return;
    }
    const qs = short
      ? `kind=short&checkIn=${f.checkIn}&startTime=${f.startTime}&hours=${f.hours}`
      : `checkIn=${f.checkIn}&checkOut=${f.checkOut}`;
    api(`/rooms/available?${qs}`)
      .then((l) => {
        if (b && !l.some((r) => r._id === b.room._id))
          l = [{ ...b.room, rate: b.rate, ["rate" + f.hours]: b.rate }, ...l];
        setRooms(l);
        const reset = key.current !== f.kind + f.hours;
        key.current = f.kind + f.hours;
        const p = l.find((r) => r._id === f.room) || l[0];
        setF((x) => ({
          ...x,
          room: p?._id || "",
          rate:
            p && (x.rate === "" || p._id !== f.room || reset)
              ? price(p)
              : x.rate,
        }));
      })
      .catch((e) => setErr(e.message));
  }, [f.kind, f.checkIn, f.checkOut, f.startTime, f.hours]);

  const save = async (e) => {
    e.preventDefault();
    setErr("");
    try {
      const saved = await api(b ? `/bookings/${b._id}` : "/bookings", {
        method: b ? "PUT" : "POST",
        body: {
          ...f,
          rate: +f.rate,
          guests: +f.guests,
          advance: +f.advance || 0,
          ...(short
            ? { hours: +f.hours }
            : { startTime: undefined, hours: undefined }),
        },
      });
      ctx.toast(
        b
          ? "Booking updated"
          : f.walkIn
            ? "Walk-in checked in"
            : "Reservation saved",
      );
      if (!b && saved.payments?.length)
        setRcpt({ bid: saved._id, pid: saved.payments[0]._id });
      else {
        ctx.close();
        ctx.bump();
      }
    } catch (x) {
      setErr(x.message);
    }
  };
  return (
    <Modal title={b ? "Edit booking" : "New booking"} close={ctx.close}>
      <form onSubmit={save}>
        {!b && (
          <div className="chips" style={{ marginTop: 0 }}>
            {[
              ["night", "Overnight"],
              ["short", "Short stay"],
            ].map(([k, l]) => (
              <button
                type="button"
                key={k}
                className={"chip" + (f.kind === k ? " on" : "")}
                onClick={() => set("kind", k)}
              >
                {l}
              </button>
            ))}
          </div>
        )}
        <div className="f">
          <Field
            label="Guest name"
            required
            value={f.guest}
            onChange={(e) => set("guest", e.target.value)}
          />
          <Field
            label="Phone"
            inputMode="tel"
            value={f.phone}
            onChange={(e) => set("phone", e.target.value)}
          />
          <Field
            label={short ? "Date" : "Check-in"}
            type="date"
            required
            value={f.checkIn}
            onChange={(e) =>
              setF((x) => ({
                ...x,
                checkIn: e.target.value,
                checkOut:
                  e.target.value >= x.checkOut
                    ? addDays(e.target.value, 1)
                    : x.checkOut,
              }))
            }
          />
          {short ? (
            <>
              <Field
                label="Start time"
                type="time"
                required
                value={f.startTime}
                onChange={(e) => set("startTime", e.target.value)}
              />
              <label>
                Length
                <select
                  value={f.hours}
                  onChange={(e) => set("hours", +e.target.value)}
                >
                  {[3, 6, 12].map((h) => (
                    <option key={h} value={h}>
                      {h} hours
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <Field
              label="Check-out"
              type="date"
              required
              value={f.checkOut}
              onChange={(e) => set("checkOut", e.target.value)}
            />
          )}
          <label>
            Room (free on these dates)
            <select
              required
              value={f.room}
              onChange={(e) => {
                const r = rooms.find((x) => x._id === e.target.value);
                setF((x) => ({
                  ...x,
                  room: e.target.value,
                  rate: r ? price(r) : x.rate,
                }));
              }}
            >
              {rooms.length ? (
                rooms.map((r) => (
                  <option key={r._id} value={r._id}>
                    {r.number} · {r.type} · good for {r.includedGuests ?? 2}
                  </option>
                ))
              ) : (
                <option value="">No rooms free</option>
              )}
            </select>
          </label>
          <Field
            label={short ? "Price" : "Rate per night"}
            type="number"
            min="0"
            required
            value={f.rate}
            onChange={(e) => set("rate", e.target.value)}
          />
          <Field
            label="Guests"
            type="number"
            min="1"
            max={rooms.find((r) => r._id === f.room)?.maxGuests || undefined}
            value={f.guests}
            onChange={(e) => set("guests", e.target.value)}
          />
          {(() => {
            const s = rooms.find((r) => r._id === f.room);
            if (!s) return null;
            const inc = s.includedGuests ?? 2,
              over = s.maxGuests > 0 && f.guests > s.maxGuests,
              x = short
                ? 0
                : Math.max(0, f.guests - inc) * (s.extraPerson || 0);
            return (
              <p
                className="hint w"
                style={{ margin: 0, color: over ? "var(--mt)" : undefined }}
              >
                {over
                  ? `This room fits up to ${s.maxGuests} guests.`
                  : `Good for ${inc} guest${inc === 1 ? "" : "s"}${s.extraPerson > 0 ? `, extra guest ${money(s.extraPerson)} per night` : ""}${s.maxGuests > 0 ? `, up to ${s.maxGuests}` : ""}.${x > 0 ? ` Extra guests: +${money(x)} per night.` : ""}`}
              </p>
            );
          })()}
          {!b && (
            <Field
              label="Advance paid"
              type="number"
              min="0"
              value={f.advance}
              onChange={(e) => set("advance", e.target.value)}
            />
          )}
          {!b && +f.advance > 0 && <PayFields v={f} set={set} />}
          <Field
            wide
            label="Notes"
            value={f.notes}
            onChange={(e) => set("notes", e.target.value)}
          />
          {b &&
            (() => {
              const { total, paid, bal } = calc(b);
              return (
                <div className="w sum" style={{ gridColumn: "1/-1" }}>
                  <b>Payments</b>
                  <span>
                    Total {money(total)} · Paid {money(paid)} · Balance{" "}
                    {money(Math.max(bal, 0))} · <b>{payStatus(b)?.[1]}</b>
                  </span>
                  {b.payments.map((p, i) => (
                    <span key={i} className="mute">
                      {when(p)}:{" "}
                      {p.amount < 0
                        ? "Refund " + money(-p.amount)
                        : money(p.amount)}{" "}
                      · {methodName(p.method)}
                      {p.reference ? " · " + p.reference : ""} ·{" "}
                      {p.staff || "staff"}
                    </span>
                  ))}
                  {!b.payments.length && (
                    <span className="mute">No payments recorded yet.</span>
                  )}
                  {bal !== 0 && (
                    <div>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => setPaying(true)}
                      >
                        {bal < 0 ? "Record refund" : "Take payment"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          {!b && (
            <label className="w chk">
              <input
                type="checkbox"
                checked={f.walkIn}
                onChange={(e) => set("walkIn", e.target.checked)}
              />{" "}
              Walk-in: check in now (stay must start today)
            </label>
          )}
        </div>
        <p className="err">{err}</p>
        <div className="acts">
          {b && canDelete(b) && (
            <button
              type="button"
              className="btn ghost"
              style={{ ...DELETE_BTN, marginRight: "auto" }}
              onClick={() => setDel(true)}
            >
              Delete
            </button>
          )}
          <button type="button" className="btn ghost" onClick={ctx.close}>
            Cancel
          </button>
          <button className="btn">Save booking</button>
        </div>
      </form>
      {paying && b && (
        <PayModal b={b} ctx={ctx} onClose={() => setPaying(false)} />
      )}
      {rcpt && (
        <ReceiptModal
          bid={rcpt.bid}
          pid={rcpt.pid}
          onClose={() => {
            ctx.close();
            ctx.bump();
          }}
        />
      )}
      {del && b && (
        <DeleteBooking b={b} ctx={ctx} onClose={() => setDel(false)} />
      )}
    </Modal>
  );
}

export function Checkout({ b, ctx }) {
  const [bill, setBill] = useState(),
    [c, setC] = useState(0),
    [v, setV] = useState({ method: "cash", reference: "" }),
    [done, setDone] = useState(null);
  useEffect(() => {
    api(`/bookings/${b._id}/bill`).then((x) => {
      setBill(x);
      setC(Math.max(x.balance, 0));
    });
  }, []);
  const go = async () => {
    try {
      const r = await api(`/bookings/${b._id}/check-out`, {
        method: "POST",
        body: { collect: +c, ...v },
      });
      ctx.toast(
        r.balance > 0
          ? `Checked out. Balance due ${money(r.balance)}.`
          : r.balance < 0
            ? `Checked out. Refund due ${money(-r.balance)}.`
            : "Checked out. Fully paid.",
        r.balance > 0,
      );
      if (r.payment) setDone(r.payment._id);
      else {
        ctx.close();
        ctx.bump();
      }
    } catch (e) {
      ctx.toast(e.message, true);
    }
  };
  if (done)
    return (
      <ReceiptModal
        bid={b._id}
        pid={done}
        onClose={() => {
          ctx.close();
          ctx.bump();
        }}
      />
    );
  return (
    <Modal title={"Check out " + b.guest} close={ctx.close}>
      {bill ? (
        <>
          <div className="sum">
            <span>
              {bill.hours
                ? `${bill.hours}-hour stay`
                : `${bill.nights} night${bill.nights > 1 ? "s" : ""} at ${money(b.rate + (b.extra || 0))}`}
            </span>
            <span>Already paid {money(bill.paid)}</span>
            <b>
              {bill.balance < 0
                ? "Refund due " + money(-bill.balance)
                : "Balance " + money(bill.balance)}
            </b>
          </div>
          {bill.balance > 0 && (
            <div className="f">
              <Field
                label="Collect now"
                type="number"
                min="0"
                max={bill.balance}
                value={c}
                onChange={(e) => setC(e.target.value)}
              />
              <PayFields
                v={v}
                set={(k, x) => setV((o) => ({ ...o, [k]: x }))}
              />
            </div>
          )}
          <div className="acts">
            <button className="btn ghost" onClick={ctx.close}>
              Go back
            </button>
            <button className="btn" onClick={go}>
              Check out
            </button>
          </div>
        </>
      ) : (
        <p className="mute">Loading...</p>
      )}
    </Modal>
  );
}

export function RoomModal({ r, ctx }) {
  const [paying, setPaying] = useState(false),
    [log, setLog] = useState([]);
  useEffect(() => {
    api(`/rooms/${r._id}/log`)
      .then(setLog)
      .catch(() => {});
  }, []);
  const flag = (f, msg) =>
    ctx.run(async () => {
      await api(`/rooms/${r._id}/flag`, { method: "PATCH", body: { flag: f } });
      ctx.close();
    }, msg);
  return (
    <Modal
      title={
        <>
          Room {r.number} <Pill s={r.status} />
        </>
      }
      close={ctx.close}
    >
      <p className="mute">
        {r.type} · {money(r.rate)} per night · good for {r.includedGuests ?? 2}
        {r.maxGuests > 0 ? `, up to ${r.maxGuests}` : ""}
        {r.extraPerson > 0
          ? ` · extra guest ${money(r.extraPerson)} per night`
          : ""}
      </p>
      {r.current && (
        <p>
          Guest: <b>{r.current.guest}</b>, leaving {fd(r.current.checkOut)}
        </p>
      )}
      {r.next && (
        <p>
          Next: <b>{r.next.guest}</b>, arriving {fd(r.next.checkIn)}
        </p>
      )}
      {r.status === "cleaning" &&
        r.last &&
        (() => {
          const ps = payStatus(r.last);
          return (
            <p>
              Last guest: <b>{r.last.guest}</b> <PayPill ps={ps} />{" "}
              {(owes(ps) || ps[0] === "overpaid") && (
                <button className="btn sm" onClick={() => setPaying(true)}>
                  {owes(ps) ? "Take payment" : "Record refund"}
                </button>
              )}
            </p>
          );
        })()}
      {paying && (
        <PayModal b={r.last} ctx={ctx} onClose={() => setPaying(false)} />
      )}
      {log.length > 0 && (
        <>
          <h3>Recent activity</h3>
          {log.slice(0, 5).map((e) => (
            <p
              key={e._id}
              className="mute"
              style={{ margin: "2px 0", fontSize: 12 }}
            >
              {when({ at: e.at })} · {e.action} · {e.by}
            </p>
          ))}
        </>
      )}
      <div className="acts">
        {r.status === "cleaning" && (
          <button className="btn" onClick={() => flag("", "Room is ready")}>
            Mark clean
          </button>
        )}
        {r.status === "maintenance" ? (
          <button className="btn" onClick={() => flag("", "Back in service")}>
            Back in service
          </button>
        ) : (
          r.status !== "occupied" && (
            <button
              className="btn ghost"
              onClick={() => flag("maintenance", "Room set to maintenance")}
            >
              Set maintenance
            </button>
          )
        )}
        {!["occupied", "maintenance"].includes(r.status) && (
          <button
            className="btn"
            onClick={() =>
              ctx.open({
                type: "booking",
                pre: { room: r._id, checkIn: today() },
              })
            }
          >
            Book this room
          </button>
        )}
        <button className="btn ghost" onClick={ctx.close}>
          Close
        </button>
      </div>
    </Modal>
  );
}

export function RoomForm({ r, ctx }) {
  const [f, setF] = useState(
    r
      ? {
          number: r.number,
          floor: r.floor,
          type: r.type,
          rate: r.rate,
          rate3: r.rate3 || 0,
          rate6: r.rate6 || 0,
          rate12: r.rate12 || 0,
          includedGuests: r.includedGuests ?? 2,
          extraPerson: r.extraPerson || 0,
          maxGuests: r.maxGuests || 0,
        }
      : {
          number: "",
          floor: 1,
          type: "Standard",
          rate: 1200,
          rate3: 0,
          rate6: 0,
          rate12: 0,
          includedGuests: 2,
          extraPerson: 0,
          maxGuests: 0,
        },
  );
  const [err, setErr] = useState(""),
    [ask, setAsk] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const done = (msg) => {
    ctx.close();
    ctx.toast(msg);
    ctx.bump();
  };
  const save = async (e) => {
    e.preventDefault();
    try {
      await api(r ? `/rooms/${r._id}` : "/rooms", {
        method: r ? "PUT" : "POST",
        body: {
          ...f,
          floor: +f.floor,
          rate: +f.rate,
          rate3: +f.rate3 || 0,
          rate6: +f.rate6 || 0,
          rate12: +f.rate12 || 0,
          includedGuests: +f.includedGuests || 2,
          extraPerson: +f.extraPerson || 0,
          maxGuests: +f.maxGuests || 0,
        },
      });
      done("Room saved");
    } catch (x) {
      setErr(x.message);
    }
  };
  const del = async () => {
    try {
      await api(`/rooms/${r._id}`, { method: "DELETE" });
      done("Room deleted");
    } catch (x) {
      setErr(x.message);
    }
  };
  return (
    <Modal title={r ? "Edit room" : "Add room"} close={ctx.close}>
      <form onSubmit={save}>
        <div className="f">
          <Field
            label="Room number"
            required
            value={f.number}
            onChange={(e) => set("number", e.target.value)}
          />
          <Field
            label="Floor"
            type="number"
            value={f.floor}
            onChange={(e) => set("floor", e.target.value)}
          />
          <Field
            label="Type"
            list="types"
            value={f.type}
            onChange={(e) => set("type", e.target.value)}
          />
          <datalist id="types">
            <option>Standard</option>
            <option>Deluxe</option>
            <option>Family</option>
          </datalist>
          <Field
            label="Rate per night"
            type="number"
            min="0"
            required
            value={f.rate}
            onChange={(e) => set("rate", e.target.value)}
          />
          <Field
            label="3-hour price"
            type="number"
            min="0"
            value={f.rate3}
            onChange={(e) => set("rate3", e.target.value)}
          />
          <Field
            label="6-hour price"
            type="number"
            min="0"
            value={f.rate6}
            onChange={(e) => set("rate6", e.target.value)}
          />
          <Field
            label="12-hour price"
            type="number"
            min="0"
            value={f.rate12}
            onChange={(e) => set("rate12", e.target.value)}
          />
          <Field
            label="Good for (guests covered by the price)"
            type="number"
            min="1"
            value={f.includedGuests}
            onChange={(e) => set("includedGuests", e.target.value)}
          />
          <Field
            label="Extra guest fee (per night)"
            type="number"
            min="0"
            value={f.extraPerson}
            onChange={(e) => set("extraPerson", e.target.value)}
          />
          <Field
            label="Maximum guests (0 = no limit)"
            type="number"
            min="0"
            value={f.maxGuests}
            onChange={(e) => set("maxGuests", e.target.value)}
          />
          <p className="mute w" style={{ margin: 0 }}>
            Short-stay prices: leave 0 if this room doesn't offer that length.
          </p>
        </div>
        <p className="err">{err}</p>
        <div className="acts">
          {r && (
            <button
              type="button"
              className="btn ghost"
              style={DELETE_BTN}
              onClick={() => setAsk(true)}
            >
              Delete room
            </button>
          )}
          <button type="button" className="btn ghost" onClick={ctx.close}>
            Cancel
          </button>
          <button className="btn">Save room</button>
        </div>
      </form>
      {ask && r && (
        <DeleteModal
          title={`Delete room ${r.number}?`}
          onConfirm={async () => {
            await api(`/rooms/${r._id}`, { method: "DELETE" });
            done("Room deleted");
          }}
          onClose={() => setAsk(false)}
        >
          <p className="mute">
            Room {r.number} ({r.type}) will be removed from the room list. Rooms
            that have any bookings cannot be deleted. Set them to maintenance
            instead.
          </p>
        </DeleteModal>
      )}
    </Modal>
  );
}
