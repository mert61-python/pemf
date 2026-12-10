// Author: mertaygn, cglrgrkn
//! DİSK ALANI — kurulum yarıda ölmesin (2026-08-09 denetimi, Tier 1).
//!
//! ARIZA
//! -----
//! Kurulum yolunda HİÇBİR yerde boş alan kontrolü yoktu ve önbellekteki TAMAMLANMIŞ paketler
//! hiç temizlenmiyordu (yalnız `.part` dosyaları, o da yalnız İPTAL'de). LattePanda'nın eMMC'sinde
//! ölçülen tablo: ~4,8 GB kalıcı önbellek birikiyor, kurulum 1,2 GB indirdikten SONRA
//! `os error 112` (yeterli disk alanı yok) ile ölüyor.
//!
//! Kullanıcı açısından en kötü kısmı şu: hata İNDİRME BİTTİKTEN SONRA, açma aşamasında geliyor.
//! Yani klinik 20 dakika bekliyor, sonra anlaşılmayan bir hata alıyor ve tekrar deniyor —
//! her denemede önbellek biraz daha şişiyor.
//!
//! ÇÖZÜM
//! -----
//!   1) `bos_alan` — platformun gerçek boş alanını sorar.
//!   2) `gereken_alan` — indirilecek + açılacak baytları hesaplar (paketler ZIP_STORED, yani
//!      açılmış boyut ≈ zip boyutu).
//!   3) `yeterli_alan_var_mi` — ÖNCEDEN karar verir; yetmezse indirmeye HİÇ başlanmaz.
//!   4) `olu_onbellek_temizle` — manifest'te ARTIK GEÇMEYEN paketleri siler (eski sürümlerin
//!      1,2 GB'lık kalıntıları). Yer açmanın en ucuz yolu budur.
//!
//! ⚠️ BOŞ ALAN OKUNAMAZSA ENGELLEME. Ölçemediğimiz bir platformda/dosya sisteminde kurulumu
//! reddetmek, gerçek bir sorunu olmayan kullanıcıyı kilitler. Bilinmiyorsa devam edilir; kontrol
//! bir KOLAYLIKtır, güvenlik kapısı değil.

use std::path::{Path, PathBuf};

/// Açma sırasında geçici olarak ihtiyaç duyulan pay (%). Paketler ZIP_STORED olduğundan açılmış
/// boyut ≈ zip boyutu; pay, dosya sistemi ek yükü ve eş zamanlı günlük/geçici dosyalar içindir.
const PAY_YUZDE: u64 = 10;

/// Verilen yolun bulunduğu birimdeki boş bayt. Ölçülemezse `None` (çağıran ENGELLEMEZ).
pub fn bos_alan(yol: &Path) -> Option<u64> {
    bos_ve_toplam(yol).map(|(bos, _)| bos)
}

/// DK (istem 61) madde 3: birimin (boş, toplam) baytı — önbellek zip saklama kuralı boş alanı ORANLA da ölçer.
/// Ölçülemezse `None` (çağıran zip'leri TUTAR — bilinmeyen diskte silme yok).
#[cfg(windows)]
pub fn bos_ve_toplam(yol: &Path) -> Option<(u64, u64)> {
    use std::os::windows::ffi::OsStrExt;
    // Yol henüz yoksa en yakın VAR OLAN atasını sor — kurulum kökü ilk kurulumda yoktur.
    let hedef = mevcut_ata(yol)?;
    let mut geniş: Vec<u16> = hedef.as_os_str().encode_wide().collect();
    geniş.push(0);
    let mut serbest: u64 = 0;
    let mut toplam: u64 = 0;
    let ok = unsafe {
        windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
            geniş.as_ptr(),
            &mut serbest,
            &mut toplam,
            std::ptr::null_mut(),
        )
    };
    if ok == 0 { None } else { Some((serbest, toplam)) }
}

#[cfg(not(windows))]
pub fn bos_ve_toplam(yol: &Path) -> Option<(u64, u64)> {
    use std::os::unix::ffi::OsStrExt;
    let hedef = mevcut_ata(yol)?;
    let mut c_yol: Vec<u8> = hedef.as_os_str().as_bytes().to_vec();
    c_yol.push(0);
    // SAFETY: `c_yol` NUL-sonlu; `st` çağrıdan önce sıfırlanır.
    unsafe {
        let mut st: libc::statvfs = std::mem::zeroed();
        if libc::statvfs(c_yol.as_ptr() as *const libc::c_char, &mut st) != 0 {
            return None;
        }
        // Ayrıcalıksız kullanıcıya AÇIK olan blok sayısı (`bavail`), toplam boş (`bfree`) değil.
        Some((
            (st.f_bavail as u64).saturating_mul(st.f_frsize as u64),
            (st.f_blocks as u64).saturating_mul(st.f_frsize as u64),
        ))
    }
}

