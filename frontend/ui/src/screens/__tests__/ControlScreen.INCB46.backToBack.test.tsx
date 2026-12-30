// Author: mertaygn, cglrgrkn
/**
 * INC-B-46 (2) (Y728 · erken inceleme B:G7c GUV-3 / TD-2) — arada boşluk GÖRÜLMEYEN ardışık iki seans.
 * KUSUR (INC-D-75 (2)'nin yan etkisi): "aynı seans" ölçütü yalnız `isActive`'in yükselen kenarıydı. Telefon arka plandayken A biter, B başlar;
 * mutabakat `isActive`'i düşürmeden kimliği B yapar → not penceresi B'nin satırına A hayvanının ADIYLA açılıyordu. KURAL: iki seans kimliği de
 * biliniyor ve farklıysa ad TAŞINMAZ (bu ekrandan başlatılanın adı da). Kimlik sonradan ÖĞRENİLİRSE (null → no) aynı seanstır, ad korunur.
 * GERÇEK: ControlScreen. SAHTE: ağ · seans servisi · canlı veri · kimlik · not penceresi (aldığı `session` yakalanır).
 */
type NotOturumu = { patientName: string; dbSessionId: number | null } | null;
let mockNot: NotOturumu = null;
jest.mock("@/components/domain/ObservationNotesModal", () => ({
  ObservationNotesModal: (p: { session: NotOturumu }) => { mockNot = p.session; return null; },
}));
let mockAktif = false;
let mockKimlik: number | null = null;
let mockHasta: { name: string } | null = null;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null), apiPost: jest.fn(async (y: string) => (y === "/hardware/auto_preset" ? { status: "success", parameters: { freq: 50, duty: 25, duration: 20, intensity: 1 } } : null)), platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockAktif, treatment: mockAktif ? { mode: "Manuel", frequencyHz: 87, intensityMt: 1, durationSec: 600 } : null,
    elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, error: null, lastError: () => null, dbSessionId: mockKimlik,
    startSession: jest.fn(async () => true), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: mockHasta,
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      notifications: [], system: {}, sessions: [],
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0, objectTemp: 0, magneticMt: 0 })),
    },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => {
  const deger = () => ({ operator: "Dr. X", operatorEmail: "v@x.com", operators: [] });
  return { useOperator: deger, useOperatorOptional: deger };
});
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { AppNavProvider } from "@/context/AppNavContext";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause } from "./controlScreenKit";

const Kabuk = () => <AppNavProvider navigateTo={() => {}}><ControlScreen /></AppNavProvider>;
type Ekran = ReturnType<typeof render>;
/** Canlı durumun bir adımı: seans sürüyor mu · seansın DB kimliği · o anki hasta alanı. */
async function adim(u: Ekran, aktif: boolean, kimlik: number | null, hasta: string | null) {
  mockAktif = aktif;
  mockKimlik = kimlik;
  mockHasta = hasta === null ? null : { name: hasta };
  u.rerender(<Kabuk />);
  await act(async () => {});
}
async function ac(): Promise<Ekran> {
  const u = render(<Kabuk />);
  await act(async () => {});
  return u;
}
beforeEach(() => { mockAktif = false; mockKimlik = null; mockHasta = null; mockNot = null; });

it("KRİTİK SIRA (yanlış hayvan): A (Boncuk) sürerken kimlik B'ye geçti, B adsız → B'nin notu ADSIZ açılır, B'nin satırına yazılır", async () => {
  const u = await ac();
  await adim(u, true, 5, "Boncuk");
  await adim(u, true, 6, null); // isActive hiç düşmedi (arka plan / iki tur arası)
  await adim(u, true, 6, null);
  await adim(u, false, 6, null);
  expect(mockNot).toMatchObject({ patientName: "", dbSessionId: 6 });
});

