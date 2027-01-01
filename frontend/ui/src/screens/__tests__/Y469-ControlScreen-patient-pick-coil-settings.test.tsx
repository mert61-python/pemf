/**
 * Y469 (istem 110 R1 · tezgâh 09-12 A1, sahip: "silinmemeli") — Kontrol › bobin ayarları HASTA SEÇİMİNDE SİLİNMEZ.
 *
 * TEZGÂH: 7 bobin kartına değer girildi → "Bobin Ayarlarıyla Başlat" → "hasta seçin" uyarısı → üstteki hasta kartından hasta seçildi →
 * GİRİLEN TÜM DEĞERLER SİLİNDİ (kartlar toplu satırın değerine döndü).
 * KÖK NEDEN (1): `PatientGate` hasta YOKKEN çocukları parçanın 2. sırasında, VARKEN 3. sırasında çiziyordu → React çocuk ağacını
 *   (bobin kartları dahil) SÖKÜP yeniden kuruyordu; kartların yerel girişleri sıfırlanıyordu.
 * KÖK NEDEN (2): üst menüden Hastalar'a gidip dönünce Kontrol ekranı tamamen sökülüyor; toplu satır + kart değerleri yerel durumda
 *   kayboluyordu. AP-B1 Kontrol belleği (oturum içi, kalıcı DEĞİL, kimlik değişince silinir) yalnız sekmeyi taşıyordu.
 * GERÇEK: ControlScreen + CoilParameterPanel + PatientGate + AppNavProvider (Kontrol belleği). SAHTE (en alt kat): apiClient (ağ) ·
 * useSessionControl (seans servisi) · canlı veri anlık görüntüsü · kimlik bağlamları; ağır alt paneller çizilmez.
 */
