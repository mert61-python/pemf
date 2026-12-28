// Author: mertaygn, cglrgrkn
/**
 * LE1 ek · Y349 (sahip 2026-11-28, D2.72 / A-28) — arayüzün "sil" kararı backend `security/silme_yetkisi.py` ile AYNI: cihaz DIŞINDAN
 * (telefon / LAN / tünel) kimlikli hekim YALNIZ KENDİ kaydını siler; başkasının ve SAHİPSİZ kayıt yalnız cihazın kendi ekranından —
 * orada kimlikli hekim TÜMÜNÜ siler. Eskiden (Y104) sahipsiz kayıt her yerden "silinebilir" görünüyordu; başkasının kaydı cihaz
 * ekranında da gizliydi. Kimliksiz → hiçbiri · operatörsüz klinik (Kural 2) AYNEN. Uyarı metni eylem söyler (TR).
 */
import { dilSec } from "@/i18n";
import { baskaHekimSilmeMetni, silinebilir, silinmeyecekNotu, yalnizKendiSilmeMetni } from "@/utils/patientScope";

const B = { myEmail: "dr.ayse@klinik.com", operatorKayitli: true, kapsam: "all" as const, isExpert: false,
  kayitliOperatorler: ["dr.ayse@klinik.com", "dr.mehmet@klinik.com"] };
const KENDI = { operator_email: " DR.AYSE@klinik.com " };
const BASKA = { operator_email: "dr.mehmet@klinik.com" };
const SAHIPSIZ = [{ operator_email: "" }, { operator_email: null }, { operator_email: "ortak@giris.com" }];

it("KRITIK: cihaz DIŞINDAN yalnız KENDİ kaydı silinebilir; sahipsiz ve başkasınınki DEĞİL", () => {
  expect(silinebilir(KENDI, { ...B, cihazEkrani: false })).toBe(true);
  expect(silinebilir(BASKA, { ...B, cihazEkrani: false })).toBe(false);
  for (const s of SAHIPSIZ) expect(silinebilir(s, { ...B, cihazEkrani: false })).toBe(false);
  expect(silinebilir(SAHIPSIZ[0], B)).toBe(false); // belirtilmezse cihaz dışı sayılır (güvenli yön)
});

it("KRITIK: cihazın KENDİ EKRANINDA kimlikli hekim TÜMÜNÜ silebilir (başkasınınki ve sahipsiz dahil)", () => {
  for (const k of [KENDI, BASKA, ...SAHIPSIZ]) expect(silinebilir(k, { ...B, cihazEkrani: true })).toBe(true);
});

it("KARSIT: kimliksiz hiçbirini silemez (cihaz ekranında da); operatörsüz klinik AYNEN", () => {
  expect(silinebilir(BASKA, { ...B, myEmail: "", cihazEkrani: true })).toBe(false);
  const kural2 = { ...B, operatorKayitli: false, kayitliOperatorler: [] };
  expect(silinebilir(BASKA, { ...kural2, kapsam: "mine" as const })).toBe(true);
  expect(silinebilir(BASKA, { ...kural2, isExpert: false })).toBe(false); // araştırma kolu (B-6.26) aynen
});

it("uyarı metni EYLEM söyler: başkasının ve sahipsiz kayıt cihazın kendi ekranından", () => {
  expect(baskaHekimSilmeMetni()).toContain("yalnız kendi kayıtlarınızı");
  expect(baskaHekimSilmeMetni()).toContain("cihazın kendi ekranından");
});

it("BG61: veteriner dışındaki profillerde üç metin de 'kullanıcı' der, 'hekim' demez (TR + EN); eylem aynı", async () => {
  const metinler = (clinic: boolean) => [
    baskaHekimSilmeMetni(clinic), yalnizKendiSilmeMetni(clinic), ...[1, 2].flatMap((n) => [silinmeyecekNotu(n, true, clinic), silinmeyecekNotu(n, false, clinic)]),
  ];
  try {
    for (const [dil, hekim, kullanici, ekrandan] of [["tr", /hekim/i, /kullanıcı/, "cihazın kendi ekranından"], ["en", /veterinarian/i, /user/, "the device's own screen"]] as const) {
      await dilSec(dil, { setItem: async () => undefined });
      for (const m of metinler(false)) { expect(m).toMatch(kullanici); expect(m).not.toMatch(hekim); }
      for (const m of metinler(true)) { expect(m).toMatch(hekim); expect(m).not.toMatch(kullanici); }
      expect(metinler(false).map((m) => m.includes(ekrandan))).toEqual(metinler(true).map((m) => m.includes(ekrandan)));
    }
  } finally {
    await dilSec("tr", { setItem: async () => undefined });
  }
});

it("toplu onay notu: cihaz DIŞINDAN silinmeyenler başkasının ya da sahipsiz — çare cihazın kendi ekranı; 0 kayıt → not yok", () => {
  expect(silinmeyecekNotu(3, true)).toContain("3 kayıt başka bir hekime ait ya da sahipsiz — SİLİNMEYECEK; bunları cihazın kendi ekranından");
  expect(silinmeyecekNotu(0, true)).toBe("");
  expect(silinmeyecekNotu(2)).toContain("2 kayıt başka bir hekime ait — SİLİNMEYECEK.");
  expect(silinmeyecekNotu(2)).not.toContain("cihazın kendi ekranından");
});
