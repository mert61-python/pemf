/**
 * KT1 (istem 89 · Y395) — Kontrol "Başlat" HER BOBİNİ KENDİ panelindeki frekans / duty / fazla başlatır (tek istek, tek seans).
 *
 * SAHİP (04-12): "kontrol tabına her bir bobine ayrı faz ve duty ayarlasam bile 0 faz ve 50 duty ile çalışıyor, UI da öyle
 * göründü" · "her bir bobine farklı frekans farklı duty farklı faz ayarlayıp aynı anda başlatılmalıyım".
 * KÖK NEDEN (arayüz katmanı): `handleStartManual` bobin panellerini HİÇ okumuyordu — `/session/start`'a yalnız "Toplu Uygulama"
 * satırının TEK değerini gönderiyordu (sahip toplu duty'yi 50, fazı 0 bırakmıştı → bütün bobinler 0° / %50).
 * GERÇEK: ControlScreen + CoilParameterPanel (bobin girişleri). SAHTE: apiClient (ağ sınırı) · useSessionControl (seans servisi;
 * gövde sözleşmesi ayrı dosyada) · canlı veri anlık görüntüsü; ağır alt paneller çizilmez.
 */
const mockApiPost = jest.fn();
const mockAlert = jest.fn();
const mockConfirm = jest.fn(async (..._a: unknown[]) => true);
const mockStart = jest.fn(async (..._a: unknown[]) => true);
let mockAktif = false;
let mockNumara: number | null = null;
let mockKart: Record<string, unknown> = {};
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: (...a: unknown[]) => mockAlert(...a),
  platformConfirm: (...a: unknown[]) => mockConfirm(...a),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockAktif, dbSessionId: mockNumara, treatment: null, elapsedSec: 0, remainingSec: 0,
    loading: false, stopping: false, error: null, lastError: () => null,
    startSession: (...a: unknown[]) => mockStart(...a), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(),
    benimse: jest.fn(),
  }),
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://x/api" } }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
let mockSnap: any;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({
    snapshot: mockSnap, wsConnected: true, connectionQuality: "live", haveRealData: true,
    telemetryStale: false, sensorHistory: {}, unreadCount: 0, markAllRead: jest.fn(),
    clearNotifications: jest.fn(), refresh: jest.fn(), reconnect: jest.fn(), aiVisionFresh: false,
  }),
}));
jest.mock("@/context/UserModeContext", () => ({ useUserMode: () => ({ userMode: "veterinarian" }) }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "v@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operator: "Dr. X", operatorEmail: "v@x.com" }) }));
jest.mock("@/context/AppNavContext", () => ({
  useAppNav: () => ({ navigate: jest.fn(), goTo: jest.fn(), selectedPatient: { id: "p-9", name: "Fındık" } }),
}));
jest.mock("@/components/domain/SessionProgressCard", () => ({
  SessionProgressCard: (p: Record<string, unknown>) => { mockKart = p; return null; },
}));
jest.mock("@/components/domain/AiProPanel", () => ({ AiProPanel: () => null }));
jest.mock("@/components/domain/EFieldBar", () => ({ EFieldBar: () => null }));
jest.mock("@/components/domain/ObservationNotesModal", () => ({ ObservationNotesModal: () => null }));
jest.mock("@/components/domain/PatientGate", () => ({
  PatientGate: ({ children }: { children: React.ReactNode }) => children,
}));

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import i18n from "i18next";
import { ControlScreen } from "@/screens/ControlScreen";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { openCoilRows } from "./controlScreenKit";
import { anyCoil } from "@/components/domain/__tests__/coilLabel";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

const bobin = (id: number) => ({
  id, running: false, connected: true, stm32Driven: id <= 7, frequencyHz: 0, dutyCycle: 0,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
});
const SNAP = {
  gateway: "online", mqtt: "online", stm: "online", espEtkin: false,
  patient: { name: "Fındık", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: false, mode: "Sistem Hazır", frequencyHz: 0, intensityMt: 0, remainingMin: 0, elapsedSec: 0, durationSec: 0 },
  notifications: [],
  coils: [1, 2, 3, 4, 5, 6, 7].map(bobin),
  system: {}, sessions: [],
};
const FREKANS = [76, 100, 107, 147, 63, 88, 121];
const DUTY = [20, 25, 30, 35, 40, 45, 50];
const FAZ = [0, 45, 90, 135, 180, 225, 300];

async function manuelEkran() {
  const u = render(<ControlScreen />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.sekme.manuel"))); });
  // UX-006 (Y684): duty / faz "Gelişmiş ▸" katında — toplu satırın alanlarına basmadan önce kat açılır (iddialar AYNEN)
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-gelismis")); });
  openCoilRows(u); // telefonda bobin satırı kapalı gelir
  return u;
}
/** Etiketteki girişler: [0] = Toplu Uygulama, [1..7] = bobin 1..7 panelleri. */
const girisler = (u: ReturnType<typeof render>, anahtar: string) => u.getAllByLabelText(anyCoil(T(anahtar)));
async function yaz(u: ReturnType<typeof render>, anahtar: string, sira: number, deger: string) {
  await act(async () => { fireEvent.changeText(girisler(u, anahtar)[sira], deger); });
}
async function baslat(u: ReturnType<typeof render>) {
  laterPress(); // her basış ayrı ve bilinçli: aynı düğmeye çift dokunuş koruması devreye girmesin
  // KT1b (Y402): her bobini KENDİ kartıyla başlatan düğme "Bobin Ayarlarıyla Başlat" (üst satırla başlatan: "Toplu Başlat").
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.ekran.bobinAyarlariylaBaslat"))); });
}
const sonBaslatma = () => mockStart.mock.calls[mockStart.mock.calls.length - 1]?.[0] as Record<string, any>;

beforeEach(() => {
  mockAktif = false;
  mockNumara = null;
  mockKart = {};
  mockSnap = SNAP;
  mockApiPost.mockReset();
  mockAlert.mockReset();
  mockStart.mockClear();
});

it("KRİTİK (göz T3-1): başka yerden başlayan seansta «Parametreleri Uygula» ve satırın «Uygula»sı yazılmayan frekansı sormadan değiştirmez", async () => {
  mockAktif = true;
  mockSnap = { ...SNAP, coils: SNAP.coils.map((c) => ({ ...c, running: c.id === 1, frequencyHz: c.id === 1 ? 50 : 0, dutyCycle: c.id === 1 ? 25 : 0 })) };
  const u = await manuelEkran();
  mockConfirm.mockClear().mockResolvedValue(false);
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.ekran.parametreleriUygula"))); });
  expect(String(mockConfirm.mock.calls[0][1])).toContain("Bobin 1: 50 Hz → 100 Hz");
  mockAktif = false;
  u.rerender(<ControlScreen />);
  await act(async () => { fireEvent.press(u.getAllByLabelText(anyCoil(T("kontrol.panel.guncelleEtiketi")))[0]); });
  expect(mockConfirm).toHaveBeenCalledTimes(2);
  expect(mockApiPost.mock.calls.filter(([path]) => String(path).startsWith("/coil/"))).toEqual([]);
  mockConfirm.mockResolvedValue(true);
});

it("KRİTİK (GB-8): başka yerden başlayan seansta bir bobine 0 Hz yazılırsa durdurma soruyu BEKLEMEZ; vazgeçilse de gitmiştir", async () => {
  mockAktif = true;
  mockSnap = { ...SNAP, coils: SNAP.coils.map((c) => ({ ...c, running: c.id <= 2, frequencyHz: c.id <= 2 ? 50 : 0, dutyCycle: c.id <= 2 ? 25 : 0 })) };
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 1, "0");
  const sent = () => mockApiPost.mock.calls.filter(([path]) => String(path) === "/coil/batch").map(([, b]) => [b.coil_ids, b.start]);
  let before: unknown;
  mockConfirm.mockReset().mockImplementation(async () => { before = sent(); return false; });
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.ekran.parametreleriUygula"))); });
  expect(before).toEqual([[[1], false]]);
  expect(String(mockConfirm.mock.calls[0][1])).toMatch(/^Bobin 2: 50 Hz → 100 Hz/);
  expect(sent()).toEqual([[[1], false]]);
  mockConfirm.mockReset().mockResolvedValue(true);
});

it.each([
  ["yanıt yok", null, "kontrol.ekran.durdurmaOnaylanamadi"],
  ["bobin satırı ulaşmadı", { status: "success", results: [{ coilId: 1, status: "invalid" }] }, "kontrol.ekran.durdurmaOnaylanamadi"],
  ["kartla bağlantı yok", { status: "mqtt_unavailable" }, "kontrol.ekran.durdurmaOnaylanamadi"],
  ["durdu", { status: "success", results: [{ coilId: 1, status: "stopped" }] }, "kontrol.ekran.bobinlerDurduruldu"],
])("KRİTİK (GB-11): sorudan önce giden durdurma (%s) → soruda vazgeçilse de sonucu söylenir", async (_name, reply, title) => {
  mockAktif = true;
  mockSnap = { ...SNAP, coils: SNAP.coils.map((c) => ({ ...c, running: c.id <= 2, frequencyHz: c.id <= 2 ? 50 : 0, dutyCycle: c.id <= 2 ? 25 : 0 })) };
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 1, "0");
  mockApiPost.mockResolvedValue(reply);
  mockConfirm.mockReset().mockResolvedValue(false);
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.ekran.parametreleriUygula"))); });
  expect(mockAlert.mock.calls.map(([x]) => x)).toEqual([T(title)]);
  mockConfirm.mockReset().mockResolvedValue(true);
});

it("GB-12: aynı ekranda başlatılan ikinci kendi seansında «Uygula» kalan süreyi sormaz", async () => {
  mockNumara = 5; // biten seansın numarası ekranda kalır
  const u = await manuelEkran();
  await baslat(u);
  mockNumara = 6;
  u.rerender(<ControlScreen />);
  await act(async () => {});
  mockAktif = true;
  mockSnap = { ...SNAP, coils: SNAP.coils.map((c) => ({ ...c, running: true, frequencyHz: 100, dutyCycle: 25 })) };
  u.rerender(<ControlScreen />);
  await act(async () => {});
  mockConfirm.mockClear();
  laterPress();
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.ekran.parametreleriUygula"))); });
  expect(mockConfirm).not.toHaveBeenCalled();
  expect(mockApiPost.mock.calls.filter(([path]) => String(path) === "/coil/batch").length).toBe(1);
});

it("KRITIK: 7 bobine 7 FARKLI frekans / duty / faz → TEK başlatma, her bobin KENDİ değeriyle", async () => {
  const u = await manuelEkran();
  expect(girisler(u, "kontrol.panel.fazDerece")).toHaveLength(8); // düzenek: toplu + 7 panel
  // sahip senaryosu: toplu satır %50 / 0° kalır, bobin panellerine ayrı değerler girilir
  await yaz(u, "kontrol.panel.dutyYuzde", 0, "50");
  for (let i = 0; i < 7; i++) {
    await yaz(u, "kontrol.panel.frekansHz", i + 1, String(FREKANS[i]));
    await yaz(u, "kontrol.panel.dutyYuzde", i + 1, String(DUTY[i]));
    await yaz(u, "kontrol.panel.fazDerece", i + 1, String(FAZ[i]));
  }
  await baslat(u);
  expect(mockStart).toHaveBeenCalledTimes(1); // "aynı anda": tek seans isteği (bobin bobin ayrı istek YOK)
  const p = sonBaslatma();
  expect(p.coilIds).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(p.bobinParametreleri).toEqual(
    [1, 2, 3, 4, 5, 6, 7].map((id, i) => ({ coilId: id, frequency: FREKANS[i], duty: DUTY[i], phase: FAZ[i], durationMinutes: 20 })),
  );
  expect(mockApiPost).not.toHaveBeenCalledWith(expect.stringMatching(/^\/coil\//), expect.anything(), expect.anything());
  expect(mockAlert).not.toHaveBeenCalled();
});

it("KARŞIT: bobine özel değer girilmediyse panel toplu değeri izler → her bobin toplu değeri alır", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 0, "76");
  await yaz(u, "kontrol.panel.dutyYuzde", 0, "50");
  await yaz(u, "kontrol.panel.fazDerece", 0, "180");
  await baslat(u);
  const p = sonBaslatma();
  expect(p).toMatchObject({ frequency: 76, duty: 50, phase: 180 });
  expect(p.bobinParametreleri).toEqual(
    [1, 2, 3, 4, 5, 6, 7].map((id) => ({ coilId: id, frequency: 76, duty: 50, phase: 180, durationMinutes: 20 })),
  );
});

it("boş bobin alanı toplu değere düşer; geçersiz metin uyarır ve başlatmaz", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.fazDerece", 3, "");
  await yaz(u, "kontrol.panel.fazDerece", 0, "90"); // toplu değişince panel 3 de 90'a döner (senkron) → yeniden boşalt
  await yaz(u, "kontrol.panel.fazDerece", 3, "");
  await baslat(u);
  expect(sonBaslatma().bobinParametreleri[2]).toEqual({ coilId: 3, frequency: 100, duty: 25, phase: 90, durationMinutes: 20 });
  mockStart.mockClear();
  await yaz(u, "kontrol.panel.dutyYuzde", 5, "abc");
  await baslat(u);
  expect(mockAlert.mock.calls.map((c) => String(c[0]))).toEqual([T("kontrol.ekran.gecersizDeger")]);
  expect(mockStart).not.toHaveBeenCalled();
});

