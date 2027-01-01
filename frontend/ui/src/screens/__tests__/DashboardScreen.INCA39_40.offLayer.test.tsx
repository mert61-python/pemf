// Author: mertaygn, cglrgrkn
/**
 * INC-A-39 (3) + INC-A-40 DÜŞÜK'ler (Y666 / Y668 · erken inceleme A-G5b-1b + R4a-9) — Ana Ekran tek cihaz satırı + "Ayrıntı" katı (B2):
 *  - DOG-5 / GY-4 / G5b1b-3: boşta verilen "kapat" seçimi bobin SONRADAN enerjilenince de geçerli kalıyordu → hangi bobinin çalıştığı katlı.
 *    KURAL: seçim verildiği durumla (çalışıyor / boşta) saklanır; durum değişince varsayılan (çalışırken AÇIK) döner.
 *  - G5b1b-5: enerjiliyken özet "Cihaz hazır" diyordu → "DONANIM ÇALIŞIYOR" (kritik listeli `ana.donanimCalisiyor`, yalnız okunur), uyarı tonu.
 *  - GY-3: okunmamış HATA bildirimi (ör. teyitsiz STOP) katlı bildirim listesinde kalıyor, özet yeşildi → kat kapalıyken bildirimler
 *    katın DIŞINDA çizilir, özet tehlike tonunda.
 *  - P8: özet iki satıra kilitliydi (EN uzun metin kırpılabilir) → satır sınırı yok.
 *  - X-1 (= MET-1): SHP-4 Wi-Fi göç / parola uyarısı ağ geçidi panelinde KATLI kalıyordu → uyarı varken panel katın dışında (GEÇ GELEN
 *    VERİ: durum sonradan gelir / bağlantı gelince yeniden okunur). GatewayStatusPanel'e (E) dokunulmaz — yalnız yeri.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
const mockConfig = { apiBaseUrl: "http://127.0.0.1:8000/api" };
jest.mock("@/services/config", () => ({ get serviceConfig() { return mockConfig; } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/NotificationCenter", () => ({
  NotificationCenter: () => require("react").createElement(require("react-native").Text, { testID: "sahte-bildirimler" }, "B"),
}));
jest.mock("@/components/domain/GatewayStatusPanel", () => ({
  GatewayStatusPanel: () => require("react").createElement(require("react-native").Text, { testID: "sahte-agGecidi" }, "G"),
}));
jest.mock("@/components/domain/SystemInfoPanel", () => ({ SystemInfoPanel: () => null }));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false,
    error: null, lastError: () => null, startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(),
    durdurmaTeyitsiz: () => false, dbSessionId: null,
  }),
}));
let mockSnap: Record<string, unknown>;
let mockWs = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: mockWs, eslesmemis: false, sonVeriZamani: null, telemetryStale: false,
    connectionQuality: mockWs ? "live" : "offline", haveRealData: true, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }) }));
let mockNav: { navigateTo: jest.Mock; setSelectedPatient: jest.Mock; kontrolHafizasi: { current: Record<string, unknown> } };
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ ...mockNav, selectedPatient: null, aiProModeli: "", setAiProModeli: jest.fn() }),
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { StyleSheet } from "react-native";
import { apiGet } from "@/services/apiClient";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { withoutLeadingSymbol } from "@/utils/leadingSymbol";

const mockGet = apiGet as jest.Mock;
const bobinler = (calisan: number) =>
  [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, running: id <= calisan, connected: true, stm32Driven: true, frequencyHz: 15, dutyCycle: 25,
    objectTemp: 30, magneticMt: 1, currentA: 0.5, ambientTemp: 25, measuredFields: [] }));
const anlik = (o: Record<string, unknown> = {}) => ({
  gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: null,
  activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  coils: bobinler(0), notifications: [], system: {}, ...o,
});
const HASTALAR = [
  { id: "u1", name: "Pamuk", species: "Kedi", breed: "Tekir" },
  { id: "u2", name: "Boncuk", species: "Kedi", breed: "" },
  { id: "u3", name: "Zeytin", species: "Köpek", breed: "" },
  { id: "u4", name: "Dördüncü", species: "Kedi", breed: "" },
];
const SEANSLAR = [
  { id: 9, patient_name: "Fantom A", session_date: "2026-12-21", start_time: "23:19:00", treatment_mode: "Otomatik", duration_minutes: 20 },
  { id: 8, patient_name: "", started_epoch: Date.UTC(2026, 11, 20, 12, 2) / 1000, treatment_mode: "Manuel", duration_minutes: null },
];
const ANALIZLER = [{ id: 3, module_label: "Petri", patient_name: "Petri 24-1", created_at: "2026-12-21T23:22:00" }, { id: 2, module_label: "Fantom", patient_name: "" }];

let yanitlar: Record<string, unknown>;
const yolAnahtari = (p: string) => p.split("?")[0];
let bekleyen: ((v: unknown) => void) | null = null;
let ertele = false;

beforeEach(() => {
  mockSnap = anlik();
  mockWs = true;
  mockConfig.apiBaseUrl = "http://127.0.0.1:8000/api";
  mockMod = "veterinarian";
  mockNav = { navigateTo: jest.fn(), setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} } };
  yanitlar = { "/patients": { status: "success", data: HASTALAR }, "/history/": SEANSLAR, "/ai/log": { status: "success", data: ANALIZLER } };
  ertele = false;
  bekleyen = null;
  mockGet.mockReset();
  mockGet.mockImplementation((p: string) => {
    const a = yolAnahtari(p);
    if (a === "/gateway/status" && ertele) return new Promise((r) => (bekleyen = r));
    return Promise.resolve(a in yanitlar ? yanitlar[a] : null);
  });
});

const ciz = async () => {
  const u = render(<DashboardScreen />);
  await act(async () => {});
  return u;
};
const katAcik = (u: ReturnType<typeof render>) => u.queryByTestId("ana-ayrinti-icerik") !== null;
const ozetStili = (u: ReturnType<typeof render>) => StyleSheet.flatten(u.getByTestId("ana-cihaz-ozeti").props.style) as { color?: string };

describe("DOG-5 — boşta verilen 'kapat' seçimi enerjili duruma taşınmaz", () => {
  it("KRİTİK SIRA: boşta aç → kapat → bobin SONRADAN çalışır → kat AÇIK (hangi bobin enerjili görünür)", async () => {
    const u = await ciz();
    fireEvent.press(u.getByTestId("ana-ayrinti"));
    fireEvent.press(u.getByTestId("ana-ayrinti"));
    expect(katAcik(u)).toBe(false);
    mockSnap = anlik({ coils: bobinler(1) });
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(katAcik(u)).toBe(true);
  });

  it("KARŞIT: çalışırken verilen 'kapat' seçimi çalışırken KALIR; bobin durunca varsayılan (kapalı)", async () => {
    mockSnap = anlik({ coils: bobinler(1) });
    const u = await ciz();
    expect(katAcik(u)).toBe(true);
    fireEvent.press(u.getByTestId("ana-ayrinti"));
    expect(katAcik(u)).toBe(false);
    mockSnap = anlik({ coils: bobinler(2) });
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(katAcik(u)).toBe(false);
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(katAcik(u)).toBe(false);
  });
});

describe("G5b1b-5 + P8 — özet satırı", () => {
  it("KRİTİK: enerjiliyken özet 'DONANIM ÇALIŞIYOR' (uyarı tonu), 'Cihaz hazır' DEĞİL", async () => {
    const bos = await ciz();
    const iyiRenk = ozetStili(bos).color;
    bos.unmount();
    mockSnap = anlik({ coils: bobinler(1) });
    const u = await ciz();
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe(i18n.t("ana.donanimCalisiyor"));
    expect(ozetStili(u).color).not.toBe(iyiRenk);
  });

  it("KRİTİK (P8): özet satır sınırına kilitli değil (EN uzun metin kırpılmaz)", async () => {
    const u = await ciz();
    expect(u.getByTestId("ana-cihaz-ozeti").props.numberOfLines).toBeUndefined();
  });
});

describe("GY-3 — okunmamış hata bildirimi katlı kalmaz", () => {
  const HATA = { id: 5, message: "Durdurma onaylanamadı", level: "error", timestamp: "2026-12-24T05:00:00" };
  it("KRİTİK: kat kapalı + okunmamış hata → bildirimler katın DIŞINDA, özet tehlike tonunda ve «Cihaz hazır» DEMEZ (2.4.5 göz Y1)", async () => {
    const temiz = await ciz();
    const iyiRenk = ozetStili(temiz).color;
    temiz.unmount();
    mockSnap = anlik({ notifications: [HATA] });
    const u = await ciz();
    expect(katAcik(u)).toBe(false);
    expect(u.queryByTestId("sahte-bildirimler")).not.toBeNull();
    expect(u.queryByText(/Cihaz hazır/)).toBeNull();
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toMatch(/^Okunmamış uyarı var/);
    expect(ozetStili(u).color).not.toBe(iyiRenk);
  });

  it("KRİTİK: okunmamış hata varken bobin çalışıyorsa özet asıl durumu söyler, «Okunmamış uyarı var» onu örtmez", async () => {
    mockSnap = anlik({ notifications: [HATA], coils: bobinler(1) });
    const u = await ciz();
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe(i18n.t("ana.donanimCalisiyor"));
  });

  it("KARŞIT: okunmuş hata ya da bilgi bildirimi → kat dışında bildirim YOK", async () => {
    mockSnap = anlik({ notifications: [{ ...HATA, read: true }, { ...HATA, id: 6, level: "info" }] });
    const u = await ciz();
    expect(u.queryByTestId("sahte-bildirimler")).toBeNull();
  });

  it("KARŞIT: kat açıkken bildirimler bir kez (katın içinde)", async () => {
    mockSnap = anlik({ notifications: [HATA] });
    const u = await ciz();
    fireEvent.press(u.getByTestId("ana-ayrinti"));
    expect(katAcik(u)).toBe(true);
    expect(u.queryAllByTestId("sahte-bildirimler")).toHaveLength(1);
  });
});

describe("X-1 — Wi-Fi göç / parola uyarısı katlı kalmaz", () => {
  it.each([
    [{ hotspotParolaBekliyor: true }],
    [{ hotspotYabanciSsid: "EvAgim" }],
    [{ hotspotPemfAcmiyor: true }],
  ])("KRİTİK: uyarı varken (%o) ağ geçidi paneli katın DIŞINDA", async (durum) => {
    yanitlar["/gateway/status"] = { status: "ok", ...durum };
    const u = await ciz();
    expect(katAcik(u)).toBe(false);
    expect(u.queryAllByTestId("sahte-agGecidi")).toHaveLength(1);
  });

  it("KARŞIT: uyarı yokken panel katlı (UX-008)", async () => {
    yanitlar["/gateway/status"] = { status: "ok", hotspotParolaBekliyor: false, hotspotYabanciSsid: null };
    const u = await ciz();
    expect(u.queryByTestId("sahte-agGecidi")).toBeNull();
  });

  it("GEÇ GELEN VERİ: durum sonradan gelir → panel o an kat dışına çıkar; bağlantı gelince yeniden okunur", async () => {
    ertele = true;
    const u = await ciz();
    expect(u.queryByTestId("sahte-agGecidi")).toBeNull();
    await act(async () => {
      bekleyen?.({ status: "ok", hotspotParolaBekliyor: true });
    });
    expect(u.queryByTestId("sahte-agGecidi")).not.toBeNull();
    ertele = false;
    yanitlar["/gateway/status"] = { status: "ok" };
    mockWs = false;
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    mockWs = true;
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(u.queryByTestId("sahte-agGecidi")).toBeNull();
  });
});

// INC-A-53 (1) (Y696 · erken inceleme A:G5b-2 PLT-2 / GG-1, ORTA): uyarı yalnız açılışta + `wsConnected` değişince okunuyordu. Masaüstünde
// WS localhost'a bağlı kalır, hotspot birkaç saniye SONRA açılıp parola bekler → uyarı ekran yeniden kurulana dek katlı kalıyordu.
// KURAL (GEÇ GELEN VERİ): kat kapalıyken durum panelle AYNI periyotla (8 sn) yeniden okunur; kalkan uyarı da kat dışından çekilir.
describe("INC-A-53 (1) — bağlantı sabitken SONRADAN beliren / kalkan Wi-Fi uyarısı", () => {
  const sayGateway = () => mockGet.mock.calls.filter(([p]) => yolAnahtari(p as string) === "/gateway/status").length;
  afterEach(() => {
    jest.useRealTimers();
  });

  it("KRİTİK SIRA: WS bağlı kalır, hotspot parolası sonradan beklenir → 8 sn içinde panel katın DIŞINA çıkar; uyarı kalkınca geri çekilir", async () => {
    jest.useFakeTimers();
    yanitlar["/gateway/status"] = { status: "ok", hotspotParolaBekliyor: false };
    const u = await ciz();
    expect(u.queryByTestId("sahte-agGecidi")).toBeNull();
    yanitlar["/gateway/status"] = { status: "ok", hotspotParolaBekliyor: true };
    await act(async () => {
      jest.advanceTimersByTime(8000);
    });
    expect(katAcik(u)).toBe(false);
    expect(u.queryAllByTestId("sahte-agGecidi")).toHaveLength(1);
    yanitlar["/gateway/status"] = { status: "ok" };
    await act(async () => {
      jest.advanceTimersByTime(8000);
    });
    expect(u.queryByTestId("sahte-agGecidi")).toBeNull();
  });

  it("KARŞIT: kat AÇIKKEN ikinci yoklama yok (panelin kendisi yokluyor); kat kapanınca hemen yeniden okunur", async () => {
    jest.useFakeTimers();
    yanitlar["/gateway/status"] = { status: "ok" };
    const u = await ciz();
    fireEvent.press(u.getByTestId("ana-ayrinti"));
    expect(katAcik(u)).toBe(true);
    const once = sayGateway();
    await act(async () => {
      jest.advanceTimersByTime(24000);
    });
    expect(sayGateway()).toBe(once);
    yanitlar["/gateway/status"] = { status: "ok", hotspotYabanciSsid: "EvAgim" };
    fireEvent.press(u.getByTestId("ana-ayrinti"));
    await act(async () => {});
    expect(sayGateway()).toBe(once + 1);
    expect(u.queryAllByTestId("sahte-agGecidi")).toHaveLength(1);
  });

  // INC-A-63 (DG-12 / PLT-8): `apiGet` hata / zaman aşımında null döndürür — okunamayan yanıt "uyarı yok" DEĞİL (panelin kendi kuralı: son iyi
  // değer korunur). Uyarı alanlarını sunucu yalnız CİHAZIN KENDİ ekranına doldurur (`_cihaz_ekrani`) → telefon / tünelde yoklama yok.
  it("KRİTİK SIRA: uyarı görünürken bir okuma başarısız olur (null) → panel YERİNDE kalır; sonraki okuma uyarısızsa kalkar", async () => {
    jest.useFakeTimers();
    yanitlar["/gateway/status"] = { status: "ok", hotspotParolaBekliyor: true };
    const u = await ciz();
    expect(u.queryAllByTestId("sahte-agGecidi")).toHaveLength(1);
    yanitlar["/gateway/status"] = null;
    const once = sayGateway();
    await act(async () => {
      jest.advanceTimersByTime(8000);
    });
    expect(sayGateway()).toBe(once + 1);
    expect(u.queryAllByTestId("sahte-agGecidi")).toHaveLength(1);
    yanitlar["/gateway/status"] = { status: "ok" };
    await act(async () => {
      jest.advanceTimersByTime(8000);
    });
    expect(u.queryByTestId("sahte-agGecidi")).toBeNull();
  });

  it("telefonda (sunucu başka makinede) yoklama YOK; adres sonradan bu makineye dönerse okunur, uzaklaşırsa uyarı kalkar", async () => {
    jest.useFakeTimers();
    mockConfig.apiBaseUrl = "http://192.168.137.1:8000/api";
    yanitlar["/gateway/status"] = { status: "ok", hotspotParolaBekliyor: true };
    const u = await ciz();
    await act(async () => {
      jest.advanceTimersByTime(24000);
    });
    expect(sayGateway()).toBe(0);
    mockConfig.apiBaseUrl = "http://127.0.0.1:8000/api";
    await act(async () => {
      jest.advanceTimersByTime(8000);
    });
    expect(sayGateway()).toBe(1);
    expect(u.queryAllByTestId("sahte-agGecidi")).toHaveLength(1);
    mockConfig.apiBaseUrl = "http://192.168.137.1:8000/api";
    await act(async () => {
      jest.advanceTimersByTime(8000);
    });
    expect(sayGateway()).toBe(1);
    expect(u.queryByTestId("sahte-agGecidi")).toBeNull();
  });

  it("söküm sonrası yoklama durur (zamanlayıcı sızmaz)", async () => {
    jest.useFakeTimers();
    const u = await ciz();
    u.unmount();
    const once = sayGateway();
    await act(async () => {
      jest.advanceTimersByTime(24000);
    });
    expect(sayGateway()).toBe(once);
  });
});

// INC-A-56 (3) (Y701 · R4a16-MET-3): ACİL DURDUR teyitsizken (bobin çalışıyordu) ya da mandal kuruluyken satır "Cihaz hazır" diyordu ve teyitsizde
// "Yeni seans" kartı çıkıyordu (backend teyitten bağımsız running:false yayınlar). Özet güvenlik metnini söyler; teyitsizde iş kartları YOK.
describe("INC-A-56 (3) MET-3 — teyitsiz ACİL DURDUR / mandal 'Cihaz hazır' DEĞİL", () => {
  const ozetMetni = (u: ReturnType<typeof render>) => String(u.getByTestId("ana-cihaz-ozeti").props.children);
  it("KRİTİK: teyitsiz ACİL DURDUR (bobin çalışıyordu) → özet 'ACİL DURDURMA DOĞRULANAMADI' (tehlike), Yeni seans kartı YOK", async () => {
    const iyi = await ciz();
    const iyiRenk = ozetStili(iyi).color;
    expect(iyi.queryByTestId("ana-yeni-seans")).not.toBeNull();
    iyi.unmount();
    mockSnap = anlik({ estopTeyit: { teyitli: false, calisiyordu: true, zaman: 3 } });
    const u = await ciz();
    expect(ozetMetni(u)).toBe(withoutLeadingSymbol(i18n.t("guvenlik.acilDurdur.teyitsizBaslik")));
    expect(ozetStili(u).color).not.toBe(iyiRenk);
    expect(u.queryByTestId("ana-yeni-seans")).toBeNull();
  });
  it("KRİTİK: ACİL DURDUR mandalı kurulu → özet 'Cihaz kilitli — … kilidini açın' (bant başlığını YİNELEMEZ)", async () => {
    mockSnap = anlik({ estopMandali: { aktif: true } });
    const u = await ciz();
    expect(ozetMetni(u)).toBe(i18n.t("ana.cihaz.kilitli"));
    expect(ozetMetni(u)).not.toMatch(/ACİL DURDUR KİLİTLİ/);
  });
  it("KARŞIT (Y227): teyitsiz AMA bobin çalışmıyordu → özet yine 'Cihaz hazır'; kartlar var", async () => {
    mockSnap = anlik({ estopTeyit: { teyitli: false, calisiyordu: false, zaman: 3 } });
    const u = await ciz();
    expect(ozetMetni(u)).toMatch(/Cihaz hazır/);
    expect(u.queryByTestId("ana-yeni-seans")).not.toBeNull();
  });
});
