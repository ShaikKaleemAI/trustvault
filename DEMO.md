# Demo script (about 3 minutes)

Use two browsers (or one normal window and one private window): **Owner** and **Guest**.

1. **Owner** creates an account, uploads a PDF (`report.pdf`). Note it appears under *My documents* and nobody else can see it.
2. **Guest** creates an account. In the address bar, paste the document's `#/read/<id>` link: *Document unavailable* (G1, ids and links do not help).
3. **Owner** opens the document, People tab, shares with Guest as **Can view**.
4. **Guest** opens *Shared with me*: the PDF opens, there is **no Download button**; calling the download API directly returns 403 (G3).
5. **Owner** changes Guest to **Can download**: Guest can now download.
6. **Owner** removes Guest's access. **Guest** refreshes the same page: *Document unavailable*, immediately (G2). The old link and id are dead.
7. **Guest** tries to share or delete the Owner's document by API: refused (G4).
8. **Owner** opens the Activity tab: one entry per action (upload, share, view, download, revoke). The main *Activity* page shows the badge *Audit trail verified* (G5). Mention that the table is append-only with database triggers and a hash chain, and `npm test` edits a row and proves the badge then reports tampering.
9. (Optional) Sign in as the admin, open *Account*, flip **Sign-up verification** to Verified mode, register a new account to show the emailed code, then flip back. A normal user sees no such card, and calling the API directly returns 403.
10. Show `THREATS.md` and the test list (`npm test`, 18 passing).

## Before you submit
- Open `https://<your-app>/api/health`: `persistent_volume` must be `true` (otherwise data is lost on restart; see `DEPLOY.md`).
- Open the live link in a private window on a second device and register a brand-new account.
- Repo stays **private** until the deadline, then make it public and paste both links into the form.
