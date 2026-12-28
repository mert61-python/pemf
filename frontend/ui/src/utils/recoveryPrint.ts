// Author: mertaygn, cglrgrkn
/**
 * GY-B1 (Y337 · istem 61 5b) — kurtarma kodunu YAZDIR: tarayıcının baskı penceresi yalnız kod + talimatı basar (sayfanın geri kalanı —
 * hasta listesi vb. — baskıda GİZLENİR). Baskı penceresinde "PDF olarak kaydet" de seçilebilir. Yalnız web (cihazın kendi ekranı:
 * başlatıcının WebView2 penceresi / tarayıcı); yerel (telefon) uygulamada kod zaten gösterilmez → hiçbir şey yapmaz.
 * Baskı sonrası eklenen düğümler HEMEN kaldırılır (kod DOM'da kalmaz).
 */
const BASKI_KIMLIGI = "pemf-kurtarma-baski";

export function kurtarmaKodunuYazdir(kod: string, baslik: string, talimat: string): boolean {
  if (typeof document === "undefined" || typeof window === "undefined" || typeof window.print !== "function") return false;
  const kutu = document.createElement("div");
  kutu.id = BASKI_KIMLIGI;
  for (const [etiket, metin] of [["h1", baslik], ["pre", kod], ["p", talimat]] as const) {
    const el = document.createElement(etiket);
    el.textContent = metin;
    kutu.appendChild(el);
  }
  const stil = document.createElement("style");
  stil.textContent =
    `@media print { body > *:not(#${BASKI_KIMLIGI}) { display: none !important; } #${BASKI_KIMLIGI} pre { font-size: 20pt; } }` +
    ` @media screen { #${BASKI_KIMLIGI} { display: none; } }`;
  document.body.appendChild(stil);
  document.body.appendChild(kutu);
  try {
    window.print();
  } finally {
    kutu.remove();
    stil.remove();
  }
  return true;
}
