// Author: mertaygn, cglrgrkn
/**
 * KABUK DÜZENİ — tek kaynak  [S2/S5, 2026-09-04 responsive denetimi]
 * ==================================================================
 * NEDEN: kenar çubuğu genişliği üç ayrı yerde farklı değerlerle duruyordu ve düzen kararları
 * (sütun sayısı, kompaktlık, hangi kabuk) PENCERE genişliğinden veriliyordu — kenar çubuğu
 * düşülmediği için 768 px tablet dikeyde içeriğe 352 px kalmasına rağmen ızgara 2 sütun kuruyordu.
 *
 * Bu dosya SAF'tır (react-native import ETMEZ, ölçek fabrikasına bağlı DEĞİLDİR): jest'te tablo
 * testiyle kilitlenir, döngüsel import üretmez.
 *
 * ⚠️ Genişlikler ÖLÇEKSİZ (CSS px): `rs()` ile çarpılmazlar. Ölçek fabrikası telefon içi orantı
 * içindir; kenar çubuğu bir "yapısal" boyuttur ve PC'de %30 büyümesi ekranB-1/ekranC-1'in kökeniydi.
 */
import { SHORT_HEIGHT } from "@/theme/breakpoints";
import { LARGE_SCALE, LARGE_WIDTH } from "@/theme/design";

/** Kabuk türü: alt gezinme çubuğu (telefon) · ikon rayı · tam kenar çubuğu. */
export type ShellKind = "bottom" | "rail" | "sidebar";

/** Tam kenar çubuğu (masaüstü) — tasarım s. 169. */
export const SIDEBAR_WIDTH = 232;
/** Simge + altında ad (yatay telefon, tablet, dar PC penceresi): "Yapay zekâ" ve "Daha Fazla" kesilmeden sığar. */
export const RAIL_WIDTH = 104;

/** Tam kenar çubuğu bu genişlikten itibaren. */
export const SIDEBAR_MIN = 1100;
/** Ray eşiği — native (tablet dikey / yatay telefon). */
export const RAIL_MIN_NATIVE = 768;
/** Ray eşiği — web/PC penceresi (launcher min pencere 700 px). */
export const RAIL_MIN_WEB = 640;
/** Bu içerik genişliğinin altında düzen "kompakt" sayılır (düğme satırları sütuna iner). */
export const COMPACT_CONTENT = 560;

/**
 * Hangi kabuk çizilecek? Yükseklik verilirse KISA ekranda (yatay telefon, 500 px altı) tam kenar
 * çubuğu yerine ray seçilir — sahip kararı 2026-09-04: yatay telefonda alt bar dikey alanın
 * %17'sini yiyordu, ray 0 px yer alır.
 */
export function getShellKind(width: number, isWeb: boolean, height?: number): ShellKind {
  const kisa = typeof height === "number" && height < SHORT_HEIGHT;
  if (width >= SIDEBAR_MIN && !kisa) return "sidebar";
  return width >= (isWeb ? RAIL_MIN_WEB : RAIL_MIN_NATIVE) ? "rail" : "bottom";
}

/** Kabuk türüne göre kenar çubuğu genişliği (bottom → 0). Çok geniş pencerede yazıyla birlikte büyür. */
export function shellSidebarWidth(kind: ShellKind, width: number): number {
  if (kind === "rail") return RAIL_WIDTH;
  if (kind === "sidebar") return width >= LARGE_WIDTH ? Math.round(SIDEBAR_WIDTH * LARGE_SCALE) : SIDEBAR_WIDTH;
  return 0;
}

/**
 * İçerik genişliği TAHMİNİ (ölçüm gelene kadar): pencere − kenar çubuğu − 2×içerik boşluğu.
 * Gerçek değer AppShell'in `onLayout` ölçümünden gelir (ShellLayoutContext); bu tahmin ilk
 * render'da ve kabuk dışındaki ekranlarda kullanılır → "1 sütun sonra N sütun" titremesi olmaz.
 */
export function estimateContentWidth(width: number, kind: ShellKind, pad: number): number {
  return Math.max(0, width - shellSidebarWidth(kind, width) - 2 * pad);
}

/**
 * Saran satırda (`flexWrap: "wrap"`) kalan yeri dolduran öğe: tabanı `basis`; komşusu yanına sığmazsa alta iner, öğe satırdan geniş olamaz.
 *
 * ⚠️ Yerine `flexGrow: 1, flexShrink: 1` YAZMA: telefondaki yerleşim (Yoga, `computeFlexBasisForChildren`) satırdaki TEK büyüyen + küçülen
 * öğenin tabanını 0 sayar → satır hiç sarmaz, yazı harf harf bölünür. Tarayıcıda doğru göründüğü için yalnız telefonda belli olur
 * (31-12: "Hesa / p Olu / ştur", hesap menüsünde bölünen e-posta). Kapı: `__tests__/fillWrapRow.S245.test.ts`.
 */
export const fillWrapRow = (basis: number | "auto" = "auto") => ({ flexGrow: 1, flexBasis: basis, maxWidth: "100%" }) as const;
