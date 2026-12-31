// Author: mertaygn, cglrgrkn
/**
 * C15 (Y792): durdurma düğmeleri kaydolur, kabuk Android'de kayan sayfadaki ilk dokunuşta onları bulur. Basış yolunun kendisi değişmez.
 * 2.4.5: iPhone'da da kaydolur, başka parmak ekrandayken ikinci parmakla basılsın diye (`secondFingerStop`).
 */
import React from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { pressStopAt } from "@/components/ui/coastingStopTap";
import { useStopPress } from "@/hooks/useStopPress";

const os = Platform.OS;
beforeEach(() => {
  Platform.OS = "android";
  jest.spyOn((View as unknown as { prototype: { measure: () => void } }).prototype, "measure").mockImplementation(((cb: (...n: number[]) => void) => cb(0, 0, 200, 48, 0, 400)) as never);
});
afterEach(() => { Platform.OS = os; jest.restoreAllMocks(); });

function Stop({ onPress, enabled, own }: { onPress: () => void; enabled?: boolean; own?: React.RefObject<View | null> }) {
  const press = useStopPress(onPress, enabled, own);
  return <TouchableOpacity ref={own} {...press} testID="dur"><Text>Durdur</Text></TouchableOpacity>;
}

it("KRİTİK: ortak düğme, simge düğmesi ve sade düğme kayan sayfada bulunur; son çizimdeki eylem çağrılır, sökülünce kaydı silinir", () => {
  for (const draw of [
    (f: () => void) => <Button label="Durdur" stops onPress={f} />,
    (f: () => void) => <Button label="Durdur" urgent onPress={f} />,
    (f: () => void) => <IconButton label="Durdur" stops onPress={f}><Text>x</Text></IconButton>,
    (f: () => void) => <Stop onPress={f} />,
  ]) {
    const old = jest.fn(), now = jest.fn();
    const u = render(draw(old));
    u.rerender(draw(now));
    pressStopAt(10, 410);
    expect([old.mock.calls.length, now.mock.calls.length]).toEqual([0, 1]);
    u.unmount();
    pressStopAt(10, 410);
    expect(now).toHaveBeenCalledTimes(1);
  }
});

it("çağıranın kendi ref'i korunur ve düğme onunla bulunur; elle basış aynen çalışır", () => {
  const own = React.createRef<View>(), press = jest.fn();
  const u = render(<Stop onPress={press} own={own} />);
  expect(own.current).not.toBeNull();
  pressStopAt(10, 410);
  fireEvent.press(u.getByTestId("dur"));
  expect(press).toHaveBeenCalledTimes(2);
});

it("KARŞIT: durdurma olmayan ya da pasif düğme kaydolmaz (hiçbir şey BAŞLAMAZ); tarayıcıda kayıt yok", () => {
  const press = jest.fn();
  const views = [
    render(<Button label="Başlat" onPress={press} />), render(<Button label="Durdur" stops disabled onPress={press} />),
    render(<IconButton label="Aç" onPress={press}><Text>x</Text></IconButton>), render(<Stop onPress={press} enabled={false} />),
  ];
  Platform.OS = "web";
  views.push(render(<Stop onPress={press} />));
  pressStopAt(10, 410);
  expect(press).not.toHaveBeenCalled();
  views.forEach((u) => u.unmount());
});

it("iPhone: düğme kaydolur, elle basış bir kez gelir", () => {
  Platform.OS = "ios";
  const press = jest.fn();
  const u = render(<Stop onPress={press} />);
  fireEvent.press(u.getByTestId("dur"));
  expect(press).toHaveBeenCalledTimes(1);
  pressStopAt(10, 410);
  expect(press).toHaveBeenCalledTimes(2);
});
