// Author: mertaygn, cglrgrkn
/** 2.4.5 #16 — duraklayan seansta (çalışan bobin yok, seansın frekansı bilinmiyor) kart "0 Hz" yazmaz: satır çizilmez. */
import React from "react";
import { render } from "@testing-library/react-native";
import i18n from "@/i18n";
import { SessionProgressCard } from "@/components/domain/SessionProgressCard";

const card = (frequencyHz: number, bobinFrekanslari: number[] = []) => (
  <SessionProgressCard isActive paused mode="AI Pro · Petri Kuyu · Kuyu C2" elapsedSec={30} remainingSec={570} durationSec={600} frequencyHz={frequencyHz}
    bobinFrekanslari={bobinFrekanslari} intensityMt={0} onStop={() => {}} onEmergencyStop={() => {}} />
);
const shown = (u: ReturnType<typeof render>) => [u.queryAllByText(i18n.t("seans.kart.frekans")).length, u.queryAllByText(/ Hz$/).map((n) => n.props.children)];

it("KRİTİK SIRA: bilinmeyen frekansta satır yok; seansın frekansı gelince o, bobinler sürülünce onlarınki yazar", () => {
  const u = render(card(0));
  expect(shown(u)).toEqual([0, []]);
  expect(u.getByText(i18n.t("seans.kart.kalanDurdu"))).toBeTruthy();
  u.rerender(card(10));
  expect(shown(u)).toEqual([1, ["10 Hz"]]);
  u.rerender(card(0, [15, 15]));
  expect(shown(u)).toEqual([1, ["15 Hz"]]);
});
