// Author: mertaygn, cglrgrkn
/**
 * LE1 (istem 68 · sahip Y329) — backend "bu cihaz eşleştirilmemiş" dediğinde telefon KİLİTLENMEZ: eşleştirme rehberi BİR KEZ
 * kendiliğinden açılır (giriş metni nedeni söyler), kapatılırsa EYLEMLİ şerit kalır (dokununca rehber), kodla eşleşince şerit kalkar.
 * Eşleştirilmemiş şeridi varken "bağlanılamıyor" şeridi ikinci kez çıkmaz (tek eylem). ACİL DURDUR bu akışa bağlı değil (backend'de
 * anahtarsız; kabuk düğmesi ayrı kapıda).
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async () => null),
  apiPost: jest.fn(async () => null),
}));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })),
  EMERGENCY_STOP_UNCONFIRMED_TITLE: "UYARI",
  EMERGENCY_STOP_UNCONFIRMED_BODY: "gövde",
}));
jest.mock("@/services/installedProfiles", () => ({ installedModes: () => null }));
jest.mock("@/components/ui/AuroraBackground", () => ({ AuroraBackground: () => null }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/ui/UpdateBanner", () => ({ UpdateBanner: () => null }));
jest.mock("@/components/ui/GlobalEmergencyStop", () => ({ GlobalEmergencyStop: () => null }));
jest.mock("@/components/ui/ToastProvider", () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/hooks/useResponsive", () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useResponsive: () => require("@/hooks/__tests__/responsiveMock").sahteMasaustu(),
}));

// Rehber gövdesi bu dosyanın konusu değil; AÇILDIĞINI görebilmek için sade bir işaret bırakır.
jest.mock("@/components/domain/DevicePairingGuide", () => {
  const React = require("react");
  const { Text } = require("react-native");
  return {
    DevicePairingGuide: ({ visible, onClose, neden }: { visible: boolean; onClose: () => void; neden?: string }) =>
      visible ? React.createElement(Text, { onPress: onClose, testID: "rehber" }, `REHBER-ACIK:${neden ?? "-"}`) : null,
  };
});

let mockDeviceId: string | null = null;
jest.mock("@/services/config", () => ({
  getStoredDeviceId: async () => mockDeviceId,
}));

const mockReconnect = jest.fn();
let mockQuality = "offline";
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: { coils: [], activeTreatment: { isActive: false } },
    connectionQuality: mockQuality,
    unreadCount: 0,
    reconnect: mockReconnect,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: jest.fn() }) }));

import React from "react";
import { Text } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

import { AppShell } from "@/components/ui/AppShell";
import { eslesmeGerekli, eslesmeRehberiniAc, eslesmeTamam, openChangeDeviceGuide } from "@/services/eslesmeDurumu";

const setup = () =>
  render(
    <AppShell activeRoute="dashboard" title="T" subtitle="S" onRouteChange={jest.fn()}>
      <Text>içerik</Text>
    </AppShell>
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockQuality = "live";
  mockDeviceId = null;
  eslesmeTamam();
});

describe("eşleştirilmemiş cihaz", () => {
  it("KRITIK: sinyal gelince rehber BİR KEZ kendiliğinden açılır (neden: eslesmemis), kapatılınca şerit kalır", async () => {
    const u = setup();
    expect(u.queryByTestId("eslesme-banner")).toBeNull();
    act(() => eslesmeGerekli());
    expect(await u.findByText("REHBER-ACIK:eslesmemis")).toBeTruthy();
    fireEvent.press(u.getByTestId("rehber"));
    await waitFor(() => expect(u.queryByTestId("rehber")).toBeNull());
    const serit = u.getByTestId("eslesme-banner");
    expect(String(serit.props.accessibilityLabel)).toContain("eşleştirilmemiş");
    act(() => {
      eslesmeTamam();
      eslesmeGerekli();
    });
    expect(u.queryByTestId("rehber")).toBeNull(); // ikinci kez KENDİLİĞİNDEN açılmaz
    fireEvent.press(u.getByTestId("eslesme-banner"));
    expect(u.getByText("REHBER-ACIK:eslesmemis")).toBeTruthy();
  });

  // LE2-1 (istem 68 LE2, gerçek telefon 01-12 — iki kez tekrarlandı): sinyal kabuk TAKILMADAN önce gelir (giriş / profil ekranında
  // `discovery.ts` 401 alır → `eslesmeGerekli()`); kabuk takılınca şerit görünüyordu ama rehber hiç açılmıyordu (dinleyici bir daha
  // tetiklenmez — `eslesmeGerekli` zaten doğruysa erken döner). Takılırken var olan sinyal de "BİR KEZ kendiliğinden aç" kolunu çalıştırır.
  it("KRITIK LE2-1: sinyal kabuk TAKILMADAN önce geldiyse takılınca rehber BİR KEZ kendiliğinden açılır", async () => {
    act(() => eslesmeGerekli());
    const u = setup();
    expect(await u.findByText("REHBER-ACIK:eslesmemis")).toBeTruthy();
    fireEvent.press(u.getByTestId("rehber"));
    await waitFor(() => expect(u.queryByTestId("rehber")).toBeNull());
    expect(u.getByTestId("eslesme-banner")).toBeTruthy();
    act(() => {
      eslesmeTamam();
      eslesmeGerekli();
    });
    expect(u.queryByTestId("rehber")).toBeNull(); // bu kabukta ikinci kez KENDİLİĞİNDEN açılmaz
    expect(u.getByTestId("eslesme-banner")).toBeTruthy();
  });

  it("KRITIK DA-13: içerikteki eşleştirme satırı (Kontrol) kapatılmış rehberi yeniden açar; kabuk sökülünce etkisiz", async () => {
    act(() => eslesmeGerekli());
    const u = setup();
    fireEvent.press(await u.findByTestId("rehber"));
    await waitFor(() => expect(u.queryByTestId("rehber")).toBeNull());
    act(() => eslesmeRehberiniAc());
    expect(u.getByText("REHBER-ACIK:eslesmemis")).toBeTruthy();
    u.unmount();
    expect(() => eslesmeRehberiniAc()).not.toThrow();
  });

  it("DA-57: 'Başka cihaza bağlan' rehberi bağlıyken geçiş nedeniyle açar; kapanınca neden unutulur; eşleşme düşerse o neden öne geçer", async () => {
    const u = setup();
    act(() => openChangeDeviceGuide());
    expect(u.getByText("REHBER-ACIK:change")).toBeTruthy();
    act(() => eslesmeGerekli());
    expect(u.getByText("REHBER-ACIK:eslesmemis")).toBeTruthy();
    fireEvent.press(u.getByTestId("rehber"));
    act(() => eslesmeTamam());
    act(() => eslesmeRehberiniAc());
    expect(u.getByText("REHBER-ACIK:-")).toBeTruthy();
  });

  it("KRITIK: eşleşince şerit kalkar; çevrimdışı şeridi eşleştirilmemiş şeridiyle ÇİFT çıkmaz", async () => {
    mockQuality = "offline";
    const u = setup();
    expect(u.getByTestId("conn-banner")).toBeTruthy();
    act(() => eslesmeGerekli());
    await waitFor(() => expect(u.queryByTestId("conn-banner")).toBeNull());
    expect(u.getByTestId("eslesme-banner")).toBeTruthy();
    act(() => eslesmeTamam());
    await waitFor(() => expect(u.queryByTestId("eslesme-banner")).toBeNull());
    expect(u.getByTestId("conn-banner")).toBeTruthy();
    fireEvent.press(u.getByTestId("conn-banner"));
    expect(u.getByText("REHBER-ACIK:-")).toBeTruthy();
  });
});
