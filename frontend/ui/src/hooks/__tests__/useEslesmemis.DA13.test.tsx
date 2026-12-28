// Author: mertaygn, cglrgrkn
/** DA-13 — `useEslesmemis`: GEÇ GELEN VERİ — ret ekran çizildikten sonra gelir, eşleşme tamamlanınca kalkar; takılma anındaki sinyal kaçmaz. */
import { act, render } from "@testing-library/react-native";
import React, { useEffect } from "react";
import { Text } from "react-native";

import { useEslesmemis } from "@/hooks/useEslesmemis";
import { eslesmeGerekli, eslesmeRehberiDinle, eslesmeRehberiniAc, eslesmeTamam } from "@/services/eslesmeDurumu";

function Ekran({ cocuk }: { cocuk?: React.ReactNode }) {
  return <><Text>{useEslesmemis() ? "ESLESMEMIS" : "NORMAL"}</Text>{cocuk}</>;
}
afterEach(() => { act(() => eslesmeTamam()); });

it("KRİTİK SIRA: sinyal sonradan gelince değişir, eşleşince geri döner; sökülünce dinlemez", () => {
  const u = render(<Ekran />);
  expect(u.queryByText("NORMAL")).not.toBeNull();
  act(() => eslesmeGerekli());
  expect(u.queryByText("ESLESMEMIS")).not.toBeNull();
  act(() => eslesmeTamam());
  expect(u.queryByText("NORMAL")).not.toBeNull();
  u.unmount();
  act(() => eslesmeGerekli());
});

it("rehber dinleyicisi bırakılınca bir daha çağrılmaz (sökülmüş kabuk rehber açmaz)", () => {
  const ac = jest.fn();
  const birak = eslesmeRehberiDinle(ac);
  eslesmeRehberiniAc();
  expect(ac).toHaveBeenCalledTimes(1);
  birak();
  eslesmeRehberiniAc();
  expect(ac).toHaveBeenCalledTimes(1);
});

it("takılırken var olan sinyal ilk çizimde görünür", () => {
  eslesmeGerekli();
  expect(render(<Ekran />).queryByText("ESLESMEMIS")).not.toBeNull();
});

it("KRİTİK: sinyal çizim ile dinleyicinin takılması ARASINDA gelirse kaçmaz", () => {
  function Erken() { useEffect(() => { eslesmeGerekli(); }, []); return null; } // çocuğun etkisi üst bileşeninkinden ÖNCE koşar
  expect(render(<Ekran cocuk={<Erken />} />).queryByText("ESLESMEMIS")).not.toBeNull();
});
