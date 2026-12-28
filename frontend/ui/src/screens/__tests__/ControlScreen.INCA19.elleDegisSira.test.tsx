// Author: mertaygn, cglrgrkn
/**
 * INC-A-19 (Y596 · erken inceleme A:G5-K2 A-G5K2-DG-1, DÜŞÜK) — INC-A-6 / UX-014: hazır ayar (literatür) yanıtı UÇUŞTAYKEN operatörün elle
 * yazdığı frekans / duty / süre / yoğunluk değeri, yanıt gelince EZİLİYORDU (elle düzenleme istek sıra numarasını artırmıyordu) ve "bu hedefe
 * özel doz" kaynak satırı elle yazılmış değerin kaynağıymış gibi geri geliyordu.
 * KURAL (INC-B-40 (2), R4a16-GUV-2): geç yanıt YALNIZ elle yazılan alanı ezmez; ötekiler yeni hedefin değerleriyle dolar — eskiden yanıtın TAMAMI
 * atılıyor, yeni hedefin adı ESKİ hedefin dozuyla kalıyordu. Karışık değerin kaynak satırı YAZILMAZ; "alınıyor…" ipucu yanıta dek durur.
 */
let mockKaynak = "literature_exact";
let mockKanit: string | undefined;
const mockApiPost = jest.fn(async () => ({
  status: "success",
  parameters: { freq: 87, duty: 47, duration: 27, intensity: 1.25, source: mockKaynak, ...(mockKanit ? { evidence: mockKanit } : {}) },
}));

jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...(a as [])),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));

jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 600,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockSnap = {
  gateway: "online", mqtt: "online", stm: "online",
  patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 10, elapsedSec: 0, durationSec: 600 },
  notifications: [],
  coils: Array.from({ length: 8 }, (_, i) => ({
    id: i + 1, running: false, connected: true, freq: 10, duty: 0.2, temperature: 30, objectTemp: 30, magneticMt: 1,
  })),
  system: {}, sessions: [],
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";

import { ControlScreen } from "@/screens/ControlScreen";
import { targetButton } from "./controlScreenKit";

beforeEach(() => {
  mockApiPost.mockClear();
  mockKaynak = "literature_exact";
  mockKanit = undefined;
});

const TAM = "Kaynak: uygulamadaki literatür protokol tablosu — bu hedefe özel doz.";

describe("INC-A-19 · INC-B-40 (2) — uçuştaki hazır ayar yanıtı elle yazılan alanı ezmez, ötekileri doldurur", () => {
  it.each([
    ["frekans", "Frekans (Hz)", "33", "87"],
    ["duty", "Duty (%)", "34", "47"],
    ["süre", "Süre (dk)", "35", "27"],
    ["yoğunluk", "Yoğunluk", "1,5", "1,25"],
  ])("KRİTİK: %s elle yazılınca geç yanıt o alanı ve kaynak satırını yazmaz; öteki üç alan yeni hedefin değerini alır", async (_ad, etiket, yeni, onerilen) => {
    let coz!: (v: unknown) => void;
    mockApiPost.mockImplementationOnce(() => new Promise((r) => (coz = r)) as never);
    render(<ControlScreen />);
    await act(async () => {});
    fireEvent.press(screen.getByLabelText("Hazır ayar (literatür)"));
    await act(async () => {});
    fireEvent.press(targetButton(screen, "Enflamasyon Azaltma")); // yanıt uçuşta
    await act(async () => {});
    expect(screen.queryByText("Literatür önerisi alınıyor…")).not.toBeNull();
    fireEvent.changeText(screen.getByLabelText(new RegExp(`^${etiket.replace(/[()]/g, "\\$&")}`)), yeni);
    await act(async () => {});
    expect(screen.queryByText("Literatür önerisi alınıyor…")).not.toBeNull(); // öteki alanlar hâlâ bekliyor
    await act(async () => {
      coz({ status: "success", parameters: { freq: 87, duty: 47, duration: 27, intensity: 1.25, source: "literature_exact" } });
    });
    expect(screen.queryByDisplayValue(yeni)).not.toBeNull();
    expect(screen.queryByDisplayValue(onerilen)).toBeNull();
    for (const v of ["87", "47", "27", "1,25"].filter((x) => x !== onerilen)) expect(screen.queryByDisplayValue(v)).not.toBeNull();
    expect(screen.queryByText(TAM)).toBeNull();
    expect(screen.queryByText("Literatür önerisi alınıyor…")).toBeNull();
  });

  it("KARŞIT: elle yazma YENİ hedef seçilince unutulur — sonraki hedefin yanıtı dört alanı ve kaynak satırını yazar", async () => {
    render(<ControlScreen />);
    await act(async () => {});
    fireEvent.press(screen.getByLabelText("Hazır ayar (literatür)"));
    await act(async () => {});
    fireEvent.press(targetButton(screen, "Eklem Ağrısı"));
    await act(async () => {});
    fireEvent.changeText(screen.getByLabelText("Frekans (Hz)"), "33");
    fireEvent.press(targetButton(screen, "Enflamasyon Azaltma"));
    await act(async () => {});
    for (const v of ["87", "47", "27", "1,25"]) expect(screen.queryByDisplayValue(v)).not.toBeNull();
    expect(screen.queryByText(TAM)).not.toBeNull();
  });

  it("KARŞIT: elle düzenleme yoksa yanıt alanları ve kaynak satırını yazar", async () => {
    let coz!: (v: unknown) => void;
    mockApiPost.mockImplementationOnce(() => new Promise((r) => (coz = r)) as never);
    render(<ControlScreen />);
    await act(async () => {});
    fireEvent.press(screen.getByLabelText("Hazır ayar (literatür)"));
    await act(async () => {});
    fireEvent.press(targetButton(screen, "Enflamasyon Azaltma"));
    await act(async () => {});
    await act(async () => {
      coz({ status: "success", parameters: { freq: 87, duty: 47, duration: 27, intensity: 1.25, source: "literature_exact" } });
    });
    expect(screen.queryByDisplayValue("87")).not.toBeNull();
    expect(screen.queryByText(TAM)).not.toBeNull();
    expect(screen.queryByText("Literatür önerisi alınıyor…")).toBeNull();
  });
});
