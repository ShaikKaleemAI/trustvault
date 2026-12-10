# TrustVault

Secure document sharing where the wrong person cannot reach a file, you can prove who did, and revoking access works immediately.

**Stack:** Node 22 (no npm dependencies; pdf.js is bundled in `public/vendor/pdfjs`) · SQLite (`node:sqlite`) · vanilla JS single-page UI, responsive (desktop layout ≥ 820px, app-style tab bar and bottom sheets below).

## Run
```
npm start            # http://localhost:3000
npm test             # security tests for G1–G5 (uses a throwaway DB)
```
Env: `REQUIRE_EMAIL_OTP` (`true` = email codes at sign-up; default off), `REGISTER_LIMIT` (sign-ups per IP per hour, default 30), `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` (email codes, see `.env.example`), `PORT`, `DATA_DIR` (database + uploads, default `./data`), `ADMIN_EMAILS` (comma-separated emails that become admin on registration), `NODE_ENV=production` (Secure cookies + HSTS), `TRUST_PROXY=1` when behind a reverse proxy (so rate limits use the real client address).
Migrations in `migrations/*.sql` are applied in order on startup and recorded in `schema_migrations`.

## Accounts and email codes
* Sign-up has two modes. **Testing mode** (default): instant sign-up, no email. **Verified mode**: a 6-digit emailed code is required. Admins (listed in `ADMIN_EMAILS`) switch between them with the toggle on the *Account* page; the choice is saved, audit-logged, and cannot be changed by anyone else. `REQUIRE_EMAIL_OTP` only sets the starting mode.
* Sign-up asks for a confirmed password with a live strength meter (same rule in the browser and on the server), then emails a 6-digit code via Brevo. No session exists until the code is confirmed.
* Codes are stored hashed, single-use, expire in 10 minutes, die after 5 wrong tries, and resends are throttled (60 s gap, 6 per hour). "Forgot password" uses the same mechanism and signs out all other sessions.
* Local dev without a Brevo key prints the code in the terminal.

## Previews
PDFs are drawn on `<canvas>` by the bundled pdf.js (no iframe, so view-only users never get a browser download button). Text and source files, including `.html`, are shown as plain text and never executed.

## Deploy
See `DEPLOY.md` (Render step by step, Brevo setup, update workflow).
`Dockerfile` + `render.yaml` are included. The database and uploaded files live in `DATA_DIR`, so **mount a persistent disk there** (Render disks need a paid instance; Fly.io volumes or any VPS also work). Without a persistent disk the data resets on restart.

## How access control works
* One decision point, `access(user, docId)` in `server/app.js`, runs on every request that names a document. It reads the grant live from the `shares` table; **a share row is the grant**, so revoking deletes the row and every later request (API, direct download URL, remembered id) fails at once. There are no long-lived share tokens or signed URLs to outlive a revoke.
* Not shared with you and nonexistent both return `404`, so ids cannot be probed. Shared-but-not-allowed returns `403` (view-only user asking to download; non-owner trying to share/revoke/delete).
* Admins can share, revoke, delete and read audit logs, but cannot read file contents unless a document is shared with them.
* Audit entries are written in the same DB transaction as the action (exactly one per action). The table has `BEFORE UPDATE/DELETE` triggers that abort, and each row stores `hash = sha256(prev_hash + fields)`. `GET /api/audit/verify` recomputes the chain and shows tampering even if someone with raw DB access drops the triggers.

See `THREATS.md` for the full threat list and the tests that prove each defence, and `PROMPTS.md` for the AI log.
