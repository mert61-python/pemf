// Author: mertaygn, cglrgrkn
/**
 * UX-098 (istem 136 G1) — testlerde "ekranın kendi ACİL DURDUR düğmesi görünür alanda" ÖLÇÜSÜ (jest toplamaz: `.test` eki yok).
 *
 * jest'te `ScrollView` / `View` sahte sınıf; `measureInWindow` ikisinde de AYNI `jest.fn` ve geri ÇAĞIRMAZ → ölçüsüz Ana Ekran düğmesi
 * "görünmüyor" sayılır (kayan ACİL DURDUR görünür kalır — güvenli yön). Düğmenin GÖRÜNÜR olduğu senaryoyu ölçen kapılar (A-51
 * "tek düğme" karşıtı) bunu `beforeEach`'te kurar: kaydırma alanı 0…10 000, etiketi /acil durdur/i olan düğme 100 px'te.
 * Görünmeyen düğme senaryosu: `AppShell.UX098.anaEkranAcilDurdur.test.tsx`.
 */
import { ScrollView, View } from "react-native";

type Olcum = (x: number, y: number, g: number, h: number) => void;

export function kendiDugmeGorunurOlcusu(): jest.SpyInstance {
  return jest
    .spyOn((View as unknown as { prototype: { measureInWindow: (cb: Olcum) => void } }).prototype, "measureInWindow")
    .mockImplementation(function (this: { props?: { accessibilityLabel?: unknown } }, cb: Olcum) {
      if (this instanceof (ScrollView as unknown as new () => unknown)) cb(0, 0, 400, 10000);
      else if (/acil durdur/i.test(String(this.props?.accessibilityLabel ?? ""))) cb(0, 100, 300, 52);
    });
}
