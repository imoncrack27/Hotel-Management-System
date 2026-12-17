// After changing a room's capacity or extra-guest fee, bookings that are still active keep the extra charge they were saved with.
// This lists any that no longer match the room's settings. Nothing changes unless you add --apply.
//   node recalc-extra.js            (preview)
//   node recalc-extra.js --apply    (save the corrected charges)
// Finished stays (checked out) and cancelled bookings are never touched.
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import { Booking } from "./models.js";
import { _t } from "./routes.js";

dotenv.config({
  path: path.join(path.dirname(fileURLToPath(import.meta.url)), ".env"),
});
const apply = process.argv.includes("--apply");
await mongoose.connect(
  process.env.MONGO_URI || "mongodb://127.0.0.1:27017/lodgedesk",
);
let changed = 0;
for (const b of await Booking.find({
  status: { $in: ["reserved", "checked_in"] },
  kind: { $ne: "short" },
}).populate("room")) {
  const e = _t.extraFor(b.room, b);
  if ((b.extra || 0) === e) continue;
  changed++;
  console.log(
    `${b.guest} (room ${b.room.number}, ${b.checkIn} to ${b.checkOut}, ${b.guests} guests): extra per night ${b.extra || 0} -> ${e}`,
  );
  if (apply) {
    b.extra = e;
    await b.save();
  }
}
console.log(
  !changed
    ? "All active bookings already match the room settings."
    : apply
      ? `Updated ${changed} booking(s).`
      : `${changed} booking(s) would change. Run again with --apply to save them.`,
);
process.exit(0);
