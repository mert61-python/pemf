// Author: mertaygn, cglrgrkn
/**
 * Arayüz ve site testlerinin saatini kaydırır (ölçüm düzeneği, varsayılan KAPALI). `TESTKIT_CLOCK` sözleşmesi Python eşiyle aynıdır:
 * tools/testkit/src/pemf_testkit/run_conditions.py. jest ve vitest kurulum dosyası olarak, düz node'da `node --require` ile yüklenir.
 *
 * jest testi ayrı bir sayfada (vm) koşturur, `useFakeTimers()` başlangıç gününü ise jest'in kendi sayfasından okur → iki `Date` de kaydırılır.
 * Kaymayanlar: `performance.now()`, dosya zamanları, zamanlayıcılar.
 */
const UNITS = { s: 1e3, m: 6e4, h: 36e5, d: 864e5 };
const outer = require("node:fs").readFileSync.constructor("return globalThis")();
const state = (outer.__testkitClock ??= { realNow: outer.Date.now, delta: 0 });

/** "+366d" | "2028-02-29T10:00:00" → kayma (ms). */
function parseClock(text, now) {
  const relative = /^([+-]\d+)([smhd])$/.exec(text);
  const delta = relative ? Number(relative[1]) * UNITS[relative[2]] : new Date(text).getTime() - now;
  if (Number.isNaN(delta)) throw new Error(`TESTKIT_CLOCK=${text}: okunamadı`);
  return delta;
}

function shift(scope) {
  const RealDate = scope.Date;
  if (RealDate.__testkitShifted) return;
  const now = () => state.realNow() + state.delta;
  RealDate.now = now;
  scope.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [now()], newTarget),
    apply: () => new RealDate(now()).toString(),
    get: (target, key) => (key === "__testkitShifted" ? true : Reflect.get(target, key)),
  });
}

const [text, mode] = (process.env.TESTKIT_CLOCK ?? "").split("@");
if (text) {
  // `@test`: iki testten biri 10 sn daha erken başlar; hepsi aynı ana kurulsa saat testten teste yarım saniye geri gitmiş görünürdü.
  let count = 0;
  const set = () => { state.delta = parseClock(text, state.realNow()) - (count++ % 2) * 1e4; };
  if (process.env.TESTKIT_CLOCK_DELTA) state.delta = Number(process.env.TESTKIT_CLOCK_DELTA) * 1e3; // bütün işçiler aynı saati görür
  else { set(); process.env.TESTKIT_CLOCK_DELTA = String(state.delta / 1e3); }
  shift(outer);
  shift(globalThis);
  if (mode === "test") module.exports = set;
}
