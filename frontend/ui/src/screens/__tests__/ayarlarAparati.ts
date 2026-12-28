// Author: mertaygn, cglrgrkn
/**
 * B5 (E:G5b-5) — bölümlü Ayarlar testlerinin ortak yardımcısı. Bilgisayarda bölümler sekmedir, "Dil" ile "Hakkında" yanda hep görünür;
 * telefonda bölüm listesi vardır ve her bölüm kendi sayfasında açılır (tasarım s. 63–70, 149–150). "Ayarlar'ın hiçbir yerinde X yok" /
 * "Ayarlar'da her dokunulabilir ≥ 44 px" gibi BÜTÜN ekran iddiaları her bölüme sırayla dokunarak toplanır (tek bölüme bakan iddia,
 * öteki bölümlerdeki kusuru göremezdi).
 */
import React, { act, useState } from "react";
import { type SubPage, SubPageProvider } from "@/context/SubPageContext";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import type { Sahne } from "../../context/__tests__/operatorAparati";

/** Tarayıcı penceresinin ölçüsü (jsdom ölçüyü 0 verir → telefon düzeni). Ekran çizilmeden önce ya da çizilmişken çağrılabilir. */
export function pencere(width: number, height: number): void {
  Object.defineProperty(document.documentElement, "clientWidth", { value: width, configurable: true });
  Object.defineProperty(document.documentElement, "clientHeight", { value: height, configurable: true });
  act(() => { window.dispatchEvent(new Event("resize")); });
}
export const bilgisayarPenceresi = (): void => pencere(1440, 900);
export const telefonPenceresi = (): void => pencere(390, 844);
export const yanTelefonPenceresi = (): void => pencere(844, 390);

/** Kabuğun üst çubuğundaki "←" (AppShell): telefonda açık bölümden listeye döner. */
export function AltSayfaKabugu({ children }: { children?: React.ReactNode }): React.ReactElement {
  const [page, setPage] = useState<SubPage | null>(null);
  return React.createElement(SubPageProvider, { value: setPage },
    page ? React.createElement("button", { "data-testid": "kabuk-geri", "data-ad": page.title, onClick: page.onBack }) : null, children);
}

const bul = (testId: string) => document.querySelector(`[data-testid="${testId}"]`);

/** Listedeki bölüm düğmelerinin `testID`leri (çizim sırasıyla). */
export function bolumKimlikleri(): string[] {
  return (Array.from(document.querySelectorAll('[data-testid^="ayar-bolum-"]')) as HTMLElement[])
    .map((e) => e.getAttribute("data-testid") as string)
    .filter((id) => id !== "ayar-bolum-listesi");
}

/** Her bölüme sırayla dokunur; her bölümde `topla`yı çağırır (bölümün `testID`siyle). Telefonda her bölümden listeye döner. */
export async function herBolumde(s: Sahne, topla: (bolum: string) => void): Promise<void> {
  const kimlikler = bolumKimlikleri();
  if (!kimlikler.length) throw new Error("Ayarlar bölüm listesi çizilmedi");
  for (const id of kimlikler) {
    await s.testIdTikla(id);
    await s.bosalt(5);
    topla(id);
    if (bul("kabuk-geri")) await s.testIdTikla("kabuk-geri");
  }
}

/** SHP-8 (c): yedekten dönüş penceresi — taşıma testleri önce pencereyi açar (yedek bölümü seçiliyken). */
export async function tasimaPenceresiniAc(s: Sahne): Promise<void> {
  laterPress(); // yeniden açış bilinçli ikinci basıştır
  await s.testIdTikla("veri-tasima-ac");
  await s.bosalt(3);
}

/** Bütün bölümlerin görünen metni (bölüm bölüm, alt alta). */
export async function tumBolumlerMetni(s: Sahne): Promise<string> {
  const parcalar: string[] = [];
  await herBolumde(s, () => parcalar.push(s.metin()));
  return parcalar.join("\n");
}
