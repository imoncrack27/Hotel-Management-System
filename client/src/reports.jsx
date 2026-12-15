import { useEffect, useState } from "react";
import { api, today, addDays, ymd, money, isOwner, download } from "./lib";

const css = `.rp-wrap{overflow-x:auto}.rp-tbl{width:100%;border-collapse:collapse}.rp-tbl th,.rp-tbl td{padding:8px 10px;border-top:1px solid var(--line);text-align:left}
.rp-tbl th{font-size:12px;color:var(--mute);border-top:0}.rp-tbl .n{text-align:right;white-space:nowrap}
.rp-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}.rp-note{font-size:12px;color:var(--mute);margin:0}
@media(max-width:640px){.rp-tbl thead{display:none}.rp-tbl,.rp-tbl tbody,.rp-tbl tr{display:block;width:100%}.rp-tbl tr{border:1px solid var(--line);border-radius:12px;margin:8px 0;padding:6px 12px}.rp-tbl td{display:flex;justify-content:space-between;gap:12px;border:0;padding:5px 0;text-align:right}.rp-tbl td::before{content:attr(data-label);color:var(--mute);font-weight:600;text-align:left}}`;
const dayName = (d) =>
  new Date((d.length === 7 ? d + "-01" : d) + "T00:00:00").toLocaleDateString(
    "en",
    d.length === 7
      ? { month: "short", year: "2-digit" }
      : { day: "numeric", month: "short" },
  );
const first = (y, m) => ymd(new Date(y, m, 1)),
  last = (y, m) => ymd(new Date(y, m + 1, 0));

