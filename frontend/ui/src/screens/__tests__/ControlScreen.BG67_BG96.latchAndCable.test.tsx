// Author: mertaygn, cglrgrkn
/**
 * BG67 — başlatma kilit yüzünden olmadıysa öndeki pencere nedeni + yapılacağı yazar (sunucu yanıtı yalnız "MANDALLI" der).
 * BG96 — kablo çekilince / cihaz kilitlenince yeşil "… için seans sürüyor" kalmaz; kart da bayat çizilir.
 */
const mockAlert = jest.fn();
const mockKilit = jest.fn<Promise<{ title: string; body: string } | null>, []>();
jest.mock("@/services/apiClient", () => ({ apiPost: jest.fn(async () => null), apiGet: jest.fn(async () => null), platformAlert: (...a: unknown[]) => mockAlert(...a), platformConfirm: jest.fn(async () => true) }));
jest.mock("@/services/latchNotice", () => ({ ...jest.requireActual("@/services/latchNotice"), latchNotice: () => mockKilit() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
let mockAktif = false;
let mockSonHata: string | null = null;
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockAktif, treatment: mockAktif ? { mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 5, elapsedSec: 10, durationSec: 300, isActive: true } : null,
    elapsedSec: 10, remainingSec: 290, loading: false, stopping: false, error: null, lastError: () => mockSonHata,
    startSession: jest.fn(async () => false), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0 }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X", operatorEmail: "v@x.com" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), selectedPatient: { id: "p1", name: "Boncuk" } }) }));
let mockKartBayat: boolean | undefined;
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: (p: { stale?: boolean }) => { mockKartBayat = p.stale; return null; } }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { TAP_GUARD_MS } from "@/hooks/useTapGuard";
import { ControlScreen } from "@/screens/ControlScreen";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const bobin = (id: number, running: boolean) => ({ id, running, connected: true, stm32Driven: true, frequencyHz: 100, dutyCycle: 25, objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [] });
const anlik = (o: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "" },
  activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [], coils: [1, 2, 3, 4, 5, 6, 7].map((i) => bobin(i, false)), system: {}, sessions: [], ...o,
});
const ekran = async () => {
  const u = render(<ControlScreen />);
  await act(async () => {});
  return u;
};
beforeEach(() => { mockAlert.mockClear(); mockKilit.mockReset(); mockKilit.mockResolvedValue(null); mockAktif = false; mockSonHata = null; mockSnap = anlik(); });

describe("BG67 — başlamayan seansın penceresi", () => {
  const baslat = async (sekme: string, dugme: string) => {
    const u = await ekran();
    await act(async () => { fireEvent.press(u.getByText(T(sekme))); });
    if (sekme.endsWith("hazirAyar")) await act(async () => { fireEvent.press(u.getByTestId("kontrol-oneri-elle-sec")); });
    await act(async () => { fireEvent.press(u.getByText(T(dugme))); });
  };
  const KILIT = { title: "KİLİTLİ", body: "Neden: kart komutları reddetti." };

  it("KRİTİK: cihaz kilitliyse neden yazar, sunucunun kısa yanıtı değil", async () => {
    mockSonHata = "ACİL DURDURMA MANDALLI";
    mockKilit.mockResolvedValue(KILIT);
    await baslat("kontrol.sekme.manuel", "kontrol.ekran.topluBaslat");
    expect(mockAlert.mock.calls).toEqual([[KILIT.title, KILIT.body]]);
  });
  it("KARŞIT: kilit yoksa sunucunun gerekçesi; o da yoksa genel cümle", async () => {
    mockSonHata = "Hasta kaydı bulunamadı.";
    await baslat("kontrol.sekme.manuel", "kontrol.ekran.topluBaslat");
    expect(mockAlert).toHaveBeenLastCalledWith(T("ayarlar.sistemDurumu.hata"), "Hasta kaydı bulunamadı.");
    mockSonHata = null;
    await baslat("kontrol.sekme.manuel", "kontrol.ekran.topluBaslat");
    expect(mockAlert).toHaveBeenLastCalledWith(T("ayarlar.sistemDurumu.hata"), T("kontrol.ekran.manuelBaslatilamadi"));
  });
});

