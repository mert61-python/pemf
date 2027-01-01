// Author: mertaygn, cglrgrkn
/**
 * G5b-1b · B2 "üç profilin ana ekranı" — cihaz satırı (Y562 soru 1 İDEAL; taslak `ZINCIR\ux\taslak\ux3\ana-{V,A}-ideal`):
 *  - UX-008 + UX-007: bağlantı bilgisi TEK satır (rozet + özet + "Ayrıntı"); rozetler / ölçüler / bobinler / paneller boşta KATLI,
 *    donanım çalışırken AÇIK (geç gelen veri: bobin sonradan çalışınca kendiliğinden açılır; kullanıcı seçimi kazanır).
 *  - SHP-12 b: ölçü kartları tek sıra (3 — "3 + 1" yok); durum kartında boş alan tek başına "·" / "Sahip:" bırakmaz.
 *  - UX-003 + UX-111: veteriner boşta büyük [Yeni seans] + son 3 hasta (dokun → Kontrol O hastayla; seans BAŞLATMAZ).
 *  - UX-042: araştırma [Yeni deney] (Kontrol › AI Pro) + son 5 deney + son analizler + [Geçmiş'te dışa aktar].
 *  - UX-071: hiç kayıt yokken 3 adımlı karşılama — YALNIZ liste okundu ve boşsa (yüklenirken / okunamadıysa DEĞİL).
 *  - GEÇ GELEN VERİ (S-242.5): listeler sonradan gelir; bağlantı gelince yeniden okunur.
 */
jest.mock("@/services/apiClient", () => ({
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  apiGet: jest.fn(),
  apiPost: jest.fn(async () => null),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" } }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/ui/NotificationCenter", () => ({ NotificationCenter: () => null }));
jest.mock("@/components/domain/GatewayStatusPanel", () => ({ GatewayStatusPanel: () => "Sistem Durumu paneli" }));
jest.mock("@/components/domain/SystemInfoPanel", () => ({ SystemInfoPanel: () => "Sistem Bilgileri paneli" }));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: false, treatment: null, elapsedSec: 0, remainingSec: 0, loading: false, stopping: false, sessionStopping: false,
    error: null, lastError: () => null, startSession: jest.fn(), stopSession: jest.fn(), emergencyStop: jest.fn(), benimse: jest.fn(),
    durdurmaTeyitsiz: () => false, dbSessionId: null,
  }),
}));
let mockSnap: Record<string, unknown>;
let mockWs = true;
let mockVeri = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: mockWs, eslesmemis: false, sonVeriZamani: null, telemetryStale: false,
    connectionQuality: mockWs ? "live" : "offline", haveRealData: mockVeri, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: mockMod, setUserMode: jest.fn() }) }));
let mockNav: { navigateTo: jest.Mock; setSelectedPatient: jest.Mock; kontrolHafizasi: { current: Record<string, unknown> } };
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ ...mockNav, selectedPatient: null, aiProModeli: "", setAiProModeli: jest.fn() }),
}));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import { apiGet } from "@/services/apiClient";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { colors } from "@/theme/tokens";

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

/** Yol → yanıt; `ertele` verilirse o yol elle çözülene dek bekler (geç gelen veri). */
let yanitlar: Record<string, unknown>;
const bekleyen: Record<string, (v: unknown) => void> = {};
const yolAnahtari = (p: string) => p.split("?")[0];
let ertele: Set<string>;

beforeEach(() => {
  mockSnap = anlik();
  mockWs = true;
  mockVeri = true;
  mockMod = "veterinarian";
  mockNav = { navigateTo: jest.fn(), setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} } };
  yanitlar = { "/patients": { status: "success", data: HASTALAR }, "/history/": SEANSLAR, "/ai/log": { status: "success", data: ANALIZLER } };
  ertele = new Set();
  mockGet.mockReset();
  mockGet.mockImplementation((p: string) => {
    const a = yolAnahtari(p);
    if (ertele.has(a)) return new Promise((r) => (bekleyen[a] = r));
    return Promise.resolve(a in yanitlar ? yanitlar[a] : null);
  });
});

const ciz = async () => {
  const u = render(<DashboardScreen />);
  await act(async () => {});
  return u;
};
const istenenler = () => mockGet.mock.calls.map((c) => yolAnahtari(c[0] as string));

