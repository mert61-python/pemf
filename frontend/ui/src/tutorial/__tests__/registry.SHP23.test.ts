// Author: mertaygn, cglrgrkn
/**
 * SHP-23 (1) — öğretici kaydı (senaryo §1 şart 6 · kabul (5)): "görüldü" PROFİL BAŞINA, cihazda; profil HATIRLAMA değildir (kayıtta profil
 * seçimi YOK — yalnız öğretici bilgisi). Bozuk / okunamayan kayıt boş sayılır. Bölüm defteri profil × cihaz başına.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BOS_KAYIT, OGRETICI_KAYIT_ONEKI, bolumKaydet, bolumler, defteriBosalt, kaydiOku, kaydiYaz, sonucuIsle } from "@/tutorial/registry";

beforeEach(async () => {
  await AsyncStorage.clear();
  defteriBosalt();
});

describe("SHP-23 (1) öğretici kaydı", () => {
  it("KRİTİK (kabul 5): görüldü PROFİL BAŞINA — veteriner kaydı araştırmayı etkilemez; kayıt profil seçimini TUTMAZ", async () => {
    await kaydiYaz("veterinarian", sonucuIsle(BOS_KAYIT, "V1", "bitti", 0));
    expect((await kaydiOku("veterinarian")).goruldu).toEqual(["V1"]);
    expect(await kaydiOku("researcher")).toEqual(BOS_KAYIT);
    const anahtarlar = await AsyncStorage.getAllKeys();
    expect(anahtarlar).toEqual([`${OGRETICI_KAYIT_ONEKI}veterinarian`]);
    expect(JSON.parse((await AsyncStorage.getItem(anahtarlar[0]))!)).toEqual({ goruldu: ["V1"], kaldigi: null, oneriKapandi: false });
  });

  it("sonuç işleme: bitti / atlandı → görüldü (tekrarsız) + kaldığı yer silinir; çıkıldı → kaldığı yer", () => {
    const c = sonucuIsle(BOS_KAYIT, "V1", "cikildi", 3);
    expect(c.kaldigi).toEqual({ bolum: "V1", adim: 3 });
    const b = sonucuIsle(c, "V1", "atlandi", 0);
    expect(b).toEqual({ goruldu: ["V1"], kaldigi: null, oneriKapandi: false });
    expect(sonucuIsle(b, "V1", "bitti", 0).goruldu).toEqual(["V1"]);
  });

  it("bozuk / yanlış biçimli / okunamayan kayıt boş sayılır (öneri bir kez daha — engel değil)", async () => {
    await AsyncStorage.setItem(`${OGRETICI_KAYIT_ONEKI}veterinarian`, "{bozuk");
    expect(await kaydiOku("veterinarian")).toEqual(BOS_KAYIT);
    await AsyncStorage.setItem(`${OGRETICI_KAYIT_ONEKI}veterinarian`, JSON.stringify({ goruldu: ["V1", 5], kaldigi: { bolum: 1 }, oneriKapandi: "evet" }));
    expect(await kaydiOku("veterinarian")).toEqual({ goruldu: ["V1"], kaldigi: null, oneriKapandi: false });
    await AsyncStorage.setItem(`${OGRETICI_KAYIT_ONEKI}veterinarian`, "null");
    expect(await kaydiOku("veterinarian")).toEqual(BOS_KAYIT);
    await AsyncStorage.setItem(`${OGRETICI_KAYIT_ONEKI}veterinarian`, JSON.stringify({ kaldigi: { bolum: "V2", adim: 1 }, oneriKapandi: true }));
    expect(await kaydiOku("veterinarian")).toEqual({ goruldu: [], kaldigi: { bolum: "V2", adim: 1 }, oneriKapandi: true });
    const oku = jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));
    expect(await kaydiOku("veterinarian")).toEqual(BOS_KAYIT);
    const yaz = jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("disk"));
    await expect(kaydiYaz("veterinarian", BOS_KAYIT)).resolves.toBeUndefined();
    oku.mockRestore();
    yaz.mockRestore();
  });

  it("bölüm defteri: profil × cihaz ayrı; aynı kimlik yerine geçer; profilsiz boş", () => {
    const b = (id: string, n = 1) => ({ id, baslik: () => id, ekranlar: [], adimlar: Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, ekran: null, hedef: null, metin: () => "m", beklenen: "ileri" as const })) });
    bolumKaydet("veterinarian", "masaustu", b("V1"));
    bolumKaydet("veterinarian", "masaustu", b("V2"));
    bolumKaydet("veterinarian", "masaustu", b("V1", 3));
    bolumKaydet("veterinarian", "telefon", b("VT1"));
    expect(bolumler("veterinarian", "masaustu").map((x) => [x.id, x.adimlar.length])).toEqual([["V2", 1], ["V1", 3]]);
    expect(bolumler("veterinarian", "telefon").map((x) => x.id)).toEqual(["VT1"]);
    expect(bolumler("researcher", "masaustu")).toEqual([]);
    expect(bolumler(null, "masaustu")).toEqual([]);
  });
});