describe("BG96 — süren seans satırı", () => {
  beforeEach(() => { mockAktif = true; });
  const SURUYOR = () => T("kontrol.ekran.seansSuruyor", { ad: "Boncuk" });
  const BAYAT = () => T("kontrol.ekran.seansSuruyorBayat", { ad: "Boncuk" });

  it("KARŞIT: kart bağlıyken 'sürüyor' yazar", async () => {
    const u = await ekran();
    expect(u.getByTestId("kontrol-seans-suruyor")).toHaveTextContent(SURUYOR(), { exact: false });
    expect(mockKartBayat).toBe(false);
  });
  it.each([["kablo çekildi", { stm: "offline" }], ["cihaz kilitlendi", { estopMandali: { aktif: true, neden: "manual" } }]])(
    "KRİTİK (GEÇ GELEN): %s → 'sürüyor' kalkar, düzelince döner", async (_ad, o) => {
      const u = await ekran();
      mockSnap = anlik(o);
      await act(async () => { u.rerender(<ControlScreen />); });
      expect(u.getByTestId("kontrol-seans-suruyor")).toHaveTextContent(BAYAT(), { exact: false });
      expect(mockKartBayat).toBe(true);
      mockSnap = anlik();
      await act(async () => { u.rerender(<ControlScreen />); });
      expect(u.getByTestId("kontrol-seans-suruyor")).toHaveTextContent(SURUYOR(), { exact: false });
    });
});

it("BG31: tek başına açılan bobinde 'seans bağlamı dışında' denmez, durdurma yolu yazar", async () => {
  mockSnap = anlik({ coils: [bobin(1, true)] });
  const u = await ekran();
  expect(u.getByText("DONANIM ÇALIŞIYOR — 1 bobin açık. Aşağıdaki ACİL DURDUR ile durdurabilirsiniz.")).toBeTruthy();
});

describe("2.4.5 #9 — cihaz kilitliyken Başlat düğmeleri kapalı, nedeni üstlerinde", () => {
  const STARTS: Record<string, string[]> = { manual: ["kontrol-toplu-baslat", "kontrol-bobin-ayarlariyla-baslat"], automatic: ["kontrol-otomatik-baslat"] };
  const REASON = () => T("kontrol.ekran.onceKilidiAcin", { dugme: T("guvenlik.mandal.sifirla") });
  const off = (u: Awaited<ReturnType<typeof ekran>>, id: string) => u.getByTestId(id).props.accessibilityState.disabled;

  it.each(Object.entries(STARTS))("KRİTİK SIRA (geç gelen kilit): %s — kilit gelince kapanır ve neden yazar, açılınca döner", async (tab, ids) => {
    const u = await ekran();
    await act(async () => { fireEvent.press(u.getByTestId(`kontrol-sekme-${tab}`)); });
    await act(async () => { await new Promise((r) => { setTimeout(r, TAP_GUARD_MS + 20); }); }); // sekme değişince ilk basış yutulur (BG92)
    if (tab === "automatic") for (const id of ["kontrol-hedef-0", "kontrol-oneri-elle-sec"]) await act(async () => { fireEvent.press(u.getByTestId(id)); });
    if (tab === "automatic") for (const box of ["frekansHz", "dutyYuzde", "sureDk"]) await act(async () => { fireEvent.changeText(u.getByLabelText(T(`kontrol.panel.${box}`)), "20"); });
    const state = () => [ids.map((id) => off(u, id)), u.queryAllByText(REASON()).length];
    expect(state()).toEqual([ids.map(() => false), 0]);
    mockSnap = anlik({ estopMandali: { aktif: true, neden: "manual" } });
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(state()).toEqual([ids.map(() => true), 1]);
    mockSnap = anlik({ estopMandali: { aktif: false } });
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(state()).toEqual([ids.map(() => false), 0]);
  });

  it("bilgisayardaki uygulama kapatıldıysa «Kilidi aç» düğmesi yoktur → neden onu istemez; ACİL DURDUR ve Durdur açık kalır", async () => {
    mockSnap = anlik({ estopMandali: { aktif: true, neden: "uygulama_kapanisi", bostaKapanis: true } });
    const u = await ekran();
    await act(async () => { fireEvent.press(u.getByText(T("kontrol.sekme.manuel"))); });
    expect(u.getByTestId("kontrol-once-kilit")).toHaveTextContent(T("guvenlik.mandal.pcKapandi"));
    expect(off(u, "kontrol-toplu-baslat")).toBe(true);
    expect(off(u, "kontrol-durdur")).toBe(false);
    expect(u.getByTestId("kontrol-acil-durdur-tum").props.accessibilityState?.disabled).toBeFalsy();
  });
});
