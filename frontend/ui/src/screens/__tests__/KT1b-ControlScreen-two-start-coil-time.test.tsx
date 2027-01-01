/**
 * KT1b (istem 89 · Y402) — Kontrol sekmesinde İKİ Başlat: "Toplu Başlat" (üst satır) ve "Bobin Ayarlarıyla Başlat" (bobin kartları,
 * bobin başına SÜRE dahil); "Parametreleri Uygula" seansı başlatan düğmenin kaynağını uygular.
 *
 * SAHİP (04-12 10:3x): "bobin kartındaki süre başlatta neden uygulanmıyor, uygulansın. 2 tane başlat olsun: biri toplu başlat —
 * üstteki frekans / duty / faz / süreye göre toplu uygulama; 2. başlat alttaki bobin kartlarında yazan değerlere göre aynı anda
 * 7'sini başlatma olsun; ikisini isimle de ayır".
 * GERÇEK: ControlScreen + CoilParameterPanel (bobin girişleri). SAHTE: apiClient (ağ sınırı) · useSessionControl (gövde sözleşmesi
 * `KT1b-useSessionControl-start-kind.test.ts`) · canlı veri; ağır alt paneller çizilmez.
 */
const mockApiPost = jest.fn();
const mockAlert = jest.fn();
const mockStart = jest.fn(async (..._a: unknown[]) => true);
let mockAktif = false;
let mockTedavi: Record<string, unknown> | null = null;
let mockKart: Record<string, unknown> = {};
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async () => null),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  platformAlert: (...a: unknown[]) => mockAlert(...a),
  platformConfirm: jest.fn(async () => true),
  authHeaders: jest.fn(() => ({})),
}));
jest.mock("@/hooks/useSessionControl", () => ({
  useSessionControl: () => ({
    isActive: mockAktif, treatment: mockTedavi, elapsedSec: 0, remainingSec: 0,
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
import { StyleSheet } from "react-native";
import i18n from "i18next";
import { ControlScreen } from "@/screens/ControlScreen";
import { laterPress } from "@/components/ui/__tests__/laterPress";
import { openCoilRows, textOf } from "./controlScreenKit";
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
const IDLER = [1, 2, 3, 4, 5, 6, 7];
const FREKANS = [76, 100, 107, 147, 63, 88, 121];
const DUTY = [20, 25, 30, 35, 40, 45, 50];
const FAZ = [0, 45, 90, 135, 180, 225, 300];
const SURE = [1, 2, 3, 1, 2, 3, 2];

async function manuelEkran() {
  const u = render(<ControlScreen />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.sekme.manuel"))); });
  // UX-006 (Y684): duty / faz "Gelişmiş ▸" katında — toplu satırın alanlarına basmadan önce kat açılır (iddialar AYNEN)
  await act(async () => { fireEvent.press(u.getByTestId("kontrol-gelismis")); });
  openCoilRows(u); // telefonda bobin satırı kapalı gelir
  return u;
}
/** Etiketteki girişler: [0] = Toplu Uygulama, [1..7] = bobin 1..7 kartları. */
const girisler = (u: ReturnType<typeof render>, anahtar: string) => u.getAllByLabelText(anyCoil(T(anahtar)));
async function yaz(u: ReturnType<typeof render>, anahtar: string, sira: number, deger: string) {
  await act(async () => { fireEvent.changeText(girisler(u, anahtar)[sira], deger); });
}
async function bas(u: ReturnType<typeof render>, anahtar: string) {
  laterPress(); // her basış ayrı ve bilinçli: aynı düğmeye çift dokunuş koruması devreye girmesin
  await act(async () => { fireEvent.press(u.getByText(T(anahtar))); });
}
/** Bobin kartlarına sahip senaryosunu yaz: 7 farklı f / duty / faz / süre; üst satır 100 Hz / %25 / 0° / 20 dk kalır. */
async function kartlariDoldur(u: ReturnType<typeof render>) {
  for (let i = 0; i < 7; i++) {
    await yaz(u, "kontrol.panel.frekansHz", i + 1, String(FREKANS[i]));
    await yaz(u, "kontrol.panel.dutyYuzde", i + 1, String(DUTY[i]));
    await yaz(u, "kontrol.panel.fazDerece", i + 1, String(FAZ[i]));
    await yaz(u, "kontrol.panel.sureDk", i + 1, String(SURE[i]));
  }
}
const sonBaslatma = () => mockStart.mock.calls[mockStart.mock.calls.length - 1]?.[0] as Record<string, any>;
const cagrilar = (yol: string) => mockApiPost.mock.calls.filter((c) => c[0] === yol).map((c) => c[1] as Record<string, any>);

beforeEach(() => {
  mockAktif = false;
  mockTedavi = null;
  mockKart = {};
  mockSnap = SNAP;
  mockApiPost.mockReset();
  mockAlert.mockReset();
  mockStart.mockClear();
});

// ── İki düğme: ad, renk, açıklama ───────────────────────────────────────────────────────────────────────────────────────

it("İKİ ayrı Başlat: adları, renkleri ve altındaki açıklama satırları farklı; eski tek 'Başlat' ana kartta YOK", async () => {
  const u = await manuelEkran();
  const toplu = u.getByTestId("kontrol-toplu-baslat");
  const bobinD = u.getByTestId("kontrol-bobin-ayarlariyla-baslat");
  expect(u.getByText(T("kontrol.ekran.topluBaslat"))).toBeTruthy();
  expect(u.getByText(T("kontrol.ekran.bobinAyarlariylaBaslat"))).toBeTruthy();
  expect(T("kontrol.ekran.topluBaslat")).not.toBe(T("kontrol.ekran.bobinAyarlariylaBaslat"));
  const renk = (el: { props: { style: unknown } }) =>
    (StyleSheet.flatten(el.props.style as never) as { backgroundColor?: string } | undefined)?.backgroundColor;
  expect(renk(toplu)).toBeDefined();
  expect(renk(toplu)).not.toBe(renk(bobinD));
  expect(u.getByText(T("kontrol.ekran.topluBaslatIpucu"))).toBeTruthy();
  expect(u.getByText(T("kontrol.ekran.bobinAyarlariylaBaslatIpucu"))).toBeTruthy();
  // bobin kartlarının KENDİ tekil "Başlat"ları kalır (7 kart) — ana kartta üçüncü bir "Başlat" yok
  expect(u.getAllByText(T("kontrol.panel.baslat"))).toHaveLength(7);
});

// ── Toplu Başlat: üst satır, kartlar OKUNMAZ ─────────────────────────────────────────────────────────────────────────────

it("KRITIK: Toplu Başlat kartlar FARKLIYKEN bile her bobini ÜST SATIRIN frekans / duty / faz / SÜRESİYLE başlatır", async () => {
  const u = await manuelEkran();
  await kartlariDoldur(u);
  // Üst satır kartlardan SONRA değişmezse kartlar kendi değerinde kalır (senkron yalnız değişen alanı yazar)
  await bas(u, "kontrol.ekran.topluBaslat");
  expect(mockStart).toHaveBeenCalledTimes(1);
  const p = sonBaslatma();
  expect(p).toMatchObject({ frequency: 100, duty: 25, phase: 0, durationMinutes: 20, baslatmaTuru: "toplu", coilIds: IDLER });
  expect(p.bobinParametreleri).toEqual(
    IDLER.map((id) => ({ coilId: id, frequency: 100, duty: 25, phase: 0, durationMinutes: 20 })),
  );
  expect(mockAlert).not.toHaveBeenCalled();
});

// ── Bobin Ayarlarıyla Başlat: kartlar + bobin başına süre ───────────────────────────────────────────────────────────────

it("KRITIK: Bobin Ayarlarıyla Başlat 7 bobini KENDİ f / duty / faz / SÜRESİYLE TEK istekte başlatır; seans süresi en uzun bobin", async () => {
  const u = await manuelEkran();
  await kartlariDoldur(u);
  await bas(u, "kontrol.ekran.bobinAyarlariylaBaslat");
  expect(mockStart).toHaveBeenCalledTimes(1); // "aynı anda": tek seans isteği
  const p = sonBaslatma();
  expect(p).toMatchObject({ baslatmaTuru: "bobin", coilIds: IDLER, durationMinutes: 3, frequency: 100, duty: 25, phase: 0 });
  expect(p.bobinParametreleri).toEqual(
    IDLER.map((id, i) => ({ coilId: id, frequency: FREKANS[i], duty: DUTY[i], phase: FAZ[i], durationMinutes: SURE[i] })),
  );
  expect(mockApiPost).not.toHaveBeenCalledWith(expect.stringMatching(/^\/coil\//), expect.anything(), expect.anything());
  expect(mockAlert).not.toHaveBeenCalled();
});

it("kart süresi: boş → üst satırın süresi · 200 → 120'ye çekilir (tek uyarı)", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.sureDk", 2, "");
  await yaz(u, "kontrol.panel.sureDk", 4, "200");
  await bas(u, "kontrol.ekran.bobinAyarlariylaBaslat");
  const bp = sonBaslatma().bobinParametreleri;
  expect(bp.map((b: { durationMinutes: number }) => b.durationMinutes)).toEqual([20, 20, 20, 120, 20, 20, 20]);
  expect(sonBaslatma().durationMinutes).toBe(120);
  expect(mockAlert.mock.calls.map((c) => String(c[0]))).toEqual([T("kontrol.ekran.parametreGuvenligi")]);
});

it.each([["0"], ["-3"], ["abc"], ["1,4"], ["0,5"]])("kart süresi %s → hangi bobin olduğu ve nedeni yazar, başlatma YOK (BG78)", async (deger) => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.sureDk", 3, deger);
  await bas(u, "kontrol.ekran.bobinAyarlariylaBaslat");
  expect(mockStart).not.toHaveBeenCalled();
  expect(mockAlert).toHaveBeenCalledWith(
    T("kontrol.ekran.gecersizDeger"), "Bobin 3: süre en az 1 dakika olmalı ve tam sayı yazılmalı. Seans başlamadı.",
  );
});

it("KARŞIT: kart süresi geçersizken TOPLU Başlat kartı okumaz ve başlatır (kaynaklar karışmaz)", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.sureDk", 3, "abc");
  await yaz(u, "kontrol.panel.frekansHz", 3, "xyz");
  await bas(u, "kontrol.ekran.topluBaslat");
  expect(mockStart).toHaveBeenCalledTimes(1);
  expect(sonBaslatma().bobinParametreleri[2]).toEqual({ coilId: 3, frequency: 100, duty: 25, phase: 0, durationMinutes: 20 });
});

// ── Parametreleri Uygula: seansı başlatan düğmenin kaynağı ──────────────────────────────────────────────────────────────

const calisanSnap = () => ({ ...SNAP, coils: IDLER.map((id) => ({ ...bobin(id), running: true, frequencyHz: FREKANS[id - 1] })) });
const basariliApi = () =>
  mockApiPost.mockImplementation(async (yol: string) =>
    yol === "/coil/batch" ? { status: "success", results: IDLER.map(() => ({ status: "success" })) } : { status: "success" });

it("KRITIK: seans TOPLU başladıysa Uygula üst satırı uygular — kartlar farklı olsa da (tek kayıt satırı)", async () => {
  mockSnap = calisanSnap();
  basariliApi();
  const u = await manuelEkran();
  await kartlariDoldur(u); // seanstan ÖNCE satırlara yazılmış farklı değerler
  mockAktif = true;
  mockTedavi = { mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 20, elapsedSec: 0, durationSec: 1200, isActive: true, baslatmaTuru: "toplu" };
  await act(async () => { u.rerender(<ControlScreen />); });
  // toplu seansta satır girişleri ÇİZİLMEZ (kaynak toplu değerler — satır değeri uygulanmaz, düzenlenebilir görünmesin)
  for (const alan of ["frekansHz", "dutyYuzde", "fazDerece", "sureDk"]) expect(girisler(u, `kontrol.panel.${alan}`)).toHaveLength(1);
  await yaz(u, "kontrol.panel.frekansHz", 0, "90");
  await yaz(u, "kontrol.panel.sureDk", 0, "10");
  expect(textOf(u.getByTestId("kontrol-uygula-kaynagi"))).toBe(T("kontrol.ekran.uygulaKaynakToplu"));
  await bas(u, "kontrol.ekran.parametreleriUygula");
  const [batch] = cagrilar("/coil/batch");
  expect(batch).toMatchObject({ coil_ids: IDLER, freq: 90, duty: 25, phase: 0, duration: 600, start: true });
  expect(batch.bobin_parametreleri).toEqual(
    IDLER.map((id) => ({ coil_id: id, frequency: 90, duty: 25, phase: 0, duration_minutes: 10 })),
  );
  expect(cagrilar("/session/parametre_guncelle")).toEqual([
    { frequency: 90, duty: 25, phase: 0, duration_minutes: 10, seans_kalan_dk: 10, coil_ids: IDLER },
  ]);
  expect(mockAlert).toHaveBeenLastCalledWith(
    T("kontrol.ekran.uygulandi"), T("kontrol.ekran.uygulandiGovde", { count: 7, freq: 90, duty: 25, phase: 0, duration: 10 }),
  );
});

it("KRITIK: seans BOBİN ayarlarıyla başladıysa Uygula kartları + bobin başına süre uygular; seans kalan = en uzun bobin", async () => {
  mockSnap = calisanSnap();
  mockAktif = true;
  mockTedavi = { mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 3, elapsedSec: 0, durationSec: 180, isActive: true, baslatmaTuru: "bobin" };
  basariliApi();
  const u = await manuelEkran();
  // bobin seansında kart girişleri AÇIK (Uygula onları okur); kartın kendi Başlat / Güncelle'si kilitli kalır
  expect(girisler(u, "kontrol.panel.frekansHz")[1].props.editable).toBe(true);
  expect(u.getAllByLabelText(anyCoil(T("kontrol.panel.guncelleEtiketi")))[0].props.accessibilityState?.disabled).toBe(true);
  await kartlariDoldur(u);
  expect(textOf(u.getByTestId("kontrol-uygula-kaynagi"))).toBe(T("kontrol.ekran.uygulaKaynakBobin"));
  await bas(u, "kontrol.ekran.parametreleriUygula");
  const [batch] = cagrilar("/coil/batch");
  expect(batch.bobin_parametreleri).toEqual(
    IDLER.map((id, i) => ({ coil_id: id, frequency: FREKANS[i], duty: DUTY[i], phase: FAZ[i], duration_minutes: SURE[i] })),
  );
  const kayitlar = cagrilar("/session/parametre_guncelle");
  expect(kayitlar).toHaveLength(7);
  expect(kayitlar.every((k) => k.seans_kalan_dk === 3)).toBe(true);
  expect(kayitlar[0]).toEqual({ frequency: 76, duty: 20, phase: 0, duration_minutes: 1, seans_kalan_dk: 3, coil_ids: [1] });
  expect(kayitlar[2]).toMatchObject({ duration_minutes: 3, coil_ids: [3] });
  expect(mockAlert).toHaveBeenLastCalledWith(
    T("kontrol.ekran.uygulandi"), T("kontrol.ekran.uygulandiGovdeBobinBasina", { count: 7, duration: 3 }),
  );
});

it("aynı değer, FARKLI süre → ayrı kayıt satırları (süre grubu ayırır)", async () => {
  mockSnap = calisanSnap();
  basariliApi();
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.sureDk", 1, "5");
  await bas(u, "kontrol.ekran.parametreleriUygula");
  const kayitlar = cagrilar("/session/parametre_guncelle");
  expect(kayitlar.map((k) => [k.duration_minutes, k.coil_ids])).toEqual([[5, [1]], [20, [2, 3, 4, 5, 6, 7]]]);
  expect(kayitlar.every((k) => k.seans_kalan_dk === 20)).toBe(true);
});

it("seanssız çalışan donanımda (tür yok) Uygula kaynağı bobin kartlarıdır (KT1 davranışı)", async () => {
  mockSnap = calisanSnap();
  const u = await manuelEkran();
  expect(textOf(u.getByTestId("kontrol-uygula-kaynagi"))).toBe(T("kontrol.ekran.uygulaKaynakBobin"));
});

it("ESP slotu çalışıyorsa Uygula ona KENDİ kart süresini (sn) gönderir", async () => {
  mockSnap = { ...calisanSnap(), espEtkin: true, coils: [...calisanSnap().coils, { ...bobin(8), stm32Driven: false, running: true, frequencyHz: 40 }] };
  basariliApi();
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.sureDk", 8, "4");
  await bas(u, "kontrol.ekran.parametreleriUygula");
  expect(cagrilar("/coil/8/control")[0]).toMatchObject({ duration: 240, start: true });
});

// ── Seans kartı ──────────────────────────────────────────────────────────────────────────────────────────────────────────

it("seans kartına başlatma türü gider (seans yoksa null)", async () => {
  await manuelEkran();
  expect(mockKart).toEqual({}); // UX-005: seans yokken kart HİÇ çizilmez
  mockAktif = true;
  mockTedavi = { mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 3, elapsedSec: 0, durationSec: 180, isActive: true, baslatmaTuru: "bobin" };
  await manuelEkran();
  expect(mockKart.baslatmaTuru).toBe("bobin");
});

it("S-KT1d.4 (istem 110 R1): 0 Hz ile PARK edilen bobinin uzun kart süresi seans süresini UZATMAZ (sunucuyla aynı kural)", async () => {
  const u = await manuelEkran();
  await kartlariDoldur(u); // en uzun sürülen kart 3 dk
  await yaz(u, "kontrol.panel.frekansHz", 4, "0"); // bobin 4 park
  await yaz(u, "kontrol.panel.sureDk", 4, "9");
  await bas(u, "kontrol.ekran.bobinAyarlariylaBaslat");
  expect(sonBaslatma()).toMatchObject({ baslatmaTuru: "bobin", durationMinutes: 3 });
  expect(sonBaslatma().bobinParametreleri[3]).toMatchObject({ coilId: 4, frequency: 0, durationMinutes: 9 }); // park satırı gider (KT1d)
});

it("S-KT1d.4 KARŞIT: hepsi parktaysa süre yine en uzun kart (sunucu seansı geri alır — KT1d3)", async () => {
  const u = await manuelEkran();
  await kartlariDoldur(u);
  for (let i = 0; i < 7; i++) await yaz(u, "kontrol.panel.frekansHz", i + 1, "0");
  await bas(u, "kontrol.ekran.bobinAyarlariylaBaslat");
  expect(sonBaslatma()?.durationMinutes).toBe(3);
});

// ── BG78 / BG87 · Y777 (1): kutuya yazılan olmaz değer sessizce başka bir değere dönmez ────────────────────────────────────

const SURE_OLMAZ = "Süre en az 1 dakika olmalı ve tam sayı yazılmalı.";

it.each([["0,5"], ["0"], ["-1"], [""], ["abc"]])("BG78 KRITIK: üst satırın süresi '%s' → Toplu Başlat BAŞLATMAZ (20 dakikaya dönmez); neden kutunun altında ve pencerede", async (deger) => {
  const u = await manuelEkran();
  expect(u.queryByText(SURE_OLMAZ)).toBeNull();
  await yaz(u, "kontrol.panel.sureDk", 0, deger);
  expect(u.getByText(SURE_OLMAZ)).toBeTruthy();
  await bas(u, "kontrol.ekran.topluBaslat");
  expect(mockStart).not.toHaveBeenCalled();
  expect(mockAlert).toHaveBeenCalledWith(T("kontrol.ekran.gecersizDeger"), `${SURE_OLMAZ} Seans başlamadı.`);
});

it("BG78: süre düzeltilince satır kalkar ve YAZILAN süreyle başlar; kartlar yazım sırasında son geçerli süreyi korur", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.sureDk", 0, "30");
  await yaz(u, "kontrol.panel.sureDk", 0, "");
  expect(girisler(u, "kontrol.panel.sureDk").slice(1).map((g) => g.props.value)).toEqual(IDLER.map(() => "30"));
  await yaz(u, "kontrol.panel.sureDk", 0, "7");
  expect(u.queryByText(SURE_OLMAZ)).toBeNull();
  await bas(u, "kontrol.ekran.topluBaslat");
  expect(sonBaslatma().durationMinutes).toBe(7);
  expect(mockAlert).not.toHaveBeenCalled();
});

it("BG78: üst satır olmaz süredeyken Bobin Ayarlarıyla Başlat dolu kartlarla başlar; süresi boş kart üst satıra bağlı → başlamaz", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.sureDk", 0, "0,5");
  await bas(u, "kontrol.ekran.bobinAyarlariylaBaslat");
  expect(sonBaslatma().durationMinutes).toBe(20);
  await yaz(u, "kontrol.panel.sureDk", 5, "");
  await bas(u, "kontrol.ekran.bobinAyarlariylaBaslat");
  expect(mockStart).toHaveBeenCalledTimes(1);
  expect(mockAlert).toHaveBeenLastCalledWith(T("kontrol.ekran.gecersizDeger"), `Bobin 5: süre en az 1 dakika olmalı ve tam sayı yazılmalı. Seans başlamadı.`);
});

it.each([["-5"], ["99999"]])("BG78: frekans %s OLDUĞU GİBİ gider (sınır eklenmez), kartın aralığa çektiği pencerede yazar", async (hz) => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 0, hz);
  await bas(u, "kontrol.ekran.topluBaslat");
  expect(sonBaslatma().frequency).toBe(Number(hz));
  expect(mockAlert.mock.calls).toEqual([[T("kontrol.ekran.parametreGuvenligi"), "Frekans 1–25000 Hz aralığına çekildi."]]);
});

it("BG78: '1.2.3' frekansı 1,2 Hz diye SÜRÜLMEZ; boş frekans kutusunda sürülecek 100 soluk yazar", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 0, "1.2.3");
  await bas(u, "kontrol.ekran.topluBaslat");
  expect(mockStart).not.toHaveBeenCalled();
  await yaz(u, "kontrol.panel.frekansHz", 0, "");
  expect(girisler(u, "kontrol.panel.frekansHz")[0].props.placeholder).toBe("100");
  expect(girisler(u, "kontrol.panel.dutyYuzde")[0].props.placeholder).toBe("25");
  expect(girisler(u, "kontrol.panel.fazDerece")[0].props.placeholder).toBe("0");
});

