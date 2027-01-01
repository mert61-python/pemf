// Author: mertaygn, cglrgrkn
/**
 * TG2b (tasarım s. 11, 12, 146) — bobin tablosu: hangi bobin çalışıyor, bağlı mı, ne ile çalışıyor. Ölçülmeyen değer "—", 0 uydurulmaz;
 * bağlantı yokken değerler soluk. Geniş kapta sütunlar, darda iki katlı satır.
 */
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { fireEvent, render, within } from "@testing-library/react-native";
import { CoilTable } from "@/components/domain/CoilTable";
import { colors } from "@/theme/tokens";
import type { CoilStatus } from "@/types/domain";

const coil = (id: number, extra: Partial<CoilStatus> = {}): CoilStatus => ({
  id, connected: true, running: false, frequencyHz: 15, dutyCycle: 40, dutyEtkin: 40, phase: 120, magneticMt: 0, objectTemp: 0, ambientTemp: 0,
  currentA: 0, stm32Driven: true, measuredFields: [], ...extra,
});
const seven = (extra: (id: number) => Partial<CoilStatus> = () => ({})) => [1, 2, 3, 4, 5, 6, 7].map((id) => coil(id, extra(id)));
type Rendered = ReturnType<typeof render>;
const row = (u: Rendered, id: number) => within(u.getByTestId(`coil-row-${id}`)).getAllByText(/./).map((x) => x.props.children as string);
/** Tablo kendi enini ölçer (yan sütun varken pencereden dardır). */
const measure = (u: Rendered, width: number) => {
  for (const x of u.UNSAFE_getAllByProps({}).filter((n) => typeof n.props.onLayout === "function" && typeof n.type === "string")) {
    fireEvent(x as never, "layout", { nativeEvent: { layout: { width } } });
  }
  return u;
};

describe("geniş", () => {
  it("boşta: durum · senkron · frekans · alan · sıcaklık; başlıkta kaç bobinin bağlı olduğu", () => {
    const u = measure(render(<CoilTable coils={seven((id) => (id === 6 ? { objectTemp: 31.26, magneticMt: 1.5, measuredFields: ["objectTemp", "magneticMt"] } : {}))} />), 900);
    expect(u.getByText("7/7 Bağlı")).toBeTruthy();
    expect(row(u, 1)).toEqual(["Bobin 1", "Hazır", "Kablolu senkron", "—", "—", "—"]);
    expect(row(u, 6)).toEqual(["Bobin 6", "Hazır", "Kablolu senkron", "—", "1,50 mT", "31,3 °C"]);
    for (const h of ["Bobin", "Durum", "Senkron", "Frekans", "Alan", "Sıcaklık"]) expect(u.getByText(h, { includeHiddenElements: true })).toBeTruthy();
    expect(u.queryByText("Duty", { includeHiddenElements: true })).toBeNull();
  });

  it("çalışırken: frekans · duty · faz; duran bobin çizgi; ölçülen alan yoksa alan sütunu yok", () => {
    const u = measure(render(<CoilTable coils={seven((id) => ({ running: id <= 3 }))} />), 900);
    expect(u.getByText("3 çalışıyor")).toBeTruthy();
    expect(row(u, 2)).toEqual(["Bobin 2", "Çalışıyor", "15 Hz", "%40", "120°", "—"]);
    expect(row(u, 5)).toEqual(["Bobin 5", "Hazır", "—", "—", "—", "—"]);
    expect(u.queryByText("Alan", { includeHiddenElements: true })).toBeNull();
    expect(u.queryByText("Senkron", { includeHiddenElements: true })).toBeNull();
  });

  it("çalışırken ölçülen alan varsa alan sütunu çizilir; doğrulanamayan sensörün yalnız nedeni", () => {
    const u = measure(render(<CoilTable coils={seven((id) => ({ running: true, ...(id === 6 ? { alanDogrulanamadi: true, magneticMt: 9, measuredFields: ["magneticMt"] } : {}) }))} />), 900);
    expect(row(u, 6)).toEqual(["Bobin 6", "Çalışıyor", "15 Hz", "%40", "120°", "—", "sensör doğrulanamadı", "—"]);
  });

  it("#Z13: 2560 px'lik ekranda yazı 1,35 kat büyür, yan sütundaki (592 px) tablo iki katlı satıra döner; öteki ekranlarda eşik aynı", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- useWindowDimensions tembel getter: yalnız modül nesnesinde casuslanır
    const size = jest.spyOn(require("react-native"), "useWindowDimensions");
    const columns = (window: number, table: number) => {
      size.mockReturnValue({ width: window, height: 1440, scale: 1, fontScale: 1 });
      const u = measure(render(<CoilTable coils={seven((id) => ({ running: id <= 2 }))} />), table);
      const wide = u.queryByText("Frekans", { includeHiddenElements: true }) !== null;
      u.unmount();
      return wide;
    };
    expect([columns(2560, 592), columns(2560, 755), columns(2560, 756)]).toEqual([false, false, true]);
    expect([columns(1920, 592), columns(1920, 560), columns(1920, 559)]).toEqual([true, true, false]);
    size.mockRestore();
  });

  it("GK6 YENİ-A18: sıcaklık sütunu en uzun başlığına (İngilizcede Temperature) yer ayırır; başlık ile değer aynı sütundadır", () => {
    const u = measure(render(<CoilTable coils={seven()} />), 760);
    const head = StyleSheet.flatten(u.getByText("Sıcaklık", { includeHiddenElements: true }).props.style);
    // Yarı kalın Latin harfinin ortalama eni yazı boyunun ~0,6 katıdır: 11 harf ≈ 6,6 kat.
    expect(head.minWidth).toBeGreaterThanOrEqual("Temperature".length * 0.6 * head.fontSize);
    const cells = u.UNSAFE_getAllByType(Text).filter((x) => StyleSheet.flatten(x.props.style)?.minWidth === head.minWidth);
    const views = u.UNSAFE_getAllByType(View).filter((x) => StyleSheet.flatten(x.props.style)?.minWidth === head.minWidth);
    expect(cells.length + views.length).toBeGreaterThanOrEqual(8); // başlık + yedi satır
  });

  it("KRİTİK (GK6 YENİ-A19): durma doğrulanmadıysa duran bobin 'Doğrulanamadı' ve uyarı renginde; çalışan ve bağlı olmayan bobinin yazısı aynı", () => {
    const u = measure(render(<CoilTable stopUnconfirmed coils={[coil(1), coil(2, { running: true }), coil(3, { connected: false })]} />), 900);
    expect([1, 2, 3].map((id) => row(u, id)[1])).toEqual(["Doğrulanamadı", "Çalışıyor", "Bağlı değil"]);
    const look = (label: string) => {
      const text = u.getByText(label);
      const dot = text.parent?.parent?.findAllByType(View).find((v: { props: { style?: unknown } }) => (StyleSheet.flatten(v.props.style as never) as { borderWidth?: number } | undefined)?.borderWidth === 1.5);
      return [StyleSheet.flatten(text.props.style).color, StyleSheet.flatten(dot?.props.style)?.borderColor];
    };
    expect(look("Doğrulanamadı")).toEqual([colors.warn, colors.warn]);
    expect(look("Çalışıyor")).toEqual([colors.accent, colors.accent]);
  });

  it("bağlı olmayan ve kablosuz bobin", () => {
    const u = measure(render(<CoilTable coils={[coil(1, { connected: false }), coil(8, { stm32Driven: false })]} />), 900);
    expect(row(u, 1).slice(1, 3)).toEqual(["Bağlı değil", "Veri bekleniyor"]);
    expect(row(u, 8).slice(1, 3)).toEqual(["Hazır", "Kablosuz senkron"]);
    expect(u.getByText("1/2 Bağlı")).toBeTruthy();
  });
});

