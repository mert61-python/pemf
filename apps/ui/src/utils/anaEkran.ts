// Author: mertaygn, cglrgrkn
/**
 * ANA EKRAN (istem 136 G5b-1b, B2 — UX-003 / 007 / 008 / 042 / 071 / 111) — saf kurallar (React içermez, test edilebilir).
 *
 * - `cihazOzeti`: bağlantı rozetinin yanındaki TEK satır (UX-008: aynı bilgi üç yerde değil; UX-007: boşta 35 boş değer yerine
 *   "Cihaz hazır · 7/7 bobin bağlı"). Donanım metinleri YENİ yazılmaz — var olan (kritik listeli) anahtarlardan kurulur.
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