const mockApiPost = jest.fn();
const mockAlert = jest.fn();
const mockStart = jest.fn(async (..._a: unknown[]) => true);
let mockEposta = "v@x.com";
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol.split("?")[0] === "/patients" ? { data: [{ id: "p-9", name: "Fındık" }] } : null)),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: (...a: unknown[]) => mockAlert(...a),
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
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({ userMode: "veterinarian", isExpert: true, isResearcher: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => {
  const deger = () => ({ operator: "Dr. X", operatorEmail: mockEposta, operators: [] });
  return { useOperator: deger, useOperatorOptional: deger };
});
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { AppNavProvider } from "@/context/AppNavContext";
import { ControlScreen } from "@/screens/ControlScreen";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { openCoilRows, pause } from "./controlScreenKit";
import { anyCoil } from "@/components/domain/__tests__/coilLabel";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

const bobin = (id: number) => ({
  id, running: false, connected: true, stm32Driven: id <= 7, frequencyHz: 0, dutyCycle: 0,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
});
// Canlı görüntüde hasta YOK (seçim yalnız uygulama içi kapıdan gelir) → başlatma kapısı hastasız reddeder.
const SNAP = {
  gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: null,
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [], coils: [1, 2, 3, 4, 5, 6, 7].map(bobin), system: {}, sessions: [],
};
const FREKANS = [76, 100, 107, 147, 63, 88, 121];
const FAZ = [0, 45, 90, 135, 180, 225, 300];

/** Kabuk: AppNavProvider HEP takılı; Kontrol ekranı rota değişimindeki gibi sökülüp yeniden kurulabilir. */
function Kabuk({ kontrol }: { kontrol: boolean }) {
  return <AppNavProvider navigateTo={() => {}}>{kontrol ? <ControlScreen /> : null}</AppNavProvider>;
}

const girisler = (u: ReturnType<typeof render>, anahtar: string) => u.getAllByLabelText(anyCoil(T(anahtar)));
async function yaz(u: ReturnType<typeof render>, anahtar: string, sira: number, deger: string) {
  await act(async () => { fireEvent.changeText(girisler(u, anahtar)[sira], deger); });
}
const degerler = (u: ReturnType<typeof render>, anahtar: string) => girisler(u, anahtar).map((g) => g.props.value);
async function kartlaraYaz(u: ReturnType<typeof render>) {
  for (let i = 0; i < 7; i++) {
    await yaz(u, "kontrol.panel.frekansHz", i + 1, String(FREKANS[i]));
    await yaz(u, "kontrol.panel.fazDerece", i + 1, String(FAZ[i]));
  }
}
async function bobinAyarlariylaBaslat(u: ReturnType<typeof render>) {
  laterPress(); // aynı düğmeye ikinci bilinçli basış
  await pause();
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.ekran.bobinAyarlariylaBaslat"))); });
}
const sonBaslatma = () => mockStart.mock.calls[mockStart.mock.calls.length - 1]?.[0] as Record<string, any>;

async function manuelEkran() {
  const u = render(<Kabuk kontrol />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.sekme.manuel"))); });
  // UX-006 (Y684): duty / faz "Gelişmiş ▸" katında — toplu satırın alanlarına basmadan önce kat açılır (iddialar AYNEN)
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-gelismis")); });
  openCoilRows(u); // telefonda bobin satırı kapalı gelir
  return u;
}

beforeEach(() => {
  mockEposta = "v@x.com";
  mockSnap = SNAP;
  mockApiPost.mockReset();
  mockAlert.mockReset();
  mockStart.mockClear();
});

it("KRITIK (tezgâh A1): kartlara değer → Başlat 'hasta seçin' der → üst karttan hasta seçilir → değerler SİLİNMEZ ve seans onlarla başlar", async () => {
  const u = await manuelEkran();
  await kartlaraYaz(u);
  await bobinAyarlariylaBaslat(u);
  expect(mockStart).not.toHaveBeenCalled(); // hasta kapısı: sert ret (davranış AYNI)
  expect(mockAlert).toHaveBeenCalledWith(T("kontrol.ekran.hastaSecilmedi"), T("kontrol.ekran.hastaSecilmediGovde"));

  // Üstteki hasta kartı: "Hasta seç" → listeden "Fındık".
  await act(async () => { fireEvent.press(u.getAllByLabelText(T("hasta.sozluk.klinik.secKisa"))[0]); });
  await act(async () => {});
  // UX-031: aynı ad hızlı seçim panelinde de var — [0] üstteki hasta kartı (kapı çocuklardan önce çizilir)
  await act(async () => { fireEvent.press(u.getAllByLabelText(T("hasta.kapi.secEtiketi", { name: "Fındık" }))[0]); });

  expect(degerler(u, "kontrol.panel.frekansHz").slice(1)).toEqual(FREKANS.map(String));
  expect(degerler(u, "kontrol.panel.fazDerece").slice(1)).toEqual(FAZ.map(String));

  await bobinAyarlariylaBaslat(u);
  expect(mockStart).toHaveBeenCalledTimes(1);
  expect(sonBaslatma()).toMatchObject({ patientId: "p-9", patientName: "Fındık" });
  expect(sonBaslatma().bobinParametreleri.map((b: { frequency: number; phase: number }) => [b.frequency, b.phase])).toEqual(
    FREKANS.map((f, i) => [f, FAZ[i]]),
  );
});

it("KRITIK (üst menü): Hastalar'a gidip dönünce (Kontrol sökülür) toplu satır + kart değerleri + bobin seçimi geri gelir", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.dutyYuzde", 0, "40");
  await yaz(u, "kontrol.panel.sureDk", 0, "30");
  await kartlaraYaz(u);
  // bobin 4 seçimden çıkarılır (Toplu Başlat yalnız seçili bobinleri sürer)
  await pause();
  await act(async () => {
    fireEvent.press(u.getAllByLabelText(
      T("kontrol.ekran.bobinSecimEtiketi", { id: 4, secim: T("kontrol.ekran.secili"), baglanti: T("kontrol.ekran.cevrimici") }),
    )[0]);
  });

  u.rerender(<Kabuk kontrol={false} />); // rota değişti: Kontrol sökülür
  await act(async () => {});
  u.rerender(<Kabuk kontrol />);
  await act(async () => {});

  // AP-B1: son sekme (Manuel) bellekten → sekmeye yeniden basılmadan satırlar görünür
  openCoilRows(u);
  expect(degerler(u, "kontrol.panel.dutyYuzde")[0]).toBe("40");
  expect(degerler(u, "kontrol.panel.sureDk")[0]).toBe("30");
  expect(degerler(u, "kontrol.panel.frekansHz").slice(1)).toEqual(FREKANS.map(String));
  expect(degerler(u, "kontrol.panel.fazDerece").slice(1)).toEqual(FAZ.map(String));

  // Toplu Başlat: seçim de korunur (bobin 4 YOK)
  await act(async () => {
    fireEvent.press(u.getAllByLabelText(T("hasta.sozluk.klinik.secKisa"))[0]);
  });
  await act(async () => {});
  // UX-031: aynı ad hızlı seçim panelinde de var — [0] üstteki hasta kartı (kapı çocuklardan önce çizilir)
  await act(async () => { fireEvent.press(u.getAllByLabelText(T("hasta.kapi.secEtiketi", { name: "Fındık" }))[0]); });
  await pause();
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.ekran.topluBaslat"))); });
  expect(sonBaslatma()?.coilIds).toEqual([1, 2, 3, 5, 6, 7]);
  expect(sonBaslatma()).toMatchObject({ duty: 40, durationMinutes: 30 });
});

it("KARŞIT (O-A3.6 / AP-B1): kimlik değişince bellek SİLİNİR — önceki hekimin değerleri yeni kimliğe taşınmaz", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.dutyYuzde", 0, "40");
  await kartlaraYaz(u);
  u.rerender(<Kabuk kontrol={false} />);
  await act(async () => {});
  mockEposta = "baska@x.com";
  u.rerender(<Kabuk kontrol={false} />); // kimlik değişimi sağlayıcıda işlenir (bellek temizlenir)
  await act(async () => {});
  u.rerender(<Kabuk kontrol />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.sekme.manuel"))); });
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-gelismis")); });
  openCoilRows(u);
  expect(degerler(u, "kontrol.panel.dutyYuzde")[0]).toBe("25"); // varsayılan
  expect(degerler(u, "kontrol.panel.frekansHz").slice(1)).toEqual(Array(7).fill("100")); // toplu satırı izler
});

it("KRITIK (PatientGate kök neden 1): soft kapıda hasta seçilince çocuk ağacı SÖKÜLMEZ — çocuğun yerel durumu korunur", async () => {
  const { PatientGate } = jest.requireActual("@/components/domain/PatientGate");
  const { Text, TouchableOpacity } = jest.requireActual("react-native");
  function Sayac() {
    const [n, setN] = React.useState(0);
    return (
      <TouchableOpacity accessibilityLabel="sayac" onPress={() => setN((x: number) => x + 1)}>
        <Text>{`sayac:${n}`}</Text>
      </TouchableOpacity>
    );
  }
  const u = render(<AppNavProvider navigateTo={() => {}}><PatientGate soft><Sayac /></PatientGate></AppNavProvider>);
  await act(async () => { fireEvent.press(u.getByLabelText("sayac")); });
  await act(async () => { fireEvent.press(u.getByLabelText("sayac")); });
  expect(u.getByText("sayac:2")).toBeTruthy();
  await act(async () => { fireEvent.press(u.getAllByLabelText(T("hasta.sozluk.klinik.secKisa"))[0]); });
  await act(async () => {});
  // UX-031: aynı ad hızlı seçim panelinde de var — [0] üstteki hasta kartı (kapı çocuklardan önce çizilir)
  await act(async () => { fireEvent.press(u.getAllByLabelText(T("hasta.kapi.secEtiketi", { name: "Fındık" }))[0]); });
  expect(u.getByLabelText(T("hasta.kapi.degistirEtiketi", { tekil: T("hasta.sozluk.klinik.tekil"), name: "Fındık" }))).toBeTruthy();
  expect(u.getByText("sayac:2")).toBeTruthy(); // eskiden "sayac:0" (çocuk yeniden kuruluyordu)
});
