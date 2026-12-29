// Author: mertaygn, cglrgrkn
/** Ayar satırı ve küçük açıklama satırı (tasarım s. 64–70, 149–150). */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet, Text, View } from "react-native";
import { render, screen } from "@testing-library/react-native";
import { InfoLine } from "@/components/ui/InfoLine";
import { SettingRow } from "@/components/ui/SettingRow";
import { colors } from "@/theme/tokens";

const desktop = { width: 1707, height: 960, shellKind: "sidebar" as const };
const phone = { width: 390, height: 844, shellKind: "bottom" as const };
const flat = (style: unknown) => (StyleSheet.flatten(style as object) ?? {}) as Record<string, unknown>;
const Icon = (p: { color?: string; size?: number }) => <View testID="icon" {...(p as object)} />;
beforeEach(() => { mockWindow.now = desktop; });

describe("SettingRow", () => {
  const row = () => flat(screen.getByTestId("r").props.style);
  const show = (stack?: boolean, title: string | undefined = "Kabin", text: string | undefined = "Açıklama") => (
    <SettingRow stack={stack} title={title} text={text} testID="r"><Text>düğme</Text></SettingRow>
  );

  it("ad, açıklama ve sağda denetim; anahtar satırı telefonda da yan yanadır", () => {
    mockWindow.now = phone;
    render(show());
    expect([screen.getByText("Kabin"), screen.getByText("Açıklama"), screen.getByText("düğme")].length).toBe(3);
    expect(row().flexDirection).toBe("row");
    expect(row().minHeight as number).toBeGreaterThanOrEqual(44);
  });

  it("`stack`: telefonda denetim yazının altına iner, bilgisayarda yanında kalır ama sığmazsa sarar", () => {
    const u = render(show(true));
    expect([row().flexDirection, row().flexWrap]).toEqual(["row", "wrap"]);
    mockWindow.now = phone;
    u.rerender(show(true));
    expect([row().flexDirection, row().alignItems]).toEqual(["column", "stretch"]);
    // Yazı kendi yüksekliğini tutar; tutmazsa tarayıcıda düğme üstüne biner ("Farklı Bir Profile Geçiş Yap").
    const words = flat((screen.getByTestId("r").children[0] as unknown as { props: { style?: unknown } }).props.style);
    expect([words.flex, words.flexGrow, words.flexShrink, words.flexBasis]).toEqual([undefined, 0, 0, "auto"]);
  });

  it("verilmeyen ad ve açıklama boş satır bırakmaz", () => {
    render(<SettingRow testID="r"><Text>düğme</Text></SettingRow>);
    expect(screen.getByTestId("r").findAllByType(Text as never).length).toBe(1);
  });
});

describe("InfoLine", () => {
  it("bilgi gri, uyarı uyarı renginde; simge verilmezse bilgi simgesi, verilirse o", () => {
    const u = render(<InfoLine text="E-posta değişmez" testID="i" />);
    expect(flat(screen.getByTestId("i").props.style).color).toBe(colors.textSecondary);
    expect(screen.queryByTestId("icon")).toBeNull();
    u.rerender(<InfoLine warn icon={<Icon />} text="Kart yazılımı eski" testID="i" />);
    expect([flat(screen.getByTestId("i").props.style).color, screen.getByTestId("icon").props.color]).toEqual([colors.warn, colors.warn]);
  });
});
