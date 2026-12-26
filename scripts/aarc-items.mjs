#!/usr/bin/env node
// Čitanje aarc stavki iz drugih repozitorija (za Claude Code). Samo čitanje:
// razgovara s Edge Functionom items-feed uz tajni ključ, bez korisničkog računa.
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, parseEnv, stripVTControlCharacters } from 'node:util'

const HELP = `aarc-items — stavke (bugovi, ideje, zadaci) iz aarca, samo čitanje

  setup <id-projekta>...       dopusti čitanje tih projekata (id je u adresi /project/<id>)
  link <id-projekta>           poveži trenutni repozitorij s projektom (.aarc.json)
  list [--kind bug|idea|task] [--all]
                               otvorene stavke (--all: i testing, done, rejected)
  show <id>                    opis, koraci i screenshotovi jedne stavke

<id> stavke može biti i samo početak id-a (kako ga ispisuje list).`

const SECRETS = join(homedir(), '.config', 'aarc', 'items.env')
const LINK_FILE = '.aarc.json'
const HIDDEN = ['testing', 'done', 'rejected']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function fail(message) {
  console.error(message)
  process.exit(1)
}

// Tekst stavki pišu korisnici — bez kontrolnih znakova na terminal.
const clean = (text) =>
  stripVTControlCharacters(String(text ?? '')).replace(/(?![\n\t])\p{Cc}/gu, '')

const readEnv = (file) => (existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {})

function setup(ids) {
  if (!ids.length || !ids.every((id) => UUID.test(id))) {
    fail('Navedi jedan ili više id-eva projekata (dio adrese iza /project/).')
  }
  const current = readEnv(SECRETS)
  const projects = new Set([...(current.AARC_ITEMS_PROJECTS?.split(',') ?? []), ...ids])
  const token = current.AARC_ITEMS_TOKEN || randomBytes(32).toString('hex')
  mkdirSync(dirname(SECRETS), { recursive: true, mode: 0o700 })
  writeFileSync(
    SECRETS,
    `AARC_ITEMS_TOKEN=${token}\nAARC_ITEMS_PROJECTS=${[...projects].join(',')}\n`,
    { mode: 0o600 },
  )
  chmodSync(SECRETS, 0o600)
  console.log(
    `Spremljeno u ${SECRETS}. Sada to pošalji na Supabase (iz aarc repozitorija):\n` +
      `  supabase secrets set --env-file ${SECRETS}`,
  )
}

function linkedProjectId() {
  let dir = process.cwd()
  while (true) {
    const file = join(dir, LINK_FILE)
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).projectId
    if (dirname(dir) === dir) fail('Repozitorij nije povezan. Pokreni "link <id-projekta>".')
    dir = dirname(dir)
  }
}

async function feed(params) {
  const envFile = join(dirname(fileURLToPath(import.meta.url)), '..', '.env')
  const url = process.env.VITE_SUPABASE_URL || readEnv(envFile).VITE_SUPABASE_URL
  if (!url) fail(`Nedostaje VITE_SUPABASE_URL u ${envFile}`)
  const token = readEnv(SECRETS).AARC_ITEMS_TOKEN
  if (!token) fail('Nema ključa. Pokreni "setup <id-projekta>".')

  const response = await fetch(`${url}/functions/v1/items-feed?${new URLSearchParams(params)}`, {
    headers: { 'x-aarc-token': token },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) fail(`Greška ${response.status}: ${clean(body.error ?? body.message)}`)
  return body
}

const summary = (i) =>
  `${i.id.slice(0, 8)}  ${i.kind.padEnd(4)}  ${i.stage.padEnd(11)}  ${i.priority.padEnd(4)}  ` +
  `${i.platform ?? '-'}  ${clean(i.title).replace(/\s+/g, ' ')}`

async function list({ kind, all }) {
  const rank = { high: 0, med: 1, low: 2 }
  const items = (await feed({ project: linkedProjectId() })).items
    .filter((i) => (!kind || i.kind === kind) && (all || !HIDDEN.includes(i.stage)))
    .sort((a, b) => rank[a.priority] - rank[b.priority])
  console.log(items.length ? items.map(summary).join('\n') : 'Nema stavki.')
}

async function show(prefix) {
  if (!prefix) fail('Nedostaje id stavke.')
  const project = linkedProjectId()
  const matches = (await feed({ project })).items.filter((i) => i.id.startsWith(prefix))
  if (matches.length !== 1) {
    fail(matches.length ? `Više stavki počinje s ${prefix}.` : `Nema stavke ${prefix}.`)
  }
  const {
    items: [item],
    screenshots,
  } = await feed({ project, item: matches[0].id })

  console.log(summary(item))
  console.log(`Prijavljeno: ${item.created_at}`)
  const section = (title, text) => text && console.log(`\n## ${title}\n${text}`)
  section('Opis', clean(item.description))
  section('Koraci', clean(item.steps))
  section('Bilješka o rješenju', clean(item.resolution_note))

  // Spremaju se lokalno da ih Claude može otvoriti.
  const dir = join(tmpdir(), 'aarc-items', item.id)
  const files = []
  for (const shot of screenshots) {
    const response = await fetch(shot.url)
    if (!response.ok) continue
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const ext = extname(shot.path).replace(/[^.a-z0-9]/gi, '')
    const file = join(dir, `${shot.id.replace(/[^a-z0-9-]/gi, '')}${ext}`)
    writeFileSync(file, Buffer.from(await response.arrayBuffer()), { mode: 0o600 })
    files.push(file)
  }
  section('Screenshotovi', files.join('\n'))
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    kind: { type: 'string' },
    all: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
})
const [command, ...args] = positionals

if (values.help) console.log(HELP)
else if (command === 'setup') setup(args)
else if (command === 'link') {
  // Poziv provjerava da je projekt dopušten i da ključ radi.
  if (!args[0]) fail('Nedostaje id projekta.')
  await feed({ project: args[0] })
  writeFileSync(LINK_FILE, JSON.stringify({ projectId: args[0] }, null, 2) + '\n')
  console.log('Povezano.')
} else if (command === 'list') await list(values)
else if (command === 'show') await show(args[0])
else {
  console.log(HELP)
  process.exit(command ? 1 : 0)
}
