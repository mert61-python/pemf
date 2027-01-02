// Author: mertaygn, cglrgrkn
/** Sayı şeridi (tasarım s. 60, 148): geniş ekranda tek sıra ve araları çizgili, dar ekranda ve büyük yazıda ikişer; ekran okuyucu ad + değer duyar. */
import { StyleSheet, Text, View } from "react-native";
import { render } from "@testing-library/react-native";
import { setWindow } from "@/components/domain/__tests__/windowSize";
import { StatStrip } from "@/components/ui/StatStrip";
import { colors } from "@/theme/tokens";

const DORT = [{ label: "Toplam", value: "10" }, { label: "Süre", value: "16", unit: "dk" }, { label: "Durdurulan", value: "3" }, { label: "Bağlı", value: "7 / 7", stale: true }];
const hucreler = () => {
  const u = render(<StatStrip items={DORT} testID="s" />);
  return { u, stiller: u.UNSAFE_getAllByType(View).filter((v) => v.props.accessible).map((v) => StyleSheet.flatten(v.props.style)) };
};
afterEach(() => setWindow(750, 1334, 2));

it("geniş: dördü de tek sırada eşit pay alır, ilkinden sonrakiler çizgiyle ayrılır", () => {
  setWindow(1280);
  const { stiller } = hucreler();
  expect(stiller.map((s) => [s.flexGrow, s.flexBasis])).toEqual(Array(4).fill([1, 0]));
  expect(stiller.map((s) => s.borderLeftWidth ?? 0)).toEqual([0, 1, 1, 1]);
});

it.each([[390, 1], [1280, 2]])("%i px ve yazı ölçeği %i: ikişer, çizgisiz", (en, olcek) => {
  setWindow(en, 900, olcek);
  const { stiller } = hucreler();
  expect(stiller.map((s) => [s.width, s.borderLeftWidth])).toEqual(Array(4).fill(["50%", undefined]));
});

it("birim değerin yanında küçük; ad + değer birlikte duyulur; bayat değer soluk", () => {
  const { u } = hucreler();
  expect(u.getByLabelText("Süre: 16 dk")).toBeTruthy();
  expect(u.getByLabelText("Toplam: 10")).toBeTruthy();
  const punto = (t: ReturnType<typeof u.getByText>) => StyleSheet.flatten(t.props.style).fontSize as number;
  const yazilar = u.getByLabelText("Süre: 16 dk").findAllByType(Text);
  expect(punto(yazilar[1])).toBeGreaterThan(punto(yazilar[2]));
  expect(StyleSheet.flatten(u.getByText("7 / 7").props.style).color).toBe(colors.textTertiary);
  expect(StyleSheet.flatten(u.getByText("10").props.style).color).toBe(colors.text);
});

it("164-D: ikişer dizilişte yazı kartın kenarına dayanmaz (Durdurulan / iptal iki satıra iner); en uzun sözcüğe yer kalmıyorsa pay yazıya bırakılır", () => {
  const sagPay = (label: string, en: number, olcek: number) => {
    setWindow(en, 740, olcek);
    const u = render(<StatStrip items={[{ label, value: "1" }]} testID="s" />);
    const p = StyleSheet.flatten(u.getByLabelText(`${label}: 1`).props.style).paddingRight;
    u.unmount();
    return p as number;
  };
  // Normal yazıda sağ pay sol payla aynı; orta ve büyük yazıda da yazı kenardan uzak durur
  expect(sagPay("Durdurulan / iptal", 360, 1)).toBe(14);
  expect(sagPay("Stopped / canceled", 360, 1)).toBe(14);
  for (const olcek of [1.3, 2]) {
    expect(sagPay("Durdurulan / iptal", 360, olcek)).toBeGreaterThanOrEqual(12);
    expect(sagPay("Stopped / canceled", 360, olcek)).toBeGreaterThanOrEqual(12);
  }
  // 320 px ve en büyük yazı: "Tamamlanma" ortadan bölünmesin diye bütün en yazınındır
  expect(sagPay("Tamamlanma", 320, 2)).toBe(0);
});
