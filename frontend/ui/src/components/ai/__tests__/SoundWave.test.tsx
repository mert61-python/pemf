// Author: mertaygn, cglrgrkn
/** Ses: çözülebiliyorsa dalgası ve süresi, çözülemiyorsa yalnız simge ve ad (uydurma dalga çizilmez). Dalganın hesabı: `utils/waveform`. */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));
jest.mock("@/utils/waveform", () => ({ readWaveform: (...a: unknown[]) => mockRead(...a) }));
const mockRead = jest.fn();

import { StyleSheet } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import { AudioLines } from "lucide-react-native";
import { SoundWave } from "@/components/ai/SoundWave";

type Node = ReturnType<typeof screen.getByTestId>;

const desktop = { width: 1440, height: 900, shellKind: "sidebar" as const, contentWidth: 1150 };
const phone = { width: 390, height: 844, shellKind: "bottom" as const, contentWidth: 358 };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => StyleSheet.flatten(style as object) as Record<string, unknown>;

const texts = () => screen.root.findAll((n: Node) => n.type === ("Text" as never)).map((n: Node) => n.props.children);
const bars = () => screen.queryByTestId("dalga-bars")?.children.map((b: Node | string) => flat((b as { props: { style: unknown } }).props.style).height) ?? null;
const settle = () => act(async () => { await Promise.resolve(); });
beforeEach(() => { mockRead.mockReset(); });

it.each([["geniş ekran", desktop], ["telefon", phone]])("%s: çubuklar sesin yüksekliğinde (sessiz yer de görünür), altında başı, adı ve süresi", async (_ad, size) => {
  mockWindow.now = size;
  mockRead.mockResolvedValue({ peaks: [1, 0.5, 0], seconds: 65.4 });
  render(<SoundWave testID="dalga" source="blob:a" name="miyav.wav" />);
  expect(texts()).toEqual(["miyav.wav"]); // çözülene dek ad
  await settle();
  expect(bars()).toEqual(["100%", "50%", "3%"]);
  expect(texts()).toEqual(["0:00", "miyav.wav", "1:05"]);
  expect(screen.UNSAFE_queryAllByType(AudioLines)).toHaveLength(0);
});

it("çözülemeyen seste simge ve ad", async () => {
  mockRead.mockResolvedValue(null);
  render(<SoundWave source="file:///miyav.m4a" name="miyav.m4a" />);
  await settle();
  expect(texts()).toEqual(["miyav.m4a"]);
  expect(flat(screen.getByText("miyav.m4a").props.style)).toMatchObject({ flexShrink: 1, minWidth: 0 }); // boşluksuz uzun ad süreyi karttan itmez
  expect(screen.UNSAFE_queryAllByType(AudioLines)).toHaveLength(1);
});

it("ses değişince eski sesin geç gelen dalgası yazılmaz; yeni ses çözülene dek eski dalga da durmaz", async () => {
  const answers: Record<string, (w: unknown) => void> = {};
  mockRead.mockImplementation((source: string) => new Promise((r) => { answers[source] = r; }));
  const u = render(<SoundWave testID="dalga" source="a" name="a.wav" />);
  u.rerender(<SoundWave testID="dalga" source="b" name="b.wav" />);
  await act(async () => { answers.a({ peaks: [1], seconds: 1 }); });
  expect(bars()).toBeNull();
  await act(async () => { answers.b({ peaks: [0.4], seconds: 2 }); });
  expect(bars()).toEqual(["40%"]);
  u.rerender(<SoundWave testID="dalga" source="c" name="c.wav" />);
  expect(bars()).toBeNull();
});

it("test kimliği verilmeden de dalga çizilir", async () => {
  mockRead.mockResolvedValue({ peaks: [1], seconds: 3 });
  render(<SoundWave source="blob:a" name="miyav.wav" />);
  await settle();
  expect(texts()).toEqual(["0:00", "miyav.wav", "0:03"]);
});
