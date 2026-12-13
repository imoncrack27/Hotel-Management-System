// Live check against a running server: sends 8 bookings for the same room and dates at the same moment.
// Exactly one should be accepted. Usage:  EMAIL=you@example.com PASSWORD=yourpassword node test/race.js
// (add BASE=https://your-site.onrender.com to test the online version)
const BASE = process.env.BASE || "http://localhost:5000";
const call = async (path, body, token) => {
  const res = await fetch(BASE + "/api" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
    },
    body: body && JSON.stringify(body),
  });
  return { ok: res.ok, data: await res.json() };
};
const { token } = (
  await call("/auth/login", {
    email: process.env.EMAIL,
    password: process.env.PASSWORD,
  })
).data;
const room = (await call("/rooms", null, token)).data.find(
  (r) => r.status !== "maintenance"
);
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const results = await Promise.all(
  Array.from({ length: 8 }, (_, i) =>
    call(
      "/bookings",
      {
        guest: "Race test " + i,
        room: room._id,
        checkIn: day(400),
        checkOut: day(401),
        guests: 1,
        rate: room.rate,
      },
      token
    )
  )
);
const ok = results.filter((r) => r.ok);
console.log(
  `${ok.length} accepted, ${
    results.length - ok.length
  } refused (expected 1 accepted, 7 refused)`
);
console.log(ok.length === 1 ? "PASS" : "FAIL");
for (const r of ok) await call(`/bookings/${r.data._id}/cancel`, {}, token); // remove the test booking
