// Author: mertaygn, cglrgrkn
import { createContext, useState, useContext, useEffect, useRef, useCallback, type ComponentProps, type MutableRefObject, type ReactNode } from "react";
import { AccessibilityInfo, StyleSheet, Text, type TextInput, View, Image, ActivityIndicator, Platform, Linking } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystemLegacy from "expo-file-system/legacy";
import { useAudioRecorder, RecordingPresets, setAudioModeAsync, requestRecordingPermissionsAsync } from "expo-audio";
import {
  Activity, ArrowLeft, AudioLines, Camera, Cat, Check, ChevronDown, ChevronRight, ClipboardList, Copy, Crosshair, Dna, FileDown, FileSpreadsheet, FileUp, FolderOpen,
  Grid3x3, Image as ImageIcon, Info, Mic, Microscope, Phone, RotateCcw, RotateCw, Scan, ScanFace, ScanLine, Scissors, Send, Share2, SlidersHorizontal,
  Sparkles, Stethoscope, SwitchCamera, Target, TestTubes, Thermometer, TriangleAlert, Video, VideoOff, type LucideIcon, Settings2,
} from "lucide-react-native";
import { CameraView, useCameraPermissions } from 'expo-camera';
import { ModuleList, type ModuleItem } from "@/components/ai/ModuleList";
import { EmptyStage, ModuleWorkspace, NextStepPanel, TipsPanel, type ModuleAction } from "@/components/ai/ModuleWorkspace";
import type { MenuAction } from "@/components/ui/ActionMenu";
import { FindingCloseUp, FindingList, FindingMarks, type FindingRow } from "@/components/ai/NumberedFindings";
import { CheckRow, Segmented } from "@/components/ai/OptionControls";
import { ProbabilityBars } from "@/components/ai/ProbabilityBars";
import { QuestionCards } from "@/components/ai/QuestionCards";
import { PatientAnalysesPanel, RecentAnalysesList, type ModuleLookup } from "@/components/ai/RecentAnalyses";
import { SampleTable } from "@/components/ai/SampleTable";
import { SoundWave } from "@/components/ai/SoundWave";
import { CountRow, WellGrid } from "@/components/ai/WellGrid";
import { Button, type ButtonProps } from "@/components/ui/Button";
import { Chip, ChipRow } from "@/components/ui/Chip";
import { IconButton } from "@/components/ui/IconButton";
import { List } from "@/components/ui/ListRow";
import { Notice } from "@/components/ui/Notice";
import { otherSpeciesWarning } from "@/utils/analysisSpecies";
import { Page } from "@/components/ui/Page";
import { Panel, Section } from "@/components/ui/Panel";
import { ResponsiveGrid } from "@/components/ui/ResponsiveGrid";
import { ResultPanel, type ResultPanelProps } from "@/components/ui/ResultPanel";
import { StopSquare } from "@/components/ui/StopSquare";
import { Tabs } from "@/components/ui/Tabs";
import { TextField } from "@/components/ui/TextField";
import { ValueRow } from "@/components/ui/ValueRow";
import { useDesign, useDesignStyles } from "@/hooks/useDesign";
import { latestPerModule, useRecentAnalyses } from "@/hooks/useRecentAnalyses";
import { useGaleriYuksekligi, useStageHeight } from "@/hooks/useStageHeight";
import { ImageStage, type ImageStageProps } from "@/components/ui/ImageStage";
import { ageYears } from "@/utils/ageRecord";
import { sahneSayfalari, type SahneSayfasi } from "@/utils/imageStagePages";
import { kameraKutusu, kareOrani } from "@/utils/cameraBox";
import { groupFindings, individualMarks, readFindings, type FindingGroup, type FindingMark, type ImageFindings } from "@/utils/numberedFindings";
import type { Design } from "@/theme/design";
import { fillWrapRow } from "@/theme/layout";
import { colors, radius } from "@/theme/tokens";
import { alanMetni, konumMetni, pikselKipiNotu } from "@/components/domain/EmDoseRow";
import { attributionText } from "@/utils/attributionText";
import { csvIndir, csvMetni, panoyaKopyala, type CsvHucre } from "@/utils/resultExport";
import { clockText } from "@/utils/clockText";
import { measureText } from "@/utils/measureText";
import { PermitBox, IzinNedeni, useIzinRed } from "@/components/domain/PermitBox";
import { PemfGateBox, type PemfKapisi } from "@/components/domain/PemfGateBox";
import {
  KabinKamerasiHatasi,
  kabinCanliBaslat,
  kabinCanliDurdur,
  kabinCanliKare,
  kabinKamerasiKullanilir,
  kabinKaresiAl,
  KosulSecici,
} from "@/components/domain/RunCondition";
import { CabinCameraCard } from "@/components/domain/CabinCameraCard";
import { useToast } from "@/components/ui/ToastProvider";
import { aranacakNumara } from "@/utils/phoneNumber";
import { ucuslariUnut, ucusVar, useAnalysisFlight } from "@/hooks/useAnalysisFlight";
import { useLock, type LockedItem } from "@/hooks/useLock";
import { readOnlyLock } from "@/utils/lockReason";
import { PART_OF_AI_PRO } from "@/config/moduleCatalog";
import { AnalysisPart, useAnalysisLock } from "@/components/ai/AnalysisLock";
import { kayitBagi, kaydiBagla, type KayitSozu } from "@/services/analysisRecord";
import { raporDugmesiEtiketi, raporKlasorunuAc } from "@/services/reportFolder";
import { cihazKamerasiVar, shrinkForUpload, useImagePick, type SecilenGorsel } from "@/hooks/useImagePick";
import { apiPost, authHeaders, AI_TIMEOUT_MS, aiHataMesaji, platformConfirm } from "@/services/apiClient";
import { ANALYSIS_JOB, analysisErrorNoted, emitToast, startJob } from "@/services/toastBridge";
import { korunanFetch } from "@/services/plainHttpGate";
import { kontrolHafizasinaYaz } from "@/utils/controlMemory";
import { reasonCode, receiveApiError, REASON_HEADER, type ApiError } from "@/services/apiErrors";
import { aiDetayCumlesi } from "@/utils/aiErrorInfo";
import {
  CANLI_ASGARI_ARALIK_MS,
  CANLI_OTURUM_BASLIGI,
  canliJetonMetni,
  canliKareDurumu,
  canliOturumBaslat,
  canliSonrakiBekleme,
  type CanliDurum,
} from "@/utils/liveFrame";
import { jetonBakiyesiGetir } from "@/services/tokenFunds";
import { CKD_CATEGORICAL, CKD_NUMERIC, ckdEtiket } from "@/utils/ckdFields";
import { CKD_CEKIRDEK, CKD_MIN_ALAN, ckdOnKontrol } from "@/utils/ckdPrecheck"; // B5: CKD gönderim-öncesi eyleme dönük ön-kontrol (klinik_asgari paritesi)
import AsyncStorage from "@react-native-async-storage/async-storage";
import { announceAnalysisSaved } from "@/services/analysisSaved";
import { serviceConfig } from "@/services/config";
import { deviceDataGeneration } from "@/services/deviceData";
import { useUserMode, UserMode } from "@/context/UserModeContext";
import { ownerSentence, recordPain } from "@/utils/analysisRecord";
import { catSoundAdvice } from "@/utils/catSound";
import { cleanDetail, degerAdi, trValue, yuzdeMetni } from "@/utils/aiDetail";
import { ckdBasligi, ctDusukGuvenli, ctOzeti, dereceAdi, fantomBasligi, kanserMi, kapanmaBasligi, petriOzeti, rnaOzeti } from "@/utils/resultHeadline";
import { cellCount, gradeUncertain, organsUncertain, RETIKULOSIT_ASGARI_HUCRE } from "@/utils/resultTrust";
import { sesFormDataHazirla } from "@/utils/soundLoad";
import { useLiveData } from "@/context/LiveDataContext";
import { useAppNav } from "@/context/AppNavContext";
import { PAGE_START, useBringIntoView, useScrollTo } from "@/context/ScrollToContext";
import { useBackTarget } from "@/context/SubPageContext";
import { useTanitimDurumu } from "@/tutorial/tourCard";
import { useOgretici } from "@/tutorial/TutorialContext";
import { useAuth } from "@/context/AuthContext";
import { useOperator } from "@/context/OperatorContext";
import { useEntitlement } from "@/context/EntitlementContext";
import { useResponsive } from "@/hooks/useResponsive";
import { OrnekSecici, PatientGate } from "@/components/domain/PatientGate";
import { ResultAnchor } from "@/components/domain/ResultAnchor";
import { HistorySaveToggle } from "@/components/domain/HistorySaveToggle";
import { PetOwnerTourCards, type TanitimKarti } from "@/components/domain/PetOwnerTourCards";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { FGS_OTONOM_DUGMELERI_GORUNUR } from "@/config/fgsAutonomous";
import { etkinBicimYereli, ondalikMetni } from "@/i18n/lang";
import { guvenBandi, guvenBandiMetni as guvenDuzeyi, probabilityText as olasilikMetni } from "@/utils/confBand";
import { hastalikAciklamasi } from "@/utils/diseaseHint";
import { belirtiDugmeleri, girilenEtkenler, OLCUM_OZELLIGI, solunumGucluguVar, type HastalikOzelligi } from "@/utils/diseaseSymptoms";
import { fgsBandi, fgsVeterinerGerekir, type FgsBant } from "@/utils/fgsBand";
import { clinicianPainText, faceVerified, ownerPainText, painFreeUnverified } from "@/utils/painWording";
import { tarihMetni } from "@/utils/dateFormat";
import i18n, { type TFunction } from "i18next";
import { useTranslation } from "react-i18next";

type AiModule = "disease" | "landmark" | "segmentation" | "thermal" | "reticulocytes" | "em_fantom" | "em_petri" | "kidney_rna" | "kidney_disease" | "cat_sound" | "kidney_ct" | "histopath" | "cat_organ" | "cell_scratch";
/** Değerlendirmesi ekrandan bağımsız süren modüller ve uçuş anahtarları (`useAnalysisFlight`). */
const UCUSLU_MODULLER: readonly (readonly [AiModule, string])[] = [
  ["landmark", "/vision/landmark"], ["segmentation", "/vision/segmentation"], ["thermal", "/vision/thermal"],
  ["reticulocytes", "/vision/reticulocytes"], ["cat_sound", "cat_sound"], ["disease", "disease"],
  ["kidney_ct", "/vision/kidney_ct"], ["histopath", "/vision/histopath"], ["em_fantom", "/vision/em_fantom"], ["em_petri", "/vision/em_petri"],
  ["cat_organ", "/vision/cat_organ"], ["kidney_rna", "kidney_rna"], ["kidney_disease", "kidney_disease"], ["cell_scratch", "cell_scratch"],
];

// D1.E09 (İG-5.31): model nokta görünürlüğünü bildirmiyor → örtülü yüzde skor yanıltıcı olabilir. TEK KAYNAK: hekim/araştırma
// kartı ve hayvan sahibi kartı aynı metni gösterir (1-D inceleme i3-F-2: sahip kartında uyarı yoktu).
const noktaGorunurluguUyarisi = (): string => i18n.t("ai.ortak.noktaGorunurluguUyarisi");

/** Otonom Biofeedback yönlendirmesi — canlı ve elle analizde AYNI metin (D1.88 · A-19: onay akışı AI Pro'da).
 *  Terminoloji (karar #12): araştırmacı bir HEKİM değildir; "hekim onayı" metni araştırma modunda yanlış rol atfeder. */
function otonomYonlendirmeMetni(): string {
  return currentAiMode === "researcher"
    ? /* istanbul ignore next -- ULASILAMAZ: araştırma profilinde yüz modülü yok; düğme UX-029 ile park edildi */ i18n.t("ai.ortak.otonomOnayArastirma")
    : i18n.t("ai.ortak.otonomOnayHekim");
}

/** AI teşhis sonucunu kalıcı audit loguna gönderir (hasta + modül + özet). */
// AiHubScreen mount'ta set eder → logAiResult (modül-seviyesi, hook DEĞİL) aktif profili bilir.
let currentAiMode: UserMode = null;
/**
 * Seçili hastanın OPAK KİMLİĞİ — analiz kaydına yazılır (2026-09-12 taşıması).
 *
 * ⚠️ NEDEN AD YETMİYOR: aynı adlı iki hayvanda analizler karışıyor, hasta kaydında ad
 * düzeltilince eski analizler kopuyor ve `PEMF_MASK_HISTORY_PII=1` açıkken TÜM adlar
 * `[SIFRELENMEMIS-DB]` yazıldığı için eşleme bütünüyle çöküyordu.
 * ⚠️ `currentAiMode`/`currentOperatorEmail` ile AYNI desen: `logAiResult` bir React
 * bileşeni değil, bu yüzden bağlamı modül değişkeninden okur.
 */
let currentPatient: { id: string; name: string } = { id: "", name: "" };

/** Analizin bağlandığı hasta: KİMLİK ve AD birlikte (aynı anın görüntüsü) + analizi BAŞLATAN hekim (jeton + e-posta, C2-4.3). */
type HastaAnligi = { id: string; name: string; operatorJetonu: string | null; operatorEmail: string };

/**
 * ⚠️ D2.E09 (İG-6.24) · SAHİP KARARI Y87: uçuştaki analiz, hasta değiştirilse bile BAŞLATILDIĞI hastaya yazılır. Her analiz işlevi
 * İLK `await`'ten ÖNCE `const hasta = hastaAnligi()` alır ve kaydı onunla yazar. Eskiden ad çağıranın kapanışından (başlangıçtaki
 * hasta), KİMLİK bu modül değişkeninden (tamamlanma anındaki hasta) okunuyordu → satır iki hayvanın geçmişinde görünüyordu
 * (ölçüldü: "Mia" + Pamuk'un kimliği). Kapı: __tests__/aiHubInFlightRun.E09.Y87.web.test.tsx (çağıranlar kaynaktan türetilir).
 * ⚠️ C2-4.3 (2-C incelemesi, aynı ilke — hekim için): görüntü analizi BAŞLATAN hekimin operatör jetonunu ve e-postasını da taşır.
 * Eskiden kayıt tamamlanma anındaki jetonla gidiyordu → Dr. A'nın başlattığı analiz, uçuşta "Geçiş yap" ile Dr. B'ye geçilince
 * Dr. B'ye imzalanıyordu (ölçüldü, SQL: `('dr.b', 'u-mia', 'Mia')`). Kilitle (D2.E14) jetonu sunucuda iptal ettiğinden o durumda
 * kayıt bugünkü gibi sahipsiz yazılır (Y109). Kapı: __tests__/aiHubInFlightOperator.C2_4_3.web.test.tsx.
 */
function hastaAnligi(): HastaAnligi {
  // Jeton `authHeaders()`'tan: gönderimle AYNI güvenli-taban kapısı (güvensiz tabana jeton zaten gitmez).
  return {
    ...currentPatient,
    operatorJetonu: authHeaders()["X-PEMF-Operator"] || null,
    operatorEmail: currentOperatorEmail,
  };
}
// Aynı desen: giriş yapan hekim e-postası (klinik-içi "Benim/Tüm Klinik" AI-analiz filtresi).
let currentOperatorEmail: string = "";

// D5 (D3 devri · 2-C inc. §9 #8): kilitli DB'de tek `/ai/log` ~40 sn sürebilir. Varsayılan 8 sn sınırında istek iptal edilip ekran
// "Tekrar deneyin" diyordu; sunucu kaydı SONRA yazıyor, analizi yeniden koşan hekim aynı analizi İKİ kez kaydediyordu. Emsal Y84
// (`services/dataMove`): ayrı uzun sınır + "sürüyor olabilir, tekrarlamayın" metni. Çağıranlar kaydı BEKLEMEZ (ekran bloklanmaz).
// Kapı: screens/__tests__/aiRecordTimeout.D5.web.test.tsx
const AI_KAYIT_ZAMAN_ASIMI_MS = 60_000;

// Tüm AI modelleri sonuçlarını buradan ŞİFRELİ ai_analyses geçmişine yazar (profesyonel + detaylı).
// result_detail utils/aiDetail.cleanDetail ile temizlenir (görsel/binary/devasa alanlar atılır).
// extra: modül-id + girdi-tipi + sonuç detayı (cleanDetail ile temizlenir) + opsiyonel güven. mode oto.
// DA-21: kayıt ekrandaki sonuç nesnesine bağlanır (`sonuc`; verilmezse `detail` ekrana konan nesnenin kendisidir) → karttaki "Geçmişe
// kaydet" işareti o kaydı siler / yeniden yazar.
interface KayitEki { moduleId: string; inputType: string; detail: object; confidence?: number; sonuc?: object }
function logAiResult(hasta: HastaAnligi, module: string, summary: string, extra: KayitEki): Promise<number | string | null> {
  return kaydiBagla(extra.sonuc ?? extra.detail, () => aiKaydiYaz(hasta, module, summary, extra));
}
async function aiKaydiYaz(hasta: HastaAnligi, module: string, summary: string, extra: KayitEki): Promise<number | string | null> {
  // UX-104 (B6, G5b-4a): kaydın KİMLİĞİ döner (sonuç kartının "Veterinere gönder"i o kaydın PDF'ini paylaşır); kayıt yazılamazsa null.
  let yanit: { id?: number | string } | null = null;
  try {
    yanit = await apiPost<{ id?: number | string } | null>("/ai/log", {
      patient_name: hasta.name || "",
      module,
      summary,
      mode: currentAiMode || "",
      module_id: extra.moduleId,
      input_type: extra.inputType,
      result_detail: cleanDetail(extra.detail),
      confidence: extra.confidence ?? null,
      // C2-4.3: analizi BAŞLATAN hekim (görüntüden) — tamamlanma anındaki hekim DEĞİL.
      operator_email: hasta.operatorEmail || "",
      // ⚠️ Hasta KİMLİĞİ (opak) — ad bazlı eşlemenin üç kırılganlığını kapatır (bkz. currentPatient). Ad ile AYNI görüntüden
      // (D2.E09). Boş geçerse backend eskisi gibi ada bağlı çalışır (geriye uyumlu).
      patient_id: hasta.id || "",
    }, null, {
      operatorJetonu: hasta.operatorJetonu,
      timeoutMs: AI_KAYIT_ZAMAN_ASIMI_MS,
      // DA-17 (PUI-5): ev sahibinin Geçmiş'inde sekme çubuğu yok → olmayan sekme adı söylenmez.
      zamanAsimiMesaji: currentAiMode === "pet_owner" ? i18n.t("ai.hata.kayitSuruyorSahip") : i18n.t("ai.hata.kayitSuruyor"),
    });
  } catch {
    /* audit başarısız — kullanıcı akışını bozma */
  }
  if (yanit) announceAnalysisSaved(); // açık duran Geçmiş yeni kaydı gösterir (YT-23)
  return yanit?.id ?? null;
}

/** Yakalanan hatadan (unknown) güvenli mesaj çıkarır — `catch (e: any)` yerine (audit B-2.4). */
function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// `aiHataMesaji` (zaman aşımı / gönderilemedi / geçersiz yanıt sınıflandırması) 2026-09-08'de
// `@/services/apiClient`e taşındı: saf fonksiyon, testi `services/__tests__/aiErrorMessage.test.ts`.


// audit B-2.4: AI-sonuç eleman şekilleri — .map/.filter/.reduce callback'lerini tiplemek için
// (display render; tsc-doğrulanabilir). Sonuç CONTAINER state'i (useState) heterojen per-model
// backend yanıtı olduğundan permissive bırakıldı (tam tipleme backend response-sözleşmesi ister).
// Y369: hocanın EM doz vekil modelleri silindi — bölge / kuyu öğelerindeki eski `D` / `P` / `E_*` alanları (boş / null) OKUNMAZ.
interface AiTumorRegion { area_mm2?: number | null; area_px?: number; centroid_cabin_mm?: number[] | null; konum_hatasi?: string | null; tumor_id?: string; }
interface AiWell { centroid_px?: number[]; bbox_px?: number[]; area_mm2?: number | null; area_px?: number; centroid_cabin_mm?: number[] | null; konum_hatasi?: string | null; label?: string; organ_id?: number; well_id?: string | number; cancer_reasons?: string[]; n_cancer_pixels?: number; source?: string; }
interface AiPrediction { confidence?: number; patient_id?: string; prediction?: string; [k: `prob_${string}`]: number | undefined; }
interface AiTopK { class: string; prob: number; }
interface AiDetection { class_name: string; conf?: number; bbox_xyxy?: number[]; index?: number; }
interface AiOrgan { name: string; coord_cabin_cm?: number[]; coord_3d_cm?: number[]; reliability?: number; calibrated?: boolean; }

/** L1-7.6: organ satırının konum metni KOORDİNATIN ÇERÇEVESİNİ ve kalibrasyon durumunu söyler. Değer AYNI kaynaktan (kabin varsa kabin,
 *  yoksa gövde-göreli `coord_3d_cm`); ArUco'suz karede gövde-göreli sayı "kabin konumu" sanılmasın. Koordinat yoksa 0 UYDURULMAZ (Y6). */
function organKonumMetni(o: AiOrgan): string {
  const uc = (v?: number[]) => (Array.isArray(v) && v.length >= 3 ? v : null);
  const kabin = uc(o.coord_cabin_cm);
  const c = kabin ?? uc(o.coord_3d_cm);
  if (!c) return i18n.t("ai.organ.konumYok");
  const xyz = { x: ondalikMetni(+c[0], 1), y: ondalikMetni(+c[1], 1), z: ondalikMetni(+c[2], 1) };
  if (!kabin) return i18n.t("ai.organ.konumGovde", xyz);
  // "Kalibre" iddiası YALNIZ backend `calibrated === true` derse (alan yoksa — eski yanıt — iddia edilmez).
  return o.calibrated === true ? i18n.t("ai.organ.konumKabin", xyz) : i18n.t("ai.organ.konumKabinDogrulanmadi", xyz);
}
interface DiseasePrediction { disease: string; probability: number; }
interface ThermalPrediction { label?: string; confidence?: number; }
interface FgsRaw {
  measurements?: Record<string, number>; action_units?: Record<string, { score?: number | string }>; }

/**
 * AI backend yanıt sözleşmesi (audit B-2.4): 8+ modelin (vision/CT/patoloji/ses/RNA/CKD/organ)
 * heterojen JSON yanıtı. TÜM alanlar opsiyonel — her alt-bileşen KENDİ modelinin alanlarını okur;
 * `any` yerine bu tip → alan-adı typo'ları derleme-zamanı yakalanır + autocomplete.
 * (disease modülü DİZİ döndürür → DiseasePrediction[], AiResult değil.)
 */
interface AiResult {
  status?: string; success?: boolean; method?: string; image_base64?: string;
  /** [S7 adım 4] Kodlanan karenin gerçek boyutu — önizleme kutusunun oran kilidi.
   *  ⚠️ Opsiyonel: eski backend göndermez → cihaz yönü varsayılanına düşülür. */
  image_w?: number; image_h?: number;
  image_findings?: ImageFindings; // DS4: numaralı bulgular (yeri bilinen her bulgu); eski sunucu göndermez
  // disease vision (FGS / termal / segmentasyon / retikülosit / AI-Pro donanım)
  fgs_total?: number | null; detected?: boolean; raw_fgs?: FgsRaw; fgs_bantlari?: Record<string, { p5: number; p95: number }>;
  nokta_gorunurlugu_dogrulanmadi?: boolean; // D1.E09: model nokta görünürlüğünü bildirmiyor
  prediction?: ThermalPrediction; cat_count?: number; counts?: Record<string, number>;
  class_colors?: Record<string, string>; // BG22: hücre sınıfı → görüntüdeki kutu rengi (#RRGGBB)
  face_image_base64?: string | null; // DS-12: değerlendirilen yüzün kırpılmış hâli
  // em_fantom (tümör) / em_petri (kuyucuk)
  n_tumor?: number; mm_per_px?: number; tumor_regions?: AiTumorRegion[];
  n_cancer?: number; n_wells?: number; n_healthy?: number; wells?: AiWell[];
  // AI-2 (hoca petri v2 / fantom v3): tüketim kapısı + geçerlilik (alan yoksa = eski backend; kutu çizilmez)
  pemf_kapisi?: PemfKapisi; pemf_valid?: boolean; reliable?: boolean; warnings?: string[]; pemf_source?: string; coord_frame?: string;
  kalibrasyon_uyarisi?: string; // KD-1 sahip: "kalibre etmeden devam" → kalıcı uyarı (sunucu metni)
  // em_petri: boru hattının GERÇEKTEN kullandığı ayarlar
  resize?: { max?: number; from?: number[]; to?: number[] };
  plausibility?: { guard?: string; thresholds?: Record<string, number>; thresholds_default?: Record<string, number> };
  plate?: { kuyu_skor_esigi?: number; elenen_kuyular?: { well_id: string; skor: number }[]; a1_secildi?: boolean; a1_corner?: "auto" | "tl" | "tr" | "br" | "bl" };
  classification?: { control_healthy?: string[]; control_cancer?: string[] };
  // kidney_rna / kidney_disease (CKD)
  predictions?: AiPrediction[]; n_patients?: number;
  label?: string; prob_pct?: number; model?: string;
  filled_fields?: number; total_fields?: number; // BG57: 24 değerden kaçı girildi (sunucu sayar)
  // Sunum-katmanı XAI (2026-08-26): SHAP top-özellikler (alan yoksa satır gizli)
  xai?: { disease?: string; prob_ckd?: number; top_features?: { feature: string; attribution: number }[] } | null;
  // Faz 2: gradient ısı haritası (termal/ses; explain=true istenirse)
  xai_image_base64?: string; xai_method?: string; xai_error?: string;
  xai_hedef?: "Sick" | "Healthy";  // AI1.X1: termal haritanın AÇIKLADIĞI karar (tahmin edilen sınıf)
  xai_gosterim?: string;  // UX-022: "kontur" → harita tek renk kontur (görüntüye karışmaz); yoksa eski jet karışımı
  xai_disagreement_base64?: string;  // histopat: 3-model kararsızlık haritası
  // top-k sınıflandırma (cat_sound / histopath / reticulocytes)
  top_1_class?: string; top_1_prob?: number; top_k?: AiTopK[];
  // cat_sound BELİRSİZLİK (sunucu ölçer — ai/sound_quality). Model "kedi sesi yok" DİYEMEZ
  // (10 sınıfın hepsi kedi duygusu), bu yüzden sunucu dağılımın entropisini gönderir ve
  // `guvenilir === false` iken sonuç kesin bir bulgu gibi GÖSTERİLMEZ. Sessiz kayıt zaten
  // sunucuda reddedilir; bu alan yalnız "analiz edildi ama zayıf" durumu içindir.
  guvenilir?: boolean; belirsizlik?: number; rms_dbfs?: number | null;
  // kidney_ct / cat_organ
  class_counts?: Record<string, number>; detections?: AiDetection[];
  n_organs?: number; organs?: AiOrgan[]; pose_type?: string; pnp_residual_px?: number;
  mirror_warning?: boolean; anatomic_consistency?: { passed?: boolean }; kabin_uyarisi?: string | null;
  // cell_scratch (Yara Kapanma — plan: scratch-integration-plan.md v3). Görsel alanlar
  // TOP-LEVEL tutulur (cleanDetail depth≥2 iç-nesneyi olduğu gibi kopyalar — ölçüldü).
  n_cells?: number; coverage_ratio?: number; score_mean?: number;
  scratch_yonu?: string; pixel_mm?: number;
  closure?: { closure_pct: number; mean_gap_um: number; max_gap_um: number; gap_area_mm2: number } | null;
  uyari?: string; closure_uyari?: string; device?: string;
  input_image_base64?: string; seg_image_base64?: string; overlay_image_base64?: string;
  analysis_image_base64?: string; closure_image_base64?: string; xai_side_by_side_base64?: string;
  _xai_istendi?: boolean; // B4 ScratchModule: ısı haritası bu analizde İSTENDİ mi (istenip gelmeyeni sessiz bırakmamak için)
  // SG.G4: termal girdinin makullik doğrulaması (backend `ai/image_domain.termal_girdi_dogrulamasi`; arayüz yalnız gösterir)
  // S-SGI.4: `yon_notu` — kapı palet YÖNÜNÜ ölçmez; eşleşen paletin kamera yönü ("doğrulandı" sonucunda da gösterilir)
  girdi_dogrulama?: { durum: string; dogrulandi: boolean; uyari: string | null; yon_notu?: string | null } | null;
  // SG.G5: kedi organ "bulunamadı" BİLGİSİ (backend `catorgan_predictor.BULUNAMADI_METNI`)
  bulunamadi?: string; bulunamadi_mesaji?: string;
}

/**
 * UX-069 (B6, istem 136B G5b-4a): BAŞARISIZ görüntü sonucu Geçmiş'e YAZILMAZ — her deneme yazılıyordu (gerçek kullanımda 12 kaydın 4'ü
 * "yüz bulunamadı", biri yanlış görüntüye "9/10"); kayıtlar Geçmiş'te ve hayvan kartında uyarısız duruyordu. Başarısız = yüz bulunamadı
 * (FGS: detected false / puan yok / < 0 — `fgsBandi`), kedi bulunamadı (segmentasyon `cat_count` 0), termal girdi KESİN uyumsuz (yanlış
 * görüntü; kapı açıkken sunucu zaten 422 döner — savunma). Sonuç ekranda AYNEN gösterilir (neden + yeniden dene); yalnız kayda gitmez.
 * INC-B-34 (4) DOG-2 / G5b4a-02 (Y688): termal "doğrulanamadı" (akromatik beyaz-sıcak, kararsız palet, kapı kapalı, ölçülemedi) SG.G4'ün
 * bilerek GEÇİRDİĞİ meşru girdidir — kayda uyarı ekiyle (`summarizeVision`) YAZILIR; eskiden sessizce hiç yazılmıyordu.
 */
function basarisizGorselSonuc(d: any): boolean {
  if (d?.fgs_total !== undefined) return fgsBandi(d) === "tespitYok";
  if (d?.cat_count !== undefined) return !(d.cat_count > 0);
  return d?.prediction?.label ? d?.girdi_dogrulama?.durum === "uyumsuz" : false;
}

/**
 * UX-104: "Veterinere gönder"in indirme / paylaşım modülü YALNIZ basışta yüklenir — `services/downloadFile` `expo-sharing` yerel modülünü
 * çeker; üstte içe aktarılınca bu ekranı çizen her (web) jest süiti "Cannot find native module 'ExpoSharing'" ile yüklenemiyordu (ölçüldü;
 * `utils/resultExport.ts` / `services/backendPlace.ts` ile aynı ders). Dinamik `import()` jest'te çalışmaz (mobileUpdate.ts notu).
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const paylasimModulu = (): typeof import("@/services/downloadFile") => require("@/services/downloadFile");

function summarizeVision(d: any): string {
  if (d?.fgs_total !== undefined) return `FGS ${d.fgs_total}/10${d?.pain_level ? ` (${trValue(d.pain_level)})` : ""}`;
  if (d?.cat_count !== undefined) return `${d.cat_count} kedi tespit edildi`;
  // DOG-2: doğrulanamayan (meşru) termal girdi kayda YAZILIR, özetin ekiyle (PDF uyarı dalı `ai_rapor_ogeleri` bunu okur)
  if (d?.prediction?.label) return `Termal: ${trValue(d.prediction.label)}${d?.girdi_dogrulama?.dogrulandi === false ? " · girdi termal olarak doğrulanamadı" : ""}`;
  if (d?.counts) return `Eritrosit ${d.counts["erythrocyte"] ?? "?"} / Retikülosit ${(d.counts["punctate reticulocyte"] ?? 0) + (d.counts["aggregate reticulocyte"] ?? 0)}`;
  return "Analiz tamamlandı";
}

export function AiHubScreen() {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { phone } = useDesign();
  const { userMode, hasAiHub } = useUserMode();
  const { selectedPatient } = useAppNav();
  // null = hepsi kapalı (akordeon). Karta tıkla → altında açılır; tekrar tıkla → kapanır.
  // Y839: kliniğin ya da kişinin almadığı analiz gizlenmez. Yalnız kendisi kapalıysa (paketi açık) eski sonuçları için yine açılır.
  const lockOf = useLock();
  const partLock = (part: AiModule) => {
    const locked = lockOf({ part });
    return { locked, opens: !!locked && readOnlyLock(locked.lock) };
  };
  // logAiResult (hook değil) aktif profili bilsin diye modül-değişkenine yaz (analiz kaydına mode gitsin).
  useEffect(() => { currentAiMode = userMode; }, [userMode]);
  useEffect(() => {
    currentPatient = { id: selectedPatient?.id || "", name: selectedPatient?.name || "" };
  }, [selectedPatient?.id, selectedPatient?.name]);
  // Aynı desen: giriş yapan hekim e-postasını modül-değişkenine yaz (AI analiz sahipliği).
  const { operatorEmail } = useOperator();
  useEffect(() => { currentOperatorEmail = operatorEmail; }, [operatorEmail]);

  // KRİTİK fix (bkz. resetAiCachesForOwner): profil/hasta değişince AI cache'lerini TEMİZLE + açık modülü
  // kapat → önceki hastanın görüntüsü/sonucu yeni hastada görünmesin ve yanlış hastaya analiz yazılmasın.
  // O-A3.6: sahip = profil + KİMLİK + hasta — başka hekim aynı hastayı seçince önceki hekimin görüntüsü/sonucu geri gelmez.
  // BG90 · DA-57: eşleşme kalkınca / başka cihaza geçilince de temizlenir (hasta numaraları cihazlar arasında çakışır).
  const aiCacheOwnerKey = `${deviceDataGeneration()}:${userMode}:${(operatorEmail || "").toLowerCase()}:${selectedPatient?.id ?? selectedPatient?.name ?? ""}`;
  // ⚠️ D2.E08 (İG-6.23): temizlik ÇİZİM sırasında, yeni sahibin çocukları kurulmadan ÖNCE. Eskiden `useEffect`teydi: çocuğun
  // `useState(moduleCache…)` başlatıcıları temizlikten ÖNCE okuyordu → ev sahibi ekranında önceki hastanın fotoğrafı/sesi/
  // sonucu kalıyor, "Teşhis Et" önceki hastanın dosyasını YENİ hastaya gönderiyordu (ölçüldü; "yalnız key" de yetmiyordu).
  // `resetAiCachesForOwner` eşdeğer çağrıda no-op (aynı sahip) — tekrarlanan çizim güvenli. Açık modüllerin kapanması durum
  // güncellemesidir → etkide kalır.
  resetAiCachesForOwner(aiCacheOwnerKey);

  // Tek modül açık (tasarım s. 43–59): açık modül ızgaranın yerine gelir, ötekiler üstte sekmedir. Sonuçlar önbellekte durur → sekme
  // değiştirip dönünce yerinde; öteki modüllerin son sonucu yan sütunda "son analiz" olarak yazar (saha 08-12: iki sonuca birlikte bakmak).
  // BG38: ekrana dönünce, değerlendirmesi süren ya da bitip görülmemiş modül AÇIK gelir. Yukarıdaki temizlikten SONRA okunur →
  // önceki hastanın modülü yeni hastada açılmaz.
  const [aktif, setAktif] = useState<AiModule | null>(() => UCUSLU_MODULLER.find(([, anahtar]) => ucusVar(anahtar))?.[0] ?? null);
  const [gelismisAcik, setGelismisAcik] = useState(aktif === "segmentation"); // listeye dönünce modülün satırı görünsün
  // Hasta seçilmeden dokunulan modül: hayvan seçimi onun yerinde açılır, seçilince o modül gelir.
  const [istenen, setIstenen] = useState<AiModule | null>(null);
  const oncekiIstenen = useRef<AiModule | null>(null);
  const hastaVar = !!selectedPatient?.name;
  // Ev sahibinde seçim listesi dokunulan kartın içindedir.
  const [listInCard, setListInCard] = useState(false);
  const cardOpened = useCallback((card: TanitimKarti | null) => { tanitimKartiniYaz(card); setListInCard(card !== null); }, []);

  const sonSahip = useRef(aiCacheOwnerKey);
  useEffect(() => {
    if (sonSahip.current === aiCacheOwnerKey) return;
    sonSahip.current = aiCacheOwnerKey;
    setAktif(hastaVar ? oncekiIstenen.current : null);
    setIstenen(null);
  }, [aiCacheOwnerKey, hastaVar]);
  // Yukarıdaki etkiden SONRA: seçim ile "seçici kapandı" aynı çizimde gelir, istenen modül o çizimde hâlâ okunabilir olmalı.
  useEffect(() => { oncekiIstenen.current = istenen; }, [istenen]);

  const MODULES = modulTablosu(t).filter((m) => userMode != null && m.modes.includes(userMode));
  const acik = hasAiHub ? MODULES.find((m) => m.id === aktif) : undefined;
  const baskaTur = acik && selectedPatient?.name ? otherSpeciesWarning(t, acik.id, selectedPatient.name, selectedPatient.species) : "";
  useBackTarget(!!acik, () => setAktif(null)); // geri tuşu modülden listeye döner (2.4.5 #21)

  // pet_owner → basit ekran; veterinarian/researcher → modüler AI Hub (modüller profile göre filtreli).
  // HASTA KAPISI (2026-08-07): analiz sonucu `ai_analyses`'e hasta adıyla yazılır → hasta
  // seçilmeden analiz, geçmişte SAHİPSİZ kayıt üretir. Üç profilde de kapı var; ev sahibi
  // profilinde "Hastalar" ekranı olmadığı için hasta ekleme de bu kapının içinde yapılır.
  if (!hasAiHub) {
    return (
      <Page>
        <YeniHayvandaBasaDon hayvan={selectedPatient?.name ? selectedPatient.id || selectedPatient.name : ""} />
        <PatientGate pickerElsewhere={!hastaVar && listInCard}>
          {/* D2.E08: hasta/profil değişince ev sahibi ekranı (FGS + ses kartı + hastalık formu) YENİDEN KURULUR. */}
          <PetOwnerAiScreen key={aiCacheOwnerKey} />
        </PatientGate>
        {/* UX-052: hayvan seçilmeden de ne yapılabildiği görünür (yüz · ses · belirti); seçim kartın içinde, kapı AYNEN. */}
        {!selectedPatient?.name && <PetOwnerTourCards onKart={cardOpened} />}
      </Page>
    );
  }

  const arastirma = userMode === "researcher";
  const anaModuller = MODULES.filter((m) => !m.gelismis);
  const gelismisModuller = MODULES.filter((m) => m.gelismis);

  const oge = (m: ModulTanimi): ModuleItem<AiModule> => ({
    id: m.id, label: m.label, desc: m.desc, icon: m.icon, ...partLock(m.id),
  });

  // Aktif modülün gövdesi. key= sabit → cache ile sonuç korunur.
  const renderModuleBody = (id: AiModule) => {
    switch (id) {
      case "disease": return <DiseaseModule />;
      case "landmark": return <VisionModule key="landmark" endpoint="/vision/landmark" subtitle={t("ai.gorsel.yuzAgrisi.altBaslik")} />;
      case "segmentation": return <VisionModule key="segmentation" endpoint="/vision/segmentation" subtitle={t("ai.gorsel.segmentasyon.altBaslik")} />;
      case "thermal": return <VisionModule key="thermal" endpoint="/vision/thermal" subtitle={t("ai.gorsel.termal.altBaslik")} explainDestegi />;
      case "reticulocytes": return <VisionModule key="reticulocytes" endpoint="/vision/reticulocytes" subtitle={t("ai.gorsel.retikulosit.altBaslik")} galleryOnly explainDestegi />;
      case "em_fantom": return <PhantomModule key="em_fantom" />;
      case "em_petri": return <PetriModule key="em_petri" />;
      case "kidney_rna": return <RnaModule key="kidney_rna" />;
      case "kidney_disease": return <KidneyDiseaseModule key="kidney_disease" />;
      case "cat_sound": return <CatSoundModule key="cat_sound" />;
      case "kidney_ct": return <KidneyCTModule key="kidney_ct" />;
      case "histopath": return <HistopathModule key="histopath" />;
      case "cell_scratch": return <ScratchModule key="cell_scratch" />;
      case "cat_organ": return <CatOrganModule key="cat_organ" />;
      /* istanbul ignore next -- ULASILAMAZ: her modül kimliği bir case ile karşılanır */
      default: return null;
    }
  };

  /** Modül seçimi: hasta varken modülü, yokken önce hayvan seçimini açar. */
  const secim = (ac: (id: AiModule) => void) => (
    <>
      <Text style={styles.baslik} accessibilityRole="header">{arastirma ? t("ai.hub.baslikArastirma") : t("ai.hub.baslik")}</Text>
      <ModuleList items={anaModuller.map(oge)} columns={arastirma ? 4 : 3} hint={t("ai.hub.acmakIcin")} onOpen={ac} />
      {gelismisModuller.length > 0 ? (
        <View style={styles.gelismis}>
          <View style={styles.baglantiSatiri}>
            <Button
              testID="gelismis-moduller"
              variant="link"
              label={t("ai.hub.gelismis")}
              icon={gelismisAcik ? <ChevronDown /> : <ChevronRight />}
              expanded={gelismisAcik}
              onPress={() => setGelismisAcik((a) => !a)}
            />
          </View>
          {gelismisAcik ? (
            <View style={styles.gelismisIcerik}>
              <View style={styles.gelismisKart}><ModuleList items={gelismisModuller.map(oge)} columns={1} hint={t("ai.hub.acmakIcin")} onOpen={ac} /></View>
              <Text style={[styles.aciklama, styles.gelismisMetin]}>{t("ai.hub.gelismisAciklama")}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </>
  );

  return (
    <Page>
      <ModuleOpensAtTop module={acik?.id} />
      {/* HASTA KAPISI (2026-08-07): hasta seçilmeden modül AÇILMAZ (kartları görünür; dokununca önce hayvan seçilir). AI Hub'da
          güvenlik-kritik bir kontrol (ACİL DURDUR vb.) yok → sert kapı güvenli.
          Kontrol ekranında ise `soft` kip kullanılır, bkz. PatientGate prop açıklaması. */}
      <PatientGate pickerElsewhere={!hastaVar && !!istenen}>
        {acik ? (
          <>
            {/* Listeye yalnız bu düğme döndürür (2.4.5 #31): açık sekmeye basmak modülü kapatıyor, yarım kalan iş kaybolmuş sanılıyordu. */}
            <View style={styles.baglantiSatiri}>
              <Button
                variant="ghost" icon={<ArrowLeft />} testID="modul-geri" onPress={() => setAktif(null)}
                label={phone ? kisaAd(acik.label) : t("ai.hub.tumAnalizler")} accessibilityLabel={phone ? t("ai.hub.listeyeDon", { ad: acik.label }) : undefined}
              />
            </View>
            {phone ? null : (
              <Tabs<AiModule>
                testID="modul-sekmeleri"
                items={[...anaModuller, ...gelismisModuller.filter((m) => gelismisAcik || m.id === aktif)].map(({ id, label, icon: Icon }) => ({ key: id, label: kisaAd(label), accessibilityLabel: label, icon: <Icon />, ...partLock(id) }))}
                value={acik.id}
                onChange={setAktif}
              />
            )}
            {baskaTur ? <Notice tone="warn" text={baskaTur} testID="modul-baska-tur" /> : null}
            <ModulAdi.Provider value={acik.label}><AnalysisPart part={acik.id}>{renderModuleBody(acik.id)}</AnalysisPart></ModulAdi.Provider>
          </>
        ) : (
          <>
            {secim(setAktif)}
            <HubBilgisi arastirma={arastirma} />
          </>
        )}
      </PatientGate>
      {hastaVar ? null : istenen ? <OrnekSecici onKapat={() => setIstenen(null)} /> : secim(setIstenen)}
    </Page>
  );
}

interface ModulTanimi { id: AiModule; label: string; desc: string; icon: LucideIcon; modes: UserMode[]; gelismis?: boolean }

/**
 * Modüller profile göre filtrelenir: veterinarian → 7 kedi modeli; researcher → 7 araştırma modeli (fantom / petri / böbrek). Yeni model
 * eklenince yalnız `modes`unu ayarla (pet_owner ayrı ekrandır). Sahip kararı 2026-08-06 araştırma profiline CİHAZ ROTALARINI açtı
 * (config/access.ts); bu bölüşüm BİLİNÇLİ olarak değişmedi — kedi modelleri klinik, araştırma modelleri laboratuvar işi. Sıra = ekrandaki sıra.
 * UX-027 (karar 11): `gelismis` modül KATLI "Gelişmiş" bölümünde durur (silinmez) — segmentasyon organ analizinin iç adımıdır.
 */
function modulTablosu(t: TFunction): ModulTanimi[] {
  const ALL_MODULES: ModulTanimi[] = [
    { id: "landmark", label: t("ai.modul.yuzAgrisi.ad"), desc: t("ai.modul.yuzAgrisi.aciklama"), icon: ScanFace, modes: ["veterinarian"] },
    { id: "disease", label: t("ai.modul.hastalik.ad"), desc: t("ai.modul.hastalik.aciklama"), icon: Stethoscope, modes: ["veterinarian"] },
    { id: "thermal", label: t("ai.modul.termal.ad"), desc: t("ai.modul.termal.aciklama"), icon: Thermometer, modes: ["veterinarian"] },
    { id: "reticulocytes", label: t("ai.modul.retikulosit.ad"), desc: t("ai.modul.retikulosit.aciklama"), icon: Microscope, modes: ["veterinarian"] },
    { id: "cat_sound", label: t("ai.modul.kediSesi.ad"), desc: t("ai.modul.kediSesi.aciklama"), icon: AudioLines, modes: ["veterinarian"] },
    { id: "cat_organ", label: t("ai.modul.kediOrgan.ad"), desc: t("ai.modul.kediOrgan.aciklama"), icon: Crosshair, modes: ["veterinarian"] },
    { id: "segmentation", label: t("ai.modul.segmentasyon.ad"), desc: t("ai.modul.segmentasyon.aciklama"), icon: Scan, modes: ["veterinarian"], gelismis: true },
    { id: "em_petri", label: t("ai.modul.petriKuyu.ad"), desc: t("ai.modul.petriKuyu.aciklama"), icon: Grid3x3, modes: ["researcher"] },
    { id: "em_fantom", label: t("ai.modul.fantomTumor.ad"), desc: t("ai.modul.fantomTumor.aciklama"), icon: Target, modes: ["researcher"] },
    { id: "kidney_ct", label: t("ai.modul.bobrekCt.ad"), desc: t("ai.modul.bobrekCt.aciklama"), icon: ScanLine, modes: ["researcher"] },
    { id: "histopath", label: t("ai.modul.bobrekPatoloji.ad"), desc: t("ai.modul.bobrekPatoloji.aciklama"), icon: Microscope, modes: ["researcher"] },
    { id: "kidney_rna", label: t("ai.modul.bobrekRna.ad"), desc: t("ai.modul.bobrekRna.aciklama"), icon: Dna, modes: ["researcher"] },
    { id: "kidney_disease", label: t("ai.modul.bobrekHastaligi.ad"), desc: t("ai.modul.bobrekHastaligi.aciklama"), icon: TestTubes, modes: ["researcher"] },
    { id: "cell_scratch", label: t("ai.modul.yaraKapanma.ad"), desc: t("ai.modul.yaraKapanma.aciklama"), icon: Scissors, modes: ["researcher"] },
  ];
  return ALL_MODULES;
}

/** "Yüz Ağrısı (FGS)" → "Yüz Ağrısı": sekmede ve dar satırda. */
const kisaAd = (ad: string): string => ad.replace(/ \(.*\)$/, "");

/** Kayıttaki modül kimliği → kısa ad + simge ("son analiz" satırları). */
function useModulBul(): ModuleLookup {
  const { t } = useTranslation();
  const tablo = modulTablosu(t);
  return (id) => {
    const m = tablo.find((x) => x.id === id);
    return m && { label: kisaAd(m.label), icon: m.icon };
  };
}

/** Modül listesinin altı: ne yapılacağı; araştırmada solda son analizler. Telefonda tek satır. */
function HubBilgisi({ arastirma }: { arastirma: boolean }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { phone } = useDesign();
  if (phone) return <BilgiNotu metin={arastirma ? t("ai.hub.telefonNotuArastirma") : t("ai.hub.telefonNotu")} />;
  const nasil = (
    <Panel title={t("ai.hub.nasilCalisir")}>
      <Text style={styles.metin}>{arastirma ? t("ai.hub.nasilCalisirGovdeArastirma") : t("ai.hub.nasilCalisirGovde")}</Text>
      {arastirma ? <BilgiNotu metin={t("ai.ortak.arastirmaSorumlulukReddi")} /> : null}
    </Panel>
  );
  if (arastirma) return <ArastirmaAltBilgi nasil={nasil} />;
  return (
    <View style={styles.ikili}>
      <View style={styles.ikiliOge}>{nasil}</View>
      <View style={styles.ikiliOge}>
        <Panel title={t("ai.hub.ilkAnaliz")}><Text style={styles.metin}>{t("ai.hub.ilkAnalizNotu")}</Text></Panel>
      </View>
    </View>
  );
}

/** Solda son analizler, sağda ne yapılacağı; analiz yokken sol yan boş kalmaz. */
function ArastirmaAltBilgi({ nasil }: { nasil: ReactNode }) {
  const { t } = useTranslation();
  const { navigateTo, gecmisSekmesiIste } = useAppNav();
  const modulBul = useModulBul();
  const kayitlar = useRecentAnalyses({});
  if (!kayitlar.length) return nasil;
  return (
    <Page side={nasil}>
      <RecentAnalysesList
        testID="son-analizler"
        title={t("ai.hub.sonAnalizler")}
        allLabel={t("ai.gecmis.tumu")}
        onAll={() => { gecmisSekmesiIste?.("yapayZeka"); navigateTo("gecmis"); }}
        records={kayitlar.slice(0, 5)}
        lookup={modulBul}
      />
    </Page>
  );
}

/** Simgeli tek satırlık bilgi ya da çekince. */
function BilgiNotu({ metin, testID }: { metin: string; testID?: string }) {
  const styles = useDesignStyles(createStyles);
  return (
    <View style={styles.bilgi}>
      <Info color={colors.textSecondary} size={styles.bilgiSimge.width} />
      <Text testID={testID} style={styles.bilgiMetni}>{metin}</Text>
    </View>
  );
}

/**
 * BG37 · BG52: ağrı sonucundaki «Veteriner Kliniğini Ara». Numara sırası: seçili hayvanın kaydı → hesaptaki klinik telefonu → eski yerel
 * kayıt. Numara düğmenin altında yazar (bilgisayarda arama programı olmayabilir). Hiçbiri yoksa nereye yazılacağı söylenir ve oraya gidilir.
 */
function VeterinerAra() {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { session } = useAuth();
  const { selectedPatient, navigateTo } = useAppNav();
  const [eski, setEski] = useState<string | null>(null);
  useEffect(() => { void AsyncStorage.getItem("pemf_clinic_phone").then(setEski, () => {}); }, []);
  const numara = aranacakNumara(selectedPatient?.vetContact) ?? aranacakNumara(session?.profile?.clinic_phone) ?? aranacakNumara(eski);
  if (!numara) {
    return (
      <View style={styles.dikey} testID="veteriner-telefonu-yok">
        <Text style={styles.metin}>{t("ai.hayvanSahibi.klinikTelefonuYok")}</Text>
        <Button block variant="secondary" label={t("ai.hayvanSahibi.telefonuEkle")} onPress={() => navigateTo("settings")} />
      </View>
    );
  }
  return (
    <View style={styles.dikey}>
      <Button block variant="secondary" icon={<Phone />} label={t("ai.hayvanSahibi.klinigiAra")} testID="veteriner-ara" onPress={() => { Linking.openURL(numara.adres).catch(() => {}); }} />
      <Text style={styles.metin} selectable testID="veteriner-numarasi">{t("ai.hayvanSahibi.klinikNumarasi", { numara: numara.yazi })}</Text>
    </View>
  );
}
/** Kullanıcıya söylenecek hata. `nedenli`: ileti yapılacağı kendisi söylüyor (sunucunun gerekçeli reddi ya da YENİ-B15 uygulamanın kendi girdi
 *  denetimi) → kutu genel "Ne yapmalı" satırını yazmaz. Tür çağrı yerinde verilir, metne bakılmaz. `bildirildi`: zaman aşımını
 *  `apiPost` bildirdi → yalnız kutu yazılır, o bildirim genel cümleyle ezilmez. */
/** `eksikGirdi`: uygulamanın kendi girdi denetimi — arıza değil. Aynı girdiyle yeniden denemek bir şey değiştirmez: kutu uyarı renginde, [Tekrar dene]'siz. */
type AnalizHatasi = { hata: string; nedenli?: boolean; bildirildi?: boolean; eksikGirdi?: boolean };
/** Nedeni söyleyen yanıtlar: tablo dosyası uymuyor · dosya büyük / açılmıyor / bozuk ya da değer olmaz · başka iş sürüyor · model paketi eksik · disk dolu. */
const NEDENI_SOYLENEN = [400, 413, 415, 422, 429, 503, 507];
/** Sunucunun reddi → hata. Ayrıntısı teknikse ya da yoksa çağıranın genel cümlesi yazılır ve öneri satırı kalır. Erişim reddinin cümlesi ne
 *  yapılacağını kendisi söyler. */
const sunucuHatasi = ({ kind, status, text }: ApiError, varsayilan: string): AnalizHatasi => {
  if (text && (kind === "access" || kind === "noRoute")) return { hata: text, nedenli: true };
  const neden = aiDetayCumlesi(text, "");
  return neden ? { hata: neden, nedenli: NEDENI_SOYLENEN.includes(status) } : { hata: varsayilan };
};

/** Sunucu yanıt vermedi (`apiPost`: zaman aşımı · ağ) ya da başarısız dedi. */
const yanitsizHata = (hata: string): AnalizHatasi => ({ hata, bildirildi: analysisErrorNoted() });

/** Ev sahibi değerlendirmesinin sonucu: ya ekrana yazılacak yanıt + kayıt sözü ya da kullanıcıya söylenecek hata. */
type EvYaniti = AnalizHatasi | { hata?: undefined; veri: AiResult; kayit: KayitSozu };

/** BG41: sunucunun görüntü türü reddi ("Bu modül … bekliyor; … gri tonlamalı tıbbi görüntü (CT / röntgen …)") ev sahibine uzman dili —
 *  ne yapacağını söyleyen tek cümle. Ret, sunucunun koduyla tanınır (`X-PEMF-Neden`). */
const GORUNTU_TURU_KODU = "goruntu_turu";
const evFotografHatasi = (error: ApiError): AnalizHatasi =>
  error.code === GORUNTU_TURU_KODU ? { hata: i18n.t("ai.hayvanSahibi.renkliFotograf"), nedenli: true } : sunucuHatasi(error, i18n.t("ai.hata.teshisSirasinda"));

/** Canlı karede erişim reddi geldiyse cümlesi (başka yanıtta `null`): aynı ret her saniye yinelenmesin, döngü durur ve nedeni söylenir. */
function canliErisimReddi(response: Response, data: unknown): string | null {
  if (response.ok) return null;
  const { kind, text } = receiveApiError(response, data);
  return kind === "access" ? text : null;
}

/** Fotoğrafı değerlendir + Geçmiş'e yaz. Ekrandan bağımsızdır (`useAnalysisFlight`): bileşen kapansa da biter. `sinyal` = kullanıcı bıraktı. */
async function evFotografiDegerlendir(g: SecilenGorsel, hasta: HastaAnligi, sinyal: AbortSignal): Promise<EvYaniti> {
  try {
    const formData = new FormData();
    if (Platform.OS === 'web') {
      let blob = g.file;
      if (!blob && g.base64) {
        const bstr = atob(g.base64);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) {
          u8arr[n] = bstr.charCodeAt(n);
        }
        blob = new Blob([u8arr], { type: 'image/jpeg' });
      } else if (!blob && g.uri.startsWith('data:')) {
        const arr = g.uri.split(',');
        const mime = arr[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
        const bstr = atob(arr[1]);
        let n = bstr.length;
        const u8arr = new Uint8Array(n);
        while (n--) {
          u8arr[n] = bstr.charCodeAt(n);
        }
        blob = new Blob([u8arr], { type: mime });
      } else if (!blob) {
        throw new Error("Web ortamında geçerli bir dosya bulunamadı.");
      }
      formData.append("file", blob, "camera_capture.jpg");
    } else {
      if (g.base64) {
        formData.append("image_base64", g.base64);
      } else {
        formData.append("file", { uri: g.uri, name: "camera_capture.jpg", type: "image/jpeg" } as any);
      }
    }
    // Zaman aşımı YOKTU: yarı-açık bağlantıda (tünel takılı / captive portal) fetch ne çözülür
    // ne reddedilir → değerlendirme sonsuza dek "Analiz Ediliyor…"da kilitlenirdi.
    const ctrl = new AbortController();
    sinyal.addEventListener("abort", () => ctrl.abort()); // INC-B-29: "Yeni Fotoğraf" isteği keser
    const to = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS); // ilk kullanımda model yüklemesi uzun sürebilir
    let response: Response;
    try {
      response = await korunanFetch(serviceConfig.apiBaseUrl + "/ai/vision/landmark", {
        method: "POST",
        body: formData,
        headers: { "Accept": "application/json", ...authHeaders() },
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(to);
    }
    const data = await response.json();
    if (sinyal.aborted) return { veri: data, kayit: null }; // INC-B-29: bırakılan değerlendirme ne ekrana (uçuş bırakıldı) ne kayda gider
    if (!response.ok || data.status !== "success") return evFotografHatasi(receiveApiError(response, data));
    // AI Geçmişi'ne kaydet (ev sahibi FGS ağrı analizi de audit'e yazılsın — eskiden atlanıyordu). ⚠️ D2.69 (B-6.29): seçili hastanın
    // ADIYLA. UX-069: yüz bulunamadıysa kayıt YAZILMAZ (ekranda "yüz net görünmüyor — karşıdan çekin").
    return {
      veri: data,
      kayit: basarisizGorselSonuc(data) ? null
        : logAiResult(hasta, "Ağrı Analizi (FGS)", summarizeVision(data), { moduleId: "landmark", inputType: "image", detail: data }),
    };
  } catch (error) {
    return { hata: aiHataMesaji(error, i18n.t("ai.hata.baglanti")) };
  }
}

/** Kedi sesini değerlendir + Geçmiş'e yaz — `evFotografiDegerlendir` ile aynı sözleşme (ev sahibi kartı + hekim modülü). */
async function sesiDegerlendir(ses: { webFile: any; uri: string; fileName: string | null }, hasta: HastaAnligi, sinyal: AbortSignal, isiHaritasi = false): Promise<EvYaniti> {
  try {
    // ⚠️ Web'de CANLI KAYIT `webFile` üretmez (yalnız `blob:` URI) — eskiden burada
    // native dalına düşülüp `expo-file-system` çağrılıyor ve web'de çöküyordu. Yükleme
    // artık platform+veri'ye göre tek yerde kuruluyor (utils/soundLoad).
    const formData = await sesFormDataHazirla(ses, Platform.OS === "web",
      (uri) => FileSystemLegacy.readAsStringAsync(uri, { encoding: "base64" as any }));
    // Sunum-katmanı XAI (Faz 2): kullanıcı açıkça istediyse mel ısı haritası.
    if (isiHaritasi) formData.append("explain", "true");
    const ctrl = new AbortController();
    sinyal.addEventListener("abort", () => ctrl.abort());
    const to = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
    const response = await korunanFetch(serviceConfig.apiBaseUrl + "/ai/sound/cat", {
      method: "POST", body: formData, headers: { Accept: "application/json", ...authHeaders() }, signal: ctrl.signal,
    });
    clearTimeout(to);
    const data = await response.json();
    if (sinyal.aborted) return { veri: data, kayit: null };
    if (!response.ok || data.status !== "success") return sunucuHatasi(receiveApiError(response, data), i18n.t("ai.hata.analizSirasinda"));
    // UX-016 / UX-114: güvenilmez ses sonucu kayda YAZILMAZ (Geçmiş'te / hayvan kartında uyarısız "Kavga %56" kalıyordu)
    const kayit = data.guvenilir === false ? null
      : logAiResult(hasta, "Kedi Sesi", `${trValue(data.top_1_class)} %${Math.round((data.top_1_prob || 0) * 100)}`, { moduleId: "cat_sound", inputType: "audio", detail: data, confidence: data.top_1_prob });
    return { veri: data, kayit };
  } catch (e) {
    return { hata: aiHataMesaji(e, i18n.t("ai.hata.hataIleti", { ileti: errorMessage(e).slice(0, 120) })) };
  }
}

/** DA-18 (PLT-4): hayvan seçilmeden dokunulan tanıtım kartı — açılan değerlendirme o bölümle başlar; o hayvanda kalıcı (`moduleCache`),
 *  hayvan değişince yeniden yüzle başlar. */
let tanitimKarti: TanitimKarti | null = null;
const tanitimKartiniYaz = (kart: TanitimKarti | null): void => { tanitimKarti = kart; };

/** Kedim'in en son hangi hayvanla açıldığı ("" = hayvan seçilmemişti). */
let kedimHayvani = "";
/** YENİ-B13: kaydırıcı kabuğundur, içerik değişince yerinde kalır → seçicinin ya da kayıt formunun kaydırması yeni açılan bölüme taşınıyordu.
 *  Yalnız hayvan DEĞİŞİNCE başa döner; aynı hayvanda kullanıcının yeri durur. Tanıtım hayvanı kendisi seçer, hedefine kendisi kaydırır. */
function YeniHayvandaBasaDon({ hayvan }: { hayvan: string }) {
  const scrollTo = useScrollTo();
  const { acik: tanitimAcik } = useTanitimDurumu();
  useEffect(() => {
    if (tanitimAcik || kedimHayvani === hayvan) return;
    kedimHayvani = hayvan;
    if (hayvan) scrollTo(PAGE_START);
  }, [hayvan, tanitimAcik, scrollTo]);
  return null;
}

/** Aynı neden (kaydırıcı kabuğundur): sayfa aşağıdayken açılan modül ortasından başlıyor, başlığı ve geri oku görünmüyordu. Modül açılınca ve listeye
 *  dönünce sayfa başa gelir. Kullanıcı listedeyken biten sonuç modül çizildikten sonra verilir (`useAnalysisFlight`) → sonuca kayma (TG 5) geçerli kalır. */
function ModuleOpensAtTop({ module }: { module: AiModule | undefined }) {
  const scrollTo = useScrollTo();
  const shown = useRef(module);
  useEffect(() => {
    if (shown.current === module) return;
    shown.current = module;
    scrollTo(PAGE_START);
  }, [module, scrollTo]);
  return null;
}

/** Kedim: üç soru, ekranda biri açık (tasarım s. 111, 115–117). */
function PetOwnerAiScreen() {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { selectedPatient: secili } = useAppNav();
  const lockOf = useLock();
  const [bolum, setBolum] = useState<TanitimKarti>(() => moduleCache.pet_owner_bolum ?? tanitimKarti ?? "yuz");
  useEffect(() => { moduleCache.pet_owner_bolum = bolum; tanitimKarti = null; }, [bolum]);
  // Tanıtımın fotoğraf adımı başka soru açıkken başladıysa anlattığı düğme ekranda yoktu.
  const tourTarget = useOgretici()?.adim?.hedef;
  useEffect(() => { if (tourTarget === "pet-secim" || tourTarget === "pet-galeri") setBolum("yuz"); }, [tourTarget]);
  const modul = ({ yuz: "landmark", ses: "cat_sound", belirti: "disease" } as const)[bolum];
  const baskaTur = secili?.name ? otherSpeciesWarning(t, modul, secili.name, secili.species, true) : "";
  return (
    <>
      {/* UX-052: soruların ortak adı ev sahibinin sorusudur ("Pamuk nasıl?"). */}
      <QuestionCards<TanitimKarti>
        testID="pet-baslik"
        label={evBasligi(secili?.name)}
        value={bolum}
        onChange={setBolum}
        items={[
          { key: "yuz", label: t("ai.hayvanSahibi.yuzBaslik"), shortLabel: t("ai.hayvanSahibi.kisa.agri"), icon: ScanFace, locked: lockOf({ part: "landmark" }), testID: "pet-yuz-baslik" },
          { key: "ses", label: t("ai.tanitim.ses.baslik"), shortLabel: t("ai.hayvanSahibi.kisa.ses"), icon: AudioLines, locked: lockOf({ part: "cat_sound" }), testID: "pet-ses-baslik" },
          { key: "belirti", label: t("ai.tanitim.belirti.baslik"), shortLabel: t("ai.hayvanSahibi.kisa.belirti"), icon: ClipboardList, locked: lockOf({ part: "disease" }), testID: "pet-belirti-baslik" },
        ]}
      />
      {baskaTur ? <Notice tone="warn" text={baskaTur} testID="pet-baska-tur" /> : null}
      <View testID={`pet-bolum-${bolum}`}>
        {bolum === "yuz" ? <ModulAdi.Provider value={t("ai.hayvanSahibi.yuzBaslik")}><AnalysisPart part="landmark" noticeStyle={styles.saltOkunur}><PetOwnerFaceCard /></AnalysisPart></ModulAdi.Provider>
          : bolum === "ses" ? <ModulAdi.Provider value={t("ai.ses.baslik")}><AnalysisPart part="cat_sound" noticeStyle={styles.saltOkunur}><PetOwnerSoundCard /></AnalysisPart></ModulAdi.Provider>
            : <AnalysisPart part="disease" noticeStyle={styles.saltOkunur}><DiseaseModule /></AnalysisPart>}
      </View>
    </>
  );
}

const evBasligi = (ad: string | undefined): string => (ad ? i18n.t("ai.hayvanSahibi.nasil", { ad }) : i18n.t("ai.hayvanSahibi.nasilGenel"));

/**
 * "KALDIĞIN YERDEN" (sahip isteği 2026-09-12, ev sahibi önerisi #2): seçili hayvanın SON analizi. Yalnız ekranda sonuç YOKKEN çizilir —
 * ikisi birden durursa hangisine bakıldığı karışır. Kapsam süzgeci kancada (`useRecentAnalyses`: ev sahibi yalnız kendi kayıtlarını görür).
 */
function EvSonAnaliz() {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { selectedPatient: secili } = useAppNav();
  const [kayit] = useRecentAnalyses({ patient: secili });
  if (!secili?.name || !kayit) return null;
  const puan = recordPain(kayit)?.score;
  const soru = { landmark: t("ai.hayvanSahibi.yuzBaslik"), cat_sound: t("ai.tanitim.ses.baslik"), disease: t("ai.tanitim.belirti.baslik") }[String(kayit.module_id)] ?? kayit.module_label;
  const ozet = ownerSentence(kayit);
  return (
    <Panel title={t("ai.hayvanSahibi.sonAnaliz", { ad: secili.name })} testID="pet-son-analiz">
      <View style={styles.sonAnaliz}>
        <View style={styles.esnek}>
          <Text style={styles.kalin}>{ozet || soru}</Text>
          <Text style={styles.kucuk}>{[kayit.created_at ? tarihMetni(kayit.created_at) : "", ozet ? soru : ""].filter(Boolean).join(" · ")}</Text>
        </View>
        {puan !== undefined ? <Text style={styles.sonPuan}>{puan.toLocaleString(etkinBicimYereli())}<Text style={styles.sonPuanTavan}> / 10</Text></Text> : null}
      </View>
    </Panel>
  );
}

/** Bilgisayarda Raporlar klasörüne yazılan dosyanın adı + [Klasörü aç]. */
function RaporlaraKaydedildi({ ad, testID }: { ad: string; testID: string }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  return (
    <View testID={testID} style={styles.dikey}>
      <Text style={styles.metin} selectable>{t("seans.indir.raporlaraKaydedildiYalin", { ad })}</Text>
      <Button block variant="secondary" icon={<FolderOpen />} label={t("seans.indir.klasoruAc")} accessibilityLabel={t("seans.indir.klasoruAcEtiketi")} onPress={() => void raporKlasorunuAc()} />
    </View>
  );
}

/**
 * UX-104 (B6, G5b-4a): sonuç kartında tek dokunuşla kaydın PDF'i (telefonda paylaş penceresi, bilgisayarda Raporlar klasörü;
 * `downloadFileWithAuth`). Kayıt yokken (yazılamadı / silindi) düğme yok. BG40: bilgisayarda düğme "gönder" demez; dosyanın adı, klasörü ve
 * nasıl gönderileceği yazar. DA-16 / DA-21: kayıt SÖZÜ sonuç nesnesine bağlıdır (`kayitBagi`) → ekrandan çıkıp dönünce düğme geri gelir,
 * o arada silinen kaydınki gelmez; kimlik yalnız KENDİ sonucuna bağlanır.
 */
function VeterinereGonder({ kayit, vurgulu }: { kayit: KayitSozu; /** Sıradaki adım bu mu (sarı)? */ vurgulu: boolean }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { showToast } = useToast();
  const { selectedPatient: secili } = useAppNav();
  const [gelen, setGelen] = useState<{ kayit: KayitSozu; kimlik: number | string | null } | null>(null);
  useEffect(() => { void kayit?.then((kimlik) => setGelen({ kayit, kimlik })); }, [kayit]);
  const [kaydedilen, setKaydedilen] = useState<string | null>(null);
  const kimlik = kayit && gelen?.kayit === kayit ? gelen.kimlik : null;
  if (kimlik == null) return null;
  const web = Platform.OS === "web";
  return (
    <View style={styles.dikey}>
      <Button
        block
        variant={vurgulu ? "primary" : "secondary"}
        icon={web ? <FileDown /> : <Send />}
        label={raporDugmesiEtiketi()}
        onPress={() => paylasimModulu().downloadFileWithAuth(
          `${serviceConfig.apiBaseUrl}/ai/log/${kimlik}/pdf`,
          `PEMF_AI_${secili?.name || "analiz"}_${kimlik}.pdf`,
          (m, tur) => showToast(m, tur),
          { kaydedildi: setKaydedilen },
        )}
      />
      {kaydedilen ? <RaporlaraKaydedildi testID="pet-rapor-kaydedildi" ad={kaydedilen} /> : null}
      {web ? <Text style={styles.kucuk}>{t("ai.hayvanSahibi.raporNasilGider")}</Text> : null}
    </View>
  );
}

/** Yüzünden ağrı var mı? */
function PetOwnerFaceCard() {
  const { t } = useTranslation();
  const { phone } = useDesign();
  // Galeri ASIL okuma yuzeyi: daha yuksek tavan, AYNI responsive oran (bkz. useGaleriYuksekligi).
  const galeriH = useGaleriYuksekligi();
  const { hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  const { selectedPatient: secili } = useAppNav();
  // Sonuç + görüntü modül-cache'ten init → tab değişip geri gelince KAYBOLMAZ (yeni analize/hastaya kadar kalıcı).
  const [imageUri, setImageUri] = useState<string | null>(moduleCache.pet_owner?.imageUri ?? null);
  const [imageBase64, setImageBase64] = useState<string | null>(moduleCache.pet_owner?.imageBase64 ?? null);
  const [imageFile, setImageFile] = useState<any>(moduleCache.pet_owner?.imageFile ?? null);
  const [result, setResult] = useState<AiResult | null>(moduleCache.pet_owner?.result ?? null);
  const [kayit, setKayit] = useState<KayitSozu>(() => (result && kayitBagi(result)?.soz) ?? null);
  // BG38: değerlendirme ekrandan bağımsız sürer; dönen ekran "sürüyor"u ya da sonucu bulur (ikinci kez basıp ikinci kayıt açılmaz).
  // INC-B-29 (Y666): "Yeni Fotoğraf" ve yeni seçim uçuştakini iptal eder — eski yanıt ne ekrana ne kayda.
  const ucus = useAnalysisFlight<EvYaniti>("ev_fotograf", (y) => {
    if (y.hata !== undefined) { hataGoster(y); return; }
    setResult(y.veri);
    setKayit(y.kayit);
  });
  const loading = ucus.bas !== null;
  // Cache'i güncel tut → unmount'ta (tab değişimi) sonuç/görüntü korunur. resetAiCachesForOwner (profil/hasta değişimi) temizler.
  useEffect(() => { moduleCache.pet_owner = { result, imageUri, imageBase64, imageFile }; }, [result, imageUri, imageBase64, imageFile]);

  const goruntuyuKaldir = () => {
    // KP-7 G1 (sahip kararı 17-11): önceki görüntünün blob: adresi BIRAKILIR — tam boyutlu görüntüler bellekte birikiyordu.
    if (imageUri && imageUri.startsWith("blob:")) URL.revokeObjectURL(imageUri);
    ucus.birak(); // INC-B-29: uçuştaki değerlendirme İPTAL (eski yanıt ne ekrana ne kayda)
    analizHatasi.kapat(); // 2.4.5 #23: kaldırılan fotoğrafın hatası yeni fotoğrafın ekranında durmaz
    // ⚠️ Sonuç da temizlenir: yoksa girdi gidiyor ama ESKİ TEŞHİS ekranda kalıyordu — hayvan sahibi, henüz yüklemediği bir fotoğrafın
    // sonucuna bakıyor sanıyordu.
    setImageUri(null); setImageBase64(null); setImageFile(null); setResult(null); setKayit(null);
  };
  const goruntuyuKoy = (g: SecilenGorsel) => { setImageFile(g.file); setImageBase64(g.base64); setImageUri(g.uri); };
  const izin = useIzinRed(); // DA-15: kamera reddi kalıcı kutu + [Telefon ayarlarını aç]
  const gorsel = useImagePick({
    modul: "pet_owner", duzenle: true, kalite: 0.7, gorunen: imageUri, izin,
    baslarken: goruntuyuKaldir,
    // UX-053 / UX-103: seçim = değerlendirme (tek dokunuş; ayrıca "Değerlendir"e basmak yok). Yarım kalan çekim geri alınınca BAŞLAMAZ.
    secildi: (g) => { goruntuyuKoy(g); degerlendir(g); },
    geriAlindi: goruntuyuKoy,
  });

  // UX-053: seçimden HEMEN sonra çağrılınca görüntü durum kapanışında henüz YOK (bu çizimin değeri) → yeni görüntü AÇIKÇA verilir;
  // düğmeden (yeniden deneme) çağrılınca durumdaki görüntü.
  const degerlendir = (g: SecilenGorsel) => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    ucus.baslat((sinyal) => evFotografiDegerlendir(g, hasta, sinyal));
  };
  const yenidenDegerlendir = () => degerlendir({ uri: imageUri!, base64: imageBase64, file: imageFile }); // düğme yalnız görüntü varken çizilir
  const degerlendirDugmesi = useDegerlendir({ yukleniyor: loading, hazir: true, onPress: yenidenDegerlendir });

  // NOT: Evcil Hayvan Sahibi profili YALNIZ ANALİZ yapar — otonom rahatlama terapisi (auto_preset)
  // buradan KALDIRILDI. Ev kullanıcısı cihaz sürmez; ağrı bulgusunda veteriner hekime yönlendirilir.

  const locked = useAnalysisLock(); // burada seçim değerlendirmenin kendisidir
  const kameraVar = cihazKamerasiVar();
  const sayfalar = sahneSayfalari(result, imageUri);
  const yeniFotograf: ButtonProps = { variant: "secondary", icon: <Camera />, label: t("ai.hayvanSahibi.yeniFotograf"), onPress: () => { gorsel.birak(); goruntuyuKaldir(); } };
  const sahneninSatirinda = !phone && sayfalar.length > 1; // geniş ekranda "Girdi | Sonuç" ile aynı satırda (tasarım s. 115)
  return (
    <ModuleWorkspace
      description={imageUri ? undefined : kameraVar ? t("ai.hayvanSahibi.aciklama") : t("ai.hayvanSahibi.aciklamaDosya")}
      resultFirst={!!result}
      actionsBelow
      actions={imageUri ? [
        // UX-053 / UX-103: değerlendirme seçimle başlar; sonuç gelince düğme KALKAR (yeniden basıp geçmişe ikinci kayıt yazılmaz).
        // Sonuç yokken (sürerken pasif / başarısız olunca yeniden dene) görünür.
        !result && degerlendirDugmesi,
        !sahneninSatirinda && yeniFotograf,
      ] : []}
      side={(
        <ModulYani
          durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} tekIpucu onTekrar={yenidenDegerlendir}
          hazirMetni={imageUri ? t("ai.siradaki.fotograf") : null}
          ipuclari={imageUri ? null : (
            <TipsPanel
              title={t("ai.hayvanSahibi.netSonucIcin")}
              items={[t("ai.hayvanSahibi.ipucuYuz"), t("ai.hayvanSahibi.ipucuIsik"), t("ai.hayvanSahibi.ipucuTekKedi")]}
            />
          )}
          sonAnaliz={<EvSonAnaliz />}
        >
          {result ? <EvAgriSonucu result={result} ad={secili?.name} kayit={kayit} onKayit={setKayit} /> : null}
        </ModulYani>
      )}
    >
      {imageUri ? (
        // ⚠️ ÖLÇÜLEN KAYIP (ADIM 4): bu ekran `/ai/vision/landmark` çağırıyor ve uç FGS işaretleriyle çizilmiş bir görsel döndürüyordu — ama
        // burada YALNIZ yerel fotoğraf gösteriliyordu ("üretildi ama kimse görmedi"). Galeri ikisini de erişilebilir kılar.
        <ImageStage sayfalar={sayfalar} tavanY={galeriH} sifirlaAnahtari={imageUri} eylem={sahneninSatirinda ? <Button {...yeniFotograf} /> : null} testID="petowner-sahne" />
      ) : (
        <EmptyStage icon={Camera} hint={t("ai.hayvanSahibi.secimDegerlendirir")} testID="pet-secim">
          {/* UX-103: büyük düğme ekranın ortasında. BG17: bilgisayarda "Kamerayı Aç" dosya penceresi açıyordu → orada tek düğme "Dosya seç". */}
          {kameraVar ? <Button block={phone} label={t("ai.hayvanSahibi.kamerayiAc")} icon={<Camera />} locked={locked} onPress={gorsel.kameradan} testID="pet-kamera" /> : null}
          <Button block={phone} variant={kameraVar ? "secondary" : "primary"} label={galeriEtiketi()} icon={<ImageIcon />} locked={locked} onPress={gorsel.galeriden} testID="pet-galeri" />
        </EmptyStage>
      )}
      {imageUri ? null : <PermitBox red={izin.red} onKapat={izin.kapat} />}
    </ModuleWorkspace>
  );
}

/**
 * B6 sonuç kartı tek kalıp — TEL-5 · UX-054 · UX-068 (istem 136B G5b-4a): aynı FGS puanı üç bant tablosuyla üç cümle söylüyordu
 * (FGS 1 yeşil "ağrı yok" + altında "hafif rahatsızlık, veterinere danışın"; Kliniği Ara yalnız 6'dan; Geçmiş / PDF sunucunun
 * bandı). Bant artık SUNUCUNUN `compute_fgs` bandı (`fgsBandi`); İLK satır tek cümle, puan altında; veteriner
 * çağrısı sunucunun ağrı eşiğinden (≥ 4). GÜVENLİK: tespit yoksa (detected=false / puan yok / < 0) "ağrı yok" güvencesi VERİLMEZ.
 */
function EvAgriSonucu({ result, ad, kayit, onKayit }: { result: AiResult; ad?: string; kayit: KayitSozu; onKayit: (k: KayitSozu) => void }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const bant = fgsBandi(result);
  const yuzYok = bant === "tespitYok";
  const veterinerGerekir = fgsVeterinerGerekir(bant);
  // D1.E09 · 1-D inceleme i3-F-2: hekimsiz kullanıcıya örtülü yüzde uyarısız "ağrı yok" güvencesi verilmez. INC-B-34 (2) G5b4a-01:
  // nokta görünürlüğü doğrulanmadıysa ilk satır güvence DEĞİL, nötr cümle; uyarı puandan ÖNCE, soluk değil. INC-B-37 (2): öneri de
  // "Oldukça rahat görünüyor!" demez.
  const noktaDogrulanmadi = !yuzYok && !faceVerified(result);
  const guvenceNotr = painFreeUnverified(result);
  const oneri = {
    tespitYok: t("ai.hayvanSahibi.oneri.tespitYok"),
    agriYok: guvenceNotr ? t("ai.fgs.agriYokDogrulanmadiOneri") : t("ai.hayvanSahibi.oneri.agriYok"),
    hafif: t("ai.hayvanSahibi.oneri.hafif"),
    orta: t("ai.hayvanSahibi.oneri.orta"),
    siddetli: t("ai.hayvanSahibi.oneri.siddetli"),
  }[bant];
  return (
    <SonucPaneli
      sonuc={result}
      baslik={evBasligi(ad)}
      headline={ownerPainText(bant, !noktaDogrulanmadi)}
      caution={noktaDogrulanmadi ? <Text testID="pet-fgs-nokta-uyarisi" style={styles.metin}>{t("ai.hayvanSahibi.noktaUyarisi")}</Text> : null}
      score={yuzYok ? undefined : { value: result.fgs_total!, max: 10, label: t("ai.hayvanSahibi.agriSkoru") }}
      // BG100: yüz bulunamadıysa ortada değerlendirme yok → "ön değerlendirmedir" denmez.
      cekince={yuzYok ? t("ai.hayvanSahibi.kararHekimin") : t("ai.ses.onDegerlendirmeNotu")}
      partIDs={{ headline: "pet-fgs-ozet", disclaimer: yuzYok ? undefined : "pet-fgs-on-degerlendirme" }}
      onKayit={onKayit}
      eylemler={yuzYok ? null : <VeterinereGonder kayit={kayit} vurgulu={!veterinerGerekir} />}
    >
      <View style={veterinerGerekir ? styles.agriKutusu : null}>
        <Text testID="pet-fgs-oneri" style={veterinerGerekir ? styles.agriMetni : styles.metin}>{oneri}</Text>
      </View>
      {veterinerGerekir ? <VeterinerAra /> : null}
      {/* DS-12: hangi yüze bakıldığı. */}
      {yuzYok ? null : <DegerlendirilenYuz base64={result.face_image_base64} />}
    </SonucPaneli>
  );
}

/**
 * UX-016 / UX-114 (B6, istem 136B G5b-4a): sunucu ses sonucunu `guvenilir:false` ile işaretlediyse sınıf ve eylem cümlesi GÖSTERİLMEZ
 * (yalnız "net değil — tekrar kaydedin"). GÜVENLİK İSTİSNASI (sahip kararı 2026-08-15 — ölçümde gerçek bir ağrı kaydı da düşük
 * güvendeydi): AĞRI sınıfı uyarıyla birlikte gösterilir. Güvenilmez sonuç kayda hiç yazılmaz (iki modülün `logAiResult` koşulu).
 */
const sesNetDegil = (r: { guvenilir?: boolean; top_1_class?: string } | null | undefined): boolean =>
  r?.guvenilir === false && r.top_1_class !== "Paining";

/** Tanınmayan ses sınıfının kendi adı yazar. */
const soundAdvice = (sinif: string | undefined): { title: string; text: string } =>
  catSoundAdvice(sinif) ?? { title: sinif || i18n.t("ai.gorsel.tamamlandi"), text: i18n.t("ai.ses.analizEdildi") };

/** Kaydın başından beri geçen süre (2.4.5 #28). Saatten hesaplanır: ekran kapanıp açılınca geri kalmaz. */
function RecordingTime() {
  const styles = useDesignStyles(createStyles);
  const [start] = useState(() => Date.now());
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 250);
    return () => clearInterval(timer);
  }, [start]);
  return <Text style={styles.kayitSuresi} testID="ses-kayit-suresi">{clockText(seconds)}</Text>;
}

/** Ses kaydının yeri: kaydederken durum ve geçen süre, ses varken dalgası, yokken boş alan. */
function SesAlani({ kaydediyor, kaynak, ad, bosBaslik, bosIpucu, sureOkundu, children }: { sureOkundu: (sn: number | null) => void; kaydediyor: boolean; kaynak: string | Blob | null; ad: string; bosBaslik: string; bosIpucu: string; children?: ReactNode }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  if (kaydediyor) {
    return (
      <View style={styles.kayitAlani} testID="ses-kayit-alani">
        <Mic color={colors.accent} size={styles.kayitSimge.width} strokeWidth={1.75} />
        {/* Yalnız durum duyurulur; süre de içinde olsa ekran okuyucu her saniye konuşurdu. */}
        <View accessibilityLiveRegion="polite"><Text style={styles.kalin}>{t("ai.ses.kaydediliyor")}</Text></View>
        <RecordingTime />
        {children}
      </View>
    );
  }
  return kaynak ? <SoundWave source={kaynak} name={ad} onRead={sureOkundu} testID="ses-dalgasi" /> : <EmptyStage icon={Mic} title={bosBaslik} hint={bosIpucu}>{children}</EmptyStage>;
}

/** Sayfa yaklaşık 5 saniye ister; bundan kısa kayıtta sonucun üstünde söylenir (2.4.5 göz T3-14). Modelin ölçüsü değildir, sonucu engellemez. */
const KISA_KAYIT_SN = 3;
/** Sesin süresi dosyadan okunur; okunamıyorsa (telefon) yapılan kaydınki başlat ile durdur arasından. Yüklenen dosyada o da yoksa uyarı çıkmaz. */
function useKisaKayit(anahtar: "pet_owner_sound_sn" | "cat_sound_sn") {
  const { t } = useTranslation();
  const [okunan, setOkunan] = useState<number | null>(null);
  const [kaydedilen, setKaydedilen] = useState<number | null>(moduleCache[anahtar] ?? null);
  useEffect(() => { moduleCache[anahtar] = kaydedilen; }, [anahtar, kaydedilen]);
  const basladi = useRef(0);
  const sn = okunan ?? kaydedilen;
  return {
    sureOkundu: setOkunan,
    yeniSes: () => { basladi.current = Date.now(); setOkunan(null); setKaydedilen(null); },
    kayitBitti: () => setKaydedilen((Date.now() - basladi.current) / 1000),
    uyari: sn !== null && sn < KISA_KAYIT_SN
      ? <Notice tone="warn" text={t("ai.ses.kayitKisa", { sn: measureText(Math.floor(sn * 10) / 10) })} testID="ses-kayit-kisa" /> : null,
  };
}

/**
 * PetOwnerSoundCard — "Miyavlaması ne anlatıyor?".
 * Miyavı kaydet/yükle → POST /ai/sound/cat → tek sınıf → dostça ruh-hali yorumu (teknik bar YOK).
 */
function PetOwnerSoundCard() {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { phone } = useDesign();
  const { hataGoster, anlikToast, analizHatasi } = useAnalizHatasi();  // UX-067
  const kisaKayit = useKisaKayit("pet_owner_sound_sn");
  const [audioUri, setAudioUri] = useState<string | null>(moduleCache.pet_owner_sound?.audioUri ?? null);
  const [fileName, setFileName] = useState<string>(moduleCache.pet_owner_sound?.fileName ?? "");
  const [webFile, setWebFile] = useState<any>(moduleCache.pet_owner_sound?.webFile ?? null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);
  const [result, setResult] = useState<AiResult | null>(moduleCache.pet_owner_sound?.result ?? null);
  // Sonuç tab değişince kaybolmasın (yeni kayda/hastaya kadar kalıcı) — modül-cache.
  useEffect(() => { moduleCache.pet_owner_sound = { result, audioUri, fileName, webFile }; }, [result, audioUri, fileName, webFile]);

  // BG38: ses değerlendirmesi de ekrandan bağımsız sürer; yeni ses seçilince uçuştaki bırakılır (sonucu yeni sesin altına düşmez).
  const ucus = useAnalysisFlight<EvYaniti>("ev_ses", (y) => {
    if (y.hata !== undefined) { hataGoster(y); return; }
    setResult(y.veri);
  });
  const loading = ucus.bas !== null;

  const izin = useIzinRed();  // UX-102: ret → kalıcı kutu + [Telefon ayarlarını aç]
  const startRecording = async () => {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) { izin.reddet("mikrofon"); return; }
      izin.kapat();
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      kisaKayit.yeniSes();
      ucus.birak();
      setIsRecording(true); setResult(null); setAudioUri(null); setWebFile(null);
    } catch (e) {
      anlikToast(t("ai.ses.kayitBaslatilamadi"), "error");
    }
  };

  const stopRecording = async () => {
    setIsRecording(false);
    kisaKayit.kayitBitti();
    try {
      await recorder.stop();
      setAudioUri(recorder.uri || null); setFileName("kayıt.m4a");
    } catch (e) {
      anlikToast(t("ai.ses.kayitDurdurulamadi"), "error");
    }
  };

  const pickAudio = async () => {
    if (Platform.OS === 'web') {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = 'audio/*';
      input.onchange = (e: Event) => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (f) { ucus.birak(); kisaKayit.yeniSes(); setWebFile(f); setFileName(f.name); setAudioUri("web"); setResult(null); }
      };
      input.click();
    } else {
      const res = await DocumentPicker.getDocumentAsync({ type: ["audio/*"], copyToCacheDirectory: true });
      if (!res.canceled && res.assets?.[0]) {
        ucus.birak();
        kisaKayit.yeniSes();
        setAudioUri(res.assets[0].uri); setFileName(res.assets[0].name); setWebFile(null); setResult(null);
      }
    }
  };

  const analyze = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    const ses = { webFile, uri: audioUri!, fileName }; // düğme ses yokken pasif; adsız dosyanın adını `sesFormDataHazirla` verir
    ucus.baslat((sinyal) => sesiDegerlendir(ses, hasta, sinyal));
  };
  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: !!audioUri && !isRecording, label: t("ai.ses.sesiAnalizEt"), onPress: analyze });

  // Evcil Hayvan Sahibi = YALNIZ ANALİZ: ses ağrı bulgusunda otonom terapi (auto_preset) KALDIRILDI;
  // ev kullanıcısı cihaz sürmez, veteriner hekime yönlendirilir.

  const oneri = soundAdvice(result?.top_1_class);
  const agri = result?.top_1_class === "Paining";
  // YENİ-B11: ses yokken ve kaydederken düğmeler (ve izin nedeni) alanın içindedir; altında, 1366×768'de de ekranın dışında kalıyorlardı.
  const alanda = isRecording || !audioUri;
  const kaynakDugmeleri: ButtonProps[] = [
    isRecording
      ? { label: t("ai.ses.durdur"), icon: <StopSquare />, onPress: stopRecording }
      : { label: t("ai.ses.kaydet"), variant: audioUri ? "secondary" : "primary", icon: <Mic />, onPress: startRecording },
    { label: t("ai.ses.sesYukle"), variant: "secondary", icon: <FileUp />, onPress: pickAudio, disabled: isRecording },
  ];
  const izinNedeni = isRecording ? null : <IzinNedeni tur="mikrofon" />;
  const izinKutusu = <PermitBox red={izin.red} onKapat={izin.kapat} />;
  return (
    <ModuleWorkspace
      description={t("ai.ses.aciklama")}
      resultFirst={!!result}
      actionsBelow
      actions={[...(alanda ? [] : kaynakDugmeleri), degerlendir]}
      side={(
        <>
          {result ? kisaKayit.uyari : null}
          <ModulYani
            durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} tekIpucu onTekrar={analyze} tekrarOlmaz={!audioUri || isRecording} girdi={webFile ?? audioUri}
            hazirMetni={audioUri ? t("ai.siradaki.ses") : null}
            sonAnaliz={<EvSonAnaliz />}
          >
            {result ? (
              // ⚠️ Model "kedi sesi yok" DİYEMEZ: 10 sınıfın hepsi kedi duygusu, softmax her girdiye mutlaka bir duygu atar. Sunucu
              // belirsizliği ölçüp `guvenilir` alanıyla gönderiyor; emin olmadığında sonucu kesin bir bulgu gibi göstermiyoruz.
              // (Reddetmiyoruz: ölçümde gerçek bir AĞRI kaydı da düşük güvendeydi — reddetmek ev sahibinin gerçek ağrıyı kaçırmasına yol
              // açardı.) UX-016: güvenilmez seste "güvenilir değil"in hemen altında "Kavga sesi — güvenli yere alın" yazmaz.
              <SonucPaneli
                sonuc={result}
                headline={sesNetDegil(result) ? t("ai.ses.netDegil") : oneri.title}
                cekince={t("ai.ses.onDegerlendirmeNotu")} // BG39: ses tek başına sağlık güvencesi değil
                partIDs={{ disclaimer: "pet-ses-on-degerlendirme" }}
              >
                {result.guvenilir === false ? <Notice tone="warn" text={t("ai.ses.guvenilirDegil")} testID="ses-guvenilir-degil" /> : null}
                {sesNetDegil(result) ? null : (
                  <View style={agri ? styles.agriKutusu : null}><Text style={agri ? styles.agriMetni : styles.metin}>{oneri.text}</Text></View>
                )}
              </SonucPaneli>
            ) : null}
          </ModulYani>
        </>
      )}
    >
      {alanda ? izinKutusu : null}
      <SesAlani kaydediyor={isRecording} kaynak={webFile ?? audioUri} ad={fileName} bosBaslik={t("ai.ses.kayitYok")} bosIpucu={t("ai.ses.kayitIpucu")} sureOkundu={kisaKayit.sureOkundu}>
        {alanda ? <>{kaynakDugmeleri.map((d) => <Button key={d.label} {...d} block={phone} />)}{izinNedeni}</> : null}
      </SesAlani>
      {alanda ? null : <>{izinNedeni}{izinKutusu}</>}
    </ModuleWorkspace>
  );
}
/** Sonuç kartının altındaki çekince (karar-destek / yasal). UX-047: araştırma sonucu hekim muayenesiyle karşılaştırılmaz. */
function useCekince(): string {
  const { t } = useTranslation();
  const { userMode } = useUserMode();
  return userMode === "researcher" ? t("ai.ortak.arastirmaSorumlulukReddi") : t("ai.ortak.tibbiSorumlulukReddi");
}

/**
 * Her modülün sonuç kartı (tasarım s. 47): cevap → sayı → ne yapılacağı → açılır ayrıntı → "Geçmişe kaydet" → çekince.
 * TG 5 kaydırma işareti (`ResultAnchor`) ve DA-21 kayıt işareti (`HistorySaveToggle`) YALNIZ burada durur: kart çizen modül ikisini de taşır.
 * Kapılar: `aiHub.DA21.onEveryResultCard`, `aiHub.scrollToResult.TG5.web`.
 */
function SonucPaneli({ sonuc, baslik, cekince, eylemler, onKayit, ...panel }: Omit<ResultPanelProps, "title" | "disclaimer" | "actions"> & {
  sonuc: object;
  baslik?: string;
  /** Verilmezse profilin genel çekincesi. */
  cekince?: string;
  eylemler?: ReactNode;
  onKayit?: (kayit: KayitSozu) => void;
}) {
  const { t } = useTranslation();
  const genel = useCekince();
  return (
    <View testID="ai-sonuc">
      <ResultAnchor of={sonuc} />
      <ResultPanel {...panel} title={baslik ?? t("ai.ortak.sonuc")} disclaimer={cekince ?? genel} actions={<>{eylemler}<HistorySaveToggle sonuc={sonuc} onDegis={onKayit} /></>} />
    </View>
  );
}

/**
 * Modülün yan sütunu. Sırası: hata · bekleme · sonuç; sonuç yokken sıradaki adım · ipuçları · hayvanın son analizleri.
 * Hata kutusu HEP bağlıdır (girdi değişince kendini kapatır).
 */
function ModulYani({ bas, uzun, tekIpucu, modelMetni, modelHazirlaniyor, hazirMetni, ipuclari, sonAnaliz, children, ...hata }: ComponentProps<typeof AnalizHataKutusu> & {
  bas: number | null;
  uzun?: boolean;
  tekIpucu?: boolean;
  /** "Model hazırlanıyor" sözü (verilmezse genel söz). */
  modelMetni?: string;
  /** Sunucu modelin hazırlandığını bildirdi → 8 saniye beklenmeden söylenir. */
  modelHazirlaniyor?: boolean;
  /** Girdi hazır: "… hazır. Değerlendir'e basın". Hazır değilse null. */
  hazirMetni?: string | null;
  ipuclari?: ReactNode;
  /** Verilmezse seçili hayvanın son analizleri. */
  sonAnaliz?: ReactNode;
  /** Sonuç kartı ya da null. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { phone } = useDesign();
  const bos = !children;
  return (
    <>
      <AnalizHataKutusu {...hata} />
      <SonucBekleniyor yukleniyor={hata.yukleniyor} bas={bas} uzun={uzun} tekIpucu={tekIpucu} modelMetni={modelMetni} modelHazirlaniyor={modelHazirlaniyor} />
      {children}
      {/* Telefonda "Değerlendir" hemen üstte durur → ayrıca yazılmaz. */}
      {bos && !phone && !hata.yukleniyor && !hata.durum.hata && hazirMetni ? <NextStepPanel title={t("ai.siradaki.baslik")} text={hazirMetni} testID="siradaki-adim" /> : null}
      {bos && !hata.yukleniyor ? ipuclari : null}
      {bos && !hata.yukleniyor ? sonAnaliz ?? <SonAnalizler /> : null}
    </>
  );
}

/** "Boncuk · son analiz": hayvanın her modüldeki en yeni sonucu, en çok üç satır. */
function SonAnalizler() {
  const { t } = useTranslation();
  const { selectedPatient } = useAppNav();
  const modulBul = useModulBul();
  const kayitlar = useRecentAnalyses({ patient: selectedPatient });
  return <PatientAnalysesPanel testID="son-analizler" title={t("ai.hayvanSahibi.sonAnaliz", { ad: selectedPatient?.name })} records={latestPerModule(kayitlar, 3)} lookup={modulBul} />;
}

const ISKELET = ["55%", "100%", "92%", "70%"] as const;

/** Yanıt beklenirken sonucun yeri: ne beklendiği, geçen süre, ilk kullanımda modelin hazırlandığı. */
function SonucBekleniyor({ yukleniyor, bas, uzun, tekIpucu, modelMetni, modelHazirlaniyor }: {
  yukleniyor: boolean; bas: number | null; uzun?: boolean; tekIpucu?: boolean; modelMetni?: string; modelHazirlaniyor?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const uzunBekleme = useUzunBekleme(bas);
  if (!yukleniyor || bas === null) return null;
  return (
    <Panel title={t("ai.ortak.sonuc")}>
      <View style={styles.beklemeBaslik}>
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.kalin}>{t("ai.ortak.analizEdiliyor")}</Text>
      </View>
      <AnalizBekleme bas={bas} uzun={uzun} tekIpucu={tekIpucu} />
      {(uzunBekleme || modelHazirlaniyor) && !tekIpucu ? <Text style={styles.kucuk}>{modelMetni ?? t("ai.ortak.modelHazirlaniyor")}</Text> : null}
      {/* Sonucun geleceği yer (tasarım s. 45). */}
      <View style={styles.dikey} aria-hidden testID="sonuc-iskeleti">
        {ISKELET.map((width) => <View key={width} style={[styles.iskelet, { width }]} />)}
      </View>
    </Panel>
  );
}

/**
 * XaiIsiHaritasi — TÜM modüllerin ORTAK ısı haritası (Grad-CAM / EigenCAM / HiRes-CAM) paneli.
 *
 * B2-isi-haritasi-ui (2026-09-03, ölçüldü): heatmap <Image> yüzde yükseklikle, otomatik yükseklikli kutuda çiziliyordu → web'de kutudan
 * taşıyor, belirsiz zincirde 0px'e çöküyordu. Çözüm: görselin KENDİSİNE analiz sahnesiyle aynı ölçüde AÇIK yükseklik.
 */
/**
 * AI1.X1 (hoca XAI v3, 2026-10): termal ısı haritası başlığı haritanın HANGİ KARARI açıkladığını söyler. Sunucu açıklanan
 * sınıfı `xai_hedef` ile döner (harita artık tahmin edilen sınıfın kanıtı; eskiden "Sağlıklı" sonuçta bile "Hasta"
 * kararının kanıtı gösteriliyordu). `xai_hedef` yoksa (retikülosit ya da eski sunucu) genel başlık kalır.
 */
function isiHaritasiBasligi(r: { xai_hedef?: string; xai_gosterim?: string }): string {
  // UX-022: konturlu harita (2.4.3 sunucusu) → kısa başlık; "kırmızı = …" açıklaması kontur için YANLIŞ olurdu.
  if (r.xai_gosterim === "kontur") {
    if (r.xai_hedef === "Healthy") return i18n.t("ai.xai.konturBaslikSaglikli");
    if (r.xai_hedef === "Sick") return i18n.t("ai.xai.konturBaslikHasta");
    return i18n.t("ai.xai.konturBaslik");
  }
  if (r.xai_hedef === "Healthy") {
    return i18n.t("ai.xai.isiHaritasiSaglikli");
  }
  if (r.xai_hedef === "Sick") {
    return i18n.t("ai.xai.isiHaritasiHasta");
  }
  return i18n.t("ai.xai.isiHaritasiGenel");
}

/**
 * AII-3.3 (AI incelemesi): canlı tespit 0 kutuyken tespit hedefli CAM (YoloDetCAM) eşik altı en güçlü 5 adaya düşer ve haritayı
 * maks'a ölçekler (harita boş dönmez) — bu harita tespitin ya da tanının kanıtı DEĞİLDİR. ONNX ↔ PT kutuları birebir ve iki eşik
 * de katı `> 0,25` olduğundan "ekranda 0 tespit" ⇔ "harita eşik altı adaylar".
 */
const tespitYokHaritaNotu = (): string => i18n.t("ai.xai.tespitYokNotu");

function XaiIsiHaritasi({ base64, etiket, not, olcek, testID }: { base64: string; etiket: string; not?: string; olcek?: string; testID?: string }) {
  const styles = useDesignStyles(createStyles);
  // [S1 adım 7 / aihub-10] Sahne yüksekliği CANLI: pencere küçülünce/cihaz yan yatınca daralır.
  const sahneH = useStageHeight();
  return (
    <Panel title={etiket}>
      <Image
        testID={testID ?? "xai-isi-haritasi"}
        accessibilityLabel={etiket}
        source={{ uri: `data:image/jpeg;base64,${base64}` }}
        style={[styles.xaiStage, { height: sahneH }]}
        resizeMode="contain"
      />
      {olcek ? <Text testID="xai-olcek" style={styles.kucuk}>{olcek}</Text> : null}
      {not ? <Text style={styles.kucuk}>{not}</Text> : null}
    </Panel>
  );
}

/** Isı haritası istendi ama üretilemedi: sessiz kalınmaz. */
function XaiUretilemedi({ neden }: { neden: string }) {
  return <Notice text={neden} testID="xai-uretilemedi" />;
}

/** İstenen ısı haritası; üretilemediyse nedeni. */
function IsiHaritasi({ result, ...panel }: { result: AiResult; etiket: string; not?: string; olcek?: string }) {
  if (result.xai_image_base64) return <XaiIsiHaritasi base64={result.xai_image_base64} {...panel} />;
  return result.xai_error ? <XaiUretilemedi neden={result.xai_error} /> : null;
}

/** DS-12: ağrı puanının hangi yüze verildiği (sunucu yalnız yüz değerlendirildiyse gönderir). */
function DegerlendirilenYuz({ base64 }: { base64?: string | null }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  if (!base64) return null;
  return (
    <View testID="degerlendirilen-yuz" style={styles.yuzKutusu}>
      <Image accessibilityLabel={t("ai.fgs.degerlendirilenYuz")} source={{ uri: `data:image/jpeg;base64,${base64}` }} style={styles.yuzResmi} resizeMode="contain" />
      <Text style={styles.kucuk}>{t("ai.fgs.degerlendirilenYuz")}</Text>
    </View>
  );
}

/** Numaralar yalnız yazısız sonuç görüntüsüne çizilir (girdinin ve öteki panellerin üstüne değil). */
function numaraKatmani(alan: ImageFindings, marks: FindingMark[], cerceveli: boolean) {
  const katman = (kutu: { width: number; height: number }, sayfa: SahneSayfasi) =>
    sayfa.numarali ? <FindingMarks testID="numarali-bulgular" marks={marks} image={{ w: alan.image_w, h: alan.image_h }} shown={kutu} frames={cerceveli} /> : null;
  return katman;
}

/**
 * Görüntüde numara, adı yanda (`image_findings`): bulgular TÜRE göre gruplanır → sahnenin üst katmanı + listenin grupları. Eski sunucu alanı
 * göndermez → null, modül çizili görüntüyü ve sayımı gösterir. Çerçeveler görüntüye çizilmiş gelir, burada yalnız numara konur.
 */
function numaraliGruplar(result: AiResult | null, sira: readonly string[]) {
  const alan = readFindings(result?.image_findings);
  if (!alan) return null;
  const { marks, groups } = groupFindings(alan.items, sira);
  return { gruplar: groups, katman: numaraKatmani(alan, marks, false) };
}

/** Listede kendi satırı olan bulgular (tümör, organ, CT): numara = satırın sırası (`onEk` ile "T1"). `tur`: yalnız o sınıf. */
function numaraliSatirlar(result: AiResult | null, { onEk, tur }: { onEk?: string; tur?: string } = {}) {
  const alan = readFindings(result?.image_findings);
  return alan ? numaraKatmani(alan, individualMarks(tur ? alan.items.filter((i) => i.class_key === tur) : alan.items, onEk), true) : undefined;
}

/**
 * Plakanın kendi fotoğrafı, her kuyunun üstünde sonuç listesindeki adı; kanser sınıfındaki kuyu çerçevelidir (tasarım s. 97). Sunucunun
 * sayfalarındaki yazılar kuyuları örter; onlar sırada durur. Kuyuların yeri ANALİZ EDİLEN karenin pikselindedir: kare küçültüldüyse boyutu
 * yanıttadır, küçültülmediyse fotoğrafın kendi boyutudur (mercek düzeltmesi yeri en çok kare eninin %1,5'i kaydırır — kuyu boyunun altında).
 * Telefon uygulaması o boyutu küçültülmüş bildirebilir → orada sayfa eklenmez. Bütün kabini gösteren fotoğrafta plaka küçüktür: bu sayfa plakanın
 * çevresini büyütür, fotoğrafın tamamı «Girdi»dedir.
 */
function kuyuAdlari(result: AiResult | null, uri: string | null) {
  const boyut = result?.resize?.to;
  const kutular: number[][] = [];
  const marks = (result?.wells ?? []).flatMap((w, i): FindingMark[] => {
    if (!w.centroid_px) return [];
    const [x, y, en, boy] = w.bbox_px ?? [...w.centroid_px, 0, 0];
    kutular.push([x, y, x + en, y + boy]);
    return [{ id: i, label: kuyuAdi(w, i), center: w.centroid_px, box: kanserMi(w) && boy ? [x, y, x + en, y + boy] : null, quiet: !kanserMi(w) }];
  });
  if (!uri || !marks.length || !(boyut || Platform.OS === "web")) return null;
  const sayfa: SahneSayfasi = { k: "kuyu_adlari", ad: i18n.t("ai.gorsel.sayfaSonuc"), uri, numarali: true, bolumBuyuk: true, ...(boyut ? { image_w: boyut[0], image_h: boyut[1] } : null) };
  const pay = Math.max(...kutular.map((k) => k[2] - k[0])); // plakanın kenarı da görünsün
  const plaka = [0, 1, 2, 3].map((n) => (n < 2 ? Math.min(...kutular.map((k) => k[n])) - pay : Math.max(...kutular.map((k) => k[n])) + pay));
  const katman: ImageStageProps["ustKatman"] = (kutu, gosterilen, kaynak) =>
    gosterilen.numarali && kaynak ? <FindingCloseUp testID="numarali-bulgular" uri={uri} area={plaka} marks={marks} image={kaynak} shown={kutu} /> : null;
  return { sayfa, katman };
}

/** UX-043: kabin konumu çözülmüş mü — EmDoseRow.konumMetni ile AYNI ölçüt (3 sonlu sayı). */
function konumCozuldu(c: number[] | null | undefined): boolean {
  return Array.isArray(c) && c.length >= 3 && c.every((v) => typeof v === "number" && Number.isFinite(v));
}
const mm2Var = (r: { area_mm2?: number | null }): boolean => typeof r.area_mm2 === "number" && Number.isFinite(r.area_mm2);
type SonucBolgesi = { centroid_cabin_mm?: number[] | null; area_mm2?: number | null; area_px?: number | null };

/** UX-043: tümör / kuyu listesinde HER satırda aynı olan eksik (konum / mm²) satırlarda TEKRARLANMAZ — listenin üstünde bir kez. */
function ortakEksikler(bolgeler: SonucBolgesi[]): { konumYok: boolean; mm2Yok: boolean } {
  const dolu = bolgeler.length > 0;
  return {
    konumYok: dolu && bolgeler.every((b) => !konumCozuldu(b.centroid_cabin_mm)),
    mm2Yok: dolu && bolgeler.every((b) => !mm2Var(b)),
  };
}

/** Ölçek yoksa "0 mm/px" YAZILMAZ (kabin işaretiyle ölçümde tek ölçek yoktur, sunucu 0 gönderir) → "—". */
function olcekMetni(sonuc: { method?: string; mm_per_px?: number | null }): string {
  if (sonuc.method === "pixel") return i18n.t("ai.ortak.piksel");
  return sonuc.mm_per_px ? `${yerelSayi(sonuc.mm_per_px)} mm/px` : "—";
}

/** Fantom özeti: kaç tümörün kabin konumu çözüldüyse o söylenir (eskiden sonuca bakılmadan "her tümör için hesaplandı" yazıyordu). */
function fantomKonumOzeti(bolgeler: SonucBolgesi[]): string {
  const cozulen = bolgeler.filter((b) => konumCozuldu(b.centroid_cabin_mm)).length;
  if (cozulen === bolgeler.length) return i18n.t("ai.fantom.hesaplandi");
  return cozulen === 0 ? i18n.t("ai.fantom.konumYok") : i18n.t("ai.fantom.konumKismi", { toplam: bolgeler.length, cozulen });
}

/** Binlik ayracı arayüz dilinde ("1.284" / "1,284"). */
const binlik = (v: number): string => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, i18n.language === "en" ? "," : ".");

/** UX-043: tümör / kuyu satırının alanı ve altında konumu — bölgelerin HEPSİNDE eksik olan satırda yazılmaz (listenin üstünde bir kez yazıldı). */
function bolgeDegeri(r: SonucBolgesi, birim: string, eksik: { konumYok: boolean; mm2Yok: boolean }): { value: string; note?: string } {
  const pikselAlan = typeof r.area_px === "number" && Number.isFinite(r.area_px) ? i18n.t("ai.sonucTablo.pikselAlan", { px: binlik(r.area_px) }) : "—";
  return { value: eksik.mm2Yok ? pikselAlan : alanMetni(r), note: eksik.konumYok ? undefined : konumMetni(r.centroid_cabin_mm, birim) };
}

/** K-b22 #2: mm² yokluğunun nedeni — piksel kipinde ölçek yok; ölçek varken konum çözülemedi ya da yöntem (ArUco) alan hesaplamıyor. */
function OrtakEksikSatiri({ konumYok, mm2Yok, piksel }: { konumYok: boolean; mm2Yok: boolean; piksel: boolean }) {
  const { t } = useTranslation();
  if (!konumYok && !mm2Yok) return null;
  const parca: string[] = [];
  if (konumYok) parca.push(t("ai.sonucTablo.hepsindeKonumYok"));
  if (mm2Yok) parca.push(piksel ? t("ai.sonucTablo.mm2Yok") : konumYok ? t("ai.sonucTablo.mm2YokKonum") : t("ai.sonucTablo.mm2YokKip"));
  return <BilgiNotu testID="sonuc-ortak-eksik" metin={parca.join(" · ")} />;
}
/** UX-043: bölge → CSV hücreleri (konum kipin biriminde — mm ya da piksel kipinde px —, 2 ondalık; alan mm² 1 ondalık, px tam sayı; yoksa boş). */
function bolgeCsv(r: SonucBolgesi): CsvHucre[] {
  const c = konumCozuldu(r.centroid_cabin_mm) ? (r.centroid_cabin_mm as number[]) : null;
  return [
    c ? Number(c[0].toFixed(2)) : null, c ? Number(c[1].toFixed(2)) : null, c ? Number(c[2].toFixed(2)) : null,
    mm2Var(r) ? Number((r.area_mm2 as number).toFixed(1)) : null,
    typeof r.area_px === "number" && Number.isFinite(r.area_px) ? Math.round(r.area_px) : null,
  ];
}
/** INC-B-9 (D1.E07): ölçeksiz (piksel) kipte hat konumu PİKSEL farkı döndürür — başlık ekrandaki satırla aynı birimi söyler
 *  (`unit`: "px" | "mm"); piksel değeri "x (mm)" başlığıyla yazılmaz. */
const konumSutunlari = (birim: string): string[] => [
  ...["x", "y", "z"].map((eksen) => (birim === "px" ? i18n.t("ai.disaAktar.sutun.eksenPx", { eksen }) : i18n.t("ai.disaAktar.sutun.eksen", { eksen }))),
  i18n.t("ai.disaAktar.sutun.alanMm2"), i18n.t("ai.disaAktar.sutun.alanPx"),
];

/** UX-043: [CSV indir] [Panoya kopyala] — web'de pano, telefonda sistem paylaşım sayfası ("Kopyala" içinde). */
function SonucDisaAktar({ dosyaAdi, csv }: { dosyaAdi: string; csv: () => string }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { showToast } = useToast();
  // 2.4.5 #25: bilgisayarda dosya Raporlar klasörüne yazılır. Satır yalnız YAZILAN tabloya aittir — yeni sonuç gelince kaybolur.
  const [kaydedilen, setKaydedilen] = useState<{ ad: string; metin: string } | null>(null);
  const web = Platform.OS === "web";
  return (
    <View style={styles.dikey}>
      <View style={styles.satir}>
        <Button grow variant="secondary" icon={<FileDown />} label={t("ai.disaAktar.csvIndir")} onPress={async () => {
          const show = startJob(`csv:${dosyaAdi}`, showToast);
          const metin = csv();
          const sonuc = await csvIndir(dosyaAdi, metin, (ad) => setKaydedilen({ ad, metin }));
          if (sonuc !== true) show(sonuc || t("ai.disaAktar.olmadi"), "error");
        }} />
        <Button grow variant="secondary" icon={web ? <Copy /> : <Share2 />} label={web ? t("ai.disaAktar.kopyala") : t("ai.disaAktar.paylas")} onPress={async () => {
          const show = startJob(`copy:${dosyaAdi}`, showToast);
          const sonuc = await panoyaKopyala(csv());
          if (!sonuc) show(t("ai.disaAktar.olmadi"), "error");
          else if (sonuc === "kopyalandi") showToast(t("ai.disaAktar.kopyalandi"), "success"); // telefonda paylaşım sayfası kendisi söyler
        }} />
      </View>
      {kaydedilen?.metin === csv() ? <RaporlaraKaydedildi testID="sonuc-csv-kaydedildi" ad={kaydedilen.ad} /> : null}
    </View>
  );
}
/** UX-074: masaüstünde (web) galeri yok — dosya seçici açılır; düğme "Dosya seç" der, telefonda "Galeriden Seç". */
const galeriEtiketi = (): string => (Platform.OS === "web" ? i18n.t("ai.ortak.dosyaSec") : i18n.t("ai.ortak.galeridenSec"));

/** K-b22 #19: modülün düğmeleri ekran okuyucuda "CT — Değerlendir" okunur. Görünen ad AYNEN (sahip kararı: tek fiil). Modül dışında (ev
 *  sahibi ekranı) `ModulAdi` sorunun kendisidir. */
const ModulAdi = createContext("");

/** Modülün "Değerlendir" düğmesi: girdi hazırsa sıradaki adımdır (sarı); sonuç gelince ya da girdi yokken çerçeveli. */
function useDegerlendir({ yukleniyor, hazir, sonucVar = false, label, onPress }: { yukleniyor: boolean; hazir: boolean; sonucVar?: boolean; label?: string; onPress: () => void }): ButtonProps {
  const { t } = useTranslation();
  const ad = useContext(ModulAdi);
  const yazi = yukleniyor ? t("ai.ortak.analizEdiliyor") : label ?? t("ai.fgs.analiziBaslat");
  return {
    label: yazi,
    accessibilityLabel: ad ? `${ad} — ${yazi}` : undefined,
    variant: hazir && !sonucVar ? "primary" : "secondary",
    icon: <Sparkles />,
    loading: yukleniyor,
    disabled: !hazir || yukleniyor,
    locked: useAnalysisLock(),
    onPress,
  };
}

/** UX-118: analiz beklerken tek ipucu düğmedeki kesik "Analiz Ediliyor…" idi → süre beklentisi + geçen süreyle dolan çubuk
 *  (30 sn'de %95'te DURUR — bitmiş gibi görünmez). Yalnız yanıt beklenirken bağlıdır → her değerlendirmede baştan sayar. */
function AnalizBekleme({ bas, uzun = false, tekIpucu = false }: { /** DA-20: ev sahibi — ayrı "model hazırlanıyor" satırı yok; 30 sn geçince bu satırın cümlesi değişir. */ tekIpucu?: boolean; /** K-b22 #4: dakikalar sürebilen iş (Scratch · patoloji ısı haritası) — çubuk 300 sn'ye göre dolar. */ uzun?: boolean; /** BG38: değerlendirmenin başlangıç anı (dönen ekran gerçek süreyi gösterir). */ bas: number }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const [sn, setSn] = useState(() => Math.floor((Date.now() - bas) / 1000));
  useEffect(() => {
    const id = setInterval(() => setSn((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const oran = Math.min(95, Math.round((sn / (uzun ? 300 : 30)) * 100));
  const ipucu = uzun ? t("ai.ortak.beklemeIpucuUzun", { sn }) : tekIpucu && sn > 30 ? t("ai.ortak.beklemeIpucuGec", { sn }) : t("ai.ortak.beklemeIpucu", { sn });
  return (
    <View testID="analiz-bekleme" accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: oran }} style={styles.dikey}>
      <View style={styles.beklemeCubuk}><View testID="analiz-bekleme-dolgu" style={[styles.beklemeDolgu, { width: `${oran}%` }]} /></View>
      <Text style={styles.kucuk}>{ipucu}</Text>
    </View>
  );
}
/** "Model hazırlanıyor" ipucu: değerlendirme 8 sn'den uzun sürerse (ilk kullanımda model indirme). `bas` = başlangıç anı (dönen ekran gerçek süreden sayar). */
function useUzunBekleme(bas: number | null): boolean {
  const [uzun, setUzun] = useState(false);
  useEffect(() => {
    if (bas === null) return setUzun(false);
    const t = setTimeout(() => setUzun(true), 8000 - (Date.now() - bas));
    return () => clearTimeout(t);
  }, [bas]);
  return uzun;
}

/** UX-116: fantom tümör listesi bu sayıdan uzunsa katlı başlar. */
const FANTOM_KATLAMA_ESIGI = 5;

/** UX-067: analiz hatası modülün içinde KALICI kutudadır: ileti + "Ne yapmalı" + [Tekrar dene] / [Kapat]. Kutu yeni analiz başlayınca
 *  (yükleme) kendiliğinden kalkar. BG41 · 2.4.5 #20: aynı cümle ayrıca bildirim olarak ÇIKMAZ — kutu ekranda değilse sayfa ona kayar ve ekran
 *  okuyucuya kutu okunur. Analiz DIŞI hatalar (ses kaydı başlatılamadı / durdurulamadı — [Tekrar dene] onları düzeltmez, analizi yollardı)
 *  `anlikToast` ile yalnız bildirimde kalır. `anlikToast`, `hataGoster` ve `kapat` STABİL: modüllerde effect / useCallback bağımlılığında durur. */
function useAnalizHatasi() {
  const { showToast: anlikToast } = useToast();
  const [hata, hataGoster] = useState<AnalizHatasi | null>(null);
  const kapat = useCallback(() => hataGoster(null), []);
  return { hataGoster, anlikToast, analizHatasi: { hata, kapat } };
}

function AnalizHataKutusu({ durum, yukleniyor, onTekrar, tekrarOlmaz = false, girdi }: {
  durum: { hata: AnalizHatasi | null; kapat: () => void };
  yukleniyor: boolean;
  onTekrar: () => void;
  /** K-b22 #1 (B-G5AI-2): modülün GİRDİSİ (görüntü / dosya / ses / belirti + form; ilkel ya da durum nesnesi). Girdi değişince eski hata
   *  kalkar — yeni görüntünün altında önceki görüntünün ret iletisi kalıyor, yeni girdi de hatalıymış gibi okunuyordu. */
  girdi?: unknown;
  /** Analiz düğmesinin pasif olduğu koşul (yükleme hariç — kutu yüklemede zaten yok): girdi yokken / kayıt ya da canlı sürerken
   *  [Tekrar dene] de pasif (işleyici girdisiz çağrılmaz; düğmeyle AYNI kapı). */
  tekrarOlmaz?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { kapat } = durum;
  const locked = useAnalysisLock();
  useEffect(() => {
    if (yukleniyor) kapat();
  }, [yukleniyor, kapat]);
  // Bağlanırken KAPATMAZ: ev sahibinde kutu görüntü dalında, seçim = değerlendirme — hata kutuyla AYNI çizimde gelebilir (UX067 ev sahibi).
  const sonGirdi = useRef(girdi);
  useEffect(() => {
    if (Object.is(sonGirdi.current, girdi)) return;
    sonGirdi.current = girdi;
    kapat();
  }, [girdi, kapat]);
  const gorunen = yukleniyor ? null : durum.hata;
  const kutu = useBringIntoView(gorunen);
  // Zaman aşımını `apiPost` bildirdiyse okutulmaz: ekran okuyucu iki iletiyi birden okurdu. Telefonda duyuru, web'de rol `alert` okutur.
  const okunacak = gorunen && !gorunen.bildirildi ? gorunen.hata : null;
  useEffect(() => { if (okunacak) AccessibilityInfo.announceForAccessibility(okunacak); }, [gorunen, okunacak]);
  if (!gorunen) return null;
  return (
    <View ref={kutu} testID="analiz-hata-kutusu" style={[styles.hataKutusu, gorunen.eksikGirdi && styles.eksikKutusu]}>
      <View style={styles.hataSatiri}>
        <TriangleAlert color={gorunen.eksikGirdi ? colors.warn : colors.dangerText} size={styles.simge.width} />
        <Text style={[styles.hataMetni, gorunen.eksikGirdi && styles.eksikMetni]} accessibilityRole={okunacak ? "alert" : undefined}>{gorunen.hata}</Text>
      </View>
      {gorunen.nedenli ? null : <Text style={styles.kucuk}>{t("ai.hataKutusu.neYapmali")}</Text>}
      <View style={styles.satir}>
        {gorunen.eksikGirdi ? null : (
          <Button grow variant="secondary" icon={<RotateCw />} label={t("ai.hataKutusu.tekrarDene")} onPress={onTekrar} disabled={tekrarOlmaz} locked={locked} />
        )}
        <Button grow variant="secondary" label={t("ai.izin.kapat")} onPress={kapat} />
      </View>
    </View>
  );
}

/**
 * AI PRO KÖPRÜSÜ (Faz 3) — "bu hedefi analiz ettim, şimdi seans yapmak istiyorum".
 *
 * Araştırmacı fantom/petri ANALİZİNİ burada yapar; otonom seans YALNIZ Kontrol → AI Pro
 * panelinde (propose → onay → start) başlar. Bu düğme o yolu KISALTIR: Kontrol'e geçer ve model
 * kartını ön-seçer.
 *
 * ⚠️ HİÇBİR `/ai/pro/*` ÇAĞRISI YAPMAZ. Bu ekrandan otonom başlatma denemesi 2026-08-17
 * denetiminde kaldırıldı (onay kapısı olmadan `/start` çağrılıyordu; eski bir backend'e karşı
 * ONAYSIZ seans başlatabilirdi). Kapı: src/screens/__tests__/aiHubAutoApprovalGate.test.tsx
 */
function AiProKopruDugmesi({ model }: { model: "fantom" | "petri" }) {
  const { t } = useTranslation();
  const { navigateTo, setAiProModeli, kontrolHafizasi } = useAppNav();
  // dal başına SABİT anahtar (K-3: iç içe dinamik t() yok)
  const hedef = model === "fantom" ? t("ai.kopru.hedefFantom") : t("ai.kopru.hedefPetri");
  const locked = useLock()({ part: PART_OF_AI_PRO[model] });
  return (
    <Button
      block
      variant="secondary"
      icon={<SlidersHorizontal />}
      label={t("ai.kopru.metin")}
      accessibilityLabel={t("ai.kopru.etiket", { hedef })}
      accessibilityHint={t("ai.kopru.ipucu")}
      locked={locked}
      onPress={() => {
        setAiProModeli(model);   // Kontrol ekranındaki AI Pro paneli kartı seçili açar
        kontrolHafizasinaYaz(kontrolHafizasi, "sekme", "aipro"); // INC-B-36 X1: son sekme Manuel ise ekran orada açılıyordu
        navigateTo("control");
      }}
    />
  );
}
/** Sunum-katmanı XAI (2026-08-26): backend SHAP özellik adları → kullanıcı diline. */
// Backend SHAP özellik kimliği → katalog ANAHTARI (K-7: aiDetail.ts ile aynı desen; gösterimde `diseaseFeatureAdi` çevirir).
const DISEASE_FEATURE_TR: Record<HastalikOzelligi, string> = {
  Age: "hasta.form.yasEtiketi",
  Weight: "ai.hastalik.form.kilo",
  Heart_Rate: "ai.hastalik.form.nabiz",
  Body_Temperature: "ai.hastalik.form.ates",
  Duration_days: "ai.hastalik.ozellik.sikayetSuresi",
  Appetite_Loss_bin: "ai.hastalik.ozellik.istahKaybi",
  Vomiting_bin: "ai.hastalik.semptom.kusma",
  Diarrhea_bin: "ai.hastalik.semptom.ishal",
  Coughing_bin: "ai.hastalik.semptom.oksuruk",
  Labored_Breathing_bin: "ai.hastalik.ozellik.zorSolunum",
  Lameness_bin: "ai.hastalik.ozellik.topallama",
  Skin_Lesions_bin: "ai.hastalik.ozellik.deriLezyonu",
  Nasal_Discharge_bin: "ai.hastalik.ozellik.burunAkintisi",
  Eye_Discharge_bin: "ai.hastalik.ozellik.gozAkintisi",
  has_Lethargy: "ai.hastalik.ozellik.halsizlik",
  has_Weight_Loss: "ai.hastalik.ozellik.kiloKaybi",
  has_Sneezing: "ai.hastalik.ozellik.hapsirik",
  has_Dehydration: "ai.hastalik.semptom.dehidrasyon",
  has_Fever: "ai.hastalik.ozellik.atesSemptom",
};
// Liste girilen değerlerden süzülmüş gelir → ad tabloda hep vardır. Dinamik anahtar → tools/i18n/dynamic-keys.json (kapalı küme).
const diseaseFeatureAdi = (f: string): string => {
  const k = DISEASE_FEATURE_TR[f as HastalikOzelligi];
  return i18n.t(k as never);
};

type DiseaseXai = { disease?: string; top_features?: { feature: string; attribution: number }[] } | null;

/** Listedeki yüzde tam sayıdır; yuvarlama nitel sözün bandını değiştirecekse (%69,9 → "%70 · düşük olasılık") tek ondalıkla yazılır. */
const olasilikYuzdesi = (p: number): string =>
  guvenBandi(Math.round(p * 100) / 100) === guvenBandi(p) ? yuzdeMetni(p) : i18n.t("ai.ortak.yuzde", { deger: ondalikMetni(p * 100, 1) });
/** BG9: ondalık virgül ("39,5") de sayıdır. */
const formSayisi = (v: string): number => Number(String(v).trim().replace(",", "."));
/** UX-015: girilen (boş bırakılmayan) vital — boşsa modele sağlıklı kedi normali gider (`analyze`), "kararı sürükleyen" sayılmaz. */
const vitalGirildi = (v: string): boolean => !!formSayisi(v);
/** GK6 YENİ-1: bu aralığın dışındaki ateş (45 °C gibi) yaşayan hayvanda pek görülmez → form yazım yanlışı mı diye SORAR, reddetmez.
 *  Geniş tutuldu: ağır üşüme ve sıcak çarpması aralığın içinde kalır (modelin eğitim verisi 39,0 ± 0,6 °C). */
const OLASI_ATES = { alt: 32, ust: 43 };

/** Ortak XAI satırı: "Sonucu etkileyenler: Öksürük, Süre · Karşı yönde: Nabız" (yön sözle: `attributionText`). `xai` = yalnız girilen değerler (`girilenEtkenler`). */
function XaiSatiri({ xai, etiketle }: { xai: DiseaseXai; etiketle: (f: string) => string }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { userMode } = useUserMode();
  const etkenler = xai?.top_features?.slice(0, 5) ?? [];
  // UX-055 (B6, G5b-4a): ev sahibine teknik satır gösterilmez; seçtiği belirtilerden sonucu destekleyenler, bastığı düğmenin adıyla (tasarım s. 116).
  if (userMode === "pet_owner") {
    const dugmeler = belirtiDugmeleri(true);
    const belirtiler = etkenler.filter((oz) => oz.attribution > 0).flatMap((oz) => dugmeler.filter((b) => b.ozellik === oz.feature).map((b) => b.ad));
    return belirtiler.length ? <Text style={styles.metin}>{t("ai.xai.enCokEtkileyen", { metin: belirtiler.join(", ") })}</Text> : null;
  }
  if (!etkenler.length) return null;
  return <Text style={styles.metin}>{t("ai.xai.kararSurukleyenler", { metin: attributionText(t, etkenler.map((oz) => ({ name: etiketle(oz.feature), attribution: oz.attribution }))) })}</Text>;
}
/** Kayıttaki "4.5" → arayüz dilinde "4,5"; sayı değilse boş (form yanlış değerle dolmaz). */
const kayittanSayi = (v: string | undefined): string => {
  const n = v ? formSayisi(v) : NaN;
  return Number.isFinite(n) ? String(n).replace(".", i18n.language === "en" ? "." : ",") : "";
};

function DiseaseModule() {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { phone } = useDesign();
  // DA-14 (K-b42): seçili hayvanın kayıtlı yaşı ve kilosu formda hazır gelir (hasta değişince modül yeniden kurulur; elle değiştirilebilir).
  const { selectedPatient: secili } = useAppNav();
  const evSahibi = useUserMode().userMode === "pet_owner"; // BG47: günlük dil + yüzde yerine nitel olasılık
  const { hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  const [result, setResult] = useState<DiseasePrediction[] | null>(moduleCache.disease?.result ?? null);
  const [xai, setXai] = useState<DiseaseXai>(moduleCache.disease?.xai ?? null);
  const [form, setForm] = useState(moduleCache.disease?.form ?? { age: kayittanSayi(ageYears(secili?.age)?.toString()), weight: kayittanSayi(secili?.weight), hr: "", temp: "", duration: "" });
  const girdiler = useRef<(TextInput | null)[]>([]);  // UX-115: klavyede "İleri" → sonraki kutu
  const [selectedSymptoms, setSelectedSymptoms] = useState<number[]>(moduleCache.disease?.symptoms ?? []);
  // Sonucun dayandığı ortalama değerler (yazılmayanlar) — DA-14: kilo kayıttan dolu geldiği hâlde "kilo ~4 kg kullanıldı" yazıyordu.
  const [ortalamalar, setOrtalamalar] = useState<("hr" | "temp" | "weight")[]>(moduleCache.disease?.ortalamalar ?? []);
  // UX-015: sonucun dayandığı belirtiler ("N belirtiyle sınırlı tahmin"; Y858: aralarında solunum güçlüğü var mı)
  const [sonucBelirtileri, setSonucBelirtileri] = useState<number[]>(moduleCache.disease?.sonucBelirtileri ?? []);
  useEffect(() => { moduleCache.disease = { result, xai, form, symptoms: selectedSymptoms, ortalamalar, sonucBelirtileri }; }, [result, xai, form, selectedSymptoms, ortalamalar, sonucBelirtileri]);

  // DA-16: kaydın sözü sonuç nesnesine bağlıdır → geri dönünce "Veterinere gönder" yerinde.
  const [kayit, setKayit] = useState<KayitSozu>(() => (result && kayitBagi(result)?.soz) ?? null);

  // BG38 (hekim eşi): değerlendirme ekrandan bağımsız sürer. YENİ-C1: hatası öteki modüllerdeki gibi kalıcı kutuya yazılır.
  const ucus = useAnalysisFlight<AnalizHatasi | { hata?: undefined; sonuclar: DiseasePrediction[]; xai: DiseaseXai; ortalamalar: ("hr" | "temp" | "weight")[]; belirtiler: number[] }>("disease", (y) => {
    if (y.hata !== undefined) { hataGoster(y); return; }
    setResult(y.sonuclar);
    setKayit(kayitBagi(y.sonuclar)?.soz ?? null);
    setXai(y.xai); // sunum-katmanı XAI (alan yoksa satır gizli)
    setOrtalamalar(y.ortalamalar);
    setSonucBelirtileri(y.belirtiler);
  });
  const loading = ucus.bas !== null;
  const [olcumlerAcik, setOlcumlerAcik] = useState(() => vitalGirildi(form.hr) || vitalGirildi(form.temp));

  // Y858: kedide solunum güçlüğü acildir. Uyarı seçer seçmez, değerlendirmeyi ve sunucuyu beklemeden çıkar; ekranın altında kalıyorsa sayfa ona gider.
  const solunumAcil = evSahibi && solunumGucluguVar(selectedSymptoms);
  const [solunumSecildi, setSolunumSecildi] = useState<object | null>(null);
  const acilKutusu = useBringIntoView(solunumSecildi);
  const sonucAcil = solunumAcil || (evSahibi && solunumGucluguVar(sonucBelirtileri));
  const toggleSymptom = (idx: number) => {
    const sonra = selectedSymptoms.includes(idx) ? selectedSymptoms.filter(i => i !== idx) : [...selectedSymptoms, idx];
    setSelectedSymptoms(sonra);
    if (evSahibi && solunumGucluguVar(sonra) !== solunumAcil) setSolunumSecildi(solunumAcil ? null : {});
  };

  const analyze = async () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    // BG47: önceki sonuç düğmeye basılınca kalkar — geçersiz girişte ya da hatada eski sonuç yeni girdinin sonucu gibi duruyordu.
    setResult(null); setXai(null);
    if (selectedSymptoms.length < 2) {
      hataGoster({ hata: t("ai.hastalik.enAz2Semptom"), nedenli: true, eksikGirdi: true });
      return;
    }
    // Girdi aralık validasyonu (boş alanlar serbest; doluysa makul aralıkta olmalı).
    const ranges: Record<string, [number, number, string]> = {
      age: [0, 40, t("hasta.form.yasEtiketi")], weight: [0, 80, t("ai.hastalik.form.kilo")], hr: [0, 400, t("ai.hastalik.form.nabiz")],
      temp: [25, 46, t("ai.hastalik.form.ates")], duration: [0, 3650, t("kontrol.sinir.sure")],
    };
    for (const k of Object.keys(ranges)) {
      const raw = (form as any)[k];
      if (raw !== "" && raw != null) {
        const n = formSayisi(raw);
        const [lo, hi, label] = ranges[k];
        if (isNaN(n) || n < lo || n > hi) {
          hataGoster({ hata: t("ai.hastalik.gecersizAralik", { label, lo, hi }), nedenli: true, eksikGirdi: true });
          return;
        }
      }
    }
    const ates = formSayisi(form.temp); // boş kutu 0 → sorulmaz
    if (ates && (ates < OLASI_ATES.alt || ates > OLASI_ATES.ust)
      && !(await platformConfirm(t("ai.hastalik.atesSor.baslik"), t("ai.hastalik.atesSor.metin", { ates: measureText(ates) }), t("ai.hastalik.atesSor.devam")))) return;
    // Vitaller ZORUNLU DEĞİL — sadece semptomla da tahmin çalışır (min 2 semptom yeterli).
    // Ancak modele SIFIR vital vermek yanıltıcı sonuç üretir (0 kg/0°C canlı bir kedide olamaz;
    // ölçeklemede aşırı-uç değere düşer → çöp tahmin). Bu yüzden boş bırakılan vitaller yerine
    // SAĞLIKLI KEDİ NORMALLERİNİ gönderiyoruz: model o zaman semptom-temelli doğru tahmin verir.
    // Kullanıcı gerçek nabız/ateş/kilo girerse ayırt edicilik artar (ör. ateşli sindirim →
    // gastroenterit yerine panleukopeni). Not: normal-default'lar backend'in vital validasyonunu
    // (0<x aralık) geçtiği için 422 alınmaz.
    const yazilmayan = (["hr", "temp", "weight"] as const).filter((alan) => !vitalGirildi(form[alan]));
    ucus.baslat(async () => {
      const genel = i18n.t("ai.hata.teshisSirasinda");
      let ret: AnalizHatasi | null = null;
      const res = await apiPost<any>("/ai/disease", {
        age: formSayisi(form.age) || 3,        // yetişkin kedi ortalaması
        weight: formSayisi(form.weight) || 4,  // normal yetişkin kedi ~4 kg
        hr: formSayisi(form.hr) || 140,        // normal kedi nabzı ~120-140 bpm
        temp: formSayisi(form.temp) || 38.5,   // normal kedi vücut sıcaklığı ~38.5 °C
        duration: formSayisi(form.duration) || 3,
        symptom_indices: selectedSymptoms.map(i => i + 1),
        // Sunum-katmanı XAI (2026-08-26): TreeExplainer ms-hızlı → her analizde iste;
        // hata/eski-backend'de alan gelmez, satır gizlenir (zarif düşüş).
        explain: true
        // AI_TIMEOUT_MS: apiPost'un varsayılan 8sn'si AI ÇIKARIMI için çok kısa. Modeller gecikmeli
        // yüklenir; ölçüm (soğuk backend): /ai/disease ilk çağrı 3.2sn, /ai/sound/cat ilk çağrı 28sn.
        // Eşzamanlı ikinci bir analizle CPU çekişmesinde 8sn rahatça aşılıyor → istek SESSİZCE iptal
        // ediliyor ve sonuç boş görünüyordu; ikinci denemede model artık bellekte olduğu için anında
        // çalışıyordu (kullanıcı bildirimi 2026-08-06).
      }, { status: "error" }, {
        timeoutMs: AI_TIMEOUT_MS, job: ANALYSIS_JOB, gerekceyiCagiranGosterir: true, onHttpError: (_durum, _detay, _govde, error) => { ret = sunucuHatasi(error, genel); },
      });
      if (res.status !== "success") return ret ?? yanitsizHata(genel);
      // UX-015 · GK6 YENİ-A8: yazılmayan ölçüm (yerine ortalama gider) ve SEÇİLMEYEN belirti "etkileyen" sayılmaz; kayıt ve PDF de bu listeden.
      const suzulmusXai: DiseaseXai = girilenEtkenler(res.xai, [
        ...(Object.keys(OLCUM_OZELLIGI) as (keyof typeof OLCUM_OZELLIGI)[]).filter((alan) => vitalGirildi(form[alan])).map((alan) => OLCUM_OZELLIGI[alan]),
        ...belirtiDugmeleri(evSahibi).filter((_, i) => selectedSymptoms.includes(i)).map((b) => b.ozellik),
      ]);
      const top = res.results?.[0];
      // UX-069: eşleşme yoksa (sonuç listesi boş) kayıt YAZILMAZ — eskiden "Belirgin sonuç yok" kaydı düşüyordu
      if (top) logAiResult(hasta, "Hastalık Analizi", `${trValue(top.disease)} (%${(top.probability * 100).toFixed(0)})`, { moduleId: "disease", inputType: "clinical", detail: { ...res, xai: suzulmusXai }, confidence: top.probability, sonuc: res.results });
      return { sonuclar: res.results, xai: suzulmusXai, ortalamalar: yazilmayan, belirtiler: selectedSymptoms };
    });
  };

  const belirtiSecildi = selectedSymptoms.length >= 2;
  // Düğme belirti seçilmeden de basılabilir kalır: basınca neden değerlendirilmediği söylenir ve eski sonuç kalkar (BG47).
  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: belirtiSecildi, sonucVar: !!result, label: t("ai.hastalik.teshisiBaslat"), onPress: analyze });
  const alanlar = ([
    { alan: "age", etiket: t("hasta.form.yasEtiketi"), birim: t("ai.hastalik.form.yil") },
    { alan: "weight", etiket: t("hasta.form.kiloEtiketi"), birim: "kg" },
    { alan: "hr", etiket: t("ai.hastalik.form.nabizEtiketi"), ornek: t("ai.hastalik.form.nabizOrnek"), olcum: true },
    { alan: "temp", etiket: t("ai.hastalik.form.atesEtiketi"), ornek: t("ai.hastalik.form.atesOrnek"), olcum: true },
    { alan: "duration", etiket: evSahibi ? t("ai.hastalik.form.kacGundur") : t("ai.hastalik.form.sureEtiketi"), ornek: t("ai.hastalik.form.sureOrnek"), birim: evSahibi ? t("ai.hastalik.form.gun") : undefined },
  ] as { alan: "age" | "weight" | "hr" | "temp" | "duration"; etiket: string; birim?: string; ornek?: string; olcum?: boolean }[])
    // Ev sahibinde nabız ve ateş kapalı başlar (tasarım s. 116); ölçebilen açıp yazar.
    .filter((a) => !evSahibi || !a.olcum || olcumlerAcik);

  return (
    <Page
      sideFirst={!!result}
      side={(
        <>
          {result && sonucAcil ? <Notice tone="danger" text={t("ai.hastalik.acilSolunum")} testID="hastalik-sonuc-acil" /> : null}
          <ModulYani
            durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} onTekrar={analyze} girdi={JSON.stringify([selectedSymptoms, form])}
            ipuclari={<TipsPanel title={t("ai.hastalik.nasilKullanilir")} items={[t("ai.hastalik.ipucuBelirti"), t("ai.hastalik.ipucuOlcum"), evSahibi ? t("ai.hastalik.ipucuKayitSahip") : t("ai.hastalik.ipucuKayit")]} />}
            sonAnaliz={evSahibi ? <EvSonAnaliz /> : undefined}
          >
            {result ? (
              <HastalikSonucu
                sonuclar={result} xai={xai} belirtiSayisi={sonucBelirtileri.length} ortalamalar={ortalamalar} evSahibi={evSahibi} solunumAcil={sonucAcil}
                kayit={kayit} onKayit={setKayit}
              />
            ) : null}
          </ModulYani>
        </>
      )}
    >
      <Panel>
        <Section title={evSahibi ? t("ai.hastalik.hangiBelirtilerSahip") : t("ai.hastalik.hangiBelirtiler")}>
          <ChipRow>
            {belirtiDugmeleri(evSahibi).map((b, idx) => <Chip key={b.ozellik} label={b.ad} active={selectedSymptoms.includes(idx)} onPress={() => toggleSymptom(idx)} />)}
          </ChipRow>
          {solunumAcil ? <View ref={acilKutusu}><Notice tone="danger" live="assertive" text={t("ai.hastalik.acilSolunum")} testID="hastalik-acil-solunum" /></View> : null}
        </Section>
        <Section title={evSahibi ? t("ai.hastalik.biliyorsanizYazin") : t("ai.hastalik.olcumler")} hint={evSahibi ? undefined : t("ai.hastalik.olcumlerNotu")}>
          {/* UX-115: etiket kutunun üstünde KALICI; klavyede "İleri" sonraki kutuya. */}
          <ResponsiveGrid minItemWidth={140} sutunSecenekleri={[1, 2, 3, alanlar.length]}>
            {alanlar.map(({ alan, etiket, birim, ornek }, i) => {
              const son = i === alanlar.length - 1;
              return (
                <TextField
                  key={alan}
                  inputRef={(r) => { girdiler.current[i] = r; }}
                  label={etiket} accessibilityLabel={etiket} unit={birim} placeholder={ornek} keyboardType="numeric"
                  returnKeyType={son ? "done" : "next"} blurOnSubmit={son}
                  onSubmitEditing={() => { if (!son) girdiler.current[i + 1]?.focus(); }}
                  value={form[alan]} onChangeText={(v) => setForm({ ...form, [alan]: v })}
                />
              );
            })}
          </ResponsiveGrid>
          {evSahibi && !olcumlerAcik ? (
            <View style={styles.baglantiSatiri}><Button variant="link" icon={<ChevronRight />} expanded={false} label={t("ai.hastalik.olcumEkle")} onPress={() => setOlcumlerAcik(true)} testID="hastalik-olcum-ekle" /></View>
          ) : null}
        </Section>
        <View style={phone ? styles.dikey : styles.dugmeSatiri}>
          <Button {...degerlendir} disabled={false} block={phone} />
          <View style={styles.durum} testID="hastalik-belirti-durumu">
            {belirtiSecildi ? <Check color={colors.good} size={styles.bilgiSimge.width} /> : <Info color={colors.textSecondary} size={styles.bilgiSimge.width} />}
            <Text style={styles.durumMetni}>{belirtiSecildi ? t("ai.hastalik.secildi", { count: selectedSymptoms.length }) : t("ai.hastalik.enAz2Semptom")}</Text>
          </View>
        </View>
      </Panel>
    </Page>
  );
}

/**
 * Hastalık sonucu (tasarım s. 49, 116). UX-015: ad arayüz dilinde (`ai.deger.*`), başlık olasılığı NİTEL; yüzde yalnız hekimin çubuklarında.
 * BG47: ev sahibinde hastalığın günlük dille karşılığı önde, uzman adı ayraçta.
 */
function HastalikSonucu({ sonuclar, xai, belirtiSayisi, ortalamalar, evSahibi, solunumAcil, kayit, onKayit }: {
  sonuclar: DiseasePrediction[]; xai: DiseaseXai; belirtiSayisi: number; ortalamalar: ("hr" | "temp" | "weight")[]; evSahibi: boolean; /** Y858: uyarı sonucun üstünde yazar; altındaki cümle beklemeyi önermez. */ solunumAcil: boolean; kayit: KayitSozu; onKayit: (k: KayitSozu) => void;
}) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const eylemler = evSahibi ? <VeterinereGonder kayit={kayit} vurgulu /> : null;
  if (!sonuclar.length) {
    return (
      <SonucPaneli sonuc={sonuclar} headline={t("ai.hastalik.sonuc.eslesmeYok")} onKayit={onKayit}>
        <Text style={styles.metin}>{solunumAcil ? t("ai.hastalik.sonuc.eslesmeYokMetinAcil") : t("ai.hastalik.sonuc.eslesmeYokMetin")}</Text>
      </SonucPaneli>
    );
  }
  const [top] = sonuclar;
  // PUI-1 (INC-B-34): cümle nitel olasılıkla AYNI eşikten (`guvenBandi`) — 0,6–0,7'de "uyumlu (düşük olasılık)" çelişkisi
  const guclu = guvenBandi(top.probability) !== "dusuk";
  const ad = degerAdi(top.disease);
  const gunluk = evSahibi ? hastalikAciklamasi(top.disease) : null;
  const olasilik = olasilikMetni(top.probability);
  const varsayilan = ortalamalar.length
    ? t("ai.hastalik.varsayilanVital", {
        liste: ortalamalar.map((alan) => alan === "hr" ? t("ai.hastalik.ortalama.nabiz") : alan === "temp" ? t("ai.hastalik.ortalama.ates") : t("ai.hastalik.ortalama.kilo")).join(", "),
      })
    : "";
  return (
    <SonucPaneli
      sonuc={sonuclar}
      headline={gunluk ?? ad}
      // Bütün belirtiler seçiliyken eklenecek belirti kalmaz; "daha fazla belirti ekleyin" yazılmaz.
      note={[belirtiSayisi < belirtiDugmeleri(evSahibi).length ? t("ai.hastalik.sonuc.sinirliBelirti", { n: belirtiSayisi }) : "", evSahibi ? "" : t("ai.hastalik.sonuc.yuzdeNotu"), varsayilan].filter(Boolean).join(" ")}
      details={evSahibi && sonuclar.length > 1 ? {
        label: t("ai.hastalik.sonuc.digerOlasiliklar"),
        testID: "hastalik-diger-olasiliklar",
        content: (
          <List>
            {sonuclar.slice(1).map((r) => (
              <View key={r.disease} style={styles.olasilikSatiri}>
                <View style={styles.esnek}>
                  <Text style={styles.metin}>{degerAdi(r.disease)}</Text>
                  {hastalikAciklamasi(r.disease) ? <Text style={styles.kucuk}>{hastalikAciklamasi(r.disease)}</Text> : null}
                </View>
                <Text style={styles.kucuk}>{olasilikMetni(r.probability)}</Text>
              </View>
            ))}
          </List>
        ),
      } : undefined}
      onKayit={onKayit}
      eylemler={eylemler}
    >
      <Text style={styles.metin}>{gunluk ? t("ai.hastalik.sonuc.uzmanAdi", { disease: ad, olasilik }) : t("ai.hastalik.sonuc.enOlasi", { olasilik })}</Text>
      {/* Hekime "hekim muayenesi önerilir" denmez; düşük güven ise herkese söylenir. */}
      {!guclu ? <Text style={styles.metin}>{t("ai.hastalik.sonuc.birdenCok", { disease: ad, olasilik })}</Text>
        : evSahibi ? <Text style={styles.metin}>{solunumAcil ? t("ai.hastalik.sonuc.uyumluAcil", { disease: ad, olasilik }) : t("ai.hastalik.sonuc.uyumlu", { disease: ad, olasilik })}</Text> : null}
      {evSahibi ? null : (
        <ProbabilityBars
          testID="hastalik-olasiliklar"
          items={sonuclar.map((r, i) => ({ key: r.disease, label: degerAdi(r.disease), value: r.probability, text: olasilikYuzdesi(r.probability), strong: i === 0 }))}
        />
      )}
      <XaiSatiri xai={xai} etiketle={diseaseFeatureAdi} />
    </SonucPaneli>
  );
}

// Tab değişiminde (VisionModule unmount olur) foto/sonuç kaybolmasın diye modül-seviyesi cache.
const visionCache: Record<string, { imageUri: string | null; imageBase64: string | null; result: any }> = {};
// Görüntü-dışı modüller (form/CSV/ses) için sonuç+girdi kalıcılığı: modül kapanıp açılınca
// (akordeon) veya tab değişiminde sonuç KORUNUR; yeni analiz/girdi başlatana ya da app kapanana kadar.
const moduleCache: Record<string, any> = {};

// KRİTİK (yanlış-hasta + KVKK): Yukarıdaki cache'ler modül/endpoint-anahtarlı — HASTA-anahtarlı DEĞİL.
// aiCacheOwner cache'in hangi (profil+hasta)ya ait olduğunu izler. Sahip değişince cache TEMİZLENİR:
// yoksa önceki hastanın tıbbi görüntüsü/formu yeni hastada geri gelir, Analiz'e basınca stale görüntü
// gönderilir ama sonuç GÜNCEL (yanlış) hastaya yazılır; ayrıca base64 görüntüler bellekte/ekranda kalır.
// Aynı sahip içinde (aynı hastada ekranlar arası gidiş-geliş) cache KORUNUR (gereksiz temizleme yok).
let aiCacheOwner: string | null = null;
function resetAiCachesForOwner(owner: string | null): boolean {
  if (aiCacheOwner === owner) return false;
  // Web'de `imageUri` bir blob: URL'si olabilir. Cache girdisini silmek blob'u serbest BIRAKMAZ →
  // her hasta/profil değişiminde tam boyutlu tıbbi görüntüler bellekte kalıcı olarak birikiyordu.
  const revoke = (u: unknown) => {
    if (typeof u === "string" && u.startsWith("blob:")) {
      try { URL.revokeObjectURL(u); } catch { /* ignore */ }
    }
  };
  for (const k of Object.keys(visionCache)) { revoke(visionCache[k]?.imageUri); delete visionCache[k]; }
  ucuslariUnut();
  for (const k of Object.keys(moduleCache)) { revoke(moduleCache[k]?.imageUri); delete moduleCache[k]; }
  aiCacheOwner = owner;
  return true;
}

/**
 * CANLI KAMERA KUTUSU — SG.G6 (sahip: "fgs de canlı kamera açınca görüntü soluk görünüyor sanki").
 * ⚠️ Eskiden analiz edilmiş karenin TAMAMI canlı önizlemenin üstüne `opacity: 0.8` ile biniyordu (`styles.cameraOverlay`):
 * (a) canlı akış %20 sızıyor → soluk / hayalet; (b) bindirilen kare saniyeler eski → hareketle çift görüntü; (c) web'de ön kamera
 * önizlemesi AYNALI, sunucu karesi aynasız → yazılar ve noktalar ters tarafta; (d) `contain` ↔ kamera `cover` ölçek farkı.
 * Artık iki görüntü ASLA yarı saydam üst üste binmez: son analiz karesi (noktalar / maske SUNUCUNUN çizdiği yerde, aynasız) OPAK
 * ve kutunun tamamında; canlı önizleme köşede küçük pencere (nişan almak için). İlk sonuç gelene dek canlı önizleme tam kutu. Son
 * karenin yaşı görünür ("Son analiz 1,8 sn önce"). `CameraView` hep aynı ağaç konumunda kalır (yeniden bağlanmaz; kare yakalama
 * önizleme boyutundan bağımsızdır).
 */
function CanliKameraKutusu({ cameraRef, facing, onFlip, onFailed, sonKareB64, sonKareYasMs, rozet }: {
  cameraRef: MutableRefObject<any>; facing: "back" | "front"; onFlip: () => void; onFailed: () => void;
  sonKareB64: string | null; sonKareYasMs: number | null; rozet: string;
}) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const [failed, setFailed] = useState<CameraFailure | null>(null);
  if (failed) return <View style={styles.kameraAlani}><KameraAcilamadi reason={failed} onRetry={() => setFailed(null)} /></View>;
  return (
    <View style={styles.kameraAlani}>
      {sonKareB64 ? (
        <Image
          source={{ uri: `data:image/jpeg;base64,${sonKareB64}` }}
          style={styles.canliSonKare}
          resizeMode="contain"
          testID="canli-son-kare"
          accessibilityLabel={t("ai.canli.sonKare")}
        />
      ) : null}
      <View style={sonKareB64 ? styles.canliOnizlemeKose : styles.canliOnizlemeTam} testID={sonKareB64 ? "canli-onizleme-kose" : "canli-onizleme-tam"}>
        <CameraView ref={cameraRef} style={styles.kameraGoruntusu} facing={facing} onMountError={(e) => { setFailed(cameraFailure(e)); onFailed(); }} />
      </View>
      <CanliRozeti metin={rozet} />
      <KamerayiCevir onPress={onFlip} />
      <CanliYasi ms={sonKareB64 ? sonKareYasMs : null} />
    </View>
  );
}

type CameraFailure = "denied" | "missing" | "busy";
/** Tarayıcının kamera hatası (`getUserMedia`) → neden. Tanınmayan hata «meşgul»dür: kamera var, açılmıyor. */
const cameraFailure = (error: unknown): CameraFailure => {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  return name === "NotFoundError" || name === "OverconstrainedError" ? "missing" : "busy";
};

/** YE-7: kamera açılamadı. Eskiden kara ekranın üstünde «KAMERA AKTİF», altında «Ağ veya sunucu hatası» yazıyordu. Kamera bu sırada bağlı değildir,
 *  analiz döngüsü kare istemez. */
function KameraAcilamadi({ reason, onRetry }: { reason: CameraFailure; onRetry: () => void }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  return (
    <View style={styles.kameraBekliyor} accessibilityRole="alert" testID="kamera-acilamadi">
      <VideoOff color={colors.textTertiary} size={styles.simge.width * 2} />
      <Text style={styles.metin}>{Platform.OS !== "web" ? t("ai.canli.kameraAcilamadi.telefon") : reason === "denied" ? t("ai.canli.kameraAcilamadi.izin")
        : reason === "missing" ? t("ai.canli.kameraAcilamadi.yok") : t("ai.canli.kameraAcilamadi.mesgul")}</Text>
      <Button variant="secondary" label={t("ortak.tekrarDene")} onPress={onRetry} testID="kamera-tekrar" />
    </View>
  );
}

function KamerayiCevir({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  return (
    <View style={styles.kameraCevir}>
      <IconButton label={t("ai.canli.kamerayiCevir")} onPress={onPress} style={styles.kameraDugmesi}>
        <SwitchCamera color={colors.text} size={styles.simge.width} />
      </IconButton>
    </View>
  );
}

/** "Son analiz 1,8 sn önce". */
function CanliYasi({ ms }: { ms: number | null }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  if (ms == null) return null;
  return <View style={styles.canliYas}><Text style={styles.rozetMetni} testID="canli-son-kare-yasi">{t("ai.canli.sonAnaliz", { sn: ondalikMetni(Math.max(0, ms) / 1000, 1) })}</Text></View>;
}

/** Kamera görüntüsünün sol üstünde: hangi kamera, canlı mı. `uyari` = gösterilen kare güncel değil ya da yalnız önizleme. */
function CanliRozeti({ metin, uyari }: { metin: string; uyari?: boolean }) {
  const styles = useDesignStyles(createStyles);
  return (
    <View style={styles.canliRozet}>
      <View style={[styles.canliNokta, uyari && styles.canliNoktaUyari]} />
      <Text style={styles.rozetMetni}>{metin}</Text>
    </View>
  );
}

/** SG.G5: son canlı karenin durumu — SÜREKLİ görünür satır (toast yağmuru yok); metin backend yanıtından (`utils/liveFrame`). */
function CanliDurumSatiri({ durum, jeton }: { durum: CanliDurum; jeton?: number | null }) {
  const styles = useDesignStyles(createStyles);
  const uyari = durum.tur === "red" || durum.tur === "hata";
  return (
    <View style={styles.dikey}>
      <Text style={uyari ? styles.canliDurumUyari : styles.metin} accessibilityLiveRegion="polite" testID="canli-durum">{durum.metin}</Text>
      {/* TD9 [ÖNERİLEN]: ücretlendirme etkinken canlı oturumun jetonu (dakika başına). */}
      {typeof jeton === "number" ? <Text style={styles.kucuk} testID="canli-jeton">{canliJetonMetni(jeton)}</Text> : null}
    </View>
  );
}
/** TD9: canlı kip açıkken ücretlendirme ETKİN mi (sayaç yalnız o zaman); okunamazsa sayaç gösterilmez. */
function useCanliJetonEtkin(canli: boolean): boolean {
  const [etkin, setEtkin] = useState(false);
  useEffect(() => {
    if (!canli) return;
    let iptal = false;
    jetonBakiyesiGetir()
      .then((b) => {
        if (!iptal) setEtkin(Boolean(b?.etkin));
      })
      .catch(/* istanbul ignore next -- SAVUNMA: jetonBakiyesiGetir reddetmez */ () => undefined);
    return () => {
      iptal = true;
    };
  }, [canli]);
  return etkin;
}

/** AI geçmişi kaydına (`ai_analyses.module`) giden modül adı — VERİ: dilden bağımsız TR kalır (EN ekranda da aynı kayıt). `title` ÇEVRİLMİŞ gösterim
 *  metnidir, kayda GİTMEZ; geçmişte gösterimde değer → anahtar eşlemesi 06c / 07b'de. Kapı: `aiHubScreen.I18N.P1` (EN iken giden kayıt TR ile BAYT BAYT aynı). */
const MODUL_KAYIT_ADI: Record<string, string> = {
  "/vision/landmark": "Yüz Ağrısı Skoru (FGS)",
  "/vision/segmentation": "Kedi Segmentasyonu",
  "/vision/thermal": "Termal Görüntü Analizi",
  "/vision/reticulocytes": "Retikülosit Sayımı",
};

type GorselGirdi = { uri: string; dosya: any; base64: string | null };
type AnalizYaniti = AnalizHatasi | { hata?: undefined; veri: any };

/** Çok parçalı analiz isteği: yanıtın `status`u `kabul`de değilse hata. Ağ hatasını çağıran yakalar. */
async function analizGonder(yol: string, formData: FormData, kabul: readonly string[] = ["success"]): Promise<AnalizYaniti> {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS); // ilk-kullanım model indirme için geniş timeout
  const response = await korunanFetch(serviceConfig.apiBaseUrl + "/ai" + yol, {
    method: "POST", body: formData, headers: { Accept: "application/json", ...authHeaders() }, signal: ctrl.signal,
  }).finally(() => clearTimeout(to));
  const data = await response.json();
  if (!response.ok || !kabul.includes(data.status)) return sunucuHatasi(receiveApiError(response, data), i18n.t("ai.hata.analizSirasinda"));
  return { veri: data };
}

/** Görüntü modüllerinin ortak isteği; `ekle` görüntü dışı alanları yazar. */
async function goruntuGonder(yol: string, dosyaAdi: string, g: GorselGirdi, ekle: (f: FormData) => void, kabul?: readonly string[]): Promise<AnalizYaniti> {
  try {
    const formData = new FormData();
    if (Platform.OS === "web") {
      let blob: Blob | null = g.dosya ?? (g.base64 ? base64Blob(g.base64) : null);
      if (!blob) {
        blob = await (await korunanFetch(g.uri)).blob(); // ekrana dönülünce seçilen dosya bellekte yok, adresi durur
        // KP-5 · 6: istek GİTMEZ; ileti genel "ağ / sunucu hatası" değil, dosyanın okunamadığını + eylemi söyler.
        if (blob.type && !blob.type.startsWith("image/")) return { hata: i18n.t("ai.hata.goruntuOkunamadi") };
      }
      formData.append("file", blob, dosyaAdi);
    } else if (g.base64) formData.append("image_base64", g.base64);
    else formData.append("file", { uri: g.uri, name: dosyaAdi, type: "image/jpeg" } as any);
    ekle(formData);
    return await analizGonder(yol, formData, kabul);
  } catch (error) {
    return { hata: aiHataMesaji(error) };
  }
}

/** Görüntü modülünün uçuşu: yanıt yalnız BAŞLADIĞI görüntü hâlâ ekrandaysa gösterilir (INC-B-37 (4) DOG-C); kaydı uçuşun kendisi yazar. */
function useGoruntuUcusu(anahtar: string, gorunuyorMu: (uri: string) => boolean, hataGoster: (h: AnalizHatasi) => void, goster: (r: AiResult) => void) {
  const ucus = useAnalysisFlight<AnalizYaniti & { uri: string }>(anahtar, (y) => {
    if (!gorunuyorMu(y.uri)) return;
    if (y.hata !== undefined) hataGoster(y);
    else goster(y.veri);
  });
  return { baslat: ucus.baslat, bas: ucus.bas, loading: ucus.bas !== null };
}

/** Hekimin görüntü modülü: değerlendir + Geçmiş'e yaz. Ekrandan bağımsızdır (`useAnalysisFlight`): modül kapansa / hasta değişse de biter ve
 *  BAŞLATILAN hastaya yazılır (D2.E09, Y87 — "atılmaz"). */
async function gorseliDegerlendir(endpoint: string, g: GorselGirdi & { isiHaritasi: boolean }, hasta: HastaAnligi): Promise<AnalizYaniti> {
  const y = await goruntuGonder(endpoint, "upload.jpg", g, (f) => {
    f.append("auto_adjust", "false");
    // Sunum-katmanı XAI: yalnız MANUEL analizde ve kullanıcı açıkça istediyse (canlı döngüde ASLA — kare başına sn'lerce Grad-CAM akışı kilitler).
    if (g.isiHaritasi) {
      f.append("explain", "true");
      f.append("xai_gosterim", "kontur"); // DA-19 #3: ekran kontur ölçeğini anlatabiliyor (UX-022); istenmezse eski renkli karışım gelir
    }
  });
  // UX-069: başarısız sonuç (yüz / kedi bulunamadı, termal doğrulanamadı) kayda gitmez. Modül adı tablodan (dört VisionModule ucunun
  // hepsi `MODUL_KAYIT_ADI`'nda — renderModuleBody).
  if (y.hata === undefined && !basarisizGorselSonuc(y.veri)) {
    logAiResult(hasta, MODUL_KAYIT_ADI[endpoint], summarizeVision(y.veri), { moduleId: endpoint.replace("/vision/", ""), inputType: "image", detail: y.veri });
  }
  return y;
}

function VisionModule({ endpoint, subtitle, galleryOnly, explainDestegi }: { endpoint: string, subtitle: string, galleryOnly?: boolean, explainDestegi?: boolean }) {
  const { t } = useTranslation();
  const { phone } = useDesign();
  const styles = useDesignStyles(createStyles);
  // [S1 adım 7 / aihub-10] Sahne yüksekliği CANLI: pencere küçülünce/cihaz yan yatınca daralır.
  const sahneH = useStageHeight();
  // Galeri ASIL okuma yuzeyi: daha yuksek tavan, AYNI responsive oran (bkz. useGaleriYuksekligi).
  const galeriH = useGaleriYuksekligi();
  // [S7 adım 5 / aihub-1] ÖNİZLEME KUTUSU ORAN KİLİDİ. Kutu sabit yükseklikteydi ve canlı
  // kamera ile üzerine bindirilen sunucu overlay'i farklı ölçeklerde oturuyordu: organ işaretleri
  // görüntüyle KAYIYORDU (tıbbi karar ekranı). Kutu artık karenin GERÇEK oranında açık px.
  const [onizlemeW, setOnizlemeW] = useState(0);
  const { width: pencereX, height: pencereY } = useResponsive();
  const { anlikToast: showToast, hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  const { realtime } = useEntitlement();
  const [imageUri, setImageUri] = useState<string | null>(visionCache[endpoint]?.imageUri ?? null);
  const [imageBase64, setImageBase64] = useState<string | null>(visionCache[endpoint]?.imageBase64 ?? null);
  const [imageFile, setImageFile] = useState<any>(null);
  /** Sunum-katmanı XAI (Faz 2, 2026-08-26): opt-in Grad-CAM ısı haritası — CPU'da sn'ler
   *  sürebildiği için OTOMATİK DEĞİL; yalnız manuel analizde ve destekleyen uçlarda. */
  const [isiHaritasi, setIsiHaritasi] = useState(false);
  const [result, setResult] = useState<AiResult | null>(visionCache[endpoint]?.result ?? null);
  const onizlemeKutu =
    onizlemeW > 0 ? kameraKutusu(onizlemeW, kareOrani(result, pencereY > pencereX), pencereY, 0.55) : null;

  const [isLive, setIsLive] = useState(false);
  // BUG FIX: Canlı kamera varsayılan olarak ARKA ('back') kamera (kediyi çekmek için);
  // selfie/ön kamera açılmasını engeller. Flip butonu ile ön↔arka geçiş yapılabilir.
  const [facing, setFacing] = useState<"back" | "front">("back");
  const [autoAdjust, setAutoAdjust] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<any>(null);
  // SG.G5 / G6: son canlı karenin durumu (sürekli görünür) + son analiz karesinin zamanı (yaş etiketi).
  const [canliDurum, setCanliDurum] = useState<CanliDurum | null>(null);
  // TD9 (Y148): canlı oturumun dakika-başı jetonu (sayaç yalnız ücretlendirme etkinken).
  const [canliJeton, setCanliJeton] = useState(0);
  const canliJetonEtkin = useCanliJetonEtkin(isLive && !autoAdjust);
  const [sonKareZamani, setSonKareZamani] = useState<number | null>(null);
  const [simdi, setSimdi] = useState(() => Date.now());
  // BUG #2 FIX: canlı kare alınırken ikinci kare başlamaz; süren MANUEL değerlendirme de canlı kareyi bekletir (döngü güncel değeri okur).
  const loadingRef = useRef(false);
  const manuelRef = useRef(false);
  const autoAdjustRef = useRef(autoAdjust);
  const { aiVisionData, aiVisionFresh } = useLiveData();

  useEffect(() => {
    autoAdjustRef.current = autoAdjust;
  }, [autoAdjust]);

  // Unmount'ta uçuştaki CANLI kare analizi iptal edilir; mountedRef await-sonrası setState'leri kapılar.
  // ⚠️ D2.E09 (Y87): süren MANUEL değerlendirme İPTAL EDİLMEZ (`useAnalysisFlight`): başladığı hastaya kaydedilir, dönen ekran sonucu bulur.
  const mountedRef = useRef(true);
  /** Canlı kamera döngüsündeki uçuştaki kare analizi (unmount'ta iptal edilir). */
  const liveAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    mountedRef.current = false;
    try { liveAbortRef.current?.abort(); } catch { /* ignore */ }
  }, []);

  // Foto/sonuç'u cache'e yaz → tab değişip geri dönünce korunur (tekrar yükleme gerekmez).
  useEffect(() => {
    visionCache[endpoint] = { imageUri, imageBase64, result };
  }, [endpoint, imageUri, imageBase64, result]);
  // ── P0 (hasta güvenliği): otonom mod yaşam döngüsü ────────────────────────────────────────────
  // ESKİDEN: bu effect mount'ta (isLive=false, autoAdjust=false) ELSE dalına düşüp KOŞULSUZ
  // POST /ai/pro/stop atıyordu. Backend'deki stop_ai_pro (api/ai_router.py) AI Pro çalışıyor mu
  // diye BAKMADAN `_stop_session_coils(range(1,9))` çağırır → 8 bobine donanım STOP. VisionModule
  // FGS/Segmentasyon/Termal/Retikülosit modüllerinin HEPSİNDE mount olduğundan, süren bir
  // Manuel/Otomatik tedavi sırasında "Akıllı Teşhis"te herhangi bir modülü açmak tedaviyi KESİYORDU.
  // Üstelik backend `_active_session`'ı yalnız mode "AI" ile başlıyorsa kapattığı için sunucu seansı
  // "aktif" kalıyor, useSessionControl reconcile'ı bunu okuyup UI'da geri saymaya devam ediyordu
  // (bobinler ölüyken "tedavi sürüyor" görüntüsü) — mümkün olan en kötü kombinasyon.
  // ⚠️ OTONOM BİOFEEDBACK BU EKRANDAN BAŞLATILAMAZ (denetim 2026-08-17, bulgu 21).
  //
  // 2026-08-06'da eklenen SERT ONAY KAPISI `/ai/pro/start`'ı onaylanmış bir `proposal_id` ile
  // ZORUNLU kıldı (`api/ai_router.py` → `ai_approval.consume` → 428). Bu ekran gövdeyi `{}`
  // ile gönderiyordu, yani istek HER ZAMAN 428 dönüyordu: otonom seans HİÇ başlamıyor, ama
  // ekrandaki toggle AÇIK kalıyor ve ekranın kendi toast'ı YANLIŞ sebebi söylüyordu
  // ("kamera/model erişilemedi" — gerçek sebep: hekim onayı yok). Üstüne, aynı bloktaki
  // watchdog `setInterval`'ı HİÇ kurulmuyordu (`startedByUsRef` yalnız `.then()` içinde
  // atanıyor, ref ataması re-render tetiklemez ve dep dizisi değişmez) → ölü koruma.
  //
  // ⚠️ SÜRÜM KAYMASI RİSKİ, DÜZELTMENİN ASIL GEREKÇESİ: onay kapısından ÖNCEKİ bir backend
  // EXE'sine bağlanan yeni bir mobil sürümde bu start BAŞARILI olur ve ONAYSIZ otonom tedavi
  // başlatır — yani kapı istemci tarafından atlatılır. Bu yüzden çağrı KALDIRILDI, "düzeltilmedi".
  //
  // ⚠️ Onay akışı (propose → approve → start) YALNIZ Kontrol → AI Pro panelinde var; kullanıcı
  // oraya YÖNLENDİRİLİR. Toggle açık BIRAKILMAZ ve mesaj DOĞRU sebebi söyler.
  // ⚠️ `autoAdjustRef` KALDI: manuel-analiz yolu onu YÖNLENDİRME için okuyor (anahtarı kapatıp toast; sürüş yolu YOK, D1.88).
  useEffect(() => {
    if (!(isLive && autoAdjust)) return;
    // ⚠️ Effect gövdesinde setState KASITLI: toggle'ın AÇIK kalmaması gereken tek yer burası.
    // `isLive`, kullanıcının basışından BAĞIMSIZ olarak da true olabiliyor (kamera hazır olunca),
    // dolayısıyla kapatma yalnız onPress'te yapılamaz. Tek ek render, yanlış "aktif" izleniminin
    // ekranda kalmasından yeğdir.
    setAutoAdjust(false);
    showToast(otonomYonlendirmeMetni(), "info");
    // `showToast` deps'te GÜVENLE durabilir: ToastProvider onu `useCallback(..., [])` ile stabil
    // veriyor (eski "KARARSIZ referans" notu bayattı).
  }, [isLive, autoAdjust, showToast]);

  // Canlı kamera (otonom-OLMAYAN mod): telefon kamerasından kare yakala → analiz et.
  // SG.G5 / G6 / G4-2 (sahip gözlemleri 2026-10-13): eskiden sabit `setInterval(capture, 2500)` + HER hata sessiz yutuluyordu
  // (`catch {}`) ve yalnız başarılı yanıt gösteriliyordu → modalite kapısının 422'si alan segmentasyon karesi "hiç analiz yapmıyor"
  // gibi görünüyor, termalde normal kamera reddedilince ESKİ teşhis ekranda kalıyordu. Artık (`utils/liveFrame`): uyarlamalı döngü
  // (önceki kare bitince, başlangıçlar arası en az ~1 sn; kuyruk birikmez) · son karenin durumu backend yanıtından türetilip SÜREKLİ
  // görünür (toast yok) · ret (4xx) gelince bu kare için geçerli sonuç YOK → teşhis ekrandan kalkar.
  useEffect(() => {
    if (!isLive || autoAdjust) return;
    let bitti = false;
    let zamanlayici: ReturnType<typeof setTimeout> | undefined;
    const oturum = canliOturumBaslat(); // TD9: dakika başı jeton — oturum kimliği her kare isteğinde
    setCanliJeton(0);
    const tur = async () => {
      /* istanbul ignore if -- ULASILAMAZ: temizlik bekleyen turun zamanlayıcısını iptal eder */
      if (bitti) return;
      const bas = Date.now();
      if (!loadingRef.current && !manuelRef.current && cameraRef.current) {
        loadingRef.current = true;
        try {
          // shutterSound: false — canlı analiz döngüsü sık kare alır; her karede deklanşör sesi klinikte rahatsız edici
          // (saha bildirimi 2026-08-27).
          const photo = await cameraRef.current.takePictureAsync({
            quality: 0.5, skipProcessing: true, shutterSound: false,
          });
          const shrunk = photo?.uri ? await shrinkForUpload(photo.uri) : { uri: "", base64: null };
          if (shrunk.base64 && !bitti) {
            const fd = new FormData();
            fd.append("image_base64", shrunk.base64);
            fd.append("auto_adjust", "false");
            // Uçuştaki istek unmount'ta / kip değişiminde İPTAL edilir (cleanup abort eder; setState öncesi mountedRef / bitti).
            const ctrl = new AbortController();
            // CANLI-DONGU: kisa sinir ZORUNLU (uzun timeout kamera akisini kilitler)
            const t = setTimeout(() => ctrl.abort(), 15000);
            liveAbortRef.current = ctrl;
            try {
              const r = await korunanFetch(serviceConfig.apiBaseUrl + "/ai" + endpoint, {
                method: "POST", body: fd,
                headers: { Accept: "application/json", ...authHeaders(), [CANLI_OTURUM_BASLIGI]: oturum.kimlik },
                signal: ctrl.signal,
              });
              const data = await r.json().catch(() => ({}));
              if (!mountedRef.current || bitti) return;
              const erisimReddi = canliErisimReddi(r, data);
              if (erisimReddi) {
                bitti = true;
                setIsLive(false);
                emitToast(erisimReddi, "error");
                return;
              }
              const kareDurumu = canliKareDurumu(endpoint, r.ok, r.status, data, reasonCode(r));
              setCanliDurum(kareDurumu);
              oturum.kareBildir(kareDurumu, bas);
              setCanliJeton(oturum.jetonSayisi());
              if (r.ok && data?.status === "success") {
                setResult(data);
                setSonKareZamani(Date.now());
              } else {
                setResult(null);
                setSonKareZamani(null);
              }
            } finally {
              clearTimeout(t);
            }
          }
        } catch (e) {
          if (mountedRef.current && !bitti) setCanliDurum({ tur: "hata", metin: t("ai.canli.sonKareHata", { hata: aiHataMesaji(e) }) });
        } finally {
          loadingRef.current = false;
        }
      }
      if (bitti) return;
      zamanlayici = setTimeout(tur, canliSonrakiBekleme(Date.now() - bas));
    };
    zamanlayici = setTimeout(tur, canliSonrakiBekleme(0));
    return () => {
      bitti = true;
      clearTimeout(zamanlayici);
      // Uçuştaki kare analizini de iptal et (boşa çıkarım + unmount sonrası setState).
      try { liveAbortRef.current?.abort(); } catch { /* ignore */ }
      liveAbortRef.current = null;
    };
  }, [isLive, autoAdjust, endpoint, t]);

  // SG.G6: canlı kipte gösterilen son analiz karesinin yaşı ("1,8 sn önce") — kare eskidikçe operatör görür.
  useEffect(() => {
    if (!isLive) return;
    const t = setInterval(() => setSimdi(Date.now()), 500);
    return () => clearInterval(t);
  }, [isLive]);

  const izin = useIzinRed();  // UX-102 / TEL-2: kamera reddi kalıcı kutu
  const toggleLive = async () => {
    if (!isLive) {
      // Kamerayı açarken izin yoksa iste.
      if (!permission?.granted) {
        const res = await requestPermission();
        if (!res?.granted) {
          izin.reddet("kamera");
          return;
        }
        izin.kapat();
      }
    }
    const next = !isLive;
    setIsLive(next);
    setCanliDurum(null);
    setSonKareZamani(null);
    // SG.G6: sıfırlama HER İKİ yönde (Kedi Organ B1 deseni) — canlı kip son analiz karesini OPAK gösterdiği için galeri
    // fotoğrafının sonucu canlıya geçişte "son kare" gibi görünmemeli.
    gorsel.birak();
    goruntuyuKaldir();
  };

  const goruntuyuKaldir = () => {
    if (imageUri && imageUri.startsWith("blob:")) { try { URL.revokeObjectURL(imageUri); } catch { /* ignore */ } }
    setImageUri(null); setImageBase64(null); setImageFile(null); setResult(null);
  };
  const gorsel = useImagePick({
    modul: endpoint, duzenle: true, gorunen: imageUri, izin, baslarken: goruntuyuKaldir,
    secildi: (g) => { setImageFile(g.file); setImageBase64(g.base64); setImageUri(g.uri); },
  });

  // BG38 (hekim eşi): değerlendirme ekrandan bağımsız sürer; dönen ekran gerçek süreyi, bitmişse sonucu bulur.
  const ucus = useGoruntuUcusu(endpoint, gorsel.gorunuyorMu, hataGoster, setResult);
  const { loading } = ucus;
  useEffect(() => { manuelRef.current = loading; }, [loading]);

  const analyzeImage = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    /* istanbul ignore if -- ULASILAMAZ: analiz düğmesi girdi yokken pasif (disabled aynı koşul) — işleyici girdisiz çağrılamaz */
    if (!imageUri) return;
    // HASTA GÜVENLİĞİ (TARİHÇE — i3-F-9): D1.88'den ÖNCE `auto_adjust=true` backend'de _drive_landmark_auto()'yu
    // tetikliyordu → start_ai_session(..., 30dk, bobin 1-8) + ESP 6/7/8'e duration=1800 publish; yani TEK KARE
    // analizinden 30 DAKİKALIK 8 BOBİNLİ otonom seans başlıyordu. Bu, "Otonom Biofeedback" rozeti açıkken galeriden
    // seçilen bir fotoğrafta da (canlı kamera hiç açılmadan) SESSİZCE oluyordu: onay yok, hasta kontrolü yok, süre
    // girişi yok, geri sayım yok. O sürüş yolu backend'den KALDIRILDI (ai_router `analyze_landmark`: `auto_adjust` → 428).
    // ⚠️ D1.88 (B-6.30 · A-19, sahip kararı): Otonom Biofeedback AI Pro MÜHRÜNE bağlı — bu ekran cihazı SÜRMEZ.
    // Bir ara "AÇIK ONAY" (platformConfirm) eklenmişti; ama onay penceresi hekim onayı → mühür akışı DEĞİLDİR ve
    // aynı durumda AI Pro 428 veriyordu (onay asimetrisi). Otonom açıksa kullanıcı onay akışına yönlendirilir;
    // istek HER ZAMAN salt analizdir (backend `auto_adjust=true`yu 428 ile reddeder).
    if (autoAdjustRef.current) {
      setAutoAdjust(false);
      showToast(otonomYonlendirmeMetni(), "info");
    }
    const girdi = { uri: imageUri, dosya: imageFile, base64: imageBase64, isiHaritasi: !!explainDestegi && isiHaritasi };
    ucus.baslat(async () => ({ uri: girdi.uri, ...(await gorseliDegerlendir(endpoint, girdi, hasta)) }));
  };

  const locked = useAnalysisLock();
  const canliSunucu = isLive && autoAdjust;
  const yuz = endpoint === "/vision/landmark";
  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: !!imageUri, sonucVar: !!result, onPress: analyzeImage });
  const { simge, bosBaslik, ipuclari } = gorselTanimi(endpoint, t);
  const numarali = result?.counts ? numaraliGruplar(result, HUCRE_SIRASI) : null;
  return (
    <ModuleWorkspace
      description={subtitle}
      resultFirst={!!result && !isLive}
      actions={[
        ...girdiSirasi(
          phone,
          { label: galeriEtiketi(), icon: <ImageIcon />, variant: imageUri || isLive ? "secondary" : "primary", onPress: gorsel.galeriden, disabled: isLive },
          // Foto çek + canlı kamera: mikroskop gibi dosya-tabanlı modüllerde (galleryOnly) gizli
          !galleryOnly && cihazKamerasiVar() && { label: t("ai.gorsel.fotografCek"), icon: <Camera />, variant: "secondary", onPress: gorsel.kameradan, disabled: isLive },
          !galleryOnly && (isLive
            ? { label: t("ai.gorsel.canliyiDurdur"), icon: <StopSquare />, onPress: toggleLive }
            : { label: t("ai.gorsel.canliKamera"), icon: <Video />, variant: "secondary", locked, onPress: toggleLive }),
        ),
        degerlendir,
      ]}
      /* UX-029: iki düğme bu sürümde işlevsiz → gizli (bayrak config/fgsAutonomous.ts; kod park edildi). */
      controls={yuz && FGS_OTONOM_DUGMELERI_GORUNUR ? (
        <>
          {/* a11y: DONANIM SÜREN bir anahtarda rol/durum yoktu. */}
          <CheckRow label={t("ai.otonom.baslik")} accessibilityLabel={t("ai.otonom.etiket")} hint={t("ai.otonom.ipucu")} checked={autoAdjust} onChange={setAutoAdjust} />
          <Button
            variant="ghost" size="sm" onPress={() => { if (!realtime) showToast(t("ai.gorsel.gercekZamanliIpucu"), "info"); }}
            label={realtime ? t("ai.gorsel.gercekZamanliRozet") : t("ai.gorsel.kuyrukluRozet")}
            accessibilityLabel={realtime ? t("ai.gorsel.gercekZamanliEtiket") : t("ai.gorsel.kuyrukluEtiket")}
          />
        </>
      ) : null}
      footer={explainDestegi ? <CheckRow label={t("ai.xai.isiHaritasiUret")} accessibilityLabel={t("ai.xai.isiHaritasiUretEtiketi")} checked={isiHaritasi} onChange={setIsiHaritasi} /> : null}
      below={result && !autoAdjust ? <GorselIsiHaritasi result={result} /> : null}
      side={(
        <ModulYani
          durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} onTekrar={analyzeImage} tekrarOlmaz={!imageUri} girdi={`${imageUri ?? ""}|${isLive}`}
          hazirMetni={imageUri ? (yuz ? t("ai.siradaki.fotograf") : t("ai.siradaki.goruntu")) : null}
          ipuclari={<TipsPanel title={yuz ? t("ai.fgs.ipucuBaslik") : t("ai.gorsel.ipucuBaslik")} items={ipuclari} />}
        >
          {canliSunucu ? <OtonomCanliSonuc veri={aiVisionData} taze={aiVisionFresh} /> : result ? <GorselSonucu result={result} gruplar={numarali?.gruplar} /> : null}
        </ModulYani>
      )}
    >
      <PermitBox red={izin.red} onKapat={izin.kapat} />
      {/* ⚠️ CANLI KAMERA ve SONUÇ GALERİSİ AYRI DALLAR (ADIM 4). Eskiden ikisi de sabit
          yükseklikli tek bir kapta çiziliyordu ve sonuç dalı şu ternary'ydi:
            `uri: result?.image_base64 ? 'data:…' : imageUri`
          → sonuç gelir gelmez kullanıcının GİRDİSİ ekrandan siliniyordu. Artık girdi bir
          galeri sayfası: her zaman bir çip uzaklıkta.
          ⚠️ Canlı daldaki `kameraKutusu(onizlemeW…)` oran kilidi DOKUNULMADAN kalır — kamera
          karesi ile üzerine bindirilen organ işaretlerinin hizası ona bağlı. */}
      {!isLive ? (
        <ImageStage
          sayfalar={sahneSayfalari(result, imageUri)}
          tavanY={galeriH}
          sifirlaAnahtari={imageUri}
          testID="vision-sahne"
          ustKatman={numarali?.katman}
          bos={<EmptyStage icon={simge} title={bosBaslik} hint={galleryOnly ? t("ai.gorsel.bos.dosyaIpucu") : t("ai.gorsel.bos.kameraIpucu")} />}
        />
      ) : (
        <CanliKutu kutu={onizlemeKutu} yukseklik={sahneH} onGenislik={setOnizlemeW}>
          {autoAdjust ? (
            // Otonom Biofeedback: SUNUCU (klinik) kamerası sürüyor — telefon kamerası DEĞİL.
            // Sunucu karesi gelene kadar telefon CameraView'ı GÖSTERME (kafa-karışıklığı önlenir).
            <View style={styles.kameraAlani}>
              {aiVisionData?.imageBase64 ? (
                <>
                  <Image source={{ uri: `data:image/jpeg;base64,${aiVisionData.imageBase64}` }} style={styles.kameraGoruntusu} resizeMode="contain" />
                  {/* Rozet ARTIK tazeliğe bağlı: aiVisionData son kareyi kalıcı tuttuğundan, backend
                      döngüsü bittiğinde (süre dolumu / E-stop / kamera hatası) "AKTİF" yazısı donmuş
                      kareyle sonsuza dek açık kalıyordu. */}
                  {/* B3 (2026-09-03): AI Pro HAZIRLIK önizleme kareleri de `ai_vision` ile gelir
                      (`preview:true`, bobin SÜRÜLMÜYOR) → "AKTİF" DEME, önizleme olduğunu söyle. */}
                  <CanliRozeti
                    uyari={!aiVisionFresh || !!aiVisionData.preview}
                    metin={!aiVisionFresh ? t("ai.otonom.yayinDurdu") : aiVisionData.preview ? t("ai.otonom.onizlemeRozet") : t("ai.otonom.aktifRozet")}
                  />
                </>
              ) : (
                <View style={styles.kameraBekliyor}>
                  <Activity color={colors.textTertiary} size={styles.simge.width * 2} />
                  <Text style={styles.metin}>{t("ai.otonom.sunucuKamerasiBekleniyor")}</Text>
                </View>
              )}
            </View>
          ) : (
            <CanliKameraKutusu
              cameraRef={cameraRef}
              facing={facing}
              onFlip={() => setFacing((f) => (f === "back" ? "front" : "back"))}
              onFailed={() => setCanliDurum(null)}
              sonKareB64={result?.image_base64 || null}
              sonKareYasMs={sonKareZamani != null ? simdi - sonKareZamani : null}
              rozet={t("ai.canli.kameraAktif")}
            />
          )}
        </CanliKutu>
      )}
      {canliSunucu ? <Text style={styles.kucuk}>{t("ai.otonom.sunucuKamerasiNotu")}</Text> : null}
      {isLive && !autoAdjust && canliDurum ? (
        <CanliDurumSatiri durum={canliDurum} jeton={canliJetonEtkin ? canliJeton : null} />
      ) : null}
      {isLive && !autoAdjust ? <Text style={styles.kucuk} testID="canli-kayit-notu">{t("ai.canli.kayitNotu")}</Text> : null}
      {!galleryOnly && !isLive && !permission?.granted ? <IzinNedeni tur="kamera" /> : null}
      {/* L1-7.3 · L1-7.16 · i3-F-9: "DONANIM SONUCU" bloğu ("⚡ Cihaz otonom olarak sürülüyor" / "⚠️ Cihaz SÜRÜLMEDİ" + skipped_*
          nedenleri) KALDIRILDI — ÖLÜ idi. D1.88'den (A-19) beri bu ekranın İKİ analiz yolu da `auto_adjust` alanını SABİT "false"
          gönderir; backend landmark ucu sürüş istemez, `hw_status`u her yanıtta "idle" yazar (eski backend de non-idle değeri YALNIZ
          `auto_adjust=true`da üretirdi). Otonom sürüş YALNIZ Kontrol → AI Pro onay akışıyla başlar. Kapı: frontend/ui/tests/test_ai_hardware_badge_noise.py */}
    </ModuleWorkspace>
  );
}

/** Canlı görüntünün oranı kilitli kutusu. Genişlik DIŞ kaptan ve her ölçümde alınır → pencere büyüyüp küçülünce kutu izler; kutu kendi
 *  ölçüsünü ölçmediğinden ölç-daralt döngüsü olmaz. */
function CanliKutu({ kutu, yukseklik, onGenislik, children }: { kutu: { width: number; height: number } | null; yukseklik: number; onGenislik: (w: number) => void; children: ReactNode }) {
  const styles = useDesignStyles(createStyles);
  return (
    <View onLayout={(e) => onGenislik(Math.round(e.nativeEvent.layout.width))} testID="canli-kutu">
      <View style={[styles.kameraCercevesi, kutu ? { width: kutu.width, height: kutu.height } : { height: yukseklik }]}>{children}</View>
    </View>
  );
}

/** Görüntü modülünün simgesi, boş alan başlığı ve çekim ipuçları (tasarım s. 43, 50, 52, 58). */
function gorselTanimi(endpoint: string, t: TFunction): { simge: LucideIcon; bosBaslik: string; ipuclari: string[] } {
  if (endpoint === "/vision/landmark") {
    return { simge: ScanFace, bosBaslik: t("ai.gorsel.bos.fotograf"), ipuclari: [t("ai.fgs.ipucuYuz"), t("ai.fgs.ipucuYuzOgeleri"), t("ai.fgs.ipucuAydinlatma"), t("ai.fgs.ipucuTekKedi")] };
  }
  if (endpoint === "/vision/thermal") {
    return { simge: Thermometer, bosBaslik: t("ai.gorsel.bos.termal"), ipuclari: [t("ai.termal.ipucuNet"), t("ai.termal.ipucuDik"), t("ai.termal.ipucuIsitici")] };
  }
  if (endpoint === "/vision/reticulocytes") {
    return { simge: Microscope, bosBaslik: t("ai.gorsel.bos.mikroskop"), ipuclari: [t("ai.gorsel.ipucuNet"), t("ai.retikulosit.ipucuAyrik"), t("ai.retikulosit.ipucuGenis", { asgari: RETIKULOSIT_ASGARI_HUCRE })] };
  }
  return { simge: Scan, bosBaslik: t("ai.gorsel.bos.fotograf"), ipuclari: [t("ai.segmentasyon.ipucuNet"), t("ai.segmentasyon.ipucuTum")] };
}

/** Sunum-katmanı XAI (Faz 2): CAM ısı haritası — istenip üretildiyse. AI1.X1: termalde başlık AÇIKLANAN kararı söyler. */
function GorselIsiHaritasi({ result }: { result: AiResult }) {
  const { t } = useTranslation();
  return (
    <IsiHaritasi result={result} etiket={isiHaritasiBasligi(result)}
      olcek={result.xai_gosterim === "kontur" ? t("ai.xai.konturOlcegi") : undefined}
      not={result.counts && Object.values(result.counts).every((v) => !Number(v)) ? tespitYokHaritaNotu() : undefined} />
  );
}

/** Hücre türleri listede ve numarada bu sırayla. */
const HUCRE_SIRASI = ["erythrocyte", "punctate reticulocyte", "aggregate reticulocyte"] as const;

/** Yüz ağrısı · termal · segmentasyon · retikülosit sonucu (tasarım s. 47, 51, 53, 59). */
function GorselSonucu({ result, gruplar }: { result: AiResult; gruplar?: FindingGroup[] }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  // ── FGS / yüz ağrısı ──
  if (result.fgs_total !== undefined) {
    const bant = fgsBandi(result);
    if (bant === "tespitYok") {
      return <SonucPaneli sonuc={result} headline={t("ai.fgs.yuzYok.baslik")}><Text style={styles.metin}>{t("ai.fgs.yuzYok.metin")}</Text></SonucPaneli>;
    }
    // B6 / UX-068: hekim yorum bandı ev sahibi kartıyla ve Geçmiş / PDF'le AYNI tablo (sunucunun `compute_fgs` bandı, `fgsBandi`)
    return (
      <SonucPaneli
        sonuc={result} headline={clinicianPainText(bant, faceVerified(result))}
        score={{ value: result.fgs_total!, max: 10, label: t("ai.fgs.skoru") }}
        // D1.E09 (İG-5.31): model nokta görünürlüğünü bildirmiyor → örtülü yüzde skor yanıltıcı olabilir.
        note={faceVerified(result) ? undefined : noktaGorunurluguUyarisi()}
        // UX-029: ham ölçüler ve eylem birimleri kapalı başlar; puan ve yorum hep üstte.
        details={result.raw_fgs?.action_units || result.raw_fgs?.measurements ? { label: t("ai.fgs.ayrintiAc"), testID: "ai-fgs-ayrinti", content: <FgsAyrintisi result={result} /> } : undefined}
      >
        {/* "kedi rahat görünüyor" yalnız yüz doğrulandıysa */}
        {painFreeUnverified(result) ? null : <Text style={styles.metin}>{FGS_YORUMU[bant](t)}</Text>}
        <DegerlendirilenYuz base64={result.face_image_base64} />
      </SonucPaneli>
    );
  }
  // ── Termal ──
  if (result.prediction) {
    const hasta = result.prediction.label === "Sick";
    const guven = result.prediction.confidence;
    const cubuk = (key: string, label: string, value: number, strong: boolean) => ({ key, label, value, strong, text: t("ai.ortak.yuzde", { deger: ondalikMetni(value * 100, 0) }) });
    return (
      <>
        {/* SG.G4: termal girdi doğrulanamadıysa (akromatik / kararsız / denetim kapalı) sonuçtan ÖNCE ve görünür söylenir. */}
        {result.girdi_dogrulama?.dogrulandi === false && result.girdi_dogrulama.uyari ? <Notice tone="warn" text={result.girdi_dogrulama.uyari} testID="termal-girdi-uyarisi" /> : null}
        {/* S-SGI.4: ters palette model teşhisi tersine çevirir (ölçüldü) — "doğrulandı" sonucunda da yön notu sonuçtan ÖNCE. */}
        {result.girdi_dogrulama?.yon_notu ? <Notice text={result.girdi_dogrulama.yon_notu} testID="termal-yon-notu" /> : null}
        <SonucPaneli
          sonuc={result} headline={hasta ? t("ai.termal.anormallik") : t("ai.termal.anormallikYok")}
          // SG.G4-3: model güveni DOĞRULUK DEĞİLDİR (softmax alakasız girdide de %95 verir).
          note={guven === undefined ? undefined : t("ai.termal.guvenNotu")}
        >
          <Text style={styles.metin}>
            {hasta ? t("ai.termal.anormallikMetin") : t("ai.termal.anormallikYokMetin")}
            {/* UX-028: düzey yüzdeden ÖNCE; güven yoksa düzey uydurulmaz. */}
            {guven === undefined ? null : <Text style={styles.ikincil}>{` ${t("ai.termal.modelGuveni", { duzey: guvenDuzeyi(guven) })}`}</Text>}
          </Text>
          {guven === undefined ? null : (
            <ProbabilityBars
              testID="termal-olasiliklar"
              items={[
                cubuk("Sick", t("ai.termal.hastaRiskli"), hasta ? guven : 1 - guven, hasta),
                cubuk("Healthy", t("kontrol.efield.saglikli"), hasta ? 1 - guven : guven, !hasta),
              ]}
            />
          )}
        </SonucPaneli>
      </>
    );
  }
  // ── Segmentasyon ──
  if (result.cat_count !== undefined) {
    return (
      <SonucPaneli sonuc={result} headline={result.cat_count > 0 ? t("ai.segmentasyon.kediTespit", { count: result.cat_count }) : t("ai.organ.kediYok")}>
        <Text style={styles.metin}>{result.cat_count > 0 ? t("ai.segmentasyon.basarili") : t("ai.segmentasyon.kediYok")}</Text>
      </SonucPaneli>
    );
  }
  // Tanınan alan yok (sayım gelmedi): sonuç uydurulmaz ("hücre bulunamadı" denmez).
  if (!result.counts) return <SonucPaneli sonuc={result} headline={t("ai.gorsel.tamamlandi")} />;
  // ── Retikülosit ──
  const sayi = (k: string) => Number(result.counts?.[k] || 0);
  const ret = sayi("punctate reticulocyte") + sayi("aggregate reticulocyte");
  const toplam = cellCount(result.counts);
  const az = toplam < RETIKULOSIT_ASGARI_HUCRE; // UX-017 (B6, G5b-4a): az hücrede oran ve yorum VERİLMEZ — 4 hücreden "~%50 rejeneratif yanıt" diyordu
  const oran = (ret / toplam) * 100;
  const hucreAdi: Record<string, string> = { erythrocyte: t("ai.retikulosit.eritrosit"), "punctate reticulocyte": t("ai.retikulosit.noktali"), "aggregate reticulocyte": t("ai.retikulosit.agrege") };
  return (
    <SonucPaneli
      sonuc={result}
      headline={toplam === 0 ? t("ai.retikulosit.hucreYok") : az ? t("ai.retikulosit.azHucre", { count: toplam }) : t("ai.retikulosit.oran", { oran: ondalikMetni(oran, 1) })}
      note={az ? undefined : t("ai.retikulosit.nokta")}
    >
      <Text style={styles.metin}>
        {toplam === 0 ? t("ai.retikulosit.hucreYokMetin") : az ? t("ai.retikulosit.azHucreMetin") : oran >= 4 ? t("ai.retikulosit.yuksek") : t("ai.retikulosit.dusuk")}
      </Text>
      {/* BG22: görüntüdeki çerçevenin rengi satırda da durur. */}
      <FindingList rows={HUCRE_SIRASI.map((k) => ({ key: k, labels: gruplar?.find((g) => g.classKey === k)?.labels ?? [], name: hucreAdi[k], value: String(sayi(k)), color: result.class_colors?.[k] }))} />
    </SonucPaneli>
  );
}

/** Sunucunun sayısı arayüz dilinin ondalık ayracıyla, basamağı değişmeden ("29,3" / "29.3"). */
const yerelSayi = (v: number): string => (i18n.language === "en" ? String(v) : String(v).replace(".", ","));

const FGS_YORUMU: Record<Exclude<FgsBant, "tespitYok">, (t: TFunction) => string> = {
  agriYok: (t) => t("ai.fgs.agriYok.metin"),
  hafif: (t) => t("ai.fgs.hafif.metin"),
  orta: (t) => t("ai.fgs.orta.metin"),
  siddetli: (t) => t("ai.fgs.siddetli.metin"),
};

/** "Ayrıntı — eylem birimleri ve ölçüler": 5 eylem biriminin puanı + 8 ölçü ile sağlıklı kedilerin bandı. */
function FgsAyrintisi({ result }: { result: AiResult }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const birimler = result.raw_fgs?.action_units;
  const puan = (k: string) => {
    const p = birimler?.[k]?.score ?? "-";
    return typeof p === "number" ? yerelSayi(p) : p;
  };
  // ⚠️ Bant anahtarları (thresholds_calibrated.json) ile measurements adları AYNI
  // DEĞİL (ölçüldü: ear_angle↔ear_angle_avg vb.) — eşleme olmadan 8 satırın 4'ü
  // sessizce hiç basılmıyordu (düşman-doğrulama 2026-08-27).
  const olculer: [bantAnahtari: string, olcuAnahtari: string, ad: string][] = [
    ["ear_angle", "ear_angle_avg", t("ai.fgs.olcum.kulakAcisi")], ["ear_elev", "ear_elevation", t("ai.fgs.olcum.kulakYuksekligi")],
    ["ear_spread", "ear_spread", t("ai.fgs.olcum.kulakAciklik")], ["eye_ratio_avg", "eye_aperture_ratio", t("ai.fgs.olcum.gozOrani")],
    ["mouth_aspect", "mouth_aspect", t("ai.fgs.olcum.agizOrani")], ["muzzle_compact", "muzzle_compactness", t("ai.fgs.olcum.burunSikiligi")],
    ["whisker_tension", "whisker_tension", t("ai.fgs.olcum.biyikGerginligi")], ["head_center_y", "head_center_y", t("ai.fgs.olcum.basKonumu")],
  ];
  const bant = result.fgs_bantlari ?? {};
  const olcu = result.raw_fgs?.measurements ?? {};
  const satirlar = olculer.flatMap(([b, o, ad]) => {
    const [alt, ust, deger] = [Number(bant[b]?.p5), Number(bant[b]?.p95), Number(olcu[o])];
    if (![alt, ust, deger].every(Number.isFinite)) return [];
    const aralik = { alt: ondalikMetni(alt, 2), ust: ondalikMetni(ust, 2) };
    return [{ key: b, labels: [], name: ad, value: ondalikMetni(deger, 3), note: deger < alt || deger > ust ? t("ai.fgs.bantAraligiDisinda", aralik) : t("ai.fgs.bantAraligi", aralik) }];
  });
  return (
    <View style={styles.dikey}>
      {birimler ? (
        <FindingList
          rows={[
            { key: "kulak", labels: [], name: t("ai.fgs.au.kulak"), value: puan("AU1_Ear_Position") },
            { key: "goz", labels: [], name: t("ai.fgs.au.goz"), value: puan("AU2_Orbital_Tightening") },
            { key: "burun", labels: [], name: t("ai.fgs.au.burun"), value: puan("AU3_Muzzle_Tension") },
            { key: "biyik", labels: [], name: t("ai.fgs.au.biyik"), value: puan("AU4_Whisker_Position") },
            { key: "bas", labels: [], name: t("ai.fgs.au.bas"), value: puan("AU5_Head_Position") },
          ]}
        />
      ) : null}
      {satirlar.length ? (
        <>
          <Text style={styles.kalin}>{t("ai.fgs.olcumBandi")}</Text>
          <FindingList rows={satirlar} />
          <Text style={styles.kucuk}>{t("ai.fgs.bantNotu")}</Text>
        </>
      ) : null}
      <Text style={styles.kucuk}>{t("ai.fgs.olcekAciklamasi")}</Text>
    </View>
  );
}

/** Otonom kipte sunucunun canlı yayını (yalnız gerçekten yayımlanan alanlar). */
function OtonomCanliSonuc({ veri, taze }: { veri: ReturnType<typeof useLiveData>["aiVisionData"]; taze: boolean }) {
  const { t } = useTranslation();
  if (!veri) return null;
  const satirlar: FindingRow[] = [
    { key: "organ", labels: [], name: t("ai.otonom.hedefOrgan"), value: veri.organName || "—", note: veri.detected === false ? t("ai.otonom.konumlandirilamadi") : undefined },
  ];
  if (typeof veri.reliability === "number") satirlar.push({ key: "guven", labels: [], name: t("ai.otonom.lokalizasyonGuveni"), value: t("ai.ortak.yuzde", { deger: ondalikMetni(veri.reliability * 100, 0) }) });
  if (typeof veri.eField === "number") satirlar.push({ key: "eAlan", labels: [], name: t("ai.otonom.eAlan"), value: ondalikMetni(veri.eField, 2) });
  if (typeof veri.remainingSec === "number") satirlar.push({ key: "kalan", labels: [], name: t("ai.otonom.kalanSure"), value: t("ai.otonom.kalanDakika", { dk: Math.max(0, Math.round(veri.remainingSec / 60)) }) });
  return (
    <Panel title={t("ai.otonom.canliSonuc")}>
      <FindingList rows={satirlar} />
      {/* Yayın durduysa "güncelleniyor" DEME (donmuş kareyi canlı gösterme); B3: hazırlık önizlemesinde de SÜRÜŞ YOK. */}
      {!taze ? <Notice tone="warn" text={`${t("ai.otonom.yayinDurduUyari")} ${t("ai.otonom.yayinDurduNot")}`} />
        : veri.preview ? <Notice tone="warn" text={t("ai.otonom.onizleme")} />
          : <Notice tone="good" text={t("ai.otonom.guncelleniyor")} />}
    </Panel>
  );
}
/** T3 · Y190: base64 JPEG → Blob (web'de analiz girdisi ikili `file` gider — base64 metin alanı ~%33 büyük ve 1 MB sınırlı). */
function base64Blob(image_base64: string): Blob {
  const bstr = atob(image_base64);
  let n = bstr.length;
  const u8 = new Uint8Array(n);
  while (n--) u8[n] = bstr.charCodeAt(n);
  return new Blob([u8], { type: "image/jpeg" });
}

/** T3 · Y190: "Fotoğraf Çek" bu makinede (`kabinKamerasiKullanilir`) seçili kabin kamerasından tek kare; hata metni sunucudan (eylem). */
function useKabinKaresi(onKare: (image_base64: string) => void) {
  const { showToast } = useToast();
  const [cekiyor, setCekiyor] = useState(false);
  const cek = async () => {
    setCekiyor(true);
    try {
      onKare(await kabinKaresiAl());
    } catch (e) {
      showToast(e instanceof KabinKamerasiHatasi ? e.message : aiHataMesaji(e), "error");
    } finally {
      setCekiyor(false);
    }
  };
  return { cekiyor, cek };
}

/** Canlı kabin önizlemesinin yenileme aralığı (ms) — yalnız göstermek için küçük kare (~4/sn); analiz kendi döngüsünde TAM kare. */
const KABIN_ONIZLEME_MS = 250;

/**
 * PETRİ / FANTOM CANLI KAMERA — T3 · Y190 (sahip 2026-10-24: "canlı kamera eklenmeli hem fantoma hem petriye"; kararlar: önizleme +
 * otomatik analiz · telefonda telefonun kamerası · jeton dakika başı 1).
 * KAMERA: bu makinede (`kabinKamerasiKullanilir`) SEÇİLİ KABİN KAMERASI — backend canlı oturumu kamerayı açık tutar
 * (`/settings/kabin-kamerasi/canli/*`); önizleme küçük kare, analiz TAM kare (1920×1080, kalibrasyonla aynı). Telefonda / uzak
 * tarayıcıda cihazın kendi kamerası (`CameraView`). DÖNGÜ VisionModule kuralıyla (`utils/liveFrame`): önceki analiz bitince,
 * başlangıçlar arası ≥ 1 sn; son karenin durumu sürekli görünür; her kare `X-PEMF-Canli-Oturum` taşır (dakika başı jeton, sonuçsuz
 * kare ücretsiz — `security/token.py`). Kamera AI Pro'ya geçerse (409) canlı DURUR ve sunucunun eylem metni gösterilir.
 * Canlı kareler AI geçmişine YAZILMAZ (VisionModule ile aynı); durdurunca son analiz edilen kare ve sonucu ekranda kalır →
 * "Analizi Başlat" o kareyi elle (kayıtlı, kare başı) analiz eder.
 */
function useEmCanli({ endpoint, dosyaAdi, formuDoldur, onKare, izin }: {
  endpoint: "/vision/em_petri" | "/vision/em_fantom";
  dosyaAdi: string;
  /** Görüntü DIŞI alanlar (kip / koşul / ayarlar) — elle analizle AYNI kaynak; geçersizse false (uyarıyı kendisi gösterir) → canlı durur. */
  formuDoldur: (fd: FormData) => boolean;
  /** Analiz edilen kare + sonucu (ret / hata → null: o kare için geçerli sonuç YOK). */
  onKare: (image_base64: string, sonuc: AiResult | null) => void;
  izin: ReturnType<typeof useIzinRed>;
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const kabin = kabinKamerasiKullanilir();
  const [isLive, setIsLive] = useState(false);
  const [aciliyor, setAciliyor] = useState(false);
  const [facing, setFacing] = useState<"back" | "front">("back");
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<any>(null);
  const [onizleme, setOnizleme] = useState<string | null>(null);
  const [durum, setDurum] = useState<CanliDurum | null>(null);
  const [jeton, setJeton] = useState(0);
  const jetonEtkin = useCanliJetonEtkin(isLive);
  // T3 · Y192 (sahip: "canlı kamerada belli bir fps değerinde anlık görüntü alıp analiz yapmalı"): hedef analiz aralığı (ms) + gerçekleşen
  // hız (son 5 analiz başlangıcından; analiz hedeften uzun sürerse görünür).
  const [aralikMs, setAralikMs] = useState(1000);
  const aralikRef = useRef(aralikMs);
  const [gercekHiz, setGercekHiz] = useState<number | null>(null);
  const [sonKareZamani, setSonKareZamani] = useState<number | null>(null);
  const [simdi, setSimdi] = useState(() => Date.now());
  const formRef = useRef(formuDoldur);
  const onKareRef = useRef(onKare);
  useEffect(() => {
    formRef.current = formuDoldur;
    onKareRef.current = onKare;
    aralikRef.current = aralikMs;
  });
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  // Canlı mı (eşzamanlı iki döngü 409 alırsa durdurma / uyarı TEK kez — önizleme ve analiz aynı anda düşebilir).
  const canliRef = useRef(false);
  const durdur = useCallback((neden?: string) => {
    if (!canliRef.current) return;
    canliRef.current = false;
    setIsLive(false);
    setOnizleme(null);
    if (neden) showToast(neden, "error");
  }, [showToast]);

  // Kabin canlı oturumu: canlı kapanınca / ekran kapanınca oturum kapatılır (kamera bırakılır).
  useEffect(() => {
    if (!isLive || !kabin) return;
    return () => { void kabinCanliDurdur(); };
  }, [isLive, kabin]);

  // Önizleme (yalnız kabin): küçük kare ~4/sn. 409 = oturum kapandı (kamera AI Pro'ya geçti / zaman aşımı) → canlı DURUR.
  useEffect(() => {
    if (!isLive || !kabin) return;
    let bitti = false;
    let zamanlayici: ReturnType<typeof setTimeout> | null = null;
    const tur = async () => {
      try {
        const k = await kabinCanliKare(false);
        if (!bitti && mountedRef.current && k) setOnizleme(k);  // Y192: null = ilk kare henüz yok (bekliyor) → önceki kalır
      } catch (e) {
        if (!bitti && mountedRef.current && e instanceof KabinKamerasiHatasi && e.durum === 409) {
          bitti = true;
          durdur(e.message);
          return;
        }
      }
      if (!bitti) zamanlayici = setTimeout(tur, KABIN_ONIZLEME_MS);
    };
    void tur();
    return () => {
      bitti = true;
      if (zamanlayici) clearTimeout(zamanlayici);
    };
  }, [isLive, kabin, durdur]);

  // Otomatik analiz döngüsü.
  useEffect(() => {
    if (!isLive) return;
    let bitti = false;
    let zamanlayici: ReturnType<typeof setTimeout> | undefined;
    let ucustaki: AbortController | null = null;
    const oturum = canliOturumBaslat(); // dakika başı jeton — oturum kimliği her kare isteğinde
    setJeton(0);
    setGercekHiz(null);
    const baslangiclar: number[] = [];
    let sonBas = 0;
    const tur = async () => {
      /* istanbul ignore if -- ULASILAMAZ: temizlik bekleyen turun zamanlayıcısını iptal eder */
      if (bitti) return;
      // Y192: hız DÜŞÜRÜLDÜYSE eski aralıkla kurulmuş tur yeni aralığa ertelenir (seçim HEMEN uygulanır).
      const aralik = Math.max(CANLI_ASGARI_ARALIK_MS, aralikRef.current);
      if (sonBas && Date.now() - sonBas < aralik - 50) {
        zamanlayici = setTimeout(tur, sonBas + aralik - Date.now());
        return;
      }
      const bas = Date.now();
      sonBas = bas;
      try {
        let kare: string | null = null;
        if (kabin) kare = await kabinCanliKare(true);  // Y192: null = ilk kare henüz yok → bu tur atlanır (hata DEĞİL)
        else if (cameraRef.current) {
          // shutterSound: false — canlı döngü sık kare alır (VisionModule ile aynı, saha bildirimi 2026-08-27).
          const photo = await cameraRef.current.takePictureAsync({ quality: 0.8, skipProcessing: true, shutterSound: false });
          kare = photo?.uri ? (await shrinkForUpload(photo.uri)).base64 : null;
        }
        if (kare && !bitti) {
          const fd = new FormData();
          if (Platform.OS === "web") fd.append("file", base64Blob(kare), dosyaAdi);
          else fd.append("image_base64", kare);
          if (!formRef.current(fd)) {
            bitti = true;
            durdur();
            return;
          }
          const ctrl = new AbortController();
          ucustaki = ctrl;
          // CANLI-DONGU: kisa sinir ZORUNLU (uzun timeout kamera akisini kilitler); petri / fantom hatti FGS'den agir → 30 sn
          const to = setTimeout(() => ctrl.abort(), 30000);
          try {
            const r = await korunanFetch(serviceConfig.apiBaseUrl + "/ai" + endpoint, {
              method: "POST", body: fd, signal: ctrl.signal,
              headers: { Accept: "application/json", ...authHeaders(), [CANLI_OTURUM_BASLIGI]: oturum.kimlik },
            });
            const data = await r.json().catch(() => ({}));
            if (!mountedRef.current || bitti) return;
            const erisimReddi = canliErisimReddi(r, data);
            if (erisimReddi) {
              bitti = true;
              durdur(erisimReddi);
              return;
            }
            const d = canliKareDurumu(endpoint, r.ok, r.status, data);
            setDurum(d);
            oturum.kareBildir(d, bas);
            setJeton(oturum.jetonSayisi());
            onKareRef.current(kare, r.ok && (data?.status === "success" || data?.status === "no_detection") ? data : null);
            setSonKareZamani(Date.now());
            baslangiclar.push(bas);
            if (baslangiclar.length > 5) baslangiclar.shift();
            if (baslangiclar.length >= 2) {
              setGercekHiz(((baslangiclar.length - 1) * 1000) / Math.max(1, bas - baslangiclar[0]));
            }
          } finally {
            clearTimeout(to);
          }
        }
      } catch (e) {
        if (!mountedRef.current || bitti) return;
        if (e instanceof KabinKamerasiHatasi && e.durum === 409) {
          bitti = true;
          durdur(e.message);
          return;
        }
        setDurum({ tur: "hata", metin: t("ai.canli.sonKareHata", { hata: e instanceof KabinKamerasiHatasi ? e.message : aiHataMesaji(e) }) });
      }
      if (bitti) return;
      zamanlayici = setTimeout(tur, canliSonrakiBekleme(Date.now() - bas, aralikRef.current));
    };
    zamanlayici = setTimeout(tur, canliSonrakiBekleme(0));
    return () => {
      bitti = true;
      clearTimeout(zamanlayici);
      try { ucustaki?.abort(); } catch { /* ignore */ }
    };
  }, [isLive, kabin, endpoint, dosyaAdi, durdur, t]);

  // Son analiz karesinin yaşı ("1,8 sn önce").
  useEffect(() => {
    if (!isLive) return;
    const id = setInterval(() => setSimdi(Date.now()), 500);
    return () => clearInterval(id);
  }, [isLive]);

  const toggle = async () => {
    if (isLive) { durdur(); return; }
    setDurum(null);
    setSonKareZamani(null);
    setOnizleme(null);
    if (kabin) {
      setAciliyor(true);
      try {
        await kabinCanliBaslat();
      } catch (e) {
        showToast((e as KabinKamerasiHatasi).message, "error");
        return;
      } finally {
        if (mountedRef.current) setAciliyor(false);
      }
    } else if (!permission?.granted) {
      const res = await requestPermission();
      if (!res?.granted) {
        izin.reddet("kamera");  // UX-102 / TEL-2
        return;
      }
      izin.kapat();
    }
    if (mountedRef.current) {
      canliRef.current = true;
      setIsLive(true);
    }
  };

  return {
    kameraIzinli: !!permission?.granted,
    kabin, isLive, aciliyor, toggle, cameraRef, facing,
    cevir: () => setFacing((f) => (f === "back" ? "front" : "back")),
    onizleme, durum, jeton: jetonEtkin ? jeton : null,
    sonKareYasMs: sonKareZamani != null ? simdi - sonKareZamani : null,
    aralikMs, setAralikMs, gercekHiz,
  };
}

/** Petri / fantom canlı kutusu: kabin önizlemesi (bu makinede) ya da cihaz kamerası + rozet + son analizin yaşı + durum satırı. */
function EmCanliKutusu({ c, yukseklik }: { c: ReturnType<typeof useEmCanli>; yukseklik: number }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const [failed, setFailed] = useState<CameraFailure | null>(null);
  const { isLive } = c;
  useEffect(() => { if (!isLive) setFailed(null); }, [isLive]);
  if (!isLive) return null;
  const image_base64 = c.onizleme;
  return (
    <>
      <View style={[styles.kameraCercevesi, { height: yukseklik }]} testID="em-canli-kutusu">
        <View style={styles.kameraAlani}>
          {failed ? <KameraAcilamadi reason={failed} onRetry={() => setFailed(null)} /> : !c.kabin ? (
            <CameraView ref={c.cameraRef} style={styles.kameraGoruntusu} facing={c.facing} onMountError={(e) => setFailed(cameraFailure(e))} />
          ) : image_base64 ? (
            <Image
              source={{ uri: `data:image/jpeg;base64,${image_base64}` }}
              style={styles.kameraGoruntusu}
              resizeMode="contain"
              testID="em-canli-onizleme"
              accessibilityLabel={t("ai.canli.kabinOnizleme")}
            />
          ) : (
            <View style={styles.kameraBekliyor}>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.metin}>{t("ai.canli.kabinAciliyor")}</Text>
            </View>
          )}
          {failed ? null : (
            <>
              <CanliRozeti metin={c.kabin ? t("ai.canli.kabinRozet") : t("ai.canli.kameraAktif")} />
              {c.kabin ? null : <KamerayiCevir onPress={c.cevir} />}
              <CanliYasi ms={c.sonKareYasMs} />
            </>
          )}
        </View>
      </View>
      {c.durum && !failed ? <CanliDurumSatiri durum={c.durum} jeton={c.jeton} /> : null}
      {/* T3 · Y192: analiz hızı (hedef) — en çok 1 kare/sn (jeton kare tavanı); gerçekleşen hız analiz süresiyle sınırlıdır. */}
      <Segmented
        label={t("ai.canli.hizEtiket")}
        items={[{ key: 1000, label: t("ai.canli.hiz1") }, { key: 2000, label: t("ai.canli.hiz2") }, { key: 5000, label: t("ai.canli.hiz5") }]}
        value={c.aralikMs}
        onChange={c.setAralikMs}
      />
      {c.gercekHiz != null ? <Text style={styles.kucuk} testID="em-canli-hiz">{t("ai.canli.hizGerceklesen", { hiz: ondalikMetni(c.gercekHiz, 1) })}</Text> : null}
      <Text style={styles.kucuk}>{t("ai.canli.emKayitNotu")}</Text>
    </>
  );
}

/** Girdi düğmelerinin sırası: bilgisayarda dosya önde; telefonda kamera önde ve henüz girdi yokken sarı olan o (tasarım s. 43, 145). */
function girdiSirasi(phone: boolean, dosya: ButtonProps, foto: ButtonProps | false, canli: ModuleAction | false): (ModuleAction | false)[] {
  if (!phone || !canli) return [dosya, foto, canli];
  const bosta = dosya.variant === "primary";
  return [bosta ? { ...canli, variant: "primary" } : canli, foto, bosta ? { ...dosya, variant: "secondary" } : dosya];
}

/** Petri / fantom modülünün düğmeleri: dosya · kamera · değerlendir. Y861: kameranın işleri tek «Kamera» düğmesinin menüsünde, ne yaptıkları
 *  yazılı; cihazda tek iş varsa (uzak bilgisayarın tarayıcısı) menü açılmaz, düğme odur. Canlı sürerken aynı yerde tek basışla «Canlıyı Durdur». */
function emEylemleri(t: TFunction, phone: boolean, { ad, canli, dosyaSec, cek, cekiyor, girdiVar, loading, canliBas, degerlendir, locked, secim }: {
  ad: string; canli: ReturnType<typeof useEmCanli>; dosyaSec: () => void; cek: () => void; cekiyor: boolean; girdiVar: boolean; loading: boolean; canliBas: () => void; degerlendir: ButtonProps; locked: LockedItem | null;
  secim: KameraSecimi;
}): (ModuleAction | false)[] {
  const mesgul = canli.isLive || cekiyor;
  const izle = { label: t("ai.gorsel.canliKamera"), icon: <Video />, disabled: loading && !locked, locked, onPress: canliBas };
  const menu: MenuAction[] = [
    ...(canli.kabin || cihazKamerasiVar() ? [{ key: "foto", label: t("ai.gorsel.fotografCek"), detail: canli.kabin ? t("ai.kameraMenusu.fotografKabin") : t("ai.kameraMenusu.fotografCihaz"), icon: <Camera />, onPress: cek }] : []),
    { key: "canli", ...izle, detail: izle.disabled ? t("ai.kameraMenusu.canliBekler") : t("ai.kameraMenusu.canli") },
    ...(canli.kabin ? [{ key: "kabin", label: t("ai.kabinKamerasi.baslik"), detail: secim.acik ? t("ai.kameraMenusu.kabinKapat") : t("ai.kameraMenusu.kabinAc"), icon: <Settings2 />, onPress: () => secim.setAcik(!secim.acik) }] : []),
  ];
  const kamera: ButtonProps = canli.isLive
    ? { label: t("ai.gorsel.canliyiDurdur"), icon: <StopSquare />, disabled: loading, onPress: canliBas }
    : cekiyor || canli.aciliyor
      ? { label: cekiyor ? t("ai.kabinKamerasi.cekiliyor") : t("ai.canli.kabinAciliyor"), icon: <Camera />, variant: "secondary", loading: true }
      : menu.length === 1 ? { ...izle, variant: "secondary" } : { label: t("ai.kameraMenusu.dugme"), icon: <Camera />, variant: "secondary" };
  return [...girdiSirasi(
    phone,
    { label: galeriEtiketi(), icon: <ImageIcon />, variant: girdiVar || mesgul || canli.aciliyor ? "secondary" : "primary", onPress: dosyaSec, disabled: mesgul },
    false,
    { ...kamera, menu, testID: `${ad}-kamera` },
  ), degerlendir];
}

interface KameraSecimi { acik: boolean; setAcik: (acik: boolean) => void }
function useKameraSecimi(): KameraSecimi {
  const [acik, setAcik] = useState(false);
  return { acik, setAcik };
}

/** Kabin kamerasının seçimi (T3 · Y190: yalnız bu makinede, analiz ekranında). «Kamera» menüsünden açılır; kapalıyken de seçilmemiş / takılı
 *  olmayan kamera görünür (K-b22 #13). */
function KameraSecimKarti({ secim, kilitli }: { secim: KameraSecimi; kilitli: boolean }) {
  return <CabinCameraCard gomulu ozet={secim.acik ? false : "katli"} kilitli={kilitli} onKapat={secim.acik ? () => secim.setAcik(false) : undefined} />;
}
/**
 * Fantom Tümör Analizi — sentetik böbrek fantomu fotoğrafından mavi tümör odaklarını
 * tespit eder (klasik CV) ve her tümörün 3B konumunu üretir. Y369: hocanın EM doz vekil modeli
 * (PhantomPredictor) silindi — bölgede duty (D1-7) / E-alan GÖSTERİLMEZ (backend hesaplamaz).
 * Backend: POST /api/ai/vision/em_fantom (phantom_cv_v3 — hocanın v3'ü). Otonom YOK; tek foto ya da canlı kamera (T3 · Y190).
 */
function PhantomModule() {
  const { t } = useTranslation();
  const { phone } = useDesign();
  const styles = useDesignStyles(createStyles);
  // [S1 adım 7 / aihub-10] Sahne yüksekliği CANLI: pencere küçülünce/cihaz yan yatınca daralır.
  const sahneH = useStageHeight();
  // Galeri ASIL okuma yuzeyi: daha yuksek tavan, AYNI responsive oran (bkz. useGaleriYuksekligi).
  const galeriH = useGaleriYuksekligi();
  const { hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  const CK = "/vision/em_fantom";
  const [imageUri, setImageUri] = useState<string | null>(visionCache[CK]?.imageUri ?? null);
  const [imageBase64, setImageBase64] = useState<string | null>(visionCache[CK]?.imageBase64 ?? null);
  const [imageFile, setImageFile] = useState<any>(null);
  const [result, setResult] = useState<AiResult | null>(visionCache[CK]?.result ?? null);
  const [phantomLen, setPhantomLen] = useState<string>("");   // cm — boş = piksel modu
  // T3 · Y189: Koşullu | Koşulsuz (varsayılan koşullu, hatırlanmaz) — kural backend'de (`pemf_kapisi`).
  const [kosulsuz, setKosulsuz] = useState(false);
  // T3 · Y190: kabin karesi (Fotoğraf Çek, bu makinede) ve canlı kare girdi olur; canlıda sonucu da birlikte gelir.
  const goruntuyuKaldir = () => {
    if (imageUri && imageUri.startsWith("blob:")) URL.revokeObjectURL(imageUri);
    setImageUri(null); setImageBase64(null); setImageFile(null); setResult(null);
  };
  const izin = useIzinRed();  // UX-102 / TEL-2: "Fotoğraf Çek" ve canlı kamera AYNI ret kutusu
  const gorsel = useImagePick({
    modul: CK, gorunen: imageUri, izin, baslarken: goruntuyuKaldir,
    secildi: (g) => { setImageFile(g.file); setImageBase64(g.base64); setImageUri(g.uri); },
  });
  const kareGeldi = (image_base64: string, sonuc: AiResult | null = null) => {
    gorsel.birak();
    goruntuyuKaldir();
    setImageBase64(image_base64); setImageUri(`data:image/jpeg;base64,${image_base64}`); setResult(sonuc);
  };
  const kabinKaresi = useKabinKaresi(kareGeldi);
  /** Görüntü DIŞI alanlar — elle ve canlı analizde AYNI kaynak. */
  const formAlanlari = (formData: FormData): boolean => {
    const plen = parseFloat(phantomLen.replace(",", "."));
    if (!isNaN(plen) && plen > 0) formData.append("phantom_length_cm", String(plen));
    if (kosulsuz) formData.append("kosulsuz", "true");  // T3 · Y189 (koşulluda HİÇ gönderilmez = eski istek)
    return true;
  };
  const canli = useEmCanli({ endpoint: "/vision/em_fantom", dosyaAdi: "phantom.jpg", formuDoldur: formAlanlari, onKare: kareGeldi, izin });

  useEffect(() => {
    visionCache[CK] = { imageUri, imageBase64, result };
  }, [imageUri, imageBase64, result]);


  // T3 · Y190 (sahip): bu makinede "Fotoğraf Çek" DOĞRUDAN seçili kabin kamerasından (1920×1080 — kalibrasyonla aynı);
  // dizüstünün kendi kamerası / tarayıcının varsayılanı AÇILMAZ. Telefonda / uzak tarayıcıda cihazın kamerası.
  const takePhoto = () => (canli.kabin ? kabinKaresi.cek() : gorsel.kameradan());

  // Y779 (2): değerlendirme ekrandan bağımsız sürer; dönen ekran gerçek süreyi, bitmişse sonucu bulur.
  const ucus = useGoruntuUcusu(CK, gorsel.gorunuyorMu, hataGoster, setResult);
  const { loading } = ucus;

  const analyze = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    /* istanbul ignore if -- ULASILAMAZ: analiz düğmesi girdi yokken pasif (disabled aynı koşul) — işleyici girdisiz çağrılamaz */
    if (!imageUri) return;
    const girdi = { uri: imageUri, dosya: imageFile, base64: imageBase64 };
    ucus.baslat(async () => {
      const y = await goruntuGonder(CK, "phantom.jpg", girdi, formAlanlari, ["success", "no_detection"]);
      if (y.hata === undefined && y.veri.status === "success") {
        logAiResult(hasta, "Fantom Tümör Analizi", `${y.veri.n_tumor} tümör`, { moduleId: "em_fantom", inputType: "image", detail: y.veri });
      }
      return { ...y, uri: girdi.uri };
    });
  };

  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: !!imageUri && !canli.isLive, sonucVar: !!result, onPress: analyze });
  const secim = useKameraSecimi();
  const kameraSecimi = canli.kabin ? <KameraSecimKarti secim={secim} kilitli={canli.isLive || canli.aciliyor || kabinKaresi.cekiyor} /> : null;

  return (
    <ModuleWorkspace
      description={t("ai.fantom.aciklama")}
      resultFirst={!!result && !canli.isLive}
      actions={emEylemleri(t, phone, { ad: "fantom", secim, canli, dosyaSec: gorsel.galeriden, cek: takePhoto, cekiyor: kabinKaresi.cekiyor, girdiVar: !!imageUri, loading, canliBas: canli.toggle, degerlendir, locked: useAnalysisLock() })}
      controls={(
        <>
          <KosulSecici kosulsuz={kosulsuz} onDegis={setKosulsuz} kilitli={loading} testID="fantom-kosul" />
          {phone ? null : kameraSecimi}
        </>
      )}
      footer={(
        <View style={styles.boySatiri}>
          <View style={styles.boyKutusu}><TextField label={t("ai.fantom.boy")} keyboardType="numeric" placeholder={t("ai.fantom.boyYerTutucu")} value={phantomLen} onChangeText={setPhantomLen} /></View>
          <BilgiNotu metin={t("ai.fantom.ipucuBoy")} />
        </View>
      )}
      side={(
        <ModulYani
          durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} onTekrar={analyze} tekrarOlmaz={!imageUri || canli.isLive} girdi={`${imageUri ?? ""}|${canli.isLive}`}
          hazirMetni={imageUri ? t("ai.siradaki.goruntu") : null}
          ipuclari={<TipsPanel title={t("ai.gorsel.ipucuBaslik")} items={[t("ai.fantom.ipucuUst"), t("ai.fantom.ipucuButun"), t("ai.fantom.ipucuGolge"), t("ai.fantom.ipucuHalka")]} />}
        >
          {result ? <FantomSonucu result={result} /> : null}
        </ModulYani>
      )}
    >
      <PermitBox red={izin.red} onKapat={izin.kapat} />
      {/* T3 · Y190: canlı kamera (önizleme + otomatik analiz) — son analiz edilen kare ve sonucu aşağıdaki galeride. */}
      <EmCanliKutusu c={canli} yukseklik={sahneH} />
      {/* ⚠️ ÇOK PANELLİ GALERİ (ADIM 4). Eskiden burada şu ternary vardı:
            `uri: result?.image_base64 ? 'data:…' : imageUri`
          → sonuç gelir gelmez kullanıcının GİRDİSİ ekrandan siliniyordu; üstelik gösterilen tek
          şey okunmaz `07_combined` mozaiğiydi (panel başına ~81 px). Artık backend'in ürettiği
          7 panel de gezilebilir ve girdi bir çip uzaklıkta. */}
      <ImageStage
        sayfalar={sahneSayfalari(result, imageUri)}
        tavanY={galeriH}
        sifirlaAnahtari={canli.isLive ? "canli" : imageUri}
        testID="fantom-sahne"
        ustKatman={numaraliSatirlar(result, { onEk: "T", tur: "tumor" })}
        bos={canli.isLive ? null : <EmptyStage icon={Target} title={t("ai.gorsel.bos.fantom")} hint={t("ai.gorsel.bos.dosyaIpucu")} />}
      />
      {!canli.kabin && !canli.isLive && !canli.kameraIzinli ? <IzinNedeni tur="kamera" /> : null}
      {phone ? kameraSecimi : null}
    </ModuleWorkspace>
  );
}

/** Fantom sonucu (tasarım s. 99): kaç odak → konum / ölçek → sürüşe esas alınır mı → odaklar. */
function FantomSonucu({ result }: { result: AiResult }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const [acik, setAcik] = useState(false);
  if (result.status === "no_detection" || !result.success) {
    return <SonucPaneli sonuc={result} headline={t("ai.fantom.tespitYok.baslik")}><Text style={styles.metin}>{t("ai.fantom.tespitYok.metin")}</Text></SonucPaneli>;
  }
  const n = result.n_tumor || 0;
  const piksel = result.method === "pixel";
  const birim = piksel ? "px" : "mm";
  const bolgeler = result.tumor_regions || [];
  const eksik = ortakEksikler(bolgeler);
  const katli = bolgeler.length > FANTOM_KATLAMA_ESIGI; // UX-116: 5'ten uzun liste katlı başlar
  return (
    <SonucPaneli
      sonuc={result} headline={fantomBasligi(result)}
      note={bolgeler.length && !eksik.konumYok ? t("ai.fantom.nokta3") : undefined}
    >
      {piksel || n ? <Text style={styles.metin}>{piksel ? pikselKipiNotu(t("ai.fantom.olcekGirdisi")) : fantomKonumOzeti(bolgeler)}</Text> : null}
      <CountRow items={[{ label: t("ai.sonucTablo.olcek"), value: olcekMetni(result) }]} />
      {/* AI-2: hocanın tüketim kontrolleri (pemf_valid / reliable / uyarılar / VARSAYIMLAR) — metin backend'den. */}
      <PemfGateBox kapi={result.pemf_kapisi} reliable={result.reliable} model="fantom" kalibrasyonUyarisi={result.kalibrasyon_uyarisi} />
      {/* UX-116: köprü listenin SONUNDAYDI (telefonda ~9 ekran aşağıda) → listenin üstünde. K-b22 #14: geçerlilik hükmünün ALTINDA. */}
      <AiProKopruDugmesi model="fantom" />
      <OrtakEksikSatiri {...eksik} piksel={piksel} />
      {katli ? (
        <View style={styles.baglantiSatiri}>
          <Button
            variant="link" icon={acik ? <ChevronDown /> : <ChevronRight />} expanded={acik} onPress={() => setAcik((a) => !a)} testID="fantom-tumorler-ac"
            label={t("ai.fantom.tumorleriGoster", { count: bolgeler.length })}
          />
        </View>
      ) : null}
      {bolgeler.length && (!katli || acik) ? (
        <FindingList testID="fantom-tumorler" rows={bolgeler.map((b, i) => ({ key: String(i), labels: [], name: t("ai.fantom.tumorBaslik", { id: b.tumor_id || `T${i + 1}` }), ...bolgeDegeri(b, birim, eksik) }))} />
      ) : null}
      {bolgeler.length ? (
        <SonucDisaAktar dosyaAdi="fantom-tumorler.csv" csv={() => csvMetni(
          [t("ai.disaAktar.sutun.tumor"), ...konumSutunlari(birim)],
          bolgeler.map((b, i) => [String(b.tumor_id || i + 1), ...bolgeCsv(b)]),
        )} />
      ) : null}
    </SonucPaneli>
  );
}
/**
 * PETRİ GELİŞMİŞ (ARAŞTIRMA) AYARLARI — sahip talebi 2026-09-09 ("altısı da ayarlanabilir olsun").
 *
 * NEDEN VAR: "PEMF uygulaması kuyucukları görmüyor" bulgusu ölçüldü (Desktop/petri test/sonuclar/
 * BULGULAR.md). Kök neden entegrasyon DEĞİL, ÖLÇEK: YOLO ONNX'i 640×640'a SABİT export edilmiş,
 * 3024×4032'lik telefon fotoğrafında kuyucuklar o boyuta inince kayboluyor. Ölçülen: tespit
 * güveni 0,25 → 0,05 aynı karede 1 → 3 kuyucuk; plakaya kırpma 1 → 5 kuyucuk. Araştırmacının
 * bu iki kolu sahada çevirebilmesi gerekiyor.
 *
 * ⚠️ SINIR TABLOSU BİR TEL SÖZLEŞMESİDİR: tek kaynak
 * `backend/ai/src/pemf_ai/inference_petri_dish/petri_config.py::SINIRLAR` + `varsayilanlar()`. TypeScript Python'u
 * import edemediği için değerler burada KOPYA duruyor; `backend/server/tests/test_petri_setting_params.py`
 * eşitliği kilitler → sessizce ayrışamaz (`_PETRI_NOT_PLATE` ile aynı desen).
 */
/** Alan etiketi / ipucu katalog ANAHTARIDIR (gösterimde `t(a.etiket as never)` çevirir — K-3 izni: kapalı 4 anahtar); `vars` / `alt` / `ust` / `ad` VERİDİR
 *  (backend `petri_ayar` ile eşitlik kapısı bu alanları okur: backend/server/tests/test_petri_setting_params.py).
 *  T3 · Y193 (sahip 2026-10-24: "sadece 24 kalsın"): tekil petri kabı kipi arayüzden KALKTI → yalnız 24'lük plaka kipinde anlamlı alanlar
 *  kaldı. Tespit güveni / örtüşme / üç "petri değil" eşiği plaka kipinde sonucu DEĞİŞTİRMEDİĞİ için (ölçüldü, 6/6 + 12/12 kare) burada
 *  yok; sınırları `petri_config.SINIRLAR`da durur (API ile hâlâ ayarlanabilir). */
const PETRI_AYAR_ALANLARI: {
  ad: string; etiket: string; vars: string; alt: number; ust: number; ipucu: string;
}[] = [
  {
    ad: "resize_max", etiket: "ai.petri.ayar.resizeMax.etiket", vars: "kapalı", alt: 320, ust: 8000,
    ipucu: "ai.petri.ayar.resizeMax.ipucu",
  },
  {
    // T3 · Y191b (sahip + Çağlar Hoca 2026-10-24): plaka ızgarası hücre skoru eşiği (yalnız plaka kipinde anlamlı).
    ad: "kuyu_skor_esigi", etiket: "ai.petri.ayar.kuyuSkorEsigi.etiket", vars: "0.6", alt: 0, ust: 1,
    ipucu: "ai.petri.ayar.kuyuSkorEsigi.ipucu",
  },
];

/** Ayar alanının "varsayılan" gösterimi: sayısal alanlar tablodaki değer, `resize_max` "kapalı" sözcüğü (gösterimde çevrilir). */
const ayarVarsayilani = (a: { ad: string; vars: string }): string => (a.ad === "resize_max" ? i18n.t("ai.petri.kapali") : yerelSayi(Number(a.vars)));

/** A1 köşesi seçenekleri (backend `petri_config.A1_KOSELERI`). */
const a1KoseAdi = (k: "auto" | "tl" | "tr" | "br" | "bl"): string =>
  k === "auto" ? i18n.t("ai.petri.a1KoseAdi.otomatik")
    : k === "tl" ? i18n.t("ai.petri.a1KoseAdi.solUst")
      : k === "tr" ? i18n.t("ai.petri.a1KoseAdi.sagUst")
        : k === "br" ? i18n.t("ai.petri.a1KoseAdi.sagAlt")
          : i18n.t("ai.petri.a1KoseAdi.solAlt");

/**
 * Petri Kuyu Analizi — petri fotoğrafından YOLO11m-seg ile N kuyucuk tespit eder,
 * her kuyuda HSV kanser sınıflandırması yapar ve kuyu başına 3B konum üretir. Y369: hocanın EM doz
 * vekil modeli (PetriPredictor) silindi — kuyuda duty (D1-7) / E-alan GÖSTERİLMEZ (backend hesaplamaz).
 * Backend: POST /api/ai/vision/em_petri (petri_cv_v2 — hocanın v2'si). Otonom YOK; tek foto ya da canlı kamera (T3 · Y190).
 */
function PetriModule() {
  const { t } = useTranslation();
  const { phone } = useDesign();
  const styles = useDesignStyles(createStyles);
  // [S1 adım 7 / aihub-10] Sahne yüksekliği CANLI: pencere küçülünce/cihaz yan yatınca daralır.
  const sahneH = useStageHeight();
  // Galeri ASIL okuma yuzeyi: daha yuksek tavan, AYNI responsive oran (bkz. useGaleriYuksekligi).
  const galeriH = useGaleriYuksekligi();
  const { hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  const CK = "/vision/em_petri";
  const [imageUri, setImageUri] = useState<string | null>(visionCache[CK]?.imageUri ?? null);
  const [imageBase64, setImageBase64] = useState<string | null>(visionCache[CK]?.imageBase64 ?? null);
  const [imageFile, setImageFile] = useState<any>(null);
  const [result, setResult] = useState<AiResult | null>(visionCache[CK]?.result ?? null);
  // Gelişmiş (araştırma) ayarları — VARSAYILAN olarak KAPALI ve BOŞ. Boş alan gönderilmez;
  // gönderilmeyen alan backend'de boru hattı varsayılanında kalır → hiçbir ayara dokunmayan
  // kullanıcı için davranış bugünküyle BİT-BİT aynı.
  const [advAcik, setAdvAcik] = useState(false);
  const [adv, setAdv] = useState<Record<string, string>>({});
  // "Petri değil" denetimi: AÇIK durumda HİÇBİR ŞEY gönderilmez (ortam değişkeni
  // PEMF_AI_PLAUSIBILITY_GUARD kararını korur); yalnız kullanıcı KAPATIRSA `false` gider.
  const [denetimAcik, setDenetimAcik] = useState(true);
  // T3 · Y193 (sahip 2026-10-24: "sadece 24 kalsın, ai saf çalışsın"): YALNIZ 24 kuyucuklu plaka kipi (A1–D6 ızgarası; YAML
  // varsayılanı — istekte kip alanı GİTMEZ). Tekil petri kabı kipi (plate_type=0) arayüzden kalktı; API'de durur.
  const [kontrolSaglikli, setKontrolSaglikli] = useState("");
  const [kontrolKanser, setKontrolKanser] = useState("");
  const [a1Kose, setA1Kose] = useState<"auto" | "tl" | "tr" | "br" | "bl">("auto");
  // T3 · Y189: Koşullu | Koşulsuz (varsayılan koşullu, hatırlanmaz). Koşulsuzda plaka bulunamazsa ham YOLO tespiti, makullik reddi
  // ve kalite / yeniden-çekim nedenleri analizi KESMEZ (uyarı) — kural backend'de.
  const [kosulsuz, setKosulsuz] = useState(false);
  // T3 · Y190: kabin karesi (Fotoğraf Çek, bu makinede) ve canlı kare girdi olur; canlıda sonucu da birlikte gelir.
  const goruntuyuKaldir = () => {
    if (imageUri && imageUri.startsWith("blob:")) URL.revokeObjectURL(imageUri);
    setImageUri(null); setImageBase64(null); setImageFile(null); setResult(null);
  };
  const izin = useIzinRed();  // UX-102 / TEL-2: "Fotoğraf Çek" ve canlı kamera AYNI ret kutusu
  const gorsel = useImagePick({
    modul: CK, gorunen: imageUri, izin, baslarken: goruntuyuKaldir,
    secildi: (g) => { setImageFile(g.file); setImageBase64(g.base64); setImageUri(g.uri); },
  });
  const kareGeldi = (image_base64: string, sonuc: AiResult | null = null) => {
    gorsel.birak();
    goruntuyuKaldir();
    setImageBase64(image_base64); setImageUri(`data:image/jpeg;base64,${image_base64}`); setResult(sonuc);
  };
  const kabinKaresi = useKabinKaresi(kareGeldi);
  const advDegisti = !denetimAcik || PETRI_AYAR_ALANLARI.some((a) => (adv[a.ad] || "").trim() !== "")
    || kontrolSaglikli.trim() !== "" || kontrolKanser.trim() !== "" || a1Kose !== "auto";

  useEffect(() => {
    visionCache[CK] = { imageUri, imageBase64, result };
  }, [imageUri, imageBase64, result]);


  /** Görüntü DIŞI alanlar — elle ve canlı analizde AYNI kaynak. Geçersiz ayarda uyarır ve false döner (istek gitmez). */
  const formAlanlari = (formData: FormData): boolean => {
      // AI-2: laboratuvar protokolü. Plaka kipi varsayılandır (YAML) → kip alanı gönderilmez (Y193: tekil kip arayüzde YOK).
      if (kontrolSaglikli.trim()) formData.append("control_healthy", kontrolSaglikli.trim());
      if (kontrolKanser.trim()) formData.append("control_cancer", kontrolKanser.trim());
      if (a1Kose !== "auto") formData.append("a1_corner", a1Kose);

      // ── Gelişmiş (araştırma) ayarları ────────────────────────────────────────────────
      // ⚠️ `sayiya_cevir` dersi: Türkçe klavyede "0,05" yazılır. `parseFloat("0,05")` = 0
      // döner (SESSİZ yanlış değer) — virgül noktaya çevrilmeden okunmaz.
      for (const a of PETRI_AYAR_ALANLARI) {
        const ham = (adv[a.ad] || "").trim();
        if (!ham) continue;                       // boş = varsayılanda kal
        const d = parseFloat(ham.replace(",", "."));
        if (isNaN(d)) { hataGoster({ hata: t("ai.petri.sayiGirin", { etiket: t(a.etiket as never), vars: ayarVarsayilani(a) }), nedenli: true, eksikGirdi: true }); return false; }
        // resize_max için 0 = "küçültme kapalı" (sınır ihlali değil).
        const kapali = a.ad === "resize_max" && d === 0;
        if (!kapali && (d < a.alt || d > a.ust)) {
          hataGoster({ hata: t("ai.petri.aralikDisi", { etiket: t(a.etiket as never), alt: a.alt, ust: a.ust, ham }), nedenli: true, eksikGirdi: true });
          return false;
        }
        formData.append(a.ad, String(d));
      }
      // Denetim KAPATILDIYSA açıkça bildir; açıkken göndermeyiz ki sunucudaki
      // PEMF_AI_PLAUSIBILITY_GUARD kaçış kapağı arayüz tarafından EZİLMESİN.
      if (!denetimAcik) formData.append("plaus_guard", "false");
      if (kosulsuz) formData.append("kosulsuz", "true");  // T3 · Y189 (koşulluda HİÇ gönderilmez = eski istek)
      return true;
  };
  // INC-B-37 (4) R2: "canlı mı" hata kutusunun GİRDİSİ değildir — geçersiz ayar canlıyı durdurunca neden aynı çizimde siliniyordu.
  // Canlıya BASINCA eski kutu kapanır (aşağıdaki düğme); ayar / görüntü değişince de kapanır (girdi).
  const canli = useEmCanli({ endpoint: "/vision/em_petri", dosyaAdi: "petri.jpg", formuDoldur: formAlanlari, onKare: kareGeldi, izin });
  // T3 · Y190 (sahip): bu makinede "Fotoğraf Çek" DOĞRUDAN seçili kabin kamerasından (1920×1080 — kalibrasyonla aynı);
  // dizüstünün kendi kamerası / tarayıcının varsayılanı AÇILMAZ. Telefonda / uzak tarayıcıda cihazın kamerası.
  const takePhoto = () => (canli.kabin ? kabinKaresi.cek() : gorsel.kameradan());

  // Y779 (2): değerlendirme ekrandan bağımsız sürer; dönen ekran gerçek süreyi, bitmişse sonucu bulur.
  const ucus = useGoruntuUcusu(CK, gorsel.gorunuyorMu, hataGoster, setResult);
  const { loading } = ucus;

  const analyze = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    /* istanbul ignore if -- ULASILAMAZ: analiz düğmesi girdi yokken pasif (disabled aynı koşul) — işleyici girdisiz çağrılamaz */
    if (!imageUri) return;
    if (!formAlanlari(new FormData())) return; // geçersiz ayar: uyarı gösterildi, istek GİTMEZ
    const girdi = { uri: imageUri, dosya: imageFile, base64: imageBase64 };
    ucus.baslat(async () => {
      const y = await goruntuGonder(CK, "petri.jpg", girdi, formAlanlari, ["success", "no_detection"]);
      if (y.hata === undefined && y.veri.status === "success") {
        logAiResult(hasta, "Petri Kuyu Analizi", `${y.veri.n_wells} kuyu (${y.veri.n_cancer} kanser)`, { moduleId: "em_petri", inputType: "image", detail: y.veri });
      }
      return { ...y, uri: girdi.uri };
    });
  };

  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: !!imageUri && !canli.isLive, sonucVar: !!result, onPress: analyze });
  const secim = useKameraSecimi();
  const kameraSecimi = canli.kabin ? <KameraSecimKarti secim={secim} kilitli={canli.isLive || canli.aciliyor || kabinKaresi.cekiyor} /> : null;
  const sayfalar = sahneSayfalari(result, imageUri);
  const adlar = kuyuAdlari(result, imageUri);

  return (
    <ModuleWorkspace
      description={t("ai.petri.aciklama")}
      resultFirst={!!result && !canli.isLive}
      actions={emEylemleri(t, phone, {
        ad: "petri", secim, canli, dosyaSec: gorsel.galeriden, cek: takePhoto, cekiyor: kabinKaresi.cekiyor, girdiVar: !!imageUri, loading, degerlendir, locked: useAnalysisLock(),
        canliBas: () => { if (!canli.isLive) analizHatasi.kapat(); void canli.toggle(); },
      })}
      controls={(
        <>
          <KosulSecici kosulsuz={kosulsuz} onDegis={setKosulsuz} kilitli={loading} testID="petri-kosul" />
          {phone ? null : kameraSecimi}
        </>
      )}
      footer={(
        <View style={styles.dikey}>
          {/* GELİŞMİŞ (ARAŞTIRMA) AYARLARI — kapalı başlar; hiçbir alana dokunulmazsa istek
              bugünküyle AYNI gider (boş alan gönderilmez). */}
          <View style={styles.baglantiSatiri}>
            <Button
              variant="link" icon={advAcik ? <ChevronDown /> : <ChevronRight />} expanded={advAcik} onPress={() => setAdvAcik((v) => !v)}
              label={advDegisti ? t("ai.petri.gelismisDegisti") : t("ai.petri.gelismis")} accessibilityLabel={t("ai.petri.gelismisEtiketi")}
            />
          </View>
          {advAcik ? (
            <>
              <Text style={styles.kucuk}>{t("ai.petri.advNotYalnizPlaka")}</Text>
              <ResponsiveGrid minItemWidth={240}>
                <TextField label={t("ai.petri.saglikliKontrol")} placeholder={t("ai.petri.ornekA1D6")} value={kontrolSaglikli} onChangeText={setKontrolSaglikli} autoCapitalize="characters" />
                <TextField label={t("ai.petri.boyaliKontrol")} accessibilityLabel={t("ai.petri.boyaliKontrolEtiketi")} placeholder={t("ai.petri.ornekB2")} value={kontrolKanser} onChangeText={setKontrolKanser} autoCapitalize="characters" />
              </ResponsiveGrid>
              <Text style={styles.kucuk}>{t("ai.petri.kontrolNotu")}</Text>
              <Segmented
                label={t("ai.petri.a1Kose")}
                items={(["auto", "tl", "tr", "br", "bl"] as const).map((k) => ({ key: k, label: a1KoseAdi(k), accessibilityLabel: t("ai.petri.a1KoseSecenek", { secenek: a1KoseAdi(k) }) }))}
                value={a1Kose}
                onChange={setA1Kose}
              />
              <Text style={styles.kucuk}>{t("ai.petri.a1Notu")}</Text>
              <ResponsiveGrid minItemWidth={240}>
                {PETRI_AYAR_ALANLARI.map((a) => (
                  <TextField
                    key={a.ad} label={t(a.etiket as never)} hint={t(a.ipucu as never)} keyboardType="numeric"
                    placeholder={t("ai.petri.varsayilan", { vars: ayarVarsayilani(a) })}
                    value={adv[a.ad] || ""} onChangeText={(v) => setAdv((p) => ({ ...p, [a.ad]: v }))}
                  />
                ))}
              </ResponsiveGrid>
              <CheckRow label={t("ai.petri.denetimAcik")} accessibilityLabel={t("ai.petri.denetimEtiketi")} checked={denetimAcik} onChange={setDenetimAcik} />
              {denetimAcik ? null : <Notice tone="warn" text={t("ai.petri.denetimKapaliUyari")} />}
              <View style={styles.baglantiSatiri}>
                <Button
                  variant="link" icon={<RotateCcw />} label={t("ai.petri.varsayilanlaraDon")} accessibilityLabel={t("ai.petri.varsayilanaDon")}
                  onPress={() => { setAdv({}); setDenetimAcik(true); setKontrolSaglikli(""); setKontrolKanser(""); setA1Kose("auto"); }}
                />
              </View>
            </>
          ) : null}
        </View>
      )}
      side={(
        <ModulYani
          durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} onTekrar={analyze} tekrarOlmaz={!imageUri || canli.isLive}
          girdi={`${imageUri ?? ""}|${JSON.stringify([adv, kontrolSaglikli, kontrolKanser, a1Kose])}`}
          hazirMetni={imageUri ? t("ai.siradaki.fotograf") : null}
          ipuclari={<TipsPanel title={t("ai.petri.ipucuBaslik")} items={[t("ai.petri.ipucuUst"), t("ai.petri.ipucuKenar"), t("ai.petri.ipucuKontrol"), t("ai.petri.plakaNotu")]} />}
        >
          {result ? <PetriSonucu result={result} adli={!!adlar} /> : null}
        </ModulYani>
      )}
    >
      <PermitBox red={izin.red} onKapat={izin.kapat} />
      {/* T3 · Y190: canlı kamera (önizleme + otomatik analiz) — son analiz edilen kare ve sonucu aşağıdaki galeride. */}
      <EmCanliKutusu c={canli} yukseklik={sahneH} />
      <ImageStage
        sayfalar={adlar ? [...sayfalar.slice(0, 1), adlar.sayfa, ...sayfalar.slice(1)] : sayfalar}
        ustKatman={adlar?.katman}
        tavanY={galeriH}
        sifirlaAnahtari={canli.isLive ? "canli" : imageUri}
        testID="petri-sahne"
        bos={canli.isLive ? null : <EmptyStage icon={Grid3x3} title={t("ai.gorsel.bos.petri")} hint={t("ai.gorsel.bos.petriIpucu")} />}
      />
      {!canli.kabin && !canli.isLive && !canli.kameraIzinli ? <IzinNedeni tur="kamera" /> : null}
      {phone ? kameraSecimi : null}
    </ModuleWorkspace>
  );
}

const kuyuAdi = (w: AiWell, i: number): string => String(w.well_id ?? i + 1);

/** Petri sonucu (tasarım s. 97): cümle → sayımlar → plakanın kuyuları → sürüşe esas alınır mı. Kuyuların konumu ve alanı ayrıntıda. */
function PetriSonucu({ result, adli }: { result: AiResult; /** Fotoğrafta kuyuların adı yazar, kanser sınıfındaki çerçevelidir. */ adli: boolean }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const etkin = petriEtkinAyarlari(result, t);
  // ETKİN AYARLAR — istek DEĞİL, boru hattının gerçekten kullandığı değerler. Gevşetilmiş bir eşikle çıkan sonucun "normal" görünmesini
  // engeller (denetim izi); varsayılanla koşulduysa hiçbir şey yazılmaz, arayüz kalabalıklaşmaz.
  const etkinNotu = etkin.length ? <BilgiNotu testID="petri-etkin-ayarlar" metin={t("ai.petri.etkin.baslik", { ayarlar: etkin.join(" · ") })} /> : null;
  // Analizden seansa köprü (Faz 3): bu ekran otonom seans BAŞLATMAZ, yalnız Kontrol → AI Pro'ya geçer ve model kartını ön-seçer.
  const kopru = result.success ? <AiProKopruDugmesi model="petri" /> : null;
  if (result.status === "no_detection" || !result.success) {
    /* Ölçülen saha nedeni (BULGULAR.md): tam kare telefon fotoğrafında kuyucuklar
       640 px'lik model girdisine inince kayboluyor. "Tekrar deneyin" tek başına
       kullanıcıyı aynı sonuca götürüyordu — çıkışı olan bir yönlendirme veriyoruz. */
    return (
      <SonucPaneli sonuc={result} headline={t("ai.petri.plakaYok")} note={t("ai.petri.plakaKipiNotu")} eylemler={kopru}>
        <Text style={styles.metin}>{t("ai.petri.tespitYokMetin")}</Text>
        {etkinNotu}
      </SonucPaneli>
    );
  }
  const piksel = result.method === "pixel";
  const birim = piksel ? "px" : "mm";
  const kuyular = result.wells || [];
  const { count: nWells, nc, n_healthy: saglam, kontrolYanlis, izgaraSupheli, baslik } = petriOzeti(result);
  const eksik = ortakEksikler(kuyular);
  const sinif = (w: AiWell) => (kanserMi(w) ? t("ai.petri.kanser") : t("kontrol.efield.saglikli"));
  const neden = (w: AiWell, ayrac: string) => (Array.isArray(w.cancer_reasons) ? w.cancer_reasons.join(ayrac) : "");
  const gerekce = (w: AiWell) => (neden(w, ", ") ? t("ai.petri.gerekce", { neden: neden(w, ", ") }) : w.n_cancer_pixels != null ? t("ai.petri.gerekceMavi", { n: w.n_cancer_pixels }) : undefined);
  // T3 · Y191b: ızgara hücresi skoru eşiğin altında kalan hücreler — kuyu SAYILMADI (adı + skoru).
  const elenen = Array.isArray(result.plate?.elenen_kuyular) ? result.plate.elenen_kuyular : [];
  return (
    <SonucPaneli
      sonuc={result} headline={baslik} note={!adli ? t("ai.petri.nokta1") : nc > 0 ? t("ai.petri.cerceveNotu") : t("ai.petri.adNotu")} eylemler={kopru}
      details={kuyular.length ? {
        label: t("ai.petri.ayrinti"), testID: "petri-ayrinti",
        content: (
          <View style={styles.dikey}>
            <CountRow items={[{ label: t("ai.sonucTablo.olcek"), value: olcekMetni(result) }]} />
            <FindingList
              testID="petri-kuyular"
              rows={kuyular.map((w, i) => {
                const { value, note } = bolgeDegeri(w, birim, eksik);
                return { key: String(i), labels: [], name: `${kuyuAdi(w, i)} · ${sinif(w)}`, value, note };
              })}
            />
          </View>
        ),
      } : undefined}
    >
      <Text style={styles.metin}>
        {kontrolYanlis ? t("ai.petri.sonuc.kontrolYanlisMetin") : izgaraSupheli ? t("ai.petri.sonuc.izgaraMetin") : piksel ? pikselKipiNotu(t("ai.petri.olcekGirdisi")) : nc > 0 ? t("ai.petri.sonuc.kanserSiniflandi", { count: nc }) : t("ai.petri.sonuc.kanserYok")}
      </Text>
      <CountRow
        testID="petri-ozet"
        items={[{ label: t("ai.petri.kuyu"), value: nWells }, { label: t("ai.petri.kanser"), value: nc }, { label: t("kontrol.efield.saglikli"), value: saglam }]}
      />
      {kuyular.length ? <WellGrid testID="petri-plaka" cells={kuyular.map((w, i) => ({ key: String(i), name: kuyuAdi(w, i), label: sinif(w), flagged: kanserMi(w) }))} /> : null}
      {nc > 0 ? (
        <FindingList testID="petri-kanserli" rows={kuyular.flatMap((w, i) => (kanserMi(w) ? [{ key: String(i), labels: [], name: kuyuAdi(w, i), value: t("ai.petri.kanser"), note: gerekce(w) }] : []))} />
      ) : null}
      {elenen.length ? (
        <BilgiNotu
          testID="petri-elenen-kuyular"
          metin={t("ai.petri.elenenKuyular", { n: elenen.length, esik: ondalikMetni(Number(result.plate?.kuyu_skor_esigi), 2), kuyular: elenen.map((e) => `${e.well_id} (${ondalikMetni(Number(e.skor), 2)})`).join(", ") })}
        />
      ) : null}
      {/* AI-2: hocanın tüketim kontrolleri — pemf_valid / kontrol QC / çekim uyarıları / VARSAYIMLAR (metin backend'den). */}
      <PemfGateBox kapi={result.pemf_kapisi} model="petri" kalibrasyonUyarisi={result.kalibrasyon_uyarisi} />
      <OrtakEksikSatiri {...eksik} piksel={piksel} />
      {etkinNotu}
      {kuyular.length ? (
        <SonucDisaAktar dosyaAdi="petri-kuyular.csv" csv={() => csvMetni(
          [t("ai.disaAktar.sutun.kuyu"), t("ai.disaAktar.sutun.sinif"), ...konumSutunlari(birim), t("ai.disaAktar.sutun.gerekce")],
          kuyular.map((w, i) => [kuyuAdi(w, i), sinif(w), ...bolgeCsv(w), kanserMi(w) ? neden(w, "; ") : ""]),
        )} />
      ) : null}
    </SonucPaneli>
  );
}

/** Sonucu üreten ve varsayılandan ayrılan ayarlar (boru hattının bildirdiği değerlerden). */
function petriEtkinAyarlari({ resize: kucultme, plausibility: denetim, plate: plaka, classification: kontroller }: AiResult, t: TFunction): string[] {
  const parca: string[] = [];
  // T3 · Y191: karşılaştırma TABLODAKİ varsayılanla. Y193: tespit güveni / IoU arayüzden ayarlanmıyor (plaka kipinde YOLO
  // yalnız ipucu) → bu satırda yer almaz.
  const tabloVars = (ad: string) => Number(PETRI_AYAR_ALANLARI.find((a) => a.ad === ad)?.vars);
  if (kucultme?.max) parca.push(t("ai.petri.etkin.kucultme", { a: String(kucultme.from?.[0]), b: String(kucultme.from?.[1]), c: String(kucultme.to?.[0]), d: String(kucultme.to?.[1]) }));
  for (const [k, etiket] of [["circularity_med", t("ai.petri.etkin.dairesellik")], ["conf_med", t("ai.petri.etkin.guven")], ["max_area_frac", t("ai.petri.etkin.alanOrani")]] as const) {
    const [deger, vars] = [denetim?.thresholds?.[k], denetim?.thresholds_default?.[k]];
    if (deger != null && vars != null && Number(deger) !== Number(vars)) parca.push(t("ai.petri.etkin.denetim", { etiket, deger: yerelSayi(Number(deger)) }));
  }
  if (denetim?.guard === "off") parca.push(t("ai.petri.etkin.denetimKapali"));
  const esik = plaka?.kuyu_skor_esigi; // T3 · Y191b
  if (esik != null && Number(esik) !== tabloVars("kuyu_skor_esigi")) parca.push(t("ai.petri.etkin.kuyuSkor", { deger: yerelSayi(Number(esik)) }));
  // BG65: kullanıcının seçtiği köşe ve kontrol kuyucukları da değiştirilmiş ayardır.
  if (plaka?.a1_secildi === true && plaka.a1_corner) parca.push(t("ai.petri.etkin.a1Kose", { kose: a1KoseAdi(plaka.a1_corner) }));
  if (kontroller?.control_healthy?.length) parca.push(t("ai.petri.etkin.saglikliKontrol", { kuyular: kontroller.control_healthy.join(", ") }));
  if (kontroller?.control_cancer?.length) parca.push(t("ai.petri.etkin.boyaliKontrol", { kuyular: kontroller.control_cancer.join(", ") }));
  return parca;
}
type RnaDosyasi = { name: string; uri: string; webFile?: any };
async function rnaDegerlendir(dosya: RnaDosyasi, genler: boolean): Promise<AnalizYaniti> {
  try {
    const formData = new FormData();
    if (Platform.OS === "web" && dosya.webFile) {
      formData.append("file", dosya.webFile, dosya.name);
    } else {
      // Native: CSV'yi base64 oku → csv_base64 alanı. DocumentPicker file:// URI'sini RN
      // multipart doğrudan okuyamadığı için (Ağ hatası); base64 okuma bu sorunu atlar.
      formData.append("csv_base64", await FileSystemLegacy.readAsStringAsync(dosya.uri, { encoding: "base64" as any }));
    }
    if (genler) formData.append("explain", "true");
    return await analizGonder("/rna/kidney", formData);
  } catch (e) {
    // Ham istisna metni DOSYA YOLU / ADI (hasta adı içerebilir) taşıyabiliyor: ayrıntı konsola, kullanıcıya sade mesaj.
    console.error("RNA analizi hatası:", e);
    return { hata: aiHataMesaji(e, i18n.t("ai.rna.basarisiz")) };
  }
}

/**
 * Böbrek RNA Analizi (KIRC) — RNA-seq gen-ekspresyon CSV'sinden böbrek renal clear cell
 * karsinom (KIRC) vs "other" sınıflandırması. Foto DEĞİL — CSV dosya yükleme (expo-document-picker).
 * Backend: POST /api/ai/rna/kidney (MLP-medium ONNX; log2→scaler→top-1000→softmax).
 */
function RnaModule() {
  const { t } = useTranslation();
  const { hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  const [file, setFile] = useState<RnaDosyasi | null>(moduleCache.kidney_rna?.file ?? null);
  const [result, setResult] = useState<AiResult | null>(moduleCache.kidney_rna?.result ?? null);
  // XAI opt-in (plan §KALAN A1): IG top-genler — hasta başına en etkili genler.
  const [isiHaritasi, setIsiHaritasi] = useState(false);
  useEffect(() => { moduleCache.kidney_rna = { result, file }; }, [result, file]);


  const pickCsv = async () => {
    if (Platform.OS === 'web') {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = '.csv,text/csv';
      input.onchange = (e: Event) => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (f) { setFile({ name: f.name, uri: '', webFile: f }); setResult(null); }
      };
      input.click();
    } else {
      const res = await DocumentPicker.getDocumentAsync({
        type: ["text/csv", "text/comma-separated-values", "application/vnd.ms-excel", "*/*"],
        copyToCacheDirectory: true,
      });
      if (!res.canceled && res.assets?.[0]) {
        setFile({ name: res.assets[0].name, uri: res.assets[0].uri });
        setResult(null);
      }
    }
  };

  // Y779 (2): değerlendirme ekrandan bağımsız sürer. Sonuç yalnız BAŞLADIĞI dosya hâlâ seçiliyse gösterilir; kayıt yine yazılır (Y87).
  const ucus = useAnalysisFlight<AnalizYaniti & { girdi: unknown }>("kidney_rna", (y) => {
    if (y.girdi !== file) return;
    if (y.hata !== undefined) hataGoster(y);
    else setResult(y.veri);
  });
  const loading = ucus.bas !== null;

  const analyze = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    /* istanbul ignore if -- ULASILAMAZ: analiz düğmesi girdi yokken pasif (disabled aynı koşul) — işleyici girdisiz çağrılamaz */
    if (!file) return;
    ucus.baslat(async () => {
      const y = await rnaDegerlendir(file, isiHaritasi);
      if (y.hata === undefined) logAiResult(hasta, "Böbrek RNA (KIRC)", `${y.veri.n_patients} örnek`, { moduleId: "kidney_rna", inputType: "csv", detail: y.veri });
      return { ...y, girdi: file };
    });
  };

  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: !!file, sonucVar: !!result, onPress: analyze });
  return (
    <ModuleWorkspace
      description={t("ai.rna.aciklama")}
      resultFirst={!!result}
      actions={[{ label: file ? t("ai.rna.baskaCsv") : t("ai.rna.csvSec"), icon: <FileSpreadsheet />, variant: file ? "secondary" : "primary", onPress: pickCsv }, degerlendir]}
      footer={<CheckRow label={t("ai.rna.genleriGoster")} checked={isiHaritasi} onChange={setIsiHaritasi} />}
      side={(
        <ModulYani
          durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} onTekrar={analyze} tekrarOlmaz={!file} girdi={file}
          hazirMetni={file ? t("ai.siradaki.dosya") : null}
          ipuclari={<TipsPanel title={t("ai.rna.csvBaslik")} items={[t("ai.rna.csvKimlik"), t("ai.rna.csvSatir"), t("ai.rna.csvLab")]} />}
        >
          {result ? <RnaSonucu result={result} /> : null}
        </ModulYani>
      )}
    >
      {file ? <SecilenDosya ad={file.name} /> : <EmptyStage icon={FileSpreadsheet} title={t("ai.gorsel.bos.csv")} hint={t("ai.gorsel.bos.csvIpucu")} />}
      {result ? <RnaTablosu result={result} /> : null}
    </ModuleWorkspace>
  );
}

/** Görüntüsü olmayan girdinin adı. */
function SecilenDosya({ ad }: { ad: string }) {
  const styles = useDesignStyles(createStyles);
  return (
    <View style={styles.dosya}>
      <FileSpreadsheet color={colors.textSecondary} size={styles.simge.width} />
      <Text style={styles.dosyaAdi}>{ad}</Text>
    </View>
  );
}

/** Tasarım s. 105: kaç örnekte KIRC işareti var. */
function RnaSonucu({ result }: { result: AiResult }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { kirc, n_patients, baslik } = rnaOzeti(result);
  return (
    <SonucPaneli sonuc={result} headline={baslik} note={t("ai.rna.nokta2")}>
      <Text style={styles.metin}>{kirc > 0 ? t("ai.rna.sonuc.kircVarMetin") : t("ai.rna.sonuc.kircYokMetin")}</Text>
      <CountRow items={[{ label: t("ai.rna.hastaSayisi"), value: n_patients }]} />
      {result.xai_error ? <BilgiNotu testID="xai-uretilemedi" metin={result.xai_error} /> : null}
    </SonucPaneli>
  );
}

type RnaGenleri = { patient_id: string; top_genes?: { gene: string; attribution: number }[] };

/** Her örnek bir satır: sonucu, olasılığı, güveni; istenmişse kararını sürükleyen genler altında. */
function RnaTablosu({ result }: { result: AiResult }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const xai = result.xai as unknown;
  const genler = Array.isArray(xai) ? (xai as RnaGenleri[]) : [];
  return (
    <SampleTable
      testID="rna-tablo"
      columns={[t("ai.rna.sutun.ornek"), t("ai.ortak.sonuc"), t("ai.rna.kircOlasiligi"), t("ai.rna.guven")]}
      rows={(result.predictions || []).map((p, i) => {
        const kirc = p.prediction === "KIRC";
        const surukleyen = genler.find((x) => x.patient_id === p.patient_id)?.top_genes ?? [];
        return {
          key: String(i),
          name: p.patient_id ?? "—",
          verdict: kirc ? { label: t("ai.rna.kircIsareti"), tone: "warn" as const, icon: <TriangleAlert /> } : { label: t("ai.rna.kircDegil"), tone: "good" as const, icon: <Check /> },
          values: [p.prob_KIRC == null ? "—" : yuzdeMetni(Number(p.prob_KIRC)), yuzdeMetni(Number(p.confidence))],
          extra: surukleyen.length ? (
            // Sahip 2026-09-12: genler iki satıra sığmayınca devamı üç noktanın arkasında kalıyordu.
            <ExpandableText style={styles.kucuk} satir={2} testID="xai-genler">
              {t("ai.rna.surukleyenGenler", { genler: attributionText(t, surukleyen.slice(0, 5).map((g) => ({ name: g.gene, attribution: g.attribution }))) })}
            </ExpandableText>
          ) : null,
        };
      })}
    />
  );
}

/** BG57: sonuç kaç girilen değere dayanıyor (sunucunun saydığı). Eski sunucu saymaz → satır yok. */
function ckdDayanagi(r: AiResult): string[] {
  const { filled_fields: dolu, total_fields: toplam } = r;
  if (dolu == null || toplam == null) return [];
  return [dolu >= toplam ? i18n.t("ai.ckd.noktaTam", { toplam }) : i18n.t("ai.ckd.noktaDolu", { dolu, toplam })];
}

/**
 * Böbrek Hastalığı Analizi (UCI-CKD) — 24 klinik değerden kronik böbrek hastalığı tahmini.
 * Foto/CSV DEĞİL — FORM girişi (kedi DiseaseModule deseni). Eksik alanlar backend'de impute
 * edilir. Backend: POST /api/ai/disease/kidney (ExtraTrees ONNX, EXE'ye gömülü).
 */
function KidneyDiseaseModule() {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { phone } = useDesign();
  const cekince = useCekince();
  const { hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  const [result, setResult] = useState<AiResult | null>(moduleCache.kidney_disease?.result ?? null);
  const [num, setNum] = useState<Record<string, string>>(moduleCache.kidney_disease?.num ?? {});
  const [cat, setCat] = useState<Record<string, string | undefined>>(moduleCache.kidney_disease?.cat ?? {});
  useEffect(() => { moduleCache.kidney_disease = { result, num, cat }; }, [result, num, cat]);

  // Y779 (2): değerlendirme ekrandan bağımsız sürer; dönen ekran gerçek süreyi, bitmişse sonucu bulur.
  const ucus = useAnalysisFlight<AnalizYaniti>("kidney_disease", (y) => {
    if (y.hata !== undefined) hataGoster(y);
    else setResult(y.veri);
  });
  const loading = ucus.bas !== null;

  const analyze = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    setResult(null);
    const payload: any = {};
    CKD_NUMERIC.forEach(({ k }) => {
      const ham = (num[k] || "").trim();
      if (!ham) return;
      const v = formSayisi(ham);
      payload[k] = Number.isFinite(v) ? v : ham; // BG57: sayı olmayan değer atılmaz; sunucu hangi kutu olduğunu söyler
    });
    CKD_CATEGORICAL.forEach(({ k }) => { if (cat[k]) payload[k] = cat[k]; });
    // B5 (2026-09-03): GÖNDERİM ÖNCESİ eyleme dönük ön-kontrol — ai/clinical_min.py
    // (CKD_MIN_ALAN=6 / CKD_CEKIRDEK {sc,bu,sg,al,hemo}) ile hizalı; sunucu 422 kapısı NİHAİ.
    // Eskiden yalnız bulgu düğmeleriyle basınca sunucu 422 dönüyor, UI bunu jenerik
    // "Analiz sırasında hata oluştu."a çeviriyordu → operatör "ne seçersem seçeyim çalışmıyor" görüyordu.
    const onKontrol = ckdOnKontrol(payload, (k) => ckdEtiket(k));
    if (onKontrol) { hataGoster({ hata: onKontrol, nedenli: true, eksikGirdi: true }); return; }
    ucus.baslat(async () => {
      // Sunucunun gerekçesi (422: hangi alan / 500: model) KALICI kutuda durur. ⚠️ `silent: true` KULLANMA — apiClient'ın zaman aşımı
      // bildirimi ("ilk analiz model yüklemesi nedeniyle uzun sürebilir") korunmalı (2026-08-12 "analiz boş döndü" dersi).
      const genel = i18n.t("ai.ckd.tamamlanamadi");
      let ret: AnalizHatasi | null = null;
      // Sunum-katmanı XAI (2026-08-26): SHAP top-özellikler — hata/eski-backend'de alan gelmez, satır gizlenir (backend zarif düşüşü).
      const res = await apiPost<any>("/ai/disease/kidney", { ...payload, explain: true }, null, {
        timeoutMs: AI_TIMEOUT_MS, job: ANALYSIS_JOB, gerekceyiCagiranGosterir: true, onHttpError: (_durum, _detay, _govde, error) => { ret = sunucuHatasi(error, genel); },
      });
      if (res?.status !== "success") return ret ?? yanitsizHata(genel);
      const veri = { ...res, xai: girilenEtkenler(res.xai, Object.keys(payload)) }; // YENİ-A8: girilmeyen değer (yerine ortalama gider) etken sayılmaz
      logAiResult(hasta, "Böbrek Hastalığı (CKD)", `${trValue(res.label)} %${res.prob_pct}`, { moduleId: "kidney_disease", inputType: "clinical", detail: veri, confidence: res.prob_pct != null ? res.prob_pct / 100 : undefined });
      return { veri };
    });
  };

  const dolu = CKD_NUMERIC.filter(({ k }) => (num[k] || "").trim()).length + CKD_CATEGORICAL.filter(({ k }) => cat[k]).length;
  const cekirdekVar = CKD_CEKIRDEK.some((k) => (num[k] || "").trim());
  const hazir = dolu >= CKD_MIN_ALAN && cekirdekVar;
  // Düğme eksik alanla da basılabilir: basınca neyin eksik olduğu söylenir (B5).
  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir, sonucVar: !!result, onPress: analyze });
  const durumPaneli = (
    <Panel
      title={t("ai.modul.bobrekHastaligi.ad")}
      footer={(
        <View style={styles.altlik}>
          <Button {...degerlendir} disabled={false} block />
          {hazir ? null : (
            <View style={styles.durum}>
              <Info color={colors.textSecondary} size={styles.bilgiSimge.width} />
              <Text style={styles.durumMetni}>{dolu < CKD_MIN_ALAN ? t("ai.ckd.onceAlan", { count: CKD_MIN_ALAN }) : t("ai.ckd.onceCekirdek")}</Text>
            </View>
          )}
          {result ? null : <BilgiNotu metin={cekince} />}
        </View>
      )}
    >
      <Text style={styles.metin}>{t("ai.ckd.aciklama")}</Text>
      <View>
        <ValueRow label={t("ai.ckd.doluAlan")} value={`${dolu} / ${CKD_NUMERIC.length + CKD_CATEGORICAL.length}`} testID="ckd-dolu-alan" />
        <ValueRow label={t("ai.ckd.enAzGereken")} value={t("ai.ckd.alanSayisi", { count: CKD_MIN_ALAN })} />
      </View>
      <BilgiNotu metin={t("ai.ckd.cekirdekNotu")} />
    </Panel>
  );
  return (
    <Page
      sideFirst={!!result}
      side={(
        <>
          <ModulYani durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} onTekrar={analyze} girdi={JSON.stringify([num, cat])} ipuclari={phone ? null : durumPaneli}>
            {result ? <CkdSonucu result={result} /> : null}
          </ModulYani>
          {result && !phone ? durumPaneli : null}
        </>
      )}
    >
      <Panel>
        <Section title={t("ai.ckd.laboratuvar")}>
          <ResponsiveGrid minItemWidth={150} sutunSecenekleri={[1, 2, 3, 5]}>
            {CKD_NUMERIC.map(({ k, label, ornek }) => (
              <TextField
                key={k} label={t(label as never)} accessibilityLabel={t(label as never)} keyboardType="numeric"
                placeholder={t("ai.ckd.ornek", { deger: i18n.language === "en" ? ornek : ornek.replace(".", ",") })}
                value={num[k] || ""} onChangeText={(v) => setNum((s) => ({ ...s, [k]: v }))}
              />
            ))}
          </ResponsiveGrid>
        </Section>
        <Section title={t("ai.ckd.bulgular")}>
          <ResponsiveGrid minItemWidth={300} sutunSecenekleri={[1, 2]}>
            {CKD_CATEGORICAL.map(({ k, label, opts }) => (
              <View key={k} style={styles.bulgu}>
                <Text style={styles.bulguAdi}>{t(label as never)}</Text>
                <View style={styles.bulguSecimi}>
                  <Segmented
                    block
                    accessibilityLabel={t(label as never)}
                    items={opts.map(([val, ad]) => ({ key: val, label: t(ad as never), accessibilityLabel: `${t(label as never)}: ${t(ad as never)}` }))}
                    value={cat[k] ?? null}
                    // Seçili seçeneğe yeniden dokunmak alanı boşaltır.
                    onChange={(val) => setCat((s) => ({ ...s, [k]: s[k] === val ? undefined : val }))}
                  />
                </View>
              </View>
            ))}
          </ResponsiveGrid>
        </Section>
      </Panel>
      {phone ? durumPaneli : null}
    </Page>
  );
}

/** Böbrek hastalığı sonucu: hüküm → olasılık → neye dayandığı. */
function CkdSonucu({ result }: { result: AiResult }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const hasta = result.label === "ckd";
  const pct = result.prob_pct;
  return (
    <SonucPaneli
      sonuc={result} headline={ckdBasligi(result)}
      note={[...ckdDayanagi(result), t("ai.ckd.nokta2")].join(" ")}
    >
      <Text style={styles.metin}>{hasta ? t("ai.ckd.sonuc.ckdMetin", { pct }) : t("ai.ckd.sonuc.dusukMetin", { pct })}</Text>
      {pct == null ? null : <ProbabilityBars testID="ckd-olasilik" items={[{ key: "ckd", label: t("ai.ckd.olasilik"), value: pct / 100, text: t("ai.ortak.yuzde", { deger: pct }), strong: true }]} />}
      <XaiSatiri xai={result.xai ?? null} etiketle={ckdEtiket} />
      {result.model ? <Text style={styles.kucuk}>{t("ai.ckd.model", { ad: result.model })}</Text> : null}
    </SonucPaneli>
  );
}

/** Ses sınıfı kimliği → katalog ANAHTARI (gösterimde `sesSinifAdi` çevirir; bilinmeyen sınıf HAM). */
const CATSOUND_ANAHTARI: Record<string, string> = {
  Angry: "ai.ses.sinif.kizgin",
  Defence: "ai.ses.sinif.savunma",
  Fighting: "ai.ses.sinif.kavga",
  Happy: "ai.ses.sinif.mutlu",
  HuntingMind: "ai.ses.sinif.avModu",
  Mating: "ai.ses.sinif.ciftlesme",
  MotherCall: "ai.ses.sinif.anneCagrisi",
  Paining: "ai.ses.sinif.agri",
  Resting: "ai.ses.sinif.dinlenme",
  Warning: "ai.ses.sinif.uyari",
};
const sesSinifAdi = (sinif: string): string => {
  const k = CATSOUND_ANAHTARI[sinif];
  return k ? i18n.t(k as never) : sinif;
};

/**
 * Kedi Sesi Analizi — miyavdan 10 sınıf duygu/durum (Angry..Warning). Foto/CSV/form DEĞİL — SES.
 * Mikrofonla kaydet (expo-av) VEYA ses dosyası yükle (expo-document-picker). Backend:
 * POST /api/ai/sound/cat (ffmpeg→WAV→librosa mel→EfficientNet_Lite0 ONNX).
 */
function CatSoundModule() {
  const { t } = useTranslation();
  const { phone } = useDesign();
  const { hataGoster, anlikToast, analizHatasi } = useAnalizHatasi();  // UX-067
  const kisaKayit = useKisaKayit("cat_sound_sn");
  const [audioUri, setAudioUri] = useState<string | null>(moduleCache.cat_sound?.audioUri ?? null);
  const [fileName, setFileName] = useState<string>(moduleCache.cat_sound?.fileName ?? "");
  const [webFile, setWebFile] = useState<any>(moduleCache.cat_sound?.webFile ?? null);
  /** Sunum-katmanı XAI (Faz 2): opt-in mel ısı haritası (Grad-CAM — pahalı, otomatik değil). */
  const [isiHaritasi, setIsiHaritasi] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);
  const [result, setResult] = useState<AiResult | null>(moduleCache.cat_sound?.result ?? null);
  // BG38 (hekim eşi): değerlendirme ekrandan bağımsız sürer. Sonuç yalnız BAŞLADIĞI ses hâlâ seçiliyse gösterilir; kayıt yine yazılır (Y87).
  const girdi = webFile ?? audioUri;
  const ucus = useAnalysisFlight<EvYaniti & { girdi: unknown }>("cat_sound", (y) => {
    if (y.girdi !== girdi) return;
    if (y.hata !== undefined) hataGoster(y);
    else setResult(y.veri);
  });
  const loading = ucus.bas !== null;
  useEffect(() => { moduleCache.cat_sound = { result, audioUri, fileName, webFile }; }, [result, audioUri, fileName, webFile]);

  const izin = useIzinRed();  // UX-102
  const startRecording = async () => {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) { izin.reddet("mikrofon"); return; }
      izin.kapat();
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      kisaKayit.yeniSes();
      setIsRecording(true); setResult(null); setAudioUri(null); setWebFile(null);
    } catch (e) {
      anlikToast(t("ai.ses.kayitBaslatilamadi"), "error");
    }
  };

  const stopRecording = async () => {
    setIsRecording(false);
    kisaKayit.kayitBitti();
    try {
      await recorder.stop();
      const uri = recorder.uri;
      setAudioUri(uri || null); setFileName("kayıt.m4a");
    } catch (e) {
      anlikToast(t("ai.ses.kayitDurdurulamadi"), "error");
    }
  };

  const pickAudio = async () => {
    if (Platform.OS === 'web') {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = 'audio/*';
      input.onchange = (e: Event) => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (f) { kisaKayit.yeniSes(); setWebFile(f); setFileName(f.name); setAudioUri("web"); setResult(null); }
      };
      input.click();
    } else {
      const res = await DocumentPicker.getDocumentAsync({ type: ["audio/*"], copyToCacheDirectory: true });
      if (!res.canceled && res.assets?.[0]) {
        kisaKayit.yeniSes();
        setAudioUri(res.assets[0].uri); setFileName(res.assets[0].name); setWebFile(null); setResult(null);
      }
    }
  };

  const analyze = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    /* istanbul ignore if -- ULASILAMAZ: analiz düğmesi girdi yokken pasif (disabled aynı koşul) — işleyici girdisiz çağrılamaz */
    if (!audioUri) return;
    const ses = { webFile, uri: audioUri, fileName };
    ucus.baslat(async (sinyal) => ({ girdi, ...(await sesiDegerlendir(ses, hasta, sinyal, isiHaritasi)) }));
  };

  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: !!audioUri && !isRecording, sonucVar: !!result, onPress: analyze });
  // Ses yokken ve kaydederken düğmeler alanın içindedir (tasarım s. 54); ses gelince başlığa çıkar.
  const alanda = isRecording || !audioUri;
  const kaynakDugmeleri: ButtonProps[] = isRecording
    ? [{ label: t("ai.ses.durdur"), icon: <StopSquare />, onPress: stopRecording }]
    : [
        { label: t("ai.ses.kaydet"), icon: <Mic />, variant: audioUri ? "secondary" : "primary", onPress: startRecording },
        { label: t("ai.ses.sesYukle"), icon: <FileUp />, variant: "secondary", onPress: pickAudio },
      ];
  return (
    <ModuleWorkspace
      description={t("ai.ses.modulAciklama")}
      resultFirst={!!result}
      actions={[...(alanda ? [] : kaynakDugmeleri), degerlendir]}
      footer={<CheckRow label={t("ai.ses.melGoster")} accessibilityLabel={t("ai.ses.melEtiketi")} checked={isiHaritasi} onChange={setIsiHaritasi} />}
      below={result ? <IsiHaritasi result={result} etiket={t("ai.ses.melIsiHaritasi")} /> : null}
      side={(
        <>
          {result ? kisaKayit.uyari : null}
          <ModulYani
            durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} onTekrar={analyze} tekrarOlmaz={!audioUri || isRecording} girdi={girdi}
            hazirMetni={audioUri ? t("ai.siradaki.ses") : null}
            ipuclari={<TipsPanel title={t("ai.ses.ipuclariBaslik")} items={[t("ai.ses.ipucuKayit"), t("ai.ses.ipucuNet"), t("ai.ses.ipucuDosya")]} />}
          >
            {result ? <SesSonucu result={result} /> : null}
          </ModulYani>
        </>
      )}
    >
      <PermitBox red={izin.red} onKapat={izin.kapat} />
      <SesAlani kaydediyor={isRecording} kaynak={girdi} ad={fileName} bosBaslik={t("ai.ses.sesSecilmedi")} bosIpucu={t("ai.ses.kayitIpucu")} sureOkundu={kisaKayit.sureOkundu}>
        {alanda ? kaynakDugmeleri.map((d) => <Button key={d.label} {...d} block={phone} />) : null}
      </SesAlani>
      {isRecording ? null : <IzinNedeni tur="mikrofon" />}
    </ModuleWorkspace>
  );
}

/** Kedi sesi sonucu (tasarım s. 55): durum → ne demek → en olası üç durum. */
function SesSonucu({ result }: { result: AiResult }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const sinif = result.top_1_class ?? "";
  const { title, text } = soundAdvice(sinif);
  const netDegil = sesNetDegil(result);
  return (
    <SonucPaneli sonuc={result} headline={netDegil ? t("ai.ses.netDegil") : title} note={t("ai.ses.onDegerlendirme")}>
      {/* D6.23 (B-6.31): sunucu belirsizliği `guvenilir` ile taşır — ev sahibi kartı gibi hekim modülü de zayıf sonucu kesin bulgu
          gibi sunmaz (reddetmez: gerçek ağrı kaydı da düşük güvende olabilir; sahip kararı 2026-08-15). */}
      {result.guvenilir === false ? <Notice tone="warn" text={t("ai.ses.guvenilirDegil")} testID="ses-guvenilir-degil" /> : null}
      {/* UX-016: güvenilmez seste (ağrı sınıfı DIŞINDA) yorum + olasılık çubukları gösterilmez — yalnız "net değil" uyarısı */}
      {netDegil ? null : (
        <>
          <Text style={styles.metin}>{text}</Text>
          <ProbabilityBars
            testID="ses-olasiliklar" title={t("ai.ses.enOlasi3")}
            items={(result.top_k || []).map((k, i) => ({ key: k.class, label: sesSinifAdi(k.class), value: k.prob || 0, text: yuzdeMetni(k.prob || 0), strong: i === 0 }))}
          />
        </>
      )}
    </SonucPaneli>
  );
}

/** CT sınıf kimliği → katalog ANAHTARI (gösterimde `ctSinifAdi` çevirir; bilinmeyen sınıf HAM). */
const CT_ANAHTARI: Record<string, string> = { "Kidney Stone": "ai.ct.sinif.tas", "Kidney": "ai.ct.sinif.bobrek", "Kidney Cyst": "ai.ct.sinif.kist" };
const ctSinifAdi = (ad: string): string => {
  const k = CT_ANAHTARI[ad];
  return k ? i18n.t(k as never) : ad;
};

/**
 * Böbrek CT Analizi — CT görüntüsünde YOLOv8s ile taş/böbrek/kist tespiti (3 sınıf).
 * Backend: POST /api/ai/vision/kidney_ct → annotated görsel + sınıf sayıları + tespit listesi.
 */
function KidneyCTModule() {
  const { t } = useTranslation();
  // Galeri ASIL okuma yuzeyi: daha yuksek tavan, AYNI responsive oran (bkz. useGaleriYuksekligi).
  const galeriH = useGaleriYuksekligi();
  const { hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  const CK = "/vision/kidney_ct";
  const [imageUri, setImageUri] = useState<string | null>(visionCache[CK]?.imageUri ?? null);
  const [imageBase64, setImageBase64] = useState<string | null>(visionCache[CK]?.imageBase64 ?? null);
  const [imageFile, setImageFile] = useState<any>(null);
  const [result, setResult] = useState<AiResult | null>(visionCache[CK]?.result ?? null);
  // XAI opt-in (plan §KALAN A1): backend explain'i destekliyordu, düğme yoktu.
  const [isiHaritasi, setIsiHaritasi] = useState(false);

  useEffect(() => { visionCache[CK] = { imageUri, imageBase64, result }; }, [imageUri, imageBase64, result]);

  const gorsel = useImagePick({
    modul: CK, gorunen: imageUri,
    baslarken: () => {
      if (imageUri && imageUri.startsWith("blob:")) URL.revokeObjectURL(imageUri);
      setImageUri(null); setImageBase64(null); setImageFile(null); setResult(null);
    },
    secildi: (g) => { setImageFile(g.file); setImageBase64(g.base64); setImageUri(g.uri); },
  });

  // Y779 (2): değerlendirme ekrandan bağımsız sürer; dönen ekran gerçek süreyi, bitmişse sonucu bulur.
  const ucus = useGoruntuUcusu(CK, gorsel.gorunuyorMu, hataGoster, setResult);
  const { loading } = ucus;

  const analyze = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    /* istanbul ignore if -- ULASILAMAZ: analiz düğmesi girdi yokken pasif (disabled aynı koşul) — işleyici girdisiz çağrılamaz */
    if (!imageUri) return;
    const girdi = { uri: imageUri, dosya: imageFile, base64: imageBase64 };
    ucus.baslat(async () => {
      const y = await goruntuGonder(CK, "ct.jpg", girdi, (f) => { if (isiHaritasi) f.append("explain", "true"); });
      if (y.hata === undefined) {
        const c = y.veri.class_counts || {};
        logAiResult(hasta, "Böbrek CT", `${y.veri.n_detections} tespit (taş:${c["Kidney Stone"] ?? 0} kist:${c["Kidney Cyst"] ?? 0})`, { moduleId: "kidney_ct", inputType: "image", detail: y.veri });
      }
      return { ...y, uri: girdi.uri };
    });
  };

  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: !!imageUri, sonucVar: !!result, onPress: analyze });
  return (
    <ModuleWorkspace
      description={t("ai.ct.aciklama")}
      resultFirst={!!result}
      actions={[{ label: galeriEtiketi(), icon: <ImageIcon />, variant: imageUri ? "secondary" : "primary", onPress: gorsel.galeriden }, degerlendir]}
      footer={<CheckRow label={t("ai.ct.isiHaritasiUret")} checked={isiHaritasi} onChange={setIsiHaritasi} />}
      below={result ? <IsiHaritasi result={result} etiket={t("ai.ct.isiHaritasi")} not={result.detections?.length ? t("ai.ct.isiHaritasiNot") : tespitYokHaritaNotu()} /> : null}
      side={(
        <ModulYani
          durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} onTekrar={analyze} tekrarOlmaz={!imageUri} girdi={imageUri}
          hazirMetni={imageUri ? t("ai.siradaki.goruntu") : null}
          ipuclari={<TipsPanel title={t("ai.ct.ipucuBaslik")} items={[t("ai.ct.ipucuNet"), t("ai.ct.ipucuKesit")]} />}
        >
          {result ? <CtSonucu result={result} /> : null}
        </ModulYani>
      )}
    >
      {/* ⚠️ ÇOK PANELLİ GALERİ (ADIM 4). Eskiden burada şu ternary vardı:
            `uri: result?.image_base64 ? 'data:…' : imageUri`
          → sonuç gelir gelmez kullanıcının GİRDİSİ ekrandan siliniyordu; üstelik gösterilen tek
          şey okunmaz `07_combined` mozaiğiydi (panel başına ~81 px). Artık backend'in ürettiği
          7 panel de gezilebilir ve girdi bir çip uzaklıkta. */}
      <ImageStage
        sayfalar={sahneSayfalari(result, imageUri)}
        tavanY={galeriH}
        sifirlaAnahtari={imageUri}
        testID="kidneyct-sahne"
        ustKatman={numaraliSatirlar(result)}
        bos={<EmptyStage icon={ScanLine} title={t("ai.gorsel.bos.ct")} hint={t("ai.gorsel.bos.dosyaIpucu")} />}
      />
    </ModuleWorkspace>
  );
}

/** Böbrek CT sonucu (tasarım s. 101): bulgu → güven → görüntüdeki numaralarla bölgeler → aranıp bulunmayanlar. */
function CtSonucu({ result }: { result: AiResult }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const { tas, kist, doku, dusukGuven, baslik } = ctOzeti(result);
  const tespitler = result.detections || [];
  // Aynı sınıftan birden çok tespit görüntüdeki yatay konumuyla ayrılır (hangi böbrek olduğu görünsün).
  const orta = (d: AiDetection) => ((d.bbox_xyxy?.[0] ?? 0) + (d.bbox_xyxy?.[2] ?? 0)) / 2;
  const adi = (d: AiDetection) => {
    const ayni = tespitler.filter((x) => x.class_name === d.class_name);
    const ad = ctSinifAdi(d.class_name);
    return ayni.length < 2 ? ad : t("ai.ct.soldanSira", { ad, sira: ayni.sort((a, b) => orta(a) - orta(b)).indexOf(d) + 1 });
  };
  const numarali = !!readFindings(result.image_findings);
  const satirlar: FindingRow[] = tespitler.map((d, i) => {
    const yuzde = yuzdeMetni(d.conf || 0);
    return { key: String(i), labels: numarali ? [String(i + 1)] : [], name: adi(d), value: ctDusukGuvenli(d) ? t("ai.ct.dusuk", { yuzde }) : yuzde };
  });
  // D6.23 (B-6.32): böbrek dokusu görülmediyse model taş / kist YOKLUĞUNU söyleyemez.
  if (doku > 0) {
    if (!tas) satirlar.push({ key: "tasYok", labels: [], name: ctSinifAdi("Kidney Stone"), value: t("ai.ct.yok") });
    if (!kist) satirlar.push({ key: "kistYok", labels: [], name: ctSinifAdi("Kidney Cyst"), value: t("ai.ct.yok") });
  }
  return (
    <SonucPaneli
      sonuc={result} partIDs={{ headline: "ct-bulgu" }}
      headline={baslik}
      note={tespitler.length ? t("ai.ct.guvenNotu") : undefined}
    >
      {dusukGuven ? <Text style={styles.metin}>{t("ai.ct.dusukGuven")}</Text> : null}
      {doku || tas || kist ? null : <Text style={styles.metin}>{t("ai.ct.bulguDegerlendirilemedi")}</Text>}
      {satirlar.length ? <FindingList testID="ct-tespitler" rows={satirlar} /> : null}
    </SonucPaneli>
  );
}

/**
 * Böbrek Histopatoloji Analizi — doku (biyopsi) görüntüsünde V22-KMC-ClassicTrio ensemble ile
 * grade0–grade4 derece sınıflandırması. Backend: POST /api/ai/vision/histopath → grade + top-k +
 * olasılıklar (sınıflandırıcı, detektör değil → overlay yok, orijinal görüntü gösterilir).
 */
function HistopathModule() {
  const { t } = useTranslation();
  const galeriH = useGaleriYuksekligi();
  const { hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  const CK = "/vision/histopath";
  const [imageUri, setImageUri] = useState<string | null>(visionCache[CK]?.imageUri ?? null);
  const [imageBase64, setImageBase64] = useState<string | null>(visionCache[CK]?.imageBase64 ?? null);
  const [imageFile, setImageFile] = useState<any>(null);
  const [result, setResult] = useState<AiResult | null>(visionCache[CK]?.result ?? null);
  // XAI opt-in (plan §KALAN A1): ensemble HiRes-CAM + kararsızlık; CPU'da DAKİKALAR.
  const [isiHaritasi, setIsiHaritasi] = useState(false);

  useEffect(() => { visionCache[CK] = { imageUri, imageBase64, result }; }, [imageUri, imageBase64, result]);

  const gorsel = useImagePick({
    modul: CK, gorunen: imageUri,
    baslarken: () => {
      if (imageUri && imageUri.startsWith("blob:")) URL.revokeObjectURL(imageUri);
      setImageUri(null); setImageBase64(null); setImageFile(null); setResult(null);
    },
    secildi: (g) => { setImageFile(g.file); setImageBase64(g.base64); setImageUri(g.uri); },
  });

  // Y779 (2): değerlendirme ekrandan bağımsız sürer; dönen ekran gerçek süreyi, bitmişse sonucu bulur.
  const ucus = useGoruntuUcusu(CK, gorsel.gorunuyorMu, hataGoster, setResult);
  const { loading } = ucus;

  const analyze = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    /* istanbul ignore if -- ULASILAMAZ: analiz düğmesi girdi yokken pasif (disabled aynı koşul) — işleyici girdisiz çağrılamaz */
    if (!imageUri) return;
    const girdi = { uri: imageUri, dosya: imageFile, base64: imageBase64 };
    ucus.baslat(async () => {
      const y = await goruntuGonder(CK, "histo.jpg", girdi, (f) => { if (isiHaritasi) f.append("explain", "true"); });
      if (y.hata === undefined) {
        logAiResult(hasta, "Böbrek Patoloji", `${trValue(y.veri.top_1_class)} %${Math.round((y.veri.top_1_prob || 0) * 100)}`, { moduleId: "histopath", inputType: "image", detail: y.veri, confidence: y.veri.top_1_prob });
      }
      return { ...y, uri: girdi.uri };
    });
  };

  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: !!imageUri, sonucVar: !!result, onPress: analyze });
  return (
    <ModuleWorkspace
      description={t("ai.patoloji.aciklama")}
      resultFirst={!!result}
      actions={[{ label: galeriEtiketi(), icon: <ImageIcon />, variant: imageUri ? "secondary" : "primary", onPress: gorsel.galeriden }, degerlendir]}
      footer={<CheckRow label={t("ai.patoloji.isiHaritasiUret")} checked={isiHaritasi} onChange={setIsiHaritasi} />}
      below={result ? (
        <>
          <IsiHaritasi result={result} etiket={t("ai.patoloji.konsensusEtiketi")} not={t("ai.patoloji.konsensusNot")} />
          {result.xai_disagreement_base64 ? (
            <XaiIsiHaritasi base64={result.xai_disagreement_base64} etiket={t("ai.patoloji.kararsizlikEtiketi")} testID="xai-kararsizlik-haritasi" not={t("ai.patoloji.kararsizlikNot")} />
          ) : null}
        </>
      ) : null}
      side={(
        <ModulYani
          durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} uzun={isiHaritasi} modelMetni={t("ai.patoloji.modelHazirlaniyor")} onTekrar={analyze} tekrarOlmaz={!imageUri} girdi={imageUri}
          hazirMetni={imageUri ? t("ai.siradaki.goruntu") : null}
          ipuclari={<TipsPanel title={t("ai.patoloji.ipucuBaslik")} items={[t("ai.patoloji.ipucuNet"), t("ai.patoloji.ipucuDerece")]} />}
        >
          {result ? <PatolojiSonucu result={result} /> : null}
        </ModulYani>
      )}
    >
      {/* Sınıflandırıcı görüntüye bir şey çizmez → tek sayfa (Girdi); büyütme ve tam ekran öteki modüllerle aynı. */}
      <ImageStage
        sayfalar={sahneSayfalari(result, imageUri)}
        tavanY={galeriH}
        sifirlaAnahtari={imageUri}
        testID="histopath-sahne"
        bos={<EmptyStage icon={Microscope} title={t("ai.gorsel.bos.doku")} hint={t("ai.gorsel.bos.dosyaIpucu")} />}
      />
    </ModuleWorkspace>
  );
}

/** Patoloji sonucu (tasarım s. 103): derece, altında beş derecenin olasılığı derece sırasıyla. */
function PatolojiSonucu({ result }: { result: AiResult }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const derece = result.top_1_class ?? "";
  return (
    <SonucPaneli sonuc={result} headline={dereceAdi(derece)} note={t("ai.patoloji.guvenNotu")}>
      <Text style={styles.ikincil}>{t("ai.patoloji.tahmin", { yuzde: yuzdeMetni(result.top_1_prob || 0) })}</Text>
      {gradeUncertain(result.top_1_prob || 0) ? <Notice tone="warn" text={t("ai.patoloji.guvenDusuk")} testID="patoloji-guven-dusuk" /> : null}
      <ProbabilityBars
        testID="patoloji-dereceler"
        items={[...(result.top_k || [])].sort((a, b) => a.class.localeCompare(b.class)).map((k) => ({ key: k.class, label: dereceAdi(k.class), value: k.prob || 0, text: yuzdeMetni(k.prob || 0), strong: k.class === derece }))}
      />
    </SonucPaneli>
  );
}

/** Organ kimliği → katalog ANAHTARI (gösterimde `organAdi` çevirir; bilinmeyen kimlik HAM). */
const ORGAN_ANAHTARI: Record<string, string> = {
  mide: "ai.organ.ad.mide",
  bobrek: "ai.organ.ad.bobrek",
  karaciger: "ai.organ.ad.karaciger",
  mesane: "ai.organ.ad.mesane",
  pankreas: "ai.organ.ad.pankreas",
  bagirsak: "ai.organ.ad.bagirsak",
  kalp: "ai.organ.ad.kalp",
  dalak: "ai.organ.ad.dalak",
  akciger_sag: "ai.organ.ad.akciger_sag",
  akciger_sol: "ai.organ.ad.akciger_sol",
};
const organAdi = (organ: string): string => {
  const k = ORGAN_ANAHTARI[organ];
  return k ? i18n.t(k as never) : organ;
};

/**
 * Kedi Organ 3B Lokalizasyon — kedi fotoğrafından 10 organın 3B konumu (YOLOseg+DLC+RTMPose+PnP).
 * Backend: POST /api/ai/vision/cat_organ → organ overlay + organ tablosu (3B koordinat + güven).
 */
// ── Yara Kapanma (Scratch) — plan: docs/scratch-integration-plan.md v3 (§5) ─────────────────
// TEK girdi → ÇOKLU görsel çıktı; butonlu galeri (dikey istif DEĞİL — 6 görsel ekranı kaydırır).
// TIF gerçekleri (plan v2 §2/11, ÖLÇÜLDÜ): tarayıcı/RN Image TIF RENDER EDEMEZ ve shrinkForUpload
// (a) TIFF decode edemez (b) 1500px JPEG'e küçültür — µm/mm² ÖLÇÜMÜNÜ BOZAR. Bu modül shrink'i
// BYPASS eder: HAM dosya file-part gider (base64 form-part Starlette 1MB sınırına takılır),
// önizleme yerine dosya-adı gösterilir, orijinal [Orijinal] sekmesinde sunucu JPEG'iyle gelir.
// Modül-LOKAL 300sn timeout: 872MB CPN soğuk başlatması CPU'da dakikalar (karar 0.1) — global
// AI_TIMEOUT_MS'e DOKUNULMAZ (13 modülü etkiler).
const SCRATCH_TIMEOUT_MS = 300_000;
/** K-b49: model hazırlanırken gelen 429'da yeniden deneme aralığı ve toplam sınırı. */
const SCRATCH_HAZIRLIK_BEKLEME_MS = 4_000;
const SCRATCH_HAZIRLIK_AZAMI_MS = 180_000;
const SCRATCH_OBJEKTIFLER = [
  { ad: "4×", pmm: "0.0016" }, { ad: "10×", pmm: "0.00065" },
  { ad: "20×", pmm: "0.00033" }, { ad: "40×", pmm: "0.00016" },
] as const;
const SCRATCH_GALERI: { k: string; ad: string; alan: keyof AiResult; not: string }[] = [
  { k: "closure", ad: "ai.scratch.galeri.kapanma.ad", alan: "closure_image_base64", not: "ai.scratch.galeri.kapanma.not" },
  { k: "analysis", ad: "ai.scratch.galeri.analiz.ad", alan: "analysis_image_base64", // ⚠️ ESKİ METİN "yaraya dik" diyordu ve çizim de öyleydi: dikey yara seçilince YATAY
    // kuşak çiziliyordu (2026-09-09 sahip bildirimi). Kuşak yarayı İÇİNE alır.
    not: "ai.scratch.galeri.analiz.not" },
  { k: "seg", ad: "ai.modul.segmentasyon.ad", alan: "seg_image_base64", not: "ai.scratch.galeri.seg.not" },
  { k: "overlay", ad: "ai.scratch.galeri.overlay.ad", alan: "overlay_image_base64", not: "ai.scratch.galeri.overlay.not" },
  { k: "input", ad: "ai.scratch.galeri.input.ad", alan: "input_image_base64", not: "ai.scratch.galeri.input.not" },
  { k: "xai", ad: "ai.scratch.galeri.xai.ad", alan: "xai_image_base64", not: "ai.scratch.galeri.xai.not" },
  { k: "panel", ad: "ai.scratch.galeri.panel.ad", alan: "xai_side_by_side_base64", not: "ai.scratch.galeri.panel.not" },
];
type ScratchKayit = { etiket: string; closure_pct: number; mean_gap_um: number };
type YaraDosyasi = { uri: string | null; name: string; file: File | null };
type YaraYaniti = AnalizHatasi | { hata?: undefined; veri: any; ad: string };

/** Yara kapanma isteği + kaydı. Ekrandan bağımsızdır (`useAnalysisFlight`); `sinyal` = ayar değişti, sonuç istenmiyor. `hazirlaniyor`: model
 *  belleğe giriyor, istek kendiliğinden yinelenecek. */
async function yarayiDegerlendir(g: { dosya: YaraDosyasi; yon: string; pmm: string; xaiAc: boolean }, hasta: HastaAnligi, sinyal: AbortSignal,
  hazirlaniyor: () => void): Promise<YaraYaniti> {
  try {
    const fd = new FormData();
    if (Platform.OS === "web") {
      const blob = g.dosya.file ?? await (await korunanFetch(g.dosya.uri!)).blob();
      fd.append("file", blob, g.dosya.name);
    } else {
      // ÖLÇÜLMÜŞ (RNA/cat_sound notları): RN multipart file:// URI'sini doğrudan
      // OKUYAMIYOR ("Ağ hatası") → base64 okuyup image_base64 gönderilir (shrink YOK —
      // µm ölçümü bozulmaz). ⚠️ 2026-08-30: base64 FORM ALANI Starlette 1MB part-limitine
      // takılıyordu ("Part exceeded maximum size of 1024KB"); backend artık limiti 32MB'a
      // çıkarıyor (api/multipart_limit — Request.form patch'i). Eski router dependency
      // _allow_large_upload BU İŞİ YAPAMIYORDU (ölçüldü: FastAPI form-cache'i erken doluyor).
      fd.append("image_base64", await FileSystemLegacy.readAsStringAsync(g.dosya.uri!, { encoding: "base64" }));
    }
    fd.append("scratch_yonu", g.yon);
    fd.append("pixel_mm", g.pmm);
    if (g.xaiAc) fd.append("explain", "true");
    const gonder = () => {
      const ctrl = new AbortController();
      sinyal.addEventListener("abort", () => ctrl.abort());
      const to = setTimeout(() => ctrl.abort(), SCRATCH_TIMEOUT_MS);
      return korunanFetch(serviceConfig.apiBaseUrl + "/ai/vision/scratch", {
        method: "POST", body: fd,
        headers: { Accept: "application/json", ...authHeaders() }, signal: ctrl.signal,
      }).finally(() => clearTimeout(to));
    };
    const ilkGonderim = Date.now();
    let r = await gonder();
    // K-b49: model belleğe girerken gelen analiz 429 + `X-PEMF-Neden: model_hazirlaniyor` alır (jeton düşmez) → kullanıcı düğmeye
    // yeniden basmaz; ekran bekler ve kendisi yineler. Süre dolarsa sunucunun iletisi gösterilir.
    while (r.status === 429 && r.headers.get(REASON_HEADER) === "model_hazirlaniyor"
      && Date.now() - ilkGonderim < SCRATCH_HAZIRLIK_AZAMI_MS) {
      hazirlaniyor();
      await new Promise((c) => setTimeout(c, SCRATCH_HAZIRLIK_BEKLEME_MS));
      if (sinyal.aborted) break; // beklerken ayar değişti → eski ayarla yeniden gönderilmez
      r = await gonder();
    }
    const data = await r.json();
    if (sinyal.aborted || !r.ok || data.status !== "success") {
      const error = receiveApiError(r, data);
      return sunucuHatasi({ ...error, text: error.text ?? data?.error ?? null }, i18n.t("ai.hata.analizSirasinda"));
    }
    // B4 (2026-09-03): ısı haritası bu analizde İSTENDİ mi → istenip gelmeyeni sessiz bırakmamak için.
    const veri = { ...data, _xai_istendi: g.xaiAc };
    // UX-069: hücre tespit edilemediyse (`uyari`) kayıt YAZILMAZ
    if (!data.uyari) {
      logAiResult(hasta, "Yara Kapanma (Scratch)", `Kapanma %${data.closure?.closure_pct ?? "?"} · ${data.n_cells} hücre`,
        { moduleId: "cell_scratch", inputType: "image", detail: data, sonuc: veri });
    }
    return { veri, ad: g.dosya.name };
  } catch (e) {
    return { hata: aiHataMesaji(e) };
  }
}

function ScratchModule() {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  // Sahne yüksekliği CANLI; öteki modüllerin sonuç görüntüsüyle ve boş alanla aynı mertebede (sonuç gelince ekran zıplamaz).
  const sahneH = Math.round(useGaleriYuksekligi() * 0.8);
  const CK = "cell_scratch";
  const onceki = moduleCache[CK] || {};
  const [dosya, setDosya] = useState<YaraDosyasi | null>(onceki.dosya ?? null);
  const [yon, setYon] = useState<"dikey" | "yatay">(onceki.yon ?? "dikey");
  const [pmm, setPmm] = useState<string>(onceki.pmm ?? "0.0016");
  const [xaiAc, setXaiAc] = useState<boolean>(onceki.xaiAc ?? false);
  const [result, setResult] = useState<AiResult | null>(onceki.result ?? null);
  const [galeri, setGaleri] = useState<string>(onceki.galeri ?? "closure");
  const [yenidenGerek, setYenidenGerek] = useState<boolean>(onceki.yenidenGerek ?? false);
  const [kayitlar, setKayitlar] = useState<ScratchKayit[]>(onceki.kayitlar ?? []);
  const mountedRef = useRef(true);
  const { hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  useEffect(() => () => { mountedRef.current = false; }, []);
  // INC-D-20 arayüz kolu (Y597, K-d13 (1)–(2); SHP-15 bellek): yara modeli (CPN ~2,5 GB) artık açılışta değil modül AÇILINCA ısınır —
  // sunucu `POST /ai/vision/scratch/isit` (idempotent; JSON gövde — D5 basit POST değil). "hazirlaniyor" dönerse ilk analizde 8 sn
  // beklemeden "Model hazırlanıyor…" denir (model belleğe giriyor). Hata sessiz: ısıtma bir optimizasyondur, analiz yine çalışır.
  const [modelIsiniyor, setModelIsiniyor] = useState(false);
  // INC-B-36 (VG-1 / GGV-1): yalnız SON sorunun yanıtı geçerlidir — geç gelen eski "hazırlanıyor" hazır modele ipucu yazmaz.
  const isitRef = useRef(0);
  const modelDurumunuSor = useCallback(() => {
    const soru = ++isitRef.current;
    void apiPost<{ durum?: string } | null>("/ai/vision/scratch/isit", {}, null, { silent: true }).then((r) => {
      if (mountedRef.current && isitRef.current === soru) setModelIsiniyor(r?.durum === "hazirlaniyor");
    });
  }, []);
  const closed = !!useAnalysisLock();
  useEffect(() => { if (!closed) modelDurumunuSor(); }, [modelDurumunuSor, closed]); // kilitliyken ısıtma da reddedilir
  // Kalıcılık: moduleCache (hasta/profil değişince resetAiCachesForOwner temizler — KRİTİK desen).
  // `imageUri` alias'ı BİLİNÇLİ: resetAiCachesForOwner blob revoke'unu bu alandan yapar
  // (düşman-doğrulama: dosya.uri altında saklanan web blob'u temizlikte kaçıyordu).
  useEffect(() => { moduleCache[CK] = { dosya, yon, pmm, xaiAc, result, galeri, yenidenGerek, kayitlar, imageUri: dosya?.uri ?? null }; });

  // Y779 (2): değerlendirme ekrandan bağımsız sürer; dönen ekran gerçek süreyi, bitmişse sonucu bulur. Kayıt başlatılan hastaya (Y87).
  const ucus = useAnalysisFlight<YaraYaniti>(CK, (y) => {
    isitRef.current++; setModelIsiniyor(false); // INC-D-20: model yanıt verdi → artık bellekte (sonraki analizde ipucu yok)
    if (y.hata !== undefined) { hataGoster(y); return; }
    const { veri, ad } = y;
    setResult(veri); setYenidenGerek(false);
    // Isı haritası İSTENDİYSE ve geldiyse sahne onunla açılır (diğer modüllerle parite: ısı haritası
    // sonuç kartında hemen görünür). Eskiden hep "Kapanma"ya iniyor, [XAI] chip'i sessiz kalıyordu.
    setGaleri(veri.uyari ? "input" : (veri._xai_istendi && veri.xai_image_base64 ? "xai" : "closure"));
    if (!veri.uyari && veri.closure) {
      const etiket = ad.replace(/\.[^.]+$/, "");
      // Aynı etiketin tekrar analizi (örn. objektif düzeltmesi) yeni kayıt AÇMAZ,
      // mevcut kaydı günceller — Δ kartı aynı görüntüyü kendisiyle kıyaslamasın.
      setKayitlar((k) => [...k.filter((x) => x.etiket !== etiket).slice(-7), {
        etiket, closure_pct: veri.closure.closure_pct, mean_gap_um: veri.closure.mean_gap_um,
      }]);
    }
  });
  const loading = ucus.bas !== null;

  /** DS-06: süren değerlendirme eski ayarlarladır → iptal edilir (sonucu ne ekrana ne kayda gider, sunucuda haber üretmez). */
  const parametreDegisti = () => { ucus.birak(); if (result) setYenidenGerek(true); };

  const dosyaSec = async () => {
    /* istanbul ignore if -- ULASILAMAZ: Dosya Seç düğmesi değerlendirme sürerken pasif */
    if (loading) return; // analiz sürerken girdi değiştirilemez (stale-yanıt yarışı)
    // DocumentPicker (RNA deseni): image/* + image/tiff — native foto seçici TIFF listelemez.
    const res = await DocumentPicker.getDocumentAsync({ type: ["image/*", "image/tiff"], copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    if (dosya?.uri?.startsWith("blob:")) { try { URL.revokeObjectURL(dosya.uri); } catch { /* ignore */ } }
    setDosya({ uri: a.uri, name: a.name || "goruntu", file: (a as any).file || null });
    setResult(null); setYenidenGerek(false);
  };

  /** Sonuçtan önceki önizleme: png / jpg / webp / bmp hemen görünür. TIF'i tarayıcı çizemez; o, sonuçla gelen [Orijinal] sekmesinde görünür. */
  const onizleme = dosya?.uri && /\.(png|jpe?g|webp|bmp)$/i.test(dosya.name) ? { ad: dosya.name, uri: dosya.uri } : null;

  const analiz = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    /* istanbul ignore if -- ULASILAMAZ: analiz düğmesi girdi yokken pasif (disabled aynı koşul) — işleyici girdisiz çağrılamaz */
    if (!dosya) return;
    // INC-B-36 (VG-1): modül açılırken "hazırlanıyor" denmişti — model o arada hazır olmuş olabilir; durum yeniden sorulur
    if (modelIsiniyor) { setModelIsiniyor(false); modelDurumunuSor(); }
    ucus.baslat((sinyal) => yarayiDegerlendir({ dosya, yon, pmm, xaiAc }, hasta, sinyal, () => {
      isitRef.current++;
      if (mountedRef.current) setModelIsiniyor(true);
    }));
  };

  const aktifGaleri = SCRATCH_GALERI.filter((g) => result && (result as any)[g.alan]);
  const seciliGorsel = aktifGaleri.find((g) => g.k === galeri) || aktifGaleri[0];
  const son2 = kayitlar.slice(-2);

  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: !!dosya, sonucVar: !!result && !yenidenGerek, onPress: analiz });
  const olcek = t("ai.scratch.objektifNotu", { pmm: i18n.language === "en" ? pmm : pmm.replace(".", ",") });
  return (
    <ModuleWorkspace
      description={t("ai.scratch.aciklama")}
      resultFirst={!!result}
      actions={[{ label: t("ai.scratch.dosyaSec"), icon: <ImageIcon />, variant: dosya ? "secondary" : "primary", onPress: dosyaSec, disabled: loading }, degerlendir]}
      controls={(
        <>
          <Segmented
            label={t("ai.scratch.yara")} value={yon} onChange={(v) => { setYon(v); parametreDegisti(); }}
            items={[{ key: "dikey" as const, label: t("ai.scratch.dikey") }, { key: "yatay" as const, label: t("ai.scratch.yatay") }]}
          />
          <Segmented
            label={t("ai.scratch.objektif")} value={pmm} onChange={(v) => { setPmm(v); parametreDegisti(); }}
            items={SCRATCH_OBJEKTIFLER.map((o) => ({ key: o.pmm as string, label: o.ad }))}
          />
        </>
      )}
      footer={<CheckRow label={t("ai.scratch.isiHaritasiUret")} checked={xaiAc} onChange={(v) => { setXaiAc(v); parametreDegisti(); }} />}
      side={(
        <ModulYani
          durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} uzun modelMetni={t("ai.scratch.modelHazirlaniyor")} modelHazirlaniyor={modelIsiniyor} onTekrar={analiz} tekrarOlmaz={!dosya} girdi={dosya}
          hazirMetni={dosya ? t("ai.siradaki.goruntu") : null}
          ipuclari={(
            <>
              <TipsPanel title={t("ai.scratch.neGoreceksiniz")} items={[t("ai.scratch.neler.hucre"), t("ai.scratch.neler.alan"), t("ai.scratch.neler.bosluk"), t("ai.scratch.neler.karsilastirma")]} />
              <Panel title={t("ai.scratch.olcek")}><Text style={styles.metin}>{olcek}</Text></Panel>
            </>
          )}
        >
          {result ? <YaraSonucu result={result} eskiAyar={yenidenGerek && !loading} kayitlar={kayitlar} /> : null}
        </ModulYani>
      )}
    >
      {/* GİRDİ ÖNİZLEMESİ (2026-09-09 sahip isteği: "girdi fotosu görünmüyor, sadece ismi yazıyor").
          ⚠️ shrinkForUpload ÇAĞRILMAZ: bu modül ham dosyayı gönderir çünkü küçültme µm/mm²
          ölçümünü bozar (plan v2 §2/11 ölçümü). Önizleme YALNIZ görüntülemedir, yüklenen veriye
          DOKUNMAZ. TIF'i tarayıcı/RN Image render EDEMEZ → onun önizlemesi analizden sonra
          sunucunun ürettiği JPEG'den (`input_image_base64`) gösterilir. */}
      {seciliGorsel ? (
        <>
          <Image
            testID="sc-stage" accessibilityLabel={t(seciliGorsel.ad as never)} source={{ uri: `data:image/jpeg;base64,${result?.[seciliGorsel.alan]}` }}
            style={[styles.xaiStage, { height: sahneH }]} resizeMode="contain"
          />
          <Segmented accessibilityLabel={t("ai.scratch.goruntuler")} value={seciliGorsel.k} onChange={setGaleri} items={aktifGaleri.map((g) => ({ key: g.k, label: t(g.ad as never) }))} />
          <Text style={styles.kucuk}>{t(seciliGorsel.not as never)}</Text>
        </>
      ) : onizleme ? (
        <Image
          testID="sc-onizleme" accessibilityLabel={t("ai.scratch.onizlemeEtiketi", { ad: onizleme.ad })} source={{ uri: onizleme.uri }}
          style={[styles.xaiStage, { height: sahneH }]} resizeMode="contain"
        />
      ) : (
        <EmptyStage icon={ImageIcon} title={dosya ? dosya.name : t("ai.gorsel.bos.yara")} hint={dosya ? t("ai.scratch.tifNotu") : t("ai.gorsel.bos.yaraIpucu")} />
      )}
      {dosya && (seciliGorsel || onizleme) ? <SecilenDosya ad={dosya.name} /> : null}
    </ModuleWorkspace>
  );
}

/** Yara kapanma sonucu: ne kadar kapandı → ölçüler → uyarılar → son iki analizin karşılaştırması. */
function YaraSonucu({ result, eskiAyar, kayitlar }: { result: AiResult; /** Ayar değişti, sonuç eski ayara ait. */ eskiAyar: boolean; kayitlar: ScratchKayit[] }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const olcu = (v: number | undefined, birim = ""): string => (v == null ? "—" : `${yerelSayi(v)}${birim}`);
  const { closure: kapanma } = result;
  const [onceki, son] = kayitlar.slice(-2);
  const uyarilar = (
    <>
      {eskiAyar ? <Notice tone="warn" text={t("ai.scratch.parametreDegisti")} testID="scratch-eski-ayar" /> : null}
      {result.closure_uyari ? <Notice tone="warn" text={result.closure_uyari} /> : null}
      {result.xai_error ? <BilgiNotu testID="xai-uretilemedi" metin={result.xai_error} /> : null}
    </>
  );
  if (result.uyari) return <SonucPaneli sonuc={result} headline={t("ai.scratch.olculemedi")}><Text style={styles.metin}>{result.uyari}</Text>{uyarilar}</SonucPaneli>;
  return (
    <SonucPaneli
      sonuc={result} headline={kapanmaBasligi(result)}
      details={son ? { label: t("ai.scratch.karsilastir"), testID: "scratch-karsilastir", content: <YaraFarki onceki={onceki} son={son} /> } : undefined}
    >
      {uyarilar}
      {/* B4 (2026-09-03): ısı haritası İSTENDİ ama yanıt ne XAI alanı ne xai_error taşıyorsa SESSİZ KALMA (eski backend / XAI üretmeyen
          sürüm). Hücre-yok `uyari` yolunda backend explain'e hiç girmez (tasarım) → orada bu uyarı YANLIŞ teşhis olur. */}
      {result._xai_istendi && !result.xai_image_base64 && !result.xai_error ? <BilgiNotu metin={t("ai.scratch.xaiGelmedi")} /> : null}
      <FindingList
        testID="scratch-olculer"
        rows={[
          { key: "hucre", labels: [], name: t("ai.scratch.hucre"), value: olcu(result.n_cells) },
          { key: "alan", labels: [], name: t("ai.scratch.boslukAlani"), value: olcu(kapanma?.gap_area_mm2, " mm²") },
          { key: "kaplama", labels: [], name: t("ai.scratch.kaplama"), value: olcu(result.coverage_ratio) },
          { key: "ort", labels: [], name: t("ai.scratch.ortGap"), value: olcu(kapanma?.mean_gap_um, " µm") },
          { key: "maks", labels: [], name: t("ai.scratch.maksGap"), value: olcu(kapanma?.max_gap_um, " µm") },
          { key: "skor", labels: [], name: t("ai.scratch.skor"), value: olcu(result.score_mean) },
        ]}
      />
    </SonucPaneli>
  );
}

/** BG71: yara küçüldüyse yeşil, büyüdüyse uyarı rengi, değişmediyse nötr; artı / eksi işareti de yazar. */
function YaraFarki({ onceki, son }: { onceki: ScratchKayit; son: ScratchKayit }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const fark = son.closure_pct - onceki.closure_pct;
  return (
    <View testID="scratch-fark" style={styles.dikey}>
      <Text style={[styles.kalin, fark > 0 ? styles.iyi : fark < 0 ? styles.uyari : null]}>{t("ai.scratch.delta", { isaret: fark > 0 ? "+" : "", fark: ondalikMetni(fark, 1) })}</Text>
      <Text style={styles.kucuk}>
        {t("ai.scratch.karsilastirmaSatiri", { e1: onceki.etiket, p1: yerelSayi(onceki.closure_pct), e2: son.etiket, p2: yerelSayi(son.closure_pct), g1: yerelSayi(onceki.mean_gap_um), g2: yerelSayi(son.mean_gap_um) })}
      </Text>
    </View>
  );
}

function CatOrganModule() {
  const { t } = useTranslation();
  const { phone } = useDesign();
  const styles = useDesignStyles(createStyles);
  // [S1 adım 7 / aihub-10] Sahne yüksekliği CANLI: pencere küçülünce/cihaz yan yatınca daralır.
  const sahneH = useStageHeight();
  // Galeri ASIL okuma yuzeyi: daha yuksek tavan, AYNI responsive oran (bkz. useGaleriYuksekligi).
  const galeriH = useGaleriYuksekligi();
  // [S7 adım 5 / aihub-1] ÖNİZLEME KUTUSU ORAN KİLİDİ. Kutu sabit yükseklikteydi ve canlı
  // kamera ile üzerine bindirilen sunucu overlay'i farklı ölçeklerde oturuyordu: organ işaretleri
  // görüntüyle KAYIYORDU (tıbbi karar ekranı). Kutu artık karenin GERÇEK oranında açık px.
  const [onizlemeW, setOnizlemeW] = useState(0);
  const { width: pencereX, height: pencereY } = useResponsive();
  const { hataGoster, analizHatasi } = useAnalizHatasi();  // UX-067
  const CK = "/vision/cat_organ";
  const [imageUri, setImageUri] = useState<string | null>(visionCache[CK]?.imageUri ?? null);
  const [imageBase64, setImageBase64] = useState<string | null>(visionCache[CK]?.imageBase64 ?? null);
  const [imageFile, setImageFile] = useState<any>(null);
  const [result, setResult] = useState<AiResult | null>(visionCache[CK]?.result ?? null);
  const onizlemeKutu =
    onizlemeW > 0 ? kameraKutusu(onizlemeW, kareOrani(result, pencereY > pencereX), pencereY, 0.55) : null;

  // Canlı kamera: telefon/web kamerasından periyodik kare → cat_organ analizi → overlay güncelle.
  const [isLive, setIsLive] = useState(false);
  const [facing, setFacing] = useState<"back" | "front">("back");
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<any>(null);
  // SG.G5 / G6: son canlı karenin durumu + son analiz karesinin yaşı (VisionModule ile AYNI kural — `utils/liveFrame`).
  const [canliDurum, setCanliDurum] = useState<CanliDurum | null>(null);
  // TD9 (Y148): canlı oturumun dakika-başı jetonu (sayaç yalnız ücretlendirme etkinken).
  const [canliJeton, setCanliJeton] = useState(0);
  const canliJetonEtkin = useCanliJetonEtkin(isLive);
  const [sonKareZamani, setSonKareZamani] = useState<number | null>(null);
  const [simdi, setSimdi] = useState(() => Date.now());
  const liveLoadingRef = useRef(false);
  // B1: mod geçişinde UÇUŞTAKİ canlı kare sonucu statik ekrana düşmesin (tersini `gorsel.birak` sağlar).
  const liveAbortRef = useRef<AbortController | null>(null);
  const isLiveRef = useRef(false);
  useEffect(() => { isLiveRef.current = isLive; }, [isLive]);

  useEffect(() => { visionCache[CK] = { imageUri, imageBase64, result }; }, [imageUri, imageBase64, result]);

  // Canlı kare döngüsü — SG.G5 / G6: VisionModule ile AYNI kural (`utils/liveFrame`): uyarlamalı (3 modelli ağır hat kendi
  // hızında; önceki kare bitmeden yenisi başlamaz), hata YUTULMAZ (son kare durumu sürekli görünür), "kedi / organ bulunamadı"
  // backend'in BİLGİ yanıtıdır (eskiden 500 → sessiz). Eski sabit `setInterval(capture, 3500)` + `catch {}` kalktı.
  useEffect(() => {
    if (!isLive) return;
    let bitti = false;
    let zamanlayici: ReturnType<typeof setTimeout> | undefined;
    const oturum = canliOturumBaslat(); // TD9: dakika başı jeton — oturum kimliği her kare isteğinde
    setCanliJeton(0);
    const tur = async () => {
      /* istanbul ignore if -- ULASILAMAZ: temizlik bekleyen turun zamanlayıcısını iptal eder */
      if (bitti) return;
      const bas = Date.now();
      if (!liveLoadingRef.current && cameraRef.current) {
        liveLoadingRef.current = true;
        try {
          // shutterSound: false — canlı organ takibi sık kare alır (saha bildirimi).
          const photo = await cameraRef.current.takePictureAsync({
            quality: 0.6, skipProcessing: true, shutterSound: false,
          });
          const shrunk = photo?.uri ? await shrinkForUpload(photo.uri) : { uri: "", base64: null };
          if (shrunk.base64 && !bitti) {
            const fd = new FormData();
            fd.append("image_base64", shrunk.base64);
            const ctrl = new AbortController();
            liveAbortRef.current = ctrl;
            // CANLI-DONGU: kisa sinir ZORUNLU (uzun timeout kamera akisini kilitler); 3 modelli hat → 25 sn.
            const t = setTimeout(() => ctrl.abort(), 25000);
            try {
              const r = await korunanFetch(serviceConfig.apiBaseUrl + "/ai/vision/cat_organ", {
                method: "POST", body: fd,
                headers: { Accept: "application/json", ...authHeaders(), [CANLI_OTURUM_BASLIGI]: oturum.kimlik },
                signal: ctrl.signal,
              });
              const data = await r.json().catch(() => ({}));
              // B1: "Canlıyı Durdur" sonrası geç gelen kare sonucu boş statik ekrana düşmesin.
              if (bitti || !isLiveRef.current) return;
              const erisimReddi = canliErisimReddi(r, data);
              if (erisimReddi) {
                bitti = true;
                setIsLive(false);
                emitToast(erisimReddi, "error");
                return;
              }
              const kareDurumu = canliKareDurumu("/vision/cat_organ", r.ok, r.status, data);
              setCanliDurum(kareDurumu);
              oturum.kareBildir(kareDurumu, bas);
              setCanliJeton(oturum.jetonSayisi());
              if (r.ok && data?.status === "success") {
                setResult(data);
                setSonKareZamani(Date.now());
              } else {
                setResult(null);
                setSonKareZamani(null);
              }
            } finally {
              clearTimeout(t);
            }
          }
        } catch (e) {
          if (!bitti && isLiveRef.current) setCanliDurum({ tur: "hata", metin: t("ai.canli.sonKareHata", { hata: aiHataMesaji(e) }) });
        } finally {
          liveLoadingRef.current = false;
        }
      }
      if (bitti) return;
      zamanlayici = setTimeout(tur, canliSonrakiBekleme(Date.now() - bas));
    };
    zamanlayici = setTimeout(tur, canliSonrakiBekleme(0));
    return () => {
      bitti = true;
      clearTimeout(zamanlayici);
      try { liveAbortRef.current?.abort(); } catch { /* ignore */ }
      liveAbortRef.current = null;
    };
  }, [isLive, t]);

  // SG.G6: son analiz karesinin yaşı.
  useEffect(() => {
    if (!isLive) return;
    const t = setInterval(() => setSimdi(Date.now()), 500);
    return () => clearInterval(t);
  }, [isLive]);

  const izin = useIzinRed();  // UX-102 / TEL-2
  const toggleLive = async () => {
    if (!isLive) {
      if (!permission?.granted) {
        const res = await requestPermission();
        if (!res?.granted) { izin.reddet("kamera"); return; }
        izin.kapat();
      }
    }
    const next = !isLive;
    setIsLive(next);
    // B1-organ-canli-kalinti: sıfırlama HER İKİ yönde de yapılır. Eskiden yalnız DURDURURKEN
    // (`!next`) temizleniyordu → galeri fotoğrafının analiz sonucu (result.image_base64 overlay'i,
    // "10 ORGAN" rozeti, organ listesi) canlı kadrajın ÜSTÜNDE kalıyordu; ilk canlı kare
    // (~3,5 sn) gelene dek kullanıcı eski fotoğrafın keypoint'lerini canlı kedi üzerinde görüyordu.
    gorsel.birak();
    goruntuyuKaldir();
    setCanliDurum(null); setSonKareZamani(null);
    analizHatasi.kapat(); // DOG-B: kutu canlıda sökülür, girdi değişimini göremez → dönüşte eski ret geri gelirdi
  };

  const goruntuyuKaldir = () => {
    if (imageUri && imageUri.startsWith("blob:")) { try { URL.revokeObjectURL(imageUri); } catch { /* ignore */ } }
    setImageUri(null); setImageBase64(null); setImageFile(null); setResult(null);
  };
  const gorsel = useImagePick({
    modul: CK, gorunen: imageUri, izin, baslarken: goruntuyuKaldir,
    secildi: (g) => { setImageFile(g.file); setImageBase64(g.base64); setImageUri(g.uri); },
  });

  // Y779 (2): değerlendirme ekrandan bağımsız sürer; dönen ekran gerçek süreyi, bitmişse sonucu bulur.
  const ucus = useGoruntuUcusu(CK, gorsel.gorunuyorMu, hataGoster, setResult);
  const { loading } = ucus;

  const analyze = () => {
    const hasta = hastaAnligi(); // D2.E09 (Y87): kayıt analizin BAŞLADIĞI hastaya yazılır
    /* istanbul ignore if -- ULASILAMAZ: analiz düğmesi girdi yokken pasif (disabled aynı koşul) — işleyici girdisiz çağrılamaz */
    if (!imageUri) return;
    const girdi = { uri: imageUri, dosya: imageFile, base64: imageBase64 };
    ucus.baslat(async () => {
      const y = await goruntuGonder(CK, "cat.jpg", girdi, () => undefined);
      // UX-069: kedi / organ bulunamadıysa kayıt YAZILMAZ
      if (y.hata === undefined && !y.veri.bulunamadi) logAiResult(hasta, "Kedi Organ", `${y.veri.n_organs} organ lokalize`, { moduleId: "cat_organ", inputType: "image", detail: y.veri });
      return { ...y, uri: girdi.uri };
    });
  };

  const degerlendir = useDegerlendir({ yukleniyor: loading, hazir: !!imageUri, sonucVar: !!result, onPress: analyze });
  const locked = useAnalysisLock();
  const { organlar, katman } = organSirasi(result);
  return (
    <ModuleWorkspace
      description={t("ai.organ.aciklama")}
      resultFirst={!!result && !isLive}
      actions={[
        ...girdiSirasi(
          phone,
          { label: galeriEtiketi(), icon: <ImageIcon />, variant: imageUri || isLive ? "secondary" : "primary", onPress: gorsel.galeriden, disabled: isLive },
          cihazKamerasiVar() && { label: t("ai.gorsel.fotografCek"), icon: <Camera />, variant: "secondary", onPress: gorsel.kameradan, disabled: isLive },
          isLive
            ? { label: t("ai.gorsel.canliyiDurdur"), icon: <StopSquare />, onPress: toggleLive }
            : { label: t("ai.gorsel.canliKamera"), icon: <Video />, variant: "secondary", locked, onPress: toggleLive },
        ),
        !isLive && degerlendir,
      ]}
      side={(
        <ModulYani
          durum={analizHatasi} yukleniyor={loading} bas={ucus.bas} modelMetni={t("ai.organ.modelHazirlaniyor")} onTekrar={analyze} tekrarOlmaz={!imageUri} girdi={`${imageUri ?? ""}|${isLive}`}
          hazirMetni={imageUri ? t("ai.siradaki.fotograf") : null}
          ipuclari={(
            <TipsPanel
              title={t("ai.organ.nasil")}
              items={[
                cihazKamerasiVar() ? t("ai.organ.ipucuTekKare", { galeri: galeriEtiketi() }) : t("ai.organ.ipucuTekKareDosya", { galeri: galeriEtiketi() }),
                t("ai.organ.ipucuCanli"), t("ai.organ.ipucuTum"), t("ai.organ.ipucuAruco"),
              ]}
            />
          )}
        >
          {result ? <OrganSonucu result={result} organlar={organlar} numarali={!!katman} /> : null}
        </ModulYani>
      )}
    >
      <PermitBox red={izin.red} onKapat={izin.kapat} />
      {/* ⚠️ CANLI KAMERA ve SONUÇ GALERİSİ AYRI DALLAR (ADIM 4) — eski ternary
            `uri: result?.image_base64 ? 'data:…' : imageUri`
          sonuç gelince kullanıcının GİRDİSİNİ ekrandan siliyordu. Canlı daldaki
          `kameraKutusu(onizlemeW…)` oran kilidi DOKUNULMADAN kalır: kamera karesi ile üzerine
          bindirilen organ işaretlerinin hizası ona bağlı (tıbbi karar ekranı). */}
      {!isLive ? (
        <ImageStage
          sayfalar={sahneSayfalari(result, imageUri)}
          tavanY={galeriH}
          sifirlaAnahtari={imageUri}
          testID="catorgan-sahne"
          ustKatman={katman}
          bos={<EmptyStage icon={Cat} title={t("ai.gorsel.bos.fotograf")} hint={t("ai.gorsel.bos.organIpucu")} />}
        />
      ) : (
        <CanliKutu kutu={onizlemeKutu} yukseklik={sahneH} onGenislik={setOnizlemeW}>
          <CanliKameraKutusu
            cameraRef={cameraRef}
            facing={facing}
            onFlip={() => setFacing((f) => (f === "back" ? "front" : "back"))}
            onFailed={() => setCanliDurum(null)}
            sonKareB64={result?.image_base64 || null}
            sonKareYasMs={sonKareZamani != null ? simdi - sonKareZamani : null}
            rozet={result ? t("ai.organ.rozet", { count: result.n_organs ?? 0 }) : t("ai.organ.rozetAraniyor")}
          />
        </CanliKutu>
      )}
      {isLive && canliDurum ? <CanliDurumSatiri durum={canliDurum} jeton={canliJetonEtkin ? canliJeton : null} /> : null}
      {isLive ? (
        <>
          <Text style={styles.kucuk}>{t("ai.organ.canliIpucu")}</Text>
          <Text style={styles.kucuk} testID="canli-kayit-notu">{t("ai.canli.kayitNotu")}</Text>
        </>
      ) : !permission?.granted ? <IzinNedeni tur="kamera" /> : null}
    </ModuleWorkspace>
  );
}

/** Organlar güvenine göre sıralı; görüntüdeki numara listedeki sırasıdır (eşleme organ kimliğiyle). Eski sunucu numaralı görüntü göndermez → katman yok. */
function organSirasi(result: AiResult | null) {
  const organlar = [...(result?.organs || [])].sort((a, b) => (b.reliability || 0) - (a.reliability || 0));
  const alan = readFindings(result?.image_findings);
  if (!alan) return { organlar, katman: undefined };
  const isaretler = alan.items
    .map((i) => ({ id: i.no, label: String(organlar.findIndex((o) => o.name === i.class_key) + 1), box: i.box, center: i.center }))
    .filter((m) => m.label !== "0");
  return { organlar, katman: numaraKatmani(alan, isaretler, false) };
}

/** Kedi organ sonucu (tasarım s. 57): kaç organ, ne kadar güvenilir → organlar → koordinatlar ve teknik bilgi kapalı. */
function OrganSonucu({ result, organlar, numarali }: { result: AiResult; organlar: AiOrgan[]; numarali: boolean }) {
  const { t } = useTranslation();
  const styles = useDesignStyles(createStyles);
  const uyarilar = (
    <>
      {result.mirror_warning ? <Notice tone="warn" text={t("ai.organ.ayna")} /> : null}
      {result.anatomic_consistency?.passed === false ? <Notice tone="warn" text={t("ai.organ.anatomik")} /> : null}
      {/* İNCELEME-2 i5-F-2 (D1.E08 · İG-5.27): kabin yapılandırması yüklenemediyse organ konumları KALİBRASYONSUZDUR —
          backend metni (tek kaynak `catorgan_predictor.KABIN_UYARISI`) operatöre GÖSTERİLİR (eskiden yalnız yanıtta). */}
      {result.kabin_uyarisi ? <Notice tone="warn" text={result.kabin_uyarisi} /> : null}
    </>
  );
  // SG.G5: backend "bulunamadı" BİLGİSİNİ nedeniyle söylüyorsa (kedi yok / organ çıkarılamadı) o metin gösterilir.
  if (!organlar.length) {
    return (
      <SonucPaneli sonuc={result} headline={result.bulunamadi === "kedi_bulunamadi" ? t("ai.organ.kediYok") : t("ai.organ.organYok")}>
        {uyarilar}
        <Text style={styles.metin}>{result.bulunamadi_mesaji || t("ai.organ.bulunamadiMetin")}</Text>
      </SonucPaneli>
    );
  }
  const guven = (o: AiOrgan) => Math.max(0, Math.min(1, o.reliability || 0));
  // UX-018 (B6, G5b-4a): "güvenilir şekilde konumlandı" EN DÜŞÜK organ güveniyle (≥ %60) — en iyisiyle sentetik görüntüye de
  // "güvenilir" deniyordu; tek bir organ %30'daysa bütün konumlama güvenilir değildir.
  const guclu = !organsUncertain(organlar);
  const numara = (i: number) => (numarali ? String(i + 1) : undefined);
  return (
    <SonucPaneli
      sonuc={result} headline={guclu ? t("ai.organ.bulundu", { count: organlar.length }) : t("ai.organ.bulunduOlasi", { count: organlar.length })}
      details={{
        label: t("ai.organ.ayrinti"),
        testID: "ai-organ-ayrinti",
        content: (
          <View style={styles.dikey}>
            <FindingList testID="organ-konumlari" rows={organlar.map((o, i) => ({ key: o.name, labels: numarali ? [String(i + 1)] : [], name: organAdi(o.name), note: organKonumMetni(o) }))} />
            {/* ⚠️ "PnP undefinedpx" (saha, 2026-09-11): alan yoksa "—" çıkar; bir sayı uydurmak (0px) daha kötü olurdu — operatör onu "mükemmel uyum" diye okur. */}
            <Text style={styles.kucuk}>{t("ai.organ.teknik", { poz: result.pose_type ?? "?", pnp: typeof result.pnp_residual_px === "number" ? `${yerelSayi(result.pnp_residual_px)}px` : "—" })}</Text>
            <Text style={styles.kucuk}>{t("ai.organ.koordinatNotu")}</Text>
          </View>
        ),
      }}
    >
      {uyarilar}
      <Text style={styles.metin}>{guclu ? t("ai.organ.guvenilir") : t("ai.organ.dusukGuven")}</Text>
      <ProbabilityBars testID="organ-guvenleri" items={organlar.map((o, i) => ({ key: o.name, badge: numara(i), label: organAdi(o.name), value: guven(o), text: yuzdeMetni(guven(o)), strong: i === 0 }))} />
    </SonucPaneli>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    // Metin
    baslik: { color: colors.text, fontSize: d.type.section, fontWeight: "700" },
    aciklama: { color: colors.textSecondary, fontSize: d.type.body - 1, lineHeight: Math.round(d.type.body * 1.4) },
    metin: { flexShrink: 1, color: colors.text, fontSize: d.type.body - 1, lineHeight: Math.round(d.type.body * 1.4) },
    ikincil: { color: colors.textSecondary, fontSize: d.type.body - 1 },
    kucuk: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.small, lineHeight: Math.round(d.type.small * 1.4) },
    kalin: { flexShrink: 1, color: colors.text, fontSize: d.type.body, fontWeight: "600" },
    iyi: { color: colors.good },
    uyari: { color: colors.warn },
    // Yerleşim
    dikey: { gap: d.space.sm },
    saltOkunur: { marginBottom: d.layout.gap },
    altlik: { flexGrow: 1, flexShrink: 1, flexBasis: "100%", gap: d.space.sm },
    satir: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
    baglantiSatiri: { flexDirection: "row", flexWrap: "wrap" },
    dugmeSatiri: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    esnek: { flex: 1, gap: 2 },
    ikili: { flexDirection: d.phone ? "column" : "row", flexWrap: "wrap", gap: d.layout.gap },
    ikiliOge: { flexGrow: 1, flexShrink: 1, flexBasis: 320 },
    // Modül listesi
    gelismis: { gap: d.space.sm },
    // Telefonda sarma yok: sütun sarınca kap en uzun sözcüğün enine açılıp ekrandan taşıyordu.
    gelismisIcerik: { flexDirection: d.phone ? "column" : "row", flexWrap: d.phone ? "nowrap" : "wrap", alignItems: d.phone ? "stretch" : "center", gap: d.space.lg },
    gelismisKart: { flexBasis: d.phone ? "auto" : 360, flexShrink: 1 },
    gelismisMetin: { flexGrow: 1, flexShrink: 1, flexBasis: d.phone ? "auto" : 260 },
    // Simgeli satırlar
    simge: { width: d.control.icon },
    bilgiSimge: { width: d.type.small + 3 },
    bilgi: { flexDirection: "row", flexShrink: 1, gap: d.space.sm },
    bilgiMetni: { flex: 1, color: colors.textSecondary, fontSize: d.type.small, lineHeight: Math.round(d.type.small * 1.4) },
    durum: { flexDirection: "row", flexShrink: 1, alignItems: "center", gap: d.space.sm },
    durumMetni: { flexShrink: 1, color: colors.textSecondary, fontSize: d.type.small },
    dosya: { flexDirection: "row", alignItems: "center", gap: d.space.sm, minHeight: d.control.min },
    dosyaAdi: { flex: 1, minWidth: 0, color: colors.text, fontSize: d.type.body - 1, fontWeight: "600" },
    // Hata ve bekleme
    hataKutusu: { gap: d.space.md, padding: d.layout.pad, borderWidth: 1, borderColor: colors.dangerLine, borderRadius: radius.panel, backgroundColor: colors.dangerSoft },
    eksikKutusu: { borderColor: colors.warnLine, backgroundColor: colors.warnSoft },
    eksikMetni: { color: colors.warn },
    hataSatiri: { flexDirection: "row", gap: d.space.sm },
    hataMetni: { flex: 1, color: colors.dangerText, fontSize: d.type.body - 1, fontWeight: "600", lineHeight: Math.round(d.type.body * 1.4) },
    beklemeBaslik: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    beklemeCubuk: { height: d.space.sm, borderRadius: radius.pill, overflow: "hidden", backgroundColor: colors.surfaceSelected },
    beklemeDolgu: { height: "100%", backgroundColor: colors.data },
    iskelet: { height: d.space.md, borderRadius: radius.control, backgroundColor: colors.surfaceSelected },
    // Sonuç
    sonAnaliz: { flexDirection: "row", alignItems: "center", gap: d.space.md },
    sonPuan: { color: colors.text, fontSize: d.type.screen, fontWeight: "700", fontVariant: ["tabular-nums"] },
    sonPuanTavan: { color: colors.textSecondary, fontSize: d.type.body, fontWeight: "500" },
    agriKutusu: { padding: d.space.md, borderWidth: 1, borderColor: colors.warnLine, borderRadius: radius.control, backgroundColor: colors.warnSoft },
    agriMetni: { color: colors.warn, fontSize: d.type.body - 1, fontWeight: "600", lineHeight: Math.round(d.type.body * 1.4) },
    olasilikSatiri: { flexDirection: "row", alignItems: "center", gap: d.space.md, paddingVertical: d.space.md },
    yuzKutusu: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.md },
    yuzResmi: { width: d.control.main * 2, height: d.control.main * 2, borderRadius: radius.control, backgroundColor: colors.media },
    xaiStage: { width: "100%", borderRadius: radius.control, backgroundColor: colors.media },
    // Form
    boySatiri: { flexDirection: d.phone ? "column" : "row", alignItems: d.phone ? "stretch" : "flex-end", gap: d.space.md },
    boyKutusu: { flexBasis: d.phone ? "auto" : 240, flexShrink: 0 },
    bulgu: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: d.space.sm },
    // Bütün bulguların seçimi aynı genişlikte: sütun düzgün okunur.
    bulguSecimi: { width: 168 },
    bulguAdi: { ...fillWrapRow(110), color: colors.text, fontSize: d.type.body - 1 },
    // Ses
    kayitAlani: { alignItems: "center", justifyContent: "center", gap: d.space.md, minHeight: 220, padding: d.space.lg, borderWidth: 1, borderColor: colors.accent, borderRadius: radius.control, backgroundColor: colors.background },
    kayitSimge: { width: d.type.figure },
    kayitSuresi: { color: colors.text, fontSize: d.type.section, fontWeight: "700", fontVariant: ["tabular-nums"] },
    // Kamera
    kameraCercevesi: { alignSelf: "center", width: "100%", borderRadius: radius.control, overflow: "hidden", backgroundColor: colors.media },
    kameraAlani: { width: "100%", height: "100%" },
    kameraGoruntusu: { width: "100%", height: "100%" },
    kameraBekliyor: { flex: 1, alignItems: "center", justifyContent: "center", gap: d.space.md, padding: d.space.lg },
    // SG.G6: canlı kipte son analiz karesi OPAK (yarı saydam bindirme YOK) + canlı önizleme köşede küçük pencere.
    canliSonKare: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%", backgroundColor: colors.media },
    canliOnizlemeTam: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
    canliOnizlemeKose: {
      position: "absolute", top: d.space.md, left: d.space.md, width: "30%", aspectRatio: 4 / 3, borderRadius: radius.control,
      overflow: "hidden", borderWidth: 2, borderColor: colors.text, backgroundColor: colors.media,
    },
    kameraCevir: { position: "absolute", top: d.space.md, right: d.space.md },
    kameraDugmesi: { backgroundColor: colors.surface },
    canliRozet: { position: "absolute", bottom: d.space.md, left: d.space.md, flexDirection: "row", alignItems: "center", gap: d.space.sm, paddingVertical: d.space.xs, paddingHorizontal: d.space.md, borderRadius: radius.pill, backgroundColor: colors.surface },
    canliNokta: { width: d.space.sm, height: d.space.sm, borderRadius: radius.pill, backgroundColor: colors.good },
    canliNoktaUyari: { backgroundColor: colors.warn },
    canliYas: { position: "absolute", bottom: d.space.md, right: d.space.md, paddingVertical: d.space.xs, paddingHorizontal: d.space.md, borderRadius: radius.pill, backgroundColor: colors.surface },
    rozetMetni: { color: colors.text, fontSize: d.type.small, fontWeight: "600" },
    canliDurumUyari: { color: colors.warn, fontSize: d.type.body - 1, fontWeight: "600" },
  });
