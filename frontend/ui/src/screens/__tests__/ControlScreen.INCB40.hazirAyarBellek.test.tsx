// Author: mertaygn, cglrgrkn
/**
 * INC-B-40 (1) (Y701 · R4a16-VG-1, ORTA · Y469 "hasta seçimi değerleri silmemeli") — Hazır ayar sekmesinin hedefi ve dozu Kontrol belleğinde.
 * KUSUR: UX-005 bu sekmeyi varsayılan yaptı, hedef + değerler yalnız yerel durumdaydı → [Hasta ekle] ile Hastalar'a gidip dönen hekimin
 * seçtiği hedef uyarısız "Doku İyileşmesi · 50 Hz / %25 / 20 dk"ya dönüyor, seans yanlış hedef ve dozla başlıyordu.
 * GEÇ GELEN VERİ: ekrandan çıkarken literatür isteği uçuştaysa dönüşte yeniden istenir (yeni hedef adı + eski doz kalmaz).
 * GERÇEK: ControlScreen + AppNavProvider (bellek). SAHTE: ağ · seans servisi · canlı veri · kimlik.
 */
const mockApiPost = jest.fn();
const mockStart = jest.fn(async (..._a: unknown[]) => true);
let mockEposta = "v@x.com";
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null), apiPost: (...a: unknown[]) => mockApiPost(...a), platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, error: null, lastError: () => null,
    startSession: (...a: unknown[]) => mockStart(...a), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockSnap = {
  gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: { name: "Boncuk" },
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [], system: {}, sessions: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0, objectTemp: 0, magneticMt: 0 })),
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => {
  const deger = () => ({ operator: "Dr. X", operatorEmail: mockEposta, operators: [] });
  return { useOperator: deger, useOperatorOptional: deger };
});
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { AppNavProvider } from "@/context/AppNavContext";
import { ControlScreen } from "@/screens/ControlScreen";
import { targetButton } from "./controlScreenKit";

/** Kabuk: sağlayıcı HEP takılı; Kontrol rota değişimindeki gibi sökülüp yeniden kurulur. */
function Kabuk({ kontrol }: { kontrol: boolean }) {
  return <AppNavProvider navigateTo={() => {}}>{kontrol ? <ControlScreen /> : null}</AppNavProvider>;
}
const TAM = "Kaynak: uygulamadaki literatür protokol tablosu — bu hedefe özel doz.";
const YANIT = { status: "success", parameters: { freq: 87, duty: 47, duration: 27, intensity: 1.25, source: "literature_exact", evidence: "high" } };
type Ekran = ReturnType<typeof render>;
async function gitDon(u: Ekran) {
  u.rerender(<Kabuk kontrol={false} />);
  await act(async () => {});
  u.rerender(<Kabuk kontrol />);
  await act(async () => {});
}
const presetSayisi = () => mockApiPost.mock.calls.filter((c) => c[0] === "/hardware/auto_preset").length;

beforeEach(() => {
  mockEposta = "v@x.com";
  mockStart.mockClear();
  mockApiPost.mockReset();
  mockApiPost.mockResolvedValue(YANIT);
});

it("KRİTİK: hedef seçildi + süre elle değişti → Hastalar'a gidip dönünce hedef ve değerler GERİ gelir, seans onlarla başlar", async () => {
  const u = render(<Kabuk kontrol />);
  await act(async () => {});
  await act(async () => { fireEvent.press(targetButton(u, "Enflamasyon Azaltma")); });
  await act(async () => { fireEvent.changeText(u.getByDisplayValue("27"), "15"); });
  await gitDon(u);
  for (const v of ["87", "47", "15", "1,25"]) expect(u.queryByDisplayValue(v)).not.toBeNull();
  expect(u.queryByText(TAM)).toBeNull(); // elle değişen değerin kaynak satırı dönüşte de YOK
  expect(presetSayisi()).toBe(1); // bitmiş öneri yeniden istenmez (elle yazılan ezilmez)
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
  expect(mockStart.mock.calls[0]?.[0]).toMatchObject({ targetCondition: "Enflamasyon Azaltma", frequency: 87, duty: 47, durationMinutes: 15 });
});

it("KRİTİK: dokunulmamış önerinin kaynak ve kanıt satırı da değerlerle birlikte döner", async () => {
  const u = render(<Kabuk kontrol />);
  await act(async () => {});
  await act(async () => { fireEvent.press(targetButton(u, "Enflamasyon Azaltma")); });
  await gitDon(u);
  expect(u.queryByText(TAM)).not.toBeNull();
  expect(u.queryByText("Kanıt düzeyi: yüksek")).not.toBeNull();
});

it("KRİTİK SIRA: öneri UÇUŞTAYKEN ekrandan çıkıldı → dönüşte yeniden istenir; elle yazılan alan korunur, ötekiler dolar", async () => {
  mockApiPost.mockImplementationOnce(() => new Promise(() => {})); // ilk istek hiç dönmez (ekran söküldü)
  const u = render(<Kabuk kontrol />);
  await act(async () => {});
  await act(async () => { fireEvent.press(targetButton(u, "Enflamasyon Azaltma")); });
  await act(async () => { fireEvent.changeText(u.getByLabelText("Süre (dk)"), "15"); });
  await gitDon(u);
  expect(presetSayisi()).toBe(2);
  expect(mockApiPost.mock.calls[1]?.[1]).toEqual({ target_condition: "Enflamasyon Azaltma" });
  for (const v of ["87", "47", "15", "1,25"]) expect(u.queryByDisplayValue(v)).not.toBeNull();
  expect(u.queryByDisplayValue("27")).toBeNull();
  expect(u.queryByText("Literatür önerisi alınıyor…")).toBeNull();
});

it("KARŞIT: kimlik değişince bellek silinir — önceki hekimin hedefi / dozu taşınmaz; ilk açılışta öneri kendiliğinden İSTENMEZ", async () => {
  const u = render(<Kabuk kontrol />);
  await act(async () => {});
  expect(presetSayisi()).toBe(0);
  await act(async () => { fireEvent.press(targetButton(u, "Enflamasyon Azaltma")); });
  u.rerender(<Kabuk kontrol={false} />);
  await act(async () => {});
  mockEposta = "baska@x.com";
  u.rerender(<Kabuk kontrol={false} />);
  await act(async () => {});
  u.rerender(<Kabuk kontrol />);
  await act(async () => {});
  expect(u.queryByDisplayValue("87")).toBeNull();
  expect(u.queryByLabelText("Frekans (Hz)")).toBeNull(); // DA-07: hedefsiz açılır, doz alanı yok
  expect(u.getByTestId("kontrol-hedef-4").props.accessibilityState).toMatchObject({ selected: false });
  expect(presetSayisi()).toBe(1);
});
