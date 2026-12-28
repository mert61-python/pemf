// Author: mertaygn, cglrgrkn
/** Dalga çizgisi sesin gerçek örneklerinden gelir; ses çözülemezse null (uydurma dalga yok), ses bağlamı her durumda kapanır. */
import { peaksOf, readWaveform } from "@/utils/waveform";

describe("peaksOf", () => {
  it("her parçanın en yüksek değeri (eksi yön dahil), en yükseği 1 olacak biçimde", () => {
    expect(peaksOf([0.1, -0.5, 0.25, 0, 0.05, 0.1], 3)).toEqual([1, 0.5, 0.2]);
  });
  it("sessiz kayıtta sıfır kalır (bölme hatası yok)", () => { expect(peaksOf([0, 0, 0, 0], 2)).toEqual([0, 0]); });
  it("örnek sayısı çubuktan azsa örnek kadar çubuk; hiç yoksa hiç", () => {
    expect(peaksOf([0.5, 1], 96)).toEqual([0.5, 1]);
    expect(peaksOf([], 96)).toEqual([]);
  });
});

describe("readWaveform", () => {
  const g = globalThis as unknown as { AudioContext?: unknown; fetch: unknown };
  const before = { audio: g.AudioContext, fetch: g.fetch };
  const close = jest.fn();
  const decode = jest.fn();
  beforeEach(() => {
    close.mockClear();
    decode.mockReset().mockResolvedValue({ duration: 2.5, getChannelData: () => [0.2, 0.4] });
    g.AudioContext = class { decodeAudioData = decode; close = close; };
  });
  afterEach(() => { g.AudioContext = before.audio; g.fetch = before.fetch; });
  const bytes = new ArrayBuffer(4);

  it("KRİTİK: şifresiz genel adresten ses istenmez (düz http kapısı)", async () => {
    g.fetch = jest.fn();
    await expect(readWaveform("http://1.2.3.4:8000/miyav.wav", 2)).resolves.toBeNull();
    expect(g.fetch).not.toHaveBeenCalled();
  });
  it("dosya doğrudan, adres indirilerek çözülür", async () => {
    const wave = { peaks: [0.5, 1], seconds: 2.5 };
    await expect(readWaveform({ arrayBuffer: async () => bytes } as Blob, 2)).resolves.toEqual(wave);
    g.fetch = jest.fn(async () => ({ arrayBuffer: async () => bytes }));
    await expect(readWaveform("blob:miyav", 2)).resolves.toEqual(wave);
    expect((g.fetch as jest.Mock).mock.calls.map(([url]) => url)).toEqual(["blob:miyav"]);
    expect(decode.mock.calls).toEqual([[bytes], [bytes]]);
    expect(close).toHaveBeenCalledTimes(2);
  });
  it("çözülemeyen seste null; ses bağlamı yine kapanır", async () => {
    decode.mockRejectedValue(new Error("biçim"));
    await expect(readWaveform({ arrayBuffer: async () => bytes } as Blob, 2)).resolves.toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("sesi çözemeyen ortamda (telefon) null", async () => {
    g.AudioContext = undefined;
    await expect(readWaveform("file:///miyav.m4a", 2)).resolves.toBeNull();
  });
});
