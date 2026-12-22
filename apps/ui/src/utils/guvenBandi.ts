// Author: mertaygn, cglrgrkn
/**
 * UX-028 (istem 136B G5-AI): model güveni NİTEL bantla — yüzde ("%100") kesinlik izlenimi verir, "model güveni %95" doğruluk
 * değildir. Bant: ≥ %90 yüksek · ≥ %70 orta · altı düşük. Yüzde, ekranda gösterilen tek ondalıkla AYNI yuvarlanır (0,9 × 100
 * kayan noktada 90,000…01 olur; %90,0 yazan değer "orta" denmesin). TEK KAYNAK: yeni sonuç kartları (G5b-4a) da bunu kullanır.
 */
import i18n from "i18next";

export type GuvenBandi = "yuksek" | "orta" | "dusuk";

export function guvenBandi(guven: number): GuvenBandi {
  const yuzde = Math.round(guven * 1000) / 10;
  if (yuzde >= 90) return "yuksek";
  if (yuzde >= 70) return "orta";
  return "dusuk";
}

/** Bandın ekran adı (katalogdan). */
export function guvenBandiMetni(guven: number): string {
  const b = guvenBandi(guven);
  if (b === "yuksek") return i18n.t("ai.termal.guvenYuksek");
  if (b === "orta") return i18n.t("ai.termal.guvenOrta");
  return i18n.t("ai.termal.guvenDusuk");
}
