// Author: mertaygn, cglrgrkn
/**
 * INC-D-75 (4) (Y717 · erken inceleme B:G7b GUV-3) — yüklenen ayarın satırı ve sürüş kipi uyarısı Kontrol belleğinde.
 * KUSUR: ayar yüklenince değerler belleğe yazılıyor, "yüklendi — BAŞLAMADI" satırı ve "sürüş kipi farklı" uyarısı ise ekranla sökülüyordu:
 * hasta seçmek için Hastalar'a gidip dönen hekim yüklenen değerleri görüyor, kip farkını GÖRMÜYORDU. KURAL: ekran sökülüp dönünce ikisi de
 * durur; seans başlayınca / kapatılınca kalkar, kimlik değişince silinir (AP-B1). INC-B-46 (4): başlatma yanıtı ekran YOKKEN gelse de.
 * GERÇEK: ControlScreen + SavedSetting + sessionPlans + AppNavProvider. SAHTE: ağ, seans servisi, canlı durum, kimlik.
 */
let mockAktif = false;
let mockKip: boolean[] = [];
let mockEposta = "v@x.com";
const mockStart = jest.fn(async (..._a: unknown[]) => true);
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => null), platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true), authHeaders: jest.fn(() => ({ "X-API-Key": "anahtar" })),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockAktif, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, error: null, lastError: () => null,
    startSession: (...a: unknown[]) => mockStart(...a), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(), benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8123/api" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "online", stm: "online", espEtkin: false, patient: { name: "Boncuk" },
      activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      notifications: [], system: {}, sessions: [],
      coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({
        id, running: false, connected: true, stm32Driven: true, frequencyHz: 0, dutyCycle: 0, objectTemp: 0, magneticMt: 0,
        bipolarYetenek: id < 6, unipolarIstek: mockKip[id - 1],
      })),
    },
    wsConnected: true, connectionQuality: "live", haveRealData: true, telemetryStale: false, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: mockEposta } }) }));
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
import i18n from "i18next";
import { AppNavProvider } from "@/context/AppNavContext";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause } from "./controlScreenKit";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const A = "aaaaaaaaaaaa";
const SABLON = {
  kimlik: A, ad: "Kısa seans", olusturma: "2026-12-24T10:00:00+00:00", son_kullanim: null, kullanim_sayisi: 0,
  ayar: {
    frequency: 87, duty: 47, phase: 30, duration_minutes: 12, coil_ids: [1, 3], bobin_parametreleri: [], baslatma_turu: "toplu",
    unipolar: [true, true, true, true, true, true, true], // kaydedilirken hepsi tek yönlüydü
  },
};
const Kabuk = ({ kontrol = true }: { kontrol?: boolean }) => (
  <AppNavProvider navigateTo={() => {}}>{kontrol ? <ControlScreen /> : null}</AppNavProvider>
);
type Ekran = ReturnType<typeof render>;
const bas = async (u: Ekran, id: string) => { await act(async () => { fireEvent.press(u.getByTestId(id)); }); };
const ciz = async (u: Ekran, kontrol: boolean) => { u.rerender(<Kabuk kontrol={kontrol} />); await act(async () => {}); };
const KIP = /^Sürüş kipi bu ayar kaydedilirkenkinden farklı/;
const YUKLENDI = "kontrol-sablon-yuklendi-kapat";

beforeEach(() => {
  mockAktif = false; mockEposta = "v@x.com"; mockStart.mockClear();
  mockKip = [false, false, false, false, false, true, true];
  global.fetch = jest.fn(async (url: unknown) => ({
    ok: true, status: 200, json: async () => (String(url).endsWith("/yukle") ? { sablon: SABLON } : { sablonlar: [SABLON], azami: 50 }),
  })) as unknown as typeof fetch;
});
async function yukle(): Promise<Ekran> {
  const u = render(<Kabuk />);
  await act(async () => {});
  await bas(u, "kontrol-sekme-sablon");
  await bas(u, `sablon-yukle-${A}`);
  return u;
}
const satir = () => T("kontrol.sablon.yuklendi", { ad: "Kısa seans", dugme: T("kontrol.ekran.topluBaslat") });

describe("INC-D-75 (4) — yüklenen ayarın satırı + kip uyarısı ekran sökülünce kaybolmaz", () => {
  it("KRİTİK SIRA: yükle → Hastalar'a git → dön: 'yüklendi — BAŞLAMADI' ve sürüş kipi uyarısı DURUR (değerlerle birlikte)", async () => {
    const u = await yukle();
    expect(u.queryByText(satir())).not.toBeNull();
    expect(u.queryByText(KIP)).not.toBeNull();
    await ciz(u, false);
    expect(u.queryByTestId(YUKLENDI)).toBeNull();
    await ciz(u, true);
    expect(u.queryAllByDisplayValue("87").length).toBeGreaterThan(0);
    expect(u.queryByText(satir())).not.toBeNull();
    expect(u.queryByText(KIP)).not.toBeNull();
  });

  it("KARŞIT: kapatılan satır dönüşte GERİ GELMEZ", async () => {
    const u = await yukle();
    await bas(u, YUKLENDI);
    await ciz(u, false);
    await ciz(u, true);
    expect(u.queryByTestId(YUKLENDI)).toBeNull();
  });

  it("KRİTİK SIRA: ekran yokken seans başladıysa dönüşte satır YOK; seans bitince de geri gelmez", async () => {
    const u = await yukle();
    await ciz(u, false);
    mockAktif = true;
    await ciz(u, true);
    expect(u.queryByTestId(YUKLENDI)).toBeNull();
    mockAktif = false;
    await ciz(u, true);
    expect(u.queryByTestId(YUKLENDI)).toBeNull();
  });

  it.each([[true, false], [false, true]])("KRİTİK SIRA (INC-B-46 (4)): Başlat'ın yanıtı beklenirken ekrandan çıkıldı, başlatma başarılı=%s, seans bitti → dönüşte 'BAŞLAMADI' satırı var mı: %s", async (basarili, satirVar) => {
    let coz: (v: boolean) => void = () => {};
    mockStart.mockImplementationOnce(() => new Promise<boolean>((c) => { coz = c; }));
    const u = await yukle();
    await pause();
    await bas(u, "kontrol-toplu-baslat");
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(u.queryByText(satir())).not.toBeNull(); // yanıt gelmeden satır doğru
    await ciz(u, false);
    await act(async () => { coz(basarili); });
    await ciz(u, true); // seans bu arada başladı ve bitti: ekran onu hiç "sürüyor" görmedi
    expect(u.queryAllByDisplayValue("87").length).toBeGreaterThan(0); // değerler durur (Y469)
    expect(u.queryByText(satir()) !== null).toBe(satirVar);
  });

  it("KARŞIT (AP-B1): kimlik değişince önceki hekimin yüklediği ayar satırı yeni kimliğe taşınmaz", async () => {
    const u = await yukle();
    await ciz(u, false);
    mockEposta = "baska@x.com";
    await ciz(u, false);
    await ciz(u, true);
    expect(u.queryByTestId(YUKLENDI)).toBeNull();
  });
});
