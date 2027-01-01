/**
 * KT1d (istem 89 · Y424 · bağımsız inceleme S-BI.2) — "Parametreleri Uygula"da frekansı 0 Hz yapılan bobin.
 *
 * 0 Hz = DURDURMA (A-05): sunucu o bobini durdurur ve satırını "stopped" döndürür (gövde 0 Hz'de `sifirHzDurdurma`; ESP tekil
 * ucu da aynı alanı verir). Eskiden arayüz bu satırı hata sayıp "Parametre güncellenemedi" diyordu — öteki bobinler güncellendiği
 * hâlde kayıt da tazelenmiyordu. Artık: "bobin durduruldu" söylenir, durdurulan bobin parametre KAYDINA girmez (0 Hz kayda 1 Hz
 * diye yazılmasın — BI-A5), öteki bobinler her zamanki gibi kaydedilir. Gerçekten ulaşmayan satır ("invalid") YİNE "güncellenemedi".
 * GERÇEK: ControlScreen + CoilParameterPanel. SAHTE: apiClient (ağ sınırı) · useSessionControl · canlı veri.
 */
const mockApiPost = jest.fn();
const mockAlert = jest.fn();
let mockAktif = false;
let mockTedavi: Record<string, unknown> | null = null;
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
    startSession: jest.fn(async () => true), stopSession: jest.fn(async () => true), emergencyStop: jest.fn(),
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
jest.mock("@/components/domain/SessionProgressCard", () => ({ SessionProgressCard: () => null }));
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
import { openCoilRows } from "./controlScreenKit";
import { anyCoil } from "@/components/domain/__tests__/coilLabel";

const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);

const IDLER = [1, 2, 3, 4, 5, 6, 7];
const bobin = (id: number) => ({
  id, running: true, connected: true, stm32Driven: id <= 7, frequencyHz: 100, dutyCycle: 25,
  objectTemp: 0, magneticMt: 0, currentA: 0, ambientTemp: 0, measuredFields: [],
});
const SNAP = {
  gateway: "online", mqtt: "online", stm: "online", espEtkin: false,
  patient: { name: "Fındık", species: "Kedi", breed: "", owner: "S" },
  activeTreatment: { isActive: true, mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 20, elapsedSec: 0, durationSec: 1200 },
  notifications: [],
  coils: IDLER.map(bobin),
  system: {}, sessions: [],
};
const seans = (tur: "toplu" | "bobin") => {
  mockAktif = true;
  mockTedavi = { mode: "Manuel", frequencyHz: 100, intensityMt: 0, remainingMin: 20, elapsedSec: 0, durationSec: 1200, isActive: true, baslatmaTuru: tur };
};

