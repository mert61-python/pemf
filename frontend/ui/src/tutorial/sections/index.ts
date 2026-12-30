// Author: mertaygn, cglrgrkn
/**
 * BÖLÜM KAYDI — TEK NOKTA (INC-A-64 (1)). Her profil kendi dosyasından bir `kaydet…()` işlevi verir; `PemfApp` yüklenirken bir kez çağrılır.
 * Yeni bölüm dosyası buraya bir satırla bağlanır; bağlanmayan bölüm uygulamada hiç görünmez.
 */
import { kaydetArastirma } from "@/tutorial/sections/research";
import { kaydetEvSahibi } from "@/tutorial/sections/petOwner";
import { kaydetGosterim } from "@/tutorial/sections/demo";
import { registerSimulation } from "@/tutorial/sections/simulation";
import { kaydetVeteriner } from "@/tutorial/sections/vet";

export function bolumleriKaydet(): void {
  kaydetVeteriner();
  kaydetArastirma();
  registerSimulation(); // iki profilin de son bölümü
  kaydetEvSahibi();
  kaydetGosterim();
}
