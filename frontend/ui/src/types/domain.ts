// Author: mertaygn, cglrgrkn
// ─── Route ───────────────────────────────────────────────────────────────────
// B4 Geçmiş KABUĞU (istem 136 G5b-1a): seans geçmişi + yapay zekâ geçmişi TEK rota `gecmis` (eski `history` + `ai_history`); içindeki
// sekmeler `config/access` `gecmisSekmeleri` ile (ev sahibine seans SIZMAZ).
export type RouteKey =
  | "dashboard"
  | "control"
  | "sensors"
  | "gecmis"
  | "patients"
  | "kpi"
  | "simulator"
  | "ai"
  | "settings";

// ─── Connection ──────────────────────────────────────────────────────────────
/**
 * Bağlantı/alt sistem durumu.
 *
 * ⚠️ `devre_disi` (2026-09-11): alt sistem KURULU DEĞİL — arıza DEĞİLDİR. ESP kartları
 * sistemden söküldüğünde MQTT bu duruma düşer. Eskiden "warning" kalıyordu ve kurulu
 * olmayan bir şey için kalıcı sarı rozet üretiyordu (sahip: "kırmızı dolu bir ekran var").
 * Uyarı körlüğüne karşı: renk YALNIZ gerçekten bozuk olan için ayrılır.
 */
export type ConnectionState = "online" | "warning" | "offline" | "error" | "devre_disi";

// ─── Coil ────────────────────────────────────────────────────────────────────
/** ESP bobininin START komutuna verdiği cihaz-onayı (backend `coil_ack` WS olayı, saha 2026-09-08).
 *  ok=true → PWM gerçekten uygulandı (firmware `isActive()`), false → cihaz REDDETTİ (termal kilit /
 *  doğrulama), null → 2 sn içinde onay GELMEDİ. Broker PUBACK'i DEĞİL, cihazın kendi sözüdür. */
export interface CoilDeviceAck {
  ok: boolean | null;
  reason: "ack" | "nack" | "timeout";
  commandId?: string;
  latencyMs?: number;
  ts: number;
}

