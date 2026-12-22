// Author: mertaygn, cglrgrkn
/**
 * SHP-17 (telefon + bilgisayar ölçümü, istem 136 G5-K) — SÜREKLİ ANİMASYON: telefonda Ana Ekran ve Kontrol BOŞTA saniyede ~66 kare
 * çiziyordu (bir çekirdeğin %26–41'i); kaynak `StatusPill` ve `SessionProgressCard` içindeki SONSUZ `Animated.loop`. Bilgisayarda Kontrol
 * seans sürerken ana iş parçacığının %45'i.
 * KARAR (SURUM-243 SHP-17): nabız sürekli değil — durum değişince birkaç atım, sonra durur.
 * SÖZLEŞME: iki animasyon da SONLU `iterations` ile kurulur (StatusPill 3, seans kartı 2); "hareketi azalt" / bayat veri / boşta hiç
 * kurulmaz (eski davranış). Ölçü (kare / işlemci) SESSİZ-ÖLÇÜM'de alınır (DY2 bitmeden ALINMAZ — R243 ORTAK §5).
 */
import React from "react";
import { Animated } from "react-native";
import { render } from "@testing-library/react-native";
import { StatusPill } from "@/components/ui/StatusPill";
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

let dongu: jest.SpyInstance;
beforeEach(() => {
  dongu = jest.spyOn(Animated, "loop");
});
afterEach(() => dongu.mockRestore());

const tekrarlar = () => dongu.mock.calls.map((c) => (c[1] as { iterations?: number } | undefined)?.iterations);

describe("SHP-17 — sonsuz nabız YOK", () => {
  it("KRİTİK: StatusPill 'online' → nabız SONLU (3 atım)", () => {
    render(<StatusPill label="Donanım" state="online" />);
    expect(tekrarlar()).toEqual([3]);
  });

  it("StatusPill 'offline' → nabız hiç kurulmaz", () => {
    render(<StatusPill label="Donanım" state="offline" />);
    expect(dongu).not.toHaveBeenCalled();
  });

  it("KRİTİK: seans kartı aktifken → nabız SONLU (2 atım)", () => {
    render(<SessionProgressCard {...temel} />);
    expect(tekrarlar()).toEqual([2]);
  });

  it("seans kartı bayat veride → nabız kurulmaz (canlı izlenimi verilmez)", () => {
    render(<SessionProgressCard {...temel} stale />);
    expect(dongu).not.toHaveBeenCalled();
  });
});
