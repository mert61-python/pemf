// Author: mertaygn, cglrgrkn
/**
 * Test penceresi. Jest'in varsayılanı 750×1334 ve yazı ölçeği 2'dir → ekranlar DAR düzende çizilir; geniş düzeni (tablo, yan sütun) ölçen test
 * pencereyi bununla kurar.
 */
import { Dimensions } from "react-native";

export function setWindow(width: number, height = 900, fontScale = 1): void {
  const size = { width, height, scale: 1, fontScale };
  Dimensions.set({ window: size, screen: size });
}
