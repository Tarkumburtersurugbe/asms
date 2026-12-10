# ASMS

ASMS is a React/Vite application with an integrated Express API and SQLite database. It provides separate Staff/Administrator (`/`) and Farmer (`/farmer`) workspaces backed by shared persistence, cross-portal notifications, audit logs, and server-side role checks.

## Run locally

```sh
npm install
cp .env.example .env
npm run dev
```

Open `http://127.0.0.1:3000/` for the Staff/Administrator workspace or `http://127.0.0.1:3000/farmer` for the Farmer Portal. On a fresh database with no administrator account, `/` guides you through claiming the initial LGA Administrator account directly in the browser (you can also run `npm run create-admin` from the CLI). Once the first administrator exists, initial setup locks automatically.

Farmer passwords must be 6–8 characters, including passwords set by an administrator or changed at first sign-in. Staff/admin passwords must be 12–128 characters. Admins can register farmer and staff accounts from the staff workspace (`Staff` and `Farmers` sections) or via `npm run create-staff`. Farmers can self-register at `/farmer` and sign in with their email or Farmer ID and password.

The SQLite database defaults to `server/data/asms.sqlite`. Set `ASMS_DB_PATH` in `.env` to use a different file. The database directory is excluded from version control.

For local development without an email provider, set `ASMS_DISABLE_EMAIL_OTP=true` in `.env`. This bypass is accepted only for requests arriving over a loopback connection; non-local requests still require email verification. Accounts created in local mode have not had their email verified.

## Role boundaries & connected workflows

- **Staff and administrators** sign in at `/`. Officers can verify farmers, review/recommend applications, manage distribution batches, and investigate complaints; LGA Administrators create/manage programmes and budgets, add staff, view audit logs, and issue final application approvals/rejections.
- **Farmers** sign in or self-register at `/farmer` to browse active programmes, submit or withdraw applications, confirm or dispute benefit deliveries, file complaints, update their farm profile, and receive real-time status notifications.
- The API independently enforces roles and ownership on every endpoint. External SMS, live NIN verification, and payment rails are not connected.

## Development and verification

```sh
npm run build
npm test
```

`npm run dev` serves both the Vite frontend and Express API on port `3000`. `npm start` serves the built production bundle (`dist/`) alongside `/api`. Do not expose this development setup directly without an HTTPS reverse proxy, backups, and operational hardening.
