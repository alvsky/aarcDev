#!/usr/bin/env node
// Čitanje i zatvaranje aarc stavki iz drugih repozitorija (za Claude Code).
//
// Prijavljuje se kao običan korisnik (račun "Claude") s anon ključem, pa vrijede
// ista RLS pravila kao u aplikaciji. Nikad ne koristiti service_role ključ ovdje.
import { createClient } from '@supabase/supabase-js'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { parseArgs, parseEnv, stripVTControlCharacters } from 'node:util'

const HELP = `aarc-items — stavke (bugovi, ideje, zadaci) iz aarca

  login                        upiši e-mail i lozinku računa Claude
  projects                     projekti koje taj račun vidi
  link <id-projekta>           poveži trenutni repozitorij s projektom (.aarc.json)
  list [--kind bug|idea|task] [--all]
                               otvorene stavke (--all: i testing, done, rejected)
  show <id>                    opis, koraci, poruke i screenshotovi jedne stavke
  start <id>                   faza -> in_progress
  testing <id>                 faza -> testing (popravljeno, čeka provjeru)
  done <id> [--note "..."]     faza -> done

<id> može biti i samo početak id-a (kako ga ispisuje list).`

const CREDENTIALS = join(homedir(), '.config', 'aarc', 'credentials.json')
const LINK_FILE = '.aarc.json'
const ACTIVE = ['accepted', 'in_progress', 'testing']
const HIDDEN = ['testing', 'done', 'rejected']

function fail(message) {
  console.error(message)
  process.exit(1)
}

// Tekst stavki pišu korisnici — bez kontrolnih znakova na terminal.
const clean = (text) =>
  stripVTControlCharacters(String(text ?? '')).replace(/(?![\n\t])\p{Cc}/gu, '')

function check({ data, error }) {
  if (error) fail(`Greška baze: ${error.message}`)
  return data
}

function supabaseConfig() {
  const envFile = join(dirname(fileURLToPath(import.meta.url)), '..', '.env')
  const env = {
    ...(existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {}),
    ...process.env,
  }
  if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
    fail(`Nedostaje VITE_SUPABASE_URL ili VITE_SUPABASE_ANON_KEY u ${envFile}`)
  }
  return [env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY]
}

async function signIn({ email, password }) {
  const supabase = createClient(...supabaseConfig(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) fail(`Prijava nije uspjela: ${error.message}`)
  return { supabase, userId: data.user.id }
}

function ask(question, { hidden = false } = {}) {
  let muted = false
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!muted) process.stdout.write(chunk, encoding)
      done()
    },
  })
  const rl = createInterface({ input: process.stdin, output, terminal: true })
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close()
      if (hidden) process.stdout.write('\n')
      resolve(answer)
    })
    muted = hidden
  })
}

async function login() {
  if (!process.stdin.isTTY) fail('login pokreni sam u terminalu (traži lozinku).')
  const email = (await ask('E-mail računa Claude: ')).trim()
  const password = await ask('Lozinka: ', { hidden: true })
  await signIn({ email, password })
  mkdirSync(dirname(CREDENTIALS), { recursive: true, mode: 0o700 })
  writeFileSync(CREDENTIALS, JSON.stringify({ email, password }), { mode: 0o600 })
  chmodSync(CREDENTIALS, 0o600)
  console.log(`Prijava radi. Spremljeno u ${CREDENTIALS}`)
}

function linkedProjectId() {
  let dir = process.cwd()
  while (true) {
    const file = join(dir, LINK_FILE)
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).projectId
    if (dirname(dir) === dir) {
      fail(`Repozitorij nije povezan. Pokreni "projects" pa "link <id-projekta>".`)
    }
    dir = dirname(dir)
  }
}

async function listProjects(supabase) {
  return check(await supabase.from('projects').select('id, name').order('name'))
}

async function fetchItems(supabase) {
  return check(
    await supabase
      .from('items')
      .select('*')
      .eq('project_id', linkedProjectId())
      .order('created_at', { ascending: true }),
  )
}

async function findItem(supabase, prefix) {
  if (!prefix) fail('Nedostaje id stavke.')
  const matches = (await fetchItems(supabase)).filter((i) => i.id.startsWith(prefix))
  if (matches.length !== 1) {
    fail(matches.length ? `Više stavki počinje s ${prefix}.` : `Nema stavke ${prefix}.`)
  }
  return matches[0]
}

const summary = (i) =>
  `${i.id.slice(0, 8)}  ${i.kind.padEnd(4)}  ${i.stage.padEnd(11)}  ${i.priority.padEnd(4)}  ` +
  `${i.platform ?? '-'}  ${clean(i.title).replace(/\s+/g, ' ')}`

async function list(supabase, { kind, all }) {
  const rank = { high: 0, med: 1, low: 2 }
  const items = (await fetchItems(supabase))
    .filter((i) => (!kind || i.kind === kind) && (all || !HIDDEN.includes(i.stage)))
    .sort((a, b) => rank[a.priority] - rank[b.priority])
  console.log(items.length ? items.map(summary).join('\n') : 'Nema stavki.')
}

