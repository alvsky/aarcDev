import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// Dohvati Firebase access token kroz Service Account
async function getFirebaseAccessToken(serviceAccount: any): Promise<string> {
  const now = Math.floor(Date.now() / 1000)

  function base64url(data: ArrayBuffer | string): string {
    let str = ''
    if (typeof data === 'string') {
      str = btoa(data)
    } else {
      str = btoa(String.fromCharCode(...new Uint8Array(data)))
    }
    return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
  }

  const headerObj  = { alg: 'RS256', typ: 'JWT' }
  const payloadObj = {
    iss: serviceAccount.client_email,
    sub: serviceAccount.client_email,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
  }

  const header  = base64url(JSON.stringify(headerObj))
  const payload = base64url(JSON.stringify(payloadObj))
  const signingInput = `${header}.${payload}`

  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(serviceAccount.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  )

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    new TextEncoder().encode(signingInput)
  )

  const jwt = `${signingInput}.${base64url(signature)}`

  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion:  jwt,
    }),
  })

  const tokenData = await tokenResponse.json()
  // Ne logirati tokenData: sadrži access_token kojim se sat vremena smiju slati
  // pushevi u ime aplikacije (bio je u logovima do 2026-12-01).

  if (!tokenData.access_token) {
    throw new Error(`Failed to get access token: ${JSON.stringify(tokenData)}`)
  }

  return tokenData.access_token
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const base64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\n/g, '')
  const binary = atob(base64)
  const buffer = new ArrayBuffer(binary.length)
  const view = new Uint8Array(buffer)
  for (let i = 0; i < binary.length; i++) {
    view[i] = binary.charCodeAt(i)
  }
  return buffer
}

// Zajednička logika slanja pusha svim članovima projekta (osim autora), poštujući
// badge_enabled + per-kategorija notif_* postavku. Koristi se za poruke, ideje, bugove i TBI.
async function sendPushToMembers(
  supabase: any,
  fcmProjectId: string,
  accessToken: string,
  {
    projectId,
    excludeUserId,
    notifField,
    title,
    body,
    data,
    badgeOnly = false,
  }: {
    projectId: string
    excludeUserId: string
    notifField: 'notif_messages' | 'notif_ideas' | 'notif_bugs' | 'notif_tbi'
    title: string
    body: string
    data: Record<string, string>
    badgeOnly?: boolean
  }
) {
  // Ne čita project_members izravno: taj redak za člana organizacije ne mora ni
  // postojati kad je projekt vidljiv cijeloj organizaciji, pa bi INNER JOIN tiho
  // ostavio ljude bez pusha. push_recipients primjenjuje ista pravila pristupa
  // kao RLS, a project_members gleda samo kao izvor osobnih postavki.
  const { data: members, error: recipientsError } = await supabase.rpc('push_recipients', {
    p_project: projectId,
    p_exclude: excludeUserId,
    p_field: notifField,
  })

  if (recipientsError) {
    console.error('push_recipients error:', recipientsError)
    return
  }

  console.log('Members found:', members?.length)
  if (!members?.length) return

  await sendPushToUsers(supabase, fcmProjectId, accessToken, {
    userIds: members.map((m: any) => m.user_id),
    title,
    body,
    data,
    badgeOnly,
  })
}

