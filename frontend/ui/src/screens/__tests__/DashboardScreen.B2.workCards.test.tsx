// Author: mertaygn, cglrgrkn
/**
 * G5b-1b · B2 "üç profilin ana ekranı" — iş kartları (Y562 soru 1 İDEAL; taslak `ZINCIR\ux\taslak\ux3\ana-{V,A}-ideal`):
 *  - UX-008 + UX-007: bağlantı bilgisi TEK satır (rozet + özet + "Ayrıntı"); rozetler / ölçüler / bobinler / paneller boşta KATLI,
 *    donanım çalışırken AÇIK (geç gelen veri: bobin sonradan çalışınca kendiliğinden açılır; kullanıcı seçimi kazanır).
 *  - SHP-12 b: ölçü kartları tek sıra (3 — "3 + 1" yok); durum kartında boş alan tek başına "·" / "Sahip:" bırakmaz.
 *  - UX-003 + UX-111: veteriner boşta büyük [Yeni seans] + son 6 hasta (dokun → Kontrol O hastayla; seans BAŞLATMAZ).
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
jest.mock("@/components/domain/GatewayStatusPanel", () => ({ GatewayStatusPanel: () => null }));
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
// INC-A-38: kartlar kimlik + kapsam kapısından geçer — bu dosyanın kayıtları sahipsiz (operatörsüz cihaz: "Benim" = kendi + sahipsiz).
// Kimliksiz / başka hekim kolları: DashboardScreen.INCA38.scopeId.test.tsx.
jest.mock("@/context/OperatorContext", () => ({
  useOperatorOptional: () => ({ operatorEmail: "hekim@klinik.test", operators: [], kimlikDbOkunamiyor: false }),
}));
let mockNav: { navigateTo: jest.Mock; yeniKayitIste: jest.Mock; setSelectedPatient: jest.Mock; kontrolHafizasi: { current: Record<string, unknown> } };
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ ...mockNav, selectedPatient: null, aiProModeli: "", setAiProModeli: jest.fn() }),
}));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { StyleSheet } from "react-native";
import { apiGet } from "@/services/apiClient";
import { markScreenChange, TAP_GUARD_MS } from "@/hooks/useTapGuard";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { pinDay } from "./pinnedDay";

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
  { name: "Zeytin", species: "Köpek", breed: "" }, // eski kayıt: kimliksiz (taşıma öncesi) — satır yine çizilir
  { id: "u4", name: "Dördüncü", species: "Kedi", breed: "British" },
  { id: "u5", name: "Beşinci", species: "Kedi", breed: "Van" },
  { id: "u6", name: "Altıncı", species: "Kedi", breed: "Siyam" },
  { id: "u7", name: "Yedinci", species: "Kedi", breed: "Ankara" },
];
const SEANSLAR = [
  { id: 9, patient_name: "Fantom A", session_date: "2026-12-21", start_time: "23:19:00", treatment_mode: "Otomatik", duration_minutes: 20 },
  { id: 8, patient_name: "", started_epoch: new Date(2026, 11, 20, 15, 2).getTime() / 1000, treatment_mode: "Manuel", duration_minutes: null },
  { treatment_mode: "" }, // bozuk / eski satır: kimlik, tarih, mod yok — uydurulmaz
];
const ANALIZLER = [{ id: 3, module_label: "Petri", patient_name: "Petri 24-1", created_at: "2026-12-21T23:22:00" }, { module_label: "Fantom", patient_name: "" }];

/** Yol → yanıt; `ertele` verilirse o yol elle çözülene dek bekler (geç gelen veri). */
let yanitlar: Record<string, unknown>;
const bekleyen: Record<string, (v: unknown) => void> = {};
pinDay(new Date(2026, 11, 28, 9));
const yolAnahtari = (p: string) => p.split("?")[0];
let ertele: Set<string>;

beforeEach(() => {
  mockSnap = anlik();
  mockWs = true;
  mockMod = "veterinarian";
  mockNav = { navigateTo: jest.fn(), yeniKayitIste: jest.fn(), setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} } };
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
/** Satırın yazıları sırayla (ad · alt satır · tarih). */
const satir = (u: ReturnType<typeof render>, id: string) => within(u.getByTestId(id)).getAllByText(/./).map((x) => x.props.children as string);
const istenenler = () => mockGet.mock.calls.map((c) => yolAnahtari(c[0] as string));

