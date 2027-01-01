// Author: mertaygn, cglrgrkn
/**
 * BG92 sınıfı (GK6c YENİ-C20 + R4, 30-12) — içerik parmağın altında yer değiştirince çift basışın ikincisi Başlat'a düşüyor, bobin ONAYSIZ
 * sürülüyordu: telefonda Ana Ekran «▶ Seans» (seans), yan telefonda hasta sayfası «Seans başlat» (tek bobin). Burada Kontrol'ün İÇİNDEKİ
 * yollar: hasta seçimi, kapanan liste, değişen sekme, giren çalışma uyarısı, bobin kartı, tedavi hedefi. Durdurma hiçbirinde beklemez.
 * GERÇEK: ControlScreen, CoilParameterPanel, PatientGate, QuickPatient, AppNavProvider, useTapGuard. SAHTE: ağ, seans servisi, bağlamlar.
 */
const mockGet = jest.fn(async (path: string) => (path.split("?")[0] === "/patients" ? { data: [{ id: "p-9", name: "Fındık" }] } : null));
const mockPost = jest.fn();
const mockStart = jest.fn(async (..._a: unknown[]) => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: (path: string) => mockGet(path),
  apiPost: (...a: unknown[]) => mockPost(...a),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: (...a: unknown[]) => mockStart(...a), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(),
    benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
let mockSnap: unknown;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => {
  const value = () => ({ operator: "Dr. X", operatorEmail: "v@x.com", operators: [] });
  return { useOperator: value, useOperatorOptional: value };
});
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { AppNavProvider } from "@/context/AppNavContext";
import { markScreenChange, TAP_GUARD_MS } from "@/hooks/useTapGuard";
import { ControlScreen } from "@/screens/ControlScreen";
import { openCoilRows } from "./controlScreenKit";
import { anyCoil } from "@/components/domain/__tests__/coilLabel";

type U = ReturnType<typeof render>;
const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const snap = (running: number[] = []) => ({
  gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: null,
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [], system: {}, sessions: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
    id, running: running.includes(id), connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0,
    objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
  })),
});
const app = () => <AppNavProvider navigateTo={() => {}}><ControlScreen /></AppNavProvider>;
const pass = (ms = TAP_GUARD_MS) => act(async () => { jest.advanceTimersByTime(ms); });
const press = (node: Parameters<typeof fireEvent.press>[0]) => act(async () => { fireEvent.press(node); });
const startBulk = (u: U) => press(u.getByTestId("kontrol-toplu-baslat"));
const starts = () => mockStart.mock.calls.length;
/** Karta giden tekil komutlar: `[bobin, başlat mı]`. */
const coilCalls = () => mockPost.mock.calls.filter((c) => /^\/coil\/\d+\/control$/.test(c[0])).map((c) => [Number(c[0].split("/")[2]), c[1].start]);

/** Her test kendi dakikasında: öncekinin ilerletilmiş saatiyle damgalanan kapanış bu testin sekmesini bekletmesin. */
let clock = Date.now();
beforeEach(() => {
  jest.useFakeTimers({ now: (clock += 600_000) });
  mockSnap = snap();
  mockPost.mockReset();
  mockPost.mockResolvedValue({ status: "success" });
  mockGet.mockClear();
  mockStart.mockClear();
});
afterEach(() => jest.useRealTimers());

/** Manuel sekmesi açık, satırlar açık, son değişiklikten bu yana yeterince zaman geçti. */
async function manual(): Promise<U> {
  const u = render(app());
  await act(async () => {});
  await press(u.getByTestId("kontrol-sekme-manual"));
  openCoilRows(u);
  await pass();
  return u;
}
const openList = async (u: U) => { await press(u.getAllByLabelText(T("hasta.sozluk.klinik.secKisa"))[0]); };
const rows = (u: U) => u.getAllByLabelText(T("hasta.kapi.secEtiketi", { name: "Fındık" }));
/** İkinci basış hiçbir şey başlatmaz; yarım saniye sonraki bilinçli basış başlatır. */
async function secondPressIsHeld(u: U) {
  await pass(120);
  await startBulk(u);
  expect(starts()).toBe(0);
  await pass();
  await startBulk(u);
  expect(starts()).toBe(1);
}

