const KEY = "lodgedesk_token";
const BASE = import.meta.env.VITE_API_URL || ""; // set this when the API is hosted elsewhere
export const CUR = "₱";
export const getToken = () => localStorage.getItem(KEY);
export const setToken = (t) =>
  t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY);

export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(BASE + "/api" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + getToken(),
    },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/auth/login") {
    setToken();
    location.reload();
  }
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

export const ymd = (d) => d.toLocaleDateString("en-CA");
export const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }); // lodge date, whatever the device's clock says
export const addDays = (s, n) => {
  const d = new Date(s + "T00:00:00");
  d.setDate(d.getDate() + n);
  return ymd(d);
};
export const fd = (s) =>
  new Date(s + "T00:00:00").toLocaleDateString("en", {
    day: "numeric",
    month: "short",
  });
export const money = (n) => {
  const v = Math.round(n || 0);
  return (v < 0 ? "-" : "") + CUR + Math.abs(v).toLocaleString("en");
};
export const nights = (b) =>
  Math.round((Date.parse(b.checkOut) - Date.parse(b.checkIn)) / 864e5);
export const LABEL = {
  available: "Available",
  reserved: "Reserved",
  occupied: "Occupied",
  cleaning: "Cleaning",
  maintenance: "Maintenance",
  checked_in: "Checked in",
  checked_out: "Checked out",
  cancelled: "Cancelled",
  no_show: "No-show",
};

// Who is logged in (read from the login token) and what they may open. The server enforces the same rules.
export const getUser = () => {
  try {
    return JSON.parse(
      atob(getToken().split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
  } catch {
    return {};
  }
};
export const isOwner = () => {
  const u = getUser();
  return !u.role || u.role === "owner";
};
// Download a file from the API (the login token is sent in a header, never in the web address).
export async function download(path, filename) {
  const res = await fetch(BASE + "/api" + path, {
    headers: { Authorization: "Bearer " + getToken() },
  });
  if (!res.ok)
    throw new Error(
      (await res.json().catch(() => ({}))).error || "The download failed.",
    );
  const url = URL.createObjectURL(await res.blob()),
    a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
