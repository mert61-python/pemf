// Author: mertaygn, cglrgrkn
/**
 * UX-004 (+ UX-099 kolu · B3) — "Başlat'a bastım, başladı mı?": seans kartı görünümün yüzlerce px üstünde, yalnız düğme soluyordu.
 * KURAL: başlatma TEYİT edilince (startSession true) "<hasta> için seans başladı · N dk" iletisi (tost) + seans sürerken Başlat'ın HEMEN üstünde
 * "<hasta> için seans sürüyor" satırı ve Durdur (kartın Durdur'uyla AYNI yol — stopSession; durdurma erişimi artar, azalmaz). Başlatma
 * başarısızsa ileti YOK. (Web'de kart görünüme kaydırılır; yerel uygulamada kabuk ScrollView'ı A:G5b-2 zincirinde değil → [KOORDİNATÖR].)
 */
const mockEmit = jest.fn((..._a: unknown[]) => true);
jest.mock("@/services/toastBridge", () => ({ emitToast: (...a: unknown[]) => mockEmit(...a) }));
const mockAnnounce = jest.fn();
jest.mock("@/utils/announce", () => ({ announce: (...a: unknown[]) => mockAnnounce(...a) }));
let mockAktif = false;
let mockDurduruluyor = false;
let mockBagli = true;
let mockBayat = false;
let mockHasta: { id: string; name: string; owner?: string; age?: string; weight?: string } | null = { id: "h1", name: "Pamuk" };
const mockStart = jest.fn(async () => true);
const mockStop = jest.fn(async () => true);
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockAktif, treatment: mockAktif ? { mode: "Otomatik", frequencyHz: 87, intensityMt: 1, remainingMin: 30, elapsedSec: 5, durationSec: 1800, isActive: true } : null,
    elapsedSec: mockAktif ? 5 : 0, remainingSec: mockAktif ? 1795 : 0, loading: false, stopping: false, sessionStopping: mockDurduruluyor, error: null,
    lastError: () => null, startSession: mockStart, stopSession: mockStop, emergencyStop: jest.fn(), benimse: jest.fn(),
    durdurmaTeyitsiz: () => false, dbSessionId: null,
  }),
}));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null), apiPost: jest.fn(async () => ({ status: "success", parameters: { freq: 87, duty: 47, duration: 30, intensity: 1, source: "literature_exact" } })),
  platformAlert: jest.fn(), platformConfirm: jest.fn(async () => true), authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockSnap: Record<string, unknown> = {
  gateway: "online", mqtt: "online", stm: "online", patient: null,
  activeTreatment: { isActive: false, mode: "Manuel", frequencyHz: 10, intensityMt: 1, remainingMin: 10, elapsedSec: 0, durationSec: 600 },
  notifications: [],
  coils: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, running: false, connected: true, stm32Driven: true, freq: 10, duty: 0.2, temperature: 30, objectTemp: 30, magneticMt: 1 })),
  system: {}, sessions: [],
};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: mockBagli, connectionQuality: "live", haveRealData: true, telemetryStale: mockBayat, sensorHistory: {}, unreadCount: 0,
    markAllRead: jest.fn(), clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigateTo: jest.fn(), selectedPatient: mockHasta, kontrolHafizasi: { current: {} } }),
}));
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
let mockKapi: { seansSuruyor?: boolean } = {};
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: (p: { children: React.ReactNode; seansSuruyor?: boolean }) => { mockKapi = p; return p.children; },
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { ControlScreen } from "@/screens/ControlScreen";
import { pause } from "./controlScreenKit";

const windowSize = (width: number, height: number) =>
  jest.spyOn(jest.requireActual<typeof import("react-native")>("react-native"), "useWindowDimensions").mockReturnValue({ width, height, scale: 1, fontScale: 1 });

beforeEach(() => {
  windowSize(1440, 900); // telefonda ileti çizilmez (GK6 YENİ-9 bölümü)
  mockAktif = false;
  mockDurduruluyor = false;
  mockBagli = true;
  mockBayat = false;
  mockHasta = { id: "h1", name: "Pamuk" };
  mockSnap.patient = null;
  mockEmit.mockClear();
  mockAnnounce.mockClear();
  mockStart.mockClear().mockResolvedValue(true);
  mockStop.mockClear();
});

