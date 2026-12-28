// Author: mertaygn, cglrgrkn
/** Sonuç kabı (tasarım s. 5, 46, 47): okunma sırası, puanı yanıltan uyarının puandan önce durması, parçaların kimlikleri, puan cetveli. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet, Text } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { ResultPanel, ScoreScale } from "@/components/ui/ResultPanel";
import { colors } from "@/theme/tokens";

type Node = ReturnType<typeof screen.getByTestId>;

beforeEach(() => { mockWindow.now = { width: 1440, height: 900, shellKind: "sidebar", contentWidth: 1150 }; });
const flat = (style: unknown) => StyleSheet.flatten(style as object) as Record<string, unknown>;
const texts = () => screen.root.findAll((n: Node) => n.type === ("Text" as never)).map((n: Node) => [n.props.children].flat().join(""));
const NOTE = "Karar hekime aittir.";

it("okunma sırası: cümle → uyarı → puan → ne yapılacağı → yanıltabilecek durum → ayrıntı → düğmeler → sorumluluk notu", () => {
  render(
    <ResultPanel
      title="Sonuç" headline="Ağrı işareti görülmedi" caution={<Text>Yüz tam doğrulanamadı.</Text>} score={{ value: 1, max: 10, label: "Ağrı puanı" }}
      note="Kulak örtülü olabilir." details={{ label: "Ayrıntı", content: <Text>ölçüler</Text> }} actions={<Text>Kliniği Ara</Text>} disclaimer={NOTE}
    ><Text>Gözlemleyin.</Text></ResultPanel>,
  );
  expect(texts()).toEqual(["Sonuç", "Ağrı işareti görülmedi", "Yüz tam doğrulanamadı.", "1", "/ 10", "Ağrı puanı", "0", "10", "Gözlemleyin.", "Kulak örtülü olabilir.", "Ayrıntı", "Kliniği Ara", NOTE]);
});

it("yalnız zorunlular: cümle ve sorumluluk notu; olmayan parça yer tutmaz", () => {
  render(<ResultPanel title="Sonuç" headline="Kedi bulunamadı" disclaimer={NOTE} />);
  expect(texts()).toEqual(["Sonuç", "Kedi bulunamadı", NOTE]);
});

it("parçalar kendi kimliğini taşır; cümle ekran okuyucuya başlıktır ve rengi hüküm vermez", () => {
  render(<ResultPanel testID="kart" title="Sonuç" headline="Orta derece ağrı" disclaimer={NOTE} partIDs={{ headline: "ozet", disclaimer: "not" }} />);
  expect(screen.getByTestId("ozet").props).toMatchObject({ children: "Orta derece ağrı", accessibilityRole: "header" });
  expect(flat(screen.getByTestId("ozet").props.style).color).toBe(colors.text);
  expect(screen.getByTestId("not").props.children).toBe(NOTE);
  expect(screen.getByTestId("kart")).toBeTruthy();
});

it("ayrıntı kapalı başlar; düğme açık / kapalı olduğunu söyler", () => {
  const now = jest.spyOn(Date, "now").mockReturnValue(1000);
  render(<ResultPanel title="Sonuç" headline="Hafif bulgu" disclaimer={NOTE} details={{ label: "Ayrıntı", testID: "ayrinti", content: <Text>ölçüler</Text> }} />);
  const state = () => [screen.getByTestId("ayrinti").props.accessibilityState.expanded, screen.queryAllByText("ölçüler").length];
  expect(state()).toEqual([false, 0]);
  fireEvent.press(screen.getByTestId("ayrinti"));
  expect(state()).toEqual([true, 1]);
  now.mockReturnValue(2000); // düğmenin 400 ms'lik çift dokunma koruması
  fireEvent.press(screen.getByTestId("ayrinti"));
  expect(state()).toEqual([false, 0]);
  now.mockRestore();
});

describe("puan cetveli", () => {
  const fills = () => screen.root.findAll((n: Node) => n.type === ("View" as never) && flat(n.props.style)?.backgroundColor === colors.accent).map((n: Node) => flat(n.props.style).width);
  const filled = (width: number, of: number, rest = "0%") => Array.from({ length: of }, (_, i) => (i < width ? "100%" : rest));
  it("on üzerinden puan on parça; tek cümle okunur", () => {
    render(<ScoreScale value={7} max={10} label="Ağrı puanı" />);
    expect(fills()).toEqual(filled(7, 10));
    expect(screen.getByRole("image").props.accessibilityLabel).toBe("Ağrı puanı: 7 / 10");
  });
  it("kesirli puanda parça yarım dolar; yazılışı verilebilir", () => {
    render(<ScoreScale value={2.5} max={4} label="Puan" text="2,5" />);
    expect(fills()).toEqual(["100%", "100%", "50%", "0%"]);
    expect(screen.getByRole("image").props.accessibilityLabel).toBe("Puan: 2,5 / 4");
  });
  it("yüz üzerinden puan on parçada; sınır dışı değer taşmaz", () => {
    const u = render(<ScoreScale value={40} max={100} label="Puan" />);
    expect(fills()).toEqual(filled(4, 10));
    u.rerender(<ScoreScale value={140} max={100} label="Puan" />);
    expect(fills()).toEqual(filled(10, 10));
    u.rerender(<ScoreScale value={-3} max={100} label="Puan" />);
    expect(fills()).toEqual(filled(0, 10));
  });
});
