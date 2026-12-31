// Author: mertaygn, cglrgrkn
/** Kapalı analizin ekranı: en üstte "Salt okunur" ve neden; altındaki ekran yerinde kalır, başlatan düğme kilidi buradan okur (2.4.5 · Y839). */
import React, { useState } from "react";
import { Text } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import { AnalysisPart, useAnalysisLock } from "@/components/ai/AnalysisLock";
import { Button } from "@/components/ui/Button";
import { give, Rights } from "@/context/__tests__/accessRig";
import { lockOf } from "@/services/__tests__/accessBody";

const start = jest.fn();
function Body() {
  const [picked, setPicked] = useState(false);
  return (
    <>
      <Text onPress={() => setPicked(true)}>{picked ? "kedi.jpg" : "görüntü seç"}</Text>
      <Button label="Değerlendir" locked={useAnalysisLock()} onPress={start} />
    </>
  );
}
const draw = () => render(<Rights><AnalysisPart part="thermal"><Body /></AnalysisPart></Rights>);
beforeEach(() => start.mockClear());

it("GEÇ GELEN BİLGİ: kilit gelince satır çizilir, düğme kilitlenir, seçilen görüntü durur; hak gelince kendiliğinden açılır", () => {
  const u = draw();
  fireEvent.press(u.getByText("görüntü seç"));
  expect(!!u.queryByTestId("analiz-salt-okunur")).toBe(false);
  give({ partLocks: { thermal: lockOf("part_not_licensed", "user_not_granted") } });
  const line = within(u.getByTestId("analiz-salt-okunur"));
  expect(line.getByText(/^Salt okunur/)).toBeTruthy();
  expect(line.getByText(/^Termal kliniğinizde var, size açılmamış/)).toBeTruthy();
  expect(u.getByText("kedi.jpg")).toBeTruthy();
  fireEvent.press(u.getByLabelText("Değerlendir, kilitli"));
  expect(start).not.toHaveBeenCalled();
  give(null);
  expect(!!u.queryByTestId("analiz-salt-okunur")).toBe(false);
  fireEvent.press(u.getByLabelText("Değerlendir"));
  expect(start).toHaveBeenCalledTimes(1);
});

it("rolü analiz başlatamayan kişide de salt okunur; başka analizin kilidi bu ekrana dokunmaz", () => {
  const u = draw();
  give({ partLocks: { landmark: lockOf("part_not_licensed", "clinic_not_licensed") } });
  expect(!!u.queryByTestId("analiz-salt-okunur")).toBe(false);
  give({ role: "technician" });
  expect(u.getByTestId("analiz-salt-okunur")).toBeTruthy();
});
