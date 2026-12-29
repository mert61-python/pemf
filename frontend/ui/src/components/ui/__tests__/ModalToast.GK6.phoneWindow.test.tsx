// Author: mertaygn, cglrgrkn
/**
 * GK6a YENİ-A4 (telefon uygulaması) — RN `Modal` ayrı penceredir: ileti uygulama kökünde kalırsa açık pencerenin karartmasının altındadır.
 * İleti tek yerde, en üstteki açık pencerede çizilir; pencere kapanınca köke döner. Basış almaz ve pencerenin ACİL DURDUR'undan önce çizilir
 * (çubuk üstte kalır). GERÇEK: ToastProvider, ScrollableModalCard, MenuPopup, ModalToast. SAHTE: ACİL DURDUR çubuğu.
 */
jest.mock("@/components/ui/ModalEmergencyStop", () => {
  const { Text } = jest.requireActual("react-native");
  return { ModalEmergencyStop: () => <Text testID="acil-durdur">ACİL DURDUR</Text> };
});
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen, within } from "@testing-library/react-native";
import { Modal, StyleSheet, Text } from "react-native";
import { MenuPopup } from "@/components/ui/MenuPopup";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";

let show: ReturnType<typeof useToast>["showToast"];
function Reader() { show = useToast().showToast; return null; }
const ILETI = "Raporlar klasörüne kaydedildi";
const Page = ({ detail, menu = false }: { detail: boolean; menu?: boolean }) => (
  <ToastProvider>
    <Reader />
    <ScrollableModalCard visible={detail} onRequestClose={() => {}} title="Seans Detayı" ownStop testID="detay"><Text>Gövde</Text></ScrollableModalCard>
    <MenuPopup visible={menu} onClose={() => {}} title="Menü" testID="menu"><Text>Satır</Text></MenuPopup>
  </ToastProvider>
);
/** İletinin içinde çizildiği pencerenin sırası (0: Seans Detayı, 1: Menü); kökte ise -1. İleti her zaman TEK yerdedir. */
const where = (): number => {
  const found = screen.getAllByText(ILETI);
  expect(found).toHaveLength(1);
  return screen.UNSAFE_getAllByType(Modal).findIndex((m) => within(m).queryByText(ILETI) !== null);
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("KRITIK: pencere açıkken ileti pencerede; menü üstüne açılınca menüde; kapandıkça bir alttakine, sonunda köke döner", () => {
  const u = render(<Page detail />);
  act(() => { show(ILETI, "success"); });
  expect(where()).toBe(0);
  u.rerender(<Page detail menu />);
  expect(where()).toBe(1);
  u.rerender(<Page detail />);
  expect(where()).toBe(0);
  u.rerender(<Page detail={false} />);
  expect(where()).toBe(-1);
});

test("KRITIK: ileti ekrandayken SONRADAN açılan pencere de onu gösterir; süresi dolunca pencereden de kalkar", () => {
  const u = render(<Page detail={false} />);
  act(() => { show(ILETI, "success"); });
  expect(where()).toBe(-1);
  u.rerender(<Page detail />);
  expect(where()).toBe(0);
  act(() => { jest.advanceTimersByTime(10_000); });
  expect(screen.queryByText(ILETI)).toBeNull();
  expect(screen.getByText("Gövde")).toBeTruthy();
});

test("KRITIK: penceredeki ileti basış almaz ve ACİL DURDUR çubuğundan ÖNCE çizilir", () => {
  render(<Page detail />);
  act(() => { show(ILETI, "error"); });
  type Node = ReturnType<typeof screen.getByText>;
  const chain: Node[] = [];
  for (let n: Node | null = screen.getByText(ILETI).parent; n && n.type !== Modal; n = n.parent) if (typeof n.type === "string") chain.push(n);
  const events = chain.map((n) => n.props.pointerEvents as string | undefined);
  expect(events).toContain("none");
  // İletiyi taşıyan tam genişlikteki kutu da boş yerinde basış almaz.
  const place = chain.find((n) => StyleSheet.flatten(n.props.style)?.position === "absolute")!;
  expect(place.props.pointerEvents).toBe("box-none");
  const texts = within(screen.UNSAFE_getAllByType(Modal)[0]).getAllByText(/./).map((n) => n.props.children as string);
  expect(texts.indexOf(ILETI)).toBeLessThan(texts.indexOf("ACİL DURDUR"));
  expect(texts).toContain("ACİL DURDUR");
});

test("sağlayıcı yokken pencere yine açılır", () => {
  render(<ScrollableModalCard visible onRequestClose={() => {}} title="Pencere"><Text>Gövde</Text></ScrollableModalCard>);
  expect(screen.getByText("Gövde")).toBeTruthy();
});

test("KAYNAK: uygulamadaki her <Modal> iletiyi gösterir ve ACİL DURDUR'dan önce çizer", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "__tests__" ? [] : files(p);
    return n.endsWith(".tsx") ? [p] : [];
  });
  const windows = files(join(__dirname, "../../..")).flatMap((p) =>
    [...readFileSync(p, "utf8").matchAll(/<Modal\s[\s\S]*?<\/Modal>/g)].map((m) => ({ file: p, jsx: m[0] })));
  expect(windows.length).toBeGreaterThanOrEqual(5);
  const missing = windows.filter(({ jsx }) => {
    const toast = jsx.indexOf("<ModalToast />");
    const stop = jsx.search(/<ModalEmergencyStop|\{overlay\}/);
    return toast < 0 || (stop >= 0 && stop < toast);
  });
  expect(missing.map((w) => w.file)).toEqual([]);
});
