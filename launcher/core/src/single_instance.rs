// Author: mertaygn, cglrgrkn
//! TEK PENCERE (DC-01 · INC-C-36): aynı kurulum kökü için ikinci başlatıcı açılınca ÖNCEKİ pencere öne gelir, ikincisi çıkar.
//!
//! Neden: güncelleme / Onar sürerken açılan ikinci pencere aynı kurulumu görüp kendi kararlarını veriyordu (yarım takası "kurtarma",
//! ikinci arka uç). Kurulum kilidi asıl kapıdır; bu modül kullanıcıyı işin yapıldığı pencereye götürür.
//!
//! ⚠️ FAIL-OPEN: önceki pencere süre içinde YANIT vermezse (donmuş, kapanıyor) ikincisi NORMAL açılır — tıbbi cihazın başlatıcısı, asılı
//! kalmış bir süreç yüzünden açılamaz hâle gelmez. Yanıt, pencereyi gerçekten öne getiren arayüz iş parçacığından gelir.
//!
//! İki adlı Windows olayı (oturum kapsamı `Local\`, ad = kök özeti): `goster` (ikinci → ilk) ve `tamam` (ilk → ikinci). Yeni crate yok.

use std::path::Path;
use std::time::Duration;

/// Açılışın sonucu.
#[derive(Debug)]
pub enum Acilis {
    /// Önceki pencere öne getirildi → bu süreç çıkar.
    OncekiGosterildi,
    /// Normal açılış. `Some` = sonraki açılışları bu süreç dinler (`None`: olay kurulamadı / Windows dışı).
    Normal(Option<Dinleyici>),
}

/// İlk pencerenin dinleyicisi (`bekle` → pencereyi öne getir → `onayla`).
#[derive(Debug)]
pub struct Dinleyici {
    #[cfg(windows)]
    goster: std::os::windows::io::OwnedHandle,
    #[cfg(windows)]
    tamam: std::os::windows::io::OwnedHandle,
}

/// Yanıt bekleme süresi — pencereyi öne getirmek anlıktır; donmuş pencere kullanıcıyı bundan uzun bekletmesin.
pub const YANIT_AZAMI: Duration = Duration::from_secs(3);

#[cfg(windows)]
mod win {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, WAIT_OBJECT_0};
    use windows_sys::Win32::System::Threading::{CreateEventW, ResetEvent, SetEvent, WaitForSingleObject};

    /// Adlı, kendiliğinden sıfırlanan olay; `(tutamaç, önceden var mıydı)`. Kurulamazsa `None` (fail-open).
    pub fn olay(ad: &str) -> Option<(OwnedHandle, bool)> {
        let ad: Vec<u16> = ad.encode_utf16().chain(Some(0)).collect();
        // SAFETY: `ad` NUL ile biter ve çağrı boyunca yaşar; dönen tutamaç (null değilse) yalnız `OwnedHandle`a devredilir.
        unsafe {
            let h = CreateEventW(std::ptr::null(), 0, 0, ad.as_ptr());
            let vardi = GetLastError() == ERROR_ALREADY_EXISTS;
            (!h.is_null()).then(|| (OwnedHandle::from_raw_handle(h), vardi))
        }
    }
    pub fn isaretle(h: &OwnedHandle) {
        // SAFETY: tutamaç `OwnedHandle` ödünç olduğu sürece geçerli.
        unsafe { SetEvent(h.as_raw_handle()) };
    }
    pub fn sifirla(h: &OwnedHandle) {
        // SAFETY: yukarıdakiyle aynı.
        unsafe { ResetEvent(h.as_raw_handle()) };
    }
    /// `ms` içinde işaretlendi mi (`u32::MAX` = süresiz).
    pub fn bekle(h: &OwnedHandle, ms: u32) -> bool {
        // SAFETY: yukarıdakiyle aynı.
        unsafe { WaitForSingleObject(h.as_raw_handle(), ms) == WAIT_OBJECT_0 }
    }
}

#[cfg(windows)]
impl Dinleyici {
    /// Bir sonraki açılışı bekle (süresiz; süreç bitince iş parçacığı da biter).
    pub fn bekle(&self) -> bool {
        win::bekle(&self.goster, u32::MAX)
    }
    /// Pencere öne getirildi — ikinci süreç çıkabilir. Pencere gösterilemediyse ÇAĞRILMAZ (ikincisi normal açılır).
    pub fn onayla(&self) {
        win::isaretle(&self.tamam);
    }
}

#[cfg(not(windows))]
impl Dinleyici {
    pub fn bekle(&self) -> bool {
        false
    }
    pub fn onayla(&self) {}
}

