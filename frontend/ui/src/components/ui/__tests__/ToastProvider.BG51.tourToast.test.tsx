// Author: mertaygn, cglrgrkn
/**
 * BG51 (gerçek kullanıcı denemesi) — Gösterim biterken çıkan "Hayvan başarıyla kaydedildi" (tanıtımın örnek kaydı) gerçek listeye dönüldükten
 * sonra ekranda kalıyordu; kullanıcı gerçekte olmayan kaydı arıyordu. Başarı / bilgi iletisi üretildiği "dünya"yla birlikte kalkar.
 */
import React from "react";
import { act, render } from "@testing-library/react-native";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { tanitimDeposu } from "@/tutorial/tourCard";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

let goster: ReturnType<typeof useToast>["showToast"];
function Tuketici() {
  goster = useToast().showToast;
  return null;
}
let birak: () => void;
let u: ReturnType<typeof render>;
beforeEach(() => {
  jest.useFakeTimers();
  birak = tanitimDeposu.seridiBagla();
  u = render(<ToastProvider><Tuketici /></ToastProvider>);
});
afterEach(() => {
  act(() => birak());
  jest.useRealTimers();
});
const ac = () => act(() => { expect(tanitimDeposu.ac(null)).toBeNull(); });
const kapat = () => act(() => tanitimDeposu.kapat("kullanici"));

it.each(["success", "info"] as const)("KRİTİK: tanıtımda çıkan %s iletisi tanıtım kapanınca hemen kalkar; sonraki gerçek ileti görünür", (tur) => {
  ac();
  act(() => { goster("Hayvan başarıyla kaydedildi", tur); });
  expect(u.queryByText("Hayvan başarıyla kaydedildi")).not.toBeNull();
  kapat();
  expect(u.queryByText("Hayvan başarıyla kaydedildi")).toBeNull();
  act(() => { goster("Karabaş kaydedildi", tur); });
  expect(u.queryByText("Karabaş kaydedildi")).not.toBeNull();
});

it("gerçek ekranda çıkan başarı iletisi tanıtım açılınca örnek ekrana taşınmaz", () => {
  act(() => { goster("Kaydedildi", "success"); });
  ac();
  expect(u.queryByText("Kaydedildi")).toBeNull();
});

it("KRİTİK: hata iletisi (gerçek karttan gelmiş olabilir) tanıtım kapanınca da kalır", () => {
  ac();
  act(() => { goster("Durdurma doğrulanamadı", "error"); });
  kapat();
  expect(u.queryByText("Durdurma doğrulanamadı")).not.toBeNull();
});

it("KRİTİK: ileti sönerken gelen yeni ileti, eskisinin sönmesi bitince silinmez", () => {
  act(() => { goster("Kaydedildi", "success"); });
  act(() => { jest.advanceTimersByTime(4100); }); // sönme başladı, bitmedi
  act(() => { goster("Karabaş kaydedildi", "success"); });
  act(() => { jest.advanceTimersByTime(1000); });
  expect([u.queryByText("Kaydedildi") !== null, u.queryByText("Karabaş kaydedildi") !== null]).toEqual([false, true]);
});
