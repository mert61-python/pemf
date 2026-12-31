// Author: mertaygn, cglrgrkn
/** Simge düğmesi, menü satırı, araç çubuğu, soru kartı ve seçim çubuğu: kapalıyken gizlenmez, basınca nedenini söyler (2.4.5 · Y839). */
import React from "react";
import { StyleSheet } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import { Lock, Pencil, Plus, Trash2 } from "lucide-react-native";
import { QuestionCards } from "@/components/ai/QuestionCards";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { IconButton } from "@/components/ui/IconButton";
import { ToolbarButton } from "@/components/ui/ListToolbar";
import { SelectBar } from "@/components/ui/SelectBar";
import { Tabs } from "@/components/ui/Tabs";
import { give, Rights } from "@/context/__tests__/accessRig";
import { useLock, type LockedItem } from "@/hooks/useLock";
import { setToastHandler } from "@/services/toastBridge";
import { colors } from "@/theme/tokens";

let mockCompact = false;
jest.mock("@/hooks/useResponsive", () => ({
  useResponsive: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require("@/hooks/__tests__/responsiveMock");
    return mockCompact ? m.sahteTelefon() : m.sahteMasaustu();
  },
}));
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));

const WHY = "Klinikteki rolünüz bu işlemi kapsamıyor. Bu işlem şu rollere açık: Klinik yöneticisi, Veteriner.";
const work = jest.fn();
const close = jest.fn();
const toast = jest.fn();
function Asks({ children }: { children: (l: LockedItem | null) => React.ReactNode }) { return children(useLock()({ permission: "record.delete" })); }
const draw = (child: (l: LockedItem | null) => React.ReactNode) => render(<Rights><Asks>{child}</Asks></Rights>);
const locks = (u: ReturnType<typeof render>) => u.UNSAFE_queryAllByType(Lock).length;
beforeEach(() => { mockCompact = false; jest.clearAllMocks(); setToastHandler(toast); });
afterEach(() => setToastHandler(null));

const icon = <Pencil />;
const anchor = { current: null };
describe.each<[string, boolean, (l: LockedItem | null) => React.ReactNode]>([
  ["simge düğmesi", false, (l) => <IconButton label="Sil" onPress={work} locked={l}>{icon}</IconButton>],
  ["araç çubuğu düğmesi", false, (l) => <ToolbarButton label="Sil" icon={icon} primary onPress={work} locked={l} />],
  ["telefonda araç çubuğu düğmesi", true, (l) => <ToolbarButton label="Sil" icon={icon} primary onPress={work} locked={l} />],
  ["menü satırı", false, (l) => <ActionMenu visible title="İşlemler" anchor={anchor} onClose={close} items={[{ key: "a", label: "Sil", icon, danger: true, locked: l, onPress: work }]} />],
  ["simgesiz menü satırı", false, (l) => <ActionMenu visible title="İşlemler" anchor={anchor} onClose={close} items={[{ key: "a", label: "Sil", locked: l, onPress: work }]} />],
])("%s", (_name, compact, child) => {
  it("GEÇ GELEN BİLGİ: rol yetmeyince kilit çizilir, basış nedeni söyler; yetince yeniden çalışır", () => {
    mockCompact = compact;
    const u = draw(child);
    fireEvent.press(u.getByLabelText("Sil"));
    expect([work.mock.calls.length, locks(u)]).toEqual([1, 0]);
    give({ role: "technician" });
    const button = u.getByLabelText("Sil, kilitli");
    expect([locks(u), button.props.accessibilityHint]).toEqual([1, WHY]);
    fireEvent.press(button);
    expect([work.mock.calls.length, toast.mock.calls]).toEqual([1, [[WHY, "info"]]]);
    give({ role: "veterinarian" });
    expect([!!u.queryByLabelText("Sil, kilitli"), locks(u)]).toEqual([false, 0]);
  });
});

it("kilitli simge düğmesi ne yaptığını hâlâ gösterir: kendi simgesi soluk, kilit köşede", () => {
  const u = draw((l) => <IconButton label="Sil" accessibilityHint="Kaydı siler" onPress={work} locked={l}>{icon}</IconButton>);
  expect(u.getByLabelText("Sil").props.accessibilityHint).toBe("Kaydı siler");
  give({ role: "technician" });
  expect(u.UNSAFE_getAllByType(Pencil)).toHaveLength(1);
  const faded = u.UNSAFE_getByType(Pencil).parent;
  expect(StyleSheet.flatten(faded!.props.style).opacity).toBeLessThan(0.6);
});

it("durduran simge düğmesi kilit verilse de durdurur", () => {
  const u = draw((l) => <IconButton label="Durdur" stops onPress={work} locked={l}>{icon}</IconButton>);
  give({ role: "technician" });
  expect(locks(u)).toBe(0);
  fireEvent.press(u.getByLabelText("Durdur"));
  expect([work.mock.calls.length, toast.mock.calls.length]).toEqual([1, 0]);
});

