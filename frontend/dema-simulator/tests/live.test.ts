import assert from "node:assert/strict";
import { test } from "node:test";
import { COIL_MAP, currentSource, type DeviceStatus, frequencyCount, liveCoils, liveState, peakCurrent, reversedCoils, sceneChanged, STALE_MS } from "../src/live";
import { LiveFeed, liveText, shouldRedraw } from "../src/live-panel";

const coil = (bobin: number, over = {}) => ({ bobin, aktif: true, frekansHz: 50, dutyYuzde: 25, fazDerece: 0, surusKipi: "cift" as const, ...over });
const status = (bobinler = [1, 2, 3, 4, 5, 6, 7].map((no) => coil(no)), over = {}): DeviceStatus => ({ cihazBagli: true, acilDurdur: false, bobinler, ...over });

test("yedi bobin sahnenin sırasına birebir dağılır", () => {
  const coils = liveCoils(status(), [], "running");
  assert.equal(coils.length, 7);
  assert.deepEqual(coils.map((item) => item.device).sort(), [1, 2, 3, 4, 5, 6, 7]);
  for (const { device, studio } of COIL_MAP) assert.equal(coils[studio - 1].device, device);
});

test("yönü ters olan bobinler cihazdaki numaralarıyla, iki dilde sayılır", () => {
  assert.deepEqual([reversedCoils("tr"), reversedCoils("en")], ["3 ve 7", "3 and 7"]);
});

test("sahnede ters bakan bobinin fazı 180 derece kayar, gecikme eksi faz olur", () => {
  const coils = liveCoils(status([coil(1, { fazDerece: 30 }), coil(3, { fazDerece: 30 })]), [], "running");
  const phase = (device: number) => coils.find((item) => item.device === device)?.phase;
  assert.equal(phase(1), -75); // −30 − 180 × 0,25
  assert.equal(phase(3), 105);
  // Tabloda cihazın kendi faz ayarı yazar; hesapta kullanılan açı kullanıcının Kontrol'de gördüğü sayı değildir.
  assert.deepEqual([1, 3].map((device) => coils.find((item) => item.device === device)?.phaseSetting), [30, 30]);
});

test("ölçülen tepe akım kullanılır; doymuş, boş ya da gelmeyen ölçümde model", () => {
  const readings = [{ bobin: 1, tepeA: 1.4, doygun: false }, { bobin: 2, tepeA: 9, doygun: true }, { bobin: 3, tepeA: null, doygun: null }];
  const coils = liveCoils(status(), readings, "running");
  const of = (device: number) => coils.find((item) => item.device === device)!;
  assert.deepEqual([of(1).current, of(1).measured], [1.4, true]);
  const model = peakCurrent(0.25, 50, true);
  for (const device of [2, 3, 4]) assert.deepEqual([of(device).current, of(device).measured], [model, false]);
  assert.equal(currentSource(coils), "mixed");
  assert.equal(currentSource(liveCoils(status(), [], "running")), "calculated");
  assert.equal(currentSource(liveCoils(status([coil(1)]), readings, "running")), "measured");
  assert.equal(currentSource(liveCoils(status(), readings, "estop")), "none");
});

test("sürüş kipi bilinmiyorsa 6 ve 7 tek yönlü sayılır", () => {
  const coils = liveCoils(status([coil(5, { surusKipi: null }), coil(6, { surusKipi: null })]), [], "running");
  assert.equal(coils.find((item) => item.device === 5)?.current, peakCurrent(0.25, 50, true));
  assert.equal(coils.find((item) => item.device === 6)?.current, peakCurrent(0.25, 50, false));
});

test("çalışmıyorsa, durduysa, bağlantı yoksa alan sıfır", () => {
  for (const state of ["waiting", "stale", "offline", "estop", "stopped"] as const) {
    assert.ok(liveCoils(status(), [], state).every((item) => !item.on && item.current === 0), state);
  }
  assert.ok(liveCoils(status([coil(1, { aktif: false }), coil(2, { dutyYuzde: 0 }), coil(3, { frekansHz: null })]), [], "running").every((item) => !item.on));
});

