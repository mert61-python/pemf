// Author: mertaygn, cglrgrkn
/**
 * AiProPanel — AI Pro kapalı-döngü kontrol yüzeyi (Kontrol sekmesi).
 * ================================================================
 * Girdi = KEDİ ORGAN LOKALİZASYONU (cat_organ: YOLOseg+DLC+RTMPose+PnP ile seçili organın
 * 3B konumu) → ODAK planı (Y369: hocanın em_kedi'si silindi) → bobin 1-7 PER-COIL AI duty/phase (D1-D7 / P1-P7,
 * P bobin-1 referanslı). Bobin 8 KAPALI → 7 bobin. (El takibi TAMAMEN SÖKÜLDÜ.)
 *
 * Web   (Platform.OS === "web"): sunucu kamerası (backend VideoCapture(0)).
 *   Canlı veri: WebSocket 'ai_vision' (LiveDataContext.aiVisionData).
 * Mobil (iOS/Android): telefon kamerası kareleri → POST /ai/ai_pro/frame
 *   (backend aynı organ-lokalizasyon + ODAK + donanım sürüşünü çalıştırır) → tablo/metrikler
 *   HTTP yanıtından gelir. cat_organ ağır → backend periyodik lokalize + cache.
 *
 * Kontrol: /api/ai/pro/start | stop | organ | calibrate(=yeniden-konumla) | status
 */
import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from "react";
import { useOperator } from "@/context/OperatorContext";
import { useAppNav } from "@/context/AppNavContext";
import { boardMissingReason, latchNotice, startLockReason } from "@/services/latchNotice";
import { sessionMinutes } from "@/utils/driveInputs";
import { sessionUnverified } from "@/utils/sessionFreshness";
import { kontrolHafizasinaYaz } from "@/utils/controlMemory";
import { profilSozlugu } from "@/utils/profileTerms";
import { OrnekSecici } from "@/components/domain/PatientGate";
import { View, Text, StyleSheet, Pressable, Image, Platform, type ViewStyle } from "react-native";
import {
  Camera, Check, ChevronDown, ChevronRight, CirclePause, Crosshair, Focus, LoaderCircle, RotateCcw, SwitchCamera, TriangleAlert,
} from "lucide-react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { PermitBox, useIzinRed } from "@/components/domain/PermitBox";
import { kabinKamerasiKullanilir, KosulSecici } from "@/components/domain/RunCondition";
import { CabinCameraCard } from "@/components/domain/CabinCameraCard";
import { CabinCalibrationCard, type CalibrationDraft } from "@/components/domain/CabinCalibrationCard";
import { colors, radius } from "@/theme/tokens";
import { type Design, SIDE_BY_SIDE_MIN } from "@/theme/design";
import { Button } from "@/components/ui/Button";
import { List } from "@/components/ui/ListRow";
import { LockReason } from "@/components/ui/LockReason";
import { Notice } from "@/components/ui/Notice";
import { Page } from "@/components/ui/Page";
import { Panel, Section } from "@/components/ui/Panel";
import { StopSquare } from "@/components/ui/StopSquare";
import { ValueRow } from "@/components/ui/ValueRow";
import { TextField } from "@/components/ui/TextField";
import { kameraKutusu, kareOrani } from "@/utils/cameraBox";
import { type HedefModeli, MODUL_GEREKSINIMI, aramaSozu, modelProfili } from "@/components/domain/aiProProfiles";
import { ModelChoiceCards, type KurulumDurumu } from "@/components/domain/aipro/ModelChoiceCards";
import { HedefHalkalari, HedefListesi, type HedefAdayi } from "@/components/domain/aipro/TargetPicker";
import { CalibrationBadge } from "@/components/domain/aipro/CalibrationBadge";
import { AiProSteps, type AiProStep } from "@/components/domain/aipro/AiProSteps";
import { ChoiceGrid } from "@/components/domain/aipro/ChoiceGrid";
import { CoilRows, type AiProCoil } from "@/components/domain/aipro/CoilRows";
import { liveCoils } from "@/components/domain/aipro/liveCoils";
import { type AiProRun, useLastRun } from "@/components/domain/aipro/lastRun";
import { isCalibrationBlock, isSubjectAlert, type PreparationCheck, PreparationChecks } from "@/components/domain/aipro/PreparationChecks";
import { isPreparationOf, ownsPreparation, preparationIdentity, type PreparationOwner, sameProfile, type StopIdentity, stopIdentityOf, withModel } from "@/components/domain/aipro/preparationIdentity";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { useLock } from "@/hooks/useLock";
import { aiProAsk } from "@/utils/lockReason";
import { useResponsive } from "@/hooks/useResponsive";
import { useSessionClock } from "@/hooks/useSessionClock";
import { useHeldAfterPress } from "@/hooks/useTapGuard";
import { clockText } from "@/utils/clockText";
import { liveSessionPatient } from "@/utils/liveSession";
import { useLiveData } from "@/context/LiveDataContext";
import { apiGet, apiPost, platformAlert, platformConfirm } from "@/services/apiClient";
import { korunanFetch } from "@/services/plainHttpGate";
import { getClientInstanceId, serviceConfig } from "@/services/config";
import { useAuth } from "@/context/AuthContext";
import { sessionPersonLine } from "@/utils/reportIdentity";
import { otherSpeciesWarning } from "@/utils/analysisSpecies";
import { speciesLabel } from "@/utils/species";
import { AiSpecApprovalModal, type AiProposalMeta, type AiProposalSpecs } from "@/components/domain/AiSpecApprovalModal";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { degerAdi } from "@/utils/aiDetail";
import { useTranslation } from "react-i18next";
import i18n, { type TFunction } from "i18next";
import { ondalikMetni } from "@/i18n/lang";

const organListesi = (t: TFunction) => [
  { id: 0, name: t("ai.organ.ad.tumVucut") }, { id: 1, name: t("ai.organ.ad.mide") }, { id: 2, name: t("ai.organ.ad.bobrek") },
  { id: 3, name: t("ai.organ.ad.karaciger") }, { id: 4, name: t("ai.organ.ad.mesane") }, { id: 5, name: t("ai.organ.ad.pankreas") }, { id: 6, name: t("ai.organ.ad.bagirsak") },
];

/** Ondalık ayırıcı dile uyar: TR "0,13", EN "0.13" (kodda nokta). */
// Y306: ondalık ayırıcı TEK yardımcıdan (etkin dil: tr virgül, en nokta).
const ondalik = (n: number, basamak: number): string => ondalikMetni(n, basamak);
const milimetre = (v: number | null | undefined): string => (typeof v === "number" ? ondalik(v, Number.isInteger(v) ? 0 : 1) : "—");

const IS_WEB = Platform.OS === "web";

/** Y764: kedi AI Pro sürüşü üründe AÇIK; bu cihazda kapatılmışsa gösterilen NEDEN + EYLEM (backend `KEDI_AIPRO_SURUS_KAPALI_MESAJI`
 *  ile aynı metin; öneri yanıtı kendi metnini taşırsa o gösterilir). */
const kediSurusKapaliMetni = (): string => i18n.t("ai.pro.kediSurusKapali");

/** Y142: bu öneriyle sürüş başlatılabilir mi? Öneri yanıtı (`surusAcik: false`) YA DA durum ucu (`kediAiProSurusAcik: false`,
 *  kedi önerisi) kapalı diyorsa kapalı (ikisinden biri yeter). Alanlar yoksa (eski backend) "" = eski davranış. → neden metni. */
function oneriSurusuKapali(oneri: AiProposeResponse | null, kediSurusAcik: boolean | null): string {
  if (!oneri) return "";
  if (oneri.surusAcik === false) return oneri.surusKapaliNedeni || kediSurusKapaliMetni();
  if (String(oneri.specs?.model || "kedi") === "kedi" && kediSurusAcik === false) return kediSurusKapaliMetni();
  return "";
}

/** Kapalı döngü SEANSINDA kare aralığı — hayvan hareket ettikçe duty/faz güncellenmeli. */
const KARE_ARALIK_SEANS_MS = 400;
/**
 * HAZIRLIKTA kare aralığı. Sunucu organ lokalizasyonunu EN FAZLA 10 sn'de bir çalıştırır
 * (`ai_router::_ORGAN_LOCALIZE_INTERVAL_S`); hazırlıkta 400 ms'de bir kare yüklemek her işe
 * yarayan lokalizasyon başına ~25 boşa yükleme demekti (pil, ısınma, mobil veri). Seans hızı
 * DÜŞÜRÜLMEZ — tasarruf yalnız hazırlıkta.
 */
const KARE_ARALIK_HAZIRLIK_MS = 1500;
/** Öneri başarısız olduğunda en erken yeniden deneme aralığı (retry fırtınası koruması). */
const ONERI_BEKLEME_MS = 5000;
/**
 * TE-9 (tezgâh 15-12: kapatılan öneri birkaç saniyede bir kendiliğinden yeniden açılıyordu — petri + kedi): X'ten sonra öneri yalnız hedef
 * konumu bu kadar (mm) değişince kendiliğinden yeniden açılır (KP10 kaydırma tepkisi KALIR); daha azında "Öneriyi göster" düğmesi.
 * ≈ 24'lük plakada bir kuyu aralığı (19,3 mm) — konum gürültüsü (KA1 / 15-12 ölçümleri cm altı) yeniden açmaz.
 */
export const ONERI_YENIDEN_ACILMA_MM = 20;
/**
 * Öneri istenmeden önce gereken ARDIŞIK doğrulanmış ölçüm.
 *
 * ⚠️ NEDEN: tek bir şanslı kare tedavi parametrelerini tetikliyordu. Konumlandırma tıbbi bir
 * karar girdisidir (faz/duty o koordinattan hesaplanır); üst üste tutarlı ölçüm istemek
 * savunulabilir ve maliyeti yalnız birkaç saniye. `_MIN_RELIABILITY` eşiği DEĞİŞTİRİLMEDİ —
 * yükseltmek yanlış-negatifleri artırır ve gerçek hastayı reddederdi.
 */
const ARDISIK_ONAY = 2;
/** Bu süre sonunda hâlâ bulunamadıysa SOMUT yönlendirme göster (ışık/mesafe/kadraj). */
const HAZIRLIK_UYARI_MS = 45000;
/** Hazırlığın ÜST SINIRI — kare akışı sonsuza kadar pil/veri yakmasın. ⚠️ YALNIZ hazırlık:
 *  süren bir seansı KESMEZ (onun kendi süre-watchdog'u var). */
const HAZIRLIK_TAVAN_MS = 120000;
/** Sunucu önizlemeyi kendi süre sınırında da bitirir (aynı 120 sn): son saniyelerdeki bitiş «başka ekran durdurdu» sayılmaz. */
const HAZIRLIK_SON_MS = HAZIRLIK_TAVAN_MS - 5000;
/** BG96: kilit kurulduktan sonra seans kapanana dek durum okuma aralığı (olağan yoklama 3 sn). */
const STOPPING_POLL_MS = 500;
/** UX-083 (istem 136B G5b-3a): araştırma hazırlığında yerleştirme ipucu ("Fantomu tepsinin ortasına düz yerleştirin…") 2. saniyede, özne
 *  zaten yerindeyken çıkıyordu → yalnız bu süre özne bulunamadıysa. */
const OZNE_IPUCU_MS = 10000;
/** UX-046: web hazırlığında sunucu kamerası bu süre kare vermezse (WS bağlıyken) "kamera görüntü vermiyor" — numune ipucu bastırılır. */
const KAMERA_KARE_YOK_MS = 10000;
/** Bu değerin altındaki güven "sınırda" sayılır ve operatöre ayrıca işaretlenir. */
const DUSUK_GUVEN = 0.5;
/** AP-B4: sunucu öneri için 120 sn'den eski konumu reddeder (`/propose` tazelik); pencere bundan biraz önce "konum eskidi" der. */
const KONUM_ESKI_MS = 110000;
/** ODD B-3: "Konumu tazele" — önizleme en çok bu kadar açık kalır (taze konum gelmezse pencere hatası); durum bu aralıkla okunur. */
const KONUM_TAZELE_MS = 30000;
const KONUM_TAZELE_ARALIK_MS = 1500;

/** AP-B4: onay penceresindeki isteğin hata metni — sunucunun eylem söyleyen gerekçesi; yoksa durum kodu; yanıt hiç gelmediyse bağlantı. */
function pencereHataMetni(red: { durum: number; detay?: string } | null): string {
  if (red) return red.detay || i18n.t("ai.pro.uyari.sunucuReddetti", { durum: red.durum });
  return i18n.t("ai.pro.uyari.komutUlasmadi");
}

/** GK6 YENİ-C19: hazırlık başlamadıysa kutuya sunucunun gerekçesi ("Kabin kamerası seçilmedi…"); "ulaşmadı" yalnız yanıt gelmediyse. */
function hazirlikRedMetni(red: { durum: number; detay?: string } | null): string {
  return red ? pencereHataMetni(red) : i18n.t("ai.pro.hata.hazirlikKomutu");
}

/** #53: hasta / örnek değişince duran hazırlığın notu. */
const kesildiMetni = (arastirma: boolean): string => (arastirma ? i18n.t("ai.pro.hazirlikKesildi.ornek") : i18n.t("ai.pro.hazirlikKesildi.hasta"));

/** BG56: hazırlıkta öneri reddedildiyse sunucunun nedeni ve yapılacağı ("Alan kalibrasyonu yok … yükleyin"); sunucu neden yazmadıysa ya da
 *  yanıt hiç gelmediyse `genel` ("tekrar deneniyor"). Eskiden hep genel ileti çıkıyor, nedeni söylemeden bekletiyordu. */
function oneriRedMetni(red: { durum: number; detay?: string } | null, genel: string): string {
  return red?.detay ? i18n.t("ai.pro.hata.oneriNeden", { neden: red.detay }) : genel;
}

// D1.84 (B-5.2 · Y25): `suruldu` — bobin telde GERÇEKTEN sürüldü mü (backend `update_coil` kabulü). Opsiyonel: eski backend
// göndermez → eski gösterim (sürüm kayması). `false` → "sürülmedi" (plan değeri parantezde).
// Y54 (sahip): `planDisi` — operatör bu bobini AI Pro sürerken durdurdu; seans sonuna dek AI Pro onu SÜRMEZ.
type FrameResult = {
  image_base64?: string;
  /** [S7 adım 4] Kodlanan karenin gerçek boyutu (oran kilidi). Eski backend göndermez. */
  image_w?: number;
  image_h?: number;
  detected?: boolean;
  /** Karede hayvan var mı — organ lokalizasyonundan AYRI (bkz. ai_router::_extract_organ_target).
   *  ⚠️ Opsiyonel: eski backend bu alanı göndermez → hazırlık metni "hayvan aranıyor"da kalır,
   *  akış BOZULMAZ (alan yokluğu "kedi yok" gibi davranır ve kullanıcı yine yönlendirilir). */
  catDetected?: boolean;
  /** 2.4.5 #14 / 33 (yalnız-ek): `AiProStatus.evre` ile aynı. */
  evre?: string | null;
  /** Lokalizasyon damgası (cache 'at') — panel ardisik sayacını EKO karelerden ayırır (F2, denetim
   *  2026-08-24). ⚠️ Opsiyonel: eski backend göndermezse damga-kapısı devre dışı, kare-başı sayıma
   *  düşülür (geriye-uyum; kilitlenme yok — catDetected/ownerClientId sürüm-kayması deseni). */
  localizedAt?: number;
  /** KD-3a (yalnız-ek): kapının FİZİKSEL eylem metni (kesmediyse ""). Eski backend göndermez → status poll'una düşülür. */
  kapiEylem?: string;
  perCoil?: AiProCoil[];
  target?: { x: number; y: number; z: number };
  eField?: number;
  organId?: number;
  organName?: string;
  reliability?: number;
  /** Sunum-katmanı XAI (2026-08-26): güvenin bileşen dökümü — "Güven %X"in NEDENİ.
   *  ⚠️ Opsiyonel: eski backend göndermez → satır gizlenir (sürüm-kayması geriye-uyumu). */
  guvenDokumu?: GuvenDokumu | null;
  /** [B1] Bu istemci AKTİF seansın sahibi DEĞİL (başka operatör başlattı) → kareleri bobin SÜRMEZ,
   *  panel "yalnız görüntüleme" gösterir. ⚠️ Opsiyonel: eski backend göndermez → undefined = eski
   *  davranış (sürüm-kayması geriye-uyumu). */
  foreignViewer?: boolean;
  /** [B1] Bu kare gerçekten bobin sürdü mü (sahip + localized + aktif seans). */
  driven?: boolean;
};

/**
 * ARAŞTIRMA hazırlık şeridi (fantom / petri) — kedi bloğundan AYRI tutulur.
 *
 * ⚠️ NEDEN AYRI FONKSİYON: kedi `asamaMetni` bloğu, dört aşamanın birbirinden ayırt edilebilir
 * kaldığını kanıtlayan bir kaynak-regex kapısına bağlıdır (backend/server/tests/test_ai_pro_staged_flow.py:362 —
 * blokta TAM 4 aşama anahtarı çağrısı sayar). Araştırma dallarını o bloğa eklemek kapıyı kırar ve
 * kedinin doğrulama/konumlandı ayrımının korunduğunu kimse ölçmez olurdu.
 *
 * Aşamalar kediyle AYNI mantıkta ama özneyi ve eylemi model adıyla söyler: özne yok → yerleşim,
 * özne var/hedef yok → ışık ve işaret, hedef var/konum ölçülemedi → kabin işareti, konumlandı →
 * öneri hesaplanıyor.
 */
export function asamaMetniArastirma(a: {
  ozne: string;
  ozneIpucu: string;
  hedefEtiketi: string;
  hedefEtiketiKucuk: string;
  ozneVar: boolean;
  localized: boolean;
  hedefSayisi: number;
  yontem: string;
  /** KD-3a: kapının FİZİKSEL eylem metni (kesmediyse ""). */
  kapiEylem?: string;
  /** UX-080: kapının fiziksel neden KODU (`kamera_oynamis` …; kesmediyse ""). */
  kapiEylemKodu?: string;
  /** AP-B6: kapının fiziksel OLMAYAN nedeni / makullik reddi (neden + eylem; kesmediyse ""). */
  kapiUyari?: string;
  guvenYuzde: number;
  gecikmeIpucu: string;
}): string {
  if (a.localized) {
    return a.guvenYuzde > 0
      ? i18n.t("ai.pro.asamaArastirma.konumlandi", { hedefEtiketi: a.hedefEtiketi, guvenYuzde: a.guvenYuzde })
      : i18n.t("ai.pro.konumlandiYuzdesiz", { ad: a.hedefEtiketi });
  }
  // UX-080 (istem 136B G5b-3a): "kamera oynamış" kilidinde ekran yeşil "konum hazır" + "tümör aranıyor…" diyordu, asıl neden hiçbir
  // yerde yoktu (yöntem sabit düzlem değilken bu kola hiç girilmiyordu). Neden + çözüm tek satırda, yöntemden BAĞIMSIZ; kapı AYNEN (sürmez).
  if (a.kapiEylemKodu === "kamera_oynamis") {
    return i18n.t("ai.pro.asamaArastirma.kameraOynamis", { hedefEtiketi: a.hedefEtiketiKucuk });
  }
  // KD-3a (B-KD3a.1): sabit düzlem kipinde kapı FİZİKSEL nedenle kestiyse (kamera oynamış / kör bölge / taban ayarı …) NEDEN ve EYLEM
  // — "plaka görünüyor, kuyu aranıyor" ya da ArUco "kabin işareti" metni değil (plaka ve kuyular bulundu, konum kalibrasyonda kesildi).
  if (a.yontem === "sabit_duzlem" && a.kapiEylem) {
    return i18n.t("ai.pro.asamaArastirma.kalibrasyonEngeli", { hedefEtiketi: a.hedefEtiketi, eylem: a.kapiEylem });
  }
  // AP-B6 (S-AP.6): kapı kalite / yerleşim nedeniyle kestiyse (ya da makullik reddi — hat bunu "özne yok" sayar) NEDEN + EYLEM; "aranıyor"
  // demek operatörü 120 sn bekletiyordu. Koşulsuz kip önerilmez.
  if (a.kapiUyari) {
    return i18n.t("ai.pro.asamaArastirma.kapiUyari", { hedefEtiketi: a.hedefEtiketi, uyari: a.kapiUyari, gecikmeIpucu: a.gecikmeIpucu });
  }
  if (!a.ozneVar) {
    return i18n.t("ai.pro.asamaArastirma.ozneAraniyor", { ozne: a.ozne, ozneIpucu: a.ozneIpucu, gecikmeIpucu: a.gecikmeIpucu });
  }
  if (a.hedefSayisi > 0 && a.yontem && a.yontem !== "aruco_pnp" && a.yontem !== "sabit_duzlem") {
    return i18n.t("ai.pro.asamaArastirma.konumOlculemedi", { hedefEtiketi: a.hedefEtiketi });
  }
  return i18n.t("ai.pro.asamaArastirma.hedefAraniyor", {
    ozne: a.ozne,
    hedefEtiketiKucuk: a.hedefEtiketiKucuk,
    gecikmeIpucu: a.gecikmeIpucu,
  });
}

/** Cümle başı: örnek adı küçük harfle gelir ("petri plakası görünüyor"). */
const sentenceCase = (text: string): string => text.charAt(0).toLocaleUpperCase(i18n.language) + text.slice(1);

/** TE-1: panelden işaret denetimi — kamera açılır + 3 kare + çözüm (Kabin kalibrasyonu kartıyla aynı uç). */
const ISARET_DENETIM_TIMEOUT_MS = 30000;

/** Sunum-katmanı XAI (2026-08-26): pipeline guven_dokumu_hesapla bileşenleri.
 *  reliability = pose_confidence × depth_factor × mask_factor × uncertainty_factor,
 *  kalibrasyonsuzken min(·, calibration_cap=0.25). */
interface GuvenDokumu {
  pose_confidence?: number;
  depth_factor?: number;
  mask_factor?: number;
  uncertainty_factor?: number;
  calibration_cap?: number | null;
  /** AI1.K3 (hoca kedi organ v2 ara çıktıları): hattın kalite göstergeleri — alan yoksa (eski backend) gösterilmez. */
  poz_turu?: string | null;
  pnp_hata_px?: number | null;
  /** AII-2.7: PnP uyum hatası kedi gövdesi biriminde (residual_px / scale_px_per_cm) — çözünürlükten bağımsız. px GÖSTERİLMEZ
   *  (aynı kedi 4032 / 1008 px'te 231 / 49 px: sayı kamerayı ölçüyordu); ölçek yoksa (eski servis) sayı yok. */
  pnp_hata_cm?: number | null;
  ayna_uyarisi?: boolean;
  anatomik_gecti?: boolean | null;
  anatomik_skor?: number | null;
}

/** AI1.K3: güven dökümünün hat-kalitesi eki. Sorun varsa operatöre NE YAPACAĞINI söyler; yalnız gösterim (güven/sürüş değişmez). */
function hatKalitesiMetni(g: GuvenDokumu): string {
  return (
    (g.poz_turu ? i18n.t("ai.pro.guven.pozTuru", { tur: degerAdi(g.poz_turu) }) : "") +
    (typeof g.pnp_hata_cm === "number" ? i18n.t("ai.pro.guven.pnpHata", { cm: ondalik(g.pnp_hata_cm, 1) }) : "") +
    (g.ayna_uyarisi ? i18n.t("ai.pro.guven.ayna") : "") +
    (g.anatomik_gecti === false
      ? i18n.t("ai.pro.guven.anatomikTutarsiz")
      : g.anatomik_gecti === true
        ? i18n.t("ai.pro.guven.anatomikGecti")
        : "")
  );
}