describe("UX-004 — başlatınca 'başladı' iletisi + Başlat'ın yerinde 'sürüyor · Durdur'", () => {
  it("KRİTİK: hazır ayarla başlat TEYİT → '<hasta> için seans başladı · N dk' iletisi (success)", async () => {
    const u = render(<ControlScreen />);
    await act(async () => {});
    await pause();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockEmit).toHaveBeenCalledWith("Pamuk için seans başladı · 30 dk", "success");
  });

  it("KRİTİK: Manuel 'Toplu Başlat' TEYİT → aynı ileti (süre bobin değerlerinden)", async () => {
    const u = render(<ControlScreen />);
    await act(async () => {});
    fireEvent.press(u.getByText("Manuel"));
    await act(async () => {});
    await pause();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-toplu-baslat")); });
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockEmit.mock.calls.filter((c) => c[1] === "success").map((c) => c[0])).toEqual([expect.stringMatching(/^Pamuk için seans başladı · \d+ dk$/)]);
  });

  it("KARŞIT: başlatma başarısız → 'başladı' iletisi YOK", async () => {
    mockStart.mockResolvedValue(false);
    const u = render(<ControlScreen />);
    await act(async () => {});
    await pause();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
    expect(mockEmit.mock.calls.filter((c) => c[1] === "success")).toHaveLength(0);
  });

  it("KRİTİK: seans sürerken Hazır ayar sekmesinde 'Pamuk için seans sürüyor' + 'Seansı durdur' → stopSession", async () => {
    mockAktif = true;
    mockSnap.patient = { name: "Pamuk" };
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(u.queryByTestId("kontrol-seans-suruyor")).not.toBeNull();
    expect(u.queryByTestId("kontrol-once-hedef")).toBeNull(); // DA-07: seans sürerken "önce hedef seçin" denmez
    expect(u.queryByText("Pamuk için seans sürüyor")).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByText("Seansı durdur")); });
    expect(mockStop).toHaveBeenCalledTimes(1);
  });

  it("BG2: aynı adlı iki hayvan — 'sürüyor' satırı canlı durumdaki sahibini de söyler; sahibi bilinmiyorsa yalnız ad", async () => {
    mockAktif = true;
    mockSnap.patient = { name: "Zeytin", owner: "Ayşe Deneme" };
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(u.queryByText("Zeytin (Ayşe Deneme) için seans sürüyor")).not.toBeNull();
    mockSnap.patient = { name: "Zeytin", owner: "" };
    u.rerender(<ControlScreen />);
    expect(u.queryByText("Zeytin için seans sürüyor")).not.toBeNull();
    mockSnap.patient = { name: "Zeytin", owner: "Murat Kaya" };
    mockBayat = true; // bayat satır da aynı adı taşır
    u.rerender(<ControlScreen />);
    expect(u.queryByText(/Zeytin \(Murat Kaya\)/)).not.toBeNull();
  });

  it("KRİTİK (doz riski): seçili hastanın yaşı / kilosu / sahibi seans isteğine GİRMEZ — yalnız kimlik + ad", async () => {
    mockHasta = { id: "h1", name: "Pamuk", owner: "Ayşe", age: "0.33", weight: "4" };
    const u = render(<ControlScreen />);
    await act(async () => {});
    await pause();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
    const p = (mockStart.mock.calls as unknown[][])[0][0] as Record<string, unknown>;
    expect(p).toMatchObject({ patientId: "h1", patientName: "Pamuk" });
    expect(Object.keys(p).filter((k) => /age|yas|weight|kilo|owner|sahip/i.test(k))).toEqual([]);
    expect(Object.values(p)).not.toContain("0.33");
  });

  it("KRİTİK: Manuel'de satır VAR ama ikinci Durdur YOK (Manuel'in 'Durdur'u bütün bobinlere STOP turu — tek ve aynı metin)", async () => {
    mockAktif = true;
    mockSnap.patient = { name: "Pamuk" };
    const u = render(<ControlScreen />);
    await act(async () => {});
    fireEvent.press(u.getByText("Manuel"));
    await act(async () => {});
    expect(u.queryByText("Pamuk için seans sürüyor")).not.toBeNull();
    expect(u.queryByTestId("kontrol-seans-suruyor-durdur")).toBeNull();
    expect(u.queryAllByText("Durdur")).toHaveLength(1);
  });

  it("KARŞIT: adı bilinmeyen (benimsenen) seansta 'Seans sürüyor' (boş ad yazılmaz)", async () => {
    mockAktif = true;
    mockHasta = null;
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(u.queryByText("Seans sürüyor")).not.toBeNull();
  });

  // INC-B-38 (1) (AG5b2-DG-1 / DV-1 / PLT-1): satır SEÇİLİ hastayı değil SEANSIN hastasını yazar (canlı durum; Ana Ekran'ın INC-A-40 kuralı).
  it("KRİTİK (INC-B-38): benimsenen seansta seçili hasta BAŞKA → satır seansın hastasını yazar, seçileni yazmaz", async () => {
    mockAktif = true;
    mockSnap.patient = { name: "Boncuk" };
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(u.queryByText("Boncuk için seans sürüyor")).not.toBeNull();
    expect(u.queryByText("Pamuk için seans sürüyor")).toBeNull();
  });

  it("KRİTİK SIRA (INC-B-38): seans sürerken başka hasta seçilir → ad DEĞİŞMEZ; seansın adı GEÇ gelir → o ana dek adsız, gelince yazılır", async () => {
    mockAktif = true;
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(u.queryByText("Seans sürüyor")).not.toBeNull(); // canlı durumda ad yok: seçili hasta TAHMİN edilmez
    expect(u.queryByText("Pamuk için seans sürüyor")).toBeNull();
    mockSnap.patient = { name: "Boncuk" };
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(u.queryByText("Boncuk için seans sürüyor")).not.toBeNull();
    mockHasta = { id: "h9", name: "Zeytin" };
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(u.queryByText("Boncuk için seans sürüyor")).not.toBeNull();
    expect(u.queryByText("Zeytin için seans sürüyor")).toBeNull();
  });

  it("KARŞIT (INC-B-38): BU ekrandan başlatılan seansta ad canlı durum gelmeden de yazılır; seans bitince sonraki (benimsenen) seansa TAŞINMAZ", async () => {
    mockStart.mockImplementation(async () => { mockAktif = true; return true; });
    const u = render(<ControlScreen />);
    await act(async () => {});
    await pause();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(u.queryByText("Pamuk için seans sürüyor")).not.toBeNull();
    mockHasta = { id: "h9", name: "Zeytin" }; // seçim değişti: başlatılan seansın adı kalır
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(u.queryByText("Pamuk için seans sürüyor")).not.toBeNull();
    mockAktif = false;
    await act(async () => { u.rerender(<ControlScreen />); });
    mockAktif = true; // başka istemcide başladı, adı henüz bilinmiyor
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(u.queryByText("Seans sürüyor")).not.toBeNull();
    expect(u.queryByText("Pamuk için seans sürüyor")).toBeNull();
  });

  // INC-B-40 (4) (R4a16-GUV-3 / MET-1): seans kartı bağlantı düşünce "VERİ DOĞRULANMADI" derken bu satır "sürüyor" demeye devam ediyordu.
  it.each([
    // DA-05: bağlantı yokken o arada BAŞKA hayvanın seansı başlamış olabilir → eski ad yazılmaz.
    ["bağlantı düştü", () => { mockBagli = false; }, "Seans sürüyor olabilir — durum doğrulanamadı"],
    ["canlı veri bayatladı", () => { mockBayat = true; }, "Pamuk için seans sürüyor olabilir — durum doğrulanamadı"],
  ])("KRİTİK SIRA (INC-B-40 · DA-05): seans sürerken %s → satır 'sürüyor' DEMEZ, 'olabilir — doğrulanamadı' der, Durdur KALIR; geri gelince canlı metin", async (_ad, dussun, bayatMetin) => {
    mockAktif = true;
    mockSnap.patient = { name: "Pamuk" };
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(u.queryByText("Pamuk için seans sürüyor")).not.toBeNull();
    dussun();
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(u.queryByText("Pamuk için seans sürüyor")).toBeNull();
    expect(u.queryByText(bayatMetin)).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-seans-suruyor-durdur")); });
    expect(mockStop).toHaveBeenCalledTimes(1);
    mockSnap.patient = null;
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(u.queryByText("Seans sürüyor olabilir — durum doğrulanamadı")).not.toBeNull();
    mockBagli = true;
    mockBayat = false;
    mockSnap.patient = { name: "Pamuk" };
    await act(async () => { u.rerender(<ControlScreen />); });
    expect(u.queryByText("Pamuk için seans sürüyor")).not.toBeNull();
  });

  it("KRİTİK (INC-B-40, D1.82): durdurma uçuştayken satırın düğmesi 'Durduruluyor…' der ve KİLİTLENMEZ", async () => {
    mockAktif = true;
    mockDurduruluyor = true;
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(u.queryByText("Seansı durdur")).toBeNull();
    expect(u.queryByText("Durduruluyor…")).not.toBeNull();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-seans-suruyor-durdur")); });
    expect(mockStop).toHaveBeenCalledTimes(1);
  });

  it("SHP-12 c (c): Kontrol hasta kapısına seansın sürdüğünü bildirir (kart içeriğin altına iner)", async () => {
    mockAktif = true;
    render(<ControlScreen />);
    await act(async () => {});
    expect(mockKapi.seansSuruyor).toBe(true);
    mockAktif = false;
    render(<ControlScreen />);
    await act(async () => {});
    expect(mockKapi.seansSuruyor).toBe(false);
  });

  it("KARŞIT: seans yokken satır YOK", async () => {
    const u = render(<ControlScreen />);
    await act(async () => {});
    expect(u.queryByTestId("kontrol-seans-suruyor")).toBeNull();
  });
});

