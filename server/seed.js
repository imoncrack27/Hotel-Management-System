import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User, Room } from "./models.js";
import { LODGE_ROOMS } from "./rooms.js";

try {
  await mongoose.connect(process.env.MONGO_URI);

  // Find existing owner instead of searching by the new email
  let owner = await User.findOne({ role: "owner" });

  const ownerEmail = (process.env.ADMIN_EMAIL || "admin@jmv.com")
    .toLowerCase()
    .trim();

  const ownerPassword = process.env.ADMIN_PASSWORD;

  if (!ownerPassword) {
    throw new Error("ADMIN_PASSWORD is missing from .env");
  }

  if (!owner) {
    owner = new User();
  }

  owner.name = "JMV Owner";
  owner.email = ownerEmail;
  owner.password = await bcrypt.hash(ownerPassword, 10);
  owner.role = "owner";

  await owner.save();

  // Find existing staff account
  const staffEmail = (process.env.STAFF_EMAIL || "staff@jmv.com")
    .toLowerCase()
    .trim();

  const staffPassword = process.env.STAFF_PASSWORD;

  if (!staffPassword) {
    throw new Error("STAFF_PASSWORD is missing from .env");
  }

  let staff = await User.findOne({ role: "staff" });

  if (!staff) {
    staff = new User();
  }

  staff.name = "JMV Staff";
  staff.email = staffEmail;
  staff.password = await bcrypt.hash(staffPassword, 10);
  staff.role = "staff";

  await staff.save();

  // Preserve existing rooms
  if (!(await Room.countDocuments())) {
    await Room.insertMany(LODGE_ROOMS);
  }

  console.log("Seed completed successfully!");
  console.log("Owner:", owner.email);
  console.log("Staff:", staff.email);
} catch (error) {
  console.error("Seed failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
