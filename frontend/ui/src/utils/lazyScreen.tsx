// Author: mertaygn, cglrgrkn
/**
 * TG 8 — yeniden denenebilen tembel ekran. `React.lazy` başarısız bir yüklemeyi kalıcı saklar: bilgisayardaki program kapalıyken açılamayan ekran,
 * program dönünce «Yeniden dene» ile de açılmıyordu (yalnız sayfa yenilenince). `resetLazyScreens` (hata sınırının düğmesi) parçayı yeniden
 * istetir. Yeni `lazy` YALNIZ orada kurulur — çizim sırasında kurulsaydı başarısız yükleme durmadan kendini yinelerdi.
 */
import { createElement, lazy, type ComponentType } from "react";

const resets = new Set<() => void>();

export function lazyScreen<P extends object = object>(load: () => Promise<{ default: ComponentType<P> }>): ComponentType<P> {
  let current = lazy<ComponentType<P>>(load);
  resets.add(() => { current = lazy<ComponentType<P>>(load); });
  return function LazyScreen(props: P) {
    return createElement(current, props);
  };
}

export function resetLazyScreens(): void {
  resets.forEach((reset) => reset());
}

/** Ekranın kodu programdan indirilemedi (web: ağ hatası) — ekranın kendi hatası değil. */
export function isScreenLoadError(error: Error | undefined): boolean {
  return /^(Loading module [\s\S]* failed\.|Requiring unknown module )/.test(String(error?.message ?? ""));
}
