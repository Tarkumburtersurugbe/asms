# ASMS

ASMS is a React/Vite application with a local Express API and SQLite database. It has separate staff and farmer workspaces, with server-side role checks protecting their routes and data.

## Run locally

```sh
npm install
cp .env.example .env
npm run create-admin
npm run dev
```

`npm run create-admin` prompts for the first administrator email and a hidden password (12–128 characters). It can only create the initial administrator; it does not add a default account or password. Then open `http://127.0.0.1:5173/` for the staff workspace or `http://127.0.0.1:5173/farmer` for the farmer portal. Both are served locally; `/api` requests are proxied to the API.

The repository-root `.env` is the single environment file for both the local Express API and the optional NestJS API in `apps/api`. Their PostgreSQL connections use separate `DATABASE_URL` and `ASMS_API_DATABASE_URL` settings.

Farmer passwords must be 6–8 characters, including passwords set by an administrator or changed at first sign-in. Admins can register farmer accounts from the staff workspace. New accounts require an email address, contact and farm details, and a temporary password. Give the farmer their generated Farmer ID and temporary password privately; they must choose a new password at first sign-in. Farmers can also register at `/farmer` and sign in with their email or Farmer ID and password. Existing farmers can add an email from **My farm**; until then, they can continue using their Farmer ID.

The SQLite database defaults to `server/data/asms.sqlite`. Set `ASMS_DB_PATH` in `.env` to use a different file. The database directory is excluded from version control.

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

Deploy ASMS as a Node.js web service so the Express API and built frontend share one origin. Use `npm ci && npm run build` as the build command and `npm start` as the start command, and set `NODE_ENV=production`. The server binds to the platform-provided `PORT` and serves the `dist` build as well as the `/api` endpoints. A static-only deployment does not run the API and will return 404 for sign-in requests.

Mount persistent storage for the SQLite database and set `ASMS_DB_PATH` to a file on that mounted volume. Create the initial administrator on the deployed service with `npm run create-admin`.
