// Author: mertaygn, cglrgrkn
/**
 * INC-B-19 (erken inceleme B:G5b-3a — GY-1 / G5b3a-3 / PUI-03 / G5b3a-4 (1. liste), Y650) — "İşaretleri denetle ve sürdür" döngüsü ve ilerleme satırı:
 * (1) sunucu `gecerli` yanıtını `yazilamadi` (poz diske yazılamadı) ve bilinmeyen nedenlerde de verir; panel bunu başarı sayıp hazırlığı
 *     sürdürüyor, hazırlık aynı kilide dönüyordu → yalnız yazıldıysa ya da neden yok / "aday" iken sürer; yoksa sunucunun EYLEM metni yerinde;
 * (2) denetim (≤ 30 sn) sürerken hazırlık durmuştu ama model kartları ve "Hazırlığı Başlat" AÇIKTI (sürdürmeyle yarış) → kilitli (yalnız
 *     başlatma yönü — Y47);
 * (3) kapı kesiyorken (kamera oynamış) ilerleme satırı "✓ kabin konumu" diyordu → "◌".
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown> = { active: false, localized: false };
const mockCagri: { yol: string; govde: unknown }[] = [];
let mockIsaret: unknown = { status: "success", isaret: { gecerli: true, yazildi: true, eylem: null } };
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: jest.fn(async (yol: string, govde: unknown) => {
    mockCagri.push({ yol, govde });
    return yol === "/ai/pro/kalibrasyon/isaret" ? mockIsaret : { status: "success" };
  }),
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
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: undefined, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import i18n from "@/i18n";

import { colors } from "@/theme/tokens";

import { AiProPanel } from "../AiProPanel";

const HAZIRLIK = { active: false, hazirlikActive: true, model: "petri", localized: false, method: "sabit_duzlem" };
const KILIT = { ...HAZIRLIK, kapiEylem: "Kamera oynamış olabilir — …", kapiEylemKodu: "kamera_oynamis" };

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { ...HAZIRLIK };
  mockCagri.length = 0;
  mockIsaret = { status: "success", isaret: { gecerli: true, yazildi: true, eylem: null } };
});
afterEach(async () => {
  jest.useRealTimers();
  await i18n.changeLanguage("tr");
});

async function ilerle(sn: number) {
  for (let i = 0; i < sn; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
}
async function petriHazirlik() {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await act(async () => {});
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  { const b = u.queryByLabelText("AI Pro otonom deneyi başlat"); if (b) await act(async () => { fireEvent.press(b); }); } // UX-084: sunucu önizlemesi benimsendiyse ana düğme artık "Hazırlığı durdur" (yeniden başlatmaz)
  return u;
}

it("KRİTİK INC-B-19 (1): poz YAZILAMADI (gecerli + neden yazilamadi) → hazırlık SÜRMEZ, sunucunun eylemi görünür", async () => {
  mockIsaret = { isaret: { gecerli: true, yazildi: false, neden: "yazilamadi", eylem: "Kalibrasyon kaydedilemedi (OSError)." } };
  mockDurum = { ...KILIT };
  const u = await petriHazirlik();
  await ilerle(4);
  mockCagri.length = 0;
  await act(async () => { fireEvent.press(u.getByTestId("aipro-isaret-denetle")); await Promise.resolve(); });
  await ilerle(1);
  expect(mockCagri.map((c) => c.yol)).not.toContain("/ai/pro/hazirlik/baslat");
  expect(u.queryByText("Kalibrasyon kaydedilemedi (OSError).")).not.toBeNull();
});

it("INC-B-19 (1): 'aday' (tek uyumlu poz) → hazırlık sürer; bilinmeyen neden → sürmez, genel hata", async () => {
  mockIsaret = { isaret: { gecerli: true, yazildi: false, neden: "aday", eylem: null } };
  mockDurum = { ...KILIT };
  let u = await petriHazirlik();
  await ilerle(4);
  mockCagri.length = 0;
  await act(async () => { fireEvent.press(u.getByTestId("aipro-isaret-denetle")); await Promise.resolve(); });
  await ilerle(1);
  expect(mockCagri.map((c) => c.yol)).toContain("/ai/pro/hazirlik/baslat");
  u.unmount();
  mockIsaret = { isaret: { gecerli: true, yazildi: false, neden: "yeni_bir_neden", eylem: null } };
  mockDurum = { ...KILIT };
  u = await petriHazirlik();
  await ilerle(4);
  mockCagri.length = 0;
  await act(async () => { fireEvent.press(u.getByTestId("aipro-isaret-denetle")); await Promise.resolve(); });
  await ilerle(1);
  expect(mockCagri.map((c) => c.yol)).not.toContain("/ai/pro/hazirlik/baslat");
  expect(u.queryByText(i18n.t("ai.kalibrasyon.hata"))).not.toBeNull();
});

it("KRİTİK INC-B-19 (2): denetim sürerken model kartları ve 'Hazırlığı Başlat' KİLİTLİ; bitince TEK sürdürme", async () => {
  let bitir: (v: unknown) => void = () => {};
  const { apiPost } = jest.requireMock("@/services/apiClient") as { apiPost: jest.Mock };
  mockDurum = { ...KILIT };
  const u = await petriHazirlik();
  await ilerle(4);
  apiPost.mockImplementationOnce(async (yol: string, govde: unknown) => { mockCagri.push({ yol, govde }); return { status: "success" }; }); // hazirlik/durdur
  apiPost.mockImplementationOnce(() => new Promise((r) => { bitir = r; }));
  mockCagri.length = 0;
  await act(async () => { fireEvent.press(u.getByTestId("aipro-isaret-denetle")); await Promise.resolve(); });
  mockDurum = { active: false, hazirlikActive: false, model: "petri", localized: false };
  await ilerle(1);
  const baslat = u.queryByLabelText("AI Pro otonom deneyi başlat");
  expect(baslat).not.toBeNull();
  expect(baslat!.props.accessibilityState?.disabled).toBe(true);
  // UX-092: kilitli model kartı dokunulabilir ama seçimi DEĞİŞTİRMEZ; kilidi ekran okuyucuya ipucu söyler
  const fantom = u.getByLabelText(/Fantom Tümör/);
  expect(fantom.props.accessibilityHint).toBe(i18n.t("ai.pro.modelKilitli"));
  await act(async () => { fireEvent.press(fantom); });
  expect(u.getByLabelText(/Petri Kuyu/).props.accessibilityState?.selected).toBe(true);
  await act(async () => { fireEvent.press(baslat!); });
  expect(mockCagri.filter((c) => c.yol === "/ai/pro/hazirlik/baslat")).toHaveLength(0);
  mockDurum = { ...HAZIRLIK };
  await act(async () => { bitir({ isaret: { gecerli: true, yazildi: true, eylem: null } }); await Promise.resolve(); });
  await ilerle(1);
  expect(mockCagri.filter((c) => c.yol === "/ai/pro/hazirlik/baslat")).toHaveLength(1);
});

it("KRİTİK INC-B-19 (3): kamera oynamış kilidinde hazırlık satırı 'Hedefin kabindeki yeri doğrulanamadı' (yöntem bilinse de); kilit yokken 'ölçüldü'", async () => {
  mockDurum = { ...KILIT };
  let u = await petriHazirlik();
  await ilerle(4);
  expect(u.getByTestId("aipro-hazirlik-ilerleme-konum-blocked")).toHaveTextContent(i18n.t("ai.pro.hazirlikDurumu.konumDogrulanamadi"));
  expect(u.queryByTestId("aipro-hazirlik-ilerleme-konum-done")).toBeNull();
  u.unmount();
  mockDurum = { ...HAZIRLIK };
  u = await petriHazirlik();
  await ilerle(4);
  expect(u.getByTestId("aipro-hazirlik-ilerleme-konum-done")).toHaveTextContent(i18n.t("ai.pro.hazirlikDurumu.konumOlculdu"));
});

it("INC-B-25 (B-G5b-3b-5 / -03, Y660): denetim sürerken PASİF ana düğme KAPALI görünür ve ipucu nedeni söyler (basılabilir sanılmaz)", async () => {
  let bitir: (v: unknown) => void = () => {};
  const { apiPost } = jest.requireMock("@/services/apiClient") as { apiPost: jest.Mock };
  mockDurum = { ...KILIT };
  const u = await petriHazirlik();
  await ilerle(4);
  apiPost.mockImplementationOnce(async (yol: string, govde: unknown) => { mockCagri.push({ yol, govde }); return { status: "success" }; }); // hazirlik/durdur
  apiPost.mockImplementationOnce(() => new Promise((r) => { bitir = r; }));
  await act(async () => { fireEvent.press(u.getByTestId("aipro-isaret-denetle")); await Promise.resolve(); });
  mockDurum = { active: false, hazirlikActive: false, model: "petri", localized: false };
  await ilerle(1);
  const baslat = u.queryByLabelText("AI Pro otonom deneyi başlat");
  expect(baslat).not.toBeNull();
  expect(baslat!.props.accessibilityState?.disabled).toBe(true);
  // kapalı düğme sarı DEĞİL gri zeminde çizilir (tasarım: soluklaştırma yok)
  expect(StyleSheet.flatten(baslat!.props.style).backgroundColor).toBe(colors.surfaceAlt);
  expect(baslat!.props.accessibilityHint).toBe(i18n.t("ai.kalibrasyon.isaret.denetleniyor"));
  mockDurum = { ...HAZIRLIK };
  await act(async () => { bitir({ isaret: { gecerli: true, yazildi: true, eylem: null } }); await Promise.resolve(); });
  await ilerle(1);
});
