// Author: mertaygn, cglrgrkn
/**
 * DI2 (istem 98 · sözleşme v2) — `useIkizKoprusu` v2 akışı: v2 `hazir` (çerçeve yüklüyken) → `ikizAbone(true)` + sunucu iletileri YALNIZ
 * istenen yeteneklerde `surum: 2` ile ikize + bir kez kimlikli `GET /ikiz/arsiv` → `pemf.ikiz.arsiv`; v1 ikize hiçbiri; yalnız arşiv isteyen
 * ikiz canlı yayına abone OLMAZ; aynı `hazir` tekrarı yeniden abone ETMEZ; çerçeve giderken abonelik / dinleyici bırakılır, geç gelen arşiv
 * gönderilmez. Bağlamda ikiz yayını yoksa (eski sağlayıcı) çökmez.
 */
const mockCtx: {
  snapshot: unknown;
  alanHaritasi: unknown;
  alanAbone: jest.Mock;
  wsConnected?: boolean;
  ikizAbone?: jest.Mock;
  ikizDinle?: jest.Mock;
} = { snapshot: {}, alanHaritasi: null, alanAbone: jest.fn() };
jest.mock("@/context/LiveDataContext", () => ({ useLiveData: () => mockCtx }));
const mockApiGet = jest.fn();
jest.mock("@/services/apiClient", () => ({ apiGet: (...a: unknown[]) => mockApiGet(...a) }));

import { act, renderHook } from "@testing-library/react-native";
import { useIkizKoprusu } from "@/hooks/useIkizKoprusu";

const turler = (g: jest.Mock) => g.mock.calls.map((c) => JSON.parse(c[0]).tur);
const v2 = (yetenekler?: string[]) => JSON.stringify({ tur: "pemf.ikiz.hazir", surum: 2, ...(yetenekler ? { yetenekler } : {}) });

