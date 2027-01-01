// Author: mertaygn, cglrgrkn
/**
 * GK6 (B4) — kabin boşken hazırlık listesi "✓ Petri plakası görünüyor · Hedefin kabindeki yeri doğrulanamadı" diyordu; üstündeki uyarı "Plaka
 * bulunamadı", altındaki kart "8 / 9 görünüyor · konum hazır". SÖZLEŞME: her uyarı kendi satırına yazılır (plaka → plaka, konum → konum).
 * YALNIZ gösterim: öneri, onay ve başlatma uyarı yokken neyse odur. Gerçek: panel ve liste. Sahte: ağ, canlı kare, kart bileşenleri.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown>;
let mockKare: Record<string, unknown> | undefined;
const mockPost = jest.fn(async (yol: string): Promise<unknown> =>
  yol === "/ai/pro/propose"
    ? {
        proposalId: "p-1", meta: {}, expiresAt: 0,
        specs: { organ_id: 11, duration_minutes: 20, coil_ids: [1, 2, 3, 4, 5, 6, 7], D: [0.2, 0, 0, 0, 0, 0, 0], P: [0, 0, 0, 0, 0, 0, 0], e_field: 0, model: "petri", target_label: "Kuyu C6",
          odak: { kip: "KUYUCUK", doz_mT: 0.6, beklenen_mT: 0.6, tavan_mT: 1.2, pay_yuzde: 5, kuyular: [] } },
      }
    : { status: "success" });
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) => (yol === "/ai/hazirlik" ? { moduller: ["em_fantom", "em_petri", "petri_yolo"].map((modul) => ({ modul, hazir: true })) } : mockDurum)),
  apiPost: (yol: string) => mockPost(yol),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({ serviceConfig: { apiBaseUrl: "http://127.0.0.1:9/api" }, getClientInstanceId: jest.fn(async () => "web-id") }));
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockKare, aiVisionFresh: !!mockKare }) }));
jest.mock("@/components/domain/CabinCameraCard", () => ({ CabinCameraCard: () => null }));
jest.mock("@/components/domain/CabinCalibrationCard", () => ({ CabinCalibrationCard: () => null }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: true }, jest.fn()] }));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { textOf } from "@/components/ui/__tests__/textOf";
import i18n from "@/i18n";
import { AiProPanel } from "../AiProPanel";

const PLAKA_YOK = "Plaka bulunamadı ya da doğrulanamadı: 3 kuyu görüldü.";
/** Sunucunun bütün fiziksel neden kodları (`pemf_gate.FIZIKSEL`) ve yazıldıkları satır. */
const KONUM_KODLARI = ["kalibrasyon_yok", "kalibrasyon_bozuk", "kalibrasyon_kamera_farkli", "kamera_oynamis"];
const ORNEK_KODLARI = ["kuyu_araligi_sapti", "fantom_ayari_yok", "fantom_boyu_farkli", "fantom_degil", "kor_bolge_on", "kor_bolge_arka", "kor_bolge_sol", "kor_bolge_sag"];

const satirlar = () =>
  ["kamera", "konum", "ozne"].map((ad) =>
    ["done", "pending", "blocked"].flatMap((d) => {
      const satir = screen.queryByTestId(`aipro-hazirlik-ilerleme-${ad}-${d}`);
      return satir ? [`${d}: ${textOf(satir)}`] : [];
    }).join(" + "),
  );
const saniye = async (n: number) => { for (let i = 0; i < n; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); }); };
const durum = async (ek: Record<string, unknown>) => { mockDurum = { ...mockDurum, ...ek }; await saniye(4); };
async function hazirlik(model: "petri" | "fantom") {
  render(<AiProPanel patientName="Örnek-1" secilebilirModeller={[model]} kullaniciKipi="researcher" />);
  await saniye(3);
  await act(async () => { fireEvent.press(screen.getByLabelText("AI Pro otonom seansı başlat")); });
  mockKare = { imageBase64: "QUJD", detected: false, reliability: 0 };
  await durum({ hazirlikActive: true, model, method: "sabit_duzlem", subjectDetected: true });
}

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockKare = undefined;
  mockPost.mockClear();
});
afterEach(async () => {
  jest.useRealTimers();
  await i18n.changeLanguage("tr");
});