it("faz aralık dışıysa (400°) TEK uyarıyla 360'a çekilir ve o bobin 360 ile başlar", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.fazDerece", 2, "400");
  await yaz(u, "kontrol.panel.fazDerece", 4, "-5");
  await baslat(u);
  expect(mockAlert.mock.calls.map((c) => String(c[0]))).toEqual([T("kontrol.ekran.parametreGuvenligi")]);
  const bp = sonBaslatma().bobinParametreleri;
  expect(bp[1].phase).toBe(360);
  expect(bp[3].phase).toBe(0);
  expect(bp[0].phase).toBe(0);
});

// ── "Parametreleri Uygula" (çalışırken): "tüm bobinlere uygula" yolu bobin panellerini EZMEZ ────────────────────────────

const calisanSnap = (espCalisiyor = false) => ({
  ...SNAP,
  espEtkin: espCalisiyor,
  coils: [
    ...[1, 2, 3, 4, 5, 6, 7].map((id) => ({ ...bobin(id), running: true, frequencyHz: FREKANS[id - 1] })),
    ...(espCalisiyor ? [{ ...bobin(8), stm32Driven: false, running: true, frequencyHz: 40 }] : []),
  ],
});
async function uygula(u: ReturnType<typeof render>) {
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.ekran.parametreleriUygula"))); });
}
const cagrilar = (yol: string) => mockApiPost.mock.calls.filter((c) => c[0] === yol).map((c) => c[1] as Record<string, any>);

