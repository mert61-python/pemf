// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98 · Y436) — köprü ↔ kamera bağlantısı: kamera akışı YALNIZ çerçeve yüklü + ikiz `hazir`'da `surum: 2` + `yetenekler`de
 * `kamera` iken (anahtar açıkken) başlar; varsayılan yetenekler (kamera HARİÇ), v1 ikiz ve kameraya yetenek vermeyen v2 ikiz için HİÇ
 * kamera isteği yok; çerçeve gidince ikiz tüketicisi bırakılır. İletiler ikize metin (JSON) olarak gider.
 */
const mockCtx = { snapshot: {}, alanHaritasi: null, alanAbone: jest.fn(), wsConnected: true, ikizAbone: jest.fn(), ikizDinle: jest.fn(() => () => {}) };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));
const mockApiGet = jest.fn();
const mockApiPost = jest.fn();
jest.mock("@/services/apiClient", () => ({
  apiGet: (...a: unknown[]) => mockApiGet(...a),
  apiPost: (...a: unknown[]) => mockApiPost(...a),
}));

import { act, renderHook } from "@testing-library/react-native";
import { useIkizKoprusu } from "@/hooks/useIkizKoprusu";
import { ikizKameraAyariniSifirla, ikizKameraAyariYaz } from "@/services/ikizKameraAyari";

const akit = (ms = 0) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const kameraYollari = () => mockApiPost.mock.calls.map((c) => c[0]).filter((y: string) => y.startsWith("/ikiz/kamera"));

describe("DI3 useIkizKoprusu ↔ kamera", () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    ikizKameraAyariniSifirla();
    await ikizKameraAyariYaz(true);
    mockApiGet.mockReset();
    mockApiPost.mockReset();
    mockApiGet.mockImplementation(async (yol: string) =>
      yol === "/ikiz/kamera/kare" ? { durum: "tamam", kare: { bicim: "jpeg", veri: "QQ==", genislik: 2, yukseklik: 1, yasMs: 1 } } : null,
    );
    mockApiPost.mockImplementation(async () => ({ durum: "tamam" }));
  });
  afterEach(() => jest.useRealTimers());

  const kur = (g: jest.Mock | null) =>
    renderHook(({ gonder }: { gonder: ((m: string) => void) | null }) => useIkizKoprusu(gonder), { initialProps: { gonder: g } });
  const hazir = (o: object) => JSON.stringify({ tur: "pemf.ikiz.hazir", ...o });

  it("v2 + kamera yeteneği → akış; çerçeve gidince durdur", async () => {
    const g = jest.fn();
    const { result, rerender } = kur(g);
    await act(async () => result.current.gelen(hazir({ surum: 2, yetenekler: ["kamera"] })));
    await akit();
    expect(kameraYollari()).toEqual(["/ikiz/kamera/baslat"]);
    const kamera = g.mock.calls.map((c) => JSON.parse(c[0])).filter((m) => m.tur === "pemf.ikiz.kamera");
    expect(kamera).toHaveLength(1);
    expect(kamera[0]).toMatchObject({ surum: 2, durum: "tamam", kare: { bicim: "jpeg", veri: "QQ==" } });
    rerender({ gonder: null });
    await akit();
    expect(kameraYollari()).toEqual(["/ikiz/kamera/baslat", "/ikiz/kamera/durdur"]);
  });

  it.each([
    ["varsayılan yetenekler (kamera HARİÇ)", { surum: 2 }],
    ["kamerasız v2", { surum: 2, yetenekler: ["geometri", "sensor"] }],
    ["v1 ikiz (kamera dese bile)", { yetenekler: ["kamera"] }],
  ])("%s → kamera isteği / iletisi YOK", async (_ad, o) => {
    const g = jest.fn();
    const { result, unmount } = kur(g);
    await act(async () => result.current.gelen(hazir(o)));
    await akit(3000);
    expect(kameraYollari()).toEqual([]);
    expect(mockApiGet.mock.calls.filter((c) => String(c[0]).startsWith("/ikiz/kamera"))).toEqual([]);
    expect(g.mock.calls.map((c) => JSON.parse(c[0]).tur)).not.toContain("pemf.ikiz.kamera");
    unmount();
  });
});
