import { Platform } from "react-native";

/**
 * BG26: ana işaretleme aracı parmak mı (telefon / tablet)? "Tekerlekle", "fareyle" diyen ipuçları orada yazılmaz.
 * Dokunmatik ekranlı bilgisayarda ana araç fare olduğundan `false` döner.
 */
export function dokunmatikMi(): boolean {
  return Platform.OS !== "web" || !!globalThis.matchMedia?.("(pointer: coarse)").matches;
}
