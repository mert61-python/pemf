// Author: mertaygn, cglrgrkn
/**
 * ANA EKRAN (istem 136 G5b-1b, B2 — UX-003 / 007 / 008 / 042 / 071 / 111) — saf kurallar (React içermez, test edilebilir).
 *
 * - `cihazOzeti`: bağlantı rozetinin yanındaki TEK satır (UX-008: aynı bilgi üç yerde değil; UX-007: boşta 35 boş değer yerine
 *   "Cihaz hazır · 7/7 bobin bağlı"). Donanım metinleri YENİ yazılmaz — var olan (kritik listeli) anahtarlardan kurulur.
 * - `listeDurumu`: ağdan GEÇ gelen liste yanıtının tek yorumu (yükleniyor / okunamadı / liste) — "boş" ile "okunamadı" AYRI: okunamayan
 *   liste boş sayılırsa karşılama kartı (UX-071) dolu kurulumda yanlış çıkardı.
 * - `gorunenListe` (INC-A-38): o listenin kartta GÖRÜNEN hâli — kimlik + kapsam kapısı (hedef ekranlarla aynı kural).
 */
import type { TFunction } from "i18next";
import type { ConnectionState } from "@/types/domain";
import { withoutLeadingSymbol } from "@/utils/leadingSymbol";

export type CihazTonu = "iyi" | "uyari" | "tehlike";

export interface CihazOzeti {
  ton: CihazTonu;
  metin: string;
}

export interface CihazGirdisi {
  /** Canlı bağlantı (WS) açık mı. */
  wsConnected: boolean;
  /** SHP-6: eşleşmesi kaldırılmış / eşleştirilmemiş telefon (soket kapalıyken). */
  eslesmemis: boolean;
  /** `donanimRozetDurumu(snapshot)` — kart bağlı + yazılımı uyumlu mu. */
  donanim: ConnectionState;
  /** Kartın ham durumu (`snapshot.stm`). Sunucu kablo çıkınca "offline" değil "warning" yollar; `donanim`daki "warning" ise "yazılımı
   *  doğrulanamadı" da olabilir → ikisini yalnız bu alan ayırır. */
  kart?: ConnectionState;
  bagli: number;
  toplam: number;
  /** Canlı durum en az bir kez geldi mi (`haveRealData`). `false` iken kart "yok" sayılmaz, "bekleniyor" denir (açılışta sahte uyarı olmaz). */
  veriGeldi?: boolean;
  /** G5b1b-5 (INC-A-39 (3)): bobin enerjili / seans sürüyor — özet "Cihaz hazır" DEMEZ. */
  calisiyor?: boolean;
  /** INC-A-56 (3) (R4a16-MET-3): ACİL DURDUR teyitsiz / mandal kurulu — çağıranın verdiği güvenlik metni (kritik / güvenlik kataloğundan,
   *  yalnız okunur); varsa "hazır" DENMEZ. */
  estopUyari?: string | null;
}

/** BG80 · TG 9: uygulamayla bağlantı var ama cihaz (kart) yok — "CANLI" ve "Yeni seans" çağrısı bu durumda yanıltır. */
export function cihazYok(g: Pick<CihazGirdisi, "wsConnected" | "donanim" | "kart" | "veriGeldi">): boolean {
  return g.wsConnected && g.veriGeldi !== false && (g.donanim === "offline" || g.donanim === "devre_disi" || g.kart === "warning");
}

