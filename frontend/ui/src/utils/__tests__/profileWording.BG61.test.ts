// Author: mertaygn, cglrgrkn
/**
 * BG61 — profile göre metin tabloları (`deletionWording`, `retentionWording`): iki dilde dolu, doğru adla, yer tutucu kalmadan; tekil / çoğul.
 * Ekran davranışı: `KP3-PatientScreen-delete-id`, `retentionCard.DS10`, `KP8-Settings-veriTasima-kollari`.
 */
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { deletionWording } from "@/utils/deletionWording";
import { retentionWording } from "@/utils/retentionWording";

beforeAll(() => __bayrakTestiAyarla(true));
afterEach(() => i18n.changeLanguage("tr"));
afterAll(() => __bayrakTestiAyarla(null));

const PROFILLER = [
  ["researcher", { petOwner: false, researcher: true }, /örne|sample/i, /hasta|hayvan|patient|animal/i],
  ["pet_owner", { petOwner: true, researcher: false }, /hayvan|animal/i, /hasta|örne|patient|sample/i],
  ["veterinarian", { petOwner: false, researcher: false }, /hasta|patient/i, /hayvan|örne|animal|sample/i],
] as const;
const DURUMLAR = (["tr", "en"] as const).flatMap((dil) => PROFILLER.map(([ad, p, var_, yok]) => [ad, dil, p, var_, yok] as const));

it.each(DURUMLAR)("silme sözleri: %s (%s)", async (_ad, dil, profil, kendi, oteki) => {
  await i18n.changeLanguage(dil);
  const w = deletionWording(profil);
  // Y854 (2.4.5 göz R2-12): kaydın seansları ve analizleri silinmez (sunucu kanıtı test_patient_delete_keeps_sessions_and_analyses.py). Hayvan
  // sahibinin Geçmiş'inde seans yoktur, yalnız analiz yazar.
  const keeps = _ad === "pet_owner" ? { tr: " Analizleri silinmez, Geçmiş'te kalır.", en: " Their analyses are not deleted; they stay in History." }[dil]
    : { tr: " Seansları ve analizleri silinmez, Geçmiş'te kalır.", en: " Their sessions and analyses are not deleted; they stay in History." }[dil];
  const keepsOne = _ad === "researcher" ? keeps.replace("Their", "Its") : keeps; // GC-4: tek örnek
  expect([w.question("Zeytin (Ayşe)").endsWith(keepsOne), w.selectedQuestion(1, " NOT").endsWith(`${keepsOne} NOT`)]).toEqual([true, true]);
  expect(w.question("Zeytin (Ayşe)").slice(0, -keepsOne.length)).toMatch(dil === "tr" ? /^Zeytin \(Ayşe\) adlı .* KALICI olarak silinecek\. Bu işlem geri alınamaz\.$/ : /record of Zeytin \(Ayşe\) will be PERMANENTLY deleted\. This cannot be undone\.$/); // BG12
  expect(w.selectedQuestion(3, " NOT").endsWith(`${keeps} NOT`)).toBe(true);
  const hepsi = [w.title, w.question("Zeytin"), w.done, w.failed, w.selectedTitle, w.selectedQuestion(1, " NOT"), w.selectedQuestion(3, " NOT"), w.doneCount(1), w.doneCount(3), w.donePartly(1, 3)];
  expect(hepsi.filter((m) => !kendi.test(m) || oteki.test(m) || /\{\{|hasta\.sil/.test(m))).toEqual([]);
  expect(new Set(hepsi).size).toBe(hepsi.length - (w.done === w.doneCount(1) ? 1 : 0));
  expect(w.selectedQuestion(3, " NOT")).toMatch(dil === "tr" ? /^3 .*KALICI olarak silinecek.*geri alınamaz\. / : /^3 .*PERMANENTLY deleted.*cannot be undone\. /);
  expect(w.donePartly(1, 3)).toMatch(/^1\/3 /);
  if (dil === "en") expect([w.doneCount(1), w.doneCount(3)].map((m) => /s deleted/.test(m))).toEqual([false, true]);
});

it.each([["tr", true], ["tr", false], ["en", true], ["en", false]] as const)("saklama sözleri (%s, araştırma: %s): süre ve sayılar yerinde; onay + geri alınamazlık söylenir", async (dil, arastirma) => {
  await i18n.changeLanguage(dil);
  const w = retentionWording(arastirma, 365);
  // Sayılı üç uyarı ekranda seçilir (`SettingsScreen`; davranış: `retentionCard.DS10`), sözleri burada denetlenir.
  const ad = arastirma ? "saklamaArastirma" : "saklama";
  const maskPending = (count: number) => i18n.t(`ayarlar.${ad}.maskeBekleyen`, { count, gun: 365 });
  const anonymizePending = (count: number) => i18n.t(`ayarlar.${ad}.anonimBekleyen`, { count, gun: 1825 });
  const anonymizeOn = i18n.t(`ayarlar.${ad}.anonimOnayli`, { gun: 1825 });
  const ornek = /örne|sample/i;
  const hepsi = [w.awaiting, maskPending(1), maskPending(2), anonymizePending(1), anonymizePending(2), anonymizeOn];
  expect(hepsi.filter((m) => ornek.test(m) !== arastirma || /\{\{|ayarlar\./.test(m))).toEqual([]);
  for (const m of [w.awaiting, maskPending(2)]) expect(m).toContain("365");
  for (const m of [anonymizePending(2), anonymizeOn]) expect(m).toContain("1825");
  for (const m of [maskPending(2), anonymizePending(2)]) {
    expect(m).toMatch(/^2 /);
    expect(m).toMatch(dil === "tr" ? /GERİ ALINAMAZ.*Onaylayana kadar hiçbir kayda dokunulmaz/ : /CANNOT BE UNDONE.*No record is touched until you approve/);
  }
  expect(w.lastRun("ZAMAN", 9)).toMatch(/ZAMAN.*9/);
});
