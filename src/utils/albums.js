// Slike poslane odjednom su zasebni retci u messages (jedan prilog po retku), a
// prikazuju se kao jedna poruka. Nastavak nosi album_continuation.
const MAX_GAP_MS = 60_000

// Pripada li msg albumu čija je zadnja slika prev? Vremenska provjera štiti od
// lijepljenja na staru sliku kad je prva iz albuma u međuvremenu obrisana.
export function continuesAlbum(prev, msg) {
  return (
    !!prev &&
    !!msg.album_continuation &&
    !msg.body &&
    !msg.reply_to_id &&
    !msg.destroy_after_read &&
    !prev.destroy_after_read &&
    !!msg.attachment_url &&
    !!prev.attachment_url &&
    prev.author_id === msg.author_id &&
    new Date(msg.created_at) - new Date(prev.created_at) <= MAX_GAP_MS
  )
}
