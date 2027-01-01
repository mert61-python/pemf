// Author: mertaygn, cglrgrkn
/**
 * Göz T3-1 · HASTA GÜVENLİĞİ: seans bu formla başlamadıysa kutularda eski değerler durur; «Uygula» kullanıcının yazmadığı değeri de gönderip süren
 * seansı sessizce değiştiriyordu (çalışan 50 Hz, kutuda 100 Hz). Yazılmayan değer değişecekse sorulur; yazılan sorulmaz.
 */
const mockConfirm = jest.fn(async (..._a: unknown[]) => true);
const mockAlert = jest.fn();
jest.mock("@/services/apiClient", () => ({ platformConfirm: (...a: unknown[]) => mockConfirm(...a), platformAlert: (...a: unknown[]) => mockAlert(...a) }));

import { renderHook } from "@testing-library/react-native";
import { useUntouchedValues, type FormValues, type RunMemory, type SentValues } from "@/hooks/useUntouchedValues";

const box = (freq = "100", duty = "25", phase = "0", duration = "20") => ({ freq, duty, phase, duration });
const coil = (id: number, over: object = {}) => ({ id, running: true, frequencyHz: 50, dutyCycle: 20, phase: 0, ...over });
const sent = (coilId: number, over: Partial<SentValues> = {}): SentValues => ({ coilId, frequency: 100, duty: 25, phase: 0, durationMinutes: 20, ...over });
const both = [coil(1), coil(2)];

/** Bobinler çalışmaya başlar (kutularda `before` yazar), sonra kutular `now` olur. */
function started(before: FormValues, coils: object[] = both) {
  let form = before;
  let live = coils;
  const h = renderHook(({ running }: { running: boolean }) => useUntouchedValues(() => form, live as never, running), { initialProps: { running: false } });
  h.rerender({ running: true });
  return { h, type: (now: FormValues) => { form = now; }, coils: (next: object[]) => { live = next; h.rerender({ running: true }); } };
}
const body = () => String(mockConfirm.mock.calls[0][1]);
beforeEach(() => { mockConfirm.mockReset().mockResolvedValue(true); mockAlert.mockReset(); });

it("KRİTİK: yazılmayan her değer çalışandan farklıysa sorulur; aynı değişiklik tek satır; soru süren sürüşe bağlıdır", async () => {
  const s = started({ bulk: box(), cards: {} });
  expect(await s.h.result.current.confirm([sent(1), sent(2)], { remainingMin: 4 })).toBe(true);
  expect(body()).toContain("Bobin 1, 2: 50 Hz → 100 Hz");
  expect(body()).toContain("Bobin 1, 2: duty %20 → duty %25");
  expect(body()).toContain("Kalan süre: 4 dk → 20 dk");
  expect(body()).not.toContain("Faz");
  expect(mockConfirm.mock.calls[0][3]).toEqual({ seansaBagli: true });
});

it("KRİTİK: vazgeçilirse gönderilmez; kullanıcının YAZDIĞI değer sorulmaz", async () => {
  mockConfirm.mockResolvedValue(false);
  const s = started({ bulk: box(), cards: {} });
  expect(await s.h.result.current.confirm([sent(1)])).toBe(false);
  mockConfirm.mockClear();
  s.type({ bulk: box("150", "30", "90", "10"), cards: {} });
  expect(await s.h.result.current.confirm([sent(1, { frequency: 150, duty: 30, phase: 90, durationMinutes: 10 })], { remainingMin: 4 })).toBe(true);
  expect(mockConfirm).not.toHaveBeenCalled();
});

it("KRİTİK: soru açıkken bobin durduysa hiçbir şey gönderilmez (duran bobin yeniden çalışmaz)", async () => {
  const s = started({ bulk: box(), cards: {} });
  mockConfirm.mockImplementation(async () => { s.coils([coil(1), coil(2, { running: false })]); return true; });
  expect(await s.h.result.current.confirm([sent(1), sent(2)])).toBe(false);
  expect(mockAlert).toHaveBeenCalledWith("Parametreleri Uygula", "Değişiklik uygulanmadı.");
});