/// DK madde 3: önbellek zip saklama EŞİĞİ — kurulum birimindeki boş alan (zip'ler sayılmadan) bunun ALTINDAYSA kurulu
/// paketlerin zip'leri silinir; üstündeyse internetsiz onarım için TUTULUR. Tek sabit (koordinatör önerisi; sahip değiştirebilir).
pub const ZIP_SAKLAMA_ESIK_BAYT: u64 = 20 * 1024 * 1024 * 1024;
/// … ya da boş alan birimin bu yüzdesinin altındaysa (küçük eMMC'de 20 GB'ın kendisi diskin yarısı olabilir — oran da bakılır).
pub const ZIP_SAKLAMA_ESIK_YUZDE: u64 = 15;

/// Saklama kuralı: `true` = zip'leri SİL (yer dar), `false` = TUT. Ölçülemeyen alan (`None`) → TUT.
pub fn zip_silinmeli_mi(olcum: Option<(u64, u64)>) -> bool {
    match olcum {
        Some((bos, toplam)) => bos < ZIP_SAKLAMA_ESIK_BAYT || (bos as u128) * 100 < (toplam as u128) * ZIP_SAKLAMA_ESIK_YUZDE as u128,
        None => false,
    }
}

/// Yol yoksa yukarı doğru VAR OLAN ilk atayı bul (ilk kurulumda kök henüz yaratılmamıştır).
fn mevcut_ata(yol: &Path) -> Option<PathBuf> {
    let mut p = yol;
    loop {
        if p.exists() {
            return Some(p.to_path_buf());
        }
        p = p.parent()?;
    }
}

/// Bu paketleri indirip açmak için gereken bayt.
///
/// `indirilecek`: önbellekte OLMAYAN paketlerin boyutları (indirme + sonra açma → 2×).
/// `acilacak`: önbellekte ZATEN olan ama açılacak paketlerin boyutları (yalnız açma → 1×).
pub fn gereken_alan(indirilecek: &[u64], acilacak: &[u64]) -> u64 {
    let ham: u64 = indirilecek.iter().copied().map(|b| b.saturating_mul(2)).sum::<u64>()
        + acilacak.iter().copied().sum::<u64>();
    ham.saturating_add(ham / 100 * PAY_YUZDE)
}

/// Yeterli alan var mı? `Ok(())` ya da (gereken, mevcut). Ölçülemezse DAİMA `Ok(())`.
pub fn yeterli_alan_var_mi(hedef: &Path, gereken: u64) -> Result<(), (u64, u64)> {
    match bos_alan(hedef) {
        Some(bos) if bos < gereken => Err((gereken, bos)),
        _ => Ok(()),
    }
}

/// Bayt → insan-okur (hata mesajı kullanıcıya gösterilir).
pub fn insan_okur(bayt: u64) -> String {
    const GB: u64 = 1024 * 1024 * 1024;
    const MB: u64 = 1024 * 1024;
    if bayt >= GB {
        format!("{:.1} GB", bayt as f64 / GB as f64)
    } else {
        format!("{} MB", bayt / MB)
    }
}

/// Manifest'te ARTIK GEÇMEYEN önbellek dosyalarını sil; silinen bayt sayısını döner.
///
/// ⚠️ `korunacak` HÂLÂ GEÇERLİ paketlerin dosya adlarıdır. Liste BOŞSA hiçbir şey silinmez:
/// boş liste "hiçbiri geçerli değil" değil, "bilmiyoruz" demektir — yanlış yorumlarsak
/// kullanıcının yeni indirdiği 1,2 GB'ı silip yeniden indirtiriz.
pub fn olu_onbellek_temizle(cache: &Path, korunacak: &[String]) -> u64 {
    olu_onbellek_adaylari(cache, korunacak)
        .into_iter()
        .filter(|(yol, _)| std::fs::remove_file(yol).is_ok())
        .fold(0u64, |t, (_, boyut)| t.saturating_add(boyut))
}

/// İstem 110 R1 (DK, tezgâh 09-12): `olu_onbellek_temizle`in SİLECEĞİ toplam bayt — KURU hesap (hiçbir şey silinmez). Aynı aday kuralı.
pub fn olu_onbellek_boyutu(cache: &Path, korunacak: &[String]) -> u64 {
    olu_onbellek_adaylari(cache, korunacak).iter().fold(0u64, |t, (_, boyut)| t.saturating_add(*boyut))
}

