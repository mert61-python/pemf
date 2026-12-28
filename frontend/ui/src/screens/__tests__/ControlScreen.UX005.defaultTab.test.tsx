// Author: mertaygn, cglrgrkn
/**
 * UX-005 (+ UX-099 kolu · B3, LISTE-243-TAMAM) — Kontrol her açılışta "Manuel" sekmesiyle ve boş "⚡ Seans Bekleniyor" kartıyla açılıyordu (kart
 * sekmeleri aşağı itiyordu; çoğu seans hazır ayarla başlar). KURAL: Kontrol belleği VARKEN (uygulama) varsayılan sekme "Hazır ayar (literatür)",
 * son kullanılan sekme AYNEN geri gelir (AP-B1); bellek yoksa (sağlayıcısız eski çizimler) eskisi gibi Manuel. Seans YOKKEN boş seans kartı
 * ÇİZİLMEZ (sekmeler hasta kartının hemen altında); seans başlayınca kart (ve kartın ACİL DURDUR'u) AYNEN. Tüm-bobin ACİL DURDUR sekmelerin
 * üstünde AYNEN.
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api", bridgeBaseUrl: "http://127.0.0.1:8000/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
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
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) /* araştırmanın ilk sekmesi: DA12.arastirmaSekmesi */ }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
let mockHafiza: { current: Record<string, unknown> } | undefined;
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), selectedPatient: null, kontrolHafizasi: mockHafiza }),
}));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, render, within } from "@testing-library/react-native";
import React from "react";
import { kritikMetin } from "@/i18n/critical";
import { ControlScreen } from "@/screens/ControlScreen";

const yanit = (o: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });

beforeEach(() => {
  (global as any).fetch = jest.fn((url: string) => {
    const yol = String(url).replace("http://127.0.0.1:8000/api", "");
    if (yol === "/session/active") return yanit({ is_active: false });
    return yanit({ status: "success" });
  });
  mockSnap = {
    gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
    patient: { name: "Boncuk", species: "Kedi", breed: "", owner: "S" },
    activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
    notifications: [],
    coils: [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({
      id, running: false, connected: id < 8, stm32Driven: id < 8, frequencyHz: 0, dutyCycle: 0,
      objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
    })),
    system: {}, sessions: [],
  };
});

const secili = (u: ReturnType<typeof render>, ad: string) => u.getByLabelText(ad).props.accessibilityState?.selected;
let aktif = false;
const AKTIF_SEANS = { is_active: true, mode: "Manuel", frequency: 50, intensity: 1, duration_minutes: 30, elapsed_sec: 10 };

beforeEach(() => {
  aktif = false;
  (global as any).fetch = jest.fn((url: string) => {
    const yol = String(url).replace("http://127.0.0.1:8000/api", "");
    if (yol === "/session/active") return yanit(aktif ? AKTIF_SEANS : { is_active: false });
    return yanit({ status: "success" });
  });
});

describe("UX-005 — Kontrol varsayılan sekme + boş seans kartı yok", () => {
  it("KRİTİK: bellek varken ilk açılış 'Hazır ayar (literatür)' sekmesiyle", async () => {
    mockHafiza = { current: {} };
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(secili(u, "Hazır ayar (literatür)")).toBe(true);
    expect(secili(u, "Manuel")).toBe(false);
  });

  it("KARŞIT (AP-B1): son kullanılan sekme AYNEN geri gelir", async () => {
    mockHafiza = { current: { sekme: "manual" } };
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(secili(u, "Manuel")).toBe(true);
  });

  it("KARŞIT: bellek yoksa (sağlayıcısız) eskisi gibi Manuel", async () => {
    mockHafiza = undefined;
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(secili(u, "Manuel")).toBe(true);
  });

  // INC-B-38 (4) TD-4: eskiden ekran sökülüp seans AÇILIŞTA veriliyordu (sıra ölçülmüyordu) ve kartın ACİL DURDUR'u hiç aranmıyordu.
  it("KRİTİK SIRA: seans yokken boş seans kartı YOK → seans SONRADAN gelince AYNI ekranda kart ACİL DURDUR'uyla çizilir", async () => {
    mockHafiza = { current: {} };
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(u.queryByTestId("kontrol-seans-karti")).toBeNull();
    aktif = true;
    mockSnap = { ...mockSnap, activeTreatment: { isActive: true, mode: "Manuel", frequencyHz: 50, intensityMt: 1, remainingMin: 30, elapsedSec: 10, durationSec: 1800 } };
    await act(async () => { u.rerender(<ControlScreen />); });
    await act(async () => {});
    const kart = u.queryByTestId("kontrol-seans-karti");
    expect(kart).not.toBeNull();
    expect(within(kart!).queryByLabelText(kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi"))).not.toBeNull();
    u.unmount();
  });
});
