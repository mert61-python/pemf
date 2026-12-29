// Author: mertaygn, cglrgrkn
/**
 * Button — çift-tık koruması.
 *
 * Denetim bulgusu: guard `onPress === lastFnRef.current` KİMLİK karşılaştırmasına dayanıyordu.
 * Çağrı yerlerinin çoğu satır-içi ok fonksiyonu kullanıyor (`onPress={() => analyzeImage()}`),
 * bunlar HER RENDER'da yeni referans üretir → kimlik hiç eşleşmez, koruma HİÇ devreye girmezdi.
 * Tıbbi cihazda "Seans Başlat"a hızlı çift dokunuş iki seans isteği demektir.
 *
 * Kilitlenen davranış: aynı EYLEM (aynı etiket) 400ms içinde iki kez ateşlenmez; ama toggle
 * butonlarında (Başlat↔Durdur, etiket değişir) ikinci dokunuş YUTULMAZ.
 */
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: "light" } }));

import React from "react";
import { StyleSheet } from "react-native";
import { render, fireEvent, act } from "@testing-library/react-native";
import { Button } from "@/components/ui/Button";
import { setWindow } from "@/components/domain/__tests__/windowSize";

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

it("KRİTİK: satır-içi ok fonksiyonunda bile hızlı çift dokunuş TEK kez tetiklenir", () => {
  const spy = jest.fn();
  // Gerçek çağrı deseni: her render'da YENİ fonksiyon referansı.
  const { getByText } = render(<Button label="Seans Başlat" onPress={() => spy()} />);
  const btn = getByText("Seans Başlat");

  fireEvent.press(btn);
  fireEvent.press(btn);   // panik/kazara ikinci dokunuş
  fireEvent.press(btn);

  expect(spy).toHaveBeenCalledTimes(1);
});

it("400ms sonra aynı buton TEKRAR tetiklenebilir (kalıcı kilit değil)", () => {
  const spy = jest.fn();
  const { getByText } = render(<Button label="Seans Başlat" onPress={() => spy()} />);
  const btn = getByText("Seans Başlat");

  fireEvent.press(btn);
  act(() => { jest.advanceTimersByTime(500); });
  fireEvent.press(btn);

  expect(spy).toHaveBeenCalledTimes(2);
});

it("TOGGLE butonu: etiket değişince ikinci dokunuş YUTULMAZ (Başlat→Durdur)", () => {
  const start = jest.fn();
  const stop = jest.fn();
  const { getByText, rerender } = render(<Button label="Başlat" onPress={() => start()} />);
  fireEvent.press(getByText("Başlat"));
  expect(start).toHaveBeenCalledTimes(1);

  // Aynı instance, yeni eylem — kullanıcı hemen "Durdur"a basabilmeli.
  rerender(<Button label="Durdur" onPress={() => stop()} />);
  fireEvent.press(getByText("Durdur"));
  expect(stop).toHaveBeenCalledTimes(1);
});

it("disabled/loading iken hiç tetiklenmez", () => {
  const spy = jest.fn();
  const { getByText, rerender } = render(<Button label="Kaydet" onPress={spy} disabled />);
  fireEvent.press(getByText("Kaydet"));
  rerender(<Button label="Kaydet" onPress={spy} loading />);
  fireEvent.press(getByText("Kaydet"));
  expect(spy).not.toHaveBeenCalled();
});

// KP-7 B (işlev ölçüsü): cihazda titreşim yoksa / reddedilirse (native) eylem YİNE tetiklenir — dokunsal geri bildirim yalnız süs,
// ret yutulur (işlenmemiş ret yok).
it("titreşim reddedilse de eylem tetiklenir", async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Haptics = require("expo-haptics") as { impactAsync: jest.Mock };
  Haptics.impactAsync.mockRejectedValueOnce(new Error("titreşim desteklenmiyor"));
  const spy = jest.fn();
  const { getByText } = render(<Button label="Kaydet" onPress={() => spy()} />);
  fireEvent.press(getByText("Kaydet"));
  await act(async () => { await Promise.resolve(); });
  expect(Haptics.impactAsync).toHaveBeenCalled();
  expect(spy).toHaveBeenCalledTimes(1);
});

it.each([[1, 2], [1.3, 2], [1.35, 3], [2, 3]])("BG25: sığmayan etiket üç noktayla KESİLMEZ — yazı %s katken en çok %s satır, ortalı", (fontScale, lines) => {
  setWindow(360, 800, fontScale);
  const u = render(<Button label="Seçili analiz kayıtlarını kaydet" />);
  const yazi = u.getByText("Seçili analiz kayıtlarını kaydet");
  expect(yazi.props.numberOfLines).toBe(lines);
  expect(StyleSheet.flatten(yazi.props.style)).toMatchObject({ textAlign: "center", flexShrink: 1 });
});

it("KRİTİK `urgent`: durdurma düğmesinin hiçbir basışı yutulmaz, istek sürerken de basılır", () => {
  const stop = jest.fn();
  const u = render(<Button label="Durdur" variant="danger" urgent onPress={() => stop()} />);
  for (let i = 0; i < 3; i++) fireEvent.press(u.getByText("Durdur"));
  expect(stop).toHaveBeenCalledTimes(3);
  u.rerender(<Button label="Durdur" variant="danger" urgent loading onPress={() => stop()} />);
  fireEvent.press(u.getByText("Durdur"));
  expect(stop).toHaveBeenCalledTimes(4);
  u.rerender(<Button label="Durdur" variant="danger" urgent disabled onPress={() => stop()} />);
  fireEvent.press(u.getByText("Durdur"));
  expect(stop).toHaveBeenCalledTimes(4); // kapalı düğme yine basılmaz
});

it("KRİTİK: bilgisayarın saati geri alınınca düğme kilitlenmez", () => {
  const press = jest.fn();
  const u = render(<Button label="Yeniden hesapla" onPress={() => press()} />);
  fireEvent.press(u.getByText("Yeniden hesapla"));
  jest.setSystemTime(Date.now() - 3600_000);
  fireEvent.press(u.getByText("Yeniden hesapla"));
  expect(press).toHaveBeenCalledTimes(2);
});
