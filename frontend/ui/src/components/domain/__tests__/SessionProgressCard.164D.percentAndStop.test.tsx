// Author: mertaygn, cglrgrkn
/**
 * Seans kartı, telefonda büyük yazı (gerçek telefonda görüldü, 2.4.6): yüzde yazısının alt yarısı kesiliyordu, «Durdur» yazısı «Durd / ur» diye
 * ikiye bölünüyordu.
 *  1. Yüzde satırının sabit yüksekliği yoktur: satır yazıya göre büyür, 8 px'lik yükseklik çubuğundur.
 *  2. Durdur, en uzun hâlinin en uzun sözcüğünden dar olamaz. Ölçü iki hâlde aynıdır: basınca düğmeler yer değiştirmez (ACİL DURDUR parmağın
 *     altından kaçmaz). Yer yetmezse düğmeler alt alta gelir; ACİL DURDUR yan yanayken de eski payından dar olmaz.
 */
import { StyleSheet, View, type ViewStyle } from "react-native";
import { act, render } from "@testing-library/react-native";
import { setWindow } from "@/components/domain/__tests__/windowSize";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { longestWordWidth } from "@/theme/fonts";

const temel = { isActive: true, mode: "manual" as const, elapsedSec: 240, remainingSec: 960, durationSec: 1200, frequencyHz: 40, intensityMt: 1, onStop: jest.fn(), onEmergencyStop: jest.fn() };
const depo = { setItem: async () => undefined };
const dil = async (d: "tr" | "en") => {
  __bayrakTestiAyarla(d === "en" ? true : null);
  await act(async () => { await dilSec(d, depo); });
};

afterEach(async () => {
  setWindow(750, 1334, 2);
  await dil("tr");
});

const stil = (x: { props: { style?: unknown } }) => StyleSheet.flatten(x.props.style as ViewStyle) as ViewStyle;
/** Kartın iki düğmesi ve onları taşıyan satır. */
function dugmeler(loading = false) {
  const u = render(<SessionProgressCard {...temel} loading={loading} />);
  const durdur = stil(u.getByLabelText(/^(Seansı durdur|Stop)/));
  const acil = stil(u.getByLabelText(/^(Acil durdurma|Emergency stop)/));
  const satir = u.UNSAFE_getAllByType(View).map((v) => stil(v) ?? {}).find((s) => s.flexWrap === "wrap" && s.gap != null && s.rowGap == null && s.columnGap == null);
  u.unmount();
  return { durdur, acil, satir };
}
/** İki düğme yan yana sığar mı: yerleşim motorunun kuralı (en küçük en ile payın büyüğü + aradaki boşluk). */
function yanYana(en: number, { durdur, acil, satir }: ReturnType<typeof dugmeler>) {
  const pay = (s: ViewStyle) => Math.max((en * parseFloat(String(s.flexBasis))) / 100, Number(s.minWidth ?? 0));
  return pay(durdur) + Number(satir?.gap) + pay(acil) <= en;
}

it("yüzde satırının sabit yüksekliği yok: satır yazıya göre büyür, yükseklik çubuğundur", () => {
  const u = render(<SessionProgressCard {...temel} />);
  const yuzde = u.getByText("%20");
  let satir = yuzde.parent;
  while (satir && stil(satir)?.flexDirection !== "row") satir = satir.parent;
  const s = stil(satir!);
  expect([s.height, s.maxHeight, s.overflow]).toEqual([undefined, undefined, undefined]);
  const cubuk = u.UNSAFE_getAllByType(View).map((v) => stil(v) ?? {}).find((v) => v.flex === 1 && v.overflow === "hidden");
  expect(cubuk?.height).toBe(8);
});

it.each(["tr", "en"] as const)("KRİTİK (%s): Durdur iki hâlinin en uzun sözcüğünden dar değildir ve basınca ölçüsü değişmez", async (d) => {
  await dil(d);
  const [uzun, punto] = [d === "tr" ? "Durduruluyor…" : "Stopping…", 16];
  for (const olcek of [1, 1.3, 2]) {
    setWindow(360, 740, olcek);
    const bosta = dugmeler();
    expect(Number(bosta.durdur.minWidth)).toBeGreaterThanOrEqual(longestWordWidth(uzun, punto, olcek) + 16 + 8 + 2 * 8 + 2);
    expect(dugmeler(true)).toEqual(bosta);
  }
});

it("KRİTİK: yer yetmezse düğmeler alt alta gelir; yan yanayken ACİL DURDUR eski payından (1,3 / 2,3) dar değildir", () => {
  setWindow(360, 740, 1.2);
  const dar = dugmeler();
  expect(dar.satir).toBeTruthy();
  expect(yanYana(302, dar)).toBe(false);
  expect([dar.durdur.flex, dar.acil.flex]).toEqual([1, 1.3]); // alt alta gelince ikisi de satırı doldurur
  // Yer varken (520 px) yan yana kalır
  setWindow(520, 1000, 1);
  const genis = dugmeler();
  const en = 520 - 2 * 14 - 2 * 15;
  expect(yanYana(en, genis)).toBe(true);
  const [a, b] = [genis.durdur, genis.acil].map((s) => Math.max((en * parseFloat(String(s.flexBasis))) / 100, Number(s.minWidth)));
  const kalan = en - Number(genis.satir!.gap) - a - b;
  const acilEn = b + (kalan * Number(genis.acil.flex)) / (Number(genis.acil.flex) + Number(genis.durdur.flex));
  expect(acilEn).toBeGreaterThanOrEqual(((en - Number(genis.satir!.gap)) * 1.3) / 2.3 - 0.5);
  expect(genis.acil.minHeight).toBe(62);
});
