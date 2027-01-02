// Author: mertaygn, cglrgrkn
/**
 * SİSTEM YAZI ÖLÇEĞİ TAVANI — withTextDefaults sözleşmesi
 * [S6, 2026-09-04 responsive denetimi · sahip kararı: 1,2]
 * ========================================================
 * ÖLÇÜLEN DURUM: `grep allowFontScaling|maxFontSizeMultiplier pf/src` = 0. RN varsayılanı sistem
 * ölçeğini SINIRSIZ uygular; Android "Yazı boyutu" 1,3'te alt bar etiketleri ('Akıllı Teşhis'),
 * seans süresi (1:05:30), bildirim rozeti ve seans detay tablosu taşıyordu.
 *
 * SÖZLEŞME:
 *  1. Her Text/TextInput varsayılan olarak `maxFontSizeMultiplier = MAX_FONT_SCALE` alır.
 *  2. Yerel bir tavan verilmişse DOKUNULMAZ (bileşen kendi sıkı tavanını koyabilir).
 *  3. `allowFontScaling={false}` verilmişse dokunulmaz — ama uygulamada KULLANILMAZ (erişilebilirlik).
 *  4. Tavan, `fontFamily` erken-dönüşünden ÖNCE uygulanır → ikon fontlu Text'ler de kapsanır.
 *
 * ⚠️ MUTASYON: tavan bloğu `if (flat.fontFamily) return out;` satırının ALTINA taşınırsa 4. vaka KIRILIR.
 */
import { Text, TextInput } from "react-native";
import { withTextDefaults } from "@/theme/fonts";
import { MAX_FONT_SCALE } from "@/theme/tokens";

describe("withTextDefaults — yazı ölçeği tavanı", () => {
  it("KRİTİK: sade Text varsayılan tavanı alır", () => {
    const out = withTextDefaults(Text, { children: "x" });
    expect(out.maxFontSizeMultiplier).toBe(MAX_FONT_SCALE);
  });

  it("TextInput da kapsanır (placeholder ile yakalananlar dahil)", () => {
    expect(withTextDefaults(TextInput, { value: "" }).maxFontSizeMultiplier).toBe(MAX_FONT_SCALE);
    expect(withTextDefaults({}, { placeholder: "ör." }).maxFontSizeMultiplier).toBe(MAX_FONT_SCALE);
  });

  it("yerel tavan EZİLMEZ (bileşen daha sıkı tavan koyabilir)", () => {
    const out = withTextDefaults(Text, { children: "x", maxFontSizeMultiplier: 1 });
    expect(out.maxFontSizeMultiplier).toBe(1);
  });

  it("allowFontScaling={false} verilmişse dokunulmaz", () => {
    const out = withTextDefaults(Text, { children: "x", allowFontScaling: false });
    expect(out.maxFontSizeMultiplier).toBeUndefined();
  });

  it("KRİTİK: ikon fontlu Text de tavanlanır (fontFamily erken-dönüşü tavanı atlamamalı)", () => {
    const out = withTextDefaults(Text, { children: "", style: { fontFamily: "Ionicons" } });
    expect(out.maxFontSizeMultiplier).toBe(MAX_FONT_SCALE);
    expect(out.style.fontFamily).toBe("Ionicons"); // özel fonta dokunulmadı
  });

  it("Text/TextInput olmayan bileşene dokunulmaz", () => {
    const props = { children: "x" };
    expect(withTextDefaults({}, props)).toBe(props);
  });
});
