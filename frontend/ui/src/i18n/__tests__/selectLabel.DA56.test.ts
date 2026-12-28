// Author: mertaygn, cglrgrkn
/**
 * DA-56 (K-d64) — yapay zekâ ve seans geçmişindeki "Seç" düğmesinin ekran okuyucu adı görünen adıyla başlar. Eskiden "AI geçmişinde seçim kipini …"
 * okunuyordu: ekranda "Seç" gören kişi sesle "Seç" deyince düğme bulunmuyordu.
 */
import enAi from "@/i18n/en/ai.json";
import enHasta from "@/i18n/en/patient.json";
import enSeans from "@/i18n/en/session.json";
import trAi from "@/i18n/tr/ai.json";
import trHasta from "@/i18n/tr/patient.json";
import trSeans from "@/i18n/tr/session.json";

it.each([
  ["tr", trAi, trSeans, trHasta, "Seç"],
  ["en", enAi, enSeans, enHasta, "Select"],
])("KRİTİK DA-56: 'Seç' düğmesinin okunan adı görünen adıyla başlar (%s)", (_dil, ai, seans, hasta, gorunen) => {
  expect(hasta.liste.sec).toBe(gorunen);
  for (const katalog of [ai, seans]) expect(katalog.gecmis.secimKipiEtiketi.startsWith(`${hasta.liste.sec}: `)).toBe(true);
});
