// Author: mertaygn, cglrgrkn
/**
 * INC-A-40 DÜŞÜK'ler (Y668 · R4a-9) + INC-A-39 (3) G5b1b-8 — araştırma Ana Ekranı iş kartları:
 *  - MET-3: "Deney / Analiz listesi okunamadı." EYLEM söylemiyordu → nerede yeniden deneneceğini söyler (Geçmiş › Seanslar / Analizler).
 *  - MET-4: "Son analizler" satırında modül adı sunucunun TÜRKÇE `module_label`'ı — EN'de Türkçe kalıyordu → bilinen modül kimliği
 *    (`module_id`) var olan başlık anahtarına (yalnız okunur, TR'si birebir aynı) eşlenir; bilinmeyen kimlik etiketi AYNEN.
 *  - G5b1b-8: süresi bilinmeyen deney "0 dk" yazıyordu (uydurma) → süresiz satır.
 *  - VG-2: "seans / sürüş bitince yeniden okuma" kolunun sıra testi yoktu (bobin 1 → 0 → /history/ yeniden, yeni liste).
 *  - X-2 (+ MET-2 a): "Son analizler › Tümü" Geçmiş'i Seanslar sekmesinde açıyordu → Analizler sekmesinde (tek kullanımlık istek).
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
let mockNav: { navigateTo: jest.Mock; setSelectedPatient: jest.Mock; kontrolHafizasi: { current: Record<string, unknown> } };
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ ...mockNav, selectedPatient: null, aiProModeli: "", setAiProModeli: jest.fn() }),
}));

import { act, fireEvent, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { apiGet } from "@/services/apiClient";
import { DashboardScreen } from "@/screens/DashboardScreen";
import { pinDay } from "./pinnedDay";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { dilSec } from "@/i18n";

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
  { id: "u4", name: "Dördüncü", species: "Kedi", breed: "" },
];
const SEANSLAR = [
  { id: 9, patient_name: "Fantom A", session_date: "2026-12-21", start_time: "23:19:00", treatment_mode: "Otomatik", duration_minutes: 20 },
  { id: 8, patient_name: "", started_epoch: Date.UTC(2026, 11, 20, 12, 2) / 1000, treatment_mode: "Manuel", duration_minutes: null },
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
/** Satırın yazıları sırayla (ad · alt satır · tarih). */
const satir = (u: ReturnType<typeof render>, id: string) => within(u.getByTestId(id)).getAllByText(/./).map((x) => x.props.children as string);
const istenenler = () => mockGet.mock.calls.map((c) => yolAnahtari(c[0] as string));


const depo = { setItem: async () => undefined };
let gecmisIstegi: { current: string | null };

beforeEach(() => {
  mockMod = "researcher";
  gecmisIstegi = { current: null };
  Object.assign(mockNav, { gecmisSekmesiIste: (s: string | null) => { gecmisIstegi.current = s; } });
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", depo); });
});

describe("MET-3 — okunamayan liste EYLEM söyler", () => {
  it("KRİTİK: deney / analiz listesi okunamadı → Geçmiş'te nereden yeniden deneneceği", async () => {
    yanitlar["/history/"] = { detail: "x" };
    yanitlar["/ai/log"] = { status: "error" };
    const u = await ciz();
    expect(u.queryByText("Deney listesi okunamadı — Geçmiş › Seanslar'dan yeniden deneyin.")).not.toBeNull();
    expect(u.queryByText("Analiz listesi okunamadı — Geçmiş › Analizler'den yeniden deneyin.")).not.toBeNull();
  });
});