describe("DI2 useIkizKoprusu v2", () => {
  let dinleyiciler: ((tur: string, veri: unknown) => void)[];
  let birakildi: number;
  beforeEach(() => {
    jest.useFakeTimers();
    mockCtx.snapshot = { stm: "online", coils: [] };
    mockCtx.alanHaritasi = null;
    mockCtx.alanAbone = jest.fn();
    mockCtx.wsConnected = true;
    dinleyiciler = [];
    birakildi = 0;
    mockCtx.ikizAbone = jest.fn();
    mockCtx.ikizDinle = jest.fn((d: (tur: string, veri: unknown) => void) => {
      dinleyiciler.push(d);
      return () => {
        birakildi += 1;
        dinleyiciler = dinleyiciler.filter((x) => x !== d);
      };
    });
    mockApiGet.mockReset();
    mockApiGet.mockResolvedValue({ arsivSurumu: 1, noktalar: [], gizli: 1 });
  });
  afterEach(() => jest.useRealTimers());

  const kur = (g: jest.Mock | null) =>
    renderHook(({ gonder }: { gonder: ((m: string) => void) | null }) => useIkizKoprusu(gonder), { initialProps: { gonder: g } });

  it("v2 hazir → abone + yeteneğe göre ileti + bir kez arşiv; çerçeve gidince bırakılır", async () => {
    const g = jest.fn();
    const { result, rerender } = kur(g);
    await act(async () => result.current.gelen(v2(["geometri", "arsiv"])));
    expect(result.current.hazirBilgi).toEqual({ surum: 2, yetenekler: ["geometri", "arsiv"] });
    expect(mockCtx.ikizAbone!.mock.calls).toEqual([[true]]);
    expect(mockApiGet).toHaveBeenCalledWith("/ikiz/arsiv", null, { silent: true });
    const arsiv = g.mock.calls.map((c) => JSON.parse(c[0])).find((m) => m.tur === "pemf.ikiz.arsiv");
    expect(arsiv).toMatchObject({ surum: 2, arsivSurumu: 1, noktalar: [] });
    expect(arsiv.gizli).toBeUndefined();
    g.mockClear();
    act(() => {
      dinleyiciler[0]("ikiz_geometri", { zaman: 1, durum: "tamam" });
      dinleyiciler[0]("ikiz_sensor", { zaman: 1, sensorler: [] }); // istenmedi
      dinleyiciler[0]("bilinmeyen", {});
    });
    expect(turler(g)).toEqual(["pemf.ikiz.geometri"]);
    expect(JSON.parse(g.mock.calls[0][0]).surum).toBe(2);
    // aynı hazir tekrarı → yeniden abonelik / arşiv YOK
    await act(async () => result.current.gelen(v2(["geometri", "arsiv"])));
    expect(mockCtx.ikizAbone).toHaveBeenCalledTimes(1);
    expect(mockApiGet).toHaveBeenCalledTimes(1);
    rerender({ gonder: null }); // çerçeve gitti
    expect(birakildi).toBe(1);
    expect(mockCtx.ikizAbone!.mock.calls).toEqual([[true], [false]]);
    expect(result.current.hazir).toBe(false);
  });

  it("varsayılan yetenekler (kamera HARİÇ dördü) sensör + hedefi iletir", async () => {
    const g = jest.fn();
    const { result } = kur(g);
    await act(async () => result.current.gelen(v2()));
    g.mockClear();
    act(() => {
      dinleyiciler[0]("ikiz_sensor", { zaman: 2, sensorler: [] });
      dinleyiciler[0]("ikiz_hedef", { zaman: 2, kaynak: "yok" });
    });
    expect(turler(g)).toEqual(["pemf.ikiz.sensor", "pemf.ikiz.hedef"]);
  });

  it("v1 ikiz: abonelik / arşiv YOK (yalnız durum + alan)", async () => {
    const g = jest.fn();
    const { result } = kur(g);
    await act(async () => result.current.gelen('{"tur":"pemf.ikiz.hazir","surum":1}'));
    expect(result.current.hazir).toBe(true);
    expect(mockCtx.ikizAbone).not.toHaveBeenCalled();
    expect(mockApiGet).not.toHaveBeenCalled();
    expect(turler(g).every((t) => t === "pemf.ikiz.durum")).toBe(true);
  });

  it("yalnız arşiv isteyen ikiz canlı yayına abone olmaz; arşiv gelmezse ileti yok; geç gelen arşiv gönderilmez", async () => {
    const g = jest.fn();
    let coz: (v: unknown) => void = () => {};
    mockApiGet.mockReturnValueOnce(new Promise((ok) => (coz = ok)));
    const { result, rerender } = kur(g);
    await act(async () => result.current.gelen(v2(["arsiv"])));
    expect(mockCtx.ikizAbone).not.toHaveBeenCalled();
    expect(mockCtx.ikizDinle).not.toHaveBeenCalled();
    rerender({ gonder: null });
    await act(async () => coz({ arsivSurumu: 1 }));
    expect(turler(g)).not.toContain("pemf.ikiz.arsiv");
    mockApiGet.mockResolvedValueOnce(null);
    const g2 = jest.fn();
    rerender({ gonder: g2 });
    await act(async () => result.current.gelen(v2(["arsiv"])));
    expect(turler(g2)).not.toContain("pemf.ikiz.arsiv");
  });

  it("bağlamda ikiz yayını yoksa (eski sağlayıcı) canlı abonelik atlanır, çökmez", async () => {
    mockCtx.ikizAbone = undefined;
    mockCtx.ikizDinle = undefined;
    const g = jest.fn();
    const { result, unmount } = kur(g);
    await act(async () => result.current.gelen(v2(["sensor"])));
    expect(result.current.hazirBilgi?.surum).toBe(2);
    unmount();
  });

  it("çerçeve yüklenmeden (gonder null) gelen v2 hazir korunur; yüklenince abone olunur", async () => {
    const { result, rerender } = kur(null);
    await act(async () => result.current.gelen(v2(["hedef"])));
    expect(mockCtx.ikizAbone).not.toHaveBeenCalled();
    const g = jest.fn();
    await act(async () => rerender({ gonder: g }));
    expect(mockCtx.ikizAbone!.mock.calls).toEqual([[true]]);
  });
});
