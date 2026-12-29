// Author: mertaygn, cglrgrkn
/**
 * KURTARMA KODU BANDI (2026-08-09 denetimi, ENGEL).
 *
 * Hasta kayıtları SQLCipher ile şifreli ve anahtar bu MAKİNEYE bağlı (DPAPI). Anakart/disk
 * ölürse — off-site yedek olsa bile — yedekler açılamaz. Bunun tek çaresi `KURTARMA-KODU.txt`
 * dosyasındaki 150-bit koddur.
 *
 * ⚠️ ASIL SORUN ŞUYDU: kod üretiliyor, dosyaya yazılıyor ve YALNIZCA log'a bir uyarı düşüyordu.
 * Veteriner log okumaz. Kod da şifreli veritabanıyla AYNI diskte duruyor → disk ölürse ikisi de
 * gider. Yani kurtarma mekanizması vardı ama operatör varlığını hiç öğrenmediği için pratikte
 * HİÇBİR ŞEY korumuyordu.
 *
 * Bant, operatör "makine dışına kopyaladım" diyene kadar KALICI kalır (KALICI kapatma YOK; tek erteleme UX-066 "Sonra hatırlat" —
 * yalnız bu açılış): bu, ertelenirse maliyeti tüm klinik geçmişi olan tek seferlik bir iştir.
 *
 * ⚠️ HASTA GÜVENLİĞİ: donanım çalışırken gösterilmez — bobinler hastanın üzerindeyken operatörün
 * ekranını yönetimsel bir uyarıyla bölmek kabul edilemez (MobileUpdateBanner ile aynı ilke).
 * D5.08 (B-6.14): ölçü TEK KAYNAK `useHardwareRunning` (seans VEYA çalışan bobin). Eskiden yalnız
 * `activeTreatment.isActive` bakılıyordu → seanssız sürülen bobin (AI Pro, bobin paneli) varken bant çiziliyordu.
 *
 * GY-B1 / GY-B2 (Y337 · istem 61 5b): "Kodu göster" YALNIZ cihazın kendi ekranında (backend bu makinede — sunucu da kodu yalnız
 * loopback'e verir); telefon / LAN ekranı yalnız "cihazın kendi ekranını kullanın" der. "Kaydettim" artık yalnız beyan değil:
 * doğrulama penceresi kodun rastgele bir grubunu yeniden yazdırır — yanlışsa bant KALIR (`RecoveryCodeModal`).
 *
 * UX-066 (+096) · UX-097 (Y562 karar 7, istem 136 G5-K): GÜVENLİK UYARISI KALIR, yeri ve dili değişti. Cihazın kendi ekranında bant
 * yalnız Ana Ekran + Ayarlar'da (Kontrol / Teşhis düğmelerini örtmez), dil sade, dosya yolu yalnız "Göster" penceresinde; "Sonra
 * hatırlat" yalnız BU açılış için gizler (kalıcı kapatma YOK — yeniden açılışta geri gelir). Telefon / LAN ekranında tek satır
 * ("Bilgisayarda bekleyen güvenlik işi var ›", dokununca açıklama + "Kaydettim"); kabuk onu içerikte çizer → kaydırmayla gider;
 * klavye açıkken satır gizli (UX-097: kutu + alanlar görünür kalır).
 * INC-A-3 (Y562 karar 7 (a), erken inceleme A-G5K-1 / 5 / 9 · A-PLT-2 / 7): satır HER PROFİLDE (ev sahibinde de — sahip "ev sahibinde hiç"
 * seçeneğini REDDETTİ) · klavye açıkken AÇIK doğrulama penceresi sökülmez (yazılan grup kaybolmazdı) · satır metni kırpılmaz (büyük yazı /
 * İngilizce iki satıra iner) · "Sonra hatırlat" erişilebilir adıyla ne yaptığını söyler.
 * Tasarım (s. 10, 74, 113, 146): tek satır, yalnız profilin AÇILIŞ ekranında (`visible`; yerini `PemfApp` verir). «Kaydettim» kodun gösterildiği
 * pencerededir. Bileşen öteki ekranlarda da kurulu kalır → "Sonra hatırlat" bütün açılış boyunca geçerlidir. GEÇ GELEN VERİ: durum, açılış
 * ekranına dönünce ve bağlantı kurulunca yeniden okunur (uygulama cihazdan önce açılırsa satır hiç çıkmıyordu).
 */
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { KeyRound, ShieldAlert } from "lucide-react-native";

import { RecoveryCodeModal, type KurtarmaKipi } from "@/components/domain/RecoveryCodeModal";
import { Button } from "@/components/ui/Button";
import { LaunchNotice } from "@/components/ui/LaunchNotice";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useHardwareRunning } from "@/hooks/useHardwareRunning";
import { useLiveData } from "@/context/LiveDataContext";
import { apiGet } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendPlace";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { useTranslation } from "react-i18next";

