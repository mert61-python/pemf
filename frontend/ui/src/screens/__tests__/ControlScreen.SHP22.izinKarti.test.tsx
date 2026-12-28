// Author: mertaygn, cglrgrkn
/**
 * SHP-22 (Y554) · INC-D-81 (1) (Y731 · Y221, D:G6c) — bildirim izin kartının Seans ekranındaki YERİ ve ZAMANI: izin nedeni söylenerek,
 * ilk seanstan ÖNCE ya da seans BİTİNCE istenir; bobinler sürülürken HİÇ (telefonun izin penceresi / ayarları ACİL DURDUR'u örter).
 *  - ACİL DURDUR'un ALTINDA durur (durdurma düğmesi aşağı itilmez); sistem penceresi yalnız "İzin ver"e basınca açılır;
 *  - seans başlayınca (geç gelen veri: canlı durum sonradan "çalışıyor" der) kart kalkar, seans bitince geri gelir; izin verilince kalkar;
 *  - ekranın kendi başlatma / durdurma isteği uçuştayken de yoktur (canlı durum henüz "çalışıyor" demez).
 * Gerçek: ControlScreen + useSessionControl + BildirimIzinKarti (fetch ve telefonun bildirim modülü sahte).
 */
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:65530/api", bridgeBaseUrl: "http://127.0.0.1:65530/api", apiToken: "" },
}));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn(() => true) }));
let mockSnap: any;
const mockMod = { getPermissionsAsync: jest.fn(), requestPermissionsAsync: jest.fn() };
jest.mock("@/services/bildirimKoprusu", () => ({
  ...jest.requireActual("@/services/bildirimKoprusu"),
  expoBildirimModulu: () => mockMod,
}));
let mockTanitim = false;
const mockOturum: Record<string, unknown> = {};
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({ ...jest.requireActual("@/hooks/useSessionControl").useSessionControl(), ...mockOturum }),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    tanitimAcik: mockTanitim,
    snapshot: mockSnap, wsConnected: true, eslesmemis: false, connectionQuality: "live", haveRealData: true,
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
const mockPanel: Record<number, { onBaslatmaUcusta?: (id: number, ucusta: boolean) => void }> = {};
jest.mock("@/components/domain/CoilParameterPanel", () => ({
  CoilParameterPanel: (p: { coilId: number; onBaslatmaUcusta?: (id: number, ucusta: boolean) => void }) => { mockPanel[p.coilId] = p; return null; },
}));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import i18n from "i18next";
import React from "react";
import { Alert } from "react-native";
import { ControlScreen } from "@/screens/ControlScreen";

const F: any = require("./__fixtures__/kayitGorunumu.D189.json");
const yanit = (o: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
let oturum: Record<string, unknown>;
const snap = (suruyor: boolean) => ({
  gateway: "devre_disi", mqtt: "devre_disi", stm: "online",
  patient: { name: "Pamuk", species: "Kedi", breed: "", owner: "" },
  activeTreatment: { ...F.canliElle, isActive: suruyor },
  notifications: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, connected: true, running: suruyor && id <= 2 })),
});

beforeEach(() => {
  mockTanitim = false;
  for (const k of Object.keys(mockOturum)) delete mockOturum[k];
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  mockMod.getPermissionsAsync.mockReset().mockResolvedValue({ granted: false, status: "undetermined", canAskAgain: true });
  mockMod.requestPermissionsAsync.mockReset().mockResolvedValue({ granted: true, status: "granted" });
  oturum = { is_active: false };
  (global as any).fetch = jest.fn((url: string) => yanit(String(url).endsWith("/session/active") ? oturum : { status: "success" }));
});

afterEach(() => { jest.useRealTimers(); });

const neden = () => i18n.t("bildirim.izin.neden");
const bekle = async () => {
  await act(async () => undefined);
  await act(async () => undefined);
};
async function bosta() {
  mockSnap = snap(false);
  const u = render(<ControlScreen />);
  await bekle();
  return u;
}
/** Canlı durum + `/session/active` yanıtı birlikte değişir (seans başka yerde başladı / bitti). */
async function seans(u: ReturnType<typeof render>, suruyor: boolean) {
  oturum = suruyor ? { is_active: true, db_session_id: 77, elapsed_sec: 0 } : { is_active: false };
  mockSnap = snap(suruyor);
  u.rerender(<ControlScreen />);
  await bekle();
}

it("KRİTİK: seans YOKKEN kart nedeniyle, ACİL DURDUR'un ALTINDA; pencere yalnız düğmeyle; izin verilince kart kalkar", async () => {
  const u = await bosta();
  expect(u.getByText(neden())).toBeTruthy();
  const agac = JSON.stringify(u.toJSON());
  expect(agac.indexOf("kontrol-acil-durdur-tum")).toBeGreaterThan(-1);
  expect(agac.indexOf("kontrol-acil-durdur-tum")).toBeLessThan(agac.indexOf(neden()));
  expect(mockMod.requestPermissionsAsync).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.press(u.getByText(i18n.t("bildirim.izin.dugme")));
  });
  expect(mockMod.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(u.queryByText(neden())).toBeNull(); // verildi → kalktı
});

