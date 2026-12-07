# EduTechEx signup API

## Setup

1. Install Node.js 18 or newer and start MongoDB locally, or provide a MongoDB connection URI.
2. In this folder, run `npm install`.
3. Configure `MONGO_URI` (or `MONGODB_URI`), `JWT_SECRET`, and the existing `BREVO_SMTP_HOST`, `BREVO_SMTP_PORT`, `BREVO_SMTP_USER`, `BREVO_SMTP_KEY`, and `EMAIL_FROM` values in `.env`. Keep `.env` out of source control.
4. Run `npm run dev` for development or `npm start` to run the API.

The API listens on port 5000 by default. `GET /api/health` checks availability.

## Signup email verification

- `POST /api/auth/signup` validates the registration details, creates a short-lived pending signup, and emails a six-digit code. It does not create the account until the code is verified.
- `POST /api/auth/verify-otp` accepts `{ "email": "...", "otp": "123456" }`, verifies the code, creates the account, and returns a JWT.
- `POST /api/auth/resend-otp` accepts `{ "email": "..." }` and sends a replacement code, subject to a cooldown.

Codes expire after 10 minutes and are limited to five verification attempts. SMTP delivery uses Nodemailer's SMTP transport; check the host, port, SMTP credentials, and sender address in `.env` if messages do not arrive.
