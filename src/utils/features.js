// Privremeni prekidači funkcija u samoj aplikaciji (ne u bazi — za to su
// feature_flags / organizations.*). Kod iza njih ostaje netaknut.

// ⏸ Chat projekta privremeno isključen (2026-12-13): tab "Chat" (kanali
// main/offtopic) se ne prikazuje, a pretraga ne nudi poruke. Baza, poruke,
// realtime i push ostaju kako jesu. Ponovno uključivanje: true.
export const CHAT_ENABLED = false

// Razgovori uz stavke (threadovi ideja/bugova/zadataka) — isključeni s chatom
// 2026-12-13, vraćeni 2026-12-17.
export const ITEM_THREADS_ENABLED = true
