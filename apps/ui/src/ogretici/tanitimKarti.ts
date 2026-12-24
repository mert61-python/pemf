// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) (A:G8.1) — TANITIM KİPİ: SAHTE KART + ÖRNEK VERİ (senaryo `DENETIM\ZINCIR\ux\ogretici.md` §1).
 *
 * Tanıtım açıkken bütün ağ kapıları her isteği önce buraya sorar (`services/tanitimGecidi`). Buradaki depo:
 *  - SAHTE KART: seans başlat / durdur, bobin komutları yalnız bu depoda "çalışır" — gerçek karta HİÇ komut gitmez (kabul (1));
 *  - ÖRNEK VERİ: örnek hasta "Pamuk (örnek)", tanıtımda biten seanslar, notlar, eklenen hastalar YALNIZ bellekte; tanıtım kapanınca
 *    SİLİNİR → geçmişe / rapora / PDF'e / yedeğe KARIŞMAZ (kabul (2));
 *  - GERÇEK ACİL DURDUR bu depodan GEÇMEZ: geçit `/hardware/emergency_stop`'u gördüğü an geçidi kapatıp isteği GERÇEK sunucuya yollar
 *    (ham `fetch` 1. adım zaten geçitsiz) ve tanıtım "acilDurdur" nedeniyle kapanır (kabul / şart 3).
 * LiveDataContext tanıtım açıkken ekranlara bu deponun anlık görüntüsünü verir; GERÇEK kart sürerse / belirsizse tanıtım AYNI çizimde
 * kapanır (gerçek durum asla gizlenmez — şart 2).
 */
import { useSyncExternalStore } from "react";
import { acilDurdurNedeni, useYerelTeyitsiz, type NedenGirdileri } from "@/services/acilDurdurNedenleri";
import { STM_BOBIN_SAYISI } from "@/services/bobinGorunurlugu";
import { useModulSuruyor } from "@/services/moduller";
import { TANITIM_KIMLIK_ONEKI, tanitimGecidiKur, type TanitimYontemi } from "@/services/tanitimGecidi";
import type { ActiveTreatment, CoilStatus, DashboardSnapshot } from "@/types/domain";

/** Tanıtımın kapanma nedeni (öğretici iletisi buna göre). */
export type TanitimKapanisi = "acilDurdur" | "gercekKart" | "kullanici";

/** Tanıtımın açılamama nedeni (null = açılabilir). */
export type TanitimEngeli = "gercekSuruyor" | "teyitsiz" | "mandal" | null;

/** Örnek hastanın sabit kimliği — gerçek kimliklerle (UUID / sayı) çakışmaz. */
export const ORNEK_HASTA_KIMLIGI = `${TANITIM_KIMLIK_ONEKI}ornek-1`;
/** Tanıtımın verdiği hasta kimliği mi? Gerçek kullanımda böyle bir hasta SEÇİLEMEZ (INC-A-60). */
export { ornekKimlikMi } from "@/services/tanitimGecidi";
/** Tanıtım seansı DB kimliği — gerçek kimlik pozitif tam sayıdır; tanıtımınki negatif (gözlem notu gerçek kayda bağlanamaz). */
export const TANITIM_SEANS_KIMLIGI = -1;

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
}

interface BitenSeans {
  id: number;
  date: string;
  patient_name: string;
  mode: string;
  frequency: number;
  intensity: number;
  duration_minutes: number;
  operator_email: string | null;
  notes?: string;
}

/** Tanıtım deposunun durumu — adımların `tamam` koşulu da bunu okur. */
export interface TanitimDurumu {
  acik: boolean;
  nesil: number;
  seans: TanitimSeansi | null;
  hastalar: OrnekHasta[];
  biten: BitenSeans[];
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
  return { acik: false, nesil, seans: null, hastalar: [], biten: [], sonKapanis, sayac: 0 };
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
  return gercek.estopMandali?.aktif === true ? "mandal" : null;
}

/** GERÇEK görüntüden engel (LiveDataContext + öğretici "?" / öneri kartı AYNI kanca — girdilerden biri unutulamaz). */
export function useTanitimEngeli(gercek: Partial<DashboardSnapshot>, donanimBelirsiz: boolean): TanitimEngeli {
  return tanitimEngeli(gercek, { belirsiz: donanimBelirsiz, modulSuruyor: useModulSuruyor(), yerelTeyitsiz: useYerelTeyitsiz() });
}

/** Tanıtımın ürettiği görüntü (sahte kart) işaretlidir: gerçek kartın durumunu İZLEYEN kilitler (`useStmBelirsiz`) onu saymaz. */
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
    tanitimGecidiKur({ yanitla: (y, yol, g) => tanitimDeposu.yanitla(y, yol, g), acilDurdurGecti: () => tanitimDeposu.kapat("acilDurdur") });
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
   * gönderilmez ve çağıran başarı GÖRMEZ (`services/tanitimGecidi`; sahtelenen yazmalar SAYILIDIR — `yazmaYaniti`).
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
  if (yol === "/history/" || yol === "/history") return { deger: [...durum.biten].reverse() };
  // AI günlüğü OKUMASI tanıtımda boş (gerçek analizler tanıtıma karışmaz). Yol parçalardan: C2-1.7 kapısı tam "/ai/log" dizgesini YAZICI sayar
  // (Y87: yazım yalnız logAiResult) — burası yazım DEĞİL, yanıt (yazma istekleri zaten ağa çıkmadan `yazmaYaniti`'na düşer).
  const [, ust, alt, fazla] = yol.split("/");
  if (ust === "ai" && alt === "log" && fazla === undefined) return { deger: { status: "success", data: [] } };
  if (yol === "/session/active") {
    const s = aktifSeans();
    if (!s) return { deger: { is_active: false } };
    return {
      deger: {
        is_active: true, mode: s.mod, frequency: s.frekansHz, intensity: s.yogunlukMt, duration_minutes: s.sureSn / 60,
        elapsed_sec: Math.floor((saat() - s.baslangicMs) / 1000), db_session_id: TANITIM_SEANS_KIMLIGI, patient_name: s.hastaAdi,
      },
    };
  }
  return undefined;
}

