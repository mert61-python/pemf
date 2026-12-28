// Author: mertaygn, cglrgrkn
/**
 * Erken inceleme D:G5-M → D:G5-S (Y586) — Sensörler ekranı:
 *  · INC-D-10 (G5M-PLT-4, Y306): kabin sensörü çipinin GÖRÜNEN adı "Kabin sensörü (MLX)", ekran okuyucu ise "Bobin 6 grafiğini göster/gizle"
 *    okuyordu → görme desteği kullanan hekim değeri bobin 6'nın sanıyordu. Artık ayrı etiket (TR + EN).
 *  · INC-D-11 (G5M-PLT-3): koşullu GİZLENEN denetim satırı seçimi sıfırlamıyordu — mT eğrisi / kabin çipi kapatılmışken satır kalkınca
 *    (sıcaklık ölçen kanal düştü / kabin dışı ölçen bobin kalmadı) grafik BOŞ kalıyor, geri açacak düğme yoktu. Satır gizliyken ETKİN değer:
 *    mT her zaman çizilir; tek aday (kabin) her zaman çizilir.
 *  · INC-D-15 (D-G5M-6, CLAUDE.md GEÇ GELEN VERİ): °C ekseni ve eksen düğmeleri SONRADAN gelen `measuredFields`e bağlı — ekran veri gelmeden
 *    açılır, sonra sıcaklık ölçen kanal gelir → eksen satırı ÇIKAR ve grafik °C'yi çizer (yeniden hesaplama silinirse KIRMIZI).
 */
type Bobin = { id: number; connected?: boolean; running?: boolean; measuredFields?: string[] };
let mockSnap: { coils: Bobin[] } = { coils: [] };
jest.mock("@/context/LiveDataContext", () => ({
  useLiveData: () => ({ snapshot: mockSnap, sensorHistory: {}, connectionQuality: "live", telemetryStale: false }),
}));
const mockGrafik: { visibleCoils: Set<number>; showMagnetic?: boolean; showTemp?: boolean; emptyHint?: string }[] = [];
jest.mock("@/components/visual/RealtimeChart", () => ({
  RealtimeChart: (p: { visibleCoils: Set<number>; showMagnetic?: boolean; showTemp?: boolean }) => {
    mockGrafik.push(p);
    return null;
  },
}));

import React from "react";
import { View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/lang";
import { SensorMonitorScreen } from "@/screens/SensorMonitorScreen";

const depo = { setItem: async () => undefined };
const son = () => mockGrafik[mockGrafik.length - 1];
beforeEach(() => {
  mockGrafik.length = 0;
});
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => {
    await dilSec("tr", depo);
  });
});

async function olc(u: ReturnType<typeof render>) {
  const kutular = u.UNSAFE_getAllByType(View).filter((v) => typeof v.props.onLayout === "function");
  await act(async () => {
    for (const k of kutular) fireEvent(k, "layout", { nativeEvent: { layout: { width: 700, height: 300 } } });
  });
}
/** STM 1..7 (kanal 6 = kabin sensörü alan ölçer); `ek`: kabin DIŞINDA ölçen bobinler (ESP 8) ve alanları. */
const kurulum = (ek: Record<number, string[]> = {}, kabin: string[] = ["magneticMt"]): Bobin[] =>
  [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({
    id,
    connected: id <= 7 || Boolean(ek[id]),
    running: id <= 2 || Boolean(ek[id]),
    measuredFields: id === 6 ? kabin : ek[id] ?? [],
  }));
async function ekran(coils: Bobin[]) {
  mockSnap = { coils };
  const u = render(<SensorMonitorScreen />);
  await olc(u);
  return u;
}
async function veriDegisir(u: ReturnType<typeof render>, coils: Bobin[]) {
  mockSnap = { coils };
  await act(async () => {
    u.rerender(<SensorMonitorScreen />);
  });
  await olc(u);
}

