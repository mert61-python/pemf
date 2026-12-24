// Author: mertaygn, cglrgrkn
/**
 * INC-B-23 (erken inceleme B:G5b-3b GUV-1 · PUI-1 · B-G5b-3b-1 · XS-4, Y660 — YÜKSEK, yayını tıkar; sahip "ACİL DURDUR her zaman görünür",
 * Y221). ÖLÇÜLEN (yayin a1a74916 = b:G5b-3b): f1cfddec'in iki yeni tam ekran RN Modal'ı (Kabin servisi, Kurulum sihirbazı) AI Pro DIŞI
 * sürüşte (Manuel / Otomatik / başka istemci / geliştirici modülü) açılabiliyordu — kart kilidi yalnız AI Pro'nun kendi sürüşüne bakıyor;
 * native'de RN Modal ayrı penceredir, kabuğun kayan ACİL DURDUR'unu ve Kontrol'ün yapışkan düğmesini ÖRTER; sihirbaz perdesi dokunuşu
 * yutuyordu (çıkış yalnız ✕ / Bitir / geri tuşu).
 * SÖZLEŞME (native): donanım sürülürken / durumu belirsizken (bobin çalışıyor · seans · STM koptu · modül sürüyor · teyitsiz durdurma)
 * 'Servis ›' ve 'Kabini hazırla' PASİF + neden GÖRÜNÜR; pencere açıkken sürüş BAŞLARSA pencere KAPANIR (Modal'ın üstüne ACİL DURDUR
 * konamaz — kabuğunki görünür kalır). Sihirbaz perdesine dokunuş pencereyi kapatır. Web kolu: `….web.test.tsx` (pencere açık kalır,
 * KENDİ ACİL DURDUR'unu çizer).
 */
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
// INC-B-30: STM belirsizliği sağlayıcının UYGULAMA BOYU kilidinden (`donanimBelirsiz`) okunur — sahte sağlayıcı onu da verir.
let mockBelirsiz = false;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap, donanimBelirsiz: mockBelirsiz }) }));
let mockModul = false;
jest.mock("@/services/moduller", () => ({ useModulSuruyor: () => mockModul }));
jest.mock("@/services/emergencyStop", () => ({ performEmergencyStop: jest.fn(async () => ({ confirmed: true })) }));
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
const NEDEN = "Bobinler sürülürken kabin servisi ve kurulum açılmaz — önce sürüşü durdurun (ACİL DURDUR her zaman kullanılabilir)."; // INC-B-32 MET-2 (TR DEĞİŞTİ)

beforeEach(() => {
  mockSnap = BOSTA;
  mockBelirsiz = false;
  mockModul = false;
  mockGet.mockReset().mockResolvedValue(HAZIR);
});

async function kart() {
  const e = render(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
  return e;
}
const yeniden = async (e: ReturnType<typeof render>) => {
  e.rerender(<KabinKalibrasyonuKarti model="petri" />);
  await act(async () => {});
};
const pasif = (e: ReturnType<typeof render>, id: string) => e.getByTestId(id).props.accessibilityState?.disabled === true;

it("KRİTİK INC-B-23: Manuel sürüş (bobin çalışıyor, AI Pro DIŞI) varken 'Servis ›' PASİF + neden görünür; basınca pencere AÇILMAZ", async () => {
  mockSnap = MANUEL;
  const e = await kart();
  expect(pasif(e, "kabin-kalibrasyonu-gelismis-ac")).toBe(true);
  expect(e.queryByTestId("kabin-kalibrasyonu-surus-engeli")?.props.children).toBe(NEDEN);
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
});

it("KRİTİK INC-B-23: kurulmamış kabinde sürüş varken 'Kabini hazırla' PASİF; sihirbaz AÇILMAZ", async () => {
  mockGet.mockResolvedValue(YOK);
  mockSnap = { ...BOSTA, activeTreatment: { isActive: true } }; // seans sürüyor (bobin satırı henüz gelmemiş olsa da)
  const e = await kart();
  expect(pasif(e, "kabin-kurulum-ac")).toBe(true);
  expect(e.queryByTestId("kabin-kalibrasyonu-surus-engeli")).not.toBeNull();
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  expect(e.queryByTestId("kabin-kurulum")).toBeNull();
});

it("KRİTİK INC-B-23 (sıra): Servis AÇIKKEN sürüş başlarsa (native) pencere KAPANIR — Modal ACİL DURDUR'u örtmez", async () => {
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.getByTestId("kabin-servisi")).toBeTruthy();
  mockSnap = MANUEL;
  await yeniden(e);
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
  // sürüş bitince pencere KENDİLİĞİNDEN yeniden açılmaz (kapandı, gizlenmedi)
  mockSnap = BOSTA;
  await yeniden(e);
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
  expect(pasif(e, "kabin-kalibrasyonu-gelismis-ac")).toBe(false);
});

