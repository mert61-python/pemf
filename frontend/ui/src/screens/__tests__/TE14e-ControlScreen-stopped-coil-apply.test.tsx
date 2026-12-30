/**
 * TE-14 (e) (istem 120 R1c · tezgâh 15-12 NOTLAR 19:34) — durmuş bobin "Parametreleri Uygula" ile yeniden BAŞLAMAZ (tasarım: Uygula
 * yalnız ÇALIŞAN bobinleri günceller, control.json `uygulaKaynakBobin`). Sahip B5'i 0 Hz ile durdurdu, sonra 100 Hz + Uygula → B5
 * "hazır" kaldı, pencere yalnız "n bobin güncellendi" dedi; kullanıcı durmuş bobinin döneceğini sanıyordu.
 * SÖZLEŞME: seçili + bağlı ama durmuş bobin varsa sonuç penceresi "Bobin n durmuş — … yeniden başlatmak için …" der; yol GERÇEK düğme
 * adlarıyla (seansta: "Durdur" ile bitir + seansı başlatan düğme; seans dışında: kartın "Başlat"ı). Durmuş bobin İSTEĞE girmez
 * (sürüş kuralı AYNEN). Durum basıldığı ANDAKİ canlı veriden (GEÇ GELEN VERİ: telemetri sonradan "durdu" derse ileti onu söyler).
 * GERÇEK: ControlScreen + CoilParameterPanel. SAHTE: apiClient (ağ sınırı) · useSessionControl · canlı veri.
 */
const mockApiPost = jest.fn();
const mockAlert = jest.fn();
let mockAktif = false;
let mockTedavi: Record<string, unknown> | null = null;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: (...a: unknown[]) => mockAlert(...a),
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
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { ControlScreen } from "@/screens/ControlScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

const IDLER = [1, 2, 3, 4, 5, 6, 7];
const bobin = (id: number, running = true) => ({
  id, running, connected: true, stm32Driven: true, frequencyHz: running ? 100 : 0, dutyCycle: running ? 0.25 : 0,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
});
const snap = (durmus: number[]) => ({
  gateway: "online", mqtt: "online", stm: "online", espEtkin: false,
  patient: { name: "Fındık", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: true, mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 20, elapsedSec: 0, durationSec: 1200 },
  notifications: [],
  coils: IDLER.map((id) => bobin(id, !durmus.includes(id))),
  system: {}, sessions: [],
});
const seans = (tur: "toplu" | "bobin") => {
  mockAktif = true;
  mockTedavi = { mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 20, elapsedSec: 0, durationSec: 1200, isActive: true, baslatmaTuru: tur };
};

