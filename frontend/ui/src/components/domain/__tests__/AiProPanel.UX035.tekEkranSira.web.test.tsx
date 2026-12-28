// Author: mertaygn, cglrgrkn
/**
 * UX-035 (+ UX-091) (istem 136B G5b-3b, B1 İDEAL; mercek B): araştırma AI Pro "Adım 1/5…5/5" diyordu ama her şey tek uzun sayfadaydı; ana düğme
 * kamera kutusu, canlı metrikler, konum rozeti, hedef listesi, frekans ve sürenin ALTINDA ~3 ekran aşağıdaydı (telefon tarayıcısında 3,0 ekran
 * kaydırma). SÖZLEŞME (araştırma): sahte adım göstergesi YOK; sıra durum (kamera / kabin kartı) → kamera görüntüsü → hazırlık şeridi →
 * frekans / süre → ANA DÜĞME → (sonra) canlı metrikler, güven dökümü, konum rozeti, hedef listesi, bobin tablosu; web'de ana düğme kabı
 * yapışkan (alttan sabit — kaydırırken başparmak bölgesinde, UX-091). "Model yok" nedeni adım numarası söylemez. KARŞIT: kedi ekranı AYNEN
 * (sıra ve düğme yapışkan değil). Y556: fantom günlük iş 9 tık · 2,4 ekran kaydırma → aynı tık, ana düğme için kaydırma 0 (yapışkan).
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
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { email: "a@x.com" } }) }));
jest.mock("@/context/OperatorContext", () => ({ useOperator: () => ({ operatorEmail: "a@x.com" }) }));
jest.mock("expo-camera", () => {
  const React2 = require("react");
  return { CameraView: React2.forwardRef(() => null), useCameraPermissions: () => [{ granted: true }, jest.fn()] };
});

import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";

import { AiProPanel } from "../AiProPanel";

beforeEach(() => {
  jest.useFakeTimers();
  mockDurum = { active: false, localized: false };
  mockPost.mockClear();
  mockVision = undefined;
  mockWs = true;
  mockKalYok = false;
});
afterEach(() => jest.useRealTimers());

async function ilerle(ms: number, adim = 3000) {
  for (let t = 0; t < ms; t += adim) await act(async () => { jest.advanceTimersByTime(adim); await Promise.resolve(); });
}

const metin = (u: ReturnType<typeof render>) => JSON.stringify(u.toJSON());
const sira = (u: ReturnType<typeof render>, isaretler: string[]) => {
  const j = JSON.stringify(u.toJSON());
  return isaretler.map((s) => j.indexOf(s));
};

it("KRİTİK UX-035: araştırmada sahte adım göstergesi YOK; 'model yok' nedeni adım numarası söylemez", async () => {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom", "petri"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  const m = metin(u);
  expect(m).not.toMatch(/Adım \d/);
  expect(m).toContain("Önce bir hedef modeli seçin.");
  expect(m).not.toContain("Adım 1'de");
});

it("KRİTİK UX-035: ana düğme kamera görüntüsünden SONRA, canlı metriklerden ve hedef listesinden ÖNCE", async () => {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  const [frekans, baslat] = sira(u, ['"testID":"aipro-frek-', '"accessibilityLabel":"AI Pro otonom seansı başlat"']);
  expect(frekans).toBeGreaterThan(-1);
  expect(frekans).toBeLessThan(baslat);
  // görüntü ve ölçüm hazırlıkta
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "fantom" };
  await ilerle(3000);
  const [kamera, dugme, metrik] = sira(u, ['"testID":"ai-pro-kamera-kutusu"', '"testID":"ai-pro-ana-dugme-kabi"', '"X (mm)"']);
  expect(kamera).toBeGreaterThan(-1);
  expect(kamera).toBeLessThan(dugme);
  expect(dugme).toBeLessThan(metrik);
});

it("KRİTİK UX-091: web araştırmada ana düğme kabı YAPIŞKAN (alttan sabit, opak zemin)", async () => {
  const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
  await ilerle(3000);
  const kap = StyleSheet.flatten(u.getByTestId("ai-pro-ana-dugme-kabi").props.style) as Record<string, unknown> | undefined;
  expect(kap?.position).toBe("sticky");
  expect(kap?.bottom).toBe(0);
  expect(kap?.backgroundColor).toBeTruthy();
});

it("KARŞIT UX-035: kedi ekranında sıra AYNEN (metrikler ana düğmeden önce) ve düğme kabı yapışkan DEĞİL", async () => {
  const u = render(<AiProPanel patientName="Tekir" />);
  await ilerle(3000);
  await act(async () => { fireEvent.press(u.getByLabelText("AI Pro otonom seansı başlat")); });
  mockDurum = { active: false, localized: false, hazirlikActive: true, model: "kedi" };
  await ilerle(3000);
  const [dugme, metrik] = sira(u, ['"testID":"ai-pro-ana-dugme-kabi"', '"Organ"']);
  expect(metrik).toBeGreaterThan(-1);
  expect(metrik).toBeLessThan(dugme);
  const kap = StyleSheet.flatten(u.getByTestId("ai-pro-ana-dugme-kabi").props.style) as Record<string, unknown> | undefined;
  expect(kap?.position).not.toBe("sticky");
});

/**
 * INC-B-24 (a) (erken inceleme B:G5b-3b DG-1 · PUI-3, Y660 — ORTA): yapışkan kap kaydırma alanının en altına (bottom 0) takılıyordu; telefon
 * kabuğunda (alt menü, `shellKind` "bottom") o şeridi kabuğun mutlak konumlu alt menüsü örter → takılı düğme menünün ARKASINDA görünmezdi
 * (RN-web yığın bağlamı: zIndex 2 menüyü aşamaz). SÖZLEŞME: yapışkanlık yalnız ALT MENÜSÜZ kabukta (kenar çubuğu / ray — AppShell `desktop`);
 * telefon kabuğunda kap AKIŞTA (UX-035 sırasıyla frekans / sürenin hemen altında).
 */
const pencere = (width: number, height: number) =>
  jest.spyOn(require("react-native"), "useWindowDimensions").mockReturnValue({ width, height, scale: 1, fontScale: 1 });

it("KRİTİK INC-B-24 (a): telefon tarayıcısında (384×824, alt menü) ana düğme kabı YAPIŞKAN DEĞİL — alt menünün arkasına takılmaz", async () => {
  const s = pencere(384, 824);
  try {
    const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
    await ilerle(3000);
    const kap = StyleSheet.flatten(u.getByTestId("ai-pro-ana-dugme-kabi").props.style) as Record<string, unknown> | undefined;
    expect(kap?.position).not.toBe("sticky");
  } finally {
    s.mockRestore();
  }
});

it("INC-B-24 (a): masaüstünde (1366×768, kenar çubuğu) ana düğme kabı YAPIŞKAN kalır (alt menü yok)", async () => {
  const s = pencere(1366, 768);
  try {
    const u = render(<AiProPanel patientName="Örnek-1" secilebilirModeller={["fantom"]} kullaniciKipi="researcher" />);
    await ilerle(3000);
    const kap = StyleSheet.flatten(u.getByTestId("ai-pro-ana-dugme-kabi").props.style) as Record<string, unknown> | undefined;
    expect(kap?.position).toBe("sticky");
    expect(kap?.bottom).toBe(0);
  } finally {
    s.mockRestore();
  }
});