it("KARŞIT: bu formla başlatılan seansta ve uygulanmış değerde sormaz; bobinler durunca unutur", async () => {
  const s = started({ bulk: box("50", "20"), cards: {} });
  s.h.result.current.applied();
  const same = [sent(1, { frequency: 50, duty: 20 })];
  expect(await s.h.result.current.confirm(same, { remainingMin: 7 })).toBe(true); // girilen süre kalan süredir (Y5), sorulmaz
  expect(mockConfirm).not.toHaveBeenCalled();
  s.h.rerender({ running: false });
  s.h.rerender({ running: true });
  await s.h.result.current.confirm(same, { remainingMin: 7 });
  expect(body()).toContain("Kalan süre: 7 dk → 20 dk");
});

it("bobin kutuları: boş kutu üst satırı izler; yazılan bobin sorulmaz, öteki sorulur; faz derecesiyle; kartın bildirmediği değer sorulmaz", async () => {
  const coils = [coil(1, { phase: 45 }), coil(2, { phase: undefined, dutyCycle: 0, frequencyHz: 0 }), coil(3)];
  const s = started({ bulk: box(), cards: { 1: box("", "20"), 3: box() } }, coils);
  s.type({ bulk: box(), cards: { 1: box("", "20"), 3: box("120") } });
  await s.h.result.current.confirm([sent(1, { duty: 20 }), sent(2), sent(3, { frequency: 120, duty: 20 }), sent(9)]);
  expect(body()).toContain("Bobin 1: 50 Hz → 100 Hz");
  expect(body()).toContain("Bobin 1: Faz 45° → Faz 0°");
  expect(body()).not.toMatch(/Bobin [^:]*[239]/);
});

it("KRİTİK (GB-8): yazılan 0 Hz bobini durdurur, soru onu bekletmez; karışıkta önce o gider, vazgeçilse de durmuş olur", async () => {
  const s = started({ bulk: box(), cards: {} });
  s.type({ bulk: box("0"), cards: {} });
  const stop = (id: number) => sent(id, { frequency: 0 });
  expect(await s.h.result.current.confirm([stop(1), stop(2)], { remainingMin: 7 })).toBe(true);
  expect(mockConfirm).not.toHaveBeenCalled();
  s.type({ bulk: box(), cards: { 1: box("0") } });
  const order: string[] = [];
  const stopNow = (ids: number[]) => void order.push(`dur ${ids}`);
  mockConfirm.mockImplementation(async () => { order.push("soru"); s.coils([coil(1, { running: false }), coil(2)]); return true; });
  expect(await s.h.result.current.confirm([stop(1), sent(2)], { stopNow })).toBe(true); // durdurulan bobin «durdu, gönderme» saydırmaz
  expect(order).toEqual(["dur 1", "soru"]);
  expect(body()).not.toContain("Bobin 1");
});

it("KRİTİK (GB-8): kutuda baştan beri duran, yazılmamış 0 Hz sorulur", async () => {
  const s = started({ bulk: box("0"), cards: {} });
  await s.h.result.current.confirm([sent(1, { frequency: 0 })]);
  expect(body()).toContain("Bobin 1: 50 Hz → 0 Hz");
});

it("KRİTİK (GB-9): seansın türü sonradan «toplu» çıkarsa ayrı yazılmış bobin kartı o bobini sorudan düşürmez", async () => {
  const s = started({ bulk: box(), cards: { 1: box("150"), 2: box() } });
  await s.h.result.current.confirm([sent(1), sent(2)], { bulkOnly: true });
  expect(body()).toContain("Bobin 1, 2: 50 Hz → 100 Hz");
});

it("GB-10: kendi başlattığı seansta ekrandan çıkıp dönünce süre sorulmaz; başka seansta sorulur", async () => {
  const memory: { current: { calisan?: RunMemory } } = { current: {} };
  const form = { bulk: box("50", "20"), cards: {} };
  const mount = (session: number | null) => renderHook(({ id }: { id: number | null }) => useUntouchedValues(() => form, both as never, true, id, memory), { initialProps: { id: session } });
  const first = mount(null);
  first.result.current.applied();
  first.rerender({ id: 5 });
  first.unmount();
  const same = [sent(1, { frequency: 50, duty: 20 })];
  const back = mount(5);
  expect(await back.result.current.confirm(same, { remainingMin: 7 })).toBe(true);
  expect(mockConfirm).not.toHaveBeenCalled();
  back.unmount();
  await mount(6).result.current.confirm(same, { remainingMin: 7 });
  expect(body()).toContain("Kalan süre: 7 dk → 20 dk");
});
