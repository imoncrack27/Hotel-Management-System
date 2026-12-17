import { useEffect, useState } from "react";
import { api, today, ymd, money, LABEL, isOwner } from "./lib";
import { Pill, List, payStatus, owes } from "./parts";

const useLoad = (path, ctx, deps = []) => {
  const [data, setData] = useState();
  useEffect(() => {
    api(path)
      .then(setData)
      .catch((e) => ctx.toast(e.message, true));
  }, [path, ctx.tick, ...deps]);
  return data;
};

export function Dashboard({ ctx }) {
  const d = useLoad("/dashboard", ctx),
    rooms = useLoad("/rooms", ctx) || [];
  const [st, setSt] = useState("all"),
    [q, setQ] = useState("");
  if (!d) return <p className="mute">Loading...</p>;
  const shown = rooms.filter(
    (r) =>
      (st === "all" || r.status === st) &&
      `${r.number} ${r.type} ${(r.current || r.next || {}).guest || ""}`
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const groups = [...new Set(rooms.map((r) => r.type))];
  return (
    <>
      <div className="stats">
        <div className="card stat">
          <span>Money collected today</span>
          <b>{money(d.revenue)}</b>
          <small style={{ fontSize: 12, color: "var(--mute)", marginTop: 2 }}>
            {(d.revenueDetail?.byMethod || [])
              .filter((x) => x.amount)
              .map((x) => `${x.name} ${money(x.amount)}`)
              .join(" · ") || "No payments yet today"}
          </small>
          {d.revenueDetail?.refunds > 0 && (
            <small style={{ fontSize: 12, color: "var(--mute)" }}>
              after {money(d.revenueDetail.refunds)} refunded
            </small>
          )}
        </div>
        <div className="card stat">
          <span>Guests arriving today</span>
          <b>{d.arrivals.length}</b>
        </div>
        <div className="card stat">
          <span>Guests leaving today</span>
          <b>{d.departures.length}</b>
        </div>
        <div className="card stat">
          <span>Rooms in use</span>
          <b>{d.occupancy}%</b>
        </div>
      </div>
      <div className="two">
        <div className="card">
          <h2>Arriving today</h2>
          <List items={d.arrivals} ctx={ctx} />
        </div>
        <div className="card">
          <h2>Departing today</h2>
          <List items={d.departures} ctx={ctx} />
        </div>
      </div>
      <div className="two">
        <div className="card">
          <h2>Arriving tomorrow</h2>
          <List items={d.tomorrow || []} ctx={ctx} />
        </div>
        {d.attention?.length > 0 && (
          <div className="card">
            <h2>Needs attention</h2>
            <p className="mute" style={{ margin: "0 0 6px" }}>
              Guests who never arrived, and guests past their check-out day.
            </p>
            <List items={d.attention} ctx={ctx} />
          </div>
        )}
      </div>
      <div className="card">
        <div className="bar">
          <h2>Room status</h2>
          <input
            placeholder="Find a room or guest"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <p className="hint">
          Tap a room to see its guest, mark it clean, or book it.
        </p>
        <div className="chips">
          {[
            ["all", "All rooms", d.totalRooms],
            ...Object.entries(d.counts).map(([k, n]) => [k, LABEL[k], n]),
          ].map(([k, l, n]) => (
            <button
              key={k}
              className={"chip" + (st === k ? " on" : "")}
              onClick={() => setSt(k)}
            >
              {l}
              <b>{n}</b>
            </button>
          ))}
        </div>
        {groups.map((f) => {
          const rs = shown.filter((r) => r.type === f);
          return (
            rs.length > 0 && (
              <div key={f}>
                <h3 className="fl">{f}</h3>
                <div className="rooms">
                  {rs.map((r) => {
                    const t = (b) => {
                      const s = payStatus(b);
                      return s ? " · " + s[1] : "";
                    };
                    const g = r.current
                      ? `${r.current.guest}, out ${r.current.checkOut}${t(r.current)}`
                      : r.status === "cleaning" && r.last
                        ? `Left: ${r.last.guest}${t(r.last)}`
                        : r.next
                          ? `Next: ${r.next.guest}, ${r.next.checkIn}${t(r.next)}`
                          : "No upcoming booking";
                    return (
                      <button
                        key={r._id}
                        className="room"
                        data-s={r.status}
                        onClick={() => ctx.open({ type: "room", r })}
                      >
                        <div className="rno">{r.number}</div>
                        <Pill s={r.status} />
                        <div className="rt">
                          {r.type} · {money(r.rate)}
                        </div>
                        <div className="hint" style={{ margin: 0 }}>
                          Good for {r.includedGuests ?? 2}
                          {r.extraPerson > 0
                            ? ` · +${money(r.extraPerson)} extra guest`
                            : ""}
                        </div>
                        <div className="rl">{g}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )
          );
        })}
        {!shown.length && (
          <p className="mute">No rooms match. Clear the filter or search.</p>
        )}
      </div>
    </>
  );
}

export function CalendarView({ ctx }) {
  const [mo, setMo] = useState(new Date()),
    [sel, setSel] = useState(today());
  const y = mo.getFullYear(),
    m = mo.getMonth();
  const pick = (s) => {
    setSel(s);
    if (window.innerWidth < 820)
      setTimeout(
        () =>
          document
            .getElementById("day-detail")
            ?.scrollIntoView({ behavior: "smooth", block: "start" }),
        60,
      );
  };
  const bks =
    useLoad(
      `/bookings?status=reserved,checked_in,checked_out&from=${ymd(new Date(y, m, 1))}&to=${ymd(new Date(y, m + 1, 1))}`,
      ctx,
    ) || [];
  const N =
    (useLoad("/rooms", ctx) || []).filter((r) => r.status !== "maintenance")
      .length || 1;
  const days = Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) =>
    ymd(new Date(y, m, i + 1)),
  );
  const arr = bks.filter((b) => b.checkIn === sel),
    dep = bks.filter((b) => b.checkOut === sel && b.kind !== "short"),
    stay = bks.filter((b) => b.checkIn < sel && sel < b.checkOut);
  return (
    <div className="calwrap">
      <div className="card">
        <div className="bar">
          <h2>
            {mo.toLocaleDateString("en", { month: "long", year: "numeric" })}
          </h2>
          <div className="acts">
            <button
              className="btn sm ghost"
              onClick={() => setMo(new Date(y, m - 1, 1))}
            >
              Prev
            </button>
            <button
              className="btn sm ghost"
              onClick={() => {
                setMo(new Date());
                setSel(today());
              }}
            >
              Today
            </button>
            <button
              className="btn sm ghost"
              onClick={() => setMo(new Date(y, m + 1, 1))}
            >
              Next
            </button>
          </div>
        </div>
        <p className="hint legend">
          <em className="a">↓ arriving</em>
          <em className="o">↑ leaving</em>
          <span>
            The bar shows how many rooms are booked. Tap a day for details.
          </span>
        </p>
        <div className="cal">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d} className="h">
              {d}
            </div>
          ))}
          {Array.from({ length: new Date(y, m, 1).getDay() }, (_, i) => (
            <i key={"e" + i} />
          ))}
          {days.map((s, i) => {
            const a = bks.filter((b) => b.checkIn === s).length,
              o = bks.filter(
                (b) => b.checkOut === s && b.kind !== "short",
              ).length,
              n = new Set(
                bks
                  .filter(
                    (b) =>
                      (b.checkIn <= s && s < b.checkOut) ||
                      (b.kind === "short" && b.checkIn === s),
                  )
                  .map((b) => b.room?._id),
              ).size;
            return (
              <button
                key={s}
                className={
                  "day" +
                  (s === today() ? " td" : "") +
                  (s === sel ? " sel" : "")
                }
                onClick={() => pick(s)}
                aria-label={`${s}: ${a} arriving, ${o} leaving, ${n} of ${N} rooms booked`}
              >
                <b>{i + 1}</b>
                <div className="tags">
                  {a > 0 && <em className="a">↓{a}</em>}
                  {o > 0 && <em className="o">↑{o}</em>}
                </div>
                <span className="occ">
                  <i
                    style={{
                      width: Math.min(100, Math.round((n / N) * 100)) + "%",
                    }}
                  />
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="card" id="day-detail">
        {" "}
        <div className="bar">
          <h2>
            {new Date(sel + "T00:00:00").toLocaleDateString("en", {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </h2>
          <button
            className="btn sm"
            onClick={() => ctx.open({ type: "booking", pre: { checkIn: sel } })}
          >
            + Book this date
          </button>
        </div>
        <h3>Checking in ({arr.length})</h3>
        <List items={arr} ctx={ctx} cal />
        <h3>Checking out ({dep.length})</h3>
        <List items={dep} ctx={ctx} cal />
        <h3>Staying over ({stay.length})</h3>
        <List items={stay} ctx={ctx} cal />
      </div>
    </div>
  );
}

export function Reservations({ ctx }) {
  const [f, setF] = useState("reserved"),
    [q, setQ] = useState("");
  const raw =
    useLoad(
      `/bookings?${f ? "status=" + (f === "due" ? "reserved,checked_in,checked_out" : f) + "&" : ""}q=${encodeURIComponent(q)}`,
      ctx,
    ) || [];
  const l = f === "due" ? raw.filter((b) => owes(payStatus(b))) : raw;
  return (
    <div className="card">
      <div className="bar">
        <h2>Reservations</h2>
        <input
          placeholder="Search by guest name or phone"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="chips">
        {[
          ["reserved", "Upcoming"],
          ["checked_in", "In-house"],
          ["checked_out", "Past stays"],
          ["due", "Balance due"],
          ["cancelled,no_show", "Cancelled / no-show"],
          ["", "All"],
        ].map(([k, label]) => (
          <button
            key={k}
            className={"chip" + (f === k ? " on" : "")}
            onClick={() => setF(k)}
          >
            {label}
          </button>
        ))}
      </div>
      <List items={l} ctx={ctx} />
    </div>
  );
}

export function RoomsView({ ctx }) {
  const rooms = useLoad("/rooms", ctx) || [];
  return (
    <div className="card">
      <div className="bar">
        <h2>Manage rooms</h2>
        {isOwner() && (
          <button
            className="btn"
            onClick={() => ctx.open({ type: "roomform" })}
          >
            + Add room
          </button>
        )}
      </div>
      {rooms.map((r) => (
        <div className="row" key={r._id}>
          <div className="rn">{r.number}</div>
          <div className="rm">
            <b>{r.type}</b>
            <span>
              Good for {r.includedGuests ?? 2}
              {r.maxGuests > 0 ? `, up to ${r.maxGuests}` : ""} ·{" "}
              {money(r.rate)} per night
              {r.extraPerson > 0
                ? ` · extra guest ${money(r.extraPerson)}`
                : ""}
              {r.statusBy
                ? ` · updated by ${r.statusBy}, ${new Date(r.statusAt).toLocaleString("en-PH", { timeZone: "Asia/Manila", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`
                : ""}
            </span>
          </div>
          <div className="pills">
            <Pill s={r.status} />
          </div>
          <div className="acts">
            {r.status === "cleaning" && (
              <button
                className="btn sm"
                onClick={() =>
                  ctx.run(
                    () =>
                      api(`/rooms/${r._id}/flag`, {
                        method: "PATCH",
                        body: { flag: "" },
                      }),
                    "Room is ready",
                  )
                }
              >
                Mark clean
              </button>
            )}
            <button
              className="btn sm ghost"
              onClick={() => ctx.open({ type: "room", r })}
            >
              Status
            </button>
            {isOwner() && (
              <button
                className="btn sm ghost"
                onClick={() => ctx.open({ type: "roomform", r })}
              >
                Edit
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
