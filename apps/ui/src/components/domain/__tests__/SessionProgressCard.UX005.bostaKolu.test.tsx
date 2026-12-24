// Author: mertaygn, cglrgrkn
/**
 * UX-005 sonrası SessionProgressCard'ın boşta kolu (`isActive=false` → "Seans Bekleniyor" kartı) üründe ÇİZİLMİYOR (Kontrol + Ana Ekran kartı yalnız
 * etkin seansta çizer) — ama bileşen sözleşmesi ve metinleri KRİTİK listede (seans.kart.bekleniyor / bekleniyorAlt; yalnız D değiştirir), kol
 * kaldırılana dek (KRİTİK-ADAY → D) davranışı burada kilitli: boşta bekleme kartı, ACİL DURDUR / Durdur / süre YOK, nabız kurulmaz.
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
  remainingSec: 0,
  durationSec: 0,
  frequencyHz: 0,
  intensityMt: 0,
  onStop: () => {},
  onEmergencyStop: () => {},
};

it("boşta: bekleme kartı (başlık + alt metin); durdurma / süre / nabız YOK", () => {
  const dongu = jest.spyOn(Animated, "loop");
  const u = render(<SessionProgressCard {...temel} />);
  expect(u.queryByText(i18n.t("seans.kart.bekleniyor"))).not.toBeNull();
  expect(u.queryByText(i18n.t("seans.kart.bekleniyorAlt"))).not.toBeNull();
  expect(u.queryByTestId("seans-nabiz-noktasi")).toBeNull();
  expect(u.queryByLabelText(i18n.t("seans.kart.durdurEtiketi"))).toBeNull();
  expect(dongu).not.toHaveBeenCalled();
  dongu.mockRestore();
});
