// Author: mertaygn, cglrgrkn
import { ReactNode, useEffect, useState, useCallback, useMemo } from "react";
import { StyleSheet, Text, View, TouchableOpacity, ScrollView, ActivityIndicator } from "react-native";
import { Card } from "@/components/ui/Card";
import { colors, spacing, typography, radius, rf, rs, layoutMax, touch } from "@/theme/tokens";
import { Chip as OrtakChip } from "@/components/ui/Chip";
import { apiGet, apiPost, platformConfirm } from "@/services/apiClient";
import { useAuth } from "@/context/AuthContext";
import { detailRows, girdiAdi, yuzdeMetni } from "@/utils/aiDetail";
import { Brain, Check, ChevronDown, ChevronRight, RefreshCcw, Trash2, Share2 } from "lucide-react-native";
import { useCokluSecim } from "@/hooks/useCokluSecim";
import { SecimCubugu } from "@/components/ui/SecimCubugu";
import {
  AiReviewControls,
  reviewEtiketi,
  ReviewBadge,
  type DegerlendirmeTaslagi,
  type ReviewStatus,
} from "@/components/domain/AiReviewControls";
import { useUserMode } from "@/context/UserModeContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import {
  canChooseScope,
  deleteScope,
  effectiveScope,
  inScope,
  kimlikDbArizaMi,
  kimlikDbOkunamiyorMetni,
  kimlikIstemiMetni,
  kimlikIstemi,
  yalnizKendiSilmeMetni,
} from "@/utils/patientScope";
import { downloadFileWithAuth } from "@/services/dosyaIndir";
import { TOPLU_SILME_ONAYI } from "@/services/topluSilme";
import { tarihSaatMetni } from "@/utils/tarihBicimi";
import { aiOzetGosterimi } from "@/utils/aiOzetGosterimi";
import i18n from "i18next";
import { emitToast } from "@/services/toastBridge";
import { raporDugmesiEtiketi, raporKlasorunuAc } from "@/services/raporKlasoru";
import { TakipGrafigi } from "@/components/domain/TakipGrafigi";
import { takipSerisiKur } from "@/utils/takipSerisi";
import { kapsamda, kayitHastaAnahtari } from "@/utils/sonAnaliz";
import { profilSozlugu } from "@/utils/profilSozlugu";
import { reportClinic, withReportClinic } from "@/utils/reportIdentity";
import { serviceConfig } from "@/services/config";
import { isDesktopHost } from "@/services/desktopSession";
import { useTranslation } from "react-i18next";

/** Şifreli ai_analyses tablosundan bir kayıt (backend get_ai_log). result_detail = tam ham sonuç. */
interface AiAnalysis {
  id: number;
  created_at: string;
  mode: string;
  module_id: string;
  module_label: string;
  patient_name: string;
  /** Hastanın opak kimliği (2026-09-12 taşıması; eski kayıtlarda boş). D2.71: çip/süzme bununla — ad değil. */
  patient_uuid?: string;
  operator_email: string;  // analizi yapan hekim (klinik-içi "Benim/Tüm Klinik" filtresi)
  input_type: string;
  result_summary: string;
  result_detail: unknown;
  confidence: number | null;
  // Hekim degerlendirmesi (2026-08-06): AI ciktisi ONERI, karar hekimin.
  review_status?: ReviewStatus;
  review_note?: string;
  reviewed_by?: string;
  reviewed_at?: string;
  /** Y126: liste ucu önceki değerlendirmelerin yalnız SAYISINI taşır (metinler kayıt ayrıntısında — Y122). */
  review_history_count?: number;
}

/** Y122: önceki bir değerlendirme (karar, metin, hekim, zaman) — `GET /api/ai/log/{id}` ayrıntısından. */
interface OncekiDegerlendirme { status: ReviewStatus; note?: string; reviewed_by?: string; reviewed_at?: string }

/** 2-F incelemesi §10 #11 (D5): önceki değerlendirmeler NEDEN yüklenemedi — eskiden hepsi "hekim seçin" diyordu (503 / ağ hatasında
 *  yanlış eylem). 428 = kimlik gerekli (Y113 gövdesiyle: kimlik veritabanı okunamıyor) · başka HTTP hatası = sunucu (503 kayıt DB'si vb.)
 *  · yanıt yok = ağ. Kapı: screens/__tests__/aiGecmisiOncekiDegerlendirmeler.Y122.web.test.tsx */
type OncekiHata = "hataKimlik" | "hataKimlikDb" | "hataSunucu" | "hataAg";
const oncekiHatasi = (durum: number, detay: string, yanitVar: boolean): OncekiHata =>
  durum === 428 ? (kimlikDbArizaMi(detay) ? "hataKimlikDb" : "hataKimlik") : durum || yanitVar ? "hataSunucu" : "hataAg";

/** Profil rozeti — çağrı anında katalogdan (dil değişince tazelenir); bilinmeyen profil → boş dize (çağıran ham değeri gösterir). */
const modeEtiketi = (mode: string): string =>
  mode === "pet_owner"
    ? i18n.t("ai.gecmis.modEvcil")
    : mode === "veterinarian"
      ? i18n.t("kabuk.mod.veterinerKisa")
      : mode === "researcher"
        ? i18n.t("kabuk.mod.arastirmaKisa")
        : "";
/** Yanıt "yüz noktalarının görünürlüğü doğrulanmadı" diyor mu (D1.E09; `result_detail` modüle göre değişir, boş da olabilir). */
const noktaDogrulanmadiMi = (ayrinti: unknown): boolean =>
  (ayrinti as { nokta_gorunurlugu_dogrulanmadi?: unknown } | null)?.nokta_gorunurlugu_dogrulanmadi === true;
const AI_HISTORY_LIMIT = 300; // sayfa başına çekilen maks. kayıt (backend before_id keyset-pagination'a hazır)
/** `/ai/log/delete_bulk` tek istekte en çok bu kadar kayıt alır. */
const BULK_DELETE_MAX = 1000;

function fmtDate(iso: unknown): string {
  // YÜKSEK fix: created_at her zaman ISO string OLMAYABİLİR (backend epoch/number dönebilir). Ham `.replace`
  // çağrısı string olmayan değerde TypeError fırlatıp TÜM sekmeyi ErrorBoundary'e düşürüyordu. Güvenli çöz:
  if (iso == null || iso === "") return "";
  // INC-D-3 (UX-077): uygulamanın TEK tarih biçimi (`utils/tarihBicimi`: TR "21.12.2026 23:22", EN dile göre) — eskiden "2026-12-21 23:22".
  if (typeof iso === "number" || /^\d+$/.test(String(iso))) {
    const n = Number(iso);
    const d = new Date(n < 1e12 ? n * 1000 : n); // 10-haneli epoch = saniye → ms
    if (!isNaN(d.getTime())) return tarihSaatMetni(d);
  }
  // BG7: saat dilimi eki ("Z", "+03:00") KORUNUR — atılınca UTC saat yerel saatmiş gibi yazılıyordu (onay saati 3 saat geri). Yalnız kesirli saniye düşer.
  return tarihSaatMetni(String(iso).replace(/^(.{19})\.\d+/, "$1"));
}