// Backend yanıt sözleşmeleri (audit B-10.1) — AI-Pro otonom tedavi uçları.
interface AiProStatus {
  active?: boolean;
  localized?: boolean;
  organId?: number;
  remainingSec?: number;
  /** Sunum-katmanı XAI (2026-08-26): güven dökümü — alan yoksa (eski backend) satır gizlenir. */
  guvenDokumu?: GuvenDokumu | null;
  /** Seansı BAŞLATAN istemcinin kimliği. ALAN YOKSA = onay/sahiplik öncesi backend (bkz. sync). */
  ownerClientId?: string;
  /** Karede hayvan var mı (cache) — B3: web hazırlık metni WS yerine BURADAN da beslenir. */
  catDetected?: boolean;
  /** B3 (siyah ekran): sunucu önizleme thread'i canlı mı. ⚠️ Opsiyonel: eski backend göndermez. */
  hazirlikActive?: boolean;
  /** B3: önizleme kamera/model hatasıyla öldüyse NEDENİ (boş = hata yok). Doluysa panel hazırlığı
   *  sonlandırıp operatöre gösterir — 120 sn "Hazırlanıyor…" kör bekleyişi yerine. */
  hazirlikHata?: string;
  /** AP-B1: sürmekte olan sunucu önizlemesinin geçen süresi (sn) — yeniden açılan panelin hazırlık saati. Eski backend göndermez. */
  hazirlikGecenSn?: number;
  /** 2.4.5 #53 (yalnız-ek): süren önizleme kimin (hasta + profil). */
  hazirlikKimligi?: PreparationOwner;
  // ── Araştırma hattı (Faz 2/3 yalnız-ek alanları; kedi hattında boş/varsayılan) ──
  /** Aktif hedef modeli ("kedi" | "fantom" | "petri"). */
  model?: string;
  /** Kare üstünde seçilebilir hedef adayları (kalıcı kimlikli). */
  targets?: HedefAdayi[];
  /** AP-B5: adayların ait olduğu model (son lokalizasyon). `model` ETKİN sağlayıcıdır — durdurma onu kediye döndürür. Alan yoksa eski davranış. */
  targetsModel?: string;
  /** 3B konum yöntemi — "aruco_pnp" = kabin işaretiyle ölçüldü. */
  method?: string;
  /** KD-3a (yalnız-ek): kapı FİZİKSEL nedenle kestiyse sunucunun eylem metni (kesmediyse ""; eski backend göndermez). */
  kapiEylem?: string;
  /** 2.4.5 #14 / 33 (yalnız-ek): "araniyor" (özne son ölçümde görülmedi) | "olculuyor" (görüldü, konumu doğrulanmadı) | "bulundu" | null. */
  evre?: string | null;
  /** AP-B6 (yalnız-ek): kapının fiziksel OLMAYAN nedeni / plaka makullik reddi — neden + eylem (eski backend göndermez). */
  kapiUyari?: string;
  /** TE-1 · Y522 (yalnız-ek): `kapiEylem`in makine kodu (ör. `kamera_oynamis`); eski backend göndermez → düğme çizilmez. */
  kapiEylemKodu?: string;
  /** KA KP4 (yalnız-ek): kabin kamerası kare vermiyor — bobinler durduruldu, konum bayat (eski backend göndermez). */
  kameraKoptu?: boolean;
  /** TE-16 (yalnız-ek): plaka ızgarası son karede DOĞRULANMADI (koşulsuz makullik reddi) — "✓ Bulundu" gösterilmez. */
  izgaraDogrulanmadi?: boolean;
  /** Seçili hedefin adı ("Tümör 1", "Kuyu 3 · Kanserli"). */
  targetLabel?: string;
  /** Kadrajda aranan öznenin adı ("fantom", "petri plakası"). */
  subjectLabel?: string;
  /** Özne kadrajda mı (kedi hattındaki `catDetected`in model-bağımsız adı). */
  subjectDetected?: boolean;
  /** Araştırma modelleriyle SÜRÜŞ açık mı (`PEMF_PETRI_AIPRO_SURUS`). Alan yoksa bilinmiyor. */
  arastirmaAiProAcik?: boolean;
  /** FANTOM AI Pro sürüşü açık mı (FK1b · Y422: üründe AÇIK, bayrak yok — yeni backend hep true). Alan yoksa (eski backend) `arastirmaAiProAcik`. */
  arastirmaAiProFantomAcik?: boolean;
  /** Hazırlık hatasının SINIFI (kamera / model_paketi / model_yukleme / zaman_asimi). */
  hazirlikHataKodu?: string;
  /** Y142: kedi AI Pro kapalı döngü sürüşü açık mı (`PEMF_KEDI_AIPRO_SURUS`). Alan yoksa bilinmiyor → eski davranış. */
  kediAiProSurusAcik?: boolean;
  /** T3 · Y189: etkin sağlayıcı KOŞULSUZ kipte mi. Alan yoksa (eski backend) koşullu. */
  kosulsuz?: boolean;
  /** TE-4 · Y521 (yalnız-ek): kayıp (kamera / hedef / plaka) sonrası sürüş DURAKLATILDI — Sürdür (operatör onayı) bekleniyor.
   *  Alan yoksa (eski backend) kutu çizilmez. */
  kayipDuraklatma?: { aktif?: boolean; neden?: string; surusBaslamadi?: boolean } | null;
}
interface AiProAction {
  status?: string;
  message?: string;
  /** [B1] /start yanıtı: seansın SAHİBİNİN kimliği (taze başlatımda BİZ, "Already running"da MEVCUT
   *  sahip). Panel ownedRef'i YALNIZ bu===kendi kimliğimiz ise true yapar → başkasının seansını
   *  unmount'ta durdurmaz. ALAN YOKSA = eski backend → eski davranış (başarı=sahip). */
  ownerClientId?: string;
  /** `/hazirlik/baslat` (2.4.5 #11, yalnız-ek): `neden: "hedef_uymuyor"` → istenen hedef modelde yok, aranan hedef `organId`, açıklaması `uyari`. */
  neden?: string;
  organId?: number;
  uyari?: string;
}
/** `/api/ai/pro/propose` yanıtı — hekime gösterilecek ve onaylanınca uygulanacak parametreler. */
interface AiProposeResponse {
  proposalId?: string;
  specs?: AiProposalSpecs;
  meta?: AiProposalMeta;
  expiresAt?: number;
  /** Y142: bu öneriyle sürüş başlatılabilir mi (false = kapalı; alan yoksa eski backend). */
  surusAcik?: boolean;
  /** Y142: kapalıysa NEDEN + EYLEM metni (backend tek kaynak). */
  surusKapaliNedeni?: string;
  /** AP-22 yalnız-ek: hedefin İSTEK dilindeki gösterim adı ("Well C6"); mühürdeki `specs.target_label` VERİ kalır. */
  hedefGosterim?: string;
}

/**
 * @param patientName Aktif hasta adı — seansın kime uygulandığının denetim izi için backend'e taşınır.
 * @param secilebilirModeller Profilin seçebileceği hedef modelleri (ControlScreen'den gelir; tek
 *   kaynak `aiProProfiles.MODELLER_PROFILE_GORE`). Varsayılan `["kedi"]` → prop geçilmese bile
 *   VETERİNER davranışı BİREBİR korunur (mevcut jest dosyaları mock'suz geçer).
 *   ⚠️ Panele bilinçli olarak `useUserMode` SOKULMADI: profil ControlScreen'de okunur, panel yalnız
 *   listeyi alır — böylece 5 panel testine provider mock'u eklemek gerekmez.
 */
/** ODK8: AI Pro sürüş frekansları (backend `ai_router.AI_PRO_FREKANSLARI` ile AYNI). */
export const AI_PRO_FREKANSLARI = [76, 100, 107, 147] as const;

