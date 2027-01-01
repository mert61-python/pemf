// Author: mertaygn, cglrgrkn
/**
 * BG79 (GK6) — program seans ortasında kapandı: Ana Ekran ve Seans "VERİ DOĞRULANMADI" diyordu ama GEÇEN / KALAN işliyordu. İki ekranda da süre
 * son doğrulanan değerde durur ve son bilinen değer olduğu yazar; bilgi dönünce sunucunun süresinden sürer (telefonun ağı koptuysa ileri atlar).
 * Durdur ile ACİL DURDUR bayatken de basılır. Gerçek: iki ekran, `useSessionControl`, seans kartı. Sahte: canlı veri bağlamı, ağ.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(), apiPost: jest.fn(async () => ({ status: "success" })), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
jest.mock("@/services/emergencyStop", () => ({
  performEmergencyStop: jest.fn(async () => ({ confirmed: true })), EMERGENCY_STOP_UNCONFIRMED_TITLE: "UYARI", EMERGENCY_STOP_UNCONFIRMED_BODY: "gövde",
}));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
let mockLive: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockLive }));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X", operatorEmail: "v@x.com" }), useOperatorOptional: () => ({ operatorEmail: "v@x.com" }) }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react-native";
import i18n from "i18next";
import { apiGet, apiPost } from "@/services/apiClient";
import { performEmergencyStop } from "@/services/emergencyStop";
import { gelisDamgala } from "@/services/twinBridge";
import { kritikMetin } from "@/i18n/critical";
import { ControlScreen } from "@/screens/ControlScreen";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { clockText } from "@/utils/clockText";
import { useShownSessionTime } from "@/hooks/useShownSessionTime";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const coils = [1, 2, 3, 4, 5, 6, 7].map((id) => ({
  id, running: true, connected: true, stm32Driven: true, frequencyHz: 50, dutyCycle: 25, objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
}));
/** Sunucunun saati: `serverAt` anından beri işler. `null` = program kapalı. */
let server: { elapsed: number; at: number } | null;
/** Sunucunun seans numarası; null = eski sunucu. */
let sessionNo: number | null;
const serverAt = (elapsed: number) => { server = { elapsed, at: Date.now() }; };
const served = () => {
  if (!server) return null;
  const elapsed = server.elapsed + Math.floor((Date.now() - server.at) / 1000);
  return { is_active: true, mode: "Manuel", frequency: 50, intensity: 1, duration_minutes: 30, elapsed_sec: elapsed, remaining_sec: 1800 - elapsed, ...(sessionNo === null ? {} : { db_session_id: sessionNo }) };
};
/** Canlı yayın: geçen `elapsed` sn, toplam 30 dk. `over` bağlantıyı, `snap` kartı bozar. */
const live = (elapsed: number, over: object = {}, snap: object = {}) => {
  const activeTreatment = { isActive: true, mode: "Manuel", frequencyHz: 50, intensityMt: 1, remainingMin: 0, elapsedSec: elapsed, durationSec: 1800 };
  gelisDamgala(activeTreatment, Date.now() / 1000);
  mockLive = {
    snapshot: { gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: "Pamuk", species: "Kedi", breed: "", owner: "" }, activeTreatment, coils, notifications: [], system: {}, sessions: [], ...snap },
    wsConnected: true, eslesmemis: false, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false, ...over,
  };
};
/** Program kapandı: canlı yayın kesilir, `/session/active` yanıt vermez; son bilinen canlı durum ekranda kalır. */
const lost = () => { server = null; mockLive = { ...mockLive, wsConnected: false, connectionQuality: "offline" }; };

const SCREENS = [["Ana Ekran", DashboardScreen, "ana-seans-karti"], ["Seans", ControlScreen, "kontrol-seans-karti"]] as const;
const step = async (ms = 1000) => { await act(async () => { jest.advanceTimersByTime(ms); }); await act(async () => {}); };
const card = (id: string) => within(screen.getByTestId(id));
/** [geçen, kalan] yazısı; `known`: etiketler "SON BİLİNEN" mi. */
const times = (id: string, elapsed: number) => [card(id).queryByText(clockText(elapsed)) !== null, card(id).queryByText(clockText(1800 - elapsed)) !== null];
const known = (id: string) => [card(id).queryByText(T("seans.kart.gecenSonBilinen")) !== null, card(id).queryByText(T("seans.kart.kalanSonBilinen")) !== null];

/** Son doğrulanan süre ekrandan ekrana taşınır: önceki testin seansı biter, yoksa bu testin seansı onun devamı sanılır. */
const endPreviousSession = () => {
  const session = { stale: false, awaitingFirstData: false, elapsedSec: 1, remainingSec: 0, sessionId: null };
  const h = renderHook(useShownSessionTime, { initialProps: { ...session, active: true } });
  h.rerender({ ...session, active: false });
  h.unmount();
};

beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  jest.clearAllMocks();
  sessionNo = null;
  serverAt(600);
  live(600);
  jest.mocked(apiGet).mockImplementation((async (path: string, fallback: unknown) => (path === "/session/active" ? served() : fallback ?? null)) as never);
  endPreviousSession();
});
afterEach(() => { cleanup(); jest.useRealTimers(); });

const open = async (Screen: React.ComponentType) => { const u = render(<Screen />); await act(async () => {}); return u; };

describe.each(SCREENS)("%s", (_name, Screen, id) => {
  it("KRİTİK: bayata geçince 5 sn boyunca geçen ve kalan süre sabit, son bilinen olduğu yazar; bilgi dönünce sunucunun süresinden sürer", async () => {
    const u = await open(Screen);
    await step(2000);
    expect([times(id, 602), known(id)]).toEqual([[true, true], [false, false]]);
    lost();
    u.rerender(<Screen />);
    for (let i = 0; i <= 5; i += 1) {
      expect([i, times(id, 602), known(id)]).toEqual([i, [true, true], [true, true]]);
      expect(card(id).getByText(T("seans.kart.veriDogrulanmadi"))).toBeTruthy();
      await step();
    }
    // Telefonun ağı kopmuştu, seans cihazda sürüyordu: süre ileri atlar.
    serverAt(700);
    live(700);
    u.rerender(<Screen />);
    await step(2100);
    expect([times(id, 702), known(id)]).toEqual([[true, true], [false, false]]);
  });

  it("KRİTİK: süre dururken Durdur ve ACİL DURDUR basılır", async () => {
    const u = await open(Screen);
    lost();
    u.rerender(<Screen />);
    await step(3000);
    await act(async () => { fireEvent.press(card(id).getByLabelText(kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi"))); });
    expect(performEmergencyStop).toHaveBeenCalledTimes(1);
    u.unmount();
    serverAt(600);
    live(600);
    const again = await open(Screen);
    lost();
    again.rerender(<Screen />);
    await step(3000);
    await act(async () => { fireEvent.press(card(id).getByLabelText(T("seans.kart.durdurEtiketi"))); });
    expect(jest.mocked(apiPost).mock.calls.map((c) => c[0])).toContain("/session/stop");
  });

  it("KRİTİK: yeni seansın ilk bilgisi beklenirken süre işler ('BAŞLIYOR'); bilgi hiç gelmezse 4. saniyede durur", async () => {
    serverAt(0);
    live(0, { telemetryStale: true });
    await open(Screen);
    for (const s of [0, 1, 2, 3]) {
      expect([s, times(id, s), card(id).queryByText(T("seans.kart.basliyor")) !== null]).toEqual([s, [true, true], true]);
      await step();
    }
    for (let i = 0; i < 3; i += 1) {
      expect([times(id, 4), known(id), card(id).queryByText(T("seans.kart.basliyor")) !== null]).toEqual([[true, true], [true, true], false]);
      await step();
    }
  });

  it("KRİTİK: ilk saniyelerde bilgi bir kez gelip kesilirse sonradan açılan ekran 'BAŞLIYOR'da kalmaz: süre durur, doğrulanmadığı yazar", async () => {
    const Other = Screen === DashboardScreen ? ControlScreen : DashboardScreen;
    serverAt(1);
    live(1);
    const first = await open(Other);
    live(1, { telemetryStale: true });
    first.rerender(<Other />);
    await step(5000);
    first.unmount();
    await open(Screen);
    await step(1000);
    expect([times(id, 1), known(id), card(id).queryByText(T("seans.kart.basliyor")) !== null]).toEqual([[true, true], [true, true], false]);
    expect(card(id).getByText(T("seans.kart.veriDogrulanmadi"))).toBeTruthy();
  });

  it("KRİTİK H4: seans izlenmezken bitip yenisi başladıysa eski seansın süresi 'SON BİLİNEN' diye yazılmaz", async () => {
    const Other = Screen === DashboardScreen ? ControlScreen : DashboardScreen;
    sessionNo = 10;
    const first = await open(Other);
    await step(2000);
    first.unmount();
    // Kart yanıt vermiyor: yeni seansın süresi de doğrulanamıyor.
    sessionNo = 11;
    serverAt(1000);
    live(1000, {}, { stm: "offline" });
    await open(Screen);
    expect([times(id, 1000), times(id, 602), known(id)]).toEqual([[true, true], [false, false], [true, true]]);
  });
});

it("KRİTİK: bayatken ekran değişince iki ekran aynı sayıyı yazar", async () => {
  const home = await open(DashboardScreen);
  await step(2000);
  live(602, {}, { stm: "offline" }); // kart kablosu çekildi: sunucu yanıt veriyor, seansın durumu doğrulanamıyor
  home.rerender(<DashboardScreen />);
  await step(4000);
  expect([times("ana-seans-karti", 602), known("ana-seans-karti")]).toEqual([[true, true], [true, true]]);
  home.unmount();
  await open(ControlScreen);
  await step(2000);
  expect([times("kontrol-seans-karti", 602), known("kontrol-seans-karti")]).toEqual([[true, true], [true, true]]);
});
