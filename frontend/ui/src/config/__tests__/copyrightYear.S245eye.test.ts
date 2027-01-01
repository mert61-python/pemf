// Author: mertaygn, cglrgrkn
/** Göz R2-38: Hakkında'da 1 Ocak 2027'de «© 2026» yazıyordu. Yıl bugünden gelir; saati geri kalmış bilgisayarda ilk yayın yılından eski olmaz. */
import { copyrightYear, FIRMA } from "@/config/company";

it.each([["2026-06-01", 2026], ["2027-01-01T12:00:00", 2027], ["2031-03-04", 2031], ["1999-05-05", FIRMA.yil]] as const)("%s → %i", (day, year) => {
  expect(copyrightYear(new Date(day))).toBe(year);
});
it("verilmezse bugünün yılı", () => {
  expect(copyrightYear()).toBe(Math.max(FIRMA.yil, new Date().getFullYear()));
});