it("DA-24 (PUI-1): kart sayfanın SONUNDA — gelip gidince sekmeler ve Başlat / Durdur düğmeleri kaymaz", async () => {
  const u = await bosta();
  const agac = JSON.stringify(u.toJSON());
  const kart = agac.indexOf(neden());
  for (const once of [i18n.t("kontrol.sekme.manuel"), i18n.t("kontrol.sekme.hazirAyar")]) {
    expect(agac.lastIndexOf(once)).toBeGreaterThan(-1);
    expect(agac.lastIndexOf(once)).toBeLessThan(kart);
  }
});

it("DA-26 (K-d74): izin KALICI reddedildiyse Seans ekranında kart durmaz", async () => {
  mockMod.getPermissionsAsync.mockResolvedValue({ status: "denied", canAskAgain: false });
  const u = await bosta();
  expect(mockMod.getPermissionsAsync).toHaveBeenCalled();
  expect(u.queryByText(i18n.t("bildirim.izin.baslik"))).toBeNull();
});

it("KRİTİK (DA-25, GUV-3): tek bobinin Başlat'ı uçuştayken kart YOK; iki istekten biri dönse de öteki sürerken geri gelmez", async () => {
  const u = await bosta();
  fireEvent.press(u.getByText(i18n.t("kontrol.sekme.manuel")));
  expect(u.getByText(neden())).toBeTruthy();
  const bildir = (id: number, ucusta: boolean) => act(() => mockPanel[id].onBaslatmaUcusta!(id, ucusta));
  bildir(2, true);
  expect(u.queryByText(neden())).toBeNull();
  bildir(3, true);
  bildir(2, false);
  await bekle(); // kart geri gelseydi izni eşzamansız okuyup ANCAK şimdi çizerdi
  expect(u.queryByText(neden())).toBeNull();
  bildir(3, false);
  await bekle(); // kart yeniden kurulur: telefonun izin durumu baştan okunur
  expect(u.getByText(neden())).toBeTruthy();
});

it.each([
  ["sorulmadı", { granted: false, status: "undetermined", canAskAgain: true }, "bildirim.izin.dugme"],
  ["ilk retten sonra yeniden sorulabilir", { status: "denied", canAskAgain: true }, "bildirim.izin.dugme"],
] as const)("KRİTİK SIRA (izin %s): seans sonradan başlayınca kart ve düğmesi KALKAR; seans bitince geri gelir", async (_ad, izin, dugme) => {
  jest.useFakeTimers(); // seansın bittiğini ekran 2 sn'lik mutabakatla öğrenir
  mockMod.getPermissionsAsync.mockResolvedValue(izin);
  const u = await bosta();
  expect(u.getByText(i18n.t(dugme))).toBeTruthy();
  await seans(u, true);
  expect(u.getByTestId("kontrol-acil-durdur-tum")).toBeTruthy();
  expect(u.queryByText(i18n.t(dugme))).toBeNull();
  expect(u.queryByText(neden())).toBeNull();
  await seans(u, false);
  await act(async () => { await jest.advanceTimersByTimeAsync(2100); });
  expect(u.getByText(i18n.t(dugme))).toBeTruthy();
  u.unmount();
});

it.each([["başlatma", { starting: true, loading: true }], ["durdurma", { sessionStopping: true, loading: true }], ["ACİL DURDUR", { stopping: true }],
  ["ekranın kendi seansı (canlı durum geride)", { isActive: true }]])(
  "KRİTİK (sıra): %s isteği uçuştayken — canlı durum henüz 'çalışıyor' demese de — kart YOK", async (_ad, d) => {
    const u = await bosta();
    expect(u.getByText(neden())).toBeTruthy();
    Object.assign(mockOturum, d);
    u.rerender(<ControlScreen />);
    expect(u.queryByText(neden())).toBeNull();
  });

it("KRİTİK (XS-2): seans yokken de tanıtım açıksa kart YOK; tanıtım kapanınca GELİR (kartı gizleyen tek neden tanıtım)", async () => {
  mockTanitim = true;
  const u = await bosta();
  expect(u.queryByText(neden())).toBeNull();
  mockTanitim = false;
  u.rerender(<ControlScreen />);
  await bekle();
  expect(u.getByText(neden())).toBeTruthy();
});

it("KRİTİK: seans kaydı olmadan bobin çalışıyorsa Seans ekranında kart HİÇ çizilmez (Ayarlar'daki düğmesiz hâli de değil)", async () => {
  const u = await bosta();
  mockSnap = { ...snap(false), coils: [{ id: 4, connected: true, running: true }] };
  u.rerender(<ControlScreen />);
  expect(u.queryByText(i18n.t("bildirim.izin.baslik"))).toBeNull();
  expect(u.queryByTestId("bildirim-izin-suruste")).toBeNull();
});

it("izin verilmişse kart çizilmez", async () => {
  mockMod.getPermissionsAsync.mockResolvedValue({ granted: true });
  const u = await bosta();
  expect(mockMod.getPermissionsAsync).toHaveBeenCalled();
  expect(u.queryByText(neden())).toBeNull();
});
