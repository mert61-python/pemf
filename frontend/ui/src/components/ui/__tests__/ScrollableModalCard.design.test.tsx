// Author: mertaygn, cglrgrkn
/**
 * TG2a — pencere, yaprak ve onay sorusunun tasarımdaki hâli (s. 5, s. 18). Kaydırma ve sürükleyerek seçim: `ScrollableModalCard.L14`;
 * düğme renkleri ve eşit boy: `OnayPenceresi.TG3`.
 */
type Responsive = ReturnType<typeof import("@/hooks/useResponsive").useResponsive>;
const mockWindow: { now: Partial<Responsive> } = { now: {} };
jest.mock("@/hooks/useResponsive", () => ({ useResponsive: () => mockWindow.now }));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({
  ModalEmergencyStop: (p: { onHeight: (space: number) => void }) => {
    const { Text: T } = require("react-native");
    return <T testID="own-stop" onPress={() => p.onHeight(72)} onLongPress={() => p.onHeight(0)}>dur</T>;
  },
}));

import { Modal, Platform, StyleSheet, Text, View } from "react-native";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { ApprovalDialogProvider } from "@/components/ui/ApprovalDialogProvider";
import { ScrollableModalCard, type ScrollableModalCardProps } from "@/components/ui/ScrollableModalCard";
import { platformAlert, platformConfirm } from "@/services/apiClient";
import { setOnayIsleyici } from "@/services/okBridge";
import { colors } from "@/theme/tokens";

const desktop = { width: 1707, height: 960, shellKind: "sidebar" as const };
const phone = { width: 390, height: 844, shellKind: "bottom" as const };
const realOS = Platform.OS;
beforeEach(() => { mockWindow.now = desktop; });
afterEach(() => { (Platform as { OS: string }).OS = realOS; setOnayIsleyici(null); });
const flat = (style: unknown) => (StyleSheet.flatten(style as object) ?? {}) as Record<string, unknown>;
const Icon = (p: { color?: string; size?: number }) => <View testID="icon" {...(p as object)} />;
const show = (p: Partial<ScrollableModalCardProps> = {}) => (
  <ScrollableModalCard visible onRequestClose={() => {}} testID="w" {...p}><Text>gövde</Text></ScrollableModalCard>
);
const card = () => flat(screen.getByTestId("w").props.style);
const motionOf = () => screen.UNSAFE_getByType(Modal).props.animationType;

describe("Pencere · yaprak", () => {
  it("başlık ekran okuyucuya başlıktır; X yalnız `onClose` verilince çizilir ve kapatır", () => {
    const onClose = jest.fn();
    const u = render(show({ title: "Yedek parolası", icon: <Icon />, onClose }));
    expect(screen.getByRole("header").props.children).toBe("Yedek parolası");
    expect(screen.getByTestId("icon").props.color).toBe(colors.accent);
    fireEvent.press(screen.getByLabelText("Kapat"));
    expect(onClose).toHaveBeenCalledTimes(1);
    u.rerender(show({ title: "Hasta Sil", icon: <Icon />, tone: "danger" }));
    expect(screen.queryByLabelText("Kapat")).toBeNull();
    expect(screen.getByTestId("icon").props.color).toBe(colors.dangerText);
    u.rerender(show({ title: "Yalnız ad", onClose, testID: undefined }));
    expect(screen.queryByTestId("icon")).toBeNull();
    expect(screen.getByLabelText("Kapat")).toBeTruthy();
  });

  it("KRİTİK: eylem satırı kaydırılan gövdenin DIŞINDA; kart pencereyi aşmaz", () => {
    render(show({ title: "Doz", footer: <Text>Kaydet</Text> }));
    expect(within(screen.getByTestId("w-govde")).queryByText("Kaydet")).toBeNull();
    expect(screen.getByText("Kaydet")).toBeTruthy();
    expect(card().maxHeight as number).toBeLessThan(desktop.height);
    expect(card().maxWidth).toBe(520);
  });

  it("`animate` kapalıyken pencere geçişsiz açılır ve gizlenir (üstüne açılan soruyu örtmesin)", () => {
    const u = render(show());
    expect(motionOf()).toBe("fade");
    u.rerender(show({ animate: false, align: "bottom" }));
    expect(motionOf()).toBe("none");
  });

  it("`auto`: telefonda alttan açılan yaprak (tam en, alt köşeler düz), bilgisayarda ortada pencere", () => {
    const u = render(show({ align: "auto" }));
    expect([motionOf(), card().borderBottomLeftRadius]).toEqual(["fade", undefined]);
    mockWindow.now = phone;
    u.rerender(show({ align: "auto" }));
    expect([motionOf(), card().borderBottomLeftRadius]).toEqual(["slide", 0]);
    expect(flat(screen.getByTestId("w-perde").props.style)).toMatchObject({ justifyContent: "flex-end", paddingHorizontal: 0 });
    u.rerender(show());
    expect([motionOf(), card().borderBottomLeftRadius]).toEqual(["fade", undefined]);
    mockWindow.now = desktop;
    u.rerender(show({ align: "bottom", maxWidth: 700 }));
    expect([motionOf(), card().maxWidth]).toEqual(["slide", 700]);
  });
});

