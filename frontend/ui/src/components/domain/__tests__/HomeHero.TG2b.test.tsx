// Author: mertaygn, cglrgrkn
/** TG2b (tasarım s. 9, 11, 78, 141, 163) — Ana Ekran'ın büyük paneli: cihazın durumu, sıradaki iş, kabin; ayrıntı açıkken tek satır. */
import React from "react";
import { StyleSheet } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { HomeHero, type HomeHeroProps } from "@/components/domain/HomeHero";
import { colors } from "@/theme/tokens";

const base: HomeHeroProps = {
  summary: { tone: "iyi", title: "Cihaz hazır", detail: "7/7 bobin bağlı" }, offline: false, research: false,
  start: { hint: "ipucu", onPress: jest.fn(), explanation: "Hastayı kabine yerleştirin." },
  detailsOpen: false, onToggleDetails: jest.fn(), connected: [1, 2, 3, 4, 5, 6, 7], running: [], content: "cat",
};
const hero = (extra: Partial<HomeHeroProps> = {}) => <HomeHero {...base} {...extra} />;
type View = ReturnType<typeof render>;
const style = (u: View, id: string) => StyleSheet.flatten(u.getByTestId(id).props.style) as Record<string, unknown>;

let windowSize: jest.SpyInstance;
const setWindow = (width: number, height: number) => windowSize.mockReturnValue({ width, height, scale: 1, fontScale: 1 });
beforeEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- useWindowDimensions tembel getter: yalnız modül nesnesinde casuslanır
  windowSize = jest.spyOn(require("react-native"), "useWindowDimensions");
  setWindow(1920, 1080);
});
afterEach(() => windowSize.mockRestore());

const minHeight = (u: View) => Math.max(...[...JSON.stringify(u.toJSON()).matchAll(/"minHeight":(\d+)/g)].map((m) => Number(m[1])));

it("geniş: durum, başlık + açıklama, kabin yanda; panel pencerenin altına uzar, eninden uzun olmaz", () => {
  const u = render(hero());
  expect(u.getByRole("header").props.children).toBe("Yeni seans");
  expect(u.getByText("Hastayı kabine yerleştirin.")).toBeTruthy();
  expect(u.getByTestId("ana-cihaz-ozeti-alt").props.children).toBe("7/7 bobin bağlı");
  expect(u.getByTestId("cabin-cat")).toBeTruthy();
  expect(minHeight(u)).toBeGreaterThan(600);
  setWindow(1366, 500);
  expect(minHeight(render(hero()))).toBe(380);
  setWindow(1920, 1200);
  const [tall, narrow] = [minHeight(render(hero())), (setWindow(1920, 2400), minHeight(render(hero())))];
  expect(tall).toBeGreaterThan(900);
  expect(narrow).toBeGreaterThan(tall);
  expect(narrow).toBeLessThan(1180); // sol sütunun eni: 1920 − 232 menü − 2 × 24 kenar − 440 sağ sütun − 20 aralık
});

it("çok geniş ekranda (2560 × 1440, s. 169) panel ve kabin de büyür; dikey tablette panel içeriği kadar, liste ekranda kalır", () => {
  setWindow(2560, 1440);
  const large = render(hero());
  expect(minHeight(large)).toBeGreaterThan(1100);
  expect(style(large, "ana-kabin").maxWidth).toBe(837);
  setWindow(820, 1180);
  expect(minHeight(render(hero()))).toBe(380);
});

it("dar panelde (pencere 1000 px) yazı sütunu düğmenin adına yetecek kadar geniş kalır, kabin küçülür", () => {
  setWindow(1000, 960);
  const u = render(hero({ research: true }));
  type Node = { parent: Node | null; props: { style?: unknown } };
  const widths: number[] = [];
  for (let n = u.getByRole("header") as unknown as Node | null; n; n = n.parent) {
    const w = (StyleSheet.flatten(n.props.style as never) as { minWidth?: number } | undefined)?.minWidth;
    if (w !== undefined) widths.push(w);
  }
  expect(Math.max(...widths)).toBeGreaterThanOrEqual(176); // simge + "AI Pro'yu aç" + kenar payları tek satırda ~ 160 px
});

