// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — TANITIM KİPİ: SAHTE KART + ÖRNEK VERİ (senaryo `DENETIM\ZINCIR\ux\ogretici.md` §1).
 *
 * Tanıtım açıkken bütün ağ kapıları her isteği önce buraya sorar (`services/tourGateway`). Buradaki depo:
 *  - SAHTE KART: seans ve bobin başlatma yalnız bu depoda "çalışır" — gerçek kartı SÜREN hiçbir komut gitmez (kabul (1)); DURDURMA gerçek
 *    sunucuya da gider (INC-A-69 (2): `services/tourGateway`);
 *  - ÖRNEK VERİ: örnek hasta "Pamuk (örnek)" (araştırmada "Fantom (örnek)"), tanıtımda biten seanslar, notlar, eklenen hastalar YALNIZ bellekte; tanıtım kapanınca
 *    SİLİNİR → geçmişe / rapora / PDF'e / yedeğe KARIŞMAZ (kabul (2));
 *  - GERÇEK ACİL DURDUR bu depodan GEÇMEZ: geçit `/hardware/emergency_stop`'u gördüğü an geçidi kapatıp isteği GERÇEK sunucuya yollar
 *    (ham `fetch` 1. adım zaten geçitsiz) ve tanıtım "acilDurdur" nedeniyle kapanır (kabul / şart 3).
 * LiveDataContext tanıtım açıkken ekranlara bu deponun anlık görüntüsünü verir; GERÇEK kart sürerse / belirsizse tanıtım AYNI çizimde
 * kapanır (gerçek durum asla gizlenmez — şart 2).
 */
import { useSyncExternalStore } from "react";
import { acilDurdurNedeni, useYerelTeyitsiz, type NedenGirdileri } from "@/services/estopReasons";
import { STM_BOBIN_SAYISI } from "@/services/coilVisibility";
import { useModulSuruyor } from "@/services/modules";
import type { Sablon } from "@/services/sessionPlans";
import type { SessionActiveResponse } from "@/services/sessionReading";
import { TANITIM_KIMLIK_ONEKI, tanitimGecidiKur, type TanitimYontemi } from "@/services/tourGateway";
import type { ActiveTreatment, CoilStatus, DashboardSnapshot } from "@/types/domain";

/** Tanıtımın kapanma nedeni (öğretici iletisi buna göre). */
export type TanitimKapanisi = "acilDurdur" | "gercekKart" | "durdurmaTeyitsiz" | "kullanici";

/** Tanıtımın açılamama nedeni (null = açılabilir). */
export type TanitimEngeli = "gercekSuruyor" | "teyitsiz" | "mandal" | "pcClosed" | null;

/** Örnek hastanın sabit kimliği — gerçek kimliklerle (UUID / sayı) çakışmaz. */
export const ORNEK_HASTA_KIMLIGI = `${TANITIM_KIMLIK_ONEKI}ornek-1`;
/** Tanıtımın verdiği hasta kimliği mi? Gerçek kullanımda böyle bir hasta SEÇİLEMEZ (INC-A-60). */
export { ornekKimlikMi } from "@/services/tourGateway";
/** Tanıtım seansı DB kimliği — gerçek kimlik pozitif tam sayıdır; tanıtımınki negatif (gözlem notu gerçek kayda bağlanamaz). */
export const TANITIM_SEANS_KIMLIGI = -1;
/** Bölüm başında eklenen "dün bitmiş" örnek seansın kimliği — Geçmiş'teki satırı (`gecmis-ac-<kimlik>`) bununla bulunur. */
export const ORNEK_GECMIS_KIMLIGI = -2;

interface OrnekHasta {
  id: string;
  name: string;
  species: string;
  breed: string;
  owner: string;
  operator_email: string | null;
}

interface TanitimSeansi {
  baslangicMs: number;
  sureSn: number;
  mod: string;
  frekansHz: number;
  yogunlukMt: number;
  hastaAdi: string;
  hastaTuru: string;
  bobinler: number[];
  /** Başlatma isteği: sunucu gibi, istekte geleni `/session/active` yanıtında geri verir. */
  istek: Govde;
}