// Slanje zadanim korisnicima, bez provjere postavki obavijesti — pozivatelj
// bira primatelje (sendPushToMembers preko push_recipients, snimka zaslona
// izravno autoru poruke).
async function sendPushToUsers(
  supabase: any,
  fcmProjectId: string,
  accessToken: string,
  {
    userIds,
    title,
    body,
    data,
    badgeOnly = false,
  }: {
    userIds: string[]
    title: string
    body: string
    data: Record<string, string>
    // Bez bannera i zvuka — samo broj na ikoni (poruke u chatu, 2026-11-16).
    badgeOnly?: boolean
  }
) {
  const { data: tokens } = await supabase
    .from('push_tokens')
    .select('user_id, token, platform')
    .in('user_id', userIds)

  console.log('Tokens found:', tokens?.length)
  if (!tokens?.length) return

  // Stvarni unread broj po primatelju (za APNs badge) — jedan RPC po korisniku
  const badgeCounts = new Map<string, number>()
  await Promise.all(
    userIds.map(async (uid: string) => {
      const { data: total, error } = await supabase.rpc('get_unread_total', { p_user_id: uid })
      if (error) {
        console.error('get_unread_total error for', uid, error)
        badgeCounts.set(uid, 1) // fallback: barem signaliziraj da nešto postoji
      } else {
        badgeCounts.set(uid, Number(total ?? 0))
      }
    })
  )

  for (const { user_id, token, platform } of tokens) {
    const badge = badgeCounts.get(user_id) ?? 1
    // badge u logu: 0 znači da iOS bedž MIČE umjesto da ga pokaže.
    console.log('Sending to platform:', platform, '| badge:', badge, '| badgeOnly:', badgeOnly, '| token:', token.slice(0, 12))

    if (badgeOnly) {
      // Bez `notification` bloka: FCM tada ne prikazuje ništa sam.
      // - iOS: APNs s aps.badge i bez alert/sound tiho promijeni broj na ikoni
      //   (push-type 'alert' vrijedi i za badge-only; prioritet 10 smije jer
      //   badge mijenja ono što korisnik vidi).
      // - Android: ostaje data-only poruka — nema sistemskog "samo bedž" pusha,
      //   pa se u pozadini realno ne vidi ništa dok se aplikacija ne otvori
      //   (svjesno prihvaćeno, Android ćemo riješiti naknadno).
      const message: any = { token, data }
      if (platform === 'ios') {
        message.apns = {
          headers: { 'apns-push-type': 'alert', 'apns-priority': '10' },
          payload: { aps: { badge } },
        }
      }
      if (platform === 'android') {
        message.android = { priority: 'normal' }
      }
      await sendFcm(supabase, fcmProjectId, accessToken, message)
      continue
    }

    const message: any = {
      token,
      notification: { title, body },
      data,
    }

    // iOS specifično — badge = stvarni unread broj tog korisnika
    if (platform === 'ios') {
      message.apns = {
        payload: {
          aps: {
            alert: { title, body },
            sound: 'default',
            badge,
          },
        },
      }
    }

    // Android specifično
    if (platform === 'android') {
      message.android = {
        notification: { sound: 'default' },
      }
    }

    await sendFcm(supabase, fcmProjectId, accessToken, message)
  }
}

async function sendFcm(supabase: any, fcmProjectId: string, accessToken: string, message: any) {
  const fcmResponse = await fetch(
    `https://fcm.googleapis.com/v1/projects/${fcmProjectId}/messages:send`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message }),
    }
  )

  const fcmResult = await fcmResponse.json()
  console.log('FCM v1 result:', JSON.stringify(fcmResult))

  // Token stare instalacije (UNREGISTERED / APNs 410) više nikad neće
  // proraditi — briše se, da se svaki push ne šalje i na desetak mrtvih tokena.
  const unregistered = fcmResult?.error?.details?.some(
    (d: any) => d?.errorCode === 'UNREGISTERED'
  )
  if (unregistered) {
    const { error } = await supabase.from('push_tokens').delete().eq('token', message.token)
    console.log('Removed unregistered token:', message.token.slice(0, 12), error ?? '')
  }
}