async function manuelEkran() {
  const u = render(<ControlScreen />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.sekme.manuel"))); });
  openCoilRows(u); // telefonda bobin satırı kapalı gelir
  return u;
}
/** Etiketteki girişler: [0] = Toplu Uygulama, [1..7] = bobin 1..7 kartları. */
async function yaz(u: ReturnType<typeof render>, anahtar: string, sira: number, deger: string) {
  await act(async () => { fireEvent.changeText(u.getAllByLabelText(anyCoil(T(anahtar)))[sira], deger); });
}
async function uygula(u: ReturnType<typeof render>) {
  await act(async () => { fireEvent.press(u.getByText(T("kontrol.ekran.parametreleriUygula"))); });
}
const cagrilar = (yol: string) => mockApiPost.mock.calls.filter((c) => c[0] === yol).map((c) => c[1] as Record<string, any>);
/** `/coil/batch` yanıtı: verilen bobinler "stopped", ötekiler "success" (satırlar sunucudaki gibi bobin sırasıyla). */
const batchYaniti = (durdu: number[], ek: Record<string, unknown> = {}, coilIdYok = false) =>
  mockApiPost.mockImplementation(async (yol: string, govde: { coil_ids?: number[] }) =>
    yol === "/coil/batch"
      ? {
        status: "success", ...ek,
        results: (govde.coil_ids ?? []).map((id) => ({
          ...(coilIdYok ? {} : { coilId: id }), status: durdu.includes(id) ? "stopped" : "success",
        })),
      }
      : { status: "success" });

beforeEach(() => {
  mockAktif = false;
  mockTedavi = null;
  mockSnap = SNAP;
  mockApiPost.mockReset();
  mockAlert.mockReset();
});

it("KRITIK: bobin kartı 0 Hz → 'bobin durduruldu' söylenir (güncellenemedi DEĞİL); durdurulan bobin KAYDA girmez, ötekiler kaydedilir", async () => {
  seans("bobin");
  batchYaniti([3]);
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 3, "0");
  await uygula(u);
  const [dur, batch] = cagrilar("/coil/batch");
  expect(dur).toMatchObject({ coil_ids: [3], freq: 0, start: false }); // başka yerden başlayan seansta süre sorulur; durdurma sorudan önce gider (GB-8)
  expect(batch.bobin_parametreleri[2]).toMatchObject({ coil_id: 3, frequency: 0 }); // sunucu 0 Hz'i DURDURMA sayar
  const kayitlar = cagrilar("/session/parametre_guncelle");
  expect(kayitlar).toEqual([
    { frequency: 100, duty: 25, phase: 0, duration_minutes: 20, seans_kalan_dk: 20, coil_ids: [1, 2, 4, 5, 6, 7] },
  ]);
  expect(mockAlert).toHaveBeenCalledTimes(1);
  expect(mockAlert).toHaveBeenLastCalledWith(
    T("kontrol.ekran.uygulandi"),
    T("kontrol.ekran.uygulandiGovde", { count: 6, freq: 100, duty: 25, phase: 0, duration: 20 })
      + "\n" + T("kontrol.ekran.bobinDurdurulduGovde", { bobinler: "3" }),
  );
});

it("KRITIK: satırda bobin kimliği yoksa SIRADAN eşlenir (sunucu satırları bobin sırasıyla döner) — bobin indeksi kaymaz", async () => {
  seans("bobin");
  batchYaniti([2, 5], {}, true);
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 2, "0");
  await yaz(u, "kontrol.panel.frekansHz", 5, "0");
  await uygula(u);
  expect(cagrilar("/session/parametre_guncelle").map((k) => k.coil_ids)).toEqual([[1, 3, 4, 6, 7]]);
  expect(String(mockAlert.mock.calls[0][1])).toContain(T("kontrol.ekran.bobinDurdurulduGovde", { bobinler: "2, 5" }));
});

it("KRITIK: toplu seansta üst satır 0 Hz (gövde `sifirHzDurdurma`) → HEPSİ durduruldu; kayıt YOK (1 Hz yazılmaz)", async () => {
  seans("toplu");
  batchYaniti([], { sifirHzDurdurma: true });
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 0, "0");
  await uygula(u);
  expect(cagrilar("/coil/batch")[0]).toMatchObject({ freq: 0, start: true });
  expect(cagrilar("/session/parametre_guncelle")).toEqual([]);
  expect(mockAlert).toHaveBeenCalledTimes(1);
  expect(mockAlert).toHaveBeenLastCalledWith(
    T("kontrol.ekran.bobinlerDurduruldu"), T("kontrol.ekran.bobinDurdurulduGovde", { bobinler: "1, 2, 3, 4, 5, 6, 7" }),
  );
});

it("KARŞIT: 0 Hz bobinin satırı 'invalid' ise (STOP teyitsiz) YİNE 'güncellenemedi' — durduruldu denmez, kayıt yok", async () => {
  seans("bobin");
  mockApiPost.mockImplementation(async (yol: string, govde: { coil_ids?: number[] }) =>
    yol === "/coil/batch"
      ? { status: "success", results: (govde.coil_ids ?? []).map((id) => ({ coilId: id, status: id === 3 ? "invalid" : "success" })) }
      : { status: "success" });
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 3, "0");
  await uygula(u);
  expect(mockAlert).toHaveBeenLastCalledWith(T("kontrol.ekran.guncellenemedi"), T("kontrol.ekran.guncellenemediGovde"), { guvenlik: true });
  expect(cagrilar("/session/parametre_guncelle")).toEqual([]);
});

