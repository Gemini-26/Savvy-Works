#!/usr/bin/env node
/**
 * Switches on the Credential Vault (Users › Credential Vault).
 *
 *   1. checks the vault tables exist (migration 20261130100000 applied)
 *   2. makes up the encryption key and stores it as the edge function secret
 *      CREDENTIAL_VAULT_KEY — only if there is no key yet. Replacing a key
 *      would make every password already saved unreadable, so that needs
 *      --replace-key on purpose.
 *   3. deploys credential-vault, plus create-user and change-password (they
 *      now save logins into the vault)
 *
 * Usage:   node scripts/setup-credential-vault.mjs
 * Needs:   the Supabase CLI logged in and linked (npx supabase link).
 *
 * The key is shown ONCE on screen at the end so you can keep a copy in a
 * password manager. Without it, a lost/replaced key means lost passwords.
 * It never goes on a command line: it travels through a short-lived temp
 * file (git-ignored, deleted afterwards).
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const replaceKey = process.argv.includes('--replace-key')
const shell = process.platform === 'win32'

const run = (cmdArgs, label) => {
  const r = spawnSync('npx', cmdArgs, { cwd: root, stdio: 'inherit', shell })
  if (r.status !== 0) throw new Error(label)
}
const capture = (cmdArgs) => spawnSync('npx', cmdArgs, { cwd: root, encoding: 'utf8', shell })

// 1. Tables there?
const probeSql = "select count(*) as n from information_schema.tables where table_schema = 'public' and table_name = 'credential_vault_entries'"
const probe = capture(['supabase', 'db', 'query', '--linked', '-o', 'json', shell ? `"${probeSql}"` : probeSql])
if (!/"n":\s*"?1"?/.test(probe.stdout || '')) {
  console.error('\n❌ The database does not have the Credential Vault tables yet. Run this first:\n\n   npx supabase db push --linked\n')
  process.exit(1)
}

// 2. Key
const list = capture(['supabase', 'secrets', 'list'])
const hasKey = /CREDENTIAL_VAULT_KEY/.test(list.stdout || '')
let newKey = null

if (hasKey && !replaceKey) {
  console.log('1/2  CREDENTIAL_VAULT_KEY is already set — keeping it.')
} else {
  if (hasKey) console.log('⚠️  --replace-key: passwords saved with the old key will no longer open.')
  newKey = crypto.randomBytes(32).toString('base64')
  const tmpName = `.env.vault-key.${process.pid}.tmp`
  const tmp = path.join(root, tmpName)
  let failure = null
  try {
    console.log('1/2  Storing the encryption key as CREDENTIAL_VAULT_KEY')
    fs.writeFileSync(tmp, `CREDENTIAL_VAULT_KEY=${newKey}\n`, { mode: 0o600 })
    run(['supabase', 'secrets', 'set', '--env-file', tmpName], 'set CREDENTIAL_VAULT_KEY')
  } catch (err) {
    failure = err.message
  } finally {
    if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true })
  }
  if (failure) {
    console.error(`\n❌ Failed: ${failure}\n`)
    process.exit(1)
  }
}

// 3. Functions
console.log('\n2/2  Deploying credential-vault, create-user and change-password')
try {
  for (const fn of ['credential-vault', 'create-user', 'change-password']) {
    run(['supabase', 'functions', 'deploy', fn], `deploy ${fn}`)
  }
} catch (err) {
  console.error(`\n❌ Failed: ${err.message}\n`)
  process.exit(1)
}

console.log('\n✅ The Credential Vault is switched on (Users › Credential Vault).')
if (newKey) {
  console.log(`
────────────────────────────────────────────────────────────────────
  Save this key in your password manager NOW. It is not shown again.
  If it is ever lost or replaced, saved passwords cannot be opened.

  CREDENTIAL_VAULT_KEY = ${newKey}
────────────────────────────────────────────────────────────────────
`)
}
