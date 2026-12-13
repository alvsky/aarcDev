// Privremeni prekidači funkcija u samoj aplikaciji (ne u bazi — za to su
// feature_flags / organizations.*). Kod iza njih ostaje netaknut.

// ⏸ Chat privremeno isključen (2026-12-13): tab "Chat" u projektu i threadovi
// stavki se ne mogu otvoriti. Baza, poruke, realtime i push ostaju kako jesu.
// Ponovno uključivanje: true.
export const CHAT_ENABLED = false
