// Author: mertaygn, cglrgrkn
/**
 * INC-E-34 (3) (Y679, erken inceleme E-G5b-5 G5b5-D1 · PUI-5 · BK-2) — B5 (E:G5b-5) Ayarlar'ı BÖLÜMLERE ayırdı: ekran "Hesap ve klinik"te
 * açılır ve yalnız SEÇİLİ bölümü çizer. Ayarlar'a yol tarif eden metinler ise bölüm adını söylemiyordu ("Ayarlar → Eşleşmiş cihazlar" —
 * kart "Telefonlar" bölümünde; "Ayarlar › Hesap" — bölüm "Hesap ve klinik"). INC-E-30 / INC-E-23'ün eşi sınıf; bu kapı yolu KATALOGDAN okur:
 * "Ayarlar → X" / "Settings › X"te X GERÇEK bir bölüm adıyla (`ayarlar.bolum.*`) başlamalı; ardından bir ok daha varsa sıradaki ad Ayarlar
 * kataloğundaki bir kart başlığı (`ayarlar.*.baslik`) olmalı. Bölüm yeniden adlandırılırsa ya da yeni metin bölümsüz yol söylerse KIRMIZI.
 * Taranan: arayüz katalogları (tr / en, hepsi) + sunucu kataloğu (tr / en) + INC-E-37 (7) site katalogları (KVKK metni de Ayarlar'a yol
 * tarif eder). Sahibi başka şerit / sahip olan anahtarlar BEKLEYEN'de (yalnız onlar — yenisi kırmızı; düzeltilen anahtar orada kalırsa da
 * kırmızı). Kartın o bölümde, o profilde GERÇEKTEN çizildiği `INCE34.settingsPath.profile.web.test.tsx`'te (INC-E-37 (7)).
 */
import { ayarlarAdlari, BEKLEYEN, degerler, YOL_BASI, yolHatalari } from "./settingsPath";

describe.each(["tr", "en"] as const)("INC-E-34 (3) (%s): Ayarlar'a yol tarif eden her katalog metni GERÇEK bölüm adını söyler", (dil) => {
  it("KRİTİK: bölümsüz / yanlış bölümlü yol YOK (BEKLEYEN dışında)", () => {
    const bulunan: string[] = [];
    for (const [anahtar, v] of degerler(dil)) {
      if (BEKLEYEN.has(anahtar)) continue;
      for (const h of yolHatalari(v, dil)) bulunan.push(`${anahtar}: ${h}`);
    }
    expect(bulunan).toEqual([]);
  });

  it("kapı körleşmesin: eşleşmiş cihaz / eşleştirme kodu yolları taranıyor ve doğru yol kabul, bölümsüz yol ret", () => {
    const tumu = degerler(dil);
    const yolu = (k: string) => (tumu.find(([a]) => a === k) ?? ["", ""])[1];
    for (const k of ["sunucu:kimlik.hata.eslesmeKaydiDolu", "sunucu:kimlik.hata.kaldirJson", "ayarlar.eslestirmeRehberi.ekranAciklama"]) {
      expect([k, yolu(k).includes(`${YOL_BASI[dil]} `)]).toEqual([k, true]);
    }
    const bolumler = ayarlarAdlari(dil).bolumler.map(([, b]) => b);
    const telefonlar = dil === "tr" ? "Telefonlar" : "Phones";
    expect(bolumler).toContain(telefonlar);
    const kart = dil === "tr" ? "Eşleşmiş cihazlar" : "Paired devices";
    expect(yolHatalari(`${YOL_BASI[dil]} → ${telefonlar} → ${kart}`, dil)).toEqual([]);
    expect(yolHatalari(`${YOL_BASI[dil]} → ${kart}`, dil)).toHaveLength(1);
    expect(yolHatalari(`${YOL_BASI[dil]} › ${telefonlar} › Yok Böyle Kart`, dil)).toHaveLength(1);
    expect(yolHatalari(`${YOL_BASI[dil]} › {{bolum}}`, dil)).toEqual([]);
    expect(yolHatalari(`Windows ${YOL_BASI[dil]} › Gizlilik`, dil)).toEqual([]); // işletim sistemi Ayarlar'ı sayılmaz
    expect(yolHatalari(`${dil === "tr" ? "Telefonun" : "the phone's"} ${YOL_BASI[dil]} › Uygulamalar`, dil)).toEqual([]);
    expect(yolHatalari(`${YOL_BASI[dil]} › Gizlilik`, dil)).toHaveLength(1);
  });

  // INC-E-37 (7) (Y685, erken inceleme E-G5b-5b E5b-5 (b) + M4): BEKLEYEN için bayatlık denetimi yoktu — sahibi şerit anahtarı düzeltse de
  // istisna kalır, anahtara sonradan yine bölümsüz yol yazılırsa kapı sessiz geçerdi. Site kataloğu da taranmıyordu (KVKK metni).
  it("KRİTİK INC-E-37 (7): her BEKLEYEN anahtarı VAR ve hâlâ en az bir yol hatası taşır (düzeltildiyse istisna SİLİNMELİ)", () => {
    const tumu = new Map(degerler(dil));
    const durum = [...BEKLEYEN].map((k) => [k, tumu.has(k), yolHatalari(tumu.get(k) ?? "", dil).length > 0]);
    expect(durum).toEqual([...BEKLEYEN].map((k) => [k, true, true]));
  });

  // INC-E-38 (4) (Y686, R4a-13 TD-2): destek / kurulum belgeleri de taranır (yalnız Türkçe yazılı).
  it("INC-E-38 (4): destek belgeleri (RUNBOOK, modules/README) taranır — Ayarlar yolları görülür (yalnız TR)", () => {
    const belge = degerler(dil).filter(([k, v]) => k.startsWith("belge:") && v.includes("Ayarlar →")).map(([k]) => k.replace(/:\d+$/, ""));
    expect([...new Set(belge)].sort()).toEqual(dil === "tr" ? ["belge:backend/server/modules/README.md", "belge:docs/RUNBOOK.md"] : []);
  });

  // INC-E-38 (4) ek (Y688, erken inceleme B-G5b-4a XS-1): menüde "Kontrol" adında ekran / sekme YOK (B INC-B-16 / Y644 — gerçek adlar "Seans",
  // araştırmada "Deney (AI Pro)"); modules/README Ayarlar yolu düzeltilirken "Kontrol sekmesindeki seçicide" kalmıştı. B'nin kapısı bu belgeleri taramaz.
  it("INC-E-38 (4): destek belgeleri olmayan 'Kontrol' ekranını / sekmesini anmaz", () => {
    const eski = degerler(dil).filter(([k, v]) => k.startsWith("belge:") && /Kontrol (ekran|sekme)/i.test(v)).map(([k]) => k);
    expect(eski).toEqual([]);
  });

  it("INC-E-37 (7): site katalogları (frontend/web) taranır — KVKK metnindeki Ayarlar yolu görülür", () => {
    const web = degerler(dil).filter(([k]) => k.startsWith("web:"));
    expect(web.some(([k]) => k.startsWith("web:yasal."))).toBe(true);
    // kvkk.41 ("süreyi değiştirebilirsiniz") 2.4.4 sitesinde kaldırıldı: adların saklama süresi 5 yıl, değiştirilmez (ffda2fcce).
    expect(web.filter(([, v]) => v.includes(`${YOL_BASI[dil]} →`)).map(([k]) => k)).toEqual(["web:yasal.gizlilik.23", "web:yasal.kvkk.34", "web:yasal.kvkk.39"]);
  });
});
