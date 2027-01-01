// Author: mertaygn, cglrgrkn
/**
 * Geçmiş › Seanslar (tasarım s. 35, 37, 143): güne göre gruplu liste, sağda basılan seansın özeti. Arama bütün geçmişte (sunucuda) yapılır;
 * dışa aktarma ekranda görüneni, seçim kipinde yalnız seçilenleri kapsar.
 */
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { Download, FileText, FolderOpen, History, ListChecks, Sheet, SlidersHorizontal, Unplug } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { SessionHistoryRow } from "@/components/domain/SessionHistoryRow";
import { SessionNoteDialog } from "@/components/domain/SessionNoteDialog";
import { PastSessionPanel } from "@/components/domain/PastSessionPanel";
import { ActionMenu, type MenuAction } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterChip, FilterMenu } from "@/components/ui/FilterMenu";
import { List, ListGroupHeader, ListSkeleton } from "@/components/ui/ListRow";
import { ListToolbar, SearchField, TOOLBAR_COMPACT, ToolbarButton, useLandscapeList } from "@/components/ui/ListToolbar";
import { Notice } from "@/components/ui/Notice";
import { Page } from "@/components/ui/Page";
import { Panel } from "@/components/ui/Panel";
import { SelectBar, SelectionPanel } from "@/components/ui/SelectBar";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/ToastProvider";
import { canAccess } from "@/config/access";
import { useAppNav } from "@/context/AppNavContext";
import { useAuth } from "@/context/AuthContext";
import { useLiveData } from "@/context/LiveDataContext";
import { useOperatorOptional } from "@/context/OperatorContext";
import { useUserMode } from "@/context/UserModeContext";
import { useMultiPick } from "@/hooks/useMultiPick";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useDesignStyles } from "@/hooks/useDesign";
import { useResponsive } from "@/hooks/useResponsive";
import { useRetryOnReconnect } from "@/hooks/useRetryOnReconnect";
import { useSidePanel } from "@/hooks/useSidePanel";
import { useHeldAfterPress } from "@/hooks/useTapGuard";
import { useUnpaired } from "@/hooks/useUnpaired";
import { CSV_MAX, PDF_MAX } from "@/screens/treatmentHistoryLimits";
import { apiGet, apiPost, platformAlert, platformConfirm } from "@/services/apiClient";
import { backendBuMakinede } from "@/services/backendPlace";
import { serviceConfig } from "@/services/config";
import { downloadFileWithAuth } from "@/services/downloadFile";
import { dosyaAdiYazisi, klasorAcIstegi } from "@/services/reportFolder";
import { TOPLU_SILME_ONAYI } from "@/services/bulkDelete";
import type { Design } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { gecmisHastaSuzgeciOku, gecmisHastaSuzgeciTemizle } from "@/utils/pastPatientFilter";
import { sahipYazisi } from "@/utils/patientIdentity";
import {
  baskaHekimSilmeMetni, inScope, kimlikIstemi, kimlikIstemiMetni, silinebilir, silinmeyecekNotu, silmeKimlikIstemiMetni,
} from "@/utils/patientScope";
import { profilSozlugu } from "@/utils/profileTerms";
import { nameText, noteText, valueOr } from "@/utils/removedValue";
import { reportClinic, withReportClinic } from "@/utils/reportIdentity";
import { mergeSessions, seansHastaEslesmesi } from "@/utils/sessionPatient";
import { seansSureMetni, seansTarihi, statusEtiketi, zamanGirdisi, type SeansZamani } from "@/utils/sessionRow";
import { searchableDates, splitBySearch } from "@/utils/searchTier";
import { tarihMetni } from "@/utils/dateFormat";

// Durum etiketi / tarih / süre `utils/sessionRow`dedir (tek kaynak); eski içe aktaranlar için buradan yeniden dışa verilir.
export { seansSureMetni, seansTarihi, statusEtiketi };

/** SHP-10 (Y550): GÜNE GÖRE GRUPLU LİSTE — grup başlığı yalnız gün ("21.12.2026"), satırda yalnız saat ("23:08"). Çözülemeyen tarihin
 *  ham değeri kendi grubunda (uydurulmaz), saati boş. Gruplar listenin sırasını korur (sunucu yeniden eskiye verir). */
export function gunGruplari<T extends SeansZamani>(liste: T[]): { gun: string; seanslar: T[] }[] {
  const gruplar: { gun: string; seanslar: T[] }[] = [];
  for (const s of liste) {
    const g = zamanGirdisi(s);
    const gun = g === "" ? "—" : tarihMetni(g);
    const son = gruplar[gruplar.length - 1];
    if (son && son.gun === gun) son.seanslar.push(s);
    else gruplar.push({ gun, seanslar: [s] });
  }
  return gruplar;
}

/** İstem 110 R1: listede aktif seans varken yedek sessiz yenileme aralığı (canlı bitiş olayı kaçarsa — WS kopuk / başka cihaz). */
export const GECMIS_YENILEME_MS = 30_000;
/** BG8: yazma bu kadar durunca arama bütün geçmişte (sunucuda) yapılır; hasta süzgecinin sunucudan istediği en çok seans. */
export const SEARCH_DELAY_MS = 300;
const PATIENT_PAGE = 500;
/** Sunucunun kabul ettiği en uzun arama. */
const SEARCH_MAX = 200;
/** Sürmekte olan seans durumları (ASCII kodlar; arama süzgeci DEĞİL — aramalar `searchTier`le). */
const AKTIF_SEANS_DURUMLARI = new Set(["active", "running", "in_progress"]);

/** Seansın bobin tablosu (CSV): adresi ve dosya adı — Seans Detayı ile aynı. */
const coilRunsCsv = (id: number | string): [string, string] => [`${serviceConfig.apiBaseUrl}/history/${id}/coil_runs.csv`, `PEMF_Session_${id}_Coils.csv`];