/** Bağlantı rozetinin yanındaki özet. Sıra güvenlik önceliğidir: eşleşme → bağlantı → kart → bobin. */
export function cihazOzeti(t: TFunction, g: CihazGirdisi): CihazOzeti {
  if (g.eslesmemis && !g.wsConnected) return { ton: "tehlike", metin: t("ana.onceBaglanin") };
  // UX-101 kararı: "Sistem Hazır" yerine "Cihaza bağlı değil" (eski değerler gerçek gibi sunulmaz).
  if (!g.wsConnected) return { ton: "uyari", metin: t("ana.cihazaBagliDegil") };
  if (cihazYok(g)) return { ton: "uyari", metin: t("ana.cihaz.bulunamadi") };
  if (g.donanim === "error") {
    return { ton: "tehlike", metin: `${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmUyumsuz")}` };
  }
  if (g.donanim === "warning") {
    return { ton: "uyari", metin: `${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmBilinmiyor")}` };
  }
  if (g.donanim !== "online") {
    return { ton: "uyari", metin: `${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmBekleniyor")}` };
  }
  // INC-A-56 (3) MET-3: ACİL DURDUR teyitsiz / mandal → güvenlik metni (enerjili durumdan da önce — bobin çalışıyor OLABİLİR).
  if (g.estopUyari) return { ton: "tehlike", metin: g.estopUyari };
  // G5b1b-5: enerjili donanımda "hazır" denmez — kritik listeli var olan metin (yalnız okunur).
  if (g.calisiyor) return { ton: "uyari", metin: t("ana.donanimCalisiyor") };
  if (g.toplam === 0) return { ton: "uyari", metin: t("ana.bobinVerisiBekleniyor") };
  return { ton: g.bagli < g.toplam ? "uyari" : "iyi", metin: t("ana.cihaz.hazir", { bagli: g.bagli, toplam: g.toplam }) };
}

export interface SummaryParts {
  /** "Cihaz hazır" */
  title: string;
  /** "7/7 bobin bağlı" — yoksa boş */
  detail: string;
}

/** Özet tek cümle olarak kurulur; büyük panelde ilk ayraçtan (" · ", ". ", " — ") başlık ve alt satıra bölünür (tasarım s. 9, 163). */
export function splitSummary(text: string): SummaryParts {
  const clean = withoutLeadingSymbol(text);
  const m = /^(.+?)(?: · | — |\. )(.+)$/.exec(clean);
  return m ? { title: m[1], detail: m[2] } : { title: clean.replace(/\.$/, ""), detail: "" };
}

export type ListeDurumu<T> = { tur: "yukleniyor" } | { tur: "okunamadi" } | { tur: "tamam"; liste: T[] };

/** Yanıt → durum. `{status, data}` zarfı ya da çıplak dizi; ŞEKİL DOĞRULAMASI: dizi olmayan gövde "okunamadı" (boş DEĞİL). */
export function listeDurumu<T>(yanit: unknown, zarfli: boolean, enCok: number): ListeDurumu<T> {
  const ham = zarfli
    ? yanit && typeof yanit === "object" && (yanit as { status?: unknown }).status === "success"
      ? (yanit as { data?: unknown }).data
      : null
    : yanit;
  if (!Array.isArray(ham)) return { tur: "okunamadi" };
  return { tur: "tamam", liste: ham.slice(0, enCok) as T[] };
}

/**
 * INC-A-38 (Y666 · D2.70 / Y103 / O-A3.6): kartın GÖSTERDİĞİ liste. Uçlar (/patients · /history/ · /ai/log) operatör süzgeci UYGULAMAZ →
 * kapsam istemcide ZORUNLU: kimlik YOKSA kayıt yok (kimlik istemi — "Tüm Klinik" dahil, fail-closed), varsa yalnız `kapsamda` olanların ilk
 * `enCok`'u. `hamBos`: ham sayfa da boş muydu ("henüz yok" ile "size ait yok" ayrı söylenir). Karar her çizimde (kimlik kilitle düşer).
 */
export type GorunenListe<T> =
  | { tur: "yukleniyor" }
  | { tur: "okunamadi" }
  | { tur: "kimlikYok" }
  | { tur: "tamam"; liste: T[]; hamBos: boolean };

export function gorunenListe<T>(d: ListeDurumu<T>, kimlikVar: boolean, kapsamda: (k: T) => boolean, enCok: number): GorunenListe<T> {
  if (d.tur !== "tamam") return d;
  if (!kimlikVar) return { tur: "kimlikYok" };
  return { tur: "tamam", liste: d.liste.filter(kapsamda).slice(0, enCok), hamBos: d.liste.length === 0 };
}

/** Karşılama kartı (UX-071) YALNIZ liste okundu ve BOŞ ise — yüklenirken / okunamadıysa "ilk kurulum" denmez. */
export function ilkKurulumMu(d: ListeDurumu<unknown>): boolean {
  return d.tur === "tamam" && d.liste.length === 0;
}
