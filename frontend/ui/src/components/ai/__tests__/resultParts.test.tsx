// Author: mertaygn, cglrgrkn
/** Sonuç panelinin parçaları: olasılık çubukları, kuyu ızgarası, sayımlar, örnek tablosu. Oranı / sınıfı renk değil yazı söyler. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet, View } from "react-native";
import { render, screen } from "@testing-library/react-native";
import { ProbabilityBars } from "@/components/ai/ProbabilityBars";
import { SampleTable } from "@/components/ai/SampleTable";
import { CountRow, WellGrid } from "@/components/ai/WellGrid";
import { colors } from "@/theme/tokens";

type Node = ReturnType<typeof screen.getByTestId>;

const desktop = { width: 1440, height: 900, shellKind: "sidebar" as const, contentWidth: 1150 };
const phone = { width: 390, height: 844, shellKind: "bottom" as const, contentWidth: 358 };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => StyleSheet.flatten(style as object) as Record<string, unknown>;
const texts = () => screen.root.findAll((n: Node) => n.type === ("Text" as never)).map((n: Node) => [n.props.children].flat(3).filter((c) => typeof c !== "object").join(""));

describe("olasılık çubukları", () => {
  const fills = () => screen.root.findAll((n: Node) => n.type === ("View" as never) && flat(n.props.style)?.backgroundColor === colors.data).map((n: Node) => flat(n.props.style).width);
  it("çubuğun boyu orandır (0–1 dışına taşmaz), yanında yüzdesi yazar; ilk sıradaki kalın; numara sesli de okunur", () => {
    render(<ProbabilityBars testID="cubuklar" title="En olası 3 durum" items={[
      { key: "a", label: "Mutlu", value: 0.704, text: "%70", strong: true, badge: "1" },
      { key: "b", label: "Uyarı", value: -0.2, text: "%0" },
      { key: "c", label: "Kızgın", value: 1.4, text: "%100" },
    ]} />);
    expect(fills()).toEqual(["70%", "0%", "100%"]);
    expect(["1 Mutlu %70", "Uyarı %0", "Kızgın %100"].map((x) => !!screen.queryByLabelText(x))).toEqual([true, true, true]);
    expect(["Mutlu", "Uyarı"].map((x) => flat(screen.getByText(x).props.style).fontWeight)).toEqual(["600", undefined]);
    expect(texts()[0]).toBe("En olası 3 durum");
  });
  it("uzun yüzde yazısı ('%1'in altında') yalnız kendi çubuğunu kısaltmaz: bütün satırlarda yazı sütunu aynı genişlikte", () => {
    const widths = (texts2: string[]) => {
      const u = render(<ProbabilityBars items={texts2.map((text, i) => ({ key: `${i}`, label: `Ad ${i}`, value: 0.1, text }))} />);
      const out = texts2.map((x) => flat(screen.getByText(x).props.style).minWidth as number);
      u.unmount();
      return out;
    };
    const [kisa, uzun] = [widths(["%99", "%1"]), widths(["%99", "%1'in altında"])];
    expect([new Set(kisa).size, new Set(uzun).size]).toEqual([1, 1]);
    expect(uzun[0]).toBeGreaterThan(kisa[0] * 1.8);
  });
  it.each([[1.3, "36%", undefined], [2, "100%", "wrap"]])("yazı %s kat: hastalık adı çubuğun üstüne binmez (ad satırı %s)", (fontScale, basis, wrap) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const size = jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width: 360, height: 800, scale: 3, fontScale });
    render(<ProbabilityBars testID="cubuklar" items={[{ key: "a", label: "Gastroenterit", value: 1, text: "%100" }]} />);
    const styles: Record<string, unknown>[] = screen.root.findAll((n: Node) => n.type === ("View" as never)).map((n: Node) => flat(n.props.style) ?? {});
    expect([styles.find((x) => x.flexBasis)?.flexBasis, styles.find((x) => x.flexWrap)?.flexWrap]).toEqual([basis, wrap]);
    size.mockRestore();
  });
  it("başlık verilmezse yazmaz", () => {
    render(<ProbabilityBars items={[{ key: "a", label: "Mutlu", value: 0.5, text: "%50" }]} />);
    expect(texts()).toEqual(["Mutlu", "%50"]);
  });
});

it("kuyu ızgarası: plakadaki gibi altı sütun; bulgulu kuyu renk dışında kalın yazı, kalın çerçeve ve okunan sınıfla ayrılır", () => {
  render(<WellGrid testID="plaka" cells={[{ key: "1", name: "A1", label: "Sağlıklı", flagged: false }, { key: "2", name: "A2", label: "Kanser", flagged: true }]} />);
  expect(screen.getByTestId("plaka").children.map((c: Node | string) => flat((c as { props: { style: unknown } }).props.style).width)).toEqual(["16.66%", "16.66%"]);
  const cell = (ad: string) => flat(screen.getByLabelText(ad).props.style);
  expect([cell("A1 · Sağlıklı").borderWidth, cell("A2 · Kanser").borderWidth]).toEqual([1, 2]);
  expect(["A1", "A2"].map((x) => flat(screen.getByText(x).props.style).fontWeight)).toEqual(["500", "700"]);
});

it("sayımlar yan yana: ad ve kalın değer; sıfır da yazar", () => {
  render(<CountRow testID="sayimlar" items={[{ label: "Kuyu", value: 24 }, { label: "Kanser", value: 0 }]} />);
  expect(screen.getByText("Kuyu 24")).toBeTruthy();
  expect(screen.getByText("Kanser 0")).toBeTruthy();
  expect(flat(screen.getByText("0").props.style).fontWeight).toBe("700");
});

describe("örnek tablosu", () => {
  const rows = [
    { key: "1", name: "Örnek 1", verdict: { label: "KIRC", tone: "warn" as const, icon: <View /> }, values: ["%92", "0,8"], extra: <View testID="genler" /> },
    { key: "2", name: "Örnek 2", verdict: { label: "Normal", tone: "good" as const, icon: <View /> }, values: ["%99", "0,1"] },
  ];
  const table = <SampleTable testID="tablo" columns={["Örnek", "Sonuç", "Güven", "Skor"]} rows={rows} />;
  it("geniş ekranda sütun başlıkları bir kez, değerler altlarında", () => {
    render(table);
    expect(texts()).toEqual(["Örnek", "Sonuç", "Güven", "Skor", "Örnek 1", "KIRC", "%92", "0,8", "Örnek 2", "Normal", "%99", "0,1"]);
    expect(screen.getAllByTestId("genler")).toHaveLength(1);
  });
  it("telefonda başlık satırı yok; değerler adın altında kendi adlarıyla", () => {
    mockWindow.now = phone;
    render(table);
    expect(texts()).toEqual(["Örnek 1", "KIRC", "Güven %92 · Skor 0,8", "Örnek 2", "Normal", "Güven %99 · Skor 0,1"]);
  });
  it("boşluksuz uzun ad (örnek numarası) satırı taşırmaz: hüküm rozeti kartın içinde kalır", () => {
    mockWindow.now = phone;
    render(table);
    expect(flat(screen.getByText("Örnek 1").props.style)).toMatchObject({ flex: 1.3, minWidth: 0 });
  });
  it.each([["geniş ekran", desktop], ["telefon", phone]])("%s: satır tek cümle okunur", (_ad, size) => {
    mockWindow.now = size;
    render(table);
    expect(screen.getByLabelText("Örnek 1 · KIRC · Güven %92 · Skor 0,8")).toBeTruthy();
  });
});
