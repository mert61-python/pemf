// Author: mertaygn, cglrgrkn
/**
 * LiveDataContext — uygulama genelinde canlı MQTT verisi.
 *
 * WebSocket üzerinden Python bridge'e bağlanır.
 * Bağlantı kesilirse HTTP snapshot ile yedek polling yapar.
 * Tüm ekranlar bu context'ten veri okur — polling kodu kaldırılabilir.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Platform } from "react-native";
import { serviceConfig, loadStoredApiToken } from "@/services/config";
import { apiGet, apiPost } from "@/services/apiClient";
import { connectPemfWebSocket, WsMessage, type WsKontrol } from "@/services/wsClient";
import type { AlanHaritasiVerisi } from "@/services/fieldMap";
import type { CihazBildirimi } from "@/services/deviceNotice";
import { discoverBackend } from "@/services/discovery";
import { setLiveStateReader } from "@/services/liveState";
import { eslesmeDinle, eslesmeGerekliMi, eslesmeTamam } from "@/services/pairingState";
import { mockSnapshot } from "@/services/mockData";
import { gelisDamgala } from "@/services/twinBridge";
import { DeviceNoticeSource } from "@/components/notice/DeviceNoticeSource";
import { useNetworkReachability } from "@/hooks/useNetworkReachability";
import { useForegroundReconnect } from "@/hooks/useForegroundReconnect";
import { useStmUnknown } from "@/hooks/useStmUnknown";
import { unreadGroups } from "@/utils/notificationGroups";
import { tanitimDeposu, useTanitimDurumu, useTanitimEngeli } from "@/tutorial/tourCard";
import { stmBobiniMi } from "@/services/coilVisibility";
import type {
  ActiveTreatment,
  AppNotification,
  CoilDeviceAck,
  CoilSensorHistory,
  CoilStatus,
  ConnectionState,
  DashboardSnapshot,
  EstopMandali,
  EstopTeyit,
  KartGuncelleme,
  StmUyum,
} from "@/types/domain";

// ─── History max length ────────────────────────────────────────────────────
const MAX_HISTORY = 2000;

// BE 1 · Y229: telefon (yerel) yeniden bağlanması. YALNIZ yerel yol — web'in bağlantı davranışı DEĞİŞMEZ (makale B2 web'den
// ölçer; kapı `LiveDataContext.BE1.web.test.tsx`).
const yerelMi = () => Platform.OS !== "web";
/** Bağlantı yokken hafif yoklama aralığı (kayıtlı adres + kısa mDNS). Ağır basamaklar (uzak + /24) bundan bağımsız, seyrek. */
const HAFIF_YOKLAMA_MS = 5000;
/** Aynı adreste yoklamanın soketi yeniden kurdurma sıklığı tavanı — sağlık geçip soket reddedilirse (ör. 1008) sıcak döngü olmasın. */
const YOKLAMA_YENIDEN_KURMA_ARALIGI_MS = 15000;
/** TE-14 (i) (tezgâh 15-12): cihaz BULUNDU ama bu telefonu eşleşmemiş diye reddediyor → sorun keşif değil. Yoklama seyrekleşir (eskiden 5 sn'de
 *  bir keşif + 15 sn'de bir yeni soket, hepsi ret). Ağ dönüşü / ön plan / elle yeniden bağlan / eşleşme BEKLEMEZ. */
export const ESLESMEMIS_YOKLAMA_MS = 30000;

// AI Pro kapalı-döngü canlı telemetrisi (backend ai_router._ai_pro_loop yayını).
export interface AiVisionData {
  imageBase64?: string;
  /** [S7 adım 4] Kodlanan karenin gerçek boyutu — istemci kutu oranını buradan kilitler.
   *  ⚠️ Opsiyonel: eski backend göndermez → cihaz yönü varsayılanına düşülür. */
  imageW?: number;
  imageH?: number;
  /** Organ lokalize edildi mi — AI Pro cat_organ pipeline'ı (el-takibi söküldü). */
  detected?: boolean;
  /** Organ lokalizasyon güveni [0,1]. */
  reliability?: number;
  /** Karede hayvan var mı (organdan AYRI) — hazırlık yönlendirmesi. */
  catDetected?: boolean;
  /** B3: sunucu HAZIRLIK önizlemesi karesi (bobin sürülmüyor, seans yok). Seans karelerinde yok/false. */
  preview?: boolean;
  /** Eski FGS alanları (artık AI Pro yayını göndermiyor; geriye uyumluluk için opsiyonel). */
  fgs_total?: number | null;
  fgs_raw?: unknown;  // eski/legacy alan — artık gönderilmiyor, hiçbir yerde okunmuyor
  target?: { x: number; y: number; z: number };
  eField?: number;
  organId?: number;
  organName?: string;
  perCoil?: { id: number; freq: number; duty: number; phase: number; suruldu?: boolean }[]; // D1.84: telde sürüldü mü
  remainingSec?: number;
  durationMin?: number;
  // ── Araştırma hattı (Faz 2/3) YALNIZ-EK alanları: fantom/petri hedefi kare ÜSTÜNDEN seçilir.
  //    Kedi yayınında boş/yok → eski istemci ve eski backend davranışı DEĞİŞMEZ.
  /** Aktif hedef modeli ("kedi" | "fantom" | "petri"). */
  model?: string;
  modelName?: string;
  /** Kadrajda aranan özne ("hayvan" | "fantom" | "petri plakası"). */
  subjectLabel?: string;
  /** Seçili hedefin adı ("Tümör 1", "Kuyu 3 · Kanserli"). */
  targetName?: string;
  targetLabel?: string;
  /** 3B konum yöntemi — "aruco_pnp" = kabin işaretiyle ölçüldü. */
  method?: string;
  /** KD-3a (yalnız-ek): kapı FİZİKSEL nedenle kestiyse sunucunun eylem metni (kesmediyse ""). */
  kapiEylem?: string;
  /** Y300 (ODD B-1, yalnız-ek · sabit numune): ölçüm doğrulanamadı, son onaylı plan sürüyor — pencerede kalan sn (yoksa null). */
  dogrulamaKalanSn?: number | null;
  /** Y300 (ODD B-1, yalnız-ek): pencere doldu, bobinler durduruldu — sunucunun NEDEN metni (cihaz dili; yoksa ""). */
  surusDurduNeden?: string;
  /** Kare üstünde seçilebilir hedef adayları. `pxn` = kare oranına göre merkez (0..1). */
  targets?: {
    id?: number;
    label?: string;
    pxn?: number[];
    x?: number;
    y?: number;
    z?: number;
    organ_id?: number;
    reliability?: number;
    secili?: boolean;
  }[];
}

// D5.42 · İG-6.66: STM bobin aralığı TEK KAYNAKTAN (1..7). Eskiden yerel `STM_COIL_MAX_ID = 5` bobin 6-7'yi ESP sayıyordu:
// STM koptuğunda 6-7 eski `running`/`connected` değeriyle kalıyordu (yanlış "bağlı"). Kopuşta durdurma görünürlüğü `useStmUnknown`'de.
function isStmCoil(coilId: number): boolean {
  return stmBobiniMi(coilId);
}

// #73: WS'ten gelen `any` sayısal alanlar string/undefined/NaN olabilir → .toFixed() RUNTIME CRASH
// (CoilTable/CoilParameterPanel/KPI-tablosu). Tek-noktada Number'a zorla → downstream formatlar
// crash-proof. Geçersiz → 0.
const _num = (v: unknown, d = 0): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : d;
};