// FK-ovi pokazuju na auth.users, ne na profiles — imena se spajaju ručno.
async function namesById(supabase, ids) {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return new Map()
  const profiles = check(await supabase.from('profiles').select('id, full_name').in('id', unique))
  return new Map(profiles.map((p) => [p.id, p.full_name]))
}

// Screenshotovi su u privatnom bucketu; spremaju se lokalno da ih Claude može otvoriti.
async function downloadScreenshots(supabase, itemId) {
  const rows = check(
    await supabase
      .from('item_screenshots')
      .select('id, url, name')
      .eq('item_id', itemId)
      .order('created_at', { ascending: true }),
  )
  const dir = join(tmpdir(), 'aarc-items', itemId)
  const files = []
  for (const row of rows) {
    const { data, error } = await supabase.storage.from('chat-attachments').download(row.url)
    if (error) {
      files.push(`(nije dohvaćen: ${clean(row.name)} — ${error.message})`)
      continue
    }
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    // Ime datoteke slažemo sami — row.name je korisnički unos.
    const ext = extname(row.url).replace(/[^.a-z0-9]/gi, '')
    const file = join(dir, `${row.id}${ext}`)
    writeFileSync(file, Buffer.from(await data.arrayBuffer()), { mode: 0o600 })
    files.push(file)
  }
  return files
}

async function show(supabase, prefix) {
  const item = await findItem(supabase, prefix)
  const messages = check(
    await supabase
      .from('messages')
      .select('author_id, body, created_at')
      .eq('item_id', item.id)
      .order('created_at', { ascending: true }),
  )
  const names = await namesById(supabase, [item.created_by, ...messages.map((m) => m.author_id)])
  const files = await downloadScreenshots(supabase, item.id)

  console.log(summary(item))
  console.log(`Prijavio/la: ${clean(names.get(item.created_by) ?? '?')}, ${item.created_at}`)
  const section = (title, text) => text && console.log(`\n## ${title}\n${text}`)
  section('Opis', clean(item.description))
  section('Koraci', clean(item.steps))
  section('Bilješka o rješenju', clean(item.resolution_note))
  section(
    'Poruke',
    messages
      .filter((m) => m.body)
      .map((m) => `${clean(names.get(m.author_id) ?? '?')}: ${clean(m.body)}`)
      .join('\n'),
  )
  section('Screenshotovi', files.join('\n'))
}

// Isti stupci koje postavljaju akcije u src/stores/items.js (accept, markDone) —
// promijeni li se ondje, promijeni i ovdje.
function stageUpdate(item, stage, userId, note) {
  const now = new Date().toISOString()
  const update = { stage }
  if (ACTIVE.includes(stage) && !item.accepted_at) {
    Object.assign(update, { accepted_by: userId, accepted_at: now })
  }
  if (stage === 'done') {
    Object.assign(update, {
      completed_by: userId,
      completed_at: now,
      resolution_note: note?.trim() || null,
    })
  }
  return update
}

async function setStage({ supabase, userId }, prefix, stage, note) {
  const item = await findItem(supabase, prefix)
  if (['done', 'rejected'].includes(item.stage)) {
    fail(`Stavka je već ${item.stage}; ponovno je otvori u aplikaciji.`)
  }
  const updated = check(
    await supabase
      .from('items')
      .update(stageUpdate(item, stage, userId, note))
      .eq('id', item.id)
      .select('id'),
  )
  if (!updated.length) fail('Stavka nije promijenjena (nema pristupa?).')
  console.log(`${item.id.slice(0, 8)}: ${item.stage} -> ${stage}`)
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    kind: { type: 'string' },
    all: { type: 'boolean' },
    note: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})
const [command, arg] = positionals
const stages = { start: 'in_progress', testing: 'testing', done: 'done' }
const commands = ['login', 'projects', 'link', 'list', 'show', ...Object.keys(stages)]

if (values.help || !commands.includes(command)) {
  console.log(HELP)
  process.exit(command && !values.help ? 1 : 0)
}

if (command === 'login') {
  await login()
} else {
  if (!existsSync(CREDENTIALS)) {
    fail(`Nema prijave. Pokreni u terminalu: node ${fileURLToPath(import.meta.url)} login`)
  }
  const session = await signIn(JSON.parse(readFileSync(CREDENTIALS, 'utf8')))
  const { supabase } = session

  if (command === 'projects') {
    for (const p of await listProjects(supabase)) console.log(`${p.id}  ${clean(p.name)}`)
  } else if (command === 'link') {
    const project = (await listProjects(supabase)).find((p) => p.id === arg)
    if (!project) fail('Taj projekt ne postoji ili mu račun Claude nema pristup.')
    writeFileSync(LINK_FILE, JSON.stringify({ projectId: project.id }, null, 2) + '\n')
    console.log(`Povezano s projektom "${clean(project.name)}".`)
  } else if (command === 'list') {
    await list(supabase, values)
  } else if (command === 'show') {
    await show(supabase, arg)
  } else {
    await setStage(session, arg, stages[command], values.note)
  }
}
