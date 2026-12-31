// Author: mertaygn, cglrgrkn
/**
 * UYGULAMA İÇİ ONAY / UYARI PENCERESİ KÖPRÜSÜ — YH-A4 (Tezgâh-2 listesi 4, 13 Kasım 2026).
 *
 * ÖLÇÜLEN KUSUR: masaüstü uygulama penceresi (başlatıcının web görünümü) `platformConfirm` / `platformAlert`te tarayıcının YERLİ
 * `window.confirm` / `window.alert` penceresini açıyordu → başlıkta "127.0.0.1:8000 şunu diyor:" (EN "127.0.0.1:8000 says")
 * yazıyor, uygulamanın görünümünü ve dilini taşımıyordu (Sürüş Kipi, ACİL DURDUR mandalı "Sıfırla", hasta / kayıt silme …).
 *
 * Servis katmanı (apiClient) React hook'u kullanamaz → `toastBridge` deseni: `ApprovalDialogProvider` takılınca
 * `setOnayIsleyici` ile kaydolur; kayıtlı değilse (takılmadan önce / sağlayıcısız jest ağacı) `uygulamaIciOnay` null döner ve
 * çağıran ESKİ yerli pencereye düşer (onay sorusu hiçbir durumda sessizce "evet" sayılmaz).
 *
 * TELEFON UYGULAMASI (GK6 YENİ-A10, Y221): Android'in kendi penceresi (`Alert.alert`) açıkken ACİL DURDUR karartmanın altında ve basılamaz;
 * uygulama içi pencere kendi ACİL DURDUR çubuğunu çizer → soru ve uyarı orada da buradan geçer. iOS'ta sistem penceresi kalır: açık bir RN
 * Modal varken kökten ikincisi sunulamaz, soru hiç görünmezdi (iOS uygulaması yayımlanmıyor).
 */
import { Platform } from "react-native";

export type OnayTuru = "onay" | "uyari";

export interface OnayIstegi {
  baslik: string;
  govde: string;
  /** Onay düğmesinin etiketi (yalnız `onay` türü); verilmezse "Onayla". */
  onayEtiketi?: string;
  /** TG 3: geri alınamaz silme → onay düğmesi kırmızı. */
  tehlikeli?: boolean;
  tur: OnayTuru;
  /** Bobinler hâlâ sürüyor olabilir (durdurma doğrulanamadı, kart reddetti): sıraya girmez, açık sorunun önüne çıkar. */
  guvenlik?: boolean;
  /** Soru süren sürüşe dayanır («7 bobin çalışıyor, durdur ve devam et»): ACİL DURDUR'a basılınca, kilit takılınca ya da sürüş bitince
   *  vazgeçilmiş sayılıp kapanır (GK6 YENİ-A16). */
  seansaBagli?: boolean;
  /** Vazgeç düğmesinin etiketi; verilmezse "İptal". */
  vazgecEtiketi?: string;
  /** İkinci yol (ör. "Paylaş"): basılınca `sec` çağrılır, pencere vazgeçilmiş gibi kapanır. */
  ikinci?: { etiket: string; sec: () => void };
}

type Isleyici = (istek: OnayIstegi) => Promise<boolean>;

let _isleyici: Isleyici | null = null;

/** Dönen işlev yalnız BU kaydı siler: Android ekranı yeniden kurunca yeni kök, eskisi sökülmeden kaydolur (2.4.5). */
export function setOnayIsleyici(fn: Isleyici | null): () => void {
  _isleyici = fn;
  return () => { if (_isleyici === fn) _isleyici = null; };
}

let _seansSorulariniKapat: (() => void) | null = null;

export function setSeansSorusuKapatici(fn: (() => void) | null): () => void {
  _seansSorulariniKapat = fn;
  return () => { if (_seansSorulariniKapat === fn) _seansSorulariniKapat = null; };
}

/** ACİL DURDUR'a basıldı: süren sürüşe dayanan sorular vazgeçilmiş sayılır (yanıt beklenmez; sunucuya ulaşılamasa da soru kalkar). */
export function seansSorulariniKapat(): void {
  _seansSorulariniKapat?.();
}

/** Kayıtlı uygulama içi pencere varsa açar ve yanıtın sözünü döner (onay → true, vazgeç / kapat → false; uyarı kapanınca
 *  true); kayıtlı değilse ya da işleyici patlarsa null → çağıran yerli pencereye düşer. */
export function uygulamaIciOnay(istek: OnayIstegi): Promise<boolean> | null {
  if (!_isleyici || Platform.OS === "ios") return null;
  try {
    return _isleyici(istek);
  } catch {
    return null;
  }
}