/** INC-A-57: `/history/` satırı — alan adları GERÇEK uçla aynı (`thdb_session.get_session_history`): Geçmiş, ayrıntı ve hasta sayfası okur. */
interface BitenSeans {
  id: number;
  session_date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  treatment_duration: string;
  treatment_mode: string;
  frequency_hz: number;
  intensity_mt: number;
  patient_name: string;
  patient_species: string;
  patient_notes: string;
  session_status: "completed" | "stopped";
  operator_email: string | null;
}

/** Tanıtım deposunun durumu — adımların `tamam` koşulu da bunu okur. */
export interface TanitimDurumu {
  acik: boolean;
  nesil: number;
  seans: TanitimSeansi | null;
  /** Bu tanıtımda örnek seans başladı mı — başlamadıysa durdurma ÖRNEK DEĞİLDİR: çağıran gerçek sunucunun yanıtını görür (INC-A-69 (2)). */
  seansOldu: boolean;
  hastalar: OrnekHasta[];
  biten: BitenSeans[];
  /** Kontrol › "Kayıtlı ayarım" listesi (SHP-24): tanıtımda kullanıcının GERÇEK ayarları yerine yalnız örnekler. */
  ayarlar: Sablon[];
  sonKapanis: TanitimKapanisi | null;
  sayac: number;
}

export interface TanitimDili {
  ornekHastaAdi: string;
  ornekTur: string;
  ornekIrk: string;
  ornekSahip: string;
}

/** Örnek adlar çağırandan (öğretici bağlamı: `t("ogretici.ornek.*")`, o anki dilde) — verilmezse boş. */
const VARSAYILAN_DIL: TanitimDili = { ornekHastaAdi: "", ornekTur: "", ornekIrk: "", ornekSahip: "" };

function ilkDurum(nesil: number, sonKapanis: TanitimKapanisi | null): TanitimDurumu {
  return { acik: false, nesil, seans: null, seansOldu: false, hastalar: [], biten: [], ayarlar: [], sonKapanis, sayac: 0 };
}

let durum: TanitimDurumu = ilkDurum(0, null);
let dil: TanitimDili = VARSAYILAN_DIL;
let saat: () => number = Date.now;
const dinleyiciler = new Set<() => void>();

function yayinla(yeni: TanitimDurumu) {
  durum = yeni;
  dinleyiciler.forEach((d) => d());
}

/** Yalnız TEST: saati sabitle. */
export function tanitimSaatiniKur(f: (() => number) | null) {
  saat = f ?? Date.now;
}

/**
 * Gerçek kartın tanıtıma izin verip vermediği (saf). INC-A-61 (2): kayan ACİL DURDUR'un görünme nedenlerinin TAMAMI (`acilDurdurNedeni`, tek
 * kaynak) + mandal → çubuk gerekirken sahte kart hiçbir durumda gösterilmez. Üründe yalnız `useTanitimEngeli` ile çağrılır.
 */
export function tanitimEngeli(gercek: Partial<DashboardSnapshot>, g: NedenGirdileri): TanitimEngeli {
  const neden = acilDurdurNedeni(gercek, g);
  if (neden) return neden === "teyitsiz" ? "teyitsiz" : "gercekSuruyor";
  if (gercek.estopMandali?.aktif !== true) return null;
  // DA-51: bilgisayardaki uygulama boştayken kapatıldı → açılacak bir kilit yok; "kilit açılınca" demek kullanıcıya olmayan bir işi aratıyordu.
  return gercek.estopMandali.bostaKapanis === true ? "pcClosed" : "mandal";
}

/** GERÇEK görüntüden engel (LiveDataContext + öğretici "?" / öneri kartı AYNI kanca — girdilerden biri unutulamaz). */
export function useTanitimEngeli(gercek: Partial<DashboardSnapshot>, donanimBelirsiz: boolean): TanitimEngeli {
  return tanitimEngeli(gercek, { belirsiz: donanimBelirsiz, modulSuruyor: useModulSuruyor(), yerelTeyitsiz: useYerelTeyitsiz() });
}

/** Tanıtımın ürettiği görüntü (sahte kart) işaretlidir: gerçek kartın durumunu İZLEYEN kilitler (`useStmUnknown`) onu saymaz. */
export type TanitimGoruntusu = DashboardSnapshot & { tanitim: true };

