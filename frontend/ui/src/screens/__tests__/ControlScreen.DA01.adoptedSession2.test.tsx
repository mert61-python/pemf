// Author: mertaygn, cglrgrkn
/**
 * DA-01 / DA-02 (INC-A-78 TD-G86-4 · INC-B-50 DG-2 / DG-3) — KONTROL'de, bittiği görülmeden değişen seansın notu (Ana Ekran eşi:
 * DashboardScreen.INCA76). Kanca `isActive`'i düşürmeden 41 (Pamuk) biter, 42 (Boncuk) başlar; ad canlı görüntüden hemen, no 2 sn'lik mutabakattan.
 * GERÇEK: ControlScreen, useSessionControl, useSessionAdoption, apiClient. SAHTE: `fetch`, canlı görüntü, bağlamlar, not penceresi (`session` yakalanır).
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:65530/api", bridgeBaseUrl: "http://127.0.0.1:65530/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
type NotOturumu = { patientName: string; dbSessionId: number | null } | null;
let mockNot: NotOturumu = null;
jest.mock("@/components/domain/ObservationNotesModal", () => ({
  ObservationNotesModal: (p: { session: NotOturumu }) => { mockNot = p.session; return null; },
}));
let mockSnap: Record<string, unknown>;
let mockBagli = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: mockBagli, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => {
  const deger = () => ({ operator: "Dr. X", operatorEmail: "v@x.com", operators: [] });
  return { useOperator: deger, useOperatorOptional: deger };
});
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AppNavProvider } from "@/context/AppNavContext";
import { ControlScreen } from "@/screens/ControlScreen";

const Kabuk = () => <AppNavProvider navigateTo={() => {}}><ControlScreen /></AppNavProvider>;
type Ekran = ReturnType<typeof render>;
let suren: number | null = null;
let baslatilanNo = 41;
/** Verilirse `/session/stop` bununla (elle) yanıtlanır. */
let stopYaniti: Promise<Response> | null = null;
const yanit = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
const ilerle = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

function goruntu(aktif: boolean, ad: string) {
  mockSnap = {
    gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: ad ? { name: ad } : null, notifications: [], system: {}, sessions: [],
    activeTreatment: { isActive: aktif, mode: aktif ? "Otomatik" : "", frequencyHz: 15, intensityMt: 1, remainingMin: 30, elapsedSec: 0, durationSec: 1800 },
    coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: aktif, connected: true, stm32Driven: true, frequencyHz: 15, dutyCycle: 25, objectTemp: 30, magneticMt: 1 })),
  };
}
async function adim(u: Ekran, no: number | null, ad: string) {
  suren = no;
  goruntu(no !== null, ad);
  u.rerender(<Kabuk />);
  await ilerle(0);
}
async function ac(ad = ""): Promise<Ekran> {
  goruntu(false, ad);
  const u = render(<Kabuk />);
  await ilerle(0);
  return u;
}
const durdur = async (u: Ekran) => {
  await act(async () => void fireEvent.press(u.getByTestId("kontrol-seans-suruyor-durdur")));
  await ilerle(0);
};

beforeEach(() => {
  jest.useFakeTimers();
  mockBagli = true;
  suren = null;
  baslatilanNo = 41;
  stopYaniti = null;
  mockNot = null;
  (globalThis as { fetch?: unknown }).fetch = jest.fn(async (u: string) => {
    if (u.endsWith("/session/active")) return yanit(suren === null ? { is_active: false } : { is_active: true, db_session_id: suren, elapsed_sec: 0 });
    if (u.endsWith("/session/start")) return yanit({ status: "success", session: { db_session_id: baslatilanNo } });
    if (u.endsWith("/session/stop")) {
      if (stopYaniti) return stopYaniti;
      suren = null;
    }
    if (u.endsWith("/hardware/auto_preset")) return yanit({ status: "success", parameters: { freq: 50, duty: 25, duration: 20, intensity: 1 } });
    return yanit({ status: "success" });
  });
});
afterEach(() => jest.useRealTimers());

it("KRİTİK SIRA: 41 (Pamuk) izlenirken 42 (Boncuk) başladı, no öğrenilmeden durduruldu → not 41'e BAĞLANMAZ", async () => {
  const u = await ac();
  await adim(u, 41, "Pamuk");
  await ilerle(2100);
  await adim(u, 42, "Boncuk");
  await durdur(u);
  expect(mockNot).toMatchObject({ patientName: "Boncuk", dbSessionId: null });
});

