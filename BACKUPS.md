# Backups

Supabase on the Free plan keeps **no** backups of this system. `scripts/backup.mjs`
makes our own copy, off Supabase.

## Taking a backup

**Automatic:** Windows Task Scheduler runs it every **Friday at 13:00** (task
"Savvy Works weekly backup", set up 2026-11-30). If the PC is off then, it runs
as soon as the PC is next on with internet. It needs the user to be signed in to
Windows, the Supabase CLI to stay logged in, and OneDrive to keep syncing. Check
`backup-log.txt` now and then for `Backup finished OK.`

**By hand** (always before a risky change):

```powershell
node scripts/backup.mjs
```

Run the weekly one now / turn it off:

```powershell
Start-ScheduledTask -TaskName "Savvy Works weekly backup"
```
```powershell
Unregister-ScheduledTask -TaskName "Savvy Works weekly backup" -Confirm:$false
```

It only reads from Supabase. Each run saves to
`OneDrive - Savvy Civils & Plumbing\Savvy Works Backups\` (or `--to "D:\Folder"`):

| Folder | What is in it |
|---|---|
| `database-YYYY-MM-DD_HHMM\database\roles.sql` | database roles |
| `database-YYYY-MM-DD_HHMM\database\schema.sql` | tables, functions, security rules, triggers |
| `database-YYYY-MM-DD_HHMM\database\data.sql` | every row, including logins (`auth.users`) and file records |
| `database-YYYY-MM-DD_HHMM\database\extras.sql` | storage security rules + scheduled jobs (Supabase's own dump leaves these out) |
| `files\<bucket>\...` | every photo, signature, document and avatar (shared by all runs; only new or changed files are downloaded) |
| `backup-log.txt` | one line per step of every run; look for `Backup finished OK.` |

The last 12 database backups are kept. Files in `files\` are never deleted.
OneDrive also keeps its own version history of everything in the folder.

Needs: Supabase CLI logged in + linked, Git Bash, and PostgreSQL 17 tools: the
official `postgresql-17.x-windows-x64-binaries.zip` from get.enterprisedb.com
unzipped into `%USERPROFILE%\Tools\PostgreSQL17` (no install needed). The winget
installer link returned 403 on 2026-11-30.

The backup contains customer details, payroll, password hashes and encrypted
Credential Vault entries. Keep the folder private and never put it in this repo
(the repo is public).

## Keep these somewhere safe too (they are NOT in the backup)

Edge-function secrets live only in Supabase. Write them in a password manager:

- `CREDENTIAL_VAULT_KEY`: **without it the Credential Vault entries in the backup can never be read again**
- `PAYFAST_MERCHANT_ID`, `PAYFAST_MERCHANT_KEY`, `PAYFAST_PASSPHRASE`
- `GMAIL_USER`, `GMAIL_APP_PASSWORD`
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`, `FCM_SERVICE_ACCOUNT` (once set)

## Getting one record back (most common)

Someone deleted a job, invoice or document by mistake. Do **not** restore the
whole backup over the live system: that would wipe everything entered since.
Instead, find the row in the newest `data.sql` (each table is a
`COPY "public"."<table>" ...` block) and put just that row back. Ask Claude
to do it: "restore job JB-xxxx from the latest backup".

## Rebuilding everything (Supabase project lost or ruined)

**Tested end to end on 2026-11-30** into a throwaway project (`savvy-works-restore-test`)
without touching live. Result: all 95 tables identical row for row (19,562 rows);
tables, security rules, functions, triggers, indexes, extensions and the scheduled
job identical to live; files uploaded and downloaded back byte-identical; the
9 edge functions deployed; the app signed in against the copy with the
**original** passwords and showed the real jobs, customers and invoices; the
storage security rules let a signed-in admin open a photo and blocked a request
with no login. All 1,072 backed-up files were checked against Supabase's own
checksums (0 bad). Only a sample of 10 files was uploaded (Free plan storage limit).

Steps (database about 5 min, files about 15-30 min for 1 GB):

1. Create a **new** Supabase project (same region, `eu-west-1`). Never restore on
   top of a live one. Note its **ref** and **database password**.
2. Get its connection string: **Connect** button → **Session pooler**. (The host
   can differ from the old project, e.g. `aws-1-...` instead of `aws-0-...`.)
3. Load the database, storage security rules and scheduled job (all-or-nothing;
   the script refuses to touch the live project):

   ```powershell
   $env:RESTORE_DB_URL = "postgresql://postgres.<new ref>:<password>@<pooler host>:5432/postgres?sslmode=require"
   ```
   ```powershell
   node scripts/restore-backup.mjs "<backup root>\database-YYYY-MM-DD_HHMM"
   ```

4. Put the photos and documents back:

   ```powershell
   node scripts/restore-backup.mjs "<backup root>\database-YYYY-MM-DD_HHMM" --files --project-ref <new ref>
   ```

   (`supabase storage cp` does **not** work for this on Windows: it rejects `C:\` paths.)
5. Link the repo to the new project and deploy the 9 functions **by name**
   (`config.toml` also lists `invite-user`, which has no code and was never live;
   a plain `supabase functions deploy` stops on it):

   ```powershell
   supabase link --project-ref <new ref>
   ```
   ```powershell
   foreach ($f in "change-password","create-payfast-payment","create-user","credential-vault","notify-customer-job","notify-customer-status","payfast-itn","send-invoice-receipt","send-push") { supabase functions deploy $f --use-api }
   ```

6. Set the secrets listed above (`supabase secrets set NAME=value`).
7. Run `node scripts/setup-clock-out-push.mjs` (the 17:00 clock-out job is restored,
   but its vault secrets are not in the backup) and `node scripts/payfast-apply.mjs`
   (PayFast's notify URL contains the project ref, so it changes).
8. Point the app at the new project: `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`
   in `.env` and on Vercel, then redeploy. Rebuild the Android app if it has
   the address built in.
9. People sign in with their **existing passwords** (tested). They are signed out
   once, because the new project issues new sessions.

Backup folders older than `database-2026-11-30_1330` (folder times are UTC) have no `extras.sql`: the restore then warns
that the storage security rules and the clock-out job must be recreated by hand.
