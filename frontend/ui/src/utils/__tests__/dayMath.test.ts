// Author: mertaygn, cglrgrkn
/** Gün hesabı saat dilimine ve yaz saatine göre kaymaz; ay ve yıl sonunu geçer. */
import { dayAfter, today } from "@/utils/dayMath";

it.each([
  ["2026-12-21", 30, "2027-01-20"], ["2027-02-28", 1, "2027-03-01"], ["2028-02-28", 1, "2028-02-29"], ["2027-03-27", 2, "2027-03-29"], ["2027-06-30", 0, "2027-06-30"],
])("%s + %i gün = %s", (day, days, after) => expect(dayAfter(day, days)).toBe(after));

it("bugün, bilgisayarın kendi gününe göredir (gece yarısından hemen önce ve sonra)", () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2027, 0, 9, 23, 59, 59));
  expect(today()).toBe("2027-01-09");
  jest.setSystemTime(new Date(2027, 0, 10, 0, 0, 1));
  expect(today()).toBe("2027-01-10");
  jest.useRealTimers();
});