export function AiHistoryScreen({ sections }: { sections?: ReactNode }) {
  const { t } = useTranslation();
  const [items, setItems] = useState<AiAnalysis[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  // UX-051: bu oturumda bilgisayarda Raporlar klasörüne KAYDEDİLEN analiz kayıtları → yanlarında [📂 Klasörü aç] (dosyayı bulabilsin).
  const [kaydedilenler, setKaydedilenler] = useState<Set<number>>(() => new Set());
  // ⚠️ D2.E12 (İG-6.115): yarım değerlendirme taslakları (kayıt kimliği → form + gerekçe) ÜST bileşende — kart kapanıp
  // açılınca (AiReviewControls sökülür) gerekçe kaybolmaz. YALNIZ BELLEKTE: diske/depoya yazılmaz (KVKK).
  const [taslaklar, setTaslaklar] = useState<Record<number, DegerlendirmeTaslagi>>({});
  const [filter, setFilter] = useState<string>("__all__");
  const [hastaFiltre, setHastaFiltre] = useState<string>("__all__");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const { session } = useAuth();
  // ⚠️ DENETİM 2026-08-09 (Tier 1) — KİMLİK `session.email` DEĞİL, AKTİF OPERATÖRDÜR.
  // Bir kliniği 3-4 veteriner TEK Supabase hesabıyla paylaşıyor; kayıtlar `operatorEmail` ile
  // yazılıyor ama bu ekran giriş e-postasını kullanıyordu. Sonuç: "kendi kayıtlarımı sil"
  // kimsenin kaydıyla eşleşmiyor AMA `operator_email` SAHİPSİZ kayıtları da kapsadığı için
  // (backend: `IS NULL OR = ''`) BAŞKA bir hekimin eski analizlerini siliyordu.
  // `operatorEmail` tek kaynaktır: aktif operatör, yoksa (kayıtlı operatör yokken) oturum e-postası.
  const op = useOperatorOptional();
  const myEmail = (op ? op.operatorEmail : (session?.email || "")).toLowerCase();
  // Y113: kimlik veritabanı okunamıyorsa kimliksiz istemler arızayı ve çareyi söyler ("Operatör seçin" DEMEZ).
  const kimlikDbOkunamiyor = Boolean(op?.kimlikDbOkunamiyor);
  // ⚠️ B2B-2 (2-B, D2.E12'nin kendi açığı — ölçüldü): yarım değerlendirme taslağı KİMLİĞE aittir. Kimlik değişince
  // (operatör geçişi, kilit) taslaklar DÜŞER — aksi hâlde Dr. B, Dr. A'nın yazdığı red gerekçesini görüp kendi adıyla
  // gönderebiliyordu. Kapı: screens/__tests__/aiDegerlendirme.D242.E12.web.test.tsx (B2B-2).
  useEffect(() => { setTaslaklar({}); }, [myEmail]);
  // ⚠️ Y122 / Y126: önceki değerlendirmelerin METİNLERİ liste ucunda yok — kayıt açılınca ayrıntı ucundan (kimlikli) çekilir.
  // Önbellek YALNIZ BELLEKTE ve KİMLİĞE aittir: kimlik değişince düşer (A'nın jetonuyla çekilen metin B'ye gösterilmez).
  const [gecmisler, setGecmisler] = useState<Record<number, OncekiDegerlendirme[] | "yukleniyor" | OncekiHata>>({});
  useEffect(() => { setGecmisler({}); }, [myEmail]);
  // Klinik-içi: "mine" = benim yaptığım analizler (+ sahipsiz eski), "all" = tüm klinik.
  const [scope, setScope] = useState<"mine" | "all">("mine");
  // ⚠️ KVKK 2026-08-08: "Tüm Klinik" EV SAHİBİNE KAPALI — hasta ekranındaki kapının AYNISI.
  // Burada eksik kalmıştı: sekme yalnız `myEmail`e bağlıydı, PROFİLE değil → ev sahibi tıklayıp
  // kliniğin tüm AI analizlerini HASTA ADLARIYLA görebiliyordu. Kural utils/patientScope.ts'te
  // TEK yerde; iki ekran da onu kullanır ki bir daha ayrışmasın.
  const { userMode, isExpert, isResearcher } = useUserMode();
  // TEL-4 + UX-056 (telefon 22-12): ev sahibi ayrıntıda ham alan adları ("fgs_bantlari · 8 alan"), çift olumsuz satır ("… doğrulanmadı: Evet")
  // ve hekim düğmeleri (Onayla / Reddet / Düzelt) görüyordu → ev sahibinde YALNIZ sade sonuç + tarih + [📤 Veterinere gönder]; hekim
  // değerlendirmesi ve teknik ayrıntı klinik profillerinde AYNEN.
  const evSahibi = userMode === "pet_owner";
  // UX-078 kolu (A:G5-K K5): boş geçmiş analizi başlatan ekranın MENÜDEKİ adını söyler (AppShell `ai` öğesiyle aynı anahtarlar) — eski
  // "Akıllı Teşhis" adı menüde yok.
  const aiMenuAdi = evSahibi ? t("kabuk.menu.kedim") : isResearcher ? t("kabuk.menu.analizler") : t("kabuk.menu.yapayZeka");
  // SG.G2: kapsam düğmesinin dili profile göre (araştırmada "Tüm Ekip"; liste zaten profile göre ayrı — `X-PEMF-Profil`).
  const clinic = !evSahibi && !isResearcher;
  const SK = profilSozlugu({ petOwner: evSahibi, researcher: !!isResearcher });
  // BG43: ev sahibinin ve araştırmanın iletileri de kendi sözüyle ("hayvan" / "örnek"); veteriner metinleri AYNEN.
  const filterEmpty = evSahibi ? t("ai.gecmis.filtreKayitYokSahip") : isResearcher ? t("ai.gecmis.filtreKayitYokArastirma") : t("ai.gecmis.filtreKayitYok");
  // Y115: kayıtlı operatörlü cihazda ev sahibinin kapsamı sahipsiz kayıtları içermez.
  const roller = { isExpert, isResearcher, operatorKayitli: (op?.operators?.length ?? 0) > 0 };
  const etkinScope = effectiveScope(scope, roller);
  // Hekim değerlendirmesi (2026-08-06): hangi kaydın kararı gönderiliyor.
  const [reviewing, setReviewing] = useState<number | null>(null);
  const [silinen, setSilinen] = useState<number | null>(null);
  // UX-104: geçmiş kaydında paylaş ÜSTTE, geri alınamaz "Bu kaydı sil" "⋯ Diğer işlemler"in içinde (aynı boyda kırmızı düğme paylaşın hemen altındaydı).
  const [digerAcik, setDigerAcik] = useState<number | null>(null);

  /**
   * KVKK SİLME HAKKI (2026-08-08) — bugüne kadar AI geçmişini silmenin HİÇBİR yolu yoktu:
   * uygulamayı kaldırmak da silmiyor (tıbbi kayıt kasıtlı korunuyor), tek yol PowerShell script'iydi.
   *
   * KAPSAM KURALI: klinik profili (veteriner/araştırma) "Tüm Klinik"i silebilir; ev sahibi
   * YALNIZ kendi kayıtlarını — backend `operator_email` ile bunu ayrıca uygular.
   */
  // ⚠️ SİLME KAPSAMI TEK KAYNAKTAN (utils/patientScope.deleteScope). Bu denetimde bulunan arıza
  // tam olarak aynı kuralın ekranlarda ayrı ayrı yazılmasıydı; bir daha ayrışmasın.
  const silmeKapsami = deleteScope(scope, myEmail, roller);
  const kendiKapsami = !silmeKapsami.allOperators;
  const kimlikYok = !silmeKapsami.izinli;
  // ⚠️ O-B.4 (2-B §6): değerlendirme, tekil silme ve toplu silme AYNI kimlik kapısından (`kimlikYok` — deleteScope.izinli) ve AYNI
  // istemle geçer. Eskiden değerlendirme kendi `!myEmail` koşulunu taşıyordu (eşdeğerdi; biri değişince sessizce ayrışırdı).
  // Kapı: frontend/ui/tests/test_kapsam_sahipligi.py::test_KRITIK_AI_gecmisi_KIMLIK_kapisi_TEK_kaynak_OB4 + __tests__/aiKimlikKapisi.OB4.web.test.tsx
  const kimlikIste = useCallback(async (eylem: string) => {
    if (kimlikDbOkunamiyor) await platformConfirm(i18n.t("hesap.operator.kimlikDbOkunamiyor"), kimlikDbOkunamiyorMetni());
    else await platformConfirm(i18n.t("hesap.operator.operatorSecin"), i18n.t("ai.gecmis.kimlikSecin", { eylem }));
  }, [kimlikDbOkunamiyor]);

  const kaydiSil = useCallback(async (id: number) => {
    if (kimlikYok) {
      await kimlikIste(i18n.t("ai.gecmis.eylemSilme"));
      return;
    }
    // ⚠️ D2.20 (A-10 · Y83): tekil silme YALNIZ kimliğin kendi kaydına — SAHİPSİZ kayıt da değil (sahipsizler yalnız
    // "Tüm Klinik" toplu silmesinden gider). Eskiden "Tüm Klinik"te `operator_email: ""` gidiyordu ve backend boş
    // e-postayı "sahip filtresi yok" sayıp HER kaydı siliyordu. Backend aynı kuralı jetondan uygular (404 / 428).
    const hedef = items.find((x) => x.id === id);
    if (!hedef || (hedef.operator_email || "").trim().toLowerCase() !== myEmail) {
      await platformConfirm(i18n.t("ai.gecmis.silinemez"), yalnizKendiSilmeMetni(clinic));
      return;
    }
    const onay = await platformConfirm(i18n.t("ai.gecmis.kaydiSilBaslik"), i18n.t("ai.gecmis.kaydiSilGovde"), i18n.t("ortak.sil"), { tehlikeli: true });
    if (!onay) return;
    setSilinen(id);
    const res = await apiPost<{ status?: string } | null>(
      "/ai/log/delete",
      { id, operator_email: myEmail },
      null,
    );
    setSilinen(null);
    if (!res) return;                                   // hata mesajını apiPost gösterdi
    setItems((prev) => prev.filter((x) => x.id !== id)); // yerinde çıkar (liste yerini kaybetmesin)
  }, [kimlikYok, kimlikIste, myEmail, items, clinic]);

  // ⚠️ `load` BURADA tanımlanır (aşağıda değil): `tumunuSil` onu kullanıyor ve bildirimden
  // ÖNCE erişim, React Compiler'ın tüm bileşende iyileştirmeyi bırakmasına yol açıyordu
  // (`react-hooks/immutability` + 6 adet `preserve-manual-memoization` hatası). Çalışma
  // anında zararsızdı (bağımlılıksız, kararlı) ama yakalanan referans bayat kalabilirdi.
  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    const res = await apiGet<{ status: string; data: AiAnalysis[] }>(
      `/ai/log?limit=${AI_HISTORY_LIMIT}`,
      { status: "error", data: [] }
    );
    if (res.status === "success") {
      const data = Array.isArray(res.data) ? res.data : [];
      setItems(data);
      setHasMore(data.length === AI_HISTORY_LIMIT); // tam sayfa → daha fazlası olabilir
    } else setError(true);
    setLoading(false);
  }, []);

  // ⚠️ Y112 (S-B2.4): cihaz DIŞINDAN (LAN / telefon / tünel) kayıtlı operatörlü klinikte "Tüm Klinik" yalnız KENDİ kayıtları siler
  // (backend kapsamı); sahipsizler ve başka hekimlerinki yalnız cihazın kendi ekranından. Metin gerçeği söyler.
  // Kapı: __tests__/aiTumKlinikSilme.Y112.lan.web.test.tsx (+ .cihaz).
  // ⚠️ Y105 (S-B.2): operatörsüz (tek kullanıcılı) cihazda "kendi" silmesi SAHİPSİZ eski kayıtları da siler (backend kapsamı);
  // metin bunu söyler. Kapı: __tests__/aiKendiSilme.Y105.web.test.tsx
  // ⚠️ INC-D-69 (6): düğmenin yanındaki ipucu da onay penceresi de BU metni gösterir — ipucu eskiden her kapsamda "sahipsiz kayıtlar
  // dahil" diyordu (KVKK: silinmeyecek kayıt silinecek sanılıyordu). Kapı: __tests__/AiHistory.INCD69.kapsamVeUyari.test.tsx
  const kapsamMetni = kendiKapsami
    ? (roller.operatorKayitli ? t("ai.gecmis.kapsam.kendi") : evSahibi ? t("ai.gecmis.kapsam.kendiSahipsizSahip") : t("ai.gecmis.kapsam.kendiSahipsiz"))
    : !isDesktopHost() && roller.operatorKayitli
      ? (isResearcher ? t("ai.gecmis.kapsam.uzaktanDiger") : t("ai.gecmis.kapsam.uzaktan"))
      : t("ai.gecmis.kapsam.klinik");

  const deleteAllBody = evSahibi
    ? t("ai.gecmis.gecmisiSilGovdeSahip", { kapsamMetni })
    : isResearcher ? t("ai.gecmis.gecmisiSilGovdeArastirma", { kapsamMetni }) : t("ai.gecmis.gecmisiSilGovde", { kapsamMetni });

  const tumunuSil = useCallback(async () => {
    if (kimlikYok) {
      await kimlikIste(i18n.t("ai.gecmis.eylemSilme"));
      return;
    }
    const onay = await platformConfirm(i18n.t("ai.gecmis.gecmisiSilBaslik"), deleteAllBody, i18n.t("ortak.sil"), { tehlikeli: true });
    if (!onay) return;
    const res = await apiPost<{ status?: string; deleted?: number } | null>(
      "/ai/log/delete_all",
      // `all_operators`: klinik-geneli silme NİYETİ açıkça bildirilir (2026-08-09 fail-closed
      // sözleşmesi). Kimliğin boş kalması artık "hepsini sil" anlamına GELMEZ.
      { confirm: "DELETE_ALL", operator_email: silmeKapsami.operatorEmail,
        all_operators: silmeKapsami.allOperators },
      null,
    );
    if (!res) return;
    await load();
  }, [silmeKapsami, deleteAllBody, kimlikYok, kimlikIste]);   // eslint-disable-line react-hooks/exhaustive-deps

  /** Onay/red/düzeltme gönder. Başarılıysa kaydı YERİNDE güncelle — tüm listeyi yeniden
   *  çekmek açık kartı kapatır ve hekimin yerini kaybettirir. */
  const submitReview = useCallback(async (id: number, status: string, note: string): Promise<boolean> => {
    // ⚠️ İG-6.26 (D2.42): değerlendirme de silme gibi KİMLİK ister — kayıtlı operatörlü cihazda kimse seçili değilken istek
    // GÖNDERİLMEZ (eskiden `reviewed_by: ""` ile gidiyor, ekranda imzasız "Hekim onayladı" görünüyordu). Operatörsüz
    // klinikte `myEmail` oturum e-postasıdır (Kural 2). Backend ayrıca 428 döner (Y88).
    if (kimlikYok) {
      await kimlikIste(i18n.t("ai.gecmis.eylemDegerlendirme"));
      return false;
    }
    setReviewing(id);
    const res = await apiPost<{ status?: string } | null>(
      "/ai/log/review",
      // Değerlendirmeyi İMZALAYAN kişi de aktif operatördür (giriş hesabı değil) — aksi hâlde
      // "bu teşhisi kim onayladı" sorusunun cevabı klinikte hep aynı paylaşılan hesap olurdu.
      { analysis_id: id, status, note, reviewed_by: myEmail },
      null,
    );
    setReviewing(null);
    if (!res) return false;   // apiPost hata mesajını zaten gösterdi; iyimser güncelleme YAPMA, gerekçe korunur (D2.E12)
    setItems((prev) => prev.map((x) => x.id === id
      ? { ...x, review_status: status as ReviewStatus, review_note: note,
          reviewed_by: myEmail, reviewed_at: new Date().toISOString(),
          // Y122: önceki karar (varsa) sunucuda geçmişe geçti — sayı artar.
          review_history_count: (x.review_history_count ?? 0) + (x.review_status ? 1 : 0) }
      : x));
    setTaslaklar((p) => { const y = { ...p }; delete y[id]; return y; });
    // Y122: önbellek düşer — açık kart geçmişi yeniden çeker.
    setGecmisler((g) => { const y = { ...g }; delete y[id]; return y; });
    return true;
    // ⚠️ D2.42 (B-6.21): bağımlılık GÜNCEL kimlik (`myEmail`). Eskiden `[session]` — kart açıkken operatör değişince
    // değerlendirme ESKİ hekimin adıyla imzalanıyordu (ölçüldü). Kapı: screens/__tests__/aiDegerlendirme.D242.E12.web.
  }, [myEmail, kimlikYok, kimlikIste]);

  // ⚠️ Y122 (S-C.4): açık kartın önceki değerlendirmeleri (sayısı > 0 ise) ayrıntı ucundan — kimlik kuralı backend'de (kayıtlı
  // operatörlü cihazda jeton; operatörsüz klinik serbest). Başarısızsa "yüklenemedi" (sessiz boş liste YOK).
  // Kapı: screens/__tests__/aiGecmisiOncekiDegerlendirmeler.Y122.web.test.tsx
  useEffect(() => {
    if (expanded == null) return;
    const it = items.find((x) => x.id === expanded);
    if (!it || !((it.review_history_count ?? 0) > 0) || gecmisler[expanded] !== undefined) return;
    const id = expanded;
    setGecmisler((g) => ({ ...g, [id]: "yukleniyor" }));
    // 2-F §10 #11 (D5): durum kodu ve gerekçe hatanın NEDENİNİ ayırır (428 / Y113 / sunucu / ağ) — bkz. `oncekiHatasi`.
    let durum = 0;
    let detay = "";
    void apiGet<{ data?: { review_history?: OncekiDegerlendirme[] } } | null>(`/ai/log/${id}`, null, {
      silent: true,
      onHttpError: (s, d) => { durum = s; detay = d || ""; },
    }).then((r) => setGecmisler((g) => ({
      ...g,
      [id]: Array.isArray(r?.data?.review_history) ? r!.data!.review_history! : oncekiHatasi(durum, detay, r != null),
    })));
  }, [expanded, items, gecmisler]);
  // 2-F §10 #11 (D5): hata önbellekte KALICI değil — kart kapanıp açılınca yeniden denenir (503 / ağ hatası geçicidir; eylem metni
  // "kaydı kapatıp yeniden açın" der). Başarılı liste ve uçuştaki istek kalır.
  useEffect(() => {
    setGecmisler((g) => {
      const kalan = Object.fromEntries(Object.entries(g).filter(([, v]) => Array.isArray(v) || v === "yukleniyor"));
      return Object.keys(kalan).length === Object.keys(g).length ? g : kalan;
    });
  }, [expanded]);


  // ORTA fix: before_id keyset ile "Daha Fazla Yükle" → 300'den fazla AI analizi olan (araştırma) kullanıcının
  // ESKİ kayıtları artık erişilebilir (eskiden ilk 300'de takılıydı; filtre çipleri de eksik üretiliyordu).
  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || items.length === 0) return;
    setLoadingMore(true);
    const beforeId = items[items.length - 1]?.id;
    const res = await apiGet<{ status: string; data: AiAnalysis[] }>(
      `/ai/log?limit=${AI_HISTORY_LIMIT}&before_id=${beforeId}`,
      { status: "error", data: [] }
    );
    if (res.status === "success") {
      const data = Array.isArray(res.data) ? res.data : [];
      setItems((prev) => [...prev, ...data]);
      setHasMore(data.length === AI_HISTORY_LIMIT);
    }
    setLoadingMore(false);
  }, [loadingMore, hasMore, items]);

  useEffect(() => {
    load();
  }, [load]);

  // Filtre çipleri için benzersiz modül-etiketleri (yüklü kayıtlardan).
  const modules = useMemo(() => {
    const seen = new Set<string>();
    for (const it of items) {
      const lbl = it.module_label || it.module_id;
      if (lbl) seen.add(lbl);
    }
    return Array.from(seen);
  }, [items]);

  // HASTA FİLTRESİ (2026-08-07): "bu hastaya hangi AI modülü uygulandı, sonucu neydi?"
  // sorusunun cevabı tek dokunuşla görünsün. Liste yüklü kayıtlardan türetilir.
  const hastalar = useMemo(() => {
    // ⚠️ D2.70 · Y103: kimliksizken kayıt gösterilmez — hasta adı çipleri de.
    if (!myEmail) return [];
    // ⚠️ D2.71 (B-6.18 · B-6.20 · O-B.2): çipler KAPSAM İÇİ kayıtlardan ve hasta KİMLİĞİYLE kurulur. Eskiden ham listeden ve
    // ADLA kuruluyordu → ev sahibi başka hekimin hastasının adını çipte görüyordu (KVKK) ve aynı adlı iki hayvan tek çipte
    // birleşiyor, süzme + takip eğrisi iki hayvanı karıştırıyordu. Aynı görünen ad birden çok hastaya aitse etiket ayırt
    // edici sonek alır (kimliğin son 4 hanesi; kimliksiz ESKİ kayıtlar "eski kayıt"). Kapı: __tests__/aiGecmisiHastaCipleri.D271.web.test.tsx.
    const anahtarlar = new Map<string, { ad: string; kimlik: string }>();
    for (const it of items) {
      if (!it.patient_name || !kapsamda(it, etkinScope, myEmail)) continue;
      const anahtar = kayitHastaAnahtari(it);
      if (anahtar && !anahtarlar.has(anahtar)) anahtarlar.set(anahtar, { ad: it.patient_name, kimlik: it.patient_uuid || "" });
    }
    const adSayisi = new Map<string, number>();
    for (const { ad } of anahtarlar.values()) adSayisi.set(ad, (adSayisi.get(ad) || 0) + 1);
    return Array.from(anahtarlar, ([anahtar, { ad, kimlik }]) => ({
      anahtar,
      etiket: (adSayisi.get(ad) || 0) > 1 ? `${ad} · ${kimlik ? `#${kimlik.slice(-4)}` : i18n.t("ai.gecmis.eskiKayit")}` : ad,
    })).sort((a, b) => a.etiket.localeCompare(b.etiket, "tr"));
  }, [items, myEmail, etkinScope, t]);
  // Kapsam değişip seçili hasta listeden çıkarsa süzgeç "Tüm hastalar"a döner (boş listeye kilitli kalmasın).
  useEffect(() => {
    if (hastaFiltre !== "__all__" && !hastalar.some((h) => h.anahtar === hastaFiltre)) setHastaFiltre("__all__");
  }, [hastalar, hastaFiltre]);
  const seciliHastaEtiketi = hastalar.find((h) => h.anahtar === hastaFiltre)?.etiket ?? "";

  const shown = useMemo(
    () => items.filter((it) => {
      // ⚠️ DENETİM 2026-09-12: burada `inScope`un ÜÇÜNCÜ kopyası vardı (diğer ikisi
      // PatientScreen ve TreatmentHistoryScreen'deydi). Üç kopya sessizce ayrışır ve
      // "Benim / Tüm Klinik" ayrımı ekranlar arasında FARKLI davranır — sahibin
      // "düzgün çalışıyor mu?" diye sorduğu şeyin ta kendisi. Tek kaynak: patientScope.
      // ("Benim" = operator_email eşleşen VEYA sahipsiz → hiçbir analiz kaybolmaz.)
      if (!kapsamda(it, etkinScope, myEmail)) return false;
      if (hastaFiltre !== "__all__" && kayitHastaAnahtari(it) !== hastaFiltre) return false;
      return filter === "__all__" || (it.module_label || it.module_id) === filter;
    }),
    [items, filter, hastaFiltre, etkinScope, myEmail]
  );

  // UX-076 (Y562): yıkıcı "Geçmişi Sil" başlıktaki 16 px yazıydı (HEPSİNİ siler) → "Seç" kipine taşındı (onay AYNEN). Seçim YALNIZ ekranda
  // görünen kayıtlara kapanır (`useCokluSecim` hayalet seçim kuralı); silme isteği yalnız KİMLİĞİN KENDİ kayıtlarıyla gider (D2.20 · Y83).
  const secim = useCokluSecim<number>(shown.map((x) => x.id));
  const [topluSiliniyor, setTopluSiliniyor] = useState(false);
  const { secimModu: secimAcik, secimModunuDegistir } = secim;
  // INC-D-42 ile aynı kural: liste BOŞALINCA (tümü silindi) seçim kipi kapanır — sonraki kayıt seçim kipinde gelmez.
  const listeBos = !loading && !error && items.length === 0;
  useEffect(() => {
    if (listeBos && secimAcik) secimModunuDegistir();
  }, [listeBos, secimAcik, secimModunuDegistir]);
  const secilenleriSil = async () => {
    // Kimliksizken seçili kayıt OLAMAZ (test: AiHistory.UX076 "kimliksizken seçilecek kayıt yok"); boş e-posta sahipsiz kayıtla eşleşmesin
    // diye korunur (Y103 fail-closed).
    /* istanbul ignore next -- ULASILAMAZ: kimliksizken liste (`shown`) boş, seçim yalnız ekrandaki kayıtlara kapanır */
    if (kimlikYok) {
      await kimlikIste(i18n.t("ai.gecmis.eylemSilme"));
      return;
    }
    const secilen = secim.seciliKimlikler;
    if (secilen.length === 0 || topluSiliniyor) return;
    const sahipler = new Map(items.map((x) => [x.id, (x.operator_email || "").trim().toLowerCase()]));
    const kendi = secilen.filter((id) => sahipler.get(id) === myEmail);
    if (kendi.length === 0) {
      await platformConfirm(i18n.t("ai.gecmis.silinemez"), yalnizKendiSilmeMetni(clinic));
      return;
    }
    const kalan = secilen.length - kendi.length;
    const kept = evSahibi
      ? t("ai.gecmis.secilenlerdenKalanSahip", { count: kalan })
      : isResearcher ? t("ai.gecmis.secilenlerdenKalanArastirma", { count: kalan }) : t("ai.gecmis.secilenlerdenKalan", { count: kalan });
    const govde = i18n.t("ai.gecmis.secilenleriSilGovde", { count: kendi.length }) + (kalan > 0 ? ` ${kept}` : "");
    if (!(await platformConfirm(i18n.t("ai.gecmis.secilenleriSilBaslik"), govde, i18n.t("ortak.sil"), { tehlikeli: true }))) return;
    setTopluSiliniyor(true);
    // DS-08: TEK istek, sunucuda tek işlem (bağlantı koparsa yarısı silinmiş kalmaz); yanıt silinenlerin kimliğini verir (`silinen`).
    let neden = "";
    const r = await apiPost<{ silinen?: number[] } | null>(
      "/ai/log/delete_bulk",
      { ids: kendi.slice(0, BULK_DELETE_MAX), operator_email: myEmail, confirm: TOPLU_SILME_ONAYI },
      null,
      { silent: true, timeoutMs: 30_000, onHttpError: (_durum, detay) => { neden = detay || ""; } },
    );
    const silinen = Array.isArray(r?.silinen) ? r.silinen : null;
    setTopluSiliniyor(false);
    if (!silinen) {
      // Yanıt gelmediyse silinip silinmediği bilinmez → liste yeniden okunur, ekranda gerçek durum kalır.
      secim.temizle();
      emitToast(neden || i18n.t("ai.gecmis.silmeYanitiYok"), "error");
      await load();
      return;
    }
    setItems((prev) => prev.filter((x) => !silinen.includes(x.id)));
    secim.temizle();
    // INC-D-70 (TD-8): ekrandakilerin HEPSİ silindi ama yüklenmemiş eski kayıt var → liste yeniden okunur ("kayıt yok" denmez).
    if (hasMore && shown.every((x) => silinen.includes(x.id))) void load();
    if (silinen.length === kendi.length) emitToast(i18n.t("ai.gecmis.silindi", { count: silinen.length }), "success");
    else emitToast(i18n.t("ai.gecmis.silindiKismi", { n: silinen.length, adet: kendi.length }), "error");
  };

  // ⚠️ SERİ SÜZÜLMÜŞ LİSTEDEN KURULUR (`shown`): ekranda hangi kayıtlar varsa grafik de
  // onları gösterir. Ham `items`ten kurmak, kapsam/modül filtresi aktifken grafiğin
  // listeyle ÇELİŞMESİNE yol açardı.
  const takipSeri = useMemo(
    () => (hastaFiltre === "__all__" ? null : takipSerisiKur(shown)),
    [shown, hastaFiltre],
  );


  return (
    <View style={styles.container}>
      {sections}
      <View style={styles.headerRow}>
        <Text style={styles.count}>{(filter !== "__all__" || hastaFiltre !== "__all__") ? t("ai.gecmis.kayitSayisiFiltreli", { count: shown.length }) : t("ai.gecmis.kayitSayisi", { count: shown.length })}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
          {/* UX-076: kayıt yokken "Seç" gösterilmez (ölü aksiyon); yıkıcı "Geçmişi Sil" yalnız Seç kipinde (aşağıda). */}
          {items.length > 0 ? (
            <TouchableOpacity
              style={[styles.refreshBtn, styles.dokunmaTabani, secim.secimModu && styles.secimAcik]}
              onPress={secim.secimModunuDegistir}
              accessibilityRole="button"
              accessibilityLabel={t("ai.gecmis.secimKipiEtiketi")}
              testID="ai-secim-kipi">
              <Text style={styles.refreshText}>{secim.secimModu ? t("hasta.liste.secimiKapat") : t("hasta.liste.sec")}</Text>
            </TouchableOpacity>
          ) : null}
          {/* INC-A-12 (Y583, SHP-13 h kalanı): "Yenile" 16 px yüksekliğindeydi → dokunma hedefi ≥ 44 px. */}
          <TouchableOpacity style={[styles.refreshBtn, styles.dokunmaTabani]} onPress={load} accessibilityRole="button" accessibilityLabel={t("ai.gecmis.yenileEtiketi")}>
            <RefreshCcw color={colors.primary} size={16} />
            <Text style={styles.refreshText}>{t("ai.gecmis.yenile")}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {canChooseScope(myEmail, roller) ? (
        <View style={styles.segment}>
          <TouchableOpacity style={[styles.segmentBtn, scope === "mine" && styles.segmentBtnActive]} onPress={() => setScope("mine")} accessibilityLabel={t("ai.gecmis.benimEtiket")}>
            <Text style={[styles.segmentText, scope === "mine" && styles.segmentTextActive]} numberOfLines={1}>{t("ai.gecmis.benim")}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.segmentBtn, scope === "all" && styles.segmentBtnActive]} onPress={() => setScope("all")} accessibilityLabel={t("ai.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: SK.tumKapsamKucuk })}>
            <Text style={[styles.segmentText, scope === "all" && styles.segmentTextActive]} numberOfLines={1}>{SK.tumKapsam}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* HASTA çipleri (2026-08-07): hastaya göre süzülünce, altındaki modül çipleri ve kartlar
          "bu hastaya hangi modül uygulandı, sonucu neydi" sorusunu doğrudan cevaplar. */}
      {hastalar.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          <Chip label={SK.tumListeCipi} active={hastaFiltre === "__all__"} onPress={() => setHastaFiltre("__all__")} />
          {hastalar.map((h) => (
            <Chip key={h.anahtar} label={h.etiket} active={hastaFiltre === h.anahtar} onPress={() => setHastaFiltre(h.anahtar)} />
          ))}
        </ScrollView>
      )}

      {modules.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          <Chip label={t("ai.gecmis.tumu")} active={filter === "__all__"} onPress={() => setFilter("__all__")} />
          {modules.map((m) => (
            <Chip key={m} label={m} active={filter === m} onPress={() => setFilter(m)} />
          ))}
        </ScrollView>
      )}

      {/* ⚠️ TAKİP GRAFİĞİ (sahip isteği 2026-09-12, ev sahibi önerisi #4) — YALNIZ BİR HASTA
          SEÇİLİYKEN. "Tüm hastalar"da farklı hayvanların ölçümlerini tek eksene dizmek
          bilgi değil GÜRÜLTÜ üretirdi (bkz. utils/takipSerisi.ts başlığı).
          ⚠️ `takipSerisiKur` null dönerse hiçbir şey çizilmez: tek ölçüm "eğilim" değildir
          ve boş bir eksen "veri mi yok, bozuk mu?" sorusunu doğurur. */}
      {!loading && hastaFiltre !== "__all__" && takipSeri ? (
        <TakipGrafigi seri={takipSeri} hasta={seciliHastaEtiketi} />
      ) : null}

      {secim.secimModu && items.length > 0 ? (
        <View style={styles.secimAlani} testID="ai-secim-alani">
          <SecimCubugu
            seciliSayi={secim.seciliSayi}
            hepsiSecili={secim.hepsiSecili}
            onTumunuSec={secim.tumunuSec}
            onTemizle={secim.temizle}
            onSil={() => void secilenleriSil()}
            onVazgec={secim.secimModunuDegistir}
            siliniyor={topluSiliniyor}
            gizliSayi={hasMore ? 1 : 0}
            testID="ai-secim-cubugu"
          />
          {/* KVKK silme hakkı (2026-08-08): kapsamın TAMAMI, yüklenmemiş sayfalar dahil — ipucu ve onay (`tumunuSil`) aynı `kapsamMetni`. */}
          <View style={styles.tumunuSilSatiri}>
            <Text style={styles.meta}>{t("ai.gecmis.tumunuSilIpucu", { kapsamMetni })}</Text>
            <TouchableOpacity style={[styles.silBtn, styles.tumunuSilBtn]} onPress={tumunuSil}
              accessibilityRole="button"
              accessibilityLabel={kendiKapsami ? t("ai.gecmis.kendiSilEtiketi") : t("ai.gecmis.klinikSilEtiketi")}
              testID="ai-gecmisi-sil">
              <Trash2 color={colors.danger} size={rs(14)} />
              <Text style={styles.silText}>{t("ai.gecmis.gecmisiSil")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {loading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: spacing.xxl }} />
      ) : error ? (
        <Text style={styles.empty}>{t("ai.gecmis.yuklenemedi")}</Text>
      ) : shown.length === 0 ? (
        <Text style={styles.empty}>
          {!myEmail
            ? kimlikIstemi(kimlikIstemiMetni(), kimlikDbOkunamiyor)
            : filter !== "__all__"
            ? filterEmpty
            : t("ai.gecmis.kayitYok", { ekran: aiMenuAdi })}
        </Text>
      ) : (
        <View style={styles.list}>
  {/* [S4 adım 3] İç dikey ScrollView KALDIRILDI: kabuk (AppShell) zaten tek kaydırıcı ve
  keyboardShouldPersistTaps='handled' taşıyor. İç ScrollView'ın yükseklik sınırı
  olmadığı için kendi kaydırmasını hiç üretmiyordu; ama klavye açıkken dokunuşu
  yutup 'Kaydet/Bağlan' düğmelerini İKİ dokunuş gerektiriyordu. */}
          {shown.map((it) => {
            const open = expanded === it.id;
            const rows = open ? detailRows(it.result_detail) : [];
            return (
              <View key={it.id}>
                <Card style={styles.card}>
                  {/* 🔴 SAHA ARIZASI (2026-09-09): genisletme dokunusu ESKIDEN KARTIN TAMAMINI sariyordu
                      (toggle Card'i sariyordu). "Duzelt"e basip cikan "Dogru teshis"
                      kutusuna YAZMAK ICIN dokununca kart KAPANIYOR ve yazilan metin kayboluyordu:
                      TextInput dokunusu web'de tiklama olarak YUKARI SIZAR ve ust Touchable'in
                      onPress'ini tetikler (ic Touchable'lar sizmayi durdurur, TextInput DURDURMAZ).
                      Cozum yapisal: dokunus YALNIZ BASLIK bolgesinde; govde (detay + hekim
                      degerlendirmesi + silme) Touchable'in DISINDA. Boylece govdedeki hicbir
                      etkilesim akordeonu kapatamaz.
                      Kapi: pf/src/screens/__tests__/aiGecmisiAkordeon.test.tsx */}
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => (secim.secimModu ? secim.degistir(it.id) : setExpanded(open ? null : it.id))}
                    {...(secim.secimModu
                      ? {
                          // INC-D-70 (PUI-8): seçim kipinde başlık BÜTÜNÜYLE onay kutusudur — ekran okuyucu eylemi ve seçili durumu söyler.
                          accessibilityRole: "checkbox" as const,
                          accessibilityState: { checked: secim.secilimi(it.id) },
                          accessibilityLabel: t("ai.gecmis.secimEtiketi", { ad: it.module_label || it.module_id || "AI" }),
                          testID: `ai-secim-${it.id}`,
                        }
                      : {
                          accessibilityRole: "button" as const,
                          accessibilityState: { expanded: open },
                          accessibilityLabel: t("ai.gecmis.kayitEtiketi", { ad: it.module_label || it.module_id || "AI", acik: open ? t("ai.gecmis.acikEk") : "" }),
                          accessibilityHint: open ? t("ai.gecmis.ayrintiKapat") : t("ai.gecmis.ayrintiAc"),
                        })}
                  >
                    <View style={styles.cardHead}>
                      {/* UX-076: seçim kipinde başlık dokunuşu SEÇER (ayrıntı açmaz — iki eylem aynı dokunuşa bindirilmez). */}
                      {secim.secimModu ? (
                        <View style={[styles.onayKutusu, secim.secilimi(it.id) && styles.onayKutusuSecili]}>
                          {secim.secilimi(it.id) ? <Check color={colors.white} size={16} /> : null}
                        </View>
                      ) : null}
                      <Brain color={colors.primary} size={18} />
                      <Text style={styles.module} numberOfLines={1}>{it.module_label || it.module_id || "AI"}</Text>
                      <ReviewBadge status={it.review_status} />
                      {open ? <ChevronDown color={colors.textMuted} size={16} /> : <ChevronRight color={colors.textMuted} size={16} />}
                    </View>

                    {it.result_summary ? <Text style={styles.summary}>{aiOzetGosterimi(it.result_summary)}</Text> : null}

                    <View style={styles.metaRow}>
                      <Text style={styles.meta}>{fmtDate(it.created_at)}</Text>
                      {it.patient_name ? <Text style={styles.meta} numberOfLines={1}>· {it.patient_name}</Text> : null}
                      {it.mode ? <Text style={styles.badge}>{modeEtiketi(it.mode) || it.mode}</Text> : null}
                    </View>
                  </TouchableOpacity>

                  {open && !secim.secimModu ? (
                    <View style={styles.detail}>
                      {/* ⚠️ INC-D-69 (7) / D1.E09: ev sahibine örtülü yüzde uyarısız "ağrı yok" güvencesi verilmez — teknik satırlar ev
                          sahibinde kalktı (TEL-4), uyarı sonuç kartındaki (AiHubScreen) metinle burada da durur. */}
                      {evSahibi && noktaDogrulanmadiMi(it.result_detail) ? (
                        <Text style={styles.detailLine} testID={`ai-nokta-uyarisi-${it.id}`}>{t("ai.hayvanSahibi.noktaUyarisi")}</Text>
                      ) : null}
                      {/* ⚠️ ANALİZİ PAYLAŞ (sahip isteği 2026-09-12, ev sahibi önerisi #3):
                          ev sahibi sonucu veterinerine gönderemiyordu — PDF üretimi yalnız
                          SEANS kayıtları içindi. Ekran görüntüsü eksik (sayısal detay kaybolur)
                          ve kayıtsızdı. Artık kaydın kendi PDF'i üretilir.
                          ⚠️ Masaüstünde dosya MASAÜSTÜNE yazılır, telefonda paylaşım sayfası
                          açılır — `downloadFileWithAuth` bu farkı zaten yönetiyor. */}
                      <TouchableOpacity
                        style={styles.paylasBtn}
                        onPress={() =>
                          downloadFileWithAuth(
                            withReportClinic(`${serviceConfig.apiBaseUrl}/ai/log/${it.id}/pdf`, reportClinic(userMode, session?.profile)), // DS-07
                            `PEMF_AI_${it.patient_name || "analiz"}_${it.id}.pdf`,
                            // ⚠️ `emitToast` (köprü) kullanılır, `useToast` DEĞİL: bu ekran
                            // sağlayıcısız da render ediliyor (mevcut akordeon testleri
                            // öyle kuruyor) ve `useToast` sağlayıcı yokken FIRLATIYOR —
                            // yani bir paylaşım düğmesi eklemek, ilgisiz dört testi
                            // kırıyordu. Köprü kayıtlı değilse sessizce false döner.
                            // `GlobalEmergencyStop` da aynı sebeple köprüyü kullanıyor.
                            (m, tur) => { emitToast(m, tur); },
                            // UX-051: bilgisayarda ileti başka profilin ekranını ANMAZ + kaydın yanında [Klasörü aç] (telefonda paylaş penceresi AYNEN).
                            {
                              kaydedildi: (ad) => {
                                emitToast(t("seans.indir.raporlaraKaydedildiYalin", { ad }), "success");
                                setKaydedilenler((onceki) => new Set(onceki).add(it.id));
                              },
                            },
                          )
                        }
                        accessibilityRole="button"
                        accessibilityLabel={t("ai.gecmis.paylasEtiketi", { ad: it.module_label || it.module_id })}
                        testID={`ai-paylas-${it.id}`}>
                        <Share2 color={colors.primary} size={rs(14)} />
                        <Text style={styles.paylasText}>{evSahibi ? raporDugmesiEtiketi() : t("ai.gecmis.paylas")}</Text>
                      </TouchableOpacity>
                      {kaydedilenler.has(it.id) ? (
                        <TouchableOpacity
                          style={styles.paylasBtn}
                          onPress={() => void raporKlasorunuAc()}
                          accessibilityRole="button"
                          accessibilityLabel={t("seans.indir.klasoruAcEtiketi")}
                          testID={`ai-klasoru-ac-${it.id}`}>
                          <Text style={styles.paylasText}>{t("seans.indir.klasoruAc")}</Text>
                        </TouchableOpacity>
                      ) : null}
                      {evSahibi ? null : (
                      <>
                      {it.input_type ? <Text style={styles.detailLine}>{t("ai.gecmis.girdiTipi", { tip: girdiAdi(it.input_type) || it.input_type })}</Text> : null}
                      {it.confidence != null ? (
                        <Text style={styles.detailLine}>{t("ai.gecmis.guven", { yuzde: yuzdeMetni(it.confidence) })}</Text>
                      ) : null}
                      {rows.length > 0 ? (
                        <View style={styles.detailGrid}>
                          {rows.map((r, i) => (
                            <View key={i} style={styles.detailRow}>
                              <Text style={styles.detailKey}>{r.label}</Text>
                              <Text style={styles.detailValue} selectable>{r.value}</Text>
                            </View>
                          ))}
                        </View>
                      ) : (
                        <Text style={styles.detailLine}>{t("ai.gecmis.ekDetayYok")}</Text>
                      )}

                      {/* HEKİM DEĞERLENDİRMESİ (2026-08-06): AI çıktısı öneri, klinik karar hekimin.
                          Karar kaydın YANINA yazılır; AI sonucu değişmez. */}
                      {/* ⚠️ B2-3.6 (2-B incelemesi): `key` = kimlik — kimlik değişince bileşen yeniden kurulur, yerel "gerekçeniz
                          korunuyor" iletisi de (B2B-2 taslağı düşürdüğü gibi) düşer; yeni hekime ait olmayan bir hata gösterilmez. */}
                      <AiReviewControls
                        key={myEmail}
                        status={it.review_status}
                        note={it.review_note}
                        reviewedBy={it.reviewed_by}
                        reviewedAt={it.reviewed_at ? fmtDate(it.reviewed_at) : ""}
                        busy={reviewing === it.id}
                        onSubmit={(st, nt) => submitReview(it.id, st, nt)}
                        taslak={taslaklar[it.id]}
                        onTaslakDegis={(tas) => setTaslaklar((p) => ({ ...p, [it.id]: tas }))}
                      />

                      {/* Y122 (S-C.4): ÖNCEKİ DEĞERLENDİRMELER — karar, metin, hekim, zaman (eskiden yeniye). PDF'e GİRMEZ. */}
                      {(it.review_history_count ?? 0) > 0 ? (
                        <View style={styles.onceki}>
                          <Text style={styles.detailKey}>{t("ai.gecmis.oncekiDegerlendirmeler", { adet: it.review_history_count })}</Text>
                          {gecmisler[it.id] === undefined || gecmisler[it.id] === "yukleniyor" ? (
                            <ActivityIndicator color={colors.primary} />
                          ) : !Array.isArray(gecmisler[it.id]) ? (
                            <Text style={styles.detailLine}>
                              {/* 2-F §10 #11: neden ayrı — 428 bugünkü metin, Y113 arıza + çare, sunucu / ağ kendi eylemi. */}
                              {gecmisler[it.id] === "hataSunucu"
                                ? t("ai.gecmis.oncekiYuklenemediSunucu")
                                : gecmisler[it.id] === "hataAg"
                                  ? t("ai.gecmis.oncekiYuklenemediAg")
                                  : kimlikIstemi(t("ai.gecmis.oncekiYuklenemedi"), gecmisler[it.id] === "hataKimlikDb")}
                            </Text>
                          ) : (
                            (gecmisler[it.id] as OncekiDegerlendirme[]).map((g, i) => (
                              <View key={i} style={styles.oncekiSatir}>
                                <Text style={styles.detailLine}>
                                  {reviewEtiketi(g.status) || g.status} · {g.reviewed_by || t("ai.gecmis.imzasiz")}
                                  {g.reviewed_at ? ` · ${fmtDate(g.reviewed_at)}` : ""}
                                </Text>
                                {g.note ? <Text style={styles.oncekiMetin} selectable>{g.note}</Text> : null}
                              </View>
                            ))
                          )}
                        </View>
                      ) : null}
                      </>
                      )}

                      {/* KVKK: tek kaydı silme. Kart AÇIKKEN ve "⋯ Diğer işlemler" açılınca görünür (UX-104: paylaşın altında aynı boyda
                          kırmızı düğme değil) — kazara dokunma riski yok; geri alınamaz silme onayı AYNEN (kaydiSil). */}
                      <TouchableOpacity
                        style={styles.digerBtn}
                        onPress={() => setDigerAcik(digerAcik === it.id ? null : it.id)}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: digerAcik === it.id }}
                        accessibilityLabel={t("ai.sonucKarti.digerIslemler")}
                        testID={`ai-diger-${it.id}`}>
                        <Text style={styles.digerText}>⋯</Text>
                      </TouchableOpacity>
                      {digerAcik === it.id ? (
                        <TouchableOpacity
                          style={styles.silBtn}
                          disabled={silinen === it.id}
                          onPress={() => kaydiSil(it.id)}
                          accessibilityRole="button"
                          accessibilityLabel={t("ai.gecmis.kaydiSilEtiketi", { ad: it.module_label || it.module_id })}>
                          <Trash2 color={colors.danger} size={rs(14)} />
                          <Text style={styles.silText}>
                            {silinen === it.id ? t("ai.gecmis.siliniyor") : t("ai.gecmis.kaydiSil")}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  ) : null}
                </Card>
              </View>
            );
          })}
          {hasMore && (
            <TouchableOpacity
              style={{ marginTop: spacing.md, paddingVertical: spacing.md, alignItems: "center", borderRadius: radius.md, borderWidth: 1, borderColor: colors.border }}
              onPress={loadMore}
              disabled={loadingMore}
              accessibilityRole="button"
              accessibilityLabel={t("ai.gecmis.dahaFazlaEtiket")}
            >
              {loadingMore ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.primary, fontWeight: "700" }}>{t("seans.gecmis.dahaFazla")}</Text>}
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

/**
 * [S3 adım 5] Yerel çip ORTAK `Chip` ilkeline devredildi. Eski gövde `paddingVertical: spacing.xs`
 * ile 320 px'te 26 px yükseklikte kalıyordu (erişilebilirlik tabanı 40). Renkler style/activeStyle
 * ile aynen taşındığı için GÖRSEL DEĞİŞİKLİK YOK; yalnız dokunma alanı büyüdü.
 */
function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <OrtakChip
      label={label}
      active={active}
      onPress={onPress}
      accessibilityLabel={t("ai.gecmis.filtreEtiketi", { label })}
      style={styles.chip}
      activeStyle={styles.chipActive}
      textStyle={styles.chipText}
      activeTextStyle={styles.chipTextActive}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, width: "100%", maxWidth: layoutMax.icerik, alignSelf: "center" },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  count: { color: colors.textMuted, fontSize: typography.small, fontWeight: "600" },
  refreshBtn: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  dokunmaTabani: { minHeight: touch.min, minWidth: touch.min, justifyContent: "center", paddingHorizontal: spacing.sm },
  secimAcik: { backgroundColor: colors.bgAlt, borderRadius: radius.md },
  secimAlani: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  tumunuSilSatiri: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: spacing.sm },
  tumunuSilBtn: { marginTop: 0, paddingHorizontal: spacing.md },
  onayKutusu: {
    width: touch.min,
    height: touch.min,
    borderRadius: rs(6),
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  onayKutusuSecili: { backgroundColor: colors.primary, borderColor: colors.primary },
  silBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: rs(6),
            marginTop: spacing.sm, paddingVertical: rs(10), borderRadius: radius.md,
            borderWidth: 1, borderColor: colors.danger, minHeight: touch.min },
  silText: { color: colors.danger, fontWeight: "700", fontSize: rf(12) },
  digerBtn: { alignSelf: "flex-start", minHeight: touch.min, minWidth: touch.min, alignItems: "center", justifyContent: "center", marginTop: spacing.xs },
  digerText: { color: colors.textMuted, fontWeight: "800", fontSize: rf(18) },
  // Paylaş düğmesi silme ile AYNI ölçüde (dokunma tabanı `touch.min`), rengi birincil:
  // yıkıcı olmayan eylem kırmızıyla aynı görünmemeli.
  paylasBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: rs(6),
               marginTop: spacing.sm, paddingVertical: rs(10), borderRadius: radius.md,
               borderWidth: 1, borderColor: colors.primary, minHeight: touch.min },
  paylasText: { color: colors.primary, fontWeight: "700", fontSize: rf(12) },
  refreshText: { color: colors.primary, fontSize: typography.small, fontWeight: "700" },
  segment: { flexDirection: "row", backgroundColor: colors.bgAlt, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: rs(4), gap: rs(4), marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  segmentBtn: { flex: 1, paddingVertical: spacing.sm, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  // INC-D-3 (UX-075): beyaz yazı #4F8CFF zeminde 3,2 : 1 idi → koyu birincil (≥ 5,4 : 1).
  segmentBtnActive: { backgroundColor: colors.primaryStrong },
  segmentText: { color: colors.textMuted, fontSize: typography.caption, fontWeight: "700" },
  segmentTextActive: { color: colors.white },
  chipsRow: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgAlt,
  },
  chipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  chipText: { color: colors.textMuted, fontSize: typography.caption, fontWeight: "600", maxWidth: rf(160) },
  chipTextActive: { color: colors.primary },
  // [S4 adım 3] Alt boşluk TEK yerde: AppShell içerik ScrollView'ı rs(160)+güvenli alan (mobil) /
  // rs(84) (masaüstü) veriyor. Ekranın kendi paddingBottom'ı bunun ÜSTÜNE binip sayfa sonunda
  // ~200 px ölü alan bırakıyordu.
  list: { padding: spacing.lg, gap: spacing.md },
  card: { padding: spacing.md, gap: spacing.xs },
  cardHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  module: { flex: 1, color: colors.text, fontSize: typography.subtitle, fontWeight: "800" },
  summary: { color: colors.text, fontSize: typography.body },
  metaRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.xs },
  meta: { color: colors.textMuted, fontSize: typography.caption },
  badge: {
    color: colors.primary,
    fontSize: typography.caption,
    fontWeight: "700",
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    overflow: "hidden",
  },
  detail: { marginTop: spacing.sm, gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  detailLine: { color: colors.textSubtle, fontSize: typography.small },
  detailGrid: { marginTop: spacing.xs, gap: 2 },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingVertical: 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  detailKey: { color: colors.textMuted, fontSize: typography.small, flexShrink: 0 },
  onceki: { marginTop: spacing.sm, gap: spacing.xs },
  oncekiSatir: { borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: spacing.sm },
  oncekiMetin: { color: colors.text, fontSize: typography.small },
  detailValue: { color: colors.text, fontSize: typography.small, fontWeight: "600", flex: 1, textAlign: "right" },
  empty: { color: colors.textMuted, fontSize: typography.body, textAlign: "center", padding: spacing.xxl, lineHeight: rf(22) },
});
