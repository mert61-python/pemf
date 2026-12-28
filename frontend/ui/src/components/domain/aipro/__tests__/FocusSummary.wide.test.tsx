// Author: mertaygn, cglrgrkn
/**
 * Öneri penceresinin geniş yerleşimi (tasarım s. 89): kuyu haritası solda, doz sağda; "Yeniden hesapla" doz kutusunun yanında ve bir tane. Dar
 * pencerede alt alta, düğme altlıkta. Kuyu yazısı zeminin üstünde okunan renktedir.
 */
import { StyleSheet } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { textOf } from "@/components/ui/__tests__/textOf";
import { colors } from "@/theme/tokens";
import { AiSpecApprovalModal } from "../../AiSpecApprovalModal";
import { kuyuYaziRengi } from "../FocusSummary";

const kuyular = Array.from({ length: 24 }, (_, i) => ({ etiket: `${"ABCD"[Math.floor(i / 6)]}${(i % 6) + 1}`, px: [100 + 40 * (i % 6), 60 + 40 * Math.floor(i / 6)], mT: 0.5 + 0.01 * i, secili: i === 9 }));
const odak = { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.61, tavan_mT: 1.59, cevre_mT: 0.48, oran: 1.27, pay_yuzde: 7.4, kuyular, tavanlar: { TUM_PETRI: 1.4, KUYUCUK: { B4: 1.59, C2: 1.31 } } };
const SPECS = { organ_id: 9, duration_minutes: 5, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0.1, 0.3, 0, 0, 0.1, 0.2], P: [108, 0, 36, 0, 0, 72, 180], e_field: 0, model: "petri", target_label: "Kuyu B4" };
let pencere: jest.SpyInstance;
beforeEach(() => { pencere = jest.spyOn(require("react-native"), "useWindowDimensions"); });
afterEach(() => pencere.mockRestore());

const recompute = jest.fn();
const open = (width: number, over: Record<string, unknown> = {}) => {
  pencere.mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
  return render(
    <AiSpecApprovalModal
      visible specs={{ ...SPECS, odak: { ...odak, ...over } } as never} meta={{ reliability: 0.9, method: "aruco_pnp" }}
      onApprove={jest.fn()} onReject={jest.fn()} onDismiss={jest.fn()} onYenidenHesapla={recompute}
    />,
  );
};
const flat = (o: { props: { style?: unknown } }) => StyleSheet.flatten(o.props.style as never) as Record<string, unknown>;
type Node = ReturnType<typeof screen.getByTestId>;
/** Haritayı ve doz kutusunu birlikte tutan en yakın kap. */
const shared = () => {
  const up = (n: Node) => { const l: Node[] = []; for (let x: Node | null = n; x; x = x.parent) if (typeof x.type === "string") l.push(x); return l; };
  const dose = up(screen.getByTestId("odak-doz-girdi"));
  return flat(up(screen.getByTestId("odak-kuyu-haritasi")).find((n) => dose.includes(n))!);
};

it("geniş pencere: harita ile doz yan yana; dar pencerede alt alta", () => {
  open(1440);
  expect(shared().flexDirection).toBe("row");
  screen.unmount();
  open(390);
  expect(shared().flexDirection).toBeUndefined();
});

it("KRİTİK geniş pencere: 'Yeniden hesapla' bir tane; plan değişmeden kapalı, geçersiz dozda kapalı, geçerli dozda yeni dozu gönderir", async () => {
  open(1440);
  const button = () => screen.getByTestId("odak-yeniden-hesapla");
  expect(screen.getAllByTestId("odak-yeniden-hesapla")).toHaveLength(1);
  expect(button().props.accessibilityState.disabled).toBe(true);
  await act(async () => { fireEvent.changeText(screen.getByTestId("odak-doz-girdi"), "9"); });
  expect(button().props.accessibilityState.disabled).toBe(true);
  await act(async () => { fireEvent.changeText(screen.getByTestId("odak-doz-girdi"), "0,7"); });
  expect(button().props.accessibilityState.disabled).toBe(false);
  fireEvent.press(button());
  expect(recompute.mock.calls).toEqual([[0.7, "KUYUCUK", undefined, expect.anything()]]);
});

it("geniş pencerede de ayrıntılar açılır; sunucu tavan göndermediyse istenen doz tavansız yazar", () => {
  open(1440, { tavan_mT: undefined });
  expect(textOf(screen.getByTestId("odak-hedefte"))).toContain("istenen 0,60 mT");
  expect(textOf(screen.getByTestId("odak-hedefte"))).not.toContain("en çok");
  fireEvent.press(screen.getByTestId("ai-onay-ayrintilar-ac"));
  expect(textOf(screen.getByTestId("odak-doz-satiri"))).toContain("0,60");
});

it("harita yerleşimde ölçülen ene göre çizilir: dar kapta en sağdaki kuyu haritanın dışına çıkmaz", () => {
  open(1440);
  const map = screen.getByTestId("odak-kuyu-haritasi");
  const right = () => Math.max(...map.findAll((n: Node) => typeof n.type === "string" && typeof flat(n)?.left === "number").map((n: Node) => (flat(n).left as number) + (flat(n).width as number)));
  expect(right()).toBeGreaterThan(300);
  act(() => { fireEvent(map, "layout", { nativeEvent: { layout: { width: 300, height: 200, x: 0, y: 0 } } }); });
  expect(right()).toBeLessThanOrEqual(300);
});

it("kuyu yazısı: koyu zeminde açık, açık zeminde koyu", () => {
  expect([kuyuYaziRengi("#000000"), kuyuYaziRengi("#ffffff")]).toEqual([colors.text, colors.media]);
});

it("KRİTİK geniş pencere: haritadan başka kuyu seçilince 'Yeniden hesapla' o kuyuyu gönderir", () => {
  recompute.mockClear();
  open(1440);
  fireEvent.press(screen.getByTestId("odak-kuyu-C6"));
  fireEvent.press(screen.getByTestId("odak-yeniden-hesapla"));
  expect(recompute.mock.calls).toEqual([[0.6, "KUYUCUK", "C6", expect.anything()]]);
});
