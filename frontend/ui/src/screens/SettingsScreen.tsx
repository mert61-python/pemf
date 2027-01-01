// Author: mertaygn, cglrgrkn
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, Platform } from "react-native";
import {
  Activity, Archive, ArchiveRestore, Bell, Check, ChevronDown, ChevronRight, CloudOff, Copy, Info, KeyRound, Languages, Link2, LogOut, PawPrint, Pencil,
  LayoutGrid, RefreshCw, Repeat, RotateCcw, ScanLine, ScanSearch, Smartphone, UserCog, UsersRound, UserX, Wifi, Wrench,
} from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { deviceStateText, useDeviceState } from "@/components/ui/DeviceStatus";
import { IconButton } from "@/components/ui/IconButton";
import { InfoLine } from "@/components/ui/InfoLine";
import { List, ListRow } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { Page } from "@/components/ui/Page";
import { Panel } from "@/components/ui/Panel";
import { ModalActions, ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { SettingRow } from "@/components/ui/SettingRow";
import { Tabs } from "@/components/ui/Tabs";
import { TextField, type TextFieldProps } from "@/components/ui/TextField";
import { ValueRow } from "@/components/ui/ValueRow";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { apiGet, apiPost, platformAlert, platformConfirm } from "@/services/apiClient";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { updateServiceConfig, loadStoredApiToken, getStoredDeviceId } from "@/services/config";
import { deviceConnected } from "@/services/deviceData";
import { checkHealth, discoverBackend } from "@/services/discovery";
import { cihazaBaglan, eslesmeMesaji } from "@/services/pairing";
import { useUserMode } from "@/context/UserModeContext";
import { useAuth } from "@/context/AuthContext";
import { updateProfile } from "@/services/supabaseAuth";
import { useToast } from "@/components/ui/ToastProvider";
import { BackupPassphraseDialog, type ParolaKipi } from "@/components/domain/BackupPassphraseDialog";
import { useLiveData } from "@/context/LiveDataContext";
import { useCloseDialogOnDrive } from "@/hooks/useCloseDialogOnDrive";
import { useSignOut } from "@/hooks/useSignOut";
import { useTeardownGuard } from "@/hooks/useTeardownGuard";
// Denetim 2026-08-28 #02: bulut kayit durumunun operatore gorunen karsiligi.
// Saf fonksiyonlar AYRI modulde: testleri tum ekran bagimlilik grafigini yuklemeden kosar.
import { bulutKayitRozeti, eslestirmeKoduUzaktanGecerliMi } from "@/services/cloudSignup";
import { backendBuMakinede } from "@/services/backendPlace";
import { AboutPanel } from "@/components/domain/AboutPanel";
import { ChangePasswordDialog } from "@/components/domain/ChangePasswordDialog";
import { DeleteAccountDialog } from "@/components/domain/DeleteAccountDialog";
import { LangCard } from "@/components/domain/LangCard";
import { PairedDevicesCard, usePairedCount } from "@/components/domain/PairedDevicesCard";
import { PairingCodeRenewButton } from "@/components/domain/PairingCodeRenewButton";
import { PairingQrCode } from "@/components/domain/PairingQrCode";
import { eslesmeRehberiniAc, openChangeDeviceGuide } from "@/services/pairingState";
import { dilSecimiGorunur } from "@/i18n";
import { retentionWording } from "@/utils/retentionWording";
import { tarihSaatMetni } from "@/utils/dateFormat";
import {
  disaAktarmaAgHatasiMesaji,
  disaAktarmaZamanAsimiMesaji,
  iceAktarmaAgHatasiMesaji,
  iceAktarmaZamanAsimiMesaji,
  VERI_TASIMA_ZAMAN_ASIMI_MS,
} from "@/services/dataMove";
import { useTranslation } from "react-i18next";
import { MyModulesPanel, useModuleCount } from "@/components/domain/MyModulesPanel";
import { MyTeamPanel } from "@/components/domain/team/MyTeamPanel";
import { DevModulesCard } from "@/components/domain/DevModulesCard";
import { TwinCameraCard } from "@/components/domain/TwinCameraCard";
import { SettingsSections } from "@/components/domain/SettingsSections";
import { useAccess } from "@/context/AccessContext";
import { useScrollTo } from "@/context/ScrollToContext";
import { useSubPage } from "@/context/SubPageContext";
import type { Olculebilir } from "@/utils/visibleArea";
import { appVersion } from "@/services/updates";
import { DemoButton } from "@/tutorial/DemoButton";
import { useAcikForm } from "@/tutorial/openForm";
import { NoticePermitCard } from "@/components/notice/NoticePermitCard";
import { NoticesCard } from "@/components/notice/NoticesCard";
import { ayarBolumleri, type AyarBolumu } from "@/config/access";
import { expoBildirimModulu, izinDurumu, type IzinDurumu } from "@/services/noticeBridge";
import { bildirimSatirlari } from "@/services/deviceNotice";
import type { UserMode } from "@/context/UserModeContext";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useLock, type LockedItem } from "@/hooks/useLock";
import { usePageVisible } from "@/hooks/usePageVisible";
import { useAppNav } from "@/context/AppNavContext";
import { kontrolHafizasinaYaz } from "@/utils/controlMemory";
import { espEtkinMi } from "@/services/coilVisibility";
import { modelleriAl } from "@/components/domain/aiProProfiles";
import { startJob } from "@/services/toastBridge";

/** GK6 YENİ-8: ikisi ayrı iş — yedek almanın başarısı geri yüklemenin hatasını kapatmaz. */
const BACKUP_JOB = "backup";
const RESTORE_JOB = "restore";

/** S-F2-1.1: denetim izinin UTC ISO zamanını yerel tarih-saate çevirir; okunamazsa ham metin; YOKSA `bilinmiyor` (çevrilmiş metin).
 *  KP-3 (11-08): eskiden sabit Türkçe "bilinmiyor" döndürüyordu → İngilizce arayüzde "Last run: bilinmiyor".
 *  INC-D-6 (Y585): biçim uygulamanın TEK tarih biçimi `utils/dateFormat` (UX-077; yerel etkin dilden — Y295 aynen). */
function sonTurZamani(at: string | null | undefined, bilinmiyor: string): string {
  return at ? tarihSaatMetni(at) : bilinmiyor;
}

/**
 * Bilgisayarda sekmeler + sağda dil ve hakkında (tasarım s. 63–70); telefonda bölüm listesi, bölüm kendi sayfasında açılır ve üst çubuktaki
 * "←" ile dönülür (s. 149). Kaydırma ve ekranın adı kabuğundur (`AppShell`).
 */

