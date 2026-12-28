// Author: mertaygn, cglrgrkn
/** Süren seansın saati TEK işlevden: üst çubuk, seans kartı ve AI Pro paneli aynı anda aynı sayıyı yazar. */
import { gelisDamgala } from "@/services/ikizKoprusu";
import type { SessionReading } from "@/services/sessionReading";
import type { ActiveTreatment } from "@/types/domain";
import { sessionClock } from "@/utils/sessionClock";

const NOW = 1_800_000_000;
const live = (over: Partial<ActiveTreatment> = {}): ActiveTreatment => {
  const s = { isActive: true, mode: "Manuel", frequencyHz: 50, intensityMt: 0, remainingMin: 0, durationSec: 600, elapsedSec: 100, ...over } as ActiveTreatment;
  gelisDamgala(s, NOW);
  return s;
};
const reading = (over: Partial<SessionReading> = {}): SessionReading => ({ elapsedSec: 100, remainingSec: 500, ticking: true, at: NOW, ...over });

it("seans yokken ya da geçen süre bilinmezken saat yok", () => {
  expect(sessionClock(null, null, NOW)).toBeNull();
  expect(sessionClock(live({ isActive: false }), reading(), NOW)).toBeNull();
  const unknown = { ...live(), elapsedSec: undefined } as unknown as ActiveTreatment;
  expect(sessionClock(unknown, null, NOW)).toBeNull();
});

it("sunucu yanıtı gelmeden canlı yayından sayar; süresizde kalan yok", () => {
  expect(sessionClock(live(), null, NOW + 3.4)).toEqual({ elapsedSec: 103, remainingSec: 497, ticking: true });
  expect(sessionClock(live({ durationSec: 0 }), null, NOW)).toEqual({ elapsedSec: 100, remainingSec: null, ticking: true });
});

it("KRİTİK (D1.70): seans ortasında süre değişti → canlı yayının toplamı eskidir, sunucunun kalan süresi esas; yanıt eskiyince de yeni toplam korunur", () => {
  const changed = reading({ remainingSec: 1200 }); // kalan 20 dk yapıldı; yayın hâlâ 600 sn diyor
  expect(sessionClock(live(), changed, NOW + 2.9)).toEqual({ elapsedSec: 102, remainingSec: 1198, ticking: true });
  expect(sessionClock(live(), changed, NOW + 30)).toEqual({ elapsedSec: 130, remainingSec: 1170, ticking: true });
});

it("KRİTİK (Y776): AI Pro duraklarken süre durur — yayın yanıttan önce söylerse beklenmez, yanıt söylerse o da yeter", () => {
  const paused = live({ sureIsliyor: false, elapsedSec: 98 });
  expect(sessionClock(paused, reading(), NOW + 5)).toEqual({ elapsedSec: 98, remainingSec: 502, ticking: false });
  expect(sessionClock(paused, reading({ elapsedSec: 98, remainingSec: 502, ticking: false }), NOW + 5)).toEqual({ elapsedSec: 98, remainingSec: 502, ticking: false });
  expect(sessionClock(live({ sureIsliyor: true }), reading({ ticking: false }), NOW + 5)).toEqual({ elapsedSec: 105, remainingSec: 495, ticking: true });
});

it("süre biter ama seans kapanışı gecikirse eksiye düşmez; saati geri kalan istemcide de geri gitmez", () => {
  expect(sessionClock(live(), reading({ remainingSec: 2 }), NOW + 5)).toEqual({ elapsedSec: 105, remainingSec: 0, ticking: true });
  expect(sessionClock(live(), reading(), NOW - 5)).toEqual({ elapsedSec: 100, remainingSec: 500, ticking: true });
  expect(sessionClock(live(), reading({ remainingSec: null }), NOW)).toEqual({ elapsedSec: 100, remainingSec: null, ticking: true });
});
