// Author: mertaygn, cglrgrkn
/**
 * AYARLAR → HESAP BİLGİLERİ, PROFİLE GÖRE AYRIŞIR (2026-08-07, sahip bildirimi)
 *
 * ARIZA: Evcil hayvan sahibi modunda "Klinik / Muayenehane" ve "Klinik Acil Telefon"
 * gösteriliyordu; araştırma modunda ise kurum/bölüm alanı hiç yoktu.
 *
 * ⚠️ EN KRİTİK KURAL (veri kaybı): profil HER AÇILIŞTA seçilir ve kalıcı değildir → aynı
 * hesap bugün veteriner, yarın araştırmacı olabilir. Düzenleme formu TÜM alanları yüklemeli;
 * yalnız aktif profile ait olanları GÖSTERMELİ. Yüklemezse, araştırma modunda kaydeden bir
 * kullanıcının klinik bilgisi BOŞ gönderilip SİLİNİR.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { EN, TR, gorunenMetinler } from "@/i18n/__tests__/sourceText";

const SRC = readFileSync(join(__dirname, "..", "SettingsScreen.tsx"), "utf8");

/**
 * I18N-0: etiketler kataloğa taşındı — ölçüt GEVŞEMEDİ, yer değiştirdi (`sourceText.ts`): yapısal koşul (isExpert / isResearcher)
 * ANAHTARIN kullanıldığı yerde aranır, anahtarın TR değeri eski metinle BİREBİR, EN değeri dolu olmalı.
 */
function etiket(anahtar: string, tr: string): string {
  expect(TR[anahtar]).toBe(tr);
  expect(String(EN[anahtar] ?? "").trim()).not.toBe("");
  return `t("${anahtar}")`;
}

/** `startEditProfile` gövdesini çıkarır (formun hangi alanları yüklediğini görmek için). */
function startEditBody(): string {
  const i = SRC.indexOf("const startEditProfile");
  expect(i).toBeGreaterThan(-1);
  return SRC.slice(i, SRC.indexOf("setEditP(true)", i));
}

describe("Ayarlar → hesap bilgileri profile göre ayrışır", () => {
  it("VETERİNER alanları isExpert ile koşullanır", () => {
    expect(SRC).toMatch(/isExpert \? kutu\("clinic_name", t\("ayarlar\.hesap\.klinik"\)/);
    expect(SRC).toContain(etiket("ayarlar.hesap.klinik", "Klinik / Muayenehane")); // test İÇİNDE: kırmızı, çökme değil
  });

  it("ARAŞTIRMA alanları (kurum/bölüm) isResearcher ile koşullanır", () => {
    expect(SRC).toMatch(/isResearcher \? \(\s*<>\s*\{kutu\("institution", /);
    expect(gorunenMetinler(SRC)).toContain("Üniversite / Kurum");
    expect(gorunenMetinler(SRC)).toContain("Bölüm / Anabilim Dalı");
  });

  // BG37 (Y770): ev sahibinde de sorulur (ağrı sonucunda aranır), kendi adıyla. Davranış: KP2_SettingsScreen_native.test.tsx.
  it("klinik acil telefon veterinerde 'Klinik Acil Telefon', ev sahibinde 'Veterinerinizin telefonu'; araştırmada YOK", () => {
    expect(SRC).toContain(`const klinikTelefonuAdi = isExpert ? ${etiket("ayarlar.hesap.klinikAcilTelefon", "Klinik Acil Telefon")} : ${etiket("ayarlar.hesap.veterinerTelefonu", "Veterinerinizin telefonu")};`);
    // araştırma kolunun KARŞISINDA: iki kol arasında başka koşul yok
    expect(SRC).toMatch(/isResearcher \? \(\s*<>[^?]*<\/>\s*\) : \(\s*(?:\/\/[^\n]*\n\s*)*kutu\("clinic_phone", klinikTelefonuAdi/);
  });

  it("SALT-OKUNUR görünümde klinik bilgisi isExpert'e bağlı", () => {
    expect(SRC).toMatch(/isExpert \? bilgi\(t\(\"ayarlar\.hesap\.klinik\"\), prof\.clinic_name\)/);
    expect(SRC).toMatch(/!isResearcher && prof\.clinic_phone/);
  });

  it("SALT-OKUNUR görünümde kurum bilgisi isResearcher'a bağlı", () => {
    expect(SRC).toMatch(/isResearcher \? bilgi\(t\(\"ayarlar\.hesap\.kurum\"\), prof\.institution\)/);
    expect(SRC).toMatch(/isResearcher && prof\.department/);
  });

  // ── VERİ KAYBI KORUMASI ────────────────────────────────────────────────────
  it("düzenleme formu TÜM alanları yükler (gizli alanlar kaydederken SİLİNMEZ)", () => {
    const g = startEditBody();
    for (const alan of ["clinic_name", "clinic_phone", "institution", "department", "academic_title"]) {
      expect(g).toContain(`${alan}: prof.${alan}`);
    }
  });

  it("form başlangıç durumunda da tüm alanlar tanımlı (undefined gönderilmez)", () => {
    const i = SRC.indexOf("const [pForm, setPForm]");
    const blok = SRC.slice(i, SRC.indexOf("});", i));
    for (const alan of ["institution", "department", "academic_title"]) {
      expect(blok).toContain(alan);
    }
  });

  it("EV SAHİBİ için klinik ya da kurum alanı KOŞULSUZ render EDİLMEZ", () => {
    // Koşulsuz bir "Klinik / Muayenehane" etiketi kalmamalı — ev sahibi onu görürdü.
    const kosulsuz = SRC.split("\n").filter((l) => l.includes('t("ayarlar.hesap.klinik")'));
    expect(kosulsuz.length).toBeGreaterThan(0); // I18N-0: boş eşleşme kapıyı sessizce geçirmesin (anahtar değişirse KIRMIZI)
    for (const m of kosulsuz) expect(m).toContain("isExpert");
  });
});
