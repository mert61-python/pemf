// Author: mertaygn, cglrgrkn
//! Kısa süreli dosya kilidine dayanıklı klasör taşıma / silme (R244, 2.4.4 kurulum provası 30-12).
//!
//! Windows, içindeki TEK bir dosya başka süreçte açıkken klasörü taşımaz ve silmez ("Erişim engellendi"). Yeni açılan paketi virüs
//! tarayıcısı ve arama dizinleyicisi okur: provada güncellemenin klasör takası bu yüzden düştü, beş dakika sonra aynı klasör
//! taşınabiliyordu. Tek deneme bütün güncellemeyi düşürüyor, iki kez olursa döngü kırıcı otomatik kurulumu durduruyordu.
//!
//! YALNIZ kilit kodlarında yinelenir; başka her hata (yol yok, disk dolu, izin dışı) İLK denemede AYNEN döner.

use std::io;
use std::path::Path;
use std::time::Duration;

const ARALIK: Duration = Duration::from_millis(250);
const URUN_SURESI: Duration = Duration::from_secs(60);
/// Kalıcı kilidi SINAYAN testler her denemede ürün süresini beklemesin.
const SINAMA_SURESI: Duration = Duration::from_secs(3);

const fn deneme_sayisi(sure: Duration) -> u32 {
    (sure.as_millis() / ARALIK.as_millis()) as u32
}

const YINELEME: u32 = deneme_sayisi(if cfg!(debug_assertions) { SINAMA_SURESI } else { URUN_SURESI });

/// 5 = erişim engellendi · 32 = başka süreç kullanıyor · 33 = dosyanın bir bölümü kilitli. Aynı sayılar öteki sistemlerde başka anlama gelir.
fn gecici_kilit_mi(e: &io::Error) -> bool {
    cfg!(windows) && matches!(e.raw_os_error(), Some(5 | 32 | 33))
}

/// Bir işin TAMAMI için ortak bekleme payı: art arda yapılan taşımalar aynı süreyi paylaşır.
pub(crate) struct KilitBekleme {
    kalan: u32,
}

impl KilitBekleme {
    pub(crate) fn yeni() -> Self {
        Self { kalan: YINELEME }
    }

    fn dene(&mut self, mut islem: impl FnMut() -> io::Result<()>, mut uyu: impl FnMut(Duration)) -> io::Result<()> {
        loop {
            match islem() {
                Err(e) if self.kalan > 0 && gecici_kilit_mi(&e) => {
                    self.kalan -= 1;
                    uyu(ARALIK);
                }
                sonuc => return sonuc,
            }
        }
    }

    /// `fs::rename`, kilit geçene ya da pay bitene dek.
    pub(crate) fn rename(&mut self, kaynak: &Path, hedef: &Path) -> io::Result<()> {
        self.dene(|| std::fs::rename(kaynak, hedef), std::thread::sleep)
    }

    /// `fs::remove_dir_all`, kilit geçene ya da pay bitene dek.
    pub(crate) fn remove_dir_all(&mut self, yol: &Path) -> io::Result<()> {
        self.dene(|| std::fs::remove_dir_all(yol), std::thread::sleep)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `kodlar` sırayla döner, bitince başarı. Dönen: sonuç · deneme sayısı · toplam bekleme.
    fn kos(pay: &mut KilitBekleme, kodlar: &[i32]) -> (io::Result<()>, usize, Duration) {
        let (mut deneme, mut bekleme) = (0, Duration::ZERO);
        let sonuc = pay.dene(
            || {
                deneme += 1;
                kodlar.get(deneme - 1).map_or(Ok(()), |k| Err(io::Error::from_raw_os_error(*k)))
            },
            |d| bekleme += d,
        );
        (sonuc, deneme, bekleme)
    }

    #[test]
    fn urunde_60_saniye_beklenir() {
        assert_eq!(ARALIK * deneme_sayisi(URUN_SURESI), Duration::from_secs(60));
        assert_eq!(YINELEME, deneme_sayisi(if cfg!(debug_assertions) { SINAMA_SURESI } else { URUN_SURESI }), "yayın derlemesi ürün süresiyle bekler");
    }

    #[test]
    #[cfg(windows)]
    fn uc_kilit_kodunda_yinelenir_ve_kilit_gecince_BASARI_doner() {
        let (sonuc, deneme, bekleme) = kos(&mut KilitBekleme { kalan: 10 }, &[5, 32, 33]);
        assert!(sonuc.is_ok(), "{sonuc:?}");
        assert_eq!((deneme, bekleme), (4, ARALIK * 3));
    }

    #[test]
    #[cfg(windows)]
    fn kilit_hic_gecmezse_pay_bitince_OZGUN_hata_doner_ve_pay_ORTAKTIR() {
        let mut pay = KilitBekleme { kalan: 3 };
        let (sonuc, deneme, _) = kos(&mut pay, &[5]);
        assert!(sonuc.is_ok() && deneme == 2);
        let (sonuc, deneme, bekleme) = kos(&mut pay, &[32; 9]);
        assert_eq!(sonuc.unwrap_err().raw_os_error(), Some(32));
        assert_eq!((deneme, bekleme), (3, ARALIK * 2), "ikinci iş yalnız kalan payı kullanır");
    }

    /// 2 = dosya yok · 112 = disk dolu · 183 = zaten var: beklemek işe yaramaz.
    #[test]
    fn baska_hatada_BEKLEMEDEN_ilk_denemede_doner() {
        for kod in [2, 112, 183] {
            let (sonuc, deneme, bekleme) = kos(&mut KilitBekleme { kalan: 10 }, &[kod, kod]);
            assert_eq!(sonuc.unwrap_err().raw_os_error(), Some(kod));
            assert_eq!((deneme, bekleme), (1, Duration::ZERO), "kod {kod}");
        }
    }

    #[test]
    fn kilit_yoksa_tasir_ve_siler_kaynak_yoksa_NotFound() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("a"), d.path().join("b"));
        std::fs::create_dir_all(a.join("ic")).unwrap();
        let mut pay = KilitBekleme::yeni();
        pay.rename(&a, &b).unwrap();
        assert!(!a.exists() && b.join("ic").is_dir());
        pay.remove_dir_all(&b).unwrap();
        assert!(!b.exists());
        assert_eq!(pay.rename(&a, &b).unwrap_err().kind(), io::ErrorKind::NotFound);
        assert_eq!(pay.remove_dir_all(&a).unwrap_err().kind(), io::ErrorKind::NotFound);
        assert_eq!(pay.kalan, YINELEME, "beklenmedi");
    }
}
