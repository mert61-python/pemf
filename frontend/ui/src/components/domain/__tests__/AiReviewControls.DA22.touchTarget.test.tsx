// Author: mertaygn, cglrgrkn
/**
 * DA-22: hekim değerlendirmesi düğmeleri (Onayla · Reddet · Düzelt · Vazgeç · Kaydet) ~31 px yüksekliğindeydi; dokunma hedefi kapısı
 * `s` adlı stil nesnesini çözemediği için bu dosya hep "bilinen ihlal" sayısının içinde kalıyordu. Her düğme en az 44 px.
 */
import React from "react";
import { StyleSheet } from "react-native";
import { fireEvent, render } from "@testing-library/react-native";

import { AiReviewControls } from "../AiReviewControls";

const yukseklikler = (dugmeler: { props: { style?: unknown } }[]) =>
  dugmeler.map((d) => Number((StyleSheet.flatten(d.props.style as never) as { minHeight?: number }).minHeight ?? 0));

it("değerlendirme düğmelerinin üçü de en az 44 px", () => {
  const { getAllByRole } = render(<AiReviewControls onSubmit={jest.fn()} />);
  const olcu = yukseklikler(getAllByRole("button"));
  expect(olcu).toHaveLength(3);
  expect(Math.min(...olcu)).toBeGreaterThanOrEqual(44);
});

it.each(["Yapay zekâ sonucunu reddet", "Yapay zekâ sonucunu düzelt"])("'%s' formunda Vazgeç ve Kaydet en az 44 px", (ac) => {
  const { getAllByRole, getByLabelText } = render(<AiReviewControls onSubmit={jest.fn()} />);
  fireEvent.press(getByLabelText(ac));
  const olcu = yukseklikler(getAllByRole("button"));
  expect(olcu).toHaveLength(2);
  expect(Math.min(...olcu)).toBeGreaterThanOrEqual(44);
});
