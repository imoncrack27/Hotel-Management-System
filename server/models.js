import mongoose from "mongoose";
const { Schema, model } = mongoose;

// Dates are stored as 'YYYY-MM-DD' strings. A stay occupies [checkIn, checkOut),
// so one guest can leave and another arrive on the same day.
export const User = model(
  "User",
  new Schema(
    {
      name: String,
      email: { type: String, unique: true, lowercase: true },
      password: String,
      role: { type: String, enum: ["owner", "staff"], default: "owner" }, // accounts made before roles existed are owners
    },
    { timestamps: true },
  ),
);

export const Room = model(
  "Room",
  new Schema({
    number: { type: String, required: true, unique: true },
    floor: { type: Number, default: 1 },
    type: { type: String, default: "Standard" },
    rate: { type: Number, required: true, min: 0 },
    rate3: { type: Number, default: 0, min: 0 }, // short-stay prices; 0 = not offered
    rate6: { type: Number, default: 0, min: 0 },
    rate12: { type: Number, default: 0, min: 0 },
    lockToken: String, // short lease used to book one room at a time
    lockUntil: Date,
    statusBy: String, // who last changed the room's status, and when
    statusAt: Date,
    includedGuests: { type: Number, default: 2, min: 1 },
    maxGuests: { type: Number, default: 0, min: 0 }, // most guests the room can hold; 0 = no limit set   // guests covered by the room price
    extraPerson: { type: Number, default: 0, min: 0 }, // fee per extra guest, per night
    flag: { type: String, enum: ["", "cleaning", "maintenance"], default: "" },
  }),
);

export const Booking = model(
  "Booking",
  new Schema(
    {
      guest: { type: String, required: true, trim: true },
      phone: String,
      room: { type: Schema.Types.ObjectId, ref: "Room", required: true },
      checkIn: { type: String, required: true },
      checkOut: { type: String, required: true },
      guests: { type: Number, default: 1, min: 1 },
      extra: { type: Number, default: 0 }, // extra-guest charge per night, worked out when booked
      kind: { type: String, enum: ["night", "short"], default: "night" },
      startTime: String, // short stays: 'HH:MM'
      hours: Number, // short stays: 3, 6 or 12
      rate: { type: Number, required: true, min: 0 },
      payments: [
        {
          date: String,
          at: Date,
          amount: Number,
          method: String,
          reference: String,
          staff: String,
          receiptNo: String,
        },
      ], // one row per payment; refunds are negative
      retained: { type: Boolean, default: false },
      walkIn: { type: Boolean, default: false },
      checkedInAt: Date,
      checkedOutAt: Date, // cancelled / no-show: advance payment kept
      status: {
        type: String,
        enum: ["reserved", "checked_in", "checked_out", "cancelled", "no_show"],
        default: "reserved",
      },
      notes: String,
    },
    { timestamps: true },
  ),
);

// Receipt numbers: JMV-000001, JMV-000002, ...
export const Counter = model(
  "Counter",
  new Schema({ _id: String, seq: { type: Number, default: 0 } }),
);

// Housekeeping history: every time a room is checked into, cleaned, or sent to maintenance.
export const RoomLog = model(
  "RoomLog",
  new Schema({
    room: { type: Schema.Types.ObjectId, ref: "Room", index: true },
    action: String,
    to: String,
    by: String,
    at: { type: Date, default: Date.now },
  }),
);

// Every deletion leaves a short entry (who, when, why, and what the record held), so nothing disappears untraceably.
export const DeletionLog = model(
  "DeletionLog",
  new Schema({
    kind: String,
    by: String,
    reason: String,
    at: { type: Date, default: Date.now },
    summary: String,
    status: String,
    total: Number,
    paid: Number,
    payments: [
      {
        date: String,
        amount: Number,
        method: String,
        receiptNo: String,
        staff: String,
      },
    ],
  }),
);
