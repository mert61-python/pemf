// Author: mertaygn, cglrgrkn
/**
 * UX-006 (B3 · Y684 (a)) + DA-10 (INC-A-44: sürüş kipi de katın altında) — Manuel açılınca duty / faz / PWM ayrıntısı üstte; ilk bakışta
 * gereken Frekans · Süre · Bobinler aşağıda kalıyordu. KURAL: toplu satırda Frekans + Süre üstte; duty / faz "Gelişmiş ▸" altında, varsayılan
 * KAPALI; KATLIYKEN başlık güncel duty, faz ve sürüş kipi DEĞERİNİ söyler (görünmeyen değerle sürüş olmaz); açınca alanlar, değer korunur. DUTY / FREKANS
 * SINIRI EKLENMEZ. Açık / kapalı Kontrol belleğinde (AP-B1).
 */
let mockKaynak = "literature_exact";
let mockKanit: string | undefined;
const mockApiPost = jest.fn(async () => ({
  status: "success",
  parameters: { freq: 87, duty: 47, duration: 27, intensity: 1.25, source: mockKaynak, ...(mockKanit ? { evidence: mockKanit } : {}) },
}));

jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...(a as [])),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));

jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 600,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockSnap = {
  gateway: "online", mqtt: "online", stm: "online",
  patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 10, elapsedSec: 0, durationSec: 600 },
  notifications: [],
  coils: Array.from({ length: 8 }, (_, i) => ({
    id: i + 1, running: false, connected: true, freq: 10, duty: 0.2, temperature: 30, objectTemp: 30, magneticMt: 1,
  })),
  system: {}, sessions: [],
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
let mockHafiza: { current: Record<string, unknown> } | undefined;
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), kontrolHafizasi: mockHafiza }) }));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { ControlScreen } from "@/screens/ControlScreen";
import { platformAlert } from "@/services/apiClient";

const manuel = async () => {
  const u = render(<ControlScreen />);
  await act(async () => {});
  fireEvent.press(u.getByText("Manuel"));
  await act(async () => {});
  return u;
};

beforeEach(() => {
  mockHafiza = undefined;
});

describe("UX-006 + DA-10 — duty / faz / sürüş kipi 'Gelişmiş ▸' katında, başlık değeri söyler", () => {
  it("KRİTİK: varsayılan KATLI — duty / faz alanı YOK, başlık 'Gelişmiş · duty %25 · faz 0° · sürüş kipi …'; Frekans + Süre üstte", async () => {
    const u = await manuel();
    expect(u.queryByLabelText("Duty (%)")).toBeNull();
    expect(u.queryByLabelText("Faz (°)")).toBeNull();
    expect(u.queryByText("Gelişmiş · duty %25 · faz 0° · sürüş kipi bilinmiyor")).not.toBeNull();
    expect(u.queryAllByLabelText("Frekans (Hz)").length).toBeGreaterThan(0);
    expect(u.queryAllByLabelText("Süre (dk)").length).toBeGreaterThan(0);
  });

  it("KRİTİK: aç → alanlar; değer değiştir → kapat → başlık YENİ değeri söyler (görünmeyen değerle sürüş yok)", async () => {
    const u = await manuel();
    fireEvent.press(u.getByTestId("kontrol-gelismis"));
    fireEvent.changeText(u.getByLabelText("Duty (%)"), "40");
    fireEvent.changeText(u.getByLabelText("Faz (°)"), "90");
    expect(u.queryByText("Gelişmiş")).not.toBeNull();
    fireEvent.press(u.getByTestId("kontrol-gelismis"));
    expect(u.queryByText("Gelişmiş · duty %40 · faz 90° · sürüş kipi bilinmiyor")).not.toBeNull();
    fireEvent.press(u.getByTestId("kontrol-gelismis"));
    expect(u.getByLabelText("Duty (%)").props.value).toBe("40"); // değer korunur
  });

  it("KRİTİK (R4a16-MET-5): alan BOŞKEN başlık Başlat'ın kullanacağı varsayılanı söyler; geçersiz değerde uyarı alanın EKRANDAKİ adını verir", async () => {
    const u = await manuel();
    fireEvent.press(u.getByTestId("kontrol-gelismis"));
    fireEvent.changeText(u.getByLabelText("Duty (%)"), " ");
    fireEvent.changeText(u.getByLabelText("Faz (°)"), "");
    fireEvent.press(u.getByTestId("kontrol-gelismis"));
    expect(u.queryByText("Gelişmiş · duty %25 · faz 0° · sürüş kipi bilinmiyor")).not.toBeNull();
    fireEvent.press(u.getByTestId("kontrol-gelismis"));
    fireEvent.changeText(u.getByLabelText("Faz (°)"), ".");
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-toplu-baslat")); });
    expect((platformAlert as jest.Mock).mock.calls).toEqual([
      ["Geçersiz değer", "\",\" sayı olarak okunamadı. Lütfen Faz (°) alanını kontrol edin."], // 2.4.5 #5: kutuda da "," görünür
    ]);
  });

  it("2.4.5 #5: okunamayan değerin uyarısı kutuda GÖRÜNENİ yazar (kutu virgül, uyarı nokta göstermez)", async () => {
    const u = await manuel();
    fireEvent.changeText(u.getByLabelText("Frekans (Hz)"), "7.8.3");
    expect(u.getByLabelText("Frekans (Hz)").props.value).toBe("7,8.3");
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-toplu-baslat")); });
    expect(platformAlert).toHaveBeenLastCalledWith("Geçersiz değer", "\"7,8.3\" sayı olarak okunamadı. Lütfen Frekans (Hz) alanını kontrol edin.");
  });

  it("KRİTİK (DA-10): sürüş kipi seçicisi katlıyken YOK, açınca bobin seçiminin ÜSTÜNDE; GEÇ GELEN VERİ: kip bildirilince başlık yeniden yazılır", async () => {
    const u = await manuel();
    expect(u.queryByText("Sürüş Kipi")).toBeNull();
    const onceki = mockSnap.coils;
    mockSnap.coils = onceki.map((c) => ({ ...c, bipolarYetenek: c.id <= 5, unipolarIstek: c.id === 2 || c.id > 5 })) as never;
    u.rerender(<ControlScreen />);
    expect(u.queryByText("Gelişmiş · duty %25 · faz 0° · sürüş kipi karışık (tek yönlü: 2)")).not.toBeNull();
    fireEvent.press(u.getByTestId("kontrol-gelismis"));
    const agac = JSON.stringify(u.toJSON());
    expect(agac.indexOf("Sürüş Kipi")).toBeGreaterThan(agac.indexOf("Faz (°)"));
    expect(agac.indexOf("Sürüş Kipi")).toBeLessThan(agac.indexOf("kontrol-toplu-baslat"));
    mockSnap.coils = onceki;
  });

  it("KARŞIT (AP-B1): açık kat Kontrol belleğinde — ekran sökülüp dönünce AÇIK", async () => {
    mockHafiza = { current: {} };
    const u = await manuel();
    fireEvent.press(u.getByTestId("kontrol-gelismis"));
    u.unmount();
    const v = await manuel();
    expect(v.queryByLabelText("Duty (%)")).not.toBeNull();
  });
});
