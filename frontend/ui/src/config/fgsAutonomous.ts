// Author: mertaygn, cglrgrkn
/**
 * UX-029 (istem 136B G5-AI; LİSTE-243-TAMAM): yüz ağrısı (FGS) panelindeki "Otonom Biofeedback" anahtarı ve "Kuyruklu · Pro+ anlık"
 * rozeti bu sürümde İŞLEVSİZ — anahtar yalnız "onay akışı AI Pro'da" yönlendirme iletisini gösterir (sürüş D1.88 / A-19'dan beri
 * yalnız Kontrol → AI Pro onayıyla), rozet yalnız bilgi iletisi. Karar: işlevsizken GİZLİ. Kod PARK edildi (silinmedi): FGS otonom
 * akışı AI Pro mühür akışına bağlandığında bu bayrak açılır; park edilmiş davranışın testleri bayrağı jest.mock ile açar.
 */
export const FGS_OTONOM_DUGMELERI_GORUNUR = false;