it("KRİTİK SIRA: A bu ekrandan başlatıldıysa da B'ye adı taşınmaz — not adsız, 'sürüyor' satırı Boncuk demez", async () => {
  mockHasta = { name: "Boncuk" };
  const u = await ac();
  await pause();
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
  await adim(u, true, 5, "Boncuk");
  expect(u.queryByText("Boncuk için seans sürüyor")).not.toBeNull();
  await adim(u, true, 5, null); // canlı hasta boşaldı: aynı seans, başlatılanın adı durur
  expect(u.queryByText("Boncuk için seans sürüyor")).not.toBeNull();
  await adim(u, true, 6, null);
  expect(u.queryByText("Boncuk için seans sürüyor")).toBeNull();
  expect(u.queryByText("Seans sürüyor")).not.toBeNull();
  await adim(u, false, 6, null);
  expect(mockNot).toMatchObject({ patientName: "", dbSessionId: 6 });
});

it("KRİTİK SIRA: B'nin adı kimlikten SONRA geldi → not B'nin adıyla", async () => {
  const u = await ac();
  await adim(u, true, 5, "Boncuk");
  await adim(u, true, 6, null);
  await adim(u, true, 6, "Pamuk");
  await adim(u, true, 6, null);
  await adim(u, false, 6, null);
  expect(mockNot).toMatchObject({ patientName: "Pamuk", dbSessionId: 6 });
});

it("KRİTİK SIRA (geç gelen veri): telefon öne geldi, kimlik B'ye geçti ama canlı hasta BAYAT (hâlâ Boncuk), sonra boşaldı → not adsız", async () => {
  const u = await ac();
  await adim(u, true, 5, "Boncuk");
  await adim(u, true, 6, "Boncuk"); // mutabakat canlı durumdan önce geldi
  await adim(u, true, 6, null);
  await adim(u, false, 6, null);
  expect(mockNot).toMatchObject({ patientName: "", dbSessionId: 6 });
  // Araya boşluk giren sonraki seans yine Boncuk'unsa adı korunur (yasak yalnız o kesintisiz geçiş için)
  await adim(u, true, 7, "Boncuk");
  await adim(u, true, 7, null);
  await adim(u, false, 7, null);
  expect(mockNot).toMatchObject({ patientName: "Boncuk", dbSessionId: 7 });
});

it("BİLİNÇLİ SINIR (DA-60 · B-G7d-TD-5): canlı hasta B sürerken hiç yenilenmedi ve boşalmadı → not o adla açılır, ama B'nin kaydına yazılır", async () => {
  // Aynı hayvana arka arkaya iki seanstan ayırt edilemez: adı silmek o olağan durumda adı kaybettirirdi. Kayıt numarası her durumda B'nin.
  const u = await ac();
  await adim(u, true, 5, "Boncuk");
  await adim(u, true, 6, "Boncuk");
  await adim(u, false, 6, null);
  expect(mockNot).toMatchObject({ patientName: "Boncuk", dbSessionId: 6 });
});

it("KRİTİK SIRA: canlı durum A'yı başka adla taşıyorsa (ad seans sırasında düzeltildi) da B'ye ne eski ne yeni ad taşınır", async () => {
  mockHasta = { name: "Boncuk" };
  const u = await ac();
  await pause();
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
  await adim(u, true, 5, "Boncuk (Van)");
  await adim(u, true, 6, null);
  await adim(u, false, 6, null);
  expect(mockNot).toMatchObject({ patientName: "", dbSessionId: 6 });
});

it("KARŞIT (INC-B-38 (1) aynen): bu ekrandan başlatılan seansta canlı hasta hiç gelmedi → not başlatılanın adıyla", async () => {
  mockHasta = { name: "Boncuk" };
  const u = await ac();
  await pause();
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
  await adim(u, true, 5, null);
  await adim(u, false, 5, null);
  expect(mockNot).toMatchObject({ patientName: "Boncuk", dbSessionId: 5 });
});

