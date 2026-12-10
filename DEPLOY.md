# Deploy & update guide

## Why not Vercel
Vercel runs serverless functions: no persistent disk (this app stores SQLite + uploaded files on disk) and a ~4.5 MB request-body limit (uploads here go up to 25 MB). Running it there needs a rewrite (hosted Postgres + object storage). Use a host with a persistent disk: **Render** (already configured here), Fly.io or Railway.

## 1. Brevo (email codes)
1. Create a free account at brevo.com.
2. Senders, Domains & Dedicated IPs → Senders → add and **verify** the address you will send from.
3. SMTP & API → API Keys → generate a key (starts with `xkeysib-`).
4. Keep both values for step 3 below. Never commit them.

## 2. Test locally
```
npm test                       # 15+ tests should pass
cp .env.example .env           # Windows: copy .env.example .env
# fill BREVO_* in .env (or leave empty: codes print in the terminal)
npm start                      # http://localhost:3000
```

## 3. Push and deploy on Render
```
git add -A && git commit -m "v2: OTP, password strength, PDF/code viewer, redesign" && git push
```
Render dashboard → your `trustvault` service → **Environment**, set:
* `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` (verified sender), `BREVO_SENDER_NAME=TrustVault`
* `ADMIN_EMAILS` (optional), `TRUST_PROXY=1`

The service must have a **persistent disk at `/data`** (paid instance). On a free instance the database and files vanish on every restart. Render redeploys on each push; or use Manual Deploy → Deploy latest commit.

## 4. Check after deploy
* Register → email arrives (check spam the first time) → code → you are in.
* Upload a PDF and an `.html` file → both open in the viewer.
* Share as "Can view" with a second account → no Download button, file opens.
* Existing accounts keep working (they are treated as already verified).