/** `sections`: Geçmiş'in "Seanslar | Yapay zekâ" sekmeleri (`HistoryScreen`); araç satırının başında durur. */
export function TreatmentHistoryScreen({ sections }: { sections?: ReactNode }) {
  const { t } = useTranslation();
  const s = useDesignStyles(createStyles);
  const { contentWidth } = useResponsive();
  const yanda = useSidePanel();
  const { navigateTo } = useAppNav();
  const { session } = useAuth();
  // ⚠️ DENETİM 2026-08-09 (Tier 1): "Benim Seanslarım" filtresi AKTİF OPERATÖRE göre olmalı.
  // Giriş e-postası kullanılınca paylaşılan hesaplı klinikte filtre ya hiçbir şey ya her şeyi
  // gösteriyordu — hekim kendi seansını bulamıyor, başkasınınkini kendi sanıyordu.
  const op = useOperatorOptional();
  const myEmail = (op ? op.operatorEmail : (session?.email || "")).toLowerCase();
  // Y113: kimlik veritabanı okunamıyorsa kimliksiz istemler arızayı ve çareyi söyler ("hekim seçin" DEMEZ).
  const kimlikDbOkunamiyor = Boolean(op?.kimlikDbOkunamiyor);
  const { userMode, isExpert, isResearcher } = useUserMode();
  const clinic = reportClinic(userMode, session?.profile); // DS-07
  // SG.G1: kapsam düğmesinin dili profile göre (araştırmada "Tüm Ekip"; liste zaten profile göre ayrı — `X-PEMF-Profil`).
  const SK = profilSozlugu({ researcher: !!isResearcher });
  // UX-013 (Y562): arama kutusu KENDİLİĞİNDEN dolmaz (eskiden Kontrol'de seçilen hastanın adı yazılıyordu — 13 seanstan 3'ü görünüyor, süzgeç
  // fark edilmiyordu). Bilerek istenen hasta süzgeci (hasta sayfası → "Tüm seanslar") GÖRÜNÜR çiptir ("Hasta: Boncuk ✕"), tek kullanımlık.
  const [hastaSuzgeci, setHastaSuzgeci] = useState(() => gecmisHastaSuzgeciOku());
  useEffect(() => gecmisHastaSuzgeciTemizle(), []); // INC-D-73 (4): çizimde değil ekran KURULUNCA silinir
  // INC-D-69 (2) sınıfı (Y103): kimlik düşünce hasta adı taşıyan çip de kalkar. INC-D-73 (3): süzgeci isteyen hekim değişince de
  // (operatör doğrudan değişti, arada kimliksiz an yok).
  const [suzgecKimligi] = useState(myEmail);
  useEffect(() => { if (!myEmail || myEmail !== suzgecKimligi) setHastaSuzgeci(null); }, [myEmail, suzgecKimligi]);
  // Klinik-içi görünüm: "mine" = benim başlattığım seanslar (+ sahipsiz eski), "all" = tüm klinik. INC-D-69 (5): hasta sayfasından gelindiyse
  // O sayfanın kapsamı — "Tüm Klinik"te görülen seanslar burada kaybolmaz.
  const [scope, setScope] = useState<"mine" | "all">(hastaSuzgeci?.kapsam ?? "mine");
  // D2.72 · Y92: seans (tıbbi kayıt) silme yetkisinin bağlamı — tek kaynak `silinebilir`; kayıtlı operatör yoksa Kural 2.
  const silmeBaglami = {
    myEmail, operatorKayitli: (op?.operators?.length ?? 0) > 0, kapsam: scope, isExpert,
    cihazEkrani: backendBuMakinede(), // Y349: başkasının ve sahipsiz kayıt yalnız cihazın kendi ekranından
  };
  const cihazDisi = silmeBaglami.operatorKayitli && !silmeBaglami.cihazEkrani;
  const silmeEngeli = (kayit: { operator_email?: string | null }): string | null =>
    !myEmail ? /* istanbul ignore next -- ULASILAMAZ: kimliksizken satır çizilmez (D2.70 · Y103); kapı bilerek duruyor */ kimlikIstemi(silmeKimlikIstemiMetni(), kimlikDbOkunamiyor) : silinebilir(kayit, silmeBaglami) ? null : baskaHekimSilmeMetni(!isResearcher);
  const { showToast } = useToast();
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // audit B-8.2: keyset (cursor) pagination — ilk sayfa + "Daha Fazla" ile büyük geçmişe eriş.
  const PAGE_SIZE = 50;
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  // Seans BOBİN-DETAYI modalı için seçili seans (null → kapalı).
  const [selectedSessionId, setSelectedSessionId] = useState<string | number | null>(null);
  /** Geniş ekranda sağda özeti duran seans. */
  const [acikSeans, setAcikSeans] = useState<number | null>(null);
  const [noteSession, setNoteSession] = useState<any>(null);
  const noteShown = useHeldAfterPress(noteSession);
  const closeNote = useCallback(() => setNoteSession(null), []);
  const [menuAcik, setMenuAcik] = useState(false);
  const disaAktarDugmesi = useRef<View>(null);
  // SHP-10 (Y550 "indirme bitince ileti 'Kaydedildi — Klasörü aç'"): bilgisayarda Raporlar klasörüne yazılan son dosya → [📂 Klasörü aç].
  const [sonKayit, setSonKayit] = useState<string | null>(null);

  // YS2 e (B8, YG2 25-11): profilin TOPLAM seans sayısı (sahip tek tek saymak zorunda kaldı). Liste TAMSA toplam odur; SAYFALIYSA
  // istatistik ucundan (`X-PEMF-Profil` süzgeciyle AYNI küme) — liste isteğinden SONRA, yalnız gerektiğinde; okunamazsa sayı yazılmaz.
  const [toplamSeans, setToplamSeans] = useState<number | null>(null);
  // Y331 (sahip 26-11): seans alan CSV'leri artık bulut eşitlemesi DIŞINDA yerel klasörde (`~/PEMF Vet/Seans CSV`) — klasörü açan
  // eylem (yalnız backend'in kendi bilgisayarında; sunucu da yalnız cihazın kendi ekranından açar, uzak istemciye yalnız yolu söyler).
  // Y342 (sahip 27-11): İndir düğmelerinin PDF / CSV'si de AYNI kuralla `~/PEMF Vet/Raporlar` — aynı eylem, ayrı klasör.
  type KlasorMesajlari = { acildi: (yol: string) => string; uzak: (yol: string) => string; acilamadi: () => string };
  const klasoruAc = async (uc: string, m: KlasorMesajlari) => {
    const r = await klasorAcIstegi(uc);
    if (r.status === "success") showToast(m.acildi(r.yol), "success");
    else if (r.status === "uzak") showToast(m.uzak(r.yol), "info");
    else showToast(r.neden || m.acilamadi(), "error");
  };
  // DS-08 (K-d43): menüde TEK "Klasörü aç" — ikisini de içeren `~/PEMF Vet`.
  const openPemfVetFolder = () =>
    klasoruAc("/history/pemf_vet_klasoru/ac", {
      acildi: (yol) => t("seans.gecmis.klasorAcildi", { yol }),
      uzak: (yol) => t("seans.gecmis.klasorUzak", { yol }),
      acilamadi: () => t("seans.gecmis.klasorAcilamadi"),
    });
  const raporKlasorunuAc = () =>
    klasoruAc("/history/raporlar_klasoru/ac", {
      acildi: (yol) => t("seans.gecmis.raporKlasoruAcildi", { yol }),
      uzak: (yol) => t("seans.gecmis.raporKlasoruUzak", { yol }),
      acilamadi: () => t("seans.gecmis.raporKlasoruAcilamadi"),
    });
  // SHP-10: bilgisayarda kaydedilen dosya ekranda "Kaydedildi — [📂 Klasörü aç]" (telefonda paylaş penceresi / tarayıcı indirmesi AYNEN).
  const kaydedildi = (ad: string) => {
    // Yeşil satırın cümlesi burada yinelenmez (iki dosya kaydedildi sanılıyordu); ad kalır: listenin ortasındayken o satır görünmez.
    showToast(t("seans.indir.raporlaraKaydedildiKisa", { ad }), "success");
    setSonKayit(ad);
  };
  const indir = (url: string, ad: string) => downloadFileWithAuth(url, ad, showToast, { kaydedildi });

  // BG8: arama BÜTÜN geçmişte. Eskiden yalnız yüklenmiş 50 satırda aranıyordu: 13 seansı olan hasta "12" görünüyor, eksik olduğu
  // söylenmiyordu. Yazılan metin `q` ile sunucuya gider; gelenler eldeki listeye EKLENİR ve ekranda aynı kuralla süzülür (yazarken
  // anında; `q` bilmeyen eski sunucuda da çalışır).
  // Hasta süzgecinde iki soru gider: kimlik (`patient_uuid`: adı sonradan değişmiş seanslar da gelir, aynı adlı başka hayvanınki gelmez) ve ad
  // (kimliksiz eski seanslar; sahibi belirsiz olanların SAYISI söylenir, INC-D-69). Hangi satırın görüneceğine yine ekran karar verir.
  const [allLoaded, setAllLoaded] = useState(false); // bütün geçmiş zaten ekranda → sunucuya sorulmaz
  const typed = useDebouncedValue(searchQuery.trim().slice(0, SEARCH_MAX), SEARCH_DELAY_MS);
  const wanted = hastaSuzgeci?.ad ?? (allLoaded ? "" : typed); // sunucuda aranacak metin
  const searchPage = hastaSuzgeci === null && wanted !== ""; // sayfalama arama sonuçlarında mı, bütün listede mi
  const patientId = String(hastaSuzgeci?.id ?? "").trim() || undefined; // boş kimlik sorulmaz (sunucu 422 verir)
  const [searching, setSearching] = useState(false);
  const loadSeq = useRef(0); // geç gelen eski yanıt yeni listeyi EZMEZ
  const cursor = useRef<unknown>(null);
  const page = useCallback(
    (limit: number, q: string, after?: unknown, patientId?: string) => {
      const params = [`limit=${limit}`];
      if (q) params.push(`q=${encodeURIComponent(q)}`);
      if (after !== undefined) params.push(`cursor=${after}`);
      if (patientId) params.push(`patient_uuid=${encodeURIComponent(patientId)}`);
      return apiGet<any[] | null>(`/history/?${params.join("&")}`, null);
    },
    [],
  );

  /** `all`: ilk sayfayı da yeniden okur ve listeyi baştan kurar (açılış, yenileme, arama silinince). Değilse yalnız arama. */
  const load = useCallback(async (all: boolean, quiet: boolean) => {
    const seq = ++loadSeq.current;
    setLoadError(false);
    if (all && !quiet) setLoading(true);
    else setSearching(true);
    const first = all ? await page(PAGE_SIZE, "") : null;
    const failed = all && !Array.isArray(first);
    const complete = Array.isArray(first) && first.length < PAGE_SIZE;
    const ask = wanted !== "" && !failed && !complete;
    const [found, own] = await Promise.all([
      ask ? page(searchPage ? PAGE_SIZE : PATIENT_PAGE, wanted) : [],
      ask && patientId ? page(PATIENT_PAGE, "", undefined, patientId) : [],
    ]);
    if (seq !== loadSeq.current) return;
    // ŞEKİL DOĞRULAMASI: `null` kontrolü tek başına yetmez — backend/proxy dizi OLMAYAN bir 2xx
    // gövdesi (ör. `{detail: ...}`, captive-portal yanıtı) dönerse `sessions.filter` TypeError
    // atıp ekranı beyaza düşürüyordu. Diziden başkasını "veri yok" say.
    if (failed || !Array.isArray(found) || !Array.isArray(own)) {
      setLoadError(true);
      setSessions([]);
      setHasMore(false);
      setAllLoaded(false);
    } else {
      setSessions((once) => mergeSessions(first ?? once, [...found, ...own]));
      const paged = first && !(searchPage && !complete) ? first : found;
      cursor.current = paged[paged.length - 1]?.id;
      // Tam sayfa → daha fazlası olabilir; hastanın bütün seansları geldiyse onun yüklenecek başka kaydı yoktur.
      const patientComplete = ask && patientId !== undefined && Math.max(own.length, found.length) < PATIENT_PAGE;
      setHasMore(paged.length === PAGE_SIZE && !patientComplete);
      if (first) {
        setAllLoaded(complete);
        setToplamSeans(first.length === PAGE_SIZE ? null : first.length);
        if (first.length === PAGE_SIZE) {
          apiGet<{ total_sessions?: number } | null>("/history/statistics", null).then((s) =>
            setToplamSeans(typeof s?.total_sessions === "number" ? s.total_sessions : null),
          );
        }
      }
    }
    setLoading(false);
    setSearching(false);
  }, [page, patientId, searchPage, wanted]);
  const fetchHistory = () => load(true, false);
  const unpaired = useUnpaired(fetchHistory);
  useRetryOnReconnect(loadError, fetchHistory);

  // Açılışta ve aranan değişince. Arama silinince / hasta süzgeci kalkınca liste baştan kurulur (arada eksik günler kalmasın).
  const opened = useRef(false);
  useEffect(() => {
    void load(!searchPage || !opened.current, opened.current);
    opened.current = true;
  }, [load, searchPage]);

  // audit B-8.2: sonraki sayfa — cursor = son okunan sayfanın SON seansının id'si (keyset). Büyük geçmişte yalnız
  // en yeni sayfayla sınırlı kalmadan tüm kayıtlara sayfalayarak eriş (offset yavaşlığı/kayması yok).
  const loadMore = async () => {
    // `loading` de kapıya dahil: tam yenileme uçarken sayfalama basılırsa, eski listenin son
    // id'siyle istenen sayfa yenileme bittikten SONRA eklenir → kopuk/yinelenen kayıtlar.
    if (loading || searching || loadingMore || !hasMore) return;
    const seq = loadSeq.current;
    setLoadingMore(true);
    const data = await page(PAGE_SIZE, searchPage ? typed : "", cursor.current);
    setLoadingMore(false);
    if (seq !== loadSeq.current) return; // bu arada başka şey arandı / liste yenilendi
    if (!Array.isArray(data)) { showToast(t("seans.gecmis.yuklenemedi"), "error"); return; } // düğme durur: liste tamamlanmış gibi görünmez
    if (data.length > 0) {
      setSessions((prev) => mergeSessions(prev, data));
      cursor.current = data[data.length - 1].id;
    }
    setHasMore(data.length === PAGE_SIZE);
    if (!searchPage && data.length < PAGE_SIZE) setAllLoaded(true);
  };

  // İstem 110 R1 (tezgâh 09-12 A1): geçmiş AÇIKKEN biten seans "Aktif · 0 dk" kalıyordu — liste yalnız açılışta yükleniyordu (kayıt doğru,
  // görünüm bayat). Canlı veride seans AKTİF → BİTTİ geçişinde ve (yedek) listede aktif satır varken her `GECMIS_YENILEME_MS`'de liste
  // SESSİZ tazelenir: yükleniyor göstergesi yok, ilk sayfa yenisiyle değişir, yüklü ESKİ sayfalar (keyset: daha küçük id) korunur;
  // okunamayan yanıt listeyi SİLMEZ (hata göstergesi yalnız elle / açılış yüklemesinde).
  const sessizTazele = async () => {
    const data = await apiGet<any[] | null>(`/history/?limit=${PAGE_SIZE}`, null, { silent: true });
    if (!Array.isArray(data)) return;
    const enKucuk = data.length === PAGE_SIZE ? Number(data[data.length - 1]?.id) : -Infinity;
    setSessions((once) => [...data, ...once.filter((x) => Number(x.id) < enKucuk)]);
  };
  const { snapshot } = useLiveData();
  const canliAktif = snapshot?.activeTreatment?.isActive === true;
  const canliAktifRef = useRef(canliAktif);
  useEffect(() => {
    const bitti = canliAktifRef.current && !canliAktif;
    canliAktifRef.current = canliAktif;
    if (bitti) void sessizTazele();
  }, [canliAktif]);
  const aktifSatirVar = sessions.some((x) => AKTIF_SEANS_DURUMLARI.has(String(x.session_status ?? "").toLowerCase()));
  useEffect(() => {
    if (!aktifSatirVar) return undefined;
    const id = setInterval(() => void sessizTazele(), GECMIS_YENILEME_MS);
    return () => clearInterval(id);
  }, [aktifSatirVar]);

  const visible = sessions.filter((s) => {
    // "Benim Seanslarım" = operator_email eşleşen VEYA sahipsiz (eski/migrasyon) kayıtlar → hiçbiri kaybolmaz.
    // ⚠️ D2.70 (B-6.19 · Y103): kural burada KENDİ kopyasıyla yazılıydı (`scope === "mine" && myEmail`) — kimlik düşünce
    // tüm kliniğin seansları "Benim" görünüyordu. TEK KAYNAK `inScope`: kimliksizken kayıt yok (fail-closed).
    if (!inScope(s, scope, myEmail)) return false;
    if (hastaSuzgeci && seansHastaEslesmesi(s, hastaSuzgeci) !== "evet") return false; // INC-D-69 (1): ad değil KİMLİK
    return true;
  });
  // BG13: önce tam eşleşenler, altında yalnız harfleri benzeyenler. PDF / Excel / seçim ekranda GÖRÜNENİ (ikisini de) kapsar.
  const { exact, similar } = splitBySearch(visible, searchQuery, (x) => [nameText(t, x.patient_name), noteText(t, x.patient_notes), ...searchableDates(x.session_date)]);
  const filteredSessions = [...exact, ...similar];
  // GEÇ GELEN VERİ: yazılan metnin sunucu yanıtı henüz gelmedi → sayı da "eşleşme yok" da yazılmaz.
  const text = searchQuery.trim().slice(0, SEARCH_MAX);
  const searchPending = hastaSuzgeci === null && !allLoaded && text !== "" && (searching || text !== typed);

  // INC-D-69 (1): kimliği yazılmamış, adı birden çok hastada geçen eski seanslar listeye (ve PDF / Excel'e) GİRMEZ — sayısı söylenir.
  const belirsizSeans = hastaSuzgeci
    ? sessions.filter((s) => inScope(s, scope, myEmail) && seansHastaEslesmesi(s, hastaSuzgeci) === "belirsiz").length
    : 0;

  // ── TOPLU SEÇİM (sahip bildirimi 2026-09-12) ──────────────────────────────────
  // ⚠️ Seçim YALNIZ EKRANDA GÖRÜNEN kayıtlara kapanır (bkz. useMultiPick "hayalet seçim"):
  // operatör seçtikten sonra aramayı/kapsamı değiştirirse, artık göremediği kayıtlar silinmez.
  const secim = useMultiPick<number>(filteredSessions.map((s) => s.id));
  // SHP-10 (Y550): "Seç" açıkken dışa aktarma YALNIZ seçilenlere uygulanır (toplu silme KALIR).
  const seciliSeanslar = filteredSessions.filter((s) => secim.secilimi(s.id));

  // "PDF olarak indir" EKRANDA GÖRÜNEN (aktif filtre) kayıtları verir — eskiden filtreyi yok
  // sayıp tüm seansları alıyordu. Ayrıca çok kayıtta uzun URL 414 vermesin diye üst sınır.
  const downloadAllPdf = async () => {
    const list = secim.secimModu ? seciliSeanslar : filteredSessions;
    /* istanbul ignore if -- ULASILAMAZ: PDF satırı sayı 0 iken pasif */
    if (list.length === 0) return;
    // KAPSAM UYARISI: dışa aktarım YALNIZ o an EKRANA YÜKLENMİŞ sayfaları kapsar (geçmiş sayfalanarak gelir, ilk sayfa 50 kayıt).
    // Kullanıcı 500 seansı olan bir klinikte "tümü" sanıp 50 kayıtlık rapor alıyor ve bunu fark etmiyordu. Daha yüklenmemiş kayıt
    // varsa AÇIKÇA söyle ve onay iste. (Seç kipinde operatör kayıtları kendisi seçti → uyarı gerekmez.)
    if (hasMore && !secim.secimModu) {
      const go = await platformConfirm(
        t("seans.gecmis.yalnizYuklenen"),
        t("seans.gecmis.yuklenenOnayRapor", { yuklenen: sessions.length, liste: list.length }),
        t("seans.gecmis.yuklenenleriAktar")
      );
      if (!go) return;
    }
    if (list.length > PDF_MAX) {
      platformAlert(t("seans.gecmis.cokKayit"), t("seans.gecmis.pdfSinir", { adet: list.length, enCok: PDF_MAX }));
    }
    const sessionIds = list.slice(0, PDF_MAX).map(s => s.id).join(",");
    indir(withReportClinic(`${serviceConfig.apiBaseUrl}/history/export_pdf?session_ids=${sessionIds}`, clinic), `PEMF_Rapor_${list.length}_seans.pdf`);
  };

  // KVKK (#49): CSV artık aktif KAPSAM+ARAMA'yı onurlandırır (eskiden filtreyi yok sayıp TÜM
  // kliniğin PII'sini döküyordu). "Benim Seanslarım" veya arama aktifse yalnız GÖRÜNEN kayıtları
  // gönder; "Tüm Klinik" + aramasız ise operatör bilinçli tam-export istemiştir (parametresiz).
  // CSV_MAX: URL 414 olmasın; aşımda uyar + kırp (PDF deseniyle tutarlı) — sınırlar `treatmentHistoryLimits` (KP-5 · 8).

  /**
   * ⚠️ DÜĞME ETİKETİ GERÇEĞİ SÖYLEMELİ (denetim 2026-09-12).
   *
   * Sahip "Excel/CSV İndir"in başına "tamamını" eklenmesini istedi. Ama varsayılan kapsam
   * "Benim Seanslarım" olduğu için düğme aslında EKRANDA GÖRÜNEN alt kümeyi indiriyor —
   * sabit "Tümünü" yazısı o hâlde YALAN olurdu.
   *
   * SHP-10 (Y550): "Görünenleri" sözcüğü kalktı — menü satırı KAÇ seansın ineceğini yazar ("Excel için indir (.csv) · 27 seans");
   * sunucu-tarafı tam döküm (Tüm klinik + aramasız) "· tüm seanslar" der (sayısı yüklü listeden bilinemez — uydurulmaz).
   *
   * ⚠️ KURAL `downloadCsv` İÇİNDEKİYLE BİREBİR AYNI KAYNAKTAN (`kapsamDaraltilmis`): ayrışırsa etiket bir şey der,
   * indirme başka şey yapar.
   */
  // ⚠️ B2-3.4 (2-B incelemesi): KİMLİKSİZKEN de daraltılmış (Y103 · D2.70) — kilitten sonra `scope` "all" kalınca id listesiz
  // istek kliniğin TÜM seans geçmişini (hasta adı, not) indiriyordu; liste boşken döküm dolu. Kural 2'de `myEmail` = oturum.
  const kapsamDaraltilmis = !myEmail || scope === "mine" || searchQuery.trim().length > 0 || secim.secimModu || hastaSuzgeci !== null;

  const downloadCsv = async () => {
    let url = `${serviceConfig.apiBaseUrl}/history/export_csv`;
    if (kapsamDaraltilmis) {
      const list = secim.secimModu ? seciliSeanslar : filteredSessions;
      /* istanbul ignore if -- ULASILAMAZ: Excel satırı sayı 0 iken pasif */
      if (list.length === 0) { showToast(t("seans.gecmis.disaAktarilacakYok"), "error"); return; }
      // Filtreli CSV, id listesiyle gider → yalnız YÜKLENMİŞ kayıtları kapsar (aynı kapsam
      // sorunu PDF'te olduğu gibi). Filtresiz dal sunucu-tarafı tam export yaptığı için etkilenmez.
      if (hasMore && !secim.secimModu) {
        const go = await platformConfirm(
          t("seans.gecmis.yalnizYuklenen"),
          t("seans.gecmis.yuklenenOnayCsv", { adet: list.length }),
          t("seans.gecmis.yuklenenleriAktar")
        );
        if (!go) return;
      }
      if (list.length > CSV_MAX) {
        platformAlert(t("seans.gecmis.cokKayit"), t("seans.gecmis.csvSinir", { adet: list.length, enCok: CSV_MAX }));
      }
      url += `?session_ids=${list.slice(0, CSV_MAX).map(s => s.id).join(",")}`;
    }
    indir(url, "PEMF_Gecmis.csv");
  };

  // YS2 e (B8): "20 seans"; süzgeç / arama / yüklenmemiş sayfa varsa "x / y seans gösteriliyor". Kimliksizken (kayıt gösterilmez,
  // Y103) sayı da yazılmaz.
  const toplam = toplamSeans;
  const sayacMetni =
    !myEmail || toplam == null
      ? null
      : filteredSessions.length === toplam
        ? t("seans.gecmis.toplamSeans", { count: toplam })
        : t("seans.gecmis.gosterilenSeans", { gosterilen: filteredSessions.length, count: toplam });
  const [siliniyor, setSiliniyor] = useState(false);

  const secilenleriSil = async () => {
    const secilenler = secim.seciliKimlikler;
    /* istanbul ignore if -- ULASILAMAZ: Sil düğmesi seçim boşken ve silinirken pasif */
    if (secilenler.length === 0 || siliniyor) return;
    // ⚠️ D2.72 (B-6.26 · Y92): istek YALNIZ silinebilen (kendi) seanslarla gider; dışarıda kalanların SAYISI onayda
    // söylenir. Eskiden "Tüm Klinik → Tümünü Seç" başka hekimlerin seans kayıtlarını (tıbbi kayıt) isteğe koyuyordu.
    /* istanbul ignore if -- ULASILAMAZ: kimliksizken liste boş, seçim yalnız ekrandaki kayıtlara kapanır */
    if (!myEmail) { showToast(kimlikIstemi(silmeKimlikIstemiMetni(), kimlikDbOkunamiyor), "error"); return; }
    const kimlikler = secilenler.filter((k) => {
      const kayit = sessions.find((x) => x.id === k);
      return !!kayit && silinebilir(kayit, silmeBaglami);
    });
    if (kimlikler.length === 0) { showToast(baskaHekimSilmeMetni(!isResearcher), "error"); return; }
    const ok = await platformConfirm(
      t("seans.gecmis.topluSilBaslik"),
      t("seans.gecmis.topluSilGovde", { adet: kimlikler.length, not: silinmeyecekNotu(secilenler.length - kimlikler.length, cihazDisi, !isResearcher) }),
      t("ortak.sil"), { tehlikeli: true },
    );
    if (!ok) return;
    setSiliniyor(true);
    // ⚠️ TEK İSTEK: N ayrı silme isteği yarı yolda koparsa operatör hangi kayıtların gittiğini
    // bilemezdi. Sunucu hepsini tek transaction'da siler (bkz. api/history_router.delete_bulk).
    const res = await apiPost<{ status: string; silinen?: number; istenen?: number }>(
      "/history/delete_bulk",
      { session_ids: kimlikler, confirm: TOPLU_SILME_ONAYI },
      { status: "error" },
    );
    setSiliniyor(false);
    if (res.status === "success") {
      // ⚠️ İSTENEN ile SİLİNEN AYRI raporlanır: başka bir operatör aynı kaydı bu arada silmiş
      // olabilir. "5 silindi" demek yerine sunucunun söylediği gerçeği göster.
      const n = res.silinen ?? kimlikler.length;
      showToast(
        n === kimlikler.length ? t("seans.gecmis.silindi", { count: n }) : t("seans.gecmis.silindiKismi", { n, adet: kimlikler.length }),
        "success",
      );
      secim.temizle();
      fetchHistory();
    } else {
      showToast(t("hasta.sil.topluBasarisizKisa"), "error");
    }
  };

  const seansPdf = (session: any) =>
    indir(withReportClinic(`${serviceConfig.apiBaseUrl}/history/export_pdf?session_ids=${session.id}`, clinic), `PEMF_Rapor_${valueOr(session.patient_name, "hasta")}_${session.id}.pdf`);

  const seansiSil = async (session: any) => {
    const engel = silmeEngeli(session);
    if (engel) { showToast(engel, "error"); return; } // D2.72 · Y92
    const kayit = [nameText(t, session.patient_name) || SK.sahipsizKayit, sahipYazisi(t, session.patient_owner, userMode), seansTarihi(session)].filter(Boolean).join(" · "); // BG12: hangi seansın silineceği yazar
    const ok = await platformConfirm(t("seans.gecmis.kaydiSilBaslik"), t("seans.gecmis.kaydiSilSorusu", { kayit }), t("ortak.sil"), { tehlikeli: true });
    if (!ok) return;
    // ⚠️ D2.43 (B-2.7): olmayan seansın silinmesi 404'tür (eskiden 'success') ve bir HATA değildir — başka bir cihaz/hekim az önce silmiş
    // olabilir: sunucunun cümlesi söylenir («kayıt yok» ile «size ait değil»i ayırmaz) ve liste yenilenir. Diğer hatalarda sunucunun gerekçesi.
    const hata = { yok: false, detay: "" };
    const res = await apiPost<{ status: string }>(
      "/history/delete",
      { session_id: session.id },
      { status: "error" },
      { silent: true, onHttpError: (_durum, detay, _govde, error) => { hata.yok = error.kind === "notFound"; hata.detay = detay || ""; } },
    );
    if (res.status === "success") {
      showToast(t("seans.gecmis.seansSilindi"), "success");
      fetchHistory();
    } else if (hata.yok) {
      showToast(hata.detay, "info");
      fetchHistory();
    } else {
      showToast(hata.detay || t("seans.gecmis.silmeBasarisiz"), "error");
    }
  };

  // UX-079: süzülmemiş listede HİÇ kayıt yok (yüklendi, hata yok) → dışa aktarma / seçim düğmeleri gizli, ileti + tek düğme.
  const gecmisBos = !loading && !loadError && sessions.length === 0;
  // INC-D-42 (Hastalar'daki INC-E-25 (1) ile aynı kural): liste BOŞALINCA (tümü silindi / başka cihaz sildi) Seç kipi
  // kapanır — başlıktaki Seç düğmesi boşken gizli olduğundan kip açık kalıyor, sonraki seans kartı seçim kipinde geliyordu.
  const { secimModu: secimAcik, secimModunuDegistir } = secim;
  useEffect(() => {
    if (gecmisBos && secimAcik) secimModunuDegistir();
  }, [gecmisBos, secimAcik, secimModunuDegistir]);

  // SHP-10: menü satırlarının sayısı — Seç kipinde seçilenler, değilse görünenler; Excel'in sunucu-tarafı tam dökümü sayısız.
  const pdfSayisi = secim.secimModu ? seciliSeanslar.length : filteredSessions.length;
  const csvSayisi = kapsamDaraltilmis ? pdfSayisi : null;
  // Telefonda sunucunun adresi bulunana dek bu cihazı gösterir (`config.ts`): klasör satırı yalnız bilgisayarın ekranında.
  const bilgisayarda = Platform.OS === "web" && backendBuMakinede();
  const ilkSeansYolu = gecmisBos && Boolean(myEmail) && canAccess(userMode, "control"); // ev sahibi seans ekranına giremez → yalnız ileti
  const yanTelefon = useLandscapeList();
  const dar = contentWidth < TOOLBAR_COMPACT || yanTelefon;
  const yandaki = filteredSessions.find((x) => x.id === acikSeans) ?? filteredSessions[0]; // sağda hep bir özet: basılan, yoksa en yenisi

  const satirEylemleri = (session: any) => ({
    onDetails: () => setSelectedSessionId(session.id),
    onNote: () => setNoteSession(session),
    onPdf: () => seansPdf(session),
  });
  const dayGroup = (g: { gun: string; seanslar: any[] }) => (
    // INC-D-70 (DG-9 / PUI-10): bilgisayar saati geri alınıp düzeltildiyse aynı gün İKİ kez gelebilir → anahtar ilk seansla tekil.
    <View key={`${g.gun}-${g.seanslar[0].id}`} testID={`gecmis-gun-${g.gun}`}>
      <ListGroupHeader title={g.gun} />
      <List>
        {g.seanslar.map((session) => (
          <SessionHistoryRow
            key={session.id}
            session={session}
            checked={secim.secimModu ? secim.secilimi(session.id) : undefined}
            selected={secim.secimModu ? secim.secilimi(session.id) : yanda && session.id === yandaki?.id}
            onPress={() => (secim.secimModu ? secim.degistir(session.id) : yanda ? setAcikSeans(session.id) : setSelectedSessionId(session.id))}
            onDelete={() => void seansiSil(session)}
            {...satirEylemleri(session)}
          />
        ))}
      </List>
    </View>
  );

  const kapsamlar = [
    { key: "mine" as const, label: t("seans.gecmis.benim"), accessibilityLabel: t("seans.gecmis.benimEtiket"), testID: "gecmis-kapsam-mine" },
    { key: "all" as const, label: SK.tumKapsam, accessibilityLabel: t("seans.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: SK.tumKapsamKucuk }), testID: "gecmis-kapsam-all" },
  ];
  const disaAktarilanlar: MenuAction[] = [
    ...(gecmisBos ? [] : [
      { key: "pdf", label: t("seans.gecmis.pdfIndir", { count: pdfSayisi }), icon: <FileText />, onPress: () => void downloadAllPdf(), disabled: pdfSayisi === 0, testID: "gecmis-disa-pdf" },
      {
        key: "csv", label: csvSayisi === null ? t("seans.gecmis.csvIndirTumu") : t("seans.gecmis.csvIndir", { count: csvSayisi }), icon: <Sheet />,
        onPress: () => void downloadCsv(), disabled: csvSayisi === 0, testID: "gecmis-disa-csv",
      },
    ]),
    ...(bilgisayarda ? [
      { key: "folder", label: t("seans.indir.klasoruAc"), icon: <FolderOpen />, onPress: () => void openPemfVetFolder(), divided: !gecmisBos, accessibilityLabel: t("seans.gecmis.klasorEtiketi"), testID: "gecmis-klasor" },
    ] : []),
  ];
  // INC-D-48: boşken yalnız klasör satırı (bilgisayarda; klasörlerde hasta dosyası olabilir) — uzak istemcide boş listede düğme de yok.
  const disaAktarDugme = {
    label: t("seans.gecmis.disaAktar"), accessibilityLabel: t("seans.gecmis.disaAktarEtiketi"), icon: <Download />, onPress: () => setMenuAcik(true),
    expanded: menuAcik,
  };
  const disaAktar = disaAktarilanlar.length > 0 ? (
    <View ref={disaAktarDugmesi} collapsable={false}>
      {/* Seçim çubuğunda telefonda da yazılı: yalnız simgeyken ne yaptığı anlaşılmıyordu. */}
      {secim.secimModu
        ? <Button variant="secondary" {...disaAktarDugme} testID="gecmis-disa-aktar" />
        : <ToolbarButton {...disaAktarDugme} testID="gecmis-disa-aktar" />}
      <ActionMenu visible={menuAcik} onClose={() => setMenuAcik(false)} anchor={disaAktarDugmesi} title={t("seans.gecmis.disaAktar")} items={disaAktarilanlar} testID="gecmis-disa-aktar-menu" />
    </View>
  ) : null;
  const sagSutun = !yanda ? undefined : secim.secimModu ? (
    <SelectionPanel
      items={seciliSeanslar.map((x) => ({ key: String(x.id), title: nameText(t, x.patient_name) || SK.sahipsizKayit, subtitle: seansTarihi(x) }))}
      seciliSayi={secim.seciliSayi}
      onSil={secilenleriSil}
      siliniyor={siliniyor}
      testID="gecmis-secim-cubugu"
    />
  ) : yandaki ? (
    <PastSessionPanel session={yandaki} onCsv={() => indir(...coilRunsCsv(yandaki.id))} {...satirEylemleri(yandaki)} />
  ) : null;
  const sayac = searchPending && !loading ? (
    <Text style={s.counter} testID="gecmis-araniyor">{t("seans.gecmis.araniyor")}</Text>
  ) : !loading && !loadError && sayacMetni ? (
    <Text style={s.counter} testID="gecmis-sayac">{sayacMetni}</Text>
  ) : null;
  const sayacUstte = searchPending || filteredSessions.length !== toplamSeans;

  // Araç satırı ve süzgeç çipleri iki sütunun da üstünde (s. 35): sağ özet sütunu listeyle aynı hizadan başlar.
  const ust = (
    <>
      {secim.secimModu ? (
        /* ⚠️ `gizliSayi`: geçmiş sayfalanarak gelir; yüklenmemiş kayıt varsa "Tümünü Seç" onları KAPSAMAZ. Sunucu süzülmüş toplamı vermiyor →
           gerçek sayı bilinmiyor; 1 vererek "daha var" bilgisi verilir (uydurma sayı yazmak daha kötü olurdu). */
        <SelectBar
          seciliSayi={secim.seciliSayi}
          hepsiSecili={secim.hepsiSecili}
          onTumunuSec={secim.tumunuSec}
          onTemizle={secim.temizle}
          onSil={secilenleriSil}
          onVazgec={secim.secimModunuDegistir}
          siliniyor={siliniyor}
          gizliSayi={hasMore ? 1 : 0}
          silPanelde={yanda}
          testID="gecmis-secim-cubugu"
        >
          {disaAktar}
        </SelectBar>
      ) : (
        <ListToolbar
          sections={sections}
          tabs={myEmail && !dar ? <Tabs items={kapsamlar} value={scope} onChange={setScope} /> : undefined}
          search={<SearchField label={SK.gecmisAraYer} placeholder={SK.gecmisAraYer} value={searchQuery} onChangeText={setSearchQuery} testID="gecmis-arama" />}
          actions={
            <>
              {myEmail && dar ? (
                <FilterMenu
                  items={kapsamlar.map((k) => ({ ...k, selected: scope === k.key, onPress: () => setScope(k.key) }))}
                  testID="gecmis-suzgec"
                />
              ) : null}
              {/* UX-079 (R243 E:G5-H): HİÇ kayıt yokken Seç / PDF / Excel ölü eylem → gizli. ⚠️ `sessions` (süzülmemiş): kapsam / arama / kimlik
                  süzgecinde liste boş GÖRÜNÜR ama kayıt vardır (B2-3.4). */}
              {gecmisBos ? null : (
                <ToolbarButton label={t("hasta.liste.sec")} accessibilityLabel={t("seans.gecmis.secimKipiEtiketi")} icon={<ListChecks />} onPress={secim.secimModunuDegistir} testID="gecmis-secim-kipi" />
              )}
              {disaAktar}
            </>
          }
        />
      )}

      {hastaSuzgeci || (dar && scope === "all" && myEmail) ? (
        <View style={s.chips}>
          {hastaSuzgeci ? (
            <FilterChip
              label={t("seans.gecmis.hastaSuzgeci", { tur: SK.tekilKisa, ad: hastaSuzgeci.ad })}
              accessibilityLabel={t("seans.gecmis.hastaSuzgeciKaldir", { ad: hastaSuzgeci.ad })}
              onRemove={() => setHastaSuzgeci(null)}
              testID="gecmis-hasta-suzgeci"
            />
          ) : null}
          {dar && scope === "all" && myEmail ? <FilterChip label={SK.tumKapsam} onRemove={() => setScope("mine")} testID="gecmis-kapsam-cipi" /> : null}
        </View>
      ) : null}
    </>
  );

  return (
    <Page header={ust} side={sagSutun} stickySide testID="gecmis-seanslar">
      {/* Dikey ScrollView YOK: kabuk (AppShell) tek kaydırıcı ve keyboardShouldPersistTaps='handled' taşıyor. */}
      {belirsizSeans > 0 ? <Text style={s.counter} testID="gecmis-ad-belirsiz">{t("hasta.sayfa.adBelirsiz", { count: belirsizSeans })}</Text> : null}
      {sonKayit ? (
        <Notice
          tone="good"
          text={t("seans.indir.raporlarda", { ad: dosyaAdiYazisi(sonKayit) })}
          action={
            <Button
              label={t("seans.indir.klasoruAc")}
              accessibilityLabel={t("seans.indir.klasoruAcEtiketi")}
              icon={<FolderOpen />}
              variant="secondary"
              onPress={() => void raporKlasorunuAc()}
              testID="gecmis-kaydedildi-klasor"
            />
          }
          testID="gecmis-kaydedildi"
        />
      ) : null}
      {sayacUstte ? sayac : null}

      {loading ? (
        <Panel flush><ListSkeleton rows={6} label={t("ayarlar.veriTasima.yukleniyor")} testID="gecmis-yukleniyor" /></Panel>
      ) : loadError ? (
        <EmptyState warn icon={<Unplug />} title={unpaired ? t("seans.gecmis.eslesmeGerekli") : t("seans.gecmis.yuklenemedi")} action={<Button label={t("ortak.tekrarDene")} variant="secondary" onPress={fetchHistory} />} />
      ) : filteredSessions.length === 0 ? (searchPending ? null : (
        <EmptyState
          icon={<History />}
          title={!myEmail
            ? kimlikIstemi(kimlikIstemiMetni(), kimlikDbOkunamiyor)
            : searchQuery || hastaSuzgeci
            ? (hasMore
                ? t("seans.gecmis.eslesmeYok")
                : (searchQuery ? t("hasta.liste.aramaBos") : t("seans.gecmis.suzgecBos")))
            : t("seans.gecmis.kayitYok")}
          // UX-079: ilk seans yolu — yalnız Kontrol'e girebilen profilde (`config/access`). INC-D-57 (Y681): araştırmada ipucu düğmeyle AYNI
          // adı söyler ("Deney (AI Pro)") — "Seans ekranı" demez (K-5 kritik eş).
          text={ilkSeansYolu ? (isResearcher ? t("seans.gecmis.bosArastirma") : t("ana.kontrolPanelinden")) : undefined}
          action={ilkSeansYolu ? (
            // INC-A-35 (Y647): düğme menüdeki AYNI ad (UX-072: "Seans"; araştırmada "Deney (AI Pro)").
            <Button label={isResearcher ? t("kabuk.menu.deney") : t("kabuk.menu.seans")} icon={<SlidersHorizontal />} onPress={() => navigateTo("control")} testID="gecmis-bos-kontrol" />
          ) : undefined}
        />
      )) : (
        <Panel flush testID="gecmis-liste">
          {gunGruplari(exact).map(dayGroup)}
          {similar.length > 0 ? <ListGroupHeader title={t("hasta.liste.benzerYazilis")} testID="gecmis-benzer" /> : null}
          {gunGruplari(similar).map(dayGroup)}
        </Panel>
      )}

      {hasMore ? (
        <Button
          label={t("seans.gecmis.dahaFazla")}
          accessibilityLabel={t("seans.gecmis.dahaFazlaEtiket")}
          variant="secondary"
          onPress={loadMore}
          disabled={loading}
          loading={loadingMore}
          block
          testID="gecmis-daha-fazla"
        />
      ) : null}
      {sayacUstte ? null : sayac}

      <SessionDetailModal
        visible={selectedSessionId !== null}
        sessionId={selectedSessionId}
        onClose={() => setSelectedSessionId(null)}
        adsizAd={SK.sahipsizKayit}
        subject={SK.tekil}
        bildir={showToast}
        onPdf={seansPdf}
      />
      {noteShown ? <SessionNoteDialog key={noteShown.id} visible={!!noteSession} session={noteShown} identity={myEmail} onClose={closeNote} onSaved={fetchHistory} /> : null}
    </Page>
  );
}

const createStyles = (d: Design) =>
  StyleSheet.create({
    counter: { color: colors.textSecondary, fontSize: d.type.small },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: d.space.sm },
  });
