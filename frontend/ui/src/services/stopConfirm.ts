// Author: mertaygn, cglrgrkn
/**
 * Durdurma yanıtı gerçekten TEYİT mi (Kontrol'ün Durdur'u + tanıtımda gerçeğe de giden durdurma — DA-33, ortak kural).
 *
 * Denetim 2. tur [1.1] (2026-08-20): "hata değil" ≠ "teyit". Backend, broker'a ulaşamayınca HTTP 200 + {status:"mqtt_unavailable"} döner (tek
 * bobin) ve /coil/batch ÜST SEVİYEDE HEP "success" deyip satır sonuçlarını `results[]` içinde taşır (stm_unavailable / mqtt_unavailable /
 * invalid). Eski yüklem (`status !== "error"`) ikisini de teyit sayıyordu → STOP hiçbir bobine ulaşmamışken uyarı HİÇ çıkmıyordu. Teyit yalnız
 * AÇIK "success"tir; batch'te satırlar da tek tek sayılır.
 * ⚠️ D1.98 · A-63: ESP BİLEREK kapalıyken (`PEMF_ESP_ENABLED` ayarsız) backend slot 8 için `devre_disi` döner — komut yayınlanmadı (denendi),
 * alarm SEBEBİ değildir (her başarılı Durdur sahte "HÂLÂ ÇALIŞIYOR" alarmı veriyordu). ESP AÇIKKEN başarısız yayın `mqtt_unavailable` → alarm KALIR.
 * `/session/stop` açık seans yokken "ok" döner (bobinlere STOP yine gider); teyitsiz bobinler `hardware_stop_unconfirmed` listesindedir.
 */
export type DurdurmaYaniti = { status?: string; results?: ({ status?: string } | null)[]; hardware_stop_unconfirmed?: number[] } | null;

const satirOnaylandi = (r: { status?: string } | null | undefined): boolean => !!r && (r.status === "success" || r.status === "devre_disi");

export const durdurmaOnaylandi = (r: DurdurmaYaniti): boolean =>
  (satirOnaylandi(r) || r?.status === "ok") && !r?.hardware_stop_unconfirmed?.length
  && (!Array.isArray(r?.results) || r.results.every(satirOnaylandi));
