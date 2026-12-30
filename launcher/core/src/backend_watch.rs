// Author: mertaygn, cglrgrkn
//! Arka uç bekçisinin durumu (2.4.5 #41).
//!
//! SAHA (30-12 denemesi, B07): arka uç çökünce başlatıcı süresiz "PEMF Vet çalışıyor" diyordu; düzelten tek yol programı kapatıp açmaktı ve
//! bunu kimse söylemiyordu. Artık başlatıcı KENDİ başlattığı süreci izler, beklenmedik kapanışta sınırlı sayıda ve artan beklemeyle yeniden
//! başlatır; olmazsa durumu dürüstçe söyler.
//!
//! "Beklenmedik" nasıl ayrılır: bilinçli HER durdurma (pencere kapanışı · güncelleme · Onar · profil · kaldırma) süreci öldürmeden ÖNCE
//! `AppState.proc`'tan alır. Süreç hâlâ oradayken bittiyse onu biz durdurmadık. Süren kurtarmayı da aynı akışlar `kes` ile bitirir (kuşak
//! artar; kurtarma her adımda kendi kuşağına bakar).
//!
//! Kurtarma bobin sürmez, seansı sürdürmez, ACİL DURDUR mandalına dokunmaz: yalnız süreci açar. Benimsenen (başlatıcının açmadığı) arka uç
//! kendiliğinden yeniden BAŞLATILMAZ — sahibi olan başlatıcı onu bilerek kapatmış olabilir; yalnız durduğu söylenir.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// Yeniden başlatma denemelerinden önceki beklemeler; sayısı deneme sınırıdır.
pub const BEKLEMELER: [Duration; 3] = [Duration::from_secs(1), Duration::from_secs(5), Duration::from_secs(15)];

/// Bu kadar ayakta kalan süreç sağlam sayılır: sonraki çöküş yeni bir olaydır, deneme hakkı baştan başlar. Kısa sürede yeniden çöken süreç
/// hakkını TÜKETİR (açılıp çöken program sonsuza dek açılıp kapanmaz).
pub const SAGLAM_SURE: Duration = Duration::from_secs(600);

/// Bekçinin yoklama aralığı.
pub const YOKLAMA: Duration = Duration::from_secs(1);

/// Benimsenen arka ucun portu art arda bu kadar yoklamada kapalıysa durmuş sayılır (tek kaçan bağlantı yetmez).
pub const BENIMSENEN_ESIK: u32 = 3;

/// Arayüze giden durum (`arka_uc_durumu` komutu).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
#[serde(tag = "durum", rename_all = "snake_case")]
pub enum ArkaUcDurumu {
    /// İzlenen arka uç yok (hiç başlatılmadı ya da bilerek durduruldu).
    #[default]
    Yok,
    /// Ayakta. `yeniden`: bu başlatıcı açıldığından beri kaç kez kendiliğinden yeniden başlatıldı.
    Calisiyor { yeniden: u32 },
    /// Beklenmedik kapandı, `deneme`/`azami` numaralı yeniden başlatma sürüyor.
    YenidenBasliyor { deneme: u32, azami: u32 },
    /// Kapandı ve kendiliğinden açılmadı → kullanıcı "Yeniden başlat"a basar.
    Durdu,
}

/// Windows kapanıyor / oturum kapatılıyor mu: arka ucu sistem kapattıysa yeniden açmaya kalkışma (açılamayan süreç hata penceresi gösterir).
pub fn windows_kapaniyor() -> bool {
    #[cfg(windows)]
    // SAFETY: yalnız sistem bayrağı okunur, işaretçi yok.
    return unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetSystemMetrics(windows_sys::Win32::UI::WindowsAndMessaging::SM_SHUTTINGDOWN) != 0 };
    #[cfg(not(windows))]
    false
}

#[derive(Default)]
struct Kayit {
    durum: ArkaUcDurumu,
    kullanilan: usize,
    baslangic: Option<Instant>,
    yeniden: u32,
    benimsenen: Option<(u16, u32)>,
}

