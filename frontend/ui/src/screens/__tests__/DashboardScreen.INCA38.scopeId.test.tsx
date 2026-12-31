// Author: mertaygn, cglrgrkn
/**
 * INC-A-38 (Y666, YÜKSEK — yayını tıkar; erken inceleme A:G5b-1b G5b1b-DOG-1 / GY-1 / G5b1b-1 / P1 / K1 / K2 + DOG-3).
 *
 * Ana Ekran'ın 'Son hastalar / Son deneyler / Son analizler' kartları kayıtları kapsam süzgecinden GEÇİRMİYORDU: kimlik yokken (kayıtlı
 * operatörlü cihazda kimse seçili değil ya da 10 dk kilit — `operatorEmail` "") Hastalar / Geçmiş / AI Geçmişi / PatientGate HİÇBİR kayıt
 * göstermezken (D2.70 · Y103 FAIL-CLOSED) Ana Ekran kliniğin son hastalarının adını / türünü / ırkını, araştırmada örnek adlarını
 * gösteriyor; 'Seans' o hastayı PatientGate'in kimlik kapısını atlayıp Kontrol'e taşıyordu (O-A3.6'nın kapattığı kimliksiz seans yolu).
 *
 * Kural (hedef ekranlarla AYNI): `inScope(k, effectiveScope("mine", …), myEmail)` / `kapsamda(…)` — kimlik yoksa kayıt YOK + kimlik
 * istemi (Y113 arızası dahil); "Benim" = kendi + sahipsiz (Hastalar / Geçmiş / AI Geçmişi'nin varsayılanı). DOG-3: liste sayfalı istenir
 * (`?limit=` — tüm tablo deşifre edilmez). GEÇ GELEN VERİ (S-242.5): kimlik sonradan gelince / düşünce (kilit) kart AYNI çizimde değişir.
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
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: {
      gateway: "online", mqtt: "devre_disi", stm: "online", internet: "online", patient: null,
      activeTreatment: { isActive: false, mode: "", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
      coils: [], notifications: [], system: {},
    },
    wsConnected: true, eslesmemis: false, sonVeriZamani: null, telemetryStale: false,
    connectionQuality: "live", haveRealData: true, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
let mockMod = "veterinarian";
jest.mock("@/context/UserModeContext", () => ({
  useUserMode: () => ({
    userMode: mockMod, setUserMode: jest.fn(), isExpert: mockMod === "veterinarian", isResearcher: mockMod === "researcher",
  }),
}));
let mockOp: { operatorEmail: string; operators: { email: string }[]; kimlikDbOkunamiyor: boolean } | null;
jest.mock("@/context/OperatorContext", () => ({ useOperatorOptional: () => mockOp }));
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

const mockGet = apiGet as jest.Mock;
const BEN = "hekim.a@klinik.test";
const OTEKI = "hekim.b@klinik.test";
const HASTALAR = [
  { id: "p1", name: "Ötekinin Kedisi", species: "Kedi", breed: "Van", operator_email: OTEKI },
  { id: "p2", name: "Pamuk", species: "Kedi", breed: "Tekir", operator_email: BEN.toUpperCase() },
  { id: "p3", name: "Sahipsiz Eski", species: "Köpek", breed: "", operator_email: null },
  { id: "p4", name: "Ötekinin Köpeği", species: "Köpek", breed: "", operator_email: OTEKI },
  { id: "p5", name: "Boncuk", species: "Kedi", breed: "", operator_email: BEN },
  ...[4, 5, 6, 7].map((n) => ({ id: `b${n}`, name: `Benim ${n}`, species: "Kedi", breed: "", operator_email: BEN })),
];
const SEANSLAR = [
  { id: 9, patient_name: "Ötekinin Örneği", session_date: "2026-12-21", start_time: "23:19:00", treatment_mode: "Otomatik", duration_minutes: 20, operator_email: OTEKI },
  { id: 8, patient_name: "Petri 24-1", session_date: "2026-12-21", start_time: "22:00:00", treatment_mode: "Manuel", duration_minutes: 10, operator_email: BEN },
];
const ANALIZLER = [
  { id: 3, module_label: "Petri", patient_name: "Ötekinin Analizi", created_at: "2026-12-21T23:22:00", operator_email: OTEKI },
  { id: 2, module_label: "Fantom", patient_name: "Fantom B", created_at: "2026-12-21T21:00:00", operator_email: BEN },
];
let yanitlar: Record<string, unknown>;
pinDay(new Date(2026, 11, 28, 9));
const yolAnahtari = (p: string) => p.split("?")[0];

beforeEach(() => {
  mockMod = "veterinarian";
  mockOp = { operatorEmail: BEN, operators: [{ email: BEN }, { email: OTEKI }], kimlikDbOkunamiyor: false };
  mockNav = { navigateTo: jest.fn(), setSelectedPatient: jest.fn(), kontrolHafizasi: { current: {} } };
  yanitlar = { "/patients": { status: "success", data: HASTALAR }, "/history/": SEANSLAR, "/ai/log": { status: "success", data: ANALIZLER } };
  mockGet.mockReset();
  mockGet.mockImplementation((p: string) => Promise.resolve(yanitlar[yolAnahtari(p)] ?? null));
});

const ciz = async () => {
  const u = render(<DashboardScreen />);
  await act(async () => {});
  return u;
};
/** Satırın yazıları sırayla (ad · alt satır · tarih). */
const satir = (u: ReturnType<typeof render>, id: string) => within(u.getByTestId(id)).getAllByText(/./).map((x) => x.props.children as string);
const KIMLIK_ISTEMI = () => i18n.t("hasta.kimlik.istem", { kisi: "hekim" });
const BASKA_ADLAR = ["Ötekinin Kedisi", "Ötekinin Köpeği", "Ötekinin Örneği", "Ötekinin Analizi"];

