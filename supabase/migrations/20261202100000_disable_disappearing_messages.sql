-- Nestajuće poruke privremeno isključene svim organizacijama (2026-12-02,
-- uz build 62). Zadana vrijednost stupca je već false (20261004100000), pa i
-- nove organizacije kreću bez njih. Skriveni prekidač u OrgPage.vue je
-- isključen (DISAPPEARING_TOGGLE_ENABLED), pa ih admin ne može sam upaliti.
--
-- guard_disappearing_messages na poslužitelju i dalje odbija nestajuće poruke
-- u organizaciji koja ih nema uključene — i iz starih verzija aplikacije.
-- Već poslane nestajuće poruke rade kao i prije (otvaraju se jednom, nestaju).
update public.organizations
   set disappearing_messages = false
 where disappearing_messages;
