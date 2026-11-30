// Off-site backup of the live Savvy Works system. Run: node scripts/backup.mjs
//
// What it saves, into one dated folder per run:
//   database/roles.sql   database roles (who-can-do-what accounts)
//   database/schema.sql  tables, functions, security (RLS) rules, triggers
//   database/data.sql    every row: jobs, invoices, payments, clock-ins, policies,
//                        logins (auth.users), file records, ...
//   database/extras.sql  Storage security rules + scheduled jobs (not in Supabase's dump)
// and into one shared files/ folder (only new or changed files are downloaded):
//   files/<bucket>/...   every photo, signature, document and avatar in Storage
//
// It only READS from Supabase. Nothing on the live system is changed.
//
// Where it goes: the company OneDrive (so it is off this PC and off Supabase),
// or the folder given with --to "D:\Some folder". The last 12 dated database
// backups are kept; older ones are deleted. Files in files/ are never deleted,
// even if they are deleted in the app.
//
// Needs: the Supabase CLI logged in and linked, Git Bash, and PostgreSQL 17's
// pg_dump (the official binaries zip unzipped into %USERPROFILE%\Tools\PostgreSQL17,
// or a normal PostgreSQL install). No passwords are stored:
// the CLI hands out a short-lived database login and the storage key per run.
//
// How to restore: see BACKUPS.md.

import { execFileSync, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync, appendFileSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const PROJECT_REF = 'hjlrusqzgqgwooyefzcp'
const SUPABASE_URL = `https://${PROJECT_REF}.supabase.co`
const KEEP_DATABASE_BACKUPS = 12
const PARALLEL_DOWNLOADS = 3

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

// ---------- where to save ----------
function pickBackupRoot() {
  const i = process.argv.indexOf('--to')
  if (i !== -1 && process.argv[i + 1]) return process.argv[i + 1]
  const oneDrive = join(homedir(), 'OneDrive - Savvy Civils & Plumbing')
  if (existsSync(oneDrive)) return join(oneDrive, 'Savvy Works Backups')
  return join(homedir(), 'Savvy Works Backups')
}

const root = pickBackupRoot()
const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '')
const runDir = join(root, `database-${stamp}`)
const partialDir = runDir + '.incomplete'
const filesDir = join(root, 'files')
const logFile = join(root, 'backup-log.txt')
mkdirSync(partialDir, { recursive: true })
mkdirSync(filesDir, { recursive: true })

function log(msg) {
  const line = `${new Date().toISOString()}  ${msg}`
  console.log(msg)
  appendFileSync(logFile, line + '\n')
}

// ---------- tools ----------
function findPgBin() {
  const candidates = [
    join(homedir(), 'Tools', 'PostgreSQL17', 'pgsql', 'bin'),
    'C:\\Program Files\\PostgreSQL\\18\\bin',
    'C:\\Program Files\\PostgreSQL\\17\\bin',
  ]
  for (const p of candidates) {
    if (existsSync(join(p, 'pg_dump.exe'))) return p
  }
  const r = spawnSync('where.exe', ['pg_dump'], { encoding: 'utf8' })
  if (r.status === 0) return dirname(r.stdout.split(/\r?\n/)[0].trim())
  throw new Error('pg_dump not found. Unzip PostgreSQL 17 binaries (get.enterprisedb.com, *-windows-x64-binaries.zip) into %USERPROFILE%\\Tools\\PostgreSQL17')
}

function findBash() {
  for (const p of ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe']) {
    if (existsSync(p)) return p
  }
  throw new Error('Git Bash not found (needed to run the Supabase dump scripts).')
}

// Run the Supabase CLI without a shell, so SQL with quotes or % signs reaches it
// untouched. The npm install is a Node script behind a .cmd wrapper.
let cliJs
function findCliJs() {
  if (cliJs !== undefined) return cliJs
  cliJs = null
  const r = spawnSync('where.exe', ['supabase.cmd'], { encoding: 'utf8' })
  for (const line of (r.stdout || '').split(/\r?\n/).filter(Boolean)) {
    const js = join(dirname(line.trim()), 'node_modules', 'supabase', 'dist', 'supabase.js')
    if (existsSync(js)) { cliJs = js; break }
  }
  return cliJs
}

function supabase(args, opts = {}) {
  const o = { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, timeout: 180000, ...opts }
  const js = findCliJs()
  if (js) return execFileSync(process.execPath, [js, ...args], o)
  return execFileSync('supabase', args, o) // a real supabase.exe on PATH
}

// The CLI can print notices (e.g. "A new version is available") before or after
// its JSON, especially when run from Task Scheduler. Keep only the JSON.
function jsonFrom(out) {
  const starts = [out.indexOf('['), out.indexOf('{')].filter(i => i !== -1)
  const start = Math.min(...starts)
  const end = Math.max(out.lastIndexOf(']'), out.lastIndexOf('}'))
  return JSON.parse(out.slice(start, end + 1))
}

