// Author: mertaygn, cglrgrkn
/**
 * ANA EKRAN (istem 136 G5b-1b, B2 — UX-003 / 007 / 008 / 042 / 071 / 111) — saf kurallar (React içermez, test edilebilir).
 *
 * - `cihazOzeti`: bağlantı rozetinin yanındaki TEK satır (UX-008: aynı bilgi üç yerde değil; UX-007: boşta 35 boş değer yerine
 *   "Cihaz hazır · 7/7 bobin bağlı"). Donanım metinleri YENİ yazılmaz — var olan (kritik listeli) anahtarlardan kurulur.
 * - `listeDurumu`: ağdan GEÇ gelen liste yanıtının tek yorumu (yükleniyor / okunamadı / liste) — "boş" ile "okunamadı" AYRI: okunamayan
 *   liste boş sayılırsa karşılama kartı (UX-071) dolu kurulumda yanlış çıkardı.
 */
import type { TFunction } from "i18next";
import type { ConnectionState } from "@/types/domain";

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
  bagli: number;
  toplam: number;
}

/** Bağlantı rozetinin yanındaki özet. Sıra güvenlik önceliğidir: eşleşme → bağlantı → kart → bobin. */
export function cihazOzeti(t: TFunction, g: CihazGirdisi): CihazOzeti {
  if (g.eslesmemis && !g.wsConnected) return { ton: "tehlike", metin: t("ana.onceBaglanin") };
  // UX-101 kararı: "Sistem Hazır" yerine "Cihaza bağlı değil" (eski değerler gerçek gibi sunulmaz).
  if (!g.wsConnected) return { ton: "uyari", metin: t("ana.cihazaBagliDegil") };
  if (g.donanim === "error") {
    return { ton: "tehlike", metin: `${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmUyumsuz")}` };
  }
  if (g.donanim === "warning") {
    return { ton: "uyari", metin: `${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmBilinmiyor")}` };
  }
  if (g.donanim !== "online") {
    return { ton: "uyari", metin: `${t("ana.donanim")} · ${t("ayarlar.sistemBilgi.stmBekleniyor")}` };
  }
  if (g.toplam === 0) return { ton: "uyari", metin: t("ana.bobinVerisiBekleniyor") };
  return { ton: g.bagli < g.toplam ? "uyari" : "iyi", metin: t("ana.cihaz.hazir", { bagli: g.bagli, toplam: g.toplam }) };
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

/** Karşılama kartı (UX-071) YALNIZ liste okundu ve BOŞ ise — yüklenirken / okunamadıysa "ilk kurulum" denmez. */
export function ilkKurulumMu(d: ListeDurumu<unknown>): boolean {
  return d.tur === "tamam" && d.liste.length === 0;
}
