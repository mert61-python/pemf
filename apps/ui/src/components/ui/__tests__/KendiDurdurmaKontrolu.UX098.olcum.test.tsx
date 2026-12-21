// Author: mertaygn, cglrgrkn
/**
 * UX-098 (istem 136 G1) — "kendi ACİL DURDUR düğmesi görünür alanda mı" ölçüsü (`utils/gorunurAlan`) ve işaretin kayıt kolları.
 * Ölçü yoksa / başarısızsa / düğme alanın dışındaysa "görünmüyor" (kayan ACİL DURDUR görünür kalır — güvenli yön).
 */
import React from "react";
import { act, render } from "@testing-library/react-native";
import { dugmeAlandaMi, type Olculebilir } from "@/utils/gorunurAlan";
import { KendiDurdurmaIsareti, useKendiDurdurmaKaydi, type GorunurAlan } from "@/components/ui/KendiDurdurmaKontrolu";

/** `this` kullanan ölçü (sınıf örneği gibi): `.call` bağlamı kaybolursa ölçü patlar. */
class Dugum {
  constructor(
    private y: number,
    private h: number,
  ) {}
  measureInWindow(cb: (x: number, y: number, g: number, h: number) => void) {
    cb(0, this.y, 100, this.h);
  }
}
const sonuc = (alan: Olculebilir, altPay: number, dugme: Olculebilir) => {
  const cb = jest.fn();
  dugmeAlandaMi(alan, altPay, dugme, cb);
  return cb.mock.calls;
};

describe("dugmeAlandaMi — pencere koordinatıyla görünürlük", () => {
  const ALAN = new Dugum(88, 736); // 88…824

  it("düğmenin tamamı alanın içinde → görünür", () => {
    expect(sonuc(ALAN, 0, new Dugum(300, 52))).toEqual([[true]]);
  });
  it("tam sınırlar (üst = alan üstü, alt = alan altı − pay) → görünür", () => {
    expect(sonuc(ALAN, 0, new Dugum(88, 52))).toEqual([[true]]);
    expect(sonuc(ALAN, 76, new Dugum(824 - 76 - 52, 52))).toEqual([[true]]);
  });
  it("alanın altında (1 034 px) → görünmüyor", () => {
    expect(sonuc(ALAN, 0, new Dugum(1034, 52))).toEqual([[false]]);
  });
  it("alanın üstünde (yukarı kaydırılmış) → görünmüyor", () => {
    expect(sonuc(ALAN, 0, new Dugum(87, 52))).toEqual([[false]]);
  });
  it("alt menü bandına 1 px taşıyor → görünmüyor", () => {
    expect(sonuc(ALAN, 76, new Dugum(824 - 76 - 52 + 1, 52))).toEqual([[false]]);
  });
  it("henüz yerleşmemiş (yükseklik 0) alan ya da düğme → görünmüyor", () => {
    expect(sonuc(new Dugum(88, 0), 0, new Dugum(300, 52))).toEqual([[false]]);
    expect(sonuc(ALAN, 0, new Dugum(300, 0))).toEqual([[false]]);
  });
  it("ölçü yöntemi yok (ref boş / ölçülemez) → görünmüyor", () => {
    expect(sonuc(null, 0, new Dugum(300, 52))).toEqual([[false]]);
    expect(sonuc(ALAN, 0, undefined)).toEqual([[false]]);
    expect(sonuc({}, 0, new Dugum(300, 52))).toEqual([[false]]);
  });
});

describe("KendiDurdurmaIsareti — kayıt kolları", () => {
  function Kabuk({ alan, cocuk, takili }: { alan?: () => GorunurAlan; cocuk: React.ReactNode; takili: (t: boolean) => void }) {
    const { takili: t, Saglayici } = useKendiDurdurmaKaydi(alan);
    takili(t);
    return <Saglayici>{cocuk}</Saglayici>;
  }

  it("hedefsiz işaret (Kontrol) ölçmeden takılır — eski davranış", () => {
    let son = false;
    render(<Kabuk cocuk={<KendiDurdurmaIsareti />} takili={(t) => (son = t)} />);
    expect(son).toBe(true);
  });

  it("hedefli işaret, kabuk alan vermezse (ölçü yok) takılmaz → kayan düğme görünür", () => {
    let son = true;
    const hedef = { current: new Dugum(300, 52) };
    render(<Kabuk cocuk={<KendiDurdurmaIsareti hedef={hedef} />} takili={(t) => (son = t)} />);
    expect(son).toBe(false);
  });

  it("hedefli işaret, düğme alanda → takılır; söküldüğünde kayıt düşer", () => {
    let son = false;
    const hedef = { current: new Dugum(300, 52) };
    const alan = () => ({ alan: new Dugum(88, 736), altPay: 0 });
    const u = render(<Kabuk alan={alan} cocuk={<KendiDurdurmaIsareti hedef={hedef} />} takili={(t) => (son = t)} />);
    expect(son).toBe(true);
    act(() => u.rerender(<Kabuk alan={alan} cocuk={null} takili={(t) => (son = t)} />));
    expect(son).toBe(false);
  });

  it("ölçü HENÜZ dönmedi (native ölçü eşzamansız) → takılmaz: kayan düğme ölçü gelene dek GÖRÜNÜR (güvenli yön)", () => {
    let son = true;
    const hedef = { current: { measureInWindow: () => undefined } };
    const alan = () => ({ alan: new Dugum(88, 736), altPay: 0 });
    render(<Kabuk alan={alan} cocuk={<KendiDurdurmaIsareti hedef={hedef} />} takili={(t) => (son = t)} />);
    expect(son).toBe(false);
  });

  it("kabuk DIŞINDA (sağlayıcısız) hedefli işaret çökmez, hiçbir şey kaydetmez", () => {
    const hedef = { current: new Dugum(300, 52) };
    expect(() => render(<KendiDurdurmaIsareti hedef={hedef} />)).not.toThrow();
  });
});
