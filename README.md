Good catch — yes, the same Urban Flames app handles **inventory management, requisitions, and recipes** alongside the **staff attendance / clock-in system**.

Here is a revised `README.md` that covers both modules so nothing gets left out:

````markdown
# Urban Flames Management Portal (Inventory, Requisitions & Attendance)

A Next.js (App Router) operations portal for **Urban Flames**, combining **inventory & supply requisition tracking**, **recipe management**, and **staff biometric attendance / clock-in** in one unified application.

## Key Features

### 1. Inventory, Supply Requisitions & Recipes

- **Stock & Inventory Tracking:** Track restaurant stock items, quantities, and inventory movements across kitchen, grill, bar, and front-of-house operations.
- **Digital Requisition Forms:** Submit and manage daily/weekly supply requisitions with approval workflows and historical logs.
- **Recipe Management:** Maintain standardized kitchen and bar recipes alongside ingredient usage.

### 2. Staff Attendance & Biometric Clock-In

- **Biometric Passkeys (WebAuthn):** Uses `@simplewebauthn/browser` and `@simplewebauthn/server` with platform authenticators and required user verification to register and verify staff Face ID or fingerprint credentials in PostgreSQL (`uf_staff_passkeys` and `uf_webauthn_challenges`).
- **GPS Geofencing & Alerts:** Verifies high-accuracy device coordinates against the restaurant perimeter before permitting clock-in, sending location alerts if outside the allowed radius.
- **Shift Rota & Punctuality Rules:** Supports Morning (`8:00 AM`), Afternoon (`2:00 PM`), Sunday (`11:00 AM`), and Bar Boy (`11:30 AM`) cutoffs, scheduled day-off locks, automatic absent/day-off reconciliation, and late fine tracking (`GHS 20`).
- **Admin Register & Excel Exports:** Daily and full-month register views, admin status overrides, CSV weekly rota uploads/templates, and formatted `.xlsx` timesheet + timestamp exports via `xlsx`.

## Environment Variables

Configure these in `.env.local` and your Vercel project settings:

```env
# PostgreSQL Database (Neon / Supabase)
DATABASE_URL=

# Restaurant GPS Geofence
NEXT_PUBLIC_RESTAURANT_LAT=
NEXT_PUBLIC_RESTAURANT_LNG=
NEXT_PUBLIC_GEOFENCE_RADIUS_METERS=150
```
````

_(Include any configured auth/session or email alert environment variables used by your API routes.)_

## Getting Started

Install dependencies and start the development server:

```bash
npm install
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev

```

Open [http://localhost:3000](http://localhost:3000) in your browser:

- **Inventory & Requisitions:** `/` (and your inventory/requisition routes)
- **Staff Clock-In & Attendance:** `/clock-in`

> **Note:** WebAuthn Face ID and fingerprint verification require `https://` in production or `localhost` during local development.

## Learn More

- [Next.js Documentation](https://nextjs.org/docs) — Next.js App Router features and API routes.
- [SimpleWebAuthn Documentation](https://simplewebauthn.dev/) — WebAuthn passkey registration and authentication.