function ornekHasta(): OrnekHasta {
  return {
    id: ORNEK_HASTA_KIMLIGI,
    name: dil.ornekHastaAdi,
    species: dil.ornekTur,
    breed: dil.ornekIrk,
    owner: dil.ornekSahip,
    operator_email: null, // sahipsiz → "Benim" kapsamında görünür (kimlik kuralı aynen)
  };
}

/** `ac`ın sonucu: gerçek kart engeli ya da "seritYok" (TANITIM şeridini çizecek katman takılı değil — INC-A-61). */
export type AcmaSonucu = TanitimEngeli | "seritYok";
let takiliSerit = 0;

const BOS_HASTA = { name: "", species: "", breed: "", owner: "" };

export const tanitimDeposu = {
  /**
   * INC-A-61 (1) DEĞİŞMEZ KURAL: TANITIM şeridi çizilmiyorsa geçit KAPALI. Şeridi çizen katman takılınca bağlanır, sökülünce (profil değişimi,
   * çıkış, hesap geçişi, çizim hatası) dönen işlevle bırakır; son şerit gidince tanıtım kapanır.
   */
  seridiBagla(): () => void {
    takiliSerit += 1;
    let bagli = true;
    return () => {
      if (!bagli) return;
      bagli = false;
      takiliSerit -= 1;
      if (takiliSerit === 0) tanitimDeposu.kapat("kullanici");
    };
  },
  /** Tanıtımı aç (örnek veri sıfırdan). Engel varsa ya da şerit takılı değilse AÇMAZ, nedenini döndürür. */
  ac(engel: TanitimEngeli, yeniDil?: TanitimDili): AcmaSonucu {
    if (engel) return engel;
    if (!takiliSerit) return "seritYok";
    dil = yeniDil ?? VARSAYILAN_DIL; // örnek adlar o anki dilde (çağıran verir)
    yayinla({ ...ilkDurum(durum.nesil + 1, null), acik: true, hastalar: [ornekHasta()] });
    tanitimGecidiKur({
      yanitla: (y, yol, g) => tanitimDeposu.yanitla(y, yol, g),
      acilDurdurGecti: () => tanitimDeposu.kapat("acilDurdur"),
      durdurmaTeyitsiz: () => tanitimDeposu.kapat("durdurmaTeyitsiz"),
    });
    return null;
  },
  /** Tanıtımı kapat — bütün örnek kayıtlar SİLİNİR. */
  kapat(neden: TanitimKapanisi) {
    if (!durum.acik) return;
    tanitimGecidiKur(null);
    yayinla(ilkDurum(durum.nesil + 1, neden));
  },
  /** Son kapanış nedenini okudu (ileti bir kez). */
  kapanisiOkundu() {
    if (durum.sonKapanis !== null) yayinla({ ...durum, sonKapanis: null });
  },
  /** Bölümün başlangıç sahnesi: dün bitmiş bir örnek seans (Geçmiş boşsa). */
  ornekGecmisEkle() {
    if (!durum.acik || durum.biten.length > 0) return;
    const [h] = durum.hastalar;
    const s: TanitimSeansi = {
      baslangicMs: saat() - 24 * 3_600_000, sureSn: 20 * 60, mod: "Otomatik", frekansHz: 50, yogunlukMt: 1, hastaAdi: h.name, hastaTuru: h.species, bobinler: [], istek: {},
    };
    yayinla({ ...durum, biten: [bitenSatiri(ORNEK_GECMIS_KIMLIGI, s, saat())], sayac: durum.sayac + 1 }); // sonrakiler -3'ten başlar
  },
  /** Bölümün örnek hastası — ürünün kayıt ucuyla aynı yoldan. */
  ornekHastaEkle: (name: string, species: string) => void tanitimDeposu.yanitla("POST", "/patients", { name, species }),
  acikMi: () => durum.acik,
  durum: () => durum,
  abone(f: () => void) {
    dinleyiciler.add(f);
    return () => {
      dinleyiciler.delete(f);
    };
  },

  /**
   * Tanıtımdaki bir isteğin yanıtı. `undefined` → bu depo tanımıyor: GET ise gerçek sunucuya (YALNIZ okuma) gidilebilir; yazma
   * gönderilmez ve çağıran başarı GÖRMEZ (`services/tourGateway`; sahtelenen yazmalar SAYILIDIR — `yazmaYaniti`).
   */
  yanitla(yontem: TanitimYontemi, yol: string, govde?: unknown): { deger: unknown } | undefined {
    if (!durum.acik) return undefined;
    const [yolu, sorgu = ""] = yol.split("?");
    if (yontem === "GET") return getYaniti(yolu, new URLSearchParams(sorgu));
    const deger = yontem === "POST" ? yazmaYaniti(yolu, (govde ?? {}) as Govde) : undefined;
    return deger ? { deger } : undefined;
  },

  /** Tanıtım anlık görüntüsü — gerçek görüntünün ÜSTÜNE yalnız sahte kart + örnek hasta + tanıtım seansı. ACİL DURDUR mandalı ve teyidi
   *  SAHTELENMEZ (Y708): gerçek değer geçer (engel kuralı gereği tanıtım açıkken ikisi de zaten boştur). */
  anlikGoruntu(gercek: DashboardSnapshot): TanitimGoruntusu {
    const s = durum.seans;
    const simdi = saat();
    const gecen = s ? Math.min(s.sureSn, Math.max(0, Math.floor((simdi - s.baslangicMs) / 1000))) : 0;
    const aktif = !!s && gecen < s.sureSn;
    const bobinler: CoilStatus[] = Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => {
      const id = i + 1;
      const calisiyor = aktif && s!.bobinler.includes(id);
      return {
        id, connected: true, running: calisiyor, stm32Driven: true, frequencyHz: calisiyor ? s!.frekansHz : 0, dutyCycle: calisiyor ? 25 : 0,
        magneticMt: 0, objectTemp: 0, ambientTemp: 0, currentA: 0, measuredFields: [],
      } as CoilStatus;
    });
    const tedavi: ActiveTreatment = aktif
      ? {
          mode: s!.mod, frequencyHz: s!.frekansHz, intensityMt: s!.yogunlukMt, measuredIntensityMt: null, measuredPeakMt: null,
          remainingMin: Math.ceil((s!.sureSn - gecen) / 60), elapsedSec: gecen, durationSec: s!.sureSn, isActive: true,
        }
      : { mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0, isActive: false };
    return {
      ...gercek,
      tanitim: true,
      gateway: "online",
      mqtt: gercek.mqtt,
      stm: "online",
      patient: aktif ? { name: s!.hastaAdi, species: s!.hastaTuru, breed: "", owner: "" } : BOS_HASTA, // INC-A-60: gerçek hastanın adı tanıtımda görünmez
      activeTreatment: tedavi,
      coils: bobinler,
      notifications: [],
      sessions: [],
      stmUyum: null,
      kartGuncelleme: null,
    };
  },
};

