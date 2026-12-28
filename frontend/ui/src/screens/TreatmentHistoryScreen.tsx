// Author: mertaygn, cglrgrkn
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, TouchableOpacity, ActivityIndicator, TextInput } from "react-native";
import { Check, EllipsisVertical, FileText, StickyNote, Trash2, X } from "lucide-react-native";
import { colors, spacing, typography, rs, radius, layoutMax, touch } from "@/theme/tokens";
import { serviceConfig } from "@/services/config";
import { apiGet, apiPost, platformConfirm, platformAlert } from "@/services/apiClient";
import { useToast } from "@/components/ui/ToastProvider";
import { useAppNav } from "@/context/AppNavContext";
import { useLiveData } from "@/context/LiveDataContext";
import { useAuth } from "@/context/AuthContext";
import { useAcikForm } from "@/ogretici/acikForm";
import { useOperatorOptional } from "@/context/OperatorContext";
import { SessionDetailModal } from "@/components/domain/SessionDetailModal";
import { searchableDates, splitBySearch } from "@/utils/searchTier";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { gecmisHastaSuzgeciOku, gecmisHastaSuzgeciTemizle } from "@/utils/gecmisHastaSuzgeci";
import { seansHastaEslesmesi } from "@/utils/seansHastasi";
import { hedefEtiketi, modEtiketi, surusAmaciEtiketi } from "@/utils/seansDegerEtiketi";
import {
  inScope,
  kimlikIstemiMetni,
  kimlikIstemi,
  silmeKimlikIstemiMetni,
  silinebilir,
  silinmeyecekNotu,
  baskaHekimSilmeMetni,
} from "@/utils/patientScope";
import { useUserMode } from "@/context/UserModeContext";
import { profilSozlugu } from "@/utils/profilSozlugu";
import { saatMetni, tarihMetni } from "@/utils/tarihBicimi";
import i18n from "i18next";
import type { TFunction } from "i18next";
import { gecmisBaslatmaTuruOku, type GecmisBaslatmaTuru } from "@/types/domain";
import { bobinAyarOzeti } from "@/utils/bobinAyarAraligi";
import { seansDurumTonu, type SeansDurumTonu } from "@/utils/seansDurumTonu";

/** D2.43: tekil silmede seans sunucuda yoksa (başka cihaz/hekim az önce silmiş) gösterilen metin. */
export const zatenSilinmisSeans = (): string => i18n.t("seans.gecmis.zatenSilinmis");
import { downloadFileWithAuth } from "@/services/dosyaIndir";
import { backendBuMakinede } from "@/services/backendKonumu";
import { useCokluSecim } from "@/hooks/useCokluSecim";
import { SecimCubugu } from "@/components/ui/SecimCubugu";
import { TOPLU_SILME_ONAYI } from "@/services/topluSilme";
import { kayitYogunlugu } from "@/utils/yogunlukGosterimi";
import { CSV_MAX, PDF_MAX } from "@/screens/treatmentHistorySinirlari";
import { useTranslation } from "react-i18next";
import { canAccess } from "@/config/access";

// Durum etiketi haritası / tarih / süre yardımcıları `utils/seansSatiri` (TEK KAYNAK — hasta sayfası UX-024 de kullanır); eski içe aktaranlar için
// buradan yeniden dışa verilir.
import { sahipYazisi } from "@/utils/hastaKimligi";
import { reportClinic, withReportClinic } from "@/utils/reportIdentity";
import { seansSureMetni, seansTarihi, statusEtiketi, zamanGirdisi, type SeansZamani } from "@/utils/seansSatiri";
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
/** INC-D-29: seans satırında ad / saat sütununun en az genişliği — uzun durum etiketi sığmazsa alt satıra iner. */
export const GECMIS_AD_TABANI = 150;
/** BG8: yazma bu kadar durunca arama bütün geçmişte (sunucuda) yapılır; hasta süzgecinin sunucudan istediği en çok seans. */
export const SEARCH_DELAY_MS = 300;
const PATIENT_PAGE = 500;
/** Sunucunun kabul ettiği en uzun arama. */
const SEARCH_MAX = 200;
/** Sürmekte olan seans durumları (ASCII kodlar; arama süzgeci DEĞİL — aramalar `searchTier`le). */
const AKTIF_SEANS_DURUMLARI = new Set(["active", "running", "in_progress"]);

/** Aynı seans iki sayfada da gelebilir (arama + liste) → kimlikle tekil, yeniden eskiye; yeni okunan satır eskisinin yerine geçer. */
function mergeSessions(current: any[], incoming: any[]): any[] {
  if (incoming.length === 0) return current;
  const byId = new Map([...current, ...incoming].map((x) => [x.id, x]));
  return [...byId.values()].sort((a, b) => Number(b.id) - Number(a.id));
}

