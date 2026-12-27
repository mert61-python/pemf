// Author: mertaygn, cglrgrkn
/**
 * INC-B-31 I18N-1 (erken inceleme B:G5b-3c, Y670 — DÜŞÜK) + INC-B-32 MET-2 (Y675). ÖLÇÜLEN (yayin 464f3193): `useKabinSurusu`'nun DÖRT
 * kolunun hepsi (bobin / seans sürülüyor · STM bağlantısı belirsiz · modül sürüşü · teyitsiz durdurma) aynı cümleyi söylüyordu "… önce
 * sürüşü durdurun" — STM koptuğunda ya da durdurma teyit beklerken çare durdurmak DEĞİL (operatör zaten durdurmuş olabilir); web'de açık
 * Servis penceresinin İÇİNDE "kabin servisi … açılmaz" yazıyordu; TR "ACİL DURDUR her zaman açık" (EN "always available").
 * SÖZLEŞME: neden başına doğru eylem (sürüş → durdurun · belirsiz → kart yeniden bağlanınca · teyitsiz → doğrulama gelince); açık pencerede
 * "bu penceredeki işlemler kilitli"; TR "her zaman kullanılabilir". Kilit koşulları AYNEN (INC-B-23 / 30 süitleri).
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

import i18n from "i18next";
const T = (k: string, o?: object): string => (i18n.t as unknown as (k: string, o?: object) => string)(k, o);
const KOSUYOR = { stm: "online", coils: [{ id: 1, running: true }], activeTreatment: { isActive: false } };
const TEYITSIZ = { stm: "online", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false }, estopTeyit: { teyitli: false, calisiyordu: true } };

async function kart() {
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  return e;
}
const engel = (e: ReturnType<typeof render>, id = "kabin-kalibrasyonu-surus-engeli") => String(e.getByTestId(id).props.children);

it("KRİTİK: bobinler sürülürken → 'önce sürüşü durdurun' + 'ACİL DURDUR her zaman kullanılabilir'", async () => {
  mockSnap = KOSUYOR;
  const e = await kart();
  expect(engel(e)).toBe(T("ai.kalibrasyon.servis.surusteKapali"));
  expect(engel(e)).toContain("her zaman kullanılabilir");
  expect(engel(e)).not.toContain("her zaman açık");
});

it("KRİTİK: STM bağlantısı belirsiz → çare 'kart yeniden bağlanınca' (durdurun DEĞİL)", async () => {
  mockSnap = KOPUK;
  mockBelirsiz = true;
  const e = await kart();
  expect(engel(e)).toBe(T("ai.kalibrasyon.servis.belirsizKapali"));
  expect(engel(e)).not.toContain("durdurun");
});

it("KRİTİK: durdurma teyit beklerken → çare 'doğrulama gelince' (durdurun DEĞİL)", async () => {
  mockSnap = TEYITSIZ;
  const e = await kart();
  expect(engel(e)).toBe(T("ai.kalibrasyon.servis.teyitsizKapali"));
  expect(engel(e)).not.toContain("durdurun");
});

it("KRİTİK (web): Servis AÇIKKEN sürüş başlar → pencerenin içinde yalnız gerçekten kilitli olan (kurulum sihirbazı) anılır (DA-17 GUV-1)", async () => {
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  mockSnap = KOSUYOR;
  e.rerender(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  expect(e.queryByTestId("kabin-servisi")).not.toBeNull();
  expect(engel(e, "kabin-servisi-surus-engeli")).toBe(T("ai.kalibrasyon.servis.pencereKilitli"));
  expect(T("ai.kalibrasyon.servis.pencereKilitli")).toMatch(/kurulum sihirbazı açılmaz/);
  expect(T("ai.kalibrasyon.servis.pencereKilitli")).not.toMatch(/penceredeki işlemler/);
  expect(e.getByTestId("kabin-kurulum-yeniden").props.accessibilityState).toMatchObject({ disabled: true });
});

it("TR ve EN: dört metin de ACİL DURDUR'un her zaman kullanılabilir olduğunu söyler", async () => {
  for (const k of ["surusteKapali", "belirsizKapali", "teyitsizKapali", "pencereKilitli"]) expect(T(`ai.kalibrasyon.servis.${k}`)).toContain("ACİL DURDUR her zaman kullanılabilir");
  await act(async () => { await i18n.changeLanguage("en"); });
  try {
    for (const k of ["surusteKapali", "belirsizKapali", "teyitsizKapali", "pencereKilitli"]) expect(T(`ai.kalibrasyon.servis.${k}`)).toContain("EMERGENCY STOP is always available");
  } finally {
    await act(async () => { await i18n.changeLanguage("tr"); });
  }
});
