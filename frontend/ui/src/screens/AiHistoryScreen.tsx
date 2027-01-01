// Author: mertaygn, cglrgrkn
/**
 * Geçmiş › Yapay zekâ (tasarım s. 40, 118–121, 143): güne göre gruplu sonuçlar, sağda basılan sonucun ayrıntısı; dar ekranda ayrıntı satırın
 * altında açılır. Hayvan sahibinin listesi günlük dilledir ve hayvana göre süzülür. Karar, silme ve kapsam kuralları `utils/patientScope`tadır.
 */
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Cat, History, ListChecks, RefreshCw, ScanSearch, Unplug } from "lucide-react-native";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { AnalysisDetail, type EarlierReview, type EarlierReviews, type EarlierReviewsError } from "@/components/domain/AnalysisDetail";
import { AnalysisHistoryRow } from "@/components/domain/AnalysisHistoryRow";
import { reviewEtiketi, type DegerlendirmeTaslagi, type ReviewStatus } from "@/components/domain/AiReviewControls";
import { FollowChart } from "@/components/domain/FollowChart";
import type { MenuAction } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/Button";
import { Chip, ChipRow } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterChip, FilterMenu } from "@/components/ui/FilterMenu";
import { List, ListGroupHeader, ListSkeleton } from "@/components/ui/ListRow";
import { ListToolbar, SearchField, TOOLBAR_COMPACT, ToolbarButton, useLandscapeList } from "@/components/ui/ListToolbar";
import { Page } from "@/components/ui/Page";
import { Panel } from "@/components/ui/Panel";
import { DeleteAllRow, SelectBar, SelectionPanel } from "@/components/ui/SelectBar";
import { Tabs } from "@/components/ui/Tabs";
import { useAppNav } from "@/context/AppNavContext";
import { useAuth } from "@/context/AuthContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import { useUserMode } from "@/context/UserModeContext";
import { useMultiPick } from "@/hooks/useMultiPick";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { useRetryOnReconnect } from "@/hooks/useRetryOnReconnect";
import { useSidePanel } from "@/hooks/useSidePanel";
import { useUnpaired } from "@/hooks/useUnpaired";
import { deleteAiRecords } from "@/services/aiRecordDelete";
import { onAnalysisSaved } from "@/services/analysisSaved";
import { apiGet, apiPost, platformConfirm } from "@/services/apiClient";
import { IDENTITY_DB_CODE } from "@/services/apiErrors";
import { serviceConfig } from "@/services/config";
import { isDesktopHost } from "@/services/desktopSession";
import { downloadFileWithAuth } from "@/services/downloadFile";
import { emitToast } from "@/services/toastBridge";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { groupByDay, recordDateTime, recordModule, recordSummary, type AnalysisRecord } from "@/utils/analysisRecord";
import {
  canChooseScope,
  deleteScope,
  effectiveScope,
  inScope,
  kimlikDbArizaMi,
  kimlikDbOkunamiyorMetni,
  kimlikIstemiMetni,
  personTerm,
  kimlikIstemi,
  type PatientScope,
  yalnizKendiSilmeMetni,
} from "@/utils/patientScope";
import { profilSozlugu } from "@/utils/profileTerms";
import { nameText, valueOr } from "@/utils/removedValue";
import { reportClinic, withReportClinic } from "@/utils/reportIdentity";
import { searchableDates, splitBySearch } from "@/utils/searchTier";
import { kapsamda, kayitHastaAnahtari } from "@/utils/lastResult";
import { takipSerisiKur } from "@/utils/followSeries";

/** 2-F incelemesi §10 #11 (D5): önceki değerlendirmeler NEDEN yüklenemedi — eskiden hepsi "hekim seçin" diyordu (503 / ağ hatasında
 *  yanlış eylem). 428 = kimlik gerekli (Y113 gövdesiyle: kimlik veritabanı okunamıyor) · başka HTTP hatası = sunucu (503 kayıt DB'si vb.)
 *  · yanıt yok = ağ. Kapı: screens/__tests__/aiHistoryPreviousReviews.Y122.web.test.tsx */
const oncekiHatasi = (durum: number, detay: string, neden: string | null, yanitVar: boolean): EarlierReviewsError =>
  durum === 428 ? (neden === IDENTITY_DB_CODE || kimlikDbArizaMi(detay) ? "hataKimlikDb" : "hataKimlik") : durum || yanitVar ? "hataSunucu" : "hataAg";

const AI_HISTORY_LIMIT = 300; // sayfa başına çekilen maks. kayıt (backend before_id keyset-pagination'a hazır)
/** Hayvan sahibinde sekme olabilecek en çok hayvan; fazlası süzgeç menüsünde (sekmeler listenin önünü kaplamasın). */
const OWNER_TABS_MAX = 4;

/** Analiz kaydında tür yazmaz; hayvanın kartından, kimliğiyle okunur. Liste bunu beklemez (uyarı gelince eklenir); okunamazsa ya da kart silinmişse
 *  uyarı yazılmaz, liste yenilenince yeniden denenir. Uç bütün kliniği döndürür: yalnız kişinin görebileceği kartlar tutulur, kimlik değişince yeniden okunur. */
