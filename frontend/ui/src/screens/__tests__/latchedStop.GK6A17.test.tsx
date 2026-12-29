// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A17 — ACİL DURDUR'a her basışta 1–2 sn boyunca seans kartı "VERİ DOĞRULANMADI · Bağlantı bayat", Seans ekranı "… seans sürüyor
 * olabilir" yazıyordu; bağlantı kopmamış, kart durmuştu. Durma doğrulandıysa iki ekran da durduğunu söyler; doğrulanmadıysa uyarı AYNEN kalır.
 * Gerçek: iki ekran, `useSessionControl`, seans kartı. Sahte: canlı veri bağlamı, ağ.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), apiGet: jest.fn(), apiPost: jest.fn(async () => ({ status: "success" })), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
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
import { act, cleanup, render, screen, within } from "@testing-library/react-native";
import i18n from "i18next";
import { kritikMetin } from "@/i18n/critical";
import { ControlScreen } from "@/screens/ControlScreen";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { apiGet } from "@/services/apiClient";
import { yerelTeyitsizDuyur } from "@/services/estopReasons";
import { gelisDamgala } from "@/services/twinBridge";
import { clockText } from "@/utils/clockText";

const T = (k: string): string => (i18n.t as unknown as (k: string) => string)(k);
const coils = (running: boolean) => [1, 2, 3, 4, 5, 6, 7].map((id) => ({
  id, running, connected: true, stm32Driven: true, frequencyHz: 50, dutyCycle: 25, objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
}));
const LATCH = { estopMandali: { aktif: true, neden: "manual", zaman: 1000 } };
const PROOF = { estopTeyit: { teyitli: true, kaynak: "estop", zaman: 1000.2, calisiyordu: true } };
const NO_ANSWER = { estopTeyit: { teyitli: false, kaynak: "stm_yanitsiz", zaman: 1000.3, calisiyordu: true } };
const REST = { coils: coils(false) };

/** Sunucunun mutabakat yanıtı seansı açık gösterirken (≤ 2 sn) canlı yayın parça parça gelir. */
const patch = (snap: object, over: object = {}) => {
  mockLive = { ...mockLive, ...over, snapshot: { ...(mockLive.snapshot as object), ...snap } };
};
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  const activeTreatment = { isActive: true, mode: "Manuel", frequencyHz: 50, intensityMt: 1, remainingMin: 0, elapsedSec: 600, durationSec: 1800 };
  gelisDamgala(activeTreatment, Date.now() / 1000);
  mockLive = {
    snapshot: { gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "" }, activeTreatment, coils: coils(true), notifications: [], system: {}, sessions: [] },
    wsConnected: true, eslesmemis: false, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  };
  jest.mocked(apiGet).mockImplementation((async (path: string, fallback: unknown) => (path === "/session/active"
    ? { is_active: true, mode: "Manuel", frequency: 50, intensity: 1, duration_minutes: 30, elapsed_sec: 600, remaining_sec: 1200 } : fallback ?? null)) as never);
});
afterEach(async () => { cleanup(); jest.useRealTimers(); await i18n.changeLanguage("tr"); });

const step = async (ms: number) => { await act(async () => { jest.advanceTimersByTime(ms); }); await act(async () => {}); };
const stopped = () => kritikMetin("guvenlik.acilDurdur.durduruldu");
const SCREENS = [["Ana Ekran", DashboardScreen, "ana-seans-karti"], ["Seans", ControlScreen, "kontrol-seans-karti"]] as const;