async function manuelEkran() {
  const u = render(<ControlScreen />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.sekme.manuel"))); });
  return u;
}
async function uygula(u: ReturnType<typeof render>) {
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.ekran.parametreleriUygula"))); });
}
const basarili = () =>
  mockApiPost.mockImplementation(async (yol: string, govde: { coil_ids?: number[] }) =>
    yol === "/coil/batch"
      ? { status: "success", results: (govde.coil_ids ?? []).map((id) => ({ coilId: id, status: "success" })) }
      : { status: "success" });
const govde = () => String(mockAlert.mock.calls[mockAlert.mock.calls.length - 1][1]);
const batchBobinleri = () => mockApiPost.mock.calls.filter((c) => c[0] === "/coil/batch").map((c) => c[1].coil_ids);

beforeEach(() => {
  laterPress(); // önceki testin "ekran az önce değişti" damgası (500 ms) buraya taşmasın: hızlı makinede bobin basışı yutuluyordu
  mockAktif = false;
  mockTedavi = null;
  mockApiPost.mockReset();
  mockAlert.mockReset();
  basarili();
});

it("KRİTİK TE-14 (e): 'Bobin Ayarlarıyla Başlat' seansında B5 durmuş → Uygula penceresi 'Bobin 5 durmuş' + Durdur → Bobin Ayarlarıyla Başlat yolunu söyler; B5 SÜRÜLMEZ", async () => {
  seans("bobin");
  mockSnap = snap([5]);
  const u = await manuelEkran();
  await uygula(u);
  expect(batchBobinleri()).toEqual([[1, 2, 3, 4, 6, 7]]); // tasarım AYNEN: durmuş bobin bu düğmeyle başlamaz
  expect(mockAlert.mock.calls[0][0]).toBe(T("kontrol.ekran.uygulandi"));
  const g = govde();
  expect(g).toContain("Bobin 5 durmuş");
  expect(g).toContain(
    T("kontrol.ekran.durmusBobinSeansta", {
      bobinler: "5", uygula: T("kontrol.ekran.parametreleriUygula"), durdur: T("kontrol.panel.durdur"), baslat: T("kontrol.ekran.bobinAyarlariylaBaslat"),
    }),
  );
  // Düğme adları GERÇEK (ekrandaki etiketlerle aynı metin)
  expect(g).toContain("\"Durdur\"");
  expect(g).toContain("\"Bobin Ayarlarıyla Başlat\"");
  expect(g).toContain("\"Parametreleri Uygula\"");
  expect(u.getByTestId("kontrol-durdur")).toBeTruthy();
  mockAktif = false; // söylenen yol: önce "Durdur" → seans biter, anılan Başlat görünür
  mockTedavi = null;
  await act(async () => { u.rerender(<ControlScreen />); });
  expect(u.getAllByText(T("kontrol.ekran.bobinAyarlariylaBaslat")).length).toBeGreaterThan(0);
});

it("TE-14 (e): Toplu Başlat seansında yol seansı başlatan düğmeyi söyler (Toplu Başlat)", async () => {
  seans("toplu");
  mockSnap = snap([2, 5]);
  const u = await manuelEkran();
  await uygula(u);
  expect(govde()).toContain(
    T("kontrol.ekran.durmusBobinSeansta", {
      bobinler: "2, 5", uygula: T("kontrol.ekran.parametreleriUygula"), durdur: T("kontrol.panel.durdur"), baslat: T("kontrol.ekran.topluBaslat"),
    }),
  );
  expect(govde()).toContain("\"Toplu Başlat\"");
});

it("TE-14 (e): seans DIŞI sürüşte yol kartın Başlat düğmesi", async () => {
  mockSnap = snap([3]);
  const u = await manuelEkran();
  await uygula(u);
  expect(govde()).toBe(
    [
      T("kontrol.ekran.uygulandiGovde", { count: 6, freq: 100, duty: 25, phase: 0, duration: 20 }),
      T("kontrol.ekran.durmusBobinSeansDisi", { bobinler: "3", uygula: T("kontrol.ekran.parametreleriUygula"), baslat: T("kontrol.panel.baslat") }),
    ].join("\n"),
  );
  expect(govde()).toContain("\"Başlat\"");
});

it("KARŞIT TE-14 (e): bütün seçili bobinler çalışıyorsa durmuş satırı YOK (pencere AYNEN)", async () => {
  seans("bobin");
  mockSnap = snap([]);
  const u = await manuelEkran();
  await uygula(u);
  expect(govde()).toBe(T("kontrol.ekran.uygulandiGovde", { count: 7, freq: 100, duty: 25, phase: 0, duration: 20 }));
  expect(govde()).not.toMatch(/durmuş/);
});

it("KARŞIT TE-14 (e): seçimden çıkarılan durmuş bobin anılmaz; seçili kalan durmuş bobin anılır", async () => {
  seans("bobin");
  mockSnap = snap([4, 5]);
  const u = await manuelEkran();
  const secimEtiketi = T("kontrol.ekran.bobinSecimEtiketi", { id: 5, secim: T("kontrol.ekran.secili"), baglanti: T("kontrol.ekran.cevrimici") });
  await act(async () => { fireEvent.press(u.getByLabelText(secimEtiketi)); }); // B5 seçimden çıkar
  await uygula(u);
  expect(govde()).not.toMatch(/Bobin 5 durmuş|, 5 durmuş/);
  expect(govde()).toContain("Bobin 4 durmuş");
});

it("KARŞIT TE-14 (e): bağlantısı olmayan (STM çevrimdışı) bobin 'durmuş' diye anılmaz", async () => {
  seans("bobin");
  mockSnap = { ...snap([5]), coils: [...snap([5]).coils, { ...bobin(8, false), stm32Driven: false, connected: false }] };
  const u = await manuelEkran();
  await uygula(u);
  expect(govde()).toContain("Bobin 5 durmuş");
  expect(govde()).not.toMatch(/8/);
});

it("GEÇ GELEN VERİ TE-14 (e): B5 ekran açıldıktan SONRA durursa (telemetri geç gelir) ileti basıldığı ANDAKİ durumu söyler", async () => {
  seans("bobin");
  mockSnap = snap([]);
  const u = await manuelEkran();
  mockSnap = snap([5]); // canlı veri sonradan: B5 durdu
  u.rerender(<ControlScreen />);
  await act(async () => {});
  await uygula(u);
  expect(govde()).toContain("Bobin 5 durmuş");
  expect(batchBobinleri()).toEqual([[1, 2, 3, 4, 6, 7]]);
});

it("TE-14 (e): 0 Hz ile HEPSİ durunca da (bobinlerDurduruldu penceresi) önceden durmuş bobin anılır", async () => {
  seans("bobin");
  mockSnap = snap([5]);
  mockApiPost.mockImplementation(async (yol: string, g: { coil_ids?: number[] }) =>
    yol === "/coil/batch"
      ? { status: "success", results: (g.coil_ids ?? []).map((id) => ({ coilId: id, status: "stopped" })) }
      : { status: "success" });
  const u = await manuelEkran();
  await uygula(u);
  expect(mockAlert.mock.calls[0][0]).toBe(T("kontrol.ekran.bobinlerDurduruldu"));
  expect(govde()).toBe(
    [
      T("kontrol.ekran.bobinDurdurulduGovde", { bobinler: "1, 2, 3, 4, 6, 7" }),
      T("kontrol.ekran.durmusBobinSeansta", {
        bobinler: "5", uygula: T("kontrol.ekran.parametreleriUygula"), durdur: T("kontrol.panel.durdur"), baslat: T("kontrol.ekran.bobinAyarlariylaBaslat"),
      }),
    ].join("\n"),
  );
});

it("TE-14 (e) EN: the stopped-coil line in English", async () => {
  await act(async () => { await i18n.changeLanguage("en"); });
  try {
    seans("bobin");
    mockSnap = snap([5]);
    const u = await manuelEkran();
    await uygula(u);
    expect(govde()).toContain("Coil 5 is stopped");
    expect(govde()).toContain(`end the session with "${T("kontrol.panel.durdur")}"`);
  } finally {
    await act(async () => { await i18n.changeLanguage("tr"); });
  }
});