function aktifSeans(): TanitimSeansi | null {
  const s = durum.seans;
  if (!s) return null;
  return Math.floor((saat() - s.baslangicMs) / 1000) < s.sureSn ? s : null;
}

function getYaniti(yol: string, sorgu: URLSearchParams): { deger: unknown } | undefined {
  if (yol === "/patients") {
    const limit = Number(sorgu.get("limit") || 0);
    const liste = limit > 0 ? durum.hastalar.slice(0, limit) : durum.hastalar;
    return { deger: { status: "success", data: liste } };
  }
  if (yol === "/history/" || yol === "/history") {
    const oncesi = Number(sorgu.get("cursor") ?? 0); // örnek kimlikler negatif: daha eski = daha büyük
    const yeniden = [...durum.biten].reverse().filter((b) => !oncesi || b.id > oncesi);
    return { deger: yeniden.slice(0, Number(sorgu.get("limit")) || undefined) };
  }
  if (yol === "/seans-sablonlari") return { deger: { sablonlar: durum.ayarlar, azami: AYAR_AZAMI } };
  if (yol === "/history/statistics") return { deger: { total_sessions: durum.biten.length } };
  const ayrintiYolu = /^\/history\/(-?\d+)\/details$/.exec(yol);
  if (ayrintiYolu) return ayrinti(Number(ayrintiYolu[1]));
  // AI günlüğü OKUMASI tanıtımda boş (gerçek analizler tanıtıma karışmaz). Yol parçalardan: C2-1.7 kapısı tam "/ai/log" dizgesini YAZICI sayar
  // (Y87: yazım yalnız logAiResult) — burası yazım DEĞİL, yanıt (yazma istekleri zaten ağa çıkmadan `yazmaYaniti`'na düşer).
  const [, ust, alt, fazla] = yol.split("/");
  if (ust === "ai" && alt === "log" && fazla === undefined) return { deger: { status: "success", data: [] } };
  if (yol === "/session/interrupted") return { deger: { session: null } }; // gerçek hastanın adı tanıtımda görünmez (INC-A-60)
  if (yol === "/session/active") return { deger: seansYaniti() };
  return undefined;
}

