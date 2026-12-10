// Author: mertaygn, cglrgrkn
/**
 * DI2 (istem 98 · sözleşme v2) — `ikizKoprusu` v2: `hazir` sürüm / yetenek anlaşması (v1 ikize v2 YOK; `yetenekler` yoksa kamera HARİÇ
 * dördü), sunucu gövdelerinin BEYAZ LİSTEYLE kopyalanması (sözleşmede olmayan alan — hasta adı dahil — GEÇMEZ, iç içe de), `surum: 2` +
 * `zaman`, ve ikiz paketi keşfi (yalnız 200 + geçerli bildirim → var).
 */
import {
  IKIZ_KESIF_ZAMAN_ASIMI_MS,
  IKIZ_V2,
  V2_SUNUCU_TURLERI,
  arsivIletisi,
  hazirBilgisi,
  hazirMi,
  ikizPaketiVarMi,
} from "@/services/ikizKoprusu";

describe("DI2 hazir anlaşması", () => {
  it("v1 / v2 / yetenek süzme / bozuk ileti", () => {
    expect(hazirBilgisi('{"tur":"pemf.ikiz.hazir"}')).toEqual({ surum: 1, yetenekler: [] });
    expect(hazirBilgisi({ tur: "pemf.ikiz.hazir", surum: 1, yetenekler: ["geometri"] })).toEqual({ surum: 1, yetenekler: [] });
    expect(hazirBilgisi({ tur: "pemf.ikiz.hazir", surum: 2 })).toEqual({ surum: 2, yetenekler: ["geometri", "sensor", "hedef", "arsiv"] });
    expect(hazirBilgisi(JSON.stringify({ tur: "pemf.ikiz.hazir", surum: 2.7, yetenekler: ["kamera", "komut", "sensor", 5] }))).toEqual({
      surum: 2,
      yetenekler: ["sensor", "kamera"],
    });
    expect(hazirBilgisi({ tur: "pemf.ikiz.hazir", surum: Number.NaN })).toEqual({ surum: 1, yetenekler: [] });
    expect(hazirBilgisi({ tur: "pemf.ikiz.hazir", surum: "2" })).toEqual({ surum: 1, yetenekler: [] });
    for (const kotu of ["{bozuk", "[1]", "5", null, 7, [{ tur: "pemf.ikiz.hazir" }], { tur: "pemf.ikiz.komut", surum: 2 }]) {
      expect(hazirBilgisi(kotu)).toBeNull();
      expect(hazirMi(kotu)).toBe(false);
    }
    expect(hazirMi({ tur: "pemf.ikiz.hazir", surum: 2 })).toBe(true);
    expect(IKIZ_V2).toBe(2);
  });
});

