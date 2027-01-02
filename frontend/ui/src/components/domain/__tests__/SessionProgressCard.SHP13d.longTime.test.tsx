// Author: mertaygn, cglrgrkn
/**
 * SHP-13 d (kart kolu · tara.py 21-12, 360 × 800, Kontrol seans sürerken) — kalan süre 100 dakikanın üstünde KESİK: "175:17" metni 91 px
 * isterken süre bloğuna 81 px kalıyordu ("175…"). react-native-web `adjustsFontSizeToFit` uygulamaz → web'de küçültme hiç olmuyordu.
 * SÖZLEŞME: (1) altı karakterlik süre ("175:17", "120:00") belirlenimci olarak küçük yazıyla çizilir (web + yerel aynı); beş karakter ve
 * altı başlık boyunda; (2) yüzde süre satırında durmaz, ilerleme çubuğunun yanındadır (süreye yer kalır); (3) biçim 'mm:ss' ve tek satır AYNEN.
 */
let mockWindow: object | undefined;
jest.mock("@/hooks/useResponsive", () => {
  const real = jest.requireActual("@/hooks/useResponsive");
  return { ...real, useResponsive: () => mockWindow ?? real.useResponsive() };
});

import React from "react";
import { StyleSheet, View } from "react-native";
import { render } from "@testing-library/react-native";
import { getDesign } from "@/theme/design";
import { colors } from "@/theme/tokens";
import { CircleX } from "lucide-react-native";
import { sahteMasaustu, sahteTelefon } from "@/hooks/__tests__/responsiveMock";
import { SessionProgressCard } from "../SessionProgressCard";

const temel = {
  isActive: true,
  mode: "manual" as const,
  elapsedSec: 0,
  remainingSec: 0,
  durationSec: 7200,
  frequencyHz: 10,
  intensityMt: 1.5,
  onStop: () => {},
  onEmergencyStop: () => {},
};
/** jest penceresi (750 px) telefon düzeni. */
const FIGURE = getDesign({ phone: true, owner: false, large: false }).type.figure;
const boyut = (e: { props: { style?: unknown } }) => (StyleSheet.flatten(e.props.style as never) as { fontSize: number }).fontSize;