describe("GK6 YENİ-9 — telefonda 'seans başladı' balonu seans kartının Durdur / ACİL DURDUR düğmelerine binmez", () => {
  const MESSAGE = "Pamuk için seans başladı · 30 dk";
  const start = async () => {
    const u = render(<ControlScreen />);
    await act(async () => {});
    await pause();
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-hedef-0")); });
    await act(async () => { fireEvent.press(u.getByTestId("kontrol-otomatik-baslat")); });
    return u;
  };

  it.each([["dik", 390, 844], ["yan", 844, 390]])("KRİTİK: %s telefonda kart ekrandayken balon çizilmez, ekran okuyucuya söylenir", async (_ad, w, h) => {
    windowSize(w, h);
    await start();
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockAnnounce.mock.calls).toEqual([[MESSAGE]]);
    expect(mockEmit).not.toHaveBeenCalled();
  });

  it("KRİTİK SIRA: yanıt gelmeden ekrandan çıkıldıysa kart görünmez → balon öteki ekranda çizilir", async () => {
    windowSize(390, 844);
    let reply!: (ok: boolean) => void;
    mockStart.mockImplementation(() => new Promise<boolean>((resolve) => { reply = resolve; }));
    const u = await start();
    u.unmount();
    await act(async () => { reply(true); });
    expect(mockEmit.mock.calls).toEqual([[MESSAGE, "success"]]);
    expect(mockAnnounce).not.toHaveBeenCalled();
  });

  it("KARŞIT: bilgisayarda balon aynen çizilir", async () => {
    windowSize(1440, 900);
    await start();
    expect(mockEmit.mock.calls).toEqual([[MESSAGE, "success"]]);
    expect(mockAnnounce).not.toHaveBeenCalled();
  });

  it("KARŞIT: telefonda başlatılamadıysa hiçbiri olmaz", async () => {
    windowSize(390, 844);
    mockStart.mockResolvedValue(false);
    await start();
    expect([mockAnnounce.mock.calls, mockEmit.mock.calls]).toEqual([[], []]);
  });
});