describe("MET-4 — modül adı seçili dilde", () => {
  const ANALIZ = (module_id: string, module_label: string) => ({
    id: 1, module_id, module_label, patient_name: "Petri 24-1", created_at: "2026-12-21T23:22:00",
  });
  it("KRİTİK: EN'de bilinen modül (em_petri / em_fantom / kidney_ct) İngilizce başlıkla", async () => {
    __bayrakTestiAyarla(true);
    await act(async () => { await dilSec("en", depo); });
    yanitlar["/ai/log"] = { status: "success", data: [ANALIZ("em_petri", "Petri Kuyu Analizi"), ANALIZ("em_fantom", "Fantom Tümör Analizi"), ANALIZ("kidney_ct", "Böbrek CT")] };
    const u = await ciz();
    expect(i18n.t("ai.petri.baslik")).not.toBe("Petri Kuyu Analizi");
    expect(i18n.t("ai.modul.bobrekCt.ad")).not.toBe("Böbrek CT");
    expect(satir(u, "ana-son-analiz-0")[0]).toBe(i18n.t("ai.petri.baslik"));
    expect(satir(u, "ana-son-analiz-1")[0]).toBe(i18n.t("ai.fantom.baslik"));
    expect(satir(u, "ana-son-analiz-2")[0]).toBe(i18n.t("ai.modul.bobrekCt.ad"));
  });
  it("KARŞIT: TR'de metin BAYT BAYT aynı (sunucu etiketi = başlık anahtarının TR değeri); bilinmeyen kimlik etiketi AYNEN", async () => {
    yanitlar["/ai/log"] = { status: "success", data: [ANALIZ("em_petri", "Petri Kuyu Analizi"), ANALIZ("em_fantom", "Fantom Tümör Analizi"), ANALIZ("yeni_modul", "Yeni Modül")] };
    const u = await ciz();
    expect(satir(u, "ana-son-analiz-0")).toEqual(["Petri Kuyu Analizi", "Petri 24-1", "21.12 · 23:22"]);
    expect(satir(u, "ana-son-analiz-1")).toEqual(["Fantom Tümör Analizi", "Petri 24-1", "21.12 · 23:22"]);
    expect(satir(u, "ana-son-analiz-2")).toEqual(["Yeni Modül", "Petri 24-1", "21.12 · 23:22"]);
  });
});

describe("G5b1b-8 — süresiz deney '0 dk' yazmaz", () => {
  it("KRİTİK: süre bilinmiyorsa süre parçası YOK; biliniyorsa AYNEN", async () => {
    const u = await ciz();
    expect(satir(u, "ana-son-deney-0")).toEqual(["Fantom A", "Otomatik · 20 dk", "21.12 · 23:19"]);
    expect(satir(u, "ana-son-deney-1")).toEqual(["örnek seçilmedi", "Manuel", expect.stringMatching(/^20\.12 · \d\d:02$/)]);
    expect(satir(u, "ana-son-deney-2")).toEqual(["örnek seçilmedi", "—", "—"]);
  });
});

describe("VG-2 — sürüş bitince listeler yeniden okunur (sıra)", () => {
  it("KRİTİK SIRA: boşta oku → bobin çalışır → durur → /history/ YENİDEN okunur ve yeni deney görünür", async () => {
    const u = await ciz();
    const ilk = istenenler().filter((y) => y === "/history/").length;
    mockSnap = anlik({ coils: bobinler(1) });
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    yanitlar["/history/"] = [{ id: 10, patient_name: "Yeni Deney", session_date: "2026-12-24", start_time: "05:00:00", treatment_mode: "Manuel", duration_minutes: 5 }];
    mockSnap = anlik();
    u.rerender(<DashboardScreen />);
    await act(async () => {});
    expect(istenenler().filter((y) => y === "/history/").length).toBeGreaterThan(ilk);
    expect(satir(u, "ana-son-deney-0").slice(0, 2)).toEqual(["Yeni Deney", "Manuel · 5 dk"]);
  });
});

describe("X-2 — 'Tümü' Geçmiş'in DOĞRU sekmesini açar", () => {
  it("KRİTİK: Son analizler › Tümü → Geçmiş, Analizler (yapayZeka) sekmesi istenir", async () => {
    const u = await ciz();
    fireEvent.press(u.getByTestId("ana-son-analizler-tumu"));
    expect(gecmisIstegi.current).toBe("yapayZeka");
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("gecmis");
  });
  it("KARŞIT: Son deneyler › Tümü / Geçmiş'te dışa aktar → Seanslar sekmesi", async () => {
    const u = await ciz();
    fireEvent.press(u.getByTestId("ana-son-deneyler-tumu"));
    expect(gecmisIstegi.current).toBe("seanslar");
    gecmisIstegi.current = null;
    fireEvent.press(u.getByTestId("ana-disa-aktar"));
    expect(gecmisIstegi.current).toBe("seanslar");
  });
});