it("KRİTİK: hastasız Başlat → hızlı listeden hasta seçilir, Başlat yukarı kayar → ikinci basış seans BAŞLATMAZ", async () => {
  const u = await manual();
  await startBulk(u);
  await pass();
  await press(within(u.getByTestId("kontrol-hasta-hizli")).getByLabelText(T("hasta.kapi.secEtiketi", { name: "Fındık" })));
  expect(u.queryByTestId("kontrol-hasta-hizli")).toBeNull(); // aparat: panel kalktı, hasta seçildi
  await secondPressIsHeld(u);
});

it("KRİTİK: üstteki listeden hasta seçilince de; liste seçim yapmadan kapanınca da ikinci basış BAŞLATMAZ", async () => {
  const u = await manual();
  await openList(u);
  await pass();
  await press(rows(u)[0]);
  await secondPressIsHeld(u);

  mockStart.mockClear();
  await press(u.getByLabelText(T("hasta.kapi.degistirEtiketi", { tekil: T("hasta.sozluk.klinik.tekil"), name: "Fındık" })));
  await pass();
  await press(u.getByLabelText(T("ortak.kapat")));
  await secondPressIsHeld(u);
});

it("KRİTİK: sekme değişince (kayıtlı ayar «Yükle» de Manuel'e geçirir) ikinci basış BAŞLATMAZ", async () => {
  const u = await manual();
  await openList(u);
  await press(rows(u)[0]);
  await pass();
  await press(u.getByTestId("kontrol-sekme-automatic"));
  await press(u.getByTestId("kontrol-sekme-manual")); // sekmeden sekmeye geçiş beklemez
  await secondPressIsHeld(u);
});

it("KRİTİK: Hazır ayar'da hedef seçiliyken hasta seçilince ya da üstteki pencere kapanınca ikinci basış seans BAŞLATMAZ; yarım saniye sonra başlatır", async () => {
  mockPost.mockImplementation(async (path: string) => (path === "/hardware/auto_preset"
    ? { status: "success", parameters: { freq: 50, duty: 25, duration: 20, intensity: 1 } } : { status: "success" }));
  const u = await manual();
  await press(u.getByTestId("kontrol-sekme-automatic"));
  await pass();
  await press(u.getByTestId("kontrol-hedef-0"));
  await openList(u);
  await press(rows(u)[0]);
  await pass(120);
  const button = () => u.getByTestId("kontrol-otomatik-baslat");
  const start = () => press(button());
  expect(button().props.accessibilityState).toMatchObject({ disabled: false }); // aparat: basışı düğmenin kapalı oluşu tutmuyor
  await start();
  expect(starts()).toBe(0);
  await pass();
  markScreenChange(); // üstünde açık duran pencere kapandı (Kontrol yeniden çizilmez)
  await start();
  expect(starts()).toBe(0);
  await pass();
  await start();
  expect(starts()).toBe(1);
});

it("KRİTİK: bobin kartı — ekran yeni açıldıysa «Bobini başlat» bekler, «Bobini durdur» BEKLEMEZ", async () => {
  const u = await manual();
  const start = () => press(u.getAllByLabelText(anyCoil(T("kontrol.panel.baslatEtiketi")))[2]);
  markScreenChange();
  await start();
  await press(u.getAllByLabelText(anyCoil(T("kontrol.panel.durdurEtiketi")))[2]);
  expect(coilCalls()).toEqual([[3, false]]);
  await pass();
  await start();
  expect(coilCalls()).toEqual([[3, false], [3, true]]);
});