it.each([["0"], ["-1"]])("BG87 KRITIK: duty %s ile 'seans başladı' denmez — başlamaz, nedeni yazar", async (duty) => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.dutyYuzde", 0, duty);
  await bas(u, "kontrol.ekran.topluBaslat");
  expect(mockStart).not.toHaveBeenCalled();
  expect(mockAlert).toHaveBeenCalledWith(T("kontrol.ekran.gecersizDeger"), "Duty %0 yazılı: bobinler çalışmaz. Duty değerini yazın. Seans başlamadı.");
});

it("BG87 KARŞIT: yalnız birkaç kartta duty 0 → ötekiler başlar, hangi bobinin çalışmayacağı yazar; 0 Hz park edilen kart sayılmaz", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.dutyYuzde", 2, "0");
  await yaz(u, "kontrol.panel.dutyYuzde", 4, "-1");
  await yaz(u, "kontrol.panel.dutyYuzde", 6, "0");
  await yaz(u, "kontrol.panel.frekansHz", 6, "0");
  await bas(u, "kontrol.ekran.bobinAyarlariylaBaslat");
  expect(mockStart).toHaveBeenCalledTimes(1);
  expect(mockAlert.mock.calls).toEqual([[T("kontrol.ekran.parametreGuvenligi"), "Duty %0 yazılı bobin çalışmaz: Bobin 2, 4."]]);
});