/**
 * Gerçek sunucunun `/session/active` yanıtı (`session_router.py:get_active_session`). Eksik alan başka anlama gelir: kalan süre gelmezse ekran
 * seansı SÜRESİZ sanıyor, örnek seans başlar başlamaz "KALAN 00:00 · %100" yazıyordu (GK6 YENİ-A2). Alanlar sunucununkiyle karşılaştırılır:
 * `backend/server/tests/test_tour_active_session_fields.py`.
 */
function seansYaniti(): SessionActiveResponse & Govde {
  const s = aktifSeans();
  if (!s) return { is_active: false, hardware_running: false, running_coil_ids: [] };
  const baslangic = s.baslangicMs / 1000;
  const gecen = Math.floor(saat() / 1000 - baslangic);
  const kalan = s.sureSn - gecen;
  const g = s.istek;
  const yanit: Required<SessionActiveResponse> & Govde = {
    is_active: true,
    tur: "manuel",
    mode: s.mod,
    target_condition: String(g.target_condition ?? ""),
    baslatma_turu: String(g.baslatma_turu ?? ""),
    frequency: s.frekansHz,
    duty: g.duty,
    intensity: s.yogunlukMt,
    phase: g.phase,
    coil_ids: s.bobinler,
    duration_minutes: s.sureSn / 60,
    elapsed_sec: gecen,
    remaining_sec: kalan,
    remaining_min: Math.floor(kalan / 60),
    sure_isliyor: true,
    start_time: baslangic,
    started_epoch: baslangic,
    db_session_id: TANITIM_SEANS_KIMLIGI,
    patient_id: g.patient_id,
    patient_name: s.hastaAdi,
    operator_name: g.operator_name,
    profil: g.profil,
    hardware_running: true,
    running_coil_ids: s.bobinler,
  };
  return yanit;
}

const ikiHane = (n: number) => String(n).padStart(2, "0");
/** Yerel gün ve saat — sunucunun yazdığı biçim ("YYYY-MM-DD" / "HH:MM:SS"). */
const gunu = (d: Date) => `${d.getFullYear()}-${ikiHane(d.getMonth() + 1)}-${ikiHane(d.getDate())}`;
const saati = (d: Date) => `${ikiHane(d.getHours())}:${ikiHane(d.getMinutes())}:${ikiHane(d.getSeconds())}`;

function bitenSatiri(id: number, s: TanitimSeansi, bitisMs: number): BitenSeans {
  const bas = new Date(s.baslangicMs);
  const son = Math.min(bitisMs, s.baslangicMs + s.sureSn * 1000);
  return {
    id, session_date: gunu(bas), start_time: saati(bas), end_time: saati(new Date(son)),
    duration_minutes: Math.floor((son - s.baslangicMs) / 60_000), treatment_duration: String(s.sureSn / 60), treatment_mode: s.mod,
    frequency_hz: s.frekansHz, intensity_mt: s.yogunlukMt, patient_name: s.hastaAdi, patient_species: s.hastaTuru, patient_notes: "",
    session_status: son - s.baslangicMs >= s.sureSn * 1000 ? "completed" : "stopped", operator_email: null,
  };
}

function seansiBitir() {
  const s = durum.seans;
  if (!s) return;
  const sayac = durum.sayac + 1;
  yayinla({ ...durum, seans: null, biten: [...durum.biten, bitenSatiri(-(sayac + 1), s, saat())], sayac });
}

