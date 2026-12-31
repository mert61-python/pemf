// Author: mertaygn, cglrgrkn
/**
 * DA-28 (INC-D-82 K-d65 · INC-D-73 (6)) — uzun ileti dört satırda kesiliyor ve 3 sn'de kayboluyordu; sonu (çoğu kez ne yapılacağı) okunmuyordu.
 * SÖZLEŞME: metnin TAMAMI yazılır (satır sınırı yok), kalma süresi uzunluğa göre artar; kısa ileti eskisi gibi 3 sn. Yeni ileti süreyi baştan sayar.
 */
import React from "react";
import { StyleSheet } from "react-native";
import { act, render } from "@testing-library/react-native";
import { CircleX } from "lucide-react-native";
import { TOST_ASGARI_MS, TOST_AZAMI_MS, ToastProvider, tostSuresi, useToast } from "@/components/ui/ToastProvider";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

let goster: ReturnType<typeof useToast>["showToast"];
function Tuketici() {
  goster = useToast().showToast;
  return null;
}
const UZUN = "Durdurma doğrulanamadı. Cihazın başındaki ACİL DURDUR düğmesine basın, sonra kartın USB kablosunu kontrol edin ve yeniden bağlanmasını bekleyin.";
const ileri = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function kur() {
  return render(<ToastProvider><Tuketici /></ToastProvider>);
}

it("KRİTİK: uzun uyarı 3 sn'de kaybolmaz, okunacak süre kalır; satır sınırı yoktur", () => {
  const u = kur();
  act(() => { goster(UZUN, "error"); });
  expect(u.getByText(UZUN).props.numberOfLines).toBeUndefined();
  expect(StyleSheet.flatten(u.UNSAFE_getByType(CircleX).parent!.props.style).flexShrink).toBe(0); // simge ezilmez
  ileri(TOST_ASGARI_MS + 1000);
  expect(u.queryByText(UZUN)).not.toBeNull();
  ileri(tostSuresi(UZUN) - TOST_ASGARI_MS - 1000 - 1);
  expect(u.queryByText(UZUN)).not.toBeNull();
  ileri(1 + 1000); // süre + kaybolma canlandırması
  expect(u.queryByText(UZUN)).toBeNull();
});

it("kısa ileti eskisi gibi 3 sn'de kalkar", () => {
  const u = kur();
  act(() => { goster("Kaydedildi", "success"); });
  ileri(TOST_ASGARI_MS - 1);
  expect(u.queryByText("Kaydedildi")).not.toBeNull();
  ileri(1 + 1000);
  expect(u.queryByText("Kaydedildi")).toBeNull();
});

it("süre: kısa metinde taban, uzadıkça artar (150 karakter ≥ 10 sn), üst sınırı var", () => {
  expect(tostSuresi("")).toBe(TOST_ASGARI_MS);
  expect(tostSuresi("x".repeat(28))).toBe(TOST_ASGARI_MS);
  expect(tostSuresi("x".repeat(29))).toBe(3030);
  expect(tostSuresi("x".repeat(150))).toBe(11_500);
  expect(tostSuresi("x".repeat(2000))).toBe(TOST_AZAMI_MS);
});