// ---------- 1. database ----------
// Uses exactly the scripts Supabase's own `supabase db dump` would run (we get
// them with --dry-run, which also hands out a short-lived login), and runs them
// with the local pg_dump instead of Docker.
function dumpDatabase(pgBin, bash) {
  const dbDir = join(partialDir, 'database')
  mkdirSync(dbDir, { recursive: true })
  const parts = [
    ['roles.sql', ['--role-only']],
    ['schema.sql', []],
    // The two excluded tables are Supabase internals that a new project will not let
    // us write to (found in the 2026-11-30 restore test); they hold no app data.
    ['data.sql', ['--data-only', '--use-copy', '-x', 'storage.buckets_vectors', '-x', 'storage.vector_indexes']],
  ]
  for (const [file, flags] of parts) {
    // One retry: the database connection through the pooler occasionally drops.
    try {
      dumpPart(dbDir, file, flags, pgBin, bash)
    } catch (e) {
      log(`  ${file}: first try failed (${e.message.split('\n')[0]}), retrying once`)
      dumpPart(dbDir, file, flags, pgBin, bash)
    }
  }
  dumpExtras(dbDir)
}

// Things Supabase's own dump leaves out (found in the 2026-11-30 restore test):
//  - the security rules on Storage (who may see/upload photos and documents),
//    because schema.sql skips the whole storage schema
//  - the scheduled jobs (pg_cron), e.g. the 17:00 auto clock-out
function dumpExtras(dbDir) {
  const q = (sql) => {
    const rows = jsonFrom(supabase(['db', 'query', '--linked', '-o', 'json', '--agent', 'no', sql]))
    return (Array.isArray(rows) ? rows : rows.rows).map(r => r.s)
  }
  const policies = q(
    "select format('create policy %I on %I.%I as %s for %s to %s%s%s;', policyname, schemaname, tablename, permissive, cmd, " +
    "(select string_agg(quote_ident(r), ', ') from unnest(roles) r), " +
    "case when qual is not null then ' using (' || qual || ')' else '' end, " +
    "case when with_check is not null then ' with check (' || with_check || ')' else '' end) as s " +
    "from pg_policies where schemaname = 'storage' order by tablename, policyname")
  const jobs = q("select format('select cron.schedule(%L, %L, %L);', jobname, schedule, command) as s from cron.job order by jobname")
  const out = join(dbDir, 'extras.sql')
  writeFileSync(out, [
    '-- Restored after data.sql by scripts/restore-backup.mjs.',
    `-- Storage security rules (${policies.length})`,
    ...policies.map(p => `drop policy if exists ${p.match(/^create policy ("[^"]+"|\S+) on (\S+)/).slice(1).join(' on ')};\n${p}`),
    '',
    `-- Scheduled jobs (${jobs.length}). They need the vault secrets: run scripts/setup-clock-out-push.mjs after a restore.`,
    ...jobs,
    '',
  ].join('\n'))
  log(`  database/extras.sql  ${policies.length} storage rules, ${jobs.length} scheduled job(s)`)
  if (policies.length === 0) throw new Error('No storage security rules found: refusing to save an incomplete backup')
}

function dumpPart(dbDir, file, flags, pgBin, bash) {
  {
    const script = supabase(['db', 'dump', '--linked', '--dry-run', ...flags])
    const start = script.indexOf('#!/usr/bin/env bash')
    if (start === -1) throw new Error(`Supabase CLI did not return a dump script for ${file}`)
    const out = join(dbDir, file)
    const pgBinUnix = '/' + pgBin.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => d.toLowerCase())
    // The CLI writes "--quote-all-identifier"; Linux pg_dump accepts that shortening,
    // the Windows build only accepts the full option name.
    const body = script.slice(start).replace(/--quote-all-identifier(?=\s)/g, '--quote-all-identifiers')
    const r = spawnSync(bash, ['-c', `export PATH="${pgBinUnix}:$PATH"; bash -s > "$OUT"`], {
      input: body,
      env: { ...process.env, OUT: out.replace(/\\/g, '/') },
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: 15 * 60 * 1000,
    })
    if (r.status !== 0) {
      // pg_dump always warns about circular foreign keys on a data-only dump (normal
      // here: the restore turns triggers off). Show only the lines that are not that.
      const why = (r.stderr || '').split(/\r?\n/)
        .filter(l => l.trim() && !/^pg_dump: (warning|detail|hint):/.test(l))
        .join('\n').replace(/PGPASSWORD=\S+/g, 'PGPASSWORD=***').slice(-800)
      throw new Error(`Dumping ${file} failed (exit ${r.status ?? r.signal ?? r.error?.message}): ${why || 'no error text'}`)
    }
    const size = statSync(out).size
    if (file !== 'roles.sql' && size < 10000) throw new Error(`${file} is suspiciously small (${size} bytes)`)
    log(`  database/${file}  ${(size / 1024 / 1024).toFixed(1)} MB`)
  }
}

