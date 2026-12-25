// Author: mertaygn, cglrgrkn
/**
 * INC-E-45 (1) (R4a20-MET-1; INC-D-81 (3)'ün öğreticideki kolu) — öğretici koşulsuz "telefonunuza haber gelir" sözü VERMEZ.
 * Uygulama ekranda değilken bağlantı kapanır ve haber gelmeyebilir; sözü veren adım bunu AYNI balonda söyler, ders süren seansın cihazın
 * başında izleneceğini ekler. Yeni bir haber sözü listeye bilerek yazılmadan geçmez (bütün profiller, iki cihaz, Gösterim, TR + EN).
 */
import i18n from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { bolumleriKaydet } from "@/ogretici/bolumler";
import { gosterimBolumu, gosterimiBosalt } from "@/ogretici/gosterim";
import { defteriBosalt, kayitliBolumler } from "@/ogretici/kayit";

const CIHAZLAR = ["masaustu", "telefon"] as const;
const adimlar = () =>
  CIHAZLAR.flatMap((c) => [...(["veterinarian", "researcher", "pet_owner"] as const).flatMap((p) => kayitliBolumler(p, c)), gosterimBolumu(c, null)!])
    .flatMap((b) => b.adimlar.map((a) => ({ id: a.id, metin: a.metin() })));

const SOZ = {
  tr: /haber(iniz)? (gelir|verir|verilir|alırsınız)|bildirim(i|ler)? (gelir|gönderilir|alırsınız)/i,
  en: /\bphone (alerts|shows|notifies|tells)|alerts? (you|reach|come)|notif(y|ies|ied)|(get|receive) (an? )?(alerts?|notifications?)/i,
};
const SINIR = { tr: /uygulama ekranda değilken gelmeyebilir/, en: /may not arrive unless the app is on screen/ };
const BASINDA = { tr: /süren seansı yine cihazın başında izleyin/i, en: /watch a running session at the device/i };

beforeAll(() => {
  __bayrakTestiAyarla(true);
  defteriBosalt();
  gosterimiBosalt();
  bolumleriKaydet();
});
afterAll(async () => {
  __bayrakTestiAyarla(null);
  await i18n.changeLanguage("tr");
});

it.each(["tr", "en"] as const)("KRİTİK: telefona haber sözü veren tek adım vt3.a1; sınırını aynı balonda söyler (%s)", async (dil) => {
  await i18n.changeLanguage(dil);
  const sozVeren = adimlar().filter((a) => SOZ[dil].test(a.metin));
  expect(sozVeren.map((a) => a.id)).toEqual(["vt3.a1"]);
  expect(sozVeren.filter((a) => !SINIR[dil].test(a.metin))).toEqual([]);
});

it.each(["tr", "en"] as const)("KRİTİK: aynı ders süren seansın cihazın başında izleneceğini söyler; tanıtımda çizilmeyen izin düğmesini istemez (%s)", async (dil) => {
  await i18n.changeLanguage(dil);
  const vt3 = adimlar().filter((a) => a.id.startsWith("vt3."));
  expect(vt3.filter((a) => BASINDA[dil].test(a.metin)).map((a) => a.id)).toEqual(["vt3.a2"]);
  expect(vt3.filter((a) => a.metin.includes(i18n.t("bildirim.izin.dugme"))).map((a) => a.id)).toEqual([]);
});
