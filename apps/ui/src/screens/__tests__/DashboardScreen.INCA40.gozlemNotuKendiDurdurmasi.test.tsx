// Author: mertaygn, cglrgrkn
/**
 * INC-A-40 (VG-1) (Y668 · R4 ARTIMLI R4a-9 R4a9-VG-1, ORTA) — Ana Ekran'ın gözlem notu kenarı (INC-A-28) kancanın HER düşen kenarında açılıyordu:
 * Ana Ekran başka cihazda başlatılan seansı Y212 ile BENİMSEDİĞİ için telefondan başlatılıp orada durdurulan (ya da süresi dolan) seansın notu
 * PC'nin Ana Ekranında da BOŞ formla soruluyor, Kaydet aynı `session_id`'ye gidip telefondaki hekimin klinik notunu EZİYORDU (backend
 * `patient_notes` üzerine yazar; iz metni tutmaz — D2.43). Pencerenin adı da son SEÇİLEN hastadan geliyordu (başka hayvanın adı).
 * KURAL: pencere yalnız Ana Ekran kartının KENDİ Durdur'unda (Kontrol'deki kendi durdurma turu eşi); ad seansın kendi hastasından (canlı durum).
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

let mockSecili: { id?: string; name: string } | null = null;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({
    navigateTo: jest.fn(), selectedPatient: mockSecili, setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} },
    aiProModeli: "", setAiProModeli: jest.fn(),
  }),
}));

import { fireEvent, render } from "@testing-library/react-native";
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
  return el ? (JSON.parse(el.props.children as string) as { session: Record<string, unknown> }) : null;
};
// INC-A-49 (UX-001 +087): pencere kendiliğinden açılmaz — "sunuldu" = satır VAR ya da pencere açık; notuAc = satıra dokun → pencere.
const notSunuldu = (u: ReturnType<typeof render>) => u.queryByTestId("ana-gozlem-satiri") !== null || pencere(u) !== null;
const notuAc = (u: ReturnType<typeof render>) => {
  const satir = u.queryByTestId("ana-gozlem-satiri-ac");
  if (satir) fireEvent.press(satir);
  return pencere(u);
};
const kartDurdur = (u: ReturnType<typeof render>) => fireEvent.press(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi")));
/** Seans Ana Ekran'da sürerken çiz (bobinler enerjili); `basildi`: Ana Ekran kartının Durdur'u; sonra kancada seans kapanır. */
function seansBiter(basildi: boolean, dbSessionId = 42) {
  mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId, durdurmaTeyitsiz: () => false };
  mockSnap = anlik({ coils: bobinler(true) });
  const u = render(<DashboardScreen />);
  if (basildi) kartDurdur(u);
  mockKanca = { ...mockKanca, isActive: false, treatment: null };
  mockSnap = anlik();
  u.rerender(<DashboardScreen />);
  return u;
}

beforeEach(() => {
  mockMod = "veterinarian";
  mockSecili = null;
});

describe("INC-A-40 (VG-1) — Ana Ekran gözlem notu YALNIZ Ana Ekran'ın kendi Durdur'unda", () => {
  it("KRİTİK: başka cihazda başlatılıp orada biten (benimsenen) seans → pencere AÇILMAZ (oradaki hekimin notu ezilmez)", () => {
    expect(notSunuldu(seansBiter(false))).toBe(false);
  });

  it("KRİTİK: Ana Ekran kartının Durdur'u → pencere açılır; hasta adı SEANSIN hastası (son seçim 'Zeytin' DEĞİL)", () => {
    mockSecili = { id: "z", name: "Zeytin" };
    const u = seansBiter(true);
    expect(notuAc(u)?.session).toMatchObject({ patientName: "Boncuk", dbSessionId: 42 });
  });

  it("KARŞIT: önceki seansın Durdur basışı SONRAKİ (benimsenen, başka yerde biten) seansa taşınmaz", () => {
    const u = seansBiter(true, 42);
    expect(notuAc(u)).not.toBeNull();
    fireEvent.press(u.getByTestId("gozlem-penceresi"));
    mockKanca = { isActive: true, treatment: TEDAVI, dbSessionId: 43, durdurmaTeyitsiz: () => false };
    mockSnap = anlik({ coils: bobinler(true) });
    u.rerender(<DashboardScreen />);
    mockKanca = { ...mockKanca, isActive: false, treatment: null };
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    expect(notSunuldu(u)).toBe(false);
  });
});