export interface CoilStatus {
  id: number;
  connected: boolean;
  running: boolean;
  frequencyHz: number;
  dutyCycle: number;
  magneticMt: number;
  objectTemp: number;
  ambientTemp: number;
  currentA: number;
  stm32Driven?: boolean;
  phase?: number;
  durationMin?: number;
  /** Son START komutunun cihaz onayı (yalnız ESP 6-8; status telemetrisiyle SİLİNMEZ). */
  deviceAck?: CoilDeviceAck;
  /**
   * GERÇEKTEN ölçülmüş alan adları (`"currentA"`, `"objectTemp"`, `"ambientTemp"`,
   * `"magneticMt"`). Backend bunu gelen telemetriden TÜRETİR.
   *
   * ⚠️ NEDEN VAR: `0.0` ile "ölçülmedi" ayırt edilemiyordu. Bobin 1-5'te yalnız ACS712
   * (akım), bobin 6-7'de yalnız MLX (sıcaklık/alan) var; ölçülmeyen alan `_live_state`te
   * `0.0` olarak DURUR (aşağı akış `null` değil `0.0` bekliyor). Arayüz bu listeye bakıp
   * ölçülmeyeni **kısa çizgi (—)** gösterir; `0.00 mT` yazmak ölçüm gibi okunur.
   *
   * Boş/tanımsız → hiçbir alan ölçülmemiş (henüz telemetri gelmedi ya da sensör yok).
   */
  measuredFields?: string[];
  /** TD2: alan sensörünün kazanç ayarı doğrulanamadı — ölçülen mT GÖSTERİLMEZ (backend yazmaz). */
  alanDogrulanamadi?: boolean;
  /** TD5: akım ölçümü güvenilmez (ADC tavanı / aralık dışı) — `currentA` GÖSTERİLMEZ (backend yazmaz). */
  akimGuvenilmez?: boolean;
  /** Y285 · ODD B-6: MLX alan sensörü bu kanalda DÜŞTÜ (bekçi `B=` göremedi) — seans / sürüş varken bant görünür. */
  alanKayip?: boolean;
  /**
   * Kartın ETKİN olarak uyguladığı sürüş kipi (ACK `K=` alanı). `true` = unipolar.
   *
   * ⚠️ `undefined`/`null` = FIRMWARE BİLDİRMEDİ (eski sürüm ya da hiç sürüş olmadı).
   * `false` varsaymak "bipolar doğrulandı" yalanıdır — arayüz bu durumda kısa çizgi
   * gösterir. İSTEK değil ETKİN kiptir: bobin 6-7 sürücüsü tek yönlü olduğundan
   * onlara bipolar istense de `true` döner.
   */
  unipolar?: boolean | null;
  /**
   * T-c (Tezgâh-2 #6): backend'in KAYITLI sürüş kipi isteği (yetenekle OR'lanmış — bir sonraki sürüşte karta GİDEN kip).
   * Sürüş Kipi kutuları bundan başlar; yoksa kartın bildirdiği `unipolar`dan. `null`/yok = bu backend sürecinde istek yapılmadı.
   */
  unipolarIstek?: boolean | null;
  /** Bu bobin bipolar sürülebilir mi (donanım yeteneği). Yoksa düğme KİLİTLİ çizilir. */
  bipolarYetenek?: boolean;
  /**
   * Y69 (sahip, S-G4): kartın GERÇEKTEN uyguladığı duty (%, ACK `E=`). `dutyCycle` İSTENENDİR (ACK `D=`); yüksek
   * frekansta ölü-zaman tavanı ve tick nicelemesi uygulananı düşürür (1 kHz bipolar %50 → %46; 10 kHz %10 → 0).
   *
   * ⚠️ `undefined`/`null` = kart BİLDİRMEDİ (eski firmware / ESP bobini / kopuk) → arayüz kısa çizgi; `0` = SÜRÜLMÜYOR.
   * İkisini 0'a eşitlemek "sürülmüyor" yalanıdır.
   */
  dutyEtkin?: number | null;
  /** Çalışan bobinin kendi süresinin bitmesine kalan sn (sunucu yayın anında hesaplar); süresiz / bilinmiyor → null, eski sunucu → yok. */
  remainingSec?: number | null;
}

// ─── Patient ─────────────────────────────────────────────────────────────────
export interface PatientSummary {
  name: string;
  species: string;
  breed: string;
  owner: string;
}

export interface Patient extends PatientSummary {
  id?: string;
  age?: string;
  weight?: string;
  vet_contact?: string;
  owner_email?: string;  // hasta sahibi e-postası (rapor gönderimi) — backend PatientInput ile aynı
  operator_email?: string;  // kaydı oluşturan hekim e-postası (klinik-içi "Benim Hastalarım" filtresi)
}

