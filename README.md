# LRS: Logistical Rental Space

[![Tests](https://github.com/LeenEhsan/logistical-rental-space/actions/workflows/tests.yml/badge.svg)](https://github.com/LeenEhsan/logistical-rental-space/actions/workflows/tests.yml)

A web marketplace that connects truck owners who have unused space with customers who need to ship goods.

Built as a team project. I designed the interface in Figma and built the frontend.

![LRS truck owner dashboard](docs/dashboard.png)

## Features

- **Truck owners:** publish available space, describe equipment and accepted goods, and send offers on customer requests
- **Customers:** browse and filter truck listings, book space, or post a request with several cargo items
- **Negotiation:** real-time chat with price offers, typing status and read receipts
- **Notifications:** live alerts for bookings, offers and shipment status
- **Tracking:** shipment position on Google Maps, using simulated movement
- **Security basics:** scrypt password hashing, parameterised SQL queries and server-side validation

| Home | Truck listings |
|---|---|
| ![Home page](docs/home.png) | ![Truck listings](docs/listings.png) |

## Tech stack

| Layer | Tools |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express |
| Real time | Socket.IO |
| Database | MySQL |
| Maps | Google Maps JavaScript API |

## Run locally

You need Node.js 18+ and MySQL or MariaDB.

```bash
npm install
cp .env.example .env
mysql -u root -p < db/schema.sql
npm start
```

Set your database details in `.env` first, then open http://localhost:3001. The tracking map also needs `GOOGLE_MAPS_API_KEY`. The rest of the app works without it.

## Tests

```bash
npm run test:unit   # password and validation checks, no database needed
npm test            # also runs the API against the database in .env
```

Use a test database for `npm test`, because it adds sample users and a truck ad. Both sets run on GitHub for every push.

## Project structure

```text
server.js      API routes, chat events and notifications
lib/           Password hashing and input validation
test/          Unit and API tests
db/schema.sql  Full database schema
public/        Pages, styles and scripts
docs/          Screenshots
```

## Current limitations

- The API does not yet verify a login session on each request, so this is a demo and not ready for public deployment.
- Cargo matching is preliminary, and every match needs manual review. It does not confirm safety or regulatory compliance.

**Next steps:** session-based authorization, and database transactions for multi-step inserts.

See [CHANGELOG.md](CHANGELOG.md) for recent changes.