it("KARŞIT: hiçbir bobin durmadıysa ileti ESKİSİ gibi (ek satır yok)", async () => {
  seans("bobin");
  batchYaniti([]);
  const u = await manuelEkran();
  await uygula(u);
  expect(mockAlert).toHaveBeenLastCalledWith(
    T("kontrol.ekran.uygulandi"), T("kontrol.ekran.uygulandiGovde", { count: 7, freq: 100, duty: 25, phase: 0, duration: 20 }),
  );
});

it("ESP slotu 0 Hz → tekil uç `sifirHzDurdurma` → durduruldu listesinde; kayıt yalnız sürülen bobinler", async () => {
  seans("bobin");
  mockSnap = { ...SNAP, espEtkin: true, coils: [...SNAP.coils, { ...bobin(8), stm32Driven: false }] };
  mockApiPost.mockImplementation(async (yol: string, govde: { coil_ids?: number[] }) =>
    yol === "/coil/batch"
      ? { status: "success", results: (govde.coil_ids ?? []).map((id) => ({ coilId: id, status: "success" })) }
      : yol === "/coil/8/control" ? { status: "success", sifirHzDurdurma: true } : { status: "success" });
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 8, "0");
  await uygula(u);
  expect(cagrilar("/coil/8/control")[0]).toMatchObject({ freq: 0, start: true });
  expect(cagrilar("/session/parametre_guncelle").map((k) => k.coil_ids)).toEqual([IDLER]);
  expect(String(mockAlert.mock.calls[0][1])).toContain(T("kontrol.ekran.bobinDurdurulduGovde", { bobinler: "8" }));
});

it("yalnız ESP slotu çalışırken (STM isteği YOK) 0 Hz → istek sırası kaymaz: slot 8 durduruldu, kayıt yok", async () => {
  seans("bobin");
  mockSnap = {
    ...SNAP, espEtkin: true,
    coils: [...SNAP.coils.map((c) => ({ ...c, running: false })), { ...bobin(8), stm32Driven: false }],
  };
  mockApiPost.mockImplementation(async (yol: string) =>
    yol === "/coil/8/control" ? { status: "success", sifirHzDurdurma: true } : { status: "success" });
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 8, "0");
  await uygula(u);
  expect(cagrilar("/coil/batch")).toEqual([]);
  expect(cagrilar("/session/parametre_guncelle")).toEqual([]);
  expect(mockAlert).toHaveBeenLastCalledWith(
    T("kontrol.ekran.bobinlerDurduruldu"),
    // TE-14 (e): seçili + bağlı ama önceden durmuş 1–7 de anılır (Uygula onları başlatmadı)
    `${T("kontrol.ekran.bobinDurdurulduGovde", { bobinler: "8" })}\n${T("kontrol.ekran.durmusBobinSeansta", {
      bobinler: IDLER.join(", "), uygula: T("kontrol.ekran.parametreleriUygula"),
      durdur: T("kontrol.panel.durdur"), baslat: T("kontrol.ekran.bobinAyarlariylaBaslat"),
    })}`,
  );
});

it("kayıt tazelenemezse 'kart tazelenemedi' iletisine de durdurulan bobin satırı eklenir", async () => {
  seans("bobin");
  mockApiPost.mockImplementation(async (yol: string, govde: { coil_ids?: number[] }) =>
    yol === "/coil/batch"
      ? { status: "success", results: (govde.coil_ids ?? []).map((id) => ({ coilId: id, status: id === 4 ? "stopped" : "success" })) }
      : { status: "error" });
  const u = await manuelEkran();
  await yaz(u, "kontrol.panel.frekansHz", 4, "0");
  await uygula(u);
  expect(mockAlert).toHaveBeenLastCalledWith(
    T("kontrol.ekran.kartTazelenemedi"),
    T("kontrol.ekran.kartTazelenemediGovde", { freq: 100 }) + "\n" + T("kontrol.ekran.bobinDurdurulduGovde", { bobinler: "4" }),
  );
});
