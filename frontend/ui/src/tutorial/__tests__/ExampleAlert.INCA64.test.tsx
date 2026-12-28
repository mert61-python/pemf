// Author: mertaygn, cglrgrkn
/** «ÖRNEK» kartı (Y709): her tür ürünün AYNI metnini, «ÖRNEK» etiketiyle gösterir; dokunulamaz ve alarm olarak duyurulmaz. */
import React from "react";
import { render, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { kontrast } from "@/screens/__tests__/patientScreenRig";
import { colors, typography } from "@/theme/tokens";
import { ExampleAlert, type OrnekTuru } from "@/tutorial/ExampleAlert";
import ai from "@/i18n/tr/ai.json";
import { kritikMetin } from "@/i18n/critical";
import guvenlik from "@/i18n/tr/safety.json";

const BEKLENEN: Record<OrnekTuru, string[]> = {
  mandal: [guvenlik.mandal.baslik, guvenlik.mandal.onceSifirla],
  teyitsiz: [kritikMetin("guvenlik.acilDurdur.teyitsizBaslik"), kritikMetin("guvenlik.acilDurdur.teyitsizGovde")],
  agriYok: [ai.fgs.agriYok.baslik.replace("{{s}}", "1"), ai.fgs.agriYok.metin, ai.ortak.noktaGorunurluguUyarisi], // DA-39: puanın çekincesi de
  yuzYok: [ai.fgs.yuzYok.baslik, ai.fgs.yuzYok.metin],
};

it("KRİTİK (INC-A-69 (6) · PLT-7): kartı gerçek alarmdan ayıran ÖRNEK etiketi okunur — karşıtlık ≥ 4,5:1, alarm başlığından küçük değil", () => {
  const u = render(<ExampleAlert tur="teyitsiz" />);
  const etiket = StyleSheet.flatten(u.getByText("ÖRNEK").props.style) as { color: string; fontSize: number };
  expect(kontrast(etiket.color, colors.panel)).toBeGreaterThanOrEqual(4.5);
  expect(etiket.fontSize).toBeGreaterThanOrEqual(typography.body);
});

it.each(Object.entries(BEKLENEN) as [OrnekTuru, string[]][])("KRİTİK: %s — ürün metni + ÖRNEK etiketi, dokunulamaz, uyarı rolü yok", (tur, metinler) => {
  const u = render(<ExampleAlert tur={tur} />);
  const kart = u.getByTestId(`ogretici-ornek-${tur}`);
  expect(within(kart).queryAllByText(/./).map((n) => n.props.children)).toEqual(["ÖRNEK", ...metinler]);
  expect(kart.props.pointerEvents).toBe("none");
  expect(u.queryAllByRole("alert")).toHaveLength(0);
});
