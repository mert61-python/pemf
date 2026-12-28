// Author: mertaygn, cglrgrkn
/**
 * useDesign — tasarım ölçülerinin CANLI hâli: pencere boyu, yön ya da profil değişince parçalar yeniden ölçülenir.
 *
 *   const d = useDesign();                       // d.type.body, d.space.lg, d.control.main …
 *   const s = useDesignStyles(createStyles);     // createStyles = (d: Design) => StyleSheet.create({ … }), modül düzeyinde
 *
 * Yalnız sekiz birleşim vardır (telefon × hayvan sahibi × geniş ekran); nesneler ve stil sayfaları birleşim başına bir kez üretilir.
 */
import { useOwnerAudience } from "@/context/AudienceContext";
import { useResponsive } from "@/hooks/useResponsive";
import { type Design, getDesign, isPhoneLayout, LARGE_WIDTH } from "@/theme/design";

const designs = new Map<string, Design>();
const sheets = new WeakMap<object, WeakMap<Design, unknown>>();

export function useDesign(): Design {
  const { width, height, shellKind } = useResponsive();
  const owner = useOwnerAudience();
  const phone = isPhoneLayout(shellKind, height);
  const large = width >= LARGE_WIDTH;
  const key = `${phone}|${owner}|${large}`;
  let d = designs.get(key);
  if (!d) {
    d = getDesign({ phone, owner, large });
    designs.set(key, d);
  }
  return d;
}

/** Stil fabrikası → o anki ölçülerin stil sayfası. Fabrika modül düzeyinde olmalı: her çizimde yeni işlev verilirse önbellek işlemez. */
export function useDesignStyles<T>(factory: (d: Design) => T): T {
  const d = useDesign();
  let byDesign = sheets.get(factory);
  if (!byDesign) {
    byDesign = new WeakMap();
    sheets.set(factory, byDesign);
  }
  if (!byDesign.has(d)) byDesign.set(d, factory(d));
  return byDesign.get(d) as T;
}
