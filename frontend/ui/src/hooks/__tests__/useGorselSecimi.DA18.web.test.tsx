/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/** DA-18 / BG17 — tarayıcı kolu: kamera düğmesi yalnız GERÇEKTEN kamera açan tarayıcıda; art arda seçimde son seçilen kazanır. */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ selectedPatient: null }) }));
jest.mock("expo-image-picker", () => ({}));
jest.mock("expo-image-manipulator", () => ({}));
const mockKucult: Record<string, () => void> = {};
jest.mock("@/services/gorselKucult", () => ({ webIcinKucult: (f: File) => new Promise((r) => { mockKucult[f.name] = () => r(f); }) }));

import { act } from "react";
import { createRoot } from "react-dom/client";

import { cihazKamerasiVar, useGorselSecimi } from "@/hooks/useGorselSecimi";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const dosya = (ad: string) => new File(["x"], ad, { type: "image/jpeg" });
/** Tarayıcının dosya penceresi: `siradaki` seçilir (null = vazgeçti, `change` boş gelir). */
const pencere = { siradaki: null as File | null, acilan: [] as [string, string | null][], adres: 0 };
beforeEach(() => {
  pencere.siradaki = null; pencere.acilan = []; pencere.adres = 0;
  Object.defineProperty(HTMLInputElement.prototype, "capture", { value: undefined, writable: true, configurable: true }); // telefon tarayıcısı
  jest.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
    pencere.acilan.push([this.accept, (this as unknown as { capture?: string }).capture ?? null]);
    Object.defineProperty(this, "files", { value: pencere.siradaki ? [pencere.siradaki] : [], configurable: true });
    (this.onchange as unknown as (e: unknown) => void)({ target: this });
  });
  (globalThis as any).URL = Object.assign(globalThis.URL ?? {}, { createObjectURL: () => `blob:${++pencere.adres}` });
});
afterEach(() => { jest.restoreAllMocks(); delete (HTMLInputElement.prototype as unknown as { capture?: unknown }).capture; });

it("KRİTİK BG17: bilgisayar tarayıcısında kamera YOK, telefon tarayıcısında VAR", () => {
  expect(cihazKamerasiVar()).toBe(true);
  delete (HTMLInputElement.prototype as unknown as { capture?: unknown }).capture;
  expect(cihazKamerasiVar()).toBe(false);
});

it("KRİTİK SIRA: A küçültülürken B seçilir, A SONRA biter → yalnız B; yalnız kamera düğmesi kamera ister; vazgeçme etkisiz", async () => {
  const secildi = jest.fn(); const baslarken = jest.fn();
  const result = { current: null as unknown as ReturnType<typeof useGorselSecimi> };
  const Deneme = () => { result.current = useGorselSecimi({ modul: "m", gorunen: null, baslarken, secildi }); return null; };
  const kok = createRoot(document.createElement("div"));
  act(() => kok.render(<Deneme />));
  act(() => { void result.current.galeriden(); });
  expect(baslarken).not.toHaveBeenCalled();
  pencere.siradaki = dosya("A.jpg");
  act(() => { void result.current.kameradan(); });
  pencere.siradaki = dosya("B.jpg");
  act(() => { void result.current.galeriden(); });
  expect(pencere.acilan).toEqual([["image/*", null], ["image/*", "environment"], ["image/*", null]]);
  expect(baslarken).toHaveBeenCalledTimes(2);
  await act(async () => { mockKucult["B.jpg"](); });
  await act(async () => { mockKucult["A.jpg"](); });
  expect(secildi.mock.calls.map((c) => [c[0].file.name, c[0].base64])).toEqual([["B.jpg", null]]);
  expect(pencere.adres).toBe(1); // geçersiz seçim için nesne adresi ÜRETİLMEZ (bellekte kalırdı)
  expect(result.current.gorunuyorMu(secildi.mock.calls[0][0].uri)).toBe(true);
  act(() => kok.unmount());
});
