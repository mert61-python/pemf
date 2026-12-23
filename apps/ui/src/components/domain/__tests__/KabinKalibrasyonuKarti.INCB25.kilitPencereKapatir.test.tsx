// Author: mertaygn, cglrgrkn
/**
 * INC-B-25 · PUI-6 (erken inceleme B:G5b-3b G5b3b-PUI-6, Y660 — DÜŞÜK). ÖLÇÜLEN (yayin a1a74916): Servis ya da Kurulum penceresi açıkken kart
 * kilitlenirse (hazırlık / seans başka istemciden başladı → `running`) kilitli erken dönüş pencereleri sökmüş ama `servisAcik` /
 * `kurulumAcik` true kalıyordu; kilit kalkınca pencere kullanıcı istemeden ekrana yeniden çıkıyordu (sihirbaz baştan).
 * SÖZLEŞME: kilit pencereleri KAPATIR (gizlemez) — kilit kalkınca pencere kendiliğinden açılmaz.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: jest.fn(async () => null),
  KAMERA_TIMEOUT_MS: 120000,
  AI_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
jest.mock("@/components/domain/AnalizKosulu", () => ({
  ...jest.requireActual("@/components/domain/AnalizKosulu"),
  kabinKamerasiKullanilir: () => false,
}));

import { KabinKalibrasyonuKarti } from "@/components/domain/KabinKalibrasyonuKarti";

const HAZIR = { var: true, gecerli: true, kaynak: "isaret", tarih: "2026-12-23T18:00:00+0300", isaret: { gecerli: true, gorunen: 9, toplam: 9 }, olculenLensTabanCm: 38.8, tabanYukseltmesiCm: 0 };
const YOK = { var: false, gecerli: false, kaynak: null, hataMetni: "Kalibrasyon yok", isaret: null };

async function ciz(d: unknown, kilitli: boolean, e?: ReturnType<typeof render>) {
  mockGet.mockResolvedValue(d);
  if (e) e.rerender(<KabinKalibrasyonuKarti model="petri" kilitli={kilitli} />);
  const r = e ?? render(<KabinKalibrasyonuKarti model="petri" kilitli={kilitli} />);
  await act(async () => {});
  return r;
}

it("INC-B-25 PUI-6: Servis açıkken kart kilitlenip kilit kalkınca Servis KENDİLİĞİNDEN yeniden açılmaz", async () => {
  const e = await ciz(HAZIR, false);
  fireEvent.press(e.getByTestId("kabin-kalibrasyonu-gelismis-ac"));
  expect(e.queryByTestId("kabin-servisi")).not.toBeNull();
  await ciz(HAZIR, true, e);
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
  await ciz(HAZIR, false, e);
  expect(e.queryByTestId("kabin-servisi")).toBeNull();
});

it("INC-B-25 PUI-6: kurulum sihirbazı açıkken kart kilitlenip kilit kalkınca sihirbaz KENDİLİĞİNDEN yeniden açılmaz", async () => {
  const e = await ciz(YOK, false);
  fireEvent.press(e.getByTestId("kabin-kurulum-ac"));
  expect(e.queryByTestId("kabin-kurulum")).not.toBeNull();
  await ciz(YOK, true, e);
  await ciz(YOK, false, e);
  expect(e.queryByTestId("kabin-kurulum")).toBeNull();
});
