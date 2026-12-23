// Author: mertaygn, cglrgrkn
/**
 * UX-092 (istem 136B G5b-3a, B1 AZ; mercek B): "Seans/hazırlık sürerken model değiştirilemez — önce durdurun." hazırlık boyunca SÜREKLİ
 * görünüyordu. SÖZLEŞME: neden yalnız kilitli karta dokununca görünür; kilitliyken dokunuş `onSec`'i ÇAĞIRMAZ (model değişmez); kilit
 * kalkınca neden gizlenir. Kurulumu eksik kart AYNEN pasif (dokunuş hiçbir şey yapmaz). Y556: ekranda bir satır eksildi, tık artmadı.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { ModelSecimKartlari } from "../ModelSecimKartlari";

const NEDEN = "Seans sürerken model değiştirilemez — önce durdurun.";

function ciz(kilitli: boolean, onSec = jest.fn(), kurulum = {}) {
  return render(<ModelSecimKartlari modeller={["fantom", "petri"]} secili="fantom" onSec={onSec} kilitli={kilitli} kilitNedeni={NEDEN} kurulum={kurulum} />);
}

it("KRİTİK UX-092: kilitliyken neden SÜREKLİ görünmez; karta dokununca görünür ve model DEĞİŞMEZ", async () => {
  const onSec = jest.fn();
  const u = ciz(true, onSec);
  expect(u.queryByText(NEDEN)).toBeNull();
  const kart = u.getByLabelText(/Petri Kuyu/);
  expect(kart.props.accessibilityHint).toBe(NEDEN); // ekran okuyucu kilidi ipucundan duyar (RN `disabled` dokunuşu da keserdi)
  await act(async () => { fireEvent.press(kart); });
  expect(u.queryByTestId("aipro-model-kilit-nedeni")).not.toBeNull();
  expect(u.queryByText(NEDEN)).not.toBeNull();
  expect(onSec).not.toHaveBeenCalled();
});

it("UX-092: kilit kalkınca neden gizlenir; kilitsiz dokunuş modeli seçer", async () => {
  const onSec = jest.fn();
  const u = ciz(true, onSec);
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  expect(u.queryByText(NEDEN)).not.toBeNull();
  u.rerender(<ModelSecimKartlari modeller={["fantom", "petri"]} secili="fantom" onSec={onSec} kilitli={false} kilitNedeni={NEDEN} />);
  await act(async () => {});
  expect(u.queryByText(NEDEN)).toBeNull();
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  expect(onSec).toHaveBeenCalledWith("petri");
  expect(u.queryByText(NEDEN)).toBeNull();
});

it("KARŞIT UX-092: kurulumu EKSİK model kilitsizken de pasif — dokunuş seçmez", async () => {
  const onSec = jest.fn();
  const u = ciz(false, onSec, { petri: "eksik" });
  expect(u.getByLabelText(/Petri Kuyu/).props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
  expect(u.getByLabelText(/Petri Kuyu/).props.accessibilityHint).toBeUndefined();
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  expect(onSec).not.toHaveBeenCalled();
});

it("UX-092: yeniden kilitlenince (yeni hazırlık) eski dokunuşun nedeni GERİ GELMEZ — yalnız yeni dokunuşta", async () => {
  const onSec = jest.fn();
  const u = ciz(true, onSec);
  await act(async () => { fireEvent.press(u.getByLabelText(/Petri Kuyu/)); });
  expect(u.queryByText(NEDEN)).not.toBeNull();
  u.rerender(<ModelSecimKartlari modeller={["fantom", "petri"]} secili="fantom" onSec={onSec} kilitli={false} kilitNedeni={NEDEN} />);
  await act(async () => {});
  u.rerender(<ModelSecimKartlari modeller={["fantom", "petri"]} secili="fantom" onSec={onSec} kilitli kilitNedeni={NEDEN} />);
  await act(async () => {});
  expect(u.queryByText(NEDEN)).toBeNull();
});