describe("UX-003 + UX-111 — veteriner: [Yeni seans] + son 6 hasta", () => {
  it("KRİTİK: Yeni seans → Kontrol (seans BAŞLATMAZ, hasta seçmez)", async () => {
    const u = await ciz();
    fireEvent.press(u.getByTestId("ana-yeni-seans"));
    expect(mockNav.navigateTo).toHaveBeenCalledWith("control");
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
    // ipucu kritik listeli `ana.kontrolPanelinden` (K-5 kaynağı Ana Ekran; değeri D:G6a INC-D-40 menü adına çevirir)
    expect(u.getByTestId("ana-yeni-seans").props.accessibilityHint).toBe(i18n.t("ana.kontrolPanelinden"));
  });

  it("BG92: Bildirimler ✕'ine çift basışın ikincisi alttaki '▶ Seans'a düşerse başka hasta seçilmez; yarım saniye sonra seçilir", async () => {
    const u = await ciz();
    const closedAt = Date.now() - 60_000; // geçmiş: işaret sonraki testlere kalmaz
    const clock = jest.spyOn(Date, "now").mockReturnValue(closedAt);
    markScreenChange();
    fireEvent.press(u.getByTestId("ana-son-hasta-1"));
    expect([mockNav.setSelectedPatient, mockNav.navigateTo].flatMap((f) => f.mock.calls)).toEqual([]);
    clock.mockReturnValue(closedAt + TAP_GUARD_MS);
    fireEvent.press(u.getByTestId("ana-son-hasta-1"));
    clock.mockRestore();
    expect(mockNav.navigateTo).toHaveBeenCalledWith("control");
  });

  it("son 6 hasta (7'den) — 'Seans' O hastayı Kontrol'e taşır; boş ırk '·' bırakmaz; Tümü / Hasta ekle → Hastalar", async () => {
    const u = await ciz();
    expect(u.queryByText("Son hastalar")).not.toBeNull();
    expect(u.queryByTestId("ana-son-hasta-5")).not.toBeNull();
    expect(u.queryByTestId("ana-son-hasta-6")).toBeNull();
    expect(u.queryByText("Kedi · Tekir")).not.toBeNull();
    expect(u.queryAllByText("Kedi")).toHaveLength(1);
    expect(u.getByTestId("ana-son-hasta-1").props.accessibilityLabel).toBe("Boncuk için seans ekranını aç");
    fireEvent.press(u.getByTestId("ana-son-hasta-1"));
    expect(mockNav.setSelectedPatient).toHaveBeenCalledWith({ id: "u2", name: "Boncuk", species: "Kedi" });
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("control");
    fireEvent.press(u.getByTestId("ana-son-hastalar-tumu"));
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("patients");
    expect(mockNav.yeniKayitIste).not.toHaveBeenCalled(); // "Tümü" yalnız listeye
    mockNav.navigateTo.mockClear();
    fireEvent.press(u.getByTestId("ana-hasta-ekle"));
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("patients");
    expect(mockNav.yeniKayitIste.mock.calls).toEqual([[true, false]]); // BG24: form açık gelir
  });

  it("veteriner yalnız hasta listesini ister (geçmiş / analiz istenmez)", async () => {
    await ciz();
    expect(istenenler()).toEqual(expect.arrayContaining(["/patients"]));
    expect(istenenler()).not.toContain("/history/");
    expect(istenenler()).not.toContain("/ai/log");
  });

  it("GEÇ GELEN VERİ: liste gelmeden kart çizilmez; yanıt SONRA gelince çizilir", async () => {
    ertele = new Set(["/patients"]);
    const u = await ciz();
    expect(u.queryByTestId("ana-son-hastalar")).toBeNull();
    expect(u.queryByTestId("ana-karsilama")).toBeNull();
    await act(async () => bekleyen["/patients"]({ status: "success", data: HASTALAR }));
    expect(u.queryByTestId("ana-son-hastalar")).not.toBeNull();
  });

  it("GEÇ GELEN VERİ: okunamadı (bağlantı yok) → uyarı, karşılama DEĞİL; bağlantı GELİNCE yeniden okunur → liste", async () => {
    yanitlar["/patients"] = null;
    mockWs = false;
    const u = await ciz();
    expect(u.queryByText(/Hasta listesi okunamadı/)).not.toBeNull();
    expect(u.queryByTestId("ana-karsilama")).toBeNull();
    yanitlar["/patients"] = { status: "success", data: HASTALAR };
    mockWs = true;
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(u.queryByText(/Hasta listesi okunamadı/)).toBeNull();
    expect(u.queryByTestId("ana-son-hasta-0")).not.toBeNull();
  });

  it("KARŞIT: eski (geçersizleşmiş) yanıt yenisinin üstüne YAZILMAZ", async () => {
    ertele = new Set(["/patients"]);
    mockWs = false;
    const u = await ciz();
    const eski = bekleyen["/patients"];
    mockWs = true;
    u.rerender(<DashboardScreen />);
    await act(async () => bekleyen["/patients"]({ status: "success", data: HASTALAR.slice(0, 1) }));
    await act(async () => eski({ status: "error" }));
    expect(u.queryByTestId("ana-son-hasta-0")).not.toBeNull();
    expect(u.queryByText(/Hasta listesi okunamadı/)).toBeNull();
  });

  it("KARŞIT: seans / enerjili bobin varken iş kartları YOK (ekranın işi izlemek ve durdurmak)", async () => {
    mockSnap = anlik({ coils: bobinler(1) });
    const u = await ciz();
    expect(u.queryByTestId("ana-yeni-seans")).toBeNull();
    expect(u.queryByTestId("ana-son-hastalar")).toBeNull();
  });
});

