/** AI Hub'da gezinme — tarayıcı (react-dom) testleri için; eşi `aiHubNavigation.ts`. Test dosyası DEĞİL. */
import { act } from "react";
import type { HomeSection } from "./aiHubNavigation";

async function press(testID: string) {
  const el = document.querySelector(`[data-testid="${testID}"]`) as HTMLElement | null;
  if (!el) throw new Error(`"${testID}" yok. Govde: ${document.body.textContent?.slice(0, 300)}`);
  await act(async () => { el.click(); });
}

/** Ev sahibinde soruya geç. */
export const openSection = (section: HomeSection) => press(`pet-${section}-baslik`);

/** Açık modülden listeye dön. */
export const closeModule = () => press("modul-geri");

/** Puan cetvelinin okunan adı ("Ağrı puanı: 7 / 10"); cetvel yoksa null. */
export const scoreLabel = (): string | null => document.querySelector('[role="img"][aria-label*=" / "]')?.getAttribute("aria-label") ?? null;

/** Sonuç kartındaki satırların okunan adları, sırasıyla. `testID` = listenin kabı; kap yoksa boş. */
export const rowLabels = (testID: string): string[] =>
  Array.from(document.querySelectorAll(`[data-testid="${testID}"] [aria-label]`)).map((e) => e.getAttribute("aria-label")!);