it("KRITIK: Parametreleri Uygula her çalışan bobine KENDİ panel değerini gönderir (toplu değer ezmez)", async () => {
  mockSnap = calisanSnap(true);
  mockApiPost.mockImplementation(async (yol: string) =>
    yol === "/coil/batch" ? { status: "success", results: [1, 2, 3, 4, 5, 6, 7].map(() => ({ status: "success" })) } : { status: "success" });
  const u = await manuelEkran();
  for (let i = 0; i < 7; i++) {
    await yaz(u, "kontrol.panel.dutyYuzde", i + 1, String(DUTY[i]));
    await yaz(u, "kontrol.panel.fazDerece", i + 1, String(FAZ[i]));
  }
  await yaz(u, "kontrol.panel.fazDerece", 8, "210"); // ESP slotu (görünür: çalışıyor)
  await uygula(u);
  const [batch] = cagrilar("/coil/batch");
  expect(batch.coil_ids).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(batch.bobin_parametreleri).toEqual(
    [1, 2, 3, 4, 5, 6, 7].map((id, i) => ({ coil_id: id, frequency: 100, duty: DUTY[i], phase: FAZ[i], duration_minutes: 20 })),
  );
  expect(cagrilar("/coil/8/control")[0]).toMatchObject({ freq: 100, duty: 25, phase: 210, start: true });
  // doz kaydı: farklı değerler AYRI değişiklik satırı (bobin grubu ile)
  const kayitlar = cagrilar("/session/parametre_guncelle");
  expect(kayitlar).toHaveLength(8);
  expect(kayitlar[0]).toMatchObject({ frequency: 100, duty: 20, phase: 0, coil_ids: [1] });
  expect(mockAlert).toHaveBeenLastCalledWith(
    T("kontrol.ekran.uygulandi"), T("kontrol.ekran.uygulandiGovdeBobinBasina", { count: 8, duration: 20 }),
  );
});

