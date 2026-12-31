// Author: mertaygn, cglrgrkn
/** Kilitli ekrana doğrudan gidilince (bildirim, bağlantı, geri) açık olan ekranda kalınır ve neden söylenir (2.4.5 · Y839). */
import React, { useState } from "react";
import { Text } from "react-native";
import { act, render } from "@testing-library/react-native";
import { give, Rights } from "@/context/__tests__/accessRig";
import { useOpenRoute } from "@/hooks/useOpenRoute";
import { lockOf } from "@/services/__tests__/accessBody";
import { setToastHandler } from "@/services/toastBridge";
import type { RouteKey } from "@/types/domain";

const CLOSED = { locks: { simulasyon: lockOf("module_not_licensed", "clinic_not_licensed") } };
const WHY = "Simülasyon kliniğinizde yok. Klinik yöneticinizle görüşün.";
const toast = jest.fn();
beforeEach(() => { toast.mockClear(); setToastHandler(toast); });
afterEach(() => setToastHandler(null));

let go: (route: RouteKey | null) => void;
let asked: RouteKey | null;
const drawn: (RouteKey | null)[] = [];
function Router({ start }: { start: RouteKey | null }) {
  const [route, setRoute] = useState(start);
  go = setRoute;
  asked = route;
  const shown = useOpenRoute(route, setRoute);
  drawn.push(shown);
  return <Text>{shown ?? "açılış"}</Text>;
}
const draw = (start: RouteKey | null = null) => { drawn.length = 0; return render(<Rights><Router start={start} /></Rights>); };

it("kapalı ekran istenince bir an bile çizilmez; açık olan ekranda kalınır, neden BİR kez söylenir", () => {
  const u = draw("patients");
  give(CLOSED);
  act(() => go("simulator"));
  expect(u.getByText("patients")).toBeTruthy();
  expect(drawn).not.toContain("simulator");
  expect(toast.mock.calls).toEqual([[WHY, "info"]]);
  expect(asked).toBe("patients");
  act(() => go("simulator")); // ikinci dokunuş yine söyler
  expect(toast).toHaveBeenCalledTimes(2);
});

it("GEÇ GELEN BİLGİ: açık simülasyon sonradan kapanırsa açılış ekranına dönülür; hak gelince yeniden açılır", () => {
  const u = draw();
  act(() => go("simulator"));
  expect(u.getByText("simulator")).toBeTruthy();
  give(CLOSED);
  expect(u.getByText("açılış")).toBeTruthy();
  expect([asked, toast.mock.calls.length]).toEqual([null, 1]);
  give({});
  act(() => go("simulator"));
  expect(u.getByText("simulator")).toBeTruthy();
  expect(toast).toHaveBeenCalledTimes(1);
});

it.each(["control", "ai", "gecmis", "settings"] as const)("bütünü tek modül olmayan ekran (%s) bütün modüller kapalıyken de açılır", (route) => {
  const none = lockOf("module_not_licensed", "clinic_not_licensed");
  const u = draw();
  give({ locks: { seans: none, "ai-pro-kedi": none, "on-degerlendirme": none, "klinik-goruntu": none, "petri-fantom": none, bobrek: none, yara: none, simulasyon: none } });
  act(() => go(route));
  expect(u.getByText(route)).toBeTruthy();
  expect(toast).not.toHaveBeenCalled();
});
