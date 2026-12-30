/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #26 — Petri «Sonuç» sayfasında açıklamanın anlattığı kuyu adları yoktu: adlar fotoğrafın ölçüsü bilinince çizilir, tarayıcıda ölçü hiç
 * alınamıyordu. react-native-web her yeni `onLoad` işlevinde görüntüyü baştan yükler; canlı veri ekranı saniyede birkaç kez çizdirdiği için
 * büyük fotoğrafın yüklenmesi bitmeden yeniden başlıyordu. GERÇEK: ImageStage, react-native-web'in Image'ı. SAHTE: tarayıcının yükleyicisi.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Text } from "react-native";

import { ImageStage } from "@/components/ui/ImageStage";
import type { SahneSayfasi } from "@/utils/imageStagePages";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Tarayıcının görüntü yükleyicisi: yükleme testin elinde biter; bırakılan (abort) yüklemenin `onload`u kalmaz. */
class Yukleyici {
  static hepsi: Yukleyici[] = [];
  onload: ((e: unknown) => void) | null = null;
  onerror: (() => void) | null = null;
  src = "";
  naturalWidth = 0;
  naturalHeight = 0;
  constructor() { Yukleyici.hepsi.push(this); }
  decode() { return Promise.resolve(); }
  async bitir(w: number, h: number) {
    this.naturalWidth = w;
    this.naturalHeight = h;
    await act(async () => { this.onload?.({ target: this }); await Promise.resolve(); });
  }
}

const FOTO = "data:image/jpeg;base64,FOTO";
const gercekImage = window.Image;
let kok: Root;
let kutu: HTMLElement;
beforeEach(() => {
  Yukleyici.hepsi = [];
  window.Image = Yukleyici as unknown as typeof window.Image;
  kutu = document.body.appendChild(document.createElement("div"));
  kok = createRoot(kutu);
});
afterEach(async () => { await act(async () => kok.unmount()); kutu.remove(); window.Image = gercekImage; });

/** Üst ekranın bir çizimi: sayfa listesi her seferinde yeni nesnedir (AiHubScreen'deki gibi). */
const ciz = (ek: Partial<SahneSayfasi>[] = [{}]) => act(async () => {
  kok.render(
    <ImageStage
      sayfalar={ek.map((e, i) => ({ k: `s${i}`, ad: `Sayfa ${i}`, uri: FOTO, ...e }))}
      ustKatman={(_kutu, sayfa, kaynak) => (kaynak ? <Text testID="katman">{`${sayfa.k} ${kaynak.w}x${kaynak.h}`}</Text> : null)}
    />,
  );
});
const genislikVer = () => act(async () => {
  const dis = kutu.querySelector('[data-testid="gorsel-sahne"]') as HTMLElement & { __reactLayoutHandler?: (e: unknown) => void };
  dis.__reactLayoutHandler?.({ nativeEvent: { layout: { x: 0, y: 0, width: 600, height: 400 } } });
});
const katman = () => kutu.querySelector('[data-testid="katman"]')?.textContent ?? null;

it("KRİTİK SIRA: fotoğraf yüklenirken ekran yeniden çizilir → yükleme baştan başlamaz, bitince ölçü alınır ve üst katman çizilir", async () => {
  await ciz();
  await genislikVer();
  const ilk = Yukleyici.hepsi.length;
  expect(ilk).toBeGreaterThan(0);
  for (let i = 0; i < 5; i += 1) await ciz(); // canlı veri
  expect(Yukleyici.hepsi).toHaveLength(ilk);
  expect(katman()).toBeNull();
  await Yukleyici.hepsi[ilk - 1].bitir(3024, 4032);
  expect(katman()).toBe("s0 3024x4032");
});

it("KARŞIT: aynı fotoğrafın öteki sayfası da kendi ölçüsünü alır; ölçüsü bildirilen sayfa yükleme beklemeden çizilir", async () => {
  await ciz([{}, {}, { image_w: 800, image_h: 600 }]);
  await genislikVer();
  const bitir = (w: number, h: number) => Yukleyici.hepsi[Yukleyici.hepsi.length - 1].bitir(w, h);
  const sonraki = () => act(async () => { (kutu.querySelector('[data-testid="gorsel-sahne-sonraki"]') as HTMLElement).click(); });
  await bitir(1000, 500);
  expect(katman()).toBe("s0 1000x500");
  await sonraki();
  expect(katman()).toBeNull();
  await bitir(1000, 500);
  expect(katman()).toBe("s1 1000x500");
  await sonraki();
  expect(katman()).toBe("s2 800x600");
});
