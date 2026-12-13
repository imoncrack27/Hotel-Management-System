// Create or update a login.  Usage:  node add-staff.js "Full Name" email password [owner|staff]
// "owner" can see reports, exports, backups and manage rooms and prices. "staff" can run the front desk.
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User } from "./models.js";

dotenv.config({
  path: path.join(path.dirname(fileURLToPath(import.meta.url)), ".env"),
});
const [name, email, password, role = "staff"] = process.argv.slice(2);
if (
  !name ||
  !email ||
  !password ||
  password.length < 8 ||
  !["owner", "staff"].includes(role)
) {
  console.error(
    'Usage: node add-staff.js "Full Name" email password [owner|staff]   (password: at least 8 characters)'
  );
  process.exit(1);
}
await mongoose.connect(
  process.env.MONGO_URI || "mongodb://127.0.0.1:27017/lodgedesk"
);
await User.updateOne(
  { email: email.toLowerCase() },
  { name, role, password: await bcrypt.hash(password, 10) },
  { upsert: true }
);
console.log(`Saved ${role} account for ${name} (${email.toLowerCase()}).`);
process.exit(0);
