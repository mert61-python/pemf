// Author: mertaygn, cglrgrkn
/**
 * Alt sayfa (telefon, tasarım s. 149–150): ekranın içinde açılan sayfa üst çubuğa kendi adını ve "←" düğmesini verir; geri tuşu da önce
 * onu kapatır. Üst çubuk kabuğundur (`AppShell`), ekran yalnız ne yazacağını ve nasıl dönüleceğini söyler. Kabuk dışında hiçbir şey yapmaz.
 * Adını ve geri düğmesini kendi içinde gösteren sayfa (AI modülü) yalnız geri tuşunu alır: `useBackTarget`.
 */
import { createContext, useContext, useLayoutEffect, useRef } from "react";

export interface SubPage {
  /** `null`: üst çubuk değişmez, yalnız geri tuşu bu sayfanındır. */
  title: string | null;
  onBack: () => void;
}

const SubPageContext = createContext<(page: SubPage | null) => void>(() => {});

export const SubPageProvider = SubPageContext.Provider;

function useOpenPage(open: boolean, title: string | null, onBack: () => void): void {
  const setPage = useContext(SubPageContext);
  const back = useRef(onBack);
  back.current = onBack;
  useLayoutEffect(() => {
    if (!open) return undefined;
    setPage({ title, onBack: () => back.current() });
    return () => setPage(null);
  }, [open, title, setPage]);
}

/** `title` boşsa ekran kendi ana sayfasındadır. */
export function useSubPage(title: string | null, onBack: () => void): void {
  useOpenPage(title !== null, title, onBack);
}

/** `open` iken geri tuşu ve menüde ekranın adına yeniden dokunmak `onBack`i çalıştırır; üst çubuk değişmez. */
export function useBackTarget(open: boolean, onBack: () => void): void {
  useOpenPage(open, null, onBack);
}
