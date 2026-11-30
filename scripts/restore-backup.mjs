// Load a backup made by scripts/backup.mjs into a NEW, EMPTY Supabase project.
// Tested end to end on 2026-11-30 against a throwaway project (see BACKUPS.md).
//
//   $env:RESTORE_DB_URL = "postgresql://postgres.<new ref>:<password>@<pooler host>:5432/postgres?sslmode=require"
//
//   1. Database (about 5 min, all-or-nothing):
//      node scripts/restore-backup.mjs "<backup root>\database-YYYY-MM-DD_HHMM"
//   2. Photos and documents (needs step 1 first):
//      node scripts/restore-backup.mjs "<backup root>\database-YYYY-MM-DD_HHMM" --files --project-ref <new ref>
//
// Other options:  --extras-only   re-run only the storage rules + scheduled jobs
//                 --sample N      with --files: only N files per bucket (for a test)
//
// RESTORE_DB_URL comes from the new project's Connect button (Session pooler).
// The script refuses to touch the live project.

import { spawn, spawnSync, execSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { homedir, tmpdir } from 'node:os'

const LIVE_REF = 'hjlrusqzgqgwooyefzcp'

// Supabase-internal tables a new project will not let us write to. They never hold
// app data. (Backup folders from database-2026-11-30_1330 onwards no longer contain them.)
const SKIP_TABLES = ['"storage"."buckets_vectors"', '"storage"."vector_indexes"']

const args = process.argv.slice(2)
const opt = name => { const i = args.indexOf(name); return i === -1 ? undefined : args[i + 1] }
const folder = args[0]
const url = process.env.RESTORE_DB_URL
if (!folder || folder.startsWith('--') || !url) {
  console.error('Usage: set RESTORE_DB_URL, then: node scripts/restore-backup.mjs "<backup folder>" [--files --project-ref <ref>]')
  process.exit(1)
}
if (url.includes(LIVE_REF) || opt('--project-ref') === LIVE_REF) {
  console.error('REFUSING: that is the LIVE project. Restore into a new, empty project.')
  process.exit(1)
}
const runDir = basename(folder).toLowerCase() === 'database' ? dirname(folder) : folder
const dbDir = join(runDir, 'database')
for (const f of ['roles.sql', 'schema.sql', 'data.sql']) {
  if (!existsSync(join(dbDir, f))) { console.error(`Missing ${f} in ${dbDir}`); process.exit(1) }
}

function findPsql() {
  for (const p of [join(homedir(), 'Tools', 'PostgreSQL17', 'pgsql', 'bin'), 'C:\\Program Files\\PostgreSQL\\18\\bin', 'C:\\Program Files\\PostgreSQL\\17\\bin']) {
    if (existsSync(join(p, 'psql.exe'))) return join(p, 'psql.exe')
  }
  return 'psql'
}
const quietEnv = { ...process.env, PGOPTIONS: '-c client_min_messages=warning' }

function sqlValue(query) {
  const r = spawnSync(findPsql(), ['-tAX', '-v', 'ON_ERROR_STOP=1', '-c', query, '--dbname', url], { encoding: 'utf8', env: quietEnv, maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(r.stderr.trim())
  return r.stdout.trim()
}

// ---------- step 1: database ----------
function filteredData() {
  const lines = readFileSync(join(dbDir, 'data.sql'), 'utf8').split('\n')
  const out = []
  let skipping = false
  for (const line of lines) {
    if (!skipping && line.startsWith('COPY ') && SKIP_TABLES.some(t => line.startsWith(`COPY ${t} `))) { skipping = true; continue }
    if (skipping) { if (line === '\\.' || line === '\\.\r') skipping = false; continue }
    out.push(line)
  }
  return out.join('\n')
}

function restoreDatabase() {
  console.log(`Restoring ${dbDir}`)
  console.log('This takes about 5 minutes. Nothing is kept unless everything succeeds.')
  const started = Date.now()
  const psql = spawn(findPsql(), [
    '--single-transaction', '--variable', 'ON_ERROR_STOP=1', '--quiet',
    '--file', join(dbDir, 'roles.sql'),
    '--file', join(dbDir, 'schema.sql'),
    '--command', 'SET session_replication_role = replica',
    '--file', '-',
    '--dbname', url,
  ], { stdio: ['pipe', 'ignore', 'inherit'], env: quietEnv })
  psql.stdin.end(filteredData())
  psql.on('close', code => {
    const mins = ((Date.now() - started) / 60000).toFixed(1)
    if (code !== 0) {
      console.error(`RESTORE FAILED (exit ${code}) after ${mins} min. Nothing was kept; the project is still empty.`)
      process.exitCode = code
      return
    }
    console.log(`Database restored OK in ${mins} min.`)
    restoreExtras()
  })
}

// Storage security rules + scheduled jobs (extras.sql).
function restoreExtras() {
  const file = join(dbDir, 'extras.sql')
  if (!existsSync(file)) {
    console.error('WARNING: this backup has no extras.sql (folders older than database-2026-11-30_1330). Storage security rules')
    console.error('and the auto clock-out job must be recreated from supabase/migrations by hand. Ask Claude.')
    process.exitCode = 3
    return
  }
  const r = spawnSync(findPsql(), ['--single-transaction', '--variable', 'ON_ERROR_STOP=1', '--quiet', '--file', file, '--dbname', url], { stdio: ['ignore', 'ignore', 'inherit'], env: quietEnv })
  if (r.status !== 0) { console.error('Storage rules / scheduled jobs FAILED to restore (the data is fine).'); process.exitCode = r.status || 1; return }
  console.log('Storage security rules and scheduled jobs restored.')
  console.log('Next: node scripts/restore-backup.mjs "<this folder>" --files --project-ref <new ref>')
}

// ---------- step 2: files ----------
// Same file-name cleaning as scripts/backup.mjs.
const safe = s => s.replace(/[<>:"\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '_')

async function restoreFiles() {
  const ref = opt('--project-ref')
  if (!ref) { console.error('--files needs --project-ref <new project ref>'); process.exit(1) }
  if (!url.includes(ref)) { console.error('RESTORE_DB_URL and --project-ref point at different projects.'); process.exit(1) }
  const filesDir = join(dirname(runDir), 'files')
  if (!existsSync(filesDir)) { console.error(`No files folder at ${filesDir}`); process.exit(1) }

  // The restored database already lists every file (storage.objects); only the
  // file contents are missing. Remember who owned each one: uploading resets it.
  const objects = JSON.parse(sqlValue(
    "select coalesce(json_agg(t order by bucket_id, name), '[]') from (select bucket_id, name, owner, owner_id, created_at, " +
    "coalesce(metadata->>'mimetype', 'application/octet-stream') as mime from storage.objects " +
    "where name not like '%.emptyFolderPlaceholder') t"))
  let todo = objects
  const sample = Number(opt('--sample') || 0)
  if (sample) {
    const per = {}
    todo = objects.filter(o => (per[o.bucket_id] = (per[o.bucket_id] || 0) + 1) <= sample)
  }

  const keysJson = execSync(`supabase projects api-keys --project-ref ${ref} -o json --agent no`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const keys = JSON.parse(keysJson.slice(keysJson.indexOf('['), keysJson.lastIndexOf(']') + 1))
  const key = (keys.find(k => k.name === 'service_role') || keys.find(k => k.type === 'secret'))?.api_key
  if (!key) throw new Error('Could not get the new project\'s storage key')
  const base = `https://${ref}.supabase.co/storage/v1/object`

  console.log(`Uploading ${todo.length} of ${objects.length} files to ${ref} ...`)
  let done = 0
  const failed = []
  const queue = [...todo]
  async function worker() {
    while (queue.length) {
      const o = queue.shift()
      const local = join(filesDir, safe(o.bucket_id), ...o.name.split('/').map(safe))
      if (!existsSync(local)) { failed.push(`${o.bucket_id}/${o.name}: not in the backup`); continue }
      const body = readFileSync(local)
      let res
      for (let attempt = 0; ; attempt++) {
        res = await fetch(`${base}/${encodeURIComponent(o.bucket_id)}/${o.name.split('/').map(encodeURIComponent).join('/')}`, {
          method: 'POST',
          headers: { apikey: key, Authorization: `Bearer ${key}`, 'x-upsert': 'true', 'content-type': o.mime },
          body,
        })
        if (res.ok || attempt >= 6 || !(res.status === 429 || res.status >= 500)) break
        await new Promise(r => setTimeout(r, 2000 * 2 ** attempt))
      }
      if (res.ok) { done++; if (done % 100 === 0) console.log(`  ${done} uploaded`) }
      else failed.push(`${o.bucket_id}/${o.name}: HTTP ${res.status} ${(await res.text()).slice(0, 120)}`)
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker))

  // Put the original owners and dates back.
  const tmp = mkdtempSync(join(tmpdir(), 'restore-'))
  const fixFile = join(tmp, 'owners.sql')
  writeFileSync(fixFile,
    `update storage.objects o set owner = v.owner, owner_id = v.owner_id, created_at = v.created_at
     from json_populate_recordset(null::storage.objects, $json$${JSON.stringify(todo.map(o => ({ bucket_id: o.bucket_id, name: o.name, owner: o.owner, owner_id: o.owner_id, created_at: o.created_at })))}$json$) v
     where o.bucket_id = v.bucket_id and o.name = v.name;`)
  const r = spawnSync(findPsql(), ['-q', '-v', 'ON_ERROR_STOP=1', '-f', fixFile, '--dbname', url], { stdio: ['ignore', 'ignore', 'inherit'], env: quietEnv })
  rmSync(tmp, { recursive: true, force: true })
  if (r.status !== 0) console.error('WARNING: could not put the original file owners back (files are uploaded).')

  console.log(`Files: ${done} uploaded, ${failed.length} failed.`)
  for (const f of failed.slice(0, 20)) console.log(`  FAILED ${f}`)
  if (failed.length) process.exitCode = 2
  else console.log('Next: deploy functions, set secrets, run setup-clock-out-push.mjs, point the app at the new project (BACKUPS.md).')
}

if (args.includes('--files')) await restoreFiles()
else if (args.includes('--extras-only')) restoreExtras()
else restoreDatabase()
