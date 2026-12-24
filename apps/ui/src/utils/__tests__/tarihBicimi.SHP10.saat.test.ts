// Author: mertaygn, cglrgrkn
/** R243 D:G5b-4b SHP-10 — günlere gruplu listede satırın YALNIZ saati (`utils/tarihBicimi.saatMetni`). */
import { saatMetni } from "@/utils/tarihBicimi";

describe("SHP-10 — saatMetni", () => {
  it("KRİTİK: gün + saat girdisinden yalnız saat (24 saat, iki hane); epoch ms ve Date aynı", () => {
    expect(saatMetni("2026-12-21 23:08:00")).toBe("23:08");
    expect(saatMetni("2026-12-21 09:05")).toBe("09:05");
    expect(saatMetni(new Date(2026, 11, 21, 0, 48))).toBe("00:48");
    expect(saatMetni(new Date(2026, 11, 21, 14, 7).getTime())).toBe("14:07");
  });
  it("KARŞIT: saatsiz gün, boş, çözülemeyen değer → '' (saat uydurulmaz)", () => {
    expect(saatMetni("2026-12-21")).toBe("");
    expect(saatMetni("")).toBe("");
    expect(saatMetni(null)).toBe("");
    expect(saatMetni(undefined)).toBe("");
    expect(saatMetni("bozuk")).toBe("");
    expect(saatMetni(Number.NaN)).toBe("");
  });
});