it("KRİTİK SIRA: 41 BU ekrandan başlatıldı, bitti; 42 adsız (AI Pro) başladı → not adsız, 42'ye; 'Pamuk için seans sürüyor' demez", async () => {
  const u = await ac("Pamuk");
  await act(async () => void fireEvent.press(u.getByTestId("kontrol-hedef-0"))); // DA-07: doz dokunulan hedeften
  await ilerle(0);
  await act(async () => void fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")));
  await ilerle(0);
  await adim(u, 41, "Pamuk");
  expect(u.queryByText(i18n.t("kontrol.ekran.seansSuruyor", { ad: "Pamuk" }))).not.toBeNull();
  await adim(u, null, "");
  await adim(u, 42, "");
  expect(u.queryByText(i18n.t("kontrol.ekran.seansSuruyor", { ad: "Pamuk" }))).toBeNull();
  await ilerle(2100);
  await durdur(u);
  expect(mockNot).toMatchObject({ patientName: "", dbSessionId: 42 });
});

it("KARŞIT: bu ekrandan başlatılan seansın KENDİ canlı görüntüsü gelir → no (41) korunur, yeniden benimsenmez", async () => {
  const u = await ac("Pamuk");
  await act(async () => void fireEvent.press(u.getByTestId("kontrol-hedef-0"))); // DA-07: doz dokunulan hedeften
  await ilerle(0);
  await act(async () => void fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")));
  await ilerle(0);
  await adim(u, 41, "");
  await adim(u, 41, "Pamuk");
  await durdur(u);
  expect(mockNot).toMatchObject({ patientName: "Pamuk", dbSessionId: 41 });
});

it("KRİTİK SIRA: Durdur UÇUŞTAYKEN 42 başladı ve no'su geldi → not durdurulan seansın çiftiyle (Pamuk, 41)", async () => {
  const u = await ac();
  await adim(u, 41, "Pamuk");
  await ilerle(2100);
  let bitir!: (r: Response) => void;
  stopYaniti = new Promise((coz) => { bitir = coz; });
  await durdur(u);
  await adim(u, null, "");
  await adim(u, 42, "Boncuk");
  await ilerle(2100);
  await act(async () => bitir(yanit({ status: "success" })));
  await ilerle(0);
  expect(mockNot).toMatchObject({ patientName: "Pamuk", dbSessionId: 41 });
});

describe("DA-05 (INC-B-49 DG-4) — canlı bağlantı YOKKEN durdurulan seansın adı", () => {
  it("KRİTİK SIRA: bağlantı koptu, 41 (Pamuk) bitti, 42 başladı (no HTTP'den geldi, ad gelmedi) → not adsız, 42'ye; 'Pamuk' yazılmaz", async () => {
    const u = await ac();
    await adim(u, 41, "Pamuk");
    await ilerle(2100);
    mockBagli = false;
    await adim(u, 41, "Pamuk");
    suren = 42; // canlı görüntü donuk: hâlâ Pamuk
    await ilerle(2100);
    expect(u.queryByText(/Pamuk için seans/)).toBeNull();
    await durdur(u);
    expect(mockNot).toMatchObject({ patientName: "", dbSessionId: 42 });
  });

  it("KARŞIT: bağlantı koptu ama aynı seans (41) sürüyor → not Pamuk'un, 41'e", async () => {
    const u = await ac();
    await adim(u, 41, "Pamuk");
    await ilerle(2100);
    mockBagli = false;
    await adim(u, 41, "Pamuk");
    await ilerle(2100);
    await durdur(u);
    expect(mockNot).toMatchObject({ patientName: "Pamuk", dbSessionId: 41 });
  });

  it("KARŞIT: aynı hayvanın ARDIŞIK ikinci seansı (41 → 42, ikisi de Pamuk) sürerken bağlantı koptu → adı durur, not 42'ye", async () => {
    const u = await ac();
    await adim(u, 41, "Pamuk");
    await ilerle(2100);
    await adim(u, 42, "Pamuk");
    await ilerle(2100);
    mockBagli = false;
    await adim(u, 42, "Pamuk");
    await ilerle(2100);
    await durdur(u);
    expect(mockNot).toMatchObject({ patientName: "Pamuk", dbSessionId: 42 });
  });
});
