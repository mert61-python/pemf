// Author: mertaygn, cglrgrkn
/**
 * Dosyanın bütün testlerinde takvimi sabitler. Ekran bu yılın gününü "21.12", geçen yılınkini "21.12.2026" yazar; 1 Ocak 2027'de sabit metin
 * bekleyen beş test kırıldı. Saat işlemeyi sürdürür, zamanlayıcılar gerçektir.
 */
export function pinDay(day: Date): void {
  beforeAll(() => {
    jest.useFakeTimers({
      now: day, advanceTimers: true,
      doNotFake: ["hrtime", "nextTick", "performance", "queueMicrotask", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback",
        "setImmediate", "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout"],
    });
  });
  afterAll(() => { jest.useRealTimers(); });
}