it("KARŞIT: kimlik BİLİNMEZ oldu (5 → null) → başka seans sayılmaz, ad korunur; not eski kimliğe bağlanmaz", async () => {
  const u = await ac();
  await adim(u, true, 5, "Boncuk");
  await adim(u, true, null, null);
  await adim(u, false, null, null);
  expect(mockNot).toMatchObject({ patientName: "Boncuk", dbSessionId: null });
});

it("KARŞIT (INC-D-75 (2) aynen): kimlik sonradan ÖĞRENİLDİ (null → 5) ve canlı hasta boşaldı → aynı seans, ad korunur", async () => {
  const u = await ac();
  await adim(u, true, null, "Boncuk");
  await adim(u, true, 5, null);
  await adim(u, true, 5, null);
  await adim(u, false, 5, null);
  expect(mockNot).toMatchObject({ patientName: "Boncuk", dbSessionId: 5 });
});

// INC-B-48 (2) (Y736 · erken inceleme B:G7d DG-1 / GUV-1 / XS-G7d-1): ad canlı görüntüden hemen, seans no'su 2 sn'lik mutabakattan gelir → olağan
// sıra ÖNCE ad. Eski kural öncekinin adını SON görülen addan alıyor, yeni hayvanın kendi adını "önceki" sayıp not penceresini adsız açıyordu.
// Kural Ana Ekran'la ORTAK (`useObsNoteEdge` · INC-A-74 (3)): aynı sıralar DashboardScreen.UX001.obsNoteRow'nda da ölçülür.
it.each<[string, [number | null, string | null][], string]>([
  ["yeni hayvanın adı no'dan ÖNCE geldi → o ad KORUNUR", [[5, "Boncuk"], [5, "Pamuk"], [6, "Pamuk"], [6, null]], "Pamuk"],
  ["eski ad boşaldı, sonra yeni ad, sonra yeni no → yeni ad KORUNUR", [[5, "Boncuk"], [5, null], [5, "Pamuk"], [6, "Pamuk"], [6, null]], "Pamuk"],
  ["iki geçişte de ad hiç yenilenmedi (BAYAT) → en eski ad taşınmaz", [[5, "Boncuk"], [6, "Boncuk"], [7, "Boncuk"], [7, null]], ""],
  ["ikinci geçişte ÖNCEKİ seans adını sonradan aldı, yenisininki BAYAT → o ad taşınmaz", [[5, "Boncuk"], [6, "Boncuk"], [6, "Pamuk"], [7, "Pamuk"], [7, null]], ""],
])("KRİTİK SIRA (kenarsız geçiş): %s", async (_ad, adimlar, beklenen) => {
  const u = await ac();
  for (const [kimlik, hasta] of adimlar) await adim(u, true, kimlik, hasta);
  const son = adimlar[adimlar.length - 1][0];
  await adim(u, false, son, null);
  expect(mockNot).toMatchObject({ patientName: beklenen, dbSessionId: son });
});

it("KRİTİK SIRA: A bu ekrandan başlatıldı, bitti; B'nin adı no'sundan önce geldi → not B'nin adıyla (başlatılan A'nın adı değil, adsız da değil)", async () => {
  mockHasta = { name: "Boncuk" };
  const u = await ac();
  await pause();
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
  await adim(u, true, 5, "Boncuk");
  await adim(u, true, 5, null);
  await adim(u, true, 5, "Pamuk");
  await adim(u, true, 6, "Pamuk");
  await adim(u, true, 6, null);
  await adim(u, false, 6, null);
  expect(mockNot).toMatchObject({ patientName: "Pamuk", dbSessionId: 6 });
});

it("KRİTİK SIRA: araya boşluk giren seansta kural sıfırlanır — sonraki kenarsız geçişte bayat ad yine taşınmaz", async () => {
  const u = await ac();
  await adim(u, true, 5, "Boncuk");
  await adim(u, false, 5, null);
  await adim(u, true, 6, "Pamuk");
  await adim(u, true, 7, "Pamuk");
  await adim(u, true, 7, null);
  await adim(u, false, 7, null);
  expect(mockNot).toMatchObject({ patientName: "", dbSessionId: 7 });
});