describe("DI2 v2 ileti yapıcıları — beyaz liste", () => {
  it("geometri: iç içe süzme, eksik alan eklenmez, zaman sunucudan", () => {
    const g = V2_SUNUCU_TURLERI.ikiz_geometri;
    expect(g.yetenek).toBe("geometri");
    const ileti = g.yap({
      zaman: 12,
      durum: "tamam",
      kalibrasyon: "k1",
      gizli: "x",
      cerceve: { ad: "kabin", camIc: [1, 2, 3], tabanY: -175, sahip: "Ayşe" },
      bobinler: [{ bobin: 1, merkez: [1, 2, 3], normal: [0, 1, 0], yaricapMm: 120, kalinlikMm: 30, kaynak: "cst", dogrulandi: true,
                   cetvelFarkMm: 4, ozel: 1 }, 7],
      alanIzgarasi: null,
    });
    expect(ileti).toEqual({
      tur: "pemf.ikiz.geometri",
      surum: 2,
      zaman: 12,
      durum: "tamam",
      kalibrasyon: "k1",
      cerceve: { ad: "kabin", camIc: [1, 2, 3], tabanY: -175 },
      bobinler: [{ bobin: 1, merkez: [1, 2, 3], normal: [0, 1, 0], yaricapMm: 120, kalinlikMm: 30, kaynak: "cst", dogrulandi: true,
                   cetvelFarkMm: 4 }, null],
      alanIzgarasi: null,
    });
  });

  it("hedef: hasta / sahip / organ alanı hiçbir düzeyde geçmez; dizi olmayan dizi alanı null", () => {
    const ileti = V2_SUNUCU_TURLERI.ikiz_hedef.yap({
      zaman: 3,
      kaynak: "aiPro",
      hedefTuru: "kedi",
      hasta: "Pamuk",
      hedefler: [{ tur: "nokta", konumMm: [1, 2, 3], yaricapMm: null, organAdi: "Böbrek" }],
      plan: { durum: "suruyor", frekansHz: 100, bobinler: [{ bobin: 2, dutyYuzde: 30, fazDerece: 0, not: "x" }], tahminiMt: null, sahip: "A" },
      seans: { tur: "aiPro", sureSn: 60, gecenSn: 1, hastaAdi: "Pamuk" },
    });
    const metin = JSON.stringify(ileti);
    for (const yasak of ["Pamuk", "Böbrek", "sahip", "organAdi", "hastaAdi", "\"not\""]) expect(metin).not.toContain(yasak);
    expect(ileti).toMatchObject({ tur: "pemf.ikiz.hedef", surum: 2, zaman: 3, plan: { bobinler: [{ bobin: 2, dutyYuzde: 30, fazDerece: 0 }] } });
    expect(V2_SUNUCU_TURLERI.ikiz_hedef.yap({ hedefler: "x", plan: 5 })).toMatchObject({ hedefler: null, plan: null });
  });

  it("sensör + arşiv; zaman yoksa verilen / şimdiki; gövde nesne değilse yalnız başlık", () => {
    const s = V2_SUNUCU_TURLERI.ikiz_sensor.yap({
      zaman: 5,
      sensorler: [{ kanal: "mlx-6", bobin: 6, bMt: null, eksenler: null, sensorYonu: null, konumMm: null, modelMt: null, doygun: false,
                    pencereMs: null, ham: [1] }],
      bobinAkimlari: [{ bobin: 1, tepeA: 2, doygun: false, adc: 4095 }],
    });
    expect(s.sensorler).toEqual([{ kanal: "mlx-6", bobin: 6, bMt: null, eksenler: null, sensorYonu: null, konumMm: null, modelMt: null,
                                   doygun: false, pencereMs: null }]);
    expect(s.bobinAkimlari).toEqual([{ bobin: 1, tepeA: 2, doygun: false }]);
    const a = arsivIletisi({ arsivSurumu: 1, olusturma: "2026-12-05", kaynaklar: [{ kimlik: "k", tarih: "t", aciklama: { tr: "a", en: "b" },
      olcer: "MLX90393", cerceve: "kabin", ham_gunluk: "C:\\x" }], noktalar: [{ kaynak: "k", bMt: 1, not: "x" }], akimEgrisi: [] }, 77);
    expect(a).toEqual({
      tur: "pemf.ikiz.arsiv", surum: 2, zaman: 77, arsivSurumu: 1, olusturma: "2026-12-05",
      kaynaklar: [{ kimlik: "k", tarih: "t", aciklama: { tr: "a", en: "b" }, olcer: "MLX90393", cerceve: "kabin" }],
      noktalar: [{ kaynak: "k", bMt: 1 }], akimEgrisi: [],
    });
    const simdi = jest.spyOn(Date, "now").mockReturnValue(9000);
    expect(arsivIletisi("bozuk")).toEqual({ tur: "pemf.ikiz.arsiv", surum: 2, zaman: 9 });
    expect(V2_SUNUCU_TURLERI.ikiz_sensor.yap(null)).toEqual({ tur: "pemf.ikiz.sensor", surum: 2, zaman: 9 });
    simdi.mockRestore();
  });
});

describe("DI2 ikiz paketi keşfi", () => {
  const asil = global.fetch;
  afterEach(() => {
    global.fetch = asil;
    jest.useRealTimers();
  });
  const yanit = (ok: boolean, govde: unknown) => ({ ok, json: async () => govde }) as unknown as Response;

  it("yalnız 200 + geçerli bildirim → var; 404 / bozuk / ağ hatası → yok", async () => {
    const f = jest.fn(async () => yanit(true, { surum: "v2.0.0", dosyalar: {} }));
    global.fetch = f as unknown as typeof fetch;
    await expect(ikizPaketiVarMi("http://c:8000")).resolves.toBe(true);
    expect((f.mock.calls[0] as unknown[])[0]).toBe("http://c:8000/ikiz/ikiz-paketi.json");
    expect((f.mock.calls[0] as unknown[])[1]).toMatchObject({ cache: "no-store" });
    // 404 / 5xx gövdesi geçerli bildirime BENZESE de (ara vekil, önbellek sayfası) paket YOK sayılır
    const gecerliGibi = { surum: "v2.0.0", dosyalar: {} };
    for (const [ok, govde] of [[false, {}], [false, gecerliGibi], [true, { surum: 2, dosyalar: {} }], [true, { surum: "v", dosyalar: [] }], [true, null]] as const) {
      global.fetch = jest.fn(async () => yanit(ok, govde)) as unknown as typeof fetch;
      await expect(ikizPaketiVarMi("http://c:8000")).resolves.toBe(false);
    }
    global.fetch = jest.fn(async () => {
      throw new TypeError("ağ");
    }) as unknown as typeof fetch;
    await expect(ikizPaketiVarMi("http://c:8000")).resolves.toBe(false);
  });

  it("yanıt gelmezse zaman aşımında iptal → yok", async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_u: string, o: { signal: AbortSignal }) =>
        new Promise((_ok, red) => o.signal.addEventListener("abort", () => red(new Error("iptal")))),
    ) as unknown as typeof fetch;
    const p = ikizPaketiVarMi("http://c:8000");
    jest.advanceTimersByTime(IKIZ_KESIF_ZAMAN_ASIMI_MS);
    await expect(p).resolves.toBe(false);
  });
});