interface KurtarmaDurumu {
  warn?: boolean;
  codeFilePath?: string;
}

export function RecoveryCodeBanner({ visible = true, klavyeAcik = false }: {
  /** Profilin açılış ekranı mı; değilse satır çizilmez (açık pencere kalır). */
  visible?: boolean;
  /** UX-097: telefon / LAN ekranında klavye açıkken satır gizli (açık doğrulama penceresi KALIR — INC-A-3). */
  klavyeAcik?: boolean;
}) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { phone } = useDesign();
  const donanimCalisiyor = useHardwareRunning();
  const { snapshot, wsConnected, gercekWsConnected } = useLiveData();
  const connected = gercekWsConnected ?? wsConnected;
  // UX-106: ACİL DURDUR mandalı kuruluyken ikinci uyarı bandı yok (ekranın yarısını iki uyarı dolduruyordu); mandal kalkınca geri gelir.
  const mandalKurulu = snapshot?.estopMandali?.aktif === true;
  const [durum, setDurum] = useState<KurtarmaDurumu | null>(null);
  const [kip, setKip] = useState<KurtarmaKipi | null>(null);
  const [ertelendi, setErtelendi] = useState(false);
  const [satirAcik, setSatirAcik] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let iptal = false;
    void (async () => {
      // `silent`: bu bir bilgilendirmedir; cihaz kapalıyken hata balonu çıkarmamalı.
      const r = await apiGet<KurtarmaDurumu | null>("/system/recovery-status", null, { silent: true });
      if (!iptal && r) setDurum(r);
    })();
    return () => { iptal = true; };
  }, [visible, connected]);

  const kapat = useCallback(() => setKip(null), []);
  const dogrula = useCallback(() => setKip("dogrula"), []);
  const dogrulandi = useCallback(() => { setKip(null); setDurum({ warn: false }); }, []);

  if (!durum?.warn || donanimCalisiyor || mandalKurulu || ertelendi) return null;
  const ekranda = backendBuMakinede();
  const dismiss = { label: t("bant.kurtarma.sonraHatirlat"), hint: t("bant.kurtarma.sonraHatirlatEtiketi"), onPress: () => setErtelendi(true) };
  const toggle = () => setSatirAcik((a) => !a);
  // Dar pencerede açıklama satıra sığmaz → dokununca altında açılır (GK6 YENİ-A12).
  const satir = ekranda ? (
    <LaunchNotice icon={<KeyRound />} title={t("bant.kurtarma.baslik")} text={phone ? undefined : t("bant.kurtarma.aciklamaKisa")} dismiss={dismiss}
      onToggle={phone ? toggle : undefined} testID="kurtarma-satiri"
      action={<Button label={t("bant.kurtarma.koduGoster")} accessibilityLabel={t("bant.kurtarma.koduGosterEtiketi")} variant="secondary" size="sm"
        onPress={() => setKip("goster")} />}>
      {phone && satirAcik ? <Text style={s.text}>{t("bant.kurtarma.aciklamaSade")}</Text> : null}
    </LaunchNotice>
  ) : (
    <LaunchNotice icon={<ShieldAlert />} title={t("bant.kurtarma.telefonSatiri")} dismiss={dismiss} onToggle={toggle}
      testID="kurtarma-telefon-satiri">
      {satirAcik ? (
        <>
          <Text style={s.text}>{`${t("bant.kurtarma.aciklamaSade")}\n${t("bant.kurtarma.ekranUyarisi")}`}</Text>
          {/* Telefonda kod gösterilmez: burada tek iş, bilgisayarda kaydedilen kodu doğrulamak (BG53). */}
          <Button label={t("bant.kurtarma.kaydettim")} accessibilityLabel={t("bant.kurtarma.onayEtiketi")} onPress={dogrula} />
        </>
      ) : null}
    </LaunchNotice>
  );
  // INC-A-17: pencere hep AYNI konumda (parçanın 2. çocuğu) — klavye açılınca yalnız satır kalkar; kök öğe değişseydi React pencereyi söküp
  // yeniden takar, yazılan grup silinir ve sunucudan yeni soru istenirdi (INC-A-3 etkisiz kalırdı).
  return (
    <>
      {visible && (ekranda || !klavyeAcik) ? satir : null}
      <RecoveryCodeModal kip={kip} onKapat={kapat} onKaydettim={dogrula} onDogrulandi={dogrulandi} dosyaYolu={durum.codeFilePath || "KURTARMA-KODU.txt"} />
    </>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    text: { color: colors.textSecondary, fontSize: d.type.body },
  });
