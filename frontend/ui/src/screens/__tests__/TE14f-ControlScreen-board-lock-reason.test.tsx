/**
 * TE-14 (f) (istem 120 R1c · tezgâh 15-12 NOTLAR 19:34) — Toplu Başlat seansında bobin kartlarının girişleri kilitli kalıyor, ekranda
 * NEDENİ yazmıyordu (sahip "kartlar kilitli" dedi). SÖZLEŞME: seans yüzünden kilitli kart nedenini ve gerçek yolu (düğme adlarıyla)
 * yazar; "Bobin Ayarlarıyla Başlat" seansında girişler açık olduğu için yalnız kartın kendi düğmesi için yazar; seans yokken ve
 * kilit bağlantıdan geliyorsa YAZMAZ (onun kendi iletisi var). Durdur düğmesi hiçbir durumda kilitlenmez.
 * GEÇ GELEN VERİ: seansın başlatma türü sonradan öğrenilirse (yeniden açılış / seans benimseme) metin yeniden hesaplanır.
 * GERÇEK: ControlScreen + CoilParameterPanel + katalog. SAHTE: apiClient (ağ sınırı) · useSessionControl · canlı veri.
 */
const mockApiPost = jest.fn();
let mockAktif = false;
let mockTedavi: Record<string, unknown> | null = null;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockAktif, treatment: mockTedavi, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(async () => true), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(),
    benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockSnap: any;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X", operatorEmail: "v@x.com" }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), selectedPatient: { id: "p-9", name: "Fındık" } }),
}));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { ControlScreen } from "@/screens/ControlScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

const IDLER = [1, 2, 3, 4, 5, 6, 7];
const snap = (stm: "online" | "offline" = "online") => ({
  gateway: "online", mqtt: "online", stm, espEtkin: false,
  patient: { name: "Fındık", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: true, mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 20, elapsedSec: 0, durationSec: 1200 },
  notifications: [],
  coils: IDLER.map((id) => ({
    id, running: stm === "online", connected: stm === "online", stm32Driven: true, frequencyHz: 100, dutyCycle: 0.25,
    objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
  })),
  system: {}, sessions: [],
});
const seans = (tur: "toplu" | "bobin" | null) => {
  mockAktif = true;
  mockTedavi = { mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 20, elapsedSec: 0, durationSec: 1200, isActive: true, baslatmaTuru: tur };
};
async function manuelEkran() {
  const u = render(<ControlScreen />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.sekme.manuel"))); });
  return u;
}
const neden = (u: ReturnType<typeof render>, id: number) => {
  const d = u.queryByTestId(`bobin-kilit-nedeni-${id}`);
  return d ? String(d.props.children) : null;
};
const TOPLU = () => T("kontrol.ekran.kartKilidiToplu", { toplu: T("kontrol.ekran.topluBaslat"), uygula: T("kontrol.ekran.parametreleriUygula") });
const BOBIN = () => T("kontrol.ekran.kartKilidiBobin", { uygula: T("kontrol.ekran.parametreleriUygula") });

beforeEach(() => {
  mockAktif = false;
  mockTedavi = null;
  mockSnap = snap();
  mockApiPost.mockReset();
  mockApiPost.mockResolvedValue({ status: "success" });
});

it("KRİTİK TE-14 (f): Toplu Başlat seansında HER kilitli kart nedeni + yolu GERÇEK düğme adlarıyla yazar", async () => {
  seans("toplu");
  const u = await manuelEkran();
  for (const id of IDLER) expect(neden(u, id)).toBe(TOPLU());
  expect(neden(u, 1)).toContain("\"▶ Toplu Başlat\"");
  expect(neden(u, 1)).toContain("\"🔄 Parametreleri Uygula\"");
  // Anılan düğmeler ekranda gerçekten var
  expect(u.getByText(T("kontrol.ekran.topluBaslat"))).toBeTruthy();
  expect(u.getByText(T("kontrol.ekran.parametreleriUygula"))).toBeTruthy();
});

it("TE-14 (f): Bobin Ayarlarıyla Başlat seansında girişler açık — kart yalnız KENDİ düğmesinin kilidini söyler", async () => {
  seans("bobin");
  const u = await manuelEkran();
  expect(neden(u, 3)).toBe(BOBIN());
  expect(neden(u, 3)).not.toContain(T("kontrol.ekran.topluBaslat"));
});

it("KARŞIT TE-14 (f): seans yokken kart kilitli değil → neden satırı YOK", async () => {
  const u = await manuelEkran();
  for (const id of IDLER) expect(neden(u, id)).toBeNull();
});

it("KARŞIT TE-14 (f): kilit BAĞLANTIDAN geliyorsa (STM çevrimdışı) seans nedeni yazılmaz", async () => {
  seans("toplu");
  mockSnap = snap("offline");
  const u = await manuelEkran();
  expect(neden(u, 1)).toBeNull();
  expect(u.getAllByText(T("kontrol.panel.bobinBagliDegil")).length).toBeGreaterThan(0);
});

it("GEÇ GELEN VERİ TE-14 (f): başlatma türü sonradan 'toplu' öğrenilir → neden yeniden hesaplanır; seans bitince kalkar", async () => {
  seans(null);
  const u = await manuelEkran();
  expect(neden(u, 2)).toBe(BOBIN());
  seans("toplu");
  u.rerender(<ControlScreen />);
  await act(async () => {});
  expect(neden(u, 2)).toBe(TOPLU());
  mockAktif = false;
  mockTedavi = null;
  u.rerender(<ControlScreen />);
  await act(async () => {});
  expect(neden(u, 2)).toBeNull();
});

it("TE-14 (f): kilitliyken de kartın Durdur'u çalışır (durdurma hiçbir kapıya bağlanmaz)", async () => {
  seans("toplu");
  const u = await manuelEkran();
  mockApiPost.mockClear();
  await act(async () => { fireEvent.press(u.getAllByLabelText(T("kontrol.panel.durdurEtiketi"))[0]); });
  expect(mockApiPost.mock.calls.some((c) => c[1]?.start === false)).toBe(true);
});

it("TE-14 (f) EN: the lock reason in English", async () => {
  await act(async () => { await i18n.changeLanguage("en"); });
  try {
    seans("toplu");
    const u = await manuelEkran();
    expect(neden(u, 1)).toContain("Card locked — the session was started with \"▶ Bulk Start\"");
  } finally {
    await act(async () => { await i18n.changeLanguage("tr"); });
  }
});
