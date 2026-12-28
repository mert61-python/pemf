// Author: mertaygn, cglrgrkn
/**
 * INC-D-68 KAPI (sahip "ACİL DURDUR her zaman görünür", Y221) — RN `Modal` envanteri. Telefonda (native) her RN Modal ayrı penceredir ve
 * kabuğun kayan ACİL DURDUR'unu örter; bu hata sınıfı iki kez geldi (INC-B-23 Kabin pencereleri, INC-D-68 hasta sayfası / Seans Detayı / veri
 * taşıma). Yeni bir pencere KARAR VERİLMEDEN eklenemez: her `<Modal` / `<ScrollableModalCard` kullanımı bu tabloda —
 *   "korumali"  → sürüşte native'de çizilmez (`usePencereSurusKorumasi` / `useSurusteKapananPencere`),
 *   "kendi"     → pencere kendi ACİL DURDUR'unu / durdurmasını çizer,
 *   gerekçe     → 2.4.2'de de olan ya da sürüşle birlikte açık kalamayan pencere (öneriler: rapor YAYIN-243-SERIT-D, G6a2).
 * Tablo yalnız KISALIR ya da "korumali"ya döner; yeni satır "korumali" / "kendi" olmalı — gerekçeli satırların kümesi aşağıda SABİT
 * (INC-D-73 (7)): yeni pencere gerekçe yazarak, korumalı pencere gerekçeye çevrilerek geçemez.
 * ⚠️ MUTANT: tablodaki korumalı pencerenin `visible`'ı ham duruma döndürülürse 2., yeni dosyaya `<Modal` eklenirse 1. vaka KIRILIR.
 */
import fs from "fs";
import path from "path";

