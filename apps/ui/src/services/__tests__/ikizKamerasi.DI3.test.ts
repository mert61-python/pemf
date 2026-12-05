// Author: mertaygn, cglrgrkn
/**
 * DI3 (istem 98 · Y436 "ayarla açılan") — (1) Ayarlar ▸ "Dijital ikize canlı kamera görüntüsü" deposu: VARSAYILAN KAPALI (kayıt yok / bozuk /
 * okunamaz → kapalı), cihaz başına AsyncStorage, değişiklik dinleyicilere anında, yazılamazsa false ama bu oturumda geçerli, okuma sürerken
 * gelen yazım KAZANIR. (2) `pemf.ikiz.kamera` iletisi sözleşme v2 §9 BEYAZ LİSTESİ (iç içe dahil) + `surum: 2`; `kameraDurumu`.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  IKIZ_KAMERA_ANAHTARI,
  ikizKameraAyarinaAbone,
  ikizKameraAyariniSifirla,
  ikizKameraAyariOku,
  ikizKameraAyariYaz,
} from "@/services/ikizKameraAyari";
import { kameraDurumu, kameraIletisi } from "@/services/ikizKoprusu";

describe("DI3 ikiz kamera ayarı", () => {
  beforeEach(async () => {
    ikizKameraAyariniSifirla();
    await AsyncStorage.clear();
  });

  it("kayıt yoksa KAPALI; '1' açık, başka değer kapalı; ilk okumadan sonra bellekten", async () => {
    expect(await ikizKameraAyariOku()).toBe(false);
    ikizKameraAyariniSifirla();
    await AsyncStorage.setItem(IKIZ_KAMERA_ANAHTARI, "1");
    const oku = (AsyncStorage.getItem as jest.Mock);
    oku.mockClear();
    expect(await ikizKameraAyariOku()).toBe(true);
    expect(await ikizKameraAyariOku()).toBe(true);
    expect(oku).toHaveBeenCalledTimes(1);
    ikizKameraAyariniSifirla();
    await AsyncStorage.setItem(IKIZ_KAMERA_ANAHTARI, "true");
    expect(await ikizKameraAyariOku()).toBe(false);
  });

  it("okunamazsa KAPALI", async () => {
    (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error("depo kilitli"));
    expect(await ikizKameraAyariOku()).toBe(false);
  });

  it("yazım dinleyicilere anında + diske '1' / '0'; yazılamazsa false ama geçerli; abonelik bırakılır", async () => {
    const d = jest.fn();
    const birak = ikizKameraAyarinaAbone(d);
    expect(await ikizKameraAyariYaz(true)).toBe(true);
    expect(await AsyncStorage.getItem(IKIZ_KAMERA_ANAHTARI)).toBe("1");
    expect(d).toHaveBeenLastCalledWith(true);
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error("disk dolu"));
    expect(await ikizKameraAyariYaz(false)).toBe(false);
    expect(d).toHaveBeenLastCalledWith(false);
    expect(await ikizKameraAyariOku()).toBe(false);
    birak();
    await ikizKameraAyariYaz(true);
    expect(d).toHaveBeenCalledTimes(2);
    expect(await AsyncStorage.getItem(IKIZ_KAMERA_ANAHTARI)).toBe("1");
  });

  it("okuma sürerken gelen yazım KAZANIR (eski kayıt yeni seçimi ezmez)", async () => {
    await AsyncStorage.setItem(IKIZ_KAMERA_ANAHTARI, "0");
    let coz: (v: string | null) => void = () => {};
    (AsyncStorage.getItem as jest.Mock).mockReturnValueOnce(new Promise((r) => (coz = r)));
    const okuma = ikizKameraAyariOku();
    await ikizKameraAyariYaz(true);
    coz("0");
    expect(await okuma).toBe(true);
  });
});

describe("DI3 pemf.ikiz.kamera iletisi", () => {
  it("beyaz liste (iç içe) + surum 2 + sunucu zamanı; poz null geçer; kare yoksa alan yok", () => {
    const m = kameraIletisi({
      durum: "tamam",
      kare: { bicim: "jpeg", veri: "QUJD", genislik: 640, yukseklik: 360, yasMs: 40, dosyaYolu: "C:/x.jpg" },
      duzeltilmis: true,
      poz: { kalibrasyon: "k1", konumMm: [1, 2, 3], R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], ic: { fx: 1, fy: 2, cx: 3, cy: 4, D: [9] }, t: 1 },
      zaman: 12.5,
      hasta: "Pamuk",
    });
    expect(m).toEqual({
      tur: "pemf.ikiz.kamera",
      surum: 2,
      zaman: 12.5,
      durum: "tamam",
      kare: { bicim: "jpeg", veri: "QUJD", genislik: 640, yukseklik: 360, yasMs: 40 },
      duzeltilmis: true,
      poz: { kalibrasyon: "k1", konumMm: [1, 2, 3], R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], ic: { fx: 1, fy: 2, cx: 3, cy: 4 } },
    });
    const k = kameraIletisi({ durum: "kapali" });
    expect(k).toMatchObject({ tur: "pemf.ikiz.kamera", surum: 2, durum: "kapali" });
    expect("kare" in k).toBe(false);
    expect(typeof k.zaman).toBe("number");
    expect(kameraIletisi({ durum: "aiPro", poz: null }).poz).toBeNull();
  });

  it("kameraDurumu: gövdenin durumu, yoksa / bozuksa 'hata'", () => {
    expect(kameraDurumu({ durum: "kapali" })).toBe("kapali");
    expect(kameraDurumu({ durum: 3 })).toBe("hata");
    expect(kameraDurumu(null)).toBe("hata");
    expect(kameraDurumu("tamam")).toBe("hata");
  });
});
