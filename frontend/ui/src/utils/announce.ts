// Author: mertaygn, cglrgrkn
import { AccessibilityInfo, Platform } from "react-native";

/** Canlı bölge ile metni arasındaki süre: okuyucu bölgeyi önce boş görmezse metni söylemez. */
export const ANNOUNCE_DELAY_MS = 100;
/** Söylenen metin bölgede bu kadar durur: kalsaydı okuyucuyla sayfada gezen kişi önceki hastanın adını yeniden duyardı. */
export const ANNOUNCE_KEEP_MS = 5000;
let region: HTMLElement | null = null;
let clearing: ReturnType<typeof setTimeout> | undefined;

/** Metni ekran okuyucuya söyler, ekrana bir şey çizmez. react-native-web'in `announceForAccessibility`si boş işlevdir → tarayıcıda gizli canlı bölge. */
export function announce(text: string): void {
  if (Platform.OS !== "web") {
    AccessibilityInfo.announceForAccessibility(text);
    return;
  }
  if (!region?.isConnected) {
    region = document.createElement("div");
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    Object.assign(region.style, { position: "absolute", top: "0", left: "0", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)" });
    document.body.appendChild(region);
  }
  const target = region;
  target.textContent = "";
  setTimeout(() => { target.textContent = text; }, ANNOUNCE_DELAY_MS);
  clearTimeout(clearing);
  clearing = setTimeout(() => { target.textContent = ""; }, ANNOUNCE_DELAY_MS + ANNOUNCE_KEEP_MS);
}
