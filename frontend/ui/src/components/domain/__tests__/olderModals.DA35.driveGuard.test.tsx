// Author: mertaygn, cglrgrkn
/**
 * DA-35 (K-d53; Y221 "ACİL DURDUR her zaman görünür") — telefonda RN penceresi kabuğun ACİL DURDUR'unu örter; hekim penceresi, kurtarma kodu,
 * tam ekran görsel ve plan bilgisi sürüşe hiç bakmıyordu. SÖZLEŞME (native): açıkken sürüş başlarsa KAPANIR, nedeni söylenir, sürüş bitince
 * kendiliğinden açılmaz; sürüşte hiç çizilmez. Web: açık kalır (kabuğun düğmesi her pencerenin üstünde).
 */
const mockApiGet = jest.fn(async (yol: string) => (yol === "/system/recovery-code" ? { kod: "ABCDE-FGHIJ" } : null));
jest.mock("@/services/apiClient", () => ({ apiGet: (y: string) => mockApiGet(y), apiPost: jest.fn(async () => null), platformAlert: jest.fn() }));
const mockToast = jest.fn();
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockToast(...a) }));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap, donanimBelirsiz: false }) }));
jest.mock("@/services/moduller", () => ({ useModulSuruyor: () => false }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
const mockOp = { operators: [{ email: "a@x.com", display_name: "Dr. A" }], active: null, multiUser: true, lock: jest.fn(), kimlikDbOkunamiyor: false, refresh: jest.fn(async () => undefined) };
jest.mock("@/context/OperatorContext", () => ({ AUTO_LOCK_MS: 600000, useOperatorOptional: () => mockOp }));
jest.mock("@/context/EntitlementContext", () => ({ useEntitlement: () => ({ tier: "free" }) }));
/** Her çizimde pencereye verilen `visible` — sürüşte BİR an bile açılmaz (kapatma etkisi sonradan gelir). */
const mockGorunur: boolean[] = [];
jest.mock("react-native/Libraries/Modal/Modal", () => {
  const { createElement } = jest.requireActual("react");
  return {
    __esModule: true,
    default: ({ visible, children }: { visible?: boolean; children?: unknown }) => {
      mockGorunur.push(visible !== false);
      return visible === false ? null : createElement("Modal", { visible }, children);
    },
  };
});

import React, { useState } from "react";
import { Platform } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";

import { OperatorSwitcher } from "@/components/domain/OperatorSwitcher";
import { RecoveryCodeModal } from "@/components/domain/RecoveryCodeModal";
import { GorselSahne } from "@/components/ui/GorselSahne";
import { UpgradeModal } from "@/components/UpgradeModal";

const T = (k: string) => i18n.t(k as never) as unknown as string;
const BOSTA = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const SURUSTE = { ...BOSTA, coils: [{ id: 1, running: true }] };
type Cizim = ReturnType<typeof render>;
const Kurtarma = () => {
  const [kip, setKip] = useState<"goster" | null>("goster");
  return <RecoveryCodeModal kip={kip} onKapat={() => setKip(null)} onDogrulandi={jest.fn()} />;
};
const Plan = () => {
  const [acik, setAcik] = useState(true);
  return <UpgradeModal visible={acik} onClose={() => setAcik(false)} />;
};
const SAYFALAR = [{ k: "01", ad: "Girdi", uri: "file:///foto.jpg", image_w: 800, image_h: 600 }];
const Sahne = () => <GorselSahne sayfalar={SAYFALAR} tavanY={300} />;
/** [ad, bileşen, pencereyi açan düğme (kendi durumlu pencereler), pencere ekranda mı]. */
const PENCERELER: [string, () => React.JSX.Element | null, ((u: Cizim) => Parameters<typeof fireEvent.press>[0]) | null, (u: Cizim) => boolean][] = [
  ["hekim penceresi", () => <OperatorSwitcher />, (u) => u.getByTestId("operator-cipi"), (u) => u.queryByText("Dr. A") !== null],
  ["kurtarma kodu", Kurtarma, null, (u) => u.queryByText("ABCDE-FGHIJ") !== null],
  ["tam ekran görsel", Sahne, (u) => u.getByTestId("gorsel-sahne-tam-ekran"), (u) => u.queryByTestId("gorsel-sahne-tam-ekran-kap") !== null],
  ["plan bilgisi", Plan, null, (u) => u.queryByText(T("kabuk.planModal.anladim")) !== null],
];
const asilOS = Platform.OS;
const platform = (os: string) => Object.defineProperty(Platform, "OS", { configurable: true, get: () => os });

beforeEach(() => {
  mockSnap = BOSTA;
  mockToast.mockClear();
  mockGorunur.length = 0;
});
afterEach(() => platform(asilOS));

describe.each(PENCERELER)("%s", (_ad, Bilesen, dugme, acikMi) => {
  async function ac() {
    const u = render(<Bilesen />);
    await act(async () => {});
    if (dugme) {
      fireEvent(u.root, "layout", { nativeEvent: { layout: { width: 600, height: 400 } } });
      await act(async () => void fireEvent.press(dugme(u)));
    }
    const snap = async (s: Record<string, unknown>) => {
      mockSnap = s;
      u.rerender(<Bilesen />);
      await act(async () => {});
    };
    return { u, snap };
  }

  it("KRİTİK SIRA (telefon): açıkken sürüş başlarsa kapanır, nedeni BİR kez söylenir; sürüş bitince geri açılmaz", async () => {
    const { u, snap } = await ac();
    expect([acikMi(u), mockToast.mock.calls]).toEqual([true, []]);
    mockGorunur.length = 0;
    await snap(SURUSTE);
    expect([acikMi(u), mockToast.mock.calls]).toEqual([false, [[T("guvenlik.pencere.surusteKapali"), "info"]]]);
    expect(mockGorunur).not.toContain(true);
    await snap(BOSTA);
    expect(acikMi(u)).toBe(false);
  });

  it("KRİTİK (telefon): sürüşte hiç çizilmez", async () => {
    mockSnap = SURUSTE;
    const { u } = await ac();
    expect([acikMi(u), mockGorunur.includes(true)]).toEqual([false, false]);
  });

  it("web: sürüşte açık kalır, ileti yok", async () => {
    platform("web");
    const { u, snap } = await ac();
    await snap(SURUSTE);
    expect([acikMi(u), mockToast.mock.calls]).toEqual([true, []]);
  });
});
