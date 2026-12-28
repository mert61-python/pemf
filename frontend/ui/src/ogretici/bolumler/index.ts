// Author: mertaygn, cglrgrkn
/**
 * BÖLÜM KAYDI — TEK NOKTA (INC-A-64 (1)). Her profil kendi dosyasından bir `kaydet…()` işlevi verir; `PemfApp` yüklenirken bir kez çağrılır.
 * Yeni bölüm dosyası buraya bir satırla bağlanır; bağlanmayan bölüm uygulamada hiç görünmez.
 */
import { kaydetArastirma } from "@/ogretici/bolumler/arastirma";
import { kaydetEvSahibi } from "@/ogretici/bolumler/evSahibi";
import { kaydetGosterim } from "@/ogretici/bolumler/gosterim";
import { kaydetVeteriner } from "@/ogretici/bolumler/veteriner";

export function bolumleriKaydet(): void {
  kaydetVeteriner();
  kaydetArastirma();
  kaydetEvSahibi();
  kaydetGosterim();
}
