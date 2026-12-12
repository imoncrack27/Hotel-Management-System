# Jade Mountain View: Lodge Front Desk (LodgeDesk)

A staff-only booking app for a lodge: room status, advance reservations, overnight and short stays, check-in and check-out, a calendar, and data backups. It can be installed on phones as a home-screen app.

**Stack:** MongoDB, Express, React (Vite), Node.js. Staff log in with JWT. There is no public sign-up.

## Features

- **Dashboard:** revenue today, arrivals due, departures due, occupancy, and a room grid grouped by house with status filters and search.
- **Room status:** Available, Reserved, Occupied, Cleaning (set automatically after check-out) and Maintenance.
- **Reservations:** overnight stays and short stays (3, 6 or 12 hours), walk-ins, advance payments, edit, cancel, check-in and check-out with a bill. Double-booking is blocked on the server.
- **Calendar:** month view with rooms booked per day, arrivals and departures, and a day detail panel.
- **Extra guests:** each room has a number of included guests and a per-night fee for each extra guest.
- **Rooms:** add and edit rooms, prices, short-stay prices and extra-guest fees.
- **Backup:** download all rooms, bookings and payments as one file, and restore it with a command.
- **Phone app:** installable on Android, iPhone and PC (see below).

## The lodge's rooms

| House          | Rooms      | Price per night | Extra guest (per night) |
| -------------- | ---------- | --------------- | ----------------------- |
| Guest House    | GH1 to GH6 | ₱999            | ₱300                    |
| A House        | AH1 to AH6 | ₱1,500          | none                    |
| Mountain Suite | MS1, MS2   | ₱3,500          | ₱500                    |

Each room price covers 2 guests (change it per room under **Rooms > Edit**). The rooms are defined in `server/rooms.js`. Short-stay prices are set per room in the app, and 0 means that length isn't offered.

## Project structure

```
lodgedesk/
  package.json          build + start commands for hosting
  .gitignore
  server/
    index.js            Express app (also serves the built client in production)
    auth.js             login and token check
    models.js           User, Room, Booking
    routes.js           rooms, bookings, dashboard, backup
    seed.js             creates the staff login (and the rooms if there are none)
    rooms.js            the lodge's room list
    setup-rooms.js      adds or updates the rooms in an existing database
    restore.js          loads a backup file
    .env                your settings (never commit this)
  client/
    index.html
    vite.config.js      dev server, forwards /api to port 5000
    public/             logo.png, favicon.png, manifest.webmanifest, sw.js, icons/
    src/                App.jsx, parts.jsx, views.jsx, Backup.jsx, lib.js, styles.css, main.jsx
```

## Run it on your computer

You need Node.js 18 or newer, and MongoDB (installed locally, or a free MongoDB Atlas database).

1. Create `server/.env`:

   ```
   MONGO_URI=mongodb://127.0.0.1:27017/lodgedesk
   JWT_SECRET=a-long-random-string
   PORT=5000
   CLIENT_URL=http://localhost:5173
   ADMIN_EMAIL=you@example.com
   ADMIN_PASSWORD=a-strong-password
   ```

   Generate a secret with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

2. Install, then create the staff login and the rooms:

   ```bash
   cd server
   npm install
   npm run seed
   ```

   If the database already has old sample rooms, run `node setup-rooms.js` to replace them with the lodge's rooms. It never removes a room that has bookings.

3. Start both parts, in two terminals:

   ```bash
   cd server && npm run dev      # API on http://localhost:5000
   cd client && npm install && npm run dev   # app on http://localhost:5173
   ```

To run the built version, as the live site does, go to the top folder and run `npm run build` and then `npm start`, then open http://localhost:5000.

## Settings (.env)

| Variable                        | Purpose                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------- |
| `MONGO_URI`                     | database connection string                                                      |
| `JWT_SECRET`                    | signs login tokens. Use a different one locally and online                      |
| `PORT`                          | server port (hosts set this themselves)                                         |
| `CLIENT_URL`                    | dev address allowed to call the API                                             |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | used by `npm run seed`                                                          |
| `TZ`                            | your time zone name, such as `Asia/Manila`. Needed online so "today" is correct |
| `CHECKIN_TIME`, `CHECKOUT_TIME` | overnight stay times (24-hour). Defaults: `14:00` and `12:00`                   |

The currency symbol is `CUR` in `client/src/lib.js`.

## How bookings work

- **Overnight stays** run from check-in time on the arrival day to check-out time on the departure day. Price is nights x (room rate + extra-guest fee).
- **Short stays** run from a start time for 3, 6 or 12 hours at a fixed price per room. They are checked against other bookings by exact time, so a short stay can fit between two overnight guests.
- **Early check-out** bills only the nights used and frees the room for the rest.
- **Revenue today** adds up payments recorded today. Payments stay stored with each booking.

## Staff logins

To change the admin email or password, edit `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` and run `npm run seed` again. A changed password replaces the old one. A changed email creates a second account, so delete the old one if you don't want it. For the online database, put the Atlas string in front of the command:

```bash
MONGO_URI="your-atlas-string" npm run seed
```

## Backups