describe("SHP-13 d — 100 dakikanın üstündeki süre kesilmez", () => {
  it("KRİTİK: altı karakterlik kalan süre ('175:17') normal süre boyundan KÜÇÜK yazılır, tek satır", () => {
    const u = render(<SessionProgressCard {...temel} durationSec={10800} remainingSec={175 * 60 + 17} elapsedSec={300} />);
    const kalan = u.getByText("175:17");
    expect(boyut(kalan)).toBeLessThan(FIGURE);
    expect(kalan.props.numberOfLines).toBe(1);
  });

  it("son dakikada kalan süre kırmızı (yeniden düzenlenen stil dizisinde renk kuralı AYNEN)", () => {
    const u = render(<SessionProgressCard {...temel} durationSec={600} remainingSec={45} elapsedSec={555} />);
    expect((StyleSheet.flatten(u.getByText("00:45").props.style) as { color: string }).color).toBe(colors.dangerText);
  });

  it("beş karakterlik süre ('25:00') normal boyda kalır", () => {
    const u = render(<SessionProgressCard {...temel} durationSec={3000} remainingSec={1500} elapsedSec={1500} />);
    expect(boyut(u.getAllByText("25:00")[0])).toBe(FIGURE);
  });

  type Dugum = { parent: Dugum | null; props: { style?: unknown } };
  const bicim = (n: Dugum) => (StyleSheet.flatten(n.props.style as never) ?? {}) as { flexDirection?: string; height?: number };
  const satiri = (e: unknown): Dugum => {
    let n = (e as Dugum).parent;
    while (n && bicim(n).flexDirection !== "row") n = n.parent;
    return n!;
  };

  /**
   * Çubuk satırının yüksekliğini belirleyen her şey: satırın biçimi, çubuğun 8 px'i, yazının biçimi. 164-D (1): 8 px çubuğun KENDİSİNDE; satırın
   * sabit yüksekliği yazıyı düğmelerin üstüne taşırıyordu. Değer değişince bu ölçüler aynı kalır → satır, altındaki ACİL DURDUR'u oynatmaz.
   */
  const satirOlcusu = (u: ReturnType<typeof render>, yazi: string) => {
    const e = u.getByText(yazi);
    const satir = satiri(e);
    const cubuk = u.UNSAFE_getAllByType(View).find((v) => satiri(v) === satir && bicim(v as unknown as Dugum).height !== undefined);
    return { satir: bicim(satir), cubuk: cubuk && bicim(cubuk as unknown as Dugum).height, yazi: StyleSheet.flatten(e.props.style as never) };
  };

  it("KRİTİK: yüzde ilerleme çubuğunun satırında, yoğunluğun yanında değil; satırın yüksekliği değerle değişmez → ACİL DURDUR yerinden oynamaz", () => {
    const u = render(<SessionProgressCard {...temel} remainingSec={600} elapsedSec={600} />);
    const cubuk = satiri(u.getByText("%8"));
    expect(cubuk).not.toBe(satiri(u.getByText(/mT$/)));
    const olcu = satirOlcusu(u, "%8");
    expect(olcu.cubuk).toBe(8);
    expect(olcu.satir).not.toHaveProperty("height");
    expect(olcu.satir).not.toHaveProperty("flexWrap"); // "%100" alt satıra inmez
    u.rerender(<SessionProgressCard {...temel} remainingSec={0} elapsedSec={7200} />);
    expect(satirOlcusu(u, "%100")).toEqual(olcu);
  });

  it.each([[360, true, 0], [412, true, 1], [1366, false, 1]])("GB-4: %s px'te ACİL DURDUR'un adı tam; telefonda iki satır, dar telefonda simgesiz; erişim adı aynı", (width, phone, icons) => {
    mockWindow = phone ? sahteTelefon({ width }) : sahteMasaustu({ width });
    const u = render(<SessionProgressCard {...temel} remainingSec={600} elapsedSec={600} />);
    const dugme = u.getByLabelText("Acil durdurma — tüm bobinleri anında durdur");
    expect(u.getByText(/^ACİL DURDUR/).props.children).toBe(phone ? "ACİL DURDUR\nTÜM BOBİNLER" : "ACİL DURDUR — TÜM BOBİNLER");
    expect(dugme.findAllByType(CircleX)).toHaveLength(icons);
    expect((StyleSheet.flatten(dugme.props.style) as { minHeight: number }).minHeight).toBeGreaterThanOrEqual(phone ? 62 : 48);
    mockWindow = undefined;
  });

  it("süresiz seansta yüzde yerine ∞, yine çubuğun satırında", () => {
    const u = render(<SessionProgressCard {...temel} durationSec={0} />);
    const suresiz = satirOlcusu(u, "∞");
    expect(suresiz.cubuk).toBe(8);
    u.rerender(<SessionProgressCard {...temel} remainingSec={600} elapsedSec={600} />);
    expect(suresiz).toEqual(satirOlcusu(u, "%8"));
  });

  it("KRİTİK: süre satırı sığmayınca sarar, süre bloğu daralmaz", () => {
    const u = render(<SessionProgressCard {...temel} remainingSec={600} elapsedSec={600} />);
    const n = satiri(u.getAllByText("10:00")[0]);
    expect(StyleSheet.flatten(n.props.style as never)).toMatchObject({ flexDirection: "row", flexWrap: "wrap" });
    for (let b = u.getAllByText("10:00")[0].parent as unknown as Dugum | null; b && b !== n; b = b.parent) {
      expect(StyleSheet.flatten(b.props.style as never) ?? {}).not.toHaveProperty("flexShrink");
    }
  });
});