#[derive(Default)]
pub struct Bekci {
    kusak: AtomicU64,
    kurtarma: Mutex<()>,
    kayit: Mutex<Kayit>,
}

impl Bekci {
    fn kayit(&self) -> MutexGuard<'_, Kayit> {
        self.kayit.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn durum(&self) -> ArkaUcDurumu {
        self.kayit().durum
    }

    /// Kullanıcının başlattığı bir akış (Başlat · kurulum · Onar · güncelleme) arka ucu açtı: izle, deneme hakkı baştan.
    pub fn izle(&self) {
        let mut k = self.kayit();
        k.durum = ArkaUcDurumu::Calisiyor { yeniden: k.yeniden };
        k.kullanilan = 0;
        k.baslangic = Some(Instant::now());
        k.benimsenen = None;
    }

    /// Başlatıcının AÇMADIĞI arka uç: yalnız ayakta mı diye bakılır.
    pub fn benimse(&self, port: u16) {
        let mut k = self.kayit();
        k.durum = ArkaUcDurumu::Calisiyor { yeniden: k.yeniden };
        k.benimsenen = Some((port, 0));
    }

    /// Benimsenen arka uç durdu mu (`kapali_mi` = portta dinleyen yok)? Eşik dolunca BİR KEZ `true`.
    pub fn benimsenen_durdu(&self, kapali_mi: impl FnOnce(u16) -> bool) -> bool {
        let Some((port, _)) = self.kayit().benimsenen else { return false };
        let kapali = kapali_mi(port); // ağ yoklaması kilit DIŞINDA
        let mut k = self.kayit();
        let Some((p, ardisik)) = k.benimsenen.filter(|(p, _)| *p == port) else { return false };
        let ardisik = if kapali { ardisik + 1 } else { 0 };
        k.benimsenen = (ardisik < BENIMSENEN_ESIK).then_some((p, ardisik));
        if k.benimsenen.is_none() {
            k.durum = ArkaUcDurumu::Durdu;
        }
        k.benimsenen.is_none()
    }

    pub fn kusak(&self) -> u64 {
        self.kusak.load(Ordering::Acquire)
    }

    pub fn kesildi(&self, kusak: u64) -> bool {
        self.kusak() != kusak
    }

    /// Bilinçli durdurma: süren kurtarma ilk adımında bırakır, izleme biter. BEKLEMEZ (pencere iş parçacığından çağrılabilir).
    pub fn kes(&self) {
        self.kusak.fetch_add(1, Ordering::AcqRel);
        let mut k = self.kayit();
        k.durum = ArkaUcDurumu::Yok;
        k.benimsenen = None;
    }

    /// `kes` + süren kurtarma gerçekten bitene dek bekle: dönünce yeni açılmakta olan bir arka uç süreci YOKTUR.
    pub fn kes_ve_bekle(&self) {
        self.kes();
        drop(self.kurtarma_kilidi());
    }

    /// Kurtarma sürdükçe tutulur (`kes_ve_bekle` onu bekler).
    pub fn kurtarma_kilidi(&self) -> MutexGuard<'_, ()> {
        self.kurtarma.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Süreç beklenmedik biçimde öldü (sağlam sürenin ardından öldüyse deneme hakkı baştan başlar).
    pub fn oldu(&self, simdi: Instant) {
        let mut k = self.kayit();
        if k.baslangic.take().is_some_and(|b| simdi.saturating_duration_since(b) >= SAGLAM_SURE) {
            k.kullanilan = 0;
        }
    }

    /// Sıradaki deneme için bekleme; hak bittiyse ya da kesildiyse `None`. Durumu "yeniden başlıyor" yapar.
    pub fn sonraki_deneme(&self, kusak: u64, beklemeler: &[Duration]) -> Option<Duration> {
        let mut k = self.kayit();
        if self.kesildi(kusak) {
            return None;
        }
        let bekle = *beklemeler.get(k.kullanilan)?;
        k.kullanilan += 1;
        k.durum = ArkaUcDurumu::YenidenBasliyor { deneme: k.kullanilan as u32, azami: beklemeler.len() as u32 };
        Some(bekle)
    }

