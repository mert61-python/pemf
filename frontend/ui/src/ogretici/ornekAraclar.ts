// Author: mertaygn, cglrgrkn
/**
 * ÖRNEK ARAÇLAR — bölümlerin örnek kart / örnek hasta üstündeki işlemleri (yalnız tanıtım deposu ve tanıtımın seçimi; gerçek karta ve kayda
 * dokunmaz). `Bolum.hazirla` (bölümün başlangıç sahnesi) ve `Adim.yap` ([Benim yerime yap] / telefonda [İleri] / kaldığı yerden sürdürme) kullanır.
 */
import type { SelectedPatient } from "@/context/AppNavContext";
import { tanitimDeposu } from "@/ogretici/tanitimKarti";
import { STM_BOBIN_SAYISI } from "@/services/bobinGorunurlugu";
import { secilenHasta } from "@/utils/hastaKimligi";
import type { SablonAyari } from "@/services/seansSablonlari";

export interface OrnekAraclari {
  /** Örnek kaydı ("Pamuk (örnek)", araştırmada "Fantom (örnek)") seç. */
  hastaSec(): void;
  /** Örnek hastayla 20 dakikalık örnek seans (sürüyorsa dokunmaz). */
  seansBaslat(): void;
  seansBitir(): void;
  /** Geçmiş'e bitmiş bir örnek seans (zaten varsa eklemez). */
  gecmisEkle(): void;
  hastaEkle(ad: string, tur: string): void;
  /** Kontrol › "Kayıtlı ayarım" listesine örnek ayar. */
  ayarKaydet(ad: string): void;
}

/** Manuel sekmesinin açılış değerleri. */
const ORNEK_AYAR: SablonAyari = {
  frequency: 100, duty: 25, phase: 0, duration_minutes: 20, coil_ids: Array.from({ length: STM_BOBIN_SAYISI }, (_, i) => i + 1),
  bobin_parametreleri: [], unipolar: null, baslatma_turu: "toplu",
};
const yolla = (yol: string, govde: unknown = {}) => void tanitimDeposu.yanitla("POST", yol, govde);

export function ornekAraclari(setSelectedPatient: (p: SelectedPatient | null) => void): OrnekAraclari {
  const ornek = () => tanitimDeposu.durum().hastalar.at(-1); // örnek hasta listenin EN ESKİSİ (sonradan eklenenler başa gelir)
  return {
    hastaSec() {
      const h = ornek();
      if (h) setSelectedPatient(secilenHasta(h));
    },
    seansBaslat() {
      if (tanitimDeposu.durum().seans) return;
      yolla("/session/start", { patient_name: ornek()?.name, mode: "Otomatik", frequency: 50, intensity: 1, duration_minutes: 20 });
    },
    seansBitir: () => yolla("/session/stop"),
    gecmisEkle: () => tanitimDeposu.ornekGecmisEkle(),
    hastaEkle: (ad, tur) => tanitimDeposu.ornekHastaEkle(ad, tur),
    ayarKaydet: (ad) => yolla("/seans-sablonlari", { ad, ayar: ORNEK_AYAR }),
  };
}
