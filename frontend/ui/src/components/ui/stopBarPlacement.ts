// Author: mertaygn, cglrgrkn
/**
 * Yüzen ACİL DURDUR'un kabuktaki yeri — ESKİ `rs()` ölçekli değerler BİLEREK burada durur: düğmenin yeri ve boyu yeni ölçü basamağına
 * geçmez (Y221, Y551). Kabuk ve balon ileti (tost) aynı kaynağı okur, yoksa biri ötekinin üstüne biner.
 */
import { rs, spacing, touch } from "@/theme/tokens";

/** Düğmenin ekran kenarına ve alt menüye uzaklığı (`GlobalEmergencyStop` `bottom`una kendisi ekler). */
export const STOP_BAR_GAP = spacing.md;
/** Sol menünün altındayken iki yanındaki boşluk: 232 px menüde düğme 208 px kalır. */
export const STOP_BAR_MENU_MARGIN = 12;
/** Düğmenin en az yüksekliği. */
export const STOP_BAR_MIN_HEIGHT = Math.max(touch.min, rs(52));
/** Kısa ekranda (yan çevrik telefon) sağa yaslı düğmenin en büyük genişliği. */
export const STOP_BAR_COMPACT_WIDTH = rs(260);
/** Yan çevrik telefonda düğme ile içerik arası. */
export const STOP_BAR_CONTENT_GAP = spacing.xs;

/** Telefonun alt menüsü için ayrılan yükseklik; düğme bunun üstünde durur. */
export const bottomMenuSpace = (short: boolean): number => (short ? rs(60) : rs(76));

/** İçeriğin altında bırakılan boşluk: düğme sayfanın son satırını örtmesin. */
export const contentEndSpace = (bottomMenu: boolean, short: boolean): number => (!bottomMenu ? rs(84) : short ? rs(120) : rs(160));
