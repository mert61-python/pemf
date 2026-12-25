// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (Y554 · Y722, D:G6b) — bildirim izin kartının Kontrol'deki YERİ: izin İLK SEANSTA, nedeni söylenerek istenir.
 *  - seans yokken kart çizilmez ve izin sorulmaz; seans başlayınca (geç gelen veri: canlı durum sonradan "çalışıyor" der) kart çıkar;
 *  - ACİL DURDUR'un ALTINDA durur (durdurma düğmesi aşağı itilmez); sistem penceresi yalnız "İzin ver"e basınca açılır;
 *  - izin verilince ya da seans bitince kart kalkar.
 * Gerçek: ControlScreen + useSessionControl + BildirimIzinKarti (fetch ve telefonun bildirim modülü sahte).
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:65530/api", bridgeBaseUrl: "http://127.0.0.1:65530/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
let mockSnap: any;
const mockMod = { getPermissionsAsync: jest.fn(), requestPermissionsAsync: jest.fn() };
jest.mock("@/services/bildirimKoprusu", () => ({
  ...jest.requireActual("@/services/bildirimKoprusu"),
  expoBildirimModulu: () => mockMod,
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, eslesmemis: false, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { Alert } from "react-native";
import { ControlScreen } from "@/screens/ControlScreen";

const F: any = require("./__fixtures__/kayitGorunumu.D189.json");
const yanit = (o: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
let oturum: Record<string, unknown>;
const snap = (suruyor: boolean) => ({
  gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
  patient: { name: "Pamuk", species: "Kedi", breed: "", owner: "" },
  activeTreatment: { ...F.canliElle, isActive: suruyor },
  notifications: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: suruyor && id <= 2 })),
});

beforeEach(() => {
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  mockMod.getPermissionsAsync.mockReset().mockResolvedValue({ granted: false, status: "undetermined", canAskAgain: true });
  mockMod.requestPermissionsAsync.mockReset().mockResolvedValue({ granted: true, status: "granted" });
  oturum = { is_active: false };
  (global as any).fetch = jest.fn((url: string) => yanit(String(url).endsWith("/session/active") ? oturum : { status: "success" }));
});

const neden = () => i18n.t("bildirim.izin.neden");
async function seansla() {
  mockSnap = snap(false);
  const u = render(<ControlScreen />);
  await act(async () => undefined);
  await act(async () => undefined);
  expect(u.queryByText(neden())).toBeNull();
  expect(mockMod.getPermissionsAsync).not.toHaveBeenCalled(); // seans yokken izin okunmaz da
  oturum = { is_active: true, db_session_id: 77, elapsed_sec: 0 };
  mockSnap = snap(true);
  u.rerender(<ControlScreen />);
  await act(async () => undefined);
  await act(async () => undefined);
  return u;
}

it("KRİTİK SIRA: seans yokken kart YOK; seans sonradan başlayınca nedeniyle çıkar, ACİL DURDUR'un ALTINDA; pencere yalnız düğmeyle", async () => {
  const u = await seansla();
  expect(u.getByText(neden())).toBeTruthy();
  const agac = JSON.stringify(u.toJSON());
  expect(agac.indexOf("kontrol-acil-durdur-tum")).toBeGreaterThan(-1);
  expect(agac.indexOf("kontrol-acil-durdur-tum")).toBeLessThan(agac.indexOf(neden()));
  expect(mockMod.requestPermissionsAsync).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.press(u.getByText(i18n.t("bildirim.izin.dugme")));
  });
  expect(mockMod.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(u.queryByText(neden())).toBeNull(); // verildi → kalktı
});

it("izin verilmişse seansta da kart çizilmez", async () => {
  mockMod.getPermissionsAsync.mockResolvedValue({ granted: true });
  const u = await seansla();
  expect(mockMod.getPermissionsAsync).toHaveBeenCalled();
  expect(u.queryByText(neden())).toBeNull();
});
