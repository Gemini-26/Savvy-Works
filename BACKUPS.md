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

1. Create a **new** Supabase project. Never restore on top of a live one.
2. Load the database (connection string from the new project's **Connect** button,
   session pooler, with the database password):

   ```powershell
   cd "<backup folder>\database"
   psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql --command "SET session_replication_role = replica" --file data.sql --dbname "<connection string>"
   ```

3. Put the files back, one bucket at a time (repeat for `job-documents`,
   `profile-documents`, `face-checks`, `avatars`):

   ```powershell
   supabase link --project-ref <new ref>
   supabase storage cp -r "<backup root>\files\job-photos" ss:///job-photos --experimental
   ```

4. Redeploy the edge functions from this repo (`supabase functions deploy`) and
   set the secrets listed above (`supabase secrets set ...`).
5. Re-run `node scripts/setup-clock-out-push.mjs` (the cron job's vault secrets
   are not in the backup).
6. Point the app at the new project: update `VITE_SUPABASE_URL` /
   `VITE_SUPABASE_ANON_KEY` in `.env` and on Vercel, and redeploy.
   Update the PayFast notify URL if it changed.
