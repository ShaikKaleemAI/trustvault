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