describe("INC-A-38 — veteriner: Son hastalar kapsam + kimlik kapısı", () => {
  it("KRİTİK (Y103): kimlik YOKKEN hiçbir hasta adı / türü çizilmez, 'Seans' satırı YOK; kart kimlik istemini söyler", async () => {
    mockOp = { operatorEmail: "", operators: [{ email: BEN }, { email: OTEKI }], kimlikDbOkunamiyor: false };
    const u = await ciz();
    for (const h of HASTALAR) expect(u.queryByText(h.name)).toBeNull();
    expect(u.queryByText("Kedi · Tekir")).toBeNull();
    expect(u.queryByTestId("ana-son-hasta-0")).toBeNull();
    expect(u.getByTestId("ana-kimlik-istemi").props.children).toBe(KIMLIK_ISTEMI());
    // ilk kurulum DENMEZ (kayıt var, yalnız görünmüyor)
    expect(u.queryByTestId("ana-karsilama")).toBeNull();
    // [Yeni seans] KALIR: Kontrol'ü açar, hasta SEÇMEZ (seçim orada PatientGate'in kimlik kapısından)
    fireEvent.press(u.getByTestId("ana-yeni-seans"));
    expect(mockNav.setSelectedPatient).not.toHaveBeenCalled();
    expect(mockNav.navigateTo).toHaveBeenLastCalledWith("control");
  });

  it("KRİTİK: OperatorContext YOKSA da (sağlayıcı dışı çizim) kimliksiz sayılır — fail-closed", async () => {
    mockOp = null;
    const u = await ciz();
    for (const h of HASTALAR) expect(u.queryByText(h.name)).toBeNull();
    expect(u.queryByTestId("ana-kimlik-istemi")).not.toBeNull();
  });

  it("Y113: kimlik veritabanı okunamıyorsa istem arızayı söyler ('hekim seçin' DEMEZ)", async () => {
    mockOp = { operatorEmail: "", operators: [], kimlikDbOkunamiyor: true };
    const u = await ciz();
    expect(u.getByTestId("ana-kimlik-istemi").props.children).toBe(i18n.t("hasta.kimlik.dbOkunamiyor"));
  });

  it("kimlikli: 'Benim' = kendi + sahipsiz (büyük / küçük harf ayrımsız), BAŞKA hekimin hastası YOK; en çok 6", async () => {
    const u = await ciz();
    for (const ad of BASKA_ADLAR) expect(u.queryByText(ad)).toBeNull();
    expect(u.queryByText("Pamuk")).not.toBeNull();
    expect(u.queryByText("Sahipsiz Eski")).not.toBeNull();
    expect(u.queryByText("Boncuk")).not.toBeNull();
    expect(u.queryByText("Benim 6")).not.toBeNull();
    expect(u.queryByText("Benim 7")).toBeNull(); // süzgeçten SONRA ilk 6
    expect(u.queryByTestId("ana-kimlik-istemi")).toBeNull();
    fireEvent.press(u.getByTestId("ana-son-hasta-0"));
    expect(mockNav.setSelectedPatient).toHaveBeenCalledWith({ id: "p2", name: "Pamuk", species: "Kedi", breed: "Tekir" });
  });

  it("kapsamda kayıt yok (yalnız başkalarınınki) → dürüst ileti; karşılama ('ilk kurulum') DEĞİL", async () => {
    yanitlar["/patients"] = { status: "success", data: HASTALAR.filter((h) => h.operator_email === OTEKI) };
    const u = await ciz();
    expect(u.queryByText(i18n.t("ana.sonHastalar.kapsamdaYok"))).toBeNull(); // INC-A-56 (3) MET-4: yönlendirme gerçek sekmeyi söyler
    // INC-A-56 (3) (R4a16-MET-4): "Tümü" Hastalar'ı "Benim" kapsamıyla açar — ileti GERÇEK yolu (menü › klinik sekmesi) söyler; sekme adı
    // Hastalar ekranının KENDİ sözlüğünden (profilSozlugu klinik tumKapsam), menü adı kabuktan (bağlı — biri değişirse ileti de değişir).
    expect(u.queryByText("Son kayıtlarda size ait hasta yok — kliniğin tüm hastaları: Hastalar › Tüm Klinik")).not.toBeNull();
    expect(u.queryByTestId("ana-karsilama")).toBeNull();
    expect(u.queryByTestId("ana-son-hasta-0")).toBeNull();
  });

  it("DOG-3: hasta listesi SAYFALI istenir (limitsiz /patients tüm tabloyu deşifre eder)", async () => {
    await ciz();
    const yollar = mockGet.mock.calls.map((c) => c[0] as string);
    expect(yollar.filter((y) => y.startsWith("/patients"))).toEqual(expect.arrayContaining([expect.stringMatching(/^\/patients\?limit=\d+$/)]));
    expect(yollar).not.toContain("/patients");
  });

  it("GEÇ GELEN VERİ (S-242.5): kimlik sonradan gelince satırlar çizilir; kilit (kimlik düşer) AYNI anda gizler", async () => {
    mockOp = { operatorEmail: "", operators: [{ email: BEN }], kimlikDbOkunamiyor: false };
    const u = await ciz();
    expect(u.queryByText("Pamuk")).toBeNull();
    mockOp = { operatorEmail: BEN, operators: [{ email: BEN }], kimlikDbOkunamiyor: false };
    u.rerender(<DashboardScreen />);
    expect(u.queryByText("Pamuk")).not.toBeNull();
    mockOp = { operatorEmail: "", operators: [{ email: BEN }], kimlikDbOkunamiyor: false };
    u.rerender(<DashboardScreen />);
    expect(u.queryByText("Pamuk")).toBeNull();
    expect(u.queryByTestId("ana-son-hasta-0")).toBeNull();
    expect(u.queryByTestId("ana-kimlik-istemi")).not.toBeNull();
  });
});