it("KRİTİK GEÇ GELEN VERİ: plaka uyarısı sonradan gelince yalnız plaka satırına yazılır; kalkınca satır döner", async () => {
  await hazirlik("petri");
  const temiz = ["done: Kamera açık", "done: Hedefin kabindeki yeri ölçüldü", "done: Petri plakası görünüyor"];
  expect(satirlar()).toEqual(temiz);
  await durum({ kapiUyari: PLAKA_YOK });
  expect(satirlar()).toEqual(["done: Kamera açık", "done: Hedefin kabindeki yeri ölçüldü", "blocked: Petri plakası doğrulanamadı"]);
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(satirlar()[2]).toBe("blocked: Well plate not verified");
  await act(async () => { await i18n.changeLanguage("tr"); });
  await durum({ kapiUyari: "" });
  expect(satirlar()).toEqual(temiz);
});

/** Hazırlık başlığının altındaki "Konum ölçülüyor". */
const olculuyorDiyor = () => screen.queryByText("Konum ölçülüyor") !== null;

it("KRİTİK GEÇ GELEN VERİ (B23): plaka yokken konum 'ölçülüyor'da kalmaz, plakayı beklediğini söyler; plaka gelince ölçülür, sonra ölçüldü", async () => {
  await hazirlik("petri");
  await durum({ method: "", subjectDetected: false });
  expect(satirlar()).toEqual(["done: Kamera açık", "pending: Hedefin kabindeki yeri, petri plakası görününce ölçülür", "pending: Petri plakası aranıyor"]);
  expect(olculuyorDiyor()).toBe(false);
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(satirlar()[1]).toBe("pending: The target's place in the cabin is measured once the well plate is visible");
  await act(async () => { await i18n.changeLanguage("tr"); });
  await durum({ subjectDetected: true });
  expect(satirlar().slice(1)).toEqual(["pending: Hedefin kabindeki yeri ölçülüyor", "done: Petri plakası görünüyor"]);
  expect(olculuyorDiyor()).toBe(true);
  await durum({ method: "sabit_duzlem" });
  expect(satirlar()[1]).toBe("done: Hedefin kabindeki yeri ölçüldü");
});

it("plaka uyarısı varken konum yöntemi henüz bilinmiyorsa konum satırı plakayı beklediğini söyler", async () => {
  await hazirlik("petri");
  await durum({ kapiUyari: PLAKA_YOK, method: "", subjectDetected: false });
  expect(satirlar()).toEqual(["done: Kamera açık", "pending: Hedefin kabindeki yeri, petri plakası görününce ölçülür", "blocked: Petri plakası doğrulanamadı"]);
});

it("KRİTİK SIRA (B22): karanlıkta başlatılan ikinci hazırlık önceki hazırlığın konumunu 'ölçüldü' diye yazmaz; plaka görününce yazar", async () => {
  await hazirlik("petri");
  expect(satirlar()[1]).toBe("done: Hedefin kabindeki yeri ölçüldü");
  await act(async () => { fireEvent.press(screen.getByTestId("ai-pro-hazirlik-durdur")); });
  // Sunucu yeni hazırlıkta konum yöntemini boşaltır, ama ölçülmeyen (karanlık) ilk karede sağlayıcının ESKİ yöntemi geri gelir.
  await durum({ hazirlikActive: false, method: "", subjectDetected: false });
  await act(async () => { fireEvent.press(screen.getByLabelText("AI Pro otonom seansı başlat")); });
  await durum({ hazirlikActive: true, method: "sabit_duzlem", kapiUyari: "Görüntü çok karanlık." });
  expect(satirlar().slice(1)).toEqual(["pending: Hedefin kabindeki yeri, petri plakası görününce ölçülür", "blocked: Petri plakası doğrulanamadı"]);
  await durum({ kapiUyari: "", subjectDetected: true });
  expect(satirlar().slice(1)).toEqual(["done: Hedefin kabindeki yeri ölçüldü", "done: Petri plakası görünüyor"]);
});

