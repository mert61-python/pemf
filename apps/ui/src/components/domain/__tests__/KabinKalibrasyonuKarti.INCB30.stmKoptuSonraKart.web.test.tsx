// Author: mertaygn, cglrgrkn
/**
 * INC-B-30 (Y670 — YÜKSEK, yayını tıkar; erken inceleme B:G5b-3c, 4 mercek): INC-B-23'ün `useKabinSurusu`'su "STM belirsiz" kolunu
 * `useStmBelirsiz(snapshot)` ile okuyordu — kilidin ömrü KULLANAN bileşeninki (`useState(false)`). SIRA: Kontrol › Manuel sürüş sürerken
 * STM USB'si koptu (bobinler `running:false`a normalleşir, durum BİLİNMİYOR) → SONRA AI Pro açılıp kart YENİ takıldı → kartın kilidi hiç
 * "çalışıyor" görmediği için `surus=false`: "Servis ›" / "Kabini hazırla" ETKİN, pencere açılınca ACİL DURDUR örtülüyordu (Y221).
 * SÖZLEŞME: kart uygulama boyu kilidi okur (`useLiveData().donanimBelirsiz` — sağlayıcıda, HesapMenusu / useTeardownGuard ile aynı kaynak)
 * → belirsizken iki pencere de AÇILAMAZ, neden görünür. Pencere açıkken sürüş başlayıp STM koparsa pencerenin ACİL DURDUR'u kalır.
 * KARŞIT: hiç sürülmemiş (donanımsız) makinede STM çevrimdışı olması pencereyi kilitlemez (gürültü yok).
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: jest.fn(async () => null),
  platformAlert: jest.fn(),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
let mockSnap: Record<string, unknown>;
let mockBelirsiz: boolean | undefined;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap, donanimBelirsiz: mockBelirsiz }) }));
jest.mock("@/services/moduller", () => ({ useModulSuruyor: () => false }));
const mockStop = jest.fn(async () => ({ confirmed: true }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: () => mockStop() }));
jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/components/domain/AnalizKosulu", () => ({
  ...jest.requireActual("@/components/domain/AnalizKosulu"),
  kabinKamerasiKullanilir: () => false,
}));

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

const ISARET = { gecerli: true, neden: null, eylem: null, gorunen: 9, toplam: 9, rmsPx: 5.1, zaman: "2026-12-23T18:00:00", sonOynama: null, kalite: null };
const HAZIR = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-23T18:00:00+0300", isaret: ISARET, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const YOK = { var: false, gecerli: false, kaynak: null, hataMetni: "Kalibrasyon yok", isaret: null };
const BOSTA = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
const MANUEL = { stm: "online", coils: [{ id: 1, running: true }], activeTreatment: { isActive: false } };
/** STM koptu: sağlayıcı STM bobinlerini `running:false`a normalleştirir — "durdu" DEĞİL, durum bilinmiyor. */
const KOPUK = { stm: "offline", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };

beforeEach(() => {
  mockSnap = BOSTA;
  mockBelirsiz = false;
  mockStop.mockClear();
  mockGet.mockReset().mockResolvedValue(HAZIR);
});

async function kart() {
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  return e;
}

it("KRİTİK INC-B-30 (sıra): Manuel sürüşte STM koptu → SONRA kart takıldı → 'Servis ›' PASİF + neden görünür, pencere AÇILAMAZ", async () => {
  mockSnap = KOPUK;
  mockBelirsiz = true; // uygulama boyu kilit (sağlayıcı) sürüşü gördü
  const e = await kart();
  const ac = e.getByTestId("kabin-kalibrasyonu-gelismis-ac");
  expect(ac.props.accessibilityState?.disabled).toBe(true);
  expect(e.queryByTestId("kabin-kalibrasyonu-surus-engeli")).not.toBeNull();
  fireEvent.press(ac);
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
});

it("KRİTİK INC-B-30 (sıra): kurulmamış kabinde aynı sıra → 'Kabini hazırla' PASİF, sihirbaz AÇILAMAZ", async () => {
  mockGet.mockResolvedValue(YOK);
  mockSnap = KOPUK;
  mockBelirsiz = true;
  const e = await kart();
  const ac = e.getByTestId("kabin-kurulum-ac");
  expect(ac.props.accessibilityState?.disabled).toBe(true);
  fireEvent.press(ac);
  expect(e.queryByTestId("kabin-kurulum")).toBeNull();
});

it("KRİTİK INC-B-30 (sıra, web): Servis AÇIKKEN sürüş başlar, SONRA STM kopar → pencere açık ve basılabilir ACİL DURDUR KALIR", async () => {
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.queryByTestId("kabin-servisi")).not.toBeNull();
  mockSnap = MANUEL;
  e.rerender(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  mockSnap = KOPUK;
  mockBelirsiz = true;
  e.rerender(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  expect(e.queryByTestId("kabin-servisi")).not.toBeNull();
  expect(e.queryByTestId("acil-durdur-cubugu")).not.toBeNull();
  await act(async () => {
    fireEvent.press(e.getByTestId("acil-durdur-cubugu"));
  });
  expect(mockStop).toHaveBeenCalledTimes(1);
});

it("KARŞIT INC-B-30: hiç sürülmemiş makinede STM çevrimdışı (kilit yok) → 'Servis ›' ETKİN, pencere açılır", async () => {
  mockSnap = KOPUK;
  mockBelirsiz = false;
  const e = await kart();
  const ac = e.getByTestId("kabin-kalibrasyonu-gelismis-ac");
  expect(ac.props.accessibilityState?.disabled).toBe(false);
  fireEvent.press(ac);
  expect(e.queryByTestId("kabin-servisi")).not.toBeNull();
});