function useSpeciesOf(items: AnalysisRecord[], scope: PatientScope, myEmail: string): (record: AnalysisRecord) => string | undefined {
  const view = `${scope}|${myEmail}`;
  const [known, setKnown] = useState<{ view: string; species: Map<string, string> } | null>(null);
  const species = known?.view === view ? known.species : null;
  const needed = species === null && items.some((x) => x.patient_uuid);
  useEffect(() => {
    if (!needed) return undefined;
    let live = true;
    void apiGet<{ data?: { id?: string; species?: string | null; operator_email?: string | null }[] } | null>("/patients", null, { silent: true }).then((r) => {
      if (live && Array.isArray(r?.data)) setKnown({ view, species: new Map(r.data.filter((p) => inScope(p, scope, myEmail)).map((p) => [String(p.id ?? ""), p.species ?? ""])) });
    });
    return () => { live = false; };
  }, [needed, items, view, scope, myEmail]);
  return (record) => (record.patient_uuid ? species?.get(record.patient_uuid) : undefined);
}

/** Listenin okumaları sıradadır: okuma sürerken gelen haber (`look`), okuma bitince bir kez daha baktırır; o okumanın cevabında yeni kayıt olmayabilir. */
function createLateLook() {
  let busy = 0;
  let missed = false;
  let read: (() => Promise<void>) | null = null; // yalnız ekran açıkken
  const begin = () => {
    busy += 1;
    return () => { busy -= 1; if (missed) look(); };
  };
  const look = () => {
    missed = busy > 0;
    if (!missed && read) void read().then(begin());
  };
  return { begin, look, attach: (f: () => Promise<void>) => { read = f; return () => { read = null; }; } };
}

