// Author: mertaygn, cglrgrkn
/**
 * Alt sayfa (telefon, tasarım s. 149–150): ekranın içinde açılan sayfa üst çubuğa kendi adını ve "←" düğmesini verir; geri tuşu da önce
 * onu kapatır. Üst çubuk kabuğundur (`AppShell`), ekran yalnız ne yazacağını ve nasıl dönüleceğini söyler. Kabuk dışında hiçbir şey yapmaz.
 */
import { createContext, useContext, useLayoutEffect, useRef } from "react";

export interface SubPage {
  title: string;
  onBack: () => void;
}

const SubPageContext = createContext<(page: SubPage | null) => void>(() => {});

export const SubPageProvider = SubPageContext.Provider;

/** `title` boşsa ekran kendi ana sayfasındadır. */
export function useSubPage(title: string | null, onBack: () => void): void {
  const setPage = useContext(SubPageContext);
  const back = useRef(onBack);
  back.current = onBack;
  useLayoutEffect(() => {
    if (title === null) return undefined;
    setPage({ title, onBack: () => back.current() });
    return () => setPage(null);
  }, [title, setPage]);
}
