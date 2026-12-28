// Author: mertaygn, cglrgrkn
/** TG2b — Ana Ekran'ın küçük yardımcıları: tür adı, kabin içeriği, kısa tarih, özetin ikiye bölünmesi, simgeler. */
import React from "react";
import { act, render } from "@testing-library/react-native";
import i18n, { dilSec } from "@/i18n";
import { __bayrakTestiAyarla } from "@/i18n/dil";
import { SampleIcon, SpeciesIcon } from "@/components/domain/SubjectIcon";
import { splitSummary } from "@/utils/anaEkran";
import { cabinContent } from "@/utils/cabinContent";
import { shortDateTime } from "@/utils/shortDateTime";
import { speciesKind, speciesLabel } from "@/utils/species";

const store = { setItem: async () => undefined };
const english = async () => {
  __bayrakTestiAyarla(true);
  await act(async () => { await dilSec("en", store); });
};
afterEach(async () => {
  __bayrakTestiAyarla(null);
  await act(async () => { await dilSec("tr", store); });
});
const t = i18n.t.bind(i18n);

describe("tür adı", () => {
  it.each([
    ["Kedi", "cat"], [" kedi ", "cat"], ["Cat", "cat"], ["KÖPEK", "dog"], ["dog", "dog"], ["Tavşan", null], ["", null], [null, null], [undefined, null],
  ])("%p → %p", (written, kind) => expect(speciesKind(t, written)).toBe(kind));

  it("KRİTİK (s. 171–176): Türkçe yazılmış kayıt İngilizce ekranda 'Cat' / 'Dog'; başka tür yazıldığı gibi", async () => {
    expect(["Kedi", "Köpek", " Tavşan ", null].map((x) => speciesLabel(t, x))).toEqual(["Kedi", "Köpek", "Tavşan", ""]);
    await english();
    expect(["Kedi", "Köpek", "Tavşan"].map((x) => speciesLabel(t, x))).toEqual(["Cat", "Dog", "Tavşan"]);
  });
});

it("kabin içeriği: hastanın türü; tür seçilmediyse kedi; kedi ve köpek dışında BOŞ; araştırmada plaka ya da fantom", () => {
  expect([cabinContent(t, false, "Köpek"), cabinContent(t, false, "Kedi"), cabinContent(t, false), cabinContent(t, false, " "), cabinContent(t, false, "Tavşan")])
    .toEqual(["dog", "cat", "cat", "cat", undefined]);
  expect([cabinContent(t, true), cabinContent(t, true, "Fantom A"), cabinContent(t, true, null, "AI Pro · Phantom")]).toEqual(["plate", "phantom", "phantom"]);
});

it("kısa tarih: bu yıl gün.ay · saat, başka yılda yıl da; saatsiz kayıtta saat uydurulmaz; çözülemeyen '—'", async () => {
  const now = new Date(2026, 11, 28);
  expect(shortDateTime("2026-12-26T11:00:00", now)).toBe("26.12 · 11:00");
  expect(shortDateTime("2025-12-26T11:00:00", now)).toBe("26.12.2025 · 11:00");
  expect(shortDateTime("", now)).toBe("—");
  await english();
  expect(shortDateTime("2026-12-26T11:00:00", now)).toBe("26/12 · 11:00");
});

it("özet: ilk ayraçtan başlık + alt satır; ayraçsız cümle bütün kalır, sondaki nokta düşer", () => {
  expect(splitSummary("Cihaz hazır · 7/7 bobin bağlı")).toEqual({ title: "Cihaz hazır", detail: "7/7 bobin bağlı" });
  expect(splitSummary("Kart bulunamadı. Kabloyu takın.")).toEqual({ title: "Kart bulunamadı", detail: "Kabloyu takın." });
  expect(splitSummary("Bekleniyor.")).toEqual({ title: "Bekleniyor", detail: "" });
});

it("simgeler: tür ve örnek ayırt edilir, tanınmayan boş kalmaz", () => {
  const drawing = (node: React.ReactElement) => JSON.stringify(render(node).toJSON());
  const animals = ["Kedi", "Köpek", "Tavşan"].map((x) => drawing(<SpeciesIcon species={x} />));
  const samples = ["em_petri", "Fantom A", "kidney_ct", "Örnek 3", null].map((x) => drawing(<SampleIcon hint={x} />));
  expect(new Set(animals).size).toBe(3);
  expect(new Set(samples).size).toBe(4); // "Örnek 3" ile adsız örnek aynı simge
});
