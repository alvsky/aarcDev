-- Kratka bilješka "kako je riješeno / zašto je odbijeno", upisana pri
-- prijelazu u done/rejected (itemsStore.markDone / reject). Uvedeno dok je
-- chat isključen (CHAT_ENABLED = false, 2026-12-13) — thread je bio jedino
-- mjesto gdje se to moglo napisati. Briše se pri ponovnom otvaranju (reopen /
-- markUndone). Pisanje ide postojećom items update politikom.
alter table public.items
  add column if not exists resolution_note text
    check (resolution_note is null or length(resolution_note) <= 1000);
