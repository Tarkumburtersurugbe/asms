# ASMS

ASMS is a React/Vite application with an Express API in `backend/` and a SQLite database. It has separate staff and farmer workspaces, with server-side role checks protecting their routes and data. The separate NestJS API in `apps/api` is not used by the current web deployment.

## Run locally

```sh
npm install
cp .env.example .env
npm run create-admin
npm run dev
```

`npm run create-admin` prompts for the first administrator email and a hidden password (12–128 characters). It can only create the initial administrator; it does not add a default account or password. Then open `http://127.0.0.1:5173/` for the staff workspace or `http://127.0.0.1:5173/farmer` for the farmer portal. The API listens on port `3001`; Vite proxies `/api` requests to it.

The repository-root `.env` is the single environment file for both the local Express API and the optional NestJS API in `apps/api`. Their PostgreSQL connections use separate `DATABASE_URL` and `ASMS_API_DATABASE_URL` settings.

Farmer passwords must be 6–8 characters, including passwords set by an administrator or changed at first sign-in. Admins can register farmer accounts from the staff workspace. New accounts require an email address, contact and farm details, and a temporary password. Give the farmer their generated Farmer ID and temporary password privately; they must choose a new password at first sign-in. Farmers can also register at `/farmer`; self-registration verifies email with a code and validates the phone number before creating the profile. Farmers sign in with their email or Farmer ID and password. Existing farmers can add an email from **My farm**; until then, they can continue using their Farmer ID.

The SQLite database defaults to `server/data/asms.sqlite` to preserve existing local data after the API source move. Set `ASMS_DB_PATH` in `.env` to use a different file. The database directory is excluded from version control.

The initial-admin command is provided for the first administrator. Additional staff accounts can be provisioned from the staff workspace (Staff section, administrator accounts only) or with `npm run create-staff`, which prompts for the account email, role and a hidden temporary password (12–128 characters). Staff must choose a new password at first sign-in.

## Role boundaries

- Staff and administrators sign in at `/`. Farmers cannot access the staff workspace.
- Farmers sign in at `/farmer`. Staff and administrators cannot access the farmer dashboard.
- The API independently enforces the same roles; hiding a page in the browser is not the security boundary.
- Farmer profiles and applications are stored in SQLite. Current programme listings and most staff preview records are sample data; SMS, identity verification, and live government-system integrations are not connected.

## Development and verification

```sh
npm run build
```

`npm run dev` starts both the API (`127.0.0.1:3001`) and Vite (`127.0.0.1:5173`). `npm run dev:api` and `npm run dev:frontend` can be used separately. Do not expose this development setup to the public internet; production deployment requires an HTTPS reverse proxy, secure secret and database management, backups, and operational hardening.

## Production deployment

The Vercel frontend proxies `/api/*` to `asms-paj2.onrender.com`, the Express API service declared in `render.yaml`. Create a Render Blueprint from this repository and deploy it on the `main` branch. The service builds with `npm ci && npm run build`, starts with `npm start`, and serves the health check at `/api/health`. Its persistent disk stores SQLite data at `/var/data/asms.sqlite`; `ASMS_DB_PATH` must point to that mounted disk. Production startup fails if the database path or its mounted directory is missing rather than silently creating a new, empty database. The persistent disk requires a paid Render service.

Vercel uses `vercel.json` to build the static frontend and route `/api/*` to the Render service. The rewrite expects the Render hostname declared in `render.yaml` and the production site origin `https://asms-blush.vercel.app`; update these if either hostname changes. Create the initial administrator only after confirming the service is connected to the correct persistent database. Do not commit `.env` or database files.