serve(async (req) => {
  try {
    const payload = await req.json()
    console.log('Webhook payload received, table:', payload.table)

    const record = payload.record
    if (!record) return new Response('no record', { status: 200 })

    // Slike poslane odjednom su jedna poruka: push šalje samo prva.
    if (payload.table === 'messages' && record.album_continuation) {
      return new Response('album continuation', { status: 200 })
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    const { data: project } = await supabase
      .from('projects')
      .select('name')
      .eq('id', record.project_id)
      .single()
    const title = project?.name ?? 'aarcDev'

    // Dohvati Firebase Service Account
    const serviceAccountStr = Deno.env.get('FIREBASE_SERVICE_ACCOUNT')!
    const serviceAccount = JSON.parse(serviceAccountStr)
    const fcmProjectId = serviceAccount.project_id
    const accessToken = await getFirebaseAccessToken(serviceAccount)

    if (payload.table === 'messages') {
      const { data: author } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('id', record.author_id)
        .single()

      // Invarijanta 4: thread = item_id postavljen (channel null), ili obrnuto.
      // Bez ove grane data payload je uvijek nosio samo channel, pa je klik na
      // push za poruku unutar threada ideje/buga/taska uvijek vodio na
      // Discussion/main umjesto na taj konkretan thread (usePush.js grana po
      // data.itemId). Isti izbor taba kao tabForItem (src/utils/itemTabs.js).
      let data: Record<string, string> = { projectId: record.project_id, channel: record.channel ?? 'main' }
      if (record.item_id) {
        const { data: item } = await supabase
          .from('items')
          .select('kind, stage')
          .eq('id', record.item_id)
          .single()
        if (item) {
          data = { projectId: record.project_id, itemId: record.item_id, kind: item.kind }
        }
      }

      await sendPushToMembers(supabase, fcmProjectId, accessToken, {
        projectId: record.project_id,
        excludeUserId: record.author_id,
        notifField: 'notif_messages',
        // Poruke u chatu: samo broj na ikoni, bez bannera i zvuka. Tekst ispod
        // se tada nigdje ne prikazuje, ali ostaje za slučaj da se vratimo.
        badgeOnly: true,
        title,
        // Poruka koja nestaje nakon čitanja ne smije se vidjeti u banneru na
        // zaključanom ekranu — inače je "skriveno dok ne otvoriš" besmisleno.
        // Namjerno generički: bez autora i bez vatrice, da banner ne otkriva
        // ni tko ni da je riječ o nestajućoj poruci (diskretno, kao u appu).
        body: record.destroy_after_read
          ? 'Nova poruka'
          : `${author?.full_name}: ${record.body?.slice(0, 80) || '📎 Screenshot'}`,
        data,
      })
    } else if (payload.table === 'message_screenshots') {
      // Snimka zaslona nestajuće poruke (iOS) — samo autoru poruke, bez obzira
      // na notif_* postavke: to je sigurnosna obavijest, ne aktivnost.
      const { data: taker } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('id', record.taken_by)
        .single()
      const { data: msg } = await supabase
        .from('messages')
        .select('item_id, channel')
        .eq('id', record.message_id)
        .single()

      let data: Record<string, string> = { projectId: record.project_id, channel: msg?.channel ?? 'main' }
      if (msg?.item_id) {
        const { data: item } = await supabase
          .from('items')
          .select('kind')
          .eq('id', msg.item_id)
          .single()
        if (item) data = { projectId: record.project_id, itemId: msg.item_id, kind: item.kind }
      }

      await sendPushToUsers(supabase, fcmProjectId, accessToken, {
        userIds: [record.author_id],
        title,
        body: `📸 ${taker?.full_name ?? 'Netko'}: snimka zaslona tvoje nestajuće poruke`,
        data,
      })
    } else if (payload.table === 'items') {
      const { data: author } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('id', record.created_by)
        .single()

      // Ista pravila kao tabForNewItem u src/stores/notifications.js: kartica se
      // bira po fazi, pa tek onda po vrsti. Zadatak se rađa prihvaćen, pa ide na
      // TBI ploču a ne u lijevak ideja.
      const ACTIVE_STAGES = ['accepted', 'in_progress', 'testing']
      let notifField: 'notif_ideas' | 'notif_bugs' | 'notif_tbi'
      let prefix: string

      if (ACTIVE_STAGES.includes(record.stage)) {
        notifField = 'notif_tbi'
        prefix = 'Nova TODO stavka'
      } else if (record.kind === 'bug') {
        notifField = 'notif_bugs'
        prefix = 'Novi bug'
      } else {
        notifField = 'notif_ideas'
        prefix = 'Nova ideja'
      }

      await sendPushToMembers(supabase, fcmProjectId, accessToken, {
        projectId: record.project_id,
        excludeUserId: record.created_by,
        notifField,
        title,
        body: `${author?.full_name}: ${prefix} — ${record.title}`,
        data: { projectId: record.project_id, itemId: record.id, kind: record.kind },
      })
    } else {
      return new Response('unhandled table', { status: 200 })
    }

    return new Response('ok', { status: 200 })

  } catch (err) {
    console.error('Error:', err)
    return new Response('error', { status: 500 })
  }
})