// ─── Session / Treatment ──────────────────────────────────────────────────────
export interface ActiveTreatment {
  mode: string;
  frequencyHz: number;
  /** REÇETE yoğunluğu: operatörün yazdığı sayı. Cihaza GÖNDERİLMEZ, yalnız kayda girer. */
  intensityMt: number;
  /**
   * ÖLÇÜLEN yoğunluk: STM'e bağlı MLX90393'ün SEANS BOYUNCA gördüğü TEPE |B| (mT).
   *
   * ⚠️ `null`/`undefined` = HİÇ ÖLÇÜM YOK (sensör bağlı değil ya da seans yok) — 0 DEĞİL.
   * Bu ayrım şart: 0 göstermek "ölçtük, alan yok" demektir; ölçüm yokken kart reçete
   * değerine düşer ve ETİKETİ de "(kayıt)" olur ki operatör hangisini gördüğünü bilsin.
   */
  measuredIntensityMt?: number | null;
  /** Ölçümün geldiği bobin (tek manyetik sensör bobin 6'ya eşlenik). */
  measuredIntensityCoil?: number | null;
  /**
   * SEANS BOYU en büyük ölçülen |B| (mT). `measuredIntensityMt` ANLIK (son saniyenin
   * tepesi); bu asla düşmez ve kayda giren sayıdır.
   * ⚠️ null = hiç ölçüm gelmedi (0.0 DEĞİL).
   */
  measuredPeakMt?: number | null;
  /**
   * D1.89 (İNCELEME-2 §10 #5): duty GÜDÜMLÜ seansın (AI Pro) TEMSİL duty'si (%, bobin 1 plan duty'si). mT DEĞİLDİR —
   * eskiden `intensityMt`e yazılıp "37 mT" görünüyordu. null/yok = elle seans (reçete `intensityMt`).
   */
  dutyTemsilYuzde?: number | null;
  /** ODD K-11 (yalnız-ek): AI Pro ODAK seansında seçilen doz (mT, mühür) + planın sürdüğü bobin sayısı. */
  odakDozMt?: number | null;
  odakBobinSayisi?: number | null;
  remainingMin: number;
  elapsedSec: number;
  /** S-DI.13 (yalnız-ek): aktif seansın sunucu duvar saatiyle başlangıcı (epoch sn) — ikiz köprüsü geçen süreyi bundan hesaplar; aktif değilken null. */
  baslangicEpoch?: number | null;
  /** BG60 · Y776 (yalnız-ek): seansın süresi şu an işliyor mu. AI Pro duraklayınca false → istemci de saymaz; alan yoksa süre işler. */
  sureIsliyor?: boolean | null;
  durationSec: number;
  isActive: boolean;
  /** KT1b (istem 89 · Y402): Kontrol'ün hangi Başlat'ıyla başladı — "toplu" (üst satır) · "bobin" (bobin kartları). Yoksa
   *  (Otomatik / AI Pro / eski sunucu) seans kartı satırı çizmez; "Parametreleri Uygula" bobin kartlarını uygular. */
  baslatmaTuru?: BaslatmaTuru | null;
  /** 2.4.5 #16 (yalnız-ek): seansın hastası / örneği, seansla AYNI iletide. Yok / null = hasta seçilmedi ya da eski sunucu → `snapshot.patient`. */
  hastaAdi?: string | null;
  /** BG20: seansın hedefi (Hazır ayar "Doku İyileşmesi" …; VERİ — gösterim `hedefEtiketi`). Elle / AI Pro seansında yok (AI Pro'nun hedefi mod adında). */
  hedef?: string | null;
}

/** KT1b (Y402): Kontrol sekmesinin iki Başlat düğmesi — sunucu `baslatma_turu` değerleri. */
export type BaslatmaTuru = "toplu" | "bobin";

/** KT1b: sunucu / WS değerini doğrula — tanınmayan değer null (eski sunucu, bozuk veri). */
export function baslatmaTuruOku(v: unknown): BaslatmaTuru | null {
  return v === "toplu" || v === "bobin" ? v : null;
}

/** KT1c (Y411): geçmiş LİSTESİ rozeti — sunucu `/history/` `baslatma_turu` (iki Başlat + mod adından Otomatik / AI Pro). */
export type GecmisBaslatmaTuru = BaslatmaTuru | "otomatik" | "ai_pro";

/** KT1c: tanınmayan / eski kayıt (alan yok, null) → null: rozet çizilmez. */
export function gecmisBaslatmaTuruOku(v: unknown): GecmisBaslatmaTuru | null {
  return baslatmaTuruOku(v) ?? (v === "otomatik" || v === "ai_pro" ? v : null);
}

export interface TreatmentSession {
  id: string;
  date: string;
  patientName: string;
  mode: string;
  target: string;
  durationMin: number;
  status: "completed" | "running" | "stopped";
}

// ─── Notifications ────────────────────────────────────────────────────────────
export type NotificationLevel = "success" | "warning" | "error" | "info";