describe.each(SCREENS)("%s", (_name, Screen, id) => {
  const open = async () => { const u = render(<Screen />); await act(async () => {}); return u; };
  const card = () => within(screen.getByTestId(id));
  const has = (text: string) => card().queryAllByText(text).length > 0;
  /** Kartın söylediği: [durduruldu, veri doğrulanmadı, bağlantı bayat, AKTİF SEANS]. */
  const says = () => [has(stopped()), has(T("seans.kart.veriDogrulanmadi")), has(T("seans.kart.bayatBaglanti")), has(T("seans.kart.aktifSeans"))];
  const STOPPED = [true, false, false, false];
  const WARNING = [false, true, true, false];
  /** Seans ekranındaki satır; Ana Ekran'da yok. */
  const line = () => {
    const row = screen.queryByTestId("kontrol-seans-suruyor");
    return row === null ? null : [within(row).queryAllByText(stopped()).length > 0, within(row).queryAllByText(/olabilir/).length > 0, within(row).queryAllByText(/için seans sürüyor$/).length > 0];
  };
  const LINE = (which: "stopped" | "maybe") => (Screen === ControlScreen ? [which === "stopped", which === "maybe", false] : null);
  const show = async (u: Awaited<ReturnType<typeof open>>, snap: object, over: object = {}) => {
    patch(snap, over);
    await act(async () => { u.rerender(<Screen />); });
  };

  it.each([
    ["kilit bobinlerden önce", [LATCH, REST, PROOF]],
    ["kilit bobinlerden sonra", [REST, LATCH, PROOF]],
    ["teyit bobinlerden önce", [LATCH, PROOF, REST]],
  ])("KRİTİK SIRA (%s): son kanıt gelene dek uyarı, gelince 'durduruldu'; bağlantı yazısı yok", async (_order, messages) => {
    const u = await open();
    expect(says()).toEqual([false, false, false, true]);
    for (const [i, message] of messages.entries()) {
      await show(u, message);
      const locked = (mockLive.snapshot as { estopMandali?: object }).estopMandali !== undefined;
      if (i === messages.length - 1) expect([says(), line()]).toEqual([STOPPED, LINE("stopped")]);
      else if (locked) expect([i, says(), line()]).toEqual([i, WARNING, LINE("maybe")]);
    }
  });

  it.each<[string, object, object, boolean]>([
    ["bobin hâlâ çalışıyor görünüyor", { coils: coils(true) }, {}, false],
    ["kart yanıt vermiyor", NO_ANSWER, {}, false],
    ["kart bağlı değil", { stm: "warning" }, {}, false],
    ["sunucuyla bağlantı yok", {}, { wsConnected: false }, false],
    ["veri bayat", {}, { telemetryStale: true }, false],
    ["bu ekrandaki basış doğrulanamadı", {}, {}, true],
  ])("KRİTİK: %s → bugünkü uyarı aynen; 'durduruldu' geri alınır, durum düzelince döner", async (_reason, snap, over, local) => {
    const button = {};
    const u = await open();
    await show(u, { ...LATCH, ...REST, ...PROOF });
    expect(says()).toEqual(STOPPED);
    await act(async () => yerelTeyitsizDuyur(button, local));
    await show(u, snap, over);
    expect(says()).toEqual(WARNING);
    expect(line()?.slice(0, 2) ?? null).toEqual(LINE("maybe")?.slice(0, 2) ?? null);
    await act(async () => yerelTeyitsizDuyur(button, false));
    await show(u, { stm: "online", ...REST, ...PROOF }, { wsConnected: true, telemetryStale: false });
    expect(says()).toEqual(STOPPED);
  });

  it("KRİTİK: durdu yazarken süre işlemez, 'süre durdu' yazar; kilit kalkıp seans sürüyorsa kart yeniden canlıdır", async () => {
    const u = await open();
    await show(u, { ...LATCH, ...REST, ...PROOF });
    await step(1900);
    expect([has(clockText(600)), has(clockText(1200)), has(T("seans.kart.kalanDurdu")), has(T("seans.kart.kalanSonBilinen"))]).toEqual([true, true, true, false]);
    await show(u, { estopMandali: { aktif: false }, coils: coils(true) });
    expect(says()).toEqual([false, false, false, true]);
  });

  it("İngilizcede de yazar", async () => {
    await i18n.changeLanguage("en");
    const u = await open();
    await show(u, { ...LATCH, ...REST, ...PROOF });
    expect([has("All coils stopped"), has("DATA NOT VERIFIED")]).toEqual([true, false]);
  });
});
