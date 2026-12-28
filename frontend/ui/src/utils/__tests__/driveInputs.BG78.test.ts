// Author: mertaygn, cglrgrkn
/** BG78 · Y777 (1): kutuya yazılan değer sessizce başka bir değere dönmez. */
import { frequencyRangeNotice, readNumber, sessionMinutes } from "@/utils/driveInputs";

it.each([["1", 1], ["20", 20], [" 45 ", 45], ["20.0", 20], ["20,0", 20], ["9999", 9999]])("süre %p → %p dakika", (ham, dk) => {
  expect(sessionMinutes(ham)).toBe(dk);
});
it.each(["0,5", "0.5", "1,4", "0", "-1", "", "  ", "abc", "1.2.3", "20dk"])("olmaz süre %p → null (20 dakikaya dönmez)", (ham) => {
  expect(sessionMinutes(ham)).toBeNull();
});
it("sayı okuma: boş → varsayılan; 0 ve eksi korunur; '1.2.3' ve '50abc' sayı sayılmaz", () => {
  expect(["", " ", "0", "-5", "7,83", "1.2.3", "50abc"].map((s) => readNumber(s, 100))).toEqual([100, 100, 0, -5, 7.83, null, null]);
});
it("kartın süremeyeceği frekans SÖYLENİR; sınırın kendisi ve 0 Hz (durdurma) için satır yok", () => {
  const stm = "Frekans 1–25000 Hz aralığına çekildi.";
  expect([-5, 0.5, 99999, 25001].map((hz) => frequencyRangeNotice(hz, 7))).toEqual([stm, stm, stm, stm]);
  expect([0, 1, 7.83, 25000].map((hz) => frequencyRangeNotice(hz, 7))).toEqual([null, null, null, null]);
  expect(frequencyRangeNotice(1500, 8)).toBe("Frekans 1–1000 Hz aralığına çekildi.");
  expect(frequencyRangeNotice(1000, 8)).toBeNull();
});
