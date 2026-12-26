// Read-only pogled na stavke za Claude Code u drugim repozitorijima
// (scripts/aarc-items.mjs). Nema korisničkog računa: poziv nosi tajni ključ
// AARC_ITEMS_TOKEN, a vraćaju se samo stavke projekata iz AARC_ITEMS_PROJECTS.
//
// Unutra radi service_role (zaobilazi RLS), pa je ova funkcija cijela zaštita:
// samo GET, samo čitanje, samo navedeni stupci.
import { createClient } from 'npm:@supabase/supabase-js@2'

const COLUMNS =
  'id, kind, stage, priority, platform, title, description, steps, resolution_note, created_at'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

// Usporedba sažetaka, da trajanje ne otkriva koliko je ključa pogođeno.
async function sameSecret(a: string, b: string) {
  const [x, y] = await Promise.all(
    [a, b].map(
      async (s) =>
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))),
    ),
  )
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') return json({ error: 'read-only' }, 405)

  const token = Deno.env.get('AARC_ITEMS_TOKEN')
  if (!token || !(await sameSecret(req.headers.get('x-aarc-token') ?? '', token))) {
    return json({ error: 'unauthorized' }, 401)
  }

  const params = new URL(req.url).searchParams
  const projectId = params.get('project') ?? ''
  const allowed = (Deno.env.get('AARC_ITEMS_PROJECTS') ?? '').split(',')
  if (!projectId || !allowed.includes(projectId)) {
    return json({ error: 'project not allowed' }, 403)
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )
  const itemId = params.get('item')
  let query = supabase.from('items').select(COLUMNS).eq('project_id', projectId)
  if (itemId) query = query.eq('id', itemId)
  const { data: items, error } = await query.order('created_at', { ascending: true })
  if (error) return json({ error: error.message }, 500)

  if (!itemId) return json({ items })
  if (!items.length) return json({ error: 'item not found' }, 404)

  // Screenshotovi su dio stavke; bucket je privatan, pa idu kratkotrajni linkovi.
  const { data: rows, error: shotsError } = await supabase
    .from('item_screenshots')
    .select('id, url')
    .eq('item_id', itemId)
    .order('created_at', { ascending: true })
  if (shotsError) return json({ error: shotsError.message }, 500)

  const screenshots = []
  for (const row of rows) {
    const { data } = await supabase.storage.from('chat-attachments').createSignedUrl(row.url, 300)
    if (data) screenshots.push({ id: row.id, path: row.url, url: data.signedUrl })
  }
  return json({ items, screenshots })
})
