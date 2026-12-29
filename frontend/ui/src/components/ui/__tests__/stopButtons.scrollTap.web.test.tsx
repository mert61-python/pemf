/**
 * @jest-environment jsdom
 */
// Author: mertaygn, cglrgrkn
/**
 * HASTA GÜVENLİĞİ: sayfa kendi kendine kayarken yapılan basış (tarayıcı `click` üretmez) her durdurma düğmesinde durdurur (`useStopPress`).
 * Ekranların kendi düğmeleri: `src/screens/__tests__/stopButtons.scrollTap.web.test.tsx`. Yeni durdurma düğmesi buraya ya da oraya eklenir.
 */
jest.mock("react-native", () => jest.requireActual("react-native-web"));
jest.mock("@/components/ui/TopLayer", () => jest.requireActual("@/components/ui/TopLayer.web"));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: { stm: "online", coils: [{ id: 1, running: true, connected: true }], activeTreatment: { isActive: true } } }),
}));
const mockApiPost = jest.fn(async (..._a: unknown[]) => ({ status: "success", transport: "stm32" }));
jest.mock("@/services/apiClient", () => ({
  ...jest.requireActual("@/services/apiClient"),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: jest.fn(),
}));
const mockEmergencyStop = jest.fn(async () => ({ confirmed: true }));
jest.mock("@/services/emergencyStop", () => ({ ...jest.requireActual("@/services/emergencyStop"), performEmergencyStop: () => mockEmergencyStop() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));

import React, { act } from "react";
import { Text } from "react-native";
import { CoilParameterPanel } from "@/components/domain/CoilParameterPanel";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { Button } from "@/components/ui/Button";
import { GlobalEmergencyStop } from "@/components/ui/GlobalEmergencyStop";
import { IconButton } from "@/components/ui/IconButton";
import { ekranEni, Sahne } from "@/context/__tests__/operatorRig";
import { pass, scrollPage, SETTLE_MS, tapWhileScrolling, touch } from "@/hooks/__tests__/scrollTapRig";
import i18n from "@/i18n";

const byId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement;
let s: Sahne;
beforeAll(() => { jest.useFakeTimers(); }); // saat dosya boyunca tek (son kaydırma anı modülde tutulur)
afterAll(() => { jest.useRealTimers(); });
beforeEach(() => {
  jest.clearAllMocks();
  ekranEni(1280, 800);
  s = new Sahne();
});
afterEach(() => s.sok());
const draw = async (el: React.ReactElement) => { await s.ciz(el); await pass(SETTLE_MS); };

it("kabuğun ACİL DURDUR çubuğu durdurur, bir kez; `click` gelen basış da bir kez", async () => {
  await draw(<GlobalEmergencyStop />);
  await tapWhileScrolling(byId("acil-durdur-cubugu"));
  expect(mockEmergencyStop).toHaveBeenCalledTimes(1);
  await act(async () => byId("acil-durdur-cubugu").click());
  await pass(SETTLE_MS);
  expect(mockEmergencyStop).toHaveBeenCalledTimes(2);
});

it("çubuk basıştan sonra gizlense de (sayfanın kendi düğmesi görünür olur) durdurma gider", async () => {
  await draw(<GlobalEmergencyStop />);
  const el = byId("acil-durdur-cubugu");
  scrollPage();
  await act(async () => touch(el, "touchstart"));
  await act(async () => touch(el, "touchend"));
  await s.ciz(<GlobalEmergencyStop gizle />);
  await pass(SETTLE_MS);
  expect(byId("acil-durdur-cubugu")).toBeNull();
  expect(mockEmergencyStop).toHaveBeenCalledTimes(1);
});

it("seans kartının «Durdur»u ve ACİL DURDUR'u kendi eylemini çağırır", async () => {
  const onStop = jest.fn(), onEmergencyStop = jest.fn();
  await draw(<SessionProgressCard isActive mode="Manuel" elapsedSec={41} remainingSec={559} durationSec={600} frequencyHz={40} intensityMt={2} onStop={onStop} onEmergencyStop={onEmergencyStop} />);
  await tapWhileScrolling(s.etiket(i18n.t("seans.kart.durdurEtiketi")));
  expect([onStop.mock.calls.length, onEmergencyStop.mock.calls.length]).toEqual([1, 0]);
  await tapWhileScrolling(s.etiket(i18n.t("guvenlik.acilDurdur.seansKartiEtiketi")));
  expect([onStop.mock.calls.length, onEmergencyStop.mock.calls.length]).toEqual([1, 1]);
});

it.each([true, false])("bobin satırının «Durdur»u o bobini durdurur (bobin çalışıyor: %s)", async (running) => {
  await draw(<CoilParameterPanel coilId={3} connected running={running} objectTemp={0} frequencyHz={40} dutyCycle={20} magneticMt={0} currentA={0} stm32Driven stmConnected />);
  await tapWhileScrolling(s.etiket(i18n.t("kontrol.panel.durdurEtiketi")));
  expect(mockApiPost.mock.calls.map((c) => c[1])).toEqual([expect.objectContaining({ start: false })]);
});

it("çubuk kayan alanın DIŞINDA: başka bir liste (pencere, iç alan) savrulurken basış yine durdurur", async () => {
  const list = document.createElement("div");
  document.body.appendChild(list);
  await draw(<GlobalEmergencyStop />);
  const el = byId("acil-durdur-cubugu");
  expect(list.contains(el)).toBe(false);
  list.dispatchEvent(new Event("scroll")); // kabarcıklanmaz
  await act(async () => touch(el, "touchstart"));
  await act(async () => touch(el, "touchend"));
  await pass(SETTLE_MS);
  expect(mockEmergencyStop).toHaveBeenCalledTimes(1);
});

describe("ortak düğme", () => {
  const press = jest.fn();
  const button = (extra: Partial<React.ComponentProps<typeof Button>>) => draw(<Button label="d" onPress={press} testID="d" {...extra} />);

  it.each([["urgent", { urgent: true }], ["istek sürerken urgent", { urgent: true, loading: true }], ["stops", { stops: true }]])("%s: kayarken basış durdurur, bir kez", async (_ad, extra) => {
    await button(extra);
    await tapWhileScrolling(byId("d"));
    expect(press).toHaveBeenCalledTimes(1);
  });

  it.each([["işaretsiz (Başlat, Sil…)", {}], ["kapalı", { stops: true, disabled: true }], ["istek süren, urgent olmayan", { stops: true, loading: true }]])("%s: kayarken basış hiçbir şey yapmaz", async (_ad, extra) => {
    await button(extra);
    await tapWhileScrolling(byId("d"));
    expect(press).not.toHaveBeenCalled();
  });

  it.each([[true, false, 1], [false, false, 0], [true, true, 0]])("simge düğmesi (stops: %s, kapalı: %s) → %s çağrı", async (stops, disabled, calls) => {
    await draw(<IconButton label="d" onPress={press} testID="d" stops={stops} disabled={disabled}><Text>x</Text></IconButton>);
    await tapWhileScrolling(byId("d"));
    expect(press).toHaveBeenCalledTimes(calls);
  });
});