/** `/history/<id>/details` — yalnız örnek kayıt (negatif kimlik). Ayrıntı ucu başlangıç anını da verir; bobin ve sensör örneği UYDURULMAZ. */
function ayrinti(id: number): { deger: unknown } | undefined {
  // Süren tanıtım seansının kimliği bitince son biten örneği gösterir (Seans ekranının biten seans satırı kaydı bu kimlikle okur).
  const s = id === TANITIM_SEANS_KIMLIGI && !durum.seans ? durum.biten[durum.biten.length - 1] : durum.biten.find((b) => b.id === id);
  if (!s) return id < 0 ? { deger: null } : undefined;
  const started_epoch = new Date(`${s.session_date}T${s.start_time}`).getTime() / 1000;
  return { deger: { session: { ...s, started_epoch }, coil_runs: [], sensor_samples: [] } };
}

const bitenDegistir = (id: unknown, f: (b: BitenSeans) => BitenSeans[]) => {
  if (!durum.biten.some((b) => b.id === id)) return undefined;
  yayinla({ ...durum, biten: durum.biten.flatMap((b) => (b.id === id ? f(b) : [b])) });
  return TAMAM;
};

type Govde = Record<string, unknown>;
const TAMAM = { status: "success", tanitim: true };

function seansiBaslat(g: Govde) {
  const ad = String(g.patient_name || "") || dil.ornekHastaAdi;
  const hasta = durum.hastalar.find((h) => h.name === ad);
  // D5.42: bobin sayısı TEK kaynaktan (STM bobinleri; ESP slotu sahte kartta yok).
  const bobinler = Array.isArray(g.coil_ids) && g.coil_ids.length ? (g.coil_ids as number[]) : Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => i + 1);
  yayinla({
    ...durum,
    seansOldu: true,
    seans: {
      baslangicMs: saat(), sureSn: Math.max(60, Number(g.duration_minutes || 0) * 60), mod: String(g.mode || "Manuel"),
      frekansHz: Number(g.frequency || 0), yogunlukMt: Number(g.intensity || 0), hastaAdi: ad, hastaTuru: hasta?.species ?? "", bobinler, istek: g,
    },
  });
  return { ...TAMAM, session: { db_session_id: TANITIM_SEANS_KIMLIGI } };
}

function hastaYaz(g: Govde) {
  // Düzenleme: gövdede `id` + YALNIZ değişen alanlar (sunucu alan birleştirir — A-61).
  const eski = durum.hastalar.find((h) => h.id === g.id);
  if (eski) {
    const metin = (yeni: unknown, onceki: string) => (yeni === undefined ? onceki : String(yeni));
    const yeni = { ...eski, name: metin(g.name, eski.name), species: metin(g.species, eski.species), breed: metin(g.breed, eski.breed), owner: metin(g.owner, eski.owner) };
    yayinla({ ...durum, hastalar: durum.hastalar.map((h) => (h === eski ? yeni : h)) });
    return { ...TAMAM, patient_id: eski.id };
  }
  if (typeof g.name !== "string" || !g.name.trim()) return undefined;
  const sayac = durum.sayac + 1;
  const yeni: OrnekHasta = {
    id: `${TANITIM_KIMLIK_ONEKI}hasta-${sayac}`, name: g.name.trim(), species: String(g.species ?? ""), breed: String(g.breed ?? ""),
    owner: String(g.owner_name ?? g.owner ?? ""), operator_email: null,
  };
  yayinla({ ...durum, hastalar: [yeni, ...durum.hastalar], sayac });
  return { ...TAMAM, patient_id: yeni.id };
}

/** Sunucunun kayıtlı ayar sınırı (`seans_sablonu_router`) — yalnız yanıtın alanı; örnek liste onu doldurmaz. */
const AYAR_AZAMI = 50;
/** Kayıtlı ayar (SHP-24): örnek listeye eklenir; adı olmayan istek kabul edilmez (düğme de adsız pasiftir). */
function ayarKaydet(g: Govde) {
  const ad = String(g.ad ?? "").trim();
  if (!ad) return undefined;
  const sayac = durum.sayac + 1;
  const sablon: Sablon = {
    kimlik: `${TANITIM_KIMLIK_ONEKI}ayar-${sayac}`, ad, ayar: g.ayar as Sablon["ayar"], olusturma: new Date(saat()).toISOString(), son_kullanim: null, kullanim_sayisi: 0,
  };
  yayinla({ ...durum, ayarlar: [sablon, ...durum.ayarlar], sayac });
  return { sablon };
}
/** YÜKLEME ≠ BAŞLATMA: yalnız değerler döner, sahte kart başlamaz. */
const ayarYukle = (kimlik: string) => {
  const sablon = durum.ayarlar.find((a) => a.kimlik === kimlik);
  return sablon && { sablon };
};