// Y69: ETKİN duty'de "kart bildirmedi" (null) ile 0 ("sürülmüyor") AYRI kalır — `_num` gibi 0'a ZORLANMAZ.
const _numVeyaYok = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

function normalizeStmCoils(snapshot: DashboardSnapshot): DashboardSnapshot {
  const stmOnline = snapshot.stm === "online";
  const coils = (snapshot.coils ?? []).map((coil) => {
    // Sayısal alanları TÜM coil'ler için (ESP dahil) güvene al.
    const base = {
      ...coil,
      frequencyHz: _num(coil.frequencyHz),
      dutyCycle: _num(coil.dutyCycle),
      magneticMt: _num(coil.magneticMt),
      objectTemp: _num(coil.objectTemp),
      ambientTemp: _num(coil.ambientTemp),
      currentA: _num(coil.currentA),
      dutyEtkin: _numVeyaYok(coil.dutyEtkin),
    };
    if (!isStmCoil(coil.id)) return base;
    return {
      ...base,
      stm32Driven: true,
      connected: stmOnline,
      running: stmOnline ? coil.running : false,
    };
  });
  return { ...snapshot, coils };
}

function mergeCoilIntoSnapshot(
  snapshot: DashboardSnapshot,
  coilId: number,
  data: Partial<CoilStatus>,
  nextRoot: Partial<DashboardSnapshot> = {}
): DashboardSnapshot {
  const coils = snapshot.coils.map((coil) =>
    coil.id === coilId ? { ...coil, ...data } : coil
  );
  return normalizeStmCoils({ ...snapshot, ...nextRoot, coils });
}

// ─── Context shape ─────────────────────────────────────────────────────────
export interface LiveDataContextValue {
  /** Full snapshot (for backward compat with existing screens) */
  snapshot: DashboardSnapshot;
  /** Per-coil time-series sensor history for charts */
  sensorHistory: CoilSensorHistory;
  /** Is the WebSocket connected? */
  wsConnected: boolean;
  /** Unread notification count */
  unreadCount: number;
  /** Mark all notifications as read */
  markAllRead: () => void;
  /** Clear all notifications */
  clearNotifications: () => void;
  /** Manually refresh snapshot (HTTP fallback) */
  refresh: () => Promise<void>;
  /** Bağlantı DURUMU (salt backend bağlantısı): live=çevrimiçi (WS bağlı), offline=çevrimdışı.
   *  Kullanıcı-mantığı: backend'e bağlı olduğu sürece çevrimiçi. "Veri gecikmeli" GLOBAL durum olarak
   *  KALDIRILDI (boşta/AI'da yanlış-alarmdı); telemetri-tazeliği artık ayrı `telemetryStale`'de. */
  connectionQuality: "live" | "offline";
  /** TIBBİ GÜVENLİK: yalnız AKTİF TEDAVİ/bobin çalışırken beklenen canlı telemetri donduysa (WS kopuk
   *  VEYA veri ≥20sn eski) true → tedavi kartı (SessionProgressCard) "VERİ DOĞRULANMADI" uyarısı verir.
   *  Global bağlantı durumunu KİRLETMEZ (uyarı yalnız tedaviyle ilgili yerde görünür). */
  telemetryStale: boolean;
  /** En az bir kez GERÇEK veri alındı mı (false iken ekrandaki değerler mock/örnek). */
  haveRealData: boolean;
  /** UX-101: son GERÇEK verinin zamanı (ms; hiç yoksa null) — bağlantı kopunca "son bilinen HH:MM" için; kopunca değer KALIR. */
  sonVeriZamani: number | null;
  /** Elle yeniden bağlan: WS'i yeniden kur + keşif merdivenini çalıştır. */
  reconnect: () => void;
  /** Live AI Vision data for Closed-Loop mode */
  aiVisionData?: AiVisionData;
  /** AI Pro kare yayını GERÇEKTEN akıyor mu (son kare <6sn). aiVisionData tek başına yeterli DEĞİL:
   *  son kare kalıcıdır → yayın dursa bile "canlı" görünürdü. Yalnız otonom panelde kullanılır. */
  aiVisionFresh: boolean;
  /** D1.E03 · A-59: bobin durumu BİLİNMİYOR (bir kez çalıştı, STM şimdi çevrimdışı) — "çalışıyor" sayılır.
   *  Kural `useStmUnknown`'de; kilit sağlayıcıda (uygulama boyu). Kabuk söküm kapısı bunu okur. */
  donanimBelirsiz?: boolean;
  /** GA (istem 53): son canlı alan haritası (yalnız en az bir abone varken; abonelik bitince null). Kanca: `useFieldMap`. */
  alanHaritasi?: AlanHaritasiVerisi | null;
  /** GA: alan haritası aboneliği — SAYAÇLI (Kontrol kartı + Simülasyon köprüsü birlikte); 0 → 1 sunucuya abone, 1 → 0 çık. */
  alanAbone?: (acik: boolean) => void;
  /** DI2 (istem 98): dijital ikiz v2 yayını aboneliği (`ikiz_abone`) — SAYAÇLI, yeniden bağlanınca yenilenir. */
  ikizAbone?: (acik: boolean) => void;
  /** DI2: `ikiz_geometri` / `ikiz_sensor` / `ikiz_hedef` dinleyicisi — React durumuna YAZILMAZ (≤ 10 Hz uygulamayı yeniden çizmesin);
   *  dönen işlev dinleyiciyi bırakır. */
  ikizDinle?: (dinleyici: IkizDinleyici) => () => void;
  /** SHP-22 (D:G6a): WS `cihaz_bildirimi` dinleyicisi (zilin sunucuda SEÇİLMİŞ alt kümesi) — React durumuna YAZILMAZ, zile dokunmaz;
   *  tüketici `useDeviceNotice`. Dönen işlev dinleyiciyi bırakır. */
  cihazBildirimiDinle?: (dinleyici: CihazBildirimiDinleyici) => () => void;
  /** SHP-6: bu telefon cihazla eşleştirilmemiş (ya da eşleşmesi kaldırıldı) — `eslesmeDurumu` sinyali. Göstergeler "canlı" demez. */
  eslesmemis?: boolean;
  /** SHP-23 (1) (A:G8.1): tanıtım (öğretici) kipi ETKİN — `snapshot` sahte kart + örnek veridir. Gerçek kart sürerken / mandal kuruluyken
   *  ASLA true değildir (aynı çizimde kapanır). */
  tanitimAcik?: boolean;
  /** SHP-23 (1): GERÇEK kartın anlık görüntüsü (tanıtım açıkken de) — öğreticinin "gerçek kart sürüyor mu" kararı buradan. */
  gercekSnapshot?: DashboardSnapshot;
  /** DA-37: GERÇEK bağlantı (tanıtımda `wsConnected` örnek kart için hep doğrudur) — bağlantıyı SÖYLEYEN yerler bunu okur. */
  gercekWsConnected?: boolean;
}

export type IkizDinleyici = (tur: string, veri: unknown) => void;
export type CihazBildirimiDinleyici = (bildirim: CihazBildirimi) => void;
const IKIZ_WS_TURLERI = new Set(["ikiz_geometri", "ikiz_sensor", "ikiz_hedef"]);

const NO_PROVIDER: LiveDataContextValue = {
  snapshot: normalizeStmCoils(mockSnapshot as DashboardSnapshot),
  sensorHistory: {},
  wsConnected: false,
  unreadCount: 0,
  markAllRead: () => {},
  clearNotifications: () => {},
  refresh: async () => {},
  connectionQuality: "offline",
  telemetryStale: false,
  haveRealData: false,
  sonVeriZamani: null,
  reconnect: () => {},
  aiVisionFresh: false,
  donanimBelirsiz: false,
};
const LiveDataContext = createContext<LiveDataContextValue>(NO_PROVIDER);

