// Author: mertaygn, cglrgrkn
/**
 * DA-56 (K-d64) — yapay zekâ geçmişindeki "Seç" düğmesinin ekran okuyucu adı görünen adıyla başlar. Eskiden "AI geçmişinde seçim kipini …"
 * okunuyordu: ekranda "Seç" gören kişi sesle "Seç" deyince düğme bulunmuyordu.
 */
import enAi from "@/i18n/en/ai.json";
import enHasta from "@/i18n/en/hasta.json";
import trAi from "@/i18n/tr/ai.json";
import trHasta from "@/i18n/tr/hasta.json";

it.each([
  ["tr", trAi, trHasta, "Seç"],
  ["en", enAi, enHasta, "Select"],
])("KRİTİK DA-56: 'Seç' düğmesinin okunan adı görünen adıyla başlar (%s)", (_dil, ai, hasta, gorunen) => {
  expect(hasta.liste.sec).toBe(gorunen);
  expect(ai.gecmis.secimKipiEtiketi.startsWith(`${hasta.liste.sec}: `)).toBe(true);
});
