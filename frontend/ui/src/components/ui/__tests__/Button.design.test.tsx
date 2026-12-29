// Author: mertaygn, cglrgrkn
/**
 * TG2a — düğmenin tasarımdaki hâli (s. 5): asıl düğme sarı + koyu yazı, kapalı düğme SOLUK değil okunur gri ve nedeni yanında, simge düğmenin
 * kendi renginde. Çift dokunma ve etiket sarma: `Button.test.tsx`.
 */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));

import { StyleSheet, View } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Button, BUTTON_TEXT_COLOR, type ButtonVariant } from "@/components/ui/Button";
import { colors } from "@/theme/tokens";

const desktop = { width: 1707, height: 960, shellKind: "sidebar" as const };
beforeEach(() => { mockWindow.now = desktop; });
const flat = (style: unknown) => StyleSheet.flatten(style as object) as Record<string, unknown>;
const box = () => flat(screen.getByRole("button").props.style);
const Icon = (p: { color?: string; size?: number }) => <View testID="icon" {...(p as object)} />;

it.each<[ButtonVariant, string | undefined, string, string]>([
  ["primary", colors.accent, colors.accent, colors.onAccent],
  ["secondary", undefined, colors.controlLine, colors.text],
  ["ghost", undefined, "transparent", colors.text],
  ["link", undefined, "transparent", colors.accent],
  ["danger", colors.stop, colors.stop, colors.onStop],
  ["dangerOutline", undefined, colors.dangerLine, colors.dangerText],
])("%s: zemin %s, kenar %s, yazı ve simge %s", (variant, background, border, text) => {
  render(<Button label="Kaydet" variant={variant} icon={<Icon color="#FFFFFF" size={16} />} />);
  expect([box().backgroundColor, box().borderColor]).toEqual([background, border]);
  expect(flat(screen.getByText("Kaydet").props.style).color).toBe(text);
  expect(BUTTON_TEXT_COLOR[variant]).toBe(text);
  // Ekranlar düğmeye beyaz simge veriyordu: sarı zeminde okunmaz → renk ve boy düğmeden gelir.
  expect([screen.getByTestId("icon").props.color, screen.getByTestId("icon").props.size]).toEqual([text, 19]);
});

it("uzun adlı düğme kabından taşmaz: en çok kabın eninde, adı alt satıra iner", () => {
  render(<Button label="Örnek gözlem notu ekle (isteğe bağlı)" variant="secondary" />);
  expect(box().maxWidth).toBe("100%");
  expect(screen.getByText("Örnek gözlem notu ekle (isteğe bağlı)").props.numberOfLines).toBe(3); // jest'te yazı 2,0 kat
});

it("KRİTİK: kapalı düğme soluklaşmaz — gri zemin + okunur yazı; çerçevesiz türler zeminsiz kalır", () => {
  const u = render(<Button label="Bu ayarı kaydet" disabled />);
  expect(box()).toMatchObject({ backgroundColor: colors.surfaceAlt, borderColor: colors.line });
  expect(box().opacity).toBeUndefined();
  expect(flat(screen.getByText("Bu ayarı kaydet").props.style).color).toBe(colors.textSecondary);
  u.rerender(<Button label="Bu ayarı kaydet" variant="link" disabled />);
  expect(box().backgroundColor).toBeUndefined();
});

it("KRİTİK: kapalı düğmenin nedeni yanında yazar ve ekran okuyucuya gider; düğme açılınca kalkar", () => {
  const u = render(<Button label="Seans başlat" disabled disabledReason="Önce hasta seçin" />);
  expect(screen.getByText("Önce hasta seçin")).toBeTruthy();
  expect(screen.getByRole("button").props.accessibilityHint).toBe("Önce hasta seçin");
  u.rerender(<Button label="Seans başlat" disabledReason="Önce hasta seçin" />);
  expect(screen.queryByText("Önce hasta seçin")).toBeNull();
  expect(screen.getByRole("button").props.accessibilityHint).toBeUndefined();
});

it("`accessibilityHint` basınca ne olacağını okutur; kapalı düğmede yerini neden alır", () => {
  const hint = () => screen.getByRole("button").props.accessibilityHint;
  const u = render(<Button label="Sayımı iptal et" accessibilityHint="Seans başlamaz" />);
  expect(hint()).toBe("Seans başlamaz");
  u.rerender(<Button label="Sayımı iptal et" accessibilityHint="Seans başlamaz" disabled disabledReason="Seans sürüyor" />);
  expect(hint()).toBe("Seans sürüyor");
  u.rerender(<Button label="Sayımı iptal et" accessibilityHint="Seans başlamaz" disabled />);
  expect(hint()).toBe("Seans başlamaz");
});

