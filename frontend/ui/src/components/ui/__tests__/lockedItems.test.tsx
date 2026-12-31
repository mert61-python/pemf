// Author: mertaygn, cglrgrkn
/** Kilitli öğeler: gri + kilit çizilir, basınca işini yapmaz nedenini söyler; bilgi geç gelince kendiliğinden kilitlenir. Durdurma kilitlenmez. */
import React from "react";
import { StyleSheet, Text } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { Lock, Wind } from "lucide-react-native";
import { ModuleList } from "@/components/ai/ModuleList";
import { Button } from "@/components/ui/Button";
import { ListRow } from "@/components/ui/ListRow";
import { MenuItem } from "@/components/ui/MenuPopup";
import { ModuleRequired } from "@/components/ui/ModuleRequired";
import { ShellNavButton } from "@/components/ui/ShellNavButton";
import { Tabs } from "@/components/ui/Tabs";
import { AccessContext, type AccessContextValue } from "@/context/AccessContext";
import type { LockedItem } from "@/hooks/useLock";
import { readAccess } from "@/services/accessInfo";
import { accessBody, lockOf } from "@/services/__tests__/accessBody";
import * as apiClient from "@/services/apiClient";
import { setToastHandler } from "@/services/toastBridge";
import { colors } from "@/theme/tokens";

let mockPhone = false;
jest.mock("@/hooks/useDesign", () => {
  const { getDesign } = jest.requireActual("@/theme/design");
  const design = () => getDesign({ phone: mockPhone, owner: false, large: false });
  return { useDesign: design, useDesignStyles: (factory: (d: unknown) => unknown) => factory(design()) };
});

const WHY = "Yara kapanma analizi kliniğinizde yok. Klinik yöneticinizle görüşün.";
const refreshIfStale = jest.fn();
const refresh = jest.fn(async () => undefined);
let reason = "clinic_not_licensed";
let publish: (locked: boolean) => void;
function Rights({ children }: { children: React.ReactNode }) {
  const [locked, setLocked] = React.useState(false);
  publish = setLocked;
  const view = readAccess(accessBody({ locks: locked ? { yara: lockOf("module_not_licensed", reason) } : {} }));
  const value: AccessContextValue = { on: true, view, failed: false, loading: false, refresh, refreshIfStale };
  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
}
const work = jest.fn();
const toast = jest.fn();
beforeEach(() => { mockPhone = false; reason = "clinic_not_licensed"; jest.clearAllMocks(); setToastHandler(toast); });
afterEach(() => { setToastHandler(null); jest.restoreAllMocks(); });

const wrapped = (draw: (locked: LockedItem | null) => React.ReactNode) => render(<Rights><ModuleRequired module="yara">{draw}</ModuleRequired></Rights>);

describe.each<[string, string, (l: LockedItem | null) => React.ReactNode]>([
  ["düğme", "Başlat", (l) => <Button label="Başlat" icon={<Wind />} locked={l} onPress={work} />],
  ["pasif düğme", "Başlat", (l) => <Button label="Başlat" disabled={!!l} disabledReason="Önce hasta seçin" locked={l} onPress={work} />],
  ["sekme", "Yara", (l) => <Tabs items={[{ key: "yara", label: "Yara", icon: <Wind />, locked: l }, { key: "b", label: "B" }]} value="b" onChange={work} />],
  ["menü satırı", "Yara", (l) => <MenuItem label="Yara" icon={Wind} locked={l} onPress={work} />],
  ["kenar çubuğu", "Yara", (l) => <ShellNavButton label="Yara" icon={Wind} place="sidebar" active={false} locked={l} onPress={work} testID="m" />],
  ["ray", "Yara", (l) => <ShellNavButton label="Yara" icon={Wind} place="rail" active={false} locked={l} onPress={work} testID="m" />],
  ["analiz kartı", "Yara", (l) => <ModuleList items={[{ id: "yara", label: "Yara", desc: "d", icon: Wind, locked: l }]} columns={3} hint="Açar" onOpen={work} />],
])("%s", (_name, label, draw) => {
  it("GEÇ GELEN BİLGİ: önce çalışır, bilgi gelince kilitlenir ve nedenini söyler, hak gelince yeniden çalışır", () => {
    const ui = wrapped(draw);
    fireEvent.press(ui.getByLabelText(label));
    expect(work).toHaveBeenCalledTimes(1);
    expect(ui.UNSAFE_queryAllByType(Lock)).toHaveLength(0);
    act(() => publish(true));
    const locked = ui.getByLabelText(`${label}, kilitli`);
    expect(ui.UNSAFE_queryAllByType(Lock)).toHaveLength(1);
    expect(locked.props.accessibilityHint).toBe(WHY);
    expect(locked.props.accessibilityState?.disabled).toBeFalsy();
    fireEvent.press(locked);
    expect(work).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(WHY, "info");
    expect(refreshIfStale).toHaveBeenCalledTimes(1);
    act(() => publish(false));
    fireEvent.press(ui.getByLabelText(label));
    expect(!!ui.queryByLabelText(`${label}, kilitli`)).toBe(false);
  });
  it("kilitliyken yazısı sönük", () => {
    const ui = wrapped(draw);
    act(() => publish(true));
    expect([colors.textSecondary, colors.textTertiary]).toContain(StyleSheet.flatten(ui.getByText(label).props.style).color);
  });
});

