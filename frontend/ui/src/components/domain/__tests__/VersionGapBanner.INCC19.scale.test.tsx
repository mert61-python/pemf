// Author: mertaygn, cglrgrkn
/**
 * INC-C-19 (R243 erken inceleme C:G3-2 — C-G3-2-1 / 01 / M1): INC-C-13'ün jest testi "'Güncelle' touch.min tabanında — ölçekle küçülmez"
 * diyordu ama ölçeği hiç kurmuyordu: varsayılan jest cihazı 750 px (SCALE 1,1) → `touch.sm` (44) ve `rs(40)` (44) de `≥ 44`'ü geçiyordu.
 * Gerçek 320 dp Android telefonda (SCALE ≈ 0,85) `touch.sm` 40'a, `rs(40)` 34'e iner. Bu test bandı 320 × 568 android'de TAZE yükleyip
 * çizer ve "Güncelle"nin yüksekliğini orada ölçer (touchPrimitives / GlobalEmergencyStop.slimScreen deseni).
 *
 * ⚠️ `resetModules` sonrası RTL kullanılamaz (React örneği ayrışır) → `react-test-renderer` taze kayıttan; i18n de taze kayıtta yeniden
 * başlatılır (`require("@/i18n")`, jest.setup ile aynı).
 */
import { cihaziKur } from "@/theme/__tests__/scale";

let mockSnapshot: Record<string, unknown> = {};
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnapshot, haveRealData: true }),
}));
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));
jest.mock("expo-constants", () => ({ default: { expoConfig: { version: "2.4.1" } } }));
jest.mock("@/services/apiClient", () => ({ apiGet: jest.fn(async () => ({ is_active: false })) }));
jest.mock("@/services/mobileUpdate", () => ({
  guncellemeVarMi: jest.fn(async () => ({ varMi: true, surum: { version: "2.4.2", versionCode: 47, url: "u", sha256: "s", size: 1 } })),
  atlandiMi: jest.fn(() => true),
  mevcutVersionCode: jest.fn(() => 46),
  apkIndir: jest.fn(async () => ({ ok: true, dosyaUri: "file:///a.apk" })),
  kurulumuBaslat: jest.fn(async () => "acildi"),
  kurulumErtelendiMi: jest.fn(() => false),
  kurulumErtelemesiniKaldir: jest.fn(),
}));

afterEach(() => {
  jest.resetModules();
  jest.dontMock("react-native");
});

type Dugum = { props: Record<string, unknown> };
type Kok = { findAll: (f: (n: Dugum) => boolean) => Dugum[] };

/** 320 × 568 android'de bandı taze yükleyip çizer; "Güncelle" düğmesinin düzleştirilmiş stilini + o cihazdaki dokunma belirteçlerini döndürür. */
async function darTelefondaGuncelle(): Promise<{ stil: Record<string, number>; touch: { min: number; sm: number } }> {
  mockSnapshot = { activeTreatment: { isActive: false } };
  cihaziKur({ width: 320, height: 568, os: "android" });
  /* eslint-disable @typescript-eslint/no-require-imports */
  require("@/i18n");
  const React = require("react");
  const TestRenderer = require("react-test-renderer");
  const { StyleSheet } = require("react-native");
  const { touch } = require("@/theme/tokens") as typeof import("@/theme/tokens");
  const { VersionGapBanner } = require("@/components/domain/VersionGapBanner");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const tut: { agac?: { root: Kok } } = {};
  await TestRenderer.act(async () => {
    tut.agac = TestRenderer.create(React.createElement(VersionGapBanner));
  });
  // guncellemeVarMi / AsyncStorage / seans sorgusu sözleri (mikro görevler) çözülsün
  for (let i = 0; i < 5; i++) await TestRenderer.act(async () => {});
  if (!tut.agac) throw new Error("bant çizilemedi");
  const adaylar = tut.agac.root.findAll(
    (n: Dugum) => n.props?.accessibilityLabel === "Sürüm 2.4.2 güncellemesini indir ve kur" && n.props?.style !== undefined
  );
  if (!adaylar.length) throw new Error("'Güncelle' düğmesi bulunamadı (bant çizilmedi)");
  return { stil: StyleSheet.flatten(adaylar[0].props.style) as Record<string, number>, touch: { min: touch.min, sm: touch.sm } };
}

it("KRITIK INC-C-19: 320 dp telefonda 'Güncelle' touch.min tabanında (≥ 44 px) — ölçekle küçülen taban (touch.sm / rs) KIRMIZI", async () => {
  const { stil, touch } = await darTelefondaGuncelle();
  // Ortam gerçekten dar telefon mu (yoksa test yine 1,1 ölçekte koşar ve mutantı göremez): orada touch.sm < 44 ≤ touch.min.
  expect(touch.sm).toBeLessThan(44);
  expect(touch.min).toBeGreaterThanOrEqual(44);
  const minHeight = typeof stil.minHeight === "number" ? stil.minHeight : 0;
  expect(minHeight).toBeGreaterThanOrEqual(44);
});
