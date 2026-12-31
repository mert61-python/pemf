// Author: mertaygn, cglrgrkn
/** Raporlar'ın sayıları: sunucu yanıtı → ekranın çizdiği özet. Eksik / bozuk alan ne çökertir ne de uydurma sayı üretir. */
import { barHeight, dayLabel, modeShares, monthSpan, readStatistics, readSummary, runningSessions } from "@/utils/sessionReport";
import { ayAdi } from "@/utils/dateFormat";

describe("readSummary", () => {
  it("günler eskiden yeniye, modlar çoktan aza; yüzdeler toplama göre", () => {
    expect(readSummary({
      totalSessions: 10, completedSessions: 7, stoppedSessions: 3, avgDurationMin: 16.4,
      last7Days: [{ date: "2026-12-27", count: 0 }, { date: "2026-12-26", count: 4 }], modeDistribution: { Otomatik: 2, Manuel: 8 },
    })).toEqual({
      total: 10, completed: 7, stopped: 3, averageMinutes: 16.4,
      days: [{ date: "2026-12-26", count: 4 }, { date: "2026-12-27", count: 0 }],
      modes: [{ mode: "Manuel", count: 8, percent: 80 }, { mode: "Otomatik", count: 2, percent: 20 }],
    });
  });
  it("tanınmayan yanıt null (yedek kaynağa geçilir); eksik / bozuk alanlar boş", () => {
    for (const x of [null, undefined, {}, { totalSessions: "3" }]) expect(readSummary(x)).toBeNull();
    expect(readSummary({ totalSessions: 3, last7Days: "bozuk", modeDistribution: 7, avgDurationMin: "x" }))
      .toEqual({ total: 3, completed: 0, stopped: 0, averageMinutes: 0, days: [], modes: [] });
    expect(readSummary({ totalSessions: 1, last7Days: [null, { date: "2026-12-26", count: "x" }] })?.days)
      .toEqual([{ date: "2026-12-26", count: 0 }, { date: undefined, count: 0 }]);
  });
});

it("readStatistics: durdurulan BİLİNMEZ (null, 0 değil); eski alan adı da okunur; yanıt yoksa null", () => {
  expect(readStatistics({ total_sessions: 12, completed_sessions: 9, average_duration: 17.6 }))
    .toEqual({ total: 12, completed: 9, stopped: null, averageMinutes: 17.6, days: [], modes: [] });
  expect(readStatistics({ avg_duration_minutes: 5, average_duration: 9 })).toMatchObject({ total: 0, completed: 0, averageMinutes: 5 });
  expect(readStatistics(null)).toBeNull();
});

it("modeShares: sayısız adet 0 (NaN yüzde yok); hepsi 0 ise yüzde 0", () => {
  expect(modeShares({ Manuel: "çok", Otomatik: 5, "AI Pro": null })).toEqual([
    { mode: "Otomatik", count: 5, percent: 100 }, { mode: "Manuel", count: 0, percent: 0 }, { mode: "AI Pro", count: 0, percent: 0 },
  ]);
  expect(modeShares({ Manuel: 0 })).toEqual([{ mode: "Manuel", count: 0, percent: 0 }]);
  expect(modeShares(null)).toEqual([]);
});

describe("dayLabel", () => {
  it("ISO, saniye ve milisaniye aynı günü aynı yazar; kısa hâli yalnız gün, okunuşu tam tarih", () => {
    const beklenen = { text: "26.12", short: "26", spoken: "26.12.2026", month: "Aralık" };
    const ms = new Date(2026, 11, 26, 12).getTime();
    expect(dayLabel("2026-12-26")).toEqual(beklenen);
    expect(dayLabel(ms)).toMatchObject({ text: "26.12", short: "26", month: "Aralık" });
    expect(dayLabel(ms / 1000)).toMatchObject({ text: "26.12", short: "26" });
  });
  it.each([["abc", "abc"], ["2026/11/07", "11/07"], ["", "—"], [undefined, "—"], [Number.NaN, "—"]])("çözülemeyen %p → %p (gün uydurulmaz)", (girdi, yazi) => {
    expect(dayLabel(girdi)).toEqual({ text: yazi, short: yazi, spoken: yazi, month: null });
  });
});

it("monthSpan: tek ay bir kez, iki aya yayılan hafta 'Kasım – Aralık', tarih yoksa boş", () => {
  const ay = (...g: unknown[]) => monthSpan(g.map(dayLabel));
  expect(ay("2026-12-25", "2026-12-26")).toBe("Aralık");
  expect(ay("2026-11-30", "2026-12-01")).toBe("Kasım – Aralık");
  expect(ay("abc")).toBe("");
  expect(ayAdi("")).toBeNull();
  expect(ayAdi("abc")).toBeNull();
});

describe("barHeight — taban SIFIR (küçük fark büyük görünmez)", () => {
  it("boy sayıyla orantılı; en çok seanslı gün bütün boyu alır; seanssız gün çubuksuz", () => {
    expect(barHeight(11, 11, 168)).toBe(168);
    expect(barHeight(10, 11, 168)).toBe(153);
    expect(barHeight(1, 4, 168)).toBe(42);
    expect(barHeight(0, 4, 168)).toBe(0);
    expect(barHeight(0, 0, 168)).toBe(0);
  });
  it("çok küçük pay da görünür (en az 2 px)", () => expect(barHeight(1, 500, 168)).toBe(2));
});

it("süren seans: toplamda var, ne tamamlandı ne durduruldu; durdurulan bilinmiyorsa iddia edilmez, eksiye düşmez", () => {
  const report = (total: number, completed: number, stopped: number | null) => ({ total, completed, stopped, averageMinutes: 0, days: [], modes: [] });
  expect([report(5, 3, 1), report(4, 3, 1), report(9, 3, null), report(3, 3, 1)].map(runningSessions)).toEqual([1, 0, 0, 0]);
});
