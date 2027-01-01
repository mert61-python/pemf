// Author: mertaygn, cglrgrkn
/**
 * 2.4.5 #4 — iPhone'da menüden seçilen işin penceresi hiç gelmiyordu: menü çift basış koruması için yarım saniye yerinde kalıyor, iOS o arada
 * istenen ikinci pencereyi sunmuyor, RN de yeniden denemiyor. İkinci pencere birincinin kapanışını bekler; Android ve web'de beklemez.
 *
 * SAHTE PENCERE iOS'un kuralını taşır (RN 0.85.3 … 0.88.2 `RCTModalHostViewComponentView.mm` › `ensurePresentedOnlyIfNeeded`): kök yalnız bir pencere sunar;
 * o doluyken istenen sunum düşer ve `_isPresented` yine YES olduğu için bir daha denenmez. Kapanış canlandırma sürer, bitince `onDismiss` gelir.
 */
const ANIMATION_MS = 400;
let mockLoseDismiss = false;
const mockRoot: { shown: object | null } = { shown: null };
jest.mock("react-native/Libraries/Modal/Modal", () => {
  const { useLayoutEffect, useRef, useState } = jest.requireActual("react");
  const ios = () => jest.requireActual("react-native").Platform.OS === "ios";
  function Modal({ visible = true, onDismiss, children }: { visible?: boolean; onDismiss?: () => void; children: unknown }) {
    const me = useRef({}).current;
    const [onScreen, setOnScreen] = useState(false);
    const dismissed = useRef(onDismiss);
    dismissed.current = onDismiss;
    useLayoutEffect(() => {
      if (!visible) return undefined;
      if (ios() && mockRoot.shown) return undefined; // düşen sunum
      mockRoot.shown = me;
      setOnScreen(true);
      return () => {
        setOnScreen(false);
        setTimeout(() => {
          mockRoot.shown = null;
          if (!mockLoseDismiss) dismissed.current?.();
        }, ios() ? 400 : 0);
      };
    }, [visible, me]);
    return onScreen ? children : null;
  }
  return { __esModule: true, default: Modal };
});
jest.mock("@/hooks/useWindowTurn", () => jest.requireActual("@/hooks/useWindowTurn")); // jest.setup beklemeyen sahtesini kurar
jest.mock("@/components/ui/ModalEmergencyStop", () => ({ ModalEmergencyStop: () => null }));
jest.mock("@/components/ui/ModalToast", () => ({ ModalToast: () => null }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react-native";
import React, { useState } from "react";
import { Platform, Text } from "react-native";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { MenuPopup } from "@/components/ui/MenuPopup";
import { ScrollableModalCard } from "@/components/ui/ScrollableModalCard";
import { TAP_GUARD_MS } from "@/hooks/useTapGuard";

/** Parmağın olayı: yeri ve ekrandaki parmaklar (`TapGuardLayer` okur). */
const FINGER = { target: null, nativeEvent: { touches: [{}], pageX: 10, pageY: 10 } };
const anchor = { current: null };
/** Adım adım: her adımın çizimi sonraki adımdan önce biter (tek `act` ara çizimleri sona biriktirir). */
const wait = (ms: number) => {
  for (let rest = ms; rest > 0; rest -= 10) act(() => { jest.advanceTimersByTime(Math.min(10, rest)); });
};
const press = (label: string) => {
  const target = screen.getByText(label);
  fireEvent(target, "touchStart", FINGER);
  fireEvent(target, "touchEnd", FINGER);
  fireEvent.press(target);
};
const Card = ({ open, close, text = "Seans notu" }: { open: boolean; close?: () => void; text?: string }) => (
  <ScrollableModalCard visible={open} onRequestClose={() => {}}><Text onPress={close}>{text}</Text></ScrollableModalCard>
);
/** Uygulamadaki gibi: önce menü, sonra seçilen işin kardeş penceresi; ağaçtaki sıra önemsiz. */
function Page({ windowFirst = false }: { windowFirst?: boolean }) {
  const [menu, setMenu] = useState(true);
  const [note, setNote] = useState(false);
  const card = <Card key="c" open={note} close={() => setNote(false)} />;
  const list = <ActionMenu key="m" visible={menu} onClose={() => setMenu(false)} anchor={anchor} title="Pamuk" items={[{ key: "n", label: "Not ekle", onPress: () => setNote(true) }]} />;
  return <>{windowFirst ? [card, list] : [list, card]}<Text onPress={() => setMenu(true)}>Menüyü aç</Text></>;
}

const os = Platform.OS;
let minute = 0;
beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(Date.now() + ++minute * 60_000);
  mockRoot.shown = null;
  mockLoseDismiss = false;
  Platform.OS = "ios";
});
afterEach(() => {
  cleanup();
  wait(1200); // sökülen açık pencere sonraki testi bekletmesin
  jest.useRealTimers();
  Platform.OS = os;
});

it.each([false, true])("KRİTİK: iPhone'da menüden açılan pencere menü kapanınca GELİR (pencere ağaçta önce: %s)", (windowFirst) => {
  render(<Page windowFirst={windowFirst} />);
  press("Not ekle");
  wait(TAP_GUARD_MS + ANIMATION_MS - 1);
  expect(screen.queryByText("Seans notu")).toBeNull();
  wait(1);
  expect(screen.getByText("Seans notu")).toBeTruthy();
  expect(screen.queryByText("Not ekle")).toBeNull();
});