describe("UX-008 + UX-007 — tek cihaz satırı, ayrıntı katlı", () => {
  it("KRİTİK: boşta rozet + özet + 'Ayrıntı'; rozetler, ölçüler, bobinler ÇİZİLMEZ", async () => {
    const u = await ciz();
    expect(u.queryByText("CANLI")).toBeNull(); // Y786: bağlantıyı üst çubuk söyler, aynı bilgi bir kez yazılır
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe("Cihaz hazır · 7/7 bobin bağlı");
    expect(u.getByTestId("ana-ayrinti").props.accessibilityState).toMatchObject({ expanded: false });
    expect(u.getByText("Ayrıntı")).toBeTruthy();
    for (const yok of ["Cihaz Ağı", "Donanım", "Bobin Durumları"]) expect(u.queryByText(yok)).toBeNull();
    expect(u.queryByTestId("ana-olcumler")).toBeNull();
    expect(u.queryByTestId("ana-ayrinti-icerik")).toBeNull();
  });

  it("BG59: bobin çalışırken etkin frekans virgülden sonrasıyla yazar", async () => {
    const t = { isActive: false, mode: "", frequencyHz: 7.83, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 };
    mockSnap = anlik({ coils: bobinler(1).map((c) => ({ ...c, frequencyHz: 0 })), activeTreatment: t });
    expect(within((await ciz()).getByTestId("ana-olcumler")).getByText("7,83 Hz")).toBeTruthy();
    // 2.4.5 #16: seansın frekansı bilinmiyorsa çalışan bobinlerinki; o da yoksa "0 Hz" değil, satır yok.
    const hz = async (frequencyHz: number) => {
      mockSnap = anlik({ coils: bobinler(1).map((c) => ({ ...c, frequencyHz })), activeTreatment: { ...t, frequencyHz: undefined } });
      return within((await ciz()).getByTestId("ana-olcumler")).queryAllByText(/ Hz$/).map((n) => n.props.children);
    };
    expect(await hz(12.5)).toEqual(["12,5 Hz"]);
    expect(await hz(0)).toEqual([]);
  });

  it("'Ayrıntı' açar / kapatır (erişilebilir genişleme durumu); içerikte yedi bobin + sistem bilgileri", async () => {
    const u = await ciz();
    fireEvent.press(u.getByTestId("ana-ayrinti"));
    expect(u.getByTestId("ana-ayrinti").props.accessibilityState).toMatchObject({ expanded: true });
    expect(u.getByText("Ayrıntıyı gizle")).toBeTruthy();
    // Y786 (s. 11): bobin tablosu + sistem bilgileri; boşta "0 Hz / —" ölçüleri ve panelde zaten yazan rozetler çizilmez.
    expect(u.getByText("Bobin Durumları")).toBeTruthy();
    expect(u.getAllByTestId(/^coil-row-/)).toHaveLength(7);
    expect(JSON.stringify(u.toJSON())).toMatch(/Sistem Bilgileri paneli.*Sistem Durumu paneli/);
    expect(u.queryByTestId("ana-olcumler")).toBeNull();
    fireEvent.press(u.getByTestId("ana-ayrinti"));
    expect(u.queryByTestId("ana-ayrinti-icerik")).toBeNull();
  });

  it("KRİTİK (güvenlik): donanım ÇALIŞIRKEN ayrıntı varsayılan AÇIK — hangi bobinin enerjili olduğu görünür; kullanıcı kapatabilir", async () => {
    mockSnap = anlik({ coils: bobinler(2) });
    const u = await ciz();
    expect(u.queryByTestId("ana-ayrinti-icerik")).not.toBeNull();
    fireEvent.press(u.getByTestId("ana-ayrinti"));
    expect(u.queryByTestId("ana-ayrinti-icerik")).toBeNull();
    // ölçüler enerjiliyken katlansa da GÖRÜNÜR kalır
    expect(u.queryByTestId("ana-olcumler")).not.toBeNull();
  });

  it("GEÇ GELEN VERİ: boşta çiz → bobin SONRADAN çalışsın → ayrıntı kendiliğinden açılır; bobin durunca katlanır", async () => {
    const u = await ciz();
    expect(u.queryByTestId("ana-ayrinti-icerik")).toBeNull();
    mockSnap = anlik({ coils: bobinler(1) });
    u.rerender(<DashboardScreen />);
    expect(u.queryByTestId("ana-ayrinti-icerik")).not.toBeNull();
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    expect(u.queryByTestId("ana-ayrinti-icerik")).toBeNull();
  });

  it("KRİTİK (BG80 · TG 9 · GEÇ GELEN): kart takılı değilken 'hazır' demez, ne yapılacağı yazar, kabin boş, 'Yeni seans' öne çıkmaz; takılınca döner", async () => {
    const dugme = (u: ReturnType<typeof render>) => StyleSheet.flatten(u.getByTestId("ana-yeni-seans").props.style);
    const u = await ciz();
    expect(u.getByLabelText("Kabin: 7 bobin bağlı, 0 bobin çalışıyor")).toBeTruthy();
    const dolu = dugme(u).backgroundColor;
    expect(dolu).toBe(colors.accent);
    mockSnap = anlik({ stm: "offline" });
    u.rerender(<DashboardScreen />);
    expect(u.getByLabelText("Kabin: 0 bobin bağlı, 0 bobin çalışıyor")).toBeTruthy();
    expect(u.queryByTestId("cabin-cat")).toBeNull();
    expect(StyleSheet.flatten(u.getByTestId("ana-cihaz-ozeti").props.style).color).toBe(colors.warn);
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe("Cihaz bulunamadı. USB kablosunu ve gücünü kontrol edin.");
    expect(dugme(u)).toMatchObject({ borderColor: colors.controlLine, borderWidth: 1 });
    expect(dugme(u).backgroundColor).toBeUndefined();
    fireEvent.press(u.getByTestId("ana-yeni-seans"));
    expect(mockNav.navigateTo).toHaveBeenCalledWith("control"); // ikincil ama basılabilir
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe("Cihaz hazır · 7/7 bobin bağlı");
    expect(dugme(u).backgroundColor).toBe(dolu);
  });

  it("KRİTİK (kablo çıktı): sunucunun yolladığı 'warning' da kart yokluğudur — kabin boş, ne yapılacağı yazar; takılınca döner", async () => {
    const u = await ciz();
    mockSnap = anlik({ stm: "warning" });
    u.rerender(<DashboardScreen />);
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe("Cihaz bulunamadı. USB kablosunu ve gücünü kontrol edin.");
    expect(u.queryByTestId("cabin-cat")).toBeNull();
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe("Cihaz hazır · 7/7 bobin bağlı");
  });

  it("KARŞIT (GEÇ GELEN): açılışta canlı durum gelmeden 'cihaz yok' denmez", async () => {
    mockVeri = false;
    mockSnap = anlik({ stm: "offline" });
    const u = await ciz();
    expect(u.queryByText(/Cihaz bulunamadı/)).toBeNull();
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe("Donanım · Bekleniyor");
    expect(StyleSheet.flatten(u.getByTestId("ana-yeni-seans").props.style).backgroundColor).toBe(colors.accent);
  });

  it("özet tonu: kart uyumsuzken TEHLİKE rengi; eksik bobinde uyarı rengi", async () => {
    mockSnap = anlik({ stmUyum: { uyumlu: false } });
    const u = await ciz();
    expect(StyleSheet.flatten(u.getByTestId("ana-cihaz-ozeti").props.style).color).toBe(colors.dangerText);
    mockSnap = anlik({ coils: bobinler(0).map((c) => (c.id === 7 ? { ...c, connected: false } : c)) });
    u.rerender(<DashboardScreen />);
    expect(u.getByTestId("ana-cihaz-ozeti").props.children).toBe("Cihaz hazır · 6/7 bobin bağlı");
    expect(StyleSheet.flatten(u.getByTestId("ana-cihaz-ozeti").props.style).color).toBe(colors.warn);
  });
});

