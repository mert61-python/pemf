// Author: mertaygn, cglrgrkn
/**
 * BÖLÜM KAYDI — TEK NOKTA (INC-A-64 (1)). Her profil kendi dosyasından bir `kaydet…()` işlevi verir; `PemfApp` yüklenirken bir kez çağrılır.
 * Araştırma + ev sahibi + Gösterim (E:G8.3) dosyaları birleşince buraya birer satır eklenir.
 */
import { kaydetArastirma } from "@/tutorial/sections/research";
import { kaydetEvSahibi } from "@/tutorial/sections/petOwner";
import { kaydetGosterim } from "@/tutorial/sections/demo";
import { kaydetVeteriner } from "@/tutorial/sections/vet";

export function bolumleriKaydet(): void {
  kaydetVeteriner();
  kaydetArastirma();
  kaydetEvSahibi();
  kaydetGosterim();
}