it("BG87: biri 0 Hz ile park, sürülecek ötekilerin hepsi duty 0 → çalışacak bobin yok, seans başlamaz", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.dutyYuzde", 0, "0");
  await yaz(u, "kontrol.panel.frekansHz", 6, "0");
  await bas(u, "kontrol.ekran.bobinAyarlariylaBaslat");
  expect(mockStart).not.toHaveBeenCalled();
  expect(mockAlert).toHaveBeenCalledWith(T("kontrol.ekran.gecersizDeger"), "Duty %0 yazılı: bobinler çalışmaz. Duty değerini yazın. Seans başlamadı.");
});

it("BG87 KARŞIT: hepsi 0 Hz ise (DURDURMA) duty nedeni ileri sürülmez — sunucunun kendi yanıtı konuşur", async () => {
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.dutyYuzde", 0, "0");
  await yaz(u, "kontrol.panel.frekansHz", 0, "0");
  await bas(u, "kontrol.ekran.topluBaslat");
  expect(mockStart).toHaveBeenCalledTimes(1);
});

it("BG78 / BG87: süren seansta Uygula — olmaz sürede değişiklik GİTMEZ, 'Seans başlamadı' denmez; duty 0 gider ve söylenir", async () => {
  mockAktif = true;
  mockTedavi = { mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 5, elapsedSec: 0, durationSec: 300, isActive: true, baslatmaTuru: "toplu" };
  mockSnap = { ...SNAP, coils: IDLER.map((id) => ({ ...bobin(id), running: true })) };
  mockApiPost.mockResolvedValue({ status: "success", results: [] });
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.sureDk", 0, "0");
  await bas(u, "kontrol.ekran.parametreleriUygula");
  expect(cagrilar("/coil/batch")).toEqual([]);
  expect(mockAlert.mock.calls).toEqual([[T("kontrol.ekran.gecersizDeger"), `${SURE_OLMAZ} Değişiklik uygulanmadı.`]]);
  mockAlert.mockClear();
  await yaz(u, "kontrol.panel.sureDk", 0, "3");
  await yaz(u, "kontrol.panel.dutyYuzde", 0, "0");
  await bas(u, "kontrol.ekran.parametreleriUygula");
  expect(cagrilar("/coil/batch")[0]).toMatchObject({ duty: 0, duration: 180 });
  expect(mockAlert.mock.calls[0]).toEqual([T("kontrol.ekran.parametreGuvenligi"), "Duty %0 yazılı bobin çalışmaz: Bobin 1, 2, 3, 4, 5, 6, 7."]);
});
