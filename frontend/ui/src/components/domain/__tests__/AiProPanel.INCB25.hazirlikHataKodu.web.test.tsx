// Author: mertaygn, cglrgrkn
/**
 * INC-B-25 · DG-6 (erken inceleme B:G5b-3b G5b3b-DG-6, Y660 — DÜŞÜK). ÖLÇÜLEN (yayin a1a74916): `hazirlikHataKodu` yalnız sunucu durumundaki
 * hazırlık hatasında yazılıyor, hiç sıfırlanmıyordu → sonraki KAMERA DIŞI istemci hatası ("Hazırlık komutu sunucuya ulaşmadı",
 * `ai.pro.hata.hazirlikKomutu`) eski "kamera_…" koduyla birleşip kamera sorunu sayılıyor, kabin kamerası kartı gereksiz açılıyor ve kamera
 * yeniden kare verse de kapanmıyordu. SÖZLEŞME: hata METNİ her yazıldığında KODU da yazılır (istemci hatasında boş) — kod eski hataya ait kalmaz.
 * KARŞIT: sunucunun kamera hatası (INC-B-18) AYNEN karta sorun gönderir.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
const mockPost = jest.fn(async (_yol: string, _g?: unknown): Promise<unknown> => ({ status: "success" }));
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: (...a: unknown[]) => (mockPost as unknown as (...b: unknown[]) => unknown)(...a),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
let mockVision: Record<string, unknown> | undefined;
let mockWs = true;
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: mockWs, aiVisionData: mockVision, aiVisionFresh: !!mockVision }),
}));
let mockKalYok = false;
jest.mock("@/components/domain/KabinKalibrasyonuKarti", () => {
  const React3 = require("react");
  return {
    KabinKalibrasyonuKarti: ({ onKalibrasyonYok }: { onKalibrasyonYok?: (y: boolean) => void }) => {
      React3.useEffect(() => { onKalibrasyonYok?.(mockKalYok); });
      return null;
    },
  };
});
jest.mock("@/components/domain/KabinKamerasiKarti", () => {
  const { Text } = require("react-native");
  return { KabinKamerasiKarti: ({ sorun }: { sorun?: boolean }) => <Text testID="kamera-karti-sorun">{String(!!sorun)}</Text> };
});
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockPost.mockClear();
  mockPost.mockImplementation(async () => ({ status: "success" })); // testler kendi sahtesini kurar — öncekininki sızmaz
  mockVision = undefined;
  mockWs = true;
  mockKalYok = false;
});
afterEach(() => jest.useRealTimers());

async function ilerle(ms: number, adim = 3000) {
  for (let t = 0; t < ms; t += adim) await act(async () => { jest.advanceTimersByTime(adim); await Promise.resolve(); });
}
async function hazirlikta() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "petri" };
  await ilerle(3000);
  return u;
}
const metin = (u: ReturnType<typeof render>) => JSON.stringify(u.toJSON());


async function fantomHazirlik() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "fantom" };
  await ilerle(3000);
  return u;
}

const sorun = (u: ReturnType<typeof render>) => u.getByTestId("kamera-karti-sorun").props.children;

it("INC-B-25 DG-6 (sıra): kamera hatasından SONRA gelen istemci hatası kamera sorunu SAYILMAZ — kamera kare verince kart kalkar", async () => {
  const u = await fantomHazirlik();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  mockDurum = { active: false, localized: false, hazirlikActive: false, hazirlikHata: "Seçili kabin kamerası bağlı değil.", hazirlikHataKodu: "kamera_bulunamadi" };
  await ilerle(3000);
  expect(sorun(u)).toBe("true"); // KARŞIT: sunucunun kamera hatası AYNEN (INC-B-18)
  // kullanıcı yeniden başlatır; komut sunucuya ULAŞMAZ (istemci hatası — kamera değil)
  mockDurum = { active: false, localized: false, hazirlikActive: false };
  mockPost.mockImplementation(async (yol: string) => (yol === "/ai/pro/hazirlik/baslat" ? null : { status: "success" }));
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  await ilerle(3000);
  // komut gerçekten denendi ve ulaşmadı (ileti kare varken kamera kutusunda değil — kare yokken görünür)
  expect(mockPost.mock.calls.filter((c) => c[0] === "/ai/pro/hazirlik/baslat").length).toBe(2);
  // kamera yeniden kare verdi → kamera sorunu mandalı düşer; eski kod istemci hatasını kamera sorununa ÇEVİRMEZ
  mockVision = { imageBase64: "QkJD", detected: false, reliability: 0 };
  await ilerle(3000);
  expect(sorun(u)).toBe("false");
});

// INC-B-31 T2 (erken inceleme B:G5b-3c G5b-3c-T2, Y670 — DÜŞÜK): DG-6 sıfırlaması start() DIŞINDAKİ iki yeni deneme yolunda da (öneri
// penceresinin X'i → `hazirligiSurdur` · "Yeniden konumla" → `relocalize`) ölçülür — satır silinirse eski "kamera_…" kodu kalır, sonraki
// istemci hatası kamera sorunu sayılır ve kamera yeniden kare verse de kart kapanmaz.
it("INC-B-31 T2 (sıra, X → hazırlığı sürdür): öneri isteği uçuştayken kamera hatası gelir; X'teki istemci hatası kamera sorunu SAYILMAZ", async () => {
  let oneriCoz: (v: unknown) => void = () => {};
  mockPost.mockImplementation(async (yol: string) => {
    if (yol === "/ai/pro/propose") return new Promise((c) => { oneriCoz = c; });
    return { status: "success" };
  });
  const u = await hazirlikta();
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  mockDurum = { active: false, localized: true, hazirlikActive: true, model: "petri" };
  await ilerle(3000);
  expect(mockPost.mock.calls.filter((c) => c[0] === "/ai/pro/propose").length).toBe(1); // öneri isteği uçuşta
  // uçuştayken sunucu önizlemesi kamera hatasıyla öldü
  mockDurum = { active: false, localized: false, hazirlikActive: false, hazirlikHata: "Seçili kabin kamerası bağlı değil.", hazirlikHataKodu: "kamera_bulunamadi" };
  await ilerle(3000);
  expect(sorun(u)).toBe("true"); // KARŞIT: sunucunun kamera hatası AYNEN (INC-B-18)
  mockDurum = { active: false, localized: false, hazirlikActive: false };
  await act(async () => {
    oneriCoz({
      proposalId: "p-1",
      specs: { organ_id: 11, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0, 0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0, 0, 0],
        e_field: 0, model: "petri", target_label: "Kuyu C6",
        odak: { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] } },
      meta: {},
      expiresAt: 0,
    });
    await Promise.resolve();
  });
  await ilerle(1000, 500);
  expect(u.getByTestId("odak-ozeti")).toBeTruthy(); // geç gelen öneri penceresi açık
  // X → hazırlığı sürdür; komut sunucuya ULAŞMAZ (istemci hatası — kamera değil)
  mockPost.mockImplementation(async (yol: string) => (yol === "/ai/pro/hazirlik/baslat" ? null : { status: "success" }));
  const baslat0 = mockPost.mock.calls.filter((c) => c[0] === "/ai/pro/hazirlik/baslat").length;
  await act(async () => { fireEvent.press(u.getByLabelText("Kapat")); });
  await ilerle(3000);
  expect(mockPost.mock.calls.filter((c) => c[0] === "/ai/pro/hazirlik/baslat").length).toBe(baslat0 + 1);
  mockVision = { imageBase64: "QkJD", detected: false, reliability: 0 };
  await ilerle(3000);
  expect(sorun(u)).toBe("false");
});

it("INC-B-31 T2 (sıra, Yeniden konumla): kamera hatasından SONRA 'Yeniden konumla'nın istemci hatası kamera sorunu SAYILMAZ", async () => {
  const u = render(<AiProPanel patientName="Pati" secilebilirModeller={["kedi"]} kullaniciKipi="veterinarian" />);
  await ilerle(3000);
  // kedi ekranında "Yeniden konumla" hazırlığı (önizlemeyi) kendisi açar
  await act(async () => { fireEvent.press(u.getByLabelText("Hedef organı yeniden konumla")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "kedi" };
  await ilerle(3000);
  mockVision = { imageBase64: "QUJD", detected: false, reliability: 0 };
  mockDurum = { active: false, localized: false, hazirlikActive: false, hazirlikHata: "Seçili kabin kamerası bağlı değil.", hazirlikHataKodu: "kamera_bulunamadi" };
  await ilerle(3000);
  expect(sorun(u)).toBe("true");
  mockDurum = { active: false, localized: false, hazirlikActive: false };
  mockPost.mockImplementation(async (yol: string) => (yol === "/ai/pro/hazirlik/baslat" ? null : { status: "success" }));
  const baslat0 = mockPost.mock.calls.filter((c) => c[0] === "/ai/pro/hazirlik/baslat").length;
  await act(async () => { fireEvent.press(u.getByLabelText("Hedef organı yeniden konumla")); });
  await ilerle(3000);
  expect(mockPost.mock.calls.filter((c) => c[0] === "/ai/pro/hazirlik/baslat").length).toBe(baslat0 + 1);
  mockVision = { imageBase64: "QkJD", detected: false, reliability: 0 };
  await ilerle(3000);
  expect(sorun(u)).toBe("false");
});