export function TreatmentHistoryScreen() {
  const { t } = useTranslation();
  const { navigateTo } = useAppNav();
  const { session } = useAuth();
  // ⚠️ DENETİM 2026-08-09 (Tier 1): "Benim Seanslarım" filtresi AKTİF OPERATÖRE göre olmalı.
  // Giriş e-postası kullanılınca paylaşılan hesaplı klinikte filtre ya hiçbir şey ya her şeyi
  // gösteriyordu — hekim kendi seansını bulamıyor, başkasınınkini kendi sanıyordu.
  const op = useOperatorOptional();
  const myEmail = (op ? op.operatorEmail : (session?.email || "")).toLowerCase();
  // Y113: kimlik veritabanı okunamıyorsa kimliksiz istemler arızayı ve çareyi söyler ("operatörünüzü seçin" DEMEZ).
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
    /* istanbul ignore next -- ULASILAMAZ: kimliksizken satır çizilmez (D2.70 · Y103); kapı bilerek duruyor */
    !myEmail ? kimlikIstemi(silmeKimlikIstemiMetni(), kimlikDbOkunamiyor) : silinebilir(kayit, silmeBaglami) ? null : baskaHekimSilmeMetni(!isResearcher);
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
  // SHP-10: "Dışa aktar ▾" menüsü (PDF · Excel · klasörler) — açık / kapalı.
  const [menuAcik, setMenuAcik] = useState(false);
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
    const r = await apiPost<{ status: string; yol?: string } | null>(uc, {}, null);
    if (r?.status === "success") showToast(m.acildi(r.yol ?? ""), "success");
    else if (r?.status === "uzak") showToast(m.uzak(r.yol ?? ""), "info");
    else showToast(m.acilamadi(), "error");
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
    showToast(t("seans.indir.raporlaraKaydedildiYalin", { ad }), "success");
    setSonKayit(ad);
  };
  const indir = (url: string, ad: string) => downloadFileWithAuth(url, ad, showToast, { kaydedildi });

  // BG8: arama BÜTÜN geçmişte. Eskiden yalnız yüklenmiş 50 satırda aranıyordu: 13 seansı olan hasta "12" görünüyor, eksik olduğu
  // söylenmiyordu. Yazılan metin (ya da hasta süzgecinin adı) `q` ile sunucuya gider; gelenler eldeki listeye EKLENİR ve ekranda aynı
  // kuralla süzülür (yazarken anında; `q` bilmeyen eski sunucuda da çalışır). Hasta süzgecinde olağan ilk sayfa da kalır: adı sonradan
  // değişen hastanın eski seansı kimlikle bulunur (INC-D-69).
  const [allLoaded, setAllLoaded] = useState(false); // bütün geçmiş zaten ekranda → sunucuya sorulmaz
  const typed = useDebouncedValue(searchQuery.trim().slice(0, SEARCH_MAX), SEARCH_DELAY_MS);
  const wanted = hastaSuzgeci?.ad ?? (allLoaded ? "" : typed); // sunucuda aranacak metin
  const searchPage = hastaSuzgeci === null && wanted !== ""; // sayfalama arama sonuçlarında mı, bütün listede mi
  const [searching, setSearching] = useState(false);
  const loadSeq = useRef(0); // geç gelen eski yanıt yeni listeyi EZMEZ
  const cursor = useRef<unknown>(null);
  const page = useCallback(
    (limit: number, q: string, after?: unknown) => {
      const params = [`limit=${limit}`];
      if (q) params.push(`q=${encodeURIComponent(q)}`);
      if (after !== undefined) params.push(`cursor=${after}`);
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
    const found = wanted && !failed && !complete ? await page(searchPage ? PAGE_SIZE : PATIENT_PAGE, wanted) : [];
    if (seq !== loadSeq.current) return;
    // ŞEKİL DOĞRULAMASI: `null` kontrolü tek başına yetmez — backend/proxy dizi OLMAYAN bir 2xx
    // gövdesi (ör. `{detail: ...}`, captive-portal yanıtı) dönerse `sessions.filter` TypeError
    // atıp ekranı beyaza düşürüyordu. Diziden başkasını "veri yok" say.
    if (failed || !Array.isArray(found)) {
      setLoadError(true);
      setSessions([]);
      setHasMore(false);
      setAllLoaded(false);
    } else {
      setSessions((once) => mergeSessions(first ?? once, found));
      const paged = first && !(searchPage && !complete) ? first : found;
      cursor.current = paged[paged.length - 1]?.id;
      setHasMore(paged.length === PAGE_SIZE); // tam sayfa → daha fazlası olabilir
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
  }, [page, searchPage, wanted]);
  const fetchHistory = () => load(true, false);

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
  const { exact, similar } = splitBySearch(visible, searchQuery, (s) => [s.patient_name, s.patient_notes, ...searchableDates(s.session_date)]);
  const filteredSessions = [...exact, ...similar];
  // GEÇ GELEN VERİ: yazılan metnin sunucu yanıtı henüz gelmedi → sayı da "eşleşme yok" da yazılmaz.
  const text = searchQuery.trim().slice(0, SEARCH_MAX);
  const searchPending = hastaSuzgeci === null && !allLoaded && text !== "" && (searching || text !== typed);

  // INC-D-69 (1): kimliği yazılmamış, adı birden çok hastada geçen eski seanslar listeye (ve PDF / Excel'e) GİRMEZ — sayısı söylenir.
  const belirsizSeans = hastaSuzgeci
    ? sessions.filter((s) => inScope(s, scope, myEmail) && seansHastaEslesmesi(s, hastaSuzgeci) === "belirsiz").length
    : 0;

  // ── TOPLU SEÇİM (sahip bildirimi 2026-09-12) ──────────────────────────────────
  // ⚠️ Seçim YALNIZ EKRANDA GÖRÜNEN kayıtlara kapanır (bkz. useCokluSecim "hayalet seçim"):
  // operatör seçtikten sonra aramayı/kapsamı değiştirirse, artık göremediği kayıtlar silinmez.
  const secim = useCokluSecim<number>(filteredSessions.map((s) => s.id));
  // SHP-10 (Y550): "Seç" açıkken dışa aktarma YALNIZ seçilenlere uygulanır (toplu silme KALIR).
  const seciliSeanslar = filteredSessions.filter((s) => secim.secilimi(s.id));

  // "PDF olarak indir" EKRANDA GÖRÜNEN (aktif filtre) kayıtları verir — eskiden filtreyi yok
  // sayıp tüm seansları alıyordu. Ayrıca çok kayıtta uzun URL 414 vermesin diye üst sınır.
  const downloadAllPdf = async () => {
    const list = secim.secimModu ? seciliSeanslar : filteredSessions;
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
  // CSV_MAX: URL 414 olmasın; aşımda uyar + kırp (PDF deseniyle tutarlı) — sınırlar `treatmentHistorySinirlari` (KP-5 · 8).

  /**
   * ⚠️ DÜĞME ETİKETİ GERÇEĞİ SÖYLEMELİ (denetim 2026-09-12).
   *
   * Sahip "Excel/CSV İndir"in başına "tamamını" eklenmesini istedi. Ama varsayılan kapsam
   * "Benim Seanslarım" olduğu için düğme aslında EKRANDA GÖRÜNEN alt kümeyi indiriyor —
   * sabit "Tümünü" yazısı o hâlde YALAN olurdu.
   *
   * SHP-10 (Y550): "Görünenleri" sözcüğü kalktı — menü satırı KAÇ seansın ineceğini yazar ("Excel olarak indir · 27 seans");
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
    if (secilenler.length === 0 || siliniyor) return;
    // ⚠️ D2.72 (B-6.26 · Y92): istek YALNIZ silinebilen (kendi) seanslarla gider; dışarıda kalanların SAYISI onayda
    // söylenir. Eskiden "Tüm Klinik → Tümünü Seç" başka hekimlerin seans kayıtlarını (tıbbi kayıt) isteğe koyuyordu.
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


  // UX-079: süzülmemiş listede HİÇ kayıt yok (yüklendi, hata yok) → dışa aktarma / seçim düğmeleri gizli, ileti + tek düğme.
  const gecmisBos = !loading && !loadError && sessions.length === 0;
  // INC-D-42 (E-G5H-1 Geçmiş kolu; Hastalar'daki INC-E-25 (1) ile aynı kural): liste BOŞALINCA (tümü silindi / başka cihaz sildi) Seç kipi
  // kapanır — başlıktaki Seç düğmesi boşken gizli olduğundan kip açık kalıyor, sonraki seans kartı seçim kipinde geliyordu.
  const { secimModu: secimAcik, secimModunuDegistir } = secim;
  useEffect(() => {
    if (gecmisBos && secimAcik) secimModunuDegistir();
  }, [gecmisBos, secimAcik, secimModunuDegistir]);

  // SHP-10: menü satırlarının sayısı — Seç kipinde seçilenler, değilse görünenler; Excel'in sunucu-tarafı tam dökümü sayısız.
  const pdfSayisi = secim.secimModu ? seciliSeanslar.length : filteredSessions.length;
  const csvSayisi = kapsamDaraltilmis ? pdfSayisi : null;
  const bilgisayarda = backendBuMakinede();
  // INC-D-48: boşken yalnız klasör satırları (bilgisayarda) — menü düğmesi uzak istemcide boş listede hiç çizilmez.
  const menuVar = !gecmisBos || bilgisayarda;
  const dayGroup = (g: { gun: string; seanslar: any[] }) => (
    // INC-D-70 (DG-9 / PUI-10): bilgisayar saati geri alınıp düzeltildiyse aynı gün İKİ kez gelebilir → anahtar ilk seansla tekil.
    <View key={`${g.gun}-${g.seanslar[0].id}`} style={styles.gun} testID={`gecmis-gun-${g.gun}`}>
      <Text style={styles.gunBaslik} accessibilityRole="header">{g.gun}</Text>
      <View style={styles.gunKutu}>
        {g.seanslar.map((session) => (
          <SessionRow
            key={session.id}
            session={session}
            kimlik={myEmail}
            onRefresh={fetchHistory}
            onOpenDetails={() => setSelectedSessionId(session.id)}
            silmeEngeli={silmeEngeli(session)}
            secimModu={secim.secimModu}
            secili={secim.secilimi(session.id)}
            onSecimDegistir={() => secim.degistir(session.id)}
            indir={indir}
            clinic={clinic}
          />
        ))}
      </View>
    </View>
  );
  const menudenSec = (eylem: () => unknown) => () => { setMenuAcik(false); void eylem(); };

  return (
    <View style={{ width: "100%", maxWidth: layoutMax.icerik, alignSelf: "center" }}>
  {/* [S4 adım 3] İç dikey ScrollView KALDIRILDI: kabuk (AppShell) zaten tek kaydırıcı ve
  keyboardShouldPersistTaps='handled' taşıyor. İç ScrollView'ın yükseklik sınırı
  olmadığı için kendi kaydırmasını hiç üretmiyordu; ama klavye açıkken dokunuşu
  yutup 'Kaydet/Bağlan' düğmelerini İKİ dokunuş gerektiriyordu. */}
      <View style={styles.headerRow}>
        <Text style={styles.intro}>{SK.seansGecmisiGiris}</Text>
        {/* SHP-10 (Y550): üst şeritte YALNIZ İKİ düğme — "Seç" + "Dışa aktar ▾" (PDF · Excel · klasör; iki klasör düğmesi menüye girdi,
            SHP-13 c: tablette / yan telefonda ekran dışına taşan dört düğme yok). UX-079 (R243 E:G5-H): HİÇ kayıt yokken Seç / PDF / Excel
            ölü eylem → gizli. ⚠️ `sessions` (süzülmemiş): kapsam / arama / kimlik süzgecinde liste boş GÖRÜNÜR ama kayıt vardır (B2-3.4).
            INC-D-48 (R4a-7 VG-1): boşken klasör satırları KALIR (klasörlerde hasta dosyası olabilir). */}
        <View style={styles.ustDugmeler}>
          {gecmisBos ? null : (
            <TouchableOpacity
              style={[styles.btnOutline, styles.ustDugme, secim.secimModu && styles.btnOutlineAktif]}
              onPress={secim.secimModunuDegistir}
              accessibilityRole="button"
              accessibilityLabel={t("seans.gecmis.secimKipiEtiketi")}
              testID="gecmis-secim-kipi"
            >
              <Text style={styles.btnOutlineText}>{secim.secimModu ? t("hasta.liste.secimiKapat") : t("hasta.liste.sec")}</Text>
            </TouchableOpacity>
          )}
          {menuVar ? (
            <TouchableOpacity
              style={[styles.btnPrimary, styles.ustDugme]}
              onPress={() => setMenuAcik((a) => !a)}
              accessibilityRole="button"
              accessibilityState={{ expanded: menuAcik }}
              accessibilityLabel={t("seans.gecmis.disaAktarEtiketi")}
              testID="gecmis-disa-aktar"
            >
              <Text style={styles.btnPrimaryText}>{t("seans.gecmis.disaAktar")}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {menuAcik && menuVar ? (
        <View style={styles.menu} testID="gecmis-disa-aktar-menu">
          {gecmisBos ? null : (
            <>
              <MenuSatiri
                etiket={t("seans.gecmis.pdfIndir", { count: pdfSayisi })}
                onPress={menudenSec(downloadAllPdf)}
                pasif={pdfSayisi === 0}
                testID="gecmis-disa-pdf"
              />
              <MenuSatiri
                etiket={csvSayisi === null ? t("seans.gecmis.csvIndirTumu") : t("seans.gecmis.csvIndir", { count: csvSayisi })}
                onPress={menudenSec(downloadCsv)}
                pasif={csvSayisi === 0}
                testID="gecmis-disa-csv"
              />
            </>
          )}
          {bilgisayarda ? (
            <MenuSatiri
              etiket={t("seans.indir.klasoruAc")}
              onPress={menudenSec(openPemfVetFolder)}
              erisimEtiketi={t("seans.gecmis.klasorEtiketi")}
              testID="gecmis-klasor"
            />
          ) : null}
        </View>
      ) : null}

      {sonKayit ? (
        <View style={styles.kaydedildi} testID="gecmis-kaydedildi">
          <Text style={styles.kaydedildiYazi} numberOfLines={2}>{t("seans.indir.raporlaraKaydedildiYalin", { ad: sonKayit })}</Text>
          <TouchableOpacity
            style={[styles.btnOutline, styles.ustDugme]}
            onPress={() => void raporKlasorunuAc()}
            accessibilityRole="button"
            accessibilityLabel={t("seans.indir.klasoruAcEtiketi")}
            testID="gecmis-kaydedildi-klasor"
          >
            <Text style={styles.btnOutlineText}>{t("seans.indir.klasoruAc")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {myEmail ? (
        <View style={styles.segment}>
          <TouchableOpacity style={[styles.segmentBtn, scope === "mine" && styles.segmentBtnActive]} onPress={() => setScope("mine")} accessibilityLabel={t("seans.gecmis.benimEtiket")}>
            <Text style={[styles.segmentText, scope === "mine" && styles.segmentTextActive]} numberOfLines={1}>{t("seans.gecmis.benim")}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.segmentBtn, scope === "all" && styles.segmentBtnActive]} onPress={() => setScope("all")} accessibilityLabel={t("seans.gecmis.tumKapsamEtiketi", { tumKapsamKucuk: SK.tumKapsamKucuk })}>
            <Text style={[styles.segmentText, scope === "all" && styles.segmentTextActive]} numberOfLines={1}>{SK.tumKapsam}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {hastaSuzgeci ? (
        <TouchableOpacity
          style={styles.suzgecCipi}
          onPress={() => setHastaSuzgeci(null)}
          accessibilityRole="button"
          accessibilityLabel={t("seans.gecmis.hastaSuzgeciKaldir", { ad: hastaSuzgeci.ad })}
          testID="gecmis-hasta-suzgeci"
        >
          <Text style={styles.suzgecYazi} numberOfLines={1}>{t("seans.gecmis.hastaSuzgeci", { tur: SK.tekilKisa, ad: hastaSuzgeci.ad })}</Text>
          <X color={colors.primary} size={16} />
        </TouchableOpacity>
      ) : null}
      {belirsizSeans > 0 ? <Text style={styles.sayac} testID="gecmis-ad-belirsiz">{t("hasta.sayfa.adBelirsiz", { count: belirsizSeans })}</Text> : null}

      <View style={styles.searchBox}>
        <TextInput
          style={styles.searchInput}
          placeholder={SK.gecmisAraYer}
          placeholderTextColor={colors.textMuted}
          value={searchQuery}
          onChangeText={setSearchQuery}
          testID="gecmis-arama"
        />
      </View>

      {searchPending && !loading ? (
        <Text style={styles.sayac} testID="gecmis-araniyor">{t("seans.gecmis.araniyor")}</Text>
      ) : !loading && !loadError && sayacMetni ? (
        <Text style={styles.sayac} testID="gecmis-sayac">{sayacMetni}</Text>
      ) : null}

      {loading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: spacing.xl }} />
      ) : loadError ? (
        <View style={{ alignItems: "center", gap: spacing.md, marginTop: spacing.xl }}>
          <Text style={[styles.intro, { flex: undefined }]}>{t("seans.gecmis.yuklenemedi")}</Text>
          <TouchableOpacity style={styles.btnOutline} onPress={fetchHistory}>
            <Text style={styles.btnOutlineText}>{t("ortak.tekrarDene")}</Text>
          </TouchableOpacity>
        </View>
      ) : filteredSessions.length === 0 ? (searchPending ? null : (
        <View style={styles.bosDurum}>
          <Text style={[styles.intro, { marginTop: spacing.md, flex: undefined, textAlign: "center" }]}>
            {!myEmail
              ? kimlikIstemi(kimlikIstemiMetni(), kimlikDbOkunamiyor)
              : searchQuery || hastaSuzgeci
              ? (hasMore
                  ? t("seans.gecmis.eslesmeYok")
                  : (searchQuery ? t("hasta.liste.aramaBos") : t("seans.gecmis.suzgecBos")))
              : t("seans.gecmis.kayitYok")}
          </Text>
          {/* UX-079: ilk seans yolu — yalnız Kontrol'e girebilen profilde (ev sahibi giremez → yalnız ileti; `config/access`). */}
          {gecmisBos && myEmail && canAccess(userMode, "control") ? (
            <>
              {/* INC-D-57 (Y681): araştırmada ipucu düğmeyle AYNI adı söyler ("Deney (AI Pro)") — "Seans ekranı" demez (K-5 kritik eş). */}
              <Text style={[styles.muted, { textAlign: "center" }]}>{isResearcher ? t("seans.gecmis.bosArastirma") : t("ana.kontrolPanelinden")}</Text>
              <TouchableOpacity
                style={[styles.btnPrimary, styles.bosDugme]}
                onPress={() => navigateTo("control")}
                accessibilityRole="button"
                testID="gecmis-bos-kontrol"
              >
                {/* INC-A-35 (Y647): düğme menüdeki AYNI ad — AppShell control öğesinin ifadesi (UX-072: "Seans"; araştırmada "Deney (AI Pro)") */}
                <Text style={styles.btnPrimaryText}>{isResearcher ? t("kabuk.menu.deney") : t("kabuk.menu.seans")}</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      )) : (
        <>
          {/* ⚠️ `gizliSayi`: geçmiş sayfalanarak gelir; yüklenmemiş kayıt varsa "Tümünü Seç"
              onları KAPSAMAZ. Sunucu toplam sayıyı vermiyor → gerçek sayı bilinmiyor; 1
              vererek "daha var" bilgisini veriyoruz. Uydurma bir sayı yazmak daha kötü olurdu
              (şerit "137 kayıt ekranda değil" der, oysa 3 olabilir). */}
          {secim.secimModu ? (
            <SecimCubugu
              seciliSayi={secim.seciliSayi}
              hepsiSecili={secim.hepsiSecili}
              onTumunuSec={secim.tumunuSec}
              onTemizle={secim.temizle}
              onSil={secilenleriSil}
              onVazgec={secim.secimModunuDegistir}
              siliniyor={siliniyor}
              gizliSayi={hasMore ? 1 : 0}
              testID="gecmis-secim-cubugu"
            />
          ) : null}
          {/* SHP-10 (Y550): kart ızgarası → GÜNE GÖRE GRUPLU LİSTE. Satıra dokun → var olan Seans Detayı (Mod, Hedef, Yoğunluk, notlar,
              bobinler orada). */}
          <View style={styles.liste}>
            {gunGruplari(exact).map(dayGroup)}
            {similar.length > 0 ? <Text style={styles.gunBaslik} accessibilityRole="header" testID="gecmis-benzer">{t("hasta.liste.benzerYazilis")}</Text> : null}
            {gunGruplari(similar).map(dayGroup)}
          </View>
        </>
      )}

      {hasMore && (
        <TouchableOpacity
          style={styles.loadMoreBtn}
          onPress={loadMore}
          disabled={loading || loadingMore}
          accessibilityRole="button"
          accessibilityLabel={t("seans.gecmis.dahaFazlaEtiket")}
        >
          {loadingMore
            ? <ActivityIndicator color={colors.primary} />
            : <Text style={styles.loadMoreText}>{t("seans.gecmis.dahaFazla")}</Text>}
        </TouchableOpacity>
      )}

      <SessionDetailModal
        visible={selectedSessionId !== null}
        sessionId={selectedSessionId}
        onClose={() => setSelectedSessionId(null)}
        adsizAd={SK.sahipsizKayit}
        bildir={showToast}
      />
    </View>
  );
}

/** SHP-10: "Dışa aktar ▾" menüsünün tek satırı — dokunma tabanı `touch.min`; sayısı 0 olan satır PASİF (ölü eylem değil, nedenini söyler). */
function MenuSatiri({ etiket, onPress, pasif = false, erisimEtiketi, testID }: {
  etiket: string; onPress: () => void; pasif?: boolean; erisimEtiketi?: string; testID: string;
}) {
  return (
    <TouchableOpacity
      style={[styles.menuSatiri, pasif && styles.menuSatiriPasif]}
      onPress={onPress}
      disabled={pasif}
      accessibilityRole="menuitem"
      accessibilityState={{ disabled: pasif }}
      accessibilityLabel={erisimEtiketi ?? etiket}
      testID={testID}
    >
      <Text style={styles.menuYazi}>{etiket}</Text>
    </TouchableOpacity>
  );
}

/** KT1c (istem 89 · Y411): geçmiş satırındaki başlatma türü rozetinin rengi (Kontrol'deki düğmelerle aynı aile: Toplu yeşil,
 *  Bobin Ayarlarıyla mor). */
const BASLATMA_ROZETI_RENGI: Record<GecmisBaslatmaTuru, string> = {
  toplu: colors.success,
  bobin: colors.violet,
  ai_pro: colors.primary,
  otomatik: colors.cyan,
};

/** SHP-10 (Y550) durum rengi: tamamlandı yeşil · durduruldu sarı · iptal gri · acil durdurma / hata kırmızı · sürüyor mavi. */
const DURUM_RENGI: Record<SeansDurumTonu, string> = {
  iyi: colors.success,
  dikkat: colors.warning,
  gri: colors.textMuted,
  kotu: colors.danger,
  suruyor: colors.primary,
};

/** KT1c: rozet metni — anahtarlar DEĞİŞMEZ dizgi (i18n K-3 dinamik çağrı izni gerekmez). */
function baslatmaRozetiMetni(t: TFunction, tur: GecmisBaslatmaTuru): string {
  switch (tur) {
    case "toplu": return t("seans.gecmis.rozetToplu");
    case "bobin": return t("seans.gecmis.rozetBobin");
    case "ai_pro": return t("seans.gecmis.rozetAiPro");
    case "otomatik": return t("seans.gecmis.rozetOtomatik");
  }
}

/** KT1c (Y411 AYNEN): bobin ayarlı seansın değer aralığı ipucu (detay ve PDF ile aynı aralık); toplu türde gelen aralık gösterilmez. */
function bobinAraligiMetni(t: TFunction, session: any): string | null {
  const aralik = gecmisBaslatmaTuruOku(session.baslatma_turu) === "bobin" ? session.bobin_ayar_araligi : null;
  return aralik ? bobinAyarOzeti(t, aralik) : null;
}

/** SHP-10 değer özeti — BOŞ ALAN YAZILMAZ (Hedef "-", Yoğunluk "—" yok), frekans TEK yerde (bobin ayarlıysa aralık ipucunun içinde). */
export function seansDegerOzeti(t: TFunction, session: any): string {
  const parcalar: string[] = [];
  const mod = modEtiketi(t, session.treatment_mode || "");
  if (mod) parcalar.push(mod);
  const hedef = hedefEtiketi(t, session.target_condition || "");
  if (hedef) parcalar.push(hedef);
  // DT-K2 (istem 100 · Y395): bobin ayarlı seansta üst satırın frekansı hiçbir bobine gitmedi → frekans yalnız aralık ipucunda (rozetin
  // yanında); öteki seanslarda kaydın tek frekansı burada.
  if (!bobinAraligiMetni(t, session) && Number(session.frequency_hz) > 0) parcalar.push(`${session.frequency_hz} Hz`);
  // D1.89 · B-6.27 · UX-026: reçete CİHAZA GÖNDERİLMEZ → "(kayıt)"; reçetesiz seansta satır YOK.
  if (kayitYogunlugu(session.intensity_mt) !== "—") parcalar.push(t("seans.gecmis.ozetSiddet", { deger: kayitYogunlugu(session.intensity_mt) }));
  return parcalar.join(" · ");
}

function SessionRow({
  session,
  kimlik,
  onRefresh,
  onOpenDetails,
  silmeEngeli = null,
  secimModu = false,
  secili = false,
  onSecimDegistir,
  indir,
  clinic,
}: {
  session: any;
  /** Etkin kimlik (operatör): değişince açık not düzenlemesi kapanır (DA-35). */
  kimlik: string;
  onRefresh: () => void;
  onOpenDetails: () => void;
  /** D2.72 · Y92: dolu ise bu kayıt bu kimlikle SİLİNEMEZ — tekil silme istek göndermez, metni gösterir. */
  silmeEngeli?: string | null;
  secimModu?: boolean;
  secili?: boolean;
  onSecimDegistir?: () => void;
  indir: (url: string, ad: string) => void;
  /** DS-07: PDF başlığına basılacak klinik / kurum adı ("" = yazılmaz). */
  clinic: string;
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  // ODD B-4: adı olmayan kayıt araştırmada "Sahipsiz örnek" (petri / fantom seansı "Bilinmeyen Hasta" görünüyordu).
  const { isResearcher: arastirmaci, userMode: profil } = useUserMode();
  const adsiz = profilSozlugu({ researcher: !!arastirmaci }).sahipsizKayit;
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  useAcikForm(isEditingNotes); // DA-34: yazılan not tanıtımla sorulmadan silinmez
  // SHP-10 / TEL-3: Sil ve Not "⋮" menüsünde — PDF'in hemen yanında tek dokunuşla silme (~1,3 cm) kalmadı.
  const [digerAcik, setDigerAcik] = useState(false);
  const [notes, setNotes] = useState(session.patient_notes || "");
  // VERİ KAYBI: `notes` yalnız İLK render'da başlatılıyordu. Liste yenilendiğinde (aynı `key`,
  // güncellenmiş `patient_notes`) yerel değer BAYAT kalıyor; kullanıcı kaydettiğinde başka bir
  // operatörün aynı seansa yazdığı notu sessizce EZİYORDU. Sunucu değeri değişince (ve kullanıcı
  // o an düzenlemiyorsa) yerel state'i tazele.
  useEffect(() => {
    if (!isEditingNotes) setNotes(session.patient_notes || "");
    // isEditingNotes BİLEREK hariç: düzenleme sırasında gelen yenileme kullanıcının yazdığını silmesin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.patient_notes]);
  // DA-35 (K-d51): operatör değişince yarım not kapanır, kutu kayıtlı nota döner — başkasının yazdığı yeni hekimin adıyla kaydedilmez.
  const notKimligi = useRef(kimlik);
  useEffect(() => {
    if (notKimligi.current === kimlik) return;
    notKimligi.current = kimlik;
    setIsEditingNotes(false);
    setNotes(session.patient_notes || "");
  }, [kimlik, session.patient_notes]);
  const durumRengi = DURUM_RENGI[seansDurumTonu(session.session_status)];
  // KT1c (Y411): başlatma türü (sunucu `/history/` öğesi). Eski / tanınmayan kayıtta tür null → rozet YOK.
  const baslatmaTuru = gecmisBaslatmaTuruOku(session.baslatma_turu);
  const ozet = seansDegerOzeti(t, session);
  const bobinAraligi = bobinAraligiMetni(t, session);
  const amac = surusAmaciEtiketi(t, session.odak_amac);
  const sure = seansSureMetni(t, session);
  const notVar = typeof session.patient_notes === "string" && session.patient_notes.trim().length > 0;
  const ad = session.patient_name || adsiz;
  const sahip = sahipYazisi(t, session.patient_owner, profil); // BG2: aynı adlı iki hayvanın satırları sahibiyle ayrılır (sunucu verirse)
  const zaman = zamanGirdisi(session);
  const saat = zaman === "" ? "" : saatMetni(zaman);

  const downloadPdf = () => {
    indir(withReportClinic(`${serviceConfig.apiBaseUrl}/history/export_pdf?session_ids=${session.id}`, clinic), `PEMF_Rapor_${session.patient_name || "hasta"}_${session.id}.pdf`);
  };

  const handleSaveNotes = async () => {
    const res = await apiPost<{status: string}>("/history/update_notes", { session_id: session.id, notes }, { status: "error" });
    if (res.status === "success") {
      setIsEditingNotes(false);
      showToast(t("seans.gecmis.notlarKaydedildi"), "success");
      onRefresh();
    } else {
      showToast(t("seans.gecmis.notlarKaydedilemedi"), "error");
    }
  };

  const handleDelete = async () => {
    setDigerAcik(false);
    if (silmeEngeli) { showToast(silmeEngeli, "error"); return; }   // D2.72 · Y92 (karar üst bileşende, tek kaynak)
    const kayit = [ad, sahip, seansTarihi(session)].filter(Boolean).join(" · "); // BG12: hangi seansın silineceği yazar
    const ok = await platformConfirm(t("seans.gecmis.kaydiSilBaslik"), t("seans.gecmis.kaydiSilSorusu", { kayit }), t("ortak.sil"), { tehlikeli: true });
    if (!ok) return;
    // ⚠️ D2.43 (B-2.7): olmayan seansın silinmesi artık 404 (eskiden 'success'). "Zaten silinmiş" bir HATA değildir —
    // başka bir cihaz/hekim az önce silmiş olabilir: söylenir ve liste yenilenir. Diğer hatalarda sunucunun gerekçesi.
    const hata = { durum: 0, detay: "" };
    const res = await apiPost<{status: string}>(
      "/history/delete",
      { session_id: session.id },
      { status: "error" },
      { silent: true, onHttpError: (durum, detay) => { hata.durum = durum; hata.detay = detay || ""; } },
    );
    if (res.status === "success") {
      showToast(t("seans.gecmis.seansSilindi"), "success");
      onRefresh();
    } else if (hata.durum === 404) {
      showToast(zatenSilinmisSeans(), "info");
      onRefresh();
    } else {
      showToast(hata.detay || t("seans.gecmis.silmeBasarisiz"), "error");
    }
  };

  return (
    <View style={[styles.satir, secili && styles.satirSecili]} testID={`gecmis-satir-${session.id}`}>
      <View style={styles.row}>
        {/* ⚠️ SEÇİM KİPİNDE SATIR DOKUNUŞU SEÇER, DETAY AÇMAZ: iki eylemi aynı dokunuşa
            bindirmek, operatörün silmek için seçtiğini sanıp modal açmasına yol açardı. */}
        {secimModu ? (
          <TouchableOpacity
            style={[styles.onayKutusu, secili && styles.onayKutusuSecili]}
            onPress={onSecimDegistir}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: secili }}
            accessibilityLabel={t("seans.gecmis.secimEtiketi", { ad: session.patient_name || t("seans.gecmis.kayit") })}
            testID={`gecmis-secim-${session.id}`}
          >
            {secili ? <Check color={colors.white} size={16} /> : null}
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={styles.titleArea}
          onPress={secimModu ? onSecimDegistir : onOpenDetails}
          accessibilityRole="button"
          // INC-D-70 (PUI-9): etiket çocuk metinlerin YERİNE okunur → satırın içeriğini de söyler (yoksa her satır aynı duyulur).
          accessibilityLabel={[
            secimModu ? t("seans.gecmis.kaydiSec") : t("seans.gecmis.detayiAc"), ad, sahip, saat, baslatmaTuru && baslatmaRozetiMetni(t, baslatmaTuru),
            baslatmaTuru && bobinAraligi, ozet, amac && t("ai.pro.onay.odak.amacSatiri", { amac }), notVar && t("seans.gecmis.notVar"),
          ].filter(Boolean).join(", ")}
          testID={`gecmis-ac-${session.id}`}
        >
          <View style={styles.baslikSatiri}>
            {saat ? <Text style={styles.saat}>{saat}</Text> : null}
            <Text style={styles.title} numberOfLines={1} ellipsizeMode="tail">{ad}</Text>
            {sahip ? <Text style={styles.sahip} numberOfLines={1} testID={`gecmis-sahip-${session.id}`}>{sahip}</Text> : null}
            {notVar ? (
              <View accessible accessibilityLabel={t("seans.gecmis.notVar")} testID={`gecmis-not-isareti-${session.id}`}>
                <StickyNote color={colors.textMuted} size={14} />
              </View>
            ) : null}
          </View>
          {/* Y411 AYNEN: başlatma rozeti + değer özeti; ikinci satır (telefonda iki satırlık öğe). */}
          <View style={styles.baslatmaSatiri}>
            {baslatmaTuru ? (
              <View style={styles.baslatmaSatiri} testID={`gecmis-baslatma-${session.id}`}>
                <View style={[styles.baslatmaRozeti, { borderColor: BASLATMA_ROZETI_RENGI[baslatmaTuru] }]}>
                  <Text style={[styles.baslatmaRozetiMetni, { color: BASLATMA_ROZETI_RENGI[baslatmaTuru] }]} numberOfLines={1}>
                    {baslatmaRozetiMetni(t, baslatmaTuru)}
                  </Text>
                </View>
                {bobinAraligi ? <Text style={styles.ozet}>{bobinAraligi}</Text> : null}
              </View>
            ) : null}
            {ozet ? <Text style={styles.ozet} testID={`gecmis-ozet-${session.id}`}>{ozet}</Text> : null}
            {/* KA KP13 (istem 112): AI Pro sürüş amacı küçük ek ("Sürüş: Odaklı"); eski / AI Pro dışı kayıtta yok. */}
            {amac ? (
              <Text style={styles.ozet} numberOfLines={1} testID={`gecmis-amac-${session.id}`}>{t("ai.pro.onay.odak.amacSatiri", { amac })}</Text>
            ) : null}
          </View>
        </TouchableOpacity>
        <View style={styles.sagBlok}>
          {sure ? <Text style={styles.sure} testID={`gecmis-sure-${session.id}`}>{sure}</Text> : null}
          <View style={[styles.durum, { borderColor: durumRengi }]} testID={`gecmis-durum-${session.id}`}>
            <View style={[styles.durumNokta, { backgroundColor: durumRengi }]} />
            <Text style={[styles.durumYazi, { color: durumRengi }]}>
              {statusEtiketi(session.session_status, session.durdurma_nedeni, session.kapanis_nedeni)}
            </Text>
          </View>
          {/* ⚠️ SAHİP BİLDİRİMİ (2026-09-12): "paylaşım seçeneği ve pdf butonu aynı işi yapıyor" — TEK düğme: masaüstünde kaydeder,
              telefonda `Sharing.shareAsync` ile paylaşım sayfasını açar (`downloadFileWithAuth`). */}
          {secimModu ? null : (
            <>
              <TouchableOpacity style={[styles.btnOutline, styles.satirDugme]} onPress={downloadPdf} accessibilityRole="button" accessibilityLabel={t("seans.gecmis.pdfEtiketi")}>
                <FileText color={colors.primary} size={14} />
                <Text style={styles.btnOutlineText}>PDF</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.digerBtn}
                onPress={() => setDigerAcik((a) => !a)}
                accessibilityRole="button"
                accessibilityState={{ expanded: digerAcik }}
                accessibilityLabel={t("seans.gecmis.digerIslemler", { ad })}
                testID={`gecmis-diger-${session.id}`}
              >
                <EllipsisVertical color={colors.textMuted} size={18} />
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
      {digerAcik && !secimModu ? (
        <View style={styles.digerMenu} testID={`gecmis-diger-menu-${session.id}`}>
          <TouchableOpacity
            style={[styles.btnOutline, styles.satirDugme]}
            onPress={() => { setDigerAcik(false); setIsEditingNotes(true); }}
            accessibilityRole="button"
            accessibilityLabel={t("seans.gecmis.notDuzenleEtiketi", { ad })}
            testID={`gecmis-not-${session.id}`}
          >
            <StickyNote color={colors.primary} size={14} />
            <Text style={styles.btnOutlineText}>{t("seans.gecmis.notDuzenle")}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btnSil, styles.satirDugme]}
            onPress={handleDelete}
            accessibilityRole="button"
            accessibilityLabel={t("seans.gecmis.kaydiSilEtiketi", { ad })}
            testID={`gecmis-sil-${session.id}`}
          >
            <Trash2 color={colors.danger} size={14} />
            <Text style={styles.btnSilText}>{t("ortak.sil")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {isEditingNotes ? (
        <View style={styles.notesContainer}>
          <TextInput
            style={styles.notesInput}
            value={notes}
            onChangeText={setNotes}
            multiline
            placeholder={t("seans.gecmis.notPlaceholder")}
            placeholderTextColor={colors.textMuted}
            testID={`gecmis-not-kutu-${session.id}`}
          />
          <View style={styles.notDugmeleri}>
            <TouchableOpacity style={[styles.btnOutline, styles.satirDugme]} onPress={handleSaveNotes} accessibilityRole="button">
              <Text style={[styles.btnOutlineText, { color: colors.success }]}>{t("ayarlar.kaydet")}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btnOutline, styles.satirDugme]}
              onPress={() => { setIsEditingNotes(false); setNotes(session.patient_notes || ""); }}
              accessibilityRole="button"
            >
              <Text style={[styles.btnOutlineText, { color: colors.danger }]}>{t("ayarlar.iptal")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: "row", backgroundColor: colors.bgAlt, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: rs(4), gap: rs(4), marginBottom: spacing.md },
  segmentBtn: { flex: 1, paddingVertical: spacing.sm, borderRadius: rs(6), alignItems: "center", justifyContent: "center", minHeight: touch.min },
  segmentBtnActive: { backgroundColor: colors.primaryStrong }, // UX-075: beyaz yazı 5,4 : 1 (primary zeminde 3,2 idi)
  segmentText: { color: colors.textMuted, fontSize: typography.caption, fontWeight: "700" },
  segmentTextActive: { color: colors.white },
  loadMoreBtn: {
    alignSelf: "center",
    marginTop: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xl,
    borderRadius: rs(10),
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: touch.min,
    justifyContent: "center",
    alignItems: "center",
  },
  loadMoreText: { color: colors.primary, fontWeight: "700", fontSize: typography.body },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.md,
    flexWrap: 'wrap',
    gap: spacing.sm
  },
  ustDugmeler: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  // SHP-10 KUSUR: "Seç" / "Excel/CSV İndir" yazısı düğmenin ÜSTÜNDEYDİ (`btnOutline`ta `justifyContent` yoktu) → dikey ortalı, ≥ 44 px.
  ustDugme: { minHeight: touch.min, justifyContent: "center", alignItems: "center" },
  menu: {
    alignSelf: "flex-end",
    minWidth: rs(240),
    maxWidth: "100%",
    marginBottom: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
    padding: spacing.xs,
    gap: spacing.xs,
  },
  menuSatiri: { minHeight: touch.min, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radius.sm },
  menuSatiriPasif: { opacity: 0.5 },
  menuYazi: { color: colors.text, fontSize: typography.body, fontWeight: "600" },
  kaydedildi: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.success,
  },
  // INC-A-79 (3): en az genişlik yoksa dar bantta 130 birime sıkışıp 3. satırı kesiliyordu (`numberOfLines={2}`); varken düğme alt satıra iner.
  kaydedildiYazi: { color: colors.text, fontSize: typography.small, flexShrink: 1, flexGrow: 1, flexBasis: rs(180), minWidth: rs(180) },
  suzgecCipi: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: touch.min,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  suzgecYazi: { color: colors.primary, fontSize: typography.small, fontWeight: "700", flexShrink: 1 },
  searchBox: {
    marginBottom: spacing.md,
    backgroundColor: colors.bgAlt,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  searchInput: {
    color: colors.text,
    fontSize: typography.body,
  },
  // SHP-10 KUSUR: "27 seans" listeye yapışıktı → alt boşluk.
  sayac: { color: colors.textMuted, fontSize: typography.small, fontWeight: "600", marginBottom: spacing.md },
  intro: {
    color: colors.textMuted,
    fontSize: typography.body,
    flex: 1,
    minWidth: rs(200)
  },
  liste: { gap: spacing.lg },
  gun: { gap: spacing.xs },
  gunBaslik: { color: colors.textMuted, fontSize: typography.small, fontWeight: "800" },
  gunKutu: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel, overflow: "hidden" },
  satir: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.xs },
  satirSecili: { backgroundColor: colors.bgAlt },
  // INC-D-29 (R243 E:G5-H): telefonda ACİL DURDUR'la biten seansın uzun durum etiketi ("Acil Durduruldu (bilgisayar uykuya geçti …)")
  // ad / saat sütununu ~0'a sıkıştırıyordu (`titleArea` flex: 1 = taban 0, sağ blok içerik genişliği). Satır SARAR: ad sütununun tabanı
  // `GECMIS_AD_TABANI` — sığmazsa süre / durum / PDF / ⋮ bloğu alt satıra (sağa yaslı, tam genişliğe dek) iner.
  row: {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: spacing.sm
  },
  titleArea: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: GECMIS_AD_TABANI,
    minWidth: GECMIS_AD_TABANI,
    minHeight: touch.min,
    justifyContent: "center",
    gap: rs(2),
  },
  baslikSatiri: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  saat: { color: colors.textMuted, fontSize: typography.body, fontWeight: "700" },
  sagBlok: { flexShrink: 1, maxWidth: "100%", marginLeft: "auto", flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: spacing.sm },
  sure: { color: colors.text, fontSize: typography.small, fontWeight: "700" },
  durum: { flexDirection: "row", alignItems: "center", gap: rs(6), borderWidth: 1, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: rs(3), flexShrink: 1 },
  durumNokta: { width: rs(8), height: rs(8), borderRadius: rs(4) },
  durumYazi: { fontSize: typography.small, fontWeight: "800", flexShrink: 1 },
  bosDurum: { alignItems: "center", gap: spacing.md },
  bosDugme: { minHeight: touch.min, justifyContent: "center" },
  sahip: { color: colors.textMuted, fontSize: typography.small, flexShrink: 1 },
  title: {
    color: colors.text,
    fontSize: typography.subtitle,
    fontWeight: "800",
    flexShrink: 1,
  },
  muted: {
    color: colors.textMuted,
    fontSize: typography.caption,
    marginTop: spacing.xs
  },
  baslatmaSatiri: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm
  },
  baslatmaRozeti: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: rs(2)
  },
  baslatmaRozetiMetni: {
    fontSize: typography.small,
    fontWeight: "800"
  },
  ozet: {
    color: colors.textMuted,
    fontSize: typography.small,
    flexShrink: 1
  },
  notesContainer: {
    paddingTop: spacing.xs,
    gap: spacing.xs,
  },
  notDugmeleri: { flexDirection: "row", gap: spacing.sm, justifyContent: "flex-end" },
  notesInput: {
    color: colors.text,
    fontSize: typography.small,
    backgroundColor: colors.bg,
    borderRadius: 4,
    padding: spacing.xs,
    minHeight: rs(60),
    textAlignVertical: 'top'
  },
  btnPrimary: {
    backgroundColor: colors.primaryStrong, // UX-075: beyaz yazı 5,4 : 1 (3,2 idi)
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center'
  },
  btnPrimaryText: {
    color: "#fff",
    fontWeight: "bold",
    fontSize: typography.small
  },
  btnOutline: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8
  },
  btnOutlineText: {
    color: colors.primary,
    fontWeight: "bold",
    fontSize: typography.small
  },
  satirDugme: { minHeight: touch.min, minWidth: touch.min, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: rs(6) },
  digerBtn: { minHeight: touch.min, minWidth: touch.min, alignItems: "center", justifyContent: "center" },
  digerMenu: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: spacing.sm },
  btnSil: { borderWidth: 1, borderColor: colors.danger, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 8 },
  btnSilText: { color: colors.danger, fontWeight: "bold", fontSize: typography.small },
  btnOutlineAktif: { backgroundColor: colors.bgAlt },
  // Seçim onay kutusu — dokunma hedefi `touch.min`den küçük OLAMAZ (kaza silmesi değil,
  // kaza SEÇİMİ riski; küçük hedef yanlış kaydı seçtirir).
  onayKutusu: {
    width: touch.min,
    height: touch.min,
    borderRadius: rs(6),
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  onayKutusuSecili: { backgroundColor: colors.primary, borderColor: colors.primary }
});
