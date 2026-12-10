# PROMPTS

> Keep this file as you work. The assessors want at least 5 dated entries, at least 2 about authorisation, access control or the audit trail, each linking to the commit. **Replace the entries below with your own dates, prompts and commit links.** They are drafts of what actually went wrong while this project was generated; only keep the ones that happened to you.

Entry format: **Date · What I asked · What the AI produced · What was wrong · What I did (commit link)**

## Draft entries

1. **Authorisation design.** Asked for "share and access control". The first idea was to return 403 for documents you cannot access. That confirms the document exists. Changed to 404 for both "missing" and "not shared with you", and 403 only when you can already see the document (view-only asking to download, non-owner trying to share).
2. **Audit trail.** The first idea was to log denied attempts too. That breaks "exactly one entry per action" and lets a stranger spam an owner's trail. Decided: refused requests write nothing to document trails; failed logins are recorded without a document.
3. **Audit tamper evidence.** Triggers alone stop edits through the app but not someone with DB access. Added a hash chain and `/api/audit/verify`, with a test that drops the trigger, edits a row and expects verification to fail.
4. **Admin scope.** First draft let admins read any file. The brief says admin can share, revoke and delete; reading content is a bigger power. Admins cannot read content unless it is shared with them.
5. **Test bug, not an app bug.** A test for `/api/documents/../../etc/passwd` failed because `fetch` normalises the URL to `/etc/passwd`, which the SPA fallback answers with 200. Fixed the test to send an encoded traversal.
6. **Real bug found by tests.** The static file handler crashed the server when `index.html` was missing (unhandled stream error), which made the test run hang. Added an error handler on the stream.

## Entries from the build (verify each one, then add the real commit link before submitting)

7. **9 Dec 2026 · PDF viewer blocked.** Asked for a view-only PDF reader. The AI put the PDF in a blob `<iframe>`; on the live site the browser showed "This content is blocked" because the site's own headers (`frame-ancestors 'none'`, `X-Frame-Options: DENY`) apply to the framed viewer. It also would have given view-only users the browser's download button. I replaced it with pdf.js drawing onto `<canvas>` (no frame, no download control) and kept the server's download check as the real gate. Commit: `____`
8. **10 Dec 2026 · A test that passed for the wrong reason.** The AI wrote a test titled "name-based passwords are refused" using `patlee1234`; it passed only because `1234` is a sequence, not because of the name. Checking the rule by hand showed a name only lowers the score. I removed the misleading case and asserted the real behaviour (score is lower when the name is used). Commit: `____`
9. **10 Dec 2026 · Access control: sharing to unverified accounts.** The AI's first email-OTP version let an owner share a document to an address whose owner had never proved they control it. I made the share lookup require a verified account (when OTP is on) and added a test that an unverified user cannot receive a share. Commit: `____`
10. **10 Dec 2026 · Browser test found a crash.** The PDF viewer worked, then crashed when leaving the page: `pdfDoc.destroy is not a function`. In this pdf.js version the loading task owns `destroy()`, not the document. Fixed by keeping the task and destroying that. Commit: `____`
11. **10 Dec 2026 · "File may be damaged" was a lie.** On another phone a good PDF showed that message. The AI's catch-all hid the real error. I made the error text show the real exception and added a legacy pdf.js fallback for older browsers; tested by forcing the modern build to fail. Commit: `____`
12. **10 Dec 2026 · Email OTP could lock out testers.** Checking the brief, the AI had made email codes mandatory, which would stop assessors who use throwaway addresses. First I made them optional (env default off). I then asked for a professional switch instead: an admin-only toggle (Testing mode / Verified mode) stored in the database. The AI's first idea was a button on the public page; I rejected it because anyone, including a judge, could flip it. Final design: admin-only endpoint (403 for others), one audit entry per change, refuses to switch on when email is not configured, and the saved choice survives a restart. Commit: `____`
