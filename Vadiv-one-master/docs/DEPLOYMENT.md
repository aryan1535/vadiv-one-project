# Installing and running VADIV ONE

## Single shop server (recommended start)

A Windows 10/11 PC or small Linux server on the shop network. POS terminals are just browsers.

1. Install **Node.js 20 LTS** or newer.
2. Copy the project folder to the server (e.g. `D:\VadivOne`).
3. In that folder:
   ```bash
   npm install
   copy .env.example .env        # then edit .env
   npm run db:deploy             # creates prisma/vadiv.db
   npm run build
   npm start                     # serves on http://<server-ip>:3000
   ```
   For a real business database do **not** run `npm run db:seed`. Instead create the company,
   roles, chart of accounts and first Super Admin with:
   `npm run setup:company -- "Your Name" you@yourcompany.in "a-strong-password1"`
4. Open `http://<server-ip>:3000` from other devices on the network.

**Keep it running.** On Windows, create a Task Scheduler task "At startup" running
`cmd.exe /c cd /d D:\VadivOne && npm start`. (Optional: PM2 — `npm i -g pm2`, `pm2 start npm --name vadiv -- start`, `pm2 save`.)

**HTTPS.** Browsers need HTTPS for camera barcode scanning and secure cookies on a network. Put a
reverse proxy with a certificate in front (e.g. Caddy: `caddy reverse-proxy --from vadiv.example.in --to localhost:3000`)
and set `COOKIE_SECURE="true"` in `.env`.

## Scheduled jobs

| Job | Command | When |
|---|---|---|
| Backup | `npm run backup` | daily, after closing |
| Automation rules | `npm run daily-checks` | daily, morning |

Copy `backups/` to another disk or cloud folder regularly. A backup is a complete copy; restoring
is: stop the app → copy the backup file to `prisma/vadiv.db` → start the app.

## Upgrading

1. Back up (`npm run backup`).
2. Replace the code (keep `.env`, `prisma/vadiv.db`, `backups/`, `public/uploads/`).
3. `npm install && npm run db:deploy && npm run db:sync-accounts && npm run build`, then restart.

## Moving to PostgreSQL (when you outgrow one file)

1. Install PostgreSQL and create a database.
2. In `prisma/schema.prisma` change `provider = "sqlite"` to `provider = "postgresql"`.
3. Set `DATABASE_URL="postgresql://user:pass@host:5432/vadiv"` in `.env`.
4. Delete `prisma/migrations`, run `npx prisma migrate dev --name init` to create fresh migrations,
   then move data (export CSVs or use a migration tool such as pgloader from the SQLite file).
5. Backups: use `pg_dump` instead of `npm run backup`.

## Health check

`GET /api/health` returns `{"ok":true}` when the app and database respond.