/// Ölü önbellek adayları (yol, bayt) — temizlik ve kuru hesap AYNI kuralı kullanır. Liste BOŞSA aday yok ("bilmiyoruz").
fn olu_onbellek_adaylari(cache: &Path, korunacak: &[String]) -> Vec<(std::path::PathBuf, u64)> {
    if korunacak.is_empty() {
        return Vec::new();
    }
    let Ok(girdiler) = std::fs::read_dir(cache) else { return Vec::new() };
    let mut adaylar = Vec::new();
    for e in girdiler.flatten() {
        let yol = e.path();
        if !yol.is_file() {
            continue;
        }
        let Some(ad) = yol.file_name().and_then(|s| s.to_str()) else { continue };
        // `.part` dosyaları YARIM indirmelerdir; sürdürülebilir olduklarından burada silinmez
        // (İptal'de `clear_partials` siler). Onları burada silmek, kopan bir indirmenin
        // baştan başlamasına yol açardı.
        if ad.ends_with(".part") || korunacak.iter().any(|k| k == ad) {
            continue;
        }
        let boyut = e.metadata().map(|m| m.len()).unwrap_or(0);
        adaylar.push((yol, boyut));
    }
    adaylar
}

#[cfg(test)]
mod tests {
    use super::*;

    /// CY2 (istem 70): SİLİNEMEYEN ölü önbellek dosyası (başka bir süreç paylaşımsız açık tutuyor — Windows'ta silme reddedilir)
    /// temizlenmiş SAYILMAZ, yerinde kalır (else'siz `if`in örtük kolu).
    #[cfg(windows)]
    #[test]
    fn cy2_silinemeyen_olu_dosya_SAYILMAZ() {
        use std::os::windows::fs::OpenOptionsExt as _;
        let d = tempfile::tempdir().unwrap();
        let kilitli = d.path().join("eski_kilitli.zip");
        std::fs::write(&kilitli, b"12345").unwrap();
        let tutamac = std::fs::OpenOptions::new().read(true).share_mode(0).open(&kilitli).unwrap();
        let silinen = olu_onbellek_temizle(d.path(), &["gecerli.zip".to_string()]);
        let kaldi = kilitli.exists();
        drop(tutamac);
        assert_eq!(silinen, 0, "silinemeyen dosya silinmiş sayıldı");
        assert!(kaldi);
    }

    #[test]
    fn bos_alan_gercek_bir_deger_doner() {
        let d = tempfile::tempdir().unwrap();
        let b = bos_alan(d.path()).expect("bu platformda bos alan okunabilmeli");
        assert!(b > 0, "bos alan 0 olamaz");
    }

    #[test]
    #[allow(non_snake_case)]
    fn DK3_bos_ve_toplam_tutarli() {
        let d = tempfile::tempdir().unwrap();
        let (bos, toplam) = bos_ve_toplam(d.path()).expect("bu platformda alan okunabilmeli");
        assert!(toplam > 0 && bos <= toplam, "boş {bos} > toplam {toplam}");
        assert!(bos_ve_toplam(Path::new("\0gecersiz")).is_none());
    }

    /// DK madde 3: eşik kuralı — 20 GB ve %15 İKİ sınır (biri yeter), ölçülemeyen alan TUTAR. Sınırlar tam değerde sınanır.
    #[test]
    #[allow(non_snake_case)]
    fn DK3_zip_saklama_esigi_iki_sinir_ve_olculemeyen_TUTAR() {
        let gb = 1024u64 * 1024 * 1024;
        let t = 1000 * gb; // büyük disk: oran sınırı 150 GB
        assert!(zip_silinmeli_mi(Some((19 * gb, t))), "20 GB altı silinmedi");
        assert!(zip_silinmeli_mi(Some((149 * gb, t))), "%15 altı silinmedi");
        assert!(!zip_silinmeli_mi(Some((150 * gb, t))), "tam %15'te silindi (sınır dahil değil)");
        let k = 100 * gb; // küçük disk: oran sınırı 15 GB < 20 GB → mutlak sınır belirler
        assert!(zip_silinmeli_mi(Some((ZIP_SAKLAMA_ESIK_BAYT - 1, k))));
        assert!(!zip_silinmeli_mi(Some((ZIP_SAKLAMA_ESIK_BAYT, k))), "tam 20 GB'ta silindi (sınır dahil değil)");
        assert!(!zip_silinmeli_mi(None), "ölçülemeyen diskte silindi");
        assert_eq!((ZIP_SAKLAMA_ESIK_BAYT, ZIP_SAKLAMA_ESIK_YUZDE), (20 * gb, 15), "eşik sabiti değişti — sahip kararıyla güncelle");
    }

