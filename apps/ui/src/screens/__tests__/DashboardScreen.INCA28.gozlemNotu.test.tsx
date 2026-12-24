// Author: mertaygn, cglrgrkn
/**
 * INC-A-28 (erken inceleme A:G5b-1a DG-1, Y638) — Ana Ekran'daki seans kartının Durdur'u gözlem notu penceresini (ObservationNotesModal,
 * D1.66) AÇMIYORDU: pencere yalnız Kontrol'ün kendi `useSessionControl` örneğinin düşen kenarındaydı → Ana Ekran'dan durdurulan seansın
 * notu tamamen kayboluyordu. KAPI: Ana Ekran'da seans kapanınca (düşen kenar) pencere o seansla açılır; Kontrol'le AYNI istisnalar
 * (UX-001 G1 kapısı): teyitsiz durdurma · ACİL DURDUR mandalı (önce de sonra da) → AÇILMAZ; enerjili bobin varken GÖRÜNMEZ.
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
    ObservationNotesModal: (p: { visible: boolean; session: unknown; onClose: () => void; numune?: boolean }) =>
      p.visible ? (
        <Text testID="gozlem-penceresi" onPress={p.onClose}>
          {JSON.stringify({ session: p.session, numune: p.numune })}
        </Text>
      ) : null,
  };
});

type Kanca = {
  isActive: boolean;
  treatment: { mode: string; frequencyHz: number; intensityMt: number; durationSec: number } | null;
  durdurmaTeyitsiz?: () => boolean;
  dbSessionId: number | null;
};
let mockKanca: Kanca;
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(), ...mockKanca,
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
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }) }));

import { fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { DashboardScreen } from "@/screens/DashboardScreen";

const TEDAVI = { mode: "Otomatik", frequencyHz: 15, intensityMt: 1.2, durationSec: 1800 };
const bobinler = (calisiyor: boolean) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: calisiyor, connected: true, stm32Driven: true, frequencyHz: 15, dutyCycle: 25,
    objectTemp: 30, magneticMt: 1, currentA: 0.5, ambientTemp: 25, measuredFields: [] }));
const anlik = (o: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: { name: "Pamuk", species: "Kedi" },
  activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: bobinler(false), notifications: [], system: {}, ...o,
});
const pencere = (u: ReturnType<typeof render>) => {
  const el = u.queryByTestId("gozlem-penceresi");
  return el ? (JSON.parse(el.props.children as string) as { session: Record<string, unknown>; numune: boolean }) : null;
};
// INC-A-49 (UX-001 +087): pencere kendiliğinden açılmaz — "sunuldu" = satır VAR ya da pencere açık (güvenlik iddiası İKİSİNİ de yasaklar);
// notuAc = satıra dokun → pencerenin içeriği (Kontrol'deki UX001 kalıbı).
const notSunuldu = (u: ReturnType<typeof render>) => u.queryByTestId("ana-gozlem-satiri") !== null || pencere(u) !== null;
const notuAc = (u: ReturnType<typeof render>) => {
  const satir = u.queryByTestId("ana-gozlem-satiri-ac");
  if (satir) fireEvent.press(satir);
  return pencere(u);
};
/** INC-A-40 (VG-1): not YALNIZ Ana Ekran kartının kendi Durdur'unda — kapanıştan önce basılır. */
const kartDurdur = (u: ReturnType<typeof render>) => fireEvent.press(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi")));
/** Seans Ana Ekran'da sürerken çiz, kartın Durdur'una bas, sonra kancada kapat (`isActive` false). */
const durdur = (o: { teyitsiz?: boolean; snapSonra?: Record<string, unknown> } = {}) => {
  mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 41, durdurmaTeyitsiz: () => o.teyitsiz === true };
  mockSnap = anlik({ coils: bobinler(true) });
  const u = render(<DashboardScreen />);
  expect(notSunuldu(u)).toBe(false);
  kartDurdur(u);
  mockKanca = { ...mockKanca, isActive: false, treatment: null };
  mockSnap = anlik(o.snapSonra);
  u.rerender(<DashboardScreen />);
  return u;
};

beforeEach(() => {
  mockMod = "veterinarian";
});