it("KARŞIT: bütün paneller aynıysa TEK kayıt satırı ve eski 'N bobin güncellendi: f Hz …' metni", async () => {
  mockSnap = calisanSnap();
  mockApiPost.mockImplementation(async (yol: string) =>
    yol === "/coil/batch" ? { status: "success", results: [] } : { status: "success" });
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 0, "76");
  await uygula(u);
  expect(cagrilar("/session/parametre_guncelle")).toEqual([
    { frequency: 76, duty: 25, phase: 0, duration_minutes: 20, seans_kalan_dk: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7] },
  ]);
  expect(mockAlert).toHaveBeenLastCalledWith(
    T("kontrol.ekran.uygulandi"),
    T("kontrol.ekran.uygulandiGovde", { count: 7, freq: 76, duty: 25, phase: 0, duration: 20 }),
  );
});

it("kayıt tazelenemezse: karışık değerde frekans SÖYLEMEYEN uyarı; tek değerde eski metin", async () => {
  mockSnap = calisanSnap();
  mockApiPost.mockImplementation(async (yol: string) =>
    yol === "/coil/batch" ? { status: "success", results: [] } : null);
  let u = await manuelEkran();
  await yaz(u, "kontrol.panel.fazDerece", 2, "90");
  await uygula(u);
  expect(mockAlert).toHaveBeenLastCalledWith(T("kontrol.ekran.kartTazelenemedi"), T("kontrol.ekran.kartTazelenemediGovdeBobinBasina"));
  u.unmount();
  u = await manuelEkran();
  await uygula(u);
  expect(mockAlert).toHaveBeenLastCalledWith(T("kontrol.ekran.kartTazelenemedi"), T("kontrol.ekran.kartTazelenemediGovde", { freq: 100 }));
});

