// Author: mertaygn, cglrgrkn
/**
 * GK6 (B5) — konum ölçülemeyince ölçüm kutularında "Güven %0 · X 0 · Y 0 · Z 0" yazıyordu; 0 mm kabinde gerçek bir yerdir. Sunucu konumsuz
 * karede de 0 yollar. SÖZLEŞME: konum ölçülmediyse "—", ölçülmüş 0 "0". Kare kare değişir (geç gelen veri).
 * Durum satırları da aynı: "Kuyu konumlandı — güven %0" yazıyordu; güven gelmediyse ya da 0 ise yüzde yazılmaz.
 */
jest.mock("react-native", () => {
  const RN = jest.requireActual("react-native");
  RN.Platform.OS = "web";
  return RN;
});
let mockDurum: Record<string, unknown>;
let mockKare: Record<string, unknown> | undefined;
jest.mock("@/services/apiClient", () => ({
  apiGet: jest.fn(async (yol: string) =>
    yol === "/ai/hazirlik"
      ? { moduller: [{ modul: "em_fantom", hazir: true }, { modul: "em_petri", hazir: true }, { modul: "petri_yolo", hazir: true }] }
      : mockDurum,
  ),
  apiPost: jest.fn(async () => ({ status: "success" })),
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
  useLiveData: () => ({ snapshot: null, wsConnected: true, aiVisionData: mockKare, aiVisionFresh: false }),
}));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = jest.requireActual("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render, within } from "@testing-library/react-native";
import React from "react";
import { textOf } from "@/components/ui/__tests__/textOf";
import i18n from "@/i18n";
import { apiPost } from "@/services/apiClient";
import { AiProPanel } from "../AiProPanel";

type Ekran = ReturnType<typeof render>;
const KONUMSUZ = { imageBase64: "QUJD", detected: false, reliability: 0, target: { x: 0, y: 0, z: 0 } };
/** x ve z'de ölçülmüş 0. */
const KONUMLU = { imageBase64: "QUJD", detected: true, reliability: 0.9, target: { x: 0, y: 12.5, z: 0 } };
const DURUM = { active: false, hazirlikActive: true, localized: false, method: "sabit_duzlem" };
const BOS = ["—", "—", "—", "—"];

/** Güven · X · Y · Z kutularında yazan değerler. */
const olcumler = (u: Ekran) => {
  const yazilar = within(u.getByTestId("ai-pro-olcum")).getAllByText(/./).map((n) => String(n.props.children));
  return ["Güven", "X (mm)", "Y (mm)", "Z (mm)"].map((ad) => yazilar[yazilar.indexOf(ad) + 1]);
};
const yenile = async (sn = 3) => {
  for (let i = 0; i < sn; i++) await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); });
};
async function hazirlik(model: "petri" | "kedi"): Promise<Ekran> {
  const u = render(model === "petri" ? <AiProPanel patientName="Örnek-1" secilebilirModeller={["petri"]} kullaniciKipi="researcher" /> : <AiProPanel patientName="Tekir" />);
  await yenile(1);
  await act(async () => { fireEvent.press(u.getByLabelText(/^AI Pro otonom (seansı|deneyi) başlat$/)); });
  mockDurum = { ...DURUM, model };
  return u;
}

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockKare = undefined;
});
afterEach(async () => {
  jest.useRealTimers();
  await i18n.changeLanguage("tr");
});

it.each(["petri", "kedi"] as const)("KRİTİK %s: konum ölçülmediyse dört kutu '—'; ölçülünce değer, ölçülmüş 0 '0'; kaybolunca yeniden '—'", async (model) => {
  const u = await hazirlik(model);
  mockKare = { ...KONUMSUZ };
  await yenile();
  expect(olcumler(u)).toEqual(BOS);
  mockKare = { ...KONUMLU };
  await yenile();
  expect(olcumler(u)).toEqual(["%90", "0", "12,5", "0"]);
  mockKare = { ...KONUMSUZ };
  await yenile();
  expect(olcumler(u)).toEqual(BOS);
});

