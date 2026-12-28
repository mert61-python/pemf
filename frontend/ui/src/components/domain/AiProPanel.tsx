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
import { useState, useEffect, useCallback, useRef } from "react";
import { useOperator } from "@/context/OperatorContext";
import { useAppNav } from "@/context/AppNavContext";
import { latchNotice } from "@/services/latchNotice";
import { sessionMinutes } from "@/utils/driveInputs";
import { sessionUnverified } from "@/utils/sessionFreshness";
import { kontrolHafizasinaYaz } from "@/utils/kontrolHafizasi";
import { profilSozlugu } from "@/utils/profilSozlugu";
import { OrnekSecici } from "@/components/domain/PatientGate";
import { View, Text, StyleSheet, TouchableOpacity, Image, TextInput, Platform, type ViewStyle } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { IzinKutusu, useIzinRed } from "@/components/domain/IzinKutusu";
import { kabinKamerasiKullanilir, KosulSecici } from "@/components/domain/AnalizKosulu";
import { KabinKamerasiKarti } from "@/components/domain/KabinKamerasiKarti";
import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";
import { colors, radius, spacing, typography, rf, rs, touch } from "@/theme/tokens";
import { STM_BOBIN_SAYISI } from "@/services/bobinGorunurlugu";
import { kameraKutusu, kareOrani } from "@/utils/kameraKutusu";
import { type HedefModeli, MODUL_GEREKSINIMI, modelProfili } from "@/components/domain/aiProProfilleri";
import { ModelSecimKartlari, type KurulumDurumu } from "@/components/domain/aipro/ModelSecimKartlari";
import { HedefHalkalari, HedefListesi, type HedefAdayi } from "@/components/domain/aipro/HedefSecici";
import { KalibrasyonRozeti } from "@/components/domain/aipro/KalibrasyonRozeti";
import { useResponsive } from "@/hooks/useResponsive";
import { useLiveData } from "@/context/LiveDataContext";
import { apiGet, apiPost, platformAlert, platformConfirm } from "@/services/apiClient";
import { korunanFetch } from "@/services/duzHttpKapisi";
import { getClientInstanceId, serviceConfig } from "@/services/config";
import { useAuth } from "@/context/AuthContext";
import { sessionPersonLine } from "@/utils/reportIdentity";
import { AiSpecApprovalModal, type AiProposalMeta, type AiProposalSpecs } from "@/components/domain/AiSpecApprovalModal";
import { GenisletilebilirMetin } from "@/components/ui/GenisletilebilirMetin";
import { degerAdi } from "@/utils/aiDetail";
import { useTranslation } from "react-i18next";
import i18n, { type TFunction } from "i18next";
import { ondalikMetni } from "@/i18n/dil";

const organListesi = (t: TFunction) => [
  { id: 0, name: t("ai.organ.ad.tumVucut") }, { id: 1, name: t("ai.organ.ad.mide") }, { id: 2, name: t("ai.organ.ad.bobrek") },
  { id: 3, name: t("ai.organ.ad.karaciger") }, { id: 4, name: t("ai.organ.ad.mesane") }, { id: 5, name: t("ai.organ.ad.pankreas") }, { id: 6, name: t("ai.organ.ad.bagirsak") },
];

/** Ondalık ayırıcı dile uyar: TR "0,13", EN "0.13" (kodda nokta). */
// Y306: ondalık ayırıcı TEK yardımcıdan (etkin dil: tr virgül, en nokta).
const ondalik = (n: number, basamak: number): string => ondalikMetni(n, basamak);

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

/** BG56: hazırlıkta öneri reddedildiyse sunucunun nedeni ve yapılacağı ("Alan kalibrasyonu yok … yükleyin"); sunucu neden yazmadıysa ya da
 *  yanıt hiç gelmediyse `genel` ("tekrar deneniyor"). Eskiden hep genel ileti çıkıyor, nedeni söylemeden bekletiyordu. */
function oneriRedMetni(red: { durum: number; detay?: string } | null, genel: string): string {
  return red?.detay ? i18n.t("ai.pro.hata.oneriNeden", { neden: red.detay }) : genel;
}

