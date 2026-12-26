// Author: mertaygn, cglrgrkn
/**
 * INC-A-38 (Y666 · D2.70 / Y103): Ana Ekran kartının GÖRÜNEN listesi — saf kural.
 * Kimlik yoksa kayıt YOK (okunmuş liste dolu olsa da); varsa YALNIZ kapsamdakilerin ilk N'i; "henüz yok" ile "size ait yok" ayrı.
 */
import { gorunenListe, type ListeDurumu } from "@/utils/anaEkran";

type K = { ad: string; op?: string | null };
const tamam = (liste: K[]): ListeDurumu<K> => ({ tur: "tamam", liste });
const benim = (k: K) => k.op === "ben" || !k.op;
const KAYITLAR: K[] = [{ ad: "a", op: "o" }, { ad: "b", op: "ben" }, { ad: "c", op: null }, { ad: "d", op: "ben" }, { ad: "e", op: "o" }];

describe("gorunenListe", () => {
  it("KRİTİK: kimlik YOKSA dolu liste de 'kimlikYok' (fail-closed — 'Tüm Klinik' dahil, süzgeç bile sorulmaz)", () => {
    const suzgec = jest.fn(() => true);
    expect(gorunenListe(tamam(KAYITLAR), false, suzgec, 3)).toEqual({ tur: "kimlikYok" });
    expect(suzgec).not.toHaveBeenCalled();
  });

  it("kimlikli: süzgeçten SONRA ilk N (sıra korunur); başkasınınki yok", () => {
    expect(gorunenListe(tamam(KAYITLAR), true, benim, 2)).toEqual({ tur: "tamam", liste: [KAYITLAR[1], KAYITLAR[2]], hamBos: false });
    expect(gorunenListe(tamam(KAYITLAR), true, benim, 5)).toEqual({ tur: "tamam", liste: [KAYITLAR[1], KAYITLAR[2], KAYITLAR[3]], hamBos: false });
  });

  it("'henüz yok' (ham boş) ile 'size ait yok' (ham dolu, kapsamda 0) AYRI", () => {
    expect(gorunenListe(tamam([]), true, benim, 3)).toEqual({ tur: "tamam", liste: [], hamBos: true });
    expect(gorunenListe(tamam([KAYITLAR[0]]), true, benim, 3)).toEqual({ tur: "tamam", liste: [], hamBos: false });
  });

  it("yükleniyor / okunamadı AYNEN geçer (kimlik ne olursa olsun)", () => {
    for (const kimlik of [true, false]) {
      expect(gorunenListe<K>({ tur: "yukleniyor" }, kimlik, benim, 3)).toEqual({ tur: "yukleniyor" });
      expect(gorunenListe<K>({ tur: "okunamadi" }, kimlik, benim, 3)).toEqual({ tur: "okunamadi" });
    }
  });
});
