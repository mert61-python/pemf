// Author: mertaygn, cglrgrkn
/**
 * GK6 YENİ-A17 — kart ACİL DURDUR'dan sonra durduğunu söyler. "durduruldu" yalnız canlı seans göstergesi kapalıyken (`stale`) yazılır; durdurma
 * düğmeleri yerinde kalır, renk uyarı ya da "sürüyor" yeşili değildir.
 */
import React from "react";
import { StyleSheet } from "react-native";
import { render } from "@testing-library/react-native";
import i18n from "@/i18n";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";
import { kritikMetin } from "@/i18n/critical";
import { colors } from "@/theme/tokens";

const card = (extra: object = {}) => (
  <SessionProgressCard isActive mode="Manuel" elapsedSec={60} remainingSec={540} durationSec={600} frequencyHz={50} intensityMt={1.5}
    onStop={() => {}} onEmergencyStop={() => {}} stale stopped {...extra} />
);
const text = () => kritikMetin("guvenlik.acilDurdur.durduruldu");

it("durdu: uyarı yok, düğmeler yerinde, renk nötr", () => {
  const u = render(card());
  expect(StyleSheet.flatten(u.getByText(text()).props.style).color).toBe(colors.text);
  expect(u.queryByRole("alert")).toBeNull();
  expect(u.getByLabelText(kritikMetin("guvenlik.acilDurdur.seansKartiEtiketi"))).toBeTruthy();
  expect(u.getByLabelText(i18n.t("seans.kart.durdurEtiketi"))).toBeTruthy();
});

it("canlı seansta 'durduruldu' yazılmaz; ilk ölçüm beklenirken 'başlıyor' da yazılmaz", () => {
  const u = render(card({ stale: false }));
  expect([u.queryAllByText(text()).length, u.queryAllByText(i18n.t("seans.kart.aktifSeans")).length]).toEqual([0, 1]);
  const early = render(card({ awaitingFirstData: true, elapsedSec: 0 }));
  expect([early.queryAllByText(text()).length, early.queryAllByText(i18n.t("seans.kart.basliyor")).length]).toEqual([1, 0]);
});