it.each(KONUM_KODLARI)("KRİTİK: %s yalnız kabin konumu satırına yazılır", async (kod) => {
  await hazirlik("petri");
  await durum({ kapiEylem: "Kamera oynamış olabilir.", kapiEylemKodu: kod });
  expect(satirlar()).toEqual(["done: Kamera açık", "blocked: Hedefin kabindeki yeri doğrulanamadı", "done: Petri plakası görünüyor"]);
});

it.each(ORNEK_KODLARI)("KRİTİK: %s yalnız örnek satırına yazılır", async (kod) => {
  await hazirlik("fantom");
  await durum({ kapiEylem: "Örneği arkaya kaydırın.", kapiEylemKodu: kod });
  expect(satirlar()).toEqual(["done: Kamera açık", "done: Hedefin kabindeki yeri ölçüldü", "blocked: Fantom doğrulanamadı"]);
});

it("KRİTİK GEÇ GELEN VERİ: kodu bilinmeyen neden konuma yazılır; kod sonradan gelince kendi satırına geçer", async () => {
  await hazirlik("fantom");
  await durum({ kapiEylem: "Örneği arkaya kaydırın." });
  expect(satirlar()[1]).toBe("blocked: Hedefin kabindeki yeri doğrulanamadı");
  await durum({ kapiEylemKodu: "kor_bolge_on" });
  expect(satirlar().slice(1)).toEqual(["done: Hedefin kabindeki yeri ölçüldü", "blocked: Fantom doğrulanamadı"]);
});

it("iki uyarı birden varsa iki satır da uyarır; neden kalktıysa kalan kod satırı bozmaz", async () => {
  await hazirlik("petri");
  await durum({ kapiEylem: "Kamera oynamış olabilir.", kapiEylemKodu: "kamera_oynamis", kapiUyari: PLAKA_YOK });
  expect(satirlar().slice(1)).toEqual(["blocked: Hedefin kabindeki yeri doğrulanamadı", "blocked: Petri plakası doğrulanamadı"]);
  mockKare = { ...mockKare, method: "sabit_duzlem", kapiEylem: "" }; // canlı kare durumdan yeni: neden kalktı, kod bir okuma geriden gelir
  await durum({ kapiEylem: "Örneği arkaya kaydırın.", kapiEylemKodu: "kor_bolge_on", kapiUyari: "" });
  expect(satirlar().slice(1)).toEqual(["done: Hedefin kabindeki yeri ölçüldü", "done: Petri plakası görünüyor"]);
});

describe("KRİTİK YALNIZ GÖSTERİM: öneri, onay ve başlatma uyarıdan etkilenmez", () => {
  const UYARILAR = [
    ["uyarı yok", {}],
    ["plaka uyarısı", { kapiUyari: PLAKA_YOK }],
    ["konum nedeni", { kapiEylem: "Kamera oynamış olabilir.", kapiEylemKodu: "kamera_oynamis" }],
    ["örnek nedeni", { kapiEylem: "Örneği arkaya kaydırın.", kapiEylemKodu: "kor_bolge_on" }],
  ] as const;
  const istekler = () => mockPost.mock.calls.map((c) => c[0]);

  it.each(UYARILAR)("%s: konum bulunmadıkça öneri istenmez, hazırlık durdurulabilir", async (_ad, ek) => {
    await hazirlik("petri");
    await durum(ek);
    await saniye(8);
    expect(istekler()).toEqual(["/ai/pro/hazirlik/baslat"]);
    expect(screen.queryByTestId("ai-onay-onayla")).toBeNull();
    expect(screen.queryByLabelText("AI Pro otonom seansı başlat")).toBeNull();
    await act(async () => { fireEvent.press(screen.getByTestId("ai-pro-hazirlik-durdur")); });
    expect(istekler()).toContain("/ai/pro/hazirlik/durdur");
  });

  it.each(UYARILAR)("%s: konum bulununca öneri istenir, onay sonrası seans başlar", async (_ad, ek) => {
    await hazirlik("petri");
    await durum({ ...ek, localized: true });
    expect(istekler()).toEqual(["/ai/pro/hazirlik/baslat", "/ai/pro/propose", "/ai/pro/hazirlik/durdur"]);
    await act(async () => { fireEvent.press(screen.getByTestId("ai-onay-onayla")); });
    await saniye(1);
    expect(istekler().slice(3)).toEqual(["/ai/pro/approve", "/ai/pro/start"]);
  });
});
