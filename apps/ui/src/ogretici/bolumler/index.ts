// Author: mertaygn, cglrgrkn
/**
 * BÖLÜM KAYDI — TEK NOKTA (INC-A-64 (1)). Her profil kendi dosyasından bir `kaydet…()` işlevi verir; `PemfApp` yüklenirken bir kez çağrılır.
 * Araştırma + ev sahibi + Gösterim (E:G8.3) dosyaları birleşince buraya birer satır eklenir.
 */
import { kaydetVeteriner } from "@/ogretici/bolumler/veteriner";

export function bolumleriKaydet(): void {
  kaydetVeteriner();
}
