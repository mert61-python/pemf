// Author: mertaygn, cglrgrkn
/**
 * INC-D-75 (1) + (7) (Y717 · erken inceleme B:G7b GUV-4 / DG-5) — Hazır ayar önerisi UÇUŞTAYKEN Başlat.
 * KUSUR: hedefe dokununca hedef adı HEMEN değişiyor, dozu literatür yanıtı gelince yazılıyordu; Başlat o arada etkindi → seans YENİ hedefin
 * adıyla ESKİ hedefin frekans / duty / süresiyle başlıyor ve kayda öyle geçiyordu. KURAL: yanıt (ya da hata) gelene dek YALNIZ Hazır ayar'ın
 * Başlat'ı kilitli; Durdur ve ACİL DURDUR ASLA, Manuel'in Başlat'ları da değil (kendi değerleriyle sürer).
 * (7): öneri uçuştayken bir alan elle yazıldıysa "literatürde karşılığı yok" uyarısı kaybolmaz (öteki alanlar genel dozu alır).
 * GERÇEK: ControlScreen. SAHTE: ağ · seans servisi · canlı veri · kimlik.
 */
const mockApiPost = jest.fn();
const mockStart = jest.fn(async (..._a: unknown[]) => true);
const mockStop = jest.fn(async () => true);
const mockAcil = jest.fn(async () => {});
let mockAktif = false;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null), apiPost: (...a: unknown[]) => mockApiPost(...a), platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockAktif, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, error: null, lastError: () => null,
    startSession: (...a: unknown[]) => mockStart(...a), stopSession: mockStop, emergencyStop: mockAcil, benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: { name: "Boncuk" },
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
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({ PatientGate: ({ children }: { children: React.ReactNode }) => children }));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { AppNavProvider } from "@/context/AppNavContext";
import { ControlScreen } from "@/screens/ControlScreen";
import { TAP_GUARD_MS } from "@/hooks/useTapGuard";
import { targetButton } from "./controlScreenKit";

const Kabuk = ({ kontrol = true }: { kontrol?: boolean }) => (
  <AppNavProvider navigateTo={() => {}}>{kontrol ? <ControlScreen /> : null}</AppNavProvider>
);
const doz = (freq: number, duty: number, duration: number, source = "literature_exact") =>
  ({ status: "success", parameters: { freq, duty, duration, intensity: 1.25, source } });
type Ekran = ReturnType<typeof render>;
const bas = async (u: Ekran, id: string) => { await act(async () => { fireEvent.press(u.getByTestId(id)); }); };
const hedef = async (u: Ekran, ad: string) => { await act(async () => { fireEvent.press(targetButton(u, ad)); }); };
const kilitli = (u: Ekran, id = "kontrol-otomatik-baslat") => {
  const d = u.getByTestId(id);
  return d.props.accessibilityState?.disabled === true;
};
let cozucu: ((v: unknown) => void)[] = [];

beforeEach(() => {
  mockAktif = false;
  cozucu = [];
  mockStart.mockClear(); mockStop.mockClear(); mockAcil.mockClear();
  mockApiPost.mockReset();
  mockApiPost.mockImplementation((yol: string) => (yol === "/hardware/auto_preset" ? new Promise((c) => { cozucu.push(c); }) : Promise.resolve(null)));
});
async function ac(): Promise<Ekran> {
  const u = render(<Kabuk />);
  await act(async () => {});
  return u;
}

