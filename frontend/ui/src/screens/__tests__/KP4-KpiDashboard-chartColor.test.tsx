/**
 * KP-4 B1 · Raporlar'daki çubukların renk sözleşmesi: çubuk koyu zeminde net ayrışır (≥ 3:1), üstündeki sayı ve altındaki tarih okunur (≥ 4,5:1);
 * ikisi de tasarım belirtecinden gelir (KP-3 "çubuk ince / zar zor seçiliyor" düzeltmesinin renk yarısı).
 */
import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { DailySessionsChart } from "@/components/domain/DailySessionsChart";
import { SessionModeShares } from "@/components/domain/SessionModeShares";
import { colors } from "@/theme/tokens";

const isik = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const karsitlik = (a: string, b: string): number => {
  const [x, y] = [isik(a), isik(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const stil = (n: { props: { style?: unknown } }) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, string>;

it("KRİTİK: çubuk zeminden ≥ 3:1, sayı ve tarih ≥ 4,5:1 ayrışır; çubuk 'data' belirtecidir", () => {
  const u = render(<DailySessionsChart days={[{ date: "2026-11-07", count: 3 }]} />);
  const cubuk = stil(u.getByTestId("report-day-bar-0")).backgroundColor;
  expect(cubuk).toBe(colors.data);
  expect(karsitlik(cubuk, colors.surface)).toBeGreaterThanOrEqual(3);
  expect(karsitlik(stil(u.getByText("3")).color, colors.surface)).toBeGreaterThanOrEqual(4.5);
  expect(karsitlik(stil(u.getByText("07.11", { includeHiddenElements: true })).color, colors.surface)).toBeGreaterThanOrEqual(4.5);
});

it("KRİTİK: mod çubuğunun dolusu boş kısmından ≥ 3:1 ayrışır", () => {
  const u = render(<SessionModeShares modes={[{ mode: "Manuel", count: 3, percent: 75 }, { mode: "Otomatik", count: 1, percent: 25 }]} />);
  const dolu = u.getByTestId("report-mode-bar-0");
  expect(karsitlik(stil(dolu).backgroundColor, stil(dolu.parent!.parent as never).backgroundColor)).toBeGreaterThanOrEqual(3);
});
