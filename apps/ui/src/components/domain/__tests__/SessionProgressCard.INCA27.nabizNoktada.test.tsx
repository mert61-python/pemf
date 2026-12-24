// Author: mertaygn, cglrgrkn
/**
 * INC-A-27 (Y635 · A:G5b-1a K16 = SHP-12 c (b) "kart öteki kartlardan geniş", DÜŞÜK) — etkin seansta SessionProgressCard TÜM KARTI 1,08
 * ölçekle nabızlatıyordu: kart nabız boyunca komşu karta değiyor, Kontrol'de "kart ötekilerden geniş" görünüyordu (tezgâh notu).
 * KURAL: nabız YALNIZ durum noktasında (`seans-nabiz-noktasi`); kartın hiçbir atasında ölçek dönüşümü yok. SHP-17 (sonlu 2 atım, bayat
 * veride hiç) AYNEN.
 */
import React from "react";
import { Animated, StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";

const temel = {
  isActive: true,
  mode: "manual" as const,
  elapsedSec: 10,
  remainingSec: 600,
  durationSec: 1200,
  frequencyHz: 10,
  intensityMt: 1.5,
  onStop: () => {},
  onEmergencyStop: () => {},
};

type Dugum = { props: { style?: unknown; testID?: string }; parent: Dugum | null };
const donusum = (d: Dugum) => (StyleSheet.flatten(d.props.style as never) as { transform?: unknown[] } | undefined)?.transform;

describe("INC-A-27 — seans kartı nabzı yalnız durum noktasında", () => {
  it("KRİTİK: nokta ölçekle nabızlar; kartın / atalarının HİÇBİRİNDE dönüşüm yok", () => {
    const u = render(<SessionProgressCard {...temel} />);
    const nokta = u.getByTestId("seans-nabiz-noktasi") as unknown as Dugum;
    const t = donusum(nokta) as { scale?: unknown }[] | undefined;
    expect(t?.some((x) => x.scale instanceof Animated.Value || typeof x.scale === "number")).toBe(true);
    // noktanın kendi Animated sarmalayıcısı (aynı testID) dışındaki her ata
    for (let d = nokta.parent; d; d = d.parent) if (d.props.testID !== "seans-nabiz-noktasi") expect(donusum(d)).toBeUndefined();
  });

  it("KARŞIT: bayat veride nokta da nabızlamaz (ölçek 1, döngü yok)", () => {
    const dongu = jest.spyOn(Animated, "loop");
    const u = render(<SessionProgressCard {...temel} stale />);
    expect(dongu).not.toHaveBeenCalled();
    dongu.mockRestore();
    expect(u.queryByTestId("seans-nabiz-noktasi")).not.toBeNull();
  });
});
