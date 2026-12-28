// Author: mertaygn, cglrgrkn
/**
 * UX-089 (istem 136B G5b-3a, B1 AZ; mercek B): petri panelinde 19–24 satırlık hedef listesi sayfayı ~6,5 ekrana uzatıyordu. SÖZLEŞME: hedef
 * sayısı HEDEF_LISTESI_KATLAMA_ESIGI'nin (6) üstündeyse liste katlı başlar — tek satır "Hedefler (n)" + ok simgesi; dokununca açılır / kapanır;
 * açıkken satıra dokunmak seçer (aynı `onSec`). Eşik ve altında (fantom 2–3 hedef) liste AYNEN açık. Y556: kaydırma ~6,5 → ~2 ekran.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { HEDEF_LISTESI_KATLAMA_ESIGI, HedefListesi } from "../TargetPicker";

const hedefler = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, label: `Kuyu ${i + 1}`, reliability: 0.9 }));

it("KRİTİK UX-089: eşiğin üstünde (19 kuyu) liste KATLI — tek başlık satırı, satır yok; dokununca açılır, seçim çalışır, yine katlanır", async () => {
  const onSec = jest.fn();
  const u = render(<HedefListesi hedefler={hedefler(19) as never} seciliId={0} onSec={onSec} />);
  const acik = () => u.getByTestId("hedef-listesi-ac").props.accessibilityState.expanded;
  expect(u.queryByText("Hedefler (19)")).not.toBeNull();
  expect(acik()).toBe(false);
  expect(u.queryByTestId("hedef-satir-1")).toBeNull();
  await act(async () => { fireEvent.press(u.getByTestId("hedef-listesi-ac")); });
  expect(acik()).toBe(true);
  expect(u.queryByTestId("hedef-satir-19")).not.toBeNull();
  await act(async () => { fireEvent.press(u.getByTestId("hedef-satir-7")); });
  expect(onSec).toHaveBeenCalledWith(7);
  await act(async () => { fireEvent.press(u.getByTestId("hedef-listesi-ac")); });
  expect(u.queryByTestId("hedef-satir-1")).toBeNull();
});

it("KARŞIT UX-089: eşikte ve altında (fantom) liste AÇIK, başlık AYNEN", () => {
  const u = render(<HedefListesi hedefler={hedefler(HEDEF_LISTESI_KATLAMA_ESIGI) as never} seciliId={0} onSec={jest.fn()} />);
  expect(u.queryByTestId("hedef-listesi-ac")).toBeNull();
  expect(u.queryByTestId(`hedef-satir-${HEDEF_LISTESI_KATLAMA_ESIGI}`)).not.toBeNull();
  expect(u.queryByText("Hedefler (kare üstünden ya da buradan seçin)")).not.toBeNull();
});