describe("SHP-12 b — ölçüler tek sıra, boş hasta alanı '·' / 'Sahip:' bırakmaz", () => {
  it("ölçü kartı 3 (Frekans · yoğunluk · Bağlı Bobin) — 'Kalan Süre' kartı YOK (seans kartında / durum kartında)", async () => {
    mockSnap = anlik({ coils: bobinler(1) });
    const u = await ciz();
    const olcumler = u.getByTestId("ana-olcumler");
    // G5b1b-6 (INC-A-39 (3)): TAM 3 — "≥ 3" 4. satırı yakalamazdı.
    expect(u.getAllByText(/^(Aktif Frekans|Bağlı Bobin|Alan şiddeti.*)$/)).toHaveLength(3);
    expect(u.queryByText("Kalan Süre")).toBeNull();
    expect(olcumler).toBeTruthy();
  });

  it("seanssız enerjili bobin + hasta (ırk / sahip boş) → 'Pamuk · Kedi' (yalnız '·' yok), 'Sahip:' satırı YOK", async () => {
    mockSnap = anlik({ coils: bobinler(1), patient: { name: "Pamuk", species: "Kedi", breed: "", owner: "" } });
    const u = await ciz();
    expect(u.getByTestId("ana-durum-hasta").props.children).toBe("Pamuk · Kedi");
    expect(u.queryByText(/Sahip:/)).toBeNull();
    expect(u.getAllByText(/DONANIM ÇALIŞIYOR/)).toHaveLength(2); // durum kartı + cihaz özeti (G5b1b-5)
  });

  it("benimsenmemiş seans (WS'te aktif, kanca boşta): durum kartı modu + 'Kalan: N dk' söyler; mod boşsa 'Aktif Seans'", async () => {
    const ws = { isActive: true, mode: "Otomatik", frequencyHz: 15, intensityMt: 1, remainingMin: 12, elapsedSec: 60, durationSec: 1200 };
    mockSnap = anlik({ coils: bobinler(1), activeTreatment: ws });
    const u = await ciz();
    expect(u.getByText("Otomatik")).toBeTruthy();
    expect(u.getByText("Çalışan bobin: 1 | Kalan: 12 dk")).toBeTruthy();
    // seans kartı YOKKEN kalan süre ölçü kartında da (kritik `ana.kalanSure`; kart varken yalnız kartta — UX-010)
    expect(u.queryByText("Kalan Süre")).not.toBeNull();
    expect(u.queryByText("12 dk")).not.toBeNull();
    // 2.4.5 #19: son dakikada "0 dk" değil saniye; toplam bilinmiyorsa sunucunun dakikası.
    mockSnap = anlik({ coils: bobinler(1), activeTreatment: { ...ws, remainingMin: 0, elapsedSec: 1159 } });
    u.rerender(<DashboardScreen />);
    expect(u.getByText("Çalışan bobin: 1 | Kalan: < 1 dk")).toBeTruthy();
    expect(u.queryByText("41 sn")).not.toBeNull();
    mockSnap = anlik({ coils: bobinler(1), activeTreatment: { ...ws, durationSec: 0 } });
    u.rerender(<DashboardScreen />);
    expect(u.queryByText("12 dk")).not.toBeNull();
    mockSnap = anlik({ coils: bobinler(1), activeTreatment: { ...ws, mode: "" } });
    u.rerender(<DashboardScreen />);
    expect(within(u.getByTestId("ana-durum-karti")).getByText("Aktif Seans")).toBeTruthy();
  });

  it("sahip doluysa satır çizilir; hasta yoksa hasta satırı yok", async () => {
    mockSnap = anlik({ coils: bobinler(1), patient: { name: "Pamuk", species: "Kedi", breed: "Tekir", owner: "Ayşe" } });
    const u = await ciz();
    expect(u.getByTestId("ana-durum-hasta").props.children).toBe("Pamuk · Kedi · Tekir");
    expect(u.getByText(/Sahip: ?Ayşe/)).toBeTruthy();
    mockSnap = anlik({ coils: bobinler(1) });
    u.rerender(<DashboardScreen />);
    // hasta bağlamı dışında enerjili donanım: eski "Hasta Özeti"nin bilgisi (kritik `ana.aktifHastaYok`)
    expect(u.getByTestId("ana-durum-hasta").props.children).toBe("Aktif hasta yok."); // INC-D-61: bobin çalışırken "seans başlatınca görünür" demez
    expect(u.queryByText(/Sahip:/)).toBeNull();
  });

  it("KRİTİK (2.4.5): başka yerde başlayan seansın hastası yazar — bu ekranda hasta seçili olmasa da, başka hasta seçili olsa da", async () => {
    const ws = { isActive: true, mode: "AI Pro", frequencyHz: 100, intensityMt: 1, remainingMin: 12, elapsedSec: 60, durationSec: 1200, hastaAdi: "Zeytin" };
    mockSnap = anlik({ coils: bobinler(1), activeTreatment: ws });
    const u = await ciz();
    expect(u.getByTestId("ana-durum-hasta").props.children).toBe("Zeytin");
    mockSnap = anlik({ coils: bobinler(1), activeTreatment: ws, patient: { name: "Pamuk", species: "Kedi", breed: "Tekir", owner: "Ayşe" } });
    u.rerender(<DashboardScreen />);
    expect(u.getByTestId("ana-durum-hasta").props.children).toBe("Zeytin");
    expect(u.queryByText(/Sahip:/)).toBeNull();
  });
});