it("yüklenirken kendi rengini korur, basılmaz, meşgul olduğunu bildirir ve simge yerine gösterge döner", () => {
  const onPress = jest.fn();
  render(<Button label="Kaydet" loading onPress={onPress} icon={<Icon />} />);
  fireEvent.press(screen.getByRole("button"));
  expect(onPress).not.toHaveBeenCalled();
  expect(box().backgroundColor).toBe(colors.accent);
  expect(screen.getByRole("button").props.accessibilityState).toEqual({ disabled: true, busy: true });
  expect(screen.queryByTestId("icon")).toBeNull();
});

it("yükseklik: asıl düğme 52, ötekiler 44 (telefonda 54 / 48); `sm` her türde 44, `lg` her türde 52; `block` ve `grow` yalnız genişliği değiştirir", () => {
  const h = (el: React.ReactElement) => { const u = render(el); const s = box(); u.unmount(); return s; };
  expect(h(<Button label="a" />).minHeight).toBe(52);
  expect(h(<Button label="a" variant="secondary" />).minHeight).toBe(44);
  expect(h(<Button label="a" size="sm" />).minHeight).toBe(44);
  expect(h(<Button label="a" variant="danger" size="lg" />).minHeight).toBe(52);
  expect(h(<Button label="a" block />)).toMatchObject({ width: "100%", minHeight: 52 });
  expect(h(<Button label="a" grow />)).toMatchObject({ flex: 1, minHeight: 52 });
  mockWindow.now = { width: 384, height: 823, shellKind: "bottom" };
  expect([h(<Button label="a" />).minHeight, h(<Button label="a" variant="secondary" />).minHeight]).toEqual([54, 48]);
});

it("açılır düğme açık / kapalı olduğunu ekran okuyucuya söyler; açılır olmayan düğme söylemez", () => {
  const u = render(<Button label="Ayrıntılı ölçüm" variant="link" expanded={false} />);
  expect(screen.getByRole("button").props.accessibilityState.expanded).toBe(false);
  u.rerender(<Button label="Ayrıntılı ölçüm" variant="link" expanded />);
  expect(screen.getByRole("button").props.accessibilityState.expanded).toBe(true);
  u.rerender(<Button label="Kaydet" />);
  expect(screen.getByRole("button").props.accessibilityState.expanded).toBeUndefined();
});

it("metin simge olarak verilirse olduğu gibi çizilir (rengi değiştirilecek öğe yok)", () => {
  render(<Button label="Kaydet" icon={"" + "✓"} accessibilityLabel="Ayarı kaydet" testID="kaydet" />);
  expect(screen.getByTestId("kaydet").props.accessibilityLabel).toBe("Ayarı kaydet");
});

it("pencere altındaki 'Vazgeç' kısa yazısı yüzünden daralmaz; simgeli ya da küçük düğme içeriği kadar", () => {
  const width = (props: Partial<React.ComponentProps<typeof Button>>) => {
    const u = render(<Button label="Vazgeç" variant="secondary" {...props} />);
    const { minWidth } = box();
    u.unmount();
    return minWidth;
  };
  expect([width({ size: "lg" }), width({ size: "lg", icon: <Icon /> }), width({}), width({ size: "lg", variant: "ghost" })]).toEqual([120, 52, 44, 52]);
});

it("aç / kapa bağlantısının oku altındaki alanla hizalı; uzun bağlantı iki satıra inince sola dayalı (ortalı değil)", () => {
  const align = () => flat(screen.getByText("Gelişmiş").props.style).textAlign;
  const u = render(<Button label="Gelişmiş" variant="link" expanded={false} />);
  expect(box()).toMatchObject({ paddingLeft: 0, borderLeftWidth: 0 });
  // YENİ-B21: eksi kenar boşluğu, sarabilen kapta (panel başlığı) düğmeyi kendi yazısından 9 px dar bırakıyordu.
  expect([box().marginLeft, box().marginHorizontal]).toEqual([undefined, undefined]);
  expect(align()).toBe("left");
  u.rerender(<Button label="Gelişmiş" variant="link" />);
  expect([box().paddingLeft, align()]).toEqual([undefined, "left"]);
  u.rerender(<Button label="Gelişmiş" expanded />);
  expect([box().paddingLeft, align()]).toEqual([undefined, "center"]);
});