export interface AppNotification {
  id: number;
  /** Türkçe metin — HER ZAMAN dolu (eski sunucu / günlük / denetim). Arayüz yalnız `mesajlar` yoksa bunu gösterir. */
  message: string;
  /** I18N-P1 · sunucu `_bildir`: iki dilli metin. Arayüz KENDİ dilindekini gösterir; sunucu metnine göre dallanılmaz (KURALLAR §4.9). */
  mesajlar?: { tr?: string; en?: string };
  level: NotificationLevel;
  timestamp: string;
  read?: boolean;
  /** Uyarının nedeni ortadan kalktı (2.4.5 #58): uyarı sayılmaz, geçmişte «Çözüldü» diye durur. Yoksa çözülmedi ya da eski sunucu. */
  cozuldu?: boolean;
  /** İletiyi doğuran tek olay ("stm_disconnected"): aynı olayın iletileri zilde tek satırdır (`groupNotifications`). Yoksa ileti kendi başınadır. */
  olay?: string;
}

// ─── System ──────────────────────────────────────────────────────────────────
export interface SystemInfo {
  softwareVersion: string;
  hardwareVersion: string;
  deviceId: string;
  startTime: string;
  uptime: string;
  totalSessions: number;
}

/** CANLI E-ALANI (2026-08-06) — tedavi sürerken ODAK planının CST elektrik alanı (Y369: eski vekil model yolu silindi).
 *  `null` = ODAK değeri yok ya da seans pasif → UI bar'ı HİÇ göstermez (uydurma değer yok). */
export interface EFieldLive {
  /** Sağlıklı dokuda öngörülen alan. `null` = HESAPLANMADI (aşağıdaki neden alanları) → UI '—' (Y6). */
  healthy: number | null;
  /** Tümör/hedef dokuda öngörülen alan (`null` → '—') */
  cancer: number | null;
  /** Ortalama (`null` → '—') */
  avg: number | null;
  /** Hesaba giren ÇALIŞAN bobin sayısı (0 → bobinler durdu, değerler sıfır) */
  activeCoils: number;
  /** Canlı telemetri — şeffaflık/teşhis için. B yalnız alanı ÖLÇÜLEN bobinlerden; `null` = ölçülmüyor. */
  achievedB_T: number | null;
  dutySum: number;
  /** ODK6: "cst" = ODAK seansında sürülen planın CST E'si (tepe |E|, V/m; hesaplanan, E ölçülmedi). Y369: TEK kaynak (eski vekil
   *  model yolu silindi — backend kaynaksız değer göndermez). */
  kaynak?: "cst";
  /** ODK10: `kaynak: "cst"` iken E'nin hesaplandığı ortam — "kuyu" = petri kuyusu SIVISI içinde (CST petri benzetimiyle doğrulandı),
   *  "hava" / yok = havada (ortamsız; doku içinde çok daha düşük). */
  ortam?: "kuyu" | "hava" | null;
  /** Y306 (tezgâh 4c): ODAK kipi (`TUM_PETRI` → hedef satırı tüm kuyuların ortalaması, "Hedef kuyu" değil; `KUYUCUK` → seçili kuyu ·
   *  Y764: `KEDI_TV` → tüm vücut, çevresi yok; `KEDI_ORGAN` → hedef organ / vücudun kalanı). */
  kip?: string | null;
  /** Hesap zamanı (epoch sn) — tazelik denetimi için */
  ts: number;
}