/// Açılışta BİR kez: bu kök için önceki pencere varsa öne getirt ve yanıtını `azami` bekle.
#[cfg(windows)]
pub fn acilis(install_root: &Path, azami: Duration) -> Acilis {
    let kok = crate::install::kok_ozeti(install_root);
    let (Some((goster, vardi)), Some((tamam, _))) =
        (win::olay(&format!(r"Local\pemf-baslatici-goster-{kok}")), win::olay(&format!(r"Local\pemf-baslatici-tamam-{kok}")))
    else {
        return Acilis::Normal(None);
    };
    if vardi {
        win::sifirla(&tamam); // önceki turun GEÇ kalmış yanıtı bu açılışın yanıtı sanılmasın
        win::isaretle(&goster);
        if win::bekle(&tamam, azami.as_millis() as u32) {
            return Acilis::OncekiGosterildi;
        }
    }
    Acilis::Normal(Some(Dinleyici { goster, tamam }))
}

#[cfg(not(windows))]
pub fn acilis(_install_root: &Path, _azami: Duration) -> Acilis {
    Acilis::Normal(None)
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    const KISA: Duration = Duration::from_millis(300);

    fn dinleyici(a: Acilis) -> Dinleyici {
        let Acilis::Normal(Some(d)) = a else { panic!("normal açılış beklenirdi: {a:?}") };
        d
    }

    /// Olay kurulamazsa (ad başka tür bir nesnede: burada mutex) başlatıcı yine NORMAL açılır, yalnız dinleyicisi olmaz (fail-open).
    #[test]
    fn DC01_olay_KURULAMAZSA_baslatici_yine_acilir() {
        use std::os::windows::io::{FromRawHandle, OwnedHandle};
        let d = tempfile::tempdir().unwrap();
        for tur in ["goster", "tamam"] {
            let ad = format!(r"Local\pemf-baslatici-{tur}-{}", crate::install::kok_ozeti(d.path()));
            let ad: Vec<u16> = ad.encode_utf16().chain(Some(0)).collect();
            // SAFETY: `ad` NUL ile biter; dönen tutamaç yalnız `OwnedHandle`a devredilir (null değil: aşağıda ölçülür).
            let h = unsafe { windows_sys::Win32::System::Threading::CreateMutexW(std::ptr::null(), 0, ad.as_ptr()) };
            assert!(!h.is_null(), "ÖN KOŞUL: mutex kurulamadı");
            // SAFETY: yukarıda null olmadığı ölçüldü; tek sahibi bu değer.
            let _tut = unsafe { OwnedHandle::from_raw_handle(h) };
            assert!(matches!(acilis(d.path(), KISA), Acilis::Normal(None)), "{tur}");
        }
        dinleyici(acilis(d.path(), KISA));
    }

    /// DC-01: ilk açılış normal; pencere AYAKTAYKEN ikinci açılış onu öne getirtir ve çıkar; başka kökün penceresi karışmaz.
    #[test]
    fn KRITIK_DC01_ikinci_acilis_ONCEKI_pencereyi_gosterir_ve_cikar() {
        let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let ilk = std::sync::Arc::new(dinleyici(acilis(a.path(), KISA)));
        let (ilk2, sayac) = (ilk.clone(), std::sync::Arc::new(std::sync::atomic::AtomicU32::new(0)));
        let s2 = sayac.clone();
        std::thread::spawn(move || {
            while ilk2.bekle() {
                s2.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                ilk2.onayla();
            }
        });
        for beklenen in 1..=2 {
            assert!(matches!(acilis(a.path(), Duration::from_secs(10)), Acilis::OncekiGosterildi), "{beklenen}. açılış");
            assert_eq!(sayac.load(std::sync::atomic::Ordering::SeqCst), beklenen, "önceki pencere öne getirilmedi");
        }
        dinleyici(acilis(b.path(), KISA));
        assert_eq!(sayac.load(std::sync::atomic::Ordering::SeqCst), 2, "başka kökün açılışı bu pencereyi öne getirdi");
    }

    /// Önceki pencere yanıtsız (donmuş / kapanıyor) → ikinci başlatıcı NORMAL açılır; GEÇ gelen yanıt sonraki açılışı kandırmaz.
    #[test]
    fn KRITIK_DC01_YANITSIZ_onceki_pencere_baslaticiyi_ENGELLEMEZ() {
        let d = tempfile::tempdir().unwrap();
        let donmus = dinleyici(acilis(d.path(), KISA));
        let bas = std::time::Instant::now();
        let ikinci = dinleyici(acilis(d.path(), KISA));
        assert!(bas.elapsed() >= Duration::from_millis(250), "yanıt hiç beklenmedi");
        donmus.onayla(); // geç yanıt: olay işaretli kaldı
        dinleyici(acilis(d.path(), KISA));
        drop((donmus, ikinci));
        // hepsi kapandı → olaylar silindi; yeni açılış beklemeden ilk olur
        let bas = std::time::Instant::now();
        dinleyici(acilis(d.path(), Duration::from_secs(30)));
        assert!(bas.elapsed() < Duration::from_secs(5), "kapanmış pencerenin yanıtı beklendi");
    }
}