export function SettingsScreen({ baslangicBolumu }: { baslangicBolumu?: AyarBolumu }) {
  const { t, i18n } = useTranslation();
  const d = useDesign();
  const s = useDesignStyles(createStyles);
  const { navigateTo, kontrolHafizasi, ayarBolumuIste, ayarBolumuIstegiOku } = useAppNav();
  // DA-26: tek kullanımlık bölüm isteği (bildirime dokunuş → "Yeni cihaz eşleşti") — kurulurken okunur, sonra temizlenir (HistoryScreen deseni).
  const [bolumSecimi, setBolumSecimi] = useState<AyarBolumu | null>(() => baslangicBolumu ?? ayarBolumuIstegiOku?.() ?? null);
  useEffect(() => { ayarBolumuIste?.(null); }, [ayarBolumuIste]);
  const { setUserMode, isExpert, isResearcher, userMode, soleProfile } = useUserMode();
  // INC-E-29: Ayarlar › Servis → AI Pro (Kabin kalibrasyonu › Servis penceresi B'nin kartında).
  const kabinServisineGit = () => {
    kontrolHafizasinaYaz(kontrolHafizasi, "sekme", "aipro");
    navigateTo("control");
  };
  // SG.G3 (sahip, 2026-10-13: "araştırma profilinin ayarlar kısmında bunlar da olmalı … veri saklama süresi veri taşıma donanım
  // bakım"): bakım / taşıma / saklama kartları UZMAN profillerde (veteriner VEYA araştırma); Ev Sahibi'nde GİZLİ kalır (KVKK).
  // Profiller herkese açık (sahip kararı) → gerçek erişim genişlemez; uçlar profil bilmez. Taşıma ve saklama CİHAZ GENELİDİR.
  const uzmanProfil = isExpert || isResearcher;
  const klinikTelefonuAdi = isExpert ? t("ayarlar.hesap.klinikAcilTelefon") : t("ayarlar.hesap.veterinerTelefonu");
  const { reconnect: liveReconnect, wsConnected, gercekWsConnected, snapshot } = useLiveData();
  // SHP-8 (a): ESP alt sistemi bilinçli kapalı mı (Ö.4-Y7) — self-test yalnız etkinken.
  const espEtkin = espEtkinMi(snapshot);
  const guardTeardown = useTeardownGuard();
  // "Ayarlar kaydedildi" mesajını 3sn sonra silen zamanlayıcı — unmount'ta temizlenmesi için ref'te.
  const saveStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current); }, []);
  const { session, hesaplar } = useAuth();
  const prof = session?.profile || {};
  const { showToast } = useToast();

  // ── CİHAZ TAŞIMA (2026-08-08) — şifreli dışa/içe aktarma ────────────────────────────────
  // Yalnız web (masaüstü client) yolu: veritabanı O makinede durur, taşıma orada yapılır.
  // Mobilde bölüm hiç gösterilmez → yeni bir yerel-dosya bağımlılığı (picker/fs) EKLENMEZ.
  const [tasimaMesgul, setTasimaMesgul] = useState<"" | "export" | "import">("");
  // SHP-8 (c): taşıma penceresi (tek satırdan açılır).
  const [tasimaAcik, setTasimaAcik] = useState(false);
  // INC-E-33 (Y679): parola penceresi ve SİLER onayı açıkken taşıma penceresi GİZLENİR. RN-web her Modal'ın portal div'ini ilk çizimde
  // body sonuna ekler, kapsayıcılar eşit z-index (9999) → DOM sırası kazanır: Ayarlar "Hesap"ta açılıp "Yedek"e geçilince taşıma penceresi
  // parola penceresinden (her zaman çizili) ve kökteki onay sağlayıcısından SONRA eklenir, ikisini de örterdi (yedek / geri yükleme kilitli).
  // Bayrak alt pencere AÇILMADAN konur, ikisi de kapanınca kalkar (parola → onay arasında taşıma penceresi bir kare bile geri gelmez).
  const [tasimaGizli, setTasimaGizli] = useState(false);
  // INC-D-68 (Y221): native'de pencere kabuğun ACİL DURDUR'unu örter → sürüşte çizilmez (satır bugün yalnız web'de; koruma pencerede).
  // BG33: geri yükleme reddinin nedeni pencerede kalır (3 sn'lik ileti kaçıyordu); yeni denemede ve pencere yeniden açılınca silinir.
  const [tasimaHata, setTasimaHata] = useState("");
  const tasimaKapat = useCallback(() => setTasimaAcik(false), []);
  const tasimaCizilir = useCloseDialogOnDrive(tasimaAcik, tasimaKapat);
  // İşlem BİTİNCE pencere kapanır: sonuç / hata tostu (ToastProvider portalsız, kök içinde) pencerenin karartma perdesinin ALTINDA kalırdı
  // (E-G5b-5 PUI-3). İşlem sürerken pencere "Hazırlanıyor…" / "Yükleniyor…" ile açık kalır (D2.E03: düğmeler kilitli).
  const tasimaBitti = useCallback(() => { setTasimaMesgul(""); setTasimaAcik(false); }, []);

  // ── VERİ SAKLAMA / PII MASKELEME (2026-08-09 denetimi, Tier 1) ────────────────────────
  // Seans kayıtlarındaki hasta/operatör adı ve notlar, süre dolunca `[REDACTED]` ile GERİ
  // DÖNÜŞSÜZ maskeleniyordu ve bu tamamen SESSİZ oluyordu. Süre yalnız `PEMF_RETAIN_PII_DAYS`
  // ortam değişkeniyle ayarlanabiliyordu — hiçbir veteriner bunu bilmez. Klinik 366. günde
  // hasta adı yerine `[REDACTED]` görüyor ve sebebini hiçbir yerde bulamıyordu.
  interface RetentionDurum {
    // D2.58 (B-3.90): pending null = sayılamadı (DB hatası) — "0 bekleyen" yalanı yok; ekran söyler, onay düğmesi çıkmaz.
    // DS-10: süre SABİT 5 yıl (`days` bilgi). `needsDecision`: karar bekleyen bir iş var — kart yalnız o zaman çizilir.
    days: number; needsDecision?: boolean; acknowledged: boolean; pending: number | null;
    // D2.55 · A-09: onay süreye ve maskeleme kapsamına bağlı. Kayıtlı ama geçersiz onay (süre/kapsam değişti) → approvalStale.
    approvedDays?: number | null; approvedCount?: number | null; approvalStale?: boolean;
    // D2.54 · A-06: 5 yıl inaktif hasta anonimleştirmesi — onay yoksa bekleyen sayı (sayılamazsa null) gösterilir, operatör onaylar.
    // S-F2-1.1: lastRun = son anonimleştirme turu (denetim izinden; zaman UTC ISO) — tur yoksa null.
    anonymization?: {
      days: number; acknowledged: boolean; pending: number | null; approvedAt?: string | null;
      lastRun?: { at: string | null; count: number | null } | null;
    };
    // F2-1.2 · A-73: onaylanmamış saat şüphesi (neden metni) — varken maskeleme / anonimleştirme / saklama silmesi KOŞMAZ.
    clockSuspect?: string | null;
  }
  const [retention, setRetention] = useState<RetentionDurum | null>(null);
  const [retMesgul, setRetMesgul] = useState(false);

  const retentionText = retentionWording(isResearcher, retention?.days ?? 0); // BG61
  const retentionYukle = useCallback(async () => {
    const r = await apiGet<RetentionDurum | null>("/settings/retention", null, { silent: true });
    if (r) setRetention(r);
  }, []);
  useEffect(() => { void retentionYukle(); }, [retentionYukle]);

  const retentionKaydet = useCallback(async (govde: {
    acknowledge?: boolean; acknowledge_days?: number; anonymize_acknowledge?: boolean; anonymize_revoke?: boolean;
    clock_confirm?: boolean;
  }) => {
    setRetMesgul(true);
    await apiPost<{ status?: string } | null>("/settings/retention", govde, null);
    setRetMesgul(false);
    // D2.55: başarısızlıkta da yenile — 409 (süre bu ekran açıldıktan sonra değişti) sonrası operatör GÜNCEL süreyi ve
    // etkilenecek kayıt sayısını görmeli; eski ekranda kalıp yeniden onaylamaya çalışmamalı.
    await retentionYukle();
  }, [retentionYukle]);

  // BG11: geri alınamaz iki iş tek basışla onaylanmaz — ekrandaki uyarı (sayı + "GERİ ALINAMAZ") soru penceresinde yinelenir.
  const maskeSayisi = { count: retention?.pending ?? 0, gun: retention?.days ?? 0 };
  const maskeUyarisi = isResearcher ? t("ayarlar.saklamaArastirma.maskeBekleyen", maskeSayisi) : t("ayarlar.saklama.maskeBekleyen", maskeSayisi);
  const anonimSayisi = { count: retention?.anonymization?.pending ?? 0, gun: retention?.anonymization?.days ?? 0 };
  const anonimUyarisi = isResearcher ? t("ayarlar.saklamaArastirma.anonimBekleyen", anonimSayisi) : t("ayarlar.saklama.anonimBekleyen", anonimSayisi);
  const silmeKilidi = useLock()({ permission: "record.delete" }); // geri dönüşsüz maskeleme de kayıt silmedir
  const maskelemeyiOnayla = async () => {
    if (!(await platformConfirm(t("ayarlar.saklama.maskeSoru"), maskeUyarisi, t("ayarlar.saklama.maskeBaslat"), { tehlikeli: true }))) return;
    await retentionKaydet({ acknowledge: true, acknowledge_days: maskeSayisi.gun });
  };
  const anonimlestirmeyiOnayla = async () => {
    if (!(await platformConfirm(t("ayarlar.saklama.anonimSoru"), anonimUyarisi, t("ayarlar.saklama.anonimBaslat"), { tehlikeli: true }))) return;
    await retentionKaydet({ anonymize_acknowledge: true });
  };

  // ⚠️ DENETİM 2026-08-09 (Tier 1): `window.prompt` KALDIRILDI. Parolayı düz metin gösteriyor,
  // TEK KEZ soruyor (yazım hatası yedeği kalıcı olarak açılamaz kılar — ve bu ancak yedeğe
  // ihtiyaç duyulan gün anlaşılır) ve native'de hiç çalışmıyordu. Yerine iki-kez-soran,
  // asgari uzunluğu gösteren bir diyalog: `BackupPassphraseDialog`.
  const [parolaKipi, setParolaKipi] = useState<ParolaKipi | null>(null);
  const parolaCozucu = useRef<((p: string | null) => void) | null>(null);

  /** Diyaloğu aç ve parolayı bekle. Vazgeçilirse null. */
  const parolaSor = useCallback((kip: ParolaKipi): Promise<string | null> => {
    setParolaKipi(kip);
    return new Promise<string | null>((resolve) => { parolaCozucu.current = resolve; });
  }, []);

  const parolaKapat = useCallback((deger: string | null) => {
    setParolaKipi(null);
    const c = parolaCozucu.current;
    parolaCozucu.current = null;
    c?.(deger);
  }, []);

  const disaAktar = useCallback(async () => {
    setTasimaGizli(true);
    const parola = await parolaSor("olustur");
    setTasimaGizli(false);
    if (!parola) return;
    // ⚠️ D2.E01 (İG-6.20): masaüstü uygulamasında (backend BU makinede) dosyayı BACKEND yazar ve doğrular — `<a download>` WebView2'de
    // sessizce ölebiliyor (09-11 saha arızası, `downloadFile.ts`) ve eskiden dosya oluşmasa da "Yedek oluşturuldu" deniyordu (ölçüldü).
    // "oluşturuldu" YALNIZ backend yolu ve boyutu bildirince. Tarayıcı (LAN) yolunda dosya istemciye iner: metin "indirme başlatıldı —
    // doğrulayın" der. ⚠️ D2.E03 (Y84): UZUN zaman aşımı, "Tekrar deneyin" yok. Kapı: SettingsDataMove.D2E01_E03.web.test.tsx
    const yerel = backendBuMakinede();
    const show = startJob(BACKUP_JOB, showToast);
    setTasimaMesgul("export");
    const res = await apiPost<{ status?: string; filename?: string; data_b64?: string; yol?: string; ad?: string;
                               bayt?: number; counts?: Record<string, number> } | null>(
      "/data/export", yerel ? { passphrase: parola, kaydet: true } : { passphrase: parola }, null,
      { timeoutMs: VERI_TASIMA_ZAMAN_ASIMI_MS, job: BACKUP_JOB, zamanAsimiMesaji: disaAktarmaZamanAsimiMesaji(),
        agHatasiMesaji: disaAktarmaAgHatasiMesaji() });
    tasimaBitti();
    if (!res) return;                                 // hata mesajını apiPost gösterdi
    const c = res.counts || {};
    const adet = { hasta: c.patients ?? 0, seans: c.treatment_sessions ?? 0, analiz: c.ai_analyses ?? 0 };
    const sayim = isResearcher ? t("ayarlar.yedekArastirma.sayim", adet) : t("ayarlar.yedek.sayim", adet); // BG61
    if (yerel) {
      if (res.status === "success" && res.yol && (res.bayt ?? 0) > 0) {
        showToast(t("ayarlar.yedek.olusturuldu", { yol: res.yol, sayim }), "success");
      } else {
        show(t("ayarlar.yedek.yolYok"), "error");
      }
      return;
    }
    if (!res.data_b64) {
      show(t("ayarlar.yedek.icerikYok"), "error");
      return;
    }
    try {
      // base64 → Blob → indir. Dosya diske YALNIZ kullanıcının seçtiği yere gider.
      const ham = atob(res.data_b64);
      const buf = new Uint8Array(ham.length);
      for (let i = 0; i < ham.length; i++) buf[i] = ham.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([buf], { type: "application/octet-stream" }));
      const ad = res.filename || "pemf-vet-yedek.pemfbak";
      const a = document.createElement("a");
      a.href = url; a.download = ad;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast(
        t("ayarlar.yedek.indirmeBasladi", { dosyaAdi: ad, sayim }),
        "info",
      );
    } catch {
      show(t("ayarlar.yedek.kaydedilemedi"), "error");
    }
  }, [showToast, parolaSor, tasimaBitti, t, isResearcher]);

  const iceAktar = useCallback(async () => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".pemfbak,application/octet-stream";
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      setTasimaGizli(true);
      const parola = await parolaSor("gir");
      const onay = !!parola && (await platformConfirm(
        t("ayarlar.yedek.geriYukleBaslik"),
        // ⚠️ Y12: metin GERÇEĞİ söyler — tedavi geçmişinin TAMAMI değişir; hasta kartları SİLİNMEZ (yedekte olmayanların kartı kalır).
        isResearcher ? t("ayarlar.yedekArastirma.geriYukleOnay") : t("ayarlar.yedek.geriYukleOnay"),
        t("ayarlar.yedek.geriYukleDugme"), { tehlikeli: true }));
      setTasimaGizli(false);
      if (!onay) return;
      setTasimaMesgul("import");
      setTasimaHata("");
      const show = startJob(RESTORE_JOB, showToast);
      // ⚠️ D2-3.5 (2-D incelemesi): dosya okunamazsa (arrayBuffer reddi) kilit açılır ve neden söylenir — eskiden düğmeler KALICI
      // kilitli, "Yükleniyor…" sonsuza dek kalıyordu (işlenmeyen ret). Kapı: screens/__tests__/DataMoveNetError.D2_3_5.web.test.tsx
      let s = "";
      try {
        const buf = new Uint8Array(await f.arrayBuffer());
        for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
      } catch {
        tasimaBitti();
        show(t("ayarlar.yedek.okunamadi"), "error");
        return;
      }
      // ⚠️ D2.E03 (Y84): UZUN zaman aşımı; zaman aşımında metin "Tekrar deneyin" DEMEZ — geri yükleme cihazda sürüyor olabilir.
      let ret = "";
      const res = await apiPost<{ status?: string; counts?: Record<string, number>; uyari?: string } | null>(
        "/data/import", { passphrase: parola, blob_b64: btoa(s), confirm: "REPLACE_ALL" }, null,
        { timeoutMs: VERI_TASIMA_ZAMAN_ASIMI_MS, job: RESTORE_JOB, zamanAsimiMesaji: iceAktarmaZamanAsimiMesaji(),
          agHatasiMesaji: iceAktarmaAgHatasiMesaji(), gerekceyiCagiranGosterir: true,
          onHttpError: (durum, detay) => {
            const neden = detay || t("ortak.hata.gondermeHatasi");
            ret = durum === 400 ? t("ayarlar.yedek.geriYuklenmedi", { neden }) : neden; // 400: dosya açılamadı, hiçbir şey yazılmadı
          } });
      if (ret) {
        setTasimaMesgul("");
        setTasimaHata(ret);
        return;
      }
      tasimaBitti();
      if (!res?.counts) return;
      const c = res.counts;
      // Denetim 2026-08-28 #05: backend "eklendi / zaten vardı / BAŞARISIZ" ayrımını BİLEREK
      // döndürüyor ama ekrana hiç ulaşmıyordu — "0 hasta" tek başına "hepsi zaten vardı" mı
      // yoksa "hepsi başarısız" mı olduğunu söylemez; tıbbi kayıt taşımada bu ayrım kritik.
      const zatenVardi = c.patient_db_zaten_vardi ?? 0;
      const basarisiz = c.patient_db_basarisiz ?? 0;
      const ek = [
        zatenVardi === 0 ? "" : isResearcher ? t("ayarlar.yedekArastirma.zatenVardi", { count: zatenVardi }) : t("ayarlar.yedek.zatenVardi", { count: zatenVardi }),
        basarisiz === 0 ? "" : isResearcher ? t("ayarlar.yedekArastirma.aktarilamadi", { count: basarisiz }) : t("ayarlar.yedek.aktarilamadi", { count: basarisiz }),
      ].filter(Boolean).join(", ");
      const adet = { hasta: c.patients ?? 0, seans: c.treatment_sessions ?? 0, analiz: c.ai_analyses ?? 0 };
      show(
        (isResearcher ? t("ayarlar.yedekArastirma.geriYuklendi", adet) : t("ayarlar.yedek.geriYuklendi", adet))
        + (ek ? ` (${ek})` : "")
        // ⚠️ Y12: yedekte olmayan hastaların kartı korundu ama seans geçmişleri silindi — sunucu söyler, ekran GÖSTERİR.
        + (res.uyari ? ` ${res.uyari}` : ""),
        basarisiz > 0 ? "error" : "success",
      );
    };
    inp.click();
  }, [showToast, parolaSor, tasimaBitti, t, isResearcher]);
  // Klinik/profil bilgisi artık KAYIT (login) formunda toplanır (Supabase user_metadata) → burada salt-okunur gösterilir.
  const [deviceAddress, setDeviceAddress] = useState("127.0.0.1");

  const [loading, setLoading] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [searching, setSearching] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<"idle" | "ok" | "fail">("idle");

  // Bu cihazın eşleştirme kimliği (operatör paylaşsın diye) — /api/health'ten gelir.
  const [pairingCode, setPairingCode] = useState("");
  const [deviceId, setDeviceId] = useState("");
  // Bulut cihaz-kaydının son yayınlanan durumu (/api/health → cloudRegistry).
  // Denetim 2026-08-28 #02: backend bu alanı tam da arızayı göstermek için yayınlıyordu,
  // ama onu çizen hiçbir ekran yoktu → cihaz 13 gündür buluta yazamazken ekran susuyordu.
  // ⚠️ Bu bir ANLIK GÖRÜNTÜDÜR: aşağıdaki health çağrısı useEffect(..., []) içinde tek kez
  // koşar (polling yok), yani ekranın açıldığı andaki durumu gösterir.
  const [cloudRegistry, setCloudRegistry] = useState<string>("unknown");
  // UX-021: sunucu internet yokluğunu da `cloudRegistry: "error"` diye yayınlar ("ağ ya da sunucu hatası") → veteriner arıza sanıyordu.
  // İnternetin kendisi `/api/gateway/status`'tan (ölçülmediyse `internetBilinmiyor`); ölçülmüş yokluk → gri bilgi. GEÇ GELEN VERİ:
  // iki yanıt ayrı uçlardan her sırada gelir — rozet çizimde ikisinden birlikte türetilir (atama sırası önemsiz).
  const [internetYok, setInternetYok] = useState(false);
  useEffect(() => {
    let acik = true;
    void (async () => {
      const g = await apiGet<{ networkOnline?: boolean; internetBilinmiyor?: boolean } | null>("/gateway/status", null, { silent: true });
      if (acik && g) setInternetYok(g.networkOnline === false && g.internetBilinmiyor === false);
    })();
    return () => { acik = false; };
  }, []);
  const bulutRozeti = cloudRegistry === "error" && internetYok
    ? { seviye: "bilgi" as const, metin: t("ayarlar.bulut.internetYok") }
    : bulutKayitRozeti(cloudRegistry);
  // Uzak cihaza bağlanmak için girilen kod/kimlik.
  const [remoteInput, setRemoteInput] = useState("");
  /** Kodun neden kabul edilmediği kutunun altında (B1): bildirim balonu sonraki başarıyı da bastırıyordu. */
  const [remoteFailure, setRemoteFailure] = useState("");
  const [connecting, setConnecting] = useState(false);
  // SHP-7: bulunulan yer — cihazın kendi ekranı (web + backend bu makinede) · telefon (yerel uygulama) · tarayıcıdan uzaktan erişim.
  const telefon = Platform.OS !== "web";
  const cihazEkrani = !telefon && backendBuMakinede();
  const [gelismisAcik, setGelismisAcik] = useState(false);
  // UX-030: cihaz kimliği "Ayrıntı" altında katlı.
  const [ayrintiAcik, setAyrintiAcik] = useState(false);

  // Profil düzenleme (Supabase user_metadata → updateProfile). E-posta değiştirilemez.
  const [editP, setEditP] = useState(false);
  useAcikForm(editP); // DA-34: yarım profil formu tanıtımla sorulmadan silinmez
  const [savingP, setSavingP] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pForm, setPForm] = useState({
    first_name: "", last_name: "", title: "", phone: "",
    clinic_name: "", clinic_phone: "", city: "", district: "", address: "",
    institution: "", department: "", academic_title: ""
  });
  /** INC-D-73 (2): formun dayandığı kayıtlı değerler — kaydederken yalnız bunlardan FARKLI alan yazılır. */
  const pIlk = useRef<Record<string, string>>({});
  const startEditProfile = () => {
    // ⚠️ TÜM alanlar yüklenir (yalnız aktif profile ait olanlar GÖSTERİLİR); kaydederken yalnız DEĞİŞEN alan gider → gizli ya da
    // henüz gelmemiş profil bilgisi boşla ezilmez (Supabase user_metadata'yı birleştirir: gönderilmeyen alan aynen kalır).
    const kayitli = {
      first_name: prof.first_name || "", last_name: prof.last_name || "",
      title: prof.title || "", phone: prof.phone || "",
      clinic_name: prof.clinic_name || "", clinic_phone: prof.clinic_phone || "",
      city: prof.city || "", district: prof.district || "", address: prof.address || "",
      institution: prof.institution || "", department: prof.department || "",
      academic_title: prof.academic_title || ""
    };
    pIlk.current = kayitli;
    setPForm(kayitli);
    setSaveFailure("");
    setEditP(true);
  };
  // GEÇ GELEN VERİ: form açıkken profil sonradan gelir / tazelenirse dokunulmamış alanlar yeni değeri alır, yazılanlar korunur.
  const gelenProfil = session?.profile as Record<string, string | undefined> | undefined;
  useEffect(() => {
    if (!editP) return;
    const once = pIlk.current;
    const yeni = Object.fromEntries(Object.keys(once).map((k) => [k, gelenProfil?.[k] || ""]));
    pIlk.current = yeni;
    setPForm((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === once[k] ? yeni[k] : v])) as typeof f);
  }, [gelenProfil, editP]);
  /** Kaydedilememenin nedeni formda yazar (Y05): hata balonu ekranda kalıyor, sonra açılan «Şifreyi değiştir» penceresinin kutularını örtüyordu. */
  const [saveFailure, setSaveFailure] = useState("");
  const saveProfile = async () => {
    setSaveFailure("");
    if (!pForm.first_name.trim() || !pForm.last_name.trim()) {
      setSaveFailure(t("ayarlar.hesap.adSoyadBos"));
      return;
    }
    const duz = { ...pForm, first_name: pForm.first_name.trim(), last_name: pForm.last_name.trim() };
    const meta: Record<string, string> = Object.fromEntries(Object.entries(duz).filter(([k, v]) => v !== pIlk.current[k]));
    if (!Object.keys(meta).length) {
      setEditP(false); // yazılacak değişiklik yok
      return;
    }
    if ("first_name" in meta || "last_name" in meta) meta.full_name = `${duz.first_name} ${duz.last_name}`;
    setSavingP(true);
    const r = await updateProfile(meta);
    setSavingP(false);
    if (r.ok) { showToast(t("ayarlar.hesap.guncellendi"), "success"); setEditP(false); }
    else setSaveFailure(r.error || t("ayarlar.hesap.guncellenemedi"));
  };

  useEffect(() => {
    let mounted = true;
    const fetchSettings = async () => {
      await loadStoredApiToken();
      try {
        const savedIp = await AsyncStorage.getItem("@pemf_server_address") ||
                        await AsyncStorage.getItem("@pemf_server_ip");
        if (savedIp) {
          setDeviceAddress(savedIp);
          // WEB: cihazın KENDİ paneli origin'den (localhost) serve edilir. Kayıtlı adrese
          // (ör. ESKİ/ölü tünel URL'si — quick tünel her restart değişir) yönlendirirsek
          // /health + /settings origin yerine ölü adrese gider → pairing kodu YAZILMAZ.
          // Native mobilde gerekir (cihaza bağlanmak için), web'de DEĞİL.
          if (Platform.OS !== "web") updateServiceConfig(savedIp);
        }
      } catch (e) {}

      // Bağlı cihazın eşleştirme kimliğini al (operatör başka bir cihaza paylaşsın diye).
      const health = await apiGet<any>("/health", {}, { silent: true });
      if (mounted && health) {
        setPairingCode(health.pairingCode || "");
        setDeviceId(health.deviceId || "");
        setCloudRegistry(String(health.cloudRegistry ?? "unknown"));
      }
    };
    fetchSettings();
    return () => { mounted = false; };
  }, []);

  /** Girilen adresi test eder + kaydeder. SHP-7: YALNIZ TELEFONDA çizilir ("Gelişmiş"); web kolu (kendi kökenini yoklama) kalktı —
   *  web'de taban sayfanın kökenidir, yazılan adres kullanılmıyordu. */
  const handleTestConnection = async () => {
    setSearching(true);
    setConnectionStatus("idle");
    try {
      const addr = deviceAddress;
      // GÜVENLİK (#24): eskiden yalnız `res.ok` kontrol ediliyordu → /api/health'e 200 dönen
      // HERHANGİ bir host (router paneli, NAS, saldırganın sunucusu) kabul ediliyor, ardından
      // updateServiceConfig ile taban oraya çevriliyordu; sonraki her istek cihaz X-API-Key'ini
      // (https ise Supabase JWT'sini de) o host'a yolluyordu. discovery.checkHealth zaten
      // `service === "PEMF-Vet"` + device_id kontrolü yapıyor — aynı kapıyı burada da kullan.
      const ok = await checkHealth(addr, null);
      if (ok) {
        if (!updateServiceConfig(addr)) {   // #63 doğrulaması: geçersiz biçimde ayarı BOZMA
          setConnectionStatus("fail");
          showToast(t("ayarlar.baglanti.gecersizAdres"), "error");
          return;
        }
        await AsyncStorage.setItem("@pemf_server_address", addr).catch(() => {});
        // #5: REST tabanı değişti ama WS eski cihaza bağlı kalıyordu → komutlar YENİ cihaza,
        // telemetri/"CANLI" rozeti ESKİ cihazdan geliyordu (iki cihazlı klinikte yanlış hasta
        // verisi okuma riski). Diğer iki yol (otomatik arama, uzaktan bağlan) zaten reconnect
        // ediyordu; bu yol atlanmıştı.
        liveReconnect();
        setConnectionStatus("ok");
        showToast(t("ayarlar.baglanti.basarili"), "success");
        deviceConnected(await getStoredDeviceId()); // başka cihazsa önceki cihazın hastası / listeleri kalmaz
      } else {
        setConnectionStatus("fail");
        showToast(t("ayarlar.baglanti.cihazYok"), "error");
      }
    } catch {
      setConnectionStatus("fail");
      showToast(t("ayarlar.baglanti.zamanAsimi"), "error");
    }
    setSearching(false);
  };

  /** Otomatik ağ tarama — SHP-7: YALNIZ TELEFONDA çizilir. (Web kolu kalktı: tarayıcı LAN cross-origin fetch'i engeller ve sunucu zaten
   *  sayfanın kökeni — "tarama" yalnız kendi kökenini yokluyordu.) */
  const handleAutoSearch = async () => {
    setSearching(true);
    setConnectionStatus("idle");
    // NATIVE: app'in GERÇEK keşif merdivenini kullan (discovery.ts: kayıtlı-adres → mDNS → remote →
    // TAM /24 subnet 1-254). Eski sabit-liste [100,1,101,2,102,110,50,200] backend'in DHCP IP'sini
    // (ör. .37) KAÇIRIYORDU → "bağlı olmasına rağmen bulunamadı". discoverBackend zaten config'i uygular +
    // PEMF kimliğini doğrular; bağlıyken kayıtlı adresi ilk sırada onaylar (yanlış-negatif biter).
    showToast(t("ayarlar.baglanti.taraniyor"), "info");
    try {
      const found = await discoverBackend();
      if (found) {
        const ipOnly = found.address.replace(/^https?:\/\//, "").replace(/:\d+$/, "");
        setDeviceAddress(ipOnly);
        setConnectionStatus("ok");
        showToast(t("ayarlar.baglanti.bulundu", { adres: ipOnly }), "success");
        liveReconnect(); // doğrulanmış/yeni adrese WS'i bağla
      } else {
        setConnectionStatus("fail");
        showToast(t("ayarlar.baglanti.agdaYok"), "info");
      }
    } catch {
      setConnectionStatus("fail");
      showToast(t("ayarlar.baglanti.taramaBasarisiz"), "info");
    }
    setSearching(false);
  };

  /**
   * Uzak cihaza eşleştirme kodu YA DA cihaz kimliği ile bağlan.
   * Girdi <= 8 karakter ise EŞLEŞTİRME KODU, değilse CİHAZ KİMLİĞİ kabul edilir.
   */
  const handleRemoteConnect = async () => {
    const input = remoteInput.trim();
    /* istanbul ignore if -- ULASILAMAZ: Bağlan düğmesi kutu boşken pasif, kutu boşluk tutmaz */
    if (!input) return;
    setConnecting(true);
    setRemoteFailure("");
    try {
      // ⚠️ Bağlantı kararı `services/pairing` içinde, TEK YERDE verilir (çözümleme sebebi →
      // health + kimlik doğrulama → token takası → kalıcı yazma). Buradaki iş yalnız arayüz.
      // Karşılama akışı (`DevicePairingGuide`) da AYNI servisi çağırır; iki kopya tutulsaydı
      // güvenlik değişmezlerinden biri sessizce eskiyebilirdi.
      const sonuc = await cihazaBaglan(input);
      if (sonuc.durum === "ok") {
        setDeviceAddress(sonuc.url);
        // Yeni serviceConfig ile WS'i HEMEN yeniden bağla → önceki cihazın telemetrisi
        // gösterilmeye devam etmesin (yanlış-cihaz görüntüsü).
        liveReconnect();
        setConnectionStatus("ok");
        showToast(eslesmeMesaji(sonuc), "success");
      } else {
        setConnectionStatus("fail");
        // Y42: "bağlantı önceki cihazda kaldı" yalnız uygulama gerçekten bir cihaza bağlıyken
        setRemoteFailure(eslesmeMesaji(sonuc, { oncekiCihazaBagli: gercekWsConnected ?? wsConnected, changingDevice: true }));
      }
    } finally {
      setConnecting(false);
    }
  };



  /** Bir değeri panoya kopyala (web) ya da kopyalanabilsin diye göster (native).
   *  RemoteConnectionPanel kalıbı: native'de pano kütüphanesi yok → platformAlert. */
  const copyValue = async (label: string, value: string) => {
    /* istanbul ignore if -- ULASILAMAZ: kopyala düğmesi yalnız değer varken çizilir */
    if (!value) return;
    if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        showToast(t("ayarlar.kopyala.kopyalandi", { etiket: label }), "success");
      } catch {
        platformAlert(label, value);
      }
    } else {
      platformAlert(label, t("ayarlar.kopyala.elle", { deger: value }));
    }
  };

  const handleSave = async () => {
    // INC-E-36 (R4a-12 MET-5): düğme "Adresi kaydet" — kutu BOŞKEN hiçbir adres kaydedilmez; eskiden /settings/ gönderilip genel
    // "Ayarlar başarıyla kaydedildi." deniyordu. İstek YOK, neden söylenir.
    const addr = deviceAddress.trim();
    if (!addr) {
      setSaveStatus(t("ayarlar.baglanti.adresBos"));
      return;
    }
    setLoading(true);
    setSaveStatus(t("ayarlar.kaydediliyor"));
    let switched = false; // başka cihaza geçildi → ekran yeniden kurulur, sonuç satırı kaybolur: sonuç bildirim olarak da çıkar
    let adresKalici = false; // INC-E-38 (1): adres kalıcı yazıldı mı (sonuç satırı buna bağlı)
    try {
      // #72: adres eskiden DOĞRULANMADAN kaydediliyor ve updateServiceConfig'in `false` dönüşü
      // yok sayılıyordu → boş/bozuk bir server_ip kalıcı hâle gelip sonraki açılışta keşfi
      // bozabiliyordu. Yalnız GEÇERLİ bir adres kalıcılaştırılır; geçersizse mevcut ayar korunur.
      // SHP-7: kaydet YALNIZ TELEFONDA ("Gelişmiş"); web dalı (taban yeniden yönlendirilmez) kalktı.
      // ⚠️ D3.18 (B-6.28): "Test Et" ile AYNI PEMF kimlik kapısı (`service === "PEMF-Vet"` + kimlik). Eskiden Kaydet bunu
      // atlıyordu → doğrulanmamış bir LAN host'u taban + kalıcı adres oluyor, `/settings/` POST'u ve sonraki her istek (cihaz
      // anahtarı, Supabase JWT, operatör jetonu) oraya gidiyordu. Reddedilen adres KAYDEDİLMEZ, ayarlar oraya GÖNDERİLMEZ.
      let dogrulandi = false;
      try {
        dogrulandi = await checkHealth(addr, null);
      } catch {
        /* istanbul ignore next -- SAVUNMA: checkHealth gövdesi try / catch, fırlatmaz */
        dogrulandi = false;
      }
      if (!dogrulandi) {
        setLoading(false);
        setSaveStatus(t("ayarlar.baglanti.cihazYok"));
        return;
      }
      const applied = updateServiceConfig(addr);
      if (!applied) {
        setLoading(false);
        setSaveStatus(t("ayarlar.baglanti.adresKaydedilmedi"));
        return;
      }
      // Canonical anahtar @pemf_server_address (discovery + ilk-yükleme bunu okur) + geri-uyum için ip.
      await AsyncStorage.setItem("@pemf_server_address", addr);
      await AsyncStorage.setItem("@pemf_server_ip", addr);
      adresKalici = true;
      liveReconnect(); // #5 ile aynı sebep: WS de yeni adrese geçsin
      switched = deviceConnected(await getStoredDeviceId());
    } catch(e) {}
    // DA-53 (INC-E-39): ekranda karşılığı olmayan bluetooth / mqtt alanları gönderilmez (cihazdaki değerleri eziyordu). Boş gövde hiçbir ayarı
    // değiştirmez; yanıt yalnız cihazın bu telefonu kabul edip etmediğini söyler (INC-E-38).
    const result = await apiPost<any>("/settings/", {}, { status: "error" });
    setLoading(false);
    // INC-E-38 (1) (R4a-13 VG-1 / MET-4): sonuç ADRES adımına bağlı. Adres kalıcı yazılamadıysa (depolama hatası) "Adres kaydedildi"
    // denmez; adres kaydedildi ama ardından giden /settings/ düştüyse (eşleşmemiş cihaz 401, sunucu hatası) bu AYRI ve eylemle söylenir —
    // eskiden adres kaydedilip bağlantı ona geçtiği hâlde yalnız "Kaydetme hatası." deniyordu.
    if (!adresKalici) {
      setSaveStatus(t("ayarlar.kayitHatasi"));
    } else if (result.status === "success") {
      // MET-5: düğme "Adresi kaydet" — sonuç da adresi söyler (genel "Ayarlar başarıyla kaydedildi." değil).
      setSaveStatus(t("ayarlar.baglanti.adresKaydedildi"));
      if (switched) showToast(t("ayarlar.baglanti.adresKaydedildi"), "success");
      // #124: bu zamanlayıcı takip edilmiyordu → ekran 3sn dolmadan kapatılırsa unmount sonrası
      // setState (React uyarısı + boşa iş). Ref'te tut, unmount'ta temizle.
      if (saveStatusTimerRef.current) clearTimeout(saveStatusTimerRef.current);
      saveStatusTimerRef.current = setTimeout(() => setSaveStatus(""), 3000);
    } else {
      setSaveStatus(t("ayarlar.baglanti.ayarlarGonderilemedi"));
      if (switched) showToast(t("ayarlar.baglanti.ayarlarGonderilemedi"), "error");
    }
  };

  // B5 (E:G5b-5): bölümlü Ayarlar. Profil → bölümler `config/access.ts` `ayarBolumleri` (TEK KAYNAK). `baslangicBolumu` derin bağlantı
  // (ör. zil → Bildirimler, D:G6b); seçili bölüm bu profilde yoksa (profil / dil bayrağı değişti) İLK bölüm — boş içerik çizilmez.
  const profilKipi: UserMode = userMode !== undefined ? userMode : isResearcher ? "researcher" : isExpert ? "veterinarian" : "pet_owner";
  // INC-E-35: ev sahibinde bağlantı ("Telefonlar") yalnız cihazın kendi ekranında — kod + Eşleşmiş cihazlar başka hiçbir yerde yok.
  // SHP-22 (D:G6a2): "Bildirimler" yalnız bildirim gösterebilen kurulumda (Android uygulaması) ve bu profil bir bildirim alıyorsa.
  const bildirimVar = expoBildirimModulu() !== null && bildirimSatirlari(profilKipi).length > 0;
  const access = useAccess();
  const bolumler = ayarBolumleri(profilKipi, { dil: dilSecimiGorunur(), bildirim: bildirimVar, cihazEkrani, moduller: access.on, ekip: access.view?.permissions.includes("team.manage") });
  // UX-057: "Hayvanlarım" içerik değil, Hayvanlarım (hastalar) ekranına GEÇİŞ — seçili bölüm olamaz.
  // Telefonda seçim yoksa liste (`null`); bilgisayarda yandaki bölümler (dil, hakkında) sekme değildir.
  const secilebilir = bolumler.filter((b): b is Exclude<AyarBolumu, "hayvanlarim"> => b !== "hayvanlarim" && (d.phone || !yandaMi(b)));
  const bolum = secilebilir.find((b) => b === bolumSecimi) ?? (d.phone ? null : secilebilir[0]);
  const bolumSec = (b: AyarBolumu) => {
    if (b === "hayvanlarim") { navigateTo("patients"); return; }
    setBolumSecimi(b);
  };
  // DA-52: uzun listenin altından açılan bölüm sayfanın başından görünür.
  const scrollTo = useScrollTo();
  const sectionRef = useRef<View>(null);
  // INC-A-22 (UX-109 Ayarlar kolu — A:G5b-1a K14): ev sahibinde "Çıkış yap" Ayarlar'ın SONUNDA. Kabuktaki çıkışla
  // AYNI korumalı yol (`useSignOut`); birden çok açık hesapta "Tüm hesaplardan çık" (CH1 · Y151).
  const evSahibi = profilKipi === "pet_owner";
  // Açık hesap listesi yoksa tek hesap sayılır ("Tümünden çık" yalnız birden çok hesapta).
  const hesapSayisi = hesaplar?.length ?? 1;
  const cikisEtiketi = hesapSayisi > 1 ? t("kabuk.cikis.tumHesaplar") : t("kabuk.cikis.etiket");
  const cikisYap = useSignOut();
  // INC-E-34 (2) (Y679, E-G5b-5 PUI-2 / X-2): B'nin Kabin kalibrasyonu kartı (Servis penceresinin TEK girişi) yalnız araştırma AI Pro'sunda
  // (petri / fantom hedefi — AiProPanel `arastirmaKipi && (petri || fantom)`). Veterinerde (yalnız kedi) kart yok → "Kabin servisi" satırı
  // çıkmaz yol tarif ediyordu; satır yalnız kartın VAR olduğu profilde. Koşul profil ↔ model TEK KAYNAĞINDAN (`aiProProfiles`) türetilir.
  const kabinServisiVar = modelleriAl(profilKipi).some((m) => m === "petri" || m === "fantom");
  useEffect(() => {
    if (d.phone && bolumSecimi) scrollTo(sectionRef.current as Olculebilir);
    // Yalnız yeni seçim kaydırır; telefonu çevirmek sayfayı oynatmaz.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bolumSecimi]);
  const BOLUM_ANAHTARI = {
    bildirimler: t("ayarlar.bolum.bildirimler"), dil: t("ayarlar.bolum.dil"), yedek: t("ayarlar.bolum.yedek"),
    hakkinda: t("ayarlar.bolum.hakkinda"), servis: t("ayarlar.bolum.servisKisa"), hayvanlarim: t("ayarlar.bolum.hayvanlarim"),
    moduller: t("ayarlar.bolum.moduller"), ekip: t("ayarlar.bolum.ekip"),
  } as const;
  const bolumEtiketi = (b: AyarBolumu): string =>
    b === "hesap" ? (isResearcher ? t("ayarlar.bolum.hesapKurum") : isExpert ? t("ayarlar.bolum.hesapKlinik") : t("ayarlar.bolum.hesabim"))
    // INC-E-34 (1) (PUI-1): "Telefonlar" yalnız cihazın KENDİ ekranında (web + backend bu makinede). Telefonda taban keşif bitene dek
    // loopback'tir (`config.ts`) — `backendBuMakinede()` tek başına ilk kurulumda telefona "Telefonlar" dedirtiyordu.
    : b === "baglanti" ? (cihazEkrani ? t("ayarlar.bolum.telefonlar") : t("ayarlar.bolum.baglanti"))
    : BOLUM_ANAHTARI[b];
  const simge = (b: AyarBolumu) => (b === "baglanti" && cihazEkrani ? <Smartphone /> : SIMGE[b]);
  useSubPage(d.phone && bolum ? bolumEtiketi(bolum) : null, () => setBolumSecimi(null));
  const cihazDurumu = useDeviceState();
  const cihazaBagli = gercekWsConnected ?? wsConnected;
  // Bildirim izni telefonun kendi ayarından da değişir → listeye dönünce ve uygulama öne gelince yeniden okunur.
  const [izin, setIzin] = useState<IzinDurumu | null>(null);
  const onPlanda = usePageVisible();
  const izinOkunur = d.phone && !bolum && bildirimVar && onPlanda;
  useEffect(() => {
    if (!izinOkunur) return undefined;
    let canli = true;
    void izinDurumu(expoBildirimModulu()).then((x) => { if (canli) setIzin(x); });
    return () => { canli = false; };
  }, [izinOkunur]);

  const pairedCount = usePairedCount(d.phone && !bolum && cihazEkrani && onPlanda && bolumler.includes("baglanti"));

  const kayitliAd = prof.full_name || [prof.first_name, prof.last_name].filter(Boolean).join(" ");
  const degerler: Partial<Record<AyarBolumu, string>> = {
    hesap: kayitliAd || session?.email || undefined,
    moduller: useModuleCount(),
    ekip: access.view?.clinic?.name,
    // «Telefonlar» satırı eşleşmiş cihazı sayar, kartın bağlantısını değil; sayı okunana dek boş kalır.
    baglanti: !cihazEkrani ? deviceStateText(t, cihazDurumu)
      : pairedCount === null ? undefined : pairedCount ? t("ayarlar.eslesmisCihazlar.satirSayi", { count: pairedCount }) : t("ayarlar.eslesmisCihazlar.satirYok"),
    bildirimler: izin === null ? undefined : izin === "verildi" ? t("ayarlar.deger.acik") : izin === "sorulmadi" ? t("bildirim.izin.dugme") : t("ayarlar.deger.kapali"),
    dil: i18n.language === "en" ? t("ayarlar.dil.secenekEn") : t("ayarlar.dil.secenekTr"),
    yedek: retention?.needsDecision ? t("ayarlar.saklama.kararBekliyor") : undefined,
    hakkinda: appVersion() ? t("ayarlar.hakkinda.surum", { surum: appVersion() }) : undefined,
  };

  /** Ad · değer satırı; değer kopyalanabilir ve kesilmez (uzun adres, kimlik). */
  const bilgi = (label: string, value?: string) => <ValueRow key={label} label={label} value={<Text selectable style={s.value}>{value || "—"}</Text>} />;
  const kutu = (alan: keyof typeof pForm, label: string, { wide, ...ek }: Partial<TextFieldProps> & { wide?: boolean } = {}) => (
    <View style={[s.field, wide && s.wideField]}>
      <TextField label={label} value={pForm[alan]} onChangeText={(v) => { setPForm({ ...pForm, [alan]: v }); setSaveFailure(""); }} {...ek} />
    </View>
  );

  const hesapBolumu = () => (
    <>
      {editP ? null : (
        <Panel title={t("ayarlar.profil.baslik")}>
          {/* HASTA GÜVENLİĞİ: profil sıfırlama MainRouter'ı söküp WelcomeScreen'e düşürür →
              ACİL DURDUR ve çevrimdışı uyarısı ekrandan kaybolur. Seans sürerken önce durdur. */}
          <SettingRow stack title={isExpert ? t("ayarlar.profil.modVeteriner") : isResearcher ? t("ayarlar.profil.modArastirma") : t("ayarlar.profil.modSahip")}
            text={t("ayarlar.profil.modEtiketi")}>
            {/* Y791: tek bölüm kuruluysa geçilecek profil yok → düğme kendine dönerdi; yerinde, seçim ekranında kalan [Gösterim kipi]. */}
            {soleProfile ? null : (
              <Button variant="secondary" icon={<Repeat />} label={t("ayarlar.profil.gecisYap")}
                onPress={async () => { if (await guardTeardown(t("ayarlar.profil.degistirmekEylem"))) setUserMode(null); }} />
            )}
          </SettingRow>
          {soleProfile ? <DemoButton /> : null}
        </Panel>
      )}

      {/* T3 · Y190 (sahip 2026-10-24): "Kabin kamerası" seçimi Ayarlar'dan KALKTI → petri / fantom analiz panelinde ve AI Pro'da. */}
      {/* Hesap/Klinik bilgileri — kayıt (login) formunda girildi; buradan düzenlenebilir (Supabase user_metadata).
          PROFİLE ÖZEL ALANLAR (2026-08-07): klinik bilgisi yalnız veterinerde, kurum bilgisi yalnız araştırmada; ev sahibinde ikisi de yok.
          Veri silinmez, yalnız o profille ilgisi olmadığı için gizlenir. */}
      {editP ? (
        <Panel
          title={t("ayarlar.hesap.baslik")}
          footer={(
            <View style={s.formActions}>
              <Button variant="secondary" size="lg" label={t("ayarlar.iptal")} onPress={() => setEditP(false)} disabled={savingP} />
              <Button size="lg" grow={d.phone} icon={<Check />} label={savingP ? t("ayarlar.kaydediliyor") : t("ayarlar.kaydet")} onPress={() => void saveProfile()} disabled={savingP} />
            </View>
          )}
        >
          <View style={s.form}>
            {kutu("first_name", t("ayarlar.hesap.ad"), { placeholder: t("ayarlar.hesap.adOrnek") })}
            {kutu("last_name", t("ayarlar.hesap.soyad"), { placeholder: t("ayarlar.hesap.soyadOrnek") })}
            {/* Yalnız hekimde: araştırmacının «Akademik Ünvan»ı var, hayvan sahibinin ünvanı yok (göz R1-23, R2-27). */}
            {isExpert ? kutu("title", t("ayarlar.hesap.unvan"), { placeholder: t("ayarlar.hesap.unvanOrnek") }) : null}
            {kutu("phone", t("ayarlar.hesap.telefon"), { placeholder: t("ayarlar.hesap.cepTelefonu"), keyboardType: "phone-pad" })}
            {isExpert ? kutu("clinic_name", t("ayarlar.hesap.klinik"), { placeholder: t("ayarlar.hesap.klinikAdi") }) : null}
            {isResearcher ? (
              <>
                {kutu("institution", t("ayarlar.hesap.kurum"), { placeholder: t("ayarlar.hesap.kurumOrnek") })}
                {kutu("department", t("ayarlar.hesap.bolum"), { placeholder: t("ayarlar.hesap.bolumOrnek") })}
                {kutu("academic_title", t("ayarlar.hesap.akademikUnvan"), { placeholder: t("ayarlar.hesap.akademikUnvanOrnek"), wide: true })}
              </>
            ) : (
              // BG37: ev sahibinde de sorulur — ağrı sonucunda «Veteriner Kliniğini Ara» bu numarayı arar.
              kutu("clinic_phone", klinikTelefonuAdi, {
                placeholder: t("ayarlar.hesap.klinikAcilTelefonOrnek"), hint: isExpert ? undefined : t("ayarlar.hesap.veterinerTelefonuOrnek"), keyboardType: "phone-pad", wide: !isExpert,
              })
            )}
            {kutu("city", t("ayarlar.hesap.sehirIl"), { placeholder: t("ayarlar.hesap.sehirOrnek") })}
            {kutu("district", t("ayarlar.hesap.ilce"), { placeholder: t("ayarlar.hesap.ilceOrnek") })}
            {kutu("address", t("ayarlar.hesap.adres"), { placeholder: t("ayarlar.hesap.acikAdres"), wide: true })}
          </View>
          {session?.email ? <InfoLine text={t("ayarlar.hesap.epostaDegismez", { eposta: session.email })} /> : null}
          {saveFailure ? <Notice tone="danger" text={saveFailure} live="assertive" testID="hesap-kaydet-hata" /> : null}
        </Panel>
      ) : (
        <Panel
          title={t("ayarlar.hesap.baslik")}
          action={(
            <Button variant="secondary" icon={<Pencil />} label={t("ayarlar.hesap.duzenle")} accessibilityLabel={t("ayarlar.hesap.duzenleEtiketi")} onPress={startEditProfile} />
          )}
        >
          <List>
            {bilgi(t("ayarlar.hesap.adSoyad"), kayitliAd)}
            {isExpert && prof.title ? bilgi(t("ayarlar.hesap.unvan"), prof.title) : null}
            {bilgi(t("ayarlar.hesap.eposta"), session?.email)}
            {/* P3-17: sekmenin adı «Hesap ve klinik / kurum»: boşken de satırı durur, «—» doldurulacağını söyler. */}
            {isExpert ? bilgi(t("ayarlar.hesap.klinik"), prof.clinic_name) : null}
            {isResearcher ? bilgi(t("ayarlar.hesap.kurum"), prof.institution) : null}
            {isResearcher && prof.department ? bilgi(t("ayarlar.hesap.bolum"), prof.department) : null}
            {isResearcher && prof.academic_title ? bilgi(t("ayarlar.hesap.akademikUnvan"), prof.academic_title) : null}
            {prof.city || prof.district ? bilgi(t("ayarlar.hesap.sehirIlce"), [prof.city, prof.district].filter(Boolean).join(" / ")) : null}
            {prof.address ? bilgi(t("ayarlar.hesap.adres"), prof.address) : null}
            {prof.phone ? bilgi(t("ayarlar.hesap.telefon"), prof.phone) : null}
            {!isResearcher && prof.clinic_phone ? bilgi(klinikTelefonuAdi, prof.clinic_phone) : null}
          </List>
          <InfoLine text={t("ayarlar.hesap.epostaAciklama")} />
        </Panel>
      )}

      {!editP && session?.email ? (
        <Panel title={t("hesap.sifre.bolum")} flush>
          <List>
            <ListRow title={t("hesap.sifre.baslik")} subtitle={t("hesap.sifre.satirAciklama")} icon={<KeyRound />} chevron onPress={() => setPasswordOpen(true)}
              accessibilityLabel={t("hesap.sifre.baslik")} testID="ayar-sifre-degistir" />
            <ListRow title={t("hesap.sil.baslik")} subtitle={t("hesap.sil.satirAciklama")} icon={<UserX />} chevron onPress={() => setDeleteOpen(true)}
              accessibilityLabel={t("hesap.sil.baslik")} testID="ayar-hesap-sil" />
          </List>
          {passwordOpen ? <ChangePasswordDialog email={session.email} onClose={() => setPasswordOpen(false)} /> : null}
          {deleteOpen ? (
            <DeleteAccountDialog email={session.email} keptRecords={evSahibi ? t("hesap.sil.kalanKayitSahip", { ekran: t("kabuk.menu.hayvanlarim"), gecmis: t("kabuk.menu.gecmis") })
              : isResearcher ? t("hesap.sil.kalanKayitArastirma", { ekran: t("kabuk.menu.ornekler"), gecmis: t("kabuk.menu.gecmis") })
                : t("hesap.sil.kalanKayit", { ekran: t("kabuk.menu.hastalar"), gecmis: t("kabuk.menu.gecmis") })}
              onClose={() => setDeleteOpen(false)} />
          ) : null}
        </Panel>
      ) : null}

      {/* DA-57 (S-e4): ev sahibinde "Cihaz bağlantısı" bölümü yok (UX-057) → bağlıyken başka cihaza geçiş yolu tek satır; iş kabuktaki eşleştirme
          rehberinde (şerit yalnız kopukken / eşleşmemişken görünür). Cihazın KENDİ ekranı kendine bağlıdır → satır yok. */}
      {evSahibi && !cihazEkrani ? (
        <Panel flush>
          <ListRow title={t("ayarlar.eslestirmeRehberi.baskaCihaz")} icon={<Link2 />} chevron onPress={openChangeDeviceGuide} testID="baska-cihaza-baglan"
            accessibilityLabel={t("ayarlar.eslestirmeRehberi.baskaCihaz")} />
        </Panel>
      ) : null}
    </>
  );

  // UX-030: cihaz kimliği ("1e3473d5…") günlük ekranda değil — "Ayrıntı" altında, kopyalanabilir. Ev sahibinde hiç yok (UX-057).
  const ayrintiDugmesi = deviceId && !evSahibi ? (
    <Button variant="link" icon={ayrintiAcik ? <ChevronDown /> : <ChevronRight />} label={t("ayarlar.eslestirme.ayrinti")} expanded={ayrintiAcik}
      onPress={() => setAyrintiAcik((a) => !a)} testID="eslestirme-ayrinti" />
  ) : null;
  const kimlikSatiri = ayrintiDugmesi && ayrintiAcik ? (
    <View style={s.copyRow} testID="eslestirme-cihaz-kimligi">
      <Text selectable style={s.deviceId}>{t("ayarlar.eslestirme.cihazKimligiEtiketi")}{deviceId}</Text>
      <IconButton label={t("ayarlar.kopyala.etiket", { etiket: t("ayarlar.eslestirme.cihazKimligi") })} onPress={() => void copyValue(t("ayarlar.eslestirme.cihazKimligi"), deviceId)}>
        <Copy color={colors.textSecondary} size={d.control.icon} />
      </IconButton>
    </View>
  ) : null;

  /** Cihazın KENDİ ekranı (SHP-7): telefon koda ya da karekoda buradan bakar; "Uzak cihaza bağlan" yok (kendine bağlanır). */
  const eslestirmePaneli = () => (
    <Panel
      title={t("ayarlar.eslestirme.baslik")}
      footer={(
        <View style={s.pairFooter}>
          {ayrintiDugmesi}
          <PairingCodeRenewButton onRenewed={setPairingCode} />
        </View>
      )}
    >
      {pairingCode ? (
        <View style={s.pairing}>
          <PairingQrCode code={pairingCode} />
          <View style={s.pairWords}>
            <Text style={s.lead}>{t("ayarlar.eslestirme.karekodYonerge")}</Text>
            <View>
              <Text style={s.quiet}>{t("ayarlar.eslestirme.kod")}</Text>
              <View style={s.copyRow}>
                <Text selectable style={s.code} testID="eslestirme-kodu">{pairingCode}</Text>
                <IconButton label={t("ayarlar.kopyala.etiket", { etiket: t("ayarlar.eslestirme.kod") })} onPress={() => void copyValue(t("ayarlar.eslestirme.kod"), pairingCode)}>
                  <Copy color={colors.textSecondary} size={d.control.icon} />
                </IconButton>
              </View>
              {/* Denetim #02: bulut kaydı bozuksa kod uzaktan ÇALIŞMAZ — kodun yanında yazar. INC-E-37 (4): ev sahibinde rozet (neden +
                  eylem) gizli → açıklamasız "uzaktan geçersiz" yerine gerçeği söyleyen not: kod aynı Wi-Fi'de geçerli (LE1). */}
              {eslestirmeKoduUzaktanGecerliMi(cloudRegistry) ? null : (
                <Text style={evSahibi ? s.quiet : s.warn}>{(evSahibi ? t("ayarlar.eslestirme.yalnizAyniAg") : t("ayarlar.eslestirme.uzaktanGecersiz")).trim()}</Text>
              )}
            </View>
            {/* INC-E-36 (MET-2): kod "yedek" sanılmasın — aynı ağda da ilk bağlantıda gerekir. */}
            <Text style={s.quiet}>{t("ayarlar.eslestirmeRehberi.ayniWifiKodGerekmez")}</Text>
            <Text style={s.quiet} testID="eslestirme-kodu-tek-kullanimlik">{t("ayarlar.eslestirme.tekKullanimlik")}</Text>
          </View>
        </View>
      ) : (
        <Text style={s.quiet}>{t("ayarlar.eslestirme.kimlikYalnizBagliyken")}</Text>
      )}
      {kimlikSatiri}
    </Panel>
  );

  /** Telefon ve uzaktan bağlanan tarayıcı (tasarım s. 147): bağlantının hâli, başka cihaza geçiş, telefonda ağ taraması ve elle adres. */
  const baglantiPaneli = () => {
    const bagli = connectionStatus === "ok" || (connectionStatus === "idle" && cihazaBagli);
    return (
      <>
        <Notice
          tone={connectionStatus === "fail" ? "warn" : bagli ? "good" : "info"}
          title={connectionStatus === "fail" ? t("ayarlar.baglanti.durumBaglanamadi") : bagli ? t("ayarlar.baglanti.durumBagli") : t("ayarlar.uzakErisim.baslik")}
          text={t("ayarlar.uzakErisim.aciklama")}
          testID="baglanti-durumu"
        >
          {connectionStatus === "idle" ? null : <Text style={s.quiet}>{deviceAddress}</Text>}
        </Notice>
        <Panel>
          {telefon ? (
            <Button variant="secondary" size="lg" block icon={<ScanLine />} label={t("ayarlar.eslestirmeRehberi.karekodOkut")}
              onPress={cihazaBagli ? openChangeDeviceGuide : eslesmeRehberiniAc} testID="baglanti-karekod" />
          ) : null}
          <View style={s.connect}>
            <View style={s.connectField}>
              <TextField label={t("ayarlar.eslestirme.uzakBaglanBaslik")} accessibilityLabel={t("ayarlar.eslestirme.uzakBaglanEtiketi")} value={remoteInput}
                onChangeText={(v) => { setRemoteInput(v.replace(/\s+/g, "").toUpperCase()); setRemoteFailure(""); }} placeholder={t("ayarlar.eslestirmeRehberi.kodOrnek")}
                invalid={!!remoteFailure}
                autoCapitalize="characters" autoCorrect={false} />
            </View>
            <Button size="lg" icon={<Link2 />} label={connecting ? t("ayarlar.eslestirme.baglaniyor") : t("ayarlar.eslestirme.baglan")}
              onPress={() => void handleRemoteConnect()} disabled={connecting || !remoteInput} />
          </View>
          {remoteFailure ? <Notice tone="danger" text={remoteFailure} live="assertive" testID="uzak-baglan-hata" /> : null}
          {/* SHP-7: tarama YALNIZ TELEFONDA (web kolu yalnız kendi kökenini yokluyordu — tarama değil). */}
          {telefon ? (
            <Button variant="secondary" size="lg" block icon={<RefreshCw />} label={searching ? t("ayarlar.baglanti.araniyor") : t("ayarlar.baglanti.yenidenTara")}
              onPress={() => void handleAutoSearch()} disabled={searching} />
          ) : null}
          {ayrintiDugmesi}
          {kimlikSatiri}
          {/* Elle adres YALNIZ telefonda ve veterinerde: otomatik + eşleştirme çoğu durumu kapsar; servis aracı bilinçli olarak
              araştırmaya açılmadı (2026-08-06). SHP-7: KAPALI "Gelişmiş" altında (web kolu yazılan adresi kullanmıyordu). */}
          {telefon && isExpert ? (
            <Button variant="link" icon={gelismisAcik ? <ChevronDown /> : <ChevronRight />} label={t("ayarlar.baglanti.gelismis")} expanded={gelismisAcik}
              onPress={() => setGelismisAcik((a) => !a)} testID="baglanti-gelismis" />
          ) : null}
          {gelismisAcik ? (
            <>
              <TextField label={t("ayarlar.baglanti.manuelBaslik")} accessibilityLabel={t("ayarlar.baglanti.manuelEtiketi")} value={deviceAddress}
                onChangeText={setDeviceAddress} placeholder={t("ayarlar.baglanti.manuelIpucu")} hint={t("ayarlar.baglanti.manuelAciklama")} autoCapitalize="none" keyboardType="default" />
              <View style={s.pairFooter}>
                <Button variant="secondary" size="lg" icon={<Wifi />} label={t("ayarlar.baglanti.testEt")} onPress={() => void handleTestConnection()} disabled={searching} />
                {/* UX-030: "Ayarları Kaydet" neyi kaydettiğini söylemiyordu — kaydedilen yalnız bu adres. */}
                <Button size="lg" icon={<Check />} label={loading ? t("ayarlar.kaydediliyor") : t("ayarlar.baglanti.adresiKaydet")} onPress={() => void handleSave()} disabled={loading} />
              </View>
              {saveStatus ? <Text style={s.lead} accessibilityLiveRegion="polite">{saveStatus}</Text> : null}
            </>
          ) : null}
        </Panel>
      </>
    );
  };

  /** Uzman + profilsiz profillerde HER YERDE; ev sahibinde (UX-057) YALNIZ cihazın kendi ekranında ve içinde YALNIZ kod + Eşleşmiş cihazlar
   *  (INC-E-35, Y549 (1)). Denetim #02: bulut kaydı bozuksa KODDAN ÖNCE söylenir — kod uzaktan işe yaramıyordu ve hiçbir ekran söylemiyordu. */
  const baglantiBolumu = () => (
    <>
      {bulutRozeti && !evSahibi ? (
        <Notice tone={bulutRozeti.seviye === "hata" ? "danger" : bulutRozeti.seviye === "bilgi" ? "info" : "warn"} icon={<CloudOff />} text={bulutRozeti.metin}
          testID={`bulut-kayit-${bulutRozeti.seviye}`} />
      ) : null}
      {cihazEkrani ? eslestirmePaneli() : baglantiPaneli()}
      {/* LE1 (istem 68 · Y329): eşleştirmeyi İPTAL yolu — yalnız cihazın kendi ekranında (backend de loopback ister). INC-E-37 (3):
          `cihazEkrani` (bölüm adıyla AYNI koşul) — telefonda taban ilk kurulumda loopback, `backendBuMakinede()` tek başına yanılır. */}
      {cihazEkrani ? <PairedDevicesCard onKodYenilendi={setPairingCode} profilKipi={profilKipi} /> : null}
    </>
  );

  const yedekDugmesi = (
    <Button size="lg" icon={<Archive />} label={tasimaMesgul === "export" ? t("ayarlar.veriTasima.hazirlaniyor") : t("ayarlar.veriTasima.yedekOlustur")}
      accessibilityLabel={isResearcher ? t("ayarlar.veriTasima.disaAktarEtiketiArastirma") : t("ayarlar.veriTasima.disaAktarEtiketi")}
      onPress={() => void disaAktar()} disabled={!!tasimaMesgul} testID="veri-tasima-disa" />
  );

  /** Saklama kararı: uyarı + onayı veren düğme (yanlışlıkla verilmesin diye ayrıca sorulur). */
  const karar = (title: string | undefined, text: string, label: string, accessibilityLabel: string, onPress: () => void, locked: LockedItem | null = null) => (
    <Notice tone="warn" title={title} text={text} action={
      <Button variant="secondary" label={label} accessibilityLabel={accessibilityLabel} loading={retMesgul} disabled={retMesgul} onPress={onPress} locked={locked} />
    } />
  );

  const yedekBolumu = () => (
    <>
      {/* ── CİHAZ TAŞIMA (2026-08-08) ────────────────────────────────────────────────────
          Kayıtlar bilerek MAKİNEDE tutuluyor (bulut senkronu YOK: kişisel veri yurt dışına çıkmasın, kayıt kliniğin olsun). Cihaz
          değişiminin çözümü bulut değil, kliniğin KENDİ kontrolündeki şifreli dosya. Uzman profillerde (veteriner / araştırma — SG.G3).
          Yedek almak doğrudan parolayı sorar; geri yükleme neyi SİLECEĞİNİ yazan pencereden geçer (SHP-8 c, tasarım s. 67–69).
          INC-E-33: parola penceresi ve SİLER onayı açıkken bu pencere GİZLİ (`tasimaGizli`); işlem bitince kapanır. */}
      {uzmanProfil && Platform.OS === "web" ? (
        <Panel title={t("ayarlar.veriTasima.panelBaslik")}>
          <SettingRow stack title={t("ayarlar.veriTasima.tekSatir")}
            text={isResearcher ? t("ayarlar.veriTasima.ozetArastirma") : t("ayarlar.veriTasima.ozet")}>
            {d.phone ? yedekDugmesi : null}
            <Button variant="secondary" size="lg" icon={<ArchiveRestore />} label={t("ayarlar.veriTasima.geriYukleDugme")} disabled={!!tasimaMesgul}
              onPress={() => { setTasimaHata(""); setTasimaAcik(true); }} testID="veri-tasima-ac" />
            {/* Asıl düğme: bilgisayarda sağda, telefonda üstte (tasarım s. 67, 149). */}
            {d.phone ? null : yedekDugmesi}
          </SettingRow>
        </Panel>
      ) : null}
      <ScrollableModalCard
        visible={tasimaCizilir && !tasimaGizli}
        animate={false}
        onRequestClose={tasimaKapat}
        title={t("ayarlar.veriTasima.baslik")}
        icon={<Archive />}
        maxWidth={620}
        testID="veri-tasima"
        footer={(
          <ModalActions>
            <Button variant="ghost" size="lg" label={t("ortak.kapat")} onPress={tasimaKapat} testID="veri-tasima-kapat" />
            <Button variant="secondary" size="lg" icon={<ArchiveRestore />} label={tasimaMesgul === "import" ? t("ayarlar.veriTasima.yukleniyor") : t("ayarlar.veriTasima.geriYukleDugme")}
              accessibilityLabel={t("ayarlar.veriTasima.geriYukleEtiketi")} disabled={!!tasimaMesgul} onPress={() => void iceAktar()} testID="veri-tasima-ice" />
            {yedekDugmesi}
          </ModalActions>
        )}
      >
        <Text style={s.lead}>
          {isResearcher ? t("ayarlar.veriTasima.aciklamaArastirma") : t("ayarlar.veriTasima.aciklama")}
          {t("ayarlar.veriTasima.parolaUyarisi")}
        </Text>
        <Notice tone="warn" text={isResearcher ? t("ayarlar.veriTasima.geriYukleUyariArastirma") : t("ayarlar.veriTasima.geriYukleUyari")} />
        {tasimaHata ? <Notice tone="danger" text={tasimaHata} testID="veri-tasima-hata" /> : null}
      </ScrollableModalCard>

      {/* VERİ SAKLAMA — geri dönüşsüz maskeleme operatör kararıdır (2026-08-09 denetimi).
          Tıbbi-hukuki saklama süresi ülkeye/kliniğe göre değişir: KVKK silmeyi ister, açılmış
          bir dava dosyası saklamayı. Yazılım bu kararı sessizce almaz. */}
      {/* DS-10: saklama süresi sabit 5 yıl, seçilecek bir şey yok → kart yalnız karar beklenirken (ya da onaylı anonimleştirme
          geri alınabilsin diye) çizilir. */}
      {uzmanProfil && retention && (retention.needsDecision || retention.anonymization?.acknowledged) ? (
        <Panel title={t("ayarlar.saklama.baslik")} testID="veri-saklama">
          {isResearcher ? <Text style={s.lead}>{t("ayarlar.saklama.kapsam")}</Text> : null}
          {/* F2-3.5 (A-06 · Legal §6): maskeleme klinik ONAYI olmadan başlamaz — yalnız maskelenecek (ya da sayılamayan) kayıt varken sorulur. */}
          {retention.pending !== 0 ? <Text style={s.lead}>{retentionText.awaiting}</Text> : null}
          {/* F2-1.2 · A-73: saat ileri sıçradıysa ya da geride kaldıysa geri dönüşsüz adımlar operatör saati onaylayana dek bekler. */}
          {retention.clockSuspect
            ? karar(undefined, t("ayarlar.saklama.saatSupheli", { saat: retention.clockSuspect }), t("ayarlar.saklama.saatOnay"), t("ayarlar.saklama.saatOnayEtiketi"),
              () => void retentionKaydet({ clock_confirm: true }))
            : null}
          {/* D2.55 · A-09: süre ya da maskeleme kapsamı değişince önceki onay geçersiz — neden yeniden sorulduğu söylenir. */}
          {retention.pending === null ? <Notice tone="warn" text={t("ayarlar.saklama.bekleyenOkunamadi")} /> : retention.pending > 0
            ? karar(!retention.approvalStale ? undefined : retention.approvedDays ? t("ayarlar.saklama.oncekiOnaySure", { gun: retention.approvedDays }) : t("ayarlar.saklama.oncekiOnayEski"),
              maskeUyarisi, t("ayarlar.saklama.maskeOnay"), t("ayarlar.saklama.maskeOnayEtiketi"), () => void maskelemeyiOnayla(), silmeKilidi)
            : null}
          {/* D2.54 · A-06: anonimleştirme operatör ONAYINA bağlı — sessiz ve geri dönüşsüz işlem yok. Bekleyen sayı gösterilir. */}
          {retention.anonymization && !retention.anonymization.acknowledged ? (
            retention.anonymization.pending === null ? <Notice tone="warn" text={t("ayarlar.saklama.anonimOkunamadi")} /> : retention.anonymization.pending > 0
              ? karar(undefined, anonimUyarisi, t("ayarlar.saklama.anonimOnay"), t("ayarlar.saklama.anonimOnayEtiketi"), () => void anonimlestirmeyiOnayla(), silmeKilidi)
              : null
          ) : retention.anonymization?.acknowledged ? (
            // S-F2-1.1 (2-F incelemesi · Y123 · A-06): onay süresiz değil — operatör son turu görür ve onayı GERİ ALABİLİR.
            <SettingRow stack text={(isResearcher
              ? t("ayarlar.saklamaArastirma.anonimOnayli", { gun: retention.anonymization.days })
              : t("ayarlar.saklama.anonimOnayli", { gun: retention.anonymization.days }))
              + (retention.anonymization.lastRun
                ? retentionText.lastRun(sonTurZamani(retention.anonymization.lastRun.at, t("ayarlar.sistemDurumu.bilinmiyor")), retention.anonymization.lastRun.count ?? 0)
                : t("ayarlar.saklama.henuzTurYok"))}>
              <Button variant="secondary" label={t("ayarlar.saklama.anonimDurdur")} accessibilityLabel={t("ayarlar.saklama.anonimGeriAlEtiketi")}
                loading={retMesgul} disabled={retMesgul} onPress={() => void retentionKaydet({ anonymize_revoke: true })} />
            </SettingRow>
          ) : null}
        </Panel>
      ) : uzmanProfil && retention ? (
        // Karar yokken de sayfa adının ikinci yarısını karşılar (PC 20). Ad değişmez: sitenin KVKK metni bu yolu söylüyor (Y700).
        // Maskeleme onayı süresizdir: verildiyse kayıtlar sorulmadan maskelenir, «onayınız istenir» denmez (GE-6).
        <InfoLine testID="veri-saklama-durum" text={retention.acknowledged && !retention.approvalStale
          ? t("ayarlar.saklama.durumOnayli", { gun: retention.days }) : t("ayarlar.saklama.durum", { gun: retention.days })} />
      ) : null}
    </>
  );

  const servisBolumu = () => (
    <>
      {/* SHP-8 (a) KALAN: "Tüm bobin sinyallerini sıfırla" sahip kararıyla günlük ekrandan kalktı (ACİL DURDUR'un zayıf eşi) ama bir
          durdurma yolunu sessizce silmemek güvenli yön → yalnız SERVİS bölümünde KALIR (K-e). Onay AYNEN; söküm kapısı sorulmaz (bu
          eylemin kendisi durdurmadır). */}
      <Panel title={t("ayarlar.bakim.baslik")}>
        <SettingRow stack title={t("ayarlar.bakim.pwmBaslik")} text={t("ayarlar.bakim.pwmGovde")}>
          <Button
            variant="secondary" icon={<RotateCcw />} label={t("ayarlar.bakim.pwmSifirla")} accessibilityLabel={t("ayarlar.bakim.pwmBaslik")} testID="servis-pwm-sifirla"
            onPress={async () => {
              if (!(await platformConfirm(
                t("ayarlar.bakim.pwmBaslik"),
                t("ayarlar.bakim.pwmGovde"),
                t("ayarlar.bakim.pwmSifirla")
              ))) return;
              const res = await apiPost<any>("/hardware/reset_pwm", {}, {status: "error"});
              if (res.status === "success") showToast(t("ayarlar.bakim.pwmSifirlandi"), "success");
              else showToast(t("ayarlar.bakim.pwmBasarisiz"), "error");
            }}
          />
        </SettingRow>
      </Panel>

      {/* SHP-8 (a) (sahip Y549, 21-12): "Donanım Self-Test" yalnız ESP bobinlerine gider (`trigger_hardware_selftest` →
          `_esp_control_broadcast`; ESP sahada kapalı, STM dinlemez) → YALNIZ ESP etkinken (`snapshot.espEtkin` — geç gelen veri: her çizimde
          canlı veriden türetilir). Uçlar + ESP kodu SİLİNMEZ (Ö.4-Y7). */}
      {espEtkin ? (
        <Panel title={t("ayarlar.bakim.selfTestBaslik")}>
          <SettingRow stack text={t("ayarlar.bakim.selfTestGovde")}>
            <Button
              variant="secondary" icon={<Activity />} label={t("ayarlar.bakim.selfTestDugme")}
              onPress={async () => {
                // HASTA GÜVENLİĞİ: self-test bobinleri sürebilir. Tedavi sürerken çalıştırmak
                // devam eden protokolü bozar → tek dokunuşla değil, onaylı ve seans-kontrollü.
                if (!(await guardTeardown(t("ayarlar.bakim.selfTestEylem")))) return;
                if (!(await platformConfirm(
                  t("ayarlar.bakim.selfTestBaslik"),
                  t("ayarlar.bakim.selfTestGovde"),
                  t("ayarlar.bakim.selfTestBaslat")
                ))) return;
                const res = await apiPost<any>("/hardware/selftest", {}, {status: "error"});
                if (res.status === "success") showToast(t("ayarlar.bakim.selfTestGonderildi"), "success");
                else showToast(t("ayarlar.bakim.selfTestGonderilemedi"), "error");
              }}
            />
          </SettingRow>
        </Panel>
      ) : null}

      {/* INC-E-29 (Y660, B-G5b-3b XS-1): kabin servisi (alan kalibrasyonu paketi, kalibrasyonsuz devam, elle kalibrasyon) B'nin AI Pro ›
          Kabin kalibrasyonu kartındaki "Servis" penceresinde KALIR (Y190: kamera seçimi o kartta; rota yok) — Ayarlar yalnız YÖNLENDİRİR,
          içerik kopyalanmaz. Düğme Kontrol'ü AI Pro sekmesinde açar (Kontrol belleği `sekme`). INC-E-34 (2): yalnız kartın var olduğu profilde. */}
      {kabinServisiVar ? (
        <Panel title={t("ayarlar.servis.kabinBaslik")}>
          <SettingRow stack text={t("ayarlar.servis.kabinYol")}>
            <Button variant="secondary" icon={<ScanSearch />} label={t("ayarlar.servis.kabinGit")} onPress={kabinServisineGit} testID="servis-kabin-git" />
          </SettingRow>
        </Panel>
      ) : null}

      {/* GA (istem 53) B3 · Y299: geliştirici modülleri anahtarı — varsayılan KAPALI (satılan üründe görünmez). */}
      <DevModulesCard />

      {/* DI3 (istem 98 · Y436): dijital ikize canlı kamera — varsayılan KAPALI; yalnız ikiz paketi kuruluyken görünür. */}
      <TwinCameraCard />
    </>
  );

  const ICERIK: Record<Exclude<AyarBolumu, "hayvanlarim">, () => ReactNode> = {
    hesap: hesapBolumu,
    moduller: () => <MyModulesPanel />,
    ekip: () => <MyTeamPanel />,
    baglanti: baglantiBolumu,
    bildirimler: () => (
      <>
        <NoticePermitCard />
        <NoticesCard mod={profilKipi} />
      </>
    ),
    dil: () => <LangCard />,
    yedek: yedekBolumu,
    hakkinda: () => <AboutPanel device={d.phone && !evSahibi} />,
    servis: servisBolumu,
  };
  const bolumKutusu = (b: Exclude<AyarBolumu, "hayvanlarim">) => (
    <View key={b} ref={b === bolum ? sectionRef : undefined} collapsable={false} style={s.section} testID={`ayar-bolumu-${b}`}>{ICERIK[b]()}</View>
  );

  // INC-A-22: ev sahibinde çıkış Ayarlar'ın SONUNDA (telefonda listenin altı). INC-E-34 (3) (G5b5-D3): düğmenin kendisi de gerçeği söyler —
  // birden çok açık hesapta "Tüm hesaplardan çık" (AccountMenu ile aynı).
  const cikisDugmesi = evSahibi && !(d.phone && bolum) ? (
    <Button key="cikis" variant="secondary" size="lg" block icon={<LogOut />} label={cikisEtiketi} onPress={() => void cikisYap()} testID="ayarlar-cikis" />
  ) : null;

  return (
    <>
      <Page side={d.phone ? undefined : [...bolumler.filter(yandaMi).map(bolumKutusu), cikisDugmesi]}>
        {d.phone ? null : (
          <Tabs items={bolumler.filter((b) => !yandaMi(b) && b !== "hayvanlarim").map((b) => ({
            // Dört sekme tek satıra sığmayınca kısa ad: «Servis» sayfa boyuna göre bir üstte bir altta duruyordu.
            key: b, label: bolumEtiketi(b), shortLabel: b === "yedek" ? t("ayarlar.veriTasima.panelBaslik") : undefined, icon: simge(b), testID: `ayar-bolum-${b}`,
          }))}
            value={bolum as AyarBolumu} onChange={bolumSec} testID="ayar-bolum-listesi" />
        )}
        {/* P3-16: başka sayfaya geçiş sekme gibi durmaz; telefonda listenin oklu satırıdır. */}
        {!d.phone && bolumler.includes("hayvanlarim") ? (
          <Button variant="link" icon={<PawPrint />} label={t("ayarlar.bolum.hayvanlarimGit")} onPress={() => bolumSec("hayvanlarim")} testID="ayar-bolum-hayvanlarim" />
        ) : null}
        {bolum ? bolumKutusu(bolum) : (
          <SettingsSections onSec={bolumSec} entries={bolumler.map((b) => ({ key: b, label: b === "servis" ? t("ayarlar.bolum.servis") : bolumEtiketi(b), value: degerler[b], icon: simge(b) }))} />
        )}
        {d.phone ? cikisDugmesi : null}
      </Page>

      {/* Yedek parolası — `window.prompt` yerine (2026-08-09 denetimi): iki kez sorar, asgari
          uzunluğu gösterir, parolayı düz metin sızdırmaz ve native'de de çalışır. */}
      <BackupPassphraseDialog
        visible={parolaKipi !== null}
        kip={parolaKipi ?? "gir"}
        onCancel={() => parolaKapat(null)}
        onSubmit={(p) => parolaKapat(p)}
      />
    </>
  );
}

const SIMGE: Record<AyarBolumu, ReactNode> = {
  hesap: <UserCog />, moduller: <LayoutGrid />, ekip: <UsersRound />, baglanti: <Link2 />, hayvanlarim: <PawPrint />, bildirimler: <Bell />, dil: <Languages />, yedek: <Archive />, hakkinda: <Info />, servis: <Wrench />,
};
/** Bilgisayarda dil ve hakkında ayrı bölüm değildir, hep sağ sütunda durur (tasarım s. 63–64). */
const yandaMi = (b: AyarBolumu): b is "dil" | "hakkinda" => b === "dil" || b === "hakkinda";

const createStyles = (d: Design) =>
  StyleSheet.create({
    section: { gap: d.layout.gap },
    lead: { color: colors.text, fontSize: d.type.body },
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
    warn: { color: colors.warn, fontSize: d.type.small },
    value: { flexShrink: 1, marginLeft: "auto", textAlign: "right", color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    // Kutular ikişer dizilir, başlığı uzayanın yanında da aynı hizada; 240 px'ten dar kalacaksa tek sıra.
    form: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: d.space.lg },
    field: { flexGrow: 1, flexBasis: "45%", minWidth: 240 },
    wideField: { flexBasis: "100%" },
    formActions: { flexGrow: 1, flexDirection: "row", justifyContent: "flex-end", gap: d.space.md },
    pairing: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.xl },
    pairWords: { flex: 1, minWidth: 240, gap: d.space.md },
    pairFooter: { flexGrow: 1, flexShrink: 1, minWidth: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: d.space.md },
    copyRow: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    code: { flexShrink: 1, color: colors.text, fontSize: d.type.screen + d.space.xs, fontWeight: "700", letterSpacing: 3 },
    deviceId: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.small },
    connect: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: d.space.md },
    connectField: { flex: 1, minWidth: 180 },
  });
