// Author: mertaygn, cglrgrkn
/**
 * TE-4 · Y521 (tezgâh 15-12: plaka örtülünce / kamera USB'si çekilince duran AI Pro sürüşü, kaynak dönünce KENDİLİĞİNDEN sürdü — iki kez
 * sahibin eli kabindeyken). 2.4.2: sunucu sürüşü "kayıp nedeniyle duraklatıldı" hâlinde tutar (`/ai/pro/status` → `kayipDuraklatma`);
 * panel NEDEN + açıklama + "Sürdür" (operatör onayı → `/ai/pro/surdur`) + "Bitir" (= Durdur, kilitlenmez) gösterir.
 * GEÇ GELEN VERİ: duraklatma seans sürerken SONRADAN gelir ve Sürdür'le kalkar — kutu her status okumasında yeniden hesaplanır.
 * Düzen `AiProPanel.ODD_B1.fixedSampleReason.web.test.tsx` ile aynı (web, seans benimsenmiş).
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
let mockV: Record<string, unknown> | undefined;
let mockPostYaniti: unknown = { status: "success" };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: jest.fn(async () => mockPostYaniti),
  authHeaders: jest.fn(() => ({})),
  platformAlert: jest.fn(),
  platformConfirm: jest.fn(async () => true),
  AI_TIMEOUT_MS: 120000,
}));
jest.mock("@/services/config", () => ({
  serviceConfig: { apiBaseUrl: "http://127.0.0.1:8000/api" },
  getClientInstanceId: jest.fn(async () => "web-id"),
}));
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockV, aiVisionFresh: true }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({
  useOperator: () => ({ operatorEmail: "a@x.com" }),
  useOperatorOptional: () => ({ operatorEmail: "a@x.com" }),
}));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";

import i18n from "@/i18n";
import { apiPost, platformAlert } from "@/services/apiClient";

import { AiProPanel } from "../AiProPanel";

const SEANS = { active: true, ownerClientId: "web-id", model: "petri", organId: 11 };

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { ...SEANS };
  mockV = undefined;
  mockPostYaniti = { status: "success" };
  (apiPost as jest.Mock).mockClear();
  (platformAlert as jest.Mock).mockClear();
});
afterEach(async () => {
  jest.useRealTimers();
  await i18n.changeLanguage("tr");
});

async function ilerle(sn: number) {
  for (let i = 0; i < sn; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
}
async function seansPaneli() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await ilerle(6);
  expect(u.queryByLabelText("AI Pro otonom deneyi durdur")).toBeTruthy(); // ön-doğrulama: seans sürüyor
  return u;
}

it("KRİTİK TE-4: duraklatma seans sürerken SONRADAN gelir → neden + açıklama + Sürdür + Bitir (alert); Sürdür → /ai/pro/surdur, kutu kalkar", async () => {
  const u = await seansPaneli();
  expect(u.queryByTestId("aipro-kayip-duraklatildi")).toBeNull();
  // GEÇ GELEN VERİ: duraklatma bir sonraki status okumasında gelir → kutu YENİDEN hesaplanır (yeniden çizme silinince KIRMIZI).
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "hedef" } };
  await ilerle(3);
  const kutu = u.getByTestId("aipro-kayip-duraklatildi");
  expect(kutu.props.accessibilityRole).toBe("alert");
  expect(u.getByText("Sürüş duraklatıldı — hedef görülmedi")).toBeTruthy();
  expect(u.getByText(i18n.t("ai.pro.kayip.aciklamaArastirma"))).toBeTruthy();
  expect(i18n.t("ai.pro.kayip.aciklamaArastirma")).toContain("kendiliğinden sürülmez");
  expect(u.getByLabelText("Sürüşü sürdür (onayınızla)")).toBeTruthy();
  expect(u.getByLabelText("Deneyi bitir")).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByTestId("aipro-kayip-surdur")); });
  expect(apiPost).toHaveBeenCalledWith("/ai/pro/surdur", { onay: true, client_id: "web-id" }, null);
  expect(u.queryByTestId("aipro-kayip-duraklatildi")).toBeNull();
  expect(platformAlert).not.toHaveBeenCalled();
  // Sunucu duraklatmayı kaldırdı → sonraki okumalarda da kutu YOK.
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: false, neden: "" } };
  await ilerle(3);
  expect(u.queryByTestId("aipro-kayip-duraklatildi")).toBeNull();
});

it("KRİTİK TE-4: Sürdür reddedilirse (yanıt yok / hata) kutu KALIR ve operatöre söylenir", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "kamera" } };
  const u = await seansPaneli();
  expect(u.getByText("Sürüş duraklatıldı — kabin kamerası görüntü vermedi")).toBeTruthy();
  mockPostYaniti = null;
  await act(async () => { fireEvent.press(u.getByTestId("aipro-kayip-surdur")); });
  expect(platformAlert).toHaveBeenCalledWith(i18n.t("ai.pro.uyari.surdurulemedi"), i18n.t("ai.pro.uyari.surdurulemediGovde"));
  expect(u.getByTestId("aipro-kayip-duraklatildi")).toBeTruthy();
  mockPostYaniti = { status: "error" };
  await ilerle(1); // hızlı çift dokunuş tek sayılır; ikinci deneme sonra
  await act(async () => { fireEvent.press(u.getByTestId("aipro-kayip-surdur")); });
  expect(platformAlert).toHaveBeenCalledTimes(2);
  expect(u.getByTestId("aipro-kayip-duraklatildi")).toBeTruthy();
});

it("KRİTİK (Y861): durdurma sunucuya ulaşmadıysa araştırmada «deney» diyen uyarı ACİL DURDUR'a yönlendirir", async () => {
  const u = await seansPaneli();
  mockPostYaniti = null;
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom deneyi durdur")); });
  await ilerle(1);
  expect(platformAlert).toHaveBeenLastCalledWith("Durdurulamadı",
    "Otonom deney durdurma komutu sunucuya ulaşmadı. Bağlantıyı kontrol edip tekrar deneyin; sorun sürerse ACİL DURDUR kullanın.", { guvenlik: true });
});

it("KRİTİK (Y861): veterinerde kutu «seans» der: hedef kaybı, yavaş ölçüm ve başka cihazın seansı; Bitir'in adı «Seansı bitir»", async () => {
  const cat = (neden: string, ownerClientId = "web-id") => ({ active: true, model: "kedi", organId: 1, ownerClientId, kayipDuraklatma: { aktif: true, neden } });
  mockDurum = cat("hedef");
  const u = render(<AiProPanel patientName="Pamuk" secilebilirModeller={["kedi"]} kullaniciKipi="veterinarian" />);
  await ilerle(6);
  const box = (end: RegExp) => within(u.getByTestId("aipro-kayip-duraklatildi")).getByText(end);
  expect(box(/kendiliğinden sürülmez.*seansı bitirmek için Bitir\.$/)).toBeTruthy();
  expect(u.getByLabelText("Seansı bitir")).toBeTruthy();
  mockDurum = cat("yavas");
  await ilerle(3);
  expect(box(/^Açık başka programları kapatın\..*seansı bitirmek için Bitir/)).toBeTruthy();
  mockDurum = cat("yavas", "telefon-id");
  await ilerle(3);
  expect(box(/^Bu seansı başka bir cihaz başlattı/)).toBeTruthy();
});

it("KRİTİK TE-4: Bitir = Durdur (`/ai/pro/stop`, durdurma kipi) — kilitlenmez", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "plaka" } };
  const u = await seansPaneli();
  expect(u.getByTestId("aipro-kayip-bitir").props.accessibilityState?.disabled).toBeFalsy();
  await act(async () => { fireEvent.press(u.getByTestId("aipro-kayip-bitir")); });
  expect(apiPost).toHaveBeenCalledWith("/ai/pro/stop", {}, null, { durdurma: true });
});

it("TE-4: sabit numunede sunucunun ayrıntılı nedeni kutunun İÇİNDE; eski şerit ayrıca çizilmez; EN katalog", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "plaka" } };
  mockV = { detected: false, surusDurduNeden: "Plaka 8 sn boyunca doğrulanamadı — …" };
  const u = await seansPaneli();
  expect(u.getByText("Sürüş duraklatıldı — plaka doğrulanamadı")).toBeTruthy();
  expect(u.getByTestId("aipro-kayip-ayrinti")).toBeTruthy();
  expect(u.getByText("Plaka 8 sn boyunca doğrulanamadı — …")).toBeTruthy();
  expect(u.queryByTestId("aipro-surus-durdu-neden")).toBeNull();
  await act(async () => { await i18n.changeLanguage("en"); });
  expect(u.getByText("Driving paused — the plate could not be verified")).toBeTruthy();
  expect(i18n.t("ai.pro.kayip.aciklamaArastirma")).toContain("not driven automatically");
  expect(u.getByText(i18n.t("ai.pro.kayip.aciklamaArastirma"))).toBeTruthy();
  expect(u.getByText("Resume")).toBeTruthy();
  expect(u.getByText("End")).toBeTruthy();
  expect(u.getByLabelText("Resume driving (operator approval)")).toBeTruthy();
});

it("TE-4: bilinmeyen neden kodu genel metne düşer; Sürdür sürerken (busy) Sürdür pasif", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true, neden: "yeni-kod" } };
  let bitir: (v: unknown) => void = () => {};
  (apiPost as jest.Mock).mockImplementationOnce(() => new Promise((r) => { bitir = r; }));
  const u = await seansPaneli();
  expect(u.getByText("Sürüş duraklatıldı — hedef ya da kamera kaybı")).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByTestId("aipro-kayip-surdur")); });
  expect(u.getByTestId("aipro-kayip-surdur").props.accessibilityState?.disabled).toBe(true);
  expect(u.getByTestId("aipro-kayip-bitir").props.accessibilityState?.disabled).toBeFalsy();
  await act(async () => { bitir({ status: "success" }); await Promise.resolve(); });
  expect(u.queryByTestId("aipro-kayip-duraklatildi")).toBeNull();
});

it("TE-4: neden kodu YOKSA (aktif ama neden alanı boş) kutu yine çizilir, genel neden metniyle", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: true } };
  const u = await seansPaneli();
  expect(u.getByText("Sürüş duraklatıldı — hedef ya da kamera kaybı")).toBeTruthy();
  expect(u.getByTestId("aipro-kayip-surdur")).toBeTruthy();
});

it("KARŞIT TE-4: seans yokken ya da alan yokken (eski backend) kutu YOK; eski backend'in neden şeridi AYNEN", async () => {
  mockDurum = { ...SEANS, kayipDuraklatma: { aktif: false, neden: "" } };
  mockV = { detected: false, surusDurduNeden: "eski neden" };
  const u = await seansPaneli();
  expect(u.queryByTestId("aipro-kayip-duraklatildi")).toBeNull();
  expect(u.getByTestId("aipro-surus-durdu-neden")).toBeTruthy();
  mockDurum = { active: false, kayipDuraklatma: { aktif: true, neden: "hedef" } };
  await ilerle(3);
  expect(u.queryByTestId("aipro-kayip-duraklatildi")).toBeNull();
  mockDurum = { ...SEANS };
  await ilerle(3);
  expect(u.queryByTestId("aipro-kayip-duraklatildi")).toBeNull();
});

it("KRİTİK SIRA (2.4.5 #15): seansı başka cihaz başlattıysa Sürdür yok, nereden sürdürüleceği yazar; Bitir kalır. Sahiplik sonradan gelince Sürdür döner", async () => {
  const kayip = { active: true, model: "petri", organId: 11, kayipDuraklatma: { aktif: true, neden: "yavas" } };
  mockDurum = { ...kayip, ownerClientId: "telefon-id" };
  const u = await seansPaneli();
  expect(u.queryByTestId("aipro-kayip-surdur")).toBeNull();
  expect(u.getByText(i18n.t("ai.pro.kayip.baskaCihazArastirma"))).toBeTruthy();
  await act(async () => { fireEvent.press(u.getByTestId("aipro-kayip-bitir")); });
  expect(apiPost).toHaveBeenCalledWith("/ai/pro/stop", {}, null, { durdurma: true });
  mockDurum = { ...kayip, ownerClientId: "web-id" };
  await ilerle(3);
  expect(u.getByTestId("aipro-kayip-surdur")).toBeTruthy();
  expect(u.queryByText(i18n.t("ai.pro.kayip.baskaCihazArastirma"))).toBeNull();
  // Sahibi bilinmeyen seansı (boş kimlik, eski sunucu) sunucu herkese sürdürtür → düğme kalır.
  for (const ownerClientId of ["", undefined]) {
    mockDurum = { ...kayip, ownerClientId };
    await ilerle(3);
    expect([ownerClientId, u.queryAllByTestId("aipro-kayip-surdur").length]).toEqual([ownerClientId, 1]);
  }
});