export function AiHistoryScreen({ sections }: { sections?: ReactNode }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { contentWidth } = useResponsive();
  const beside = useSidePanel();
  const { navigateTo } = useAppNav();
  const [items, setItems] = useState<AnalysisRecord[]>([]);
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
  const [query, setQuery] = useState("");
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
  // Y113: kimlik veritabanı okunamıyorsa kimliksiz istemler arızayı ve çareyi söyler ("Hekim seçin" DEMEZ).
  const kimlikDbOkunamiyor = Boolean(op?.kimlikDbOkunamiyor);
  // ⚠️ B2B-2 (2-B, D2.E12'nin kendi açığı — ölçüldü): yarım değerlendirme taslağı KİMLİĞE aittir. Kimlik değişince
  // (operatör geçişi, kilit) taslaklar DÜŞER — aksi hâlde Dr. B, Dr. A'nın yazdığı red gerekçesini görüp kendi adıyla
  // gönderebiliyordu. Kapı: screens/__tests__/aiReview.D242.E12.web.test.tsx (B2B-2).
  useEffect(() => { setTaslaklar({}); }, [myEmail]);
  // ⚠️ Y122 / Y126: önceki değerlendirmelerin METİNLERİ liste ucunda yok — kayıt açılınca ayrıntı ucundan (kimlikli) çekilir.
  // Önbellek YALNIZ BELLEKTE ve KİMLİĞE aittir: kimlik değişince düşer (A'nın jetonuyla çekilen metin B'ye gösterilmez).
  const [gecmisler, setGecmisler] = useState<Record<number, EarlierReviews>>({});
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
  // Hekim kendi analizini meslektaşının hastasında da yapmış olabilir: «Benim» seçiliyken de görebildiği bütün kartların türü okunur.
  const speciesOf = useSpeciesOf(items, canChooseScope(myEmail, roller) ? "all" : etkinScope, myEmail);
  // Hekim değerlendirmesi (2026-08-06): hangi kaydın kararı gönderiliyor.
  const [reviewing, setReviewing] = useState<number | null>(null);
  const [silinen, setSilinen] = useState<number | null>(null);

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
  // Kapı: frontend/ui/tests/test_scope_ownership.py::test_KRITIK_AI_gecmisi_KIMLIK_kapisi_TEK_kaynak_OB4 + __tests__/aiIdGate.OB4.web.test.tsx
  const kimlikIste = useCallback(async (eylem: string) => {
    if (kimlikDbOkunamiyor) await platformConfirm(i18n.t("hesap.operator.kimlikDbOkunamiyor"), kimlikDbOkunamiyorMetni());
    else await platformConfirm(personTerm().select, i18n.t("ai.gecmis.kimlikSecin", { eylem }));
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
    const kayit = [recordModule(hedef, evSahibi), nameText(t, hedef.patient_name), recordDateTime(hedef.created_at)].filter(Boolean).join(" · ");
    const onay = await platformConfirm(i18n.t("ai.gecmis.kaydiSilBaslik"), i18n.t("ai.gecmis.kaydiSilGovde", { kayit }), i18n.t("ortak.sil"), { tehlikeli: true });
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
  }, [kimlikYok, kimlikIste, myEmail, items, clinic, evSahibi, t]);

  // ⚠️ `load` BURADA tanımlanır (aşağıda değil): `tumunuSil` onu kullanıyor ve bildirimden
  // ÖNCE erişim, React Compiler'ın tüm bileşende iyileştirmeyi bırakmasına yol açıyordu
  // (`react-hooks/immutability` + 6 adet `preserve-manual-memoization` hatası). Çalışma
  // anında zararsızdı (bağımlılıksız, kararlı) ama yakalanan referans bayat kalabilirdi.
  const [late] = useState(createLateLook);
  const load = useCallback(async () => {
    const done = late.begin();
    setLoading(true);
    setError(false);
    const res = await apiGet<{ status: string; data: AnalysisRecord[] }>(
      `/ai/log?limit=${AI_HISTORY_LIMIT}`,
      { status: "error", data: [] }
    );
    if (res.status === "success") {
      const data = Array.isArray(res.data) ? res.data : [];
      setItems(data);
      setHasMore(data.length === AI_HISTORY_LIMIT); // tam sayfa → daha fazlası olabilir
    } else setError(true);
    setLoading(false);
    done();
    return res.status === "success";
  }, [late]);
  // YT-23 · GEÇ GELEN VERİ: ekran açıkken yazılan kayıt (`onAnalysisSaved`) listenin başına eklenir. Liste yeniden çizilmez, yalnız ekrandaki en yeni
  // kayıttan sonrakiler girer: açık ayrıntı, seçim, süzgeç ve sonradan yüklenen eski sayfalar yerinde kalır, bu arada silinen kayıt geri gelmez.
  const newest = useRef(0);
  useEffect(() => { newest.current = items.reduce((max, x) => Math.max(max, x.id), 0); }, [items]);
  useEffect(() => {
    const detach = late.attach(async () => {
      const after = newest.current;
      const res = await apiGet<{ status: string; data: AnalysisRecord[] }>(`/ai/log?limit=${AI_HISTORY_LIMIT}`, { status: "error", data: [] }, { silent: true });
      if (res.status !== "success" || !Array.isArray(res.data)) return;
      const { data } = res;
      setItems((prev) => [...data.filter((x) => x.id > after && !prev.some((p) => p.id === x.id)), ...prev]);
      if (after === 0) setHasMore(data.length === AI_HISTORY_LIMIT);
      setError(false);
    });
    const stop = onAnalysisSaved(late.look);
    return () => { detach(); stop(); };
  }, [late]);
  /** «Yenile»: liste aynı kalınca basıldığı anlaşılmıyordu (YE-6). Okunamazsa nedenini liste yazar. */
  const reload = async () => { if (await load()) emitToast(t("ai.gecmis.yenilendi"), "success"); };
  const unpaired = useUnpaired(load); // GK6 YENİ-C5: Seanslar sekmesiyle aynı ileti
  useRetryOnReconnect(error, load);

  // ⚠️ Y112 (S-B2.4): cihaz DIŞINDAN (LAN / telefon / tünel) kayıtlı operatörlü klinikte "Tüm Klinik" yalnız KENDİ kayıtları siler
  // (backend kapsamı); sahipsizler ve başka hekimlerinki yalnız cihazın kendi ekranından. Metin gerçeği söyler.
  // Kapı: __tests__/aiClinicDelete.Y112.lan.web.test.tsx (+ .cihaz).
  // ⚠️ Y105 (S-B.2): operatörsüz (tek kullanıcılı) cihazda "kendi" silmesi SAHİPSİZ eski kayıtları da siler (backend kapsamı);
  // metin bunu söyler. Kapı: __tests__/aiOwnDelete.Y105.web.test.tsx
  // ⚠️ INC-D-69 (6): düğmenin yanındaki ipucu da onay penceresi de BU metni gösterir — ipucu eskiden her kapsamda "sahipsiz kayıtlar
  // dahil" diyordu (KVKK: silinmeyecek kayıt silinecek sanılıyordu). Kapı: __tests__/AiHistory.INCD69.scopeAndAlert.test.tsx
  const kapsamMetni = kendiKapsami
    ? (roller.operatorKayitli ? t("ai.gecmis.kapsam.kendi") : evSahibi ? t("ai.gecmis.kapsam.kendiSahipsizSahip") : t("ai.gecmis.kapsam.kendiSahipsiz"))
    : !isDesktopHost() && roller.operatorKayitli
      ? (isResearcher ? t("ai.gecmis.kapsam.uzaktanDiger") : t("ai.gecmis.kapsam.uzaktan"))
      : isResearcher ? t("ai.gecmis.kapsam.klinikArastirma") : t("ai.gecmis.kapsam.klinik"); // Y855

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
    // değerlendirme ESKİ hekimin adıyla imzalanıyordu (ölçüldü). Kapı: screens/__tests__/aiReview.D242.E12.web.
  }, [myEmail, kimlikYok, kimlikIste]);

  // ORTA fix: before_id keyset ile "Daha Fazla Yükle" → 300'den fazla AI analizi olan (araştırma) kullanıcının
  // ESKİ kayıtları artık erişilebilir (eskiden ilk 300'de takılıydı; filtre çipleri de eksik üretiliyordu).
  const loadMore = useCallback(async () => {
    /* istanbul ignore if -- ULASILAMAZ: düğme yalnız eski kayıt varken çizilir, yüklenirken pasif */
    if (loadingMore || !hasMore || items.length === 0) return;
    setLoadingMore(true);
    const beforeId = items[items.length - 1]?.id;
    const res = await apiGet<{ status: string; data: AnalysisRecord[] }>(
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
      if (it.module_label || it.module_id) seen.add(recordModule(it, evSahibi));
    }
    return Array.from(seen);
  }, [items, evSahibi]);

  // HASTA FİLTRESİ (2026-08-07): "bu hastaya hangi AI modülü uygulandı, sonucu neydi?"
  // sorusunun cevabı tek dokunuşla görünsün. Liste yüklü kayıtlardan türetilir.
  const hastalar = useMemo(() => {
    // ⚠️ D2.70 · Y103: kimliksizken kayıt gösterilmez — hasta adı çipleri de.
    if (!myEmail) return [];
    // ⚠️ D2.71 (B-6.18 · B-6.20 · O-B.2): çipler KAPSAM İÇİ kayıtlardan ve hasta KİMLİĞİYLE kurulur. Eskiden ham listeden ve
    // ADLA kuruluyordu → ev sahibi başka hekimin hastasının adını çipte görüyordu (KVKK) ve aynı adlı iki hayvan tek çipte
    // birleşiyor, süzme + takip eğrisi iki hayvanı karıştırıyordu. Aynı görünen ad birden çok hastaya aitse etiket ayırt
    // edici sonek alır (kimliğin son 4 hanesi; kimliksiz ESKİ kayıtlar "eski kayıt"). Kapı: __tests__/aiHistoryPatientChips.D271.web.test.tsx.
    const anahtarlar = new Map<string, { ad: string; kimlik: string }>();
    for (const it of items) {
      if (!it.patient_name || !kapsamda(it, etkinScope, myEmail)) continue;
      const anahtar = kayitHastaAnahtari(it);
      if (anahtar && !anahtarlar.has(anahtar)) anahtarlar.set(anahtar, { ad: nameText(t, it.patient_name), kimlik: it.patient_uuid || "" });
    }
    const adSayisi = new Map<string, number>();
    for (const { ad } of anahtarlar.values()) adSayisi.set(ad, (adSayisi.get(ad) || 0) + 1);
    return Array.from(anahtarlar, ([anahtar, { ad, kimlik }]) => ({
      anahtar,
      etiket: adSayisi.get(ad)! > 1 ? `${ad} · ${kimlik ? `#${kimlik.slice(-4)}` : i18n.t("ai.gecmis.eskiKayit")}` : ad,
    })).sort((a, b) => a.etiket.localeCompare(b.etiket, "tr"));
  }, [items, myEmail, etkinScope, t]);
  // Kapsam değişip seçili hasta listeden çıkarsa süzgeç "Tüm hastalar"a döner (boş listeye kilitli kalmasın).
  useEffect(() => {
    if (hastaFiltre !== "__all__" && !hastalar.some((h) => h.anahtar === hastaFiltre)) setHastaFiltre("__all__");
  }, [hastalar, hastaFiltre]);
  const seciliHastaEtiketi = hastalar.find((h) => h.anahtar === hastaFiltre)?.etiket ?? "";

  const scoped = useMemo(
    () => items.filter((it) => {
      // ⚠️ DENETİM 2026-09-12: burada `inScope`un ÜÇÜNCÜ kopyası vardı (diğer ikisi
      // PatientScreen ve TreatmentHistoryScreen'deydi). Üç kopya sessizce ayrışır ve
      // "Benim / Tüm Klinik" ayrımı ekranlar arasında FARKLI davranır — sahibin
      // "düzgün çalışıyor mu?" diye sorduğu şeyin ta kendisi. Tek kaynak: patientScope.
      // ("Benim" = operator_email eşleşen VEYA sahipsiz → hiçbir analiz kaybolmaz.)
      if (!kapsamda(it, etkinScope, myEmail)) return false;
      if (hastaFiltre !== "__all__" && kayitHastaAnahtari(it) !== hastaFiltre) return false;
      return filter === "__all__" || recordModule(it, evSahibi) === filter;
    }),
    [items, filter, hastaFiltre, etkinScope, myEmail, evSahibi]
  );

  // Kayıtlar sunucuda şifreli durur, orada aranamaz: arama yüklenmiş kayıtlardadır (eksikse boş sonuç "daha fazla yükleyin" der).
  const operatorler = op?.operators;
  // P3-10: cihaza kaydolmamış kişinin kendi kaydında e-posta yerine hesabındaki ad yazar (seansta da ad yazıyor).
  const ownEmail = (session?.email || "").toLowerCase();
  const ownName = session?.profile?.full_name || [session?.profile?.first_name, session?.profile?.last_name].filter(Boolean).join(" ");
  const hekimAdi = useCallback((eposta: string) => {
    const email = (eposta || "").toLowerCase();
    return operatorler?.find((o) => o.email.toLowerCase() === email)?.display_name || (email && email === ownEmail ? ownName : "") || eposta;
  }, [operatorler, ownEmail, ownName]);
  const arama = evSahibi ? "" : query.trim();
  const { exact, similar } = useMemo(
    () => splitBySearch(scoped, arama, (it) => [
      nameText(t, it.patient_name), recordModule(it, false), recordSummary(it), it.review_note, reviewEtiketi(it.review_status ?? ""), hekimAdi(it.operator_email),
      ...searchableDates(String(it.created_at ?? "")), recordDateTime(it.created_at),
    ]),
    [scoped, arama, hekimAdi, t],
  );
  const shown = useMemo(() => [...exact, ...similar], [exact, similar]);

  // UX-076 (Y562): yıkıcı "Tüm Analiz Geçmişini Sil" başlıktaki 16 px yazıydı (HEPSİNİ siler) → "Seç" kipine taşındı (onay AYNEN). Seçim YALNIZ ekranda
  // görünen kayıtlara kapanır (`useMultiPick` hayalet seçim kuralı); silme isteği yalnız KİMLİĞİN KENDİ kayıtlarıyla gider (D2.20 · Y83).
  const secim = useMultiPick<number>(shown.map((x) => x.id));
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
    const { silinen, neden } = await deleteAiRecords(kendi, myEmail);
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

  const yanTelefon = useLandscapeList();
  const dar = contentWidth < TOOLBAR_COMPACT || yanTelefon;
  const yandaki = shown.find((x) => x.id === expanded) ?? shown[0]; // sağda hep bir ayrıntı: basılan, yoksa en yenisi
  const openId = secim.secimModu ? null : beside ? yandaki?.id ?? null : expanded;
  // ⚠️ Y122 (S-C.4): açık kartın önceki değerlendirmeleri (sayısı > 0 ise) ayrıntı ucundan — kimlik kuralı backend'de (kayıtlı
  // operatörlü cihazda jeton; operatörsüz klinik serbest). Başarısızsa "yüklenemedi" (sessiz boş liste YOK).
  // Kapı: screens/__tests__/aiGecmisiEarlierReviewler.Y122.web.test.tsx
  useEffect(() => {
    if (openId == null) return;
    const it = items.find((x) => x.id === openId);
    if (!it || !((it.review_history_count ?? 0) > 0) || gecmisler[openId] !== undefined) return;
    const id = openId;
    setGecmisler((g) => ({ ...g, [id]: "yukleniyor" }));
    // 2-F §10 #11 (D5): durum kodu ve gerekçe hatanın NEDENİNİ ayırır (428 / Y113 / sunucu / ağ) — bkz. `oncekiHatasi`.
    let durum = 0;
    let detay = "";
    let neden: string | null = null;
    void apiGet<{ data?: { review_history?: EarlierReview[] } } | null>(`/ai/log/${id}`, null, {
      silent: true,
      onHttpError: (kod, d, _govde, error) => { durum = kod; detay = d || ""; neden = error.code; },
    }).then((r) => setGecmisler((g) => ({
      ...g,
      [id]: Array.isArray(r?.data?.review_history) ? r!.data!.review_history! : oncekiHatasi(durum, detay, neden, r != null),
    })));
  }, [openId, items, gecmisler]);
  // 2-F §10 #11 (D5): hata önbellekte KALICI değil — kart kapanıp açılınca yeniden denenir (503 / ağ hatası geçicidir; eylem metni
  // "kaydı kapatıp yeniden açın" der). Başarılı liste ve uçuştaki istek kalır.
  useEffect(() => {
    setGecmisler((g) => {
      const kalan = Object.fromEntries(Object.entries(g).filter(([, v]) => Array.isArray(v) || v === "yukleniyor"));
      return Object.keys(kalan).length === Object.keys(g).length ? g : kalan;
    });
  }, [openId]);

  const share = (it: AnalysisRecord) => {
    setExpanded(it.id); // satırdaki PDF düğmesi de kaydı açar: kaydedilince "Klasörü aç" ayrıntıda durur
    void downloadFileWithAuth(
      withReportClinic(`${serviceConfig.apiBaseUrl}/ai/log/${it.id}/pdf`, reportClinic(userMode, session?.profile)), // DS-07
      `PEMF_AI_${valueOr(it.patient_name, "analiz")}_${it.id}.pdf`,
      // ⚠️ `emitToast` (köprü) kullanılır, `useToast` DEĞİL: bu ekran sağlayıcısız da kuruluyor ve `useToast` sağlayıcı yokken FIRLATIYOR.
      (m, tur) => { emitToast(m, tur); },
      // UX-051: bilgisayarda ileti başka profilin ekranını ANMAZ + ayrıntıda [Klasörü aç] (telefonda paylaş penceresi AYNEN).
      {
        kaydedildi: (ad) => {
          emitToast(t("seans.indir.raporlaraKaydedildiYalin", { ad }), "success");
          setKaydedilenler((onceki) => new Set(onceki).add(it.id));
        },
      },
    );
  };
  // 2-F §10 #11: neden ayrı — 428 kimlik istemi, Y113 arıza + çare, sunucu / ağ kendi eylemi.
  const earlierErrorText = (hata: EarlierReviewsError) =>
    hata === "hataSunucu"
      ? t("ai.gecmis.oncekiYuklenemediSunucu")
      : hata === "hataAg"
        ? t("ai.gecmis.oncekiYuklenemediAg")
        : kimlikIstemi(t("ai.gecmis.oncekiYuklenemedi"), hata === "hataKimlikDb");
  const ayrinti = (it: AnalysisRecord, inline: boolean) => (
    <AnalysisDetail
      key={it.id}
      record={it}
      species={speciesOf(it)}
      inline={inline}
      identity={myEmail}
      operator={hekimAdi(it.operator_email)}
      menu={evSahibi || dar}
      deleting={silinen === it.id}
      onDelete={() => void kaydiSil(it.id)}
      onShare={() => share(it)}
      saved={kaydedilenler.has(it.id)}
      reviewing={reviewing === it.id}
      onReview={(st, nt) => submitReview(it.id, st, nt)}
      draft={taslaklar[it.id]}
      onDraft={(tas) => setTaslaklar((p) => ({ ...p, [it.id]: tas }))}
      earlier={gecmisler[it.id]}
      earlierErrorText={earlierErrorText}
      onRetryEarlier={() => setGecmisler((g) => { const y = { ...g }; delete y[it.id]; return y; })}
    />
  );
  const satirlar = (liste: AnalysisRecord[]) => (
    <List>
      {liste.map((it) => {
        const open = !beside && openId === it.id;
        return (
          <AnalysisHistoryRow
            key={it.id}
            record={it}
            species={speciesOf(it)}
            owner={evSahibi}
            checked={secim.secimModu ? secim.secilimi(it.id) : undefined}
            expanded={beside ? undefined : open}
            selected={beside && openId === it.id}
            deleting={silinen === it.id}
            onPress={() => (secim.secimModu ? secim.degistir(it.id) : setExpanded(open ? null : it.id))}
            onPdf={() => share(it)}
            onDelete={() => void kaydiSil(it.id)}
          >
            {open ? ayrinti(it, true) : null}
          </AnalysisHistoryRow>
        );
      })}
    </List>
  );
  const gunler = (liste: AnalysisRecord[]) =>
    groupByDay(liste).map((g) => (
      <View key={`${g.day}-${g.records[0].id}`} testID={`ai-gun-${g.day}`}>
        <ListGroupHeader title={g.day} />
        {satirlar(g.records)}
      </View>
    ));

  const kapsamlar = [
    { key: "mine" as const, label: t("ai.gecmis.benim"), accessibilityLabel: t("ai.gecmis.benimEtiket"), testID: "ai-kapsam-mine" },
    { key: "all" as const, label: SK.tumKapsam, accessibilityLabel: t("ai.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: SK.tumKapsamKucuk }), testID: "ai-kapsam-all" },
  ];
  const kapsamSecilir = canChooseScope(myEmail, roller);
  const filterLabel = (label: string) => t("ai.gecmis.filtreEtiketi", { label });
  const hastaSecenekleri = hastalar.length > 0 ? [{ key: "__all__", label: SK.tumListeCipi }, ...hastalar.map((h) => ({ key: h.anahtar, label: h.etiket }))] : [];
  const modulSecenekleri = modules.length > 0 ? [{ key: "__all__", label: t("ai.gecmis.tumu") }, ...modules.map((m) => ({ key: m, label: m }))] : [];
  const secenekler = (ad: string, liste: { key: string; label: string }[], secili: string, sec: (key: string) => void): MenuAction[] =>
    liste.map(({ key, label }, i) => ({
      key: `${ad}-${key}`, label, accessibilityLabel: filterLabel(label), selected: secili === key, divided: i === 0, onPress: () => sec(key), testID: `ai-suzgec-${ad}-${key}`,
    }));
  // Hayvan sahibinde hayvanlar sekmedir (s. 121); öteki süzgeçler tek menüde, hangisi etkinse listenin üstünde çip olarak yazar.
  const hayvanSekmeleri = evSahibi && hastalar.length <= OWNER_TABS_MAX ? hastaSecenekleri : [];
  const modullerMenude = evSahibi || dar;
  const suzgecler: MenuAction[] = [
    ...(kapsamSecilir && dar ? kapsamlar.map((k) => ({ ...k, selected: scope === k.key, onPress: () => setScope(k.key) })) : []),
    ...(hayvanSekmeleri.length > 0 ? [] : secenekler("patient", hastaSecenekleri, hastaFiltre, setHastaFiltre)),
    ...(modullerMenude ? secenekler("module", modulSecenekleri, filter, setFilter) : []),
  ];
  const secKipi = { label: t("hasta.liste.sec"), accessibilityLabel: t("ai.gecmis.secimKipiEtiketi"), icon: <ListChecks />, onPress: secim.secimModunuDegistir };
  const yenile = { label: t("ai.gecmis.yenile"), accessibilityLabel: t("ai.gecmis.yenileEtiketi"), icon: <RefreshCw />, onPress: () => void reload(), testID: "ai-yenile" };
  // UX-076: kayıt yokken "Seç" gösterilmez (ölü eylem); yıkıcı "Tüm Analiz Geçmişini Sil" yalnız Seç kipinde.
  const aracSatiri = evSahibi ? (
    <View style={s.ownerBar}>
      <View style={s.ownerTabs}>
        {sections}
        {hayvanSekmeleri.length > 0 ? (
          <Tabs items={hayvanSekmeleri.map((h) => ({ ...h, accessibilityLabel: filterLabel(h.label), testID: `ai-hayvan-${h.key}` }))} value={hastaFiltre} onChange={setHastaFiltre} />
        ) : null}
      </View>
      <FilterMenu
        items={[
          ...suzgecler.map((x, i) => (i === 0 ? { ...x, divided: false } : x)),
          ...(items.length > 0 ? [{ ...secKipi, key: "sec", divided: suzgecler.length > 0, testID: "ai-secim-kipi" }] : []),
          { ...yenile, key: "yenile" },
        ]}
        more={t("ai.sonucKarti.digerIslemler")}
        testID="ai-suzgec"
      />
    </View>
  ) : (
    <ListToolbar
      sections={sections}
      tabs={kapsamSecilir && !dar ? <Tabs items={kapsamlar} value={scope} onChange={setScope} /> : undefined}
      search={<SearchField label={SK.gecmisAraYer} placeholder={SK.gecmisAraYer} value={query} onChangeText={setQuery} testID="ai-arama" />}
      actions={
        <>
          {suzgecler.length > 0 ? <FilterMenu items={suzgecler.map((x, i) => (i === 0 ? { ...x, divided: false } : x))} testID="ai-suzgec" /> : null}
          {items.length > 0 ? <ToolbarButton {...secKipi} testID="ai-secim-kipi" /> : null}
          <ToolbarButton {...yenile} />
        </>
      }
    />
  );
  const cipler = [
    ...(dar && kapsamSecilir && scope === "all" ? [{ key: "scope", label: SK.tumKapsam, onRemove: () => setScope("mine") }] : []),
    ...(hastaFiltre !== "__all__" && hayvanSekmeleri.length === 0 ? [{ key: "patient", label: seciliHastaEtiketi, onRemove: () => setHastaFiltre("__all__") }] : []),
    ...(filter !== "__all__" && modullerMenude ? [{ key: "module", label: filter, onRemove: () => setFilter("__all__") }] : []),
  ].filter((c) => c.label);

  const hazir = !loading && !error;
  const suzuluyor = filter !== "__all__" || hastaFiltre !== "__all__" || arama !== "";
  const sayac = hazir && shown.length > 0 ? (
    <Text style={s.quiet} testID="ai-sayac">{suzuluyor ? t("ai.gecmis.kayitSayisiFiltreli", { count: shown.length }) : t("ai.gecmis.kayitSayisi", { count: shown.length })}</Text>
  ) : null;
  const sagSutun = !beside ? undefined : secim.secimModu ? (
    <SelectionPanel
      items={shown.filter((x) => secim.secilimi(x.id)).map((x) => ({ key: String(x.id), title: recordModule(x, evSahibi), subtitle: [nameText(t, x.patient_name), recordDateTime(x.created_at)].filter(Boolean).join(" · ") }))}
      seciliSayi={secim.seciliSayi}
      onSil={() => void secilenleriSil()}
      siliniyor={topluSiliniyor}
      testID="ai-secim-cubugu"
    />
  ) : hazir && yandaki ? ayrinti(yandaki, false) : null;

  // Araç satırı ve süzgeç çipleri iki sütunun da üstünde (s. 40): sağ ayrıntı sütunu listeyle aynı hizadan başlar. Hayvan sahibinde yalnız
  // sekmeler var; onlar listenin üstünde kalır (s. 121).
  const ust = (
    <>
      {secim.secimModu ? (
        <SelectBar
          seciliSayi={secim.seciliSayi}
          hepsiSecili={secim.hepsiSecili}
          onTumunuSec={secim.tumunuSec}
          onTemizle={secim.temizle}
          onSil={() => void secilenleriSil()}
          onVazgec={secim.secimModunuDegistir}
          siliniyor={topluSiliniyor}
          gizliSayi={hasMore ? 1 : 0}
          silPanelde={beside}
          testID="ai-secim-cubugu"
        />
      ) : aracSatiri}

      {!modullerMenude && modulSecenekleri.length > 0 ? (
        <ChipRow>
          {modulSecenekleri.map((m) => <Chip key={m.key} label={m.label} accessibilityLabel={filterLabel(m.label)} active={filter === m.key} onPress={() => setFilter(m.key)} />)}
        </ChipRow>
      ) : null}
      {cipler.length > 0 ? (
        <View style={s.chips}>
          {cipler.map((c) => <FilterChip key={c.key} label={c.label} onRemove={c.onRemove} testID={`ai-suzgec-cipi-${c.key}`} />)}
        </View>
      ) : null}
    </>
  );

  return (
    <Page header={evSahibi ? undefined : ust} side={sagSutun} stickySide testID="gecmis-yapay-zeka">
      {evSahibi ? ust : null}
      {/* Dikey ScrollView YOK: kabuk (AppShell) tek kaydırıcı ve keyboardShouldPersistTaps='handled' taşıyor. */}
      {suzuluyor ? sayac : null}

      {/* ⚠️ TAKİP GRAFİĞİ (sahip isteği 2026-09-12, ev sahibi önerisi #4) — YALNIZ BİR HASTA SEÇİLİYKEN: farklı hayvanların ölçümlerini tek
          eksene dizmek bilgi değil GÜRÜLTÜ üretirdi (bkz. utils/followSeries.ts başlığı). `takipSerisiKur` null dönerse hiçbir şey çizilmez:
          tek ölçüm "eğilim" değildir. */}
      {hazir && takipSeri ? <FollowChart seri={takipSeri} hasta={seciliHastaEtiketi} /> : null}

      {loading ? (
        <Panel flush><ListSkeleton rows={6} label={t("ayarlar.veriTasima.yukleniyor")} testID="ai-yukleniyor" /></Panel>
      ) : error ? (
        <EmptyState warn icon={<Unplug />} title={unpaired ? t("seans.gecmis.eslesmeGerekli") : t("ai.gecmis.yuklenemedi")} action={<Button label={t("ai.gecmis.yenile")} variant="secondary" onPress={() => void load()} />} />
      ) : shown.length === 0 ? (
        !myEmail ? (
          <EmptyState icon={<ScanSearch />} title={kimlikIstemi(kimlikIstemiMetni(), kimlikDbOkunamiyor)} />
        ) : suzuluyor ? (
          <EmptyState icon={<ScanSearch />} title={arama === "" ? filterEmpty : hasMore ? t("seans.gecmis.eslesmeYok") : t("hasta.liste.aramaBos")} />
        ) : (
          <EmptyState
            icon={evSahibi ? <History /> : <ScanSearch />}
            title={t("ai.gecmis.bos")}
            text={t("ai.gecmis.kayitYok", { ekran: aiMenuAdi })}
            action={<Button label={aiMenuAdi} icon={evSahibi ? <Cat /> : <ScanSearch />} onPress={() => navigateTo("ai")} testID="ai-gecmis-bos-ac" />}
          />
        )
      ) : evSahibi ? (
        <Panel flush testID="ai-gecmis-liste">{satirlar(shown)}</Panel>
      ) : (
        <Panel flush testID="ai-gecmis-liste">
          {gunler(exact)}
          {similar.length > 0 ? <ListGroupHeader title={t("hasta.liste.benzerYazilis")} testID="ai-benzer" /> : null}
          {gunler(similar)}
        </Panel>
      )}

      {hazir && hasMore ? (
        <Button
          label={t("seans.gecmis.dahaFazla")}
          accessibilityLabel={t("ai.gecmis.dahaFazlaEtiket")}
          variant="secondary"
          onPress={() => void loadMore()}
          loading={loadingMore}
          block
          testID="ai-daha-fazla"
        />
      ) : null}
      {evSahibi && !beside && hazir && shown.length > 0 ? <Text style={s.quiet}>{t("ai.gecmis.sahipIpucu")}</Text> : null}
      {suzuluyor ? null : sayac}
      {/* KVKK silme hakkı (2026-08-08): kapsamın TAMAMI, yüklenmemiş sayfalar dahil — ipucu ve onay (`tumunuSil`) aynı `kapsamMetni`. Seçime
          bakmadığı için seçim çubuğunun yanında değil, listenin altında (`DeleteAllRow`). */}
      {secim.secimModu ? (
        <DeleteAllRow
          hint={t("ai.gecmis.tumunuSilIpucu", { kapsamMetni })}
          label={t("ai.gecmis.gecmisiSil")}
          accessibilityLabel={kendiKapsami ? t("ai.gecmis.kendiSilEtiketi") : t("ai.gecmis.klinikSilEtiketi")}
          onPress={() => void tumunuSil()}
          testID="ai-gecmisi-sil"
        />
      ) : null}
    </Page>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    quiet: { color: colors.textSecondary, fontSize: d.type.small },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
    ownerBar: { flexDirection: "row", alignItems: "center", gap: d.space.sm },
    ownerTabs: { flex: 1, minWidth: 0, gap: d.space.sm },
  });