describe("UX-071 — hiç kayıt yokken 3 adımlı karşılama", () => {
  it("veteriner, hasta listesi BOŞ → karşılama (3 adım); Hasta ekle → Hastalar, Seans ekranına git → Kontrol", async () => {
    yanitlar["/patients"] = { status: "success", data: [] };
    const u = await ciz();
    expect(u.queryByText("Hoş geldiniz — ilk seans 3 adımda")).not.toBeNull();
    expect(u.queryByText("Seans ekranına git")).not.toBeNull();
    for (const a of ["Hastayı kaydedin", "Hastayı kabine yerleştirin", "Seans ekranında değerleri görüp seansı başlatın"]) {
      expect(u.queryByText(a)).not.toBeNull();
    }
    expect(u.queryByTestId("ana-son-hastalar")).toBeNull();
    fireEvent.press(u.getByTestId("ana-karsilama-ekle"));
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("patients");
    expect(mockNav.yeniKayitIste.mock.calls).toEqual([[true, false]]); // BG24
    fireEvent.press(u.getByTestId("ana-karsilama-baslat"));
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("control");
    expect(u.queryByTestId("ana-yeni-seans")).not.toBeNull();
  });

  it("KRİTİK (2.4.5 göz PC 24): araştırmada deney yok ama kayıtlı örnek varsa ilk adım yapılmış görünür, «Örnek ekle» yazmaz; örnekler geç gelirse o an", async () => {
    mockMod = "researcher";
    yanitlar["/history/"] = [];
    ertele.add("/patients");
    const u = await ciz();
    expect([u.queryByTestId("ana-karsilama-tamam"), u.queryByText("Örnek ekle") !== null]).toEqual([null, true]);
    await act(async () => { bekleyen["/patients"]({ status: "success", data: HASTALAR }); });
    expect([u.queryByTestId("ana-karsilama-tamam") !== null, u.queryByText("Örnek ekle")]).toEqual([true, null]);
    expect(u.queryByText("Örneği kaydedin")).not.toBeNull();
    expect(u.queryByText("Deney ekranına git")).not.toBeNull();
  });

  it("KARŞIT: deneyi olan araştırmada örnek listesi istenmez", async () => {
    mockMod = "researcher";
    await ciz();
    expect(istenenler()).not.toContain("/patients");
  });

  it("araştırma, deney listesi BOŞ → araştırma karşılaması (örnek dili); başlat → Kontrol › AI Pro", async () => {
    mockMod = "researcher";
    yanitlar["/history/"] = [];
    yanitlar["/patients"] = { status: "success", data: [] };
    const u = await ciz();
    expect(u.queryByText("Hoş geldiniz — ilk deney 3 adımda")).not.toBeNull();
    expect(u.queryByTestId("ana-karsilama-tamam")).toBeNull();
    expect(u.queryByText("Örneği kaydedin")).not.toBeNull();
    expect(u.queryByText("Örnek ekle")).not.toBeNull();
    expect(u.queryByText("Deney ekranına git")).not.toBeNull();
    expect(u.queryByText("Deney (AI Pro) ekranında deneyi başlatın")).not.toBeNull();
    fireEvent.press(u.getByTestId("ana-karsilama-baslat"));
    expect(mockNav.kontrolHafizasi.current.sekme).toBe("aipro");
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("control");
    fireEvent.press(u.getByTestId("ana-karsilama-ekle"));
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("patients");
    expect(mockNav.yeniKayitIste.mock.calls).toEqual([[true, false]]); // BG24
  });
});