On the **Rooms** page, click **Download backup**. It saves rooms, bookings and payments (not staff logins) to one file. Keep copies somewhere safe, such as Google Drive or a USB stick. Atlas's free plan has no automatic backups.

To restore, copy the file into the `server` folder and run:

```bash
npm run restore -- backup-file.json
```

If the database already has data, add `--replace` to erase it first. After restoring into an empty database, run `npm run seed` to recreate the staff login.

## Put it online

1. **Database:** create a free MongoDB Atlas cluster, add a database user (letters and numbers in the password), allow network access from anywhere (`0.0.0.0/0`), and copy the connection string with `/lodgedesk` before the `?`.
2. **Set up the online data:** run `MONGO_URI="..." npm run seed` and `MONGO_URI="..." node setup-rooms.js` from `server`.
3. **Code:** push the project to a private GitHub repository. Make sure `.env` is not included.
4. **Hosting (Render):** create a Web Service from the repo.
   - Build command: `npm run build`
   - Start command: `npm start`
   - Environment variables: `MONGO_URI`, `JWT_SECRET`, `TZ`
5. **Custom domain (optional):** in the service's **Settings**, add the domain under **Custom Domains**, then create the CNAME record Render shows at your registrar. Use a subdomain such as `desk.yourlodge.com`.

Every push to GitHub redeploys the site. Render's free plan sleeps after 15 minutes without use and takes about a minute to wake up. A paid instance removes the wait.

## Install it as a phone app

Open the online `https://` address, then:

- **Android (Chrome):** menu **⋮**, then **Install app** (or **Add to Home screen**).
- **iPhone or iPad (Safari):** **Share**, then **Add to Home Screen**, then **Add**. iPhones have no install button.
- **Windows or Mac (Chrome or Edge):** the install icon at the end of the address bar.

Don't open the link inside Messenger, Facebook or similar apps, because they can't install it. The app still needs an internet connection to load bookings.

## Commands

| Where      | Command                        | What it does                                             |
| ---------- | ------------------------------ | -------------------------------------------------------- |
| `server`   | `npm run dev`                  | start the API with auto-restart                          |
| `server`   | `npm start`                    | start the API                                            |
| `server`   | `npm run seed`                 | create or update the staff login, add rooms if none      |
| `server`   | `node setup-rooms.js`          | add or update the lodge's rooms, remove old sample rooms |
| `server`   | `npm run restore -- file.json` | load a backup                                            |
| `client`   | `npm run dev`                  | start the app for development                            |
| top folder | `npm run build`                | install everything and build the client                  |
| top folder | `npm start`                    | start the server (serves the built client)               |

## API (all routes except login need a staff token)

| Method            | Path                                                  | Purpose                                                                          |
| ----------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------- |
| POST              | `/api/auth/login`                                     | staff login, returns a token                                                     |
| GET               | `/api/dashboard`                                      | revenue today, occupancy, room counts, arrivals, departures                      |
| GET               | `/api/rooms`                                          | rooms with live status, current guest, next booking                              |
| GET               | `/api/rooms/available`                                | rooms free for `checkIn` and `checkOut`, or `kind=short&checkIn&startTime&hours` |
| POST, PUT, DELETE | `/api/rooms`, `/api/rooms/:id`                        | add, edit, delete a room                                                         |
| PATCH             | `/api/rooms/:id/flag`                                 | set `cleaning`, `maintenance`, or `""`                                           |
| GET               | `/api/bookings`                                       | list. Filters: `status`, `from` and `to`, `q`                                    |
| POST              | `/api/bookings`                                       | create. Options: `kind: "short"`, `walkIn`, `advance`                            |
| PUT               | `/api/bookings/:id`                                   | edit a booking                                                                   |
| POST              | `/api/bookings/:id/check-in`, `/check-out`, `/cancel` | stay lifecycle                                                                   |
| GET               | `/api/bookings/:id/bill`                              | total, paid and balance before check-out                                         |
| GET               | `/api/backup`                                         | download all rooms and bookings                                                  |

## Troubleshooting

| Message                                   | Cause and fix                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------ |
| `JWT_SECRET is not set`                   | add it to `server/.env` (locally) or Render's Environment settings (online)    |
| `ECONNREFUSED 127.0.0.1:27017`            | the server can't find `MONGO_URI`. On Render, add it under Environment         |
| `bad auth : authentication failed`        | wrong database username or password in the connection string                   |
| `ENOTFOUND`                               | the cluster address is mistyped, or Atlas network access blocks the connection |
| `Cannot find module './rooms.js'`         | `rooms.js` is missing from `server`                                            |
| `vite: not found` during the Render build | the root `package.json` build command must include `--include=dev`             |
| Install option missing on a phone         | use the `https://` address in Chrome or Safari, not an in-app browser          |

## Security notes

- Never commit `.env`, and never share its values.
- Use a different `JWT_SECRET` locally and online, and a strong admin password.
- Atlas's free plan doesn't back up automatically, so download backups regularly.

## Roadmap

Done: dashboard, calendar, reservations, short stays, extra guests, backups, branding, installable app.

Next: printable receipts, revenue report with payment methods, separate staff accounts and a change-password screen, cleaning list and time alerts.