it("telefonda kart liste satırıdır; `opens` verilirse kilitliyken de açılır, verilmezse açılmaz", () => {
  mockPhone = true;
  const list = (l: LockedItem | null, opens: boolean) => <ModuleList items={[{ id: "yara", label: "Yara", desc: "d", icon: Wind, locked: l, opens }]} columns={1} hint="" onOpen={work} />;
  const closed = wrapped((l) => list(l, false));
  act(() => publish(true));
  fireEvent.press(closed.getByLabelText("Yara, kilitli"));
  expect([work.mock.calls.length, toast.mock.calls.length]).toEqual([0, 1]);
  closed.unmount();
  const readable = wrapped((l) => list(l, true));
  act(() => publish(true));
  expect(readable.UNSAFE_getAllByType(Lock)).toHaveLength(1);
  fireEvent.press(readable.getByLabelText("Yara, kilitli"));
  expect([work.mock.calls, toast.mock.calls.length]).toEqual([[["yara"]], 1]);
});

it("oksuz liste satırı da kilit gösterir", () => {
  const ui = render(<ListRow title="Yara" locked />);
  expect(ui.UNSAFE_getAllByType(Lock)).toHaveLength(1);
});

it.each(["urgent", "stops"] as const)("durduran düğme (%s) kilit verilse de durdurur", (kind) => {
  const ui = wrapped((l) => <Button label="Durdur" {...{ [kind]: true }} locked={l} onPress={work} />);
  act(() => publish(true));
  expect(ui.UNSAFE_queryAllByType(Lock)).toHaveLength(0);
  fireEvent.press(ui.getByLabelText("Durdur"));
  expect([work.mock.calls.length, toast.mock.calls.length]).toEqual([1, 0]);
});

it("iş sürerken kilit gelirse düğme süreni göstermeye devam eder", () => {
  const ui = wrapped((l) => <Button label="Analiz ediliyor" loading locked={l} onPress={work} />);
  act(() => publish(true));
  expect(ui.getByLabelText("Analiz ediliyor").props.accessibilityState).toMatchObject({ busy: true, disabled: true });
});

it("bildirim katmanı yoksa neden uygulama içi pencerede söylenir", () => {
  setToastHandler(null);
  const alert = jest.spyOn(apiClient, "platformAlert").mockImplementation(() => undefined);
  const ui = wrapped((l) => <Button label="Başlat" locked={l} onPress={work} />);
  act(() => publish(true));
  fireEvent.press(ui.getByLabelText("Başlat, kilitli"));
  expect(alert).toHaveBeenCalledWith("Kilitli", WHY);
});

it("hak okunamadıysa basış bilgiyi internetten yeniden ister", () => {
  reason = "unknown";
  const ui = wrapped((l) => <Button label="Başlat" locked={l} onPress={work} />);
  act(() => publish(true));
  fireEvent.press(ui.getByLabelText("Başlat, kilitli"));
  expect(toast).toHaveBeenCalledWith("Kullanım hakkınız okunamadı. İnternete bağlanıp yeniden deneyin.", "info");
  expect([refresh.mock.calls.length, refreshIfStale.mock.calls.length]).toEqual([1, 0]);
});

it("sağlayıcı yokken (kilit kapalı) sarılan öğe olduğu gibi çizilir", () => {
  const ui = render(<ModuleRequired module="yara" part="cell_scratch" permission="analysis.run">{(l) => <Text>{l ? "kilitli" : "açık"}</Text>}</ModuleRequired>);
  expect(ui.getByText("açık")).toBeTruthy();
});