describe("INC-A-38 — araştırma: Son deneyler / Son analizler kapsam + kimlik kapısı", () => {
  beforeEach(() => {
    mockMod = "researcher";
  });

  it("KRİTİK (Y103): kimlik YOKKEN örnek / hasta adı çizilmez; iki kart da kimlik istemi", async () => {
    mockOp = { operatorEmail: "", operators: [{ email: BEN }], kimlikDbOkunamiyor: false };
    const u = await ciz();
    for (const ad of [...BASKA_ADLAR, "Petri 24-1", "Fantom B"]) expect(u.queryByText(new RegExp(ad))).toBeNull();
    expect(u.queryByTestId("ana-son-deney-0")).toBeNull();
    expect(u.queryByTestId("ana-son-analiz-0")).toBeNull();
    expect(u.getAllByTestId("ana-kimlik-istemi")).toHaveLength(2);
    expect(u.queryByTestId("ana-karsilama")).toBeNull();
  });

  it("kimlikli: başka hekimin deneyi / analizi YOK, kendininki VAR; listeler sayfalı istenir", async () => {
    const u = await ciz();
    expect(satir(u, "ana-son-deney-0")).toEqual(["Petri 24-1", "Manuel · 10 dk", "21.12 · 22:00"]);
    expect(u.queryByTestId("ana-son-deney-1")).toBeNull();
    expect(satir(u, "ana-son-analiz-0")).toEqual(["Fantom", "Fantom B", "21.12 · 21:00"]);
    expect(u.queryByTestId("ana-son-analiz-1")).toBeNull();
    for (const ad of BASKA_ADLAR) expect(u.queryByText(new RegExp(ad))).toBeNull();
    const yollar = mockGet.mock.calls.map((c) => c[0] as string);
    expect(yollar).toEqual(expect.arrayContaining([expect.stringMatching(/^\/history\/\?limit=\d+$/), expect.stringMatching(/^\/ai\/log\?limit=\d+$/)]));
  });

  it("kapsamda deney / analiz yok → dürüst iletiler ('Henüz analiz yok' DENMEZ — analiz var, size ait değil)", async () => {
    yanitlar["/history/"] = SEANSLAR.filter((s) => s.operator_email === OTEKI);
    yanitlar["/ai/log"] = { status: "success", data: ANALIZLER.filter((a) => a.operator_email === OTEKI) };
    const u = await ciz();
    expect(u.queryByText(i18n.t("ana.sonDeneyler.kapsamdaYok"))).not.toBeNull();
    expect(u.queryByText(i18n.t("ana.sonAnalizler.kapsamdaYok"))).not.toBeNull();
    expect(u.queryByText(i18n.t("ana.sonAnalizler.bos"))).toBeNull();
    expect(u.queryByTestId("ana-karsilama")).toBeNull();
  });
});