// ─── Dashboard Snapshot ──────────────────────────────────────────────────────
export interface DashboardSnapshot {
  gateway: ConnectionState;
  mqtt: ConnectionState;
  /** Y230 (BE 3): ESP alt sistemi açık mı (backend `esp_etkin()`); yoksa (eski backend) KAPALI — `espEtkinMi`. */
  espEtkin?: boolean;
  /**
   * İNTERNET — CİHAZ AĞINDAN AYRI. Bu ürün internetsiz ÇALIŞIR; internet yalnız uzaktan
   * erişim içindir. ⚠️ Arayüz bunu NÖTR bilgi olarak gösterir, arıza rengiyle DEĞİL.
   * Eski davranış: internet yokluğu `gateway`i offline yapıp "Bağlantı" rozetini
   * kırmızıya çeviriyordu — hotspot açık ve tüm donanım çalışırken bile.
   */
  internet?: ConnectionState;
  stm: ConnectionState;
  patient: PatientSummary;
  activeTreatment: ActiveTreatment;
  coils: CoilStatus[];
  sessions: TreatmentSession[];
  notifications: AppNotification[];
  system: SystemInfo;
  /** Canlı E-alanı (yoksa null — bkz. EFieldLive) */
  eField?: EFieldLive | null;
  /** D1.81 · Y4: acil durdurma MANDALI (yoksa eski backend → bant çizilmez). */
  estopMandali?: EstopMandali | null;
  /** D1.E04 · İG-6.7: son ACİL DURDUR'un teyit durumu (backend `estop_teyit`). null = bu süreçte E-stop yok. */
  estopTeyit?: EstopTeyit | null;
  /** TD1: kart ↔ uygulama paket uyumu (backend `hardware.stm.uyum` → WS `stm_uyum`). Yoksa eski backend → bant çizilmez. */
  stmUyum?: StmUyum | null;
  /** OF1 e(i): otomatik kart güncellemesi gerekli ama yapılamıyor (backend WS `kart_guncelleme`). Yoksa eski backend → bant çizilmez. */
  kartGuncelleme?: KartGuncelleme | null;
  /** CH4 · Y154: akım sensörü açık mı (backend `device/current_sensing`, varsayılan KAPALI). Yalnız `true` iken akım çizilir. */
  akimOlcumu?: boolean;
  /** 2.4.5 · Y839: sunucudaki modül kilidi. Yalnız `on` uygulanır; yoksa (eski sunucu) kapalı → arayüz hak bilgisini hiç istemez. */
  moduleLock?: "off" | "log" | "on";
}

/**
 * OF1 e(i) (istem 64) · Y321: kart uygulamayla uyumsuz ve otomatik güncelleme AÇIK ama yapılamıyor — yakıcı yok (`FW-YAKICI`) ya da
 * ST-Link seçilemedi (`FW-STLINK`: prob / sürücü yok). Uygulama GERİ ALINMAZ (BEKLE); arayüz eylemi söyler. `kod: null` = bant yok.
 */
export interface KartGuncelleme {
  kod: "FW-YAKICI" | "FW-STLINK" | null;
  /** Destek / servis ayrıntısı (teknik, Türkçe) — yalnız "Teknik ayrıntı" açılınca gösterilir. */
  ayrinti?: string;
  /** Kart yazılımına ne olacak (2.4.5, Y809); null / yok = söylenecek bir şey yok ya da eski sunucu.
   * Y843: `eski_surumle` = önerilen yazılım yüklenemedi, kart öncekiyle ÇALIŞIYOR · `yarim_kaldi` = yazma kesildi, bobinler kapalı. */
  durum?: "uyumlu" | "guncellenecek" | "internet_bekleniyor" | "guncelleniyor" | "basarisiz" | "eski_surumle" | "yarim_kaldi" | null;
  /** Kullanıcının yapacağı; tanınmayan değerde satır yazılmaz. */
  eylem?: "yok" | "internet" | "seansi_bitir" | "kilidi_ac" | "yakici" | "stlink" | "yeniden_baslat" | "destek" | "kabloyu_tak" | null;
  /** "2.4" gibi; bilinmiyorsa "". */
  kartSurum?: string;
  hedefSurum?: string;
}

/**
 * TD1 (tezgâh 2026-10-14): kartın yazılımı bu uygulama sürümüyle uyumlu mu. ⚠️ "BAĞLI" ile "UYUMLU" AYRI (bağlantı
 * göstergesi 2 durumlu kalır): kart konuşuyor olabilir ama paketi reddeden eski bir yazılım koşuyor olabilir.
 */