// ---------- 2. files in Storage ----------
function listStorageObjects() {
  const out = supabase(['db', 'query', '--linked', '-o', 'json', '--agent', 'no',
    "select bucket_id, name, coalesce((metadata->>'size')::bigint, -1) as size, updated_at from storage.objects where name not like '%.emptyFolderPlaceholder' order by bucket_id, name"])
  // Outside an AI agent the CLI prints a plain array; inside one it wraps it as { rows }.
  const parsed = jsonFrom(out)
  const rows = Array.isArray(parsed) ? parsed : parsed.rows
  if (!Array.isArray(rows)) throw new Error('Unexpected file list from the Supabase CLI')
  return rows
}

function serviceKey() {
  const out = supabase(['projects', 'api-keys', '--project-ref', PROJECT_REF, '-o', 'json'])
  const keys = jsonFrom(out)
  const k = keys.find(k => k.name === 'service_role') || keys.find(k => k.type === 'secret')
  if (!k?.api_key) throw new Error('Could not get the storage key from the Supabase CLI')
  return k.api_key
}

// Object names can contain characters Windows does not allow in file names.
const safe = s => s.replace(/[<>:"\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '_')

async function downloadFiles() {
  const objects = listStorageObjects()
  const key = serviceKey()
  let fetched = 0, skipped = 0, bytes = 0
  const failed = []

  const queue = [...objects]
  async function worker() {
    while (queue.length) {
      const o = queue.shift()
      const local = join(filesDir, safe(o.bucket_id), ...o.name.split('/').map(safe))
      if (existsSync(local) && (o.size < 0 || statSync(local).size === Number(o.size)) && statSync(local).mtimeMs >= Date.parse(o.updated_at)) {
        skipped++
        continue
      }
      try {
        const url = `${SUPABASE_URL}/storage/v1/object/authenticated/${encodeURIComponent(o.bucket_id)}/${o.name.split('/').map(encodeURIComponent).join('/')}`
        // Supabase answers 429 (too many requests) when we go too fast: wait and retry.
        let res
        for (let attempt = 0; ; attempt++) {
          res = await fetch(url, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
          if (res.ok || attempt >= 6 || !(res.status === 429 || res.status >= 500)) break
          await res.body?.cancel()
          await new Promise(r => setTimeout(r, 2000 * 2 ** attempt))
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        mkdirSync(dirname(local), { recursive: true })
        const tmp = local + '.part'
        await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
        renameSync(tmp, local)
        fetched++
        bytes += statSync(local).size
      } catch (e) {
        failed.push(`${o.bucket_id}/${o.name}: ${e.message}`)
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, worker))

  log(`  files: ${objects.length} in Storage, ${fetched} downloaded (${(bytes / 1024 / 1024).toFixed(1)} MB), ${skipped} already backed up, ${failed.length} failed`)
  for (const f of failed.slice(0, 20)) log(`    FAILED ${f}`)
  writeFileSync(join(partialDir, 'files-list.json'), JSON.stringify(objects, null, 1))
  return { total: objects.length, failed: failed.length }
}

// ---------- 3. keep the last N database backups ----------
function prune() {
  const runs = readdirSync(root).filter(n => /^database-\d{4}-\d{2}-\d{2}_\d{4}$/.test(n)).sort()
  for (const old of runs.slice(0, Math.max(0, runs.length - KEEP_DATABASE_BACKUPS))) {
    rmSync(join(root, old), { recursive: true, force: true })
    log(`  removed old backup ${old}`)
  }
  for (const n of readdirSync(root).filter(n => n.endsWith('.incomplete') && join(root, n) !== partialDir)) {
    rmSync(join(root, n), { recursive: true, force: true })
  }
}

// ---------- run ----------
log(`Backup started -> ${runDir}`)
try {
  const pgBin = findPgBin()
  const bash = findBash()
  dumpDatabase(pgBin, bash)
  const files = await downloadFiles()
  writeFileSync(join(partialDir, 'README.txt'),
    `Savvy Works backup taken ${new Date().toString()}\n` +
    `Project: ${PROJECT_REF}\n` +
    `Photos/documents: ${files.total} files, kept in the shared "files" folder next to this one.\n` +
    `How to restore: see BACKUPS.md in the savvy-works code folder.\n`)
  renameSync(partialDir, runDir)
  prune()
  if (files.failed) {
    log(`Backup finished WITH PROBLEMS: ${files.failed} file(s) could not be downloaded (database is fine).`)
    process.exitCode = 2
  } else {
    log('Backup finished OK.')
  }
} catch (e) {
  log(`BACKUP FAILED: ${e.message}`)
  process.exitCode = 1
}