it("KRİTİK INC-B-23 (sıra): kurulum sihirbazı AÇIKKEN sürüş başlarsa (native) sihirbaz KAPANIR", async () => {
  mockGet.mockResolvedValue(YOK);
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  expect(e.getByTestId("kabin-kurulum")).toBeTruthy();
  mockSnap = MANUEL;
  await yeniden(e);
  expect(e.queryByTestId("kabin-kurulum")).toBeNull();
});

it("KRİTİK INC-B-23: STM koptuktan sonra (bobin durumu BİLİNMİYOR) 'Servis ›' PASİF kalır", async () => {
  mockSnap = MANUEL;
  const e = await kart();
  mockSnap = { stm: "offline", coils: [{ id: 1, running: false }], activeTreatment: { isActive: false } };
  mockBelirsiz = true; // sağlayıcı sürüşü gördü, STM koptu → durum BİLİNMİYOR
  await yeniden(e);
  expect(pasif(e, "kabin-kalibrasyonu-gelismis-ac")).toBe(true);
  expect(e.queryByTestId("kabin-kalibrasyonu-surus-engeli")).not.toBeNull();
});

it("KRİTİK INC-B-23: geliştirici modülü sürerken ve teyitsiz durdurmadan sonra 'Servis ›' PASİF", async () => {
  mockModul = true;
  const e = await kart();
  expect(pasif(e, "kabin-kalibrasyonu-gelismis-ac")).toBe(true);
  mockModul = false;
  mockSnap = { ...BOSTA, estopTeyit: { teyitli: false, calisiyordu: true } };
  await yeniden(e);
  expect(pasif(e, "kabin-kalibrasyonu-gelismis-ac")).toBe(true);
  // KARŞIT (Y227): boştayken verilen teyitsiz durdurma engellemez
  mockSnap = { ...BOSTA, estopTeyit: { teyitli: false, calisiyordu: false } };
  await yeniden(e);
  expect(pasif(e, "kabin-kalibrasyonu-gelismis-ac")).toBe(false);
  expect(e.queryByTestId("kabin-kalibrasyonu-surus-engeli")).toBeNull();
});

it("KARŞIT INC-B-23: boştayken 'Servis ›' ve 'Kabini hazırla' etkin, neden satırı YOK", async () => {
  const e = await kart();
  expect(pasif(e, "kabin-kalibrasyonu-gelismis-ac")).toBe(false);
  expect(e.queryByTestId("kabin-kalibrasyonu-surus-engeli")).toBeNull();
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.getByTestId("kabin-servisi")).toBeTruthy();
  // boşta pencerenin kendi ACİL DURDUR'u çizilmez (gürültü yok)
  expect(e.queryByTestId("acil-durdur-cubugu")).toBeNull();
});

it("INC-B-23: sihirbaz perdesine dokunuş pencereyi kapatır (dokunuş yutulmaz) ve durumu yeniden okur", async () => {
  mockGet.mockResolvedValue(YOK);
  const e = await kart();
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  const okuma = mockGet.mock.calls.length;
  await act(async () => {
    fireEvent.press(e.getByTestId("kabin-kurulum-perde"));
  });
  expect(e.queryByTestId("kabin-kurulum")).toBeNull();
  expect(mockGet.mock.calls.length).toBeGreaterThan(okuma);
});

describe("INC-B-23 pencere kabuğu (üst bileşen kapatmasa da)", () => {
  // usePencereSurusKorumasi sözleşmesi: native'de sürüşte pencere ÇİZİLMEZ ve kapatma istenir — üst bileşenin onKapat'ı durumu
  // hemen düşürmese de Modal ACİL DURDUR'u bir an bile örtmez.
  const { KabinServisi } = jest.requireActual("@/components/domain/KabinServisi");
  const { KabinKurulumSihirbazi } = jest.requireActual("@/components/domain/KabinKurulumSihirbazi");
  const { Text } = jest.requireActual("react-native");
  const ADIM = [{ anahtar: "kamera", baslik: "Kamera", aciklama: "a" }];

  it("KRİTİK: sürüş varken Kabin servisi ÇİZİLMEZ ve kapatma istenir", async () => {
    mockSnap = MANUEL;
    const kapat = jest.fn();
    const e = render(<KabinServisi visible onKapat={kapat}><Text>icerik</Text></KabinServisi>);
    await act(async () => {});
    expect(e.queryByTestId("kabin-servisi")).toBeNull();
    expect(kapat).toHaveBeenCalled();
  });

  it("KRİTİK: sürüş varken kurulum sihirbazı ÇİZİLMEZ ve kapatma istenir; boştayken çizilir", async () => {
    mockSnap = MANUEL;
    const kapat = jest.fn();
    const e = render(<KabinKurulumSihirbazi visible adimlar={ADIM} onKapat={kapat} />);
    await act(async () => {});
    expect(e.queryByTestId("kabin-kurulum")).toBeNull();
    expect(kapat).toHaveBeenCalled();
    mockSnap = BOSTA;
    const k2 = jest.fn();
    const f = render(<KabinKurulumSihirbazi visible adimlar={ADIM} onKapat={k2} />);
    await act(async () => {});
    expect(f.queryByTestId("kabin-kurulum")).not.toBeNull();
    expect(k2).not.toHaveBeenCalled();
  });
});