it("telefonda ayrıntı açıkken düğme satırı paylaşır ama adının altına daralmaz; seans sürerken yeri de çizilmez", () => {
  setWindow(320, 640);
  const u = render(hero({ research: true, detailsOpen: true }));
  const slots = (v: View) => [...JSON.stringify(v.toJSON()).matchAll(/"flex":1,"minWidth":([\d.]+)/g)].map((m) => Number(m[1]));
  expect(slots(u)).toHaveLength(1);
  expect(slots(u)[0]).toBeGreaterThanOrEqual(138);
  expect(u.getByTestId("ana-ayrinti")).toBeTruthy();
  expect(slots(render(hero({ start: undefined, detailsOpen: true })))).toEqual([]);
});

it("telefonda alt alta, başlık yok: düğmenin yazısı yeter; yan telefonda da çizilir", () => {
  setWindow(390, 844);
  const u = render(hero());
  expect(u.queryByText("Hastayı kabine yerleştirin.")).toBeNull();
  expect(u.getByTestId("ana-kabin")).toBeTruthy();
  setWindow(844, 390);
  expect(render(hero()).getByTestId("ana-yeni-seans")).toBeTruthy();
});

it("alçak pencerede (880 × 600) panel iki sütunun solundadır: kabin yazının altında ve küçük", () => {
  setWindow(880, 600);
  const u = render(hero());
  expect(u.queryByRole("header")).toBeNull();
  expect(style(u, "ana-kabin").maxWidth).toBe(300);
  setWindow(880, 700);
  const tall = render(hero());
  expect(tall.getByRole("header").props.children).toBe("Yeni seans");
  expect(style(tall, "ana-kabin").maxWidth).toBe(620);
});

it("araştırma: 'Yeni deney' ve AI Pro düğmesi", () => {
  const u = render(hero({ research: true, content: "plate" }));
  expect(u.getByRole("header").props.children).toBe("Yeni deney");
  expect(u.getByTestId("ana-yeni-deney").props.accessibilityHint).toBe("ipucu");
  expect(u.getByTestId("cabin-plate")).toBeTruthy();
});

it("KRİTİK: cihaz bağlı değilken düğme öne çıkmaz ama basılır; cihaz gelince döner", () => {
  const onPress = jest.fn();
  const start = { ...base.start!, onPress };
  const u = render(hero({ offline: true, start, summary: { tone: "uyari", title: "Cihaza bağlı değil", detail: "" } }));
  expect(style(u, "ana-yeni-seans").backgroundColor).not.toBe(colors.accent);
  expect(u.queryByTestId("ana-cihaz-ozeti-alt")).toBeNull();
  fireEvent.press(u.getByTestId("ana-yeni-seans"));
  expect(onPress).toHaveBeenCalledTimes(1);
  u.rerender(hero({ start }));
  expect(style(u, "ana-yeni-seans").backgroundColor).toBe(colors.accent);
});

it("durumun rengi: hazırken sade, uyarıda sarı, tehlikede okunur kırmızı", () => {
  const color = (tone: "iyi" | "uyari" | "tehlike") => style(render(hero({ summary: { tone, title: "x", detail: "" } })), "ana-cihaz-ozeti").color;
  expect([color("iyi"), color("uyari"), color("tehlike")]).toEqual([colors.text, colors.warn, colors.dangerText]);
});

it("ayrıntı açıkken ya da cihaz çalışırken tek satır: kabin yok; düğme kalır / cihaz çalışırken yoktur", () => {
  const onToggleDetails = jest.fn();
  const open = render(hero({ detailsOpen: true, onToggleDetails }));
  expect(open.queryByTestId("ana-kabin")).toBeNull();
  expect(open.getByTestId("ana-yeni-seans")).toBeTruthy();
  fireEvent.press(open.getByTestId("ana-ayrinti"));
  expect(onToggleDetails).toHaveBeenCalledTimes(1);
  const running = render(hero({ start: undefined, running: [1] }));
  expect(running.queryByTestId("ana-yeni-seans")).toBeNull();
  expect(running.queryByTestId("ana-kabin")).toBeNull();
  setWindow(390, 844);
  expect(render(hero({ detailsOpen: true })).getByTestId("ana-yeni-seans")).toBeTruthy();
});
