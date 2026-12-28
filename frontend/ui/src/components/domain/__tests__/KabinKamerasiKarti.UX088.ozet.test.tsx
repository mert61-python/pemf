// Author: mertaygn, cglrgrkn
/**
 * UX-088 (istem 136B G5b-3a, B1 AZ; mercek B): AI Pro'da "Kabin kamerası" kartı her açılışta 5 satırdı (açıklama + seçim + "Odak: otomatik —
 * bu kamera sabit odağı kabul etmiyor … bekleyin" dahil). SÖZLEŞME (`ozet`, YALNIZ AI Pro geçirir): kamera seçili VE bağlı iken kart YOK;
 * değilse tek ileti + [Kameraları tara] (açıklama ve odak satırı yok); eski sunucu bağlılığı bildirmezse gizlenmez; tarama sonucu aday
 * listesi görünür. KARŞIT: `ozet` yokken (AiHub) kart AYNEN. GEÇ GELEN VERİ: bağlılık yanıtı gelince kart kalkar. Y556: AI Pro'da kart 5
 * satırdan 0 (hazır) / 2 satıra; tık artmadı.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

jest.mock("@/services/toastBridge", () => ({ emitToast: jest.fn() }));
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockGet(...a),
  apiPost: (...a: unknown[]) => mockPost(...a),
  KAMERA_TIMEOUT_MS: 120000,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();

import { KabinKamerasiKarti } from "@/components/domain/KabinKamerasiKarti";

const SECILI = { indeks: 0, kaynak: "ayar", kimlik: { ad: "FHD Camera", vidpid: "VID_1BCF&PID_28C4" } };
const ODAK = { kip: "otomatik", neden: null };
const ACIKLAMA = /Analizin \(Fotoğraf Çek, Canlı Kamera\)/;
const ODAK_METNI = /sabit odağı kabul etmiyor/;

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
});

async function ciz(el: React.ReactElement) {
  const u = render(el);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return u;
}

it("KRİTİK UX-088: AI Pro özetinde kamera seçili + BAĞLI → kart HİÇ çizilmez", async () => {
  mockGet.mockResolvedValue({ secili: SECILI, bagli: true, guncelIndeks: 0, odak: ODAK });
  const u = await ciz(<KabinKamerasiKarti ozet />);
  expect(u.queryByTestId("kabin-kamerasi-bolumu")).toBeNull();
});

it("KRİTİK UX-088: bağlı DEĞİL / seçilmedi → tek ileti + [Kameraları tara]; açıklama ve odak satırı YOK", async () => {
  mockGet.mockResolvedValue({ secili: SECILI, bagli: false, guncelIndeks: null, odak: ODAK });
  const u = await ciz(<KabinKamerasiKarti ozet />);
  expect(u.queryByTestId("kabin-kamerasi-secili")).not.toBeNull();
  expect(u.queryByTestId("kabin-kamerasi-tara")).not.toBeNull();
  expect(u.queryByText(ACIKLAMA)).toBeNull();
  expect(u.queryByTestId("kabin-kamerasi-odak")).toBeNull();
  u.unmount();
  mockGet.mockResolvedValue({ secili: null, bagli: null, guncelIndeks: null });
  const u2 = await ciz(<KabinKamerasiKarti ozet />);
  expect(u2.queryByTestId("kabin-kamerasi-secilmedi")).not.toBeNull();
  expect(u2.queryByTestId("kabin-kamerasi-tara")).not.toBeNull();
});

it("KARŞIT (DA-19 #13): durum okunana dek yalnız KATLI kart çizilmez; AI Pro özeti kartı gösterir", async () => {
  mockGet.mockReturnValue(new Promise(() => undefined));
  const u = await ciz(<KabinKamerasiKarti ozet />);
  expect(u.queryByTestId("kabin-kamerasi-bolumu")).not.toBeNull();
  u.rerender(<KabinKamerasiKarti ozet="katli" />);
  expect(u.queryByTestId("kabin-kamerasi-bolumu")).toBeNull();
});

it("UX-088: eski sunucu bağlılığı bildirmezse (alan yok) kart GİZLENMEZ", async () => {
  mockGet.mockResolvedValue({ secili: SECILI });
  const u = await ciz(<KabinKamerasiKarti ozet />);
  expect(u.queryByTestId("kabin-kamerasi-secili")).not.toBeNull();
});

it("UX-088: bağlıyken tarama sonucu (aday listesi) görünür — kart kendiliğinden kalkmaz", async () => {
  mockGet.mockResolvedValueOnce({ secili: SECILI, bagli: false, guncelIndeks: null });
  mockPost.mockResolvedValue({ kameralar: [{ indeks: 0, genislik: 1920, yukseklik: 1080 }], secili: SECILI, bagli: true, guncelIndeks: 0 });
  const u = await ciz(<KabinKamerasiKarti ozet />);
  await act(async () => { fireEvent.press(u.getByTestId("kabin-kamerasi-tara")); });
  await act(async () => { await Promise.resolve(); });
  expect(u.queryByTestId("kabin-kamerasi-aday-0")).not.toBeNull();
});

it("KARŞIT UX-088: özetsiz (AiHub) kart AYNEN — bağlıyken de açıklama + odak satırı", async () => {
  mockGet.mockResolvedValue({ secili: SECILI, bagli: true, guncelIndeks: 0, odak: ODAK });
  const u = await ciz(<KabinKamerasiKarti />);
  expect(u.queryByTestId("kabin-kamerasi-bolumu")).not.toBeNull();
  expect(u.queryByText(ACIKLAMA)).not.toBeNull();
  expect(u.queryByText(ODAK_METNI)).not.toBeNull();
});

it("KRİTİK SIRA (K-b22 #13, AI Hub fantom — `katli`): durum okunana dek yok; seçili + bağlıysa yok; seçilmemiş / takılı değilse uyarı çıkar", async () => {
  let coz!: (v: unknown) => void;
  mockGet.mockImplementation(() => new Promise((r) => { coz = r; }));
  const u = await ciz(<KabinKamerasiKarti ozet="katli" />);
  expect(u.queryByTestId("kabin-kamerasi-bolumu")).toBeNull();
  await act(async () => { coz({ secili: SECILI, bagli: false, guncelIndeks: null }); });
  expect(u.queryByTestId("kabin-kamerasi-secili")).not.toBeNull();
  u.unmount();
  mockGet.mockResolvedValue({ secili: null, bagli: null });
  expect((await ciz(<KabinKamerasiKarti ozet="katli" />)).queryByTestId("kabin-kamerasi-secilmedi")).not.toBeNull();
  mockGet.mockResolvedValue({ secili: SECILI, bagli: true, guncelIndeks: 0 });
  expect((await ciz(<KabinKamerasiKarti ozet="katli" />)).queryByTestId("kabin-kamerasi-bolumu")).toBeNull();
});