describe("Seans sürerken açılan pencere", () => {
  it("KRİTİK (Y221): HER pencere kendi ACİL DURDUR'unu taşır; çubuk görününce kart kısalır ve onun üstüne kayar, kaybolunca geri iner", () => {
    render(show());
    const before = card().maxHeight as number;
    const bottom = () => flat(screen.getByTestId("w-perde").props.style).paddingBottom;
    expect(bottom()).toBe(0);
    fireEvent.press(screen.getByTestId("own-stop"));
    expect([bottom(), card().maxHeight]).toEqual([72, before - 72]);
    fireEvent(screen.getByTestId("own-stop"), "longPress");
    expect([bottom(), card().maxHeight]).toEqual([0, before]);
  });
});

describe("Onay sorusu", () => {
  const ask = async (fn: () => unknown) => {
    (Platform as { OS: string }).OS = "web";
    render(<ApprovalDialogProvider><></></ApprovalDialogProvider>);
    await act(async () => { void fn(); });
  };
  const iconColor = () => screen.getByTestId("onay-penceresi").children[0] as unknown as { props: { color: string } };

  it("silme sorusu kırmızı simgeyle, öteki soru ve uyarı vurgu rengiyle açılır", async () => {
    let now = Date.now();
    const clock = jest.spyOn(Date, "now").mockImplementation(() => now);
    const cancel = async () => { now += 400; await act(async () => fireEvent.press(screen.getByTestId("onay-penceresi-vazgec"))); }; // H4T4: yerine geçen pencere 400 ms basış almaz
    await ask(() => platformConfirm("Hasta Sil", "Zeytin silinecek.", "Sil", { tehlikeli: true }));
    expect(iconColor().props.color).toBe(colors.dangerText);
    await cancel();
    await act(async () => { void platformConfirm("Kilidi aç", "Bobinler başlatılmaz."); });
    expect(iconColor().props.color).toBe(colors.accent);
    await cancel();
    await act(async () => { void platformConfirm("Geri yükle", "Veri değişir.", "Geri yükle", { tehlikeli: true }); });
    expect(iconColor().props.color).toBe(colors.dangerText);
    await cancel();
    await act(async () => { void platformAlert("Bilgi", "Kaydedildi."); });
    expect(iconColor().props.color).toBe(colors.accent);
    expect(screen.queryByTestId("onay-penceresi-vazgec")).toBeNull();
    clock.mockRestore();
  });

  it("düğmeler bilgisayarda sağda en az 136 px, telefonda yarı yarıya", async () => {
    await ask(() => platformConfirm("Hasta Sil", "Zeytin silinecek.", "Sil", { tehlikeli: true }));
    // Düğmeyi saran ilk kap (düğmenin kendi stilinde minHeight vardır).
    const slot = (id = "onay-penceresi-onay") => {
      let node = screen.getByTestId(id).parent;
      while (node && (!node.props.style || "minHeight" in flat(node.props.style))) node = node.parent;
      return flat(node?.props.style);
    };
    expect(slot()).toMatchObject({ minWidth: 136 });
    mockWindow.now = phone;
    screen.rerender(<ApprovalDialogProvider><></></ApprovalDialogProvider>);
    // 2.4.5 #24: yarı yarıya = iki düğme de aynı tabandan aynı oranda büyür; taban 0 değil ki uzun etiketli üçüncü düğme alt satıra insin.
    const [confirm, cancel] = [slot(), slot("onay-penceresi-vazgec")];
    expect(confirm.flexGrow).toBe(1);
    expect(confirm.flexBasis).toBeGreaterThan(0);
    expect([cancel.flexGrow, cancel.flexBasis]).toEqual([confirm.flexGrow, confirm.flexBasis]);
  });
});
