// Author: mertaygn, cglrgrkn
/**
 * INC-D-61 (Y691 · A:G5b-2 KRİTİK-ADAY) — SessionProgressCard'ın boşta kolu ("Seans Bekleniyor") UX-005'ten sonra üründe hiç çizilmiyordu
 * (Kontrol ve Ana Ekran kartı yalnız etkin seansta çizer) → kol ve iki kritik metni silindi.
 *
 * SÖZLEŞME: seans etkin değilken kart HİÇBİR ŞEY çizmez — durmuş seansta "AKTİF SEANS", süre ya da durdurma düğmesi kalmaz; nabız kurulmaz.
 * Seans yeniden başlayınca aynı bileşen kartı çizer. ⚠️ MUTANT: `return null` kalkarsa 1. vaka KIRILIR (kart "AKTİF SEANS" der).
 */
import React from "react";
import { Animated } from "react-native";
import { render } from "@testing-library/react-native";
import i18n from "i18next";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";

const temel = {
  isActive: false,
  mode: "manual" as const,
  elapsedSec: 0,
  remainingSec: 600,
  durationSec: 600,
  frequencyHz: 50,
  intensityMt: 1,
  onStop: () => {},
  onEmergencyStop: () => {},
};

it("KRİTİK: seans etkin değilken hiçbir şey çizilmez, nabız kurulmaz", () => {
  const dongu = jest.spyOn(Animated, "loop");
  const u = render(<SessionProgressCard {...temel} />);
  expect(u.toJSON()).toBeNull();
  expect(dongu).not.toHaveBeenCalled();
  dongu.mockRestore();
});

it("karşıt: seans başlayınca aynı kart çizilir (AKTİF SEANS + durdurma), bitince yine kalkar", () => {
  const u = render(<SessionProgressCard {...temel} />);
  u.rerender(<SessionProgressCard {...temel} isActive />);
  expect(u.getByText(i18n.t("seans.kart.aktifSeans"))).toBeTruthy();
  expect(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi"))).toBeTruthy();
  u.rerender(<SessionProgressCard {...temel} />);
  expect(u.toJSON()).toBeNull();
});