    #[test]
    fn olmayan_yol_icin_ATASINA_bakar() {
        // İlk kurulumda kurulum kökü HENÜZ YOKTUR; kontrol o yüzden çökmemeli.
        let d = tempfile::tempdir().unwrap();
        let derin = d.path().join("a").join("b").join("c");
        assert!(bos_alan(&derin).is_some(), "olmayan yol icin ata aranmadi");
    }

    #[test]
    fn gereken_alan_indirmeyi_IKI_KEZ_sayar() {
        // İndirilecek paket önce diske yazılır, SONRA açılır → aynı baytlar iki kez yer kaplar.
        let g = gereken_alan(&[1000], &[]);
        assert!(g >= 2000, "indirme+acma iki kez sayilmadi: {g}");
        // Önbellekte olan yalnız açılır.
        assert!(gereken_alan(&[], &[1000]) < g);
    }

    #[test]
    fn pay_eklenir() {
        assert!(gereken_alan(&[], &[1000]) > 1000, "dosya sistemi payi eklenmedi");
    }

    #[test]
    fn olculemeyen_alan_ENGELLEMEZ() {
        // Fail-open sözleşmesi: ölçemediğimiz bir dosya sisteminde kurulumu reddetmeyiz.
        assert!(yeterli_alan_var_mi(Path::new("\0gecersiz"), u64::MAX).is_ok());
    }

    #[test]
    fn yetersiz_alan_YAKALANIR() {
        let d = tempfile::tempdir().unwrap();
        let r = yeterli_alan_var_mi(d.path(), u64::MAX / 2);
        assert!(r.is_err(), "imkansiz boyut icin bile 'yeterli' dendi");
        let (gereken, mevcut) = r.unwrap_err();
        assert!(gereken > mevcut);
    }

    #[test]
    fn olu_onbellek_SILINIR_gecerli_KORUNUR() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("base-app.zip"), vec![0u8; 100]).unwrap();
        std::fs::write(d.path().join("ESKI-base-app.zip"), vec![0u8; 500]).unwrap();

        let silinen = olu_onbellek_temizle(d.path(), &["base-app.zip".to_string()]);
        assert_eq!(silinen, 500);
        assert!(d.path().join("base-app.zip").exists(), "gecerli paket silindi");
        assert!(!d.path().join("ESKI-base-app.zip").exists(), "olu paket silinmedi");
    }

    #[test]
    fn part_dosyalari_KORUNUR() {
        // Yarım indirmeler Range ile sürdürülebilir; silmek kopan indirmeyi baştan başlatırdı.
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("yarim.part"), vec![0u8; 50]).unwrap();
        olu_onbellek_temizle(d.path(), &["baska.zip".to_string()]);
        assert!(d.path().join("yarim.part").exists(), "yarim indirme silindi");
    }

    #[test]
    fn KORUNACAK_BOSSA_hicbir_sey_silinmez() {
        // Boş liste "hiçbiri geçerli değil" DEĞİL, "bilmiyoruz" demektir. Yanlış yorumlanırsa
        // kullanıcının yeni indirdiği 1,2 GB silinir ve yeniden indirilir.
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("base.zip"), vec![0u8; 100]).unwrap();
        assert_eq!(olu_onbellek_temizle(d.path(), &[]), 0);
        assert!(d.path().join("base.zip").exists());
    }

    /// KP-4 A4: önbellekteki ALT DİZİN (ör. elle bırakılmış klasör) ölü paket sayılıp silinmez; yalnız dosyalara bakılır.
    #[test]
    fn KRITIK_KP4_onbellekteki_ALT_DIZINE_dokunulmaz() {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("eski.zip")).unwrap(); // adı paket gibi olsa da DİZİN
        std::fs::write(d.path().join("eski.zip").join("icerik"), b"x").unwrap();
        std::fs::write(d.path().join("olu.zip"), b"y").unwrap();
        let silinen = olu_onbellek_temizle(d.path(), &["base.zip".to_string()]);
        assert!(d.path().join("eski.zip").join("icerik").exists(), "önbellekteki dizin silindi");
        assert!(!d.path().join("olu.zip").exists(), "ölü paket silinmedi");
        assert!(silinen >= 1);
    }
}