// D1.84 (B-5.2 · Y25): `suruldu` — bobin telde GERÇEKTEN sürüldü mü (backend `update_coil` kabulü). Opsiyonel: eski backend
// göndermez → eski gösterim (sürüm kayması). `false` → "sürülmedi" (plan değeri parantezde).
// Y54 (sahip): `planDisi` — operatör bu bobini AI Pro sürerken durdurdu; seans sonuna dek AI Pro onu SÜRMEZ.
type Coil = { id: number; freq: number; duty: number; phase: number; suruldu?: boolean; planDisi?: boolean };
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
  /** Lokalizasyon damgası (cache 'at') — panel ardisik sayacını EKO karelerden ayırır (F2, denetim
   *  2026-08-24). ⚠️ Opsiyonel: eski backend göndermezse damga-kapısı devre dışı, kare-başı sayıma
   *  düşülür (geriye-uyum; kilitlenme yok — catDetected/ownerClientId sürüm-kayması deseni). */
  localizedAt?: number;
  /** KD-3a (yalnız-ek): kapının FİZİKSEL eylem metni (kesmediyse ""). Eski backend göndermez → status poll'una düşülür. */
  kapiEylem?: string;
  perCoil?: Coil[];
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
 * kaldığını kanıtlayan bir kaynak-regex kapısına bağlıdır (backend/server/tests/test_ai_pro_asamali_akis.py:362 —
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
    return i18n.t("ai.pro.asamaArastirma.konumlandi", { hedefEtiketi: a.hedefEtiketi, guvenYuzde: a.guvenYuzde });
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

/** TE-1: panelden işaret denetimi — kamera açılır + 3 kare + çözüm (Kabin kalibrasyonu kartıyla aynı uç). */
const ISARET_DENETIM_TIMEOUT_MS = 30000;

function fmtSec(sec: number): string {
  const s0 = Math.max(0, Math.floor(sec));
  const m = Math.floor(s0 / 60);
  return `${m}:${String(s0 % 60).padStart(2, "0")}`;
}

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
  /** Araştırma modelleriyle SÜRÜŞ açık mı (`PEMF_ARASTIRMA_AIPRO`). Alan yoksa bilinmiyor. */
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
 *   kaynak `aiProProfilleri.MODELLER_PROFILE_GORE`). Varsayılan `["kedi"]` → prop geçilmese bile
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
}: {
  patientName?: string;
  secilebilirModeller?: HedefModeli[];
  kullaniciKipi?: string;
  /** DS-07: seans kaydına yazılacak ad (ControlScreen okur) — onay penceresinde yazar, onayla gider; hayvan sahibinde boş. */
  sessionPerson?: string;
}) {
  const { t } = useTranslation();
  const ORGANS = organListesi(t);
  const { width: pencereX, height: pencereY, shellKind } = useResponsive();
  const { aiVisionData: sonKare, wsConnected, snapshot, haveRealData } = useLiveData();
  /** AP-B1 (S-AP.1): Kontrol belleği — panel sökülüp yeniden açılınca (rota / sekme değişimi) seçimler geri gelir. Sağlayıcı yoksa YOK. */
  const { kontrolHafizasi } = useAppNav();
  const hafiza = kontrolHafizasi?.current.aiPro;

  const [organId, setOrganId] = useState(() => hafiza?.organId ?? 0);
  // D1.60 (A-16): reddedilen/ulaşmayan organ değişiminde seçimi GERİ almak için son değer (boş bağımlılıklı
  // `changeOrgan` state'i kapanışta bayat görür → ref).
  const organIdRef = useRef(hafiza?.organId ?? 0);
  useEffect(() => {
    organIdRef.current = organId;
  }, [organId]);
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
  // o dizi kaynak-regex kapısıdır (backend/server/tests/test_ai_pro_asamali_akis.py). `clientIdRef` deseni.
  const hedefModeliRef = useRef<HedefModeli | "">(hedefModeli);
  useEffect(() => {
    hedefModeliRef.current = hedefModeli;
  }, [hedefModeli]);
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
  const { selectedPatient: seciliHasta } = useAppNav();
  const hastaRef = useRef({ id: "", name: "" });
  hastaRef.current = seciliHasta?.id
    ? { id: String(seciliHasta.id), name: seciliHasta.name || "" }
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
  const [hedefEtiket, setHedefEtiket] = useState("");
  /** T3 · Y189: backend'in ETKİN kipi (rozet bunu gösterir — panelin seçimi değil, sürülen kip). */
  const [sunucuKosulsuz, setSunucuKosulsuz] = useState(false);
  const [ozneVar, setOzneVar] = useState(false);
  /** `PEMF_ARASTIRMA_AIPRO`: null = bilinmiyor (alan yok / durum okunamadı). */
  const [arastirmaAcik, setArastirmaAcik] = useState<boolean | null>(null);
  /** `arastirmaAiProFantomAcik` (FK1b · Y422): null = bilinmiyor (eski backend) → kart `arastirmaAcik`e düşer. */
  const [fantomAcik, setFantomAcik] = useState<boolean | null>(null);
  const [fantomEksik, setFantomEksik] = useState(false);  // UX-034: kabin kalibrasyonu kartı söyler
  const [kalibrasyonYok, setKalibrasyonYok] = useState(false);
  const [bobinAyrintisiAcik, setBobinAyrintisiAcik] = useState(false); // UX-089: boştaki bobin tablosu katı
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
  // AP-B1: seçimler Kontrol belleğine (yalnız uygulama oturumu; sağlayıcı yoksa yazılmaz).
  useEffect(() => {
    kontrolHafizasinaYaz(kontrolHafizasi, "aiPro", { hedefModeli, kosulsuz, frek, duration, organId });
  }, [kontrolHafizasi, hedefModeli, kosulsuz, frek, duration, organId]);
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
  const clientIdRef = useRef("");
  /** Onay / red isteği uçuşta mı (eşzamanlı bekçi — `approveAndStart` notu). */
  const onayAkisiRef = useRef(false);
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
      setRunning(active);
      setDurumOkundu(true);
      // AP-B1 (S-AP.1): panel sökülüp yeniden açıldı (rota / sekme değişimi) — İLK okumada sunucudaki durum benimsenir: süren seansın /
      // önizlemenin modeli; web önizlemesi sürüyorsa hazırlık kaldığı yerden (hedef, kip, geçen süre). Mobil önizleme panelin kendi kare
      // akışıdır (sunucuda `hazirlikActive` yok) — geri açılmaz.
      if (!ilkDurumRef.current) {
        ilkDurumRef.current = true;
        const surenModel = typeof st.model === "string" ? st.model : "";
        if ((active || st.hazirlikActive === true) && !hedefModeliRef.current && (secilebilirRef.current as string[]).includes(surenModel)) {
          hedefModeliRef.current = surenModel as HedefModeli;
          setHedefModeli(surenModel as HedefModeli);
        }
        if (IS_WEB && !active && st.hazirlikActive === true && !hazirlikRef.current) {
          if (typeof st.organId === "number") setOrganId(st.organId);
          kosulsuzRef.current = st.kosulsuz === true;
          setKosulsuz(st.kosulsuz === true);
          hazirlikDevamMsRef.current = Math.max(0, Number(st.hazirlikGecenSn) || 0) * 1000;
          oneriIstendiRef.current = false;
          setHazirlik(true);
        }
      }
      setLocalized(Boolean(st.localized));
      setWebGuvenDokumu(st.guvenDokumu ?? null); // sunum-katmanı XAI (web: status poll'dan)
      setWebCatDetected(Boolean(st.catDetected)); // B3: hazırlık metni için ikinci kaynak
      // Araştırma hattı yalnız-ek alanları. ⚠️ Alan YOKSA eski davranış: boş liste / boş yöntem →
      // halkalar ve rozet çizilmez, kedi ekranı BİREBİR aynı kalır.
      // AP-B5: adaylar YALNIZ panelin modeline aitse (başka modelin bayat adayı seçilirse sunucu onu o modelin kurallarıyla reddederdi).
      const adayModeli = typeof st.targetsModel === "string" ? st.targetsModel : "";
      const adaylarBizim = !adayModeli || adayModeli === hedefModeliRef.current;
      setHedefler(Array.isArray(st.targets) && adaylarBizim ? st.targets : []);
      setYontem(typeof st.method === "string" ? st.method : "");
      setKapiEylem(typeof st.kapiEylem === "string" ? st.kapiEylem : "");
      setKapiUyari(typeof st.kapiUyari === "string" ? st.kapiUyari : "");
      setKapiEylemKodu(typeof st.kapiEylemKodu === "string" ? st.kapiEylemKodu : ""); // TE-1: her okumada yeniden (geç gelen veri)
      setWebKameraKoptu(st.kameraKoptu === true); // KA KP4
      setWebIzgaraDogrulanmadi(st.izgaraDogrulanmadi === true); // TE-16: makullik sonucu sonradan gelir → her okumada yeniden
      // TE-4 (Y521): her okumada YENİDEN hesaplanır (duraklatma sonradan gelir / Sürdür'le kalkar — geç gelen veri).
      setKayipNedeni(st.kayipDuraklatma?.aktif === true ? String(st.kayipDuraklatma.neden || "") : null);
      setKayipBaslamadi(st.kayipDuraklatma?.surusBaslamadi === true); // R4-D.10: her okumada yeniden (kutu `aktif`e bağlı)
      if (st.kapiEylem || st.kapiUyari) sonKapiNedeniRef.current = String(st.kapiEylem || st.kapiUyari);
      if (st.localized || st.catDetected || st.subjectDetected || st.method || st.kapiEylem || st.kapiUyari || st.kameraKoptu) setIlkOlcum(true);
      setHedefEtiket(typeof st.targetLabel === "string" ? st.targetLabel : "");
      setSunucuKosulsuz(st.kosulsuz === true);  // T3 · Y189
      setOzneVar(Boolean(st.subjectDetected ?? st.catDetected));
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

  /** Yeni hazırlık: öncekinin ölçümü ve iletisi silinir (BG73; hedef adayları kalır, AP-B5) — sunucu da `/hazirlik/baslat`ta kendi önbelleğini siler. */
  const hazirligaGir = useCallback(() => {
    hazirlikNoRef.current += 1;
    setIlkOlcum(false);
    setKapiEylem("");
    setKapiEylemKodu("");
    setKapiUyari("");
    setYontem("");
    setOzneVar(false);
    setWebCatDetected(false);
    setWebKameraKoptu(false);
    setWebIzgaraDogrulanmadi(false);
    oncekiKoptuRef.current = false; // önceki hazırlığın kopukluğu silindi — "kamera yeniden bağlandı" denmez
    setMobileResult(null);
    setHazirlik(true);
  }, []);

  const start = useCallback(async () => {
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
      platformAlert(i18n.t("kontrol.ekran.gecersizDeger"), `${i18n.t("kontrol.ekran.sureOlmaz")} ${i18n.t("kontrol.ekran.seansBaslamadi")}`);
      return;
    }
    // DENETİM İZİ: AI Pro otonom tedavisi hiçbir hastaya BAĞLANMADAN başlatılabiliyordu —
    // seans kaydı sahipsiz kalıyor, tedavi geçmişinde hangi hayvana uygulandığı bilinmiyordu
    // (klinik izlenebilirlik). ControlScreen'deki `requirePatient` ile aynı yaklaşım: bloklamıyoruz,
    // ama BİLİNÇLİ karar hâline getiriyoruz ve hasta bilgisini backend'e taşıyoruz.
    if (!patientName?.trim() && !(arastirmaKipi && orneksizKarar)) {
      // Terminoloji (karar #12): araştırmacının önünde bir HASTA değil bir ÖRNEK vardır. Kapının
      // kendisi ve denetim izi AYNI; yalnız arayüz dili role uyar (sözlük: utils/profilSozlugu).
      const S = profilSozlugu({ researcher: arastirmaKipi });
      const go = await platformConfirm(
        i18n.t("ai.pro.uyari.hastasizBaslik", { tekilKisa: S.tekilKisa }),
        arastirmaKipi
          ? i18n.t("ai.pro.uyari.hastasizGovdeDeney", { belirtme: S.belirtme })
          : i18n.t("ai.pro.uyari.hastasizGovdeOtonom", { belirtme: S.belirtme }),
        S.sizBaslat
      );
      if (!go) return;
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
      hazirligaGir();   // kareler akmaya başlar → kedi → organ → öneri (otomatik)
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
    oneriBeklemeRef.current = 0;
    const hz = await apiPost<AiProAction | null>(
      "/ai/pro/hazirlik/baslat",
      { organ_id: organId, client_id: clientIdRef.current, model: hedefModeliRef.current, kosulsuz: kosulsuzRef.current },
      null
    );
    // B3: komut sunucuya ULAŞMADIYSA hazırlığa girme — aksi hâlde düğme 120 sn "Hazırlanıyor…"da
    // takılır, kamera kutusu kapkara kalır ve operatör sebebi göremez.
    if (!hz) {
      setHazirlikHata(i18n.t("ai.pro.hata.hazirlikKomutu"));
      return;
    }
    hazirligaGir();   // status /localized görününce web-öneri efekti propose'u tetikler
  }, [organId, duration, permission, requestPermission, arastirmaKipi, arastirmaMobilKapali, patientName, orneksizKarar, hazirligaGir]);

  /** TE-9: öneri istemeden önce — X ile kapatılan öneri varsa ve hedef aynı, konum `ONERI_YENIDEN_ACILMA_MM`'den az değiştiyse (ya da konum
   *  bilinmiyorsa) İSTEME (true) + düğme; hedef değiştiyse / konum anlamlı değiştiyse bastırma kalkar (false → öneri kendiliğinden açılır). */
  const oneriBastirilsinMi = useCallback((): boolean => {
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
    oneriIstendiRef.current = false;
    oneriBeklemeRef.current = 0;
    ardisikRef.current = 0;
    sonDamgaRef.current = null;
    webLokalizeSayacRef.current = 0;
    setArdisik(0);
    setOneriHatasi("");
    if (!IS_WEB) {
      await apiPost<AiProAction | null>("/ai/pro/calibrate", { client_id: clientIdRef.current }, null);
      hazirligaGir();
      return;
    }
    setHazirlikHata("");
    setHazirlikHataKodu(""); // INC-B-25 DG-6: yeni deneme — eski sunucu kodu (kamera_…) sonraki istemci hatasına ait değil
    setLocalized(false);
    const hz = await apiPost<AiProAction | null>(
      "/ai/pro/hazirlik/baslat",
      { organ_id: organId, client_id: clientIdRef.current, model: hedefModeliRef.current, kosulsuz: kosulsuzRef.current },
      null
    );
    if (!hz) {
      setHazirlikHata(i18n.t("ai.pro.hata.hazirlikKomutu"));
      return;
    }
    hazirligaGir();
  }, [organId, hazirligaGir]);

  /** Hazırlıktaki öneri isteğinin gövdesi (telefon ve web efektleri ortak). ⚠️ Seçimler REF'ten okunur (state DEĞİL): efektlerin bağımlılık
   *  dizisi kaynak-regex kapısıdır (test_ai_pro_asamali_akis.py) — modeli diziye sokmak kapıyı kırardı. */
  const oneriGovdesi = () => ({
    organ_id: organId,
    duration_minutes: sessionMinutes(duration), // null iken istek hiç gitmez (iki efektin kapısı)
    model: hedefModeliRef.current,
    // DENETİM İZİ: hangi profil bu dozu onaylattı (backend yetki VERMEZ, yalnız mühre yazar).
    client_mode: kullaniciKipiRef.current,
    // D2.E15: hasta mühre yazılır (onay penceresi gösterir, `/start` buradan okur).
    patient_id: hastaRef.current.id,
    patient_name: hastaRef.current.name,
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
    // AP-20: hedef, bayraktan ÖNCE (test_ai_pro_asamali_akis metin penceresi bekleme atamasını bayraktan sonra 1800 karakterde arar).
    oneriIstekHedefRef.current = organId;
    oneriIstendiRef.current = true;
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
    // AP-20: hedef, bayraktan ÖNCE (test_ai_pro_asamali_akis metin penceresi bekleme atamasını bayraktan sonra 1800 karakterde arar).
    oneriIstekHedefRef.current = organId;
    oneriIstendiRef.current = true;
    (async () => {
      let red: { durum: number; detay?: string } | null = null;
      const prop = await apiPost<AiProposeResponse | null>(
        "/ai/pro/propose",
        oneriGovdesi(),
        null,
        { silent: true, onHttpError: (durum, detay) => { red = { durum, detay }; } }
      );
      if (prop?.proposalId) {
        setOneriHatasi("");
        await apiPost<AiProAction | null>("/ai/pro/hazirlik/durdur", {}, null); // önizlemeyi bırak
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
        if (IS_WEB) apiPost<AiProAction | null>("/ai/pro/hazirlik/durdur", {}, null); // sunucu önizlemesini bırak
        setOneriHatasi("");
        // AP-B6 (tezgâh 13-11): ileti model + kamera türüne göre — petri / fantom kabin kamerasında da "Hayvan … telefonu 1-2 metre"
        // diyordu. Araştırmada son kapı nedeni (varsa) ve modelin yerleşim ipucu; kedi web'de kabin (sunucu) kamerası.
        const prof = modelProfili(hedefModeliRef.current || "kedi");
        const govde = arastirmaKipiRef.current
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
      if (!ok) { setApprovalBusy(false); setPencereHatasi(pencereHataMetni(red)); return; }   // onay geçmediyse BAŞLATMA
      red = null;
      const res = await apiPost<AiProAction | null>(
        "/ai/pro/start",
        { proposal_id: proposal.proposalId, patient_name: patientName || "", client_id: clientIdRef.current },
        null,
        hataYakala
      );
      // BG67: başlatma kilide takıldıysa pencere kilidin nedenini ve yapılacağı yazar (Seans ekranıyla aynı metin), değilse sunucunun gerekçesini.
      const latch = res?.status === "success" ? null : await latchNotice();
      setApprovalBusy(false);
      if (res?.status !== "success") setPencereHatasi(latch ? `${latch.title}. ${latch.body}` : pencereHataMetni(red));
      if (res?.status === "success") {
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
          client_mode: kullaniciKipiRef.current,
          patient_id: hastaRef.current.id,
          patient_name: hastaRef.current.name,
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
      setApprovalBusy(false);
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
    try {
      const hz = await apiPost<AiProAction | null>(
        "/ai/pro/hazirlik/baslat",
        {
          organ_id: oneriIstekHedefRef.current,
          client_id: clientIdRef.current,
          model: proposal.specs?.model ?? hedefModeliRef.current,
          kosulsuz: kosulsuzRef.current,
        },
        null
      );
      if (hz) {
        const bitis = Date.now() + KONUM_TAZELE_MS;
        while (!taze && Date.now() < bitis) {
          await new Promise((r) => setTimeout(r, KONUM_TAZELE_ARALIK_MS));
          const st = await apiGet<AiProStatus | null>("/ai/pro/status", null, { silent: true });
          taze = Boolean(st?.localized);
        }
        await apiPost<AiProAction | null>("/ai/pro/hazirlik/durdur", {}, null);
      }
    } finally {
      setApprovalBusy(false);
    }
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
    let r: { status?: string; gerekceKaydedildi?: boolean } | null;
    try {
      setApprovalBusy(true);
      r = await apiPost<{ status?: string; gerekceKaydedildi?: boolean } | null>("/ai/pro/reject",
        { proposal_id: proposal.proposalId, operator_email: operatorEmail || "", reason },
        null);
    } finally {
      onayAkisiRef.current = false;
    }
    setApprovalBusy(false);
    setProposal(null);
    if (r) setOneriReddedildi(true); // BG68: ret sunucuya ulaştı → panel söyler (ulaşmadıysa genel hata bildirimi çıkar)
    // S-F2-1.2 (2-F incelemesi · Y123 · C2-1.14): pencere "Red gerekçesi (kayda geçer)" diyor — sunucu yazamadıysa hekim bilmeli.
    if (r && r.gerekceKaydedildi === false) {
      platformAlert(i18n.t("ai.pro.uyari.gerekceKaydedilemedi"), i18n.t("ai.pro.uyari.gerekceKaydedilemediGovde"));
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
      platformAlert(i18n.t("ai.pro.uyari.durdurulamadi"), i18n.t("ai.pro.uyari.durdurulamadiGovde"));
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
    if (!res) {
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
    // Bir sonraki karede cat_organ organ-lokalizasyonunu zorla tazele (avuç-Z kalibrasyonu KALKTI).
    const res = await apiPost<AiProAction | null>("/ai/pro/calibrate", { client_id: clientIdRef.current }, null);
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
        const hz = await apiPost<AiProAction | null>(
          "/ai/pro/hazirlik/baslat",
          { organ_id: organId, client_id: clientIdRef.current, model: hedefModeliRef.current, kosulsuz: kosulsuzRef.current },
          null
        );
        // B3: start() ile AYNI kapı — komut sunucuya ULAŞMADIYSA hazırlığa girme; aksi hâlde bu
        // düğmeyle de eski kör 120 sn "Hazırlanıyor…" davranışı geri gelirdi.
        if (!hz) {
          setHazirlikHata(i18n.t("ai.pro.hata.hazirlikKomutu"));
          return;
        }
      }
      setOneriReddedildi(false);
      hazirligaGir();
    }
  }, [running, organId, hazirligaGir]);

  // ── Mobil: telefon kamerasından periyodik kare yakala → /ai/ai_pro/frame ──
  useEffect(() => {
    // ⚠️ `hazirlik` ŞART: yalnız `running` iken akıtmak, propose→lokalizasyon→kare→seans
    // döngüsel kilidini yaratıyordu (bkz. `hazirlik` açıklaması).
    if (IS_WEB || (!running && !hazirlik)) return;
    const capture = async () => {
      if (inFlightRef.current || !cameraRef.current) return;
      if (!runningRef.current && !hazirlikRef.current) return;
      inFlightRef.current = true;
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
          if (r.ok && data?.status === "success") setMobileResult(data);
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
    setHazirlik(false);
    oneriIstendiRef.current = false;
    oneriBeklemeRef.current = 0;
    ardisikRef.current = 0;
    sonDamgaRef.current = null;
    webLokalizeSayacRef.current = 0;
    setArdisik(0);
    setOneriHatasi("");
    // TE-1: istek döndürülür — "İşaretleri denetle" kameranın bırakılmasını (sunucu önizlemeyi bitirene dek) bekler.
    return IS_WEB ? apiPost<AiProAction | null>("/ai/pro/hazirlik/durdur", {}, null) : Promise.resolve(null);
  }, []);

  /** TE-1 (Y522, tezgâh 15-12 16:54–19:09): kamera kayınca hazırlık `kamera_oynamis` ile KİLİTLENİYORDU — işaret pozu yalnız sürüş
   *  döngüsünde tazelenir, önizleme kamerayı tuttuğu için Kabin kalibrasyonundaki "İşaretleri denetle" de meşgul dönüyordu (çıkış yolu
   *  yok). Düğme: hazırlık durur (kamera bırakılır) → sunucu kabin işaretlerinden konumu yeniden bulur (iyi poz → yazılır, kilit kalkar)
   *  → sonuç şeritte; operatör hazırlığı yeniden başlatır. Bobin SÜRMEZ. */
  const isaretDenetle = useCallback(async () => {
    setIsaretDenetleniyor(true);
    setIsaretSonucu(null);
    await vazgec();
    const r = await apiPost<{ isaret?: { gecerli?: boolean; yazildi?: boolean; eylem?: string | null; neden?: string | null } } | null>(
      "/ai/pro/kalibrasyon/isaret",
      {},
      null,
      { timeoutMs: ISARET_DENETIM_TIMEOUT_MS, silent: true },
    );
    const i = r?.isaret;
    setIsaretDenetleniyor(false);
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
  const v = sonKare === kareninHazirligi.eskiKare ? undefined : sonKare;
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
  const perCoil: Coil[] = (IS_WEB ? v?.perCoil : mobileResult?.perCoil) ?? [];
  // YS2 d (B3, YG0 25-11): seans durunca son karenin duty'leri tabloda KALMAZ — kare bağlamda kalıcı olduğundan elle Durdur'dan
  // sonra (sayfa değişse de) tablo %17–36 "sürülüyor" gösteriyordu, bobinler durmuşken. Seans sürmüyorsa tablo boş (0) satırlar.
  const tabloBobinleri: Coil[] = running ? perCoil : [];
  const remaining = IS_WEB ? (v?.remainingSec ?? 0) : remainingSec;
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
  const catDetected = IS_WEB
    ? Boolean((v as any)?.catDetected) || webCatDetected
    : Boolean(mobileResult?.catDetected);
  /** Sunum-katmanı XAI (2026-08-26): web = status poll'dan, mobil = /frame yanıtından. */
  const guvenDokumu: GuvenDokumu | null = (IS_WEB ? webGuvenDokumu : mobileResult?.guvenDokumu) ?? null;
  const organAdi = ORGANS.find((o) => o.id === organId)?.name ?? "";
  /** Güven yüzdesi — ⚠️ eşik 0,3 olduğu için "konumlandı" %30 da olabilir; operatör SAYIYI görmeli. */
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
  const asamaMetni = !hazirlik
    ? ""
    : detected
      // B3: web'de ardisik sayaci HİÇ artmaz (mobil efekti); detected artık hazırlıkta web'de de true
      // olabildiğinden şerit "doğrulanıyor (0/2) · ikinci ölçüm bekleniyor…" derdi — oysa web öneriyi ilk
      // localized anında zaten ister. (Yorumda anahtar çağrısı YOK: test_ai_pro_asamali_akis kaynak-regex kapısı
      // bu bloktaki aşama anahtarı çağrılarını asama sayar — tam 4 olmalı.)
      ? (!IS_WEB && ardisik < ARDISIK_ONAY)
        ? t("ai.pro.asama.dogrulaniyor", { organAdi, ardisik, onay: ARDISIK_ONAY })
        : t("ai.pro.asama.konumlandi", { organAdi, guvenYuzde, sinirda: dusukGuven ? t("ai.pro.asama.sinirda") : "" })
      : catDetected
        ? t("ai.pro.asama.hayvanGorunuyor", { organAdi, gecikmeIpucu })
        : t("ai.pro.asama.hayvanAraniyor", { gecikmeIpucu });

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
      ? asamaMetniArastirma({
          ozne: modelProf.ozne,
          ozneIpucu: hazirlikGecen >= OZNE_IPUCU_MS && !yonlendirmeEngeli ? modelProf.ozneIpucu : "",
          hedefEtiketi: modelProf.hedefEtiketi,
          hedefEtiketiKucuk: modelProf.hedefEtiketiKucuk,
          ozneVar: IS_WEB ? ozneVar || catDetected : catDetected,
          localized: detected,
          hedefSayisi: hedefAdaylari.length,
          yontem: yontemAktif,
          kapiEylem: kapiEylemAktif,
          kapiEylemKodu,
          kapiUyari: hazirlik ? kapiUyari : "",
          guvenYuzde,
          gecikmeIpucu: yonlendirmeEngeli ? "" : gecikmeIpucu,
        })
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
  const baslatKapali = !running && (arastirmaMobilKapali || (arastirmaKipi && !hedefModeli) || fantomKalinligiYok);
  /** ⚠️ GI3 GB-B5 · D1.82 · Y47 (sahip): ana düğmenin kilidi YALNIZ başlatma yönünde. Çalışırken `busy` (kendi `/ai/pro/stop` isteği
   *  askıda, ≤ 8 sn) yalnız görünümdür — eskiden `disabled={busy || baslatKapali}` ikinci Durdur basışını yutuyordu (idempotent STOP). */
  /** UX-084 (istem 136B G5b-3a): araştırmada hazırlık sürerken AYNI işi yapan 4 çıkış vardı (pasif görünümlü "Hazırlanıyor…" — basınca
   *  hazırlığı YENİDEN başlatıyordu —, ayrı "Hazırlığı durdur", şeritte "Vazgeç", üstte "‹ Geri") → ana düğme "Hazırlığı durdur" olur,
   *  öbürleri kalkar (kedi ekranı AYNEN). Tek çıkış HİÇ kilitlenmez (Y47: kilit yalnız başlatma yönünde — hazırlık sürerken kart
   *  yoklaması `fantomEksik`'i sonradan getirse de durdurulabilir). */
  const hazirlikCikisi = arastirmaKipi && hazirlik && !running;
  const toggleKilitli = !running && !hazirlikCikisi && (busy || baslatKapali || isaretDenetleniyor);
  /** Y142: kedi panelinde sürüş KAPALI (durum ucu söyledi) → başlatma düğmesi yalnız analiz + öneri yapar ve bunu SÖYLER. */
  const kediSurusKapali = !arastirmaKipi && kediSurusAcik === false;
  const ornekSozluk = profilSozlugu({ researcher: arastirmaKipi }); // UX-036
  const baslatKapaliNedeni = arastirmaMobilKapali
    ? t("ai.pro.baslatKapali.mobil")
    : fantomKalinligiYok
      ? t("ai.pro.baslatKapali.fantomKalinligi")
      : t("ai.pro.baslatKapali.modelYok");

  /** UX-035 (G5b-3b): ölçüm (canlı metrikler + güven dökümü) — kedide kamera kutusunun altında, araştırmada ana düğmenin altında. */
  const olcumBolumu = (
    <>
        {/* Canlı metrikler */}
        <View style={styles.metricRow}>
          <Metric
            label={arastirmaKipi ? modelProf.hedefEtiketi : t("ai.pro.metrik.organ")}
            value={detected ? (izgaraDogrulanmadi ? t("ai.pro.metrik.dogrulanmadi") : t("ai.pro.metrik.bulundu")) : "—"}
          />
          <Metric
            label={t("ai.pro.metrik.guven")}
            value={!kameraKoptu && !izgaraDogrulanmadi && typeof reliability === "number" ? t("ai.ortak.yuzde", { deger: Math.round(reliability * 100) }) : "—"}
          />
          <Metric label="X (mm)" value={`${targetX ?? "—"}`} />
          <Metric label="Y (mm)" value={`${targetY ?? "—"}`} />
          <Metric label="Z (mm)" value={`${targetZ ?? "—"}`} />
        </View>

        {/* Sunum-katmanı XAI (2026-08-26): "Güven %X"in NEDENİ — operatör düşük güvenin poz mu,
            maske-dışı mı, kalibrasyonsuzluk mu olduğunu görür. Eski backend alanı göndermez → gizli. */}
        {/* ⚠️ Sahip 2026-09-12: "üç nokta sorunu ve devamını göremeyiş" — güven dökümü bir
            CÜMLEDİR ve iki satırda kesildiğinde gerekçenin yarısı (kalibrasyon uyarısı dahil)
            okunamıyordu. Artık dokunuşla açılıyor. */}
        {guvenDokumu && typeof guvenDokumu.pose_confidence === "number" ? (
          <GenisletilebilirMetin style={styles.guvenDokumu} satir={2} testID="aipro-guven-dokumu">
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
          </GenisletilebilirMetin>
        ) : null}
    </>
  );
  /** 3B konum rozeti + hedef listesi (yalnız araştırma; UX-035: ana düğmenin altında). */
  const hedefBolumu = (
    <>
          <KalibrasyonRozeti
            yontem={yontemAktif}
            // UX-083: hazırlıkta konum yöntemi gelmeden "3B konum ölçülüyor — ilk ölçüm bekleniyor" ayrı ileti olarak çıkmaz — adım şeritteki
            // ilerleme satırında (◌ kabin konumu).
            // UX-045: kapı kalite / yerleşim nedeniyle kesip konum yokken rozet ("konum ölçülüyor") şeritteki nedenle ÇELİŞMESİN — tek durum şeritte.
            gorunur={(hazirlik || running) && !kameraKoptu && (running || !!yontemAktif) && !(hazirlik && kapiUyari && !detected)}
            kameraAcik={hazirlik || running}
            localized={detected}
            kapiEylem={kapiEylemAktif}
          />
          <HedefListesi
            hedefler={hedefAdaylari}
            seciliId={organId}
            onSec={changeOrgan}
            otomatikMi
            kilitli={running}
          />
          {running && hedefAdaylari.length > 0 && !(snapshot && sessionUnverified(snapshot, haveRealData)) ? (
            <Text style={styles.note} testID="ai-pro-hedef-kilit">{t("ai.pro.hedef.seansKilit")}</Text>
          ) : null}
    </>
  );

  return (
    <View style={styles.wrap}>
      {/* SERT ONAY KAPISI (2026-08-06): AI önerisi hekime gösterilir; onaylanmadan seans
          BAŞLAMAZ. Kapatmak reddetmek DEĞİLdir — öneri süresi dolunca kendiliğinden düşer.
          D2.E10 (İG-6.27): pencere ÖNERİ KİMLİĞİYLE anahtarlı → her yeni öneride TEMİZ açılır; önceki önerinin red formu
          ve gerekçesi yeni öneriye taşınmaz (tek dokunuş p2'yi p1'in gerekçesiyle reddediyordu). */}
      <AiSpecApprovalModal
        key={proposal?.proposalId ?? "oneri-yok"}
        visible={!!proposal}
        specs={proposal?.specs ?? null}
        meta={proposal?.meta ?? null}
        hedefGosterim={proposal?.hedefGosterim}
        personLine={sessionPersonLine(kullaniciKipi, sessionPerson)}
        organName={
          arastirmaKipi
            ? hedefEtiket || modelProf.hedefEtiketi
            : ORGANS.find((o) => o.id === (proposal?.specs?.organ_id ?? organId))?.name
        }
        busy={approvalBusy}
        surusKapali={oneriSurusuKapali(proposal, kediSurusAcik)}
        onApprove={approveAndStart}
        onReject={rejectProposal}
        onDismiss={() => {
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

      {/* GİRİŞ CÜMLESİ: bir iddia değil KURAL — bu ekran onay olmadan bobin çalıştırmaz. */}
      <Text style={styles.note}>
        {arastirmaKipi
          ? arastirmaMobilKapali
            ? t("ai.pro.not.arastirmaMobil")
            : t("ai.pro.not.arastirmaGiris")
          : kediSurusKapali
            ? IS_WEB
              ? t("ai.pro.not.kediWebOneri")
              : t("ai.pro.not.kediMobilOneri")
            : IS_WEB
            ? t("ai.pro.not.kediWebSeans")
            : t("ai.pro.not.kediMobilSeans")}
      </Text>

      {/* UX-036: ÖRNEK — araştırmada akışın 1. adımı (eskiden "örnek seçilmedi" sorusu Başlat'ta, seçici sayfanın en üstündeydi). Örnek
          seçiliyse satır yok (sayfa üstündeki "Örnek / Denek: X ▾" şeridi AYNEN). */}
      {arastirmaKipi && !running && !patientName?.trim() ? (
        <View style={styles.ornekAdimi} testID="aipro-ornek-adimi">
          <Text style={styles.label}>{ornekSozluk.secKisa}</Text>
          <Text style={styles.note} testID={orneksizKarar ? "aipro-orneksiz-karar" : undefined}>
            {orneksizKarar ? t("ai.pro.orneksizKarar") : ornekSozluk.uyari}
          </Text>
          {ornekSeciciAcik ? (
            <OrnekSecici onKapat={() => setOrnekSeciciAcik(false)} />
          ) : (
            <View style={styles.ornekSatiri}>
              <TouchableOpacity
                style={[styles.ornekDugme, { minHeight: touch.min }]}
                onPress={() => setOrnekSeciciAcik(true)}
                accessibilityRole="button"
                testID="aipro-ornek-sec"
              >
                <Text style={styles.ornekDugmeMetni}>{ornekSozluk.secKisa}</Text>
              </TouchableOpacity>
              {orneksizKarar ? null : (
                <TouchableOpacity
                  style={[styles.ornekDugme, styles.ornekDugmeIkincil, { minHeight: touch.min }]}
                  onPress={() => setOrneksizKarar(true)}
                  accessibilityRole="button"
                  testID="aipro-orneksiz-devam"
                >
                  <Text style={styles.ornekDugmeMetni}>{t("ai.pro.orneksizDevam")}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      ) : null}

      {/* ADIM 1 — MODEL: yalnız araştırma kipinde (karar #13: gizleme SİMETRİK). */}
      {arastirmaKipi ? (
        <ModelSecimKartlari
          modeller={secilebilirModeller}
          secili={hedefModeli}
          onSec={setHedefModeli}
          kilitli={modelKilitli}
          kilitNedeni={t("ai.pro.modelKilitli")}
          kurulum={kurulum}
          arastirmaAcik={arastirmaAcik}
          fantomAcik={fantomAcik}
        />
      ) : null}

      {/* T3 · Y189: araştırma modelinde Koşullu | Koşulsuz (hazırlık / seans sürerken kilitli — kip mühürdedir). */}
      {arastirmaKipi && (hedefModeli === "petri" || hedefModeli === "fantom") ? (
        <KosulSecici kosulsuz={kosulsuz} onDegis={setKosulsuz} kilitli={modelKilitli} testID="ai-pro-kosul" />
      ) : null}
      {arastirmaKipi && sunucuKosulsuz && (hazirlik || running) ? (
        <Text testID="ai-pro-kosulsuz-rozeti" style={[styles.note, { color: colors.warning, fontWeight: "bold" }]}>
          {t("ai.pro.kosulsuzEtkin")}
        </Text>
      ) : null}

      {/* T3 · Y190: kabin kamerası seçimi burada (Ayarlar'dan kalktı) — bu makinede; hazırlık / seans kamerayı tutarken kilitli. */}
      {/* UX-088: AI Pro'da özet kip — kamera seçili + bağlıysa kart gizli, değilse tek ileti + [Kameraları tara]. */}
      {/* INC-B-18: kamera sorunu varken (ya da görüldüyse, kamera yeniden kare verene dek) kart özet kipinde de görünür. */}
      {kabinKamerasiKullanilir() ? (
        <KabinKamerasiKarti kilitli={modelKilitli} ozet sorun={kameraSorunuSimdi || kameraSorunuGoruldu} />
      ) : null}
      {/* KD · Y260: kabin kalibrasyonu (sabit düzlem) — araştırma modelinde, HER platformda (kare arka uçtaki kabin kamerasından gelir);
          hazırlık / seans sürerken kilitli (sunucu da 409 verir). Petri / fantom sürüşü geçerli kalibrasyon olmadan başlamaz (Y259). */}
      {arastirmaKipi && (hedefModeli === "petri" || hedefModeli === "fantom") ? (
        <KabinKalibrasyonuKarti
          model={hedefModeli}
          kilitli={modelKilitli}
          onFantomEksik={setFantomEksik}
          onKalibrasyonYok={setKalibrasyonYok}
          kameraOynamis={hazirlik && kapiEylemKodu === "kamera_oynamis"}
        />
      ) : null}

      {/* Kamera görüntüsü: web = sunucudan (Image), mobil = telefon kamerası (CameraView) */}
      {/* TG 12: genişlik DIŞ kaptan ölçülür (kutu kendi genişliğini değiştirir; kendini ölçse ölç → daralt → ölç döngüsü kurulurdu) ve her
          yerleşimde yenilenir — eskiden yalnız ilk ölçü tutuluyor, telefon yan çevrilince ya da pencere değişince kutu eski boyda kalıyordu. */}
      <View
        testID="ai-pro-kamera-alani"
        style={styles.camAlani}
        onLayout={(e) => setKutuW(Math.round(e.nativeEvent.layout.width))}
      >
      <View
        testID="ai-pro-kamera-kutusu"
        style={[styles.camBox, kutu ? { width: kutu.width, height: kutu.height, alignSelf: "center" } : null]}
      >
        {kameraKoptu ? (
          <View style={styles.kameraIleti} testID="aipro-kamera-koptu" accessibilityRole="alert">
            <Text style={styles.kameraIletiMetin}>{t("ai.pro.kamera.koptu")}</Text>
          </View>
        ) : yenidenBaglandi ? (
          <View style={styles.kameraIleti} testID="aipro-kamera-yeniden-baglandi">
            <Text style={styles.kameraIletiMetin}>{t("ai.pro.kamera.yenidenBaglandi")}</Text>
          </View>
        ) : null}
        {IS_WEB ? (
          overlayB64 ? (
            <>
              <Image source={{ uri: `data:image/jpeg;base64,${overlayB64}` }} style={styles.cam} resizeMode="contain" />
              {/* DA-20: hazırlık da seans da yokken kutuda duran kare geçmişten — canlı sanılmasın. */}
              {running || hazirlik ? null : <Text testID="aipro-son-goruntu" style={styles.sonGoruntu}>{t("ai.pro.kamera.sonGoruntu")}</Text>}
            </>
          ) : (
            // B3 (siyah ekran): `hazirlik` burada YOK SAYILIYORDU → önizleme açıkken kutu "AI Pro durdu."
            // yazarken hemen altındaki şerit "Hayvan aranıyor…" diyordu (çelişki). Hata varsa NEDENİ göster.
            <Text style={styles.camPlaceholder}>
              {hazirlikHata
                ? `⚠️ ${hazirlikHata}`
                : running
                  ? t("ai.pro.kamera.goruntuBekleniyor")
                  : hazirlik
                    ? kameraKareYok
                      ? t("ai.pro.kamera.goruntuYok")
                      : t("ai.pro.kamera.sunucuAciliyor")
                    : t("ai.pro.kamera.durdu")}
            </Text>
          )
        ) : (running || hazirlik) && permission?.granted ? (
          // ⚠️ `hazirlik` ŞART (2026-08-24): kamera YALNIZ `running` iken monte ediliyordu →
          // hazırlık aşamasında `cameraRef.current` null kalıyor ve kare HİÇ çekilemiyordu.
          // Kare akışı düzeltilse bile bu tek başına lokalizasyonu imkânsız kılardı (aynı
          // kilitlenmenin ikinci halkası).
          <View style={styles.cam}>
            <CameraView ref={cameraRef} style={styles.cam} facing={facing} />
            {overlayB64 ? (
              <Image source={{ uri: `data:image/jpeg;base64,${overlayB64}` }} style={styles.camOverlay} resizeMode="contain" />
            ) : null}
            <TouchableOpacity style={styles.flipBtn} onPress={() => setFacing((f) => (f === "back" ? "front" : "back"))}
              accessibilityRole="button" accessibilityLabel={t("ai.pro.kamera.cevirEtiketi")}>
              <Text style={styles.flipText}>🔄</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <Text style={styles.camPlaceholder}>
            {running || hazirlik ? t("ai.pro.kamera.izinBekleniyor") : t("ai.pro.kamera.durduBaslat")}
          </Text>
        )}
        {/* ADIM 3 — hedefi KARE ÜSTÜNDEN seç (yalnız araştırma; kedide hedef organ çiplerinden).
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

      {/* UX-035 (G5b-3b): araştırmada canlı metrikler + güven dökümü ana düğmenin ALTINDA (aşağıda); kedi ekranı AYNEN. */}
      {arastirmaKipi ? null : olcumBolumu}

      {/* Y300 (ODD B-1): sabit numune seansında ölçüm doğrulanamadı → son onaylı plan sürüyor (kalan sn) ya da pencere doldu,
          bobinler durduruldu → sunucunun NEDENİ (eylem söyler). Yalnız seans sürerken; kedi hattında alanlar boş. */}
      {/* TE-4 (Y521): kayıp (kamera / hedef / plaka) sonrası sürüş DURAKLATILDI — kaynak dönse de kendiliğinden sürmez: neden + Sürdür
          (operatör onayı) + Bitir (= Durdur; ASLA kilitlenmez). Sabit numunede sunucunun ayrıntılı nedeni de bu kutuda. */}
      {running && kayipNedeni !== null ? (
        <View style={[styles.hazirlikKutu, styles.hazirlikKutuUyari, styles.kayipKutu]} testID="aipro-kayip-duraklatildi" accessibilityRole="alert">
          <Text style={styles.hazirlikMetin} testID="aipro-kayip-baslik">
            {kayipBaslamadi
              ? t("ai.pro.kayip.baslikBaslamadi", { neden: kayipNedenMetni })
              : t("ai.pro.kayip.baslik", { neden: kayipNedenMetni })}
          </Text>
          {IS_WEB && v?.surusDurduNeden ? (
            <Text style={styles.hazirlikMetin} testID="aipro-kayip-ayrinti">{v.surusDurduNeden}</Text>
          ) : null}
          {/* Y782: ölçüm yavaşsa kaybolan görüntü yok; yapılacağı sunucunun metni söylüyor, gelmediyse (telefon) burada yazar. */}
          {kayipNedeni !== "yavas" ? (
            <Text style={styles.kayipAciklama}>{t("ai.pro.kayip.aciklama")}</Text>
          ) : IS_WEB && v?.surusDurduNeden ? null : (
            <Text style={styles.kayipAciklama}>{t("ai.pro.kayip.aciklamaYavas")}</Text>
          )}
          <View style={styles.kayipDugmeler}>
            <TouchableOpacity
              style={[styles.kayipSurdur, busy && styles.kayipSurdurPasif]}
              onPress={surdur}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={t("ai.pro.kayip.surdurEtiket")}
              testID="aipro-kayip-surdur"
            >
              <Text style={styles.kayipSurdurMetin}>{t("ai.pro.kayip.surdur")}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.hazirlikIptal}
              onPress={stop}
              accessibilityRole="button"
              accessibilityLabel={t("ai.pro.kayip.bitirEtiket")}
              testID="aipro-kayip-bitir"
            >
              <Text style={styles.hazirlikIptalMetin}>{t("ai.pro.kayip.bitir")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : running && IS_WEB && v?.surusDurduNeden ? (
        <View style={[styles.hazirlikKutu, styles.hazirlikKutuUyari]} testID="aipro-surus-durdu-neden" accessibilityRole="alert">
          <Text style={[styles.hazirlikMetin, styles.hazirlikMetinKap]}>{v.surusDurduNeden}</Text>
        </View>
      ) : running && IS_WEB && typeof v?.dogrulamaKalanSn === "number" ? (
        <View style={styles.hazirlikKutu} testID="aipro-dogrulama-suruyor">
          <Text style={[styles.hazirlikMetin, styles.hazirlikMetinKap]}>
            {t("ai.pro.dogrulamaSuruyor", { sn: v.dogrulamaKalanSn })}
          </Text>
        </View>
      ) : null}

      {/* HAZIRLIK ŞERİDİ — aşamayı ve çıkış yolunu gösterir (2026-08-24). */}
      {hazirlik ? (
        <View style={[styles.hazirlikKutu, dusukGuven && styles.hazirlikKutuUyari]}>
          {/* AP-21: `GenisletilebilirMetin` stili içteki METNE gider; satırda esneyen onun KABI olmalı — yoksa uzun kapı nedeni
              "Vazgeç"i şeridin dışına iter (D ekran görüntüsü 14-11). */}
          <View style={styles.hazirlikMetinKap} testID="aipro-hazirlik-metin-kap">
            {/* UX-083: hazırlığın ilk saniyelerinde 3 ayrı ileti (kamera açılıyor · konum ölçülüyor · yerleştirme ipucu) yerine TEK ilerleyen
                satır: ✓ / ◌ kamera · kabin konumu · özne (yalnız araştırma, konumlanana dek). */}
            {arastirmaKipi && !detected && !oneriHatasi ? (
              <Text style={styles.hazirlikIlerleme} testID="aipro-hazirlik-ilerleme">
                {t("ai.pro.hazirlikIlerleme", {
                  kamera: overlayB64 ? "✓" : "◌",
                  // INC-B-19 (G5b3a-4): kapı kesiyorken (kamera oynamış / kalite …) "✓ kabin konumu" DENMEZ — konum yöntemi bilinse de kullanılamıyor
                  konum: yontemAktif && !kapiEylemAktif && !kapiUyari ? "✓" : "◌",
                  // DA-12 (INC-M-3 (3)): plaka görünse de ızgarası doğrulanmadıysa "✓ petri plakası" DENMEZ — kapı metni "Plaka doğrulanmadı" diyor
                  ozne: (ozneVar || catDetected) && !izgaraDogrulanmadi ? "✓" : "◌",
                  ozneAdi: modelProf.ozne,
                })}
              </Text>
            ) : null}
            {/* BG56: sunucunun nedeni + yapılacağı birkaç cümledir — üç satırda kesilmez. */}
            <GenisletilebilirMetin style={styles.hazirlikMetin} satir={oneriHatasi ? 10 : 3} testID="aipro-hazirlik-metni">
              {(detected && durationError) || oneriHatasi || seritMetni}
            </GenisletilebilirMetin>
          </View>
          {/* UX-045: kapı nedeni (ör. "Görüntü çok parlak — oda ışığını azaltın") şeritteyken eylem yanında: [Tekrar dene] konumu hemen yeniden
              ölçer (`relocalize`; hazırlık zaten açık — start() kapılarından geçilmiş). */}
          {hazirlikCikisi && kapiUyari && !detected ? (
            <TouchableOpacity
              style={[styles.hazirlikIptal, { minHeight: touch.min, justifyContent: "center" }]}
              onPress={() => void relocalize()}
              accessibilityRole="button"
              testID="aipro-kapi-tekrar-dene"
            >
              <Text style={styles.hazirlikIptalMetin}>{t("ortak.tekrarDene")}</Text>
            </TouchableOpacity>
          ) : null}
          {hazirlikCikisi ? null : (
          <TouchableOpacity
            style={styles.hazirlikIptal}
            onPress={vazgec}
            accessibilityRole="button"
            accessibilityLabel={t("ai.pro.hazirlikIptal")}
          >
            <Text style={styles.hazirlikIptalMetin}>{t("ortak.vazgec")}</Text>
          </TouchableOpacity>
          )}
        </View>
      ) : null}
      {/* BG68: ret sonrası ne olduğu yazar — pencere kapanınca ekranda hiçbir iz kalmıyordu. */}
      {oneriReddedildi && !hazirlik && !running && !proposal ? (
        <Text style={styles.note} testID="aipro-oneri-reddedildi" accessibilityLiveRegion="polite">{t("ai.pro.oneriReddedildi")}</Text>
      ) : null}
      {/* TE-9: kapatılan öneri bastırıldı — canlı görüntü sürer; konum değişince kendiliğinden, şimdi görmek için düğme. */}
      {hazirlik && oneriBastirildi && !proposal ? (
        <View testID="aipro-oneri-kapatildi">
          <Text style={styles.note}>{t("ai.pro.oneriKapali.not")}</Text>
          <TouchableOpacity
            style={styles.hazirlikDurdur}
            onPress={oneriyiGoster}
            accessibilityRole="button"
            accessibilityLabel={t("ai.pro.oneriKapali.gosterEtiket")}
            testID="aipro-oneriyi-goster"
          >
            <Text style={styles.hazirlikDurdurMetin}>{t("ai.pro.oneriKapali.goster")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {/* TE-1 (Y522): `kamera_oynamis` kilidinden çıkış — yalnız web (sunucu kamerası) hazırlığında; sonuç hazırlık bitince şeritte. */}
      {hazirlik && IS_WEB && kapiEylemKodu === "kamera_oynamis" ? (
        <TouchableOpacity
          style={styles.hazirlikDurdur}
          onPress={isaretDenetle}
          accessibilityRole="button"
          accessibilityLabel={t("ai.pro.isaretDenetle.etiket")}
          testID="aipro-isaret-denetle"
        >
          <Text style={styles.hazirlikDurdurMetin}>{t("ai.pro.isaretDenetle.surdur")}</Text>
        </TouchableOpacity>
      ) : null}
      {!hazirlik && (isaretDenetleniyor || isaretSonucu) ? (
        <View style={styles.hazirlikKutu} testID="aipro-isaret-sonucu">
          <Text style={[styles.hazirlikMetin, styles.hazirlikMetinKap]}>
            {isaretDenetleniyor ? t("ai.kalibrasyon.isaret.denetleniyor") : isaretSonucu}
          </Text>
        </View>
      ) : null}

      {/* Organ seçimi — KEDİ hattı. Araştırmada GİZLİ: fantom/petri hedefi kare üstünden seçilir. */}
      {arastirmaKipi ? null : (
        <>
      <Text style={styles.label}>{t("ai.pro.hedefOrgan")}</Text>
      <View style={styles.organGrid}>
        {ORGANS.map((o) => (
          <TouchableOpacity
            key={o.id}
            style={[styles.organChip, organId === o.id && styles.organChipActive]}
            onPress={() => changeOrgan(o.id)}
            accessibilityRole="button"
            accessibilityState={{ selected: organId === o.id }}
            accessibilityLabel={t("ai.pro.hedefOrganEtiket", { name: o.name })}
          >
            <Text style={[styles.organText, organId === o.id && styles.organTextActive]}>{o.name}</Text>
          </TouchableOpacity>
        ))}
      </View>
        </>
      )}

      {/* ODK8: AI Pro frekansı (Hz) — öneri mühürüne yazılır; seans sürerken değiştirilemez */}
      <Text style={styles.label}>{t("ai.pro.frekans.etiket")}</Text>
      <View style={styles.organGrid} accessibilityRole="radiogroup" accessibilityLabel={t("ai.pro.frekans.etiket")}>
        {AI_PRO_FREKANSLARI.map((f) => (
          <TouchableOpacity
            key={f}
            testID={`aipro-frek-${f}`}
            style={[styles.organChip, frek === f && styles.organChipActive]}
            onPress={() => setFrek(f)}
            disabled={running}
            accessibilityRole="radio"
            accessibilityState={{ checked: frek === f, disabled: running }}
            accessibilityLabel={t("ai.pro.frekans.secenek", { f })}
          >
            <Text style={[styles.organText, frek === f && styles.organTextActive]}>{t("ai.pro.frekans.secenek", { f })}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Süre + kalibrasyon */}
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>{t("ai.pro.sure")}</Text>
          <TextInput style={styles.input} value={duration} onChangeText={setDuration} keyboardType="numeric" editable={!running} selectTextOnFocus testID="aipro-duration" />
          {durationError !== null ? <Text style={styles.durationError} accessibilityRole="alert" accessibilityLiveRegion="polite">{durationError}</Text> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>{t("ai.pro.kalan")}</Text>
          <Text style={styles.countdown}>{running && !stopping ? fmtSec(remaining) : "—"}</Text>
        </View>
        {/* UX-090 (istem 136B G5b-3a): araştırmada "Yeniden Konumla" ana düğmeyle AYNI işi yapıyordu (üstelik start() kapılarını —
            model seçimi, fantom kalınlığı, örneksiz onayı — atlayarak) ve seans bitince yeşil "✓ Konumlandı" kalıyordu → yalnız kedi ekranında. */}
        {arastirmaKipi ? null : (
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <TouchableOpacity
          style={[styles.calBtn, localized && styles.calBtnDone]}
          onPress={relocalize}
          accessibilityRole="button"
          accessibilityLabel={localized ? t("ai.pro.yenidenKonumla.konumlandiEtiket") : t("ai.pro.yenidenKonumla.etiket")}
        >
            <Text style={styles.calBtnText} numberOfLines={2}>{localized && (hazirlik || running) ? t("ai.pro.yenidenKonumla.konumlandi") : t("ai.pro.yenidenKonumla.dugme")}</Text>
          </TouchableOpacity>
        </View>
        )}
      </View>

      {/* TEL-2: mobilde kamera izni reddedildiyse KALICI kutu (eskiden hiçbir şey olmuyordu). */}
      <IzinKutusu tur={izin.red} onKapat={izin.kapat} />
      {/* UX-035 + UX-091 (G5b-3b): ana düğme kabı — web araştırmada YAPIŞKAN (alttan sabit, opak zemin): uzun sayfada kaydırırken de
          görünür. Kedi ekranı / mobil AYNEN (akışta). INC-B-24 (a) (Y660): YALNIZ alt menüsüz kabukta (kenar çubuğu / ray) — telefon
          kabuğunda kaydırma alanının alt şeridini kabuğun mutlak konumlu alt menüsü örter, takılı düğme menünün ARKASINDA kalıyordu
          (RN-web yığın bağlamı); orada kap akışta (frekans / sürenin hemen altında). */}
      <View
        testID="ai-pro-ana-dugme-kabi"
        style={IS_WEB && arastirmaKipi && shellKind !== "bottom" ? styles.anaDugmeYapiskan : undefined}
      >
        {/* Start / Stop */}
        {/* a11y: otonom TEDAVİ başlatan/durduran düğmede rol ve etiket yoktu → ekran okuyucu
            kullanan operatör butonu ayırt edemiyordu. Durum da `accessibilityState` ile bildirilir. */}
        <TouchableOpacity
          style={[
            styles.toggle,
            running ? styles.toggleStop : hazirlikCikisi ? styles.toggleHazirlikDurdur : styles.toggleStart,
            // INC-B-25 (B-G5b-3b-5 / -03): işaret denetimi sürerken de pasif → SOLUK (basılabilir görünüp tepkisiz kalmasın).
            // INC-B-31 (DG-3): soluk ⇔ PASİF (`toggleKilitli`) — sürüşte Durdur isteği beklenirken etkin Durdur soluk görünmez (Y47).
            toggleKilitli && { opacity: 0.5 },
          ]}
          onPress={running ? stop : hazirlikCikisi ? () => { void vazgec(); } : start}
          testID={hazirlikCikisi ? "ai-pro-hazirlik-durdur" : undefined}
          disabled={toggleKilitli}
          accessibilityRole="button"
          accessibilityState={{ busy, selected: running, disabled: toggleKilitli }}
          accessibilityLabel={
            running
              ? t("ai.pro.dugme.durdurEtiket")
              : hazirlikCikisi
                ? t("ai.pro.dugme.hazirligiDurdurEtiket")
                : kediSurusKapali
                ? t("ai.pro.dugme.analizOneriEtiket")
                : t("ai.pro.dugme.baslatEtiket")
          }
          accessibilityHint={
            running
              ? t("ai.pro.dugme.durdurIpucu")
              : hazirlikCikisi
                ? t("ai.pro.hazirlikIptal")
                : baslatKapali
                ? baslatKapaliNedeni
                : isaretDenetleniyor
                ? t("ai.kalibrasyon.isaret.denetleniyor") // INC-B-25: kilidin nedeni
                : kediSurusKapali
                  ? t("ai.pro.dugme.analizOneriIpucu")
                  : t("ai.pro.dugme.baslatIpucu")
          }
        >
          <Text style={styles.toggleText} numberOfLines={1} adjustsFontSizeToFit>{stopping ? t("kontrol.ekran.durduruluyor") : running ? t("ai.pro.dugme.durdur") : hazirlikCikisi ? t("ai.pro.dugme.hazirligiDurdur") : hazirlik ? t("ai.pro.dugme.hazirlaniyor") : arastirmaKipi ? t("ai.pro.dugme.hazirligiBaslat") : kediSurusKapali ? t("ai.pro.dugme.analizOneri") : t("ai.pro.dugme.baslat", { f: frek })}</Text>
        </TouchableOpacity>
      </View>
      {/* ODD K-3 (ODK-B keşfi 18-11, sahip 14.png): hazırlık sürerken ana düğme pasif görünümlü "Hazırlanıyor…" ve iptal yalnız şeritteki
          küçük "Vazgeç"ti → hazırlıkta GÖRÜNÜR, büyük "Hazırlığı durdur" (aynı `vazgec`: önizleme durur, kamera bırakılır). */}
      {hazirlik && !running && !arastirmaKipi ? (
        <TouchableOpacity
          style={[styles.hazirlikDurdur, { minHeight: touch.min }]}
          onPress={vazgec}
          accessibilityRole="button"
          accessibilityLabel={t("ai.pro.dugme.hazirligiDurdurEtiket")}
          testID="ai-pro-hazirlik-durdur"
        >
          <Text style={styles.hazirlikDurdurMetin}>{t("ai.pro.dugme.hazirligiDurdur")}</Text>
        </TouchableOpacity>
      ) : null}
      {/* Y142: neden + eylem GÖRÜNÜR (yalnız erişilebilirlik ipucuna yazmak "düğme bozuk" izlenimi verirdi). */}
      {kediSurusKapali && !running ? (
        <Text style={styles.note} testID="ai-pro-kedi-surus-kapali">{kediSurusKapaliMetni()}</Text>
      ) : null}
      {/* ⚠️ Pasif düğmenin SEBEBİ GÖRÜNÜR olmalı: yalnız `accessibilityHint`e yazmak, ekran
          okuyucu kullanmayan operatöre "düğme çalışmıyor" (yazılım arızası) izlenimi verirdi. */}
      {baslatKapali ? <Text style={styles.note}>{baslatKapaliNedeni}</Text> : null}
      {/* UX-046: kalibrasyon yoksa nedeni ÖNCEDEN söylenir (başlatma kapatılmaz — "kalibre etmeden devam" kararı UX-095 / Servis; sunucu
          kalibrasyonsuz sürmez, Y259). Hazırlıkta da aynı satır (numune ipucu yerine). */}
      {kalibrasyonYok && !running ? (
        <Text style={[styles.note, { color: colors.warning, fontWeight: "600" }]} testID="aipro-kalibrasyon-yok">
          {t("ai.pro.kalibrasyonYok")}
        </Text>
      ) : null}

      {/* UX-035 (G5b-3b): araştırmada ölçüm + konum rozeti + hedef listesi ana düğmenin ALTINDA — düğme ~3 ekran aşağıdaydı. */}
      {arastirmaKipi ? (
        <>
          {olcumBolumu}
          {hedefBolumu}
        </>
      ) : null}

      {/* Per-coil diagnostik tablo (7 bobin; bobin 8 kapalı). UX-089 (istem 136B G5b-3a): boştayken 7 satır "0 Hz 0% 0°" sayfayı uzatıyordu →
          araştırmada seans sürmüyorken katlı "📊 Bobin ayrıntısı ▸" (dokununca açılır); seans sürerken AÇIK; kedi ekranı AYNEN. Y54 plan dışı
          notu katın DIŞINDA. */}
      {running || !arastirmaKipi ? (
        <Text style={styles.label}>{t("ai.pro.bobinDiagnostigi")}</Text>
      ) : (
        <TouchableOpacity
          onPress={() => setBobinAyrintisiAcik((a) => !a)}
          style={{ minHeight: touch.min, justifyContent: "center" }}
          accessibilityRole="button"
          accessibilityState={{ expanded: bobinAyrintisiAcik }}
          testID="ai-pro-bobin-ayrintisi-ac"
        >
          <Text style={styles.label}>{bobinAyrintisiAcik ? t("ai.pro.bobinAyrintisiKapat") : t("ai.pro.bobinAyrintisiAc")}</Text>
        </TouchableOpacity>
      )}
      {/* Y54 (sahip): operatörün durdurduğu bobin otomasyona yenilmez — neden AÇIKÇA yazılır ("sürülmedi" yetmez). */}
      {tabloBobinleri.some((c) => c.planDisi) ? (
        <Text style={styles.note} testID="ai-pro-plan-disi">
          {tabloBobinleri
            .filter((c) => c.planDisi)
            .map((c) => t("ai.pro.planDisiBobin", { id: c.id }))
            .join(" · ")}
        </Text>
      ) : null}
      {running || !arastirmaKipi || bobinAyrintisiAcik ? (
      <View style={styles.table}>
        <View style={styles.tr}>
          <Text style={[styles.th, { flex: 1 }]}>{t("ai.pro.tablo.bobin")}</Text>
          <Text style={[styles.th, { flex: 1 }]}>{t("kontrol.bobin.frekans")}</Text>
          <Text style={[styles.th, { flex: 1 }]}>{t("kontrol.bobin.duty")}</Text>
          <Text style={[styles.th, { flex: 1 }]}>{t("kontrol.sinir.faz")}</Text>
        </View>
        {(tabloBobinleri.length ? tabloBobinleri : Array.from({ length: STM_BOBIN_SAYISI }, (_, i): Coil => ({ id: i + 1, freq: 0, duty: 0, phase: 0 }))).map((c) => (
          <View key={c.id} style={styles.tr}>
            <Text style={[styles.td, { flex: 1 }]}>{c.id}</Text>
            <Text style={[styles.td, { flex: 1 }]}>{c.freq} Hz</Text>
            <Text style={[styles.td, { flex: 1 }]}>
              {c.planDisi
                ? t("ai.pro.tablo.planDisi")
                : c.suruldu === false
                  ? c.duty > 0
                    ? t("ai.pro.tablo.surulmediPlan", { duty: c.duty })
                    : t("ai.pro.tablo.surulmedi")
                  : `${c.duty}%`}
            </Text>
            <Text style={[styles.td, { flex: 1 }]}>{c.phase}°</Text>
          </View>
        ))}
      </View>
      ) : null}
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  note: { color: colors.textMuted, fontSize: typography.small, fontStyle: "italic" },
  // Sunum-katmanı XAI (2026-08-26): güven dökümü satırı — küçük, sessiz, metrik altına.
  guvenDokumu: { color: colors.textMuted, fontSize: typography.small, marginTop: 4 },
  camAlani: { width: "100%" },
  camBox: {
    // Yükseklik artık ÖLÇÜLEN kutudan (oran kilidi); bu yalnız ölçüm gelene kadarki taban.
    width: "100%", minHeight: rs(200), backgroundColor: "#000", borderRadius: 12,
    alignItems: "center", justifyContent: "center", overflow: "hidden",
    borderWidth: 1, borderColor: "#1e3a5f",
  },
  cam: { width: "100%", height: "100%" },
  camOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%" },
  sonGoruntu: { position: "absolute", left: spacing.sm, bottom: spacing.sm, color: colors.white, backgroundColor: "rgba(0,0,0,0.65)", borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, fontSize: typography.small, fontWeight: "700" },
  camPlaceholder: { color: colors.textMuted, fontSize: typography.small },
  // KA KP4: kamera koptu / yeniden bağlandı — kare alanının ÜSTÜNDE koyu zeminli ileti
  kameraIleti: {
    position: "absolute", top: 0, left: 0, right: 0, zIndex: 2,
    backgroundColor: "rgba(0,0,0,0.82)", paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
  },
  kameraIletiMetin: { color: "#fff", fontSize: typography.body, fontWeight: "600" },
  // [S3/S7] 32 px dokunma hedefi 320 px'te 27 px'e düşüyordu; taban ölçekle küçülmeyen touch.min.
  flipBtn: {
    position: "absolute", top: 8, right: 8, backgroundColor: "rgba(0,0,0,0.5)",
    borderRadius: 22, width: touch.min, height: touch.min, alignItems: "center", justifyContent: "center",
  },
  flipText: { fontSize: rf(16) },
  metricRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  // BG75: dar ekranda alt satıra geçer — beş kutu tek sıraya sıkışınca telefonda "✓ Bulundu" "✓ B…" oluyordu
  metric: { flexGrow: 1, flexShrink: 1, flexBasis: rs(96), backgroundColor: "#0f172a", borderRadius: 8, padding: spacing.sm, alignItems: "center" },
  metricLabel: { color: colors.textMuted, fontSize: typography.small, fontWeight: "700" },
  metricValue: { color: colors.primary, fontSize: typography.body, fontWeight: "800", textAlign: "center" },
  label: { color: colors.textMuted, fontSize: typography.small, fontWeight: "700", marginBottom: spacing.xs },
  organGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  organChip: {
    backgroundColor: "#1e293b", borderRadius: 16, paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
    borderWidth: 1, borderColor: "#334155", minHeight: touch.min, justifyContent: "center", // INC-B-42: organ çipi ~25 px idi
  },
  organChipActive: { backgroundColor: "#1d4ed8", borderColor: "#3b82f6" },
  organText: { color: colors.textMuted, fontSize: typography.small },
  organTextActive: { color: "#fff", fontWeight: "700" },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-end" },
  input: {
    backgroundColor: "#1e293b", borderRadius: 8, padding: spacing.sm, color: colors.text,
    fontWeight: "700", borderWidth: 1, borderColor: "#334155", textAlign: "center",
  },
  durationError: { color: colors.warning, fontSize: typography.small, fontWeight: "700", marginTop: 4 },
  countdown: { color: colors.primary, fontSize: typography.subtitle, fontWeight: "800", textAlign: "center", paddingVertical: spacing.xs },
  hazirlikKutu: {
    backgroundColor: "#1e3a5f", borderRadius: 10, padding: spacing.sm, marginBottom: spacing.sm,
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
  },
  hazirlikKutuUyari: { backgroundColor: "#78350f" },   // sınırda güven → görsel uyarı
  hazirlikMetinKap: { flex: 1, minWidth: 0 },
  hazirlikMetin: { color: "#dbeafe", fontWeight: "700", fontSize: typography.small },
  // R242 R2 izleme (dokunma hedefi cırcırı): Vazgeç / Bitir / Sürdür / Öneriyi göster / İşaretleri denetle ölçekle küçülmeyen 44 px taban
  hazirlikIptal: { paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: 6, backgroundColor: "#334155", flexShrink: 0,
    minHeight: touch.min, justifyContent: "center" },
  hazirlikIlerleme: { color: "#cbd5e1", fontSize: typography.small, fontWeight: "700", marginBottom: 2 },
  hazirlikIptalMetin: { color: "#e2e8f0", fontWeight: "700", fontSize: typography.small },
  // TE-4 (Y521): kayıp duraklatması kutusu — neden + açıklama + [Sürdür] [Bitir] alt alta
  kayipKutu: { flexDirection: "column", alignItems: "stretch" },
  kayipAciklama: { color: "#fde68a", fontSize: typography.small },
  kayipDugmeler: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm },
  kayipSurdur: { paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: 6, backgroundColor: "#1d4ed8", minHeight: touch.min,
    justifyContent: "center" },
  kayipSurdurPasif: { opacity: 0.5 },
  kayipSurdurMetin: { color: "#fff", fontWeight: "800", fontSize: typography.small },
  // ODD K-3: hazırlıkta görünür durdurma düğmesi (nötr — ACİL DURDUR ile karışmasın)
  hazirlikDurdur: { marginTop: spacing.xs, borderRadius: 10, borderWidth: 1, borderColor: "#64748b", backgroundColor: "#1e293b",
    alignItems: "center", justifyContent: "center", paddingVertical: spacing.xs, minHeight: touch.min },
  hazirlikDurdurMetin: { color: "#e2e8f0", fontWeight: "800", fontSize: typography.small },
  calBtn: { backgroundColor: "#334155", borderRadius: 8, padding: spacing.sm, alignItems: "center", minHeight: touch.min, justifyContent: "center" },
  calBtnDone: { backgroundColor: "#15803d" },
  calBtnText: { color: "#fff", fontWeight: "700", fontSize: typography.small, textAlign: "center" }, // INC-B-42: dar telefonda iki satır (kesilmez)
  toggle: { borderRadius: 12, padding: spacing.md, alignItems: "center" },
  // UX-035 + UX-091: web araştırmada ana düğme kabı alttan yapışkan (react-native-web `position: sticky`; RN tipinde yok → tür dönüşümü)
  anaDugmeYapiskan: { position: "sticky", bottom: 0, zIndex: 2, backgroundColor: colors.bg, paddingVertical: spacing.xs } as unknown as ViewStyle,
  toggleStart: { backgroundColor: "#7c3aed" },
  toggleStop: { backgroundColor: "#ef4444" },
  ornekAdimi: { gap: spacing.xs, padding: spacing.sm, borderWidth: 1, borderColor: "#334155", borderRadius: 10 },
  ornekSatiri: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  ornekDugme: { borderRadius: 10, backgroundColor: colors.primary, paddingHorizontal: spacing.md, justifyContent: "center" },
  ornekDugmeIkincil: { backgroundColor: "#1e293b", borderWidth: 1, borderColor: "#64748b" },
  ornekDugmeMetni: { color: "#fff", fontWeight: "700", fontSize: typography.small },
  toggleHazirlikDurdur: { backgroundColor: "#1e293b", borderWidth: 1, borderColor: "#64748b" },
  toggleText: { color: "#fff", fontWeight: "800", fontSize: typography.body },
  table: { backgroundColor: "#0f172a", borderRadius: 10, overflow: "hidden", borderWidth: 1, borderColor: "#1e293b" },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#1e293b" },
  th: { color: colors.textMuted, fontSize: rf(11), fontWeight: "800", padding: spacing.sm },
  td: { color: colors.text, fontSize: typography.small, padding: spacing.sm },
});