function Bars({ data }) {
  const max = Math.max(1, ...data.map((d) => d.amount));
  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          gap: 3,
          height: 140,
          borderBottom: "1px solid var(--line)",
        }}
      >
        {data.map((d) => (
          <div
            key={d.date}
            title={`${dayName(d.date)}: ${money(d.amount)}`}
            style={{
              flex: 1,
              minWidth: 3,
              height: Math.max(2, (Math.max(d.amount, 0) / max) * 100) + "%",
              background: "var(--pri)",
              borderRadius: "3px 3px 0 0",
            }}
          />
        ))}
      </div>
      <div
        style={{ display: "flex", justifyContent: "space-between" }}
        className="rp-note"
      >
        <span>{dayName(data[0].date)}</span>
        <span>Highest {money(max)}</span>
        <span>{dayName(data[data.length - 1].date)}</span>
      </div>
    </>
  );
}
function HBars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.amount));
  return rows.length ? (
    rows.map((r) => (
      <div key={r.name} style={{ margin: "8px 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span>{r.name}</span>
          <b>{money(r.amount)}</b>
        </div>
        <div style={{ background: "var(--line)", borderRadius: 6, height: 8 }}>
          <div
            style={{
              width: (Math.max(r.amount, 0) / max) * 100 + "%",
              height: "100%",
              background: "var(--pri)",
              borderRadius: 6,
            }}
          />
        </div>
      </div>
    ))
  ) : (
    <p className="mute">No payments in this period.</p>
  );
}
const Table = ({ head, rows }) =>
  rows.length ? (
    <div className="rp-wrap">
      <table className="rp-tbl">
        <thead>
          <tr>
            {head.map(([h, right]) => (
              <th key={h} className={right ? "n" : ""}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td
                  key={j}
                  data-label={head[j][0]}
                  className={head[j][1] ? "n" : ""}
                >
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="mute">Nothing to show for this period.</p>
  );

export function ReportsView({ ctx }) {
  const t = today(),
    [from, setFrom] = useState(t.slice(0, 8) + "01"),
    [to, setTo] = useState(t);
  const [rep, setRep] = useState(null),
    [busy, setBusy] = useState(true),
    [err, setErr] = useState(""),
    [dl, setDl] = useState("");
  useEffect(() => {
    if (!isOwner() || !from || !to) return;
    setBusy(true);
    setErr("");
    api(`/reports?from=${from}&to=${to}`)
      .then(setRep)
      .catch((e) => {
        setErr(e.message);
        setRep(null);
      })
      .finally(() => setBusy(false));
  }, [from, to, ctx.tick]);
  const [gone, setGone] = useState([]);
  useEffect(() => {
    if (isOwner())
      api("/deleted")
        .then(setGone)
        .catch(() => {});
  }, [ctx.tick]);
  if (!isOwner())
    return (
      <div className="card">
        <h2>Reports</h2>
        <p className="mute">Reports are only available to the owner account.</p>
      </div>
    );

  const [y, m] = t.split("-").map(Number);
  const presets = [
    ["Today", t, t],
    ["Yesterday", addDays(t, -1), addDays(t, -1)],
    ["This month", first(y, m - 1), t],
    ["Last month", first(y, m - 2), last(y, m - 2)],
  ];
  const get = async (kind) => {
    setDl(kind);
    try {
      await download(
        `/export/${kind}.xlsx?from=${from}&to=${to}`,
        `jade-mountain-${kind}_${from}_to_${to}.xlsx`,
      );
      ctx.toast("Excel file downloaded");
    } catch (e) {
      ctx.toast(e.message, true);
    }
    setDl("");
  };
  const days = rep?.revenue.byDay || [],
    series =
      days.length > 62
        ? Object.entries(
            days.reduce(
              (a, d) => (
                (a[d.date.slice(0, 7)] =
                  (a[d.date.slice(0, 7)] || 0) + d.amount),
                a
              ),
              {},
            ),
          ).map(([date, amount]) => ({ date, amount }))
        : days;
  const v = rep?.revenue,
    c = rep?.counts,
    o = rep?.occupancy,
    out = rep?.outstanding;

  return (
    <>
      <style>{css}</style>
      <div className="card">
        <div className="bar">
          <h2>{from === to ? "Daily report" : "Report"}</h2>
          <div className="acts" style={{ margin: 0 }}>
            {[
              ["report", "Download report"],
              ["reservations", "Reservations"],
              ["payments", "Payments"],
            ].map(([k, l]) => (
              <button
                key={k}
                className="btn sm ghost"
                disabled={!!dl}
                onClick={() => get(k)}
              >
                {dl === k ? "Preparing..." : l + " (Excel)"}
              </button>
            ))}
          </div>
        </div>
        <div className="chips">
          {presets.map(([l, a, b]) => (
            <button
              key={l}
              className={"chip" + (from === a && to === b ? " on" : "")}
              onClick={() => {
                setFrom(a);
                setTo(b);
              }}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="f" style={{ marginTop: 10 }}>
          <label>
            From
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
      </div>
      {err && (
        <div className="card">
          <p className="err">{err}</p>
        </div>
      )}
      {busy && !rep && (
        <p className="mute" style={{ color: "#fff" }}>
          Loading report...
        </p>
      )}
      {rep && (
        <div style={{ opacity: busy ? 0.6 : 1 }}>
          <div className="stats">
            <div className="card stat">
              <span>Payments collected</span>
              <b>{money(v.net)}</b>
              <small className="rp-note">
                {money(v.gross)} received, {money(v.refunds)} refunded
              </small>
            </div>
            <div className="card stat">
              <span>Room occupancy</span>
              <b>{o.rate}%</b>
              <small className="rp-note">
                {o.roomNights} of {o.available} room-nights
              </small>
            </div>
            <div className="card stat">
              <span>Check-ins</span>
              <b>{c.checkIns}</b>
            </div>
            <div className="card stat">
              <span>Check-outs</span>
              <b>{c.checkOuts}</b>
            </div>
          </div>
          <div className="stats">
            <div className="card stat">
              <span>New reservations</span>
              <b>{c.reservations}</b>
            </div>
            <div className="card stat">
              <span>Walk-in bookings</span>
              <b>{c.walkIns}</b>
            </div>
            <div className="card stat">
              <span>Total bookings</span>
              <b>{c.bookings}</b>
              <small className="rp-note">
                {c.cancelled} cancelled or no-show
              </small>
            </div>
            <div className="card stat">
              <span>Outstanding balances</span>
              <b>{money(out.total)}</b>
              <small className="rp-note">
                {out.count} guest{out.count === 1 ? "" : "s"}
              </small>
            </div>
          </div>
          <div className="card">
            <h2>Payments per {days.length > 62 ? "month" : "day"}</h2>
            <Bars data={series} />
          </div>
          <div className="rp-cols">
            <div className="card">
              <h2>By room type</h2>
              <HBars rows={v.byType} />
              <Table
                head={[["Room type"], ["Payments", 1], ["Collected", 1]]}
                rows={v.byType.map((x) => [x.name, x.count, money(x.amount)])}
              />
            </div>
            <div className="card">
              <h2>By payment method</h2>
              <HBars rows={v.byMethod} />
            </div>
          </div>
          <div className="card">
            <h2>Outstanding balances</h2>
            <p className="rp-note" style={{ marginBottom: 6 }}>
              Guests who have checked in and still owe money, as of now.
            </p>
            <Table
              head={[
                ["Guest"],
                ["Room"],
                ["Stay"],
                ["Total", 1],
                ["Paid", 1],
                ["Balance", 1],
              ]}
              rows={out.items.map((i) => [
                i.guest,
                i.room,
                `${i.checkIn} to ${i.checkOut}`,
                money(i.total),
                money(i.paid),
                <b key="b">{money(i.balance)}</b>,
              ])}
            />
          </div>
        </div>
      )}
      {gone.length > 0 && (
        <div className="card">
          <h2>Deleted records</h2>
          <p className="rp-note" style={{ marginBottom: 6 }}>
            Records removed as mistakes or duplicates. This list keeps a trace
            of every deletion.
          </p>
          <Table
            head={[["When"], ["By"], ["Record"], ["Payments", 1], ["Reason"]]}
            rows={gone.map((g) => [
              new Date(g.at).toLocaleString("en-PH", {
                timeZone: "Asia/Manila",
                day: "numeric",
                month: "short",
                hour: "numeric",
                minute: "2-digit",
              }),
              g.by,
              `${g.kind === "room" ? "Room: " : ""}${g.summary}`,
              g.paid ? money(g.paid) : "",
              g.reason || "",
            ])}
          />
        </div>
      )}
    </>
  );
}