/** Bobin komutu: durdurma örnek seans başladıysa (bitmiş de olsa); başlatma / güncelleme yalnız seans sürerken (yoksa "çalıştı" denip bobin durur görünürdü). */
const bobinKomutu = (g: Govde) => ((g.start === false ? durum.seansOldu : aktifSeans()) ? TAMAM : undefined);
/** Seans durdurma: örnek seansı bitirir; bu tanıtımda seans başlamadıysa tanınmaz → gerçek sunucunun yanıtı görülür. */
const seansDurdur = () => (durum.seansOldu ? (seansiBitir(), TAMAM) : undefined);

/**
 * SAHTELENEN YAZMALAR — SAYILI liste (Y709). Burada olmayan yazma tanıtımda gönderilmez ve çağıran BAŞARI GÖRMEZ (`undefined` →
 * `services/tourGateway` `ret`). Uygulamanın her yazma yolu `tourGateway.INCA62.routes` kapısında sınıflanır: yeni uç → KIRMIZI.
 */
const YAZMALAR: [RegExp, (g: Govde, yolParcasi: string) => unknown][] = [
  [/^\/session\/start$/, seansiBaslat],
  [/^\/session\/stop$/, seansDurdur],
  [/^\/hardware\/command$/, (g) => (g.command === "stop_all_coils" ? seansDurdur() : undefined)],
  [/^\/coil\/(batch|\d+\/control)$/, bobinKomutu],
  [/^\/session\/parametre_guncelle$/, (g) => {
    if (!durum.seans) return undefined;
    yayinla({ ...durum, seans: { ...durum.seans, frekansHz: Number(g.frequency ?? durum.seans.frekansHz) } });
    return TAMAM;
  }],
  [/^\/session\/notes$/, (g) => {
    const son = durum.biten[durum.biten.length - 1];
    if (son) yayinla({ ...durum, biten: [...durum.biten.slice(0, -1), { ...son, patient_notes: String(g.notes ?? "") }] });
    return TAMAM;
  }],
  // INC-A-57: Geçmiş'teki not ve silme — yalnız örnek kayıtta.
  [/^\/history\/update_notes$/, (g) => bitenDegistir(g.session_id, (b) => [{ ...b, patient_notes: String(g.notes ?? "") }])],
  [/^\/history\/delete$/, (g) => bitenDegistir(g.session_id, () => [])],
  // Hazır ayar önerisi: örnek değerler — kaynak / kanıt düzeyi YAZILMAZ (literatür iddiası uydurulmaz).
  [/^\/hardware\/auto_preset$/, () => ({ ...TAMAM, parameters: { freq: 50, duty: 25, duration: 20, intensity: 1 } })],
  // Örnek analizin kaydı: yazılmaz (geçit buraya yalnız ÖRNEK kaydı yollar — gerçek analiz gerçeğe gider, XS-2).
  [/^\/ai\/log$/, () => TAMAM],
  [/^\/patients$/, hastaYaz],
  [/^\/seans-sablonlari$/, ayarKaydet],
  [/^\/seans-sablonlari\/([^/]+)\/yukle$/, (_g, kimlik) => ayarYukle(kimlik)],
];

function yazmaYaniti(yol: string, g: Govde): unknown {
  const kural = YAZMALAR.find(([k]) => k.test(yol));
  return kural?.[1](g, kural[0].exec(yol)![1]);
}

/** Tanıtım deposunun değişimine abone kanca (React). */
export function useTanitimDurumu(): TanitimDurumu {
  return useSyncExternalStore(tanitimDeposu.abone, tanitimDeposu.durum, tanitimDeposu.durum);
}
