# Jade Mountain View — LodgeDesk

## Project Purpose

A single-client hotel/lodge front-desk management system replacing the hotel's manual notebook-based reservation process.

This is not a SaaS product.

## Technology

- MongoDB
- Mongoose
- Node.js
- Express.js
- React 18
- Vite
- JWT authentication
- Axios (verify current usage before modifying)

## Architecture

- `client/`: React frontend
- `client/src/App.jsx`: Main application
- `client/src/parts.jsx`: Shared components
- `client/src/views.jsx`: Application views
- `client/src/reports.jsx`: Reporting interface
- `server/`: Express backend
- `server/index.js`: Server entry point
- `server/auth.js`: Authentication and authorization
- `server/models.js`: Mongoose models
- `server/routes.js`: Main API routes
- `server/reports.js`: Reporting API
- `server/rooms.js`: Room configuration
- `server/seed.js`: Initial account setup

## Account Structure

The current database model supports owner and staff roles. Both use the same hotel database.

There is no public registration.

## Confirmed Features

- Dashboard and revenue summary
- Room status management
- Reservations and walk-ins
- Overnight and short stays
- Booking calendar
- Check-in and check-out
- Advance payments
- Multiple payment records
- Balance and payment status
- Receipt generation
- Housekeeping status and history
- Backup and restore
- Installable Progressive Web App

## Important Business Rules

- Booking statuses: reserved, checked_in, checked_out, cancelled, no_show.
- Room statuses include available, reserved, occupied, cleaning and maintenance.
- Overnight stays use the interval [checkIn, checkOut).
- Short stays support 3, 6 and 12 hours.
- Server-side booking validation prevents overlapping reservations.
- Payment records are retained individually.
- Refunds are recorded as negative payments.
- Checked-out bookings retain payment history.
- Philippine time (UTC+8) is used for lodge dates.
- Room rates and extra guest charges are stored in the database.

## Development Requirements

- Use ES Modules.
- Inspect existing code before modifying it.
- Preserve existing functionality.
- Avoid unnecessary dependencies.
- Validate all backend inputs.
- Protect private API routes.
- Never commit `.env` or credentials.
- Test affected features after modifications.

## Documentation Maintenance

Update CHANGELOG.md after significant completed work.
Update TODO.md when tasks are completed or new work is discovered.
Update this file when architecture or business rules change.

The actual source code and database behavior are authoritative. Verify before assuming documentation is current.
