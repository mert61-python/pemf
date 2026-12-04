// Author: mertaygn, cglrgrkn
/**
 * D1.76 · İG-5.83 · Y6 — canlı E barı HESAPLANMAYAN değeri sayı gibi göstermez ('—').
 *
 * Backend (servers/efield_live.py) hesaplanmayan değer için `null` gönderir (ör. çevresi olmayan ODAK kipi; alanı ölçülmeyen
 * bobinde `achievedB_T = null`). Y369 (sahip 01-12 / 04-12): eski VEKİL model yolunun neden alanları (`egitimAraligiDisi` /
 * `bOlculmuyor` / `egitimAraligiBilinmiyor`) ve "yaklaşık" etiketi KALKTI — backend yalnız ODAK / CST değeri (`kaynak: "cst"`) gönderir.
 * Eski bar sayı olmayan değeri `0` yapıp "0,0000" çiziyordu — "ölçüldü, sıfır" diye okunur (Y6 ihlali).
 */
import React from "react";
import { render } from "@testing-library/react-native";

const mockLive: { snapshot: any } = { snapshot: null };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => mockLive,
}));

import { EFieldBar } from "../EFieldBar";

const temel = {
  avg: null,
  healthy: null,
  cancer: null,
  activeCoils: 3,
  dutySum: 0.9,
  ts: Date.now() / 1000,
};

afterEach(() => {
  mockLive.snapshot = null;
});

it("KRİTİK (İG-5.83 · Y6): hesaplanmayan E '—', '0.0000' YOK; Y369: eski `egitimAraligiDisi` gelse de eğitim aralığı nedeni YAZILMAZ", () => {
  mockLive.snapshot = { eField: { ...temel, achievedB_T: 0.0246, egitimAraligiDisi: true } };
  const u = render(<EFieldBar />);
  expect(u.getAllByText("—")).toHaveLength(2);
  expect(u.queryByText("0,0000")).toBeNull();
  expect(u.queryByText(/eğitim aralığı/i)).toBeNull();
  expect(u.getByText(/B=24,60 mT/)).toBeTruthy(); // ölçülen B şeffaf kalır
});

it("KRİTİK (D1.76 · Y6): alan ölçülmüyorsa E ve B '—'; Y369: eski `bOlculmuyor` nedeni YAZILMAZ", () => {
  mockLive.snapshot = { eField: { ...temel, achievedB_T: null, bOlculmuyor: true } };
  const u = render(<EFieldBar />);
  expect(u.getAllByText("—")).toHaveLength(2);
  expect(u.queryByText("0,0000")).toBeNull();
  expect(u.getByText(/B=— /)).toBeTruthy();
  expect(u.queryByText(/alan \(B\) ölçülmüyor|E hesaplanmadı/i)).toBeNull();
});

it("KARŞIT: hesaplanan E sayı olarak görünür, uyarı yok", () => {
  mockLive.snapshot = { eField: { ...temel, healthy: 0.02, cancer: 0.05, avg: 0.035, achievedB_T: 0.001 } };
  const u = render(<EFieldBar />);
  expect(u.getByText("0,0500")).toBeTruthy();
  expect(u.queryByText("—")).toBeNull();
  expect(u.queryByText(/eğitim aralığı dışında/i)).toBeNull();
});

it("KRİTİK Y369: kaynaksız (eski vekil) değerde 'yaklaşık' etiketi YOK ve CST etiketi UYDURULMAZ (kaynak etiketi hiç yazılmaz)", () => {
  mockLive.snapshot = { eField: { ...temel, healthy: 0.02, cancer: 0.05, avg: 0.035, achievedB_T: 0.001 } };
  const u = render(<EFieldBar />);
  expect(u.getByText("Canlı E-Alanı")).toBeTruthy(); // ARA DOĞRULAMA: bar çizildi
  expect(u.queryByTestId("efield-yaklasik")).toBeNull();
  expect(u.queryByTestId("efield-cst")).toBeNull();
  expect(u.queryByTestId("efield-cst-kuyu")).toBeNull();
  expect(u.queryByText(/Yaklaşık değer|vekil/)).toBeNull();
});

it("KRİTİK ODK8 · ODK10: ODAK seansında E havada (ortamsız; kedi) → doku / tümör içinde ÇOK DAHA DÜŞÜK olduğu SÖYLENİR", () => {
  mockLive.snapshot = { eField: { ...temel, healthy: 0.012, cancer: 0.034, avg: 0.023, achievedB_T: 0.0008, kaynak: "cst" } };
  const u = render(<EFieldBar />);
  expect(u.getByTestId("efield-cst").props.children).toBe(
    "Havada (ortamsız) hesaplanan değer — doku / tümör içindeki E çok daha düşüktür. E doğrudan ölçülmedi.",
  );
  expect(u.queryByTestId("efield-yaklasik")).toBeNull();
  expect(u.getByText("0,0340")).toBeTruthy();
});

it("KARŞIT ODK6: çevresi olmayan kipte (tüm vücut / tüm petri) sağlıklı satırı '—'", () => {
  mockLive.snapshot = { eField: { ...temel, healthy: null, cancer: 0.034, avg: 0.034, achievedB_T: 0.0008, kaynak: "cst" } };
  const u = render(<EFieldBar />);
  expect(u.getAllByText("—")).toHaveLength(1);
  expect(u.queryByText("0,0000")).toBeNull();
});
