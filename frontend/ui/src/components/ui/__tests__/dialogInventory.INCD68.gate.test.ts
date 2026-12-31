// Author: mertaygn, cglrgrkn
/**
 * INC-D-68 KAPI (sahip "ACİL DURDUR her zaman görünür", Y221) — RN `Modal` envanteri. Telefonda (native) her RN Modal ayrı penceredir ve
 * kabuğun kayan ACİL DURDUR'unu örter; bu hata sınıfı üç kez geldi (INC-B-23 Kabin pencereleri, INC-D-68 hasta sayfası / Seans Detayı / veri
 * taşıma, GK6 YENİ-A10 soru ve uyarı). Yeni bir pencere KARAR VERİLMEDEN eklenemez: her `<Modal` / `<ScrollableModalCard` kullanımı bu tabloda —
 *   "korumali"  → sürüşte native'de çizilmez (`usePencereSurusKorumasi` / `useCloseDialogOnDrive`),
 *   "kendi"     → pencere kendi ACİL DURDUR'unu çizer (`ModalEmergencyStop`); ortak kart çubuğu HER kullananına çizer.
 * Üçüncü yol YOK (gerekçeyle geçen beş pencere GK6 YENİ-A10'da "kendi" oldu).
 * ⚠️ MUTANT: tablodaki korumalı pencerenin `visible`'ı ham duruma döndürülürse 2., yeni dosyaya `<Modal` eklenirse 1. vaka KIRILIR.
 */
import fs from "fs";
import path from "path";

const SRC = path.resolve(__dirname, "..", "..", "..");
const PENCERE = /<(?:Modal|ScrollableModalCard)\b/g;
const KORUMA = /\b(?:usePencereSurusKorumasi|useCloseDialogOnDrive)\(/;

type Karar = "korumali" | "kendi";
const KARARLAR: Record<string, [number, Karar]> = {
  "components/domain/PatientPage.tsx": [1, "korumali"],
  "components/domain/SessionDetailModal.tsx": [1, "korumali"],
  "screens/SettingsScreen.tsx": [1, "korumali"],
  "components/domain/CabinService.tsx": [1, "korumali"],
  "components/domain/CabinSetupWizard.tsx": [1, "korumali"],
  "tutorial/ToursDialog.tsx": [1, "korumali"],
  "components/domain/AccountMenu.tsx": [1, "kendi"],
  "components/ui/ScrollableModalCard.tsx": [1, "kendi"],
  "components/ui/ApprovalDialogProvider.tsx": [1, "kendi"],
  "components/domain/AiSpecApprovalModal.tsx": [1, "kendi"],
  "components/domain/ObservationNotesModal.tsx": [1, "kendi"],
  "components/domain/BackupPassphraseDialog.tsx": [1, "kendi"],
  // DA-35 (K-d53): eski pencereler de sürüşte kapanır; kapanamayanlar (kopan cihaza dönüş yolu · gezinme menüleri) kendi çubuğunu çizer.
  "components/domain/DevicePairingGuide.tsx": [1, "kendi"],
  "components/domain/OperatorSwitcher.tsx": [1, "korumali"],
  "components/domain/RecoveryCodeModal.tsx": [1, "korumali"],
  "components/ui/ImageStage.tsx": [1, "korumali"],
  "components/ui/MenuPopup.tsx": [1, "kendi"], // kabuğun üç menüsü (profil · "Daha Fazla" · bildirimler) bu tek pencereyi kullanır
  // TG2e: Geçmiş'in menüleri ve not penceresi seans sürerken de açılır (not yazmak, rapor almak beklemez) → kendi çubuğunu çizer.
  "components/ui/ActionMenu.tsx": [1, "kendi"],
  "components/domain/SessionNoteDialog.tsx": [1, "kendi"],
  "components/UpgradeModal.tsx": [1, "korumali"],
  // Hesap silme süren seansı kendisi durdurur, o yüzden sürüşte kapanmaz (Y808); şifre değiştirme de seansı beklemez (#39).
  "components/domain/ChangePasswordDialog.tsx": [1, "kendi"],
  "components/domain/DeleteAccountDialog.tsx": [1, "kendi"],
};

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

it.each(Object.entries(KARARLAR).filter(([, [, k]]) => k === "korumali").map(([d]) => d))(
  "KRİTİK: %s — pencerenin `visible`'ı koruma kancasının sonucundan",
  (d) => {
    const s = oku(d);
    const donus = s.match(/const (?:\{ acik(?:: (\w+))?[^}]*\}|(\w+)) = (?:usePencereSurusKorumasi|useCloseDialogOnDrive)\(/);
    expect(KORUMA.test(s) && donus !== null).toBe(true);
    const ad = donus![1] ?? donus![2] ?? "acik";
    const gorunur = s.match(/<(?:Modal|ScrollableModalCard)\b[^>]*?visible=\{([^}]*)\}/)?.[1];
    // 2.4.5 #4: çıplak `Modal` sıra kancasından geçer → kancaya giren değer korumanın sonucu olmalı.
    const kaynak = gorunur === "turn.visible" ? s.match(/const turn = useWindowTurn\((\w+), closing\);/)?.[1] : gorunur;
    expect(kaynak).toMatch(new RegExp(`^${ad}\\b`));
  },
);

it("KRİTİK 2.4.5 #4: her çıplak `Modal` iPhone'da sırasını bekler ve kapanışını bildirir (`useWindowTurn`)", () => {
  const ciplak = Object.keys(KARARLAR).filter((d) => /<Modal\b/.test(oku(d)));
  expect(ciplak).toHaveLength(5); // ortak kart, eşleştirme rehberi, tam ekran görüntü, kabuğun menüsü, düğme menüsü
  for (const d of ciplak) expect([d, /<Modal visible=\{turn\.visible\} onDismiss=\{turn\.onDismiss\} /.test(oku(d))]).toEqual([d, true]);
});

it("KRİTİK: 'kendi' durdurmasını çizen dosyada HER pencerenin İÇİNDE ACİL DURDUR var (kabuğun kendi çubuğu sayılmaz)", () => {
  let cizen = 0;
  for (const [d, [n, k]] of Object.entries(KARARLAR)) {
    if (k !== "kendi") continue;
    const pencereler = oku(d).match(/<(Modal|ScrollableModalCard)\b[\s\S]*?<\/\1>/g) ?? [];
    expect([d, pencereler.length]).toEqual([d, n]);
    for (const p of pencereler) {
      // Ortak kartı kullanan pencerenin çubuğunu kart çizer. Çubuk koşulsuzdur: `{x ? <ModalEmergencyStop … /> : null}` bu kalıba uymaz.
      if (p.startsWith("<ScrollableModalCard")) continue;
      expect([d, /\n\s*<ModalEmergencyStop onHeight=\{\w+\} \/>\s*<\/Modal>/.test(p)]).toEqual([d, true]);
      cizen += 1;
    }
  }
  expect(cizen).toBe(4); // ortak kart, eşleştirme rehberi, kabuğun menüsü, düğme menüsü
});
