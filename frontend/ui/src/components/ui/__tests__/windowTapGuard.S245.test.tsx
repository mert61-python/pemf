// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 çift basış sınıfı — pencere basışla hemen kapanınca çift basışın ikincisi altındaki sekmeye / sayfaya düşüyordu. Ortak pencereler
 * basıştan `TAP_GUARD_MS` sonra kapanır, o arada basış almaz; basışsız kapanış (sürüş başladı, kimlik değişti) beklemez, ACİL DURDUR
 * hiçbir zaman bu katmana girmez.
 */
const mockStop = jest.fn();
jest.mock("@/components/ui/ModalEmergencyStop", () => {
  const { Pressable } = jest.requireActual("react-native");
  return { ModalEmergencyStop: () => <Pressable testID="stop" onPress={mockStop} /> };
});
jest.mock("@/components/ui/ModalToast", () => ({ ModalToast: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React, { useState } from "react";
import { Modal, Text, View } from "react-native";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/Button";
import { MenuPopup } from "@/components/ui/MenuPopup";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TapGuardLayer } from "@/components/ui/TapGuardLayer";
import { closeAfterTapGuard, TAP_GUARD_MS, useHeldAfterPress } from "@/hooks/useTapGuard";

/** Parmağın olayı: yeri ve ekrandaki parmaklar (`TapGuardLayer` okur). */
const FINGER = { target: null, nativeEvent: { touches: [{}], pageX: 10, pageY: 10 } };
const anchor = { current: null };
const pressed = jest.fn();
/** Penceredeki tek düğme: kapatır. Kapanırken içerik değişir (`open` yanlış → "boş"): bekleyen pencere eski içeriğini göstermeli. */
const WINDOWS: [string, (open: boolean, close: () => void) => React.ReactElement][] = [
  ["ScrollableModalCard", (open, close) => (
    <ScrollableModalCard visible={open} onRequestClose={close} footer={<Button label="Kapat" onPress={close} testID="kapat" />}><Text>{open ? "dolu" : "boş"}</Text></ScrollableModalCard>
  )],
  ["MenuPopup", (open, close) => (
    <MenuPopup visible={open} onClose={close} title="a"><Text>{open ? "dolu" : "boş"}</Text><Button label="Kapat" onPress={close} testID="kapat" /></MenuPopup>
  )],
  ["ActionMenu", (open, close) => (
    <ActionMenu visible={open} onClose={close} anchor={anchor} title="a" items={[{ key: "k", label: open ? "dolu" : "boş", onPress: () => {}, testID: "kapat" }]} />
  )],
];
let setOpen: (open: boolean) => void;
function Host({ draw }: { draw: (typeof WINDOWS)[number][1] }) {
  const [open, set] = useState(true);
  setOpen = set;
  return draw(open, () => { pressed(); set(false); });
}
/** Parmak: dokun, kaldır, basış. */
const tap = (testID: string) => {
  const target = screen.getByTestId(testID);
  fireEvent(target, "touchStart", FINGER);
  fireEvent(target, "touchEnd", FINGER);
  fireEvent.press(target);
};
const wait = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

let minute = 0;
beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(Date.now() + ++minute * 60_000); jest.clearAllMocks(); });
afterEach(() => jest.useRealTimers());

describe.each(WINDOWS)("%s", (_name, draw) => {
  it("KRİTİK: basışla kapanınca TAP_GUARD_MS dolana dek yerinde ve içeriği değişmeden kalır, ikinci basışı yutar", () => {
    render(<Host draw={draw} />);
    tap("kapat");
    expect(screen.getByText("dolu")).toBeTruthy();
    fireEvent.press(screen.getByTestId("kapat"));
    expect(pressed).toHaveBeenCalledTimes(1);
    wait(TAP_GUARD_MS - 1);
    expect(screen.queryByText("dolu")).toBeTruthy();
    wait(1);
    expect(screen.queryByTestId("kapat")).toBeNull();
  });

  it("KRİTİK (GB-3): beklerken içindekiler basış almaz ama katmanın kendisi dokunuşu görür (arkadaki ACİL DURDUR'a iletir)", () => {
    render(<Host draw={draw} />);
    const layer = () => screen.UNSAFE_getByType(TapGuardLayer).findByType(View).props.pointerEvents;
    expect(layer()).toBe("auto");
    tap("kapat");
    expect(layer()).toBe("box-only");
  });

  it("KRİTİK: beklerken pencerenin ACİL DURDUR'u basılır", () => {
    render(<Host draw={draw} />);
    tap("kapat");
    fireEvent.press(screen.getByTestId("stop"));
    expect(mockStop).toHaveBeenCalledTimes(1);
  });

  it("KRİTİK: basışsız kapanış ve süresi dolmuş basış beklemez", () => {
    render(<Host draw={draw} />);
    fireEvent(screen.getByTestId("kapat"), "touchEnd", FINGER);
    wait(TAP_GUARD_MS);
    act(() => setOpen(false));
    expect(screen.queryByTestId("kapat")).toBeNull();
  });

  it("KRİTİK (İNC K-2): Esc / geri tuşu açık pencereyi kapatır; beklerken kapatma işini ikinci kez çalıştırmaz", () => {
    render(<Host draw={draw} />);
    const back = () => act(() => { screen.UNSAFE_getByType(Modal).props.onRequestClose?.(); });
    tap("kapat");
    back();
    expect(pressed).toHaveBeenCalledTimes(1);
    act(() => setOpen(true));
    back();
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  it("KRİTİK (YT-27): geri tuşuyla kapanan pencere de TAP_GUARD_MS dolana dek yerindedir; o sırada ACİL DURDUR'u basılır", () => {
    render(<Host draw={draw} />);
    act(() => { screen.UNSAFE_getByType(Modal).props.onRequestClose(); });
    wait(TAP_GUARD_MS - 1);
    fireEvent.press(screen.getByTestId("stop"));
    expect(mockStop).toHaveBeenCalledTimes(1);
    wait(1);
    expect(screen.queryByTestId("kapat")).toBeNull();
  });

  it("beklerken yeniden açılırsa açık kalır", () => {
    render(<Host draw={draw} />);
    tap("kapat");
    act(() => setOpen(true));
    wait(2 * TAP_GUARD_MS);
    expect(screen.getByText("dolu")).toBeTruthy();
  });
});

it("KRİTİK: yalnız soru varken takılan pencere de basıştan sonra bekler (`useHeldAfterPress`), sonra sökülür", () => {
  let clear: () => void = () => {};
  const Asker = () => {
    const [question, setQuestion] = useState<string | null>("soru");
    const shown = useHeldAfterPress(question);
    clear = () => setQuestion(null);
    return shown === null ? null : (
      <ScrollableModalCard visible={question !== null} onRequestClose={clear}><Text testID="soru" onPress={clear}>{shown}</Text></ScrollableModalCard>
    );
  };
  render(<Asker />);
  tap("soru");
  expect(screen.getByText("soru")).toBeTruthy();
  wait(TAP_GUARD_MS);
  expect(screen.queryByText("soru")).toBeNull();
});

it("closeAfterTapGuard: dönen işlev bekleyen kapanışı iptal eder", () => {
  const close = jest.fn();
  closeAfterTapGuard(Date.now(), close)();
  wait(TAP_GUARD_MS);
  expect(close).not.toHaveBeenCalled();
  closeAfterTapGuard(Date.now() - TAP_GUARD_MS, close)();
  expect(close).toHaveBeenCalledTimes(1);
});
