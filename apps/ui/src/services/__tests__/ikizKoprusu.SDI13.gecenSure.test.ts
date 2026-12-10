/**
 * S-DI.13 (istem 110 R1) — ikize giden `pemf.ikiz.durum.seans.gecenSn` gönderim ANINDA geçen süredir (hep 0 DEĞİL).
 *
 * KUSUR (DI4 canlı testi, seanslı 209 / 209 iletide 0): köprü sunucunun `activeTreatment.elapsedSec`'ini aynen geçiriyordu; o alan
 * sunucuda yalnız başlat / durdur'da yazılıyordu ve arayüzün anlık görüntüsü seans boyunca yenilenmiyordu. Sunucu artık
 * `baslangicEpoch` (yalnız-ek) verir; köprü 2 Hz iletide geçen süreyi ondan hesaplar (0 … seans süresi). Alan yoksa (eski sunucu)
 * eskisi gibi `elapsedSec`.
 */
import { durumIletisi } from "@/services/ikizKoprusu";

const anlik = (at: Record<string, unknown>) => ({ stm: "online", coils: [], activeTreatment: at });

it("KRITIK: baslangicEpoch varken geçen süre gönderim anından hesaplanır (sunucu elapsedSec'i bayat 0 olsa bile)", () => {
  const d = durumIletisi(anlik({ isActive: true, mode: "Manuel", durationSec: 1200, elapsedSec: 0, baslangicEpoch: 1000 }), 1065.7);
  expect(d.seans).toEqual({ tur: "Manuel", sureSn: 1200, gecenSn: 65 });
});

it("KRITIK: geçen süre seans süresini AŞMAZ ve saat geride kalırsa negatif olmaz", () => {
  expect((durumIletisi(anlik({ isActive: true, mode: "M", durationSec: 60, baslangicEpoch: 1000 }), 2000).seans as any).gecenSn).toBe(60);
  expect((durumIletisi(anlik({ isActive: true, mode: "M", durationSec: 60, baslangicEpoch: 1000 }), 990).seans as any).gecenSn).toBe(0);
  // süresi bilinmeyen seansta üst sınır yok
  expect((durumIletisi(anlik({ isActive: true, mode: "M", baslangicEpoch: 1000 }), 1500).seans as any).gecenSn).toBe(500);
});

it("KARŞIT: baslangicEpoch yoksa / geçersizse sunucunun elapsedSec'i (eski sunucu) · seans yoksa null", () => {
  expect((durumIletisi(anlik({ isActive: true, mode: "M", durationSec: 60, elapsedSec: 12 }), 5000).seans as any).gecenSn).toBe(12);
  expect((durumIletisi(anlik({ isActive: true, mode: "M", elapsedSec: 7, baslangicEpoch: null }), 5000).seans as any).gecenSn).toBe(7);
  expect((durumIletisi(anlik({ isActive: true, mode: "M", elapsedSec: 7, baslangicEpoch: Number.NaN }), 5000).seans as any).gecenSn).toBe(7);
  expect(durumIletisi(anlik({ isActive: false, baslangicEpoch: 1000 }), 5000).seans).toBeNull();
});