function seansiBitir() {
  const s = durum.seans;
  if (!s) return;
  const sayac = durum.sayac + 1;
  const biten: BitenSeans = {
    id: -(sayac + 1), date: new Date(saat()).toISOString(), patient_name: s.hastaAdi, mode: s.mod, frequency: s.frekansHz,
    intensity: s.yogunlukMt, duration_minutes: Math.round(s.sureSn / 60), operator_email: null,
  };
  yayinla({ ...durum, seans: null, biten: [...durum.biten, biten], sayac });
}

type Govde = Record<string, unknown>;
const TAMAM = { status: "success", tanitim: true };

function seansiBaslat(g: Govde) {
  const ad = String(g.patient_name || "") || dil.ornekHastaAdi;
  const hasta = durum.hastalar.find((h) => h.name === ad);
  // D5.42: bobin sayısı TEK kaynaktan (STM bobinleri; ESP slotu sahte kartta yok).
  const bobinler = Array.isArray(g.coil_ids) && g.coil_ids.length ? (g.coil_ids as number[]) : Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => i + 1);
  yayinla({
    ...durum,
    seans: {
      baslangicMs: saat(), sureSn: Math.max(60, Number(g.duration_minutes || 0) * 60), mod: String(g.mode || "Manuel"),
      frekansHz: Number(g.frequency || 0), yogunlukMt: Number(g.intensity || 0), hastaAdi: ad, hastaTuru: hasta?.species ?? "", bobinler,
    },
  });
  return { ...TAMAM, session: { db_session_id: TANITIM_SEANS_KIMLIGI } };
}

function hastaYaz(g: Govde) {
  if (typeof g.name !== "string" || !g.name.trim()) return undefined;
  const sayac = durum.sayac + 1;
  const yeni: OrnekHasta = {
    id: `${TANITIM_KIMLIK_ONEKI}hasta-${sayac}`, name: g.name.trim(), species: String(g.species ?? ""), breed: String(g.breed ?? ""),
    owner: String(g.owner_name ?? g.owner ?? ""), operator_email: null,
  };
  yayinla({ ...durum, hastalar: [yeni, ...durum.hastalar], sayac });
  return { ...TAMAM, data: yeni, id: yeni.id };
}

/** Bobin komutu: durdurma her zaman kabul; başlatma / güncelleme yalnız tanıtım seansı sürerken (yoksa "çalıştı" denip bobin durur görünürdü). */
const bobinKomutu = (g: Govde) => (g.start === false || aktifSeans() ? TAMAM : undefined);

/**
 * SAHTELENEN YAZMALAR — SAYILI liste (Y709). Burada olmayan yazma tanıtımda gönderilmez ve çağıran BAŞARI GÖRMEZ (`undefined` →
 * `services/tanitimGecidi` `ret`). Uygulamanın her yazma yolu `tanitimGecidi.INCA62.yollar` kapısında sınıflanır: yeni uç → KIRMIZI.
 */
const YAZMALAR: [RegExp, (g: Govde) => unknown][] = [
  [/^\/session\/start$/, seansiBaslat],
  [/^\/session\/stop$/, () => (seansiBitir(), TAMAM)],
  [/^\/hardware\/command$/, (g) => (g.command === "stop_all_coils" ? (seansiBitir(), TAMAM) : undefined)],
  [/^\/coil\/(batch|\d+\/control)$/, bobinKomutu],
  [/^\/session\/parametre_guncelle$/, (g) => {
    if (!durum.seans) return undefined;
    yayinla({ ...durum, seans: { ...durum.seans, frekansHz: Number(g.frequency ?? durum.seans.frekansHz) } });
    return TAMAM;
  }],
  [/^\/session\/notes$/, (g) => {
    const son = durum.biten[durum.biten.length - 1];
    if (son) yayinla({ ...durum, biten: [...durum.biten.slice(0, -1), { ...son, notes: String(g.notes ?? "") }] });
    return TAMAM;
  }],
  // Örnek analizin kaydı: yazılmaz (geçit buraya yalnız ÖRNEK kaydı yollar — gerçek analiz gerçeğe gider, XS-2).
  [/^\/ai\/log$/, () => TAMAM],
  [/^\/patients$/, hastaYaz],
];

function yazmaYaniti(yol: string, g: Govde): unknown {
  return YAZMALAR.find(([k]) => k.test(yol))?.[1](g);
}

/** Tanıtım deposunun değişimine abone kanca (React). */
export function useTanitimDurumu(): TanitimDurumu {
  return useSyncExternalStore(tanitimDeposu.abone, tanitimDeposu.durum, tanitimDeposu.durum);
}
