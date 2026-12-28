# Phase 127 — Controlled Security Remediation Runbook

This runbook is **non-destructive by design**. It documents how to remediate
tracked protected files and exposed secrets **without modifying** the working
copies, without touching `stash@{0}`, and without starting a local server. Run
each step only from an approved maintenance change window and record the
operator, timestamp and evidence in the security ticket.

## 1. Protected files (never edit, stage, or commit in routine work)

The following files are protected perimeter assets:

- `backend/src/data/db.json`
- `backend/src/data/db.json.bak`
- `backend/.env`
- `opencode.json`
- `openconfig.json`

Before any maintenance task, capture SHA-256 checksums of these files and
confirm they remain byte-identical afterwards. Do not open the working copy of
`backend/.env` or the datastore to copy secrets into tickets, logs or chat.

## 2. Secret rotation (perform outside this repository)

If a protected file or credential was ever tracked or exposed:

1. **Rotate** every affected credential at the provider first: JWT signing
   secret, PII encryption key, Razorpay key secret/webhook secret, GSTIN API
   key, OTP hash pepper, SMTP/Twilio/SendGrid keys and any Google Drive private
   key. Rotation must be done in the provider console and the deployment secret
   store, never by editing a tracked file.
2. Revoke the old credential and confirm the new value is injected only through
   the hosting provider's environment/secret manager.
3. Verify the application boots in staging with the rotated values, then
   promote to production.

## 3. Untracking tracked protected files without modifying them

If a protected file is still tracked in Git, remove only the index entry while
preserving the local working copy:

```bash
git rm --cached -- backend/src/data/db.json backend/src/data/db.json.bak backend/.env opencode.json openconfig.json
```

Add the paths to `.gitignore` in a separate reviewed change, verify
`git status --short` shows no content diff for the protected files, and commit
only the index/ignore change. Do **not** use `git rm` without `--cached`, and
do **not** run `git stash pop`, `git stash drop`, or `git stash apply`:
`stash@{0}` must remain intact and untouched.

## 4. History purge (controlled, destructive history rewrite — approval required)

If protected files or secrets are present in Git history, a history rewrite is
required to purge them. This is a separate, explicitly approved operation:

1. Coordinate a freeze on all pushes to the default branch.
2. Use an audited history-filtering tool (for example `git filter-repo`) on a
   fresh mirror clone, never on the shared working tree.
3. Purge **all history** references to the protected paths and exposed secret
   values from the mirror clone.
4. Have a second reviewer verify the cleaned mirror contains no protected path
   in any commit (`git log --all -- <path>` returns empty).
5. Force-push the rewritten history only after written approval, then require
   every contributor to re-clone. Treat all previously exposed secrets as
   compromised even after the history purge and complete the rotation in
   section 2.

## 5. Non-destructive verification checklist

- [ ] SHA-256 checksums of the protected files are unchanged.
- [ ] `stash@{0}` was not applied, popped, dropped or modified.
- [ ] No local server (`npm start` / `node backend/src/server.js`) was started.
- [ ] No protected file appears in the staged diff (`git diff --cached --name-only`).
- [ ] Rotated secrets are stored only in the deployment secret manager.
- [ ] History-purge evidence (if performed) is attached to the security ticket.
