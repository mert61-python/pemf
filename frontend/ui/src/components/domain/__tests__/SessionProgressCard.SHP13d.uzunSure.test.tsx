// Author: mertaygn, cglrgrkn
/**
 * SHP-13 d (kart kolu · tara.py 21-12, 360 × 800, Kontrol seans sürerken) — kalan süre 100 dakikanın üstünde KESİK: "175:17" metni 91 px
 * isterken süre bloğuna 81 px kalıyordu ("175…"). react-native-web `adjustsFontSizeToFit` uygulamaz → web'de küçültme hiç olmuyordu.
 * SÖZLEŞME: (1) altı karakterlik süre ("175:17", "120:00") belirlenimci olarak küçük yazıyla çizilir (web + yerel aynı); beş karakter ve
 * altı başlık boyunda; (2) ortadaki yüzde bloğu yanlardaki süre bloklarından DAR (süreye yer kalır); (3) biçim 'mm:ss' ve tek satır AYNEN.
 */
import React from "react";
import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { typography } from "@/theme/tokens";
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
const boyut = (e: { props: { style?: unknown } }) => (StyleSheet.flatten(e.props.style as never) as { fontSize: number }).fontSize;

describe("SHP-13 d — 100 dakikanın üstündeki süre kesilmez", () => {
  it("KRİTİK: altı karakterlik kalan süre ('175:17') başlık boyundan KÜÇÜK yazılır, tek satır", () => {
    const u = render(<SessionProgressCard {...temel} durationSec={10800} remainingSec={175 * 60 + 17} elapsedSec={300} />);
    const kalan = u.getByText("175:17");
    expect(boyut(kalan)).toBeLessThan(typography.title);
    expect(kalan.props.numberOfLines).toBe(1);
  });

  it("son dakikada kalan süre kırmızı (yeniden düzenlenen stil dizisinde renk kuralı AYNEN)", () => {
    const u = render(<SessionProgressCard {...temel} durationSec={600} remainingSec={45} elapsedSec={555} />);
    expect((StyleSheet.flatten(u.getByText("00:45").props.style) as { color: string }).color).toBe("#ef4444");
  });

  it("beş karakterlik süre ('25:00') başlık boyunda kalır", () => {
    const u = render(<SessionProgressCard {...temel} durationSec={3000} remainingSec={1500} elapsedSec={1500} />);
    expect(boyut(u.getAllByText("25:00")[0])).toBe(typography.title);
  });

  it("KRİTİK: ortadaki yüzde bloğu süre bloklarından dar (esneklik payı < 1)", () => {
    const u = render(<SessionProgressCard {...temel} remainingSec={600} elapsedSec={600} />);
    type Dugum = { parent?: unknown; props?: { style?: unknown } };
    let n: Dugum | undefined = u.getByText("%8") as unknown as Dugum;
    let esnek: number | undefined;
    for (let i = 0; i < 6 && n; i++) {
      const st = StyleSheet.flatten(n.props?.style as never) as { flex?: number } | undefined;
      if (st && st.flex !== undefined) { esnek = st.flex; break; }
      n = n.parent as typeof n;
    }
    expect(esnek).toBeDefined();
    expect(esnek!).toBeLessThan(1);
  });
});
