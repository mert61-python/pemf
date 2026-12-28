// Author: mertaygn, cglrgrkn
/**
 * INC-E-45 (1) (R4a20-MET-1; INC-D-81 (3)'ün öğreticideki kolu) — öğretici koşulsuz "telefonunuza haber gelir" sözü VERMEZ.
 * Uygulama ekranda değilken bağlantı kapanır ve haber gelmeyebilir; telefona gelen haberi anan adım bunu AYNI balonda söyler, ders süren
 * seansın cihazın başında izleneceğini ekler. Yeni bir haber sözü listeye bilerek yazılmadan geçmez (bütün profiller, iki cihaz, Gösterim, TR + EN).
 * XS-G6c-1: uygulama ÖNDEYKEN "seans bitti" telefona düşmez, yalnız zilde görünür (`bildirimKarari`) → ders olayları ZİLE bağlar, "uygulama
 * ekrandaysa telefona gelir" demez.
 * DA-31 (INC-E-47 DG-1 · R4a22): elle Durdur'a basılınca haber çıkmaz → zil olayı "bitti" değil SÜRENİN DOLMASIDIR; telefona gelmesi için
 * bildirim izni gerektiği aynı bölümde söylenir. Arama geniş: aynı balonda telefon + haber sözcüğü geçen her adım bilerek listelenir.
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

const GENIS = {
  tr: (m: string) => /telefon/i.test(m) && /haber|bildirim|uyar[ıi]/i.test(m),
  en: (m: string) => /phone/i.test(m) && /alert|notif|warn/i.test(m),
};
const SOZ = {
  tr: /telefon(unuz)?a (haber|bildirim)|haber(iniz)? (gelir|verir|verilir|alırsınız)|bildirim(i|ler)? (gelir|gönderilir|alırsınız)/i,
  en: /\bphone (alerts|shows|notifies|tells)|alerts? (you|reach|come)|notif(y|ies|ied)|(get|receive) (an? )?(alerts?|notifications?)/i,
};
const SINIR = { tr: /uygulama ekranda değilken telefona haber gelmeyebilir/, en: /phone alerts may not reach you outside the app/ };
const ZIL = {
  tr: /^Seansın süresi dolunca, kesilince ya da ACİL DURDUR'a basılınca zilde görürsünüz;/,
  en: /^The bell shows completed, interrupted and EMERGENCY STOP sessions;/,
};
const IZIN = { tr: /telefona gelmesi için bildirim izni gerekir/, en: /the phone needs notification permission/ };
const EKRANDAYSA_GELIR = { tr: /telefonunuza haber gelir|ekrandayken (telefon|haber)/i, en: /unless the app|(while|when|if) the app is (open|on screen)/i };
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

it.each(["tr", "en"] as const)("KRİTİK: telefona gelen haberi anan tek adım vt3.a1; sınırını aynı balonda söyler, olayları zile bağlar (%s)", async (dil) => {
  await i18n.changeLanguage(dil);
  const sozVeren = adimlar().filter((a) => SOZ[dil].test(a.metin));
  expect(sozVeren.map((a) => a.id)).toEqual(["vt3.a1"]);
  expect(sozVeren.filter((a) => !SINIR[dil].test(a.metin) || !ZIL[dil].test(a.metin))).toEqual([]);
  expect(adimlar().filter((a) => EKRANDAYSA_GELIR[dil].test(a.metin)).map((a) => a.id)).toEqual([]);
});

it.each(["tr", "en"] as const)("KRİTİK: aynı ders süren seansın cihazın başında izleneceğini söyler; tanıtımda çizilmeyen izin düğmesini istemez (%s)", async (dil) => {
  await i18n.changeLanguage(dil);
  const vt3 = adimlar().filter((a) => a.id.startsWith("vt3."));
  expect(vt3.filter((a) => BASINDA[dil].test(a.metin)).map((a) => a.id)).toEqual(["vt3.a2"]);
  expect(vt3.filter((a) => a.metin.includes(i18n.t("bildirim.izin.dugme"))).map((a) => a.id)).toEqual([]);
  expect(vt3.filter((a) => IZIN[dil].test(a.metin)).map((a) => a.id)).toEqual(["vt3.a2"]);
});

it.each(["tr", "en"] as const)("KRİTİK (DA-31): telefon + haber sözcüğü geçen her balon bilerek listelidir (%s)", async (dil) => {
  await i18n.changeLanguage(dil);
  const bulunan = [...new Set(adimlar().filter((a) => GENIS[dil](a.metin)).map((a) => a.id))];
  expect(bulunan).toEqual(["vt3.a1", "vt3.a2"]);
});