it("geçersiz panel metni: Parametreleri Uygula hiçbir istek göndermez", async () => {
  mockSnap = calisanSnap();
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 4, "x");
  await uygula(u);
  expect(mockApiPost).not.toHaveBeenCalled();
  expect(mockAlert.mock.calls.map((c) => String(c[0]))).toEqual([T("kontrol.ekran.gecersizDeger")]);
});

// ── Seans kartı + toplu kart açıklaması ─────────────────────────────────────────────────────────────────────────────────

it("seans kartına kartın sürdüğü bobin frekansları gider (yalnız seans aktifken)", async () => {
  mockSnap = calisanSnap();
  await manuelEkran();
  expect(mockKart).toEqual({}); // UX-005: seans yokken kart HİÇ çizilmez (frekanslar kartsız)
  mockAktif = true;
  await manuelEkran();
  expect(mockKart.bobinFrekanslari).toEqual(FREKANS);
});

it("KT1b: 'Bobin Ayarlarıyla Başlat' düğmesi her bobini KENDİ kartıyla, aynı anda başlattığını söyler", async () => {
  const u = await manuelEkran();
  expect(u.getByText(T("kontrol.ekran.bobinAyarlariylaBaslatIpucu"))).toBeTruthy();
});

it("KRİTİK (2.4.5 #5): uygulanan kesirli değer iletide dilin ondalık ayracıyla yazar; karta giden sayı aynı", async () => {
  mockSnap = calisanSnap();
  let saved: unknown = { status: "success" };
  mockApiPost.mockImplementation(async (yol: string) => (yol === "/coil/batch" ? { status: "success", results: [] } : saved));
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 0, "7,83");
  await uygula(u);
  expect(cagrilar("/session/parametre_guncelle")[0]).toMatchObject({ frequency: 7.83 });
  expect(mockAlert).toHaveBeenLastCalledWith(T("kontrol.ekran.uygulandi"), T("kontrol.ekran.uygulandiGovde", { count: 7, freq: "7,83", duty: 25, phase: 0, duration: 20 }));
  saved = null;
  await act(async () => { await new Promise((done) => setTimeout(done, 420)); }); // Button aynı düğmenin ikinci basışını 400 ms yutar
  await uygula(u);
  expect(mockAlert).toHaveBeenLastCalledWith(T("kontrol.ekran.kartTazelenemedi"), T("kontrol.ekran.kartTazelenemediGovde", { freq: "7,83" }));
});
