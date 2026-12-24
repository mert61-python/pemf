// Author: mertaygn, cglrgrkn
/**
 * INC-A-53 (2) (Y696 · erken inceleme A:G5b-2 DG-2 / DG-3 / DV-3) — Ana Ekran gözlem notunun iki kenar hatası:
 *  (a) Backend durdurmada HTTP yanıtından ÖNCE `patient=None` içeren tam anlık görüntüyü yayınlar (live_state); seans istemcide hâlâ etkinken
 *      kanca notu BOŞ adla yeniden yazıyor, pencere hasta adı olmadan açılıyor ve /session/notes'a patient_name "" gidiyordu.
 *      KURAL (GEÇ GELEN VERİ): aynı seansta bilinen ad, sonradan gelen BOŞ ad ile EZİLMEZ (ad sonradan gelirse yine yazılır).
 *  (b) Kartın Durdur'u başarısız olursa (stopSession false — ağ / 5xx; seans sürer) "kendi durdurdum" işareti kalıyordu; seans sonra başka
 *      cihazda / süre dolunca bitince Ana Ekran boş not sorup oradaki hekimin notunu ezebiliyordu (INC-A-40'ın dar yolu). KURAL (Y696): durdurma
 *      başarısızsa işaret GERİ ALINIR.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(async (_p: string, fb: unknown) => fb ?? null),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    ObservationNotesModal: (p: { visible: boolean; session: unknown; onClose: () => void }) =>
      p.visible ? (
        <Text testID="gozlem-penceresi" onPress={p.onClose}>
          {JSON.stringify(p.session)}
        </Text>
      ) : null,
  };
});

type Kanca = {
  isActive: boolean;
  treatment: { mode: string; frequencyHz: number; intensityMt: number; durationSec: number } | null;
  durdurmaTeyitsiz?: () => boolean;
  dbSessionId: number | null;
  stopSession?: () => Promise<boolean>;
};
let mockKanca: Kanca;
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(), ...mockKanca,
  }),
}));
let mockSnap: Record<string, unknown>;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, eslesmemis: false, sonVeriZamani: null, telemetryStale: false,
    connectionQuality: "live", haveRealData: true, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian", setUserMode: jest.fn() }) }));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { DashboardScreen } from "@/screens/DashboardScreen";

const TEDAVI = { mode: "Otomatik", frequencyHz: 15, intensityMt: 1.2, durationSec: 1800 };
const bobinler = (calisiyor: boolean) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: calisiyor, connected: true, stm32Driven: true, frequencyHz: 15, dutyCycle: 25,
    objectTemp: 30, magneticMt: 1, currentA: 0.5, ambientTemp: 25, measuredFields: [] }));
const anlik = (o: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: "Boncuk", species: "Kedi" },
  activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: bobinler(false), notifications: [], system: {}, ...o,
});
const pencere = (u: ReturnType<typeof render>) => {
  const el = u.queryByTestId("gozlem-penceresi");
  return el ? (JSON.parse(el.props.children as string) as Record<string, unknown>) : null;
};
const notSunuldu = (u: ReturnType<typeof render>) => u.queryByTestId("ana-gozlem-satiri") !== null || pencere(u) !== null;
const notuAc = (u: ReturnType<typeof render>) => {
  const s = u.queryByTestId("ana-gozlem-satiri-ac");
  if (s) fireEvent.press(s);
  return pencere(u);
};
const kartDurdur = (u: ReturnType<typeof render>) => fireEvent.press(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi")));

describe("INC-A-53 (2a) — durdurmada önce gelen 'patient=None' notun adını EZMEZ", () => {
  it("KRİTİK SIRA: Durdur → WS patient=None (seans hâlâ etkin) → HTTP yanıtı (kapanış) → not O hastanın adıyla", async () => {
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 42, durdurmaTeyitsiz: () => false };
    mockSnap = anlik({ coils: bobinler(true) });
    const u = render(<DashboardScreen />);
    kartDurdur(u);
    mockSnap = anlik({ coils: bobinler(false), patient: null }); // live_state durdurmada patient=None yayınlar (HTTP'den ÖNCE)
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(notuAc(u)).toMatchObject({ patientName: "Boncuk", dbSessionId: 42 });
  });

  it("GEÇ GELEN VERİ (karşıt): ad seansın başında YOKSA sonradan gelen ad yazılır", async () => {
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 7, durdurmaTeyitsiz: () => false };
    mockSnap = anlik({ coils: bobinler(true), patient: null });
    const u = render(<DashboardScreen />);
    mockSnap = anlik({ coils: bobinler(true), patient: { name: "Pamuk", species: "Kedi" } });
    u.rerender(<DashboardScreen />);
    kartDurdur(u);
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(notuAc(u)).toMatchObject({ patientName: "Pamuk" });
  });

  it("KARŞIT: SONRAKİ seans önceki seansın adını taşımaz (ad yalnız AYNI seansta korunur)", async () => {
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 8, durdurmaTeyitsiz: () => false };
    mockSnap = anlik({ coils: bobinler(true) });
    const u = render(<DashboardScreen />);
    kartDurdur(u);
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    fireEvent.press(u.getByTestId("ana-gozlem-satiri-atla"));
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 9, durdurmaTeyitsiz: () => false };
    mockSnap = anlik({ coils: bobinler(true), patient: null });
    u.rerender(<DashboardScreen />);
    kartDurdur(u);
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    mockSnap = anlik({ patient: null });
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(notuAc(u)).toMatchObject({ patientName: "", dbSessionId: 9 });
  });
});

describe("INC-A-53 (2b) — başarısız Durdur 'kendi durdurdum' işaretini geri alır", () => {
  it("KRİTİK SIRA: Durdur başarısız (false) → seans sürer → sonra BAŞKA yerde biter → Ana Ekran not SORMAZ (oradaki notu ezmez)", async () => {
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 50, durdurmaTeyitsiz: () => false, stopSession: jest.fn(async () => false) };
    mockSnap = anlik({ coils: bobinler(true) });
    const u = render(<DashboardScreen />);
    kartDurdur(u);
    await act(async () => {});
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(notSunuldu(u)).toBe(false);
  });

  it("KARŞIT: Durdur başarılı (true) → işaret kalır, not sunulur", async () => {
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 51, durdurmaTeyitsiz: () => false, stopSession: jest.fn(async () => true) };
    mockSnap = anlik({ coils: bobinler(true) });
    const u = render(<DashboardScreen />);
    kartDurdur(u);
    await act(async () => {});
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(notSunuldu(u)).toBe(true);
    expect(notuAc(u)).toMatchObject({ dbSessionId: 51 });
  });

  it("KARŞIT (yarış): kapanış yanıttan ÖNCE gelirse not sunulur; sonra gelen 'false' açık notu GERİ ALMAZ", async () => {
    let coz!: (v: boolean) => void;
    mockKanca = {
      isActive: true, treatment: TEDAVI, dbSessionId: 52, durdurmaTeyitsiz: () => false,
      stopSession: jest.fn(() => new Promise<boolean>((r) => (coz = r))),
    };
    mockSnap = anlik({ coils: bobinler(true) });
    const u = render(<DashboardScreen />);
    kartDurdur(u);
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(notSunuldu(u)).toBe(true);
    await act(async () => coz(false));
    expect(notSunuldu(u)).toBe(true);
  });
});