it("KRITIK INC-D-10: kabin sensörü çipinin ekran okuyucu adı 'Kabin sensörü grafiğini göster/gizle' — 'Bobin 6' DEĞİL (TR + EN)", async () => {
  const u = await ekran(kurulum({ 8: ["magneticMt"] }));
  expect(u.queryByLabelText("Kabin sensörü grafiğini göster/gizle")).not.toBeNull();
  expect(u.queryByLabelText("Bobin 6 grafiğini göster/gizle")).toBeNull();
  expect(u.queryByLabelText("Bobin 8 grafiğini göster/gizle")).not.toBeNull(); // ESP bobini kendi adıyla AYNEN
  u.unmount();
  __bayrakTestiAyarla(true);
  await act(async () => {
    await dilSec("en", depo);
  });
  const v = await ekran(kurulum({ 8: ["magneticMt"] }));
  expect(v.queryByLabelText("Show/hide cabin sensor chart")).not.toBeNull();
  expect(v.queryByLabelText("Show/hide chart for coil 6")).toBeNull();
});

it("KRITIK INC-D-11: mT kapalıyken eksen satırı kalkarsa (sıcaklık ölçen kanal düştü) grafik mT'yi YİNE çizer — boş grafik yok", async () => {
  const u = await ekran(kurulum({}, ["magneticMt", "objectTemp"]));
  fireEvent.press(u.getByText("● Manyetik (mT)"));
  expect(son().showMagnetic).toBe(false); // satır görünürken seçim geçerli
  await veriDegisir(u, kurulum({}, ["magneticMt"]));
  expect(u.queryByText("● Manyetik (mT)")).toBeNull(); // satır kalktı
  expect(son().showMagnetic).toBe(true);
  expect(son().showTemp).toBe(false);
});

it("KRITIK INC-D-11: kabin çipi kapalıyken çip satırı kalkarsa (kabin dışı ölçen kalmadı) kabin eğrisi YİNE çizilir", async () => {
  const u = await ekran(kurulum({ 8: ["magneticMt"] }));
  fireEvent.press(u.getByLabelText(/Kabin sensörü grafiğini|Bobin 6 grafiğini/));
  expect(son().visibleCoils.has(6)).toBe(false);
  await veriDegisir(u, kurulum({}));
  expect(u.queryByLabelText(/grafiğini göster\/gizle/)).toBeNull();
  expect([...son().visibleCoils]).toEqual([6]);
});

it("KRITIK INC-D-15 (geç gelen veri): ekran veri gelmeden açılır, sonra sıcaklık ölçen kanal gelir → eksen satırı ÇIKAR, °C çizilir", async () => {
  const u = await ekran([]);
  expect(u.queryByText("-- Sıcaklık (°C)")).toBeNull();
  expect(son().showTemp).toBe(false);
  await veriDegisir(u, kurulum({}, ["magneticMt", "objectTemp"]));
  expect(u.queryByText("-- Sıcaklık (°C)")).not.toBeNull();
  expect(son().showTemp).toBe(true);
  // ve ters yön: kanal düşünce satır kalkar, °C çizilmez
  await veriDegisir(u, kurulum({}, ["magneticMt"]));
  expect(u.queryByText("-- Sıcaklık (°C)")).toBeNull();
  expect(son().showTemp).toBe(false);
});

it("BG23: boş grafikte 'bobinler çalışınca' ipucu yalnız hiçbir bobin çalışmıyorken; bobin sonradan çalışınca ipucu kalkar", async () => {
  const dur = kurulum().map((c) => ({ ...c, running: false }));
  const u = await ekran(dur);
  expect(son().emptyHint).toBe("Bobinler çalışınca grafik dolar.");
  await veriDegisir(u, kurulum());
  expect(son().emptyHint).toBeUndefined();
  await veriDegisir(u, dur);
  expect(son().emptyHint).toBe("Bobinler çalışınca grafik dolar.");
});
