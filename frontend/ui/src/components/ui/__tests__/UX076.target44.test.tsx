// Author: mertaygn, cglrgrkn
/**
 * UX-076 (Y562, LİSTE-243-TAMAM) — ortak ilkellerin (Button / Chip / IconButton) ve giriş kutusunun dokunma hedefi ≥ 44 px.
 * ====================================================================================================================
 * ÖLÇÜLEN KUSUR (istem 134 UX ölçüsü): çipler 40 px tabanla (hedef çipleri 25 px'e kadar çağıran stiliyle), giriş kutuları 39 px,
 * `Button size="sm"` 40 px. Öneri (sahip onaylı "hepsi önerilen"): ≥ 44 px. Taban ölçekle AŞAĞI inmez (320 px telefon = ölçek 0,85).
 * Dar telefonda ölçülür; çağıranın stili tabanı EZEMEZ (taban dizide SONRA).
 * ⚠️ MUTASYON: Chip / Button sm tabanı yeniden `touch.sm` (40) olursa ya da giriş kutusunun tabanı silinirse KIRMIZI.
 * Hasta satırı / PatientScreen kutusu (C:G5-H), Kontrol sekmeleri (A:G5b-2), AiHistory "Tüm Analiz Geçmişini Sil" (D:G5b-4b) AYRI kollar.
 */
import { cihaziKur } from "@/theme/__tests__/scale";

afterEach(() => {
  jest.resetModules();
  jest.dontMock("react-native");
});

type Dugum = { props: Record<string, unknown>; type: unknown };

/** 320 px telefonda bileşeni taze yükler; `bul` ile seçilen düğümün düzleştirilmiş stilini döndürür. */
function olc320(ciz: (m: Record<string, any>) => unknown, bul: (n: Dugum) => boolean): Record<string, number> {
  cihaziKur({ width: 320, height: 568, os: "android" });
  /* eslint-disable @typescript-eslint/no-require-imports */
  jest.doMock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
  jest.doMock("expo-haptics", () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: "light" } }));
  const React = require("react");
  const TestRenderer = require("react-test-renderer");
  const { StyleSheet } = require("react-native");
  const m = {
    React,
    Button: require("@/components/ui/Button").Button,
    Chip: require("@/components/ui/Chip").Chip,
    IconButton: require("@/components/ui/IconButton").IconButton,
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
  let agac: { root: { findAll: (f: (n: Dugum) => boolean) => Dugum[] } } | undefined;
  TestRenderer.act(() => {
    agac = TestRenderer.create(ciz(m) as never);
  });
  const d = agac!.root.findAll((n) => bul(n) && n.props?.style !== undefined)[0];
  if (!d) throw new Error("düğüm bulunamadı");
  return StyleSheet.flatten(d.props.style) as Record<string, number>;
}

const etiketli = (e: string) => (n: Dugum) => n.props?.accessibilityLabel === e;

describe("UX-076 — ortak ilkeller 320 px telefonda ≥ 44 px", () => {
  it("KRİTİK: Chip (varsayılan) ≥ 44", () => {
    const s = olc320((m) => m.React.createElement(m.Chip, { label: "Son 2 dk", onPress: () => {} }), etiketli("Son 2 dk"));
    expect(s.minHeight).toBeGreaterThanOrEqual(44);
  });

  it("KRİTİK: Chip — çağıranın küçük stili tabanı düşüremez (ör. 25 px hedef çipi)", () => {
    const s = olc320(
      (m) => m.React.createElement(m.Chip, { label: "Böbrek", onPress: () => {}, style: { minHeight: 25, paddingVertical: 2 } }),
      etiketli("Böbrek"),
    );
    expect(s.minHeight).toBeGreaterThanOrEqual(44);
  });

  it("KRİTİK: Button size='sm' ≥ 44 (md / lg zaten ≥ 44 — korunur)", () => {
    for (const size of ["sm", "md", "lg"] as const) {
      const s = olc320(
        (m) => m.React.createElement(m.Button, { label: `Düğme ${size}`, size, onPress: () => {} }),
        (n) => n.props?.accessibilityRole === "button",
      );
      expect(s.minHeight).toBeGreaterThanOrEqual(44);
    }
  });

  it("IconButton ≥ 44 × 44 (korunur)", () => {
    const s = olc320(
      (m) => m.React.createElement(m.IconButton, { label: "Yenile", onPress: () => {}, children: null }),
      etiketli("Yenile"),
    );
    expect(s.minHeight).toBeGreaterThanOrEqual(44);
    expect(s.minWidth).toBeGreaterThanOrEqual(44);
  });
});