it("telefonda kilitli ana düğme sarı dolgusunu bırakır, simgesi yazı renginde kalır", () => {
  mockCompact = true;
  const u = draw((l) => <ToolbarButton label="Yeni" icon={<Plus />} primary onPress={work} locked={l} />);
  const look = (label: string) => [StyleSheet.flatten(u.getByLabelText(label).props.style).backgroundColor, u.UNSAFE_getByType(Plus).props.color];
  expect(look("Yeni")).toEqual([colors.accent, colors.onAccent]);
  give({ role: "technician" });
  expect(look("Yeni, kilitli")[0]).not.toBe(colors.accent);
  expect(look("Yeni, kilitli")[1]).toBe(colors.text);
});

it("menüde kilitli satır menüyü kapatıp nedeni söyler; kırmızısı söner, komşu satır çalışır", () => {
  const other = jest.fn();
  const u = draw((l) => <ActionMenu visible title="İşlemler" anchor={anchor} onClose={close} items={[
    { key: "a", label: "Sil", icon: <Trash2 />, danger: true, locked: l, onPress: work }, { key: "b", label: "Not", onPress: other },
  ]} />);
  expect(StyleSheet.flatten(u.getByText("Sil").props.style).color).toBe(colors.dangerText);
  give({ role: "technician" });
  expect(StyleSheet.flatten(u.getByText("Sil").props.style).color).toBe(colors.textTertiary);
  expect(u.UNSAFE_getByType(Lock).props.color).toBe(colors.textTertiary);
  fireEvent.press(u.getByLabelText("Sil, kilitli"));
  expect([close.mock.calls.length, work.mock.calls.length, toast.mock.calls.length]).toEqual([1, 0, 1]);
  fireEvent.press(u.getByLabelText("Not"));
  expect([close.mock.calls.length, other.mock.calls.length]).toEqual([2, 1]);
});

it.each([["bilgisayar", false], ["telefon", true]])("hayvan sahibinin kapalı sorusu kilitli görünür ama açılır (%s): nedeni ve eski sonuçlar içindedir", (_n, compact) => {
  mockCompact = compact;
  const u = draw((l) => <QuestionCards label="Sorular" value="yuz" onChange={work} items={[
    { key: "yuz", label: "Ağrısı var mı?", shortLabel: "Ağrı", icon: Pencil, locked: l, testID: "yuz" }, { key: "ses", label: "Ne diyor?", shortLabel: "Ses", icon: Plus, testID: "ses" },
  ]} />);
  expect([locks(u), u.UNSAFE_getByType(Pencil).props.color]).toEqual([0, colors.accent]);
  give({ role: "technician" });
  const card = u.getByLabelText("Ağrısı var mı?, kilitli");
  expect([locks(u), card.props.accessibilityHint]).toEqual([1, WHY]);
  expect(u.UNSAFE_getByType(Lock).props.color).toBe(colors.textTertiary);
  expect(StyleSheet.flatten(within(card).getByText(compact ? "Ağrı" : "Ağrısı var mı?").props.style).color).toBe(colors.textSecondary);
  fireEvent.press(card);
  expect([work.mock.calls, toast.mock.calls.length]).toEqual([[["yuz"]], 0]);
  expect(u.getByLabelText("Ne diyor?")).toBeTruthy();
});

it("`opens` sekmesi kilitli görünür ama açılır (eski sonuçlar, süren iş)", () => {
  const u = draw((l) => <Tabs value="b" onChange={work} items={[{ key: "a", label: "AI Pro", locked: l, opens: true }, { key: "b", label: "B" }]} />);
  give({ role: "technician" });
  expect(locks(u)).toBe(1);
  fireEvent.press(u.getByLabelText("AI Pro, kilitli"));
  expect([work.mock.calls, toast.mock.calls.length]).toEqual([[["a"]], 0]);
});

it("seçim çubuğunda yalnız silme kilitlenir; seçim ve vazgeçme çalışır", () => {
  const [select, cancel] = [jest.fn(), jest.fn()];
  const u = draw(() => <SelectBar testID="secim" seciliSayi={2} hepsiSecili={false} onTumunuSec={select} onTemizle={cancel} onSil={work} onVazgec={cancel} />);
  give({ role: "technician" });
  fireEvent.press(u.getByTestId("secim-sil"));
  expect([work.mock.calls.length, toast.mock.calls]).toEqual([0, [[WHY, "info"]]]);
  fireEvent.press(u.getByTestId("secim-tumunu"));
  fireEvent.press(u.getByTestId("secim-vazgec"));
  expect([select.mock.calls.length, cancel.mock.calls.length, toast.mock.calls.length]).toEqual([1, 1, 1]);
  give({ role: "veterinarian" });
  fireEvent.press(u.getByTestId("secim-sil"));
  expect(work).toHaveBeenCalledTimes(1);
});
