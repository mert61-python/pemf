// Author: mertaygn, cglrgrkn
/**
 * Y844 (YE-2) — kartın kendi «Başlat»ı seans açmaz; hasta seçiliyse kime sürüldüğü istekle gider (sunucu Geçmiş'e yazar), hasta yoksa kart
 * «bu sürüş kayda yazılmaz» der. GERÇEK: ControlScreen, CoilParameterPanel, apiClient. Sahte: fetch, bağlamlar.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/deviceRegistry", () => ({ getRemoteUrlForDevice: jest.fn(async () => null) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockSuren = new Set<number>();
let mockCanliHasta: { name: string } | null;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "devre_disi", mqtt: "devre_disi", stm: "online", patient: mockCanliHasta,
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      notifications: [], system: {}, sessions: [],
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
        id, running: mockSuren.has(id), connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0,
        objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
      })),
    },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {},
    unreadCount: 0, markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
    donanimBelirsiz: false,
  }),
}));
let mockKip = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: mockKip, isExpert: mockKip === "veterinarian", isResearcher: mockKip === "researcher" }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com", token: "", profile: { full_name: "Ada Demir" } } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "v@x.com", active: null }), useOperatorOptional: () => null,
}));
let mockHasta: { id: string; name: string } | null;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), navigateTo: jest.fn(), selectedPatient: mockHasta, setSelectedPatient: jest.fn() }),
}));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";
import { ControlScreen } from "@/screens/ControlScreen";
import { openCoilRows, pause, textOf } from "./controlScreenKit";
import { anyCoil } from "@/components/domain/__tests__/coilLabel";

const HASTASIZ = "Hasta seçilmedi, bu sürüş kayda yazılmaz.";
let govdeler: Record<string, unknown>[];
let sonuc: unknown;
beforeEach(() => {
  mockKip = "veterinarian"; mockHasta = { id: "p1", name: "Boncuk" }; mockSuren.clear(); mockCanliHasta = null; govdeler = []; sonuc = { status: "success" };
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  (global as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const yol = String(url).replace("http://127.0.0.1:8000/api", "");
    if (yol === "/coil/3/control") govdeler.push(JSON.parse(String(init?.body)));
    const o = yol === "/session/active" ? { is_active: false } : yol === "/coil/3/control" ? sonuc : { status: "success" };
    return { ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) };
  });
});
afterEach(() => jest.restoreAllMocks());

async function ekran() {
  const u = render(<ControlScreen />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-sekme-manual")); });
  await pause();
  return u;
}
type Ekran = Awaited<ReturnType<typeof ekran>>;
const bas = async (u: Ekran, ad: string) => {
  await act(async () => { fireEvent.press(u.getAllByLabelText(anyCoil(ad))[2]); }); // 3. bobinin satırı
};
const yazi = (u: Ekran) => { const y = u.queryByTestId("coil-unrecorded-3"); return y && textOf(y); };
const surer = (u: Ekran, evet: boolean) => act(async () => {
  if (evet) mockSuren.add(3); else mockSuren.delete(3);
  u.rerender(<ControlScreen />);
});

const uygula = (u: Ekran) => act(async () => { fireEvent.press(u.getByLabelText(anyCoil("Bobinin parametrelerini güncelle"))); });

it("KRİTİK: hasta seçiliyken kime sürüldüğü başlatmayla gider; durdurma isteği değişmez, uyarı yok", async () => {
  const u = await ekran();
  await bas(u, "Bobini başlat");
  expect(govdeler[0]).toMatchObject({ start: true, patient_id: "p1", patient_name: "Boncuk", operator_name: "Ada Demir", operator_email: "v@x.com" });
  expect(yazi(u)).toBeNull();
  await bas(u, "Bobini durdur");
  expect(govdeler[1]).toMatchObject({ start: false });
  expect(govdeler[1]).not.toHaveProperty("patient_id");
});

it("KRİTİK: hasta yokken bobin yine çalışır; kart kayda yazılmadığını söyler, bobin durunca yazı kalkar", async () => {
  mockHasta = null;
  const u = await ekran();
  expect(yazi(u)).toBeNull();
  await bas(u, "Bobini başlat");
  expect(govdeler[0]).toMatchObject({ start: true });
  expect(govdeler[0]).not.toHaveProperty("patient_name");
  expect(yazi(u)).toBe(HASTASIZ);
  expect(u.getByTestId("coil-unrecorded-3").props.accessibilityLiveRegion).toBe("polite");
  await surer(u, true);
  expect(yazi(u)).toBe(HASTASIZ);
  await surer(u, false);
  expect(yazi(u)).toBeNull();
});

it("kaydı seçili olmayan, yalnız adı bilinen hasta adıyla gider", async () => {
  mockHasta = null; mockCanliHasta = { name: "Pamuk" };
  const u = await ekran();
  await bas(u, "Bobini başlat");
  expect(govdeler[0]).toMatchObject({ start: true, patient_id: "", patient_name: "Pamuk" });
  expect(yazi(u)).toBeNull();
});

it("araştırmada «örnek» der", async () => {
  mockHasta = null; mockKip = "researcher";
  const u = await ekran();
  await bas(u, "Bobini başlat");
  expect(yazi(u)).toBe("Örnek seçilmedi, bu sürüş kayda yazılmaz.");
});

it("bobin başlamadıysa yazı çıkmaz; durdurunca da kalkar", async () => {
  mockHasta = null; sonuc = { status: "error" };
  const u = await ekran();
  await bas(u, "Bobini başlat");
  expect(yazi(u)).toBeNull();
  sonuc = { status: "success" };
  await pause();
  await bas(u, "Bobini başlat");
  expect(yazi(u)).toBe(HASTASIZ);
  await bas(u, "Bobini durdur");
  expect(yazi(u)).toBeNull();
});

it("0 Hz durdurma değeridir: sürüş olmadığı için yazı çıkmaz", async () => {
  mockHasta = null;
  const u = await ekran();
  openCoilRows(u); // telefonda bobin satırı kapalı gelir
  await act(async () => { fireEvent.changeText(u.getAllByLabelText(anyCoil("Frekans (Hz)"))[3], "0"); }); // ilk kutu üst satırın
  await bas(u, "Bobini başlat");
  expect(govdeler[0]).toMatchObject({ start: true, freq: 0 });
  expect(yazi(u)).toBeNull();
});

it("GEÇ SEÇİLEN HASTA: sürerken hasta seçilip «Uygula»ya basılınca kayda geçer, yazı kalkar", async () => {
  mockHasta = null;
  const u = await ekran();
  await bas(u, "Bobini başlat");
  await surer(u, true);
  await uygula(u);
  expect(yazi(u)).toBe(HASTASIZ); // hâlâ kayıtsız
  await pause();
  mockHasta = { id: "p1", name: "Boncuk" };
  await act(async () => { u.rerender(<ControlScreen />); });
  await uygula(u);
  expect(govdeler[2]).toMatchObject({ start: true, patient_name: "Boncuk" });
  expect(yazi(u)).toBeNull();
});

it("KRİTİK: kaydı süren bobine hasta seçili olmayan ekrandan yeni değer verilince «kayda yazılmaz» denmez (sunucu kayda yazar)", async () => {
  mockHasta = null; mockSuren.add(3); // bobini başka ekran, hastası seçiliyken başlattı
  const u = await ekran();
  await uygula(u);
  expect(govdeler).toHaveLength(1);
  expect(yazi(u)).toBeNull();
});