    /// `sure` kadar bekle; kesilirse hemen `false`.
    pub fn bekle(&self, kusak: u64, sure: Duration) -> bool {
        let son = Instant::now() + sure;
        loop {
            if self.kesildi(kusak) {
                return false;
            }
            let kalan = son.saturating_duration_since(Instant::now());
            if kalan.is_zero() {
                return true;
            }
            std::thread::sleep(kalan.min(Duration::from_millis(100)));
        }
    }

    /// Kendiliğinden yeniden başlatma tuttu. Deneme sayacı SIFIRLANMAZ (hemen yeniden çökerse hak tükenir).
    pub fn yeniden_calisti(&self) {
        let mut k = self.kayit();
        k.yeniden += 1;
        k.durum = ArkaUcDurumu::Calisiyor { yeniden: k.yeniden };
        k.baslangic = Some(Instant::now());
    }

    /// Kendiliğinden açılmadı. Kesildiyse durum yazılmaz (akışın sonucu geçerlidir). Dönüş: yazıldı mı.
    pub fn durdu(&self, kusak: u64) -> bool {
        let mut k = self.kayit();
        if self.kesildi(kusak) {
            return false;
        }
        k.durum = ArkaUcDurumu::Durdu;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KISA: [Duration; 2] = [Duration::from_millis(1), Duration::from_millis(2)];

    #[test]
    fn KRITIK_deneme_SINIRLI_bekleme_ARTAR_hak_bitince_None() {
        assert!(BEKLEMELER.windows(2).all(|c| c[0] < c[1]), "beklemeler artmıyor");
        let b = Bekci::default();
        b.izle();
        let k = b.kusak();
        b.oldu(Instant::now());
        for (i, bekle) in BEKLEMELER.iter().enumerate() {
            assert_eq!(b.sonraki_deneme(k, &BEKLEMELER), Some(*bekle));
            assert_eq!(b.durum(), ArkaUcDurumu::YenidenBasliyor { deneme: i as u32 + 1, azami: 3 });
        }
        assert_eq!(b.sonraki_deneme(k, &BEKLEMELER), None, "deneme sınırı yok");
        assert!(b.durdu(k));
        assert_eq!(b.durum(), ArkaUcDurumu::Durdu);
    }

    /// Açılıp hemen çöken program hakkını tüketir; sağlam süre ayakta kalan süreçte ve kullanıcının kendi Başlat'ında hak baştan başlar.
    #[test]
    fn KRITIK_acilip_COKEN_program_hakkini_TUKETIR_saglam_sure_ve_Baslat_SIFIRLAR() {
        let b = Bekci::default();
        b.izle();
        let k = b.kusak();
        for _ in 0..2 {
            b.oldu(Instant::now());
            assert!(b.sonraki_deneme(k, &KISA).is_some());
            b.yeniden_calisti();
        }
        assert_eq!(b.durum(), ArkaUcDurumu::Calisiyor { yeniden: 2 });
        b.oldu(Instant::now());
        assert_eq!(b.sonraki_deneme(k, &KISA), None, "hemen çöken süreç sonsuza dek yeniden başlatılıyor");
        b.yeniden_calisti();
        b.oldu(Instant::now() + SAGLAM_SURE);
        assert!(b.sonraki_deneme(k, &KISA).is_some(), "sağlam süre ayakta kalan süreçte hak yenilenmedi");
        assert!(b.sonraki_deneme(k, &KISA).is_some() && b.sonraki_deneme(k, &KISA).is_none());
        b.izle();
        assert!(b.sonraki_deneme(k, &KISA).is_some(), "kullanıcının Başlat'ı hakkı yenilemedi");
        assert_eq!(b.durum(), ArkaUcDurumu::YenidenBasliyor { deneme: 1, azami: 2 });
    }

    #[test]
    fn KRITIK_kesilen_kurtarma_DENEMEZ_beklemeyi_BIRAKIR_durumu_EZMEZ() {
        let b = Bekci::default();
        b.izle();
        let k = b.kusak();
        assert!(b.bekle(k, Duration::from_millis(5)));
        std::thread::scope(|s| {
            let bas = Instant::now();
            let bekleyen = s.spawn(|| b.bekle(k, Duration::from_secs(60)));
            std::thread::sleep(Duration::from_millis(30));
            b.kes();
            assert!(!bekleyen.join().unwrap(), "kesilen bekleme sürdü");
            assert!(bas.elapsed() < Duration::from_secs(30));
        });
        assert!(b.kesildi(k));
        assert_eq!(b.sonraki_deneme(k, &KISA), None);
        assert!(!b.durdu(k), "kesilen kurtarma akışın durumunu ezdi");
        assert_eq!(b.durum(), ArkaUcDurumu::Yok);
    }

    #[test]
    fn KRITIK_kes_ve_bekle_suren_kurtarma_BITMEDEN_donmez() {
        let b = Bekci::default();
        let bitti = std::sync::atomic::AtomicBool::new(false);
        std::thread::scope(|s| {
            let (hazir_v, hazir_a) = std::sync::mpsc::channel();
            let (b, bitti) = (&b, &bitti);
            s.spawn(move || {
                let _suruyor = b.kurtarma_kilidi();
                let k = b.kusak();
                hazir_v.send(()).unwrap();
                b.bekle(k, Duration::from_secs(60));
                std::thread::sleep(Duration::from_millis(80));
                bitti.store(true, Ordering::Release);
            });
            hazir_a.recv().unwrap();
            b.kes_ve_bekle();
            assert!(bitti.load(Ordering::Acquire), "kurtarma sürerken dönüldü");
        });
    }

    /// Benimsenen arka uç: tek kaçan yoklama "durdu" demez; art arda eşik dolunca BİR KEZ bildirilir ve deneme başlamaz.
    #[test]
    fn KRITIK_benimsenen_ART_ARDA_kapaliysa_DURDU_bir_kez() {
        let b = Bekci::default();
        assert!(!b.benimsenen_durdu(|_| panic!("benimsenen yokken yoklandı")));
        b.benimse(4321);
        assert_eq!(b.durum(), ArkaUcDurumu::Calisiyor { yeniden: 0 });
        for kapali in [true, true, false, true, true] {
            assert!(!b.benimsenen_durdu(|p| p == 4321 && kapali));
        }
        assert_eq!(b.durum(), ArkaUcDurumu::Calisiyor { yeniden: 0 });
        assert!(b.benimsenen_durdu(|_| true));
        assert_eq!(b.durum(), ArkaUcDurumu::Durdu);
        assert!(!b.benimsenen_durdu(|_| true), "aynı duruş iki kez bildirildi");
        b.benimse(4321);
        assert!(!b.benimsenen_durdu(|_| {
            b.izle(); // yoklama sürerken kullanıcı kendi arka ucunu başlattı
            true
        }));
        assert_eq!(b.durum(), ArkaUcDurumu::Calisiyor { yeniden: 0 });
    }

    #[test]
    fn windows_kapanmiyorken_engel_YOK() {
        assert!(!windows_kapaniyor(), "kapanmayan makinede yeniden başlatma engellendi");
    }

    #[test]
    fn arayuze_giden_bicim() {
        let j = |d: ArkaUcDurumu| serde_json::to_value(d).unwrap();
        assert_eq!(j(ArkaUcDurumu::default()), serde_json::json!({ "durum": "yok" }));
        assert_eq!(j(ArkaUcDurumu::Calisiyor { yeniden: 2 }), serde_json::json!({ "durum": "calisiyor", "yeniden": 2 }));
        assert_eq!(
            j(ArkaUcDurumu::YenidenBasliyor { deneme: 1, azami: 3 }),
            serde_json::json!({ "durum": "yeniden_basliyor", "deneme": 1, "azami": 3 })
        );
        assert_eq!(j(ArkaUcDurumu::Durdu), serde_json::json!({ "durum": "durdu" }));
    }
}