it("KRİTİK: bir bobin başlayınca giren uyarı kartları aşağı iter → ikinci basış BAŞKA bobini başlatmaz; çalışan bobinde «Uygula» beklemez", async () => {
  const u = await manual();
  mockSnap = snap([1]);
  await act(async () => { u.rerender(app()); });
  expect(u.queryByTestId("kontrol-donanim-uyarisi")).not.toBeNull(); // aparat
  await press(u.getAllByLabelText(anyCoil(T("kontrol.panel.baslatEtiketi")))[0]);
  expect(coilCalls()).toEqual([]);
  await press(u.getByLabelText(anyCoil(T("kontrol.panel.guncelleEtiketi"))));
  expect(coilCalls()).toEqual([[1, true]]);
  await pass();
  await press(u.getAllByLabelText(anyCoil(T("kontrol.panel.baslatEtiketi")))[0]);
  expect(coilCalls()).toEqual([[1, true], [2, true]]);
});

it("KRİTİK: kartın «Durdur»u yerini «Başlat»a bırakınca (öteki bobin çalışırken de) ikinci basış bobini yeniden sürmez", async () => {
  mockSnap = snap([1, 4]);
  const u = await manual();
  mockSnap = snap([4]);
  await act(async () => { u.rerender(app()); });
  await press(u.getAllByLabelText(anyCoil(T("kontrol.panel.baslatEtiketi")))[0]);
  expect(coilCalls()).toEqual([]);
  // Öteki duran bobin beklemez: yerleşimi değişen yalnız bu karttır.
  await press(u.getAllByLabelText(anyCoil(T("kontrol.panel.baslatEtiketi")))[1]);
  expect(coilCalls()).toEqual([[2, true]]);
  await pass();
  await press(u.getAllByLabelText(anyCoil(T("kontrol.panel.baslatEtiketi")))[0]);
  expect(coilCalls()).toEqual([[2, true], [1, true]]);
});

it("KRİTİK: hızlı listeden seçime çift basış bobini sessizce seçimden çıkarmaz (seans 6 bobinle gitmesin); yarım saniye sonra çıkarır", async () => {
  const u = await manual();
  const coil = () => u.getAllByLabelText(new RegExp(`^Bobin 3, ${T("kontrol.ekran.secili")},`))[0];
  await openList(u);
  await press(rows(u)[0]);
  await press(coil());
  expect(coil()).toBeTruthy();
  await pass();
  await press(coil());
  await startBulk(u);
  expect(mockStart.mock.calls.map((c) => (c[0] as { coilIds: number[] }).coilIds)).toEqual([[1, 2, 4, 5, 6, 7]]);
});

it("KRİTİK: hasta seçimine çift basışın ikincisi alttaki sekmeyi açmaz (yatay telefonda «AI Pro» açılıyordu); yarım saniye sonra açar", async () => {
  const u = await manual();
  const chosen = () => (u.getByTestId("kontrol-sekme-manual").props.accessibilityState as { selected?: boolean }).selected;
  await openList(u);
  await press(rows(u)[0]);
  await pass(120);
  await press(u.getByTestId("kontrol-sekme-aipro"));
  expect(chosen()).toBe(true);
  await pass();
  await press(u.getByTestId("kontrol-sekme-aipro"));
  expect(chosen()).toBe(false);
});

it("ekran yeni açıldıysa ikinci basış tedavi hedefini değiştirmez", async () => {
  const u = await manual();
  await press(u.getByTestId("kontrol-sekme-automatic"));
  const asked = () => [...mockGet.mock.calls, ...mockPost.mock.calls].filter((c) => String(c[0]).includes("auto_preset")).length;
  await press(u.getByTestId("kontrol-hedef-3"));
  expect(asked()).toBe(0);
  await pass();
  await press(u.getByTestId("kontrol-hedef-3"));
  expect(asked()).toBe(1); // hedefin değerleri sunucudan istenir
});
