// Author: mertaygn, cglrgrkn
/**
 * INC-A-34 (Y644 · R4 ARTIMLI R4a-5 R4a5-VG-1 / VG-2 — Kontrol kolu, ORTA) — INC-A-31'in (Ana Ekran) Kontrol eşi. Kontrol'ün seans kartı:
 *  - VG-1: eşleşme düşünce / soket kopunca SHP-6 canlı durumu boşaltır ve `telemetryStale`'i de false yapar → kart `stale={isActive && telemetryStale}`
 *    ile nabız atan "AKTİF SEANS" olarak kalıyordu (süresiz seansta süresiz). Bağlantı yokken kart BAYAT ("VERİ DOĞRULANMADI", nabız yok — UX-101);
 *    kart ve ACİL DURDUR'u yerinde KALIR (Ana Ekran kartı gizler; Kontrol'de durdurma erişimi azaltılmaz).
 *  - VG-2 (GEÇ GELEN VERİ, Y212 benimseme, D1.70 / D1.89): ölçülen / tepe mT önce kancanın benimseme KOPYASINDAN okunuyordu (seans boyunca donar,
 *    ölçüm düşünce eski sayı kalır); toplam süre eski toplamdan (uzatmada çubuk yanlış). Canlı durum önce; toplam = mutabakatın geçen + kalanı.
 * Gerçek: ControlScreen + useSessionControl (fetch sahte). Sahte: canlı durum (bağlantı / eşleşme değişkenli).
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:65530/api", bridgeBaseUrl: "http://127.0.0.1:65530/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
let mockSnap: any;
let mockWs = true;
let mockEslesmemis = false;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: mockWs, eslesmemis: mockEslesmemis, connectionQuality: mockWs ? "live" : "offline", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X" }) }));
jest.mock("@/context/AppNavContext", () => ({ useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn() }) }));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/CoilParameterPanel", () => ({ CoilParameterPanel: () => null, CoilColumnsHeader: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, render, within } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { Alert } from "react-native";
import { ControlScreen } from "@/screens/ControlScreen";

const F: any = require("./__fixtures__/recordView.D189.json");
const yanit = (o: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
let oturum: Record<string, unknown>;

beforeEach(() => {
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  mockWs = true;
  mockEslesmemis = false;
  oturum = { is_active: false };
  (global as any).fetch = jest.fn((url: string) => {
    const u = String(url);
    if (u.endsWith("/session/active")) return yanit(oturum);
    return yanit({ status: "success" });
  });
});

const snap = (ws: Record<string, unknown> | null) => ({
  gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
  patient: { name: "Pamuk", species: "Kedi", breed: "", owner: "" },
  activeTreatment: ws ? { ...F.canliElle, ...ws } : { ...F.canliElle, isActive: false },
  notifications: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: ws !== null && id <= 2 })),
});
/** Açılışta seans yok; sonra başka istemcide başlar (WS YOK → VAR) → Kontrol benimser (kopya: ölçülen 0,80 mT, toplam 300 sn). */
async function benimsenmis() {
  mockSnap = snap(null);
  const u = render(<ControlScreen />);
  await act(async () => {});
  await act(async () => {});
  oturum = { is_active: true, db_session_id: 77, elapsed_sec: 0 };
  mockSnap = snap({});
  u.rerender(<ControlScreen />);
  await act(async () => {});
  expect(u.queryByText(i18n.t("seans.kart.aktifSeans"))).not.toBeNull(); // aparat: benimsendi
  return u;
}
const mutabakat = () => act(async () => { await new Promise((r) => setTimeout(r, 2300)); });

describe("INC-A-34 (VG-1) — bağlantı / eşleşme düşünce Kontrol kartı canlı GİBİ kalmaz", () => {
  it("KRİTİK SIRA: eşleşme kaldırılır (soket kapanır, canlı durum boşalır) → kart BAYAT ('VERİ DOĞRULANMADI'); ACİL DURDUR yerinde; dönünce canlı", async () => {
    const u = await benimsenmis();
    mockWs = false;
    mockEslesmemis = true;
    mockSnap = snap(null); // SHP-6: canlı durum boşaltıldı (telemetryStale de false)
    u.rerender(<ControlScreen />);
    expect(u.queryByText(i18n.t("seans.kart.veriDogrulanmadi"))).not.toBeNull();
    expect(u.queryByText(i18n.t("seans.kart.aktifSeans"))).toBeNull();
    expect(u.getByLabelText("Tüm bobinleri acil durdur")).toBeTruthy();
    mockWs = true;
    mockEslesmemis = false;
    mockSnap = snap({});
    u.rerender(<ControlScreen />);
    expect(u.queryByText(i18n.t("seans.kart.aktifSeans"))).not.toBeNull();
  }, 15000);
});