export interface StmUyum {
  /** true = uyumlu · false = KESİN uyumsuz (bobinler çalışmaz) · null = doğrulanamadı / henüz bilinmiyor */
  uyumlu: boolean | null;
  /** "FW-PAKET" (uyumsuz) · "FW-KIMLIK" (doğrulanamadı) · null = bant yok */
  kod?: string | null;
  /** Operatör metni (sade Türkçe + tek eylem) — backend `device/stm32_kimlik.OPERATOR_METNI`. */
  mesaj?: string;
  /** Çekirdeğin gerekçesi (geliştirici metni, Türkçe) — bilinen kodda gösterilmez, ayrıntı katalogdan gelir (GK6 YENİ-C7). */
  ayrinti?: string;
  /** İstem 110 R1 (yalnız-ek): kartın beyan ettiği yazılım sürümü (ör. "DDS v2.6"); bilinmiyorsa "" / yok — Ayarlar "Kart yazılımı". */
  surum?: string;
}

/** D1.E04: "durdu" (`running:false`) ile "teyit edildi" AYRI — teyit yalnız backend'in teyidi ya da kartın tüm-sıfır ACK'i. */
export interface EstopTeyit {
  teyitli: boolean;
  /** "estop" (E-stop yanıtının teyidi) | "stm_ack" (kartın sonradan gelen tüm-sıfır ACK'i). */
  kaynak?: string;
  zaman?: number;
  /** Y227 (BE 2b): durdurma ANINDA bobin / seans var mıydı — false = boştaydı (teyitsiz düğme tutulmaz), null = okunamadı.
   *  Eski backend göndermez → eski davranış (teyitsizken düğme kalır). */
  calisiyordu?: boolean | null;
}

/**
 * ACİL DURDURMA MANDALI (D1.81 · sahip kararı Y4) — backend `device/estop_mandali.durum()`.
 * `aktif` iken hiçbir START kabul edilmez; yalnız operatörün ayrı "Sıfırla" eylemi kaldırır ve sıfırlama
 * kendi başına BAŞLATMAZ. `neden` acil durdurmanın kaynağıdır ("manual", "stm_disconnected", "esp_alarm_…").
 */
export interface EstopMandali {
  aktif: boolean;
  neden?: string;
  /** Mandalın kurulduğu an (epoch sn). */
  zaman?: number;
  sifirlamaZamani?: number;
  nesil?: number;
  /** Y46: mandal önceki süreçten (diskten) yüklendi — "Sıfırla"ya basılmadan yeniden başlatıldı. */
  oncekiOturum?: boolean;
  /** 13 §2-d: `eylem` metni ZATEN "Sıfırla" adımını söylüyor mu (makine-okur; metin eşleşmesi gerekmesin). Eski sunucu: yok. */
  eylemSifirlaSoyler?: boolean;
  /** TD6 · K12: backend'in nedene özgü EYLEM metni (ör. kart reddinde duty / uyumsuzluk metni); boş → arayüz nedenden türetir. */
  eylem?: string;
  /** I18NI-A1.1: `eylem`in dil karşılıkları {tr, en} (WS yükü dil bilmez). Eski sunucu: yok → `eylem`. */
  eylemler?: Partial<Record<string, string>>;
  /** Y226 (BE 2a): mandalı PC'deki uygulamanın BOŞTAKİ kapanışı kurdu — alarm bandı yerine tek nötr satır. Eski sunucu: yok. */
  bostaKapanis?: boolean;
}

// ─── WebSocket live data ──────────────────────────────────────────────────────
export interface SensorDataPoint {
  magneticMt: number;
  objectTemp: number;
  ambientTemp: number;
  currentA: number;
  timestamp: number;
  /**
   * D1.90 · İG-6.90: noktanın geldiği yayındaki `measuredFields` (o an GERÇEKTEN ölçülen alanlar). Ölçülmeyen alan WS'te
   * 0.0 gelir; grafik onu ölçüm sanıp ekseni 0'a çekiyordu. `undefined` = alanı göndermeyen eski backend (eski davranış).
   */
  olculen?: string[];
}

// Per-coil history: last 2000 samples
export type CoilSensorHistory = Record<number, SensorDataPoint[]>;