it("KRİTİK: durum 'konumlandı' dese de karenin kendisi konumsuzsa 0 yazılmaz", async () => {
  const u = await hazirlik("petri");
  jest.mocked(apiPost).mockImplementationOnce(() => new Promise(() => {})); // öneri isteği uçuşta: durum "konumlandı"da kalır
  mockKare = { ...KONUMSUZ };
  mockDurum = { ...mockDurum, localized: true };
  await yenile();
  expect(u.getByText("Bulundu")).toBeTruthy();
  expect(olcumler(u)).toEqual(BOS);
});

it("KRİTİK: kamera koptuysa son karenin konumu da yazılmaz", async () => {
  const u = await hazirlik("petri");
  mockKare = { ...KONUMLU };
  await yenile();
  expect(olcumler(u)).toEqual(["%90", "0", "12,5", "0"]);
  mockDurum = { ...mockDurum, kameraKoptu: true };
  await yenile();
  expect(olcumler(u)).toEqual(BOS);
});

it("ızgarası doğrulanmamış karede yalnız güven '—' kalır, konum yazar", async () => {
  const u = await hazirlik("petri");
  mockKare = { ...KONUMLU, izgaraDogrulanmadi: true };
  await yenile();
  expect(olcumler(u)).toEqual(["—", "0", "12,5", "0"]);
});

describe("güven yüzdesi durum satırlarında", () => {
  /** Konum bulundu, güven yok: alan gelmedi · sıfır · yuvarlanınca sıfır. */
  const GUVENSIZ = [{ ...KONUMLU, reliability: undefined }, { ...KONUMLU, reliability: 0 }, { ...KONUMLU, reliability: 0.004 }];
  const satir = (u: Ekran, ifade: RegExp) => textOf(u.getByText(ifade));

  it.each([["petri", "Kuyu", "Well"], ["kedi", "Tüm Vücut", "Whole Body"]] as const)("KRİTİK GEÇ GELEN VERİ %s: 'konumlandı' satırı güven gelmeden ya da 0 iken yüzde yazmaz; gelince yazar", async (model, hedef, hedefEn) => {
    const u = await hazirlik(model);
    jest.mocked(apiPost).mockImplementationOnce(() => new Promise(() => {})); // öneri isteği uçuşta: satır "konumlandı"da kalır
    mockDurum = { ...mockDurum, localized: true };
    for (const kare of GUVENSIZ) {
      mockKare = { ...kare };
      await yenile();
      expect(satir(u, /konumlandı/)).toBe(`${hedef} konumlandı · öneri hesaplanıyor…`);
    }
    await act(async () => { await i18n.changeLanguage("en"); });
    expect(satir(u, /located/)).toBe(`${hedefEn} located · calculating the recommendation…`);
    await act(async () => { await i18n.changeLanguage("tr"); });
    mockKare = { ...KONUMLU };
    await yenile();
    expect(satir(u, /konumlandı/)).toBe(`${hedef} konumlandı — güven %90 · öneri hesaplanıyor…`);
    mockKare = { ...KONUMLU, reliability: 0.4 };
    await yenile();
    expect(satir(u, /konumlandı/)).toBe(`${hedef} konumlandı — güven %40${model === "kedi" ? " · sınırda" : ""} · öneri hesaplanıyor…`);
  });

  it("KRİTİK GEÇ GELEN VERİ: seansta hedef görünürken de öyle", async () => {
    mockDurum = { active: true, localized: true, model: "petri" };
    const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["petri"]} kullaniciKipi="researcher" />);
    for (const kare of GUVENSIZ) {
      mockKare = { ...kare };
      await yenile();
      expect(textOf(u.getByTestId("aipro-goruntu-durumu"))).toBe("Kuyu görünüyor");
    }
    await act(async () => { await i18n.changeLanguage("en"); });
    expect(textOf(u.getByTestId("aipro-goruntu-durumu"))).toBe("Well visible");
    await act(async () => { await i18n.changeLanguage("tr"); });
    mockKare = { ...KONUMLU };
    await yenile();
    expect(textOf(u.getByTestId("aipro-goruntu-durumu"))).toBe("Kuyu görünüyor · güven %90");
  });
});