export function AiProPanel({
  patientName = "",
  secilebilirModeller = ["kedi"],
  kullaniciKipi = "",
  sessionPerson = "",
  bobinSuresiSn = null,
}: {
  patientName?: string;
  secilebilirModeller?: HedefModeli[];
  kullaniciKipi?: string;
  /** DS-07: seans kaydına yazılacak ad (ControlScreen okur) — onay penceresinde yazar, onayla gider; hayvan sahibinde boş. */
  sessionPerson?: string;
  /** Biten seansta bobinlerin çalıştığı süre (sn), sunucunun kaydından; bilinmiyorsa null, kart panelin saatini yazar (GK6 B2). */
  bobinSuresiSn?: number | null;
}) {
  const { t } = useTranslation();
  const ORGANS = organListesi(t);
  const { width: pencereX, height: pencereY, shellKind, contentWidth } = useResponsive();
  const { phone } = useDesign();
  const s = useDesignStyles(createStyles);
  const clock = useSessionClock();
  const live = useLiveData();
  const { aiVisionData: sonKare, wsConnected, snapshot, haveRealData } = live;
  /** AP-B1 (S-AP.1): Kontrol belleği — panel sökülüp yeniden açılınca (rota / sekme değişimi) seçimler geri gelir. Sağlayıcı yoksa YOK. */
  const { kontrolHafizasi, selectedPatient: seciliHasta } = useAppNav();
  const hafiza = kontrolHafizasi?.current.aiPro;

  // AKTİF HEDEF MODELİ: liste tek elemanlıysa (veteriner → "kedi") doğrudan o; araştırma modunda
  // araştırmacı Adım 1'de kartlardan seçer (seçilmeden hazırlık başlatılamaz).
  const [hedefModeli, setHedefModeli] = useState<HedefModeli | "">(
    secilebilirModeller.length === 1
      ? secilebilirModeller[0]
      : hafiza && (secilebilirModeller as string[]).includes(hafiza.hedefModeli)
        ? (hafiza.hedefModeli as HedefModeli)
        : "",
  );
  // ⚠️ REF ŞART: modeli istek gövdelerine `hedefModeli` STATE'i ile koymak, öneri efektinin
  // bağımlılık dizisini ([hazirlik, mobileResult, organId, duration]) değiştirmeyi gerektirirdi —
  // o dizi kaynak-regex kapısıdır (backend/server/tests/test_ai_pro_staged_flow.py). `clientIdRef` deseni.
  const hedefModeliRef = useRef<HedefModeli | "">(hedefModeli);
  useEffect(() => {
    hedefModeliRef.current = hedefModeli;
  }, [hedefModeli]);
  /** 2.4.5 #11 / 34 / 53 / 57 — HAZIRLIĞIN KİMLİĞİ (profil + model + hasta, `preparationIdentity`): hedef, ölçüm, son görüntü, öneri ve süren
   *  hazırlık yalnız bu kimliğindir; kimlik değişince `kimlikDegisti` hepsini siler. Profil değişince panel sökülüp yeniden kurulur, hasta
   *  yerinde değişir → iki yol da buradan geçer. */
  const kimlik = preparationIdentity(kullaniciKipi, seciliHasta, hedefModeli);
  const kimlikRef = useRef(kimlik);
  kimlikRef.current = kimlik;
  /** Ekranda duranların sahibi: süren seans hasta değişince kesilmez, bitene dek eski kimlikte kalır. */
  const ekranKimligiRef = useRef(kimlik);
  /** Kimlik değişince, hazırlıktan vazgeçilince ve panel sökülünce artar: önce yola çıkmış isteğin yanıtı ekrana YAZILMAZ (geç gelen veri). */
  const nesilRef = useRef(0);
  const bagliRef = useRef(true);
  /** Panel kurulurken bellekte duran kayıt: önceki kimliğin sürdürdüğü hazırlık / seans. */
  const [acilis] = useState(() => ({ kimlik: hafiza?.kimlik ?? "", suren: hafiza?.suren ?? "" }));
  /** O hazırlık durdurulacaksa kaç durum okuması daha bakılacağı. Sonra sunucuda görülen hazırlık başkasınındır (İNC A-1). Telefonun
   *  hazırlığı sunucuda sürmez: durduracağı bir şey yoktur. */
  const yabanciHazirlikRef = useRef(IS_WEB && acilis.suren === "hazirlik" && acilis.kimlik !== kimlik ? 2 : 0);
  /** Bağlamda kalan son kare ve biten seansın kartı bu kimliğin mi (kare ekranlar arasında kalıcıdır). Bellek sağlayıcısı yoksa eski davranış. */
  const [olcumBizim, setOlcumBizim] = useState(() => !kontrolHafizasi || (hafiza?.kimlik === kimlik && hafiza.olcumVar === true));
  const olcumBizimRef = useRef(olcumBizim);
  const olcumuSahiplen = useCallback((evet: boolean) => {
    olcumBizimRef.current = evet;
    setOlcumBizim(evet);
  }, []);
  /** Hazırlığın kendi notu: hasta değişince durdu ya da sunucu başka hedefle başladı. */
  const [hazirlikNotu, setHazirlikNotu] = useState<string | undefined>();
  const [organId, setOrganId] = useState(() => (hafiza?.kimlik === kimlik ? hafiza.organId : 0));
  // D1.60 (A-16): reddedilen/ulaşmayan organ değişiminde seçimi GERİ almak için son değer (boş bağımlılıklı
  // `changeOrgan` state'i kapanışta bayat görür → ref).
  const organIdRef = useRef(organId);
  useEffect(() => {
    organIdRef.current = organId;
  }, [organId]);
  /** T3 · Y189: Koşullu | Koşulsuz (yalnız araştırma modelleri — petri / fantom). Varsayılan koşullu, hatırlanmaz. Ref:
   *  `hedefModeliRef` ile AYNI gerekçe (öneri efektinin bağımlılık dizisi kaynak-regex kapısıdır). Backend kipi hazırlıkta alır,
   *  öneri MÜHRÜNE yazar; `/start` mühürden okur. */
  const [kosulsuz, setKosulsuz] = useState(() => hafiza?.kosulsuz === true);
  const kosulsuzRef = useRef(hafiza?.kosulsuz === true);
  useEffect(() => {
    kosulsuzRef.current = kosulsuz;
  }, [kosulsuz]);
  /** ODK8 (sahip 13 Kasım 2026): AI Pro sürüş frekansı — 76 / 100 / 107 / 147 Hz (varsayılan 100). Öneri MÜHRÜNE yazılır (`frek_hz`),
   *  `/start` karta mühürdeki frekansı gönderir. Ref: `kosulsuzRef` ile AYNI gerekçe (öneri efektinin bağımlılık dizisi kaynak-regex kapısı). */
  const [frek, setFrek] = useState<number>(() => hafiza?.frek ?? 100);
  const frekRef = useRef(hafiza?.frek ?? 100);
  useEffect(() => {
    frekRef.current = frek;
  }, [frek]);
  /** Denetim izi için taşınan profil — `hedefModeliRef` ile AYNI gerekçe (öneri efektinin
   *  bağımlılık dizisi kaynak-regex kapısıdır, prop'u diziye sokmak onu kırardı). */
  const kullaniciKipiRef = useRef(kullaniciKipi);
  useEffect(() => {
    kullaniciKipiRef.current = kullaniciKipi;
  }, [kullaniciKipi]);
  /** ⚠️ D2.E15 (İG-5.14): seansın HASTASI öneriyle birlikte gider ve ONAY MÜHRÜNE yazılır (`/start` hastayı mühürden okur;
   *  eskiden yalnız `/start` gövdesinde `patient_name` vardı ve backend onu ATIYORDU — AI Pro seansı hastaya bağlanmıyordu).
   *  Kimlik + ad AYNI kaynaktan (seçili hasta); seçili hasta yoksa ad (seans ekranının yedeği), kimlik boş. Ref:
   *  `hedefModeliRef` ile aynı gerekçe (öneri efektinin bağımlılık dizisi kaynak-regex kapısıdır). */
  const hastaRef = useRef<{ id: string; name: string; species?: string }>({ id: "", name: "" });
  hastaRef.current = seciliHasta?.id
    ? { id: String(seciliHasta.id), name: seciliHasta.name || "", species: seciliHasta.species }
    : { id: "", name: patientName || "" };
  /** Araştırma kipi: listede kedi YOK → model kartları gösterilir, kedi organ çipleri gizlenir. */
  const arastirmaKipi = !secilebilirModeller.includes("kedi");
  /** AP-B5: boş bağımlılıklı `changeOrgan` kapanışı için güncel değer. */
  const arastirmaKipiRef = useRef(arastirmaKipi);
  arastirmaKipiRef.current = arastirmaKipi;
  /** AP-B1: boş bağımlılıklı durum yoklaması (sync) için güncel model listesi. */
  const secilebilirRef = useRef(secilebilirModeller);
  secilebilirRef.current = secilebilirModeller;
  /**
   * ⚠️ ARAŞTIRMA HATTI YALNIZ KABİN KAMERASIYLA (sahip kararı #15): fantom/petri 3B konumu kabin
   * işaretine (arka duvardaki ArUco) ve ölçülmüş kabin geometrisine dayanır. Telefon kamerası o
   * çerçevenin dışındadır → konum ölçülemez. Telefonda panel görüntülenir ama seans başlatılamaz;
   * sebebi peşinen yazılır (kör "öneri gelmiyor" bekleyişi yerine).
   */
  const arastirmaMobilKapali = arastirmaKipi && !IS_WEB;
  /** Kare üstü hedef adayları + kalibrasyon alanları (status poll ve WS aynı kaynağı besler). */
  const [hedefler, setHedefler] = useState<HedefAdayi[]>([]);
  const [yontem, setYontem] = useState("");
  const [kapiEylem, setKapiEylem] = useState(""); // KD-3a: status poll'un `kapiEylem`i
  const [kapiUyari, setKapiUyari] = useState(""); // AP-B6: status poll'un `kapiUyari`ı
  /** TE-1 (Y522): `kapiEylem`in makine kodu (status) — `kamera_oynamis` kilidinde "İşaretleri denetle" çıkış düğmesi. */
  const [kapiEylemKodu, setKapiEylemKodu] = useState("");
  /** TE-1: panelden başlatılan işaret denetimi sürüyor mu / sonucu (hazırlık yeniden başlayınca temizlenir). */
  const [isaretDenetleniyor, setIsaretDenetleniyor] = useState(false);
  const [isaretSonucu, setIsaretSonucu] = useState<string | null>(null);
  /** KA KP4: kabin kamerası kare vermiyor (status poll'un `kameraKoptu`ı; ikinci kaynak WS `ai_vision`). */
  const [webKameraKoptu, setWebKameraKoptu] = useState(false);
  /** TE-16: status poll'un `izgaraDogrulanmadi`ı (WS de taşır) — her okumada yeniden (geç gelen veri). */
  const [webIzgaraDogrulanmadi, setWebIzgaraDogrulanmadi] = useState(false);
  /** TE-4 (Y521): sunucunun kayıp duraklatması (status poll'un `kayipDuraklatma`ı; null = duraklatma yok). */
  const [kayipNedeni, setKayipNedeni] = useState<string | null>(null);
  /** R4-D.10: duraklatma bu seansta bobin HİÇ sürülmeden geldi (sunucu muhasebesi) → başlık "duraklatıldı" değil nötr "bekliyor". */
  const [kayipBaslamadi, setKayipBaslamadi] = useState(false);
  /** KA KP4: kamera kopukluktan döndü → 5 sn "yeniden bağlandı" iletisi. */
  const [yenidenBaglandi, setYenidenBaglandi] = useState(false);
  const oncekiKoptuRef = useRef(false);
  /** AP-B6: son kapı nedeni (fiziksel ya da değil) — 120 sn zaman aşımı iletisi NEDENİ söyler (zamanlayıcı kapanışı için ref). */
  const sonKapiNedeniRef = useRef("");
  /** 2.4.5 #42: son okumada kabin kalibrasyonu hiç yapılmamıştı → süre sonu iletisi ışığı / yerleşimi değil onu söyler. */
  const kalibrasyonsuzRef = useRef(false);
  const [hedefEtiket, setHedefEtiket] = useState("");
  /** 2.4.5 #13 / 14 / 33: hazırlığın evresi — "araniyor" | "olculuyor" | "bulundu"; "" = sunucu söylemiyor (eski sunucu). */
  const [evre, setEvre] = useState("");
  /** T3 · Y189: backend'in ETKİN kipi (rozet bunu gösterir — panelin seçimi değil, sürülen kip). */
  const [sunucuKosulsuz, setSunucuKosulsuz] = useState(false);
  const [ozneVar, setOzneVar] = useState(false);
  /** `PEMF_PETRI_AIPRO_SURUS`: null = bilinmiyor (alan yok / durum okunamadı). */
  const [arastirmaAcik, setArastirmaAcik] = useState<boolean | null>(null);
  /** `arastirmaAiProFantomAcik` (FK1b · Y422): null = bilinmiyor (eski backend) → kart `arastirmaAcik`e düşer. */
  const [fantomAcik, setFantomAcik] = useState<boolean | null>(null);
  const [fantomEksik, setFantomEksik] = useState(false);  // UX-034: kabin kalibrasyonu kartı söyler
  const [kalibrasyonYok, setKalibrasyonYok] = useState(false);
  const [bobinAyrintisiAcik, setBobinAyrintisiAcik] = useState(false); // UX-089: biten seansın bobin satırları katlı
  const [ayarlarAcik, setAyarlarAcik] = useState(false); // hazırlıkta "Ayarları değiştir"
  const [modelKartlariAcik, setModelKartlariAcik] = useState(false); // geniş ekranda seçili modelin düğmesine basıldı
  /** Onaylanan önerinin hedefi ve dozu: seans bitince "Son seans" panelinde yazar. */
  const approvedRef = useRef<{ target?: string; doseMt: number | null; patient: AiProRun["patient"] } | null>(null);
  /** UX-036 (istem 136B G5b-3a): araştırmada örnek kararı akışın 1. adımında — seçici panelin içinde ya da AÇIK "Örneksiz devam et"
   *  kararı (denetim izi bilinçli karar olarak KALIR, yalnız öne alındı; karar verilmediyse Başlat'taki soru yedek olarak AYNEN). */
  const [orneksizKarar, setOrneksizKarar] = useState(false);
  const fantomKalinligiYokRef = useRef(false); // INC-B-12: start() kapısı (render'da güncellenir)
  const [ornekSeciciAcik, setOrnekSeciciAcik] = useState(false);
  useEffect(() => { if (patientName?.trim()) setOrneksizKarar(false); }, [patientName]); // UX-046: kabin kalibrasyonu kartı söyler (sunucu `var: false`)
  /** Y142 `PEMF_KEDI_AIPRO_SURUS`: null = bilinmiyor (alan yok / durum okunamadı) → eski davranış. */
  const [kediSurusAcik, setKediSurusAcik] = useState<boolean | null>(null);
  /** Model kurulum durumu — `GET /api/ai/hazirlik` envanterinden BİR KEZ okunur (poll YOK). */
  const [kurulum, setKurulum] = useState<Partial<Record<HedefModeli, KurulumDurumu>> | null>(null); // BG73: null = henüz okunmadı
  const [duration, setDuration] = useState(() => hafiza?.duration ?? "20"); // BG78: olmaz değer 20 sayılmaz (`sessionMinutes` → null)
  const [running, setRunning] = useState(false);
  const [localized, setLocalized] = useState(false);
  /** Sunum-katmanı XAI (2026-08-26): web yolunda güven dökümü status poll'dan gelir. */
  const [webGuvenDokumu, setWebGuvenDokumu] = useState<GuvenDokumu | null>(null);
  /**
   * B3 (siyah ekran, 2026-09-03): web'de "kedi var mı" YALNIZ WS `ai_vision`tan okunuyordu; sunucu
   * önizlemesi (eski backend) hiç `ai_vision` yayınlamadığından hazırlık şeridi backend kediyi
   * GÖRMÜŞKEN bile "Hayvan aranıyor…"da kalıyordu. /status `catDetected` zaten bunu taşıyor → ikinci kaynak.
   */
  const [webCatDetected, setWebCatDetected] = useState(false);
  /** B3: sunucu önizlemesinin bildirdiği hata (kamera açılamadı / model yüklenemedi) — kamera kutusunda. */
  const [hazirlikHata, setHazirlikHata] = useState("");
  /** INC-B-18: hazırlık hatasının SINIFI (`kamera…` → kabin kamerası kartı gizlenmez). */
  const [hazirlikHataKodu, setHazirlikHataKodu] = useState("");
  const [busy, setBusy] = useState(false);
  /**
   * 🔴 HAZIRLIK AŞAMASI (saha bildirimi 2026-08-24) — AI Pro mobilde HİÇ BAŞLAMIYORDU.
   *
   * ÖLÇÜLEN KİLİTLENME: `/ai/pro/propose` TAZE organ lokalizasyonu ister; lokalizasyon ancak bir
   * kare işlenince oluşur; kareler ise YALNIZ `running` iken akıyordu; `running` ise propose'suz
   * başlamıyordu. Döngüsel kilit. Kullanıcıya "Kamerayı hedefe doğrultup 'Yeniden konumla' ile
   * lokalizasyonu tamamlayın" deniyordu — ama o düğme yalnızca sunucuda bir bayrak set ediyor ve
   * kare akmadığı için HİÇBİR ŞEY olmuyordu. Ekran aynı hatayı tekrar tekrar gösteriyordu.
   *
   * ÇÖZÜM: seans başlamadan ÖNCE de kare akıtan bir hazırlık aşaması. Sıra sahip isteğiyle aynı:
   * kedi tespiti → organ tespiti → seçili organ için konuma göre faz/duty önerisi → onay.
   *
   * ⚠️ TIBBİ GÜVENLİK: hazırlık karesi BOBİN SÜRMEZ. Backend sürüşü yalnız onaylanmış ve
   * süre-watchdog'u olan AKTİF seansta yapar (`ai_router::ai_pro_frame` → `session_active`).
   * Hazırlık o kapıyı GEVŞETMEZ; yalnız lokalizasyonun oluşmasını sağlar.
   */
  const [hazirlik, setHazirlik] = useState(false);
  /** `/ai/pro/status` en az bir kez okundu mu — mount'taki "seans yok" varsayımını önler. */
  const [durumOkundu, setDurumOkundu] = useState(false);
  /** AP-B1: yeniden açılışta sunucu durumu YALNIZ İLK okumada benimsenir (Vazgeç sonrası gecikmiş poll hazırlığı geri açmasın). */
  const ilkDurumRef = useRef(false);
  /** AP-B1: yeniden açılışta sunucu önizlemesinin geçen süresi (ms) — hazırlık saati oradan sürer (sunucu tavanıyla aynı anda biter). */
  const hazirlikDevamMsRef = useRef(0);
  const hazirlikRef = useRef(false);
  useEffect(() => { hazirlikRef.current = hazirlik; }, [hazirlik]);
  /** 2.4.5 #51: bu kimlikle çalışan bir hazırlık ya da seans durdu mu. Hiç çalışmadıysa ve hazırlık öneriyle bittiyse «AI Pro durdu» denmez. */
  const [calisti, setCalisti] = useState(() => hafiza?.kimlik === kimlik && hafiza.calisti === true);
  // AP-B1: seçimler Kontrol belleğine (yalnız uygulama oturumu; sağlayıcı yoksa yazılmaz). Hedef ve ölçüm sahibinin kimliğiyle (#53).
  useEffect(() => {
    kontrolHafizasinaYaz(kontrolHafizasi, "aiPro", {
      hedefModeli, kosulsuz, frek, duration, organId,
      kimlik: ekranKimligiRef.current, olcumVar: olcumBizim, calisti, suren: running ? "seans" : hazirlik ? "hazirlik" : "",
    });
  }, [kontrolHafizasi, hedefModeli, kosulsuz, frek, duration, organId, kimlik, olcumBizim, calisti, running, hazirlik]);
  /** BG73: bu hazırlığın İLK ölçümü geldi mi (durum yoklaması). Gelene dek şerit "ilk ölçüm bekleniyor" der. Sayaç: hazırlık başlamadan yola
   *  çıkmış yoklamanın yanıtı önceki hazırlığa aittir, atılır (geç gelen veri). */
  const [ilkOlcum, setIlkOlcum] = useState(false);
  const hazirlikNoRef = useRef(0);
  /**
   * AI HUB'DAN GELEN ÖN-SEÇİM: araştırmacı fantom/petri ANALİZİNDEN "Bu hedefe AI Pro seansı"
   * ile geldiyse model kartı zaten seçili gelir. TEK KULLANIMLIK: uygulanınca temizlenir, yoksa
   * kullanıcının sonraki kendi seçimini her dönüşte EZERDİ.
   *
   * ⚠️ Sağlayıcı YOKSA (jest testleri, tek başına render) context varsayılanı boş dizge döndürür
   * → davranış değişmez.
   */
  const { aiProModeli: onSecim, setAiProModeli: onSecimTemizle } = useAppNav();
  useEffect(() => {
    if (!onSecim) return;
    // ⚠️ DURUM OKUNANA KADAR BEKLE: `running` mount'ta false'tur; beklemeden uygulamak, SÜREN bir
    // seansın üzerine gelindiğinde (sekme değişimi) kartı mühürlenen modelden BAŞKASINA çevirir —
    // ekran yanlış modeli seçili gösterir ve hedef değişimi backend'de 422'ye çarpar (ölçüldü).
    if (!durumOkundu) return;
    if (running || hazirlik) return;   // seans/hazırlık sürerken hedef değiştirilmez
    if ((secilebilirModeller as string[]).includes(onSecim)) setHedefModeli(onSecim as HedefModeli);
    onSecimTemizle("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSecim, running, hazirlik, durumOkundu]);
  /** Hazırlık sırasında öneri BİR KEZ istenir (kareler periyodik geliyor). */
  const oneriIstendiRef = useRef(false);
  /** WEB hazırlık: ardışık kaç status-poll'da `localized` görüldü (tek şanslı kareyi elemek). */
  const webLokalizeSayacRef = useRef(0);
  /**
   * Öneri BAŞARISIZ olursa bir sonraki denemenin en erken zamanı (ms).
   *
   * ⚠️ NEDEN GEREKLİ: efekt her yeni kareye bağlı. Başarısızlıkta bayrağı hemen sıfırlamak
   * ~kare hızında yeniden deneme (retry fırtınası) ve her denemede bir hata bildirimi demekti —
   * yani düzeltilen arızanın daha hızlı tekrarlayan hâli. Deneme aralıklı, istek SESSİZ, sebep
   * hazırlık şeridinde.
   */
  const oneriBeklemeRef = useRef(0);
  /**
   * KP-5 (ürün hatası 5): WEB öneri beklemesi DOLUNCA efekti yeniden koşturan sayaç. `localized` kararlı boolean —
   * bekleme sürerken gelen yoklama onu true yapınca sonraki yoklamalar değeri değiştirmez ve efekt bir daha KOŞMAZDI
   * (öneri bir kez düşerse 120 sn tavanına dek yeniden denenmiyordu). Zamanlayıcı bekleme bitiminde sayacı artırır.
   */
  const [oneriTekrar, setOneriTekrar] = useState(0);
  const oneriTekrarZamanRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [oneriHatasi, setOneriHatasi] = useState("");
  /** TE-9: X ile kapatılan önerinin hedef konumu (mm; bilinmiyorsa null) + hedefi — konum anlamlı değişmedikçe öneri yeniden açılmaz. */
  const kapatilanOneriRef = useRef<{ konum: [number, number, number] | null; organ: number } | null>(null);
  /** TE-9: son çizimdeki hedef konumu (efektler render SONRASI okur). */
  const sonHedefKonumRef = useRef<[number, number, number] | null>(null);
  /** INC-B-6: SON BULUNAN hedef konumu — konumlanamayan kare SİLMEZ; X ile kapatmada bu kaydedilir (yoksa KP10 kaydırması işlemezdi). */
  const sonBulunanKonumRef = useRef<[number, number, number] | null>(null);
  /** TE-9: kapatılan öneri bastırıldı → "Öneriyi göster" düğmesi. */
  const [oneriBastirildi, setOneriBastirildi] = useState(false);
  /** BG68: son öneri reddedildi → panelde "reddedildi, seans başlamadı" (yeni hazırlıkta kalkar). */
  const [oneriReddedildi, setOneriReddedildi] = useState(false);
  /** Ardışık doğrulanmış ölçüm sayacı (bkz. ARDISIK_ONAY). */
  const ardisikRef = useRef(0);
  /** F2: son SAYILAN lokalizasyon damgası — aynı damga (eko kare) yeniden sayılmaz. */
  const sonDamgaRef = useRef<number | null>(null);
  const [ardisik, setArdisik] = useState(0);
  /** Hazırlığın başladığı an — gecikmede yönlendirme ve üst sınır için. */
  const hazirlikBasRef = useRef(0);
  const [hazirlikGecen, setHazirlikGecen] = useState(0);
  // SERT ONAY KAPISI (2026-08-06): bekleyen AI önerisi + onay/red işlemi sürüyor mu.
  const [proposal, setProposal] = useState<AiProposeResponse | null>(null);
  const shownProposal = useHeldAfterPress(proposal); // onay penceresi basışla kapanınca çift basışın ikincisi panele düşmesin
  const [approvalBusy, setApprovalBusy] = useState(false);
  /** AP-B4 (tezgâh 13-11): onay penceresindeki istek hatası (yeniden hesapla / onay / başlat) — pencerenin İÇİNDE gösterilir. Genel hata
   *  balonu uygulama kökünde çizilir ve RN Modal'ın ARKASINDA kalıyordu (`dozSapmasi` görünmedi). */
  const [pencereHatasi, setPencereHatasi] = useState("");
  /** ODD B-3: açık önerinin konum ölçümü eskidi (> KONUM_ESKI_MS) — pencerede "Konumu tazele ve yeniden hesapla" görünür. */
  const [konumEski, setKonumEski] = useState(false);
  /** AP-B4: önerinin dayandığı konum ölçümünün (hazırlıkta alınan öneri) panele geliş anı — yeniden hesap aynı ölçümü kullanır; sunucu
   *  2 dk'dan eski ölçümü reddeder (önizleme durmuş olduğundan kendiliğinden tazelenmez). */
  const oneriOlcumAniRef = useRef(0);
  /** AP-B3 · AP-20: hazırlıktaki öneri isteğinin HEDEFİ (0 = otomatik). Yeniden hesap AYNI hedefle ister — sunucu tazeliği önizlemenin
   *  lokalize ettiği hedefle denetler; mühürdeki (otomatik seçilmiş) kimlikle istemek her seferinde "konumlandırılmadı" 409'u veriyordu. */
  const oneriIstekHedefRef = useRef(0);
  // Onay/red denetim izinde HANGİ HEKİM karar verdi — oturumdaki e-posta taşınır.
  const { session } = useAuth();
  // ⭐ Aktif operatör (tek makine, çoklu veteriner) — oturum e-postası DEĞİL.
  const { operatorEmail } = useOperator();

  // ── Mobil kamera state'i (web'de kullanılmaz) ──
  const [permission, requestPermission] = useCameraPermissions();
  const izin = useIzinRed();  // TEL-2: kamera reddi kalıcı kutu + [Telefon ayarlarını aç]
  const [facing, setFacing] = useState<"back" | "front">("back");
  const [mobileResult, setMobileResult] = useState<FrameResult | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const cameraRef = useRef<any>(null);
  const captureIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inFlightRef = useRef(false);
  const runningRef = useRef(false);
  useEffect(() => { runningRef.current = running; }, [running]);
  /** BG96: cihaz kilitlendi (ACİL DURDUR, kart kopması) ama sunucunun seans döngüsü henüz bitmedi — bobinler sürülemez, "sürüyor" denmez. */
  const stopping = running && snapshot?.estopMandali?.aktif === true;
  const syncRef = useRef<(() => Promise<void>) | null>(null);

  // ⚠️ ÇOK-İSTEMCİ SAHİPLİĞİ (denetim 2026-08-17). Panel `st.active`'i sahiplik sormadan benimsiyor
  // ve unmount cleanup'ında `/ai/pro/stop` gönderiyordu → AI Pro sekmesini yalnızca AÇIP kapatan
  // ikinci istemci (klinik PC'si + telefon, ya da iki veteriner) BAŞKASININ süren otonom seansını
  // kesiyordu: `_stop_session_coils(range(1,9))` koşulsuz → 7 bobin + seans iptal, iki operatöre de
  // gerekçe gösterilmeden.
  // ⚠️ AYNI CİHAZDA sekme değişiminde durdurmak KASITLI ve KORUNUYOR ("panel kapanınca backend
  // bobinleri BAŞSIZ sürmeye devam ediyordu") — bastırma YALNIZ seansı biz başlatmadıysak.
  const ownedRef = useRef(false);
  /** Süren seansı başka cihaz başlattı: sürüşü yalnız o sürdürebilir (`/ai/pro/surdur` ötekine 403 verir). */
  const [foreignSession, setForeignSession] = useState(false);
  const clientIdRef = useRef("");
  /** Onay / red isteği uçuşta mı (eşzamanlı bekçi — `approveAndStart` notu). */
  const onayAkisiRef = useRef(false);
  /** Başlatma isteği yanıtsız kalan önerinin kimliği (GK6 YENİ-C19) — yeni öneriye taşınmaz. */
  const baslatmaYanitsizRef = useRef<string | null>(null);
  useEffect(() => {
    getClientInstanceId().then((id) => { clientIdRef.current = id; }).catch(/* istanbul ignore next -- SAVUNMA: getClientInstanceId reddetmez (depo hatasında oturum-ömürlü kimlik döner) */ () => {});
  }, []);

  /**
   * MODEL KURULUM DURUMU — araştırma kartlarındaki "Model kurulu ✓" rozeti.
   *
   * ⚠️ POLL YOK: envanter taraması gerçek dosya/import kontrolü yapar (pahalı). Kart ekranı
   * açılınca BİR KEZ okunur; yanıt gelmezse rozet "okunamadı" der ve seçim ENGELLENMEZ (kapı
   * backend'de: model yüklenemezse hazırlık sınıflı hata döndürür).
   */
  useEffect(() => {
    if (!arastirmaKipi) return;   // veteriner ekranı bu isteği HİÇ atmaz
    let alive = true;
    (async () => {
      const h = await apiGet<{ moduller?: { modul?: string; hazir?: boolean }[] } | null>(
        "/ai/hazirlik",
        null,
        { silent: true },
      );
      if (!alive) return;
      if (!h || !Array.isArray(h.moduller)) { setKurulum({}); return; }
      const hazirAdlar = new Set(h.moduller.filter((m) => m?.hazir).map((m) => String(m?.modul || "")));
      const sonuc: Partial<Record<HedefModeli, KurulumDurumu>> = {};
      for (const m of secilebilirModeller) {
        sonuc[m] = MODUL_GEREKSINIMI[m].every((mod) => hazirAdlar.has(mod)) ? "hazir" : "eksik";
      }
      setKurulum(sonuc);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arastirmaKipi]);

  /** Hazırlığın kimliği istek gövdesinde (#53): sunucu konumu bu hasta + profil için saklar, başkasının önerisine vermez. */
  const kimlikAlanlari = () => ({
    patient_id: hastaRef.current.id,
    patient_name: hastaRef.current.name,
    client_mode: kullaniciKipiRef.current,
  });
  /** 2.4.5 #3: bu ekranın son başlattığı / benimsediği sunucu önizlemesi kimin içindi. Hasta sonradan değişse de «Vazgeç» bununla gider: sunucu
   *  o arada başka ekranın başlattığı hazırlığı durdurmaz. */
  const onizlemeSahibiRef = useRef<StopIdentity>({});
  const onizlemeyiBirak = (sahip: StopIdentity = onizlemeSahibiRef.current) =>
    apiPost<AiProAction | null>("/ai/pro/hazirlik/durdur", sahip, null);

  /** Hazırlık bu ekranda biter, sayaçlar sıfırlanır (sunucuya bir şey söylenmez). */
  const hazirligiKapat = useCallback(() => {
    hazirlikRef.current = false; // aynı çizimin öneri efekti de görsün
    setHazirlik(false);
    oneriIstendiRef.current = false;
    oneriBeklemeRef.current = 0;
    ardisikRef.current = 0;
    sonDamgaRef.current = null;
    webLokalizeSayacRef.current = 0;
    setArdisik(0);
    setOneriHatasi("");
  }, []);

  // Backend durumunu senkronla (özellikle süre dolup auto-stop olduğunda).
  useEffect(() => {
    let alive = true;
    const sync = async () => {
      const hazirlikNo = hazirlikNoRef.current;
      const st = await apiGet<AiProStatus | null>("/ai/pro/status", null, { silent: true });
      if (!alive || !st || hazirlikNo !== hazirlikNoRef.current) return; // BG73: yanıt önceki hazırlığın
      const active = Boolean(st.active);
      // ⚠️ `undefined` = alan YOK = sahiplik öncesi backend → ESKİ davranışı koru (sürüm kayması:
      // yeni istemci + eski backend'de bobinin başsız kalmasını engelle).
      ownedRef.current =
        st.ownerClientId === undefined
          ? active
          : active && !!st.ownerClientId && st.ownerClientId === clientIdRef.current;
      // 2.4.5 #15: her okumada yeniden (sahiplik ve kendi kimliğimiz sonradan gelir). Sahibi bilinmeyen seansı sunucu herkese sürdürtür.
      setForeignSession(active && !!st.ownerClientId && !!clientIdRef.current && st.ownerClientId !== clientIdRef.current);
      setRunning(active);
      setDurumOkundu(true);
      // AP-B1 (S-AP.1): panel sökülüp yeniden açıldı (rota / sekme değişimi) — İLK okumada sunucudaki durum benimsenir: süren seansın /
      // önizlemenin modeli; web önizlemesi sürüyorsa hazırlık kaldığı yerden (hedef, kip, geçen süre). Mobil önizleme panelin kendi kare
      // akışıdır (sunucuda `hazirlikActive` yok) — geri açılmaz.
      if (!ilkDurumRef.current) {
        ilkDurumRef.current = true;
        const surenModel = typeof st.model === "string" ? st.model : "";
        // #53: önizleme YALNIZ bu ekranınsa sürdürülür — başka hastanın / profilin ya da başka modelin önizlemesi benimsenmez (eskiden
        // veterinerde başlayan kedi hazırlığı Araştırma'da sürüyor, "Hasta: seçilmedi" diye onaya çıkıyordu).
        const onizlemeBizim =
          st.hazirlikActive === true && !yabanciHazirlikRef.current && ownsPreparation(st.hazirlikKimligi, hastaRef.current.id, kullaniciKipiRef.current) &&
          (!surenModel || surenModel === hedefModeliRef.current || (!hedefModeliRef.current && (secilebilirRef.current as string[]).includes(surenModel)));
        if ((active || onizlemeBizim) && !hedefModeliRef.current && (secilebilirRef.current as string[]).includes(surenModel)) {
          hedefModeliRef.current = surenModel as HedefModeli;
          ekranKimligiRef.current = withModel(kimlikRef.current, surenModel);
          setHedefModeli(surenModel as HedefModeli);
        }
        // #34: önceki kimliğin seansı sürüyor → bitince izi bu ekranda kalmaz.
        if (active && acilis.suren === "seans" && acilis.kimlik !== kimlikRef.current) ekranKimligiRef.current = acilis.kimlik;
        if (IS_WEB && !active && onizlemeBizim && !hazirlikRef.current) {
          if (typeof st.organId === "number") setOrganId(st.organId);
          kosulsuzRef.current = st.kosulsuz === true;
          setKosulsuz(st.kosulsuz === true);
          hazirlikDevamMsRef.current = Math.max(0, Number(st.hazirlikGecenSn) || 0) * 1000;
          oneriIstendiRef.current = false;
          onizlemeSahibiRef.current = { ...kimlikAlanlari(), model: surenModel };
          olcumuSahiplen(true);
          setHazirlik(true);
        }
      }
      // #53: bu pencerede önceki hastanın / profilin başlattığı önizleme sürüyor → BİR KEZ durdurulur. İlk okumada henüz görünmeyebilir
      // (başlatma isteği yoldaydı) → ikincisinde de bakılır. Süren önizleme başkasınınsa dokunulmaz.
      if (yabanciHazirlikRef.current > 0) {
        const suruyor = st.hazirlikActive === true;
        yabanciHazirlikRef.current = suruyor ? 0 : yabanciHazirlikRef.current - 1;
        if (suruyor && isPreparationOf(acilis.kimlik, st.hazirlikKimligi, st.model)) {
          void onizlemeyiBirak(stopIdentityOf(acilis.kimlik, st.hazirlikKimligi));
          if (sameProfile(acilis.kimlik, kimlikRef.current)) setHazirlikNotu(kesildiMetni(arastirmaKipiRef.current));
        }
      }
      // İNC A-1: bu ekranın hazırlığı sunucuda artık yok (başka ekran durdurdu, seans başlattı) ya da yerinde başkasınınki var → ekran bunu
      // öğrenir; yoksa 2 dakika «Hazırlanıyor…» yazıp konumu bulunamadı sayıyor, sonunda başkasınınkini durduruyordu. Öneri yoldayken
      // önizlemeyi panel kendisi bırakır; hata metni varsa neden odur (aşağıda).
      if (IS_WEB && hazirlikRef.current && !oneriIstendiRef.current && !st.hazirlikHata) {
        const baskasinin =
          st.hazirlikActive === true &&
          (!ownsPreparation(st.hazirlikKimligi, hastaRef.current.id, kullaniciKipiRef.current) || (!!st.model && st.model !== hedefModeliRef.current));
        if (baskasinin || (st.hazirlikActive === false && Date.now() - hazirlikBasRef.current < HAZIRLIK_SON_MS)) {
          hazirligiKapat();
          if (!active) setHazirlikNotu(i18n.t("ai.pro.hazirlikKesildi.baskaEkran"));
        }
      }
      /** #34: ne süren iş ne de ekranda duran ölçüm bu kimliğin → sunucunun önbelleği öncekinindir, yazılmaz. */
      const olcum: AiProStatus = active || hazirlikRef.current || olcumBizimRef.current ? st : {};
      setLocalized(Boolean(olcum.localized));
      setWebGuvenDokumu(olcum.guvenDokumu ?? null); // sunum-katmanı XAI (web: status poll'dan)
      setWebCatDetected(Boolean(olcum.catDetected)); // B3: hazırlık metni için ikinci kaynak
      // Araştırma hattı yalnız-ek alanları. ⚠️ Alan YOKSA eski davranış: boş liste / boş yöntem →
      // halkalar ve rozet çizilmez, kedi ekranı BİREBİR aynı kalır.
      // AP-B5: adaylar YALNIZ panelin modeline aitse (başka modelin bayat adayı seçilirse sunucu onu o modelin kurallarıyla reddederdi).
      const adayModeli = typeof olcum.targetsModel === "string" ? olcum.targetsModel : "";
      const adaylarBizim = !adayModeli || adayModeli === hedefModeliRef.current;
      setHedefler(Array.isArray(olcum.targets) && adaylarBizim ? olcum.targets : []);
      setYontem(typeof olcum.method === "string" ? olcum.method : "");
      setKapiEylem(typeof olcum.kapiEylem === "string" ? olcum.kapiEylem : "");
      setKapiUyari(typeof olcum.kapiUyari === "string" ? olcum.kapiUyari : "");
      setEvre(typeof olcum.evre === "string" ? olcum.evre : "");
      setKapiEylemKodu(typeof olcum.kapiEylemKodu === "string" ? olcum.kapiEylemKodu : ""); // TE-1: her okumada yeniden (geç gelen veri)
      setWebKameraKoptu(olcum.kameraKoptu === true); // KA KP4
      setWebIzgaraDogrulanmadi(olcum.izgaraDogrulanmadi === true); // TE-16: makullik sonucu sonradan gelir → her okumada yeniden
      // TE-4 (Y521): her okumada YENİDEN hesaplanır (duraklatma sonradan gelir / Sürdür'le kalkar — geç gelen veri).
      setKayipNedeni(st.kayipDuraklatma?.aktif === true ? String(st.kayipDuraklatma.neden || "") : null);
      setKayipBaslamadi(st.kayipDuraklatma?.surusBaslamadi === true); // R4-D.10: her okumada yeniden (kutu `aktif`e bağlı)
      const kalibrasyonsuz = isCalibrationBlock(olcum.kapiEylemKodu);
      if (kalibrasyonsuzRef.current && !kalibrasyonsuz) sonKapiNedeniRef.current = ""; // kalibrasyon yapıldı: süre sonu iletisi onu söylemez
      kalibrasyonsuzRef.current = kalibrasyonsuz;
      if (olcum.kapiEylem || olcum.kapiUyari) sonKapiNedeniRef.current = String(olcum.kapiEylem || olcum.kapiUyari);
      if (olcum.localized || olcum.catDetected || olcum.subjectDetected || olcum.method || olcum.kapiEylem || olcum.kapiUyari || olcum.kameraKoptu) setIlkOlcum(true);
      setHedefEtiket(typeof olcum.targetLabel === "string" ? olcum.targetLabel : "");
      setSunucuKosulsuz(st.kosulsuz === true);  // T3 · Y189
      setOzneVar(Boolean(olcum.subjectDetected ?? olcum.catDetected));
      setArastirmaAcik(typeof st.arastirmaAiProAcik === "boolean" ? st.arastirmaAiProAcik : null);
      setFantomAcik(typeof st.arastirmaAiProFantomAcik === "boolean" ? st.arastirmaAiProFantomAcik : null);
      setKediSurusAcik(typeof st.kediAiProSurusAcik === "boolean" ? st.kediAiProSurusAcik : null);
      // B3 (siyah ekran): sunucu önizlemesi kamera/model hatasıyla öldüyse panel bunu ÖĞRENSİN.
      // Eskiden /baslat "success" diyor, thread anında ölüyor ve panel 120 sn "Hazırlanıyor…"da
      // takılıp sonra "hayvan bulunamadı" (YANLIŞ teşhis) diyordu. ⚠️ Yalnız hata METNİ doluysa
      // (salt `hazirlikActive:false` değil): propose→/durdur→setHazirlik(false) arasındaki poll
      // ve eski backend (alan yok) yanlış tetiklemesin.
      if (IS_WEB && hazirlikRef.current && typeof st.hazirlikHata === "string" && st.hazirlikHata) {
        setHazirlik(false);
        oneriIstendiRef.current = false;
        setHazirlikHata(st.hazirlikHata);
        setHazirlikHataKodu(typeof st.hazirlikHataKodu === "string" ? st.hazirlikHataKodu : "");
        platformAlert(i18n.t("ai.pro.uyari.sunucuKamerasi"), st.hazirlikHata);
      }
      // ORTA fix: organId'yi YALNIZ aktif seansta backend'den senkronla. Seans yokken kullanıcının seçtiği
      // organ'ı 3sn'lik poll EZMESİN (kullanıcı organ seçerken seçim geri zıplıyordu).
      if (active && typeof st.organId === "number") setOrganId(st.organId);
      if (typeof st.remainingSec === "number") setRemainingSec(st.remainingSec);
    };
    syncRef.current = sync;
    sync();
    const id = setInterval(sync, 3000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  // BG96: kilit kurulunca durum olağan yoklama beklenmeden okunur; seans kapanana dek sık sorulur → yazılar durdurmayla birlikte değişir.
  useEffect(() => {
    if (!stopping) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const again = async () => {
      await syncRef.current?.(); // yanıt gelmeden yenisi sorulmaz (yavaş bilgisayarda istek birikmez)
      if (alive) timer = setTimeout(again, STOPPING_POLL_MS);
    };
    void again();
    return () => { alive = false; clearTimeout(timer); };
  }, [stopping]);

  /** Son ölçümün izi (status + /frame) silinir. Hedef adayları kalır (AP-B5) — yalnız kimlik değişince silinirler. */
  const olcumuSil = useCallback(() => {
    hazirlikNoRef.current += 1;
    setIlkOlcum(false);
    setKapiEylem("");
    setKapiEylemKodu("");
    setKapiUyari("");
    setEvre("");
    setYontem("");
    setOzneVar(false);
    setWebCatDetected(false);
    setWebKameraKoptu(false);
    setWebIzgaraDogrulanmadi(false);
    oncekiKoptuRef.current = false; // önceki hazırlığın kopukluğu silindi — "kamera yeniden bağlandı" denmez
    setMobileResult(null);
  }, []);

  /** Yeni hazırlık: öncekinin ölçümü ve iletisi silinir (BG73) — sunucu da `/hazirlik/baslat`ta kendi önbelleğini siler. */
  const hazirligaGir = useCallback(() => {
    olcumuSil();
    setHazirlikNotu(undefined);
    setOneriReddedildi(false);
    olcumuSahiplen(true);
    setHazirlik(true);
  }, [olcumuSil, olcumuSahiplen]);

  /** Sunucu önizlemesini açar ve hazırlığa girer (Başlat · X'ten sonra sürdür · Yeniden konumla). B3: komut ulaşmadıysa ya da reddedildiyse
   *  hazırlığa GİRİLMEZ, nedeni kutuya yazılır (yoksa düğme 120 sn "Hazırlanıyor…"da kalırdı). → girildi mi. */
  const onizlemeNoRef = useRef(0);
  const onizlemeBaslat = useCallback(async (): Promise<boolean> => {
    const nesil = nesilRef.current;
    const istekKimligi = ekranKimligiRef.current;
    const no = ++onizlemeNoRef.current;
    const sahip = { ...kimlikAlanlari(), model: hedefModeliRef.current };
    onizlemeSahibiRef.current = sahip;
    yabanciHazirlikRef.current = 0; // istekten ÖNCE: yoldayken okunan durumdaki önizleme artık bizimki
    let red: { durum: number; detay?: string } | null = null;
    const hz = await apiPost<AiProAction | null>(
      "/ai/pro/hazirlik/baslat",
      { organ_id: organId, client_id: clientIdRef.current, kosulsuz: kosulsuzRef.current, ...sahip, model: hedefModeliRef.current },
      null,
      { onHttpError: (durum, detay) => { red = { durum, detay }; } }
    );
    if (nesil !== nesilRef.current) {
      // Hasta / model bu arada değişti ya da vazgeçildi: açılan önizleme artık kimsenin değil → bırakılır. Panel söküldüyse sürer (AP-B1), dönüşte sahibi
      // benimser; bu arada yenisi istendiyse sunucudaki odur, dokunulmaz.
      if (hz && bagliRef.current && no === onizlemeNoRef.current) {
        void onizlemeyiBirak(sahip);
        // İNC A-2: sayacı «Vazgeç» de artırır; not yalnız hasta / model gerçekten değiştiyse.
        if (ekranKimligiRef.current !== istekKimligi) setHazirlikNotu(kesildiMetni(arastirmaKipiRef.current));
      }
      return false;
    }
    if (!hz) {
      setHazirlikHata(hazirlikRedMetni(red));
      return false;
    }
    hazirligaGir();
    if (hz.neden === "hedef_uymuyor" && typeof hz.organId === "number") { // istenen hedef bu modelde yok: sunucunun aradığı hedef gösterilir
      setOrganId(hz.organId);
      setHazirlikNotu(hz.uyari);
    }
    return true;
  }, [organId, hazirligaGir]);

  const start = useCallback(async () => {
    const nesil = nesilRef.current;
    setOneriReddedildi(false);
    kapatilanOneriRef.current = null; // TE-9: yeni hazırlık → kapatılan öneri bastırması kalkar
    sonBulunanKonumRef.current = null; // INC-B-6: önceki hazırlığın konumu bu hazırlığın kapatmasına taşınmaz
    setOneriBastirildi(false);
    // ARAŞTIRMA KAPISI 1: model seçilmeden hazırlık başlatılamaz. Backend boş `model`i "kedi"
    // sayar (eski istemci uyumu) → seçim yapılmadan başlatmak SESSİZCE kedi hattını açardı.
    /* istanbul ignore if -- ULASILAMAZ: Başlat düğmesi model seçilmeden pasif (baslatKapali aynı koşul) */
    if (arastirmaKipi && !hedefModeliRef.current) {
      platformAlert(i18n.t("ai.pro.uyari.modelSecilmedi"), i18n.t("ai.pro.uyari.modelSecilmediGovde"));
      return;
    }
    // ARAŞTIRMA KAPISI 2 (sahip kararı #15): fantom/petri konumu KABİN çerçevesinde ölçülür;
    // telefon kamerası o çerçevenin dışındadır → konum ölçülemez, öneri hiç üretilmez.
    /* istanbul ignore if -- ULASILAMAZ: mobilde araştırma kipinde Başlat düğmesi aynı koşulla pasif */
    if (arastirmaMobilKapali) {
      platformAlert(i18n.t("ai.pro.uyari.kabinKamerasi"), i18n.t("ai.pro.uyari.kabinKamerasiGovde"));
      return;
    }
    // INC-B-12 (BULGU-4, erken inceleme B:G5-AI): UX-034 fantom kalınlığı kapısı yalnız düğmedeydi — `start()` (klavye / otomasyon) da savunur.
    /* istanbul ignore if -- ULASILAMAZ: Başlat düğmesi aynı koşulla pasif (UX-034); kapı start() içinde de KALIR */
    if (fantomKalinligiYokRef.current) return;
    // BG78: olmaz süre (0, eksi, ondalık, boş, harf) sessizce 20 dakikaya dönmez — hazırlık da başlamaz (Seans ekranıyla aynı ileti).
    if (sessionMinutes(duration) === null) {
      platformAlert(i18n.t("kontrol.ekran.gecersizDeger"), `${i18n.t("kontrol.ekran.sureOlmaz")} ${arastirmaKipi ? i18n.t("kontrol.ekran.seansBaslamadiArastirma") : i18n.t("kontrol.ekran.seansBaslamadi")}`);
      return;
    }
    // DENETİM İZİ: AI Pro otonom tedavisi hiçbir hastaya BAĞLANMADAN başlatılabiliyordu —
    // seans kaydı sahipsiz kalıyor, tedavi geçmişinde hangi hayvana uygulandığı bilinmiyordu
    // (klinik izlenebilirlik). ControlScreen'deki `requirePatient` ile aynı yaklaşım: bloklamıyoruz,
    // ama BİLİNÇLİ karar hâline getiriyoruz ve hasta bilgisini backend'e taşıyoruz.
    if (!patientName?.trim() && !(arastirmaKipi && orneksizKarar)) {
      // Terminoloji (karar #12): araştırmacının önünde bir HASTA değil bir ÖRNEK vardır. Kapının
      // kendisi ve denetim izi AYNI; yalnız arayüz dili role uyar (sözlük: utils/profileTerms).
      const S = profilSozlugu({ researcher: arastirmaKipi });
      const go = await platformConfirm(
        i18n.t("ai.pro.uyari.hastasizBaslik", { tekilKisa: S.tekilKisa }),
        arastirmaKipi
          ? i18n.t("ai.pro.uyari.hastasizGovdeDeney", { belirtme: S.belirtme })
          : i18n.t("ai.pro.uyari.hastasizGovdeOtonom", { belirtme: S.belirtme }),
        S.sizBaslat
      );
      if (!go || nesil !== nesilRef.current) return; // soru açıkken hasta / profil değişti
    }
    setBusy(true);
    // Mobilde önce kamera izni iste (web'de gerek yok — sunucu kamerası).
    if (!IS_WEB) {
      if (!permission?.granted) {
        const p = await requestPermission();
        if (!p?.granted) { setBusy(false); izin.reddet("kamera"); return; }  // TEL-2: eskiden SESSİZDİ
        izin.kapat();
      }
    }
    // SERT ONAY KAPISI (2026-08-06): doğrudan başlatMIYORUZ. Önce backend'den öneri alınır
    // (donanıma dokunmaz), hekim modalda görüp onaylar, ancak sonra /start çağrılır.
    //
    // 🔴 SIRA DEĞİŞTİ (2026-08-24): mobilde ÖNCE hazırlık. Öneri taze lokalizasyon ister ve
    // lokalizasyon ancak kare akınca oluşur; doğrudan propose çağırmak "Organ henüz lokalize
    // edilmedi" hatasıyla dönüyordu ve kullanıcı o hatadan ÇIKAMIYORDU (bkz. `hazirlik`).
    // Web'de sunucu kamerası zaten sürekli kare üretir → eski davranış korunur.
    if (!IS_WEB) {
      setBusy(false);
      oneriIstendiRef.current = false;
      oneriBeklemeRef.current = 0;
      ardisikRef.current = 0;
      sonDamgaRef.current = null;   // F2: her hazırlık taze damgayla sayar
      setArdisik(0);
      setOneriHatasi("");
      await apiPost<AiProAction | null>("/ai/pro/calibrate", { client_id: clientIdRef.current }, null);  // taze lokalizasyon iste
      if (nesil === nesilRef.current) hazirligaGir();   // kareler akmaya başlar → kedi → organ → öneri (otomatik)
      return;
    }
    // 🔴 WEB KAPALI-DÖNGÜ DÜZELTMESİ (2026-08-25): eskiden web DOĞRUDAN propose çağırıyordu ve
    // "organ henüz konumlandırılmadı" (409) alıyordu — sunucu kamerası ancak SEANS sürerken
    // lokalize ediyor, seans öncesi hiçbir şey lokalize etmiyordu (telefonda 1.9.22'de çözülen
    // kapalı-döngünün web hâli). Artık web de telefondaki gibi ÖNCE hazırlık: sunucu kamerasını
    // önizlemede ısıtır (lokalize eder, bobin SÜRMEZ), organ konumlanınca öneri OTOMATİK gelir.
    setBusy(false);
    oneriIstendiRef.current = false;
    oneriBeklemeRef.current = 0;
    ardisikRef.current = 0;
    sonDamgaRef.current = null;
    webLokalizeSayacRef.current = 0;
    setArdisik(0);
    setOneriHatasi("");
    setHazirlikHata("");   // B3: yeni deneme taze
    setHazirlikHataKodu(""); // INC-B-25 DG-6: yeni deneme — eski sunucu kodu (kamera_…) sonraki istemci hatasına ait değil
    setLocalized(false);   // bayat lokalizasyondan öneri tetiklenmesin (backend cache'i de sıfırlar)
    await onizlemeBaslat();   // status /localized görününce web-öneri efekti propose'u tetikler
  }, [duration, permission, requestPermission, arastirmaKipi, arastirmaMobilKapali, patientName, orneksizKarar, hazirligaGir, onizlemeBaslat]);

  /** TE-9: öneri istemeden önce — X ile kapatılan öneri varsa ve hedef aynı, konum `ONERI_YENIDEN_ACILMA_MM`'den az değiştiyse (ya da konum
   *  bilinmiyorsa) İSTEME (true) + düğme; hedef değiştiyse / konum anlamlı değiştiyse bastırma kalkar (false → öneri kendiliğinden açılır). */
  const oneriBastirilsinMi = useCallback((): boolean => {
    if (!hazirlikRef.current) return true; // hazırlık bu çizimde kesildi (hasta değişti)
    const k = kapatilanOneriRef.current;
    if (!k) return false;
    const simdi = sonHedefKonumRef.current;
    const tasindi =
      k.organ !== organId ||
      (k.konum !== null && simdi !== null && Math.hypot(simdi[0] - k.konum[0], simdi[1] - k.konum[1], simdi[2] - k.konum[2]) >= ONERI_YENIDEN_ACILMA_MM);
    if (tasindi) {
      kapatilanOneriRef.current = null;
      setOneriBastirildi(false);
      return false;
    }
    setOneriBastirildi(true);
    return true;
  }, [organId]);

  /** TE-9: "Öneriyi göster" — bastırma kalkar, öneri taze ölçümle istenir (web: efekt yeniden koşar; mobil: sonraki kare). */
  const oneriyiGoster = useCallback(() => {
    kapatilanOneriRef.current = null;
    setOneriBastirildi(false);
    oneriIstendiRef.current = false;
    setOneriTekrar((n) => n + 1);
  }, []);

  /** KA KP10 (istem 112, tezgâh 09-12): öneri penceresi X ile kapatılınca hazırlık SÜRER — öneri gelince önizleme duruyordu, X yalnız
   *  pencereyi kapatıyor, canlı analiz / kaydırma tepkisi görülmüyordu. `start()`un sıfırlamaları (web: `/ai/pro/hazirlik/baslat`, mobil:
   *  taze lokalizasyon + kare akışı); hastasız onay sorusu YENİDEN sorulmaz (başlatırken onaylandı). Komut sunucuya ulaşmazsa hazırlığa
   *  girilmez (B3 kapısı). Kedi sürüşü kapatılmışsa pencere "Onayla" göstermez (Y142 kapısı). */
  const hazirligiSurdur = useCallback(async () => {
    const nesil = nesilRef.current;
    oneriIstendiRef.current = false;
    oneriBeklemeRef.current = 0;
    ardisikRef.current = 0;
    sonDamgaRef.current = null;
    webLokalizeSayacRef.current = 0;
    setArdisik(0);
    setOneriHatasi("");
    if (!IS_WEB) {
      await apiPost<AiProAction | null>("/ai/pro/calibrate", { client_id: clientIdRef.current }, null);
      if (nesil === nesilRef.current) hazirligaGir();
      return;
    }
    setHazirlikHata("");
    setHazirlikHataKodu(""); // INC-B-25 DG-6: yeni deneme — eski sunucu kodu (kamera_…) sonraki istemci hatasına ait değil
    setLocalized(false);
    await onizlemeBaslat();
  }, [hazirligaGir, onizlemeBaslat]);

  /** Hazırlıktaki öneri isteğinin gövdesi (telefon ve web efektleri ortak). ⚠️ Seçimler REF'ten okunur (state DEĞİL): efektlerin bağımlılık
   *  dizisi kaynak-regex kapısıdır (test_ai_pro_staged_flow.py) — modeli diziye sokmak kapıyı kırardı. */
  const oneriGovdesi = () => ({
    organ_id: organId,
    duration_minutes: sessionMinutes(duration), // null iken istek hiç gitmez (iki efektin kapısı)
    model: hedefModeliRef.current,
    // DENETİM İZİ: hangi profil bu dozu onaylattı (backend yetki VERMEZ, yalnız mühre yazar). D2.E15: hasta mühre yazılır (onay penceresi
    // gösterir, `/start` buradan okur).
    ...kimlikAlanlari(),
    // T3 · Y189: panelin kipi — önizleme konumu farklı kipte bulunduysa backend 409 (mühür karışmaz).
    kosulsuz: kosulsuzRef.current,
    // ODK8: seçilen AI Pro frekansı (mühüre yazılır)
    frek_hz: frekRef.current,
  });

  /**
   * HAZIRLIK: organ lokalize edilir edilmez öneriyi OTOMATİK iste.
   *
   * Kullanıcı hazırlığı izler ("kedi aranıyor → organ aranıyor → konumlandı") ve ayrıca bir
   * düğmeye daha basmak zorunda kalmaz. ⚠️ Öneri BİR KEZ istenir: kareler 400 ms'de bir geliyor,
   * her karede propose çağırmak sunucuyu ve onay kaydını çöpe boğardı.
   */
  useEffect(() => {
    if (IS_WEB || !hazirlik || oneriIstendiRef.current) return;
    if (!mobileResult?.detected) {
      ardisikRef.current = 0;      // ölçüm koptu → sayaç sıfırlanır (ARDIŞIK olmalı)
      sonDamgaRef.current = null;  // F2: ölçüm koptu → damga da sıfırla (sonraki taze sayar)
      setArdisik(0);
      return;
    }
    // ⚠️ ARDIŞIK DOĞRULAMA: tek bir şanslı kare tedavi parametrelerini tetiklemesin.
    // F2 (denetim 2026-08-24): sayaç yalnız YENİ LOKALİZASYONDA artar. Kareler 1,5 sn'de, sunucu
    // lokalizasyonu ≤10 sn'de bir → aynı ölçümün ekosu AYNI localizedAt'i taşır; eko'yu saymak
    // "iki tutarlı ölçüm"ü tek ölçüme indirir (sahte sertleştirme). Damga eşitse ARTIRMA — ama
    // SIFIRLAMA da yapma (streak korunur; yoksa eko'yla bölünmüş iki gerçek ölçüm asla 2'ye ulaşmaz).
    const damga = mobileResult?.localizedAt;
    if (typeof damga === "number") {
      if (damga === sonDamgaRef.current) return; // eko kare
      sonDamgaRef.current = damga;
    }
    // (damga undefined = eski backend → her detected karede say; geriye-uyum, kilitlenme yok.)
    ardisikRef.current += 1;
    setArdisik(ardisikRef.current);
    if (ardisikRef.current < ARDISIK_ONAY) return;
    if (Date.now() < oneriBeklemeRef.current) return;   // bekleme sürüyor → sessizce geç
    if (sessionMinutes(duration) === null) return; // BG78: süre düzelene dek öneri istenmez (şerit nedeni söyler)
    if (oneriBastirilsinMi()) return; // TE-9: kapatılan öneri, konum anlamlı değişmedi → kendiliğinden açılmaz
    // AP-20: hedef, bayraktan ÖNCE (test_ai_pro_staged_flow metin penceresi bekleme atamasını bayraktan sonra 1800 karakterde arar).
    oneriIstekHedefRef.current = organId;
    oneriIstendiRef.current = true;
    const nesil = nesilRef.current;
    (async () => {
      // ⚠️ SESSİZ: hata metnini biz hazırlık şeridinde gösteriyoruz. Sessiz olmasaydı her
      // başarısız denemede ekrana bir "Sunucu Hatası" bildirimi düşerdi.
      let red: { durum: number; detay?: string } | null = null;
      const prop = await apiPost<AiProposeResponse | null>(
        "/ai/pro/propose",
        oneriGovdesi(),
        null,
        { silent: true, onHttpError: (durum, detay) => { red = { durum, detay }; } }
      );
      if (nesil !== nesilRef.current) return; // hazırlık kesildi ya da hasta değişti: bu yanıt öncekinindir
      if (prop?.proposalId) {
        setOneriHatasi("");
        oneriOlcumAniRef.current = Date.now();
        setPencereHatasi("");
        setProposal(prop);
        setHazirlik(false);   // öneri hazır → hazırlık biter; kareler seans başlayınca sürer
      } else {
        // Öneri alınamadı (ör. model bu konum için sürülebilir parametre üretmedi): hazırlıkta
        // KAL ve tekrar denenebilsin — ama ARALIKLI (bkz. oneriBeklemeRef).
        setOneriHatasi(oneriRedMetni(red, i18n.t("ai.pro.hata.oneriDenenecek")));
        oneriBeklemeRef.current = Date.now() + ONERI_BEKLEME_MS;
        oneriIstendiRef.current = false;
      }
    })();
    // ⚠️ BAĞIMLILIK `mobileResult` NESNESİDİR, `.detected` DEĞİL (ölçülerek bulundu):
    // `.detected` bir boolean; `true` olduktan sonra DEĞİŞMEZ, dolayısıyla efekt bir daha
    // koşmaz, ardışık sayaç 1'de takılır ve öneri HİÇ istenmezdi — yani sertleştirme akışı
    // tamamen durdururdu. Her kare yeni bir nesne döndürdüğü için kimlik değişir ve sayaç işler.
  }, [hazirlik, mobileResult, organId, duration]);

  /**
   * WEB HAZIRLIK → öneri (2026-08-25 kapalı-döngü düzeltmesi). Sunucu kamerası önizlemede organı
   * lokalize edince (`/ai/pro/status` → `localized`) öneriyi OTOMATİK ister. Telefondaki
   * `mobileResult` yerine web `localized` state'ini izler; İKİ ardışık gözlem (webLokalizeSayacRef)
   * tek şanslı lokalizasyonu eler (mobil ARDISIK_ONAY paritesi). Öneri gelince önizleme durdurulur
   * (kamera bırakılır; `/ai/pro/start` seans loop'uyla yeniden açar).
   */
  useEffect(() => {
    if (!IS_WEB || !hazirlik || oneriIstendiRef.current || !localized) return;
    if (Date.now() < oneriBeklemeRef.current) return;   // başarısız denemeden sonra aralıklı bekle
    if (sessionMinutes(duration) === null) return; // BG78: süre düzelince efekt yeniden koşar
    if (oneriBastirilsinMi()) return; // TE-9: kapatılan öneri, konum anlamlı değişmedi → kendiliğinden açılmaz
    // ⚠️ `localized` KARARLI bir boolean (false→true bir kez değişir, sonra sabit) → efekt bir
    // kez koşar. Bu yüzden web'de sayaç-tabanlı "iki ölçüm" İŞLEMEZ (mobildeki `mobileResult`
    // her karede yeni nesne olduğu için oradaki sayaç çalışır). Sunucu önizlemesi organı güvenilir
    // lokalize eder ve propose ucu tazeliği (localized + ≤120sn) AYRICA doğrular → ilk `localized`
    // gözleminde öneri istenir (web'in ESKİ davranışı da buydu; fark: artık ÖNCE kamera ısıtılıyor).
    // AP-20: hedef, bayraktan ÖNCE (test_ai_pro_staged_flow metin penceresi bekleme atamasını bayraktan sonra 1800 karakterde arar).
    oneriIstekHedefRef.current = organId;
    oneriIstendiRef.current = true;
    const nesil = nesilRef.current;
    (async () => {
      let red: { durum: number; detay?: string } | null = null;
      const prop = await apiPost<AiProposeResponse | null>(
        "/ai/pro/propose",
        oneriGovdesi(),
        null,
        { silent: true, onHttpError: (durum, detay) => { red = { durum, detay }; } }
      );
      if (nesil !== nesilRef.current) return; // hazırlık kesildi ya da hasta değişti: bu yanıt öncekinindir
      if (prop?.proposalId) {
        setOneriHatasi("");
        await onizlemeyiBirak();
        if (nesil !== nesilRef.current) return; // önizleme bırakılırken hasta değişti: pencere eski hastanın önerisiyle açılmaz
        oneriOlcumAniRef.current = Date.now();
        setPencereHatasi("");
        setProposal(prop);
        setHazirlik(false);
      } else {
        // Model bu konum için sürülebilir parametre üretmedi (ya da anlık sunucu hıçkırığı). `localized`
        // sabit boolean olduğundan efekt kendiliğinden yeniden koşmaz → localized'ı sıfırla: sonraki 3sn'lik
        // status poll (backend cache hâlâ localized) onu tekrar true yapar ve efekt ARALIKLI (bekleme)
        // yeniden dener. (Adversaryal inceleme MINOR: mobil retry paritesi.)
        setOneriHatasi(oneriRedMetni(red, i18n.t("ai.pro.hata.oneriDeneniyor")));
        oneriBeklemeRef.current = Date.now() + ONERI_BEKLEME_MS;
        oneriIstendiRef.current = false;
        setLocalized(false);
        // KP-5: bekleme bitince efekt yeniden koşar (konum o ana dek yeniden görüldüyse öneri istenir; görülmediyse yoklama tetikler).
        if (oneriTekrarZamanRef.current) clearTimeout(oneriTekrarZamanRef.current);
        oneriTekrarZamanRef.current = setTimeout(() => setOneriTekrar((n) => n + 1), ONERI_BEKLEME_MS);
      }
    })();
  }, [hazirlik, localized, organId, duration, oneriTekrar]);

  /**
   * HAZIRLIK SAATİ — gecikmede somut yönlendirme, üst sınırda otomatik durma.
   *
   * ⚠️ Üst sınır YALNIZ hazırlığa aittir: süren bir otonom seansı KESMEZ (onun kendi
   * süre-watchdog'u var). Amaç, hayvan hiç bulunamazken kare akışının sonsuza kadar pil/ısı/veri
   * yakmasını engellemek ve operatörü çıkışsız bırakmamak.
   */
  useEffect(() => {
    if (!hazirlik) { setHazirlikGecen(0); hazirlikBasRef.current = 0; return; }
    sonKapiNedeniRef.current = ""; // AP-B6: her hazırlık kendi nedenini söyler
    kalibrasyonsuzRef.current = false;
    // AP-B1: yeniden açılışta sunucudaki önizleme ne kadar sürdüyse saat oradan sürer.
    hazirlikBasRef.current = Date.now() - hazirlikDevamMsRef.current;
    hazirlikDevamMsRef.current = 0;
    setHazirlikGecen(0);
    const id = setInterval(() => {
      const gecen = Date.now() - hazirlikBasRef.current;
      setHazirlikGecen(gecen);
      if (gecen >= HAZIRLIK_TAVAN_MS) {
        setHazirlik(false);
        oneriIstendiRef.current = false;
        ardisikRef.current = 0;
        sonDamgaRef.current = null;   // F2
        webLokalizeSayacRef.current = 0;
        if (IS_WEB) void onizlemeyiBirak();
        setOneriHatasi("");
        // AP-B6 (tezgâh 13-11): ileti model + kamera türüne göre — petri / fantom kabin kamerasında da "Hayvan … telefonu 1-2 metre"
        // diyordu. Araştırmada son kapı nedeni (varsa) ve modelin yerleşim ipucu; kedi web'de kabin (sunucu) kamerası.
        const prof = modelProfili(hedefModeliRef.current || "kedi");
        const govde = kalibrasyonsuzRef.current
          ? i18n.t("ai.pro.uyari.konumlandirmaTamamlanamadiGovdeKalibrasyon", { neden: sonKapiNedeniRef.current })
          : arastirmaKipiRef.current
          ? i18n.t("ai.pro.uyari.konumlandirmaTamamlanamadiGovdeArastirma", {
              ozne: prof.ozne,
              ozneIpucu: prof.ozneIpucu,
              neden: sonKapiNedeniRef.current ? `${sonKapiNedeniRef.current} ` : "",
            })
          : IS_WEB
            ? i18n.t("ai.pro.uyari.konumlandirmaTamamlanamadiGovdeKabin")
            : i18n.t("ai.pro.uyari.konumlandirmaTamamlanamadiGovde");
        platformAlert(i18n.t("ai.pro.uyari.konumlandirmaTamamlanamadi"), govde);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [hazirlik]);

  /** Hekim ONAYLADI → onayı işaretle, sonra mühürlenmiş parametrelerle tedaviyi başlat. */
  const approveAndStart = useCallback(async () => {
    /* istanbul ignore if -- ULASILAMAZ: öneri yalnız kimliğiyle kurulur ve onay penceresi yalnız öneri varken çizilir */
    if (!proposal?.proposalId) return;
    // Y142: sürüş kapalıyken onay seans BAŞLATMAZ — /approve ve /start GÖNDERİLMEZ (düğme zaten pasif; klavye/otomasyon yolu).
    const kapali = oneriSurusuKapali(proposal, kediSurusAcik);
    /* istanbul ignore if -- SAVUNMA: Y142 onay düğmesi sürüş kapalıyken pasif; klavye / otomasyon yolu için kalır */
    if (kapali) {
      platformAlert(i18n.t("ai.pro.uyari.surusKapali"), kapali);
      return;
    }
    // D5 (D3 devri · 2-C inc. §9 #10): `approvalBusy` düğmeyi ancak yeniden çizimde pasifler — aynı karede ikinci dokunuş
    // ikinci `/approve`u gönderiyordu (409 → gereksiz hata bildirimi + düğme ilk istek sürerken yeniden açılıyordu).
    if (onayAkisiRef.current) return;
    onayAkisiRef.current = true;
    const nesil = nesilRef.current;
    const onayKimligi = ekranKimligiRef.current;
    try {
      setApprovalBusy(true);
      setPencereHatasi("");
      // AP-B4: hata pencerenin İÇİNDE (sessiz istek + sunucunun eylem söyleyen gerekçesi) — genel balon pencerenin arkasında kalıyordu.
      let red: { durum: number; detay?: string } | null = null;
      const hataYakala = { silent: true, onHttpError: (durum: number, detay?: string) => { red = { durum, detay }; } };
      const ok = await apiPost<{ status?: string } | null>(
        "/ai/pro/approve",
        { proposal_id: proposal.proposalId, operator_email: operatorEmail || "", ...(sessionPerson ? { operator_name: sessionPerson } : {}) },
        null,
        hataYakala
      );
      if (nesil !== nesilRef.current) return;   // onay yoldayken hasta düştü (kilit): bu öneriyle seans BAŞLATILMAZ
      if (!ok) { setApprovalBusy(false); setPencereHatasi(pencereHataMetni(red)); return; }   // onay geçmediyse BAŞLATMA
      red = null;
      const res = await apiPost<AiProAction | null>(
        "/ai/pro/start",
        { proposal_id: proposal.proposalId, patient_name: patientName || "", client_id: clientIdRef.current },
        null,
        // GK6 YENİ-C17: yanıt gecikse de sunucu isteği almıştır, seans sonradan başlayabilir → "ulaşmadı, tekrar deneyin" denmez.
        // ACİL DURDUR aynı ekranda, sekmelerin üstünde; açık pencere onu örter → ileti önce pencereyi kapattırır.
        { ...hataYakala, onTimeout: () => { baslatmaYanitsizRef.current = proposal.proposalId ?? /* istanbul ignore next -- ULASILAMAZ: kimliksiz öneri işlevin başında döner */ null; red = { durum: 0, detay: i18n.t("kontrol.ekran.baslatmaYanitGecikti") }; } }
      );
      // BG67: başlatma kilide takıldıysa pencere kilidin nedenini ve yapılacağı yazar (Seans ekranıyla aynı metin), değilse sunucunun gerekçesini.
      const latch = res?.status === "success" ? null : await latchNotice();
      const eskiKimlik = nesil !== nesilRef.current;
      if (!eskiKimlik) {
        setApprovalBusy(false);
        if (res?.status !== "success") setPencereHatasi(latch ? `${latch.title}. ${latch.body}` : pencereHataMetni(red));
      }
      if (res?.status === "success") {
        if (eskiKimlik) ekranKimligiRef.current = onayKimligi; // seans önceki hastanın: durdurulabilir görünür, bitince izi silinir
        // [B1]: ownedRef'i YALNIZ backend BİZİ sahip gösteriyorsa true yap. "Already running" yanıtı
        // MEVCUT sahibi (A) döndürür → B ownedRef=false kalır ve panelini kapatınca A'nın onaylı
        // seansına /stop GÖNDERMEZ (ownedRef <3sn drift kapanır). Alan yoksa (eski backend) eski
        // davranış: başarı=sahip (sürüm-kayması geriye-uyumu).
        // ⚠️ `!!res.ownerClientId`: status-poll (satır ~199) ile AYNI formül — boş ownerClientId'yi
        // İKİSİ de "sahip değil" sayar. Aksi halde boş-owner'da start=true / poll=false ıraksar ve
        // sahibin unmount /stop'u atlanabilirdi (adversaryal kod-inceleme minor tutarlılık).
        ownedRef.current =
          res.ownerClientId === undefined
            ? true
            : !!res.ownerClientId && res.ownerClientId === clientIdRef.current;
        const { specs, hedefGosterim } = proposal;
        approvedRef.current = {
          target: hedefGosterim || (specs?.model && specs.model !== "kedi" ? specs.target_label : ORGANS.find((o) => o.id === specs?.organ_id)?.name),
          doseMt: specs?.odak?.doz_mT ?? null,
          patient: hastaRef.current.name ? { name: hastaRef.current.name, species: hastaRef.current.species } : null,
        };
        setRunning(true);
        setProposal(null);
      }
      // Başlatma başarısızsa modal AÇIK kalır: onay tüketilmiş olabilir, hekim yeni öneri alır.
    } finally {
      onayAkisiRef.current = false;
    }
  }, [proposal, operatorEmail, sessionPerson, patientName, kediSurusAcik]);

  /** ODAK (istem 45 · Y273): hekim dozu / petri kipini değiştirdi → AYNI lokalizasyonla yeni öneri (yeni mühür). Başarısızsa (ör. doz
   *  tavanın üstünde, lokalizasyon bayat) sunucunun eylem söyleyen 409 metni bildirim olarak gösterilir, eski öneri açık kalır. */
  const yenidenHesapla = useCallback(async (doz: number, kip: string, kuyu?: string, amac?: string) => {
    if (!proposal?.proposalId || onayAkisiRef.current) return;
    const nesil = nesilRef.current;
    const minutes = proposal.specs?.duration_minutes ?? sessionMinutes(duration); // mühürde yoksa (eski sunucu) kutudan
    if (minutes === null) { setPencereHatasi(i18n.t("kontrol.ekran.sureOlmaz")); return; } // BG78
    setApprovalBusy(true);
    setPencereHatasi("");
    // AP-B4: hata (ör. `dozSapmasi`) pencerenin İÇİNDE, sunucunun eylem söyleyen metniyle; ölçüm 2 dk'dan eskiyse ne yapılacağı da.
    let red: { durum: number; detay?: string } | null = null;
    try {
      const prop = await apiPost<AiProposeResponse | null>(
        "/ai/pro/propose",
        {
          // AP-20: önizlemenin lokalize ettiği hedef (otomatik öneride 0) — mühürdeki kimlik DEĞİL (tazelik o hedefle denetlenir).
          organ_id: oneriIstekHedefRef.current,
          duration_minutes: minutes,
          model: proposal.specs?.model ?? hedefModeliRef.current,
          ...kimlikAlanlari(),
          kosulsuz: kosulsuzRef.current,
          doz_mT: doz,
          odak_kip: kip,
          // ODK8: yeniden hesap AYNI frekansla (mühürdeki)
          frek_hz: proposal.specs?.odak?.frek_hz ?? frekRef.current,
          // AP-B3: onay haritasından seçilen kuyu (yalnız petri; seçilmediyse alan GÖNDERİLMEZ).
          ...(kuyu ? { kuyu } : {}),
          // IK1 · Y386: sürüş amacı (odaklı / hedefte en yüksek alan) — verilmezse (undefined) gönderilmez, sunucu odaklı sayar.
          odak_amac: amac,
        },
        null,
        { silent: true, onHttpError: (durum, detay) => { red = { durum, detay }; } }
      );
      if (nesil !== nesilRef.current) return; // pencere kimlikle birlikte kapandı
      if (prop?.proposalId) {
        setProposal(prop);
        // AP-B3: haritadan seçilen kuyu artık hedef — liste / halkalar onu seçili gösterir (mühürdeki kalıcı kimlik).
        if (kuyu && typeof prop.specs?.organ_id === "number") setOrganId(prop.specs.organ_id);
      } else {
        // ODD B-3: konumun eskidiği artık SUNUCU iletisinin başında (`konumBayat`, seçilen kuyunun adıyla) — istemci saatiyle sona
        // eklenen "pencereyi kapatıp hazırlığı yeniden başlatın" cümlesi kalktı; pencerede "Konumu tazele ve yeniden hesapla" var.
        setPencereHatasi(pencereHataMetni(red));
        if (oneriOlcumAniRef.current > 0 && Date.now() - oneriOlcumAniRef.current > KONUM_ESKI_MS) setKonumEski(true);
      }
    } finally {
      if (nesil === nesilRef.current) setApprovalBusy(false);
    }
  }, [proposal, organId, duration]);

  /** ODD B-3: pencere açıkken konum ölçümünün yaşı izlenir (önizleme durduğu için ölçüm yaşlanır; sunucu 120 sn'den eskiyle öneri vermez). */
  useEffect(() => {
    if (!proposal?.proposalId) { setKonumEski(false); return; }
    const denetle = () => setKonumEski(oneriOlcumAniRef.current > 0 && Date.now() - oneriOlcumAniRef.current > KONUM_ESKI_MS);
    denetle();
    const id = setInterval(denetle, 5000);
    return () => clearInterval(id);
  }, [proposal]);

  /** ODD B-3 (ODK-B keşfi 18-11): "Konumu tazele ve yeniden hesapla" — önizleme AYNI hedef / model / kiple kısa açılır, taze konum gelince
   *  bırakılır ve kullanıcının seçtiği doz / kip / kuyuyla yeniden öneri istenir (pencere kapanmaz, seçim kaybolmaz). Yalnız web. */
  const konumTazele = useCallback(async (doz: number, kip: string, kuyu?: string, amac?: string) => {
    if (!proposal?.proposalId || onayAkisiRef.current) return;
    setApprovalBusy(true);
    setPencereHatasi("");
    let taze = false;
    let baskasinin = false; // İNC A-1: yoklama sürerken başka ekran kendi hazırlığını başlattı → konum onun, önizleme durdurulmaz
    const nesil = nesilRef.current;
    const no = ++onizlemeNoRef.current;
    const sahip = { ...kimlikAlanlari(), model: proposal.specs?.model ?? hedefModeliRef.current };
    try {
      const hz = await apiPost<AiProAction | null>(
        "/ai/pro/hazirlik/baslat",
        {
          organ_id: oneriIstekHedefRef.current,
          client_id: clientIdRef.current,
          kosulsuz: kosulsuzRef.current,
          ...sahip,
          model: proposal.specs?.model ?? hedefModeliRef.current,
        },
        null
      );
      if (hz) {
        const bitis = Date.now() + KONUM_TAZELE_MS;
        while (!taze && !baskasinin && nesil === nesilRef.current && Date.now() < bitis) {
          await new Promise((r) => setTimeout(r, KONUM_TAZELE_ARALIK_MS));
          const st = await apiGet<AiProStatus | null>("/ai/pro/status", null, { silent: true });
          baskasinin = !ownsPreparation(st?.hazirlikKimligi, sahip.patient_id, sahip.client_mode);
          taze = !baskasinin && Boolean(st?.localized);
        }
        if (!baskasinin && no === onizlemeNoRef.current) await onizlemeyiBirak(sahip);
      }
    } finally {
      if (nesil === nesilRef.current) setApprovalBusy(false);
    }
    if (nesil !== nesilRef.current) return;
    if (!taze) {
      setPencereHatasi(i18n.t("ai.pro.onay.konumTazelenemedi"));
      return;
    }
    oneriOlcumAniRef.current = Date.now();
    setKonumEski(false);
    await yenidenHesapla(doz, kip, kuyu, amac);
  }, [proposal, yenidenHesapla]);

  /** Hekim REDDETTİ → gerekçeyle kaydet; tedavi BAŞLAMAZ. */
  const rejectProposal = useCallback(async (reason: string) => {
    /* istanbul ignore if -- ULASILAMAZ: öneri yalnız kimliğiyle kurulur ve onay penceresi yalnız öneri varken çizilir */
    if (!proposal?.proposalId) return;
    if (onayAkisiRef.current) return;   // D5: çift dokunma — gerekçe iki kez gönderilmez (yukarıdaki not)
    onayAkisiRef.current = true;
    const nesil = nesilRef.current;
    let r: { status?: string; gerekceKaydedildi?: boolean } | null;
    try {
      setApprovalBusy(true);
      r = await apiPost<{ status?: string; gerekceKaydedildi?: boolean } | null>("/ai/pro/reject",
        { proposal_id: proposal.proposalId, operator_email: operatorEmail || "", reason },
        null);
    } finally {
      onayAkisiRef.current = false;
    }
    if (nesil === nesilRef.current) {
      setApprovalBusy(false);
      setProposal(null);
      if (r) setOneriReddedildi(true); // BG68: ret sunucuya ulaştı → panel söyler (ulaşmadıysa genel hata bildirimi çıkar)
    }
    // S-F2-1.2 (2-F incelemesi · Y123 · C2-1.14): pencere "Red gerekçesi (kayda geçer)" diyor — sunucu yazamadıysa hekim bilmeli.
    if (r && r.gerekceKaydedildi === false) {
      platformAlert(i18n.t("ai.pro.uyari.gerekceKaydedilemedi"), arastirmaKipiRef.current ? i18n.t("ai.pro.uyari.gerekceKaydedilemediGovdeArastirma") : i18n.t("ai.pro.uyari.gerekceKaydedilemediGovde"));
    }
  }, [proposal, operatorEmail]);

  const stop = useCallback(async () => {
    setBusy(true);
    // apiPost hata/zaman-aşımı/non-2xx'te fallback (null) döndürür, THROW ETMEZ. Bu yüzden
    // durdurma DOĞRULANMADAN running'i false yapmak, bobinler sürerken UI'nin "durdu" göstermesine
    // yol açar. Yanıt gelmediyse durumu değiştirme (3sn status-poll gerçeği yansıtsın) + uyar.
    // D3I çapraz (C2) · Ö.4-Y8: durdurma düz-HTTP kapısına bağlanmaz.
    const res = await apiPost<AiProAction | null>("/ai/pro/stop", {}, null, { durdurma: true });
    if (res) {
      setRunning(false);
      setMobileResult(null);
    } else {
      platformAlert(i18n.t("ai.pro.uyari.durdurulamadi"), arastirmaKipiRef.current ? i18n.t("ai.pro.uyari.durdurulamadiGovdeArastirma") : i18n.t("ai.pro.uyari.durdurulamadiGovde"), { guvenlik: true });
    }
    setBusy(false);
  }, []);

  /** TE-4 (Y521): kayıp nedeniyle DURAKLATILAN sürüşü operatör onayıyla sürdür — sunucu duraklatmayı kaldırır, sürüş ancak bundan
   *  SONRAKİ yeni gözlemle ve aynı kapılarla sürer. Kabul edilmezse kutu KALIR ve operatöre söylenir. */
  const surdur = useCallback(async () => {
    setBusy(true);
    const res = await apiPost<AiProAction | null>("/ai/pro/surdur", { onay: true, client_id: clientIdRef.current }, null);
    if (res && res.status === "success") {
      setKayipNedeni(null);
    } else {
      platformAlert(i18n.t("ai.pro.uyari.surdurulemedi"), i18n.t("ai.pro.uyari.surdurulemediGovde"));
    }
    setBusy(false);
  }, []);

  const changeOrgan = useCallback(async (id: number) => {
    const onceki = organIdRef.current;
    const nesil = nesilRef.current;
    setOrganId(id);
    // DÜŞÜK fix: sessiz yutma yerine başarısızlıkta uyar (komut ulaşmadıysa kullanıcı bilsin).
    // [B1]: client_id ile → backend YABANCI (sahip dışı) istemcinin mid-seans organ değişimini
    // (onaylanmamış organa enerji) reddeder. Sahip kendi id'siyle çağırır → izin.
    // ⚠️ D1.60 (A-16, İG-6.10): seans sürerken MÜHÜRDE OLMAYAN organa geçiş backend'de 409 (yeni onay gerekir).
    // Seçim istekten ÖNCE değiştiği için red sonrası ekran yeni organı gösteriyordu (bobinler onaylı organı sürerken)
    // ve "sunucuya ulaşmadı" deniyordu. Artık her başarısızlıkta seçim GERİ alınır; HTTP reddinde sunucunun
    // gerekçesi (eylem söyler) gösterilir — genel "Sunucu Hatası" kutusu ikinci kez açılmasın diye `silent`.
    let red: { durum: number; detay?: string } | null = null;
    const res = await apiPost<AiProAction | null>(
      "/ai/pro/organ",
      { organ_id: id, client_id: clientIdRef.current, model: hedefModeliRef.current },
      null,
      { silent: true, onHttpError: (durum, detay) => { red = { durum, detay }; } }
    );
    if (!res && nesil === nesilRef.current) {
      setOrganId(onceki);
      // Araştırmada "Organ" kelimesi yanıltıcıdır (hedef bir tümör odağı / kuyudur). Ref'ten
      // okunur ki bu callback'in boş bağımlılık dizisi korunsun.
      // AP-B5: araştırma ekranında başlık HER ZAMAN "Hedef" (model henüz okunmamış olsa da) — "Organ" yanıltıcı.
      const hedefMi = arastirmaKipiRef.current || (hedefModeliRef.current && hedefModeliRef.current !== "kedi");
      const r = red as { durum: number; detay?: string } | null;
      platformAlert(
        hedefMi ? i18n.t("ai.pro.uyari.hedefDegistirilemedi") : i18n.t("ai.pro.uyari.organDegistirilemedi"),
        r ? r.detay || i18n.t("ai.pro.uyari.sunucuReddetti", { durum: r.durum }) : i18n.t("ai.pro.uyari.komutUlasmadi")
      );
    }
  }, []);

  const relocalize = useCallback(async () => {
    // Bir sonraki karede cat_organ organ-lokalizasyonunu zorla tazele (avuç-Z kalibrasyonu KALKTI). Ardından hazırlık (kare akışı) başlar.
    const nesil = nesilRef.current;
    const res = await apiPost<AiProAction | null>("/ai/pro/calibrate", { client_id: clientIdRef.current }, null);
    if (nesil !== nesilRef.current) return;
    if (!res) {
      platformAlert(i18n.t("ai.pro.uyari.yenidenKonumlanamadi"), i18n.t("ai.pro.uyari.komutUlasmadi"));
      return;
    }
    // 🔴 2026-08-24: bu düğme YALNIZ sunucuda bayrak set ediyordu. Mobilde kareler seans
    // başlamadan akmadığı için bayrağı işleyecek kare HİÇ gelmiyordu → düğme görsel olarak
    // çalışıyor ama lokalizasyon hiç olmuyordu. Üstelik kullanıcıya hata mesajında tam da bu
    // düğmeye basması söyleniyordu. Artık kare akışını da başlatır.
    if (!running) {
      oneriIstendiRef.current = false;
      if (IS_WEB) {
        // WEB: "Yeniden Konumla" sunucu-kamera önizlemesini (yoksa) başlatır → lokalize → öneri.
        // Zaten hazırlıktaysa yukarıdaki /calibrate önizlemenin yeniden-lokalize etmesini sağlar.
        webLokalizeSayacRef.current = 0;
        ardisikRef.current = 0;
        setArdisik(0);
        setHazirlikHata("");   // B3: yeni deneme taze — bayat "⚠️ …" metni kutuda kalmasın
        setHazirlikHataKodu(""); // INC-B-25 DG-6: yeni deneme — eski sunucu kodu (kamera_…) sonraki istemci hatasına ait değil
        await onizlemeBaslat(); // B3: start() ile AYNI kapı
      } else {
        hazirligaGir();
      }
    }
  }, [running, hazirligaGir, onizlemeBaslat]);

  // ── Mobil: telefon kamerasından periyodik kare yakala → /ai/ai_pro/frame ──
  useEffect(() => {
    // ⚠️ `hazirlik` ŞART: yalnız `running` iken akıtmak, propose→lokalizasyon→kare→seans
    // döngüsel kilidini yaratıyordu (bkz. `hazirlik` açıklaması).
    if (IS_WEB || (!running && !hazirlik)) return;
    const capture = async () => {
      if (inFlightRef.current || !cameraRef.current) return;
      if (!runningRef.current && !hazirlikRef.current) return;
      inFlightRef.current = true;
      const nesil = nesilRef.current;
      try {
        // ⚠️ shutterSound: false — SAHA BİLDİRİMİ (2026-08-27): AI Pro tedavi sürerken kare
        // her ~3 sn'de bir alınıyor ve sistem HER karede deklanşör sesi çalıyordu. Klinikte
        // hasta üzerinde süren bir seansta bu hem rahatsız edici hem de hayvanı ürkütür.
        // Yakalama SESSİZ olmalı: bu bir fotoğraf çekimi değil, ölçüm karesidir.
        const photo = await cameraRef.current.takePictureAsync({
          quality: 0.5, base64: true, skipProcessing: true, shutterSound: false,
        });
        if (photo?.base64) {
          const fd = new FormData();
          fd.append("image_base64", photo.base64);
          // [B1]: kare sahipliği → backend YABANCI istemcinin karesini bobin SÜRMEZ. Sahip kendi
          // id'sini taşır (start'takiyle aynı). Boşsa (id henüz yüklenmedi / hazırlık) backend
          // sahip-yokken zaten bastırmaz — güvenli.
          fd.append("client_id", clientIdRef.current);
          const ctrl = new AbortController();
          const zamanAsimi = setTimeout(() => ctrl.abort(), 15000);
          const headers: Record<string, string> = { Accept: "application/json" };
          if (serviceConfig.apiToken) headers["X-API-Key"] = serviceConfig.apiToken;
          const r = await korunanFetch(serviceConfig.apiBaseUrl + "/ai/ai_pro/frame", {
            method: "POST", body: fd, headers, signal: ctrl.signal,
          });
          clearTimeout(zamanAsimi);
          const data = await r.json();
          if (r.ok && data?.status === "success" && nesil === nesilRef.current) setMobileResult(data);
        }
      } catch {
        /* canlı modda kare hatalarını sessiz geç */
      } finally {
        inFlightRef.current = false;
      }
    };
    captureIntervalRef.current = setInterval(capture, running ? KARE_ARALIK_SEANS_MS : KARE_ARALIK_HAZIRLIK_MS);
    return () => {
      if (captureIntervalRef.current) {
        clearInterval(captureIntervalRef.current);
        captureIntervalRef.current = null;
      }
    };
  }, [running, hazirlik]);

  /**
   * HAZIRLIKTAN VAZGEÇ — şeritteki "Vazgeç" düğmesi ve sihirbazın "Geri" düğmesi AYNI eylemi
   * çağırır (iki ayrı satır-içi kopya, ikisinden birinin sessizce ayrışmasına açıktı).
   * Davranış DEĞİŞMEDİ: sayaçlar sıfırlanır, web'de sunucu önizlemesi bırakılır.
   */
  const vazgec = useCallback(() => {
    nesilRef.current += 1; // yoldaki öneri artık istenmiyor: sonradan gelirse pencere açmaz
    hazirligiKapat();
    // TE-1: istek döndürülür — "İşaretleri denetle" kameranın bırakılmasını (sunucu önizlemeyi bitirene dek) bekler.
    return IS_WEB ? onizlemeyiBirak() : Promise.resolve(null);
  }, [hazirligiKapat]);

  /** Kimlik değişti (hasta / model; profil değişince panel yeniden kurulur): süren hazırlık durur, önceki kimlikten ekranda ne varsa silinir. */
  const kimlikDegisti = useCallback(() => {
    ekranKimligiRef.current = kimlikRef.current;
    if (hazirlik) setHazirlikNotu(kesildiMetni(arastirmaKipiRef.current));
    if (hazirlik) void vazgec();
    nesilRef.current += 1;
    olcumuSil();
    olcumuSahiplen(false);
    setCalisti(false);
    setLocalized(false);
    setWebGuvenDokumu(null);
    setHedefler([]);
    setHedefEtiket("");
    setOrganId(0);
    setProposal(null);
    setApprovalBusy(false);
    setPencereHatasi("");
    setOneriHatasi("");
    setOneriReddedildi(false);
    setOneriBastirildi(false);
    kapatilanOneriRef.current = null;
    sonBulunanKonumRef.current = null;
    setHazirlikHata("");
    setHazirlikHataKodu("");
    setIsaretSonucu(null);
  }, [hazirlik, vazgec, olcumuSil, olcumuSahiplen]);
  // Süren seans hasta değişince KESİLMEZ (bobinler onaylı planla sürer, Durdur yerinde); kimliği bitince uygulanır.
  useLayoutEffect(() => {
    if (running) olcumuSahiplen(true);
    else if (ekranKimligiRef.current !== kimlik) kimlikDegisti();
  }, [kimlik, running, kimlikDegisti, olcumuSahiplen]);

  /** TE-1 (Y522, tezgâh 15-12 16:54–19:09): kamera kayınca hazırlık `kamera_oynamis` ile KİLİTLENİYORDU — işaret pozu yalnız sürüş
   *  döngüsünde tazelenir, önizleme kamerayı tuttuğu için Kabin kalibrasyonundaki "İşaretleri denetle" de meşgul dönüyordu (çıkış yolu
   *  yok). Düğme: hazırlık durur (kamera bırakılır) → sunucu kabin işaretlerinden konumu yeniden bulur (iyi poz → yazılır, kilit kalkar)
   *  → sonuç şeritte; operatör hazırlığı yeniden başlatır. Bobin SÜRMEZ. */
  const isaretDenetle = useCallback(async () => {
    setIsaretDenetleniyor(true);
    setIsaretSonucu(null);
    const durdu = vazgec();
    const nesil = nesilRef.current; // kameranın bırakılması beklenirken hasta değişirse de görülür
    await durdu;
    const r = await apiPost<{ isaret?: { gecerli?: boolean; yazildi?: boolean; eylem?: string | null; neden?: string | null } } | null>(
      "/ai/pro/kalibrasyon/isaret",
      {},
      null,
      { timeoutMs: ISARET_DENETIM_TIMEOUT_MS, silent: true },
    );
    const i = r?.isaret;
    setIsaretDenetleniyor(false);
    if (nesil !== nesilRef.current) return; // denetim sürerken hasta değişti: sonucu ve sürdürmesi yeni hastaya ait değil
    // UX-080: "İşaretleri denetle ve SÜRDÜR" — iyi poz (yazıldı ya da zaten güncel) bulunduysa hazırlık KENDİLİĞİNDEN sürer (start()
    // kapıları zaten geçilmişti; örneksiz onayı yeniden sorulmaz); bulunamadıysa neden + eylem yerinde (hazırlık durmuş kalır).
    // INC-B-19 (GY-1): `gecerli` tek başına başarı DEĞİL — sunucu `yazilamadi` (poz diske yazılamadı) ve bilinmeyen nedenlerde de gecerli
    // döner; panel sürdürüp aynı kilide dönüyordu. Sürdürme yalnız yazıldıysa ya da neden yok / "aday" (tek uyumlu poz, sonraki kare doğrular).
    if (i && (i.yazildi || (i.gecerli && (!i.neden || i.neden === "aday")))) {
      setIsaretSonucu(null);
      await hazirligiSurdur();
      return;
    }
    setIsaretSonucu(!i ? i18n.t("ai.kalibrasyon.hata") : (i.eylem ?? i18n.t("ai.kalibrasyon.hata")));
  }, [vazgec, hazirligiSurdur]);

  useEffect(() => {
    if (hazirlik) setIsaretSonucu(null); // TE-1: hazırlık yeniden başlayınca eski denetim sonucu kalmaz
  }, [hazirlik]);

  // Unmount'ta: interval'i temizle.
  // AP-B1 (S-AP.1, sahip 13 Kasım 2026 "Seans sürsün"): WEB / masaüstünde (sunucu kameralı döngü) panel sökülünce (Sensörler'e ya da
  // Kontrol'deki başka sekmeye geçiş) seans ve önizleme SÜRER — eskiden kendi seansımıza `/ai/pro/stop` gidiyordu (13-11 16:18:18 seans
  // 29 habersiz kesildi). Eski gerekçe ("başsız bobin, operatör durduramaz") kayan ACİL DURDUR her rotada çizildiği için (AppShell
  // `GlobalEmergencyStop`) geçersiz; dönüşte panel durumu sunucudan + Kontrol belleğinden geri gelir. Çıkış / profil değişimi ayrıca
  // onay ister (`useTeardownGuard`).
  // ⚠️ MOBİLDE eski kural KALIR: kare akışı bu panelin kendi zamanlayıcısıdır; panel sökülünce kare GELMEZ ve sunucu hedef kaybı
  // saymaz → bobinler son dozla seans sonuna dek sürerdi. Kendi (sahibi olduğumuz) seansımız durdurulur; başkasınınki kesilmez.
  useEffect(() => () => {
    bagliRef.current = false;
    nesilRef.current += 1;
    if (captureIntervalRef.current) clearInterval(captureIntervalRef.current);
    if (oneriTekrarZamanRef.current) clearTimeout(oneriTekrarZamanRef.current);
    if (!IS_WEB && runningRef.current && ownedRef.current) {
      apiPost<AiProAction | null>("/ai/pro/stop", {}, null, { durdurma: true }).catch(/* istanbul ignore next -- SAVUNMA: apiPost fırlatmaz (fallback döner) */ () => {});
    }
  }, []);

  // ── Görüntülenecek değerler: web = WS (aiVisionData), mobil = HTTP yanıtı ──
  // DA-20 (G5b3a-5, GEÇ GELEN VERİ): son kare bağlamda kalıcıdır, hazırlıklar arasında silinmez → hazırlık başladığı anda eldeki kare
  // ÖNCEKİ hazırlığındır; yeni kare gelene dek yok sayılır (yoksa "✓ kamera" / "Bulundu" eski kareyle yazıyor, "kamera görüntü vermiyor" hiç çıkmıyordu).
  const [kareninHazirligi, setKareninHazirligi] = useState({ hazirlik, eskiKare: undefined as typeof sonKare });
  if (kareninHazirligi.hazirlik !== hazirlik) setKareninHazirligi({ hazirlik, eskiKare: hazirlik ? sonKare : kareninHazirligi.eskiKare });
  // #34: kare başka kimliğinse (önceki hastanın / profilin son görüntüsü) hiç çizilmez.
  const v = sonKare === kareninHazirligi.eskiKare || !(hazirlik || running || olcumBizim) ? undefined : sonKare;
  // KA KP4: kabin kamerası koptuysa son kare / "Konumlandı" / güven / rozet BAYAT — gösterilmez, yerine ileti (bobinler durduruldu).
  const kameraKoptu = IS_WEB && (webKameraKoptu || (v as any)?.kameraKoptu === true);
  // B3: web hazırlıkta lokalizasyon /status'tan gelir (WS yoksa da) → şerit "konumlandı"ya geçebilsin.
  const detected =
    !kameraKoptu && (IS_WEB ? Boolean(v?.detected) || (hazirlik && localized) : Boolean(mobileResult?.detected));
  const reliability = IS_WEB ? (v as any)?.reliability : mobileResult?.reliability;
  // TE-16 (15-12 #65): ızgarası DOĞRULANMAMIŞ karede (koşulsuz makullik reddi) "✓ Bulundu %99" gösterilmez — kuyular çizilse de
  // konum doğrulanmadı; WS karesi ya da status hangisi önce gelirse (geç gelen veri) her çizimde yeniden hesaplanır. Kamera kopukken
  // `detected` zaten false (metrik "—") ve güven gizli. Telefon araştırma modeli (petri ızgarası) sürmez → yalnız web.
  const izgaraDogrulanmadi = IS_WEB && (webIzgaraDogrulanmadi || (v as any)?.izgaraDogrulanmadi === true);
  const targetX = IS_WEB ? v?.target?.x : mobileResult?.target?.x;
  const targetY = IS_WEB ? v?.target?.y : mobileResult?.target?.y;
  const targetZ = IS_WEB ? v?.target?.z : mobileResult?.target?.z;
  // R4-B.1: konumlanamayan karede sunucu hedefi (0, 0, 0) yayar — bu bir KONUM değildir (null = bilinmiyor; bastırmayı kaldırmaz). Web'de
  // karenin KENDİ `detected`'i (/status'un gecikmiş "konumlandı"sı değil), mobilde HTTP yanıtı.
  const konumBulundu = IS_WEB ? v?.detected === true : detected;
  sonHedefKonumRef.current =
    konumBulundu && typeof targetX === "number" && typeof targetY === "number" && typeof targetZ === "number"
      ? [targetX, targetY, targetZ]
      : null;
  if (sonHedefKonumRef.current) sonBulunanKonumRef.current = sonHedefKonumRef.current;
  // TE-9: bastırılmış öneride hedef konumu ANLAMLI değişince (KP10 kaydırma) web öneri efekti yeniden koşar — `localized` kararlı boolean.
  useEffect(() => {
    if (!IS_WEB || !oneriBastirildi) return;
    if (!oneriBastirilsinMi()) setOneriTekrar((n) => n + 1);
  }, [targetX, targetY, targetZ, oneriBastirildi, oneriBastirilsinMi]);
  const overlayB64 = IS_WEB ? v?.imageBase64 : mobileResult?.image_base64;
  /** BG96: hedef halkaları yalnız bir görüntünün üstünde — kare (son görüntü dahil) ya da telefonun açık kamerası; siyah kutuda çizilmez. */
  const targetsVisible = Boolean(overlayB64) || (!IS_WEB && (running || hazirlik) && permission?.granted === true);
  useEffect(() => {
    // KA KP4: kopuk → bağlı geçişinde 5 sn "yeniden bağlandı" (konum yeniden ölçülüyor)
    const once = oncekiKoptuRef.current;
    oncekiKoptuRef.current = kameraKoptu;
    if (!once || kameraKoptu) return undefined;
    setYenidenBaglandi(true);
    const z = setTimeout(() => setYenidenBaglandi(false), 5000);
    return () => clearTimeout(z);
  }, [kameraKoptu]);

  /**
   * [S7 adım 6 / aihub-2] KAMERA KUTUSU ORAN KİLİDİ.
   * Kutu SABİT rs(200) yükseklikteydi ve içerik `resizeMode="contain"` ile sığdırılıyordu:
   * canlı önizleme ile ÜZERİNE çizilen organ overlay'i farklı ölçeklerde oturuyor, işaretler
   * görüntüyle KAYIYORDU. Kutu artık karenin GERÇEK oranında açık px olarak hesaplanıyor →
   * contain ≡ cover, kayma yok. Boyut yoksa cihaz yönü varsayılanına düşer.
   */
  const [kutuW, setKutuW] = useState(0);
  const kareOran = IS_WEB
    ? kareOrani({ image_w: v?.imageW, image_h: v?.imageH }, false)
    : kareOrani(mobileResult, pencereY > pencereX);
  const kutu = kutuW > 0 ? kameraKutusu(kutuW, kareOran, pencereY, 0.5) : null;
  const perCoil: AiProCoil[] = (IS_WEB ? v?.perCoil : mobileResult?.perCoil) ?? [];
  // YS2 d (B3, YG0 25-11): seans durunca son karenin duty'leri tabloda KALMAZ — kare bağlamda kalıcı olduğundan elle Durdur'dan
  // sonra (sayfa değişse de) tablo %17–36 "sürülüyor" gösteriyordu, bobinler durmuşken. Seans sürmüyorsa tablo boş (0) satırlar.
  const tabloBobinleri: AiProCoil[] = running ? perCoil : [];
  const remaining = IS_WEB ? (v?.remainingSec ?? 0) : remainingSec;
  /** Biten seanstan ekranda kalan (hedef · güven · doz · konum · süre · bobinler); yeni hazırlık başlayınca ya da ayarlara dönülünce silinir. */
  // 2.4.5 #17: seansın hastası sunucunun canlı kaydından okunur; bu ekranda seçili olan başka olabilir (seansı başka cihaz başlattıysa).
  const livePatient = snapshot?.activeTreatment?.isActive ? liveSessionPatient(snapshot) : null;
  const { run: bitenSeans, clear: clearLastRun } = useLastRun(running, {
    patient: livePatient?.name ? { name: livePatient.name, species: livePatient.species } : approvedRef.current?.patient ?? null,
    target: approvedRef.current?.target || hedefEtiket,
    confidence: detected && !izgaraDogrulanmadi && typeof reliability === "number" ? Math.round(reliability * 100) : null,
    doseMt: approvedRef.current?.doseMt ?? null,
    position: sonHedefKonumRef.current ? { x: sonHedefKonumRef.current[0], y: sonHedefKonumRef.current[1], z: sonHedefKonumRef.current[2] } : null,
    elapsedSec: clock?.elapsedSec ?? null,
    coils: perCoil,
  });
  const lastRun = olcumBizim ? bitenSeans : null;
  useEffect(() => {
    if (hazirlik || running) setCalisti(true);
    else if (proposal) setCalisti(false);
  }, [hazirlik, running, proposal]);
  useEffect(() => {
    if (!running) approvedRef.current = null;
  }, [running]);
  useEffect(() => {
    if (hazirlik) clearLastRun();
    else setAyarlarAcik(false);
  }, [hazirlik, clearLastRun]);
  /** TE-4 (Y521): sunucunun duraklatma neden kodu → metin (bilinmeyen kod genel metne düşer; anahtarlar statik — K-3). */
  const kayipNedenMetni =
    kayipNedeni === "hedef"
      ? t("ai.pro.kayip.neden.hedef")
      : kayipNedeni === "kamera"
        ? t("ai.pro.kayip.neden.kamera")
        : kayipNedeni === "plaka"
          ? t("ai.pro.kayip.neden.plaka")
          : kayipNedeni === "yavas"
            ? t("ai.pro.kayip.neden.yavas")
            : t("ai.pro.kayip.neden.bilinmiyor");

  /**
   * HAZIRLIK AŞAMA METNİ (sahip isteği 2026-08-24: "önce kedi tespiti ardından organ tespiti").
   *
   * Üç durum AYRI şey söyler; hepsi "bulunamadı" altında birleştiğinde operatör NE YAPACAĞINI
   * bilemiyordu:
   *   · kedi yok        → kadrajda hayvan yok, kamerayı ona doğrult
   *   · kedi var, organ yok → hayvan görünüyor ama o organ (açı/okluzyon) seçilemiyor → açıyı değiştir
   *   · konumlandı      → parametreler hesaplanıyor
   */
  // B3: web'de WS karesi (yeni backend önizlemesi) VEYA /status cache'i (eski backend / WS kopuk).
  // #14 / 33: sunucu evreyi söylüyorsa o belirler (canlı kare yoklamadan önce gelir; bağlantı koptuysa son kare bayattır).
  const evreAktif: string = hazirlik ? (IS_WEB ? (wsConnected && (v as any)?.evre) || evre : mobileResult?.evre) || "" : "";
  const catDetected = evreAktif
    ? evreAktif !== "araniyor"
    : IS_WEB
      ? Boolean((v as any)?.catDetected) || webCatDetected
      : Boolean(mobileResult?.catDetected);
  /** Kadrajda hayvan / plaka / fantom GÖRÜLDÜ mü (konumu ölçülmemiş olabilir). */
  const ozneGorunuyor = evreAktif ? catDetected : ozneVar || catDetected;
  /** Sunum-katmanı XAI (2026-08-26): web = status poll'dan, mobil = /frame yanıtından. */
  const guvenDokumu: GuvenDokumu | null = (IS_WEB ? webGuvenDokumu : mobileResult?.guvenDokumu) ?? null;
  const organAdi = ORGANS.find((o) => o.id === organId)?.name ?? "";
  /** Güven yüzdesi — ⚠️ eşik 0,3 olduğu için "konumlandı" %30 da olabilir; operatör SAYIYI görmeli. Güven gelmediyse 0: satırlar yüzde yazmaz. */
  const guvenYuzde = Math.round((Number(reliability) || 0) * 100);
  const dusukGuven = detected && (Number(reliability) || 0) < DUSUK_GUVEN;
  /** Gecikmede SOMUT yönlendirme (yalnız "tekrar deneyin" demek işe yaramaz). */
  // AP-B6: ipucu kameraya / modele göre — kedi + telefon (mesafe, ışık), kedi + kabin (sunucu) kamerası, araştırma (kabin kamerası).
  const gecikmeIpucu =
    hazirlik && hazirlikGecen >= HAZIRLIK_UYARI_MS
      ? arastirmaKipi
        ? hedefModeli === "petri"
          ? t("ai.pro.gecikmeIpucuPetri")
          : t("ai.pro.gecikmeIpucuArastirma")
        : IS_WEB
          ? t("ai.pro.gecikmeIpucuKabin")
          : t("ai.pro.gecikmeIpucu")
      : "";
  const kameraSozu = aramaSozu(t, IS_WEB);
  const asamaMetni = !hazirlik
    ? ""
    : detected
      // B3: web'de ardisik sayaci HİÇ artmaz (mobil efekti); detected artık hazırlıkta web'de de true
      // olabildiğinden şerit "doğrulanıyor (0/2) · ikinci ölçüm bekleniyor…" derdi — oysa web öneriyi ilk
      // localized anında zaten ister. (Yorumda anahtar çağrısı YOK: test_ai_pro_staged_flow kaynak-regex kapısı
      // bu bloktaki aşama anahtarı çağrılarını asama sayar — tam 4 olmalı.)
      ? (!IS_WEB && ardisik < ARDISIK_ONAY)
        ? t("ai.pro.asama.dogrulaniyor", { organAdi, ardisik, onay: ARDISIK_ONAY })
        : guvenYuzde > 0
          ? t("ai.pro.asama.konumlandi", { organAdi, guvenYuzde, sinirda: dusukGuven ? t("ai.pro.asama.sinirda") : "" })
          : t("ai.pro.konumlandiYuzdesiz", { ad: organAdi })
      : catDetected
        ? t("ai.pro.asama.hayvanGorunuyor", { organAdi, gecikmeIpucu, yap: kameraSozu.don })
        : t("ai.pro.asama.hayvanAraniyor", { gecikmeIpucu, yap: kameraSozu.ara });

  // ── ARAŞTIRMA SUNUMU (kedi hattı yukarıda BİREBİR korunur) ────────────────────────────────
  const modelProf = modelProfili(hedefModeli || "kedi");
  /** Kare üstü hedef adayları: seans/önizleme WS'i (taze) yoksa status poll'u. */
  const hedefAdaylari: HedefAdayi[] = (IS_WEB && v?.targets?.length ? v.targets : hedefler) as HedefAdayi[];
  const yontemAktif = (IS_WEB && v?.method ? v.method : yontem) || "";
  /** KD-3a: kapının FİZİKSEL eylemi — web WS karesi (taze) varsa ondan, yoksa status poll'dan; mobilde /frame yanıtı. */
  const kapiEylemAktif =
    (IS_WEB
      ? typeof v?.kapiEylem === "string" && v?.method
        ? v.kapiEylem
        : kapiEylem
      : typeof mobileResult?.kapiEylem === "string"
        ? mobileResult.kapiEylem
        : kapiEylem) || "";
  /** 2.4.5 #42: kabin kalibrasyonu yok / bozuk / başka kameranın (kedide de) → tek neden budur; kullanıcı ışıkla ya da yerleştirmeyle düzeltemez, öteki öneriler
   *  yazılmaz. Durum yoklamasından okunur: kalibrasyon yapılınca kendiliğinden kalkar. */
  const kalibrasyonNedeni = hazirlik && isCalibrationBlock(kapiEylemKodu) ? kapiEylem : "";
  /** UX-046 (istem 136B G5b-3a): kalibrasyonsuz + görüntüsüz kamerada 50 sn "kamera açılıyor… görüntü bekleniyor" + "fantom bulunamadı:
   *  numuneyi ortaya düz yerleştirin" — yanlış yere yönlendiriyordu, kalibrasyon yokluğu söylenmiyordu. Artık asıl neden söylenir ve
   *  numune ipucu bastırılır. WS kopukken "kamera görüntü vermiyor" DENMEZ (kamera sağlam olabilir). */
  const kameraKareYok = arastirmaKipi && IS_WEB && hazirlik && !overlayB64 && !!wsConnected && hazirlikGecen >= KAMERA_KARE_YOK_MS;
  /** INC-B-18 (erken inceleme B:G5b-3a, Y650): kamera kare vermiyor / koptu / hazırlık kamera hatasıyla durdu → AI Pro'daki kabin kamerası
   *  kartı (UX-088 özet) GİZLENMEZ — iletiler kullanıcıyı onun «Kameraları tara»sına yönlendiriyor. Sorun görüldükten sonra kamera yeniden
   *  kare verene dek açık kalır (ileti "hazırlığı durdurup … tara" der; durdurunca `kameraKareYok` düşer). GEÇ GELEN VERİ: her çizimde. */
  // INC-B-28 (1) (R4a-8 X-2, Y665): kapı "seçili kamera kalibrasyonun kamerası değil" derken (yanlış kamera kare veriyor — üç tetik çalışmaz)
  // şerit "kalibrasyon yapılan kabin kamerasını seçin" der → kart görünür (seçim başka yerde yalnız sihirbazın 1. adımında).
  const kameraSorunuSimdi =
    kameraKareYok ||
    kameraKoptu ||
    (!!hazirlikHata && hazirlikHataKodu.startsWith("kamera")) ||
    kapiEylemKodu === "kalibrasyon_kamera_farkli";
  const [kameraSorunuGoruldu, setKameraSorunuGoruldu] = useState(false);
  useEffect(() => {
    if (kameraSorunuSimdi) setKameraSorunuGoruldu(true);
  }, [kameraSorunuSimdi]);
  useEffect(() => {
    if (overlayB64) setKameraSorunuGoruldu(false);
  }, [overlayB64]);
  // kalibrasyon kartı yalnız araştırmada çizilir → `kalibrasyonYok` kedide hiç kurulmaz
  const yonlendirmeEngeli = kameraKareYok || kalibrasyonYok;
  /** BG73: yeni hazırlığın ilk ölçümü (kamera açılışı + ilk konumlama, 4–10 sn) gelmedi → "aranıyor" / eski ileti değil "ilk ölçüm bekleniyor". */
  const ilkOlcumBekleniyor = hazirlik && !ilkOlcum && !overlayB64 && !mobileResult && hazirlikGecen < OZNE_IPUCU_MS;
  /** BG78: kutudaki olmaz sürenin nedeni (kutunun altında; konum bulunduysa hazırlık şeridinde de). Seans sürerken kutu kilitli → yazılmaz. */
  const durationError = !running && sessionMinutes(duration) === null ? t("kontrol.ekran.sureOlmaz") : null;
  /** Şerit metni: araştırmada özneyi/hedefi model adıyla söyler. */
  const seritMetni = !hazirlik
    ? ""
    : ilkOlcumBekleniyor
    ? t("ai.pro.ilkOlcumBekleniyor")
    : arastirmaKipi
      ? sentenceCase(asamaMetniArastirma({
          ozne: modelProf.ozne,
          ozneIpucu: hazirlikGecen >= OZNE_IPUCU_MS && !yonlendirmeEngeli ? modelProf.ozneIpucu : "",
          hedefEtiketi: modelProf.hedefEtiketi,
          hedefEtiketiKucuk: modelProf.hedefEtiketiKucuk,
          ozneVar: ozneGorunuyor,
          localized: detected,
          hedefSayisi: hedefAdaylari.length,
          yontem: yontemAktif,
          kapiEylem: kapiEylemAktif,
          kapiEylemKodu,
          kapiUyari: hazirlik ? kapiUyari : "",
          guvenYuzde,
          gecikmeIpucu: yonlendirmeEngeli ? "" : gecikmeIpucu,
        }))
      : asamaMetni;
  /** Seans ya da hazırlık sürerken model değiştirilemez (backend de 409 döndürür). */
  // INC-B-19 (PUI-03): işaret denetimi (≤ 30 sn) sürerken hazırlık durmuştur — model / kalibrasyon / Başlat açık kalıp sürdürmeyle yarışıyordu.
  const modelKilitli = running || hazirlik || isaretDenetleniyor;
  /**
   * BAŞLAT KAPISI — düğme pasifse SEBEBİ erişilebilirlik ipucunda söylenir. `start()` içindeki
   * kapılar KALDIRILMADI: düğme pasif olsa da (klavye/otomasyon) çağrı gelebilir.
   */
  // UX-034: fantom kalınlığı girilmeden "Hazırlığı Başlat" PASİF — eskiden hazırlık 120 sn sonra nedeni yazıyordu.
  const fantomKalinligiYok = arastirmaKipi && hedefModeli === "fantom" && fantomEksik;
  fantomKalinligiYokRef.current = fantomKalinligiYok;
  /** Y142: kedi panelinde sürüş KAPALI (durum ucu söyledi) → başlatma düğmesi yalnız analiz + öneri yapar ve bunu SÖYLER. */
  const kediSurusKapali = !arastirmaKipi && kediSurusAcik === false;
  /** 2.4.5 #9 · YE-3: cihaz kilitliyken ya da kart takılı değilken Başlat ve «Onayla ve Başlat» sönük (karar her çizimde canlı durumdan). Yalnız analiz yapan düğme, «Hazırlığı
   *  durdur» ve Durdur kilide bağlanmaz. */
  const startLock = startLockReason(snapshot?.estopMandali) ?? boardMissingReason(snapshot, { wsConnected: wsConnected !== false, haveRealData });
  const locked = startLock !== null && !kediSurusKapali;
  const baslatKapali = !running && (arastirmaMobilKapali || locked || (arastirmaKipi && !hedefModeli) || fantomKalinligiYok);
  /** Hazırlığın TEK çıkışı (UX-084): ana düğme "Hazırlığı durdur" olur; kedide de (eskiden pasif görünümlü "Hazırlanıyor…" düğmesi basınca
   *  hazırlığı YENİDEN başlatıyordu, çıkış şeritteki küçük "Vazgeç"ti). HİÇ kilitlenmez (Y47: kilit yalnız başlatma yönünde — hazırlık sürerken
   *  kart yoklaması `fantomEksik`'i sonradan getirse de durdurulabilir). Çalışırken "Durdur" da kilitlenmez: `busy` (kendi `/ai/pro/stop` isteği
   *  askıda, ≤ 8 sn) yalnız görünümdür (GI3 GB-B5 · D1.82 — idempotent STOP). */
  const hazirlikCikisi = hazirlik && !running;
  /** Y839: yalnız YENİ başlatmanın kilidi (hedef + rol). Durdur, «Hazırlığı durdur», Sürdür ve süren seansın düğmeleri buna bağlanmaz. */
  const lockOf = useLock();
  const accessLock = lockOf({ ...(hedefModeli ? aiProAsk(hedefModeli) : null), permission: "aipro.start" });
  const modelLocks = Object.fromEntries(secilebilirModeller.map((m) => [m, lockOf(aiProAsk(m))]));
  const ornekSozluk = profilSozlugu({ researcher: arastirmaKipi }); // UX-036
  const baslatKapaliNedeni = arastirmaMobilKapali
    ? t("ai.pro.baslatKapali.mobil")
    : locked
    ? startLock
    : fantomKalinligiYok
      ? t("ai.pro.baslatKapali.fantomKalinligi")
      : t("ai.pro.baslatKapali.modelYok");

  /** Ekranın o anki işi: ayar · hazırlık · süren seans · biten seans. Yan panel ve soldaki bölümler buna göre çizilir. */
  const mode = running ? "running" : hazirlik ? "preparing" : lastRun ? "finished" : "setup";
  const step: AiProStep = proposal ? 3 : hazirlik || isaretDenetleniyor ? 2 : 1;
  const wide = contentWidth >= SIDE_BY_SIDE_MIN;
  const measuring = hazirlik || running;
  const cabinModel = arastirmaKipi && (hedefModeli === "petri" || hedefModeli === "fantom");
  const cabinCamera = kabinKamerasiKullanilir();
  // `targetLabel` kayda giden VERİdir ("Kuyu B5"); ekranda sunucunun istek dilindeki gösterim adı yazar ("Well B5").
  // #13: seans ONAYLANAN hedefle sürer; sunucu ilk ölçüme dek önceki hedefin adını ya da "" yollayabilir ("" → seçilen hedef).
  const labelledTarget = hedefAdaylari.find((h) => (hedefEtiket ? h.label === hedefEtiket : h.id === organId));
  const targetName = arastirmaKipi
    ? (running && approvedRef.current?.target) || labelledTarget?.etiketGosterim || hedefEtiket || labelledTarget?.label || modelProf.hedefEtiketi
    : organAdi;
  /** Seansın saati üst çubuk ve seans kartıyla AYNI (`useSessionClock`): duraklarken 1–2 sn ayrı düşmez. Yoksa canlı yayının kalanı. */
  const timeLeft = clock?.remainingSec ?? remaining;

  /** Hazırlıkta durumun yanında operatörden İŞ isteyen ya da önerinin gelmesini engelleyen neden var mı → uyarı şeridi (yoksa görüntünün başlığı). */
  const markerMissing =
    arastirmaKipi && ozneGorunuyor && hedefAdaylari.length > 0 && !!yontemAktif && yontemAktif !== "aruco_pnp" && yontemAktif !== "sabit_duzlem";
  const barText = kalibrasyonNedeni || (detected && durationError) || oneriHatasi || seritMetni;
  const needsAction =
    hazirlik &&
    (kalibrasyonNedeni
      ? true
      : detected
      ? !!durationError || !!oneriHatasi || dusukGuven
      : !!oneriHatasi || !!kapiUyari || !!kapiEylemAktif || kapiEylemKodu === "kamera_oynamis" || markerMissing || !!gecikmeIpucu);
  const canCheckMarkers = hazirlik && IS_WEB && kapiEylemKodu === "kamera_oynamis";
  const canRetryGate = hazirlikCikisi && arastirmaKipi && !!kapiUyari && !detected;

  const cameraStatus = running
    ? kameraKoptu
      ? ""
      : izgaraDogrulanmadi
        ? t("ai.pro.kamera.konumDogrulanmadi", { ad: targetName })
        : detected
          ? guvenYuzde > 0
            ? t("ai.pro.kamera.hedefGorunuyor", { ad: targetName, guven: guvenYuzde })
            : t("ai.pro.kamera.hedefGorunuyorYuzdesiz", { ad: targetName })
          : overlayB64
            ? t("ai.pro.kamera.hedefGorunmuyor", { ad: targetName })
            : ""
    : hazirlik
      ? needsAction ? "" : barText
      : overlayB64
        ? calisti ? t("ai.pro.kamera.sonGoruntu") : t("ai.pro.kamera.sonGoruntuSeanssiz")
        : !arastirmaKipi
          ? t("ai.pro.kamera.hedef", { ad: organAdi })
          : hedefModeli
            ? t("ai.pro.kamera.modelSecildi", { ad: modelProf.baslik })
            : "";
  const cameraStatusId = hazirlik ? "aipro-hazirlik-metni" : !running && overlayB64 ? "aipro-son-goruntu" : "aipro-goruntu-durumu";
  /** Boştaki görüntü kutusu telefonda ve model seçilmeden çizilmez: ayarlar ilk ekranda kalır. */
  const cameraVisible = running || hazirlik || !!overlayB64 || !!hazirlikHata || (!phone && (!arastirmaKipi || !!hedefModeli));

  const settingsOpen = mode === "setup" || (mode === "preparing" && (ayarlarAcik || durationError !== null));

  const steps = mode === "setup" || mode === "preparing" ? <AiProSteps current={step} /> : null;

  /** UX-036: ÖRNEK — araştırmada akışın 1. adımı (eskiden "örnek seçilmedi" sorusu Başlat'ta, seçici sayfanın en üstündeydi). Örnek
   *  seçiliyse satır yok (sayfa üstündeki "Örnek / Denek: X" şeridi AYNEN). */
  const sampleStep =
    arastirmaKipi && !running && !patientName?.trim() ? (
      ornekSeciciAcik ? (
        <Panel title={ornekSozluk.secKisa} testID="aipro-ornek-adimi">
          <OrnekSecici onKapat={() => setOrnekSeciciAcik(false)} />
        </Panel>
      ) : (
        <Notice
          title={ornekSozluk.secKisa}
          text={orneksizKarar ? t("ai.pro.orneksizKarar") : ornekSozluk.uyari}
          testID="aipro-ornek-adimi"
          action={
            <View style={s.buttons} testID={orneksizKarar ? "aipro-orneksiz-karar" : undefined}>
              <Button variant="secondary" label={ornekSozluk.secKisa} onPress={() => setOrnekSeciciAcik(true)} testID="aipro-ornek-sec" />
              {orneksizKarar ? null : (
                <Button variant="ghost" label={t("ai.pro.orneksizDevam")} onPress={() => setOrneksizKarar(true)} testID="aipro-orneksiz-devam" />
              )}
            </View>
          }
        />
      )
    ) : null;

  const modelProps = {
    modeller: secilebilirModeller,
    secili: hedefModeli,
    kilitli: modelKilitli,
    kilitNedeni: t("ai.pro.modelKilitli"),
    kurulum,
    locks: modelLocks,
    arastirmaAcik,
    fantomAcik,
  };
  const modelChosen = arastirmaKipi && !!hedefModeli;
  /** Geniş ekranda seçilen model yan panelde tek düğmeye iner; basınca kartlar yeniden açılır. Telefonda kartlar açık kalır. */
  const modelCards = mode === "setup" && arastirmaKipi && (!wide || !hedefModeli || modelKartlariAcik);
  const modelButton = modelChosen && !modelCards && (mode === "setup" || mode === "preparing");
  const chooseModel = (m: HedefModeli) => {
    setHedefModeli(m);
    setModelKartlariAcik(false);
  };

  const conditionBar =
    cabinModel && (mode === "setup" || mode === "preparing") ? (
      <KosulSecici kosulsuz={kosulsuz} onDegis={setKosulsuz} kilitli={modelKilitli} testID="ai-pro-kosul" />
    ) : null;
  const unconditionalNotice =
    arastirmaKipi && sunucuKosulsuz && (hazirlik || running) ? (
      <Notice tone="warn" text={t("ai.pro.kosulsuzEtkin")} testID="ai-pro-kosulsuz-rozeti" />
    ) : null;

  const emptyCamera = hazirlikHata
    ? { icon: TriangleAlert, title: "", text: hazirlikHata, warn: true }
    : running || hazirlik
      ? !IS_WEB
        ? { icon: Camera, title: "", text: t("ai.pro.kamera.izinBekleniyor"), warn: false }
        : running
          ? { icon: Camera, title: "", text: t("ai.pro.kamera.goruntuBekleniyor"), warn: false }
          : kameraKareYok
            ? { icon: TriangleAlert, title: "", text: t("ai.pro.kamera.goruntuYok"), warn: true }
            : { icon: Camera, title: "", text: t("ai.pro.kamera.sunucuAciliyor"), warn: false }
      : {
          icon: Camera,
          title: calisti ? t("ai.pro.kamera.durdu") : t("ai.pro.kamera.kapali"),
          text: arastirmaKipi ? t("ai.pro.kamera.hazirlikIpucu") : t("ai.pro.kamera.baslatIpucu"),
          warn: false,
        };
  const liveCamera = !IS_WEB && (running || hazirlik) && permission?.granted === true;
  const hasImage = liveCamera || (IS_WEB && !!overlayB64);
  const EmptyIcon = emptyCamera.icon;

  /** T3 · Y190: kabin kamerası seçimi burada (Ayarlar'dan kalktı) — bu makinede; hazırlık / seans kamerayı tutarken kilitli.
   *  Hedef seçilirken seçili kamera tek satırda durur; model seçilince (UX-088) yalnız sorun varken çizilir. INC-B-18: sorun varken (ya da
   *  görüldüyse, kamera yeniden kare verene dek) her durumda görünür. */
  const cameraProblem = kameraSorunuSimdi || kameraSorunuGoruldu;
  const cameraRowQuiet = arastirmaKipi ? !!hedefModeli : mode !== "setup";
  const cameraRow = cabinCamera && (mode === "setup" || mode === "preparing" || cameraProblem);
  /** KD · Y260: kabin kalibrasyonu (sabit düzlem) — araştırmada, HER platformda (kare arka uçtaki kabin kamerasından gelir); hazırlık sürerken
   *  kilitli (sunucu da 409 verir). Petri / fantom sürüşü geçerli kalibrasyon olmadan başlamaz (Y259). */
  const calibrationRow = arastirmaKipi && (mode === "setup" || mode === "preparing");
  /** Kart aşağıda üç ayrı yerde durabilir; yer değişince yazılanlar burada kalır. Kart kalkınca (seans) yenisi verilir. */
  const calibrationDraft = useMemo<CalibrationDraft | undefined>(() => (calibrationRow ? new Map() : undefined), [calibrationRow]);
  /** Geniş ekranda kalibrasyon satırı görüntü panelinin altlığıdır; görüntü yokken (model seçilmedi) kamera satırıyla aynı çerçevede durur. */
  const calibrationInFooter = wide && calibrationRow && cameraVisible;
  const cabinGroup = wide && calibrationRow && !cameraVisible;
  /** Kedide kalibrasyon satırı yok: hedef seçilirken görüntü panelinin altlığı kamera satırıdır (tasarım s. 27). */
  const cameraInFooter = wide && cameraVisible && cameraRow && !arastirmaKipi && mode === "setup";
  const cameraCard = cameraRow ? (
    <CabinCameraCard kilitli={modelKilitli} ozet={cameraRowQuiet} satir cercevesiz={cabinGroup || cameraInFooter} sorun={cameraProblem} />
  ) : null;
  const calibrationCard = calibrationRow ? (
    <CabinCalibrationCard
      model={hedefModeli === "fantom" ? "fantom" : "petri"}
      cercevesiz={calibrationInFooter || cabinGroup}
      draft={calibrationDraft}
      kilitli={modelKilitli}
      onFantomEksik={setFantomEksik}
      onKalibrasyonYok={setKalibrasyonYok}
      kameraOynamis={hazirlik && kapiEylemKodu === "kamera_oynamis"}
    />
  ) : null;
  const cabinPanel = cabinGroup ? (
    <Panel flush testID="ai-pro-kabin">
      {cameraCard}
      {cameraCard ? <View style={s.divider} /> : null}
      {calibrationCard}
    </Panel>
  ) : cameraInFooter ? null : (
    cameraCard
  );

  /** Görüntünün durumu: geniş ekranda başlığın sağında, telefonda başlığın altında tam satır (yanında sıkışıp dört satıra iniyordu). */
  const cameraStatusText = cameraStatus ? (
    <View style={s.statusBox} testID={hazirlik ? "aipro-hazirlik-metin-kap" : undefined}>
      <Text style={[s.status, hazirlik && s.statusBusy, running && detected && !izgaraDogrulanmadi && s.statusSeen]} testID={cameraStatusId} accessibilityLiveRegion="polite">{cameraStatus}</Text>
    </View>
  ) : undefined;

  /** Kamera görüntüsü: web = sunucudan (Image), telefon = kendi kamerası (CameraView). */
  const cameraPanel = cameraVisible ? (
    <Panel
      title={IS_WEB ? t("ai.pro.kamera.baslik") : t("ai.pro.kamera.baslikTelefon")}
      action={phone ? undefined : cameraStatusText}
      flush
      testID="ai-pro-goruntu-paneli"
    >
      <View style={s.cameraBody}>
        {phone && cameraStatusText ? <View style={s.statusRow}>{cameraStatusText}</View> : null}
        {kameraKoptu ? (
          <Notice tone="danger" text={t("ai.pro.kamera.koptu")} testID="aipro-kamera-koptu" />
        ) : yenidenBaglandi ? (
          <Notice tone="good" text={t("ai.pro.kamera.yenidenBaglandi")} testID="aipro-kamera-yeniden-baglandi" />
        ) : null}
        {/* TG 12: genişlik DIŞ kaptan ölçülür (kutu kendi genişliğini değiştirir; kendini ölçse ölç → daralt → ölç döngüsü kurulurdu) ve her
            yerleşimde yenilenir — eskiden yalnız ilk ölçü tutuluyor, telefon yan çevrilince ya da pencere değişince kutu eski boyda kalıyordu. */}
        <View testID="ai-pro-kamera-alani" style={[s.cameraArea, hasImage && s.cameraBack]} onLayout={(e) => setKutuW(Math.round(e.nativeEvent.layout.width))}>
          <View
            testID="ai-pro-kamera-kutusu"
            style={[s.cameraBox, hasImage ? s.cameraImage : [s.cameraEmpty, wide && s.cameraEmptyWide], kutu && (hasImage || measuring) && { width: kutu.width, height: kutu.height }]}
          >
            {liveCamera ? (
              // ⚠️ Kamera HAZIRLIKTA da çizilir (2026-08-24): yalnız `running` iken monte edilseydi hazırlıkta `cameraRef.current` null kalır, kare hiç
              // çekilemez ve lokalizasyon oluşmazdı.
              <CameraView ref={cameraRef} style={s.image} facing={facing} />
            ) : null}
            {overlayB64 && hasImage ? (
              <Image source={{ uri: `data:image/jpeg;base64,${overlayB64}` }} style={liveCamera ? s.imageOver : s.image} resizeMode="contain" />
            ) : null}
            {liveCamera ? (
              <Pressable
                style={s.flip}
                onPress={() => setFacing((f) => (f === "back" ? "front" : "back"))}
                accessibilityRole="button"
                accessibilityLabel={t("ai.pro.kamera.cevirEtiketi")}
              >
                <SwitchCamera color={colors.text} size={s.icon.width} />
              </Pressable>
            ) : null}
            {hasImage ? null : (
              <View style={s.empty} accessibilityRole={emptyCamera.warn ? "alert" : undefined}>
                <EmptyIcon color={emptyCamera.warn ? colors.warn : colors.textTertiary} size={s.emptyIcon.width} strokeWidth={1.75} />
                {emptyCamera.title ? <Text style={s.emptyTitle}>{emptyCamera.title}</Text> : null}
                <Text style={[s.emptyText, emptyCamera.warn && s.warnText]}>{emptyCamera.text}</Text>
              </View>
            )}
            {/* Hedefi KARE ÜSTÜNDEN seç (yalnız araştırma; kedide hedef organ düğmelerinden).
                ⚠️ Halkalar kutunun İÇİNDE mutlak konumlanır ve `pxn` (kare oranı) ile yerleşir. */}
            {arastirmaKipi && targetsVisible ? (
              <HedefHalkalari
                hedefler={hedefAdaylari}
                seciliId={organId}
                onSec={changeOrgan}
                kutu={kutu}
                // AP-10 (13-11 15:01:55 "onaylı 2, istenen 10" 409): seans MÜHÜRLÜ hedefle sürer — sürerken seçim kilitli, neden altta yazar.
                kilitli={running}
              />
            ) : null}
          </View>
        </View>
      </View>
      {calibrationInFooter || cameraInFooter ? (
        <>
          <View style={s.divider} />
          {calibrationInFooter ? calibrationCard : cameraCard}
        </>
      ) : null}
    </Panel>
  ) : null;

  const positionMeasured = konumBulundu && !kameraKoptu; // konumsuz karede sunucu 0 yollar; 0 mm kabinde gerçek bir yerdir (GK6 B5)
  /** UX-035 (G5b-3b): ölçüm — kedide kamera görüntüsünün altında, araştırmada tek sütunda ana düğmenin altında. */
  const measurementPanel =
    measuring || (arastirmaKipi && hedefAdaylari.length > 0) ? (
      <Panel testID="ai-pro-olcum">
        {measuring ? (
          <View style={s.metrics}>
            <Metric
              label={arastirmaKipi ? modelProf.hedefEtiketi : t("ai.pro.metrik.organ")}
              value={detected ? (izgaraDogrulanmadi ? t("ai.pro.metrik.dogrulanmadi") : t("ai.pro.metrik.bulundu")) : "—"}
              warn={detected && izgaraDogrulanmadi}
            />
            <Metric
              label={t("ai.pro.metrik.guven")}
              value={positionMeasured && !izgaraDogrulanmadi && typeof reliability === "number" ? t("ai.ortak.yuzde", { deger: Math.round(reliability * 100) }) : "—"}
            />
            <Metric label="X (mm)" value={milimetre(positionMeasured ? targetX : null)} />
            <Metric label="Y (mm)" value={milimetre(positionMeasured ? targetY : null)} />
            <Metric label="Z (mm)" value={milimetre(positionMeasured ? targetZ : null)} />
          </View>
        ) : null}
        {/* Sunum-katmanı XAI (2026-08-26): "Güven %X"in NEDENİ — operatör düşük güvenin poz mu, maske-dışı mı, kalibrasyonsuzluk mu olduğunu
            görür; cümle dokununca tamamen açılır (sahip 2026-09-12). Eski backend alanı göndermez → gizli. */}
        {measuring && guvenDokumu && typeof guvenDokumu.pose_confidence === "number" ? (
          <ExpandableText style={s.note} satir={2} testID="aipro-guven-dokumu">
            {t("ai.pro.guven.dokum", {
              poz: Math.round(guvenDokumu.pose_confidence * 100),
              derinlik: ondalik(guvenDokumu.depth_factor ?? 1, 2),
              maske: (guvenDokumu.mask_factor ?? 1) < 1 ? t("ai.pro.guven.maskeDisi") : "",
              belirsizlik: ondalik(guvenDokumu.uncertainty_factor ?? 1, 2),
              kalibrasyon:
                guvenDokumu.calibration_cap != null
                  ? t("ai.pro.guven.kalibrasyonsuz", { tavan: Math.round(guvenDokumu.calibration_cap * 100) })
                  : "",
            }) +
              hatKalitesiMetni(guvenDokumu)}
          </ExpandableText>
        ) : null}
        {arastirmaKipi ? (
          <>
            <CalibrationBadge
              yontem={yontemAktif}
              // UX-083: hazırlıkta konum yöntemi gelmeden "3B konum ölçülüyor — ilk ölçüm bekleniyor" ayrı ileti olarak çıkmaz — adım hazırlık
              // panelindeki satırda. UX-045: kapı kalite / yerleşim nedeniyle kesip konum yokken rozet ("konum ölçülüyor") nedenle ÇELİŞMESİN.
              gorunur={measuring && !kameraKoptu && (running || !!yontemAktif) && !kalibrasyonNedeni && !(hazirlik && kapiUyari && !detected)}
              kameraAcik={measuring}
              localized={detected}
              kapiEylem={kapiEylemAktif}
            />
            <HedefListesi hedefler={hedefAdaylari} seciliId={organId} onSec={changeOrgan} otomatikMi kilitli={running} />
            {running && hedefAdaylari.length > 0 && !(snapshot && sessionUnverified(snapshot, haveRealData)) ? (
              <Text style={s.note} testID="ai-pro-hedef-kilit">{t("ai.pro.hedef.seansKilit")}</Text>
            ) : null}
          </>
        ) : null}
      </Panel>
    ) : null;

  /** TE-4 (Y521): kayıp (kamera / hedef / plaka) sonrası sürüş DURAKLATILDI — kaynak dönse de kendiliğinden sürmez: neden + Sürdür
   *  (operatör onayı) + Bitir (= Durdur; ASLA kilitlenmez). Y300 (ODD B-1): sabit numunede ölçüm doğrulanamadı → son onaylı plan sürüyor (kalan
   *  sn) ya da pencere doldu, bobinler durduruldu → sunucunun NEDENİ (eylem söyler). Yalnız seans sürerken; kedi hattında alanlar boş. */
  const stopReason = running && IS_WEB ? v?.surusDurduNeden : undefined;
  const drivingNotice =
    running && kayipNedeni !== null ? (
      <Notice
        tone="warn"
        icon={<CirclePause />}
        title={kayipBaslamadi ? t("ai.pro.kayip.baslikBaslamadi", { neden: kayipNedenMetni }) : t("ai.pro.kayip.baslik", { neden: kayipNedenMetni })}
        // Y782: ölçüm yavaşsa kaybolan görüntü yok; yapılacağı sunucunun metni söylüyor, gelmediyse (telefon) burada yazar.
        // 2.4.5 #15: başka cihazın seansında Sürdür işe yaramaz → düğme yok, nereden sürdürüleceği yazar; Bitir her cihazda çalışır.
        text={foreignSession ? (arastirmaKipi ? t("ai.pro.kayip.baskaCihazArastirma") : t("ai.pro.kayip.baskaCihaz")) : kayipNedeni === "yavas" ? stopReason || (arastirmaKipi ? t("ai.pro.kayip.aciklamaYavasArastirma") : t("ai.pro.kayip.aciklamaYavas")) : (arastirmaKipi ? t("ai.pro.kayip.aciklamaArastirma") : t("ai.pro.kayip.aciklama"))}
        testID="aipro-kayip-duraklatildi"
        action={
          <View style={s.buttons}>
            {foreignSession ? null : (
              <Button label={t("ai.pro.kayip.surdur")} accessibilityLabel={t("ai.pro.kayip.surdurEtiket")} disabled={busy} onPress={surdur} testID="aipro-kayip-surdur" />
            )}
            <Button variant="secondary" urgent label={t("ai.pro.kayip.bitir")} accessibilityLabel={arastirmaKipi ? t("ai.pro.kayip.bitirEtiketArastirma") : t("ai.pro.kayip.bitirEtiket")} onPress={stop} testID="aipro-kayip-bitir" />
          </View>
        }
      >
        {stopReason && kayipNedeni !== "yavas" ? <Text style={s.note} testID="aipro-kayip-ayrinti">{stopReason}</Text> : null}
      </Notice>
    ) : stopReason ? (
      <Notice tone="warn" text={stopReason} testID="aipro-surus-durdu-neden" />
    ) : running && IS_WEB && typeof v?.dogrulamaKalanSn === "number" ? (
      <Notice text={t("ai.pro.dogrulamaSuruyor", { sn: v.dogrulamaKalanSn })} testID="aipro-dogrulama-suruyor" />
    ) : null;

  /** GİRİŞ CÜMLESİ: bir iddia değil KURAL — bu ekran onay olmadan bobin çalıştırmaz. */
  const introText = arastirmaKipi
    ? arastirmaMobilKapali
      ? t("ai.pro.not.arastirmaMobil")
      : t("ai.pro.not.arastirmaGiris")
    : kediSurusKapali
      ? IS_WEB
        ? t("ai.pro.not.kediWebOneri")
        : t("ai.pro.not.kediMobilOneri")
      : IS_WEB
        ? t("ai.pro.not.kediWebSeans")
        : t("ai.pro.not.kediMobilSeans");
  const intro = <Text style={s.note} testID="ai-pro-giris">{introText}</Text>;

  const settings = (
    <>
      {/* Organ seçimi — KEDİ hattı. Araştırmada YOK: fantom/petri hedefi kare üstünden seçilir. */}
      {arastirmaKipi ? null : (
        <Section title={t("ai.pro.hedefOrgan")}>
          <ChoiceGrid
            role="button"
            columns={2}
            items={ORGANS.map((o) => ({ key: o.id, label: o.name, accessibilityLabel: t("ai.pro.hedefOrganEtiket", { name: o.name }) }))}
            value={organId}
            onChange={changeOrgan}
          />
        </Section>
      )}
      {/* ODK8: AI Pro frekansı (Hz) — öneri mühürüne yazılır; seans sürerken değiştirilemez */}
      <Section title={t("ai.pro.frekans.etiket")}>
        <ChoiceGrid
          columns={4}
          accessibilityLabel={t("ai.pro.frekans.etiket")}
          items={AI_PRO_FREKANSLARI.map((f) => ({ key: f as number, label: t("ai.pro.frekans.secenek", { f }), testID: `aipro-frek-${f}` }))}
          value={frek}
          onChange={setFrek}
        />
      </Section>
      <TextField
        label={t("ai.pro.sure")}
        accessibilityLabel={t("ai.pro.sure")}
        unit={t("kontrol.sinir.birimDk")}
        value={duration}
        onChangeText={setDuration}
        keyboardType="numeric"
        selectTextOnFocus
        error={durationError ?? undefined}
        testID="aipro-duration"
      />
    </>
  );

  /** Hazırlığın adımları (yalnız araştırma, konumlanana dek): UX-083 — üç ayrı ileti yerine TEK ilerleyen liste. */
  // Uyarı kendi satırına yazılır: `kapiUyari` hep plakayı anlatır, fiziksel nedeni kodu ayırır (GK6 B4). Yalnız gösterim, kapı bakmaz.
  const positionBlocked = !!kapiEylemAktif && !isSubjectAlert(kapiEylemKodu);
  const subjectBlocked = !!kapiUyari || (!!kapiEylemAktif && !positionBlocked);
  const subjectSeen = ozneGorunuyor && !izgaraDogrulanmadi;
  // GK6 B22: karanlıkta başlayan hazırlıkta sunucu önceki hazırlığın yöntemini geri verir; örnek hiç görünmemişse ve uyarı varsa "ölçüldü" denmez.
  const cabinPositionMeasured = !!yontemAktif && (ozneGorunuyor || !kapiUyari);
  const showChecks = arastirmaKipi && !detected && !oneriHatasi;
  /** #33: «Konum ölçülüyor» yalnız özne görülüp konumu ölçülürken. */
  const positionMeasuring = !kalibrasyonNedeni && (evreAktif ? evreAktif === "olculuyor" : subjectSeen && !detected);
  const checks: PreparationCheck[] = [
    { key: "kamera", state: overlayB64 ? "done" : "pending", label: overlayB64 ? t("ai.pro.hazirlikDurumu.kameraAcik") : t("ai.pro.hazirlikDurumu.kameraAciliyor") },
    // INC-B-19 (G5b3a-4): kapı kesiyorken (kamera oynamış / kalite …) "ölçüldü" DENMEZ — konum yöntemi bilinse de kullanılamıyor
    positionBlocked
      ? { key: "konum", state: "blocked", label: t("ai.pro.hazirlikDurumu.konumDogrulanamadi") }
      : cabinPositionMeasured
        ? { key: "konum", state: "done", label: t("ai.pro.hazirlikDurumu.konumOlculdu") }
        // GK6 B23: konum örnek üstünden ölçülür; örnek yokken satır "ölçülüyor"da kalmaz, eksiği söyler
        : { key: "konum", state: "pending", label: subjectSeen ? t("ai.pro.hazirlikDurumu.konumOlculuyor") : t("ai.pro.hazirlikDurumu.konumBekliyor", { ozne: modelProf.ozne }) },
    // DA-12 (INC-M-3 (3)): plaka görünse de ızgarası doğrulanmadıysa "görünüyor" DENMEZ — kapı metni "Plaka doğrulanmadı" diyor
    subjectBlocked
      ? { key: "ozne", state: "blocked", label: t("ai.pro.hazirlikDurumu.ozneDogrulanamadi", { ozne: modelProf.ozneBaslik }) }
      : subjectSeen
        ? { key: "ozne", state: "done", label: t("ai.pro.hazirlikDurumu.ozneGorunuyor", { ozne: modelProf.ozneBaslik }) }
        : { key: "ozne", state: "pending", label: t("ai.pro.hazirlikDurumu.ozneAraniyor", { ozne: modelProf.ozneBaslik }) },
  ];

  /** UX-035 + UX-091 (G5b-3b): ana düğme kabı — web araştırmada YAPIŞKAN (alttan sabit, opak zemin): uzun sayfada kaydırırken de görünür.
   *  INC-B-24 (a) (Y660): YALNIZ alt menüsüz kabukta (kenar çubuğu / ray) — telefon kabuğunda kaydırma alanının alt şeridini kabuğun mutlak konumlu
   *  alt menüsü örter, takılı düğme menünün ARKASINDA kalıyordu (RN-web yığın bağlamı). Panel gövdesinin doğrudan çocuğudur: dipteki şeritte takılmaz. */
  const mainButton = (
    <View testID="ai-pro-ana-dugme-kabi" style={[s.mainButton, IS_WEB && arastirmaKipi && shellKind !== "bottom" && s.sticky]}>
      {running ? (
        <Button
          block
          size="lg"
          variant="dangerOutline"
          urgent
          loading={busy}
          icon={<StopSquare />}
          label={stopping ? t("kontrol.ekran.durduruluyor") : t("ai.pro.dugme.durdur")}
          accessibilityLabel={arastirmaKipi ? t("ai.pro.dugme.durdurEtiketArastirma") : t("ai.pro.dugme.durdurEtiket")}
          accessibilityHint={t("ai.pro.dugme.durdurIpucu")}
          onPress={stop}
        />
      ) : hazirlikCikisi ? (
        <Button
          block
          size="lg"
          variant="secondary"
          icon={<StopSquare />}
          label={t("ai.pro.dugme.hazirligiDurdur")}
          accessibilityLabel={t("ai.pro.dugme.hazirligiDurdurEtiket")}
          accessibilityHint={t("ai.pro.hazirlikIptal")}
          onPress={() => { void vazgec(); }}
          testID="ai-pro-hazirlik-durdur"
        />
      ) : (
        <Button
          block
          icon={<Focus />}
          label={arastirmaKipi ? t("ai.pro.dugme.hazirligiBaslat") : kediSurusKapali ? t("ai.pro.dugme.analizOneri") : t("ai.pro.dugme.baslat", { f: frek })}
          accessibilityLabel={kediSurusKapali ? t("ai.pro.dugme.analizOneriEtiket") : (arastirmaKipi ? t("ai.pro.dugme.baslatEtiketArastirma") : t("ai.pro.dugme.baslatEtiket"))}
          accessibilityHint={
            baslatKapali
              ? baslatKapaliNedeni
              : isaretDenetleniyor
                ? t("ai.kalibrasyon.isaret.denetleniyor") // INC-B-25: kilidin nedeni
                : kediSurusKapali
                  ? t("ai.pro.dugme.analizOneriIpucu")
                  : t("ai.pro.dugme.baslatIpucu")
          }
          disabled={baslatKapali || isaretDenetleniyor}
          loading={busy}
          locked={accessLock}
          onPress={start}
        />
      )}
    </View>
  );

  /** Ana düğmenin altı: neden kapalı, kalibrasyon yok, sürüş kapalı. ⚠️ Kapalı düğmenin SEBEBİ GÖRÜNÜR olmalı: yalnız erişilebilirlik ipucuna
   *  yazmak "düğme bozuk" izlenimi verirdi. */
  // Veterinerin AI Pro'su kedi modelidir; araştırmada seçilen model. Yalnız söyler: hazırlık, onay ve sürüş bundan etkilenmez.
  const otherSpecies = seciliHasta?.name ? otherSpeciesWarning(t, arastirmaKipi ? `em_${hedefModeli}` : "ai_pro", seciliHasta.name, seciliHasta.species) : "";
  const startNotes = running ? null : (
    <>
      {otherSpecies ? <Notice tone="warn" text={otherSpecies} testID="ai-pro-baska-tur" /> : null}
      {baslatKapali || accessLock ? (
        <LockReason text={accessLock?.text ?? baslatKapaliNedeni} />
      ) : null}
      {/* UX-046: kalibrasyon yoksa nedeni ÖNCEDEN söylenir (başlatma kapatılmaz — "kalibre etmeden devam" kararı UX-095 / Servis; sunucu
          kalibrasyonsuz sürmez, Y259). Hazırlıkta da aynı satır (numune ipucu yerine). */}
      {kalibrasyonYok && !kalibrasyonNedeni ? <Notice tone="warn" text={t("ai.pro.kalibrasyonYok")} testID="aipro-kalibrasyon-yok" /> : null}
      {kediSurusKapali ? <Notice text={kediSurusKapaliMetni()} testID="ai-pro-kedi-surus-kapali" /> : null}
    </>
  );

  const relocateButton = arastirmaKipi ? null : (
    // UX-090 (istem 136B G5b-3a): araştırmada "Yeniden Konumla" YOK; kedide kamera açıkken (boşta ana düğmeyle aynı işi yapardı).
    <Button
      block
      variant="secondary"
      icon={localized ? <Check /> : <Crosshair />}
      label={localized ? t("ai.pro.yenidenKonumla.konumlandi") : t("ai.pro.yenidenKonumla.dugme")}
      accessibilityLabel={localized ? t("ai.pro.yenidenKonumla.konumlandiEtiket") : t("ai.pro.yenidenKonumla.etiket")}
      onPress={relocalize}
    />
  );

  const setupPanel = () => (
    <Panel title={arastirmaKipi ? t("ai.pro.ayarlar.deney") : undefined} testID="ai-pro-ayarlar">
      {/* TE-1 (Y522): işaret denetimi sürüyor / sonucu — hazırlık durmuşken. */}
      {isaretDenetleniyor || isaretSonucu ? (
        <Notice text={isaretDenetleniyor ? t("ai.kalibrasyon.isaret.denetleniyor") : isaretSonucu!} testID="aipro-isaret-sonucu" />
      ) : null}
      {hazirlikNotu ? <Notice text={hazirlikNotu} testID="aipro-hazirlik-notu" /> : null}
      {/* BG68: ret sonrası ne olduğu yazar — pencere kapanınca ekranda hiçbir iz kalmıyordu. */}
      {oneriReddedildi ? <Notice text={arastirmaKipi ? t("ai.pro.oneriReddedildiArastirma") : t("ai.pro.oneriReddedildi")} testID="aipro-oneri-reddedildi" /> : null}
      {modelButton ? <ModelChoiceCards {...modelProps} onSec={chooseModel} compact onExpand={() => setModelKartlariAcik(true)} /> : arastirmaKipi ? intro : null}
      {settings}
      <PermitBox red={izin.red} onKapat={izin.kapat} />
      {mainButton}
      {startNotes}
      {modelButton || !arastirmaKipi ? intro : null}
    </Panel>
  );

  const preparingPanel = () => (
    <Panel title={t("ai.pro.adim.hazirlik")} testID="ai-pro-hazirlik">
      {/* BG56: sunucunun nedeni + yapılacağı birkaç cümledir — kesilmez. AP-21: metin esner, düğme sığmazsa alta iner.
          UX-045: kapı nedeni ("Görüntü çok parlak — oda ışığını azaltın") yazarken [Tekrar dene] konumu hemen yeniden ölçer (`relocalize`; hazırlık
          zaten açık — start() kapılarından geçilmiş). TE-1 (Y522): `kamera_oynamis` kilidinden çıkış yalnız web (sunucu kamerası) hazırlığında. */}
      {needsAction ? (
        <Notice
          tone="warn"
          text={barText}
          testID="aipro-hazirlik-metni"
          action={
            canCheckMarkers ? (
              <Button
                variant="secondary" label={t("ai.pro.isaretDenetle.surdur")} accessibilityLabel={t("ai.pro.isaretDenetle.etiket")}
                onPress={isaretDenetle} testID="aipro-isaret-denetle"
              />
            ) : canRetryGate ? (
              <Button variant="secondary" icon={<RotateCcw />} label={t("ortak.tekrarDene")} onPress={() => void relocalize()} testID="aipro-kapi-tekrar-dene" />
            ) : undefined
          }
        />
      ) : null}
      {hazirlikNotu ? <Notice text={hazirlikNotu} testID="aipro-hazirlik-notu" /> : null}
      {/* TE-9: kapatılan öneri bastırıldı — canlı görüntü sürer; konum değişince kendiliğinden, şimdi görmek için düğme. */}
      {oneriBastirildi && !proposal ? (
        <Notice
          text={t("ai.pro.oneriKapali.not")}
          testID="aipro-oneri-kapatildi"
          action={
            <Button
              variant="secondary" label={t("ai.pro.oneriKapali.goster")} accessibilityLabel={t("ai.pro.oneriKapali.gosterEtiket")}
              onPress={oneriyiGoster} testID="aipro-oneriyi-goster"
            />
          }
        />
      ) : null}
      <View style={s.progress}>
        <LoaderCircle color={colors.accent} size={s.icon.width} />
        <View style={s.progressText}>
          <Text style={s.progressTitle}>{t("ai.pro.dugme.hazirlaniyor")}</Text>
          {positionMeasuring ? <Text style={s.note}>{t("ai.pro.hazirlikDurumu.surer")}</Text> : null}
        </View>
      </View>
      {showChecks ? <PreparationChecks items={checks} testID="aipro-hazirlik-ilerleme" /> : null}
      {modelButton ? <ModelChoiceCards {...modelProps} onSec={chooseModel} compact /> : null}
      {settingsOpen ? (
        settings
      ) : (
        <View>
          <List>
            {arastirmaKipi ? null : <ValueRow label={t("ai.pro.hedefOrgan")} value={organAdi} />}
            <ValueRow label={t("kontrol.bobin.frekans")} value={t("ai.pro.frekans.secenek", { f: frek })} />
            <ValueRow label={t("ai.pro.hazirlikDurumu.sure")} value={t("ai.pro.onay.sureDk", { duration_minutes: duration.trim() })} />
          </List>
          <Button variant="link" label={t("ai.pro.ayarlar.degistir")} expanded={false} onPress={() => setAyarlarAcik(true)} testID="aipro-ayarlar-degistir" />
        </View>
      )}
      {relocateButton}
      {mainButton}
      {startNotes}
      <Text style={s.note}>{t("ai.pro.hazirlikDurumu.bobinNotu")}</Text>
    </Panel>
  );

  const runningPanel = () => (
    <Panel title={t("ai.pro.bobinDiagnostigi")} testID="ai-pro-suren">
      {/* Y54 (sahip): operatörün durdurduğu bobin otomasyona yenilmez — neden AÇIKÇA yazılır ("sürülmedi" yetmez). */}
      {tabloBobinleri.some((c) => c.planDisi) ? (
        <Notice
          tone="warn"
          testID="ai-pro-plan-disi"
          text={tabloBobinleri.filter((c) => c.planDisi).map((c) => t("ai.pro.planDisiBobin", { id: c.id })).join(" · ")}
        />
      ) : null}
      {/* Duraklatılmışken karenin planı kullanılmaz: "sürülmedi (plan %50)" değil "duruyor". */}
      <CoilRows coils={liveCoils(kayipNedeni === null ? tabloBobinleri : [], live)} />
      <List>
        <ValueRow label={t("kontrol.bobin.frekans")} value={t("ai.pro.frekans.secenek", { f: tabloBobinleri[0]?.freq || frek })} />
        <ValueRow label={t("ai.pro.kalan")} value={stopping ? "—" : clockText(timeLeft)} testID="aipro-kalan" />
      </List>
      {relocateButton}
      {mainButton}
    </Panel>
  );

  const finishedPanel = (run: AiProRun, sureSn: number | null) => (
    <Panel
      title={arastirmaKipi ? t("ai.pro.sonSeans.deney") : t("ai.pro.sonSeans.seans")}
      action={run.coils.length ? (
        <Button
          variant="link"
          icon={bobinAyrintisiAcik ? <ChevronDown /> : <ChevronRight />}
          label={t("ai.pro.bobinAyrintisi")}
          expanded={bobinAyrintisiAcik}
          onPress={() => setBobinAyrintisiAcik((a) => !a)}
          testID="ai-pro-bobin-ayrintisi-ac"
        />
      ) : null}
      testID="ai-pro-son-seans"
    >
      <List>
        {run.patient ? (
          <ValueRow
            label={arastirmaKipi ? t("kontrol.baslatma.ornek") : t("kontrol.baslatma.hasta")}
            value={[run.patient.name, speciesLabel(t, run.patient.species)].filter(Boolean).join(" · ")}
          />
        ) : null}
        {run.target ? <ValueRow label={t("ai.pro.sonSeans.hedef")} value={run.target} /> : null}
        {run.confidence !== null ? <ValueRow label={t("ai.pro.metrik.guven")} value={t("ai.ortak.yuzde", { deger: run.confidence })} /> : null}
        {run.doseMt !== null ? <ValueRow label={t("ai.pro.sonSeans.doz")} value={t("ai.pro.onay.odak.mT", { deger: ondalik(run.doseMt, 2) })} /> : null}
        {run.position ? (
          <ValueRow
            label={t("ai.pro.sonSeans.konum")}
            value={t("ai.pro.sonSeans.konumDeger", { x: ondalik(run.position.x, 1), y: ondalik(run.position.y, 1), z: ondalik(run.position.z, 1) })}
          />
        ) : null}
        {sureSn !== null ? <ValueRow label={t("ai.pro.hazirlikDurumu.sure")} value={t("ai.pro.sonSeans.sure", { sure: clockText(sureSn) })} /> : null}
      </List>
      {run.coils.length && bobinAyrintisiAcik ? <CoilRows coils={run.coils} /> : null}
      {durationError !== null ? <Notice tone="warn" text={durationError} /> : null}
      <PermitBox red={izin.red} onKapat={izin.kapat} />
      {mainButton}
      {startNotes}
      <View style={s.again}>
        <Text style={s.note}>{t("ai.pro.sonSeans.yeniden", { hedef: arastirmaKipi ? modelProf.baslik : organAdi, f: frek, dk: duration.trim() })}</Text>
        <Button variant="link" label={t("ai.pro.ayarlar.degistir")} onPress={clearLastRun} testID="aipro-ayarlara-don" />
      </View>
    </Panel>
  );

  const sidePanel = mode === "running" ? runningPanel() : mode === "preparing" ? preparingPanel() : lastRun && mode === "finished" ? finishedPanel(lastRun, bobinSuresiSn ?? lastRun.elapsedSec) : setupPanel();

  const above = (
    <>
      {sampleStep}
      {drivingNotice}
      {steps}
      {modelCards ? <ModelChoiceCards {...modelProps} onSec={chooseModel} /> : null}
      {conditionBar}
      {unconditionalNotice}
      {cameraPanel}
    </>
  );

  return (
    <>
      {/* SERT ONAY KAPISI (2026-08-06): AI önerisi hekime gösterilir; onaylanmadan seans
          BAŞLAMAZ. Kapatmak reddetmek DEĞİLdir — öneri süresi dolunca kendiliğinden düşer.
          D2.E10 (İG-6.27): pencere ÖNERİ KİMLİĞİYLE anahtarlı → her yeni öneride TEMİZ açılır; önceki önerinin red formu
          ve gerekçesi yeni öneriye taşınmaz (tek dokunuş p2'yi p1'in gerekçesiyle reddediyordu). */}
      <AiSpecApprovalModal
        key={shownProposal?.proposalId ?? "oneri-yok"}
        visible={!!proposal}
        specs={shownProposal?.specs ?? null}
        meta={shownProposal?.meta ?? null}
        hedefGosterim={shownProposal?.hedefGosterim}
        personLine={sessionPersonLine(kullaniciKipi, sessionPerson)}
        organName={
          arastirmaKipi
            ? hedefEtiket || modelProf.hedefEtiketi
            : ORGANS.find((o) => o.id === (proposal?.specs?.organ_id ?? organId))?.name
        }
        busy={approvalBusy}
        surusKapali={oneriSurusuKapali(proposal, kediSurusAcik)}
        latchReason={startLock ?? accessLock?.text}
        onApprove={approveAndStart}
        onReject={rejectProposal}
        onDismiss={() => {
          // GK6 YENİ-C19: başlatmanın yanıtı gelmedi, sunucu onu hâlâ işliyor olabilir → hazırlık yeniden istenmez (409 dönüp "önce AI Pro'yu
          // durdurun" / "ulaşmadı" diye yanıltıyordu); seans başlarsa ekran durum yoklamasından görür.
          if (proposal?.proposalId && baslatmaYanitsizRef.current === proposal.proposalId) {
            setProposal(null);
            setPencereHatasi("");
            return;
          }
          // TE-9: kapatılan önerinin konumu + hedefi — konum anlamlı değişmedikçe kendiliğinden yeniden açılmaz ("Öneriyi göster").
          // INC-B-6: SON BULUNAN konum (X konumlanamayan karede basılsa da — öneri gelince hazırlık durur, son kare kapıda kalmış olabilir)
          kapatilanOneriRef.current = { konum: sonBulunanKonumRef.current, organ: organId };
          setOneriBastirildi(true); // BG68: «Öneriyi göster» hemen — eskiden ilk konumlamadan sonra (~5 sn) çıkıyordu
          setProposal(null);
          setPencereHatasi("");
          void hazirligiSurdur();
        }}
        onYenidenHesapla={yenidenHesapla}
        konumEski={IS_WEB && konumEski}
        onKonumTazele={IS_WEB ? konumTazele : undefined}
        hata={pencereHatasi}
      />
      {wide ? (
        <Page side={sidePanel} testID="ai-pro">
          {above}
          {cabinPanel}
          {measurementPanel}
        </Page>
      ) : (
        <Page testID="ai-pro">
          {above}
          {arastirmaKipi ? null : measurementPanel}
          {cabinPanel}
          {sidePanel}
          {calibrationCard}
          {arastirmaKipi ? measurementPanel : null}
        </Page>
      )}
    </>
  );
}

function Metric({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
  const s = useDesignStyles(createStyles);
  return (
    <View style={s.metric}>
      <Text style={s.metricLabel}>{label}</Text>
      <Text style={[s.metricValue, warn && s.warnText]} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    note: { color: colors.textSecondary, fontSize: d.type.small },
    warnText: { color: colors.warn },
    icon: { width: d.control.icon },
    // `maxWidth`: uyarı kutusunda satır daralmıyordu; 320 px'te ikinci düğme alta inmek yerine ekrandan taşıyordu (GK6 YENİ-10).
    buttons: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm, maxWidth: "100%" },
    statusBox: { flex: 1, minWidth: 0 },
    statusRow: { flexDirection: "row" },
    status: { color: colors.textSecondary, fontSize: d.type.small, textAlign: d.phone ? "left" : "right" },
    statusBusy: { color: colors.accent },
    statusSeen: { color: colors.good },
    cameraBody: { padding: d.space.md, gap: d.space.md },
    cameraArea: { width: "100%", borderRadius: radius.control, overflow: "hidden" },
    cameraBack: { backgroundColor: colors.media },
    cameraBox: { alignSelf: "center", alignItems: "center", justifyContent: "center", overflow: "hidden", borderRadius: radius.control },
    cameraImage: { width: "100%", backgroundColor: colors.media },
    cameraEmpty: { width: "100%", minHeight: d.control.slot * 4, borderWidth: 1, borderStyle: "dashed", borderColor: colors.controlLine },
    // Yan yana düzende düğme sağ sütundadır: boş alan görüntünün gelecek boyuna yakın durur.
    cameraEmptyWide: { minHeight: d.control.slot * 7 },
    image: { width: "100%", height: "100%" },
    imageOver: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
    flip: {
      position: "absolute",
      top: d.space.sm,
      right: d.space.sm,
      width: d.control.min,
      height: d.control.min,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.pill,
      backgroundColor: colors.scrim,
    },
    empty: { alignItems: "center", gap: d.space.sm, padding: d.space.lg },
    emptyIcon: { width: d.type.figure },
    emptyTitle: { color: colors.text, fontSize: d.type.row, fontWeight: "600", textAlign: "center" },
    emptyText: { color: colors.textSecondary, fontSize: d.type.body, textAlign: "center" },
    divider: { height: 1, backgroundColor: colors.line },
    metrics: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
    // BG75: dar ekranda alt satıra geçer — beş kutu tek sıraya sıkışınca telefonda "Bulundu" "B…" oluyordu
    metric: { flexGrow: 1, flexShrink: 1, flexBasis: 96, alignItems: "center", gap: 2, padding: d.space.sm, borderRadius: radius.control, backgroundColor: colors.surfaceAlt },
    metricLabel: { color: colors.textSecondary, fontSize: d.type.small, textAlign: "center" },
    metricValue: { color: colors.text, fontSize: d.type.body, fontWeight: "600", textAlign: "center" },
    progress: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    progressText: { flex: 1, gap: 2 },
    again: { gap: d.space.xs, alignItems: "flex-start" },
    progressTitle: { color: colors.text, fontSize: d.type.row, fontWeight: "600" },
    // react-native-web `position: sticky`; RN tipinde yok → tür dönüşümü
    sticky: { position: "sticky", bottom: 0, zIndex: 2, paddingBottom: d.space.sm } as unknown as ViewStyle,
    mainButton: { marginHorizontal: -d.layout.pad, paddingHorizontal: d.layout.pad, paddingTop: d.space.lg, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.surface },
  });