const READ_KEY = "@pemf_read_notifications";
/** Sekme deposu yalnız tarayıcıda: telefonda okundu bilgisi uygulama açık kaldıkça durur. */
const tabStore = (): Storage | undefined => (Platform.OS === "web" ? globalThis.sessionStorage : undefined);
function storedReadIds(): Set<string> {
  try {
    return new Set<string>(JSON.parse(tabStore()?.getItem(READ_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
}
function storeReadIds(ids: Set<string>): void {
  try {
    tabStore()?.setItem(READ_KEY, JSON.stringify([...ids].slice(-200)));
  } catch { /* depo kapalı ya da dolu: bilgi yalnız bu sayfada durur */ }
}

/**
 * Sağlayıcının DIŞINDA çizilen tüketici (uygulama kökündeki onay penceresi ve içindeki ACİL DURDUR) takılı sağlayıcının değerini okur; yoksa
 * bobinler sürülürken "hiçbir şey çalışmıyor" sanılır, çubuk çizilmezdi (GK6 YENİ-A10). İçerideki tüketici bağlamdan okur.
 * SON takılan sağlayıcı geçerlidir: Android ekranı yeniden kurunca eski kök, yenisi takıldıktan sonra da bir süre yaşar; onun verisi ve
 * sökülmesi yeninin kaydına dokunmaz (2.4.5).
 */
let mounted: { value: LiveDataContextValue } | null = null;
const outsiders = new Set<() => void>();
const tellOutsiders = () => outsiders.forEach((listener) => listener());
const listenOutside = (listener: () => void) => {
  outsiders.add(listener);
  return () => void outsiders.delete(listener);
};

// ─── Provider ─────────────────────────────────────────────────────────────
export function LiveDataProvider({ children }: { children: React.ReactNode }) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>(
    normalizeStmCoils(mockSnapshot as DashboardSnapshot)
  );
  const [sensorHistory, setSensorHistory] = useState<CoilSensorHistory>({});
  const [wsConnected, setWsConnected] = useState(false);
  const [aiVisionData, setAiVisionData] = useState<AiVisionData>();
  // GA (istem 53): son canlı alan haritası + abone sayacı (`alanAbone`).
  const [alanHaritasi, setAlanHaritasi] = useState<AlanHaritasiVerisi | null>(null);
  const alanAboneSayisiRef = useRef(0);
  // DI2 (istem 98): dijital ikiz v2 — abone sayacı + dinleyiciler (durumsuz).
  const ikizAboneSayisiRef = useRef(0);
  const ikizDinleyicileriRef = useRef(new Set<IkizDinleyici>());
  // SHP-22 (D:G6a): cihaz bildirimi dinleyicileri (durumsuz).
  const cihazBildirimiDinleyicileriRef = useRef(new Set<CihazBildirimiDinleyici>());
  // Faz3 medikal-güvenlik: GERÇEK veri geldi mi + son veri zamanı → donmuş/örnek veriyi 'canlı' gösterme.
  const [haveRealData, setHaveRealData] = useState(false);
  const lastDataTsRef = useRef(0);
  const lastNoReplyRef = useRef(0); // son yanıtsız HTTP yoklamasının zamanı (`services/liveState.ts`)
  // ORTA fix (E-stop sticky): acil-durdurma sonrası kısa pencere — soket-tamponundaki GEÇ gelen tick/coil-update
  // acil-durdurmayı görsel GERİ ALMASIN (donanım durmuşken UI "tedavi sürüyor/bobin çalışıyor" göstermesin).
  const emergencyStopTsRef = useRef(0);
  // AI Pro kare yayınının SON geliş zamanı — aiVisionData kalıcı olduğundan tazelik ayrı izlenir.
  const aiVisionTsRef = useRef(0);
  const [, setTick] = useState(0); // WS düşükken connectionQuality'yi zamanla tazelemek için hafif re-render
  // Backend'de "okundu" ucu YOK (yalnız /notifications/clear var) → okundu işareti İSTEMCİ-YEREL.
  // Bu yüzden yeniden bağlanmada gelen snapshot okunmamış rozetini geri diriltiyordu. Yerel olarak
  // okunmuş id'leri hatırla ve her snapshot'ta yeniden uygula. Sayfa yenilenince de kalır (sekmenin deposu, sekme kapanınca gider): kimlikler
  // sunucunun saatinden başlar, yeni bildirim eskisinin kimliğini almaz.
  const readIdsRef = useRef<Set<string>>(null as unknown as Set<string>);
  readIdsRef.current ??= storedReadIds();
  const applyLocalReads = useCallback((list: AppNotification[] | undefined): AppNotification[] => {
    const arr = list ?? [];
    if (readIdsRef.current.size === 0) return arr;
    return arr.map((n) => (readIdsRef.current.has(String((n as any)?.id)) ? { ...n, read: true } : n));
  }, []);

  const markRealData = useCallback(() => {
    lastDataTsRef.current = Date.now();
    setHaveRealData(true); // React aynı değerde bail eder → ilk seferden sonra ekstra render yok
  }, []);

  // Keep a mutable ref of snapshot so WS handlers can read/mutate it without stale closures
  const snapshotRef = useRef<DashboardSnapshot>(
    normalizeStmCoils(mockSnapshot as DashboardSnapshot)
  );

  const updateSnapshot = useCallback((next: Partial<DashboardSnapshot>) => {
    setSnapshot((prev) => {
      const updated = normalizeStmCoils({ ...prev, ...next });
      snapshotRef.current = updated;
      return updated;
    });
  }, []);

  // ── HTTP snapshot fallback ─────────────────────────────────────────────
  const refresh = useCallback(async () => {
    // apiGet üzerinden: X-API-Key (uzaktan auth) + zaman aşımı + 401'de token temizleme.
    // (Audit: ham fetch tokensiz/timeout'suzdu → tünelde her 5sn 401, fallback hiç çalışmıyordu.)
    // SHP-23 (1): `gercek` — tanıtım açıkken de GERÇEK kartın durumu okunur (gerçek kart sürerse tanıtım kapanır).
    const { apiBaseUrl, apiToken } = serviceConfig;
    const data = await apiGet<DashboardSnapshot | null>("/dashboard-snapshot", null, { silent: true, gercek: true });
    if (serviceConfig.apiBaseUrl !== apiBaseUrl) return; // bu arada başka cihaza geçildi: geç gelen görüntü ÖNCEKİ cihazın (DA-45)
    if (!data) {
      lastNoReplyRef.current = Date.now();
      return;
    }
    const normalized = normalizeStmCoils(data);
    gelisDamgala(normalized.activeTreatment); // R4-A.3: ikiz geçen süresi sunucu elapsedSec + gelişten bu yana
    snapshotRef.current = normalized;
    setSnapshot(normalized);
    markRealData(); // HTTP fallback başarılı → gerçek veri var
    // TE-14 (i): korumalı uç yanıt verdi → bu cihazla eşleşik (ör. halkadaki anahtarla öteki cihaza dönüş); şerit kalkar. Kabul, isteğin GİTTİĞİ
    // anahtara aittir (DA-45 · TD-G86-2): eski anahtarın geç yanıtı yeni anahtarın reddini silmez.
    if (serviceConfig.apiToken === apiToken) eslesmeTamam();
  }, [markRealData]);

  // ── WebSocket message handler ──────────────────────────────────────────
  const handleWsMessage = useCallback((msg: WsMessage) => {
    // GÜVENLİK (#53): ping/pong KONTROL mesajları GERÇEK TELEMETRİ SAYILMAZ. Aksi halde backend'in
    // telemetri yayıncısı (MQTT köprüsü/session-tick) ölse bile yalnız pong dönerken lastDataTsRef
    // taze kalır → connectionQuality yanlışça 'live' der ve donmuş sıcaklık/bobin canlı gösterilir.
    // GÜVENLİK (#12): "taze veri" sayılacak mesajlar SENSÖR/BOBİN telemetrisiyle SINIRLI. Eskiden
    // ping/pong dışındaki HER mesaj tazelik damgası atıyordu; oysa `notification`, `gateway_status`,
    // `ai_vision` ve `session_tick` telemetri yayıncısından BAĞIMSIZ üretilir. MQTT köprüsü/sensör
    // akışı ölse bile bunlar akmaya devam ettiğinden lastDataTs taze kalıyor → aktif tedavide DONMUŞ
    // sıcaklık/akım değerleri `telemetryStale` ile YAKALANAMIYOR, SessionProgressCard "VERİ
    // DOĞRULANMADI" uyarısını hiç göstermiyordu. Artık yalnız gerçek telemetri sayılır.
    const TELEMETRY_TYPES = ["snapshot", "sensor_data", "coil_status", "stm_coil_update", "stm_status"];
    if (TELEMETRY_TYPES.includes(msg.type as string)) {
      markRealData(); // GERÇEK telemetri akıyor → 'canlı' say (mock/donmuş veri ayrımı için)
    }
    // DI2 (istem 98): dijital ikiz v2 iletileri yalnız dinleyicilere (abonelik bittiyse geç gelen yok sayılır); telemetri SAYILMAZ.
    if (IKIZ_WS_TURLERI.has(msg.type as string)) {
      if (ikizAboneSayisiRef.current > 0) {
        for (const d of [...ikizDinleyicileriRef.current]) {
          try {
            d(msg.type as string, msg.data);
          } catch {
            /* bir dinleyicinin hatası diğerlerini ve canlı akışı bozmaz */
          }
        }
      }
      return;
    }
    // SHP-22 (D:G6a): cihaz bildirimi yalnız dinleyicilere (zil `notification` iletisiyle AYRICA gelir); telemetri SAYILMAZ.
    if ((msg.type as string) === "cihaz_bildirimi") {
      for (const d of [...cihazBildirimiDinleyicileriRef.current]) {
        try {
          d(msg.data as CihazBildirimi);
        } catch {
          /* bir dinleyicinin hatası diğerlerini ve canlı akışı bozmaz */
        }
      }
      return;
    }
    switch (msg.type) {
      // Full snapshot on connect
      case "snapshot": {
        const raw = normalizeStmCoils(msg.data as DashboardSnapshot);
        // Yerel "okundu" işaretlerini koru → yeniden bağlanmada rozet geri dirilmesin.
        const data = { ...raw, notifications: applyLocalReads(raw.notifications) };
        gelisDamgala(data.activeTreatment); // R4-A.3
        snapshotRef.current = data;
        setSnapshot(data);
        break;
      }

      // Per-coil live sensor values
      case "sensor_data": {
        if (!msg.coilId || !msg.data) break;
        const coilId = msg.coilId;
        const d = msg.data as CoilStatus;

        // Update coil in snapshot
        setSnapshot((prev) => {
          const updated = mergeCoilIntoSnapshot(prev, coilId, d);
          snapshotRef.current = updated;
          return updated;
        });

        // Append to history (sliding window)
        setSensorHistory((prev) => {
          const arr = prev[coilId] ?? [];
          // #73 (D1): WS `any` alanları string/NaN olabilir → _num ile Number'a zorla (nullish `?? 0`
          // yetmez: "44.5" string kalır ve KPI tablosunda .toFixed() CRASH eder).
          const point = {
            magneticMt: _num(d.magneticMt),
            objectTemp: _num(d.objectTemp),
            ambientTemp: _num(d.ambientTemp),
            currentA: _num(d.currentA),
            timestamp: _num(msg.timestamp, Date.now() / 1000),
            // D1.90 · İG-6.90: ölçülmeyen alan 0.0 gelir — hangi alanın ölçüldüğü noktayla BİRLİKTE saklanır.
            olculen: Array.isArray(d.measuredFields) ? [...d.measuredFields] : undefined,
          };
          const next = arr.length >= MAX_HISTORY ? [...arr.slice(1), point] : [...arr, point];
          return { ...prev, [coilId]: next };
        });
        break;
      }

      // Coil connection / running state change
      case "coil_status": {
        if (!msg.coilId || !msg.data) break;
        const coilId = msg.coilId;
        let d = msg.data as CoilStatus;
        if ((d as any)?.running && Date.now() - emergencyStopTsRef.current < 3000) d = { ...d, running: false };
        setSnapshot((prev) => {
          const updated = mergeCoilIntoSnapshot(prev, coilId, d);
          snapshotRef.current = updated;
          return updated;
        });
        break;
      }

      // ESP start ONAYI (saha 2026-09-08): backend ack/NACK/zaman-aşımını ms içinde `coil_ack` ile
      // yayınlar → panel "cihaz onayladı" diyebilsin ('Aktif' rozeti 3 sn'lik status'tan gelir).
      // Sonraki coil_status (deviceAck alanı taşımaz) bu alanı SİLMEZ (mergeCoilIntoSnapshot birleştirir).
      case "coil_ack": {
        if (!msg.coilId || !msg.data) break;
        const ack = msg.data as CoilDeviceAck;
        const ackCoilId = msg.coilId;
        setSnapshot((prev) => {
          const updated = mergeCoilIntoSnapshot(prev, ackCoilId, {
            deviceAck: { ...ack, ts: typeof ack.ts === "number" ? ack.ts : Date.now() },
          });
          snapshotRef.current = updated;
          return updated;
        });
        break;
      }

      // Gateway / MQTT connection state
      case "gateway_status": {
        const d = msg.data as { gateway?: ConnectionState; mqtt?: ConnectionState; internet?: ConnectionState };
        const next: Partial<DashboardSnapshot> = {};
        if (d.gateway) next.gateway = d.gateway;
        if (d.mqtt) next.mqtt = d.mqtt;
        // ⚠️ `internet` OKUNMUYORDU (sahip bildirimi 2026-09-12): değer yalnız ilk snapshot'tan
        // geliyordu ve bir daha ASLA güncellenmiyordu → backend "online" derken ekranda kalıcı
        // "İnternet yok — uzaktan erişim kapalı" rozeti. Fallback poll de WS ayaktayken koşmadığı
        // için kendiliğinden düzelmiyordu.
        if (d.internet) next.internet = d.internet;
        if (Object.keys(next).length) updateSnapshot(next);
        break;
      }

      // STM32 driver
      case "stm_status": {
        const d = msg.data as { stm?: ConnectionState };
        if (d.stm) updateSnapshot({ stm: d.stm });
        break;
      }

      // -- Control Session --
      case "session_control": {
        const data = msg.data as ActiveTreatment;
        gelisDamgala(data); // R4-A.3
        updateSnapshot({ activeTreatment: data });
        break;
      }

      // Y212 · S-D67.13: canlı E-alanı (2 Hz, yalnız seans + analiz bağlamı varken; hesap bitince null → bar gizlenir). WS
      // ayaktayken HTTP yoklaması koşmadığı için değer eskiden yalnız ilk tam snapshot'la geliyor, bar 5 sn sonra "duraklandı"
      // diyordu. Telemetri SAYILMAZ (türetilmiş değer — sensör akışı ölünce tazelik damgası atmamalı).
      case "efield_update": {
        updateSnapshot({ eField: (msg.data ?? null) as DashboardSnapshot["eField"] });
        break;
      }

      // GA (istem 53): canlı 3B alan haritası — telemetri SAYILMAZ (türetilmiş, model tahmini); abonelik bittiyse geç gelen yok sayılır.
      case "alan_haritasi": {
        if (alanAboneSayisiRef.current > 0) setAlanHaritasi((msg.data ?? null) as AlanHaritasiVerisi | null);
        break;
      }

      // -- AI Vision Data --
      case "ai_vision": {
        aiVisionTsRef.current = Date.now();
        setAiVisionData(msg.data);
        break;
      }

      // Active treatment update
      case "session_update":
      // Session timer tick (elapsed/remaining güncelleme)
      case "session_tick": {
        let d = msg.data as ActiveTreatment;
        // E-stop sticky: acil-durdurmadan hemen sonra gelen geç tick, isActive'i yeniden true yapmasın.
        if (d?.isActive && Date.now() - emergencyStopTsRef.current < 3000) d = { ...d, isActive: false };
        gelisDamgala(d); // R4-A.3
        updateSnapshot({ activeTreatment: d });
        break;
      }

      // STM32 USB CDC'den gelen gerçek zamanlı coil verisi
      case "stm_coil_update": {
        if (!msg.coilId || !msg.data) break;
        const coilId = msg.coilId;
        let d = msg.data as CoilStatus;
        // E-stop sticky: geç coil-update bobini yeniden running:true göstermesin (donanım durmuş).
        if ((d as any)?.running && Date.now() - emergencyStopTsRef.current < 3000) d = { ...d, running: false };
        // ⚠️ D1.74 (İG-6.1): `snapshot.stm` BURADA YAZILMAZ — yalnız `stm_status`/`snapshot`tan gelir. Eskiden bobin
        // güncellemesi STM'i "online" yapıyordu: kopuşta backend ÖNCE `stm_status{warning}`, SONRA her STM bobini için
        // `stm_coil_update{connected:false}` yayınlar → son yazan "online" olunca kayan ACİL DURDUR'un "(bağlantı yok)"
        // dalı ölüyor, düğme seanssız manuel sürüşte kayboluyor ve Donanım "çevrimiçi" görünüyordu (ölçüldü).
        setSnapshot((prev) => {
          const updated = mergeCoilIntoSnapshot(prev, coilId, { ...d, stm32Driven: true });
          snapshotRef.current = updated;
          return updated;
        });
        break;
      }

      // Acil durdurma sinyali
      case "emergency_stop": {
        emergencyStopTsRef.current = Date.now();
        // AI Pro kapalı-döngüsü de durdu → son kareyi ve tazelik damgasını TEMİZLE. Aksi halde
        // AI Hub'daki "OTONOM BİOFEEDBACK AKTİF" rozeti donmuş kareyle açık kalıyordu.
        aiVisionTsRef.current = 0;
        setAiVisionData(undefined);
        setSnapshot((prev) => {
          const coils = prev.coils.map((c) => ({ ...c, running: false }));
          const activeTreatment = {
            ...prev.activeTreatment,
            isActive: false,
            mode: "Acil Durduruldu",
          };
          const updated = normalizeStmCoils({ ...prev, coils, activeTreatment });
          snapshotRef.current = updated;
          return updated;
        });
        break;
      }

      // D1.81 · Y4: acil durdurma MANDALI kuruldu / sıfırlandı → bant ("Sıfırla") bundan çizilir.
      case "estop_mandali": {
        updateSnapshot({ estopMandali: msg.data as EstopMandali });
        break;
      }

      // D1.E04 · İG-6.7: acil durdurmanın TEYİT durumu — `running:false` "durdu" kanıtı DEĞİL; kayan ACİL DURDUR teyitsizken
      // ekranda kalır (kartın tüm-sıfır ACK'i ya da teyitli bir E-stop gelene dek).
      case "estop_teyit": {
        updateSnapshot({ estopTeyit: msg.data as EstopTeyit });
        break;
      }

      // TD1: kart ↔ uygulama paket uyumu kararı değişti → kalıcı bant (StmCompatBand) ve "Donanım" rozeti buradan.
      case "stm_uyum": {
        updateSnapshot({ stmUyum: msg.data as StmUyum });
        break;
      }

      // OF1 e(i): otomatik kart güncellemesi gerekli ama yapılamıyor (yakıcı / ST-Link yok) → kart bandı eylemi söyler.
      case "kart_guncelleme": {
        updateSnapshot({ kartGuncelleme: msg.data as KartGuncelleme });
        break;
      }

      // New notification from bridge
      case "notification": {
        const n = msg.data as AppNotification;
        // Sunucu önce listeye yazar, sonra yayınlar: arada gelen anlık görüntü bunu taşıdıysa ikinci satır açılmaz, sayılmaz (2.4.5 #27).
        // Numara sunucu yeniden başlayınca baştan sayar → zamanla birlikte bakılır.
        if (snapshotRef.current.notifications?.some((x) => x.id === n.id && x.timestamp === n.timestamp)) break;
        setSnapshot((prev) => {
          const notifications = [n, ...(prev.notifications ?? [])].slice(0, 50);
          const updated = { ...prev, notifications };
          snapshotRef.current = updated;
          return updated;
        });
        break;
      }

      default:
        break;
    }
  }, [updateSnapshot, markRealData]);

  // ── Bağlantı orkestrasyonu: keşif + WebSocket + güçlü yeniden-bağlanma ──
  const wsConnectedRef = useRef(wsConnected);
  useEffect(() => {
    wsConnectedRef.current = wsConnected;
  }, [wsConnected]);
  // Yoklama en geç ~22 sn'de bir sonuçlanır (5 sn ara + 2 × 8 sn); ondan eski "yanıt yok" artık bir şey söylemez (ör. telefon uykudaydı).
  useEffect(() => setLiveStateReader(() => ({
    connected: wsConnectedRef.current,
    unreachable: !wsConnectedRef.current && lastNoReplyRef.current > lastDataTsRef.current && Date.now() - lastNoReplyRef.current < 25_000,
    snapshot: snapshotRef.current,
  })), []);

  // connectionEpoch artınca WS, güncel serviceConfig.websocketUrl ile yeniden kurulur.
  const [connectionEpoch, setConnectionEpoch] = useState(0);
  const discoveringRef = useRef(false);
  const pendingDiscoverRef = useRef(false);

  // Bir keşif turu BAŞARISIZ bittiğinde bir sonrakine kadar beklenecek en kısa süre.
  // NEDEN: `pendingDiscoverRef` döngüsü + WS'in her 4 başarısız denemede `onNeedRediscovery`
  // çağırması birleşince, cihaz erişilemezken uygulama kesintisiz tam /24 subnet taraması
  // döngüsüne giriyordu (her tur ~35sn, sub-ağ başına 40 eşzamanlı fetch). Klinikte gün boyu
  // açık kalan tablette bu, pil ve CPU'yu boşuna tüketiyordu. Başarılı turdan sonra bekleme YOK.
  const DISCOVERY_COOLDOWN_MS = 20000;
  const lastFailedDiscoveryRef = useRef(0);
  // BE 1(c) · Y229: kullanıcının ya da ortamın AÇIK tetiği (elle "yeniden bağlan", ön plana dönüş, ağ dönüşü) soğumaya TAKILMAZ —
  // eskiden soğuma bunları yutuyordu (31.10 ölçüldü). Keşif sürerken gelen zorlu tetik de tur bitince soğumasız koşar.
  const pendingZorlaRef = useRef(false);

  const runDiscovery = useCallback(async (forceReconnect: boolean, zorla = false) => {
    // Keşif sürüyorsa AT-MA, BEKLET → mevcut bitince bir kez daha çalışır. (Audit P1: WiFi↔mobil-veri
    // geçişinde, devam eden uzun keşif yüzünden NetInfo tetiği düşüp uzun süre kopuk kalıyordu.)
    if (discoveringRef.current) {
      pendingDiscoverRef.current = true;
      if (zorla) pendingZorlaRef.current = true;
      return;
    }
    discoveringRef.current = true;
    let buTurZorla = zorla;
    try {
      do {
        pendingDiscoverRef.current = false;
        const sinceFail = Date.now() - lastFailedDiscoveryRef.current;
        if (!buTurZorla && sinceFail < DISCOVERY_COOLDOWN_MS) break; // soğuma: art arda tam tarama yapma (zorlu tetik hariç)
        const prevWs = serviceConfig.websocketUrl; // adres GERÇEKTEN değişti mi?
        try {
          const res = await discoverBackend();
          if (res) {
            lastFailedDiscoveryRef.current = 0; // bulundu → soğutmayı sıfırla
            // SADECE adres değişince WS'i yeniden kur (sağlıklı WS'i boşuna yıkıp telemetri boşluğu yaratma).
            if (forceReconnect && serviceConfig.websocketUrl !== prevWs) {
              setConnectionEpoch((e) => e + 1);
            }
          } else {
            lastFailedDiscoveryRef.current = Date.now();
          }
        } catch {
          lastFailedDiscoveryRef.current = Date.now();
          /* keşif hatası — mevcut bağlantıyla devam */
        }
        buTurZorla = pendingZorlaRef.current;
        pendingZorlaRef.current = false;
      } while (pendingDiscoverRef.current); // keşif sırasında yeni istek geldiyse (ağ değişti) tekrarla
    } finally {
      discoveringRef.current = false;
    }
  }, []);

  // 1) Açılışta: ÖNCE saklı api_token'ı serviceConfig'e yükle (uzaktan auth için ZORUNLU —
  //    yoksa cold-start'ta WS/REST 401), SONRA keşif. Keşif yeni adresi uygulayıp connectionEpoch'u
  //    bump'layınca WS token'la (yeniden) açılır. (Audit P0: loadStoredApiToken yalnız Ayarlar'da idi.)
  // WS efekti bu bayrak true olmadan soket AÇMAZ (aşağıdaki nedene bak).
  const [tokenLoaded, setTokenLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadStoredApiToken();
      // BE 1(a): kayıtlı ÖZEL ağ adresi sağlık denetimi BEKLENMEDEN uygulanır → ilk soket PC'yi arar (PC kapalıyken açılan
      // telefon eskiden 70 sn kendi 127.0.0.1'ini arıyordu). Tünel adresinde device_id şartı aynen (merdivende).
      if (yerelMi()) await Promise.resolve(discoverBackend("kayitliHemen")).catch(/* istanbul ignore next -- SAVUNMA: kayitliHemen reddetmez (iç try / catch null döner) */ () => null);
      if (cancelled) return;
      setTokenLoaded(true);
      runDiscovery(true);
    })();
    return () => { cancelled = true; };
  }, [runDiscovery]);

  // 2) WebSocket — connectionEpoch değişince güncel URL ile yeniden bağlanır.
  //    YARIŞ: bu efekt mount'ta ÇALIŞIYOR, `loadStoredApiToken()` ise henüz çözülmemiş oluyordu →
  //    ilk soket TOKENSİZ açılıyordu. Uzaktan (tünel) soğuk açılışta backend 1008 (policy violation)
  //    ile kapatıyor, wsClient bunu görüp backoff'u 30 saniyeye çıkarıyordu; saklı adres değişmediği
  //    için keşif de epoch bump'lamıyordu → uygulama açılışta ~30sn boyunca canlı telemetrisiz
  //    kalıyordu. Artık token belleğe alınmadan soket açılmaz.
  // BE 1(d): soket denetimi (arka plandan dönüşte doğrulama) — wsClient kurulurken doldurur.
  const wsKontrolRef = useRef<WsKontrol>({});
  // GA (istem 53): canlı alan haritası aboneliği SAYAÇLI; sunucudaki abonelik soket başına → her (yeniden) açılışta yenilenir.
  const alanAbone = useCallback((acik: boolean) => {
    const once = alanAboneSayisiRef.current;
    const sonra = Math.max(0, once + (acik ? 1 : -1));
    alanAboneSayisiRef.current = sonra;
    if (once === 0 && sonra > 0) wsKontrolRef.current.gonder?.({ type: "alan_abone", acik: true });
    if (once > 0 && sonra === 0) {
      wsKontrolRef.current.gonder?.({ type: "alan_abone", acik: false });
      setAlanHaritasi(null);
    }
  }, []);
  // DI2 (istem 98): dijital ikiz v2 aboneliği — alan aboneliğiyle AYNI sayaç deseni (sunucu abone olunca geometri + hedefi yeniden yollar).
  const ikizAbone = useCallback((acik: boolean) => {
    const once = ikizAboneSayisiRef.current;
    const sonra = Math.max(0, once + (acik ? 1 : -1));
    ikizAboneSayisiRef.current = sonra;
    if (once === 0 && sonra > 0) wsKontrolRef.current.gonder?.({ type: "ikiz_abone", acik: true });
    if (once > 0 && sonra === 0) wsKontrolRef.current.gonder?.({ type: "ikiz_abone", acik: false });
  }, []);
  const ikizDinle = useCallback((dinleyici: IkizDinleyici) => {
    ikizDinleyicileriRef.current.add(dinleyici);
    return () => {
      ikizDinleyicileriRef.current.delete(dinleyici);
    };
  }, []);
  const cihazBildirimiDinle = useCallback((dinleyici: CihazBildirimiDinleyici) => {
    cihazBildirimiDinleyicileriRef.current.add(dinleyici);
    return () => {
      cihazBildirimiDinleyicileriRef.current.delete(dinleyici);
    };
  }, []);
  useEffect(() => {
    if (!tokenLoaded) return;
    const kontrol: WsKontrol = {
      acilinca: () => {
        if (alanAboneSayisiRef.current > 0) kontrol.gonder?.({ type: "alan_abone", acik: true });
        if (ikizAboneSayisiRef.current > 0) kontrol.gonder?.({ type: "ikiz_abone", acik: true });
      },
    };
    wsKontrolRef.current = kontrol;
    const disconnect = connectPemfWebSocket(
      handleWsMessage,
      (connected) => setWsConnected(connected),
      () => runDiscovery(true), // tekrarlayan kopmada adres değişmiş olabilir → yeniden keşif
      kontrol
    );

    refresh();

    // Yedek HTTP poll'ü. apiGet 8sn timeout'lu, poll aralığı 5sn → çevrimdışıyken (her istek
    // timeout'a kadar asılı kalır) istekler ÜST ÜSTE biniyordu; her yeni tur bir öncekiler
    // bitmeden ekleniyor, mobilde soket havuzu ve pil boşuna tükeniyordu. Uçuşta istek varken atla.
    let pollInFlight = false;
    const pollId = setInterval(() => {
      if (wsConnectedRef.current || pollInFlight) return;
      pollInFlight = true;
      refresh().finally(() => { pollInFlight = false; });
    }, 5000);

    return () => {
      disconnect();
      clearInterval(pollId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionEpoch, tokenLoaded]);

  // BE 1(b) · Y229: bağlantı YOKKEN zamana bağlı hafif yoklama (kayıtlı adres + kısa mDNS, ~5 sn). Eskiden yeniden keşif yalnız her
  // 4. soket hatasında + 20 sn soğumayla koşuyordu → PC'den önce açılan telefon ~96 sn yeşile dönmedi (31.10). Yoklama backend'i
  // bulunca soket HEMEN yeniden kurulur (geri çekilme / asılı bağlantı beklenmez). Ağır basamaklar (uzak + /24) tam merdivende kalır.
  const sonYoklamaKurulumuRef = useRef(0);
  const [eslesmemis, setEslesmemis] = useState(eslesmeGerekliMi()); // TE-14 (i): sinyal sonradan gelir → yoklama aralığı yeniden kurulur
  useEffect(() => {
    setEslesmemis(eslesmeGerekliMi());
    return eslesmeDinle(setEslesmemis);
  }, []);
  // SHP-6 (istem 136 G1): eşleşmesi kaldırılan / eşleştirilmemiş telefon cihazın ESKİ canlı durumunu göstermez (hasta adı, bobinler,
  // seans, "Cihaz Ağı" yeşil). Yalnız canlı soket de KAPALIYKEN (kaldırılan eşleşmenin soketini backend 1008 ile kapatır) — başka bir
  // cihazın 401'i (keşif) açık ve geçerli bir bağlantının verisini silmesin. Sinyal ve soket kapanışı İKİ SIRADA da gelebilir (geç
  // gelen veri): koşul ikisinin her değişiminde yeniden değerlendirilir. ACİL DURDUR görünürlüğü `useStmUnknown` kilidiyle KALIR.
  useEffect(() => {
    if (!eslesmemis || wsConnected) return;
    // INC-G1-12: ACİL DURDUR teyidi + mandal cihazın ESKİ canlı verisi DEĞİL, güvenlik durumudur → korunur (teyitsiz durdurmadan sonra kayan
    // düğmeyi yalnız `estopTeyit` tutuyordu; silinince eşleşme düşen telefonda düğme kayboluyordu).
    const { estopTeyit, estopMandali } = snapshotRef.current;
    const bos = normalizeStmCoils({ ...(mockSnapshot as DashboardSnapshot), estopTeyit, estopMandali });
    snapshotRef.current = bos;
    setSnapshot(bos);
    setSensorHistory({});
    aiVisionTsRef.current = 0;
    setAiVisionData(undefined);
    lastDataTsRef.current = 0;
    setHaveRealData(false);
  }, [eslesmemis, wsConnected]);
  const hafifYoklamaSonucu = useCallback((r: { address: string } | null, oncekiWs: string) => {
    if (!r || wsConnectedRef.current) return;
    lastFailedDiscoveryRef.current = 0;
    const adresDegisti = serviceConfig.websocketUrl !== oncekiWs;
    if (!adresDegisti && Date.now() - sonYoklamaKurulumuRef.current < YOKLAMA_YENIDEN_KURMA_ARALIGI_MS) return;
    sonYoklamaKurulumuRef.current = Date.now();
    setConnectionEpoch((e) => e + 1);
  }, []);
  const hafifYokla = useCallback((yalnizAdresDegisirse: boolean) => {
    const oncekiWs = serviceConfig.websocketUrl;
    Promise.resolve(discoverBackend("hafif"))
      .then((r) => {
        if (yalnizAdresDegisirse && serviceConfig.websocketUrl === oncekiWs) return;
        hafifYoklamaSonucu(r, oncekiWs);
      })
      .catch(/* istanbul ignore next -- SAVUNMA: hafif yoklama reddetmez (iç try / catch; sağlık / uygulama fırlatmaz) */ () => {});
  }, [hafifYoklamaSonucu]);
  useEffect(() => {
    if (!yerelMi() || !tokenLoaded || wsConnected) return;
    const id = setInterval(() => hafifYokla(false), eslesmemis ? ESLESMEMIS_YOKLAMA_MS : HAFIF_YOKLAMA_MS);
    return () => clearInterval(id);
  }, [tokenLoaded, wsConnected, hafifYokla, eslesmemis]);

  // 3+4) Ağ değişimi (WiFi geçişi) + ön-plana dönüş → keşfi/yeniden-bağlanmayı tetikle.
  //      (audit B-2.4: NetInfo + AppState mantığı tiplenmiş, test-edilebilir hook'lara çıkarıldı →
  //      god-context küçüldü; `any`'ler giderildi. Public API/davranış AYNI.)
  // BE 1(c): yerel yolda bu tetikler soğumaya TAKILMAZ (zorla); web'de eski davranış.
  const triggerReconnect = useCallback(() => runDiscovery(true, yerelMi()), [runDiscovery]);
  useNetworkReachability(triggerReconnect);
  // BE 1(d): arka plandan dönüşte soket doğrulanana (pong / yeni `onopen`) dek "bağlı" DEĞİL — eskiden ~2 sn yanlış yeşil.
  const arkaPlandanDonus = useCallback(() => {
    if (yerelMi()) wsKontrolRef.current.dogrula?.();
  }, []);
  useForegroundReconnect(triggerReconnect, arkaPlandanDonus);

  // Faz3: elle yeniden bağlan (gösterge/banner'a dokununca) — WS yeniden kur + keşif merdiveni.
  const reconnect = useCallback(() => {
    setConnectionEpoch((e) => e + 1);
    runDiscovery(true, yerelMi());
    // BE 1(c): süren uzun bir tam tur dokunuşu bekletmesin — hafif yoklama hemen (adres değişirse soket yeniden kurulur).
    if (yerelMi()) hafifYokla(true);
  }, [runDiscovery, hafifYokla]);

  // telemetryStale veri-YAŞINA bağlı (tedavi sırasında WS canlı olsa bile donmuş telemetriyi yakalar),
  // bu yüzden ticker çalışır: data-frozen-but-socket-alive geçişini re-render'la tetikler. (Boştayken
  // telemetryStale daima false → memo bail eder, tüketiciler render OLMAZ; yalnız hafif provider tick'i.)
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 4000);
    return () => clearInterval(id);
  }, []);

  // (Bağlantı durumu + telemetri-tazeliği ayrımı hemen aşağıda; connectionQuality=salt-bağlantı,
  //  telemetryStale=aktif-tedavide-donmuş-veri. Detay: pemf-connection-status-2state.)
  const _dataAge = Date.now() - lastDataTsRef.current;
  // Beklenen canlı-telemetri var mı: yalnız AKTİF TEDAVİ ya da bir bobin çalışırken izlenecek
  // değişen değer (sıcaklık/akım/alan) VARDIR; boştayken (seans yok) yoktur.
  const _expectLiveTelemetry =
    (snapshot as any)?.activeTreatment?.isActive === true ||
    (snapshot?.coils ?? []).some((c) => (c as any)?.running === true);
  // GLOBAL bağlantı DURUMU = SALT backend bağlantısı: bağlıysa çevrimiçi, değilse çevrimdışı.
  // (Eski 3-durumlu 'veri gecikmeli' KALDIRILDI — boşta/AI'da yanlış-alarm + sinir bozucuydu;
  // kullanıcı-mantığı: backend'e bağlı olduğu sürece çevrimiçi.)
  const connectionQuality: "live" | "offline" = wsConnected ? "live" : "offline";
  // TIBBİ GÜVENLİK: yalnız beklenen-canlı-telemetri varken (tedavi/bobin) donmuş/kayıp veriyi işaretle
  // → tedavi kartı "VERİ DOĞRULANMADI" der. WS kopuk VEYA telemetri ≥20sn eskiyse stale. Boştayken
  // (izlenecek canlı değer yok) DAİMA false → global durum temiz kalır.
  const telemetryStale =
    _expectLiveTelemetry && (!wsConnected || !haveRealData || _dataAge >= 20000);
  // AI Pro kare yayını canlı mı (yayın ~1 Hz → 6sn cömert bir eşik). Yalnız AI Hub otonom panelinde
  // kullanılır; GLOBAL bağlantı durumunu KİRLETMEZ (kaldırılan 3-durumlu gösterge geri gelmez).
  // Üstteki 4sn'lik ticker bu değerin zamanla tazelenmesini sağlar.
  const aiVisionFresh = !!aiVisionData && wsConnected && Date.now() - aiVisionTsRef.current < 6000;

  // Zildeki sayı listeden hesaplanır (2.4.5 #6): liste nereden değişirse değişsin (açılış verisi, tek ileti, okundu, temizle) sayı onunla döner.
  const unreadCount = useMemo(() => unreadGroups(snapshot.notifications), [snapshot.notifications]);

  const markAllRead = useCallback(() => {
    setSnapshot((prev) => {
      // Okunan id'leri hatırla → sonraki snapshot bunları "okunmamış"a geri döndürmesin.
      for (const n of prev.notifications ?? []) readIdsRef.current.add(String((n as any)?.id));
      storeReadIds(readIdsRef.current);
      const notifications = (prev.notifications ?? []).map((n) => ({ ...n, read: true }));
      const updated = { ...prev, notifications };
      snapshotRef.current = updated;
      return updated;
    });
  }, []);

  const clearNotifications = useCallback(async () => {
    setSnapshot((prev) => ({ ...prev, notifications: [] }));
    // apiPost: uzaktan auth header'ı + zaman aşımı (ham fetch tokensiz tünelde 401'liyordu).
    await apiPost("/notifications/clear", {}, null, { silent: true });
  }, []);

  // value'yu memoize et → sağlayıcı parent nedeniyle (state değişmeden) yeniden render
  // olduğunda tüketiciler gereksiz render OLMASIN. (Not: snapshot/sensorHistory yüksek
  // frekansta değiştiğinden telemetri sırasındaki render'ları tam elemek için ileride
  // context'i canlı-veri / durağan-API olarak İKİYE bölmek gerekir — bu ayrı bir refactor.)
  // D1.E03 · A-59: STM belirsizliği uygulama boyu kilitli (kabuk söküm kapısı ekran değişse de görür).
  const donanimBelirsiz = useStmUnknown(snapshot);
  // SHP-23 (1) (A:G8.1) TANITIM KİPİ: açıkken ekranlar sahte kart + örnek veriyi görür. GÜVENLİK: kayan ACİL DURDUR'u gerektiren HER
  // neden (gerçek kart / modül sürüyor · belirsiz A-59 · durdurma teyitsiz — INC-A-61 (2)) ya da ACİL DURDUR mandalı → tanıtım GÖRÜNMEZ (aynı çizimde gerçek görüntü) ve kapanır — gerçek durum bir an bile gizlenmez (şart 2).
  // `donanimBelirsiz` GERÇEK görüntüden (kabuk söküm kapısı + ACİL DURDUR görünürlüğü gerçeği okur).
  const tanitim = useTanitimDurumu();
  const tanitimEngel = useTanitimEngeli(snapshot, donanimBelirsiz === true);
  const tanitimEtkin = tanitim.acik && tanitimEngel === null;
  useEffect(() => {
    if (tanitim.acik && tanitimEngel) tanitimDeposu.kapat(tanitimEngel === "gercekSuruyor" ? "gercekKart" : "acilDurdur");
  }, [tanitim.acik, tanitimEngel]);
  // Tanıtım seansı sürerken geçen / kalan süre saniyede bir (sahte kartın "telemetrisi").
  const [tanitimTik, setTanitimTik] = useState(0);
  useEffect(() => {
    if (!tanitimEtkin || !tanitim.seans) return undefined;
    const id = setInterval(() => setTanitimTik((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [tanitimEtkin, tanitim.seans]);
  const gorunenSnapshot = useMemo(
    () => (tanitimEtkin ? tanitimDeposu.anlikGoruntu(snapshot) : snapshot),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tanitim` (depo durumu) + saniye tıkı yeniden hesaplatır
    [tanitimEtkin, snapshot, tanitim, tanitimTik],
  );
  // UX-101: son gerçek verinin zamanı dışarı verilir (ref → çizim anındaki değer; bağlantı değişince değer yeniden okunur).
  const sonVeriZamani = haveRealData ? lastDataTsRef.current : null;

  const value = useMemo(
    () => ({
      snapshot: gorunenSnapshot,
      gercekSnapshot: snapshot,
      tanitimAcik: tanitimEtkin,
      sensorHistory,
      // Y707: tanıtımda ekranlar ÖRNEK karta bağlı sayılır (yoksa bağlı değilken Başlat pasif kalır, tanıtım yürümez). Yalnız BU bayrak: başlıktaki
      // bağlantı rozeti (`connectionQuality`), `donanimBelirsiz`, teyit / mandal ve ACİL DURDUR gerçek veriden. `telemetryStale` zaten yalnız gerçek
      // seans / bobin sürerken doğrudur — o durumda tanıtım kapanır.
      wsConnected: tanitimEtkin || wsConnected,
      gercekWsConnected: wsConnected,
      // INC-A-71 (5): tanıtımda bildirim listesi örnektir (boş) → rozet 0; "okundu" görülmemiş gerçek uyarılara dokunmaz.
      unreadCount: tanitimEtkin ? 0 : unreadCount,
      markAllRead: tanitimEtkin ? () => undefined : markAllRead,
      clearNotifications,
      refresh,
      connectionQuality,
      telemetryStale,
      haveRealData,
      sonVeriZamani,
      reconnect,
      aiVisionData,
      aiVisionFresh,
      donanimBelirsiz,
      alanHaritasi,
      alanAbone,
      ikizAbone,
      ikizDinle,
      cihazBildirimiDinle,
      eslesmemis,
    }),
    [gorunenSnapshot, snapshot, tanitimEtkin, sensorHistory, wsConnected, unreadCount, markAllRead,
     clearNotifications, refresh, connectionQuality, telemetryStale, haveRealData, sonVeriZamani, reconnect,
     aiVisionData, aiVisionFresh, donanimBelirsiz, alanHaritasi, alanAbone, ikizAbone, ikizDinle, cihazBildirimiDinle, eslesmemis]
  );

  const published = useRef({ value }).current;
  useEffect(() => {
    mounted = published;
    return () => {
      if (mounted === published) mounted = null;
      tellOutsiders();
    };
  }, [published]);
  useEffect(() => {
    published.value = value;
    tellOutsiders();
  }, [published, value]);

  return (
    <LiveDataContext.Provider value={value}>
      {/* INC-D-76 (1): telefon bildirimi yalnız Android uygulamasında (tarayıcı ve masaüstü pencere zili kullanır). */}
      {Platform.OS === "android" ? <DeviceNoticeSource canli={value} /> : null}
      {children}
    </LiveDataContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────────────────
export function useLiveData(): LiveDataContextValue {
  const inside = useContext(LiveDataContext);
  const read = () => (inside === NO_PROVIDER ? mounted?.value ?? NO_PROVIDER : inside);
  return useSyncExternalStore(listenOutside, read, read);
}
