// Author: mertaygn, cglrgrkn
/**
 * TG2a — onaylı tasarımın ölçüleri ve renkleri (Y784, Y786). Sayılar `tokens.json` ile aynıdır; biri değişirse burada görülür.
 * Kontrast tablosu renk adlarının SÖZÜNÜ tutar: "bu yazı bu zeminde okunur".
 */
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { colors, radius } from "@/theme/tokens";
import { type Design, getDesign, isPhoneLayout } from "@/theme/design";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const base = { phone: false, owner: false, large: false };

describe("yazı basamağı", () => {
  it.each([
    ["bilgisayar", {}, [13, 15, 17, 20, 24, 40]],
    ["hayvan sahibi", { owner: true }, [15, 17, 19, 23, 26, 48]],
    ["telefon", { phone: true }, [14, 16, 17, 20, 22, 38]],
    ["telefonda hayvan sahibi: telefon basamağı", { phone: true, owner: true }, [14, 16, 17, 20, 22, 38]],
  ])("%s", (_ad, ek, beklenen) => {
    const { type } = getDesign({ ...base, ...ek });
    expect([type.small, type.body, type.row, type.section, type.screen, type.figure]).toEqual(beklenen);
  });
});

describe("ölçüler", () => {
  it("boşluk basamağı 4 · 8 · 12 · 16 · 24 · 32; köşe 6 · 10 · tam yuvarlak ve eski adlar da bu üçünden biri", () => {
    expect(Object.values(getDesign(base).space)).toEqual([4, 8, 12, 16, 24, 32]);
    expect(new Set(Object.values(radius))).toEqual(new Set([6, 10, 999]));
  });
  it("bilgisayar: düğme 44 / 52, yan sütun 440, içerik ≤ 1640 · telefon: 48 / 54, kenar 14", () => {
    const pc = getDesign(base), phone = getDesign({ ...base, phone: true });
    expect([pc.control.min, pc.control.main, pc.layout.edge, pc.layout.gap, pc.layout.side, pc.layout.max]).toEqual([44, 52, 24, 20, 440, 1640]);
    expect([phone.control.min, phone.control.main, phone.layout.edge, phone.layout.gap]).toEqual([48, 54, 14, 12]);
  });
  it("2200 px ve üstünde HER ölçü 1,35 kat (yuvarlanmış)", () => {
    const pc = getDesign(base), large = getDesign({ ...base, large: true });
    for (const group of ["type", "space", "control", "layout"] as (keyof Design)[]) {
      const a = pc[group] as unknown as Record<string, number>, b = large[group] as unknown as Record<string, number>;
      for (const k of Object.keys(a)) expect([group, k, b[k]]).toEqual([group, k, Math.round(a[k] * 1.35)]);
    }
  });
  it("telefon düzeni: alt menülü kabuk ya da kısa ekran (yan çevrik telefon); tablet ve bilgisayar değil", () => {
    expect([isPhoneLayout("bottom", 823), isPhoneLayout("rail", 384), isPhoneLayout("rail", 1180), isPhoneLayout("sidebar", 960)]).toEqual([true, true, false, false]);
  });
});

describe("KRİTİK: renk çiftleri okunur (yazı ≥ 4,5 : 1, denetim kenarı ≥ 3 : 1)", () => {
  const { background, surface, surfaceAlt, surfaceSelected } = colors;
  const everywhere = [background, surface, surfaceAlt, surfaceSelected];
  it.each([
    ["yazı", colors.text, everywhere],
    ["ikincil yazı", colors.textSecondary, everywhere],
    ["üçüncül yazı", colors.textTertiary, everywhere],
    ["vurgu yazısı", colors.accent, everywhere],
    ["sarı düğmenin yazısı", colors.onAccent, [colors.accent]],
    ["ACİL DURDUR yazısı", colors.onStop, [colors.stop, colors.stopIdle]],
    ["iyi", colors.good, [colors.goodSoft, background, surface]],
    ["uyarı", colors.warn, [colors.warnSoft, background, surface]],
    ["hata yazısı", colors.dangerText, [colors.dangerSoft, background, surface]],
    ["veri", colors.data, [background, surface]],
    ["ESKİ ad: seçili zemin üstünde beyaz", colors.white, [colors.primaryStrong, colors.dangerStrong]],
    ["ESKİ ad: birincil yazı", colors.primary, [colors.bg, colors.panel]],
    ["ESKİ ad: soluk yazılar", colors.textSubtle, [colors.bg, colors.bgAlt, colors.panel, colors.panelSoft]],
  ])("%s", (_ad, yazi, zeminler) => {
    for (const z of zeminler) expect([z, contrast(yazi, z) >= 4.5]).toEqual([z, true]);
  });
  it("düğme ve kutu kenarı, hata kenarı, boşta ACİL DURDUR kenarı", () => {
    for (const [kenar, zemin] of [[colors.controlLine, background], [colors.controlLine, surface], [colors.dangerLine, surface], [colors.dangerLine, background], [colors.stopIdleLine, surface]])
      expect([kenar, contrast(kenar, zemin) >= 3]).toEqual([kenar, true]);
  });
  // "Örnek seçin", "Kameraları tara" ve "Acil Durduruldu" bu iki zeminde 3,24 ve 4,22 : 1 okunuyordu (GK6).
  it("KRİTİK: eski `primary` ve `danger` hiçbir yerde zemin rengi değildir (üstündeki beyaz yazı 4,5 : 1'in altında kalır)", () => {
    expect([contrast(colors.white, colors.primary) < 4.5, contrast(colors.white, colors.danger) < 4.5]).toEqual([true, true]);
    const root = join(__dirname, "..", "..");
    const files = readdirSync(root, { recursive: true, encoding: "utf-8" }).filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__"));
    expect(files.length).toBeGreaterThan(200);
    expect(files.filter((f) => /backgroundColor:[^,}\n]*\bcolors\.(?:primary|danger)\b/.test(readFileSync(join(root, f), "utf-8")))).toEqual([]);
  });
});
