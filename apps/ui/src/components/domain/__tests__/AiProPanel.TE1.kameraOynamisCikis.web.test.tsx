// Author: mertaygn, cglrgrkn
/**
 * TE-1 · Y522 (tezgâh 15-12, 16:48–19:09): kamera birkaç cm kayınca hazırlık `kamera_oynamis` ile KİLİTLENDİ — işaret pozu yalnız sürüş
 * döngüsünde tazelenir, önizleme kamerayı tuttuğu için Kabin kalibrasyonundaki "İşaretleri denetle" de meşgul dönüyordu; çıkış yolu yoktu.
 * 2.4.2: sunucu kapının MAKİNE kodunu verir (`kapiEylemKodu`); panel hazırlıkta "İşaretleri denetle" düğmesi çizer → hazırlık durur
 * (`/ai/pro/hazirlik/durdur` — kamera bırakılır) → `/ai/pro/kalibrasyon/isaret` → sonuç şeritte. GEÇ GELEN VERİ: kod hazırlık sürerken
 * SONRADAN gelir → düğme o okumada çizilir. Düzen `AiProPanel.KA_KP4.kameraKoptu.web.test.tsx` ile aynı.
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

import i18n from "@/i18n";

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
  { const b = u.queryByLabelText("AI Pro otonom seansı başlat"); if (b) await act(async () => { fireEvent.press(b); }); } // UX-084: sunucu önizlemesi benimsendiyse ana düğme artık "Hazırlığı durdur" (yeniden başlatmaz)
  return u;
}

it("KRİTİK TE-1 GEÇ GELEN VERİ: kilit kodu hazırlık sürerken SONRADAN gelir → 'İşaretleri denetle ve sürdür' çizilir; basınca önce hazırlık durur, sonra işaret denetimi; yazıldıysa hazırlık KENDİLİĞİNDEN sürer (UX-080)", async () => {
  const u = await petriHazirlik();
  await ilerle(4);
  expect(u.queryByTestId("aipro-isaret-denetle")).toBeNull();
  mockDurum = { ...KILIT };
  await ilerle(4);
  const dugme = u.getByTestId("aipro-isaret-denetle");
  expect(dugme.props.accessibilityRole).toBe("button");
  expect(u.getByLabelText(i18n.t("ai.pro.isaretDenetle.etiket"))).toBeTruthy();
  expect(within(dugme).getByText("İşaretleri denetle ve sürdür")).toBeTruthy();
  expect(JSON.stringify(u.toJSON())).toContain("Kamera yerinden oynamış"); // UX-080: neden şeritte
  mockCagri.length = 0;
  await act(async () => { fireEvent.press(dugme); await Promise.resolve(); });
  await ilerle(1);
  const yollar = mockCagri.map((c) => c.yol);
  expect(yollar.indexOf("/ai/pro/hazirlik/durdur")).toBeGreaterThanOrEqual(0);
  expect(yollar.indexOf("/ai/pro/kalibrasyon/isaret")).toBeGreaterThan(yollar.indexOf("/ai/pro/hazirlik/durdur"));
  // UX-080: iyi poz yazıldı → hazırlık KENDİLİĞİNDEN sürer (operatör yeniden başlatmaz; örneksiz onayı sorulmaz)
  expect(yollar.lastIndexOf("/ai/pro/hazirlik/baslat")).toBeGreaterThan(yollar.indexOf("/ai/pro/kalibrasyon/isaret"));
  expect(u.queryByTestId("aipro-isaret-sonucu")).toBeNull();
  mockDurum = { ...HAZIRLIK }; // kilit kalktı
  await ilerle(4);
  expect(u.queryByTestId("aipro-isaret-denetle")).toBeNull();
  expect(u.queryByTestId("ai-pro-hazirlik-durdur")).not.toBeNull(); // hazırlık sürüyor
});

it("TE-1: konum zaten güncel → hazırlık sürer (UX-080); yazılamadı (eylem) / yanıt yok — sonuç GERÇEĞİ söyler, hazırlık sürmez", async () => {
  mockIsaret = { isaret: { gecerli: true, yazildi: false, eylem: null } };
  mockDurum = { ...KILIT };
  const g = await petriHazirlik();
  await ilerle(4);
  mockCagri.length = 0;
  await act(async () => { fireEvent.press(g.getByTestId("aipro-isaret-denetle")); await Promise.resolve(); });
  await ilerle(1);
  expect(mockCagri.map((c) => c.yol)).toContain("/ai/pro/hazirlik/baslat");
  expect(g.queryByTestId("aipro-isaret-sonucu")).toBeNull();
  g.unmount();
  for (const [yanit, beklenen] of [
    [{ isaret: { gecerli: false, yazildi: false, eylem: "Kamera yeri değişmiş görünüyor — …" } }, "Kamera yeri değişmiş görünüyor — …"],
    [{ isaret: { gecerli: false, yazildi: false, eylem: null } }, i18n.t("ai.kalibrasyon.hata")],
    [null, i18n.t("ai.kalibrasyon.hata")],
  ] as const) {
    mockIsaret = yanit;
    mockDurum = { ...KILIT };
    const u = await petriHazirlik();
    await ilerle(4);
    mockCagri.length = 0;
    await act(async () => { fireEvent.press(u.getByTestId("aipro-isaret-denetle")); await Promise.resolve(); });
    await ilerle(1);
    expect(u.queryByText(beklenen)).not.toBeNull();
    expect(mockCagri.map((c) => c.yol)).not.toContain("/ai/pro/hazirlik/baslat");
    u.unmount();
  }
});

it("TE-1: denetim sürerken 'aranıyor' görünür; hazırlık yeniden başlayınca eski sonuç KALKAR", async () => {
  let bitir: (v: unknown) => void = () => {};
  const { apiPost } = jest.requireMock("@/services/apiClient") as { apiPost: jest.Mock };
  mockDurum = { ...KILIT };
  const u = await petriHazirlik();
  await ilerle(4);
  apiPost.mockImplementationOnce(async () => ({ status: "success" })); // hazirlik/durdur
  apiPost.mockImplementationOnce(() => new Promise((r) => { bitir = r; }));
  await act(async () => { fireEvent.press(u.getByTestId("aipro-isaret-denetle")); await Promise.resolve(); });
  expect(u.getByText(i18n.t("ai.kalibrasyon.isaret.denetleniyor"))).toBeTruthy();
  await act(async () => { bitir({ isaret: { gecerli: false, yazildi: false, eylem: "Kamera yeri değişmiş görünüyor — …" } }); await Promise.resolve(); }); // poz bulunamadı → sonuç kalır
  expect(u.getByTestId("aipro-isaret-sonucu")).toBeTruthy();
  mockDurum = { ...HAZIRLIK };
  { const b = u.queryByLabelText("AI Pro otonom seansı başlat"); if (b) await act(async () => { fireEvent.press(b); }); } // UX-084: sunucu önizlemesi benimsendiyse ana düğme artık "Hazırlığı durdur" (yeniden başlatmaz)
  await ilerle(1);
  expect(u.queryByTestId("aipro-isaret-sonucu")).toBeNull();
  // yeni hazırlık iptal edilince ESKİ denetim sonucu GERİ GELMEZ (temizlendi, yalnız gizlenmedi)
  await act(async () => { fireEvent.press(u.getByTestId("ai-pro-hazirlik-durdur")); }); // UX-084: araştırmada tek çıkış ana düğme
  await ilerle(1);
  expect(u.queryByTestId("aipro-isaret-sonucu")).toBeNull();
});

it("KARŞIT TE-1: başka fiziksel kod (ör. kör bölge) ya da kod yok (eski backend) → düğme YOK", async () => {
  mockDurum = { ...HAZIRLIK, kapiEylem: "Kör bölge …", kapiEylemKodu: "kor_bolge_on" };
  const u = await petriHazirlik();
  await ilerle(4);
  expect(u.queryByTestId("aipro-isaret-denetle")).toBeNull();
  mockDurum = { ...HAZIRLIK, kapiEylem: "Kamera oynamış olabilir — …" };
  await ilerle(4);
  expect(u.queryByTestId("aipro-isaret-denetle")).toBeNull();
});