describe("INC-A-28 — Ana Ekran'dan durdurulan seansın gözlem notu sorulur", () => {
  it("KRİTİK: seans kapanınca pencere O seansla açılır (hasta · mod · değerler · DB kimliği D1.66 · seans anahtarı)", () => {
    const u = durdur();
    expect(notuAc(u)).toEqual({
      session: { obsKey: 1, patientName: "Pamuk", mode: "Otomatik", frequency: 15, intensity: 1.2, durationMinutes: 30, dbSessionId: 41 },
      numune: false,
    });
    fireEvent.press(u.getByTestId("gozlem-penceresi"));
    expect(pencere(u)).toBeNull();
  });

  it("araştırmada pencere NUMUNE kipinde (ODD K-1)", () => {
    mockMod = "researcher";
    expect(notuAc(durdur())?.numune).toBe(true);
  });

  it("KARŞIT (UX-001 / INC-G1-2): kancanın durdurması TEYİTSİZ → pencere AÇILMAZ", () => {
    expect(notSunuldu(durdur({ teyitsiz: true }))).toBe(false);
  });

  it("KARŞIT (UX-001): ACİL DURDUR mandalı seans kapanırken kurulu → AÇILMAZ", () => {
    expect(notSunuldu(durdur({ snapSonra: { estopMandali: { aktif: true } } }))).toBe(false);
  });

  it("GEÇ GELEN VERİ: mandal pencere açıldıktan SONRA gelirse bekleyen not DÜŞER, mandal kalkınca geri GELMEZ", () => {
    const u = durdur();
    expect(notuAc(u)).not.toBeNull();
    mockSnap = anlik({ estopMandali: { aktif: true } });
    u.rerender(<DashboardScreen />);
    expect(notSunuldu(u)).toBe(false);
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    expect(notSunuldu(u)).toBe(false);
  });

  it("KARŞIT (ACİL DURDUR erişimi): bobin hâlâ enerjiliyken pencere GÖRÜNMEZ; bobinler durunca görünür", () => {
    const u = durdur({ snapSonra: { coils: bobinler(true) } });
    expect(notSunuldu(u)).toBe(false);
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    expect(notuAc(u)?.session.dbSessionId).toBe(41);
  });

  it("ikinci seansın anahtarı farklı (aynı adlı iki hastada not bulaşmaz — Denetim 2. tur [4.1])", () => {
    const u = durdur();
    notuAc(u);
    fireEvent.press(u.getByTestId("gozlem-penceresi")); mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 42, durdurmaTeyitsiz: () => false };
    u.rerender(<DashboardScreen />);
    kartDurdur(u);
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    u.rerender(<DashboardScreen />);
    expect(notuAc(u)?.session).toMatchObject({ obsKey: 2, dbSessionId: 42 });
  });

  it("KARŞIT: seans hiç olmadan (boşta) pencere yok; durdurmaTeyitsiz vermeyen eski sahte kanca teyitli sayılır", () => {
    mockKanca = { isActive: false, treatment: null, dbSessionId: null };
    mockSnap = anlik();
    expect(notSunuldu(render(<DashboardScreen />))).toBe(false);
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: null };
    mockSnap = anlik();
    const u = render(<DashboardScreen />);
    kartDurdur(u);
    mockKanca = { isActive: false, treatment: null, dbSessionId: null };
    u.rerender(<DashboardScreen />);
    expect(notuAc(u)?.session).toMatchObject({ dbSessionId: null, patientName: "Pamuk" });
  });

  it("süresi bilinmeyen seans (eski kayıt / durationSec yok) → süre 0 dk (uydurulmaz)", () => {
    mockKanca = { isActive: true, treatment: { mode: "Manuel", frequencyHz: 10, intensityMt: 1 } as Kanca["treatment"], dbSessionId: 7 };
    mockSnap = anlik();
    const u = render(<DashboardScreen />);
    kartDurdur(u);
    mockKanca = { isActive: false, treatment: null, dbSessionId: 7 };
    u.rerender(<DashboardScreen />);
    expect(notuAc(u)?.session).toMatchObject({ mode: "Manuel", durationMinutes: 0 });
  });
});