it.each(["android", "web"] as const)("KARŞIT: %s'de pencere menünün kapanmasını beklemez", (platform) => {
  Platform.OS = platform;
  render(<Page />);
  press("Not ekle");
  expect(screen.getByText("Seans notu")).toBeTruthy();
  expect(screen.getByText("Not ekle")).toBeTruthy(); // menü çift basış için yerinde
});

it("KRİTİK: iPhone'da kapanış haberi hiç gelmezse de pencere kilitli kalmaz", () => {
  mockLoseDismiss = true;
  render(<Page />);
  press("Not ekle");
  wait(1200);
  expect(screen.getByText("Seans notu")).toBeTruthy();
});

it.each([
  ["basışsız kapanan", (open: boolean) => <Card open={open} text="Birinci" />],
  ["sökülen", (open: boolean) => (open ? <Card open text="Birinci" /> : null)],
  ["kabuk menüsü", (open: boolean) => <MenuPopup visible={open} onClose={() => {}} title="Birinci"><Text>a</Text></MenuPopup>],
])("KRİTİK: iPhone'da %s pencerenin ardından istenen de gelir", (_name, first) => {
  const u = render(<>{first(true)}<Card open={false} /></>);
  expect(screen.getByText("Birinci")).toBeTruthy();
  u.rerender(<>{first(false)}<Card open /></>);
  expect(screen.queryByText("Seans notu")).toBeNull();
  wait(1200);
  expect(screen.getByText("Seans notu")).toBeTruthy();
});

it("iPhone'da sırasını beklerken vazgeçilen pencere hiç açılmaz ve sonrakini bekletmez", () => {
  const u = render(<><Card open text="Birinci" /><Card open={false} /><Card open={false} text="Üçüncü" /></>);
  u.rerender(<><Card open={false} text="Birinci" /><Card open /><Card open={false} text="Üçüncü" /></>);
  wait(ANIMATION_MS - 1);
  u.rerender(<><Card open={false} text="Birinci" /><Card open={false} /><Card open={false} text="Üçüncü" /></>);
  wait(2000);
  expect(screen.queryByText("Seans notu")).toBeNull();
  u.rerender(<><Card open={false} text="Birinci" /><Card open={false} /><Card open text="Üçüncü" /></>);
  expect(screen.getByText("Üçüncü")).toBeTruthy();
});

it("KRİTİK: iPhone'da kabuk menüsünden seçilen pencere, çift basış koruması süren menünün kapanmasını bekler", () => {
  const Shell = () => {
    const [menu, setMenu] = useState(true);
    return <><MenuPopup visible={menu} onClose={() => {}} title="Daha fazla"><Text onPress={() => setMenu(false)}>Hesap</Text></MenuPopup><Card open={!menu} /></>;
  };
  render(<Shell />);
  press("Hesap");
  expect(screen.getByText("Hesap")).toBeTruthy(); // koruma: menü yerinde
  wait(TAP_GUARD_MS + ANIMATION_MS);
  expect(screen.getByText("Seans notu")).toBeTruthy();
});

it("KRİTİK: iPhone'da koruma sürerken yeniden açılıp sonra gerçekten kapanan pencerenin eski süresi ardındakini erken bırakmaz", () => {
  const Two = () => {
    const [first, setFirst] = useState(true);
    const [second, setSecond] = useState(false);
    return (
      <>
        <Card open={first} close={() => setFirst(false)} text="Birinci" /><Card open={second} />
        <Text onPress={() => setFirst(true)}>Yeniden</Text><Text onPress={() => { setFirst(false); setSecond(true); }}>Değiştir</Text>
      </>
    );
  };
  render(<Two />);
  press("Birinci");
  wait(100);
  fireEvent.press(screen.getByText("Yeniden"));
  wait(900); // ilk kapanışın 1200 ms'lik süresi 200 ms sonra dolacaktı
  expect(screen.getByText("Birinci")).toBeTruthy();
  fireEvent.press(screen.getByText("Değiştir"));
  wait(ANIMATION_MS);
  expect(screen.queryByText("Birinci")).toBeNull();
  expect(screen.getByText("Seans notu")).toBeTruthy();
});

it("iPhone'da hiç gösterilmeden vazgeçilen pencere ardından isteneni bekletmez", () => {
  const u = render(<><Card open text="Birinci" /><Card open={false} /><Card open={false} text="Üçüncü" /></>);
  u.rerender(<><Card open={false} text="Birinci" /><Card open /><Card open={false} text="Üçüncü" /></>);
  wait(100);
  u.rerender(<><Card open={false} text="Birinci" /><Card open={false} /><Card open text="Üçüncü" /></>);
  wait(ANIMATION_MS - 100);
  expect(screen.getByText("Üçüncü")).toBeTruthy();
});

it("KRİTİK: iPhone'da kapanıp hemen yeniden açılan pencere kendi kapanışını bekler; koruma sürerken açılan yerinde kalır", () => {
  render(<Page />);
  press("Not ekle");
  wait(TAP_GUARD_MS + ANIMATION_MS);
  press("Seans notu");
  wait(100); // koruma sürüyor: menü istenir, not penceresi hâlâ yerinde
  press("Menüyü aç");
  expect(screen.queryByText("Not ekle")).toBeNull();
  wait(1200);
  expect(screen.getByText("Not ekle")).toBeTruthy();
  const u = render(<Card open text="Tek" />);
  mockRoot.shown = null;
  u.rerender(<Card open={false} text="Tek" />);
  u.rerender(<Card open text="Tek" />);
  wait(1200);
  expect(screen.getByText("Tek")).toBeTruthy();
});