const SRC = path.resolve(__dirname, "..", "..", "..");
const PENCERE = /<(?:Modal|ScrollableModalCard)\b/g;
const KORUMA = /\b(?:usePencereSurusKorumasi|useSurusteKapananPencere)\(/;

type Karar = "korumali" | "kendi" | { gerekce: string };
const ESKI = "2.4.2'de de var (bu sürümde eklenmedi)";
const KARARLAR: Record<string, [number, Karar]> = {
  "components/domain/HastaSayfasi.tsx": [1, "korumali"],
  "components/domain/SessionDetailModal.tsx": [1, "korumali"],
  "screens/SettingsScreen.tsx": [1, "korumali"],
  "components/domain/KabinServisi.tsx": [1, "korumali"],
  "components/domain/KabinKurulumSihirbazi.tsx": [1, "korumali"],
  "ogretici/TanitimlarPenceresi.tsx": [1, "korumali"],
  "components/domain/HesapMenusu.tsx": [1, "kendi"],
  "components/ui/ScrollableModalCard.tsx": [1, { gerekce: "ortak kart kabuğu — kararı çağıran verir (her çağıran bu tabloda)" }],
  "components/ui/OnayPenceresiSaglayici.tsx": [1, { gerekce: `onay / uyarı penceresi — yalnız web'e takılı köprü; native'de Alert · ${ESKI}` }],
  "components/domain/AiSpecApprovalModal.tsx": [1, { gerekce: `AI Pro onay penceresi — kendi sürüşü onaydan SONRA başlar · ${ESKI}` }],
  "components/domain/ObservationNotesModal.tsx": [1, { gerekce: `seans BİTİNCE açılır · ${ESKI}` }],
  "components/domain/BackupPassphraseDialog.tsx": [1, { gerekce: `yalnız web akışı (veri taşıma satırı native'de çizilmez) · ${ESKI}` }],
  // DA-35 (K-d53): eski pencereler de sürüşte kapanır; kapanamayanlar (kopan cihaza dönüş yolu · gezinme menüleri) kendi çubuğunu çizer.
  "components/domain/DevicePairingGuide.tsx": [1, "kendi"],
  "components/domain/OperatorSwitcher.tsx": [1, "korumali"],
  "components/domain/RecoveryCodeModal.tsx": [1, "korumali"],
  "components/ui/GorselSahne.tsx": [1, "korumali"],
  "components/ui/MenuPopup.tsx": [1, "kendi"], // kabuğun üç menüsü (profil · "Daha Fazla" · bildirimler) bu tek pencereyi kullanır
  // TG2e: Geçmiş'in menüleri ve not penceresi seans sürerken de açılır (not yazmak, rapor almak beklemez) → kendi çubuğunu çizer.
  "components/ui/ActionMenu.tsx": [1, "kendi"],
  "components/domain/SessionNoteDialog.tsx": [1, "kendi"],
  "components/UpgradeModal.tsx": [1, "korumali"],
};

/** Gerekçeyle geçen pencereler — bu liste YALNIZ KISALIR. */
const GEREKCELI_SABIT = [
  "components/domain/AiSpecApprovalModal.tsx",
  "components/domain/BackupPassphraseDialog.tsx",
  "components/domain/ObservationNotesModal.tsx",
  "components/ui/OnayPenceresiSaglayici.tsx",
  "components/ui/ScrollableModalCard.tsx",
];

function kaynaklar(dizin: string, cikti: string[] = []): string[] {
  for (const ad of fs.readdirSync(dizin)) {
    const tam = path.join(dizin, ad);
    if (fs.statSync(tam).isDirectory()) {
      if (ad !== "__tests__") kaynaklar(tam, cikti);
    } else if (ad.endsWith(".tsx")) cikti.push(tam);
  }
  return cikti;
}
const oku = (g: string) => fs.readFileSync(path.join(SRC, g), "utf8");

it("KRİTİK: her RN penceresi envanterde (yeni pencere kararsız eklenemez; kalkan satır tabloda kalmaz)", () => {
  const olculen: Record<string, number> = {};
  for (const d of kaynaklar(SRC)) {
    const n = (fs.readFileSync(d, "utf8").match(PENCERE) ?? []).length;
    if (n > 0) olculen[path.relative(SRC, d).replace(/\\/g, "/")] = n;
  }
  expect(Object.keys(olculen).length).toBeGreaterThan(10); // tarayıcı kör değil
  expect(olculen).toEqual(Object.fromEntries(Object.entries(KARARLAR).map(([k, [n]]) => [k, n])));
});

it("KRİTİK: gerekçeyle geçen pencere kümesi büyümez (yeni pencere korumalı ya da kendi ACİL DURDUR'unu çizer)", () => {
  const gerekceli = Object.entries(KARARLAR).filter(([, [, k]]) => typeof k === "object").map(([d]) => d);
  expect([...gerekceli].sort()).toEqual([...GEREKCELI_SABIT].sort());
});

it.each(Object.entries(KARARLAR).filter(([, [, k]]) => k === "korumali").map(([d]) => d))(
  "KRİTİK: %s — pencerenin `visible`'ı koruma kancasının sonucundan",
  (d) => {
    const s = oku(d);
    const donus = s.match(/const (?:\{ acik(?:: (\w+))?[^}]*\}|(\w+)) = (?:usePencereSurusKorumasi|useSurusteKapananPencere)\(/);
    expect(KORUMA.test(s) && donus !== null).toBe(true);
    const ad = donus![1] ?? donus![2] ?? "acik";
    const gorunur = s.match(/<(?:Modal|ScrollableModalCard)\b[^>]*?visible=\{([^}]*)\}/);
    expect(gorunur?.[1]).toMatch(new RegExp(`^${ad}\\b`));
  },
);

it("KRİTİK: 'kendi' durdurmasını çizen dosyada HER pencerenin İÇİNDE ACİL DURDUR var (kabuğun kendi çubuğu sayılmaz)", () => {
  for (const [d, [n, k]] of Object.entries(KARARLAR)) {
    if (k !== "kendi") continue;
    const pencereler = oku(d).match(/<(Modal|ScrollableModalCard)\b[\s\S]*?<\/\1>/g) ?? [];
    // Ortak kartı kullanan pencere çubuğu ya `ownStop` ile karta çizdirir ya da `overlay` yuvasına verir: içeriğe konsa içerikle kayar, kartın altında kalır.
    const icinde = (p: string) => (p.startsWith("<Modal") ? /<(?:GlobalEmergencyStop|ModalEmergencyStop)\b/ : /^<ScrollableModalCard\b[^>]*\sownStop\s|\boverlay=\{<GlobalEmergencyStop\b/).test(p);
    expect([d, pencereler.length, pencereler.filter(icinde).length]).toEqual([d, n, n]);
  }
  // `overlay` yuvası gerçekten pencerenin (RN Modal) içinde çizilir.
  expect(oku("components/ui/ScrollableModalCard.tsx")).toMatch(/\{overlay\}\s*<\/Modal>/);
});