test("durum: bekleme, 3 sn sessizlik, kopuk cihaz, ACİL DURDUR, duran bobin", () => {
  assert.equal(liveState(null, 0, 0), "waiting");
  assert.equal(liveState(status(), 0, STALE_MS), "running");
  assert.equal(liveState(status(), 0, STALE_MS + 1), "stale");
  assert.equal(liveState(status(undefined, { cihazBagli: false }), 0, 0), "offline");
  assert.equal(liveState(status(undefined, { acilDurdur: true }), 0, 0), "estop");
  assert.equal(liveState(status([coil(1, { aktif: false })]), 0, 0), "stopped");
});

test("akış: son değer 3 sn sonra canlı sayılmaz, veri gelince geri döner; eski akım ölçümü kullanılmaz", () => {
  const feed = new LiveFeed();
  assert.equal(feed.read(0).state, "waiting");
  feed.onSensor({ tur: "pemf.ikiz.sensor", bobinAkimlari: [{ bobin: 1, tepeA: 1.4, doygun: false }] }, 0);
  feed.onStatus({ tur: "pemf.ikiz.durum", ...status([coil(1)]) }, 0);
  assert.deepEqual([feed.read(100).state, feed.read(100).coils[0].current], ["running", 1.4]);
  assert.deepEqual([feed.read(3500).state, feed.read(3500).coils[0].current], ["stale", 0]);
  feed.onStatus({ tur: "pemf.ikiz.durum", ...status([coil(1)]) }, 3600);
  assert.deepEqual([feed.read(3700).state, feed.read(3700).coils[0].measured], ["running", false]);
  feed.onStatus({ tur: "pemf.ikiz.durum" }, 3800); // bozuk ileti son bilineni silmez, tazelemez de
  assert.equal(feed.read(6700).state, "stale");
});

test("yeniden hesap: açılıp kapanma hemen, oynama en çok saniyede bir, küçük titreme hiç", () => {
  const before = liveCoils(status([coil(1)]), [], "running");
  const louder = liveCoils(status([coil(1, { dutyYuzde: 30 })]), [], "running");
  const off = liveCoils(status([coil(1)]), [], "estop");
  assert.equal(shouldRedraw(null, off, 0), true);
  assert.equal(shouldRedraw(before, before, 5000), false);
  assert.equal(shouldRedraw(before, louder, 400), false);
  assert.equal(shouldRedraw(before, louder, 1000), true);
  assert.equal(shouldRedraw(before, off, 0), true);
  assert.equal(sceneChanged(before, before.map((item) => ({ ...item, current: item.current * 1.005 }))), false);
  assert.equal(sceneChanged(before, before.map((item) => ({ ...item, frequency: item.frequency + 1 }))), true);
  assert.equal(sceneChanged(before, before.map((item) => ({ ...item, phase: item.phase + 2 }))), true);
});

test("ekran yazısı yalnız çalışırken 'Canlı' der ve akımın kaynağını söyler", () => {
  const coils = liveCoils(status([coil(1), coil(2, { frekansHz: 100 })]), [], "running");
  assert.equal(frequencyCount(coils), 2);
  const running = liveText("running", coils);
  assert.match(running, /^Canlı: /);
  assert.match(running, /hesaplanır \(\*\)/);
  assert.match(running, /kareler toplamıyla/);
  for (const state of ["waiting", "stale", "offline", "estop", "stopped"] as const) assert.doesNotMatch(liveText(state, coils), /^Canlı/);
});

test("tepe akım: sıfır doluluk, tek yönde sürekli iletim, çift yönde yarı periyot sınırı", () => {
  assert.equal(peakCurrent(0, 50, true), 0);
  assert.equal(peakCurrent(0.5, 0, true), 0);
  assert.ok(Math.abs(peakCurrent(1, 50, false) - 24 / 8.7) < 1e-9);
  assert.equal(peakCurrent(0.8, 50, true), peakCurrent(0.5, 50, true));
  assert.ok(peakCurrent(0.25, 50, false) > peakCurrent(0.25, 50, true));
});
