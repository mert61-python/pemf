/** BG13 / BG8 — iki kademeli arama kuralı (önce tam, altında benzer yazılış) ve listede görünen tarihin aranması. */
import { searchTier, searchableDates, splitBySearch } from "@/utils/searchTier";

it.each([
  ["Ayşe", "ayşe", "exact"],
  ["Ayşe", "ayse", "similar"],
  ["Karabaş", "KARABAS", "similar"],
  ["Işık", "isik", "similar"],
  ["İpek", "ıpek", "similar"],
  ["Gökçe Çağla", "gokce cagla", "similar"],
  ["Sirin", "şirin", "similar"], // iki yön
  ["Ak  Boncuk", "ak boncuk", "exact"], // çift boşluk
  ["Boncuk", " bon ", "exact"],
  ["Boncuk", "pamuk", null],
  [null, "a", null],
  [undefined, "", "exact"], // boş sorgu: süzme yok
])("%j içinde %j → %j", (text, query, expected) => {
  expect(searchTier([text], query)).toBe(expected);
});

it("metinlerden biri tam eşleşiyorsa tam sayılır", () => {
  expect(searchTier(["Şeker", "seker hastası"], "seker")).toBe("exact");
});

it("liste iki kademeye sırasını koruyarak bölünür, eşleşmeyen düşer", () => {
  const list = ["Şeker", "Seker", "Pamuk", "Şekerpare", "Bay Seker"];
  expect(splitBySearch(list, "seker", (x) => [x])).toEqual({ exact: ["Seker", "Bay Seker"], similar: ["Şeker", "Şekerpare"] });
  expect(splitBySearch(list, "  ", (x) => [x])).toEqual({ exact: list, similar: [] });
});

it.each([
  ["2026-12-05", ["2026-12-05", "05.12.2026", "5.12.2026", "05/12/2026", "5/12/2026"]],
  ["2026-12-05T10:00:00", ["2026-12-05T10:00:00", "05.12.2026", "5.12.2026", "05/12/2026", "5/12/2026"]],
  ["bozuk", ["bozuk"]],
  [undefined, [""]],
])("%j → aranabilir yazılışlar", (value, expected) => {
  expect(searchableDates(value)).toEqual(expected);
});