describe("INC-A-34 (VG-2) — GEÇ GELEN VERİ: Kontrol kartı canlı ölçümle ve güncel toplamla", () => {
  it("KRİTİK SIRA: benimsendikten SONRA ölçüm değişir / DÜŞER → kart canlı değeri gösterir, kopyayı (0,80 mT) DEĞİL", async () => {
    const u = await benimsenmis();
    mockSnap = snap({ measuredIntensityMt: 0.4, measuredPeakMt: 0.9 });
    u.rerender(<ControlScreen />);
    expect(u.queryByText("0,40 mT")).not.toBeNull();
    expect(u.queryByText("0,80 mT")).toBeNull();
    mockSnap = snap({ measuredIntensityMt: null, measuredPeakMt: null }); // sensör sustu (D1.76)
    u.rerender(<ControlScreen />);
    expect(u.queryByText("0,80 mT")).toBeNull();
    expect(u.queryByText("0,40 mT")).toBeNull();
  }, 15000);

  it("KRİTİK SIRA (D1.70): seans ortasında süre uzatılır → çubuk YENİ toplamdan (geçen 60 sn / 600 sn = %10, eski 300 sn ile %20 DEĞİL)", async () => {
    const u = await benimsenmis();
    oturum = { is_active: true, db_session_id: 77, elapsed_sec: 60, remaining_sec: 540 };
    await mutabakat();
    expect(u.queryByText(i18n.t("ai.ortak.yuzde", { deger: 10 }))).not.toBeNull();
    expect(u.queryByText(i18n.t("ai.ortak.yuzde", { deger: 20 }))).toBeNull();
  }, 15000);

  it("KRİTİK SIRA (BG20): hazır ayar seansının hedefi benimsemeden SONRA gelir → kartta yazar", async () => {
    const u = await benimsenmis();
    expect(u.queryByTestId("seans-hedef")).toBeNull();
    oturum = { is_active: true, db_session_id: 77, elapsed_sec: 2, remaining_sec: 298, target_condition: "Eklem Ağrısı" };
    await mutabakat();
    expect(u.getByTestId("seans-hedef").props.children).toBe(i18n.t("seans.kart.hedef", { hedef: i18n.t("kontrol.hedef.eklemAgrisi") }));
  }, 15000);
});

it("KRİTİK SIRA (2.4.5 #16): benimsenen seansın hastası, hedefi ve frekansı canlı durumla gelince kartta yazar; bilinmiyorken satır yok", async () => {
  mockSnap = { ...snap(null), patient: null };
  const u = render(<ControlScreen />);
  await act(async () => {});
  oturum = { is_active: true, db_session_id: 77, elapsed_sec: 0 };
  const ws = { frequencyHz: 0, hastaAdi: null, hedef: null };
  const ekran = (over: Record<string, unknown>) => ({ ...snap({ ...ws, ...over }), patient: null, coils: [] });
  mockSnap = ekran({});
  u.rerender(<ControlScreen />);
  await act(async () => {});
  const hz = () => within(u.getByTestId("kontrol-seans-karti")).queryAllByText(/ Hz$/).map((n) => n.props.children);
  expect([u.queryByTestId("kontrol-seans-hasta"), u.queryByTestId("seans-hedef"), hz()]).toEqual([null, null, []]);
  mockSnap = ekran({ frequencyHz: 10, hastaAdi: "Zeytin", hedef: "Kas Spazmı", baslatmaTuru: "toplu" });
  u.rerender(<ControlScreen />);
  await act(async () => {});
  expect(within(u.getByTestId("kontrol-seans-hasta")).getByText("Zeytin")).toBeTruthy();
  expect(u.getByTestId("seans-hedef").props.children).toBe(i18n.t("seans.kart.hedef", { hedef: i18n.t("kontrol.hedef.kasSpazmi") }));
  expect(u.getByTestId("seans-baslatma-turu").props.children).toBe(i18n.t("seans.kart.baslatmaToplu"));
  expect(hz()).toEqual(["10 Hz"]);
  // Aynı seansta değer sonradan değişir (ad aynı → kopya yenilenmez): kart canlı olanı yazar.
  mockSnap = ekran({ frequencyHz: 12, hastaAdi: "Zeytin", hedef: "Eklem Ağrısı", baslatmaTuru: "toplu" });
  u.rerender(<ControlScreen />);
  await act(async () => {});
  expect([u.getByTestId("seans-hedef").props.children, hz()]).toEqual([i18n.t("seans.kart.hedef", { hedef: i18n.t("kontrol.hedef.eklemAgrisi") }), ["12 Hz"]]);
}, 15000);
