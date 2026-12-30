// Author: mertaygn, cglrgrkn
/**
 * DS-07 — veterinerin hesabındaki ad başlatma ekranında yazar ve `/session/start` ile gider (raporun "Veteriner" satırı artık boş kalmaz).
 * Hayvan sahibinde satır da alan da YOK. Geç gelen veri: hesap adı ekran açıldıktan sonra gelirse satır yine çizilir.
 * GERÇEK: ControlScreen, useSessionControl, apiClient. Sahte: fetch, bağlamlar, AI Pro paneli.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/deviceRegistry", () => ({ getRemoteUrlForDevice: jest.fn(async () => null) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockSnap = {
  gateway: "devre_disi", mqtt: "devre_disi", stm: "online", patient: null,
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [], system: {}, sessions: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
    id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0,
    objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
  })),
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
    donanimBelirsiz: false,
  }),
}));
let mockKip = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockKip, isExpert: mockKip === "veterinarian", isResearcher: mockKip === "researcher" }),
}));
let mockProfil: Record<string, string> | undefined;
let mockEtkin: { email: string; display_name: string } | null = null;
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com", token: "", profile: mockProfil } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "v@x.com", active: mockEtkin }), useOperatorOptional: () => null,
}));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({
    navigate: jest.fn(), goTo: jest.fn(), navigateTo: jest.fn(), selectedPatient: { id: "p1", name: "Boncuk" }, setSelectedPatient: jest.fn(),
  }),
}));
const mockPanel: { sessionPerson?: string }[] = [];
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: (p: { sessionPerson?: string }) => { mockPanel.push(p); return null; } }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause, textOf } from "./controlScreenKit";

let govdeler: Record<string, unknown>[];
const yanit = (o: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
beforeEach(() => {
  mockKip = "veterinarian"; mockEtkin = null; govdeler = []; mockPanel.length = 0;
  mockProfil = { first_name: "Ada", last_name: "Demir", full_name: "Ada Demir" };
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  (global as { fetch: unknown }).fetch = jest.fn((url: string, init?: RequestInit) => {
    const yol = String(url).replace("http://127.0.0.1:8000/api", "");
    if (yol === "/session/active") return yanit({ is_active: false });
    if (yol === "/session/start") govdeler.push(JSON.parse(String(init?.body)));
    return yanit({ status: "success" });
  });
});
afterEach(() => jest.restoreAllMocks());

async function ekran() {
  const u = render(<ControlScreen />);
  await act(async () => {});
  return u;
}
async function topluBaslat(u: ReturnType<typeof render>) {
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-sekme-manual")); });
  await pause();
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-toplu-baslat")); });
}

it("KRİTİK: hesaptaki ad Başlat'ın yanında yazar ve seansla gönderilir", async () => {
  const u = await ekran();
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-sekme-manual")); });
  expect(textOf(u.getByTestId("kontrol-seansi-yapan"))).toBe("Veteriner: Ada Demir");
  await topluBaslat(u);
  expect(govdeler).toHaveLength(1);
  expect(govdeler[0]).toMatchObject({ patient_id: "p1", operator_email: "v@x.com", operator_name: "Ada Demir" });
});

it("PIN'le seçilen hekim varsa onun adı yazar ve gider", async () => {
  mockEtkin = { email: "can@x.com", display_name: "Dr. Can" };
  const u = await ekran();
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-sekme-manual")); });
  expect(textOf(u.getByTestId("kontrol-seansi-yapan"))).toBe("Veteriner: Dr. Can");
  await topluBaslat(u);
  expect(govdeler[0].operator_name).toBe("Dr. Can");
});

it("KRİTİK KARŞIT: hayvan sahibinde satır yok, ad GÖNDERİLMEZ", async () => {
  mockKip = "pet_owner";
  const u = await ekran();
  expect(u.queryByTestId("kontrol-seansi-yapan")).toBeNull();
  expect(JSON.stringify(u.toJSON())).not.toContain("Ada Demir");
});

it("GEÇ GELEN VERİ: hesap adı sonradan gelir → satır çizilir; ad yokken gövdeye alan eklenmez", async () => {
  mockProfil = undefined;
  const adsiz = await ekran();
  await topluBaslat(adsiz);
  expect(govdeler[0]).not.toHaveProperty("operator_name");
  adsiz.unmount();
  const u = await ekran();
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-sekme-manual")); });
  expect(u.queryByTestId("kontrol-seansi-yapan")).toBeNull();
  mockProfil = { first_name: "Ada", last_name: "Demir" };
  await act(async () => { u.rerender(<ControlScreen />); });
  expect(textOf(u.getByTestId("kontrol-seansi-yapan"))).toBe("Veteriner: Ada Demir");
  await topluBaslat(u);
  expect(govdeler[1]).toMatchObject({ operator_name: "Ada Demir" });
});

it("AI Pro paneline aynı ad geçer (onay penceresi yazar, onayla gönderir)", async () => {
  mockKip = "researcher";
  const u = await ekran();
  await act(async () => { fireEvent.press(u.getAllByText(/AI Pro/)[0]); });
  expect(mockPanel.at(-1)?.sessionPerson).toBe("Ada Demir");
});