describe("dar", () => {
  it("çalışan bobinin ayrıntısı adın altında; duran bağlı bobinde yalnız ad ve durum", () => {
    const u = measure(render(<CoilTable coils={seven((id) => ({ running: id === 1, dutyEtkin: 36, ...(id === 1 ? { magneticMt: 1.5, measuredFields: ["magneticMt"] } : {}) }))} />), 340);
    expect(row(u, 1)).toEqual(["Bobin 1", "15 Hz · Duty %40 · 120° · uygulanan %36,0 · 1,50 mT", "Çalışıyor"]);
    expect(row(u, 2)).toEqual(["Bobin 2", "Hazır"]);
    expect(u.queryByText("Frekans", { includeHiddenElements: true })).toBeNull();
  });

  it("KRİTİK (2.4.5 göz R2-22): dar satırda adsız değer yok: yüzdenin adı yazar, sıcaklık yalnız ölçülünce birimiyle çıkar", () => {
    const u = measure(render(<CoilTable coils={[coil(1, { running: true, dutyEtkin: 40, objectTemp: 31.2, measuredFields: ["objectTemp"] }), coil(2, { running: true, dutyEtkin: 40 })]} />), 340);
    expect(row(u, 1)).toEqual(["Bobin 1", "15 Hz · Duty %40 · 120°", "Çalışıyor", "31,2 °C"]);
    expect(row(u, 2)).toEqual(["Bobin 2", "15 Hz · Duty %40 · 120°", "Çalışıyor"]);
  });

  it("bağlı olmayan bobinin nedeni yazar; ölçülen alan boşta da görünür", () => {
    const u = measure(render(<CoilTable coils={[coil(1, { connected: false }), coil(6, { magneticMt: 1.5, measuredFields: ["magneticMt"] })]} />), 340);
    expect(row(u, 1)).toEqual(["Bobin 1", "Veri bekleniyor", "Bağlı değil"]);
    expect(row(u, 6)).toEqual(["Bobin 6", "1,50 mT", "Hazır"]);
  });

  it("istenen duty okunamıyor ama uygulanan ölçüldüyse uygulanan değer saklanmaz", () => {
    const u = measure(render(<CoilTable coils={[{ ...coil(1), running: true, dutyCycle: undefined, dutyEtkin: 24.9 } as never]} />), 340);
    expect(row(u, 1)).toEqual(["Bobin 1", "15 Hz · Duty — · 120° · uygulanan %24,9", "Çalışıyor"]);
  });

  it("KRİTİK: sayı olmayan değer çizgi olur, tablo çökmez", () => {
    const u = measure(render(<CoilTable coils={[{ ...coil(1), running: true, frequencyHz: undefined, dutyCycle: "x", phase: null, dutyEtkin: Number.NaN } as never]} />), 340);
    expect(row(u, 1)).toEqual(["Bobin 1", "— · Duty — · — · uygulanan —", "Çalışıyor"]);
  });
});

it("KRİTİK: bağlantı yokken değerler soluk, üstünde ne zamanın değeri olduğu; bobin hiç gelmediyse bunu söyler", () => {
  const u = render(<CoilTable coils={seven()} dimmed note={<Text>Son bilinen</Text>} />);
  expect(StyleSheet.flatten(u.getByTestId("coil-table-values").props.style).opacity).toBeLessThan(0.5);
  expect(u.getByText("Son bilinen")).toBeTruthy();
  const empty = render(<CoilTable coils={[]} />);
  expect(empty.getByText(/^Bobin verisi bekleniyor/)).toBeTruthy();
  expect(empty.queryByTestId("coil-table-values")).toBeNull();
});
