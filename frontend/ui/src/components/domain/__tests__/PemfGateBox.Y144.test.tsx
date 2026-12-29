// Author: mertaygn, cglrgrkn
/**
 * Y144 (sahip 2026-10-13) → Y369 (sahip 01-12 / 04-12) — eskiden sürülemez sonuçta "canlı E göstergesi ve 'dozu en çok belirleyen'
 * açıklaması bu sonuçtan kurulmadı" NEDEN satırı çiziliyordu (backend o sonuçtan canlı E bağlamı / EM açıklaması kurmuyordu).
 * Y369 ile hocanın EM doz vekil modelleri silindi: analiz artık HİÇBİR sonuçtan canlı E bağlamı ya da EM açıklaması kurmaz → satır
 * kalktı (sürülemez sonuçta da, sürülebilirde de YOK). Kutunun hükmü ("ESAS ALINMAZ") AYNEN kalır.
 * ⚠️ Beklenen metin BURADA sabittir.
 */
import { render } from "@testing-library/react-native";
import React from "react";

import { PemfGateBox } from "../PemfGateBox";

const ESKI_NEDEN = /Canlı E göstergesi|dozu en çok belirleyen|açıklaması bu sonuçtan/i;

it("KRİTİK Y369: sürülemez sonuçta (kabin konumu GEÇERLİ ama fantom güvenilmez) eski Y144 neden satırı YOK, hüküm KALIR", () => {
  const u = render(
    <PemfGateBox
      model="fantom"
      reliable={false}
      kapi={{
        surulebilir: false,
        pemf_gecerli: true,
        nedenler: ["guvenilir_degil"],
        mesajlar: [{ kod: "guvenilir_degil", metin: "Tümör tespiti güvenilir değil — yeniden çekin." }],
        varsayimlar: [],
      }}
    />,
  );
  expect(u.getByText("Bu sonuç bobin sürüşüne esas alınmaz:")).toBeTruthy(); // ARA DOĞRULAMA: sürülemez kolu çizildi
  expect(u.queryByTestId("pemf-kapisi-baglam-kurulmadi")).toBeNull();
  expect(u.queryByText(ESKI_NEDEN)).toBeNull();
});

it("KRİTİK Y369: PEMF girdisi GEÇERSİZ sonuçta da (petri) neden satırı YOK", () => {
  const u = render(
    <PemfGateBox
      model="petri"
      kapi={{ surulebilir: false, pemf_gecerli: false, nedenler: ["pemf_gecersiz"], mesajlar: [], varsayimlar: [] }}
    />,
  );
  expect(u.getByText("PEMF girdisi geçersiz")).toBeTruthy();
  expect(u.queryByTestId("pemf-kapisi-baglam-kurulmadi")).toBeNull();
  expect(u.queryByText(ESKI_NEDEN)).toBeNull();
});

it("KARŞIT: sürülebilir sonuçta 'ESAS ALINMAZ' ve neden satırı YOK", () => {
  const u = render(
    <PemfGateBox
      model="fantom"
      reliable
      kapi={{ surulebilir: true, pemf_gecerli: true, nedenler: [], mesajlar: [], varsayimlar: [] }}
    />,
  );
  expect(u.queryByText(/ESAS ALINMAZ/)).toBeNull();
  expect(u.queryByTestId("pemf-kapisi-baglam-kurulmadi")).toBeNull();
});

it("sunucu ileti listesi göndermezse kutu hükmü yine yazar, çökmez", () => {
  const u = render(<PemfGateBox model="petri" kapi={{ surulebilir: false, pemf_gecerli: false, nedenler: ["pemf_gecersiz"] }} />);
  expect(u.getByText("PEMF girdisi geçersiz")).toBeTruthy();
});