describe("UX-042 — araştırma Ana Ekranı: deney · son deneyler · son analizler · dışa aktar", () => {
  beforeEach(() => {
    mockMod = "researcher";
  });

  it("KRİTİK: [Yeni deney] Kontrol'ü AI Pro sekmesinde açar (sürmez); hasta seçmez", async () => {
    const u = await ciz();
    expect(u.getByTestId("ana-yeni-deney").props.accessibilityLabel).toBe("AI Pro'yu aç");
    expect(u.getByTestId("ana-yeni-deney").props.accessibilityHint).toBe(i18n.t("ana.yeniDeney.aciklama"));
    fireEvent.press(u.getByTestId("ana-yeni-deney"));
    expect(mockNav.kontrolHafizasi.current.sekme).toBe("aipro");
    expect(mockNav.navigateTo).toHaveBeenCalledWith("control");
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
  });

  it("son deneyler (örnek · mod · süre · tarih; örneksiz / süresiz kayıt dürüst) + Geçmiş'te dışa aktar / Tümü → Geçmiş", async () => {
    const u = await ciz();
    expect(satir(u, "ana-son-deney-0")).toEqual(["Fantom A", "Otomatik · 20 dk", "21.12 · 23:19"]);
    expect(satir(u, "ana-son-deney-1")).toEqual(["örnek seçilmedi", "Manuel", "20.12 · 15:02"]); // G5b1b-8: süresiz "0 dk" uydurmaz
    expect(satir(u, "ana-son-deney-2")).toEqual(["örnek seçilmedi", "—", "—"]);
    fireEvent.press(u.getByTestId("ana-disa-aktar"));
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("gecmis");
    mockNav.navigateTo.mockClear();
    fireEvent.press(u.getByTestId("ana-son-deneyler-tumu"));
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("gecmis");
    expect(istenenler()).not.toContain("/patients");
    expect(mockGet.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(["/history/?limit=30", "/ai/log?limit=30"]));
  });

  it("son analizler (modül · örnek · tarih) + Tümü → Geçmiş; okunamayan / boş liste dürüst", async () => {
    const u = await ciz();
    expect(satir(u, "ana-son-analiz-0")).toEqual(["Petri", "Petri 24-1", "21.12 · 23:22"]);
    expect(satir(u, "ana-son-analiz-1")).toEqual(["Fantom", "örnek seçilmedi", "—"]);
    fireEvent.press(u.getByTestId("ana-son-analizler-tumu"));
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("gecmis");
  });

  it("KRİTİK (yıl dönünce): aynı kayıt bu yıl yılsız, ertesi yıl yılıyla yazar; geçen Aralık'ın kaydı bu yılınki sanılmaz", async () => {
    const dates = async () => {
      const u = await ciz();
      const found = ["ana-son-deney-0", "ana-son-analiz-0"].map((id) => satir(u, id)[2]);
      u.unmount();
      return found;
    };
    const today = new Date();
    try {
      jest.setSystemTime(new Date(2026, 11, 31, 23, 50));
      expect(await dates()).toEqual(["21.12 · 23:19", "21.12 · 23:22"]);
      jest.setSystemTime(new Date(2027, 0, 1, 0, 10));
      expect(await dates()).toEqual(["21.12.2026 · 23:19", "21.12.2026 · 23:22"]);
    } finally { jest.setSystemTime(today); }
  });

  it("okunamadı: deney + analiz listesi uyarı verir (karşılama DEĞİL)", async () => {
    yanitlar["/history/"] = { detail: "x" };
    yanitlar["/ai/log"] = { status: "error" };
    const u = await ciz();
    expect(u.queryByText("Deney listesi okunamadı — Geçmiş › Seanslar'dan yeniden deneyin.")).not.toBeNull(); // MET-3
    expect(u.queryByText("Analiz listesi okunamadı — Geçmiş › Analizler'den yeniden deneyin.")).not.toBeNull();
    expect(u.queryByTestId("ana-karsilama")).toBeNull();
  });

  it("analiz yoksa 'Henüz analiz yok.'", async () => {
    yanitlar["/ai/log"] = { status: "success", data: [] };
    const u = await ciz();
    expect(u.queryByText("Henüz analiz yok.")).not.toBeNull();
  });
});
