# JADE'S MOUNTAIN VIEW — PROJECT GUIDE

## Project Overview

A hotel management web application built for Jade's Mountain View. This is a single-client application, not a SaaS platform.

The system replaces the hotel's manual notebook-based reservation and room management process.

## Technology Stack

- Frontend: React.js
- Backend: Node.js and Express.js
- Database: MongoDB with Mongoose
- Authentication: JWT
- HTTP Client: Axios
- Modules: ES Modules (type: module)

## User Roles

- Admin
- Staff

Both roles operate within the same hotel account and database.

## Core Features

- Room management
- Advance reservations
- Walk-in bookings
- Room availability
- Booking calendar
- Check-in and check-out
- Payment tracking
- Balance due tracking
- Fully paid advance reservations
- Booking history
- Tomorrow's booking notifications

## Business Rules

- A room cannot have overlapping active bookings.
- A stay occupies [check-in, check-out).
- Guests can check out and another guest can check in on the same date.
- Room pricing is fixed.
- Payment status must be accurately reflected.
- A checked-out booking must retain its payment history.
- Admin and staff use the same hotel data.

## Development Rules

1. Inspect existing files before modifying them.
2. Never rewrite unrelated functionality.
3. Preserve existing working features.
4. Use ES Modules, never CommonJS require().
5. Validate backend inputs.
6. Protect sensitive routes with authentication and authorization.
7. Explain every significant modification.
8. Provide exact file paths.
9. Test changes before considering them complete.
10. Never expose secrets or credentials.

## Development Workflow

1. Understand the requested feature.
2. Inspect the existing implementation.
3. Identify affected frontend and backend files.
4. Explain the proposed changes.
5. Implement the minimum necessary changes.
6. Test the implementation.
7. Update PROJECT_CONTEXT.md, CHANGELOG.md, and TODO.md when relevant.

## Important

The existing codebase is the source of truth. Never assume a feature is missing without inspecting the project first.

Always read PROJECT_CONTEXT.md, CHANGELOG.md, and TODO.md before implementing significant changes. Update relevant documentation after completing work.
