# Deploy and update guide

## 1. Pick a host with a persistent disk (this decides your Security and Functionality marks)
The brief says the database must not reset. TrustVault keeps SQLite and uploaded files in `DATA_DIR`. That folder must be on a **persistent disk**.

**Render:** open the service, **Settings > Instance Type**, choose a paid type, then **Disks > Add Disk**, mount path `/data`, 1 GB. Free instances have no disk, so everything is wiped on restart or redeploy.

**Check it:** open `https://<your-app>/api/health`. `"persistent_volume": true` means data survives restarts. `false` means it does not. The server also prints a `[storage] WARNING` line in the logs when this is wrong.

Why not Vercel: serverless functions have no persistent disk and cap request bodies (~4.5 MB; uploads here go to 25 MB). Use Render, Fly.io or Railway (volume).

## 2. Environment variables (Render > Environment)
| Name | Value |
|---|---|
| `TRUST_PROXY` | `1` |
| `ADMIN_EMAILS` | **your email**: that account becomes admin and sees the sign-up mode toggle on the Account page |
| `REQUIRE_EMAIL_OTP` | starting mode only: `false` (default, testing mode) or `true`. After an admin uses the toggle, the saved choice wins |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | only for email codes and password reset |
| `REGISTER_LIMIT` | optional, sign-ups per IP per hour (default 30) |

Recommendation for the assessment: leave the toggle in **Testing mode** so assessors with throwaway emails can sign up. Switch to **Verified mode** only for your own demo (it needs Brevo configured; the server refuses to switch it on otherwise).

## 3. Brevo (only if you use email codes)
Settings > SMTP & API > **API Keys & MCP** > Generate (Restricted, Transactional email = All). Add the key and your verified sender (Settings > Senders, domains, IPs) in Render. Do not activate IP blocking for API keys.

## 4. Update workflow
```
npm test
git add -A
git commit -m "describe the change"
git push
```
Render redeploys on every push. Commit in small steps while you work; assessors read the history.

## 5. Keep the free tier awake (only if you stay on a free instance)
A free instance sleeps after about 15 minutes idle and takes up to ~50 s to wake. Open the link yourself shortly before the deadline, or point a free uptime monitor at `/api/health`. This does **not** fix data loss; only a disk does.
