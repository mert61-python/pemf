// Author: mertaygn, cglrgrkn
/**
 * GA (istem 53) B3 — modül PANEL kaydı: kimlik → TEMBEL panel bileşeni (`yukleyiciler.ts`). Panel yalnız modül SEÇİLİNCE yüklenir —
 * açılışı geciktirmez.
 */
import type { ComponentType } from "react";
import { lazyScreen } from "@/utils/lazyScreen";
import { PANEL_YUKLEYICILERI } from "./yukleyiciler";

export const PANELLER: Record<string, ComponentType> = Object.fromEntries(
  Object.entries(PANEL_YUKLEYICILERI).map(([kimlik, yukle]) => [kimlik, lazyScreen(yukle as () => Promise<{ default: ComponentType }>)]),
);
