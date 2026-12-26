// Author: mertaygn, cglrgrkn
/**
 * CY1 c (istem 70 · Y345-3) — FK K1 d2 hazır noktalarının AD GERİ DÖNÜŞÜ: seçili dilde ad BOŞSA Türkçe ad gösterilir ve nota yazılır
 * (`SensorKonumuFormu.tsx` `n.ad[dil] || n.ad.tr` — çip metni + `hazirSec`). Bu iki kısmi dal (satır 90 / 123) FK-K1'de testsizdi;
 * GitHub'da fark kapsamı kapısı (taban production-hardening) frontend'i KIRMIZI yaptı (istem 66 CT3). YALNIZ test — ürün dosyası değişmez.
 * GERÇEK: KabinSensoruKarti, SensorKonumuFormu, katalog; sahte: apiClient + canlı veri bağlamı (OYZ4-sensorKonumu.HAZIR.FK1 ile aynı düzen).
 */
import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";

const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
  apiDelete: jest.fn(),
  platformAlert: jest.fn(),
}));
let mockSnap: unknown = null;
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => ({ snapshot: mockSnap }) }));

import { KabinSensoruKarti } from "@/components/domain/KabinSensoruKarti";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { dilSec } from "@/i18n";

const depo = { setItem: async () => undefined };
/** İngilizce adı EKSİK (boş) nokta + karşıt olarak iki dilli nokta. */
const HAZIR = [
  { ad: { tr: "Kedi ön · böbrek", en: "" }, sol_cm: 21.5, on_cm: 18, yukseklik_cm: 7.25 },
  { ad: { tr: "Kedi orta · karaciğer", en: "Cat orta · liver" }, sol_cm: 28.2, on_cm: 20, yukseklik_cm: 7.25 },
];

beforeEach(() => {
  mockApiGet.mockReset();
  mockApiPost.mockReset();
  mockSnap = { coils: [{ id: 6, magneticMt: 0.8, measuredFields: ["magneticMt"] }], activeTreatment: { isActive: true } };
});
afterEach(async () => {
  mockSnap = null;
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

async function enFormAc() {
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
  mockApiGet.mockResolvedValue({ aktif: true, konum: null, hazir: HAZIR });
  const u = render(<KabinSensoruKarti />);
  await waitFor(() => expect(mockApiGet).toHaveBeenCalledWith("/session/sensor_konumu", null, { silent: true }));
  fireEvent.press(u.getByTestId("kabin-sensoru-konum-dugmesi"));
  return u;
}

it("KRİTİK EN'de adı EKSİK hazır nokta: çip TÜRKÇE adı gösterir, dokununca not TÜRKÇE adla dolar ve kayıt o adla gider", async () => {
  mockApiPost.mockResolvedValue({ status: "success" });
  const u = await enFormAc();
  expect(u.getByTestId("sensor-konumu-hazir-0")).toHaveTextContent("Kedi ön · böbrek");
  fireEvent.press(u.getByTestId("sensor-konumu-hazir-0"));
  expect(u.getByTestId("sensor-konumu-sol").props.value).toBe("21.5");
  expect(u.getByTestId("sensor-konumu-not").props.value).toBe("Kedi ön · böbrek");
  await act(async () => {
    fireEvent.press(u.getByTestId("sensor-konumu-kaydet"));
  });
  expect(mockApiPost).toHaveBeenCalledWith(
    "/session/sensor_konumu",
    { serbest: false, solCm: 21.5, onCm: 18, yukseklikCm: 7.25, notMetni: "Kedi ön · böbrek" },
    null,
    expect.anything(),
  );
});

it("KARŞIT aynı listede İngilizce adı OLAN nokta EN'de İngilizce kalır (geri dönüş yalnız eksik adda)", async () => {
  const u = await enFormAc();
  expect(u.getByTestId("sensor-konumu-hazir-1")).toHaveTextContent("Cat orta · liver");
  fireEvent.press(u.getByTestId("sensor-konumu-hazir-1"));
  expect(u.getByTestId("sensor-konumu-not").props.value).toBe("Cat orta · liver");
});
