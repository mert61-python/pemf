// Author: mertaygn, cglrgrkn
/** «ÖRNEK» kartı (Y709): her tür ürünün AYNI metnini, «ÖRNEK» etiketiyle gösterir; dokunulamaz ve alarm olarak duyurulmaz. */
import React from "react";
import { render } from "@testing-library/react-native";
import { OrnekUyari, type OrnekTuru } from "@/ogretici/OrnekUyari";
import ai from "@/i18n/tr/ai.json";
import { kritikMetin } from "@/i18n/kritik";
import guvenlik from "@/i18n/tr/guvenlik.json";

const BEKLENEN: Record<OrnekTuru, [string, string]> = {
  mandal: [guvenlik.mandal.baslik, guvenlik.mandal.onceSifirla],
  teyitsiz: [kritikMetin("guvenlik.acilDurdur.teyitsizBaslik"), kritikMetin("guvenlik.acilDurdur.teyitsizGovde")],
  agriYok: [ai.fgs.agriYok.baslik.replace("{{s}}", "1"), ai.fgs.agriYok.metin],
  yuzYok: [ai.fgs.yuzYok.baslik, ai.fgs.yuzYok.metin],
};

it.each(Object.entries(BEKLENEN) as [OrnekTuru, [string, string]][])("KRİTİK: %s — ürün metni + ÖRNEK etiketi, dokunulamaz, uyarı rolü yok", (tur, [baslik, govde]) => {
  const u = render(<OrnekUyari tur={tur} />);
  for (const m of ["ÖRNEK", baslik, govde]) expect(u.queryAllByText(m)).toHaveLength(1);
  const kart = u.getByTestId(`ogretici-ornek-${tur}`);
  expect(kart.props.pointerEvents).toBe("none");
  expect(u.queryAllByRole("alert")).toHaveLength(0);
});