describe("INC-D-75 (1) — öneri uçuştayken yalnız Hazır ayar'ın Başlat'ı kilitli", () => {
  it("KRİTİK SIRA: A'nın dozu ekrandayken B'ye dokunuldu → yanıt gelene dek Başlat seansı BAŞLATMAZ; gelince B kendi dozuyla başlar", async () => {
    const u = await ac();
    expect(kilitli(u)).toBe(true); // DA-07: hedef seçilmeden doz yok
    await hedef(u, "Eklem Ağrısı");
    await act(async () => { cozucu[0](doz(75, 40, 30)); });
    expect(kilitli(u)).toBe(false);
    await hedef(u, "Enflamasyon Azaltma");
    expect(u.queryByDisplayValue("75")).not.toBeNull(); // eski doz hâlâ alanlarda
    expect(kilitli(u)).toBe(true);
    await bas(u, "kontrol-otomatik-baslat");
    expect(mockStart).not.toHaveBeenCalled();
    expect(u.queryByText("Literatür önerisi alınıyor…")).not.toBeNull(); // nedeni ekranda
    await act(async () => { cozucu[1](doz(87, 47, 27)); });
    expect(kilitli(u)).toBe(false);
    await bas(u, "kontrol-otomatik-baslat");
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStart.mock.calls[0][0]).toMatchObject({ targetCondition: "Enflamasyon Azaltma", frequency: 87, duty: 47, durationMinutes: 27 });
  });

  it("KRİTİK SIRA: önceki hedefin GEÇ yanıtı kilidi AÇMAZ — son hedefin yanıtı açar", async () => {
    const u = await ac();
    await hedef(u, "Eklem Ağrısı");
    await hedef(u, "Enflamasyon Azaltma");
    await act(async () => { cozucu[0](doz(75, 40, 30)); });
    expect(kilitli(u)).toBe(true);
    await act(async () => { cozucu[1](doz(87, 47, 27)); });
    expect(kilitli(u)).toBe(false);
  });

  it("KRİTİK: öneri ALINAMAZSA (yanıt yok) kilit kalkar — Başlat kalıcı kilitlenmez", async () => {
    const u = await ac();
    await hedef(u, "Eklem Ağrısı");
    await act(async () => { cozucu[0](doz(75, 40, 30)); });
    await hedef(u, "Enflamasyon Azaltma");
    expect(kilitli(u)).toBe(true);
    await act(async () => { cozucu[1](null); });
    expect(kilitli(u)).toBe(false);
  });

  it("KRİTİK SIRA: öneri uçuştayken ekrandan çıkılıp dönülünce de (istek yinelenir) Başlat yanıt gelene dek kilitli", async () => {
    const u = await ac();
    await hedef(u, "Enflamasyon Azaltma");
    for (const kontrol of [false, true]) {
      u.rerender(<Kabuk kontrol={kontrol} />);
      await act(async () => {});
    }
    expect(cozucu).toHaveLength(2);
    expect(kilitli(u)).toBe(true);
    await act(async () => { cozucu[1](doz(87, 47, 27)); });
    expect(kilitli(u)).toBe(false);
  });

  it("KRİTİK (güvenlik): öneri uçuştayken 'Seansı durdur' ve ACİL DURDUR basılır; Manuel'in Başlat'ları ve Durdur'u da kilitlenmez", async () => {
    const u = await ac();
    await hedef(u, "Enflamasyon Azaltma");
    await bas(u, "kontrol-acil-durdur-tum");
    expect(mockAcil).toHaveBeenCalledTimes(1);
    mockAktif = true; // başka cihaz başlattı, öneri hâlâ uçuşta
    u.rerender(<Kabuk />);
    await act(async () => {});
    await bas(u, "kontrol-seans-suruyor-durdur");
    expect(mockStop).toHaveBeenCalledTimes(1);
    await bas(u, "kontrol-acil-durdur-tum");
    expect(mockAcil).toHaveBeenCalledTimes(2);
    mockAktif = false;
    u.rerender(<Kabuk />);
    await bas(u, "kontrol-sekme-manual");
    expect(kilitli(u, "kontrol-toplu-baslat")).toBe(false);
    expect(kilitli(u, "kontrol-bobin-ayarlariyla-baslat")).toBe(false);
    await act(async () => { fireEvent.press(u.getByText("Durdur")); });
    expect(mockApiPost.mock.calls.some((c) => c[0] === "/coil/batch" && (c[1] as { start: boolean }).start === false)).toBe(true);
    // Seans yeni bitti: form Durdur'un yerine geldi → kısa süre dokunuş almaz (çift basışın ikincisi seans başlatmasın), sonra başlatır.
    await bas(u, "kontrol-toplu-baslat");
    expect(mockStart).not.toHaveBeenCalled();
    await act(async () => { await new Promise((r) => setTimeout(r, TAP_GUARD_MS + 20)); });
    await bas(u, "kontrol-toplu-baslat");
    expect(mockStart).toHaveBeenCalledTimes(1);
  });
});

describe("INC-D-75 (7) — 'literatürde karşılığı yok' uyarısı elle yazılan alan yüzünden kaybolmaz", () => {
  const YOK = /literatür protokolü yok/;
  it("KRİTİK SIRA: öneri uçuştayken süre elle yazıldı, yanıt genel doz (default_wellness) → öteki alanlar dolar VE uyarı görünür", async () => {
    const u = await ac();
    await hedef(u, "Enflamasyon Azaltma");
    await act(async () => { fireEvent.changeText(u.getByLabelText("Süre (dk)"), "15"); });
    await act(async () => { cozucu[0](doz(10, 12, 27, "default_wellness")); });
    expect(u.queryByDisplayValue("12")).not.toBeNull();
    expect(u.queryByDisplayValue("15")).not.toBeNull();
    expect(u.queryAllByText(YOK).length).toBeGreaterThan(0);
  });

  it("KARŞIT: karışık değerde literatür KAYNAĞI satırı yazılmaz (INC-A-6 aynen)", async () => {
    const u = await ac();
    await hedef(u, "Enflamasyon Azaltma");
    await act(async () => { fireEvent.changeText(u.getByLabelText("Süre (dk)"), "15"); });
    await act(async () => { cozucu[0](doz(87, 47, 27)); });
    expect(u.queryByText(/^📖/)).toBeNull();
  });
});
