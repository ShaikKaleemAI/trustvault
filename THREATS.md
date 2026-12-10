# THREATS

Each row: how someone could try to reach a document that is not theirs (or hide that they did), what stops it, and the test that proves it (`test/security.test.js`).

| # | Attack | Defence | Test |
|---|---|---|---|
| 1 | Guess or change a document id/URL | Ids are random UUIDs, but safety does not rest on that: `access()` checks owner/share on every request. Unshared and nonexistent both give 404. | G1 |
| 2 | Call the API directly, skipping the UI | The UI is not trusted; all rules live in `server/app.js`. | G1, G3+G4 |
| 3 | No session / forged cookie | Session token is 256-bit random, stored only as a SHA-256 hash, 8 h expiry, HttpOnly + SameSite=Strict (+ Secure in production). | accounts, G1 (401) |
| 4 | Revoked user reuses a link, id, or open tab | Grant is a DB row deleted on revoke; no share tokens or signed URLs exist; every view/download re-reads the row. Library polls and the reader shows "Document unavailable". | G2 |
| 5 | View-only user calls the download endpoint | `serveFile` requires `download` permission; view returns only previewable types, inline, sandboxed. | G3 |
| 6 | Recipient shares onward, changes sharing, or deletes | `manage` is true only for owner/admin; others get 403 (404 if they cannot even see it). | G3+G4 |
| 7 | Stranger names someone else's doc id to share/revoke/delete | 404 from `access()` before any mutation. | G3+G4 |
| 8 | Edit or delete audit rows through the app | No such endpoint; DB triggers abort UPDATE/DELETE. | G5 |
| 9 | Edit audit rows with direct DB access (drops triggers) | Hash chain; `/api/audit/verify` reports the first broken entry. This is tamper-**evident**, not tamper-proof: anyone who can rewrite the whole table could rebuild the chain, so ship the head hash off-box for stronger guarantees. | G5 |
| 10 | Missing or duplicate audit entries | Entry written in the same transaction as the action; refused requests write nothing; one request = one entry. | G5 |
| 11 | Cross-site request forgery | SameSite=Strict cookie, JSON-only mutations, Origin check on non-GET. | hardening test |
| 12 | Malicious upload (HTML/SVG/script) executed on our origin | Content type comes from a server-side whitelist, never the client; HTML/SVG/code previews are served as `text/plain` and drawn with `textContent`, so they are shown, not run; `nosniff`; served with `Content-Security-Policy: sandbox`; downloads are `application/octet-stream` attachments. | hardening test |
| 13 | XSS through file names or names | Client escapes every dynamic value (`html` tagged template); strict CSP. Test stores a hostile name verbatim; rendering escape checked manually. | hardening test |
| 14 | Password guessing / enumeration | scrypt + per-user salt, constant-time compare, dummy hash for unknown emails, 5 attempts / 15 min per IP+email, generic error. | hardening test (lockout, bounded audit noise, registration limit) |
| 15 | Path traversal via ids or static paths | Ids restricted to `[\w-]`, files stored under random keys, static paths normalised and confined. | G1 |
| 16 | Oversized upload / disk exhaustion | 25 MB limit enforced on header and while streaming. | uploads |
| 17 | Admin reading private content | Admin role governs sharing/audit only; content needs a share. | admin |

| 18 | Sign up with someone else's email | Account stays unverified (cannot sign in or receive shares) until a 6-digit emailed code is entered. | otp tests |
| 19 | Guess or replay an email code | Hashed at rest, single use, 10 min expiry, locked after 5 misses, resend throttled, same response for unknown emails. | otp tests |
| 20 | Weak or common passwords | One shared rule (`public/strength.js`) enforced in the browser and the server; confirmation must match. | otp tests |
| 21 | Stolen session after a password reset | Reset deletes every session for that user. | otp tests |
| 22 | Graders or users locked out by an email step they cannot complete | Email codes are OFF by default (`REQUIRE_EMAIL_OTP`); sign-up is instant. When switched on, accounts made earlier are repaired at login so nobody is stranded. | config tests |
| 23 | Data silently lost on a restart (non-persistent host) | Boot logs a loud warning and `/api/health` reports `persistent_volume` so a deploy can be checked in seconds. | config tests |
| 24 | Browser caching or framing of private pages | API replies are `no-store`; frame embedding is blocked (`X-Frame-Options`, CSP `frame-ancestors 'none'`); camera/mic/geolocation are disabled by `Permissions-Policy`. | hardening test |
| 25 | A normal user (or a judge) flips the sign-up mode, or an admin does it silently | `/api/admin/settings` returns 403 to non-admins and 401 to anonymous callers; the choice is stored in the database, survives restarts, and every real change writes exactly one `settings_changed` audit entry. Default is testing mode. | settings tests |
| 26 | Becoming an admin by any route except deployment config | The only way to get the admin role is the `ADMIN_EMAILS` allow-list set on the server; granting it at login is audit-logged (`admin_granted`). There is no admin sign-up or role field in any request. | settings tests |

Known gaps: view-only cannot stop screenshots of what a person is allowed to see; rate limits are in-memory (per process); single-process SQLite.
