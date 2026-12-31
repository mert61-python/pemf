// Author: mertaygn, cglrgrkn
// Windows'ta arka planda konsol penceresi açılmasın.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! PEMF Vet Client — Tauri kabuğu.
//!
//! Tüm iş mantığı `pemf-launcher-core`'da; burası yalnız pencere, komutlar ve
//! ilerleme olaylarıdır. Böylece kurulum akışı UI olmadan test edilebilir kalır
//! (bkz. core/tests/real_artifacts.rs).

use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};

use pemf_launcher_core::{auth, backend, backend_watch, extract, flow, install, net, offline_account, platform, secret_store, verify};
use tauri::{Emitter, Manager};

/// İndirme akış-kontrolü bayrağı (AppState.control): frontend pause/cancel komutları bunu set eder,
/// indirme döngüsü her yığında okur.
const CTL_RUN: u8 = 0;
const CTL_PAUSE: u8 = 1;
const CTL_CANCEL: u8 = 2;

/// Kurulum sonucu (spawn_blocking → komut). Ready backend'i taşır; Paused/Cancelled durum döner.
enum InstallOutcome {
    Ready(std::process::Child, String, u16),
    Paused,
    Cancelled,
}

/// Manifest'in yayınlandığı yer (`pemf-app-packages/publish.ps1` ile aynı repo/tag).
const MANIFEST_URL: &str = "https://github.com/mert61-python/pemf-update/releases/download/client-app-v1.8.0/manifest.json";

/// Backend süreci + portu — pencere kapanınca ÖNCE E-stop, sonra kill için tutulur.
/// #141: child + port TEK mutex altında → 'port biliniyorsa E-stop, child varsa kill' kararı
/// ATOMİK; port her zaman child ile birlikte set edilir ('child var ama port yok' imkânsız).
struct AppState {
    proc: Mutex<Option<(std::process::Child, u16)>>,
    /// Son ilerleme snapshot'ı — frontend `get_progress` ile POLL eder. Neden event değil: akış durdurulduktan sonra gelen olay
    /// "Duraklatıldı" ekranını yeniden "İndiriliyor…" yapardı; yoklama akışla birlikte durur.
    progress: Arc<Mutex<Option<serde_json::Value>>>,
    /// ARKA PLAN ön-indirmenin ilerlemesi — `progress`ten AYRI tutulur (2026-08-16, sahip
    /// isteği: "yüzdelik real-time bar"). Neden ayrı: `progress`i kurulum ekranı yokluyor;
    /// sessiz ön-indirme oraya yazsaydı bir kurulum/onarım sürerken iki akış birbirine
    /// karışır ve ekran ele geçirilirdi — oysa ön-indirmenin tek amacı kullanıcıyı
    /// BEKLETMEMEK. Ayrı kanal: aynı anda ikisi de akabilir, UI ikisini ayrı çizer.
    prefetch: Arc<Mutex<Option<serde_json::Value>>>,
    /// İndirme akış-kontrolü: CTL_RUN/PAUSE/CANCEL. pause/cancel komutları set eder.
    control: Arc<AtomicU8>,
    /// "app" penceresi kapanınca ARKA PLANDA çalışan backend-kapatma işi (E-stop + kill).
    /// Client ("main") kapanmadan ÖNCE `join` edilir → süreç, bobin durdurma uçarken ÇIKMAZ.
    /// YS3 d · B12: `Arc` — Başlat bu işin bitmesini (tutamağı ALMADAN) bekler (`sokum_bitene_kadar_bekle`).
    teardown: Arc<Mutex<Option<std::thread::JoinHandle<()>>>>,
    /// Doğrulanmış Supabase oturumu — YALNIZ BELLEKTE. Kalıcılık ("Beni hatırla") ayrı ve
    /// işletim sistemi korumalı (`secret_store`). ⚠️ Bu alan `progress` snapshot'ına ASLA
    /// yazılmaz: o snapshot `get_progress` ile webview'e akar ve jetonlar UI'ya sızardı.
    session: Arc<Mutex<Option<auth::Session>>>,
    /// Oturum-rotasyon senkron thread'i çalışıyor mu (C3/L7 çift-thread guard'ı). Senkron BİR
    /// backend için tek thread; sahiplenme dalı her Başlat'ta koşabildiğinden guard olmadan thread
    /// biriktirirdi. Thread bittiğinde (backend öldü / 5 ardışık başarısız yoklama) serbest bırakılır.
    rotasyon_senkronu_aktif: Arc<AtomicBool>,
    /// LN L3 · Y82: ana pencere kapanışının yakma aşaması — `KAPANIS_NORMAL` · `KAPANIS_YAKMA_BEKLENIYOR` (kapanış ertelendi,
    /// bekleyici çalışıyor) · `KAPANIS_YAKMA_BITTI` (bekleme bitti → sonraki kapanış isteği ertelenmeden geçer).
    kapanis_yakma_beklendi: Arc<AtomicU8>,
    /// KI G1: ana pencere kapanışının yakma bütçesi — `CloseRequested` bekleyicisi ile `Destroyed` işinin STOP sonrası beklemesi AYNI son
    /// anı paylaşır (ilk beklemede sabitlenir; toplam ≤ `YAKMA_BEKLEME_AZAMI`). Yalnız ANA pencere (süreç çıkıyor) kullanır.
    kapanis_yakma_siniri: backend::YakmaBeklemeSiniri,
    /// INC-C-35 (7): bu oturumda bir akış "GERİ ALINAMADI" ile bitti → cihazdaki sürüm doğrulanmamış; uygulama KENDİLİĞİNDEN başlatılmaz
    /// (`kendiliginden_baslatilabilir_ile`; kullanıcının "Başlat"ı serbest). Yalnız sağlık kapısından geçen kurulum / onarım / güncelleme düşürür.
    onarim_gerekli: Arc<AtomicBool>,
    /// 2.4.5 #41: arka uç bekçisi — `proc`taki süreç bizim haberimiz olmadan biterse yeniden açılır, açılmazsa arayüz "çalışıyor" demez.
    bekci: Arc<backend_watch::Bekci>,
}

const KAPANIS_NORMAL: u8 = 0;
const KAPANIS_YAKMA_BEKLENIYOR: u8 = 1;
const KAPANIS_YAKMA_BITTI: u8 = 2;
/// LN L3: ana pencere arayüzüne "yakma bitince kapanacak" uyarısı (`index.html` dinler → `kapanisYakmaBekleniyor`).
const OLAY_KAPANIS_YAKMA_BEKLENIYOR: &str = "pemf://kapanis-yakma-bekleniyor";
/// SHP-3: uygulama penceresi sayfayı YÜKLEDİ (`on_page_load` Finished) → başlatıcı arayüzü "açıldı" der ve 4/4'ü işaretler (`index.html`
/// dinler). Eskiden "hazır — uygulama penceresi açıldı" backend sağlıklı olur olmaz yazılıyordu; pencere 51 sn sonra geldi (sahip 21-12).
const OLAY_UYGULAMA_PENCERESI_YUKLENDI: &str = "pemf://uygulama-penceresi-yuklendi";

/// The page can hear the two events above only because `capabilities/launcher-window.json` lets it: without that file Tauri refuses
/// every `listen`, and the page waited 30 s for a window that was already open.
fn app_context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            proc: Mutex::new(None),
            progress: Arc::new(Mutex::new(None)),
            prefetch: Arc::new(Mutex::new(None)),
            control: Arc::new(AtomicU8::new(CTL_RUN)),
            teardown: Arc::new(Mutex::new(None)),
            session: Arc::new(Mutex::new(None)),
            rotasyon_senkronu_aktif: Arc::new(AtomicBool::new(false)),
            kapanis_yakma_beklendi: Arc::new(AtomicU8::new(KAPANIS_NORMAL)),
            kapanis_yakma_siniri: backend::YakmaBeklemeSiniri::default(),
            onarim_gerekli: Arc::new(AtomicBool::new(false)),
            bekci: Arc::default(),
        }
    }
}

#[derive(serde::Serialize)]
struct Environment {
    platform: String,
    install_root: String,
    already_installed: bool,
    /// Çalışan launcher sürümü. DENETİM 2026-08-06: UI bunu yalnız `fetch_profiles`'tan
    /// (yani MANİFEST'ten) alıyordu → internetsizken başlık "v—" kalıyor, "Hakkında" boş
    /// görünüyordu. Sürüm YEREL bir bilgidir; ağa bağlamak yanlıştı.
    launcher_version: String,
    /// Kurulu profiller (UI çip'leri: "Ev Sahibi"/"Veteriner"/"Araştırma").
    installed_profiles: Vec<String>,
    /// Yarım kalan kurulumun profilleri (varsa) — açılışta "devam et?" gösterilir.
    pending_profiles: Vec<String>,
    /// DC-01 (INC-C-36): kurulum kilidi BAŞKA pencerede — o pencere ağacı değiştirirken "kurulu değil" görünmesi normaldir; arayüz gerçek
    /// nedeni söyler, "sıfırdan kur" demez.
    kurulum_suruyor: bool,
}

/// Çalışan backend'i TIBBİ-GÜVENLİ durdur: ÖNCE bobinleri E-stop'la, SONRA süreci öldür.
/// Yeniden-kurulum / onarım / kaldırma öncesi çağrılır (port çakışması + kilitli exe + enerjili
/// bobin riskini keser). state.proc bu oturumda başlatılan backend'i tutar.
use pemf_launcher_core::update_approval;

fn stop_tracked_backend(state: &AppState, root: &std::path::Path) {
    let tracked = izlenen_backendi_al(state);
    drop(state.bekci.kurtarma_kilidi()); // #41: açılmakta olan süreç de durdu (kurtarma kendi sürecini STOP + kill ile bırakır)
    stop_backend_for_teardown(tracked, root, state.session.clone());
}

/// 2.4.5 #41: bilinçli HER durdurmanın ilk adımı — izlenen backend'i `state.proc`tan al ve bekçiyi AYNI kilit altında kes. İkisi ayrı olsaydı
/// arada ölen süreci bekçi "beklenmedik" sayar, güncelleme / kaldırma sürerken yeni bir backend açardı.
fn izlenen_backendi_al(state: &AppState) -> Option<(std::process::Child, u16)> {
    let mut proc = state.proc.lock().unwrap();
    state.bekci.kes();
    proc.take()
}

/// 2.4.5 #41: bekçinin bir turu (`shell.rs` kurulumda saniyede bir çağırır). İzlenen süreç bittiyse yeniden açar; BENİMSENEN (bizim
/// başlatmadığımız) backend durduysa yalnız söyler: yeniden başlatmaz, öldürmez. Kurtarma sürdükçe BLOKLAR. Önce diskteki çıkış uygulanır:
/// pencerede çıkış yapıp sunucusu çöken kişinin oturumu yeni sunucuya devredilmez.
fn arka_uc_bekcisi_turu<O: KomutOrtami>(ortam: &O, state: &AppState, root: &std::path::Path, beklemeler: &[std::time::Duration]) {
    diskteki_cikisi_uygula(root, &state.session);
    if state.bekci.benimsenen_durdu(backend::backend_is_definitely_gone) {
        secret_store::oturum_gunlugune_yaz(root, "arka uc durdu (bu baslatici acmamisti) -> yeniden baslatilmadi, kullaniciya soylendi");
        ortam.baslaticiyi_one_getir();
        return;
    }
    let (kusak, port, kod) = {
        let mut proc = state.proc.lock().unwrap();
        let Some((cocuk, port)) = proc.as_mut() else { return };
        let Ok(Some(kod)) = cocuk.try_wait() else { return };
        let port = *port;
        *proc = None;
        (state.bekci.kusak(), port, kod)
    };
    state.bekci.oldu(std::time::Instant::now());
    secret_store::oturum_gunlugune_yaz(root, &format!("arka uc beklenmedik kapandi: port={port} {kod}"));
    let yeni = {
        let _suruyor = state.bekci.kurtarma_kilidi();
        arka_ucu_yeniden_ac(ortam, state, root, kusak, port, beklemeler)
    }; // kilit BURADA bırakılır: aşağıdaki pencere çağrıları ana iş parçacığını bekleyebilir, o da kapanışta bu kilidi bekler
    let Some(yeni) = yeni else {
        if state.bekci.durdu(kusak) {
            secret_store::oturum_gunlugune_yaz(root, "arka uc yeniden acilamadi -> kullaniciya 'Yeniden baslat' sunuldu");
            ortam.baslaticiyi_one_getir(); // açık uygulama penceresi ölü; ne yapılacağı başlatıcıda yazıyor
        }
        return;
    };
    tauri::async_runtime::block_on(ortam.oturumu_devret(state, yeni));
    ortam.rotasyonu_baslat(state, yeni);
    // Aynı adresteki sağlam sayfa kendiliğinden yeniden bağlanır, YENİLENMEZ (açık form / ekran kaybolmasın).
    if ortam.acik_pencere_portu().is_some_and(|p| p != yeni || PENCERE_SAYFASI_OLU.load(Ordering::Acquire)) {
        ortam.uygulama_penceresini_yenile(yeni);
    }
}

/// `arka_uc_bekcisi_turu`nun deneme döngüsü: bekle → hâlâ açılabilir mi → aç → `state.proc`a koy. Kesilirse açtığını STOP + kill ile bırakır.
/// Dönüş: yeni port.
fn arka_ucu_yeniden_ac<O: KomutOrtami>(
    ortam: &O,
    state: &AppState,
    root: &std::path::Path,
    kusak: u64,
    eski_port: u16,
    beklemeler: &[std::time::Duration],
) -> Option<u16> {
    let bekci = &state.bekci;
    while let Some(sure) = bekci.sonraki_deneme(kusak, beklemeler) {
        if !bekci.bekle(kusak, sure) || !arka_uc_yeniden_acilabilir(ortam, state, root) {
            return None;
        }
        match ortam.backend_yeniden_baslat(root, eski_port, &|| bekci.kesildi(kusak)) {
            Ok((mut cocuk, port)) => {
                let mut proc = state.proc.lock().unwrap();
                if bekci.kesildi(kusak) {
                    drop(proc);
                    backend::vazgecilen_sureci_durdur(&mut cocuk, port);
                    return None;
                }
                let _ = std::fs::write(root.join("backend.port"), port.to_string());
                *proc = Some((cocuk, port));
                bekci.yeniden_calisti();
                secret_store::oturum_gunlugune_yaz(root, &format!("arka uc yeniden acildi: port={port}"));
                return Some(port);
            }
            // yalnız ilk satır: devamı arka uç günlüğünün sonudur, bu dosyaya kopyalanmaz
            Err(e) => secret_store::oturum_gunlugune_yaz(root, &format!("arka uc yeniden acilamadi: {}", e.to_string().lines().next().unwrap_or_default())),
        }
    }
    None
}

/// 2.4.5 #41: bekçi arka ucu ŞU AN yeniden açabilir mi? Hayır: Windows kapanıyor · uygulama kaldırılıyor (kaldırıcı sahiplik dosyasını
/// süreci öldürmeden ÖNCE siler, `hooks.nsi`) · kurulum sürüyor / yarım / doğrulanmamış · başka bir backend zaten ayakta (ikincisi kartı
/// süremez ama "boşta" görünürdü; kullanıcının "Yeniden başlat"ı onu sahiplenir).
fn arka_uc_yeniden_acilabilir<O: KomutOrtami>(ortam: &O, state: &AppState, root: &std::path::Path) -> bool {
    !backend_watch::windows_kapaniyor()
        && root.join(backend::SAHIPLIK_DOSYASI).exists()
        && kendiliginden_baslatilabilir_ile(state, root) == serde_json::json!(true)
        && baslat_karari(ortam, root) == BaslatKarari::YeniBaslat
}

/// 2.4.5 #41: kullanıcının başlattığı akış süren kurtarmayı devralır. BLOKLAYAN bekleme olay döngüsünün dışında.
async fn kurtarmayi_kes(state: &AppState) {
    let bekci = state.bekci.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || bekci.kes_ve_bekle()).await;
}

/// `stop_tracked_backend`'in kilitten BAĞIMSIZ gövdesi.
///
/// DENETİM 2026-08-06: `uninstall` bu işi `spawn_blocking`'e taşıyabilsin diye ayrıldı —
/// `tauri::State` thread'e taşınamaz, ama `(Child, port)` çifti taşınabilir. Sıra (E-stop →
/// kill → stray temizliği → port dosyası) DEĞİŞMEDİ.
///
/// KP-5 B1: orphan dalının varsayılan portu ENJEKTE (`varsayilan_port`; testte 8000'e istek YOK) — üretim girişi aşağıdaki
/// `stop_backend_for_teardown` (`install::DEFAULT_PORT`). Gövde başka hiçbir yerde DEĞİŞMEDİ.
fn stop_backend_for_teardown_portla(
    tracked: Option<(std::process::Child, u16)>,
    root: &std::path::Path,
    bellek: Arc<Mutex<Option<auth::Session>>>, // [S4] F5 yakalama belleği de tazeler (thread'e taşınabilir Arc)
    varsayilan_port: u16,
) {
    // KI G1: tracked + orphan yakma beklemeleri TEK bütçe (toplam ≤ YAKMA_BEKLEME_AZAMI).
    let sinir = backend::YakmaBeklemeSiniri::default();
    // 1) Bu oturumun tracked backend'i: E-stop (TIBBİ GÜVENLİK) + [F5] son-yakalama + kill.
    let had_tracked = if let Some((mut child, port)) = tracked {
        backend::safe_stop_coils(port);
        yakma_bitene_kadar_bekle(port, &sinir); // LN L3 · Y82: STOP SONRASI / kill ÖNCESİ — yakıcı yarıda kesilmesin
        son_oturumu_yakala(port, root, &bellek); // [F5] E-stop SONRASI / kill ÖNCESİ: son jetonu diske işle
        let _ = child.kill();
        let _ = child.wait();
        true
    } else {
        false
    };
    // 2) ORPHAN süreçler (önceki kurulum/instance): yeniden-kurulumda `mosquitto.exe`/backend
    //    runtime/ dosyalarını KİLİTLER → extract "os error 32". Bu yüzden sistem-genelinde durdur.
    //    Tracked yoksa önce backend.port'tan E-stop (bobinleri güvene al), sonra zorla kapat.
    //    LN L6 · İG-8.27: port dosyası YOK / bayatken varsayılan portta çalışan (kimliği doğrulanmış) backend de STOP alır —
    //    `kill_stray_backends` onu ADLA öldürür; eskiden STOP'suzdu.
    if !had_tracked {
        for port in backend::orphan_durdurma_hedefleri(root, varsayilan_port) {
            backend::safe_stop_coils(port);
            yakma_bitene_kadar_bekle(port, &sinir); // LN L3 · Y82
        }
    }
    backend::kill_stray_backends(root); // LN L5: mosquitto yalnız bu kökten (Y71)
    // taskkill sonrası OS'un dosya kilitlerini bırakması için kısa bekle (extract'tan ÖNCE).
    std::thread::sleep(std::time::Duration::from_millis(800));
    clear_port_if_stopped(root, None);
}

/// Üretim girişi (çağıranlar AYNI): `stop_backend_for_teardown_portla` + gerçek varsayılan port.
fn stop_backend_for_teardown(
    tracked: Option<(std::process::Child, u16)>,
    root: &std::path::Path,
    bellek: Arc<Mutex<Option<auth::Session>>>,
) {
    stop_backend_for_teardown_portla(tracked, root, bellek, install::DEFAULT_PORT)
}

/// KP-5 B1 (sahip kararı 1): pencere kapanışının (`WindowEvent::Destroyed`) söküm işi — gövde `shell.rs`'teki kapanıştan BAYT AYNI
/// taşındı (değişken adları aynı: sahip olunan `root` / `bellek` / `sinir`); kabukta yalnız iş parçacığı / Tauri olayı kalır. Sıra
/// DAVRANIŞLA sınanır (`KRITIK_KP5_B1_pencere_kapanis_isi_…`): STOP → yakma beklemesi → son oturum → kill → artakalan → port dosyası
/// → hotspot. YALNIZ bu başlatıcının başlattığı (izlenen) backend için çağrılır (sahiplik kuralı kabukta AYNEN).
fn pencere_kapanis_isi(
    mut child: std::process::Child,
    port: u16,
    root: std::path::PathBuf,
    bellek: Arc<Mutex<Option<auth::Session>>>,
    sinir: backend::YakmaBeklemeSiniri,
) {
    backend::safe_stop_coils(port);
    yakma_bitene_kadar_bekle(port, &sinir); // LN L3 · Y82: STOP SONRASI / kill ÖNCESİ
    son_oturumu_yakala(port, &root, &bellek); // [F5] E-stop SONRASI / kill ÖNCESİ
    let _ = child.kill();
    let _ = child.wait();
    // child.kill() ÇOCUK-AĞACINI öldürmez → BİZİM spawn ettiğimiz
    // mosquitto/cloudflared YETİM kalır ve runtime/ dosyalarını kilitler
    // (sonraki kurulum "os error 32"). Yalnız SAHİBİYSEK ağacı temizle.
    backend::kill_stray_backends(&root); // LN L5: mosquitto yalnız bu kökten (Y71)
    // Temiz kapanış: bobinler durduruldu + backend öldürüldü → port dosyasını
    // sil ki sonraki bir uninstall ölü bir porta E-stop POST'lamasın. (Çökme
    // yolunda bu handler ÇALIŞMAZ → dosya kalır ve uninstaller E-stop'lar.)
    clear_port_if_stopped(&root, Some(port));
    // Sahip 2026-11-04: backend kapandı → PEMF-Gateway hotspot'u da kapanır (eskiden açık kalıyor, görev
    // her 3 dk geri açıyordu). Yalnız BİZİM backend'imizi durdurduysak; bobin STOP'u ve kill'den SONRA,
    // beklemeden (ayrı süreç). Benimsenen / başkasının backend'inde bu blok koşmaz → hotspot'a dokunulmaz.
    flow::hotspot_kapat(&root);
}

/// LN L3 · Y82 (sahip): STOP gönderildikten SONRA, süreç öldürülmeden ÖNCE — backend STM32 firmware'i YAKIYORSA bitmesini bekle
/// (`STM32_Programmer_CLI` yarıda kesilirse kart yarım yazılmış uygulama alanıyla kalır). STOP bu beklemeye BAĞLI DEĞİL (önce gider —
/// Ö.4-Y8); azami süre dolarsa yine öldürülür ama yakıcı backend'in AĞACINDA öldürülmez (`backend::ARTAKALAN_SURECLER`).
/// KI G1: bekleme `sinir` bütçesinden — aynı kapanıştaki önceki bekleme(ler) azamiyi tükettiyse yeniden BEKLENMEZ.
fn yakma_bitene_kadar_bekle(port: u16, sinir: &backend::YakmaBeklemeSiniri) {
    match backend::yakmanin_bitmesini_bekle_sinirla(port, sinir, backend::YAKMA_BEKLEME_AZAMI, std::time::Duration::from_secs(1)) {
        backend::YakmaBeklemesi::Yoktu | backend::YakmaBeklemesi::Bilinmiyor => {}
        backend::YakmaBeklemesi::Bitti => eprintln!("[kapanis] STM32 firmware yakmasi bitti — backend simdi durduruluyor"),
        backend::YakmaBeklemesi::ZamanAsimi => {
            eprintln!("[kapanis] STM32 firmware yakmasi azami surede bitmedi — backend durduruluyor (yakici agacta degil, olmez)")
        }
    }
}

/// KI G1: pencere `Destroyed` işinin yakma bütçesi. ANA pencere (süreç çıkıyor) `CloseRequested` bekleyicisinin bütçesini PAYLAŞIR → STOP
/// sonrası bekleme yalnız kalan süre kadar (toplam ≤ `YAKMA_BEKLEME_AZAMI`); "app" penceresinin işi (süreç yaşar, backend yeniden
/// başlatılabilir) kendi taze bütçesiyle.
fn kapanis_yakma_siniri(state: &AppState, is_main: bool) -> backend::YakmaBeklemeSiniri {
    if is_main {
        state.kapanis_yakma_siniri.clone()
    } else {
        backend::YakmaBeklemeSiniri::default()
    }
}

/// [F5] (denetim 2026-08-24): kapanış-ÖNCESİ SON oturum yakalama. Teardown yolunda E-stop
/// gönderildi ama backend HENÜZ öldürülMEDİ → 60 sn rotasyon döngüsünün kaçırdığı son (≤60 sn)
/// döndürülmüş jetonu diske işlemek için SON şans. Aksi halde tüketilmiş refresh jeton diskte kalır
/// → sonraki açılışta SessionRevoked → "Beni hatırla" parola yeniden ister.
///
/// ⚠️ TIBBİ GÜVENLİK: bu çağrı `safe_stop_coils`'ten SONRA / `child.kill()`'den ÖNCE gelir —
/// bobinler DAİMA önce güvene alınır (pemf-device-safety-shutdown değişmezi); yakalama E-stop'u
/// ASLA geciktirmez. KISA timeout (`PULL_TEARDOWN_TIMEOUT_S`): backend meşgulse kapanışı bekletme.
/// best-effort: `None` → yazma yok (bugünküyle aynı). `rotasyonu_isle` YENİDEN kullanılır → 3 yazma
/// kapısı (kayıt-yok / boş-jeton / başka-eposta) OTOMATİK korunur (save() DOĞRUDAN çağrılmaz).
/// ⚠️ Yalnız BU oturumun TRACKED backend'inde çağrılır; orphan/backend.port dalında ASLA —
/// başka sürecin portundan jeton okumak loopback-jeton-zehirlenmesi savunmasını deler.
fn son_oturumu_yakala(port: u16, root: &std::path::Path, bellek: &Mutex<Option<auth::Session>>) {
    match backend::devir_cek_kisa(port, backend::PULL_TEARDOWN_TIMEOUT_S, root) {
        backend::DevirCekme::Oturum(s) => {
            let _ = secret_store::rotasyonu_isle(root, &s);
            bellek_rotasyonu_uygula(bellek, &s); // [S4] bellek de taze kalsın (yeniden devir bayat itmesin)
        }
        backend::DevirCekme::Cikis => {
            pencere_cikisini_uygula(root, bellek);
        }
        backend::DevirCekme::Yok => {}
    }
}

/// Pencerede "Çıkış Yap" (backend `{"cikis": true}`) → launcher'ın "Beni hatırla" kaydı ve bellekteki oturumu HEMEN
/// temizlenir (sahip kararı 2026-10-18; auth_session.bin kaybı — eskiden ölü jeton diskte kalıp sonraki açılışta sessizce
/// siliniyordu). Kullanıcının "Beni hatırla" TERCİHİ korunur (pencerede sonraki giriş yeniden hatırlansın). 60 sn döngüsü
/// her turda aynı işareti görür → yalnız gerçekten bir şey temizlendiyse günlüğe yazar. Dönüş: temizlendi mi.
fn pencere_cikisini_uygula(root: &std::path::Path, bellek: &Mutex<Option<auth::Session>>) -> bool {
    secret_store::hatirla_isaretini_tamamla(root);
    let diskte = secret_store::blob_path(root).exists();
    let bellekte = bellek.lock().unwrap().take();
    if !diskte && bellekte.is_none() {
        return false;
    }
    cevrimdisi_acmayi_kapat(root, bellekte.as_ref());
    secret_store::clear(root);
    secret_store::oturum_gunlugune_yaz(root, "pencerede cikis yapildi -> 'Beni hatirla' kaydi ve launcher oturumu temizlendi");
    true
}

/// Pencerede çıkıştan sonra sunucu başlatıcı okumadan çöktüyse çıkış yalnız diskteki işarettedir: aynı çıkış oradan uygulanır.
fn diskteki_cikisi_uygula(root: &std::path::Path, bellek: &Mutex<Option<auth::Session>>) {
    offline_account::cikisi_uygula(root, || {
        pencere_cikisini_uygula(root, bellek);
    });
}

/// Çıkış yapan hesap bu bilgisayarda internetsiz açılmaz (2.4.5 #40): bellekteki ve "Beni hatırla" kaydındaki hesabın çevrimdışı açma
/// kaydı silinir. Kayıt silinmeden ÖNCE çağrılır (hesabın adı oradan okunur).
fn cevrimdisi_acmayi_kapat(root: &std::path::Path, oturum: Option<&auth::Session>) {
    for s in oturum.cloned().into_iter().chain(secret_store::load(root)) {
        offline_account::sil(root, &s.email);
    }
}

/// [S4] (saha arızası 2026-09-03, ÖLÇÜLDÜ): rotasyonla gelen oturum yalnız DİSKE yazılıyor, bellekteki
/// `AppState.session` HİÇ güncellenmiyordu. `hand_off_session` belleği ittiği için bir sonraki devirde
/// (runtime güncellemesi backend'i yeniden başlatınca / orphan sahiplenmede / ikinci Başlat'ta) backend'e
/// BAYAT jeton gidiyor, pencere onunla yenilemeye kalkıyor ve GoTrue reuse-detection TÜM AİLEYİ iptal
/// ediyordu → sonraki açılışta SessionRevoked → "Beni hatırla" parola istiyordu (bugün 17:07'den beri
/// açık launcher, 20:3x app 1.9.39 güncellemesi, 20:38 yeniden giriş). Bellek kuralı diskten AYRI:
/// "Beni hatırla" kapalı olsa da bellek taze kalmalı. Dolu + DEĞİŞMİŞ refresh → uygula.
/// ⚠️ SAHİP KARARI 2026-10-18 (auth_session.bin kaybı): launcher pencerenin SON hesabını izler — başka hesap da, bellek
/// boşken (launcher'da giriş yok / pencerede çıkış yapıldı) pencerede yapılan giriş de uygulanır. Eskiden ikisi de reddediliyor,
/// pencerede yeniden girilen oturum launcher'a hiç geçmiyordu. Kaynak yalnız sıkı-loopback devir ucu (A-03).
fn bellek_rotasyonu_gerekli(mevcut: Option<&auth::Session>, yeni: &auth::Session) -> bool {
    if yeni.refresh_token.trim().is_empty() {
        return false;
    }
    match mevcut {
        None => true,
        // [S4-yön] AYNI hesabın daha ESKİ jetonu (bayat devir ekosu) belleği GERİYE çekemez; expires_at bilinmiyorsa (0) kabul.
        Some(m) => {
            m.refresh_token != yeni.refresh_token
                && !(m.email.eq_ignore_ascii_case(&yeni.email)
                    && m.expires_at > 0
                    && yeni.expires_at > 0
                    && yeni.expires_at < m.expires_at)
        }
    }
}

fn bellek_rotasyonu_uygula(bellek: &Mutex<Option<auth::Session>>, yeni: &auth::Session) -> bool {
    let mut g = bellek.lock().unwrap();
    if bellek_rotasyonu_gerekli(g.as_ref(), yeni) {
        *g = Some(yeni.clone());
        true
    } else {
        false
    }
}

/// `backend.port`'u YALNIZ backend gerçekten sustuysa sil.
///
/// ⚠️ DENETİM 2026-08-04 — TIBBİ GÜVENLİK: bu dosya çalışan backend'in E-STOP ADRESİDİR; NSIS
/// uninstaller ve onarım yolu bobinleri durdurmak için SADECE ondan okur. Önceden silme KOŞULSUZDU:
/// `child.kill()` ya da `taskkill` BAŞARISIZ olsa bile (erişim reddi, süreç askıda, yükseltilmiş
/// başka oturumun süreci) dosya gidiyordu. Sonuç: backend hâlâ ayakta ve ESP bobinleri 6-8 enerjili
/// iken adres kayboluyor — o bobinlerin firmware'de link-watchdog'u YOKTUR, tek durdurma yolu
/// broker'a ulaşan STOP publish'idir. Artık portu yokluyoruz: hâlâ yanıt veriyorsa dosya KORUNUR.
fn clear_port_if_stopped(root: &std::path::Path, port: Option<u16>) {
    // ⚠️ P1 (denetim 2026-08-04): burada `probe_pemf_backend` kullanılıyordu; onun `false`'ı
    // "kimse yok" ile "yük altında, 2 sn'de cevap vermedi"yi AYNI kovaya koyuyor. Ölçüldü:
    // yanıt yazmayan canlı bir dinleyicide `false (2002 ms)`. Yani taskkill başarısız olmuş,
    // backend hâlâ ayakta ve bobinler enerjiliyken E-stop adresini SİLİYORDUK.
    // Artık silme YALNIZ "kesin ölü" (TCP reddedildi) durumunda. Yanılma maliyeti asimetrik:
    // ölü adres kalması zararsız, canlı adresin silinmesi hasta güvenliği sorunudur.
    let Some(p) = port.or_else(|| backend::read_backend_port(root)) else {
        // Port hiç bilinmiyorsa silinecek anlamlı bir adres de yok; dosyayı temizle.
        let _ = std::fs::remove_file(root.join("backend.port"));
        return;
    };
    if !backend::backend_is_definitely_gone(p) {
        return; // AYAKTA ya da BİLİNMİYOR → E-stop adresi KORUNUR.
    }
    let _ = std::fs::remove_file(root.join("backend.port"));
}

/// İlerleme raporlayıcı: son snapshot'ı paylaşılan `store`'a yazar (frontend POLL eder). İndirme
/// olayları ~80ms'e throttle'lı (net.rs 256KB-başı çağırır → her seferinde JSON+kilit gereksiz);
/// faz-değişimi (manifest/verify/extract/start/ready) + her indirmenin SON parçası HER ZAMAN yazılır.
/// İlerleme snapshot'larını paylaşılan bir store'a yazan THROTTLE'lı yazıcı.
///
/// Kurulum (`KomutOrtami::ilerleme_yazici`) ve `prefetch_runtime_update` (arka plan) AYNI mantığı
/// kullanır; buraya çıkarıldı çünkü iki kural da sessizce bozulabiliyordu ve ikisi de
/// kullanıcıya doğrudan yansıyor:
///   • throttle YOKSA: indirme 256 KB başına olay üretir → her seferinde JSON+kilit israfı.
///   • SON PARÇA istisnası yoksa: son olay throttle'a takılır ve bar %99'da ASILI kalır.
/// (Mutasyon turu 2026-08-16: kaynak-regex testleri bu iki kuralı ayırt EDEMİYORDU; artık
/// `reporter_testleri` davranışsal olarak kilitliyor.)
/// KP-6 D4 (madde 6): Tauri komut GÖVDELERİNİN dış bağı — pencere / olay yayını / oturum devri / backend hazır (`on_backend_ready`) /
/// izlenen backend'i durdurma (`stop_tracked_backend`) / çalışan backend algılama (varsayılan port 8000'i yoklar) / rotasyon senkronu /
/// gerçek kurulum akışları (ağ + disk + gerçek backend süreci). Üretim: `tauri::AppHandle` (impl shell.rs'te — İNCE S bağ, karar YOK);
/// test: kayıtçı sahte (sıra iddiası). Karar (kilit, seans kapısı, sonuç eşlemesi, temizlik, sıra) gövdelerde (`*_ile`, K) kalır.
trait KomutOrtami: Clone + Send + Sync + 'static {
    /// Kurulum yolunun ilerleme yazıcısı (üretim: ortak `snapshot_yazici`).
    fn ilerleme_yazici(&self, store: Arc<Mutex<Option<serde_json::Value>>>) -> Box<dyn FnMut(flow::Progress) + Send>;
    /// Oturumu backend'e devret (üretim: `hand_off_session`) — pencere AÇILMADAN önce.
    fn oturumu_devret<'a>(
        &'a self,
        state: &'a AppState,
        port: u16,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + 'a>>;
    /// Yeni başlatılan backend'i devral + pencereyi aç (üretim: `on_backend_ready`).
    fn backend_hazir(&self, state: &AppState, child: std::process::Child, url: &str, port: u16);
    /// Uygulama penceresini aç / öne getir (üretim: `open_app_window`).
    fn uygulama_penceresini_ac(&self, port: u16);
    /// Açık "app" penceresini kapat (üretim: `get_webview_window("app")` → `close()`).
    fn uygulama_penceresini_kapat(&self);
    /// İzlenen backend'i E-stop → kill ile durdur (üretim: `stop_tracked_backend`).
    fn izlenen_backendi_durdur(&self, state: &AppState, root: &std::path::Path);
    /// YS3 d · B12: Başlat'ın "app" penceresi söküm işini bekleme azamisi (üretim: `BASLAT_SOKUM_BEKLEME_AZAMI`; test: kısa).
    fn baslat_sokum_azami(&self) -> std::time::Duration;
    /// Kurulu backend zaten çalışıyor mu (üretim: `backend::detect_running_backend` — port dosyası / varsayılan port).
    fn calisan_backend(&self, root: &std::path::Path) -> Option<u16>;
    /// GI4-D1 (istem 110 R1): seansı SORULACAK backend — sırrı kanıtlayamayan GERÇEK PEMF backend'i de (eski runtime geçiş penceresi /
    /// `backend.sahiplik` yazılamadı / başka Windows hesabı) kimlik yoklamasıyla görür (üretim: `backend::guncelleme_kapisi_backendi`,
    /// güncelleme kapısıyla AYNI). Yalnız seans sorusu içindir — SAHİPLENME / jeton devri `calisan_backend` (kanıtlı) ile kalır.
    fn seans_kapisi_backendi(&self, root: &std::path::Path) -> Option<u16>;
    /// INC-C-34 (1): AÇIK uygulama penceresinin bağlı olduğu backend portu; pencere yoksa `None` (üretim: "app" penceresi + `PENCERE_PORTU`).
    fn acik_pencere_portu(&self) -> Option<u16>;
    /// DC-06 (INC-C-36): pencere kapalıyken bu kurulumun YANIT VERMEYEN backend'i ayakta mı (üretim: `backend::yanitsiz_backend_portu`).
    fn yanitsiz_backend(&self, root: &std::path::Path) -> bool;
    /// DC-06: Başlat'ın yanıt vermeyen backend'i bekleme azamisi (üretim: `YANITSIZ_BEKLEME_AZAMI`; test: kısa).
    fn yanitsiz_bekleme(&self) -> std::time::Duration;
    /// Sahiplenilen backend'in rotasyon senkronu (üretim: `oturum_rotasyon_senkronu_baslat`).
    fn rotasyonu_baslat(&self, state: &AppState, port: u16);
    /// Profil kurulumu (üretim: `flow::install_profiles`).
    fn profilleri_kur(
        &self,
        manifest_raw: &str,
        profiles: &[String],
        root: &std::path::Path,
        on: &mut dyn FnMut(flow::Progress),
        control: &dyn Fn() -> net::Control,
    ) -> Result<(), flow::FlowError>;
    /// Onarım (üretim: `flow::repair`).
    fn onar(
        &self,
        manifest_raw: &str,
        root: &std::path::Path,
        on: &mut dyn FnMut(flow::Progress),
        control: &dyn Fn() -> net::Control,
    ) -> Result<(), flow::FlowError>;
    /// Kurulu backend'i başlat (üretim: `flow::start_backend`).
    fn backend_baslat(
        &self,
        root: &std::path::Path,
        on: &mut dyn FnMut(flow::Progress),
    ) -> Result<(std::process::Child, String, u16), flow::FlowError>;
    /// Profil kaldırma (üretim: `flow::remove_profiles`).
    fn profilleri_kaldir(
        &self,
        root: &std::path::Path,
        manifest: &pemf_launcher_core::Manifest,
        profiles: &[String],
        on: &mut dyn FnMut(flow::Progress),
    ) -> Result<flow::RemoveReport, flow::FlowError>;
    /// Kaldırmada izlenen backend'in sökümü (üretim: `stop_backend_for_teardown` — E-stop → kill → artakalan → port dosyası).
    fn sokum(&self, tracked: Option<(std::process::Child, u16)>, root: &std::path::Path, bellek: Arc<Mutex<Option<auth::Session>>>);
    /// Yükseltilmiş PowerShell betiği, çıkış kodlu (üretim: `ps_yukselterek_kos_kodlu` — UAC).
    fn ps_yukselterek_kos_kodlu(&self, betik: &str) -> Result<i32, String>;
    /// Kayıtlı NSIS kaldırıcısının yolu (üretim: çalışan exe'nin yanındaki `uninstall.exe`).
    fn kaldirici_yolu(&self) -> Option<std::path::PathBuf>;
    /// Kaldırıcıyı ayrık başlat (üretim: `spawn_uninstaller_detached`).
    fn kaldiriciyi_baslat(&self, yol: &std::path::Path) -> Result<(), String>;
    /// Başlatıcıdan çık (üretim: `app.exit(0)`) — kaldırıcı çalışan exe'yi silebilsin.
    fn cik(&self);
    /// Katman güncellemesinin seans / yakma kapısı (üretim: `aktif_seans_kapisi` — varsayılan port 8000'i yoklar).
    fn guncelleme_kapisi(&self, root: &std::path::Path) -> Result<(), String>;
    /// Katman güncellemesi (üretim: `flow::update_installed` — ağ + disk takası).
    fn guncelle(
        &self,
        manifest_raw: &str,
        root: &std::path::Path,
        on: &mut dyn FnMut(flow::Progress),
        control: &dyn Fn() -> net::Control,
    ) -> Result<flow::GeriAlmaBilgisi, flow::FlowError>;
    /// Sağlık kapısı backend'i, onaylanacak paket kimliğiyle (üretim: `flow::start_backend_kimlikli` — gerçek süreç).
    fn backend_baslat_kimlikli(
        &self,
        root: &std::path::Path,
        on: &mut dyn FnMut(flow::Progress),
        paket_kimligi: Option<&str>,
    ) -> Result<(std::process::Child, String, u16), flow::FlowError>;
    /// Açık uygulama penceresini yeni arayüzle yenile (üretim: `uygulama_penceresini_yenile`).
    fn uygulama_penceresini_yenile(&self, port: u16) -> bool;
    /// 2.4.5 #41: beklenmedik kapanan backend'i yeniden aç, iptal edilebilir (üretim: `flow::restart_backend` — gerçek süreç).
    fn backend_yeniden_baslat(
        &self,
        root: &std::path::Path,
        eski_port: u16,
        iptal: &dyn Fn() -> bool,
    ) -> Result<(std::process::Child, u16), flow::FlowError>;
    /// 2.4.5 #41: başlatıcı penceresini öne getir (üretim: "main" → `unminimize` + `set_focus`).
    fn baslaticiyi_one_getir(&self);
    /// DK (istem 61) madde 3: önbellek zip saklama kuralı — profil kurulumu / onarım başarıyla bitince ve sağlık kapısı geçince
    /// (üretim: `cache::zip_saklamasini_uygula` — gerçek disk ölçümü; kural ve eşik çekirdekte testli).
    fn zip_saklamasi(&self, manifest_raw: &str, root: &std::path::Path);
    /// Başlatıcı kurucusunu indir (üretim: `net::download_to_file` — sha / boyut / host denetimli, duraklat / iptal kablolu).
    fn kurucu_indir(
        &self,
        url: &str,
        hedef: &std::path::Path,
        boyut: u64,
        sha: &str,
        ilerleme: &mut dyn FnMut(u64, u64),
        control: &dyn Fn() -> net::Control,
    ) -> Result<u64, net::NetError>;
    /// Ayrı süreçli güncelleme penceresi (üretim: `guncelleme_penceresini_ac` — görünür pencere).
    fn guncelleme_penceresini_ac(&self, sfx: &str) -> Result<std::path::PathBuf, String>;
    /// Sessiz NSIS kurucusunu çalıştıracak yeniden başlatıcı (üretim: `spawn_update_relauncher`).
    fn yeniden_baslaticiyi_baslat(&self, kurucu: &std::path::Path, pencere: Option<&std::path::Path>) -> Result<(), String>;
    /// KP-7 A2: kayıtlı oturumun sessiz yenilemesi + sunucunun ret nedeni (üretim: `auth::refresh_budgeted` +
    /// `auth::son_yenileme_reddi` — duvar saati bütçeli ağ isteği).
    fn oturumu_yenile(&self, refresh_token: &str, eposta: &str) -> (Result<auth::Session, auth::AuthError>, Option<String>);
    /// KP-7 A2: e-posta + parola ile giriş (üretim: `auth::login_budgeted` — ağ).
    fn giris_yap(&self, eposta: &str, parola: &str) -> Result<auth::Session, auth::AuthError>;
    /// KP-7 A2: oturumun devredileceği backend portu (üretim: `backend::session_target_port` — izlenen yoksa port dosyası /
    /// varsayılan port `/api/health` imzasıyla doğrulanır; BLOKLAYAN HTTP).
    fn oturum_hedef_portu(&self, izlenen: Option<u16>, root: &std::path::Path) -> Option<u16>;
    /// KP-7 A2: backend'deki devredilmiş oturumu sil (üretim: `backend::clear_desktop_session` — best-effort).
    fn backend_oturumunu_temizle(&self, port: u16);
    /// KP-7 A2: çıkışı sunucuya bildir (üretim: `auth::logout` — best-effort, sonuç yutulur).
    fn aga_cikis_bildir(&self, jeton: &str);
}

fn snapshot_yazici(
    store: std::sync::Arc<Mutex<Option<serde_json::Value>>>,
    throttle_ms: u64,
) -> impl FnMut(flow::Progress) {
    let mut last = std::time::Instant::now();
    let mut any = false;
    // BG97: görüntü toplam yüzdeyi de taşır (arayüz yalnız SON görüntüyü okur; `Plan` olayı ekrana gitmez, toplayıcıyı kurar).
    let mut overall = pemf_launcher_core::overall_progress::OverallProgress::default();
    move |p: flow::Progress| {
        let Some(v) = overall.annotate(&p) else { return };
        if let flow::Progress::Downloading { done, total, .. } = &p {
            let son_parca = *total > 0 && *done >= *total;
            if any && !son_parca && last.elapsed() < std::time::Duration::from_millis(throttle_ms) {
                return;
            }
        }
        any = true;
        last = std::time::Instant::now();
        *store.lock().unwrap() = Some(v);
    }
}

/// INC-C-4 (R243 erken inceleme C-G3-1): kurulum / onarım / güncelleme / Başlat akışının ilerleme görüntüsü (`AppState.progress`, UI
/// 150 ms'de bir `get_progress` ile okur) akış BİTİNCE silinmiyordu → son değer (backend'i başlatan akışta `ready`) bir SONRAKİ akışın
/// başında, `izlenen_backendi_durdur`un E-stop + kill + 800 ms beklemesi boyunca okunuyor, UI onu "backend başladı" sanıp Duraklat /
/// İptal'i GİZLİYORDU (GB'lık indirme boyunca kullanıcı hapsoluyordu) ve "Uygulama penceresi açılıyor…" yazıyordu. Kurulum kilidi
/// ALINDIKTAN hemen sonra kurulur (kilit başkasındaysa o akışın görüntüsüne DOKUNULMAZ): görüntüyü HEMEN boşaltır ve akış hangi yoldan
/// biterse bitsin (başarı / duraklat / iptal / hata / `?`) düşerken yeniden boşaltır.
struct IlerlemeSonu(Arc<Mutex<Option<serde_json::Value>>>);

impl IlerlemeSonu {
    fn basla(store: &Arc<Mutex<Option<serde_json::Value>>>) -> Self {
        *store.lock().unwrap_or_else(|z| z.into_inner()) = None;
        IlerlemeSonu(store.clone())
    }
}

impl Drop for IlerlemeSonu {
    fn drop(&mut self) {
        *self.0.lock().unwrap_or_else(|z| z.into_inner()) = None;
    }
}

/// Senkron thread BİR KEZ başlar (C3/L7 çift-thread guard'ı). Bayrak `false→true` geçebiliyorsa
/// başlatılmalı (bu çağrı thread'i açar); başka thread zaten aktifse (`true`) atlanır. Saf ve
/// yan-etkisiz → doğrudan test edilebilir.
fn senkron_baslamali(aktif: &AtomicBool) -> bool {
    aktif
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_ok()
}

/// Rotasyon-senkron döngüsünün ardışık-başarısızlık sayacı kararı (F4, denetim 2026-08-24).
///
/// `pull_desktop_session` `None` döndüğünde `kesin_olu` = `backend_is_definitely_gone(port)`
/// (TCP REDDEDİLDİ = süreç yok). Kesin-ölüyse sayaç artar ve eşikte thread çıkar; aksi halde
/// (backend CANLI ama meşgul / oturum boş `{}` — loopback 5 sn'de yanıt vermeyebilir, TCP yine de
/// KABUL edilir) sayaç SIFIRLANIR ve thread YAŞAR. "meşgul ≠ ölü": uzun AI çıkarım yükünde
/// (backend.rs session_active timeout'u tam bu yüzden 10 sn) meşgul-timeout'u "ölü" saymak thread'i
/// öldürür ve o oturumun sonraki rotasyonlarını kaçırırdı → "Beni hatırla" aralıklı geri gelirdi.
fn rotasyon_ardisik(kesin_olu: bool, ardisik: u32, esik: u32) -> (u32, bool) {
    if kesin_olu {
        let yeni = ardisik.saturating_add(1);
        (yeni, yeni >= esik)
    } else {
        (0, false)
    }
}

/// Backend'teki devir oturumunu periyodik okuyup DÖNDÜRÜLEN jetonu diske işler.
///
/// KP-6 D2 (madde 6): `oturum_rotasyon_senkronu_baslat`ın (shell.rs, İNCE S kabuğu) GÖVDESİ — kurulum kökü ve yoklama aralığı ENJEKTE
/// (üretim: gerçek kök + 60 sn; test: geçici kök + kısa aralık, rastgele portta sahte backend). Döngü, guard ve çekme AYNEN. Thread açıldıysa
/// tutamacı döner (testler bitişini bekler; kabuk yok sayar).
fn oturum_rotasyon_senkronu_baslat_ile(
    aktif: Arc<AtomicBool>,
    port: u16,
    bellek: Arc<Mutex<Option<auth::Session>>>,
    root: std::path::PathBuf,
    aralik: std::time::Duration,
) -> Option<std::thread::JoinHandle<()>> {
    // ÇİFT-THREAD GUARD (C3/L7, denetim 2026-08-24): sahiplenme dalı (`start_installed` →
    // `detect_running_backend`) her Başlat'ta koşabilir ve `state.proc`a KOYMAZ; guard olmadan her
    // çağrı yeni bir thread biriktirirdi. Bir thread aktifken yenisi açılmaz.
    if !senkron_baslamali(&aktif) {
        return None;
    }
    Some(std::thread::spawn(move || {
        let mut ardisik_hata = 0u32;
        loop {
            std::thread::sleep(aralik);
            match backend::devir_cek(port, &root) {
                backend::DevirCekme::Oturum(s) => {
                    ardisik_hata = 0;
                    let _ = secret_store::rotasyonu_isle(&root, &s);
                    bellek_rotasyonu_uygula(&bellek, &s); // [S4] bellek de taze kalsın
                }
                // 2026-10-18 (sahip kararı): pencerede "Çıkış Yap" → launcher kaydı + belleği HEMEN temizlenir.
                backend::DevirCekme::Cikis => {
                    ardisik_hata = 0;
                    pencere_cikisini_uygula(&root, &bellek);
                }
                backend::DevirCekme::Yok => {
                    // F4 (denetim 2026-08-24): None'ı sınıfla — backend KESİN ÖLÜ mü (TCP reddedildi)
                    // yoksa CANLI ama meşgul/oturum-boş mu? Yalnız kesin-ölüde say; meşgul-timeout
                    // (uzun AI yükü) thread'i öldürmemeli (bkz. rotasyon_ardisik).
                    let kesin_olu = backend::backend_is_definitely_gone(port);
                    let (yeni, cik) = rotasyon_ardisik(kesin_olu, ardisik_hata, 5);
                    ardisik_hata = yeni;
                    if cik {
                        break;
                    }
                }
            }
        }
        // Thread bitti → bayrağı serbest bırak: sonraki backend (farklı port) için yeniden
        // başlatılabilsin. Aksi halde guard bir daha hiç açılmaz ve rotasyon kalıcı dururdu.
        aktif.store(false, Ordering::Release);
    }))
}

/// Uygulamayı AYRI bir pencerede aç — client/profil penceresi ("main") AÇIK KALIR (kullanıcı isteği:
/// Başlat'a basınca client kapanmasın, uygulama ikinci pencerede açılsın). Zaten açık bir "app"
/// penceresi varsa onu tazele + öne getir (ikinci Başlat yeni pencere YIĞMASIN). WebView2 cache-bust
/// korunur. Her pencere kapanınca on_window_event Destroyed → backend GÜVENLE durur (E-stop + kill);
/// "main" açık kaldığı için "app" kapanınca kullanıcı client'a döner. Oluşturma imkânsızsa tarayıcıya düş.
/// Uygulama penceresinin TAM URL'si (denetim 2026-09-06, profil kaldirma).
///
/// `?profiles=home,vet` → uygulama (pf `installedModes()`) yalniz KURULU profilleri sunar;
/// kaldirilan profil arayuzden de duser. Ardindan WebView2 onbellek-kiricisi (`_=<ms>`):
/// kalıcı user-data-folder aynı origin'de (127.0.0.1:8000) ESKİ index.html'i cache'ler → eski
/// bundle yüklenip "hata" verir (Chrome'da yok, WebView2'de kalır). Zaman-damgalı query her
/// açılışta TAZE index.html çektirir; referans ettiği hash'li JS zaten yeni adla taze gelir.
/// Saf parcalar core'da (`flow::uygulama_url` / `flow::onbellek_kirici`) → testte olculur.
fn uygulama_url(port: u16, installed: &[String]) -> String {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    flow::onbellek_kirici(&flow::uygulama_url(port, installed), ts)
}

/// LN L9 · D2.E01 (WebView2 kolu) · İG-6.20: uygulama penceresindeki indirmenin kararı (saf — testli). Eskiden `on_download`
/// kayıtlı DEĞİLDİ → indirme WebView2'nin varsayılanına kalıyordu (saha notu 09-11 `downloadFile.ts`: "sessizce ölüyordu"; wry kaynağı:
/// işleyici yoksa `DownloadStarting`'e abone olunmaz). Artık açık karar:
///   * uygulamanın KENDİ kökeni (`http://127.0.0.1:<port>` / `localhost` / `[::1]`), o kökenin `blob:` adresi ve `data:` → İZİN
///     (WebView2'nin önerdiği hedef: kullanıcının İndirilenler klasörü);
///   * başka bir http(s) adresi → uygulama penceresinde İNDİRİLMEZ, varsayılan tarayıcıda açılır (kullanıcı indirmeyi orada görür);
///   * başka köken `blob:`'u ve diğer şemalar (`file:` …) → RED.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum IndirmeKarari {
    Izin,
    TarayicidaAc,
    Reddet,
}

fn yerel_koken_mi(u: &tauri::Url, port: u16) -> bool {
    u.scheme() == "http" && matches!(u.host_str(), Some("127.0.0.1" | "localhost" | "[::1]")) && u.port_or_known_default() == Some(port)
}

fn indirme_karari(url: &str, port: u16) -> IndirmeKarari {
    let Ok(u) = url.parse::<tauri::Url>() else { return IndirmeKarari::Reddet };
    match u.scheme() {
        "data" => IndirmeKarari::Izin,
        // `blob:http://127.0.0.1:8000/<uuid>` — iç adres yolda; yalnız uygulamanın kendi kökeni.
        "blob" => match u.path().parse::<tauri::Url>() {
            Ok(ic) if yerel_koken_mi(&ic, port) => IndirmeKarari::Izin,
            _ => IndirmeKarari::Reddet,
        },
        "http" | "https" if yerel_koken_mi(&u, port) => IndirmeKarari::Izin,
        "http" | "https" => IndirmeKarari::TarayicidaAc,
        _ => IndirmeKarari::Reddet,
    }
}

/// KP-5 B3: `on_download` olayının kabuktan bağımsız özeti (Tauri `DownloadEvent` `non_exhaustive` — bilinmeyen tür kabukta `true`).
enum IndirmeOlayi<'a> {
    Istek(&'a tauri::Url),
    Bitti(bool),
}

/// `on_download` kararı (`true` = WebView2 indirsin) — KP-5 B3 (sahip kararı 2b): `indirme_olayi`ndan ayrıldı, davranış AYNI; dış
/// adresi açan `ac` ENJEKTE (kabuk: gerçek tarayıcı). `Bitti` yalnız başarıyı günlüğe yazar — dosya ADI / yolu yazılmaz (rapor /
/// yedek adları hasta adı taşıyabilir).
fn indirme_olayi_karari(olay: IndirmeOlayi<'_>, port: u16, ac: impl FnOnce(&str)) -> bool {
    match olay {
        IndirmeOlayi::Istek(url) => match indirme_karari(url.as_str(), port) {
            IndirmeKarari::Izin => true,
            IndirmeKarari::TarayicidaAc => {
                ac(url.as_str());
                false
            }
            IndirmeKarari::Reddet => {
                eprintln!("[indirme] reddedildi (sema {})", url.scheme());
                false
            }
        },
        IndirmeOlayi::Bitti(success) => {
            eprintln!("[indirme] bitti: basari={success}");
            true
        }
    }
}

/// Uygulama penceresinden istenen yeni pencerenin kararı (`window.open`, `target="_blank"`): uygulama içinde pencere AÇILMAZ; dış
/// http(s) adresi `open` ile varsayılan tarayıcıya gider, gerisi yok sayılır (ölçüt `indirme_karari`ndaki ile AYNI).
fn open_external_link(url: &tauri::Url, port: u16, open: impl FnOnce(&str)) {
    if indirme_karari(url.as_str(), port) == IndirmeKarari::TarayicidaAc {
        open(url.as_str());
    }
}

/// INC-C-28: açık uygulama penceresinin BAĞLI olduğu backend portu. Pencere kapanımları (`on_download`, `on_page_load` — shell.rs) kurulurken
/// yakalanan portla kalıyordu: backend yeniden başlayıp başka porta geçince PDF / CSV indirmesi (`blob:` — kendi kökeni) "başka köken" diye
/// REDDEDİLİYOR, yükleme doğrulaması ölü portu yokluyordu. Pencere açılırken ve yenilenirken yazılır, kapanımlar O AN okur.
static PENCERE_PORTU: AtomicU16 = AtomicU16::new(0);

/// 2.4.5 #41: açık uygulama penceresi, backend kapalıyken yüklendi (kullanıcı F5'e bastı) → WebView hata sayfasında, kendini yenilemez.
/// Bekçi backend'i aynı portta açsa da pencereyi yenilemesi gerekir.
static PENCERE_SAYFASI_OLU: AtomicBool = AtomicBool::new(false);

/// `on_page_load`un sağlık yoklaması; son sonuç bekçi için saklanır.
fn pencere_sayfasi_saglikli_mi(port: u16) -> bool {
    let saglikli = backend::probe_pemf_backend(port);
    PENCERE_SAYFASI_OLU.store(!saglikli, Ordering::Release);
    saglikli
}

/// Güncelleme indirme sayfası adresinin denetimi (`open_url` tarayıcıda açmadan ÖNCE) — KP-5 B3 (sahip kararı 2b): kabuktan ayrıldı,
/// davranış AYNI. Manifest host-pinli kaynaktan gelir; yine de savunma: yalnız https + bilinen indirme host'ları (poisoned-manifest
/// keyfi/zararlı URL açamasın). Sondaki "/" şart → "github.com.evil" ve userinfo (github.com@evil) hileleri geçmez.
fn indirme_adresi_denetle(url: &str) -> Result<(), String> {
    // #138: ham "https://github.com/" YERİNE ürün-repo önekine daralt → zehirli manifest keyfi bir
    // GitHub repo'suna (SHA'sız indirme) yönlendiremez.
    const ALLOWED: [&str; 2] = [
        "https://pemf-vet-web.vercel.app/",
        "https://github.com/mert61-python/pemf-update/",
    ];
    if !ALLOWED.iter().any(|p| url.starts_with(p)) {
        return Err(pemf_launcher_core::lang::t_ile("rust.hata.indirmeAdresiIzinsiz", &[("url", &url.to_string())]));
    }
    // Derinlik-savunması: open_browser artık rundll32 kullansa da (kabuk yok), manifest-türevi
    // URL'yi asla riske atma — kabuk-metakarakteri, kontrol-karakteri veya boşluk içeren URL'yi
    // reddet. Meşru GitHub/Vercel indirme URL'lerinde bunlar bulunmaz.
    if url.len() > 2048 || url.chars().any(|c| c.is_control() || "&|^<>\"'`{} \t\r\n".contains(c)) {
        return Err(pemf_launcher_core::lang::t("rust.hata.indirmeAdresiGecersizKarakter"));
    }
    Ok(())
}

/// KP-5 B3 (sahip kararı 2b): yardımcı batch YOLUNUN denetimi — `yardimci_batch_baslat`tan ayrıldı, davranış AYNI. Yol UTF-8
/// olmalı; `"` / CR / LF `cmd /S /C ""<yol>""` alıntısını bozar → reddedilir.
#[cfg(windows)]
fn yardimci_batch_yolu(bat: &std::path::Path) -> Result<&str, String> {
    let yol = bat.to_str().ok_or_else(|| pemf_launcher_core::lang::t("rust.hata.yardimciBatchYoluUtf8"))?;
    if yol.contains('"') || yol.contains('\r') || yol.contains('\n') {
        return Err(pemf_launcher_core::lang::t("rust.hata.yardimciBatchYoluGuvensiz"));
    }
    Ok(yol)
}

/// KP-5 B3: erken ölen (300 ms içinde rc≠0) yardımcı batch'in iletisi — çıkış kodu yoksa "yok" — `yardimci_batch_baslat`tan ayrıldı.
#[cfg(windows)]
fn yardimci_hemen_sonlandi_iletisi(kod: Option<i32>, bat: &std::path::Path) -> String {
    let kod = kod.map(|k| k.to_string()).unwrap_or_else(|| pemf_launcher_core::lang::t("rust.hata.yok"));
    let yol = bat.display().to_string();
    pemf_launcher_core::lang::t_ile("rust.hata.yardimciHemenSonlandi", &[("kod", &kod), ("yol", &yol)])
}

/// Ev dizini için ortam-değişkeni ÖNCELİK sırası (saf → test edilebilir; env yarışı yok).
fn home_var_order(windows: bool) -> (&'static str, &'static str) {
    if windows {
        ("USERPROFILE", "HOME")
    } else {
        ("HOME", "USERPROFILE")
    }
}

/// KP-4 A2c (Y257 a): `detect_environment_blocking`'in gövdesi — kök ENJEKTE (testte sahte kök; gerçek kurulum / gerçek ortam okunmaz).
fn ortam_algila(root: &std::path::Path) -> Environment {
    // ⚠️ HER ŞEYDEN ÖNCE: yarım kalan çalışma-zamanı takasını kurtar. Güncellemenin iki `rename`i
    // arasında kapanma olduysa `runtime` diskte YOKTUR ve aşağıdaki `already_installed` kontrolü
    // "kurulu değil" der — kullanıcı, çalışan bir kurulumu olduğu hâlde sıfırdan kurulum ekranı
    // görür. (bkz. flow::yarim_takasi_kurtar)
    // DC-01 (INC-C-36): YALNIZ kurulum kilidi boşsa — başka pencere takası yaparken "yarım" görünen ağaç onun çalışma alanıdır.
    if pemf_launcher_core::flow::yarim_takasi_kilitle_kurtar(root) {
        eprintln!("[kurtarma] yarim kalan calisma-zamani takasi onarildi");
    }
    ortam_ozeti(root)
}

fn ortam_ozeti(root: &std::path::Path) -> Environment {
    let root = root.to_path_buf();
    Environment {
        platform: platform::current().to_string(),
        launcher_version: env!("CARGO_PKG_VERSION").to_string(),
        // ⚠️ YALNIZ exe'ye BAKMA (bkz. flow::kurulum_saglam_mi): `install_profiles` atomik
        // değildir; açma sırasında kapanma olursa exe yazılmış ama `_internal/frontend` yarım
        // kalmış olabilir → client "Hazır!" der, Başlat anlaşılmaz hatayla düşer.
        already_installed: pemf_launcher_core::flow::kurulum_saglam_mi(&root),
        installed_profiles: install::read_installed_profiles(&root),
        pending_profiles: install::read_pending(&root),
        kurulum_suruyor: install::kurulum_kilidi_tutuluyor_mu(&root),
        install_root: root.to_string_lossy().into_owned(),
    }
}

/// KP-4 A2c (Y257 a): `fetch_profiles_blocking`'in gövdesi — manifest ÇEKİCİSİ ve kök (`su_root`) ENJEKTE (ağ / gerçek kök YOK).
fn profilleri_getir(
    cek: impl FnOnce() -> Result<String, net::NetError>,
    su_root: &std::path::Path,
) -> Result<serde_json::Value, String> {
    let raw = cek()
        .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.manifestIndirilemedi", &[("e", &e.to_string())]))?;

    let manifest =
        pemf_launcher_core::Manifest::parse(&raw).map_err(|e| e.to_string())?;

    // Bu platformun paketi yayınlanmamışsa KULLANICIYA ŞİMDİ söyle — 2 GB
    // indirdikten sonra değil.
    //
    // ⚠️ 2026-09-10: burada `runtime_for_current_platform().is_ok()` yazıyordu — yalnız
    // tek-parça `runtimes`e bakıyordu. `base.zip` manifestten çıkarılınca (layers doluyken)
    // sahadaki HER istemci "paket yayınlanmadı" deyip kilitlendi. Karar core'a taşındı ve
    // orada testlerle pinlendi (`Manifest::platform_desteklenir`); burada satır içi mantık
    // BIRAKMAYIN — bu dosyada test yok, o yüzden kapı sessizce kırılabiliyordu.
    let supported = manifest.platform_desteklenir();
    let mut profiles: Vec<&str> = manifest.models.keys().map(|s| s.as_str()).collect();
    profiles.sort_unstable();

    // OTO-GÜNCELLEME: launcher thin-bootstrapper. Manifest'teki en son launcher sürümü kendi sürümümüzden yeniyse UI onu onay
    // penceresine koyar (`guncelleme_ozeti`; GÜNCELLEME ONAYI Y253 / Y254 — 2026-11-06'ya dek SESSİZCE kuruluyordu); kullanıcı
    // onaylarsa (ya da güncelleme ZORUNLUYSA) `apply_self_update` indirir, kurar ve yeniden başlatır. Yalnız sürüm/url varsa
    // (eski manifest) UI "yeni sürüm var" bildirir. İnternet yoksa fetch_profiles zaten hata verir → kontrol hiç çalışmaz.
    let current_launcher = env!("CARGO_PKG_VERSION");
    // DENETİM 2026-08-04 (P2 — sonsuz döngü): kayıtlı deneme hedefine ULAŞTIYSAK güncelleme
    // gerçekten uygulanmış → sayacı temizle. Ulaşamadıysak sayaç durur ve N denemeden sonra
    // OTOMATİK kurulum kapanır (bildirim kalır, kullanıcı elle indirebilir).
    if let Some((tried, _)) = install::read_selfupdate_attempt(su_root) {
        if tried == current_launcher {
            install::clear_selfupdate_attempt(&su_root);
        }
    }
    // LN L12: karar çekirdekte TEK yerde (`Manifest::launcher_guncellemesi` — yalnız yayındaki sürüm YENİYSE; eşit / eski → yok).
    let update = manifest.launcher_guncellemesi(current_launcher).map(|l| {
        serde_json::json!({
            "version": l.version,
            "url": l.url,
            "installer_url": l.installer_url,
            "sha256": l.sha256,
            "size": l.size,
            // `false` ise UI onay penceresine KOYMAZ (döngü kırıcı) ama bildirimi gösterir.
            //
            // ⚠️ 2026-08-09 (Tier 1): `rollout` KAPISI EKLENDİ. Runtime katmanlarında bu fren
            // vardı ama güncellemeyi YÖNETEN bileşenin kendisinde yoktu: bozuk bir launcher
            // yayını bir sonraki açılışta sahadaki HER cihaza gidiyordu ve — runtime'ın
            // aksine — geri çekmenin yolu kalmıyordu (yeni launcher artık eskisini
            // çalıştırmıyor). Manifest'te `launcher.rollout: 0` yazmak yayını ANINDA durdurur.
            // Bildirim yine görünür; yalnız SESSİZ kurulum beklemeye alınır.
            "auto": install::selfupdate_auto_allowed(&su_root, &l.version)
                && install::rollout_dilimi(&su_root) < l.rollout,
            "rollout_bekliyor": install::rollout_dilimi(&su_root) >= l.rollout,
        })
    });

    Ok(serde_json::json!({
        "version": manifest.version,
        "schema": manifest.schema,
        "profiles": profiles,
        "platform_supported": supported,
        "platform": platform::current(),
        "current_launcher": current_launcher,
        "update": update,
        "raw": raw,
    }))
}

/// SEÇİLEN PROFİLLERİ kur ve başlat. İlerleme `get_progress` yoklamasıyla okunur.
/// `profiles`: bir veya birden çok profil ("home"/"vet"/"research") — çoklu seçim desteklenir.
///
/// KP-6 D4 (madde 6): `install_and_launch` komutunun (shell.rs, İNCE S kabuğu) GÖVDESİ — kök ve dış bağ (`KomutOrtami`: pencere / olay /
/// devir / gerçek akış) ENJEKTE. Kilit, sıra, sonuç eşlemesi ve temizlik AYNEN.
async fn install_and_launch_ile<O: KomutOrtami>(
    ortam: &O,
    state: &AppState,
    root: std::path::PathBuf,
    manifest_raw: String,
    profiles: Vec<String>,
) -> Result<serde_json::Value, String> {
    // ⚠️ EŞZAMANLI CLIENT KAPISI — `stop_tracked_backend`ten ÖNCE. İkinci bir client penceresi
    // açıksa ve kurulum yapıyorsa, buradan devam etmek onun `runtime.new`ini ezer VE aşağıdaki
    // durdurma onun backend'ini (muhtemelen SÜREN SEANSI) öldürür. Kilit alınamıyorsa hiçbir
    // şeye dokunmadan dönülür. (bkz. install::kurulum_kilidi_al)
    let _kilit = install::kurulum_kilidi_al(&root)?;
    // INC-C-4: önceki akışın görüntüsü (`ready`) durdurma süresince okunmasın; bu akışın görüntüsü de bitince silinir.
    let _ilerleme = IlerlemeSonu::basla(&state.progress);
    // Yeniden-kurulum: çalışan backend varsa ÖNCE güvenle durdur (exe kilidi + port çakışması).
    ortam.izlenen_backendi_durdur(state, &root);
    // ⚠️ SIRA ÖNEMLİ (denetim 2026-08-04): migrasyon `write_pending`'DEN ÖNCE olmalı.
    // `migrate_legacy_install_root` ilk satırında `if install_root.exists() { return; }` der;
    // `write_pending` ise `create_dir_all(install_root)` yapar. Migrasyon şimdiye kadar yalnız
    // `flow::install_profiles` içinden (spawn_blocking'in İÇİNDE, yani buradan SONRA) çağrıldığı
    // için kök ARTIK VAR oluyordu ve migrasyon HER ZAMAN erken dönüyordu → eski boşluksuz
    // `PEMFVetClient` kurulumundan yükseltenler ~2.6 GB payload'u HER SEFERİNDE yeniden indiriyordu.
    // (flow.rs'teki çağrı idempotent olduğu için orada KALIYOR — kütüphane yolu da korunsun.)
    install::migrate_legacy_install_root(&root);
    // Açılışta "devam et?" için seçimi kaydet (internet kesilir/laptop kapanırsa .part + bu dosya kalır).
    install::write_pending(&root, &profiles);
    state.control.store(CTL_RUN, Ordering::Relaxed);

    // Ağır iş: bloklayan çağrılar UI thread'ini dondurmasın.
    let ortam2 = ortam.clone();
    let root2 = root.clone();
    let store = state.progress.clone();
    let ctrl = state.control.clone();
    let onarim = state.onarim_gerekli.clone();
    // [5.10] İptal dalı, arka plan ön-indirmesinin .part'ını koruyabilsin diye (aşağıda).
    let manifest_raw_iptal = manifest_raw.clone();
    let result: Result<InstallOutcome, String> = tauri::async_runtime::spawn_blocking(move || {
        let mut on = ortam2.ilerleme_yazici(store);
        let control = || match ctrl.load(Ordering::Relaxed) {
            CTL_PAUSE => net::Control::Pause,
            CTL_CANCEL => net::Control::Cancel,
            _ => net::Control::Continue,
        };
        match ortam2.profilleri_kur(&manifest_raw, &profiles, &root2, &mut on, &control) {
            // DK madde 3: profil kurulumu bitti → zip saklama kuralı (kilit hâlâ bizde; yer darsa kurulu zip'ler silinir).
            Ok(()) => ortam2.zip_saklamasi(&manifest_raw, &root2),
            Err(flow::FlowError::Net(net::NetError::Paused)) => return Ok(InstallOutcome::Paused),
            Err(flow::FlowError::Net(net::NetError::Cancelled)) => return Ok(InstallOutcome::Cancelled),
            // #109: açma da iptal edilebilir. Bu bir HATA değil kullanıcı kararıdır — aynı
            // "cancelled" durumuna düşmeli, yoksa UI kırmızı bir arıza mesajı gösterir.
            Err(flow::FlowError::Extract(extract::ExtractError::Cancelled)) => {
                return Ok(InstallOutcome::Cancelled)
            }
            Err(e) => {
                if flow::onarim_gerekir_mi(&e) {
                    onarim.store(true, Ordering::Relaxed); // INC-C-35 (7)
                }
                return Err(e.to_string());
            }
        }
        ortam2.backend_baslat(&root2, &mut on)
            .map(|(c, u, p)| InstallOutcome::Ready(c, u, p))
            .map_err(|e| e.to_string())
    })
    .await
    .unwrap_or_else(|e| Err(pemf_launcher_core::lang::t_ile("rust.hata.kurulumGorevCoktu", &[("e", &e.to_string())])));

    match result {
        Ok(InstallOutcome::Ready(child, url, port)) => {
            // Oturumu pencere AÇILMADAN ÖNCE devret (bkz. hand_off_session).
            ortam.oturumu_devret(state, port).await;
            ortam.uygulama_penceresini_yenile(port); // DC-05: açık pencere durdurulan backend'in sayfasında / portunda kalmasın
            ortam.backend_hazir(state, child, &url, port);
            state.onarim_gerekli.store(false, Ordering::Relaxed);
            install::clear_pending(&root); // kurulum bitti → yarım-kalma kaydını temizle
            Ok(serde_json::json!({ "status": "ready", "url": url }))
        }
        // Duraklatıldı: .part + pending KORUNUR → "Devam Et" ile Range'den sürer.
        Ok(InstallOutcome::Paused) => Ok(serde_json::json!({ "status": "paused" })),
        // İptal: yarım .part + pending SİLİNİR → seçim ekranına dön.
        Ok(InstallOutcome::Cancelled) => {
            install::clear_pending(&root);
            // [5.10] (sahip onayı 2026-08-20): eski `&[]` yorumu "yabancı .part sorunu
            // discard_pending yolundaydı" diyordu — EŞZAMANLILIKTA yanlış: ön-indirme kilidi
            // yalnız yoklayıp BIRAKIR ve kilitsiz indirir; kurulumdan ÖNCE başlamış bir arka
            // plan ön-indirmesi bu iptal sırasında hâlâ yazıyor olabilir. `&[]` onun ≤1,4 GB
            // .part'ını da siliyordu (FILE_SHARE_DELETE silmeyi kabul eder, sonraki rename
            // düşer) — discard_pending'in 2026-08-17'de kapattığı sınıfın aynısı. Aynı koruma:
            // güncel PLANIN .part'ları korunur; bu iptalin kendi aktif .part'ını net.rs zaten
            // siler, kurulu-olmayan cihazda plan boş → tümü silinir (ilk-kurulum sözleşmesi).
            install::clear_partials(&root, &flow::plan_part_paths(&manifest_raw_iptal, &root));
            Ok(serde_json::json!({ "status": "cancelled" }))
        }
        Err(e) => Ok(durdurulduktan_sonra_hata(e)),
    }
}

/// DC-04 (INC-C-33, güncellemedeki INC-C-28 kuralının kurulum / Onar eşi): backend DURDURULDUKTAN sonraki hata `status: "failed"` ile döner —
/// arayüz uygulamanın durduğunu bilir ve onu yeniden açar. `Err` = hiçbir şeye dokunulmadan ret (kilit başka pencerede · seans sürüyor).
fn durdurulduktan_sonra_hata(neden: String) -> serde_json::Value {
    serde_json::json!({ "status": "failed", "reason": neden })
}

/// YS3 d · B12: Başlat'ın "app" penceresi söküm bekleme azamisi — olağan kapanış (STOP + kuyruk boşaltma + son oturum ≤ 2 sn + kill)
/// birkaç saniyede biter; dolarsa (ör. kart yazılımı yakılırken kapanış bekliyor) Başlat eylem söyleyen hatayla döner, kapanmakta olan
/// backend'e pencere AÇILMAZ.
const BASLAT_SOKUM_BEKLEME_AZAMI: std::time::Duration = std::time::Duration::from_secs(15);

/// YS3 d · B12: "app" penceresinin arka plan söküm işi (`AppState.teardown`) bitene dek en çok `azami` bekler; bitti mi (iş yoksa hemen
/// `true`). Tutamağı ALMAZ (yalnız `is_finished`): ana pencere kapanışı onu yine `join` eder — süreç E-stop uçarken ÇIKMAZ (değişmez).
fn sokum_bitene_kadar_bekle(teardown: &Mutex<Option<std::thread::JoinHandle<()>>>, azami: std::time::Duration) -> bool {
    let bas = std::time::Instant::now();
    loop {
        if teardown.lock().unwrap().as_ref().is_none_or(|h| h.is_finished()) {
            return true;
        }
        if bas.elapsed() >= azami {
            return false;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}

/// YS3 d · B12: uygulama penceresi yüklemesi BİTTİĞİNDE backend imzalı sağlık yoklamasını (`/api/health`, PEMF imzası) geçmiyorsa
/// sayfa WebView'in "bağlanmayı reddetti" hata sayfasıdır ve KENDİNİ YENİLEMEZ → en çok `deneme` kez `aralik` arayla yokla; backend
/// yanıt verince pencereyi aynı adrese yeniden yönlendir. Sağlıklı yüklemede hiçbir şey yapmaz. Dönüş: yeniden yönlendirildi mi.
fn pencere_yuklemesini_dogrula(saglikli: &dyn Fn() -> bool, yenile: &dyn Fn(), deneme: u32, aralik: std::time::Duration) -> bool {
    if saglikli() {
        return false;
    }
    for _ in 0..deneme {
        std::thread::sleep(aralik);
        if saglikli() {
            yenile();
            return true;
        }
    }
    false
}

/// YS3 d · B12: pencere yükleme doğrulamasının deneme sayısı / aralığı (en çok ~10 sn).
const PENCERE_YENIDEN_DENEME: u32 = 5;
const PENCERE_YENIDEN_ARALIK: std::time::Duration = std::time::Duration::from_secs(2);

/// DC-06 (INC-C-36): Başlat'ın yanıt vermeyen backend'i bekleme azamisi ve yoklama aralığı. Yük altındaki backend birkaç saniyede toparlar;
/// kimlik yoklamasının kendisi de 2 sn sürer.
const YANITSIZ_BEKLEME_AZAMI: std::time::Duration = std::time::Duration::from_secs(8);
const YANITSIZ_YOKLAMA: std::time::Duration = std::time::Duration::from_millis(500);

/// Başlat'ın kararı (`baslat_karari`).
#[derive(Debug, PartialEq, Eq)]
enum BaslatKarari {
    /// Kanıtlı backend çalışıyor → sahiplen.
    Sahiplen(u16),
    /// Açık pencerenin backend'i yanıt veriyor ama sahiplik kanıtı yok → o pencereye dön (oturum DEVREDİLMEZ).
    PencereyeDon(u16),
    /// Çalışan backend yok → yenisini başlat.
    YeniBaslat,
    /// Backend ayakta ama süre boyunca yanıt vermedi → ikinci süreç AÇILMAZ, neden söylenir.
    Yanitsiz,
}

/// 🔴 INC-C-34 (1) (G5b6-GY-1, ACİL DURDUR yolu) + DC-06 (INC-C-36 GY-4): sahiplenme yoklaması 2 sn'liktir; yük altında onu kaçıran CANLI
/// backend varken ikincisi başlarsa açık pencere (ACİL DURDUR istekleri dahil) bobini süren süreçten koparılıp kartı süremeyen yenisine
/// gider. Açık pencerenin backend'i — pencere kapalıysa bu kurulumun kendi backend süreci — kesin ölü değilse yenisi BAŞLATILMAZ. Yanıt
/// vermiyorsa en çok `yanitsiz_bekleme` kadar yeniden sorulur; o sürede toparlarsa sahiplenilir. BLOKLAR (HTTP + bekleme).
fn baslat_karari<O: KomutOrtami>(ortam: &O, root: &std::path::Path) -> BaslatKarari {
    let bas = std::time::Instant::now();
    loop {
        if let Some(port) = ortam.calisan_backend(root) {
            return BaslatKarari::Sahiplen(port);
        }
        let pencere = ortam.acik_pencere_portu().map(|p| (p, backend::port_durumu(p)));
        if let Some((port, backend::PortDurumu::Yanitliyor)) = pencere {
            return BaslatKarari::PencereyeDon(port);
        }
        if !matches!(pencere, Some((_, backend::PortDurumu::Yanitsiz))) && !ortam.yanitsiz_backend(root) {
            return BaslatKarari::YeniBaslat;
        }
        if bas.elapsed() >= ortam.yanitsiz_bekleme() {
            return BaslatKarari::Yanitsiz;
        }
        std::thread::sleep(YANITSIZ_YOKLAMA);
    }
}

/// DC-05 (INC-C-33): açık pencere ÖLÜ bir backend'in portundaysa çalışan backend'e yönlendirilir, sonra öne getirilir. Eski portta backend
/// hâlâ canlıysa pencereye DOKUNULMAZ (INC-C-34 (1): ACİL DURDUR istekleri bobini süren süreçten koparılmaz).
fn pencereyi_calisana_bagla<O: KomutOrtami>(ortam: &O, port: u16) {
    if ortam.acik_pencere_portu().is_some_and(|p| p != port && !backend::backend_canli_sayilir(p)) {
        ortam.uygulama_penceresini_yenile(port);
    }
    ortam.uygulama_penceresini_ac(port);
}

/// Başlat: KURULU uygulamanın backend'ini başlat (indirme YOK). Zaten çalışıyorsa tarayıcıyı
/// yeniden açar. "Hazır!" ekranındaki büyük Başlat düğmesi bunu çağırır.
///
/// KP-6 D4 (madde 6): `start_installed` komutunun (shell.rs, İNCE S kabuğu) GÖVDESİ — kök ve dış bağ (`KomutOrtami`) ENJEKTE; zaten-çalışıyor
/// / sahiplenme (önce çek → sonra devret → rotasyon) / yeni başlatma dalları AYNEN.
async fn start_installed_ile<O: KomutOrtami>(ortam: &O, state: &AppState, root: std::path::PathBuf) -> Result<String, String> {
    if !install::backend_path(&root).exists() {
        // DC-01: başka pencere tam takas yaparken exe bir an yerinde değildir → "kurulu değil" yanlış neden olurdu
        return Err(if install::kurulum_kilidi_tutuluyor_mu(&root) {
            pemf_launcher_core::lang::t("rust.hata.baslatBaskaPencereKuruyor")
        } else {
            pemf_launcher_core::lang::t("rust.hata.uygulamaKuruluDegil")
        });
    }
    // YS3 d · B12 (YG2, LattePanda): "app" penceresi kapatılıp HEMEN Başlat → kapanış işi (Destroyed: STOP → yakma beklemesi → son
    // oturum → kill → port dosyası; ARKA PLANDA) backend'i henüz öldürmemişken o backend imzalı sağlık yoklamasını GEÇİYOR, aşağıdaki
    // `calisan_backend` onu "çalışıyor" sayıp SAHİPLENİYOR ve pencereyi ona açıyordu; iş backend'i öldürünce WebView "127.0.0.1
    // bağlanmayı reddetti" gösteriyordu (kendini yenilemiyordu). Uçuştaki söküm BİTMEDEN çalışan backend ARANMAZ; bitmezse pencere
    // açılmaz, eylem söylenir. Kapanış sırası DEĞİŞMEZ (bobin her kill'den önce durur; benimsenen backend kapanışta durdurulmaz).
    let sokum = state.teardown.clone();
    let azami = ortam.baslat_sokum_azami();
    let bitti = tauri::async_runtime::spawn_blocking(move || sokum_bitene_kadar_bekle(&sokum, azami)).await.unwrap_or(false);
    if !bitti {
        return Err(pemf_launcher_core::lang::t("rust.hata.uygulamaHalaKapaniyor"));
    }
    // Zaten bu oturumda çalışıyorsa: yeni süreç başlatma, uygulamayı pencerede tekrar göster.
    // #41: bekçi tam o sırada yeniden açıyorsa önce o biter (yarımsa bırakır, açtıysa aşağıda bulunur); iki süreç aynı anda açılmaz.
    if state.proc.lock().unwrap().is_none() {
        kurtarmayi_kes(state).await;
    }
    let running_port = state.proc.lock().unwrap().as_ref().map(|(_, p)| *p);
    if let Some(port) = running_port {
        state.bekci.izle();
        // İDEMPOTENT: kullanıcı arada "Çıkış yap"/"Giriş yap" yapmış olabilir → oturumu tazele.
        ortam.oturumu_devret(state, port).await;
        pencereyi_calisana_bagla(ortam, port);
        return Ok(backend::app_url(port));
    }

    let (ortam_k, root_k) = (ortam.clone(), root.clone());
    let karar = tauri::async_runtime::spawn_blocking(move || baslat_karari(&ortam_k, &root_k))
        .await
        .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.baslatmaGorevCoktu", &[("e", &e.to_string())]))?;

    // DENETİM 2026-08-04: BAŞKA bir launcher instance'ı (ya da çökmüş bir önceki oturum) backend'i
    // çalıştırıyor olabilir. Eskiden yalnız KENDİ state.proc'umuza bakılıyordu → İKİNCİ bir backend
    // başlatılıyor, seri portu alamadığı için donanımı süremiyor ama UI'da "boşta" görünüyordu.
    // Çalışan varsa yenisini BAŞLATMA, mevcut olanı SAHİPLEN (state.proc'a KOYMA: onu biz
    // başlatmadık, dolayısıyla pencere kapanışında ÖLDÜRME hakkımız da yok).
    if let BaslatKarari::Sahiplen(port) = karar {
        // SAHİPLENİLEN backend'e de oturumu devret (idempotent) — o süreci biz başlatmadık ama
        // kullanıcı BU client'tan giriş yaptı; uygulama yine kendi login'ini atlamalı.
        // [S4] Sahiplenilen backend BİZDEN TAZE bir oturum tutuyor olabilir (pencere döndürmüş, biz
        // kapalıyken / başka açılışta). Önce ÇEK; tazeyse belleğe+diske al; ANCAK ondan sonra devret —
        // aksi hâlde bayat jeton backend'e itilir, pencere onunla yeniler, GoTrue aileyi iptal eder.
        {
            let bellek = state.session.clone();
            let root_c = root.clone();
            let _ = tauri::async_runtime::spawn_blocking(move || {
                match backend::devir_cek_kisa(port, backend::PULL_TEARDOWN_TIMEOUT_S, &root_c) {
                    backend::DevirCekme::Oturum(s) => {
                        if bellek_rotasyonu_uygula(&bellek, &s) {
                            let _ = secret_store::rotasyonu_isle(&root_c, &s);
                        }
                    }
                    // 2026-10-18: sahiplenilen backend'te pencere çıkış yapmış → launcher da çıkışa geçer (devir YAPILMAZ).
                    backend::DevirCekme::Cikis => {
                        pencere_cikisini_uygula(&root_c, &bellek);
                    }
                    backend::DevirCekme::Yok => {}
                }
            })
            .await;
        }
        ortam.oturumu_devret(state, port).await;
        // 🔴 C3 (denetim 2026-08-24): sahiplenilen backend'in ROTASYON SENKRONU da başlamalı.
        // `on_backend_ready` burada ÇAĞRILAMAZ (child yok — süreci biz başlatmadık, `state.proc`a
        // koymuyoruz, öldürme hakkımız yok) ve senkron thread yalnız orada başlatılıyordu → pencere
        // jetonu döndürüp backend'e push eder, launcher pull ETMEZ, diskteki kopya bayatlar ve
        // sonraki açılışta SessionRevoked → "Beni hatırla" SİLİNİR (saha arızasının açık kalan kolu).
        // Guard (senkron_baslamali) çift-Başlat'ta thread biriktirmeyi önler.
        ortam.rotasyonu_baslat(state, port);
        state.bekci.benimse(port); // #41: durursa söylenir; bizim olmadığı için yeniden başlatılmaz
        pencereyi_calisana_bagla(ortam, port);
        return Ok(backend::app_url(port));
    }

    match karar {
        // INC-C-34 (1): yanıt veren ama kimliği KANITLANMAYAN backend'in açık penceresi → oturum / jeton DEVREDİLMEZ (GI3 GB-A3).
        BaslatKarari::PencereyeDon(port) => {
            state.bekci.benimse(port);
            ortam.uygulama_penceresini_ac(port);
            return Ok(backend::app_url(port));
        }
        // DC-06: pencere öne GETİRİLMEZ — kullanıcı donuk pencereye değil, nedeni ve ne yapacağını yazan başlatıcıya bakar.
        BaslatKarari::Yanitsiz => return Err(pemf_launcher_core::lang::t("rust.hata.uygulamaYanitVermiyor")),
        _ => {}
    }
    // DC-01 (INC-C-36): başka pencere kurulum / güncelleme yaparken yeni backend BAŞLATILMAZ (değişen ağaçtan açılır, takası kilitlerdi).
    if install::kurulum_kilidi_tutuluyor_mu(&root) {
        return Err(pemf_launcher_core::lang::t("rust.hata.baslatBaskaPencereKuruyor"));
    }

    // INC-C-4: Başlat'ın `ready` görüntüsü sonraki akışa (Onar / profil kurulumu / güncelleme) kalmasın.
    let _ilerleme = IlerlemeSonu::basla(&state.progress);
    let ortam2 = ortam.clone();
    let root2 = root.clone();
    let store = state.progress.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut on = ortam2.ilerleme_yazici(store);
        ortam2.backend_baslat(&root2, &mut on).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.baslatmaGorevCoktu", &[("e", &e.to_string())]))?;

    match result {
        Ok((child, url, port)) => {
            ortam.oturumu_devret(state, port).await;
            // INC-C-28: pencere açıkken backend ölmüştü (güncelleme durdurdu, yeniden açmadı) → `open_app_window` açık pencereyi yalnız öne
            // getirir, ölü backend'in sayfası kalırdı. Yeni backend'e yönlendirilir (pencere yoksa işlemsiz; açmayı `backend_hazir` yapar).
            // Buraya YALNIZ eski port kesin ölüyken gelinir (INC-C-34 (1), yukarıda).
            ortam.uygulama_penceresini_yenile(port);
            ortam.backend_hazir(state, child, &url, port);
            Ok(url)
        }
        Err(e) => Err(e),
    }
}

/// INC-C-35 (2)(3)(7) (R243 erken inceleme C:G5b-7 — DG-2 / GY-1 / GY-2 / GY-5): arayüz, akışın durdurduğu uygulamayı KENDİLİĞİNDEN yeniden
/// açmadan önce sorar — geri alınamamış (doğrulanmamış) sürüm, yarım ağaç ya da başka pencerenin süren kurulumu varken hayır.
/// `kendiliginden_baslatilabilir` komutunun (shell.rs) gövdesi; kök ENJEKTE. Dönüş: `true` ya da NEDEN (`"kilit"` = başka pencere kuruyor,
/// beklemek yeter · `"kurulum"` = yarım / doğrulanmamış kurulum, onarım gerekir) — DC-03: arayüz iki durumda aynı öğüdü vermez.
fn kendiliginden_baslatilabilir_ile(state: &AppState, root: &std::path::Path) -> serde_json::Value {
    let onarim = state.onarim_gerekli.load(Ordering::Relaxed).then_some(flow::ENGEL_KURULUM);
    match flow::kendiliginden_baslatma_engeli(root).or(onarim) {
        None => serde_json::json!(true),
        Some(engel) => serde_json::json!(engel),
    }
}

/// Onar: kurulu profilleri (+base) yeniden doğrula/çıkar (bozuk/eksik dosyaları onarır), sonra
/// backend'i başlat. İlerleme `get_progress` yoklamasıyla okunur.
///
/// KP-6 D4 (madde 6): `repair` komutunun (shell.rs, İNCE S kabuğu) GÖVDESİ — kök ve dış bağ (`KomutOrtami`) ENJEKTE; kilit, KESİN-seans
/// kapısı (`Some(true)`), E-stop + kill, sonuç eşlemesi AYNEN.
async fn repair_ile<O: KomutOrtami>(
    ortam: &O,
    state: &AppState,
    root: std::path::PathBuf,
    manifest_raw: String,
) -> Result<serde_json::Value, String> {
    // ⚠️ EŞZAMANLI CLIENT KAPISI (bkz. install_and_launch'taki not): onarım da backend'i öldürüp
    // dosyaları değiştirir; ikinci bir pencere kurulum yaparken buna girmek ikisini de bozar.
    let _kilit = install::kurulum_kilidi_al(&root)?;
    // INC-C-4: bayat `ready` seans kapısı + durdurma süresince okunmasın; bu akışın görüntüsü de bitince silinir.
    let _ilerleme = IlerlemeSonu::basla(&state.progress);
    // ⚠️ DENETİM 2026-08-09 (ENGEL) — ONAR'IN AKTİF SEANS KAPISI YOKTU (hiçbir platformda).
    // `repair` de tıpkı `apply_runtime_update` gibi backend'i öldürüp dosyalarını değiştirir; yani
    // hastanın üzerinde süren bir tedaviyi kesebilirdi. Üstelik "Onar" düğmesi kullanıcıya her
    // zaman görünür ve masumca görünür.
    //
    // KATILIK FARKI (bilinçli): `apply_runtime_update` OTOMATİK çalışır ve `None` (backend yanıt
    // vermiyor) durumunda da erteler — kullanıcı bir şey istememiştir, ertelemek bedavadır.
    // `repair` ise kullanıcının BOZUK bir kuruluma karşı kasıtlı eylemidir; `None`'da da bloklamak,
    // tam da onarıma ihtiyaç duyulan anda (backend asılı) kullanıcıyı kalıcı olarak kilitlerdi.
    // Bu yüzden burada YALNIZ KESİN bilgiyle (`Some(true)`) durulur. Hasta güvenliği yine korunur:
    // `stop_tracked_backend` her iki yolda da kill'den ÖNCE `safe_stop_coils` gönderir.
    // GI4-D1 (istem 110 R1): kanıtlı backend yoksa seans, güncelleme kapısıyla AYNI kimlik yoklamasının bulduğu backend'e sorulur
    // (sırrı kanıtlayamayan GERÇEK PEMF backend'inin süren seansı "seans sürüyor" denmeden kesiliyordu).
    if let Some(p) = ortam.calisan_backend(&root).or_else(|| ortam.seans_kapisi_backendi(&root)) {
        if backend::session_active(p) == Some(true) {
            return Err(pemf_launcher_core::lang::t("rust.hata.onarimSeansSuruyor"));
        }
    }
    ortam.izlenen_backendi_durdur(state, &root);
    state.control.store(CTL_RUN, Ordering::Relaxed);

    let ortam2 = ortam.clone();
    let root2 = root.clone();
    let store = state.progress.clone();
    let ctrl = state.control.clone();
    let onarim = state.onarim_gerekli.clone();
    let result: Result<InstallOutcome, String> = tauri::async_runtime::spawn_blocking(move || {
        let mut on = ortam2.ilerleme_yazici(store);
        let control = || match ctrl.load(Ordering::Relaxed) {
            CTL_PAUSE => net::Control::Pause,
            CTL_CANCEL => net::Control::Cancel,
            _ => net::Control::Continue,
        };
        match ortam2.onar(&manifest_raw, &root2, &mut on, &control) {
            Ok(()) => ortam2.zip_saklamasi(&manifest_raw, &root2), // DK madde 3 (bkz. kurulum)
            Err(flow::FlowError::Net(net::NetError::Paused)) => return Ok(InstallOutcome::Paused),
            Err(flow::FlowError::Net(net::NetError::Cancelled)) => return Ok(InstallOutcome::Cancelled),
            // #109: açma da iptal edilebilir. Bu bir HATA değil kullanıcı kararıdır — aynı
            // "cancelled" durumuna düşmeli, yoksa UI kırmızı bir arıza mesajı gösterir.
            Err(flow::FlowError::Extract(extract::ExtractError::Cancelled)) => {
                return Ok(InstallOutcome::Cancelled)
            }
            Err(e) => {
                if flow::onarim_gerekir_mi(&e) {
                    onarim.store(true, Ordering::Relaxed); // INC-C-35 (7)
                }
                return Err(e.to_string());
            }
        }
        ortam2.backend_baslat(&root2, &mut on)
            .map(|(c, u, p)| InstallOutcome::Ready(c, u, p))
            .map_err(|e| e.to_string())
    })
    .await
    .unwrap_or_else(|e| Err(pemf_launcher_core::lang::t_ile("rust.hata.onarimGorevCoktu", &[("e", &e.to_string())])));

    match result {
        Ok(InstallOutcome::Ready(child, url, port)) => {
            ortam.oturumu_devret(state, port).await;
            // DC-05 (INC-C-33): onarım açık uygulamanın backend'ini durdurup yenisini açtı → pencere yeni arayüzü yeni porttan yükler.
            ortam.uygulama_penceresini_yenile(port);
            ortam.backend_hazir(state, child, &url, port);
            state.onarim_gerekli.store(false, Ordering::Relaxed);
            Ok(serde_json::json!({ "status": "ready", "url": url }))
        }
        Ok(InstallOutcome::Paused) => Ok(serde_json::json!({ "status": "paused" })),
        Ok(InstallOutcome::Cancelled) => Ok(serde_json::json!({ "status": "cancelled" })),
        Err(e) => Ok(durdurulduktan_sonra_hata(e)), // DC-04
    }
}

/// Profil kaldir (denetim 2026-09-06): "Profilleri degistir" ekraninda birakilan profil(ler)in
/// model dosyalari (kalan profillerle ORTAK olanlar haric) + onbellek zip'leri + kayitlari silinir.
/// Backend BASLATILMAZ — UI ardindan ya ekleme kurulumuna gecer ya da hazir ekranina doner.
///
/// Sira `repair` ile AYNI: kilit → aktif seans kapisi → E-stop + kill (`stop_tracked_backend`) →
/// acik "app" penceresini kapat → `spawn_blocking`. Model dosyalari acik bir backend tarafindan
/// kilitli olabilir; ve bobinler asla E-stop'suz kalmaz.
///
/// ILERLEME (inceleme 2026-09-06): `state.progress` None BIRAKILIR ve cekirdege no-op callback
/// gecilir. `Progress` varyantlari kurulum adimlaridir; UI "extracting"i "Kuruluyor…/Installing…"
/// diye basar ve 150 ms'lik yoklama T2'nin "Kaldırılıyor…" basligini ezerdi. UI o ekrani kendi
/// yonetir.
///
/// PENCERE (inceleme 2026-09-06): acik "app" penceresi KAPATILIR. Aksi halde SPA eski
/// `?profiles=home,vet` URL'si + localStorage kopyasiyla acik kalir, sonraki Baslat mevcut
/// pencereyi yalniz one getirir (navigate YOK) → kaldirilan profil arayuzde secilebilir kalir ve
/// modeller diskte olmadigi icin AI analizi anlasilmaz hatayla duser. Kapatma `stop_tracked_backend`
/// SONRASINDA: `state.proc` orada atomik alinip E-stop → yakala → kill TAMAMLANIR; Destroyed
/// kancasi `proc`u None bulur ve hicbir sey yapmaz (iki yolun ayni backend'i yarista E-stop'suz
/// oldurmesi imkansiz).
///
/// KP-6 D4 (madde 6): `remove_profiles` komutunun (shell.rs, İNCE S kabuğu) GÖVDESİ — kök ve dış bağ (`KomutOrtami`) ENJEKTE; sıra (kilit →
/// seans kapısı → E-stop + kill → "app" penceresini kapat → kaldır) ve ilerleme YAYINLAMAMA AYNEN.
async fn remove_profiles_ile<O: KomutOrtami>(
    ortam: &O,
    state: &AppState,
    root: std::path::PathBuf,
    manifest_raw: String,
    profiles: Vec<String>,
) -> Result<serde_json::Value, String> {
    let _kilit = install::kurulum_kilidi_al(&root)?;
    // GI4-D1 (istem 110 R1): kanıtsız ama kimliği tanınan backend'in seansı da sorulur (Onar ile aynı kural).
    if let Some(p) = ortam.calisan_backend(&root).or_else(|| ortam.seans_kapisi_backendi(&root)) {
        if backend::session_active(p) == Some(true) {
            return Err(
                pemf_launcher_core::lang::t("rust.hata.profilKaldirmaSeansSuruyor"),
            );
        }
    }
    ortam.izlenen_backendi_durdur(state, &root);
    *state.progress.lock().unwrap() = None;
    ortam.uygulama_penceresini_kapat();

    let ortam2 = ortam.clone();
    let root2 = root.clone();
    let rapor = tauri::async_runtime::spawn_blocking(move || -> Result<flow::RemoveReport, String> {
        let manifest = pemf_launcher_core::Manifest::parse(&manifest_raw).map_err(|e| e.to_string())?;
        ortam2.profilleri_kaldir(&root2, &manifest, &profiles, &mut |_| {}).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.profilKaldirmaGorevCoktu", &[("e", &e.to_string())]))??;

    Ok(serde_json::json!({
        "status": "ok",
        "removed": rapor.removed,
        "installed": rapor.installed,
        "freed_bytes": rapor.freed_bytes,
        "kept_shared": rapor.kept_shared,
    }))
}

/// `aktif_seans_kapisi`'nın gövdesi; varsayılan port testte enjekte edilir (8000'e istek YOK). LN L6 · İG-8.21: yük altında 2 sn'lik
/// kimlik yoklamasına yanıt vermeyen ama TCP kabul eden backend "yok" SAYILMAZ (`guncelleme_kapisi_backendi`) → seans sorulur.
fn aktif_seans_kapisi_portla(root: &std::path::Path, varsayilan_port: u16) -> Result<(), String> {
    let Some(p) = backend::guncelleme_kapisi_backendi(root, varsayilan_port) else { return Ok(()) };
    match backend::session_active(p) {
        Some(false) => {}
        Some(true) => return Err(
            pemf_launcher_core::lang::t("rust.hata.guncellemeSeansSuruyor"),
        ),
        None => return Err(
            pemf_launcher_core::lang::t("rust.hata.guncellemeBackendYanitsiz"),
        ),
    }
    // LN L3 · Y82: backend STM32 firmware'i YAKIYORSA güncelleme ERTELENİR — self-update'in NSIS kancası backend'i öldürür, runtime
    // güncellemesi de söker; yakma yarıda kalırdı. Bilinmiyorsa (yanıt yok) seans kuralıyla aynı: ertele.
    match backend::yakma_suruyor_mu(p, std::time::Duration::from_secs(3)) {
        Some(false) => Ok(()),
        Some(true) => Err(pemf_launcher_core::lang::t("rust.hata.guncellemeYakmaSuruyor")),
        None => Err(pemf_launcher_core::lang::t("rust.hata.guncellemeBackendYanitsiz")),
    }
}

/// `UpdatePlan`'ı UI'nın beklediği JSON şekline çevirir (camelCase anahtarlar UI sözleşmesi).
///
/// ⚠️ AYRI FONKSİYON çünkü `check_runtime_update` dosya-sistemine bağlı (birim testte zor);
/// bu saf dönüşüm ise plan → JSON kablolamasını doğrudan test edilebilir kılar. `flow.rs`'te
/// PLAN üzerinde hesaplanan her bayrak burada UI'ya TAŞINMALI, yoksa hesap ölü kalır (C2:
/// `otomatik_durduruldu` flow'da hesaplanıp bu köprüde unutulmuştu → döngü kırıcı üretimde ölüydü).
fn plan_to_json(plan: &flow::UpdatePlan) -> serde_json::Value {
    serde_json::json!({
        "needed": plan.needed(),
        "base": plan.base,
        "deps": plan.deps,
        "app": plan.app,
        "profiles": plan.profiles,
        "bytes": plan.bytes,
        // true → paketler hazır, kurulum saniyeler sürer.
        // false → önce ARKA PLANDA inecek (YALNIZ onaydan / zorunlu güncellemeden sonra — GÜNCELLEME ONAYI Y253 / Y254),
        // indirme bitince kurulum seans kapısından geçip KENDİLİĞİNDEN sürer (2026-11-06'ya dek: SONRAKİ açılışta).
        "cached": plan.cached,
        "rolloutPending": plan.rollout_bekliyor,
        // GERİ ÇAĞIRMA: kurulu sürüm asgarinin altında → rollout ezildi, güncelleme zorunlu.
        // UI bunu AYRICA gösterir; sessizce beklemek geri çağırmanın amacını boşa çıkarır.
        "recall": plan.zorunlu,
        // C2 GERİ-ALMA DÖNGÜ KIRICI (denetim 2026-08-24): bu hedef 2 kez sağlık kapısından
        // geçemedi → deneme sınırı doldu. UI (`index.html`) bu bayrağı okuyup otomatik kurulumu
        // DURDURUR (`plan.otomatik_durduruldu` → rtBlocked). ⚠️ flow.rs bayrağı hesaplıyordu ama bu
        // köprü onu HİÇ taşımıyordu → bozuk yayın her açılışta yeniden kurulup geri alınıyordu.
        "otomatik_durduruldu": plan.otomatik_durduruldu,
        // DC-08 (G5b8-DG-4): son deneme KURULUMDA düştü (paket açılamadı) → UI "kuruldu ama başlayamadı, eski sürüme dönüldü" DEMEZ.
        "kurulamadi": plan.kurulamadi,
    })
}

/// KP-4 A2c (Y257 a): `check_runtime_update_blocking`'in gövdesi — kök ENJEKTE (testte sahte kök; gerçek kurulum / gerçek ortam okunmaz).
fn check_runtime_update_ile(root: &std::path::Path, manifest_raw: String) -> Result<serde_json::Value, String> {
    // Kaydı olmayan ESKİ kurulumlarda profil sha'larını önce benimse — yoksa üç profil birden
    // (~2,2 GB) boşuna iner. Base bilerek kapsam dışı: o gerçekten değişmiştir.
    let _ = flow::adopt_unknown_models(&manifest_raw, &root);
    // DK (istem 61) madde 1 GÖÇ: listesi olmayan eski kurulumda profil dosya listesi zip'ten (yalnız zip sha'sı kayıtla tutarsa) —
    // güncelleme zip'i üzerine yazmadan ÖNCE (yetim temizliği eski listeye dayanır). Bu gövde zaten arka plan iş parçacığında.
    pemf_launcher_core::model_list::listeleri_gocla(&manifest_raw, &root);
    let plan = flow::pending_updates(&manifest_raw, &root).map_err(|e| e.to_string())?;
    Ok(plan_to_json(&plan))
}

/// #56: başlatıcı açılışındaki eski model temizliği (arka plan iş parçacığında) — güncelleme sonunda silinemeyenler ve 2.4.5'ten önce
/// güncellenmiş bilgisayarlar. Başka pencere kurulum / güncelleme yaparken dokunmaz.
fn acilista_eski_modelleri_sil(root: &std::path::Path, manifest_raw: &str, kedi_modeli_kullanimda: &dyn Fn() -> bool) {
    if !install::kurulum_kilidi_tutuluyor_mu(root) {
        pemf_launcher_core::model_list::eski_dosyalari_sil(manifest_raw, root, kedi_modeli_kullanimda());
    }
}

fn unix_simdi_s() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// KP-4 A2c (Y257 a): `guncelleme_ozeti_blocking`'in gövdesi — kök ve ŞİMDİ (unix sn) ENJEKTE (onay yaşı sahte saatle sınanır).
fn guncelleme_ozeti_ile(root: &std::path::Path, manifest_raw: String, simdi: u64) -> Result<serde_json::Value, String> {
    let manifest = pemf_launcher_core::Manifest::parse(&manifest_raw).map_err(|e| e.to_string())?;
    // `check_runtime_update` ile AYNI sıra: kaydı olmayan eski kurulumda profil sha'ları önce benimsenir (yoksa ~2,2 GB boşuna sorulur).
    let _ = flow::adopt_unknown_models(&manifest_raw, &root);
    let plan = flow::pending_updates(&manifest_raw, &root).map_err(|e| e.to_string())?;
    let kendi = env!("CARGO_PKG_VERSION");
    // `fetch_profiles`in `auto` bayrağıyla AYNI ölçüt (deneme sınırı + kademeli yayın dilimi).
    let launcher_otomatik = manifest.launcher_guncellemesi(kendi).is_some_and(|l| {
        install::selfupdate_auto_allowed(&root, &l.version) && install::rollout_dilimi(&root) < l.rollout
    });
    let kayit = update_approval::oku(&root);
    if kayit.as_ref().is_some_and(|k| !update_approval::yas_gecerli(k, simdi)) {
        update_approval::temizle(&root); // haftalar önceki onay habersiz kurulum doğurmaz
    }
    let oz = update_approval::ozet(
        &manifest,
        &plan,
        kendi,
        &install::kurulu_surum(&root),
        launcher_otomatik,
        kayit.as_ref().filter(|k| update_approval::yas_gecerli(k, simdi)),
        simdi,
    );
    serde_json::to_value(oz).map_err(|e| e.to_string())
}

/// KP-4 A2c (Y257 a): `guncelleme_onayini_kaydet`in gövdesi — kök ve ŞİMDİ ENJEKTE.
fn onay_kaydet_ile(root: &std::path::Path, manifest_raw: &str, launcher_hedefi: Option<&str>, simdi: u64) -> Result<(), String> {
    let plan = flow::pending_updates(manifest_raw, root).map_err(|e| e.to_string())?;
    let kayit = update_approval::onay_kaydi_kur(&plan, launcher_hedefi, simdi);
    update_approval::kaydet(root, &kayit)
        .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.onayKaydiYazilamadi", &[("e", &e.to_string())]))
}

/// `guncelleme_engeli` sonucunun JSON'u (saf — testli).
fn guncelleme_engeli_json(kapi: Result<(), String>) -> serde_json::Value {
    match kapi {
        Ok(()) => serde_json::json!({ "engel": false }),
        Err(mesaj) => serde_json::json!({ "engel": true, "mesaj": mesaj }),
    }
}

/// ARKA PLAN İNDİRME — paketleri önbelleğe çeker, kuruluma DOKUNMAZ, UI'ı BLOKLAMAZ.
///
/// SAHİP KARARI 2026-08-08: "güncelleme açılışta kimseyi bekletmesin" — gerekçe KORUNUR: kullanıcı uygulamayı normal
/// kullanırken paketler iner. GÜNCELLEME ONAYI (Y253 / Y254, 2026-11-06) bu kararı DEĞİŞTİRDİ: UI bu komutu YALNIZ kullanıcı
/// onayından (ya da zorunlu güncellemeden) SONRA çağırır ve indirme bitince kurulum "bir sonraki açılışı" BEKLEMEZ —
/// seans kapısından (`guncelleme_engeli`) geçip `apply_runtime_update` ile sürer, uygulama kendiliğinden yeniden açılır.
///
/// KP-6 D3 (madde 6): `prefetch_runtime_update` komutunun (shell.rs, İNCE S kabuğu) GÖVDESİ — kurulum kökü ve indirici ENJEKTE (üretim:
/// gerçek kök + `flow::prefetch_updates`; test: geçici kök + sahte indirici). Kilit yoklaması, ayrı ilerleme kanalı, duraklat / iptal kablosu
/// ve durum eşlemesi AYNEN.
async fn prefetch_runtime_update_ile(
    state: &AppState,
    root: std::path::PathBuf,
    manifest_raw: String,
    indir: impl FnOnce(&str, &std::path::Path, &mut dyn FnMut(flow::Progress), &dyn Fn() -> net::Control) -> Result<(), flow::FlowError>
        + Send
        + 'static,
) -> Result<serde_json::Value, String> {
    // ⚠️ DENETİM 2026-08-16 (Bulgu 3) — DENE-VE-VAZGEÇ, tam kilit DEĞİL.
    // Ön-indirme 45 dakika sürebilir; kilidi o süre boyunca TUTSAYDI kullanıcı "Onar"/profil
    // kurulumu yapamaz ve "başka pencere güncelleme yapıyor" hatası alırdı — oysa bu akışın
    // TEK amacı kullanıcıyı bekletmemek. Bu yüzden kilit yalnız YOKLANIR: bir kurulum/onarım
    // sürüyorsa ön-indirme bu turu ATLAR (isteğe bağlıdır, sonra tekrar denenir). Kilit
    // hemen bırakılır; indirme onsuz sürer.
    // Kalan risk BİLİNÇLİ: ön-indirme başladıktan SONRA kurulum başlarsa ikisi aynı önbellek
    // `.part` dosyasına yazabilir. Bu AĞACI bozmaz (ön-indirme kuruluma hiç dokunmaz) ve
    // `ensure_package` sha doğruladığı için bozuk indirme kabul edilmez, yalnız tekrarlanır.
    match install::kurulum_kilidi_al(&root) {
        Ok(k) => drop(k),
        Err(_) => {
            return Ok(serde_json::json!({
                "status": "skipped",
                "reason": "kurulum/onarım sürüyor — ön-indirme ertelendi"
            }))
        }
    }
    // İlerleme AYRI kanala yazılır (`prefetch`), kurulum ekranını ele geçirmez — ama artık
    // sessiz de değil: kullanıcı "arka planda iniyor" notunun yanında yüzdeyi görür.
    // ⚠️ `tauri::State` Send değil → Arc'ı spawn_blocking'e taşımadan ÖNCE klonla (install
    // yolundaki desenin aynısı).
    let store = state.prefetch.clone();
    *store.lock().unwrap() = None;
    let store_is = store.clone();
    // ⚠️ SAHA BİLDİRİMİ 2026-08-28: burada `&|| net::Control::Continue` SABİT veriliyordu.
    // Sonuç: 1,4 GB'lık arka plan indirmesi başladıktan sonra kullanıcının DURDURMA YOLU YOKTU —
    // ekranda yalnız ilerleme çubuğu vardı, düğme yoktu. Oysa `net::Control` (Pause/Cancel) ve
    // `pause_install`/`cancel_install` komutları ZATEN mevcuttu ve kurulum yolunda çalışıyordu;
    // bağlanmamış olan tek yer arka plan indirmesiydi. Ölçülen sınıf: yetenek var, kablo yok.
    // ⚠️ Bayrağı SIFIRLAMIYORUZ (`store(CTL_RUN)` YOK): kurulum yolları turun başında sıfırlar,
    // ama ön-indirme kullanıcının önceki "duraklat" kararını EZMEMELİ. Duraklatılmışken tur
    // açılırsa ilk yığında durur ve `.part` korunur.
    let ctl = state.control.clone();
    let sonuc = tauri::async_runtime::spawn_blocking(move || {
        // Kurulum yolundakiyle AYNI yazıcı (throttle + son-parça istisnası) — tek kaynak.
        let mut on = snapshot_yazici(store_is, 150);
        indir(&manifest_raw, &root, &mut on, &|| match ctl.load(Ordering::Relaxed)
        {
            CTL_PAUSE => net::Control::Pause,
            CTL_CANCEL => net::Control::Cancel,
            _ => net::Control::Continue,
        })
        // ⚠️ Durum kodu HATA TİPİNDEN çıkarılır, mesaj METNİNDEN değil: metne bakan bir
        // ayrım, hata cümlesi bir gün düzenlendiğinde SESSİZCE bozulur ve kullanıcının
        // "duraklat"ı yeniden "indirme tamamlanamadı" diye görünmeye başlar.
        .map_err(|e| {
            let kod = match &e {
                flow::FlowError::Net(net::NetError::Paused) => "paused",
                flow::FlowError::Net(net::NetError::Cancelled) => "cancelled",
                _ => "failed",
            };
            (kod, e.to_string())
        })
    })
    .await
    .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.arkaPlanIndirmeCoktu", &[("e", &e.to_string())]))?;
    // Bittiğinde kanalı KAPAT: UI bunu "indirme tamamlandı" olarak okur ve yoklamayı durdurur.
    // Aksi halde son snapshot ekranda donmuş bir yüzde olarak kalırdı.
    *store.lock().unwrap() = None;
    match sonuc {
        Ok(()) => Ok(serde_json::json!({ "status": "prefetched" })),
        // ⚠️ KULLANICI KARARI ≠ HATA (saha bildirimi 2026-08-28). "Duraklat"/"İptal"e basan
        // kullanıcıya "indirme tamamlanamadı" demek yanlış geri bildirimdir: arıza sanır ve
        // `.part` korunmuşken (Pause) sanki kaybolmuş gibi okunur. UI ikisini ayrı gösterir.
        Err((kod, sebep)) => Ok(match kod {
            "paused" => serde_json::json!({ "status": "paused" }),
            "cancelled" => serde_json::json!({ "status": "cancelled" }),
            // Ağ hatası sessizce yutulur: bu isteğe bağlı bir ön-indirmedir.
            _ => serde_json::json!({ "status": "failed", "reason": sebep }),
        }),
    }
}

/// Bayat paketleri yenile (backend'i durdurur, günceller, BAŞLATMAZ — UI "Hazır"a döner).
///
/// Akış `repair` ile aynı iskelettir; farkı yalnız DEĞİŞENİ indirmesi ve öncesinde aktif-seans
/// kapısından geçmesidir. Duraklat/İptal aynı `state.control` üzerinden çalışır → 1,3 GB'lık bir
/// indirme kullanıcıyı açılışta hapsedemez.
///
/// KP-6 D6 (madde 6): `apply_runtime_update` komutunun (shell.rs, İNCE S kabuğu) GÖVDESİ — kök ve dış bağ (`KomutOrtami`: seans kapısı,
/// güncelleme akışı, kimlikli başlatma, pencere yenileme / devir / hazır) ENJEKTE. dbReady kapısı, firmware kararı, E-stop'lu söküm, deneme
/// sayacı, geri alma, onay ve sıra GERÇEK çağrılarla AYNEN.
async fn apply_runtime_update_ile<O: KomutOrtami>(
    ortam: &O,
    state: &AppState,
    root: std::path::PathBuf,
    manifest_raw: String,
) -> Result<serde_json::Value, String> {
    // ⚠️ DENETİM 2026-08-16 (Bulgu 3): KURULUM KİLİDİ YOKTU.
    // `install_and_launch`, `repair` ve `uninstall` bu kilidi alıyordu; AYNI runtime ağacını
    // değiştiren OTO-GÜNCELLEME almıyordu → ikinci bir client penceresi (DC-01: `single_instance` onu
    // önceki pencereye götürür ama yanıtsız pencerede fail-open) ya da kullanıcının "Onar"a basması ile
    // iki akış `runtime.new`'e birlikte yazıp takas edebiliyordu. Kilit ELDE EDİLEMEZSE güncelleme yapılmaz: sonraki açılışta tekrar
    // denenir (paketler önbellekte, maliyeti yok).
    let _kilit = install::kurulum_kilidi_al(&root)?;
    // INC-C-4: bayat `ready` güncelleme kapısı + durdurma süresince okunmasın (UI Duraklat / İptal'i gizliyordu); bu akışın görüntüsü
    // (kart kararı süresince `ready`) de akış bitince silinir.
    let _ilerleme = IlerlemeSonu::basla(&state.progress);
    // ⚠️ 2026-08-09: `#[cfg(windows)]` kaldırıldı — bu akış mac/Linux'ta da backend'i öldürür.
    ortam.guncelleme_kapisi(&root)?;

    // Kapıdan geçtik → backend'i GÜVENLE durdur (E-stop → kill; stop_tracked_backend bunu yapar).
    ortam.izlenen_backendi_durdur(state, &root);
    state.control.store(CTL_RUN, Ordering::Relaxed);

    let ortam2 = ortam.clone();
    let root2 = root.clone();
    let store = state.progress.clone();
    let ctrl = state.control.clone();
    // Güncelleme + SAĞLIK KAPISI tek blokta: yeni sürüm takas edilir, backend başlatılır
    // (`start_and_wait` zaten `/api/health` bekler → başlaması sağlığın KANITIdır). Başlayamazsa
    // eski sürüme DÖNÜLÜR. Böylece bozuk bir yayın kliniği çalışmaz hâlde bırakamaz.
    let bellek2 = state.session.clone(); // [S4] geri-alma dalındaki teardown için (closure'a taşınır)
    let onarim = state.onarim_gerekli.clone();
    // INC-C-28: buradan sonraki HER hata `status: "failed"` ile döner (`Err` DEĞİL): backend durduruldu ve yeniden açılmadı → arayüz açık
    // uygulamayı yeniden başlatır. `Err` = kapı / kilit reddi: backend'e DOKUNULMADI.
    let sonuc: Result<GuncellemeSonucu, String> = tauri::async_runtime::spawn_blocking(move || {
        let mut on = ortam2.ilerleme_yazici(store);
        let control = || match ctrl.load(Ordering::Relaxed) {
            CTL_PAUSE => net::Control::Pause,
            CTL_CANCEL => net::Control::Cancel,
            _ => net::Control::Continue,
        };
        let geri = match ortam2.guncelle(&manifest_raw, &root2, &mut on, &control) {
            Ok(g) => g,
            // Duraklat/İptal kullanıcı kararıdır, arıza değil → UI kırmızı hata göstermesin.
            Err(flow::FlowError::Net(net::NetError::Paused)) => return Ok(GuncellemeSonucu::Duraklatildi),
            Err(flow::FlowError::Net(net::NetError::Cancelled)) => return Ok(GuncellemeSonucu::Iptal),
            Err(flow::FlowError::Extract(extract::ExtractError::Cancelled)) => {
                return Ok(GuncellemeSonucu::Iptal)
            }
            Err(e) => {
                // 🔴 C2 (denetim 2026-08-24): sağlık kapısı geri alması (aşağıda) deneme sayacını
                // artırıyordu ama `update_installed` İÇİNDEKİ DETERMİNİSTİK hatalar (kilitli model /
                // AV karantinası / eksik-exe / bozuk manifest) sayılmıyordu → o sınıf döngü
                // kırıcısına (`otomatik_durduruldu`) HİÇ takılmadan her açılışta backend'i öldürüp
                // ~1,19 GB açıp geri alıyordu. Cancel/Pause/Extract-Cancel yukarıda ayrıldı; GEÇİCİ
                // ağ hataları `hata_deterministik_mi`de dışlanır (yeniden denenir, bloklama yok).
                // DC-08: neden de yazılır — yeni sürüm HİÇ kurulamadı (sağlık kapısından dönen sürümden ayrı).
                if flow::hata_deterministik_mi(&e) {
                    flow::geri_almayi_kaydet_nedenli(&root2, &manifest_raw, true);
                }
                if flow::onarim_gerekir_mi(&e) {
                    onarim.store(true, Ordering::Relaxed); // INC-C-35 (7)
                }
                return Err(e.to_string());
            }
        };
        if !geri.bir_sey_yapildi() {
            // DK madde 3: katman değişmedi ama PROFİL güncellenmiş olabilir (sağlık kapısı yok) → saklama kuralı burada.
            ortam2.zip_saklamasi(&manifest_raw, &root2);
            let kullanimda = backend::eski_kedi_modeli_kullanimda(&root2, install::DEFAULT_PORT); // #56: sahiplenilmiş arka uç açık olabilir
            pemf_launcher_core::model_list::eski_dosyalari_sil(&manifest_raw, &root2, kullanimda);
            return Ok(GuncellemeSonucu::DegisiklikYok);
        }
        // Bu süreç onaydan SONRA da çalışmaya devam eder → kimliği eski kayıttan değil, onaylanacak paketten
        // (YAYIN 2026-11-03: güncellemeden sonraki ilk oturum `/api/health`te eski `buildId`i raporluyordu).
        match ortam2.backend_baslat_kimlikli(&root2, &mut on, geri.paket_kimligi()) {
            Ok((child, url, port)) => {
                // ⚠️ DENETİM 2026-08-23 (C5): "AYAKTA" ≠ "KULLANILABİLİR".
                // `wait_for_health` HTTP 200 + nonce ölçer; backend AYNI yanıtta `dbReady` alanını
                // da yayınlar ve `/api/session/start` tam ona bakıp 503 döner. DB tarafını bozan
                // bir yayında cihaz "sağlıklı" görünür, güncelleme ONAYLANIR ve `runtime.old`
                // SİLİNİR → klinik hiçbir seans açamaz ve otomatik geri dönüş yolu kalmaz.
                //
                // ⚠️ Bu kontrol `wait_for_health`E EKLENMEZ (backend'in belgeli kararı): DB
                // bozukken bile ACİL DURDURMA çalışmalıdır; sağlığı düşürmek onu da düşürürdü.
                // Bu yüzden ölçüm burada, YALNIZ onaylama kararında yapılır.
                //
                // ⚠️ Yalnız `Some(false)` geri alır. `None` = BİLİNMİYOR (eski backend alanı
                // yansıtmaz) → normal onaylanır; bilinmeyeni "bozuk" saymak sahadaki eski
                // sürümleri güncellenemez yapardı.
                if backend::db_hazir_mi(port) == Some(false) {
                    // ⚠️ TIBBİ GÜVENLİK: yeni sürümü durdururken de sıra E-stop → kill.
                    // `stop_backend_for_teardown` bu değişmezi tek yerde tutuyor; burada
                    // `child.kill()` çağırmak bobinleri enerjili bırakabilirdi.
                    stop_backend_for_teardown(Some((child, port)), &root2, bellek2.clone());
                    flow::geri_almayi_kaydet(&root2, &manifest_raw);
                    let geri_hata =
                        flow::guncellemeyi_geri_al(&root2, &geri).err().map(|x| x.to_string());
                    return Ok(GuncellemeSonucu::GeriAlindi {
                        sebep: "yeni sürüm açıldı ama tıbbi kayıt veritabanı hazır değil — \
                                cihaz hiçbir seans başlatamazdı; eski sürüme dönüldü"
                            .to_string(),
                        geri_alma_hatasi: geri_hata,
                        kod: None,
                    });
                }
                // ⚠️ LN L2 · Y16 + Y81 (D1.119, docs/LAUNCHER_SPEC.md): backend `firmwareGuncelleme.istemciGeriAlinmali` JSON `true`
                // (kesin uyumsuz + STM bağlı + ileri gidilemiyor) → client ÖNCEKİ çalışan sürüme sağlık kapılı GERİ ALINIR. Yalnız o
                // zaman: `uyum == null`, "hedef sürümü bildirmedi", alanın yokluğu (eski backend) ve bütçe içinde kararın gelmemesi
                // geri alma sebebi DEĞİL. Karar BURADA beklenir: `runtime.old` / `_app_yedek` yalnız onaydan ÖNCE durur ve backend
                // açılış kararını STM el sıkışmasından SONRA verir (D1.121).
                if backend::firmware_kararini_bekle(port, backend::FIRMWARE_KARAR_BUTCESI, FIRMWARE_KARAR_YOKLAMA)
                    == backend::FirmwareKarari::GeriAl
                {
                    return Ok(firmware_uyumsuz_geri_al(child, port, &root2, &manifest_raw, &geri, bellek2.clone()));
                }
                flow::guncellemeyi_onayla(&root2, &geri);
                // DK madde 3: sağlık kapısı GEÇTİ, kayıt yeni sha'yı taşıyor → katman zip'leri artık "kurulu" (saklama kuralı).
                ortam2.zip_saklamasi(&manifest_raw, &root2);
                // #56: eski sürüme dönüş kapandı → hiçbir pakette olmayan eski model dosyaları gider. Yeni arka uç açık ama kedi organ
                // modellerini paketten yüklediğini söylüyorsa onların eski kopyası (~209 MB) da hemen gider, sonraki açılışı beklemez.
                pemf_launcher_core::model_list::eski_dosyalari_sil(&manifest_raw, &root2, backend::eski_kedi_modelini_tutabilir(port));
                // C2: gerçekten çalıştı → döngü-kırıcı sayacı sıfırla (bir sonraki gerçek
                // güncelleme eski başarısızlıkların kalıntısına takılmasın).
                install::clear_runtime_attempt(&root2);
                Ok(GuncellemeSonucu::Hazir(child, url, port))
            }
            Err(e) => {
                // SAĞLIK KAPISI DÜŞTÜ → eski sürüme dön.
                // ⚠️ DENETİM 2026-08-23 (C2): eskiden burada HİÇBİR iz bırakılmıyordu ("disk
                // bilinmiyorda kalır, sonraki açılış yeniden dener") → bozuk bir yayın her
                // açılışta aynı pahalı döngüyü tekrarlıyordu. Artık deneme sayılıyor; sınır
                // dolunca yalnız OTOMATİK kurulum durur, bildirim ve elle "Onar" açık kalır.
                flow::geri_almayi_kaydet(&root2, &manifest_raw);
                let geri_hata = flow::guncellemeyi_geri_al(&root2, &geri).err().map(|x| x.to_string());
                Ok(GuncellemeSonucu::GeriAlindi {
                    sebep: e.to_string(),
                    geri_alma_hatasi: geri_hata,
                    kod: None,
                })
            }
        }
    })
    .await
    .unwrap_or_else(|e| Err(pemf_launcher_core::lang::t_ile("rust.hata.guncellemeGorevCoktu", &[("e", &e.to_string())])));

    let sonuc = match sonuc {
        Ok(s) => s,
        Err(e) => return Ok(serde_json::json!({ "status": "failed", "reason": e })),
    };
    match sonuc {
        GuncellemeSonucu::Hazir(child, url, port) => {
            ortam.oturumu_devret(state, port).await;
            // GÜNCELLEME ONAYI (Y253 "oto yeniden başlasın uygulama"): açık uygulama penceresi YENİ arayüzü yükler; açık değilse
            // `on_backend_ready` → `open_app_window` açar. Kurulum "bir sonraki açılışı" beklemez.
            ortam.uygulama_penceresini_yenile(port);
            ortam.backend_hazir(state, child, &url, port);
            state.onarim_gerekli.store(false, Ordering::Relaxed);
            Ok(serde_json::json!({ "status": "ready", "url": url }))
        }
        GuncellemeSonucu::DegisiklikYok => Ok(serde_json::json!({ "status": "noop" })),
        GuncellemeSonucu::Duraklatildi => Ok(serde_json::json!({ "status": "paused" })),
        GuncellemeSonucu::Iptal => Ok(serde_json::json!({ "status": "cancelled" })),
        GuncellemeSonucu::GeriAlindi { sebep, geri_alma_hatasi, kod } => {
            if geri_alma_hatasi.is_some() {
                state.onarim_gerekli.store(true, Ordering::Relaxed); // INC-C-35 (7): sonraki akışın iptali de doğrulanmamış sürümü açmaz
            }
            Ok(serde_json::json!({
                "status": "rolled_back",
                "reason": sebep,
                "rollback_error": geri_alma_hatasi,
                // LN L2: arayüz nedene göre doğru notu seçer (`firmware_uyumsuz` → "açılamadı" DEMEZ).
                "kod": kod,
            }))
        }
    }
}

/// LN L2: firmware kararı yoklama aralığı (bütçe `backend::FIRMWARE_KARAR_BUTCESI`).
const FIRMWARE_KARAR_YOKLAMA: std::time::Duration = std::time::Duration::from_secs(1);
/// LN L2: `rolled_back` yanıtındaki neden kodu — arayüz `rtRollbackFirmware` notunu gösterir.
const KOD_FIRMWARE_UYUMSUZ: &str = "firmware_uyumsuz";

/// LN L2 · Y16 + Y81: yeni sürüm açıldı ama backend "client geri alınmalı" dedi (kart yazılımı uyumsuz, ileri gidilemiyor).
/// Sıra dbReady dalıyla AYNI: ⚠️ E-stop → kill (`stop_backend_for_teardown`) → deneme sayacı (döngü kırıcı: aynı hedef 2 kez geri
/// alınınca otomatik kurulum durur) → eski sürüme dön. Kendi fonksiyonunda: o dalın satırları Python kapılarının TEK geçmesi gereken
/// çapalarıdır (`tools/testkit/src/pemf_testkit/launcher_ok_decision.py`).
fn firmware_uyumsuz_geri_al(
    child: std::process::Child,
    port: u16,
    root: &std::path::Path,
    manifest_raw: &str,
    geri: &flow::GeriAlmaBilgisi,
    bellek: Arc<Mutex<Option<auth::Session>>>,
) -> GuncellemeSonucu {
    stop_backend_for_teardown(Some((child, port)), root, bellek);
    flow::geri_almayi_kaydet(root, manifest_raw);
    let geri_alma_hatasi = flow::guncellemeyi_geri_al(root, geri).err().map(|x| x.to_string());
    GuncellemeSonucu::GeriAlindi {
        sebep: pemf_launcher_core::lang::t("rust.hata.guncellemeFirmwareUyumsuz"),
        geri_alma_hatasi,
        kod: Some(KOD_FIRMWARE_UYUMSUZ),
    }
}

/// `apply_runtime_update`'in iç sonucu — `Child` Serialize edilemediği için ayrı tip.
enum GuncellemeSonucu {
    Hazir(std::process::Child, String, u16),
    DegisiklikYok,
    Duraklatildi,
    Iptal,
    /// Yeni sürüm AÇILAMADI ya da kullanılamaz (dbReady false · kart yazılımı uyumsuz) → eskiye dönüldü. `geri_alma_hatasi` doluysa
    /// disk elle onarım ister. `kod`: arayüzün notu seçtiği neden (yalnız `firmware_uyumsuz`; diğerleri `None` = genel not).
    GeriAlindi {
        sebep: String,
        geri_alma_hatasi: Option<String>,
        kod: Option<&'static str>,
    },
}

/// Uygulamayı kaldır — Windows'ta kayıtlı NSIS uninstaller'ı (`uninstall.exe`) başlatır.
///
/// NEDEN süreç-içi silme DEĞİL: `install_root` (%LOCALAPPDATA%\PEMF Vet Client) ÇALIŞAN launcher
/// exe'sini (`PEMFVetClient.exe`) + `uninstall.exe`'yi İÇERİR → `remove_dir_all` çalışan kendi
/// exe'sini silemez → **os error 5 (erişim engellendi)**. Windows-doğru yol: Denetim Masası'ndakiyle
/// AYNI kayıtlı uninstaller'ı ayrı süreç başlat + launcher'dan çık. NSIS uninstaller kendini $TEMP'e
/// kopyalar (böylece $INSTDIR'ı silebilir), launcher+runtime+ai_models'i kaldırır, 'uygulama verisini
/// sil' checkbox'ını sunar (işaretsiz = indirilenleri koru → yeniden kurulum hızlı) ve PREUNINSTALL
/// hook'unda bobinlere E-stop atar (windows/hooks.nsi). Hasta DB'si (launcher'ın verdiği kök — `veri_koku.txt`; %PROGRAMDATA%\PEMF_System\PEMF_GUI ya da
/// %APPDATA%\PEMF_GUI) KVKK: KORUNUR.
///
/// TIBBİ GÜVENLİK: uninstaller'ı başlatmadan önce burada da E-stop + backend/child (mosquitto/
/// cloudflared) kill yapılır — hook zaten yapar, bu ekstra kemer + runtime dosya-kilidini bırakır.
/// ⚠️ DENETİM 2026-08-06 (P0 — UI DONMASI): bu komut da SENKRON'du ve gövdesi `stop_tracked_backend`
/// içinde `safe_stop_coils` (worst-case ~11,6 sn) + 800 ms uyku + `taskkill` çalıştırıyordu; hepsi
/// IPC/olay-döngüsü thread'inde. Kullanıcı "Kaldır"a bastığında client on saniye "yanıt vermiyor"
/// oluyordu. İş `spawn_blocking`'e alındı.
/// 🔴 KIRMIZI ÇİZGİ (TIBBİ GÜVENLİK): E-stop → kill sırası AYNEN korunur ve `app.exit(0)` iş
/// BİTMEDEN çağrılmaz — aksi halde süreç, bobin durdurma uçarken çıkar (ESP bobinleri 6-8'in
/// link-watchdog'u YOKTUR).
///
/// KP-6 D5 (madde 6): `uninstall` komutunun (shell.rs, İNCE S kabuğu) GÖVDESİ — kök ve dış bağ (`KomutOrtami`: söküm, yükseltilmiş betik,
/// kaldırıcı yolu / başlatma, çıkış) ENJEKTE. Kilit, sıra (E-stop + kill → güvenlik duvarı temizliği (hatası YUTULUR) → kaldırıcı → çıkış)
/// ve "kaldırıcı yoksa ÇIKMA" kuralı AYNEN.
async fn uninstall_ile<O: KomutOrtami>(ortam: &O, state: &AppState, root: std::path::PathBuf) -> Result<(), String> {
    // ⚠️ EŞZAMANLI CLIENT KAPISI: diğer pencere kurulum yaparken kaldırmaya başlamak, yarı
    // kurulmuş bir ağacı silmeye çalışmak demektir (dosya kilitleri + yarım kalan artıklar).
    let _kilit = install::kurulum_kilidi_al(&root)?;
    // Süreç + port'u kilitten ATOMİK al (state.proc `Send` değil → spawn_blocking'e taşınamaz;
    // durdurma işini burada kendi thread'imizde yapıp SONUCU bekliyoruz).
    let tracked = izlenen_backendi_al(state);
    let root2 = root.clone();
    let bellek2 = state.session.clone(); // [S4]
    let ortam2 = ortam.clone();
    let bekci = state.bekci.clone();
    tauri::async_runtime::spawn_blocking(move || {
        drop(bekci.kurtarma_kilidi()); // #41: açılmakta olan süreç de durmadan söküme geçilmez
        ortam2.sokum(tracked, &root2, bellek2);
    })
    .await
    .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.kaldirmaHazirligiCoktu", &[("e", &e.to_string())]))?;

    #[cfg(windows)]
    {
        // ⚠️ GÜVENLİK DUVARI TEMİZLİĞİ (kaldırma denetimi 2026-08-29). Kural EKLENİYOR ama
        // SİLEN KOD HİÇ YOKTU: kaldırmadan sonra `PEMF Backend API` + `PEMF UDP Discovery`
        // kuralları makinede kalıyor ve artık var olmayan bir exe'yi işaret ediyordu. NSIS
        // kancasının kendi notu bunu "ayrı ADMIN uninstaller'ın işi" sayıyor — ama backend'i
        // CLIENT kuruyor; o ayrı admin kurulumu hiç yapılmamış makinelerde kurallar hiçbir
        // kaldırıcıya ait değildi (bu makinede ölçüldü: 3 yetim kural).
        //
        // ⚠️ BURADA yapılır, NSIS kancasında DEĞİL: kanca currentUser bağlamında koşar ve
        // yükseltemez; client ise UAC isteyebilir.
        // ⚠️ HATA YUTULUR: kullanıcı UAC'yi reddederse kaldırma NORMAL devam eder — yetim bir
        // firewall kuralı, kaldırmayı düşürmeyi haklı çıkarmaz. Tam temizlik için
        // `backend/server/scripts/pemf_teardown.ps1` zaten var.
        // DEV-D5.b: temizliğin ÇIKIŞ KODU da günlüğe yazılır (kodlu sarmalayıcı; eskiden yalnız UAC reddi görülüyordu).
        // Sonuç yine YUTULUR — kaldırma her durumda sürer.
        // SON-A1.53: yalnız BU launcher'ın exe'sinin (aynı kök) adlı kuralları + yetim kurallar silinir — servis kurulumunun aynı
        // adlı kuralı (başka program) KALIR (D5 I-1 değişmezi; eskiden adla hepsi siliniyordu → servis LAN'ı sessizce kapanırdı).
        let fw_temizlik = ortam.ps_yukselterek_kos_kodlu(&pemf_launcher_core::firewall::silme_betigi(&install::backend_path(&root)));
        if let Ok(kod) = &fw_temizlik {
            eprintln!("[uninstall] güvenlik duvarı temizliği çıkış kodu {kod}{} (0 = tamam) — kaldırma sürer", if *kod == pemf_launcher_core::share::KOD_UAC_REDDEDILDI { format!(": {}", pemf_launcher_core::lang::t("rust.hata.yoneticiIzniVerilmedi")) } else { String::new() });
        }
        if let Err(e) = fw_temizlik {
            eprintln!("[uninstall] güvenlik duvarı kuralları temizlenemedi (yok sayıldı): {e}");
        }

        // uninstall.exe launcher exe'sinin YANINDADIR (NSIS ikisini de $INSTDIR'a koyar). current_exe
        // üzerinden bul → özel kurulum dizinlerinde de doğru (sabit yol varsaymaz).
        let uninstaller = ortam
            .kaldirici_yolu()
            .filter(|p| p.exists())
            .ok_or_else(|| {
                pemf_launcher_core::lang::t("rust.hata.kaldiriciYok")
            })?;
        ortam.kaldiriciyi_baslat(&uninstaller)?;
        ortam.cik(); // launcher ÇIKMALI ki uninstaller çalışan PEMFVetClient.exe'yi silebilsin
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = ortam; // mac/linux: platform paket-kaldırıcısı ayrı → indirilen payload'u temizle
        install::remove_install(&root)
            .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.kaldirmaBasarisiz", &[("e", &e.to_string())]))
    }
}

// ══════════════════════════════════════════════════════════════════════════════════════════
//  CLIENT GİRİŞİ (Supabase) + "Beni hatırla"
// ══════════════════════════════════════════════════════════════════════════════════════════

/// UI'ya dönen giriş durumu. ⚠️ JETON İÇERMEZ — UI'da gösterilmez, loglanmaz.
#[derive(serde::Serialize)]
struct AuthStatus {
    logged_in: bool,
    email: String,
    /// "fresh" = jeton sunucudan tazelendi · "cached" = kayıtlı oturumla çevrimdışı devam
    /// · "none" = giriş gerekli.
    source: &'static str,
    /// Sunucuya ulaşılamadı (UI "çevrimdışı" rozetini bununla gösterir).
    offline: bool,
    /// Bu platformda "Beni hatırla" mümkün mü (Windows=DPAPI; diğerleri: kalıcı depo YOK).
    persist_available: bool,
}

impl AuthStatus {
    fn cikis_yapildi(offline: bool) -> Self {
        Self {
            logged_in: false,
            email: String::new(),
            source: "none",
            offline,
            persist_available: secret_store::available(),
        }
    }
    fn giris_yapildi(email: &str, source: &'static str, offline: bool) -> Self {
        Self {
            logged_in: true,
            email: email.to_string(),
            source,
            offline,
            persist_available: secret_store::available(),
        }
    }
}

/// Açılışta çağrılır: bellekte ya da "Beni hatırla" deposunda geçerli bir oturum var mı?
///
/// ⚠️ OFFLINE KARARI (bilinçli, riskler bölümünde tartışıldı): kayıtlı bir oturum varsa ve
/// sunucuya ULAŞILAMIYORSA, jetonun süresi DOLMUŞ olsa bile kullanıcı GİRİŞ YAPMIŞ sayılır.
/// Gerekçe: bu bir YEREL cihaz + YEREL backend'dir; kimlik doğrulama internete bağlı hale
/// getirilirse internetsiz bir klinikte tedavi cihazı açılamaz — az önce (A) maddesinde
/// düzelttiğimiz kilidin aynısını kimlik katmanında geri getirmiş oluruz. Jetonun tazeliği
/// bulut senkronizasyonu için önemlidir, cihazın çalışması için değil.
///
/// KP-7 A2 (madde 2): `auth_status` komutunun (shell.rs, İNCE S kabuğu) GÖVDESİ — kurulum kökü ve dış bağ (`KomutOrtami`: sessiz
/// yenileme) ENJEKTE. Sıra ve iletiler AYNEN.
async fn auth_status_ile<O: KomutOrtami>(ortam: &O, state: &AppState, root: std::path::PathBuf) -> Result<AuthStatus, String> {
    // KP-5 B4: kararlar `oturum_ilk_durum` / `oturum_yenileme_sonucu`nda (kök, bellek, saat ve yenileyici ENJEKTE — testli); burada yalnız
    // gerçek kök + iki `spawn_blocking` evresi (okuma · yenileme; iletileri AYNEN).
    let (bellek, root2) = (state.session.clone(), root.clone());
    let ilk = tauri::async_runtime::spawn_blocking(move || oturum_ilk_durum(&bellek, &root2, auth::now_unix()))
        .await
        .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.oturumOkumaGorevCoktu", &[("e", &e.to_string())]))?;
    let kayitli = match ilk {
        OturumIlkDurum::Sonuc(durum) => return Ok(durum),
        OturumIlkDurum::Yenile(kayitli) => kayitli,
    };
    let (bellek, o) = (state.session.clone(), ortam.clone());
    tauri::async_runtime::spawn_blocking(move || {
        oturum_yenileme_sonucu(&bellek, &root, kayitli, |rt, eposta| o.oturumu_yenile(rt, eposta))
    })
    .await
    .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.oturumYenilemeGorevCoktu", &[("e", &e.to_string())]))
}

/// `auth_status`un ilk evresinin sonucu: ya karar verildi (bellek / kayıt yok / taze kayıt) ya da kayıtlı oturum sessiz yenilenmeli.
enum OturumIlkDurum {
    Sonuc(AuthStatus),
    Yenile(auth::Session),
}

/// KP-5 B4 (A2 deseni): `auth_status` 1)–3) — bellek, "Beni hatırla" kaydı (işletim sistemi korumalı, yerel okuma — ağ YOK), tazelik.
/// Kök / bellek / ŞİMDİ ENJEKTE (testte geçici kök). Sıra AYNEN: bellekte oturum → "fresh" · kayıt yok → çıkış · kayıt taze → belleğe
/// al, "cached" · bayat → yenilemeye. Hepsinden ÖNCE diskte bekleyen çıkış uygulanır.
fn oturum_ilk_durum(bellek: &Mutex<Option<auth::Session>>, root: &std::path::Path, simdi: i64) -> OturumIlkDurum {
    diskteki_cikisi_uygula(root, bellek);
    // 1) Bu süreçte zaten giriş yapılmışsa (bellek) — ağa hiç çıkma.
    if let Some(s) = bellek.lock().unwrap().clone() {
        // İnternetsizken yerelde açılan hesabın (#40) jetonu yoktur: "fresh" denmez. `offline` ağın durumudur, hesabın değil → false.
        return OturumIlkDurum::Sonuc(AuthStatus::giris_yapildi(&s.email, if s.cevrimdisi_mi() { "cached" } else { "fresh" }, false));
    }
    // 2) "Beni hatırla" blob'u (işletim sistemi korumalı). Ağ YOK — yerel okuma.
    let Some(kayitli) = secret_store::load(root) else {
        return OturumIlkDurum::Sonuc(AuthStatus::cikis_yapildi(false));
    };
    // 3) Jeton hâlâ tazeyse ağa çıkmaya gerek yok (açılış hızlı kalsın).
    if !kayitli.needs_refresh(simdi) {
        *bellek.lock().unwrap() = Some(kayitli.clone());
        return OturumIlkDurum::Sonuc(AuthStatus::giris_yapildi(&kayitli.email, "cached", false));
    }
    OturumIlkDurum::Yenile(kayitli)
}

/// KP-5 B4 (A2 deseni): `auth_status` 4) — sessiz yenileme (duvar saati bütçeli; `yenile` ENJEKTE → testte sahte) ve `oturum_karari`
/// (Yenilendi → yeni refresh_token SAKLA + belleğe · Sil → nedeni günlüğe + kaydı sil · çevrimdışı / geçici → nedeni günlüğe, kayıtlı
/// oturumla devam — yukarıdaki OFFLINE KARARI). Yan etkiler AYNEN.
fn oturum_yenileme_sonucu(
    bellek: &Mutex<Option<auth::Session>>,
    root: &std::path::Path,
    kayitli: auth::Session,
    yenile: impl FnOnce(&str, &str) -> (Result<auth::Session, auth::AuthError>, Option<String>),
) -> AuthStatus {
    let (sonuc, red) = yenile(&kayitli.refresh_token, &kayitli.email);
    match (oturum_karari(&sonuc), sonuc) {
        (OturumKarari::Yenilendi, Ok(yeni)) => {
            // Yenilenen refresh_token'ı SAKLA (Supabase rotasyon yapar; eskisi geçersizleşir).
            let _ = secret_store::save(root, &yeni);
            let email = yeni.email.clone();
            *bellek.lock().unwrap() = Some(yeni);
            AuthStatus::giris_yapildi(&email, "fresh", false)
        }
        (OturumKarari::Sil, _) => {
            // 🔴 SAHA (2026-10-17): silme NEDENİ günlüğe (yalnız HTTP durumu + GoTrue kodu; jeton / e-posta YOK).
            if let Some(o) = oturum_gunlugu_olayi(&OturumKarari::Sil, red.as_deref()) {
                secret_store::oturum_gunlugune_yaz(root, &o);
            }
            secret_store::clear(root);
            offline_account::sil(root, &kayitli.email); // sunucu oturumu iptal etti → internetsiz de açılmasın (#40)
            AuthStatus::cikis_yapildi(false)
        }
        // ÇEVRİMDIŞI / geçici sunucu hatası → kayıtlı oturumla devam (yukarıdaki OFFLINE KARARI).
        _ => {
            if let Some(o) = oturum_gunlugu_olayi(&OturumKarari::CevrimdisiDevam, red.as_deref()) {
                secret_store::oturum_gunlugune_yaz(root, &o);
            }
            let email = kayitli.email.clone();
            *bellek.lock().unwrap() = Some(kayitli);
            AuthStatus::giris_yapildi(&email, "cached", true)
        }
    }
}

/// KP-5 B4 (A2 deseni): `auth_login` sonrası "Beni hatırla" kaydı — kök ENJEKTE (testte geçici kök). 2026-10-18: kutunun kararı AYRICA
/// tercih işaretine yazılır — pencerede çıkış kaydı siler ama bu kararı silmez, pencerede yapılan sonraki giriş yeniden hatırlanır
/// (secret_store::rotasyonu_isle rıza kapısı). "Beni hatırla" İŞARETSİZ → oturum SÜREÇ-ÖMÜRLÜ; önceki bir kayıt da temizlenir (yoksa
/// kullanıcı kutucuğu kaldırdığında eski jeton diskte kalırdı).
fn giris_kaydini_isle(root: &std::path::Path, oturum: &auth::Session, hatirla: bool) {
    secret_store::hatirla_tercihini_yaz(root, hatirla);
    if hatirla {
        secret_store::save(root, oturum);
    } else {
        secret_store::clear(root);
    }
}

/// KP-5 B4 (A2 deseni): `auth_logout` gövdesi — sıra AYNEN: ÖNCE yerel / backend temizliği (kesin çalışır: backend devir oturumu →
/// "Beni hatırla" kaydı), SONRA ağ bildirimi (best-effort; çevrimdışıysa sessizce geçer). Backend temizleyici ve ağ bildirimi ENJEKTE.
fn cikis_isle(
    root: &std::path::Path,
    port: Option<u16>,
    oturum: Option<auth::Session>,
    backend_temizle: impl FnOnce(u16),
    aga_bildir: impl FnOnce(&str),
) {
    if let Some(p) = port {
        backend_temizle(p);
    }
    cevrimdisi_acmayi_kapat(root, oturum.as_ref());
    secret_store::clear(root);
    if let Some(s) = oturum.filter(|s| !s.cevrimdisi_mi()) {
        aga_bildir(&s.access_token);
    }
}

/// Sessiz yenileme sonucundan çıkan KARAR (saf → birim-testlenebilir).
///
/// ⚠️ Bu ayrım hasta erişilebilirliğinin kilit noktası: "sunucuya ULAŞAMADIM" ile "sunucuya
/// ULAŞTIM ve HAYIR dedi" AYNI KOVAYA konulamaz. Birincisinde kullanıcıyı kilitlemek, internetsiz
/// bir klinikte tedavi cihazını kullanılamaz hale getirir; ikincisinde ise jeton gerçekten
/// iptal edilmiştir (parola değişti / oturum kapatıldı) ve kaydı tutmak güvenlik açığıdır.
#[derive(Debug, PartialEq, Eq)]
enum OturumKarari {
    /// Yenilendi → yeni oturumu SAKLA ve kullan.
    Yenilendi,
    /// Ulaşılamadı / geçici hata → KAYITLI oturumla ÇEVRİMDIŞI devam.
    CevrimdisiDevam,
    /// Sunucu jetonu AÇIKÇA reddetti → kaydı SİL, giriş ekranına dön.
    Sil,
}

/// Açılış yenilemesinin oturum tanı günlüğü satırı (saf → birim-testlenebilir). `red`: `auth::son_yenileme_reddi()`
/// (yalnız HTTP durumu + GoTrue kodu). Silmede HER ZAMAN satır; korumada yalnız sunucu yanıt verdiyse (ağ yoksa günlük
/// boşuna büyümesin); yenilendiyse satır yok.
fn oturum_gunlugu_olayi(karar: &OturumKarari, red: Option<&str>) -> Option<String> {
    match karar {
        OturumKarari::Sil => Some(format!(
            "acilis yenilemesi REDDEDILDI ({}) -> 'Beni hatirla' kaydi SILINDI, giris ekrani",
            red.unwrap_or("kayitli refresh jetonu bos")
        )),
        OturumKarari::CevrimdisiDevam => {
            red.map(|r| format!("acilis yenilemesi basarisiz ({r}) -> kayit KORUNDU, cevrimdisi devam"))
        }
        OturumKarari::Yenilendi => None,
    }
}

fn oturum_karari(sonuc: &Result<auth::Session, auth::AuthError>) -> OturumKarari {
    match sonuc {
        Ok(_) => OturumKarari::Yenilendi,
        Err(auth::AuthError::SessionRevoked) => OturumKarari::Sil,
        Err(_) => OturumKarari::CevrimdisiDevam,
    }
}

/// Y211 · S-D67.15: giriş hatası arayüze `{kod, mesaj}` olarak gider — `doLogin`'in DAVRANIŞI makine-okur koda (`AuthError::kod`),
/// ekran metni `mesaj`a bakar (metin dil / üslup için değişebilir; eskiden "parola hatalı" metni sözleşmeydi).
#[derive(serde::Serialize)]
struct GirisHatasi {
    kod: &'static str,
    mesaj: String,
}

/// E-posta + parola ile giriş. `remember` → oturum işletim sistemi korumalı depoya yazılır.
///
/// GÜVENLİK: parola YALNIZ burada ve `auth_offline_ile`de geçer; hiçbir yere yazılmaz, hata metinlerine konmaz. Diske yalnız geri
/// döndürülemeyen doğrulama değeri gider (`offline_account`).
///
/// KP-7 A2 (madde 2): `auth_login` komutunun (shell.rs, İNCE S kabuğu) GÖVDESİ — kurulum kökü (`kok`) ve dış bağ (`KomutOrtami`:
/// giriş isteği, çalışan backend hedefi, oturum devri) ENJEKTE. Sıra ve hata eşlemesi AYNEN.
async fn auth_login_ile<O: KomutOrtami>(
    ortam: &O,
    state: &AppState,
    kok: std::path::PathBuf,
    email: String,
    password: String,
    remember: bool,
) -> Result<AuthStatus, GirisHatasi> {
    let (e, p, o, k, b) = (email.trim().to_string(), password, ortam.clone(), kok.clone(), state.session.clone());
    let sonuc = tauri::async_runtime::spawn_blocking(move || {
        diskteki_cikisi_uygula(&k, &b); // önceki çıkışın işareti yeni girişi silmesin
        let (sonuc, kabul) = auth::iki_bicimle_gir(&p, |s| o.giris_yap(&e, s));
        cevrimdisi_kaydini_isle(&k, &e, kabul, &sonuc, auth::now_unix());
        sonuc
    })
    .await
    .map_err(|err| GirisHatasi {
        kod: "gorev_coktu",
        mesaj: pemf_launcher_core::lang::t_ile("rust.hata.girisGorevCoktu", &[("err", &err.to_string())]),
    })?;
    // `AuthError`'ın Display'i zaten TÜRKÇE ve HTTP gövdesini yansıtmaz (bkz. core/auth.rs).
    let session = sonuc.map_err(|err| GirisHatasi { kod: err.kod(), mesaj: err.to_string() })?;

    let root = kok.clone();
    let s2 = session.clone();
    let hatirla = remember && secret_store::available();
    let _ = tauri::async_runtime::spawn_blocking(move || giris_kaydini_isle(&root, &s2, hatirla)).await; // KP-5 B4: gövde testli

    let email_out = session.email.clone();
    *state.session.lock().unwrap() = Some(session);

    // Backend ZATEN çalışıyorsa (kullanıcı önce Başlat'a bastıysa) oturumu HEMEN devret —
    // uygulama bir sonraki yüklemede kendi login'ini atlar.
    if let Some(port) = calisan_backend_portu_ile(ortam, state, kok).await {
        ortam.oturumu_devret(state, port).await;
    }
    Ok(AuthStatus::giris_yapildi(&email_out, "fresh", false))
}

/// Sunucunun giriş yanıtına göre çevrimdışı açma kaydı (2.4.5 #40): kabul etti → yazılır / yenilenir ("Beni hatırla"dan bağımsız) · bu
/// bilgisayarda kayıtlı olan şifreyi artık REDDEDİYOR (başka yerde değişmiş) → silinir. Yazım hatası ve internet kesintisi kayda dokunmaz.
fn cevrimdisi_kaydini_isle(root: &std::path::Path, email: &str, sifre: &str, sonuc: &Result<auth::Session, auth::AuthError>, simdi: i64) {
    match sonuc {
        Ok(_) => {
            let _ = offline_account::kaydet(root, email, sifre, simdi);
        }
        Err(auth::AuthError::BadCredentials) if offline_account::dogrula(root, email, sifre) => offline_account::sil(root, email),
        Err(_) => {}
    }
}

/// «Çevrimdışı başlat» (2.4.5 #40): internet yokken e-posta + şifre bu bilgisayarda daha önce sunucuyla doğrulanan bir hesabınsa hesap
/// yerelde açılır ve çalışan arka uca devredilir (jetonsuz; program profil ekranına geçer). Ağa çıkılmaz. Eşleşmezse durum "giriş
/// yapılmadı" döner, hiçbir şey değişmez. Pencerede o arada yapılmış gerçek giriş varsa o oturum KORUNUR.
async fn auth_offline_ile<O: KomutOrtami>(
    ortam: &O,
    state: &AppState,
    kok: std::path::PathBuf,
    email: String,
    password: String,
) -> Result<AuthStatus, String> {
    let (r, e) = (kok.clone(), email.clone());
    if !tauri::async_runtime::spawn_blocking(move || offline_account::dogrula(&r, &e, &password)).await.unwrap_or(false) {
        return Ok(AuthStatus::cikis_yapildi(true));
    }
    let acilan = state.session.lock().unwrap().get_or_insert_with(|| auth::Session::cevrimdisi(&offline_account::sade_adres(&email))).email.clone();
    if let Some(port) = calisan_backend_portu_ile(ortam, state, kok).await {
        ortam.oturumu_devret(state, port).await;
    }
    Ok(AuthStatus::giris_yapildi(&acilan, "cached", true))
}

/// Çıkış: backend'deki devredilmiş oturumu sil + yerel kaydı sil + Supabase'e bildir.
///
/// Sıra önemli: ÖNCE yerel/backend temizliği (kesin çalışır), SONRA ağ bildirimi (best-effort).
/// Böylece internet yokken de çıkış GERÇEKTEN olur.
///
/// KP-7 A2 (madde 2): `auth_logout` komutunun (shell.rs, İNCE S kabuğu) GÖVDESİ — kurulum kökü ve dış bağ (`KomutOrtami`: çalışan
/// backend hedefi, backend devir oturumunun temizliği, ağ çıkışı) ENJEKTE. Sıra AYNEN.
async fn auth_logout_ile<O: KomutOrtami>(ortam: &O, state: &AppState, root: std::path::PathBuf) -> Result<AuthStatus, String> {
    let session = state.session.lock().unwrap().take();
    let port = calisan_backend_portu_ile(ortam, state, root.clone()).await;
    let o = ortam.clone();

    let _ = tauri::async_runtime::spawn_blocking(move || {
        // KP-5 B4: sıra `cikis_isle`de (testli); ağ çıkışı best-effort, çevrimdışıysa sessizce geçer.
        cikis_isle(&root, port, session, |p| o.backend_oturumunu_temizle(p), |jeton| {
            o.aga_cikis_bildir(jeton);
        })
    })
    .await
    .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.cikisGorevCoktu", &[("e", &e.to_string())]))?;

    Ok(AuthStatus::cikis_yapildi(false))
}

/// Oturumun devredileceği backend portu.
///
/// ⚠️ DENETİM 2026-08-06 (JETON SIZINTISI — bu denetimde düzeltildi): burada `read_backend_port`
/// HAM okunuyordu. `backend.port` bilinçli olarak "kesin ölü" teyidi olmadan silinmez (bobinlerin
/// E-stop adresi), yani çökme/kapanma sonrası diskte bayat kalır; o portu kapan HERHANGİ bir yerel
/// süreç `auth_login` sırasında Supabase access+refresh jetonlarını alırdı. Artık diskten gelen
/// port `/api/health` imzasıyla doğrulanıyor (`backend::session_target_port`); kendi başlattığımız
/// süreç yoklanmadan kabul edilir.
///
/// `async`: doğrulama BLOKLAYAN HTTP → olay-döngüsü thread'inde çalışmamalı (bu oturumdaki P0
/// donma hatasının aynısı). Kendi sürecimiz varsa ağa hiç çıkılmaz.
///
/// KP-7 A2 (madde 2): kurulum kökü ve hedef port kararı (`KomutOrtami::oturum_hedef_portu` — üretim `backend::session_target_port`)
/// ENJEKTE; testte gerçek kök / varsayılan port yoklaması YOK.
async fn calisan_backend_portu_ile<O: KomutOrtami>(ortam: &O, state: &AppState, root: std::path::PathBuf) -> Option<u16> {
    let tracked = state.proc.lock().unwrap().as_ref().map(|(_, p)| *p);
    let o = ortam.clone();
    tauri::async_runtime::spawn_blocking(move || o.oturum_hedef_portu(tracked, &root))
        .await
        .ok()
        .flatten()
}

/// KP-4 A2c (Y257 a): `discard_pending_blocking`'in gövdesi — kök ENJEKTE (testte sahte kök; gerçek kurulum / gerçek ortam okunmaz).
fn discard_pending_ile(root: &std::path::Path, manifest_raw: Option<String>) -> Result<(), String> {
    install::clear_pending(&root);
    if let Some(m) = manifest_raw {
        install::clear_partials(&root, &flow::plan_part_paths(&m, &root));
    }
    Ok(())
}

/// OTO-GÜNCELLEME uygula: yeni launcher setup'ını indir (host-pinli) + SHA256 doğrula + sessiz (`/S`)
/// kur + yeniden başlat. GÜNCELLEME ONAYI (Y253 / Y254, 2026-11-06): UI bunu YALNIZ kullanıcı onayından (ya da zorunlu
/// güncellemeden) ve seans kapısı (`guncelleme_engeli`) açıldıktan SONRA çağırır — 2026-11-06'ya dek açılışta SORMADAN çağrılıyordu.
/// İlerleme `get_progress` ile POLL edilir. Başarılıysa uygulamadan ÇIKAR (detached helper setup'ı
/// çalıştırıp yeni launcher'ı başlatır); BAŞARISIZSA Err → UI normal boot'a düşer (güncelleme
/// kullanıcıyı ASLA bloklamaz — internet kesik/indirme bozuksa uygulama yine açılır).
///
/// KP-6 D7 (madde 6): `apply_self_update` komutunun (shell.rs, İNCE S kabuğu; Windows dışı ret orada) GÖVDESİ — kurulum kökü, geçici dizin
/// ve dış bağ (`KomutOrtami`: seans kapısı, kurucu indirme, çalışan backend, güncelleme penceresi, yeniden başlatıcı, çıkış) ENJEKTE. Sıra ve
/// kararlar AYNEN.
#[cfg(windows)]
#[allow(clippy::too_many_arguments)]
async fn apply_self_update_ile<O: KomutOrtami>(
    ortam: &O,
    state: &AppState,
    kurulum_koku: std::path::PathBuf,
    gecici: std::path::PathBuf,
    url: String,
    sha256: String,
    size: u64,
    // Hedef sürüm — SONSUZ DÖNGÜ koruması için kaydedilir (bkz. install::record_selfupdate_attempt).
    version: String,
) -> Result<(), String> {
    // GÜVENLİK: imzasız setup exe çalıştırılacak → SHA256 ZORUNLU (manifest host-pinli kaynaktan
    // geldiği için sha güven çıpasıdır). url host-pinlemesi download_to_file içinde uygulanır.
    if sha256.trim().is_empty() {
        return Err(pemf_launcher_core::lang::t("rust.hata.guncellemeSha256Yok"));
    }
    // ⚠️ DENETİM 2026-08-04: AKTİF TEDAVİ SIRASINDA GÜNCELLEME YOK.
    // Bu akış açılışta SESSİZ çalışır ve sonunda `/S` kurulum yapar; NSIS yükseltme kancası
    // `taskkill /F /IM PEMF_Backend.exe` ile backend'i öldürür. Backend'i launcher'dan bağımsız
    // sahiplenebildiğimiz için (bkz. detect_running_backend) launcher yeniden açıldığında
    // HASTA ÜZERİNDE SÜREN bir seans olabilir; güncelleme onu yarıda keserdi. Bobinler
    // uninstaller kancasının E-stop'uyla güvene alınır — yani hasta güvenliği korunur — ama
    // tedavi yarım kalır ve veteriner sebebini göremez. Seans bitince güncelleme yapılır.
    // P1: `None` = BİLİNMİYOR. Seans durumunu öğrenemiyorsak seansı kesme riskini ALMAYIZ →
    // ertele. Kapı `aktif_seans_kapisi`'nda TEK yerde; `apply_runtime_update` de onu kullanır.
    // ⚠️ DENETİM 2026-08-23 (C6): KURULUM KİLİDİ BURADA DA ALINIR.
    // 2026-08-16'da (Bulgu 3) kilit `apply_runtime_update`e eklenmişti; `install_and_launch`,
    // `repair` ve `uninstall` da alıyor — ağacı değiştiren akışlar arasında kilitsiz kalan
    // TEK akış self-update'ti. Oysa bu akış da en sonunda NSIS'i `/S` ile çalıştırıyor ve
    // kurulum kancası `taskkill /F /IM PEMF_Backend.exe /T` yapıyor: ikinci bir pencere o
    // sırada kurulum/onarım/runtime-güncellemesi yapıyorsa ONUN backend'i ölür, sağlık kapısı
    // düşer ve SAĞLAM bir güncelleme boşuna geri alınır (ya da ağaç yarım kalır).
    // ⚠️ `let _ =` DEĞİL `let _kilit =`: `let _` bağlaması değeri ANINDA düşürür, koruma olmaz.
    // Kilit elde edilemezse güncelleme yapılmaz — sonraki açılışta yeniden denenir
    // (installer önbellekte, maliyeti yok). Bu, `apply_runtime_update` ile aynı sözleşmedir.
    let _kilit = install::kurulum_kilidi_al(&kurulum_koku)?;
    ortam.guncelleme_kapisi(&kurulum_koku)?;
    *state.progress.lock().unwrap() = None;
    state.control.store(CTL_RUN, Ordering::Relaxed);

    // ⚠️ DENETİM 2026-08-04: hedef SABİT bir addı (`PEMFVetClient-Update.exe`) ve batch onu
    // ~3 sn SONRA `/S` ile SESSİZCE kuruyor. Sabit + tahmin edilebilir ad iki soruna yol açar:
    //   (a) önceki bir denemeden kalan BAYAT exe aynı yolda durur (SHA doğrulaması onu yakalar
    //       ama kullanıcı sebebi anlaşılmayan bir "doğrulanamadı" hatası görür);
    //   (b) yol önceden bilindiği için dosya indirilmeden ÖNCE oraya bir şey konabilir.
    // Adı beklenen SHA'ya bağlıyoruz: farklı içerik = farklı dosya, bayat dosya zararsız,
    // yol da önceden tahmin edilemez. (Temp Windows'ta kullanıcıya özeldir; bu, aynı
    // kullanıcı olarak koşan bir saldırganı DEĞİL, kaza ve önden-yerleştirmeyi keser.)
    // Yalnız hex karakterleri al: manifest'ten gelen değer beklenmedik biçimdeyse bayt-indeksli
    // dilimleme UTF-8 sınırını bölüp PANİKLEYEBİLİRDİ (launcher'da panik = pencere kapanır).
    let sfx: String = sha256
        .trim()
        .chars()
        .filter(|c| c.is_ascii_hexdigit())
        .take(16)
        .map(|c| c.to_ascii_lowercase())
        .collect();
    let sfx = if sfx.is_empty() { "x".to_string() } else { sfx };
    let dest = gecici.join(format!("PEMFVetClient-Update-{sfx}.exe"));
    // Eski sürümlerin bıraktığı sabit-adlı artığı temizle (disk + karışıklık).
    let _ = std::fs::remove_file(gecici.join("PEMFVetClient-Update.exe"));
    let (u, sha, dest2) = (url.clone(), sha256.clone(), dest.clone());
    let store = state.progress.clone();
    let ortam2 = ortam.clone();
    let ctrl = state.control.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let mut on = ortam2.ilerleme_yazici(store);
        let control = || match ctrl.load(Ordering::Relaxed) {
            CTL_CANCEL => net::Control::Cancel,
            CTL_PAUSE => net::Control::Pause,
            _ => net::Control::Continue,
        };
        // GÜNCELLEME ONAYI: onaylı akış etkin seans bitene dek bekleyip YENİDEN dener — doğrulanmış kurucu (adı sha'ya bağlı)
        // zaten duruyorsa yeniden İNMEZ; bozuk / yarım dosya doğrulamadan geçemez → normal indirme.
        if verify::verify_file(&dest2, &sha).is_err() {
            let mut dl = |done, total| {
                on(flow::Progress::Downloading { what: "Güncelleme".to_string(), done, total });
            };
            ortam2.kurucu_indir(&u, &dest2, size, &sha, &mut dl, &control)
                .map_err(|e| e.to_string())?;
        }
        on(flow::Progress::Verifying { what: "Güncelleme".to_string() });
        verify::verify_file(&dest2, &sha).map_err(|e| {
            // Bozuk/sahte setup'ı ASLA çalıştırma → sil.
            let _ = std::fs::remove_file(&dest2);
            pemf_launcher_core::lang::t_ile("rust.hata.guncellemeDogrulanamadi", &[("e", &e.to_string())])
        })?;
        Ok(())
    })
    .await
    .map_err(|e| pemf_launcher_core::lang::t_ile("rust.hata.guncellemeGorevCoktu", &[("e", &e.to_string())]))??;

    // DENETİM 2026-08-04: denemeyi installer'ı BAŞLATMADAN ÖNCE kaydet. Kurulum "başarılı"
    // olup sürüm DEĞİŞMEZSE (manifest sürümü ile paketin gerçek sürümü ayrışmışsa) bir sonraki
    // açılışta sayaç dolar ve OTOMATİK kurulum durur → sonsuz indir-kur-yeniden başlat
    // döngüsü kırılır. Sürüm gerçekten yükselirse fetch_profiles kaydı temizler.
    // ⚠️ DENETİM 2026-08-04 (P2 — KAPININ TOCTOU'SU): aktif-seans kontrolü İNDİRMEDEN ÖNCE
    // bir kez yapılıyordu. İndirme klinik hattında dakikalar sürer (ve kullanıcı
    // DURAKLATABİLİR → pencere sınırsız uzar). O sırada veteriner tedaviyi başlatırsa,
    // indirme bitince NSIS `taskkill /F /IM PEMF_Backend.exe` ile SÜREN SEANSI keserdi —
    // kapının engellemek için var olduğu sonucun aynısı. Yıkıcı adımdan HEMEN ÖNCE tekrar bak.
    {
        let root = kurulum_koku.clone();
        // GI4-D1 (istem 110 R1): yıkıcı adımdan hemen önceki seans sorusu kanıtsız ama kimliği tanınan backend'e de gider.
        if let Some(p) = ortam.calisan_backend(&root).or_else(|| ortam.seans_kapisi_backendi(&root)) {
            match backend::session_active(p) {
                Some(true) => {
                    return Err(
                        pemf_launcher_core::lang::t("rust.hata.seansBasladiGuncellemeErtelendi"),
                    )
                }
                None => {
                    return Err(
                        pemf_launcher_core::lang::t("rust.hata.kurulumBackendYanitsiz"),
                    )
                }
                Some(false) => {}
            }
        }
    }
    install::record_selfupdate_attempt(&kurulum_koku, &version);
    // 🔴 [F5-SELFUPDATE] (saha bildirimi 2026-09-03): "güncelleme sonrası kapatıp açınca hesaptan
    // çıkmış oluyor, e-posta+şifre yeniden isteniyor". Kök neden: bu yol `app.exit(0)` ile çıkar;
    // teardown'daki [F5] "kapanış-ÖNCESİ son oturum yakalama" YALNIZ `WindowEvent::Destroyed`
    // kancasında ve `stop_backend_for_teardown`da vardı — `app.exit()` açık pencerelere Destroyed'ı
    // güvenilir teslim etmez (ve etse bile süreç çıkışıyla yarışır). Uygulama PENCERESİ (supabase-js)
    // oturumu tazeledikçe refresh jetonunu DÖNDÜRÜR (tek-kullanımlık) ve backend posta kutusuna
    // yazar; rotasyon-senkron thread'i 60 sn'de bir çektiği için diskteki kopya son rotasyonun
    // gerisinde kalabilir. (NSIS `/S` sessiz kurulumda kancalar KOŞMAZ — backend yetim kalır; yeni
    // launcher onu sahiplenir ya da runtime güncellemesi kill_stray ile öldürür.) Bu yol tek başına
    // en fazla 1 nesil kaybettirir (GoTrue 1 nesil geriyi tolere eder) → İKİNCİL kemer. ASIL neden
    // pencerenin kalıcı localStorage kopyası (app 1.9.40, pf/src/services/supabaseAuth.ts).
    // Çözüm: relauncher'dan ÖNCE, teardown ile AYNI yardımcıyla son oturumu diske işle.
    // ⚠️ YALNIZ bu oturumun TRACKED backend'i (`state.proc`): child ALINMAZ (kill burada değil, NSIS'te);
    // `detect_running_backend`/`backend.port` (orphan) ASLA — başka sürecin jetonunu okumak
    // zehirlenmedir (bkz. f5_kapanis_sirasi_* parite testi). Kilit: f5_selfupdate_son_yakalama_var.
    {
        let tracked_port = state.proc.lock().unwrap().as_ref().map(|(_, p)| *p);
        if let Some(port) = tracked_port {
            son_oturumu_yakala(port, &kurulum_koku, &state.session); // [F5] relauncher ÖNCE
        }
    }
    // İndirildi + SHA doğrulandı → sessiz kur + yeniden başlat helper'ını DETACHED başlat, sonra çık.
    // [GÜNCELLEME EKRANI] (saha bildirimi 2026-09-04): çıkıştan yeni sürüm açılana kadar ekran
    // BOŞTU (Defender'ın 265 MB setup taraması + NSIS + sabit beklemeler) → kullanıcı exe'ye
    // yeniden tıklıyordu. Sıra: işaret → bilgilendirme penceresi → batch → çık. Pencere
    // açılamazsa güncelleme YİNE sürer (eski davranış); batch başlatılamazsa işaret silinir.
    let kok = kurulum_koku.clone();
    install::guncelleme_isareti_yaz(&kok, env!("CARGO_PKG_VERSION"), &version);
    let pencere_sonuc = ortam.guncelleme_penceresini_ac(&sfx);
    // Bulgu #6: pencere sonucunu yardımcının GÜNLÜĞÜNE yaz (aynı dosya; batch `>>` ile ekler).
    // Dosya adı `build_relaunch_script`in %TEMP%\pemf_selfupdate_<pid>.log'uyla AYNI olmalı.
    let _ = std::fs::write(
        gecici.join(format!("pemf_selfupdate_{}.log", std::process::id())),
        pencere_gunluk_satiri(&pencere_sonuc),
    );
    let pencere = pencere_sonuc.ok(); // akış değişmez: pencere hatası güncellemeyi DURDURMAZ
    kurtarmayi_kes(state).await; // #41: kurucu backend'i kapatacak → bekçi yeniden AÇMAZ
    if let Err(e) = ortam.yeniden_baslaticiyi_baslat(&dest, pencere.as_deref()) {
        install::guncelleme_isaretini_temizle(&kok);
        if state.proc.lock().unwrap().is_some() {
            state.bekci.izle(); // güncelleme olmadı, program çalışıyor → izleme sürer
        }
        return Err(e);
    }
    ortam.cik();
    Ok(())
}

/// [GÜNCELLEME EKRANI] Bilgilendirme penceresi kipi (bkz. `guncelleme_ekranini_calistir`).
const GUNCELLEME_EKRANI_ARG: &str = "--guncelleme-ekrani";
/// Boşlukta yeniden tıklanan ESKİ exe'nin sessizce çıkacağı azami işaret yaşı (sn). Kurulum bu
/// süreyi aşarsa (başarısız/asılı) uygulama yine açılabilmeli → kilit kendiliğinden çözülür.
const GUNCELLEME_KILIT_AZAMI_S: u64 = 120;
/// Bilgilendirme penceresinin kendini kapatacağı azami süre (sn) — işaret silinmese bile.
const GUNCELLEME_EKRANI_AZAMI_S: u64 = 180;
static GUNCELLEME_MODU: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Pencere sonucunun relauncher günlüğüne yazılacak satırı — saf, tablo-testli (bulgu #6).
#[cfg_attr(not(windows), allow(dead_code))]
fn pencere_gunluk_satiri(sonuc: &Result<std::path::PathBuf, String>) -> String {
    match sonuc {
        Ok(p) => format!("[rust] pencere=1 {}\r\n", p.display()),
        Err(e) => format!("[rust] pencere=0 {e}\r\n"),
    }
}

/// Sessiz kurulum + yeniden başlatma helper'ı (Windows). Bu launcher ÇIKTIKTAN sonra bağımsız
/// çalışsın diye DETACHED bir batch başlatır: kısa bekle (launcher çıksın, exe kilidi bıraksın) →
/// setup'ı `/S` sessiz kur (NSIS eski sürümü kaldırıp yenisini kurar) → yeni launcher'ı başlat →
/// kendini sil. Tauri NSIS `currentUser` kurulumu (AppData\Local) olduğundan UAC prompt'u YOK.
/// Yeniden-başlatma batch'inin İÇERİĞİNİ üret (saf → birim-test edilebilir). Batch-enjeksiyonu
/// savunması: yollar tırnak / yeni-satır içeremez (meşru Windows yollarında bulunmaz). `ping` =
/// taşınabilir uyku (timeout.exe redirected-stdin'de çalışmaz): ~3sn bekle → sessiz kur → ~2sn → başlat.
/// 🔴 SAHA ARIZASI 2026-09-05 — YARDIMCI BATCH'İN SÜREÇ BAYRAKLARI.
///
/// `DETACHED_PROCESS` verilen `cmd.exe` KONSOLSUZ başlar ve **ilk BORU (`|`) satırında ÖLÜR**.
/// 1.9.45'te bekleme döngüsüne `tasklist … | find …` eklendi; o satır batch'in İLK çalışan
/// satırıydı → yardımcı hiç kurulum yapmadan ölüyordu. Görünen belirti dört katlıydı ve hiçbiri
/// sebebi göstermiyordu: kurulum olmuyor, uygulama geri açılmıyor, bilgilendirme penceresi
/// 180 sn ekranda kalıyor, `.bat` kendini silmiyor (sonuna hiç varmıyor).
///
/// ÖLÇÜM (varsayım değil): aynı batch dört bayrak kombinasyonuyla koşuldu —
///   DETACHED|GRUP|NO_WINDOW → yalnız "BASLADI" yazıldı, boruda öldü
///   DETACHED|GRUP           → yalnız "BASLADI" yazıldı, boruda öldü
///   GRUP|NO_WINDOW          → SONA KADAR koştu
///   bayraksız               → SONA KADAR koştu
///
/// `CREATE_NO_WINDOW` konsol-altsistem sürece GİZLİ bir konsol verir: boru çalışır, kullanıcı
/// hiçbir şey görmez (siyah-konsol kapısı korunur). Süreç bağımsızlığı `DETACHED_PROCESS`e
/// BAĞLI DEĞİLDİR — Windows'ta ebeveynin çıkması çocuğu öldürmez; Ctrl+C/konsol sinyallerinden
/// ayrışma `CREATE_NEW_PROCESS_GROUP` ile zaten sağlanır.
#[cfg(windows)]
const YARDIMCI_BATCH_BAYRAKLARI: u32 = 0x0000_0200 /* CREATE_NEW_PROCESS_GROUP */ | 0x0800_0000 /* CREATE_NO_WINDOW */;

#[cfg(windows)]
fn build_relaunch_script(installer: &str, exe: &str, eski_pid: u32, pencere: Option<&str>) -> Result<String, String> {
    for p in [Some(installer), Some(exe), pencere].into_iter().flatten() {
        if p.contains('"') || p.contains('\r') || p.contains('\n') {
            return Err(pemf_launcher_core::lang::t("rust.hata.guncellemeYoluGuvensiz"));
        }
    }
    let exe_adi = std::path::Path::new(exe)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("PEMFVetClient.exe");
    // Araçları TAM YOLLA çağır: PATH'te Git'in `find`i öne çıkabiliyor (geliştirici makinesi).
    const TL: &str = "%SystemRoot%\\System32\\tasklist.exe";
    const FS: &str = "%SystemRoot%\\System32\\findstr.exe";
    // ⚠️ BORU YASAK (yukarıdaki saha arızası). `tasklist` çıktısı GEÇİCİ DOSYAYA yönlendirilir,
    // `findstr` o dosyayı okur. Yönlendirme konsolsuz `cmd`de de çalışır; boru çalışmaz.
    // Kapı: `betik_BORU_icermez` + `yardimci_batch_uretimdeki_bayraklarla_SONA_KADAR_kosar`.
    let t = format!("%TEMP%\\pemf_upd_{eski_pid}.txt");
    let g = format!("%TEMP%\\pemf_selfupdate_{eski_pid}.log");
    let mut s = String::from("@echo off\r\n");
    s.push_str(&format!("set \"T={t}\"\r\nset \"G={g}\"\r\n"));
    // Günlük: bu yardımcı sessizce ölürse sahada tek kanıt budur (arıza tam da bu yüzden
    // teşhis edilemiyordu — hiçbir yere hiçbir şey yazılmıyordu).
    // `>>` (EKLE) — Rust tarafı aynı dosyaya pencere sonucunu ÖNCE yazar (bulgu #6); `>` onu ezerdi.
    s.push_str("echo [%DATE% %TIME%] yardimci basladi >> \"%G%\"\r\n");
    // 1) Launcher'ın çıkmasını PID ile bekle (~1 sn adımlarla; en çok ~30 sn).
    s.push_str("set /a n=0\r\n:bekle\r\n");
    s.push_str(&format!("{TL} /FI \"PID eq {eski_pid}\" /NH > \"%T%\" 2>nul\r\n"));
    s.push_str(&format!("{FS} /C:\" {eski_pid} \" \"%T%\" >nul 2>&1\r\n"));
    s.push_str("if errorlevel 1 goto kur\r\nset /a n+=1\r\nif %n% GEQ 30 goto kur\r\n");
    s.push_str("ping -n 2 127.0.0.1 >nul\r\ngoto bekle\r\n:kur\r\n");
    s.push_str("echo [%TIME%] kurulum baslatiliyor (bekleme turu %n%) >> \"%G%\"\r\n");
    // 2) Sessiz kurulum (NSIS eski dosyaların üstüne yazar; `/S`te kancalar koşmaz).
    s.push_str(&format!("\"{installer}\" /S\r\n"));
    s.push_str("echo [%TIME%] kurulum bitti errorlevel=%ERRORLEVEL% >> \"%G%\"\r\n");
    s.push_str("ping -n 2 127.0.0.1 >nul\r\n");
    // 3) Kullanıcı bu arada yeni exe'yi KENDİSİ açtıysa ikinci pencere AÇMA. `/FO CSV` ŞART:
    //    tablo çıktısı görüntü adını 25 karakterde KIRPAR (ölçüldü: uzun ad hiç eşleşmedi → ikinci
    //    pencere açıldı); CSV kırpmaz. `/NH` başlığı atar.
    s.push_str(&format!("{TL} /FI \"IMAGENAME eq {exe_adi}\" /NH /FO CSV > \"%T%\" 2>nul\r\n"));
    s.push_str(&format!("{FS} /I /C:\"{exe_adi}\" \"%T%\" >nul 2>&1\r\n"));
    // ⚠️ `if errorlevel` ile onu ÜRETEN komut arasına HİÇBİR satır girmez (echo dahil): araya
    // giren komut ERRORLEVEL'i sıfırlayabilir ve uygulama bir daha ASLA başlatılmaz. Günlük
    // satırı bu yüzden if'ten SONRA. Parantezli if/else de kullanılmaz — `%TIME%` gibi özel
    // karakterli değerlerle blok ayrıştırması kırılgandır.
    s.push_str(&format!("if errorlevel 1 start \"\" \"{exe}\"\r\n"));
    s.push_str("echo [%TIME%] baslatma adimi gecildi >> \"%G%\"\r\n");
    s.push_str("del \"%T%\" >nul 2>&1\r\n");
    // 4) Bilgilendirme penceresinin kopyasını (kendini kapatınca) sil — en çok ~40 sn dene.
    if let Some(pk) = pencere {
        s.push_str("set /a k=0\r\n:sil\r\n");
        s.push_str(&format!("del \"{pk}\" >nul 2>&1\r\nif not exist \"{pk}\" goto son\r\n"));
        s.push_str("set /a k+=1\r\nif %k% GEQ 40 goto son\r\nping -n 2 127.0.0.1 >nul\r\ngoto sil\r\n:son\r\n");
    }
    s.push_str("echo [%TIME%] yardimci bitti >> \"%G%\"\r\n");
    s.push_str("del \"%~f0\"\r\n");
    Ok(s)
}

/// Kaldırma batch'inin İÇERİĞİNİ üret (saf → birim-test edilebilir). Batch-enjeksiyon savunması:
/// yol tırnak/yeni-satır içeremez (meşru Windows yollarında bulunmaz). `ping` = taşınabilir uyku
/// (`timeout.exe` redirected-stdin'de çalışmaz): ~5sn bekle (launcher çıksın, `PEMFVetClient.exe`
/// kilidi kalksın) → uninstaller'ı İNTERAKTİF başlat (kullanıcı 'uygulama verisini sil' checkbox'ını
/// görsün; `/S` YOK) → batch kendini sil.
#[cfg(windows)]
fn build_uninstall_script(uninstaller: &str) -> Result<String, String> {
    if uninstaller.contains('"') || uninstaller.contains('\r') || uninstaller.contains('\n') {
        return Err(pemf_launcher_core::lang::t("rust.hata.kaldiriciYoluGuvensiz"));
    }
    Ok(format!(
        "@echo off\r\n\
         ping -n 6 127.0.0.1 >nul\r\n\
         start \"\" \"{unins}\"\r\n\
         del \"%~f0\"\r\n",
        unins = uninstaller,
    ))
}

/// `-EncodedCommand` taşıması: UTF-16LE + base64 (ortak; kaçış katmanlarında bozulmaz).
#[cfg(windows)]
fn ps_b64(betik: &str) -> String {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let g: Vec<u8> = betik.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    let mut o = String::new();
    for c in g.chunks(3) {
        let b = [c[0], *c.get(1).unwrap_or(&0), *c.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        for i in 0..4 {
            if i <= c.len() {
                o.push(T[((n >> (18 - 6 * i)) & 63) as usize] as char);
            } else { o.push('='); }
        }
    }
    o
}

/// D5 J-3 tur 3 · ÜRÜN KARARI [ÖNERİLEN UYGULANDI]: yükseltilmiş sürecin nesnesi ya da çıkış kodu OKUNAMAZSA (`$p` /
/// `$p.ExitCode` boş) sarmalayıcı SIFIR DIŞI çıkar (fail-closed). Eskiden `exit $p.ExitCode` → `exit $null` = 0 → "İzin ver"
/// arayüzü "tamam" deyip uyarıyı kapatıyordu (paylaşım kurulumu da "kuruldu" sayıyordu). 1 = PowerShell'in yakalanmamış hata
/// koduyla AYNI genel hata: güvenlik duvarında MEVCUT "kural eklenemedi (kod 1)", paylaşımda MEVCUT `paylasimBasarisiz` iletisi
/// (özel kodlar 3 / 4 / 5 / 1223 ile ÇAKIŞMAZ; yeni kullanıcı metni YOK).
#[cfg_attr(not(windows), allow(dead_code))]
const KOD_YUKSELTILMIS_CIKIS_KODU_YOK: i32 = 1;

/// D5 J-3 (tur 2): "İzin ver" yükseltilmiş betiğinin SONUCU → arayüz yanıtı (SAF eşleme; davranışı app crate testinde ölçülür).
/// `Err` (PowerShell / yükseltme başlatılamadı) ve UAC reddi (1223) → MEVCUT ileti (`guvenlikDuvariIzinYok`); 0 → "tamam";
/// sıfır dışı başka her kod → kodu taşıyan hata (`firewall::ekleme_hata_anahtari`) — arayüz uyarıyı KAPATMAZ.
#[cfg_attr(not(windows), allow(dead_code))]
fn izin_ver_sonucu(kod: Result<i32, String>) -> Result<serde_json::Value, String> {
    let kod = kod.map_err(|_| pemf_launcher_core::lang::t("rust.hata.guvenlikDuvariIzinYok"))?;
    match pemf_launcher_core::firewall::ekleme_hata_anahtari(kod) {
        None => Ok(serde_json::json!({ "status": "ok" })),
        Some(anahtar) => Err(pemf_launcher_core::lang::t_ile(anahtar, &[("kod", &kod.to_string())])),
    }
}

/// KP-4 A2c (Y257 a): `kaldirma_veri_konumu_blocking`'in gövdesi — ev dizini ve ortam okuyucusu ENJEKTE (gerçek ortam okunmaz).
fn kaldirma_veri_konumu_ile(ev: &std::path::Path, getenv: impl Fn(&str) -> Option<String>) -> serde_json::Value {
    let kok = install::default_install_root(ev);
    let (konum, diger) = install::kaldirma_veri_konumu_with(&kok, &getenv, ev);
    // INC-C-35 (1)(b): veri kökü DIŞINDAKİ kayıtlar (seans CSV'leri · indirilen raporlar · seçili yedek hedefi) — yalnız varlık denetimi
    let dis = install::dis_kayit_yerleri_with(&kok, &getenv, ev);
    serde_json::json!({
        "konum": konum.to_string_lossy(),
        "diger": diger.iter().map(|d| d.to_string_lossy().into_owned()).collect::<Vec<_>>(),
        "dis": dis.iter().map(|(tur, d)| serde_json::json!({ "tur": tur, "yol": d.to_string_lossy() })).collect::<Vec<_>>(),
    })
}

/// KP-4 A2c (Y257 a): `yedek_hedefi_durumu_blocking`'in gövdesi — ev dizini ve ortam okuyucusu ENJEKTE (gerçek kurulum / ortam okunmaz).
/// 2.4.5 #52: `veri_var` = hasta dosyası bilinen veri konumlarından birinde duruyor mu (yalnız varlık; dosya açılmaz). Arayüz, korunacak
/// veri yokken «yedekler aynı diskte» demez.
fn yedek_hedefi_durumu_ile(ev: &std::path::Path, getenv: impl Fn(&str) -> Option<String>) -> serde_json::Value {
    let root = install::default_install_root(ev);
    let (konum, diger) = install::kaldirma_veri_konumu_with(&root, &getenv, ev);
    let veri_var = std::iter::once(&konum).chain(&diger).any(|d| d.join("patients.db").is_file());
    let secili = install::backup_dir_oku(&root);
    let erisilebilir = secili.as_deref().map(install::dizin_yazilabilir_mi).unwrap_or(false);
    serde_json::json!({
        "yol": secili.map(|p| p.to_string_lossy().into_owned()),
        "erisilebilir": erisilebilir,
        "veri_var": veri_var,
    })
}

/// DK (istem 61) madde 4: `depolama_ozeti_blocking`'in gövdesi — kök ENJEKTE. Bayt olarak (arayüz biçimler). İstem 110 R1: manifest
/// verilirse "Önbelleği temizle"nin silebileceği miktar da (`silinebilir`, kuru hesap).
fn depolama_ozeti_ile(root: &std::path::Path, manifest_raw: Option<&str>) -> serde_json::Value {
    serde_json::to_value(pemf_launcher_core::cache::depolama_ozeti(root, manifest_raw)).unwrap_or(serde_json::Value::Null)
}

/// DK madde 4: `onbellegi_temizle_blocking`'in gövdesi — kök ENJEKTE. Kilit / manifest hatası metin olarak döner (arayüz gösterir).
fn onbellegi_temizle_ile(root: &std::path::Path, manifest_raw: &str) -> Result<serde_json::Value, String> {
    let r = pemf_launcher_core::cache::onbellegi_temizle(manifest_raw, root)?;
    Ok(serde_json::json!({ "silinen": r.silinen_bayt, "ozet": depolama_ozeti_ile(root, Some(manifest_raw)) }))
}

/// Klasör seçicinin (PowerShell + WinForms) çıktısını yorumla — SAF, tablo-testli.
///
/// 🔴 DENETİM 2026-09-06 (bulgu #3): boş stdout KOŞULSUZ "iptal" sayılıyordu; `o.status` hiç
/// okunmuyor, `o.stderr` düşüyordu. Oysa PowerShell'in KENDİSİ düşmüş olabilir: CLM/WDAC altında
/// `Add-Type` yasak, WinForms yüklenemez, PS çöker → stdout boş, stderr dolu, çıkış ≠ 0. Bu,
/// operatörün "İptal"inden AYIRT EDİLEMEZDİ; UI yalnız düğmeyi geri açıyor, launcher'da günlük yok
/// (Tier-1 özellik sessiz ölüyor). Kardeş spawn'lar (`ps_yukselterek_kos_kodlu`, firewall) status'u okur;
/// bu bir boşluktu, konvansiyon değil. Kural: çıkış başarısız YA DA (stdout boş VE stderr dolu) →
/// hata; boş stdout + başarı → iptal; dolu stdout → yol.
#[cfg_attr(not(windows), allow(dead_code))]
fn klasor_secici_sonucu(basarili: bool, kod: Option<i32>, stdout: &[u8], stderr: &[u8]) -> Result<Option<String>, String> {
    let yol = String::from_utf8_lossy(stdout).trim().to_string();
    let hata = String::from_utf8_lossy(stderr).trim().to_string();
    if !basarili || (yol.is_empty() && !hata.is_empty()) {
        let kod = kod.map(|k| k.to_string()).unwrap_or_else(|| pemf_launcher_core::lang::t("rust.hata.yok"));
        let ayrinti = if hata.is_empty() { pemf_launcher_core::lang::t("rust.hata.ayrintiYok") } else { hata };
        return Err(pemf_launcher_core::lang::t_ile("rust.hata.klasorSecici", &[("kod", &kod), ("ayrinti", &ayrinti)]));
    }
    Ok(if yol.is_empty() { None } else { Some(yol) })
}

/// [L adım 3 / launcher-2] PENCERE BOYUTUNU MONİTÖR ÇALIŞMA ALANINA SIĞDIR.
///
/// ÖLÇÜLEN DURUM: `tauri.conf` sabit 880×600 pencere ve 700×540 asgari boyut veriyordu.
/// 1366×768 ekranda %150 DPI ile mantıksal çalışma alanı 911×480'e düşüyor: pencere ekrandan
/// TAŞIYOR, asgari yükseklik 540 > 480 olduğu için kullanıcı KÜÇÜLTEMİYOR da. Alt kısımdaki
/// "Kur ve Başlat" düğmesi ekran dışında kalıyordu.
///
/// Dönüş: ((pencere_w, pencere_h), (asgari_w, asgari_h)) — hepsi MANTIKSAL px.
/// Kural: çalışma alanından 40 px pay bırak, 880×600'ü aşma, 640×400'ün altına inme.
fn ana_pencere_boyutu(wa_w: f64, wa_h: f64) -> ((f64, f64), (f64, f64)) {
    const PAY: f64 = 40.0;
    const TAVAN_W: f64 = 880.0;
    const TAVAN_H: f64 = 600.0;
    const TABAN_W: f64 = 640.0;
    const TABAN_H: f64 = 400.0;
    const MIN_W: f64 = 700.0;
    const MIN_H: f64 = 460.0;
    let w = (wa_w - PAY).min(TAVAN_W).max(TABAN_W);
    let h = (wa_h - PAY).min(TAVAN_H).max(TABAN_H);
    // Asgari boyut pencereden BÜYÜK olamaz: aksi hâlde kullanıcı pencereyi küçültemez ve
    // içerik ekran dışında kalır (tam da denetimde ölçülen durum).
    let min_w = MIN_W.min(w);
    let min_h = MIN_H.min(h);
    ((w, h), (min_w, min_h))
}

/// Kurulu uygulama ("app") penceresi: masaüstü kırılma noktasını (≥900 px) koruyacak kadar geniş
/// olsun ama ekranı da aşmasın. `matris-9`: geri-yükle sonrası pencere 860 px'e düşünce kabuk
/// telefon düzenine geçiyordu.
fn uygulama_pencere_boyutu(wa_w: f64, wa_h: f64) -> ((f64, f64), (f64, f64)) {
    const PAY: f64 = 40.0;
    let w = (wa_w - PAY).min(1280.0).max(700.0);
    let h = (wa_h - PAY).min(860.0).max(460.0);
    // Kabuk 900 px'te sidebar'a geçer; asgari genişlik bunu HEDEFLER ama ekranı aşmaz.
    let min_w = 900.0_f64.min(w);
    let min_h = 520.0_f64.min(h);
    ((w, h), (min_w, min_h))
}

// KP-4 A1 (Y257 c): S sınıfı Tauri kabuğu (pencere / WebView / Tauri çalışma zamanı / gerçek platform) AYRI DOSYADA ama AYNI
// modülde — `include!` görünürlüğü / yolları / komut kaydını değiştirmez; kapsam ölçümü shell.rs'i dosya adıyla dışlar.
include!("shell.rs");

#[cfg(test)]
mod tests {
    use super::*;

    /// LN L12: açılış bildirimi (ve onun beslediği sessiz kurulum) launcher güncelleme kararını çekirdeğin TEK fonksiyonundan
    /// alır (`Manifest::launcher_guncellemesi` — adlı birim testi orada: yayında 1.9.51 iken 1.9.52 kendini GERİ indirmez).
    /// Satır içi bir sürüm kıyası geri gelirse (ters argüman sırası dahil) çekirdek testi onu görmez — bu kapı görür.
    #[test]
    fn KRITIK_L12_acilis_bildirimi_cekirdegin_TEK_kararini_kullanir() {
        // SON-A3.53 (22-SON): yorum SOYULUR — çağrı metni yalnız yorumda kalıp satır içi `!=` kıyası gelince kapı yeşil kalıyordu
        // (mutant ölçüldü: 1.9.52 yayındaki 1.9.51'i "yeni" sayar → kendini geri indirir). Dize içine taşınan çağrı metnine karşı
        // `manifest.launcher` ALANINA doğrudan erişim de yasak (yalnız `manifest.launcher_guncellemesi(` yöntemi serbest).
        let src = f5_yorumlari_soy(include_str!("main.rs"));
        // KP-4 A2c: kararın gövdesi `profilleri_getir`de (kök / çekici enjekte); kabuk `fetch_profiles_blocking` yalnız bağlar.
        let ks = kabuk_soy(); // KP-5 B2: ince kabuk shell.rs'te (S); karar main.rs `profilleri_getir`de
        let kabuk = &ks[ks.find(concat!("fn fetch_profiles_", "blocking(")).expect("fetch_profiles_blocking yok")..];
        let kabuk = &kabuk[..kabuk.find("\n\u{7d}").expect("kabuk sonu yok")];
        assert!(kabuk.contains("profilleri_getir(") && !kabuk.contains("launcher_guncellemesi"), "kabuk karar içeriyor / gövdeye bağlanmıyor");
        let g = &src[src.find(concat!("fn profilleri_", "getir(")).expect("profilleri_getir yok")..];
        let g = &g[..g.find("\n\u{7d}").expect("gövde sonu yok")];
        assert!(g.contains("manifest.launcher_guncellemesi(current_launcher)"), "açılış bildirimi çekirdeğin kararını kullanmıyor");
        assert!(!g.contains(concat!("is_", "newer(")), "açılış bildiriminde satır içi sürüm kıyası var");
        let alan = concat!("manifest.", "launcher");
        let dogrudan: Vec<usize> = g.match_indices(alan).map(|(i, _)| i).filter(|&i| !g[i + alan.len()..].starts_with('_')).collect();
        assert!(dogrudan.is_empty(), "açılış bildirimi `manifest.launcher` alanını doğrudan okuyor (çekirdek kararını atlayan satır içi kıyas yolu)");
    }

    /// SAHİP BİLDİRİMİ 2026-10-18: "güncelleme kontrol ediliyor yazarken pencere bloklanıyor hareket ettiremiyorum".
    /// Tauri SENKRON komutları pencere (olay döngüsü) iş parçacığında koşar; PowerShell / ağ / yavaş disk bekleyen bir senkron
    /// komut pencereyi dondurur (ölçüldü: `firewall_durumu`'nun PowerShell sorgusu 2,2–2,4 sn, açılışta ve backend başlayınca).
    /// Kural: bu tür bekleyen bir çağrı taşıyan HİÇBİR `#[tauri::command]` senkron olamaz; adı bilinen komutlar `async` +
    /// `spawn_blocking` olmalı (gövdeleri `*_blocking`).
    #[test]
    fn KRITIK_bekleyen_is_yapan_komut_PENCERE_is_parcaciginda_kosmaz() {
        let soy_main = f5_yorumlari_soy(include_str!("main.rs")).replace("\r\n", "\n"); // çalışma kopyası CRLF olabilir
        let soy = kabuk_soy(); // KP-4 A1: komut kabukları shell.rs'te; main.rs'teki komutlar da AYRICA taranır
        // 2026-10-18 genişletme (sahip: "aynı sorunlu başka işlem de olabilir detaylı incele"): disk işleri de (ağaç silme / takas
        // kurtarma / kayıt yazma / yarım indirme silme) — `detect_environment`, `check_runtime_update`, `discard_pending` senkrondu.
        // YLI-A3.6: backend'e HTTP isteği atan / bekleyen yardımcılar ve uyku da (LN L3 / L6 / L2 yeni bekleyen çağrıları) — ANLIK
        // listedeki bir komuta eklenirlerse de pencere donar. `open_browser` (beklemeden süreç başlatır) bilinçli olarak YOK.
        const BEKLEYEN: [&str; 30] = [
            "gizli_komut(", "durum_icin(", "ps_yukselterek_kos(", "dizin_yazilabilir_mi", "ureq::", "fetch_string",
            "yarim_takasi_kurtar(", "adopt_unknown_models(", "pending_updates(", "clear_partials(", "clear_pending(",
            "remove_dir_all", "fs::remove_file", "fs::rename", "fs::write",
            "safe_stop_coils(", "yakma_suruyor_mu(", "yakmanin_bitmesini_bekle(", "yakmanin_bitmesini_bekle_sinirla(", // KI G1
            "yakma_bitene_kadar_bekle(", "firmware_kararini_bekle(",
            "session_active(", "probe_pemf_backend(", "detect_running_backend(", "guncelleme_kapisi_backendi(", "db_hazir_mi(",
            "stop_tracked_backend(", "stop_backend_for_teardown(", "thread::sleep", "fs::read",
        ];
        // Senkron kalmasına İZİN verilen komutlar: yalnız ANLIK iş (atomik bayrak, kısa kilitli kopya, pencere yoklaması,
        // beklemeden süreç başlatma). Listede olmayan YENİ senkron komut → kırmızı: pencere iş parçacığında koşar, gözden geçir.
        const ANLIK: [&str; 11] = [
            "app_window_open", "get_progress", "get_prefetch_progress", "pause_install", "cancel_install", "resume_install",
            "guncelleme_modu", "open_url", "dil_bilgisi", "dil_ayarla", "arka_uc_durumu",
        ];
        let mut ihlal = Vec::new();
        for parca in soy.split("#[tauri::command]").skip(1).chain(soy_main.split("#[tauri::command]").skip(1)) {
            let govde = &parca[..parca.find("\n}\n").unwrap_or(parca.len())];
            let bas = govde.trim_start();
            if bas.starts_with("fn ") {
                let ad = bas[3..].split('(').next().unwrap_or("?").to_string();
                if let Some(m) = BEKLEYEN.iter().find(|m| govde.contains(**m)) {
                    ihlal.push(format!("{ad} ({m})"));
                } else if !ANLIK.contains(&ad.as_str()) {
                    ihlal.push(format!("{ad} (anlık iş listesinde değil)"));
                }
            }
        }
        assert!(ihlal.is_empty(), "pencere iş parçacığında bekleyen senkron komut(lar): {ihlal:?}");
        for ad in [
            "fetch_profiles", "firewall_durumu", "firewall_kurali_ekle", "yedek_hedefi_durumu", "yedek_hedefi_sec",
            "detect_environment", "check_runtime_update", "discard_pending", "kaldirma_veri_konumu",
            "paylasim_durumu", "paylasim_kur",
            "depolama_ozeti", "onbellegi_temizle", // DK (istem 61): GB'lık ağaç dolaşır / zip siler
        ] {
            let bas = soy.find(&format!("async fn {ad}(")).unwrap_or_else(|| panic!("{ad} async DEĞİL"));
            let govde = &soy[bas..bas + soy[bas..].find("\n}\n").expect("gövde sonu")];
            assert!(govde.contains("spawn_blocking"), "{ad}: bekleyen gövde ayrı iş parçacığına alınmıyor");
        }
    }

    /// D3 T-g · Y182 ÖNCE-KIRMIZI: ikinci Windows hesabı için paylaşım komutları KAYITLI; kurma adımı yükseltilmiş betiğin ÇIKIŞ
    /// KODUNU okur (yutulan hata "kuruldu" sayılmaz), hesap kimliğini YÜKSELTİLMEMİŞ süreçten alır ve betiği çekirdekten üretir
    /// (yol / kaçış kararı tek yerde). Arayüz paylaşım kartını güvenlik duvarı uyarısından ÖNCE gösterir ve onu ezdirmez.
    #[test]
    fn KRITIK_T_g_ikinci_hesap_PAYLASIM_komutlari_ve_arayuz_karti() {
        let soy = kabuk_soy(); // KP-4 A1: çapa S kabuğunda (shell.rs)
        // Aranan iki dize BÖLÜNÜR: düz yazılsalar ayna kapısı (`generate_handler` bloğu) ve K-2'nin test bölgesi ayraç sayacı yanılır.
        const SON: &str = "\n\u{7d}\n"; // satır başında kapanan gövde
        let el = &soy[soy.find(concat!("tauri::generate_handler", "![")).expect("generate_handler yok")..];
        let el = &el[..el.find("])").expect("liste sonu")];
        assert!(el.contains("paylasim_durumu,") && el.contains("paylasim_kur,"), "paylaşım komutları kayıtlı değil");
        let kur = &soy[soy.find("fn paylasim_kur_blocking(").expect("kurma gövdesi yok")..];
        let kur = &kur[..kur.find(SON).expect("gövde sonu")];
        for parca in ["surec_hesabi_sid()", "kurma_betigi(&sid,", "ps_yukselterek_kos_kodlu(&betik)", "KOD_TAMAM =>", "hata_anahtari(kod)"] {
            assert!(kur.contains(parca), "kurma adımında {parca} yok");
        }
        let kodlu = &soy[soy.find("fn ps_yukselterek_kos_kodlu(").expect("kodlu yükseltme yok")..];
        let kodlu = &kodlu[..kodlu.find(SON).expect("gövde sonu")];
        assert!(kodlu.contains("-PassThru") && kodlu.contains("exit $p.ExitCode") && kodlu.contains("KOD_UAC_REDDEDILDI"), "{kodlu}");
        let html = include_str!("../ui/index.html").replace("\r\n", "\n");
        assert!(html.contains("invoke(\"paylasim_durumu\")") && html.contains("invoke(\"paylasim_kur\")"));
        for k in ["paylasimGerekli", "paylasimKvkk", "paylasimOturumYenile", "paylasimKur", "paylasimKuruldu"] {
            assert!(html.contains(&format!("t().{k}")), "arayüz {k} metnini göstermiyor");
        }
        let env = &html[html.find("async function refreshEnv()").expect("refreshEnv yok")..];
        let env = &env[..env.find("return env;").expect("refreshEnv sonu")];
        let p = env.find("paylasimKontrol()").expect("açılışta paylaşım denetlenmiyor");
        assert!(p < env.find("firewallKontrol(false)").expect("güvenlik duvarı denetimi yok"), "paylaşım kartı güvenlik duvarından SONRA");
        let fw = &html[html.find("async function firewallKontrol(").expect("firewallKontrol yok")..];
        assert!(fw[..fw.find("invoke(\"firewall_durumu\")").unwrap()].contains("paylasimNotu"), "güvenlik duvarı paylaşım kartını ezer");
    }

    /// D5 J-3 (tur 2 · çürütücü n10 / n2): "İzin ver" sonucunun DAVRANIŞI — saf `izin_ver_sonucu` (`firewall_kurali_ekle_blocking`
    /// yalnız onu çağırır; çekirdeğin `KRITIK_J3_main_rs_…` kapısı yorumlar soyulmuş gövdede bunu doğrular). Kodlar burada SABİT;
    /// beklenen ileti TR ya da EN katalog metni (etkin dil başka testte değişebilir), kod iletide.
    #[test]
    fn KRITIK_J3_izin_ver_sonucu_KOD_davranisi_UAC_reddi_mevcut_metin() {
        use pemf_launcher_core::lang::{katalog, Dil};
        let metinler = |anahtar: &str, kod: Option<i32>| -> Vec<String> {
            [Dil::Tr, Dil::En]
                .into_iter()
                .map(|d| {
                    let m = katalog(d).get(anahtar).unwrap_or_else(|| panic!("{anahtar} katalogda yok")).clone();
                    match kod {
                        Some(k) => m.replace("\u{7b}\u{7b}kod\u{7d}\u{7d}", &k.to_string()),
                        None => m,
                    }
                })
                .collect()
        };
        assert_eq!(izin_ver_sonucu(Ok(0)), Ok(serde_json::json!({ "status": "ok" })), "başarı (0) 'tamam' dönmüyor");
        for (kod, anahtar) in [
            (2, "rust.hata.guvenlikDuvariKuralEklenemedi"),
            (4242, "rust.hata.guvenlikDuvariKuralEklenemedi"),
            (1, "rust.hata.guvenlikDuvariKuralEklenemedi"),
            (-1, "rust.hata.guvenlikDuvariKuralEklenemedi"),
            (3, "rust.hata.guvenlikDuvariBozukKuralSilinemedi"),
        ] {
            let e = izin_ver_sonucu(Ok(kod))
                .expect_err(&format!("sıfır dışı çıkış {kod} 'tamam' sayıldı → arayüz uyarıyı kapatır, LAN erişimi YOK"));
            assert!(metinler(anahtar, Some(kod)).contains(&e), "kod {kod}: ileti {anahtar} değil ya da kodu taşımıyor: {e}");
        }
        let uac = metinler("rust.hata.guvenlikDuvariIzinYok", None);
        let e = izin_ver_sonucu(Ok(1223)).expect_err("UAC reddi (1223) 'tamam' sayıldı");
        assert!(uac.contains(&e), "UAC reddinin MEVCUT iletisi değişti: {e}");
        let e = izin_ver_sonucu(Err("powershell başlatılamadı".to_string())).expect_err("yükseltme başlatılamadı ama 'tamam'");
        assert!(uac.contains(&e), "yükseltme başlatılamayınca MEVCUT ileti dönmüyor: {e}");
    }

    /// `ac` konumundaki açılış ayracının kapanışından SONRAKİ konum (tırnak içindeki ayraçlar sayılmaz).
    fn j3_blok_sonu(s: &str, ac: usize) -> usize {
        let mut derinlik = 0i32;
        let mut tirnak: Option<char> = None;
        let mut onceki = ' ';
        for (i, c) in s[ac..].char_indices() {
            match tirnak {
                Some(q) => {
                    if c == q && onceki != '\\' {
                        tirnak = None;
                    }
                }
                None => match c {
                    '"' | '\'' | '`' => tirnak = Some(c),
                    '\u{7b}' => derinlik += 1,
                    '\u{7d}' => {
                        derinlik -= 1;
                        if derinlik == 0 {
                            return ac + i + c.len_utf8();
                        }
                    }
                    _ => {}
                },
            }
            onceki = if onceki == '\\' { ' ' } else { c };
        }
        panic!("ayraç kapanmıyor");
    }

    /// JS parçasından `//` ve `/* … */` yorumlarını atar (dizge içi korunur).
    fn j3_js_yorumsuz(s: &str) -> String {
        let k: Vec<char> = s.chars().collect();
        let mut o = String::new();
        let mut i = 0;
        let mut tirnak: Option<char> = None;
        while i < k.len() {
            let c = k[i];
            if let Some(q) = tirnak {
                o.push(c);
                if c == '\\' && i + 1 < k.len() {
                    o.push(k[i + 1]);
                    i += 1;
                } else if c == q {
                    tirnak = None;
                }
                i += 1;
            } else if c == '/' && k.get(i + 1) == Some(&'/') {
                while i < k.len() && k[i] != '\n' {
                    i += 1;
                }
            } else if c == '/' && k.get(i + 1) == Some(&'*') {
                i += 2;
                while i < k.len() && !(k[i] == '*' && k.get(i + 1) == Some(&'/')) {
                    i += 1;
                }
                i += 2;
            } else {
                if c == '"' || c == '\'' || c == '`' {
                    tirnak = Some(c);
                }
                o.push(c);
                i += 1;
            }
        }
        o
    }

    /// D5 J-3 (tur 2 · çürütücü n3): Rust `Err`ini kullanıcıya gösteren SON halka — "İzin ver" `onclick` işleyicisinde `catch` hatayı
    /// (`String(e)`) yazar, düğmeyi yeniden açar ve uyarıyı KAPATMAZ; `clearNotice()` YALNIZ başarıda (`invoke`dan SONRA) ve işleyicide
    /// TEK. JS yorumları soyulur (yorumda kalan satır sayılmaz). D3 T-g'nin `include_str!("../ui/index.html")` deseni.
    #[test]
    fn KRITIK_J3_arayuz_izin_ver_HATAYI_gosterir_uyariyi_KAPATMAZ() {
        let html = include_str!("../ui/index.html").replace("\r\n", "\n");
        let cagri = html.find("invoke(\"firewall_kurali_ekle\")").expect("arayüz 'İzin ver' komutunu hiç çağırmıyor");
        let bas = html[..cagri].rfind(".onclick").expect("'İzin ver' düğmesinin onclick işleyicisi yok");
        let ac = bas + html[bas..].find('\u{7b}').expect("işleyici gövdesi yok");
        let isleyici = j3_js_yorumsuz(&html[ac..j3_blok_sonu(&html, ac)]);
        let ct = isleyici.find("catch").expect("'İzin ver' işleyicisinde catch YOK — komut hatası kullanıcıya gösterilmez");
        let tr = isleyici[..ct].find("try").expect("'İzin ver' işleyicisinde try yok");
        let dene = &isleyici[tr..ct];
        // SON-A1.52 (22 · A1b, yaşayan j3_m3b): `await invoke("firewall_kurali_ekle").then(null, () => null); clearNotice();` (Rust Err'i
        // YUTAR, uyarı kapanır — engel sürerken kullanıcı "tamam" sanır) metin aramasından GEÇİYORDU. try gövdesi İZİN LİSTESİYLE.
        let dene_yalin: String = dene.split_whitespace().collect();
        // INC-C-23 / INC-C-29 (R243 G5b-6): başarıda yalnız UYARI kalkar (`fwUyariKaldir`, sınıf işaretiyle — UAC sürerken yeniden çizilmişse o da);
        // UAC sürerken kutuyu devralan güncelleme sorusu / not silinmez. İzin listesi bu biçimi TAM metinle kilitler.
        assert_eq!(
            dene_yalin, "try{awaitinvoke(\"firewall_kurali_ekle\");fwUyariKaldir();}",
            "'İzin ver' try gövdesi komutun hatasını yutabilecek biçimde değişti (.then / .catch / ek deyim / sıra): {dene}"
        );
        let i_inv = dene.find("await invoke(\"firewall_kurali_ekle\")").expect("komut try içinde beklenmiyor (yalnız yorumda?)");
        let i_kapa = dene.find("fwUyariKaldir()").expect("başarıda uyarı kapanmıyor");
        // Uyarıyı kaldıran yardımcının TEK çağıranı bu başarı kolu (tanım + çağrı) — hata / zamanlayıcı onu çağıramaz.
        assert_eq!(html.matches("fwUyariKaldir()").count(), 2, "uyarı 'İzin ver' başarısı dışında da kaldırılıyor");
        assert!(i_inv < i_kapa, "uyarı komutun SONUCUNDAN önce kapanıyor (hata da 'tamam' görünür)");
        let cac = ct + isleyici[ct..].find('\u{7b}').expect("catch gövdesi yok");
        let yakala = &isleyici[cac..j3_blok_sonu(&isleyici, cac)];
        assert!(
            yakala.contains(".textContent = String(e)"),
            "'İzin ver' hatası (Rust Err: kural kurulamadı / UAC reddi) kullanıcıya GÖSTERİLMİYOR: {yakala}"
        );
        assert!(yakala.contains("disabled = false"), "hata sonrası 'İzin ver' düğmesi yeniden açılmıyor: {yakala}");
        assert!(!yakala.contains("clearNotice("), "hata dalında uyarı KAPATILIYOR — engel sürerken kullanıcı 'tamam' sanır: {yakala}");
        assert!(!isleyici.contains("clearNotice("), "uyarıyı kapatan ikinci bir yol (finally / catch) var: {isleyici}");
        // TUR 3 (çürütücü 2 j2): `clearNotice(` ADI aranıyordu — `box.hidden = true` (aynı görünür etki) YEŞİLDİ. Artık catch gövdesi
        // İZİN LİSTESİYLE: yalnız `<öğe>.textContent = String(e)` (öğe = bu işlevde `document.createElement` ile kurulan metin öğesi,
        // uyarı kutusunun kendisi DEĞİL) ve `<düğme>.disabled = false` (düğme = bu onclick'in sahibi); başka HİÇBİR deyim yok.
        let catch_bas = &isleyici[ct..cac];
        assert!(catch_bas.contains("(e)"), "catch hatayı `e` adıyla bağlamıyor (String(e) başka şeyi gösterir): {catch_bas}");
        for yasak in ["hidden", "box.", "$(\"notice\")", "textContent = \"\"", "clearNotice", "fwUyariKaldir", "innerHTML", "remove("] {
            assert!(!yakala.contains(yasak), "'İzin ver' hata dalı uyarıyı gizliyor / boşaltıyor (`{yasak}`): {yakala}");
        }
        let dugme: String = html[..bas]
            .chars()
            .rev()
            .take_while(|c| c.is_alphanumeric() || *c == '_' || *c == '$')
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        assert!(!dugme.is_empty(), "onclick'in sahibi düğme adı okunamadı");
        let govde = yakala.trim().trim_start_matches('\u{7b}').trim_end_matches('\u{7d}');
        let (mut metin_ogesi, mut acildi) = (None::<String>, false);
        for d in govde.split(';').map(|s| s.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|s| !s.is_empty()) {
            if let Some(h) = d.strip_suffix(".textContent = String(e)") {
                if metin_ogesi.is_none() && !h.is_empty() && h.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '$') {
                    metin_ogesi = Some(h.to_string());
                    continue;
                }
            }
            if d == format!("{dugme}.disabled = false") && !acildi {
                acildi = true;
                continue;
            }
            panic!("'İzin ver' catch gövdesinde İZİN LİSTESİ DIŞI deyim: `{d}` (yalnız hata metni + düğmeyi açma) — {yakala}");
        }
        assert!(acildi, "hata sonrası onclick'in sahibi `{dugme}` yeniden açılmıyor: {yakala}");
        let h = metin_ogesi.expect("hata metni yazılmıyor");
        assert_ne!(h, dugme, "hata metni düğmenin ÜSTÜNE yazılıyor (uyarı metni kaybolur): {yakala}");
        let kutu = html[..bas].rfind("$(\"notice\")").expect("uyarı kutusu bu işlevde kurulmuyor");
        let tanim = html[..bas].rfind(&format!("const {h} = document.createElement(")).unwrap_or(0);
        assert!(
            tanim > kutu,
            "hata metni uyarı kutusunun İÇİNE kurulan metin öğesine yazılmıyor (`{h}` bu uyarıda createElement ile kurulmadı): {yakala}"
        );
    }

    /// Rust dizge sabitinin İÇERİĞİ → değer: `\`+satır sonu+girinti birleşir, `{{` / `}}` (format!) tek ayraca iner.
    fn j3_rust_dizge_coz(s: &str) -> String {
        let mut o = String::new();
        let mut it = s.chars().peekable();
        while let Some(c) = it.next() {
            if c == '\\' && it.peek() == Some(&'\n') {
                while matches!(it.peek(), Some(n) if n.is_whitespace()) {
                    it.next();
                }
            } else {
                o.push(c);
            }
        }
        o.replace("\u{7b}\u{7b}", "\u{7b}").replace("\u{7d}\u{7d}", "\u{7d}")
    }

    /// PowerShell komutundan `<# … #>` ve `# …` yorumlarını atar (bu komutta dizge içinde `#` yok).
    fn j3_ps_yorumsuz(s: &str) -> String {
        let mut o = s.to_string();
        while let Some(a) = o.find("<#") {
            let b = o[a..].find("#>").map(|b| a + b + 2).unwrap_or(o.len());
            o.replace_range(a..b, " ");
        }
        o.lines().map(|l| l.split('#').next().unwrap_or("")).collect::<Vec<_>>().join("\n")
    }

    /// D5 J-3 (tur 2 · çürütücü n1): kodlu yükseltme sarmalayıcısı iç sürecin ÇIKIŞ KODUNU aktarır — PowerShell yorumları soyulmuş
    /// komutta `-PassThru`, SON deyim `exit $p.ExitCode` ve başka `exit` yalnız UAC-reddi `catch`ında; Rust tarafı sürecin kodunu okur.
    /// (D3 T-g kapısı `exit $p.ExitCode`i HAM metinde arıyordu: `exit 0 <# exit $p.ExitCode #>` YEŞİLDİ — kod hiç aktarılmaz, arayüz
    /// her durumda "tamam".) Komut KOŞULMAZ — gerçek UAC / `Start-Process -Verb RunAs` YOK.
    #[test]
    fn KRITIK_J3_kodlu_sarmalayici_CIKIS_KODUNU_aktarir_PS_yorumsuz() {
        let soy = kabuk_soy(); // KP-4 A1: çapa S kabuğunda (shell.rs)
        let kodlu = &soy[soy.find("fn ps_yukselterek_kos_kodlu(").expect("kodlu yükseltme yok")..];
        let kodlu = &kodlu[..kodlu.find("\n\u{7d}\n").expect("gövde sonu")];
        let f = kodlu.find("format!(").expect("sarmalayıcı komutu format! ile kurulmuyor");
        let a = f + kodlu[f..].find('"').expect("komut dizgesi yok") + 1;
        let b = a + kodlu[a..].find('"').expect("komut dizgesi sonu yok");
        let ps = j3_ps_yorumsuz(&j3_rust_dizge_coz(&kodlu[a..b]));
        let ps = ps.split_whitespace().collect::<Vec<_>>().join(" ");
        assert!(ps.contains("-Verb RunAs -Wait -PassThru"), "yükseltilmiş süreç beklenmiyor / nesnesi alınmıyor: {ps}");
        assert!(
            ps.trim_end().trim_end_matches(';').trim_end().ends_with("exit $p.ExitCode"),
            "sarmalayıcının SON deyimi iç sürecin çıkış kodu değil (yorum soyulmuş): {ps}"
        );
        // TUR 3 (çürütücü 2 j3): `-ErrorAction Stop` `try` içindeki `Start-Process` çağrısında — UAC iptali SONLANDIRMAYAN hata
        // olursa `catch`e düşmez, `$p` boş kalır (gölge ölçümü: `-ErrorAction Stop` yokken çıkış 0 = "tamam").
        let dene = &ps[ps.find("try {").expect("sarmalayıcıda try yok")..ps.find("} catch {").expect("sarmalayıcıda catch yok")];
        assert!(
            dene.contains("Start-Process") && dene.contains("-ErrorAction Stop"),
            "UAC iptali (sonlandırmayan hata) catch'e DÜŞMEZ — `Start-Process … -ErrorAction Stop` try içinde değil: {dene}"
        );
        // TUR 3 ÜRÜN KARARI: çıkış kodu BOŞSA sıfır dışı (fail-closed) — koruma SON deyimden önce, değeri genel hata.
        let koruma = "if ($null -eq $p -or $null -eq $p.ExitCode) \u{7b} exit \u{7b}bos\u{7d} \u{7d}";
        let k = ps.find(koruma).unwrap_or_else(|| {
            panic!("çıkış kodu BOŞSA (`$p` / `$p.ExitCode` $null) sarmalayıcı sıfır dışı çıkmıyor — `exit $null` = 0 → 'tamam': {ps}")
        });
        assert!(k < ps.rfind("exit $p.ExitCode").expect("son exit yok"), "boş-kod koruması SON deyimden sonra (ulaşılmaz): {ps}");
        assert!(kodlu.contains("bos = KOD_YUKSELTILMIS_CIKIS_KODU_YOK"), "boş-kod koruması sabit dışı bir değerle çıkıyor");
        assert!(
            ![0, 3, 4, 5, pemf_launcher_core::share::KOD_UAC_REDDEDILDI].contains(&KOD_YUKSELTILMIS_CIKIS_KODU_YOK),
            "boş-kod değeri {KOD_YUKSELTILMIS_CIKIS_KODU_YOK} başarı ya da ÖZEL bir sonuçla (UAC reddi / bozuk kural / paylaşım) karışıyor"
        );
        assert_eq!(
            ps.matches("exit ").count(),
            3,
            "UAC-reddi catch'i ve boş-kod koruması dışında ikinci bir sabit `exit` var (kod aktarılmaz): {ps}"
        );
        assert!(kodlu.contains("status.code()"), "Rust tarafı yükseltme sarmalayıcısının çıkış kodunu okumuyor");
    }

    /// 2026-10-18: ana pencere kapanınca bobin durdurma BİLEREK beklenir (süreç çıkıyor) — ama açık uygulama penceresi o 2–4 sn
    /// DONUK görünmesin: gizleme, bekleyen işten (`job()`) ÖNCE gelmeli; durdurma yine BEKLENİR (arka plana atılmaz).
    #[test]
    fn KRITIK_ana_pencere_kapanisinda_uygulama_penceresi_bekleyen_durdurmadan_ONCE_gizlenir() {
        let soy = kabuk_soy(); // KP-4 A1: çapa S kabuğunda (shell.rs)
        let bas = soy.find(".on_window_event(").expect("pencere olay işleyicisi yok");
        let blok = &soy[bas..bas + soy[bas..].find(".run(ctx)").expect("olay işleyicisi sonu")];
        let gizle = blok.find("appwin.hide()").expect("ana pencere kapanışında uygulama penceresi GİZLENMİYOR");
        let bekle = blok.find("job();").expect("ana pencere kapanışında bobin durdurma artık BEKLENMİYOR");
        assert!(gizle < bekle, "uygulama penceresi bobin durdurma bekleyişinden SONRA gizleniyor (o sürede donuk görünür)");
    }

    /// C2 (denetim 2026-08-24): `check_runtime_update`'in UI'ya döndürdüğü JSON, flow'un
    /// hesapladığı `otomatik_durduruldu` bayrağını TAŞIMALI. Bayrak `flow.rs`'te hesaplanıyor
    /// (`test_KRITIK_3`) ve UI okuyor (`test_KRITIK_4`) ama ARADAKİ komut köprüsü onu hiç
    /// serileştirmiyordu → döngü kırıcı üretimde ölüydü (bozuk yayın her açılışta yeniden kurulur).
    /// Bu test o köprüyü DAVRANIŞSAL olarak kilitler (isim değil, üretilen değer ölçülür).
    #[test]
    fn plan_to_json_otomatik_durduruldu_tasir() {
        let durduruldu = flow::UpdatePlan { otomatik_durduruldu: true, ..Default::default() };
        let j = plan_to_json(&durduruldu);
        assert_eq!(
            j.get("otomatik_durduruldu").and_then(|v| v.as_bool()),
            Some(true),
            "komut çıktısı otomatik_durduruldu=true'yu UI'ya taşımıyor — C2 döngü kırıcı ölü"
        );
        // KARŞIT-KANIT: false plan da açıkça false taşımalı (alanın sabit true'ya çakılmaması).
        let devam = flow::UpdatePlan { otomatik_durduruldu: false, ..Default::default() };
        assert_eq!(
            plan_to_json(&devam).get("otomatik_durduruldu").and_then(|v| v.as_bool()),
            Some(false),
            "otomatik_durduruldu koşulsuz true — normal güncelleme de bloklanır"
        );
        // DC-08: durduran neden de taşınır (arayüz "kuruldu ama başlayamadı" ile "kurulamadı"yı ayırır)
        for kurulamadi in [true, false] {
            assert_eq!(plan_to_json(&flow::UpdatePlan { kurulamadi, ..Default::default() })["kurulamadi"], kurulamadi);
        }
    }

    /// F4 (denetim 2026-08-24): rotasyon döngüsü "meşgul (canlı, timeout)" ile "kesin ölü (TCP
    /// reddedildi)"yi ayırmalı. Meşgul → sayaç SIFIRLANIR, thread ASLA çıkmaz (sonraki rotasyonu
    /// yakalar); kesin-ölü → sayaç artar, eşikte çıkar. Meşgul-yoklamayı "ölü" saymak thread'i
    /// öldürür ve o oturumun rotasyonlarını kaçırırdı ("Beni hatırla" aralıklı geri gelir).
    #[test]
    fn rotasyon_ardisik_mesgulu_oldurmez() {
        // MEŞGUL/canlı-boş (kesin_olu=false): sayaç SIFIRLANIR, ASLA çıkmaz.
        assert_eq!(rotasyon_ardisik(false, 4, 5), (0, false));
        assert_eq!(rotasyon_ardisik(false, 0, 5), (0, false));
        // KESİN-ÖLÜ: 0'dan 5 kez → tam 5.'de çık, 4.'de değil.
        let mut a = 0u32;
        for i in 1..=5 {
            let (yeni, cik) = rotasyon_ardisik(true, a, 5);
            a = yeni;
            assert_eq!(cik, i == 5, "kesin-ölü {i}. yoklamada çık={cik}");
        }
        // Araya giren CANLI yoklama sayacı sıfırlar → çık gecikir (meşgul-boot arasında ölmez).
        let (a1, _) = rotasyon_ardisik(true, 0, 5); // 1
        let (a2, _) = rotasyon_ardisik(true, a1, 5); // 2
        let (a3, c3) = rotasyon_ardisik(false, a2, 5); // canlı → 0
        assert_eq!((a3, c3), (0, false));
        let (_, c4) = rotasyon_ardisik(true, a3, 5); // 1
        assert!(!c4, "sıfırlama sonrası tek kesin-ölü çıkmamalı");
    }

    /// YAYIN 2026-11-03 ÖNCE-KIRMIZI (`buildId` bulgusu): güncelleme SAĞLIK KAPISINDA başlatılan backend onaydan sonra da
    /// çalışmaya devam eder → paket kimliğini eski kayıttan değil, onaylanacak paketten (`geri.paket_kimligi()`) almalı;
    /// yoksa güncellemeden sonraki ilk oturum `/api/health`te eski `buildId`i raporlar (bu makinede 03.11'de ölçüldü).
    #[test]
    fn KRITIK_saglik_kapisi_backendi_ONAYLANACAK_paket_kimligiyle_baslar() {
        let soy = f5_yorumlari_soy(include_str!("main.rs")).replace("\r\n", "\n");
        // KP-6 D6: güncelleme / kimlikli başlatma `KomutOrtami` bağında; concat!: aranan metin bu testin KENDİ dizgesinde geçmesin (kör çapa
        // — D6'da yakalandı: eski arama yalnız testin dizgesini buluyordu). Davranış: KRITIK_KP6_D6_guncelleme_BASARI_* (kimlik = app sha).
        let kapi = &soy[soy.find(concat!("ortam2.guncelle(&manifest_raw, ", "&root2")).expect("güncelleme yolu yok")..];
        let kapi = &kapi[..kapi.find(concat!("flow::guncellemeyi_", "onayla(&root2, &geri)")).expect("onay yok")];
        assert!(
            kapi.contains(concat!("ortam2.backend_baslat_", "kimlikli(&root2, &mut on, geri.paket_kimligi())")),
            "sağlık kapısı backend'i onaylanacak kimlik olmadan başlatıyor"
        );
        assert!(!kapi.contains(concat!("backend_", "baslat(&root2")), "sağlık kapısında kimliksiz start_backend kaldı");
        let kab = kabuk_soy();
        let b = kab.find("fn backend_baslat_kimlikli(").expect("kimlikli başlatma bağı yok");
        assert!(kab[b..b + 400].contains("flow::start_backend_kimlikli(root, on, paket_kimligi)"), "üretim bağı paket kimliğini aktarmıyor");
    }

    /// Sahip 2026-11-04 ÖNCE-KIRMIZI: PEMF kapatılınca PEMF-Gateway hotspot'u da kapanır. Kapatma YALNIZ bu başlatıcının
    /// durdurduğu backend'in kapanış işinde (benimsenen backend'e dokunulmaz) ve bobin STOP'u + kill + port temizliğinden SONRA
    /// (Ö.4-Y8 sırası bozulmaz); üretim kodunda başka yerde çağrılmaz.
    #[test]
    fn KRITIK_kapanis_isi_backendden_SONRA_hotspotu_kapatir() {
        let soy = kabuk_soy(); // KP-4 A1: çapa S kabuğunda (shell.rs)
        let main_soy = f5_yorumlari_soy(include_str!("main.rs")).replace("\r\n", "\n");
        let main_uretim = &main_soy[..main_soy.find("#[cfg(test)]").expect("test modülü yok")];
        let uretim = &soy[..];
        let cagri = "flow::hotspot_kapat(&root);";
        // KP-5 B1: kapanış işinin gövdesi main.rs `pencere_kapanis_isi`te (kabuk yalnız çağırır).
        assert_eq!(main_uretim.matches(cagri).count(), 1, "hotspot kapatma üretimde tam bir kez olmalı");
        assert_eq!(uretim.matches(cagri).count(), 0, "hotspot kapatma kabukta da var (iki kez)");
        let is = &main_uretim[main_uretim.find("fn pencere_kapanis_isi(").expect("kapanış işi yok")..];
        let is = &is[..is.find("\n}").expect("kapanış işi sonu yok")];
        let sira: Vec<usize> = ["backend::safe_stop_coils(port);", "let _ = child.kill();", "clear_port_if_stopped(&root, Some(port));", cagri]
            .iter()
            .map(|p| is.find(p).unwrap_or_else(|| panic!("kapanış işinde {p} yok")))
            .collect();
        assert!(sira.windows(2).all(|w| w[0] < w[1]), "sıra bozuk (STOP → kill → port → hotspot olmalı): {sira:?}");
    }

    /// KP-4 A1 (Y257 c): S sınıfı Tauri kabuğu `shell.rs`'te (main.rs onu `include!` ile AYNI modüle katar). Taşınan işlevlere
    /// çapalı kaynak kapıları bu metni okur — main.rs'te ARAMAZLAR (S'nin yeri sayan kapıyla da kilitli).
    fn kabuk_soy() -> String {
        f5_yorumlari_soy(include_str!("shell.rs")).replace("\r\n", "\n")
    }

    /// Rust yorum-soyucu (satır + blok + string-bilinçli) — yapısal kapılar doc-comment'lerdeki
    /// token'lardan (safe_stop_coils / son_oturumu_yakala / kill) etkilenmesin.
    fn f5_yorumlari_soy(src: &str) -> String {
        let mut out = String::with_capacity(src.len());
        let mut ch = src.chars().peekable();
        #[derive(PartialEq)]
        enum S {
            Kod,
            Satir,
            Blok,
            Str,
        }
        let mut s = S::Kod;
        while let Some(c) = ch.next() {
            match s {
                S::Satir => {
                    if c == '\n' {
                        s = S::Kod;
                        out.push('\n');
                    }
                }
                S::Blok => {
                    if c == '*' && ch.peek() == Some(&'/') {
                        ch.next();
                        s = S::Kod;
                    }
                }
                S::Str => {
                    out.push(c);
                    if c == '\\' {
                        if let Some(n) = ch.next() { out.push(n); } // CY2: tek satır (rustc 1.100 örtük else kolu)
                    } else if c == '"' {
                        s = S::Kod;
                    }
                }
                S::Kod => {
                    if c == '/' && ch.peek() == Some(&'/') {
                        ch.next();
                        s = S::Satir;
                    } else if c == '/' && ch.peek() == Some(&'*') {
                        ch.next();
                        s = S::Blok;
                    } else {
                        if c == '"' {
                            s = S::Str;
                        }
                        out.push(c);
                    }
                }
            }
        }
        out
    }

    /// [F5] (denetim 2026-08-24): KAPANIŞ SIRASI değişmezi. Her teardown gövdesinde `safe_stop_coils`
    /// (E-stop, TIBBİ GÜVENLİK) hem son-yakalamadan hem kill'den ÖNCE; son-yakalama kill'den ÖNCE
    /// (backend hâlâ ayaktayken oturum okunur). Orphan/backend.port dalı son-yakalama İÇERMEMELİ
    /// (başka sürecin portundan jeton okumak = loopback-jeton-zehirlenmesi). Yorum-soyulmuş ölçülür.
    #[test]
    fn f5_kapanis_sirasi_estop_ONCE_yakalama_kill_ONCE_orphan_HARIC() {
        let soy = f5_yorumlari_soy(include_str!("main.rs"));

        // stop_backend_for_teardown gövdesi: imza → sonraki üst-seviye `\nfn `.
        let i = soy.find("fn stop_backend_for_teardown_portla(").expect("teardown fn yok"); // KP-5 B1: gövde `_portla`da
        let son = soy[i..].find("\nfn ").map(|j| i + j).unwrap_or(soy.len());
        let govde = &soy[i..son];
        let estop = govde.find("safe_stop_coils(").expect("teardown E-stop yok");
        let yakala = govde.find("son_oturumu_yakala(").expect("teardown son-yakalama YOK (F5)");
        let kill = govde.find(".kill()").expect("teardown kill yok");
        assert!(estop < yakala, "E-stop son-yakalamadan SONRA — bobin güvenliği geciker (TIBBİ)");
        assert!(yakala < kill, "son-yakalama kill'den SONRA — backend ölmüş, oturum okunamaz (F5)");

        // Orphan (!had_tracked) dalı son-yakalama İÇERMEMELİ.
        let o = govde.find("if !had_tracked").expect("orphan dalı yok");
        let orphan_son = govde[o..].find('}').map(|j| o + j).unwrap_or(govde.len());
        let orphan = &govde[o..orphan_son];
        assert!(
            !orphan.contains("son_oturumu_yakala("),
            "orphan/backend.port dalında son-yakalama var — başka sürecin jetonunu okur (zehirlenme)"
        );

        // Destroyed job closure: E-stop → son-yakalama → kill sırası.
        // KP-5 B1: Destroyed işinin gövdesi main.rs `pencere_kapanis_isi` (kabuk yalnız çağırır — davranış testi KRITIK_KP5_B1_pencere_…).
        assert!(kabuk_soy().contains("let job = move || pencere_kapanis_isi(child, port, root, bellek, sinir);"), "Destroyed işi gövdeye bağlı değil");
        let d = soy.find("fn pencere_kapanis_isi(").expect("Destroyed job gövdesi yok");
        let jg = &soy[d..(d + 900).min(soy.len())];
        let de = jg.find("safe_stop_coils(").expect("job E-stop yok");
        let dy = jg.find("son_oturumu_yakala(").expect("job son-yakalama YOK (F5)");
        let dk = jg.find(".kill()").expect("job kill yok");
        assert!(de < dy && dy < dk, "Destroyed job sırası bozuk (E-stop→yakala→kill)");
    }

    /// LN L9 · D2.E01 (WebView2 kolu) · İG-6.20: uygulama penceresinin indirme kararı — kendi kökeni / onun `blob:`'u / `data:` İZİN,
    /// başka http(s) tarayıcıda, başka köken `blob:`'u ve diğer şemalar RED.
    #[test]
    fn KRITIK_L9_indirme_karari_KENDI_KOKEN_izin_DIS_tarayici_DIGER_red() {
        use IndirmeKarari::*;
        for (u, k) in [
            ("blob:http://127.0.0.1:8123/5f1c-aa", Izin),
            ("blob:http://localhost:8123/x", Izin),
            ("data:application/octet-stream;base64,QUJD", Izin),
            ("http://127.0.0.1:8123/api/data/export", Izin),
            ("blob:http://127.0.0.1:9999/x", Reddet),
            ("blob:https://kotu.example/x", Reddet),
            ("https://pemf-vet-web.vercel.app/belge.pdf", TarayicidaAc),
            ("http://127.0.0.1:9999/x", TarayicidaAc),
            ("https://127.0.0.1:8123/x", TarayicidaAc),
            ("file:///C:/Windows/win.ini", Reddet),
            ("bozuk adres", Reddet),
        ] {
            assert_eq!(indirme_karari(u, 8123), k, "{u}");
        }
    }

    /// LN L9: olay işleyicisi — izinli istek `true` (WebView2 indirir), reddedilen `false`, bitiş `true`; dış adres kolu tarayıcı
    /// AÇTIĞI için burada çağrılmaz (yapısal ölçülür); uygulama penceresi kurucusu işleyiciyi KAYDEDER (eskiden `on_download` yoktu).
    #[test]
    fn KRITIK_L9_indirme_olayi_ve_PENCERE_kaydi() {
        let mut hedef = std::path::PathBuf::from(r"C:\Users\x\Downloads\a.pemfbak");
        let izinli = tauri::webview::DownloadEvent::Requested { url: "blob:http://127.0.0.1:8123/u".parse().unwrap(), destination: &mut hedef };
        assert!(indirme_olayi(izinli, 8123), "uygulamanın kendi blob indirmesi reddedildi");
        let red = tauri::webview::DownloadEvent::Requested { url: "file:///C:/x".parse().unwrap(), destination: &mut hedef };
        assert!(!indirme_olayi(red, 8123), "file: indirmesine izin verildi");
        let bitti = tauri::webview::DownloadEvent::Finished { url: "blob:http://127.0.0.1:8123/u".parse().unwrap(), path: None, success: false };
        assert!(indirme_olayi(bitti, 8123));
        let soy = kabuk_soy(); // KP-4 A1: çapa S kabuğunda (shell.rs)
        let ow = &soy[soy.find("fn open_app_window(").expect("open_app_window yok")..];
        let ow = &ow[..ow.find("\nfn ").expect("sonraki fn yok")];
        // INC-C-28: port pencere kurulurken YAKALANMAZ, olay anında okunur (backend yeni porta geçince PDF / CSV indirmesi reddediliyordu).
        assert!(
            ow.contains(".on_download(|_webview, olay| indirme_olayi(olay, PENCERE_PORTU.load(Ordering::Acquire)))"),
            "pencere indirme işleyicisini kaydetmiyor / eski portla karar veriyor"
        );
        // KP-5 B3: kabuk kararı `indirme_olayi_karari`na bırakır ve dış adres için GERÇEK tarayıcıyı bağlar; karar aşağıda DAVRANIŞLA.
        let io = &soy[soy.find("fn indirme_olayi(").expect("indirme_olayi yok")..];
        let io = &io[..io.find("\n}").expect("indirme_olayi sonu yok")];
        assert!(
            io.contains("indirme_olayi_karari(ozet, port, |u| {") && io.contains("backend::open_browser(u);"),
            "dış adres tarayıcıda açılmıyor (kabuk kararı / tarayıcıyı bağlamıyor)"
        );
    }

    /// KP-5 B3 (sahip kararı 2b): `on_download` KARARI davranışla — dış http(s) adresi `ac` ile TARAYICIDA açılır ve WebView2 İNDİRMEZ;
    /// kendi kökeni indirilir, reddedilen ve izinli adres tarayıcıya GİTMEZ; bitiş `true`.
    #[test]
    fn KRITIK_KP5_B3_indirme_olayi_karari_DIS_adres_TARAYICIDA_acilir_digerleri_acilmaz() {
        let acilan = std::cell::RefCell::new(Vec::<String>::new());
        let kaydet = |u: &str| acilan.borrow_mut().push(u.to_string());
        let dis: tauri::Url = "https://pemf-vet-web.vercel.app/belge.pdf".parse().unwrap();
        assert!(!indirme_olayi_karari(IndirmeOlayi::Istek(&dis), 8123, kaydet), "dış adres WebView2'de indirildi");
        assert_eq!(*acilan.borrow(), vec!["https://pemf-vet-web.vercel.app/belge.pdf".to_string()], "dış adres tarayıcıda açılmadı");
        let kendi: tauri::Url = "blob:http://127.0.0.1:8123/u".parse().unwrap();
        let red: tauri::Url = "file:///C:/x".parse().unwrap();
        assert!(indirme_olayi_karari(IndirmeOlayi::Istek(&kendi), 8123, |u: &str| acilan.borrow_mut().push(u.to_string())));
        assert!(!indirme_olayi_karari(IndirmeOlayi::Istek(&red), 8123, |u: &str| acilan.borrow_mut().push(u.to_string())));
        assert!(indirme_olayi_karari(IndirmeOlayi::Bitti(false), 8123, |u: &str| acilan.borrow_mut().push(u.to_string())));
        assert_eq!(acilan.borrow().len(), 1, "izinli / reddedilen / bitiş tarayıcı açtı");
    }

    /// 2.4.5 #S-3 (Y812): Simülasyon sekmesindeki bilimsel kaynak / lisans bağlantısı masaüstünde HİÇBİR ŞEY yapmıyordu — pencere yeni
    /// pencere isteğini dinlemezse WebView2 kabuğu isteği sessizce yutar. Dış http(s) adresi tarayıcıda açılır; uygulamanın kendi
    /// adresi (oturum tarayıcıya taşınmaz), dosya / betik / özel şema açılmaz.
    #[test]
    fn external_link_opens_in_browser_and_nothing_else_does() {
        let opened = std::cell::RefCell::new(Vec::<String>::new());
        for u in [
            "https://github.com/cellular1973-ai/pemf-dema-studio/blob/main/LICENSE",
            "http://ornek.org/kaynak",
            "http://127.0.0.1:8123/simulator/",
            "http://localhost:8123/",
            "blob:http://127.0.0.1:8123/u",
            "file:///C:/Windows/win.ini",
            "javascript:alert(1)",
            "ms-settings:privacy",
            "about:blank",
        ] {
            open_external_link(&u.parse().unwrap(), 8123, |a: &str| opened.borrow_mut().push(a.to_string()));
        }
        assert_eq!(
            *opened.borrow(),
            vec!["https://github.com/cellular1973-ai/pemf-dema-studio/blob/main/LICENSE".to_string(), "http://ornek.org/kaynak".to_string()]
        );
        let soy = kabuk_soy();
        let ow = &soy[soy.find("fn open_app_window(").expect("open_app_window yok")..];
        let ow = &ow[..ow.find("\nfn ").expect("sonraki fn yok")];
        let nw = &ow[ow.find(".on_new_window(").expect("pencere yeni pencere isteğini dinlemiyor")..];
        let nw = &nw[..nw.find(".on_page_load(").expect("on_page_load yok")];
        assert!(nw.contains("open_external_link(&url, PENCERE_PORTU.load(Ordering::Acquire), |u| {") && nw.contains("backend::open_browser(u);"));
        assert!(nw.contains("NewWindowResponse::Deny") && !nw.contains("Allow"), "uygulama içinde ikinci pencere açılıyor");
    }

    /// LN L6 · İG-8.27: orphan söküm dalı STOP hedeflerini `orphan_durdurma_hedefleri`'nden (port dosyası + varsayılan porttaki
    /// kimlikli backend) alır, her hedefe STOP kill'den ÖNCE; eski tek-dosya okuması (dosya yokken STOP'suz kill) kalmadı.
    #[test]
    fn KRITIK_L6_IG827_orphan_dali_varsayilan_porttaki_backendi_de_DURDURUR() {
        let soy = f5_yorumlari_soy(include_str!("main.rs")).replace("\r\n", "\n");
        let i = soy.find("fn stop_backend_for_teardown_portla(").expect("teardown fn yok"); // KP-5 B1: gövde `_portla`da
        let g = &soy[i..];
        let o = g.find("if !had_tracked").expect("orphan dalı yok");
        let ob = &g[o..g.find("backend::kill_stray_backends(root)").expect("kill_stray yok")];
        let dongu = ob
            .find("for port in backend::orphan_durdurma_hedefleri(root, varsayilan_port) {")
            .expect("orphan dalı varsayılan porttaki backend'i hedeflemiyor (İG-8.27)");
        assert!(ob[dongu..].find("backend::safe_stop_coils(port);").is_some(), "hedeflere STOP yok");
        assert!(!ob.contains("read_to_string(root.join(\"backend.port\"))"), "eski tek-dosya okuması duruyor");
        // KP-5 B1: üretim girişi gerçek varsayılan portu verir (davranış: KRITIK_KP5_B1_orphan_…).
        assert!(soy.contains("    stop_backend_for_teardown_portla(tracked, root, bellek, install::DEFAULT_PORT)\n}"), "üretim girişi DEFAULT_PORT vermiyor");
    }

    /// LN L3 · Y82 (sahip): kapanışta sıra STOP → yakmanın bitmesini BEKLE → son oturum yakalama → kill (tracked teardown, orphan dalı
    /// ve pencere Destroyed işi). STOP beklemeye BAĞLI değil: bekleme her yerde `safe_stop_coils`'tan SONRA. Yorum-soyulmuş ölçülür.
    #[test]
    fn KRITIK_L3_kapanis_STOP_sonra_YAKMA_BEKLENIR_sonra_kill() {
        let soy = f5_yorumlari_soy(include_str!("main.rs")).replace("\r\n", "\n");
        let i = soy.find("fn stop_backend_for_teardown_portla(").expect("teardown fn yok"); // KP-5 B1: gövde `_portla`da
        let son = soy[i..].find("\nfn ").map(|j| i + j).unwrap_or(soy.len());
        let g = &soy[i..son];
        let estop = g.find("safe_stop_coils(").expect("teardown E-stop yok");
        let bekle = g.find("yakma_bitene_kadar_bekle(").expect("teardown yakma beklemesi YOK (Y82)");
        let yakala = g.find("son_oturumu_yakala(").expect("son yakalama yok");
        let kill = g.find(".kill()").expect("kill yok");
        assert!(estop < bekle && bekle < yakala && yakala < kill, "teardown sırası STOP → bekle → yakala → kill değil");
        let o = g.find("if !had_tracked").expect("orphan dalı yok");
        let ob = &g[o..g.find("backend::kill_stray_backends(root)").expect("kill_stray yok")];
        let (oe, obk) = (ob.find("safe_stop_coils(").expect("orphan STOP yok"), ob.find("yakma_bitene_kadar_bekle(").expect("orphan bekleme yok"));
        assert!(oe < obk, "orphan dalında bekleme STOP'tan ÖNCE");
        // KP-5 B1: Destroyed işinin gövdesi main.rs `pencere_kapanis_isi` (kabuk yalnız çağırır).
        let d = soy.find("fn pencere_kapanis_isi(").expect("Destroyed job gövdesi yok");
        let jg = &soy[d..(d + 1000).min(soy.len())];
        let (je, jb, jy, jk) = (
            jg.find("safe_stop_coils(").expect("job STOP yok"),
            jg.find("yakma_bitene_kadar_bekle(").expect("job yakma beklemesi YOK (Y82)"),
            jg.find("son_oturumu_yakala(").expect("job yakalama yok"),
            jg.find(".kill()").expect("job kill yok"),
        );
        assert!(je < jb && jb < jy && jy < jk, "Destroyed job sırası STOP → bekle → yakala → kill değil");
    }

    /// LN L3 · Y82: ANA pencere kapanırken (süreç çıkacak) tracked backend yakıyorsa kapanış ertelenir, kullanıcı uyarılır, bekleme
    /// bitince pencere kendisi kapanır. Arayüz olayı dinler ve iki dilli notu gösterir.
    #[test]
    fn KRITIK_L3_ana_pencere_kapanisi_yakmada_ERTELENIR_ve_UYARIR() {
        let soy = kabuk_soy(); // KP-4 A1: çapa S kabuğunda (shell.rs)
        let bas = soy.find(".on_window_event(").expect("pencere olay işleyicisi yok");
        let blok = &soy[bas..bas + soy[bas..].find("if let tauri::WindowEvent::Destroyed = event").expect("Destroyed kolu yok")];
        let kr = blok.find("tauri::WindowEvent::CloseRequested { api, .. }").expect("kapanış isteği işlenmiyor (Y82 uyarısı yok)");
        // Sıralı arama: her parça bir öncekinden SONRA aranır (ilk `prevent_close` "bekleyici zaten çalışıyor" kolundadır).
        let mut i = kr;
        for (parca, neden) in [
            ("window.label() == \"main\"", "yalnız ana pencere değil"),
            ("backend::yakma_suruyor_mu(port", "yakma yoklaması yok"),
            ("api.prevent_close()", "yakma görülünce kapanış ertelenmiyor"),
            ("window.emit(OLAY_KAPANIS_YAKMA_BEKLENIYOR", "arayüz uyarılmıyor"),
            ("std::thread::spawn(", "bekleme pencere iş parçacığında (donma)"),
            ("backend::yakmanin_bitmesini_bekle_sinirla(", "bekleyici yok"), // KI G1: paylaşılan bütçeyle
            ("w.close()", "bekleme sonrası kapanmıyor"),
        ] {
            i += blok[i..].find(parca).unwrap_or_else(|| panic!("kapanış ertelemesi: {neden} ({parca})"));
        }
        let html = include_str!("../ui/index.html");
        assert!(
            html.contains(r#"listen("pemf://kapanis-yakma-bekleniyor", () => notice(t().kapanisYakmaBekleniyor))"#),
            "arayüz yakma uyarısını dinlemiyor / göstermiyor"
        );
        assert_eq!(OLAY_KAPANIS_YAKMA_BEKLENIYOR, "pemf://kapanis-yakma-bekleniyor");
    }

    /// The launcher page may listen, and that is all it may do; the program window and web addresses may not even listen.
    #[test]
    fn only_the_launcher_page_may_listen_to_launcher_events() {
        let mut ctx = app_context();
        let rights = ctx.runtime_authority_mut();
        let page = tauri::ipc::Origin::Local;
        let web = tauri::ipc::Origin::Remote { url: "http://127.0.0.1:8000/".parse().unwrap() };
        for command in ["plugin:event|listen", "plugin:event|unlisten"] {
            assert!(rights.resolve_access(command, "main", "main", &page).is_some(), "{command} refused: the page hears no event");
            assert!(rights.resolve_access(command, "app", "app", &page).is_none(), "{command} allowed in the program window");
            assert!(rights.resolve_access(command, "main", "main", &web).is_none(), "{command} allowed to a web address");
        }
        for command in ["plugin:event|emit", "plugin:event|emit_to", "plugin:window|close", "plugin:webview|create_webview"] {
            assert!(rights.resolve_access(command, "main", "main", &page).is_none(), "{command} should stay closed");
        }
        let html = include_str!("../ui/index.html");
        assert_eq!(html.matches("listen(\"").count(), 2, "a new listener: is it one the program really sends?");
    }

    /// SHP-3: uygulama penceresinin sayfa yükleme BİTİŞİ ana pencereye olay olarak gider; arayüz onu dinler. Kart algılayıcısı açılışta kurulur.
    #[test]
    fn KRITIK_SHP3_pencere_YUKLENDI_olayi_ve_kart_algilayicisi_BAGLI() {
        let soy = kabuk_soy();
        let ow = &soy[soy.find("fn open_app_window(").expect("open_app_window yok")..];
        let pl = &ow[ow.find(".on_page_load(").expect("on_page_load yok")..];
        let fin = pl.find("PageLoadEvent::Finished").expect("Finished kolu yok");
        let emit = pl.find(r#"w.emit_to("main", OLAY_UYGULAMA_PENCERESI_YUKLENDI, ())"#).expect("pencere yüklenince arayüze olay gitmiyor");
        assert!(fin < emit && emit < pl.find(".build()").expect("build yok"), "olay Finished kolunda değil");
        assert_eq!(OLAY_UYGULAMA_PENCERESI_YUKLENDI, "pemf://uygulama-penceresi-yuklendi");
        let html = include_str!("../ui/index.html");
        assert!(html.contains(r#"listen("pemf://uygulama-penceresi-yuklendi", "#), "arayüz pencere yükleme olayını dinlemiyor");
        let kur = soy.find(".setup(move |app| {").expect("setup yok");
        assert!(
            soy[kur..].find("backend::KART_ALGILAYICI.set(backend::kart_varligi_sistemden)").is_some_and(|i| i < 400),
            "kart algılayıcısı açılışta kurulmuyor (kart yokken 45 sn beklenir)"
        );
    }

    /// KI G1 (22 A3a G1): yakma sürerken ANA pencere kapanışında İKİ ayrı azami bekleme vardı — `CloseRequested` bekleyicisi
    /// (`YAKMA_BEKLEME_AZAMI`, sonra `w.close()`) ve ardından `Destroyed` işinin STOP sonrası beklemesi (yine azami) → yakma takılırsa
    /// toplam ~1200 sn. Artık ikisi AYNI bütçeyi (`AppState::kapanis_yakma_siniri`, ilk beklemede sabitlenen son an) paylaşır; teardown'da
    /// (onarım / kaldırma) tracked + orphan beklemeleri de TEK bütçe. STOP sırası DEĞİŞMEZ (bekleme her yerde STOP'tan sonra — L3 kapısı).
    /// Yorum-soyulmuş kaynakta ölçülür (pencere olayları Tauri çalışma zamanı ister); bütçenin kendisi çekirdekte sahte saatle.
    #[test]
    fn KRITIK_KI_G1_kapanis_yakma_beklemesi_TEK_BUTCE_kaynak() {
        let soy = f5_yorumlari_soy(include_str!("main.rs")).replace("\r\n", "\n");
        let govde = |imza: &str| -> String {
            let i = soy.find(imza).unwrap_or_else(|| panic!("{imza} yok"));
            let son = soy[i..].find("\nfn ").map(|j| i + j).unwrap_or(soy.len());
            soy[i..son].to_string()
        };
        // (a) kapanış bekleyicisi AppState bütçesiyle ve SINIRLI bekler
        let kabuk = kabuk_soy(); // KP-4 A1: pencere olayları `main` içinde (shell.rs); yardımcılar main.rs'te
        let bas = kabuk.find(".on_window_event(").expect("pencere olay işleyicisi yok");
        let dst = bas + kabuk[bas..].find("if let tauri::WindowEvent::Destroyed = event").expect("Destroyed kolu yok");
        let kr: String = kabuk[bas..dst].chars().filter(|c| !c.is_whitespace()).collect(); // çağrı çok satırlı olabilir
        let mut i = 0;
        for (parca, neden) in [
            ("state.kapanis_yakma_siniri.clone()", "bekleyici AppState bütçesini almıyor"),
            ("std::thread::spawn(", "bekleyici iş parçacığı yok"),
            ("backend::yakmanin_bitmesini_bekle_sinirla(port,&sinir,", "bekleyici paylaşılan bütçeyle beklemiyor"),
        ] {
            i += kr[i..].find(parca).unwrap_or_else(|| panic!("KI G1 bekleyici: {neden} ({parca})"));
        }
        assert!(!kr.contains("backend::yakmanin_bitmesini_bekle("), "bekleyicide kendi azamisiyle (bütçesiz) bekleme kaldı");
        // (b) Destroyed işi: ana pencerede AYNI bütçe, bekleme STOP'tan sonra
        let ds = &kabuk[dst..];
        let job = ds.find("let job = move || pencere_kapanis_isi(").expect("Destroyed job yok"); // KP-5 B1
        assert!(
            ds[..job].contains("let sinir = kapanis_yakma_siniri(&state, is_main);"),
            "Destroyed işi bekleyicinin bütçesini almıyor (ikinci azami bekleme)"
        );
        let pk = soy.find("fn pencere_kapanis_isi(").expect("Destroyed job gövdesi yok"); // KP-5 B1: gövde main.rs'te
        let jg = &soy[pk..];
        let (st, bk) = (
            jg.find("backend::safe_stop_coils(port);").expect("job STOP yok"),
            jg.find("yakma_bitene_kadar_bekle(port, &sinir);").expect("job paylaşılan bütçeyle beklemiyor"),
        );
        assert!(st < bk, "job'da bekleme STOP'tan ÖNCE");
        // (c) bekleme yardımcısı bütçeyi kullanır; (d) teardown TEK bütçe
        let yb = govde("fn yakma_bitene_kadar_bekle(port: u16, sinir: &backend::YakmaBeklemeSiniri)");
        assert!(yb.contains("backend::yakmanin_bitmesini_bekle_sinirla(port, sinir,") && !yb.contains("backend::yakmanin_bitmesini_bekle("));
        let td = govde("fn stop_backend_for_teardown_portla("); // KP-5 B1
        assert_eq!(td.matches("backend::YakmaBeklemeSiniri::default()").count(), 1, "teardown'da tek bütçe değil");
        assert!(td.find("backend::YakmaBeklemeSiniri::default()") < td.find("let had_tracked"));
        assert_eq!(td.matches("yakma_bitene_kadar_bekle(").count(), td.matches("yakma_bitene_kadar_bekle(port, &sinir)").count());
        assert_eq!(td.matches("yakma_bitene_kadar_bekle(port, &sinir)").count(), 2, "tracked + orphan iki bekleme bekleniyor");
    }

    /// KI G1 · davranış (sahte anlar): bekleyici (`CloseRequested`) AppState bütçesini t0'da sabitler; ANA pencerenin `Destroyed` işi
    /// AYNI son anı görür (azamiden sonra kalan 0 — ikinci bekleme yok); "app" penceresinin işi kendi taze bütçesiyle (süreç yaşar).
    #[test]
    fn KRITIK_KI_G1_ana_pencere_isi_bekleyiciyle_AYNI_butce_app_penceresi_kendi_butcesi() {
        let st = AppState::default();
        let azami = backend::YAKMA_BEKLEME_AZAMI;
        let t0 = std::time::Instant::now();
        assert_eq!(st.kapanis_yakma_siniri.clone().son_an(t0, azami), t0 + azami, "bekleyici bütçeyi sabitlemedi");
        let ana = kapanis_yakma_siniri(&st, true);
        let t_destroyed = t0 + azami + std::time::Duration::from_secs(3);
        assert_eq!(ana.son_an(t_destroyed, azami), t0 + azami, "ana pencere işi YENİ bütçe açtı — ikinci azami bekleme");
        let app = kapanis_yakma_siniri(&st, false);
        assert_eq!(app.son_an(t_destroyed, azami), t_destroyed + azami, "app penceresi işi ana pencerenin bütçesini tüketti");
    }

    /// [F5-SELFUPDATE] (saha bildirimi 2026-09-03): self-update yolu `app.exit(0)` ile çıkar; F5
    /// son-yakalama yalnız Destroyed kancası + teardown'da vardı → güncelleme sonrası açılışta
    /// bayat refresh jetonu → SessionRevoked → "Beni hatırla" parola istiyordu. Değişmez:
    /// `apply_self_update` gövdesinde `son_oturumu_yakala(` VAR, `spawn_update_relauncher(`den
    /// ve `app.exit(`ten ÖNCE gelir; port kaynağı TRACKED `state.proc`tur (orphan
    /// `detect_running_backend` DEĞİL — başka sürecin jetonunu okumak zehirlenmedir).
    /// MUTASYON: yakalama silinirse / relauncher'dan sonraya alınırsa / port orphan'dan alınırsa KIRMIZI.
    #[test]
    fn f5_selfupdate_son_yakalama_var() {
        let soy = f5_yorumlari_soy(include_str!("main.rs"));
        // KP-6 D7: gövde `apply_self_update_ile`de; yeniden başlatıcı / çıkış `KomutOrtami` bağında (davranış: KRITIK_KP6_D7_*).
        let i = soy.find(concat!("async fn apply_self_", "update_ile<O: KomutOrtami>(")).expect("apply_self_update yok");
        let son = soy[i..].find("\nfn ").map(|j| i + j).unwrap_or(soy.len());
        let govde = &soy[i..son];
        let yakala = govde.find("son_oturumu_yakala(").expect("self-update son-yakalama YOK (F5-SELFUPDATE)");
        let relauncher = govde.find("yeniden_baslaticiyi_baslat(").expect("self-update relauncher yok");
        let cikis = govde.find("ortam.cik()").expect("self-update app.exit yok");
        assert!(yakala < relauncher, "son-yakalama relauncher'dan SONRA — NSIS backend'i öldürür, jeton okunamaz");
        assert!(relauncher < cikis, "relauncher app.exit'ten SONRA — sıra bozuk");
        // Port kaynağı: yakalamadan önceki EN YAKIN kaynak tracked `state.proc` olmalı (orphan değil).
        let onceki = &govde[..yakala];
        let tracked = onceki.rfind("state.proc.lock()").expect("yakalama portu tracked state.proc'tan alınmıyor");
        let orphan = onceki.rfind("detect_running_backend(").unwrap_or(0);
        assert!(tracked > orphan, "yakalama portu orphan detect_running_backend'den geliyor — zehirlenme (F5)");
    }

    /// [S4] Bellek rotasyon kuralı: aynı e-posta + dolu + DEĞİŞMİŞ refresh → uygula; boş refresh,
    /// başka e-posta, aynı jeton, giriş yok → uygulama. MUTASYON: kural gevşetilirse kırmızı.
    #[test]
    fn s4_bellek_rotasyonu_kurali() {
        let s = |email: &str, rt: &str| auth::Session { access_token: "a".into(), refresh_token: rt.into(), email: email.into(), expires_at: 0 };
        let m = s("vet@k.tr", "r1");
        assert!(bellek_rotasyonu_gerekli(Some(&m), &s("vet@k.tr", "r2")), "değişmiş jeton uygulanmalı");
        assert!(bellek_rotasyonu_gerekli(Some(&m), &s("VET@K.TR", "r2")), "e-posta büyük/küçük duyarsız");
        assert!(!bellek_rotasyonu_gerekli(Some(&m), &s("vet@k.tr", "r1")), "aynı jeton → boşuna yazma");
        assert!(!bellek_rotasyonu_gerekli(Some(&m), &s("vet@k.tr", "  ")), "boş refresh → uygulama");
        // SAHİP KARARI 2026-10-18 (auth_session.bin kaybı): launcher pencerenin SON hesabını izler — eskiden bu iki satır
        // tersini pinliyordu (başka hesap / bellek boşken devralma YOK) ve pencerede yeniden giriş launcher'a geçmiyordu.
        assert!(bellek_rotasyonu_gerekli(Some(&m), &s("baska@k.tr", "r2")), "pencerenin son hesabı uygulanmalı");
        assert!(bellek_rotasyonu_gerekli(None, &s("vet@k.tr", "r2")), "bellek boşken pencere girişi uygulanmalı");
        let eski_baska = auth::Session { access_token: "a".into(), refresh_token: "b1".into(), email: "b@k.tr".into(), expires_at: 50 };
        let m_exp = auth::Session { expires_at: 100, ..m.clone() };
        assert!(bellek_rotasyonu_gerekli(Some(&m_exp), &eski_baska), "[S4-yön] yalnız AYNI hesapta — başka hesap engellenmez");
        let se = |rt: &str, exp: i64| auth::Session { access_token: "a".into(), refresh_token: rt.into(), email: "vet@k.tr".into(), expires_at: exp };
        assert!(bellek_rotasyonu_gerekli(Some(&se("r1", 100)), &se("r2", 200)), "daha YENİ jeton uygulanmalı");
        assert!(!bellek_rotasyonu_gerekli(Some(&se("r1", 200)), &se("r2", 100)), "daha ESKİ jeton (bayat devir ekosu) uygulanMAMALI [S4-yön]");
        assert!(bellek_rotasyonu_gerekli(Some(&se("r1", 0)), &se("r2", 100)), "mevcut expires_at bilinmiyorsa (0) kabul");
        let bellek = Mutex::new(Some(m.clone()));
        assert!(bellek_rotasyonu_uygula(&bellek, &s("vet@k.tr", "r2")));
        assert_eq!(bellek.lock().unwrap().as_ref().unwrap().refresh_token, "r2");
        assert!(!bellek_rotasyonu_uygula(&bellek, &s("vet@k.tr", "r2")), "ikinci kez aynı → false");
    }

    /// 2026-10-18 (sahip kararı, auth_session.bin kaybı): pencerede "Çıkış Yap" → launcher kaydı + belleği temizlenir,
    /// "Beni hatırla" TERCİHİ korunur; zaten temizse ikinci kez yazmaz (60 sn döngüsü günlüğü şişirmesin).
    #[test]
    fn pencere_cikisi_launcher_kaydini_ve_bellegini_temizler_tercihi_korur() {
        let d = std::env::temp_dir().join(format!("pemf_cikis_testi_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let kok = d.as_path();
        let s = auth::Session { access_token: "a".into(), refresh_token: "r".into(), email: "v@k.tr".into(), expires_at: 0 };
        secret_store::save(kok, &s); // işaretsiz eski kurulum
        let bellek = Mutex::new(Some(s));
        assert!(pencere_cikisini_uygula(kok, &bellek), "pencere cikisi uygulanmadi");
        assert!(secret_store::load(kok).is_none(), "launcher kaydi silinmedi");
        assert!(bellek.lock().unwrap().is_none(), "launcher bellegi temizlenmedi");
        assert!(secret_store::hatirla_isareti_path(kok).exists(), "'Beni hatirla' tercihi kayboldu");
        let gunluk = std::fs::read_to_string(secret_store::oturum_gunlugu_path(kok)).unwrap();
        assert!(gunluk.contains("pencerede cikis"), "{gunluk}");
        assert!(!pencere_cikisini_uygula(kok, &bellek), "temizken yine yazdi (gunluk sisirir)");
        assert_eq!(std::fs::read_to_string(secret_store::oturum_gunlugu_path(kok)).unwrap().lines().count(), 1);
        let _ = std::fs::remove_dir_all(&d);
    }

    /// Çıkış işareti üç çekme yolunda da ele alınır (60 sn döngüsü, kapanış son-yakalaması, sahiplenme). MUTASYON: biri
    /// `Cikis` kolunu kaybederse kırmızı.
    #[test]
    fn cikis_isareti_uc_cekme_yolunda_da_uygulanir() {
        let soy = f5_yorumlari_soy(include_str!("main.rs"));
        for (bas, ad) in [
            ("fn oturum_rotasyon_senkronu_baslat", "60 sn döngüsü"),
            ("fn son_oturumu_yakala", "kapanış son-yakalaması"),
            ("if let BaslatKarari::Sahiplen(port) = karar {", "sahiplenme"), // KP-6 D4: gövde `start_installed_ile` (karar: `baslat_karari`)
        ] {
            let i = soy.find(bas).unwrap_or_else(|| panic!("{ad} yok"));
            let son = soy[i + 1..].find("\nfn ").map(|j| i + 1 + j).unwrap_or(soy.len());
            let b = &soy[i..son];
            assert!(
                b.contains("DevirCekme::Cikis") && b.contains("pencere_cikisini_uygula("),
                "{ad}: pencere cikisi ele alinmiyor"
            );
        }
    }

    /// 2026-10-18: giriş ekranındaki "Beni hatırla" kararı tercih işaretine yazılır (pencere çıkışından sonra sonraki girişin
    /// hatırlanıp hatırlanmayacağını bu belirler). MUTASYON: `auth_login` işareti yazmazsa kırmızı.
    #[test]
    fn giris_beni_hatirla_kararini_tercih_isaretine_yazar() {
        let soy = f5_yorumlari_soy(include_str!("main.rs"));
        // KP-7 A2: gövde `auth_login_ile`de (komut shell.rs'te ince S kabuğu) — KÖR ÇAPA dersi: aranan metin `concat!` ile (test kendi
        // dizgesini bulmasın).
        let i = soy.find(concat!("async fn auth_login", "_ile<O: KomutOrtami>(")).expect("auth_login_ile yok");
        let son = soy[i + 1..].find("\nasync fn ").map(|j| i + 1 + j).unwrap_or(soy.len());
        // KP-5 B4: yazım `giris_kaydini_isle`de (davranış testi: KRITIK_KP5_B4_giris_kaydi_…); auth_login ona bağlanır.
        assert!(soy[i..son].contains("giris_kaydini_isle(&root, &s2, hatirla)"), "giris tercihi isarete yazilmiyor (auth_login baglanmiyor)");
        let g = &soy[soy.find("fn giris_kaydini_isle(").expect("giris_kaydini_isle yok")..];
        assert!(g[..g.find("\n}").unwrap()].contains("secret_store::hatirla_tercihini_yaz(root, hatirla)"), "giris tercihi isarete yazilmiyor");
    }

    /// Y211 · S-D67.15: `auth_login` hatası arayüze `{kod, mesaj}` gider ve kod `AuthError::kod`dan gelir — `doLogin`'in kimlik hatasında
    /// şifre alanını temizlemesi / çevrimdışı çıkış yolu bu koda bakar (auth.rs `KRITIK_Y211_doLogin_KODA_bakar_METNE_bakmaz`). Kod
    /// sabitlenir ya da metin gönderilirse (eski `err.to_string()` sözleşmesi) arayüz davranışı sessizce kaybolur. Yorumlar soyulur.
    #[test]
    fn KRITIK_Y211_auth_login_hatasi_KOD_ve_MESAJ_tasir() {
        let soy = f5_yorumlari_soy(include_str!("main.rs"));
        // KP-7 A2: gövde `auth_login_ile`de (komut shell.rs'te ince S kabuğu) — KÖR ÇAPA dersi: aranan metin `concat!` ile (test kendi
        // dizgesini bulmasın).
        let i = soy.find(concat!("async fn auth_login", "_ile<O: KomutOrtami>(")).expect("auth_login_ile yok");
        let son = soy[i + 1..].find("\nasync fn ").map(|j| i + 1 + j).unwrap_or(soy.len());
        let g: String = soy[i..son].chars().filter(|c| !c.is_whitespace()).collect();
        assert!(g.contains("->Result<AuthStatus,GirisHatasi>"), "auth_login hata tipi kodlu degil");
        assert!(g.contains("GirisHatasi{kod:err.kod(),mesaj:err.to_string()}"), "AuthError kodu arayuze gitmiyor");
        assert!(!g.contains(".map_err(|err|err.to_string())"), "kodsuz (yalniz metin) hata donuyor");
    }

    /// [S4] Parite: rotasyon senkron thread'i ve F5 yakalama BELLEĞİ de güncellemeli; orphan
    /// sahiplenme devirden ÖNCE çekmeli. MUTASYON: herhangi biri kaldırılırsa kırmızı.
    #[test]
    fn s4_rotasyon_bellegi_de_tazeler_ve_sahiplenme_once_ceker() {
        let soy = f5_yorumlari_soy(include_str!("main.rs"));
        let i = soy.find("fn oturum_rotasyon_senkronu_baslat").expect("rotasyon fn yok");
        let son = soy[i..].find("\nfn ").map(|j| i + j).unwrap_or(soy.len());
        assert!(soy[i..son].contains("bellek_rotasyonu_uygula("), "rotasyon thread'i belleği tazelemiyor (S4)");
        let y = soy.find("fn son_oturumu_yakala").expect("F5 fn yok");
        let yson = soy[y..].find("\nfn ").map(|j| y + j).unwrap_or(soy.len());
        assert!(soy[y..yson].contains("bellek_rotasyonu_uygula("), "F5 yakalama belleği tazelemiyor (S4)");
        // KP-6 D4: sahiplenme gövdesi `start_installed_ile`de; devir / pencere `KomutOrtami` bağında (davranış: KRITIK_KP6_D4_*).
        let o = soy.find("if let BaslatKarari::Sahiplen(port) = karar {").expect("orphan sahiplenme yok");
        let oson = soy[o..].find("pencereyi_calisana_bagla(").map(|j| o + j).unwrap_or(soy.len());
        let blok = &soy[o..oson];
        // 2026-10-18: çekme `devir_cek_kisa` (üç durumlu: oturum / ÇIKIŞ / yok); sözleşme aynı — devirden ÖNCE çek.
        let cek = blok.find("devir_cek_kisa(").expect("sahiplenmede ÖNCE çekme yok (S4)");
        let devir = blok.find("oturumu_devret(").expect("sahiplenmede devir yok");
        assert!(cek < devir, "sahiplenme devirden SONRA çekiyor — bayat itme (S4)");
    }

    /// C3/L7 (denetim 2026-08-24): rotasyon-senkron çift-thread guard'ı. İlk çağrı thread'i
    /// AÇMALI (true), aktifken ikinci çağrı ATLANMALI (false); thread bitip bayrağı serbest
    /// bıraktıktan sonra yeniden AÇILABİLMELİ (sonraki backend). Sahiplenme dalı her Başlat'ta
    /// koştuğundan bu guard olmadan thread biriktirilirdi.
    #[test]
    fn senkron_baslamali_cift_thread_onler() {
        let aktif = AtomicBool::new(false);
        assert!(senkron_baslamali(&aktif), "ilk çağrı thread'i açmalı");
        assert!(!senkron_baslamali(&aktif), "aktif thread varken ikinci çağrı atlanmalı (çift-thread yok)");
        assert!(!senkron_baslamali(&aktif), "hâlâ aktif → yine atlanmalı");
        // Thread bitişini taklit et: bayrağı serbest bırak → sonraki backend için yeniden açılabilmeli.
        aktif.store(false, Ordering::Release);
        assert!(senkron_baslamali(&aktif), "thread bittikten sonra yeni backend için yeniden açılmalı");
    }

    /// GÜVENLİK: open_url kabuk-metakarakteri / izinsiz-host / kontrol-karakteri içeren
    /// (manifest-türevi zehirli) URL'leri open_browser'a ULAŞTIRMADAN reddetmeli.
    #[test]
    fn open_url_kotucul_url_reddeder() {
        // KP-5 B3: karar `indirme_adresi_denetle`de (kabuk yalnız tarayıcıyı açar) — izinli iki önek GEÇER (tarayıcı açılmadan ölçülür).
        assert!(indirme_adresi_denetle("https://pemf-vet-web.vercel.app/indir").is_ok());
        assert!(indirme_adresi_denetle("https://github.com/mert61-python/pemf-update/releases/download/x/PEMFVetClient-Setup.exe").is_ok());
        assert!(indirme_adresi_denetle(&format!("https://pemf-vet-web.vercel.app/{}", "a".repeat(2100))).is_err(), "2048 sınırı yok");
        assert!(indirme_adresi_denetle("https://pemf-vet-web.vercel.app/a\tb").is_err(), "sekme geçti");
        let k = kabuk_soy();
        let ou = &k[k.find("fn open_url(").expect("open_url yok")..];
        let ou = &ou[..ou.find("\n}").expect("open_url sonu yok")];
        let (d, a) = (ou.find("indirme_adresi_denetle(&url)?;").expect("open_url denetlemeden açıyor"), ou.find("backend::open_browser(&url)").expect("tarayıcı yok"));
        assert!(d < a, "open_url tarayıcıyı denetimden ÖNCE açıyor");
        // İZİNLİ öneki (daraltılmış repo) GEÇİP metakarakter dalına takılan URL'ler → reddet.
        // (Böylece main.rs:100 prefix'i DEĞİL, metakarakter/kontrol reddi de test edilir.)
        assert!(indirme_adresi_denetle("https://github.com/mert61-python/pemf-update/x&\\\\evil\\evil.exe").is_err());
        assert!(indirme_adresi_denetle("https://github.com/mert61-python/pemf-update/a|calc").is_err());
        assert!(indirme_adresi_denetle("https://github.com/mert61-python/pemf-update/a b").is_err());
        // izin verilmeyen repo (daraltılmış önek dışı) → prefix'te reddet
        assert!(indirme_adresi_denetle("https://github.com/x&\\\\evil\\share\\evil.exe").is_err());
        assert!(indirme_adresi_denetle("https://github.com/a|calc").is_err());
        assert!(indirme_adresi_denetle("https://github.com/a^b").is_err());
        // izinsiz şema/host
        assert!(indirme_adresi_denetle("http://evil.com/").is_err());
        assert!(indirme_adresi_denetle("https://github.com.evil/x").is_err());
        // boşluk / kontrol karakteri
        assert!(indirme_adresi_denetle("https://github.com/a b").is_err());
        assert!(indirme_adresi_denetle("https://github.com/a\nb").is_err());
    }

    /// OTO-GÜNCELLEME: yeniden-başlatma batch'i yolları DOĞRU gömer + enjeksiyon (tırnak/newline) REDDEDER.
    #[cfg(windows)]
    #[test]
    fn relaunch_script_gomer_ve_enjeksiyon_reddeder() {
        let s = build_relaunch_script(
            r"C:\Temp\PEMFVetClient-Update.exe",
            r"C:\Users\x\AppData\Local\PEMF Vet Client\PEMF Vet Client.exe",
            4242,
            Some(r"C:\Temp\PEMFVetClient-Guncelleme-ab.exe"),
        )
        .unwrap();
        // Sessiz kurulum (/S) + doğru setup yolu.
        assert!(s.contains("\"C:\\Temp\\PEMFVetClient-Update.exe\" /S"));
        // [GÜNCELLEME EKRANI] sabit 3 sn yerine PID bekleme; ikinci pencere açmama; kopyayı silme.
        assert!(s.contains("PID eq 4242"), "launcher çıkışı PID ile beklenmeli");
        assert!(s.contains("if %n% GEQ 30 goto kur"), "PID beklemesi sınırlı olmalı");
        assert!(s.contains("IMAGENAME eq PEMF Vet Client.exe\" /NH /FO CSV"), "çalışıyorsa yeniden başlatma; CSV = ad kırpılmaz");
        assert!(s.contains("if errorlevel 1 start \"\" \""), "start yalnız çalışmıyorsa");
        assert!(s.contains("del \"C:\\Temp\\PEMFVetClient-Guncelleme-ab.exe\""), "pencere kopyası silinmeli");
        assert!(s.contains("System32\\tasklist.exe") && s.contains("System32\\findstr.exe"), "araçlar tam yolla");
        assert!(!s.contains("ping -n 4 127.0.0.1"), "eski sabit 3 sn bekleme kalkmalı");
        // Pencere yoksa (kopya açılamadı) batch yine geçerli; sil-döngüsü yok.
        let s2 = build_relaunch_script("C:\\a.exe", "C:\\b.exe", 7, None).unwrap();
        assert!(s2.contains("\"C:\\a.exe\" /S") && !s2.contains(":sil"));
        assert!(build_relaunch_script("C:\\a.exe", "C:\\b.exe", 1, Some("C:\\c\".exe")).is_err());
        // Yeni launcher'ı başlat (boşluklu yol tırnaklı).
        assert!(s.contains("start \"\" \"C:\\Users\\x\\AppData\\Local\\PEMF Vet Client\\PEMF Vet Client.exe\""));
        // Kendini sil.
        assert!(s.contains("del \"%~f0\""));
        // Batch-enjeksiyonu: tırnak veya yeni-satır içeren yol → REDDET.
        assert!(build_relaunch_script("C:\\a\".exe", "C:\\b.exe", 1, None).is_err());
        assert!(build_relaunch_script("C:\\a.exe", "C:\\b\n.exe", 1, None).is_err());
        assert!(build_relaunch_script("C:\\a\r.exe", "C:\\b.exe", 1, None).is_err());
    }

    /// 🔴 SAHA ARIZASI 2026-09-05 — YARDIMCI BATCH HİÇ KOŞMUYORDU (yapısal kapı).
    ///
    /// `DETACHED_PROCESS`li `cmd.exe` konsolsuzdur ve İLK BORU satırında ölür. 1.9.45'te bekleme
    /// döngüsüne `tasklist … | find …` eklenince batch'in ilk çalışan satırı bir boru oldu →
    /// kurulum hiç koşmadı. Metin ölçen mevcut test bunu YAKALAYAMADI (doğru araç adlarını
    /// içeriyordu, sadece çalışmıyordu). Borular geri gelirse burası kırmızı yanar.
    #[cfg(windows)]
    #[test]
    fn betik_BORU_icermez() {
        let s = build_relaunch_script(r"C:\a.exe", r"C:\b.exe", 4242, Some(r"C:\c.exe")).unwrap();
        assert!(
            !s.contains('|'),
            "yeniden-başlatma batch'i BORU içeriyor — konsolsuz cmd ilk boruda ölür, kurulum hiç koşmaz:\n{s}"
        );
        let u = build_uninstall_script(r"C:\u.exe").unwrap();
        assert!(!u.contains('|'), "kaldırma batch'i BORU içeriyor (aynı tuzak)");
    }

    /// Kök neden kapısı: yardımcı batch'in bayrakları `DETACHED_PROCESS` TAŞIMAMALI, ama
    /// `CREATE_NO_WINDOW` taşımalı (siyah-konsol kapısı + boru çalışsın).
    #[cfg(windows)]
    #[test]
    fn yardimci_bayraklari_DETACHED_tasimaz() {
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        assert_eq!(
            YARDIMCI_BATCH_BAYRAKLARI & DETACHED_PROCESS,
            0,
            "DETACHED_PROCESS geri gelmiş: cmd konsolsuz kalır ve batch boruda ölür"
        );
        assert_ne!(
            YARDIMCI_BATCH_BAYRAKLARI & CREATE_NO_WINDOW,
            0,
            "CREATE_NO_WINDOW düşmüş: kullanıcıya siyah konsol penceresi görünür"
        );
    }

    /// 🔴 DAVRANIŞSAL KAPI: üretilen batch, ÜRETİMDEKİ bayraklarla başlatıldığında SONA KADAR
    /// koşuyor mu? Metin denetimi bu arızayı kaçırdı; burada batch GERÇEKTEN çalıştırılır.
    ///
    /// Kurulum yerine işaret bırakan bir .bat konur; "yeni exe" de öyle. Sonda üç şey ölçülür:
    /// kurulum adımı koştu, uygulama başlatıldı, batch kendini sildi (yani sona vardı).
    #[cfg(windows)]
    #[test]
    fn yardimci_batch_uretimdeki_bayraklarla_SONA_KADAR_kosar() {
        let tmp = std::env::temp_dir();
        let pid: u32 = 999_123; // var olmayan PID → bekleme döngüsü hemen geçer
        let uyg_iz = tmp.join("pemf_kapi_uygulama.txt");
        let pencere = tmp.join("pemf_kapi_pencere.tmp");
        // ⚠️ SAHTE KURULUM GERÇEK BİR .exe OLMALI. Batch içinden `.bat` çağırmak `call`sız
        // kontrolü DEVREDER ve GERİ DÖNMEZ — ilk denemede tam bu oldu ve bu kapı yakaladı.
        // Üretimde kurulum daima .exe'dir; burada dönüş yapan zararsız bir sistem exe'si kullanılır
        // ("/S" onun için geçersiz argüman → hemen çıkar). Adımın koştuğu GÜNLÜKTEN doğrulanır.
        let sahte_kur = std::path::PathBuf::from(r"C:\Windows\System32\findstr.exe");
        // ⚠️ 2026-10-18 (sahip oyundayken bu test GÖRÜNÜR bir `cmd /K` penceresi açıp odağı çaldı — "KOMUT İSTEMLERİNİ SESSİZ
        // ARKA PLANDA AÇ"): batch'teki `start "" "<uyg>"` bir `.bat` için YENİ ve GÖRÜNÜR konsol açar; test dosyayı erken silince
        // pencere "The batch file cannot be found." ile açık kalıyordu. Üretimde hedef PENCERELİ `PEMFVetClient.exe`'dir (konsol yok).
        // Sahte uygulama artık penceresiz Windows Script Host betiği: `.vbs` → wscript (GUI alt sistemi), `start` onu ShellExecute ile
        // KONSOLSUZ açar; `On Error Resume Next` → hata olsa bile diyalog (odak çalan) çıkmaz.
        let sahte_uyg = tmp.join("pemf_kapi_uyg.vbs");
        let betik = tmp.join("pemf_kapi_relaunch.bat");
        let gunluk = tmp.join(format!("pemf_selfupdate_{pid}.log"));
        for p in [&uyg_iz, &gunluk] {
            let _ = std::fs::remove_file(p);
        }
        // Bulgu #6: Rust tarafı aynı günlüğe pencere sonucunu ÖNCE yazar; batch `>>` ile eklemeli.
        // `>`'a dönülürse bu satır kaybolur → aşağıdaki assert kırmızı yanar.
        std::fs::write(&gunluk, pencere_gunluk_satiri(&Err("kapi-onsatir".to_string()))).unwrap();
        // (Eski `.bat` sahtesinde sağ kalan `cmd /K` devraldığı stdout borusunu tutup cargo'yu ASIYORDU — `.vbs` konsol ve boru
        // devralmaz.)
        std::fs::write(
            &sahte_uyg,
            format!(
                "On Error Resume Next\r\nSet f = CreateObject(\"Scripting.FileSystemObject\").CreateTextFile(\"{}\", True)\r\n\
                 f.WriteLine \"acildi\"\r\nf.Close\r\n",
                uyg_iz.display()
            ),
        )
        .unwrap();
        std::fs::write(&pencere, b"x").unwrap();

        let s = build_relaunch_script(
            sahte_kur.to_str().unwrap(),
            sahte_uyg.to_str().unwrap(),
            pid,
            pencere.to_str(),
        )
        .unwrap();
        std::fs::write(&betik, s).unwrap();

        // ÜRETİM yardımcısıyla başlat (satır içi yeniden yazım DEĞİL — bulgu #2: inline spawn kapıyı
        // kör bırakıyordu; yardımcı değişirse test onu ölçmüyordu).
        yardimci_batch_baslat(&betik).expect("yardımcı başlatılamadı");

        let mut bitti = false;
        for _ in 0..120 {
            std::thread::sleep(std::time::Duration::from_millis(500));
            if !betik.exists() {
                bitti = true;
                break;
            }
        }
        // ⚠️ `start` ASENKRONDUR: batch bittiğinde başlatılan süreç henüz yazmamış olabilir.
        // (İlk sürümde burada yarış vardı ve test yanlış-kırmızı yandı.)
        for _ in 0..40 {
            if uyg_iz.exists() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        // ⚠️ Batch günlüğü `%DATE%` yazar: Türkçe OEM kod sayfasında gün adı UTF-8 DEĞİLDİR (Çarşamba → "Çar"). `read_to_string` o gün Err
        // döner → boş günlük → bu kapı YANLIŞ-KIRMIZI yanardı (2026-10-21 Çarşamba ölçüldü). Bayt oku, kayıplı çevir.
        let g = String::from_utf8_lossy(&std::fs::read(&gunluk).unwrap_or_default()).into_owned();
        assert!(
            g.contains("kurulum bitti errorlevel="),
            "KURULUM ADIMI HİÇ KOŞMADI/DÖNMEDİ — batch erken öldü (1.9.45 arızası). Günlük:\n{g}"
        );
        assert!(uyg_iz.exists(), "uygulama yeniden başlatılmadı. Günlük:\n{g}");
        assert!(bitti, "batch kendini silmedi (sona varamadı). Günlük:\n{g}");
        assert!(g.contains("yardimci bitti"), "günlük eksik — saha teşhisi yine kör kalır:\n{g}");
        assert!(
            g.contains("[rust] pencere=0 kapi-onsatir"),
            "batch, Rust'ın yazdığı pencere satırını EZDİ (`>>` yerine `>`): pencere teşhisi kaybolur:\n{g}"
        );
        assert!(!pencere.exists(), "bilgilendirme penceresinin kopyası silinmedi");
        for p in [&uyg_iz, &sahte_uyg, &pencere, &gunluk] {
            let _ = std::fs::remove_file(p);
        }
    }

    /// 🔴 DENETİM 2026-09-06 (bulgu #2) — DAVRANIŞSAL: yardımcı batch, %TEMP%'te ÖZEL KARAKTER
    /// olan dizinlerde de koşuyor mu? `cmd /c "<yol>"` biçimi "Vet & Co" ve "Ali^Veli"de batch'i
    /// hiç başlatmıyordu (ölçüldü: rc=1, iz yok, sıfır kanıt). ÜRETİM yardımcısı çağrılır; satır
    /// içi spawn yazmak kapıyı kör bırakır.
    #[cfg(windows)]
    #[test]
    fn yardimci_batch_metakarakterli_TEMP_yolunda_da_kosar() {
        let kok = std::env::temp_dir().join("pemf_kapi_meta");
        let _ = std::fs::remove_dir_all(&kok);
        let mut hatalar = Vec::new();
        for ad in ["duz bosluk", "Vet & Co", "Ali^Veli", "Ahmet (Klinik)", "a@b!c"] {
            let d = kok.join(ad);
            std::fs::create_dir_all(&d).unwrap();
            let iz = d.join("iz.txt");
            let bat = d.join("t.bat");
            // Yardımcının erken-ölüm kapısı 300 ms bakar; batch ≥1 sn yaşasın (ping-uyku, üretimdeki gibi).
            std::fs::write(
                &bat,
                format!("@echo off\r\nping -n 2 127.0.0.1 >nul\r\necho kostu > \"{}\"\r\n", iz.display()),
            )
            .unwrap();
            match yardimci_batch_baslat(&bat) {
                Err(e) => hatalar.push(format!("{ad}: yardımcı Err döndü: {e}")),
                Ok(mut cocuk) => {
                    let _ = cocuk.wait();
                    std::thread::sleep(std::time::Duration::from_millis(200));
                    if !iz.exists() {
                        hatalar.push(format!("{ad}: batch KOŞMADI (iz dosyası yok) — cmd yolu böldü"));
                    }
                }
            }
        }
        let _ = std::fs::remove_dir_all(&kok);
        assert!(hatalar.is_empty(), "yardımcı batch şu dizinlerde çalışmıyor:\n  {}", hatalar.join("\n  "));
    }

    /// Bulgu #2 — erken-ölüm kapısı: cmd komut satırını ayrıştıramayıp hemen rc≠0 ile çıkarsa
    /// yardımcı SESSİZ kalmaz, Err döndürür (çağıran işareti temizler + kullanıcıya söyler).
    /// Var olmayan .bat → cmd hemen "The system cannot find..." + rc=1.
    #[cfg(windows)]
    #[test]
    fn yardimci_batch_hemen_olurse_HATA_doner() {
        let yok = std::env::temp_dir().join("pemf_kapi_yok_bu_dosya_12345.bat");
        let _ = std::fs::remove_file(&yok);
        let r = yardimci_batch_baslat(&yok);
        assert!(r.is_err(), "var olmayan batch için Ok döndü — erken ölüm sessiz kaldı");
        let m = r.err().unwrap();
        assert!(m.contains("hemen sonlandı") && m.contains("çıkış kodu"), "hata mesajı sebebi söylemiyor: {m}");
    }

    /// KP-5 B3 (sahip kararı 2b): yardımcı batch yolu denetimi ve erken-ölüm iletisi saf — `"` / CR / LF / UTF-8 olmayan yol reddedilir,
    /// düz yol AYNEN döner; ileti kodu (yoksa "yok") ve yolu söyler. Kabuk ikisini de kullanır (yapısal).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP5_B3_yardimci_batch_yolu_ve_erken_olum_iletisi() {
        use std::os::windows::ffi::OsStringExt;
        let duz = std::path::Path::new(r"C:\Users\x\Temp\Vet & Co\t.bat");
        assert_eq!(yardimci_batch_yolu(duz).unwrap(), r"C:\Users\x\Temp\Vet & Co\t.bat");
        let guvensiz = pemf_launcher_core::lang::t("rust.hata.yardimciBatchYoluGuvensiz");
        for kotu in ["C:\\a\"b.bat", "C:\\a\rb.bat", "C:\\a\nb.bat"] {
            assert_eq!(yardimci_batch_yolu(std::path::Path::new(kotu)).unwrap_err(), guvensiz, "{kotu:?} kabul edildi");
        }
        let utf8_degil = std::path::PathBuf::from(std::ffi::OsString::from_wide(&[0x43, 0x3a, 0x5c, 0xD800]));
        assert_eq!(yardimci_batch_yolu(&utf8_degil).unwrap_err(), pemf_launcher_core::lang::t("rust.hata.yardimciBatchYoluUtf8"));
        let i1 = yardimci_hemen_sonlandi_iletisi(Some(1), duz);
        assert!(i1.contains("hemen sonlandı") && i1.contains("çıkış kodu") && i1.contains('1') && i1.contains("t.bat"), "{i1}");
        let i2 = yardimci_hemen_sonlandi_iletisi(None, duz);
        assert!(i2.contains(&pemf_launcher_core::lang::t("rust.hata.yok")), "{i2}");
        let k = kabuk_soy();
        let yb = &k[k.find("fn yardimci_batch_baslat(").expect("yardimci_batch_baslat yok")..];
        let yb = &yb[..yb.find("\n}").expect("sonu yok")];
        assert!(yb.contains("yardimci_batch_yolu(bat)?") && yb.contains("yardimci_hemen_sonlandi_iletisi(durum.code(), bat)"), "kabuk saf yardımcıları kullanmıyor");
    }

    /// Bulgu #2 — kaynak-parite: iki spawn noktası da ORTAK yardımcıyı kullanmalı; `.arg("/c")`
    /// geri gelirse tırnak-soyma tuzağı geri gelir.
    #[cfg(windows)]
    #[test]
    fn spawn_yollari_ortak_yardimciyi_kullanir() {
        // KP-5 B3 (kör çapa): iki işlev KP-4 A1'de shell.rs'e taşındı; main.rs'te aramak bu testin KENDİ dizgesini buluyordu (boşuna yeşil).
        let kaynak = kabuk_soy();
        for fn_adi in ["fn spawn_update_relauncher(", "fn spawn_uninstaller_detached("] {
            let i = kaynak.find(fn_adi).unwrap_or_else(|| panic!("{fn_adi} yok"));
            let govde = &kaynak[i..i + 1400];
            assert!(govde.contains("yardimci_batch_baslat("), "{fn_adi} ortak yardımcıyı çağırmıyor");
            assert!(!govde.contains(".arg(\"/c\")"), "{fn_adi} yeniden `.arg(\"/c\")` kullanıyor — tırnak-soyma tuzağı geri geldi");
        }
    }

    /// 🔴 DENETİM 2026-09-06 (bulgu #3): klasör seçicinin boş çıktısı ancak PowerShell BAŞARILIYSA
    /// "iptal"dir; PS düştüyse (CLM/WDAC, Add-Type yasak) operatörün İptal'inden ayırt edilmeli.
    #[test]
    fn klasor_secici_sonucu_tablosu() {
        // (başarılı, kod, stdout, stderr) → beklenen
        assert_eq!(klasor_secici_sonucu(true, Some(0), b"", b""), Ok(None), "temiz iptal korunmalı");
        assert_eq!(
            klasor_secici_sonucu(true, Some(0), b"D:\\Yedek\r\n", b""),
            Ok(Some("D:\\Yedek".to_string())),
            "yol trim'lenmeli"
        );
        let clm = klasor_secici_sonucu(
            false,
            Some(1),
            b"",
            b"Add-Type: Cannot invoke method. Method invocation is supported only on core types in this language mode. ConstrainedLanguage",
        );
        let m = clm.expect_err("PowerShell düştü ama Ok döndü — İptal'den ayırt edilemez");
        assert!(m.contains("çıkış kodu 1") && m.contains("ConstrainedLanguage"), "hata sebebi taşımıyor: {m}");
        assert!(m.contains("BT yöneticinize"), "hata ne yapılacağını söylemiyor: {m}");
        // başarı kodu ama stdout boş + stderr dolu → yine hata (gerçek iptalde stderr boştur)
        assert!(klasor_secici_sonucu(true, Some(0), b"", b"WinForms yuklenemedi").is_err());
        // kod bilinmiyorsa (sinyalle öldü) mesaj "yok" der, panik etmez
        assert!(klasor_secici_sonucu(false, None, b"", b"").expect_err("başarısız").contains("çıkış kodu yok"));
    }

    /// Bulgu #6: pencere sonucu günlük satırı — iki dal da yazılır, sebep taşınır.
    #[test]
    fn pencere_gunluk_satiri_iki_dal() {
        let ok = pencere_gunluk_satiri(&Ok(std::path::PathBuf::from(r"C:\T\x.exe")));
        assert!(ok.starts_with("[rust] pencere=1 ") && ok.contains("x.exe") && ok.ends_with("\r\n"));
        let err = pencere_gunluk_satiri(&Err("kopyalanamadı (C:\\T): erişim engellendi".to_string()));
        assert!(err.starts_with("[rust] pencere=0 ") && err.contains("erişim engellendi"), "{err}");
    }

    /// [GÜNCELLEME EKRANI] kaynak-paritesi: self-update kuyruğunda işaret → pencere → batch → çık
    /// sırası ve açılış bekçisinin Builder'dan ÖNCE koşması (pencere açılmadan sessiz çıkış).
    #[test]
    fn guncelleme_ekrani_sirasi_ve_acilis_bekcisi() {
        let soy = f5_yorumlari_soy(include_str!("main.rs"));
        // KP-6 D7: gövde `apply_self_update_ile`de; pencere / batch / çıkış `KomutOrtami` bağında (davranış: KRITIK_KP6_D7_*).
        let i = soy.find(concat!("async fn apply_self_", "update_ile<O: KomutOrtami>(")).expect("apply_self_update yok");
        let g = &soy[i..];
        let a = g.find("guncelleme_isareti_yaz(").expect("işaret yazılmıyor");
        let b = g.find("guncelleme_penceresini_ac(").expect("pencere açılmıyor");
        let c = g.find("yeniden_baslaticiyi_baslat(&dest").expect("relauncher yok");
        let d = g.find("ortam.cik()").expect("exit yok");
        assert!(a < b && b < c && c < d, "sıra: işaret → pencere → batch → çık olmalı");
        let m = soy.find("fn main()").expect("main yok");
        let mm = &soy[m..];
        let kip = mm.find("GUNCELLEME_EKRANI_ARG").expect("pencere kipi yok");
        let bekci = mm.find("guncelleme_bosluguna_dusen_eski_exe_mi(").expect("açılış bekçisi yok");
        let builder = mm.find("tauri::Builder::default()").expect("builder yok");
        assert!(kip < bekci && bekci < builder, "kip ve bekçi Builder'dan ÖNCE koşmalı");
    }

    /// [GÜNCELLEME EKRANI] Elle uçtan-uca doğrulama kancası (CI'da KOŞMAZ — `--ignored`):
    /// ortam değişkenlerinden gelen parametrelerle üretilen batch'i `%TEMP%\pemf_relaunch_dump.bat`e
    /// yazar; test yürütücüsü onu gerçek cmd.exe'de sahte kurulumla çalıştırıp PID-bekleme,
    /// start-koruması ve kopya-silme davranışını ölçer.
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn relaunch_script_dump_ignored() {
        let al = |k: &str| std::env::var(k).unwrap_or_default();
        let (inst, exe, pid, splash) = (al("PEMF_TEST_INSTALLER"), al("PEMF_TEST_EXE"), al("PEMF_TEST_PID"), al("PEMF_TEST_SPLASH"));
        let pid: u32 = pid.parse().unwrap_or(0);
        let s = build_relaunch_script(&inst, &exe, pid, if splash.is_empty() { None } else { Some(&splash) }).unwrap();
        std::fs::write(std::env::temp_dir().join("pemf_relaunch_dump.bat"), s).unwrap();
    }

    /// KALDIRMA: uninstaller batch'i yolu gömer + İNTERAKTİF başlatır (/S YOK) + enjeksiyon REDDEDER.
    #[cfg(windows)]
    #[test]
    fn uninstall_script_gomer_ve_enjeksiyon_reddeder() {
        let path = r"C:\Users\x\AppData\Local\PEMF Vet Client\uninstall.exe";
        let s = build_uninstall_script(path).unwrap();
        assert!(s.contains(path)); // uninstaller yolu tam gömülü
        assert!(s.contains("start \"\" \"")); // ayrı süreç başlat
        assert!(!s.contains("/S")); // SİLENT değil → kullanıcı 'veri sil' checkbox'ını görür
        assert!(s.contains("ping -n 6 127.0.0.1 >nul")); // launcher çıksın diye bekle (exe kilidi)
        assert!(s.contains("del \"%~f0\"")); // batch kendini sil
        // Batch-enjeksiyonu: tırnak / yeni-satır içeren yol → REDDET.
        assert!(build_uninstall_script("C:\\a\".exe").is_err());
        assert!(build_uninstall_script("C:\\a\n.exe").is_err());
        assert!(build_uninstall_script("C:\\a\r.exe").is_err());
    }

    /// ⚠️ OFFLINE-FALLBACK KARAR MANTIĞI (denetim 2026-08-06).
    ///
    /// "Ulaşamadım" ile "ulaştım, HAYIR dedi" AYNI davranışa düşerse iki yönlü hata olur:
    ///   • hepsini "sil" saymak → internetsiz klinikte cihaz KİLİTLENİR (tedavi yapılamaz),
    ///   • hepsini "devam" saymak → iptal edilmiş jeton süresiz kabul edilir (güvenlik).
    #[test]
    fn cevrimdisi_ile_iptal_edilmis_oturum_ayrilir() {
        let s = auth::Session {
            access_token: "a".into(),
            refresh_token: "r".into(),
            email: "vet@klinik.com".into(),
            expires_at: 0,
        };
        assert_eq!(oturum_karari(&Ok(s)), OturumKarari::Yenilendi);

        // Ağ yok → KAYITLI oturumla devam (hasta erişilebilirliği).
        assert_eq!(
            oturum_karari(&Err(auth::AuthError::Offline)),
            OturumKarari::CevrimdisiDevam,
            "internet yokken kullanici kilitlendi — internetsiz klinikte cihaz acilmaz"
        );
        // Geçici sunucu hatası da kilitlememeli.
        assert_eq!(oturum_karari(&Err(auth::AuthError::Server(503))), OturumKarari::CevrimdisiDevam);
        assert_eq!(oturum_karari(&Err(auth::AuthError::Malformed)), OturumKarari::CevrimdisiDevam);

        // Sunucu jetonu AÇIKÇA reddetti → kayıt SİLİNMELİ.
        assert_eq!(
            oturum_karari(&Err(auth::AuthError::SessionRevoked)),
            OturumKarari::Sil,
            "iptal edilmis jeton diskte birakildi — oturum devralinabilir"
        );
        // 401 "Invalid API key" gibi iptal OLMAYAN red artık `Server(401)` → kayıt korunur (auth::yenileme_hatasi).
        assert_eq!(oturum_karari(&Err(auth::AuthError::Server(401))), OturumKarari::CevrimdisiDevam);
    }

    /// 🔴 SAHA (2026-10-17): "Beni hatırla" kaydı sessizce silindi, nedeni hiçbir yerde yoktu. Silmede HER ZAMAN,
    /// korumada sunucu yanıt verdiyse günlüğe satır; satır yalnız durum + kod taşır.
    #[test]
    fn acilis_yenilemesi_silme_ve_koruma_NEDENI_gunluge() {
        let s = oturum_gunlugu_olayi(&OturumKarari::Sil, Some("HTTP 400 refresh_token_not_found")).unwrap();
        assert!(s.contains("SILINDI") && s.contains("HTTP 400 refresh_token_not_found"), "{s}");
        assert!(oturum_gunlugu_olayi(&OturumKarari::Sil, None).unwrap().contains("SILINDI"), "neden yokken satir yazilmadi");
        let k = oturum_gunlugu_olayi(&OturumKarari::CevrimdisiDevam, Some("HTTP 401")).unwrap();
        assert!(k.contains("KORUNDU") && k.contains("HTTP 401"), "{k}");
        assert_eq!(oturum_gunlugu_olayi(&OturumKarari::CevrimdisiDevam, None), None, "ag yokken gunluk sisiyor");
        assert_eq!(oturum_gunlugu_olayi(&OturumKarari::Yenilendi, Some("x")), None);
    }

    /// ⚠️ SÖZLEŞME: UI'ya dönen durum nesnesi JETON İÇERMEZ. (Birisi `AuthStatus`'a oturumu
    /// eklerse jetonlar webview'e ve oradan hata metinlerine/loglara sızardı.)
    #[test]
    fn auth_status_jeton_tasimaz() {
        let st = AuthStatus::giris_yapildi("vet@klinik.com", "fresh", false);
        let j = serde_json::to_string(&st).unwrap();
        for yasak in ["access_token", "refresh_token", "password", "token"] {
            assert!(!j.contains(yasak), "AuthStatus jeton alani tasiyor ({yasak}): {j}");
        }
        assert!(j.contains("vet@klinik.com") && j.contains("logged_in"));

        let bos = AuthStatus::cikis_yapildi(true);
        let j = serde_json::to_string(&bos).unwrap();
        assert!(j.contains("\"logged_in\":false") && j.contains("\"offline\":true"));
    }

    /// DENETİM 2026-08-04: Windows'ta `HOME` öncelikliydi. Git-Bash/MSYS/conda bu değişkeni
    /// kurar (sık sık `/c/Users/...` POSIX biçiminde); NSIS ise $LOCALAPPDATA'yı GERÇEK
    /// profilden türetir. Sıra yanlışsa launcher kurulumu BAŞKA yerde arar → "kurulu değil"
    /// deyip ~1,3 GB yeniden indirir ve çalışan backend'in `backend.port`'unu bulamaz.
    #[test]
    fn ev_dizini_degisken_sirasi_platforma_uygun() {
        assert_eq!(home_var_order(true), ("USERPROFILE", "HOME"), "Windows'ta USERPROFILE once olmali");
        assert_eq!(home_var_order(false), ("HOME", "USERPROFILE"), "unix'te HOME once olmali");
    }

    /// `backend.port` çalışan backend'in E-STOP adresidir. PEMF backend YOKSA (ölü ya da
    /// yabancı bir dinleyici) dosya temizlenmeli — ölü adres birikmesin.
    #[test]
    fn olu_veya_yabanci_port_dosyasi_temizlenir() {
        let d = std::env::temp_dir().join(format!("pemf_port_test_{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let f = d.join("backend.port");

        std::fs::write(&f, "65000").unwrap();
        clear_port_if_stopped(&d, Some(65000));
        assert!(!f.exists(), "olu/yabanci port icin dosya korunmus (olu adres birikir)");

        std::fs::write(&f, "bozuk").unwrap();
        clear_port_if_stopped(&d, None);
        assert!(!f.exists(), "gecersiz port dosyasi temizlenmedi");

        let _ = std::fs::remove_dir_all(&d);
    }

    /// ⚠️ ASIL GÜVENLİK DALI — backend HÂLÂ AYAKTAYKEN `backend.port` KORUNMALI.
    ///
    /// Bu dosya çalışan backend'in tek E-STOP adresidir; NSIS uninstaller ve onarım yolu
    /// bobinleri durdurmak için SADECE onu okur. `child.kill()`/`taskkill` başarısız olur da
    /// dosya yine silinirse, kaldırma E-stop'suz `taskkill /F` çalıştırır ve ESP bobinleri 6-8
    /// HASTANIN ÜZERİNDE ENERJİLİ kalır (o bobinlerin firmware link-watchdog'u YOKTUR).
    /// Sahte bir PEMF backend'i (`/api/health` → `"service":"PEMF-Vet"`) ayağa kaldırıp
    /// dosyanın DOKUNULMADAN kaldığını doğruluyoruz.
    #[test]
    fn backend_ayaktayken_estop_adresi_korunur() {
        use std::io::{Read, Write};
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let h = std::thread::spawn(move || {
            // Tek istek yeterli (probe bir kez yoklar).
            if let Ok((mut c, _)) = ln.accept() {
                let mut buf = [0u8; 1024];
                let _ = c.read(&mut buf);
                let body = br#"{"service":"PEMF-Vet","status":"ok"}"#;
                let _ = c.write_all(
                    format!(
                        "HTTP/1.1 200 OK
Content-Type: application/json
Content-Length: {}
Connection: close

",
                        body.len()
                    )
                    .as_bytes(),
                );
                let _ = c.write_all(body);
                let _ = c.flush();
            }
        });

        let d = std::env::temp_dir().join(format!("pemf_port_live_{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let f = d.join("backend.port");
        std::fs::write(&f, port.to_string()).unwrap();

        clear_port_if_stopped(&d, Some(port));
        assert!(
            f.exists(),
            "backend AYAKTA iken E-stop adresi SILINDI — kaldirma bobinleri enerjili oldurur"
        );

        let _ = h.join();
        let _ = std::fs::remove_dir_all(&d);
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // AKTİF SEANS KAPISI (2026-08-09 denetimi, ENGEL — HASTA GÜVENLİĞİ)
    //
    // İKİ ARIZA:
    //  (1) `aktif_seans_kapisi` `#[cfg(windows)]` idi. `apply_runtime_update` macOS ve Linux'ta da
    //      çalışır ve orada da backend'i öldürüp dosyalarını değiştirir → aynı sürüm, aynı akış,
    //      aynı tıbbi risk, ama koruma yalnız bir platformda DERLENİYORDU.
    //  (2) `repair` ("Onar" düğmesi) hiçbir platformda kapıdan geçmiyordu; kullanıcıya her zaman
    //      görünen bu düğme, hastanın üzerinde süren tedaviyi kesebiliyordu.
    // ═════════════════════════════════════════════════════════════════════════════════════

    /// `/api/health`'e verilen gövdeyi döndüren sahte backend. (port, thread) verir.
    ///
    /// ⚠️ Dönen thread'e ASLA `join()` YAPMAYIN: `accept()` istenen sayıda bağlantı gelene kadar
    /// bloklar, kapı ise yalnız 1-2 istek atar → `join()` test takımını SONSUZA DEK asar
    /// (bu, testleri ilk yazarken gerçekten yaşandı: `cargo test` hiç bitmedi). `drop(h)` ile
    /// bırakın; süreç sonunda ölür.
    fn sahte_backend(govde: &'static str, istek_sayisi: usize) -> (u16, std::thread::JoinHandle<()>) {
        use std::io::{Read, Write};
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let h = std::thread::spawn(move || {
            for _ in 0..istek_sayisi {
                match ln.accept() {
                    Ok((mut c, _)) => {
                        let mut buf = [0u8; 2048];
                        let _ = c.read(&mut buf);
                        let _ = c.write_all(
                            format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                                govde.len()
                            )
                            .as_bytes(),
                        );
                        let _ = c.write_all(govde.as_bytes());
                        let _ = c.flush();
                    }
                    Err(_) => break,
                }
            }
        });
        (port, h)
    }

    /// Dinleyeni OLMAYAN loopback port — kapı testlerinde VARSAYILAN port yerine enjekte edilir (8000'e istek YOK).
    fn kapali_port() -> u16 {
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let p = ln.local_addr().unwrap().port();
        drop(ln);
        p
    }

    /// `sahte_backend`'in YÜK ALTINDAKİ backend'i: her isteği okur, `gecikme` bekler, sonra yanıtlar (sırayla). Yoklama (2 sn)
    /// düşer, cömert bütçeli istek (`session_active`, 10 sn) yanıtı alır. ⚠️ `join()` YAPMAYIN (bkz. `sahte_backend`).
    fn sahte_yavas_backend(govde: &'static str, gecikme: std::time::Duration, istek_sayisi: usize) -> (u16, std::thread::JoinHandle<()>) {
        use std::io::{Read, Write};
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let h = std::thread::spawn(move || {
            for _ in 0..istek_sayisi {
                let Ok((mut c, _)) = ln.accept() else { break };
                let mut buf = [0u8; 2048];
                if c.read(&mut buf).unwrap_or(0) == 0 {
                    continue; // yalnız TCP yoklaması: istek değil, gecikmesi seans sorusunun 10 sn'lik bütçesini yemesin
                }
                std::thread::sleep(gecikme);
                let _ = c.write_all(
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        govde.len()
                    )
                    .as_bytes(),
                );
                let _ = c.write_all(govde.as_bytes());
                let _ = c.flush();
            }
        });
        (port, h)
    }

    /// LN L6 · İG-8.21 (ÖLÇÜLDÜ — ayrı süreç GERÇEK backend, süreç içi Python yükünde sağlık > 2 sn): 2 sn'lik kimlik yoklamasına
    /// yanıt vermeyen ama TCP kabul eden backend "yok" SAYILMAZ — seans cömert bütçeyle sorulur, seans sürüyorsa güncelleme
    /// ERTELENİR. Önce: yoklama düşer → kapı "backend yok" der → sessiz güncelleme süren tedaviyi keserdi.
    #[test]
    fn KRITIK_L6_yuk_altinda_YANITSIZ_backend_YOK_sayilmaz_seans_sorulur() {
        let (port, h) = sahte_yavas_backend(
            r#"{"service":"PEMF-Vet","status":"ok","sessionActive":true}"#,
            std::time::Duration::from_millis(2600),
            3,
        );
        let d = gecici_kok("yavas", port);
        let r = aktif_seans_kapisi_portla(&d, kapali_port());
        assert_eq!(
            r,
            Err(pemf_launcher_core::lang::t("rust.hata.guncellemeSeansSuruyor")),
            "yük altındaki backend 'yok' sayıldı — güncelleme süren seansı keser"
        );
        drop(h);
        let _ = std::fs::remove_dir_all(&d);
    }

    /// LN L6 KARŞIT: `backend.port` KESİN ölü porta işaret ediyor ve varsayılan port da boş → kapı GEÇER (ilk kurulum / kapalı
    /// backend güncellemeyi kilitlemez) ve hızlıdır (10 sn'lik seans bütçesi beklenmez).
    #[test]
    fn KRITIK_L6_kesin_olu_backend_GECER_hizli() {
        let d = gecici_kok("olu", kapali_port());
        let t0 = std::time::Instant::now();
        assert!(aktif_seans_kapisi_portla(&d, kapali_port()).is_ok(), "kesin ölü backend güncellemeyi engelledi");
        // Windows'ta kapalı loopback porta bağlanma ~2 sn'de düşer (RST sonrası SYN yeniden denemesi; ÖLÇÜLDÜ ~4,5 sn = iki yoklama,
        // HEAD'le aynı). Sınır: 10 sn'lik seans bütçesi BEKLENMEZ.
        assert!(t0.elapsed() < std::time::Duration::from_secs(8), "ölü backend'de kapı seans bütçesini bekledi: {:?}", t0.elapsed());
        let _ = std::fs::remove_dir_all(&d);
    }

    fn gecici_kok(ad: &str, port: u16) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("pemf_kapi_{}_{}_{}", ad, std::process::id(), port));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("backend.port"), port.to_string()).unwrap();
        d
    }

    /// ⚠️ Bu test `#[cfg(windows)]` TAŞIMAZ — kapının HER platformda derlendiğinin kanıtı budur.
    /// Fonksiyon yeniden Windows'a özel işaretlenirse mac/Linux derlemesi bu testte KIRILIR.
    #[test]
    fn seans_suruyorsa_guncelleme_ertelenir() {
        let (port, h) = sahte_backend(
            r#"{"service":"PEMF-Vet","status":"ok","sessionActive":true}"#, 4);
        let d = gecici_kok("aktif", port);

        let r = aktif_seans_kapisi_portla(&d, kapali_port());
        assert!(r.is_err(), "seans surerken guncelleme gecti — tedavi yarida kesilir");
        assert!(r.unwrap_err().contains("seans"), "mesaj sebebi soylemiyor");

        drop(h);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn seans_yoksa_guncelleme_gecer() {
        let (port, h) = sahte_backend(
            r#"{"service":"PEMF-Vet","status":"ok","sessionActive":false}"#, 4);
        let d = gecici_kok("bos", port);

        assert!(aktif_seans_kapisi_portla(&d, kapali_port()).is_ok(), "seans yokken guncelleme engellendi");

        drop(h);
        let _ = std::fs::remove_dir_all(&d);
    }

    /// BİLİNMİYOR ≠ "seans yok". Otomatik güncelleme kullanıcı istemeden çalışır; ertelemek bedava,
    /// süren bir tedaviyi kesmek değil.
    ///
    /// ⚠️ Bu testin kurulumu bilinçlidir: backend probe'a sağlıklı cevap verir (yani AYAKTADIR), ama
    /// seans durumu okunabilir bir değer olarak gelmez. (Eskiden TAMAMEN yanıtsız backend bu kapıya
    /// hiç ulaşmıyordu — probe düşer, kapı "backend yok" der geçerdi; LN L6 · İG-8.21 ile kapandı,
    /// bkz. `KRITIK_L6_…`.)
    /// Sağlıklı-ama-okunamaz durumu deterministik modellemek için `sessionActive` alanını bool
    /// DIŞI bir tiple döndürüyoruz (zaman aşımı beklemek testi 12 sn yavaşlatırdı).
    #[test]
    fn seans_durumu_okunamazsa_guncelleme_ertelenir() {
        use std::io::{Read, Write};
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let h = std::thread::spawn(move || {
            // 1. istek: probe → geçerli PEMF-Vet yanıtı (backend AYAKTA).
            // Sonraki istekler: sessionActive bool DEĞİL → "BİLİNMİYOR".
            let mut ilk = true;
            for _ in 0..4 {
                let Ok((mut c, _)) = ln.accept() else { break };
                let mut buf = [0u8; 2048];
                let _ = c.read(&mut buf);
                let govde = if ilk {
                    r#"{"service":"PEMF-Vet","status":"ok"}"#
                } else {
                    r#"{"service":"PEMF-Vet","status":"ok","sessionActive":"belki"}"#
                };
                ilk = false;
                let _ = c.write_all(
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        govde.len()
                    )
                    .as_bytes(),
                );
                let _ = c.write_all(govde.as_bytes());
                let _ = c.flush();
            }
        });
        let d = gecici_kok("okunamaz", port);

        let r = aktif_seans_kapisi_portla(&d, kapali_port());
        assert!(
            r.is_err(),
            "BILINMIYOR 'seans yok' sayildi — sessiz guncelleme suren tedaviyi keser"
        );

        drop(h);
        let _ = std::fs::remove_dir_all(&d);
    }

    // ── ARKA PLAN İNDİRME İLERLEMESİ (2026-08-16, sahip isteği: yüzdelik real-time bar) ──
    // Bu iki kural kaynak-regex testiyle AYIRT EDİLEMİYORDU (mutasyon turu gösterdi); burada
    // davranışsal olarak kilitleniyor. İkisi de doğrudan kullanıcıya yansır.

    fn ilerleme(done: u64, total: u64) -> flow::Progress {
        flow::Progress::Downloading { what: "app".into(), done, total }
    }

    fn okunan(store: &Arc<Mutex<Option<serde_json::Value>>>) -> Option<(u64, u64)> {
        store.lock().unwrap().as_ref().map(|v| {
            (v["done"].as_u64().unwrap_or(0), v["total"].as_u64().unwrap_or(0))
        })
    }

    /// 🔴 SON PARÇA HER ZAMAN yazılmalı — yoksa bar %99'da ASILI kalır ve kullanıcı
    /// indirmenin bittiğini göremez.
    #[test]
    fn son_parca_throttle_a_TAKILMAZ() {
        let store: Arc<Mutex<Option<serde_json::Value>>> = Arc::new(Mutex::new(None));
        // Throttle'ı çok uzun tut: son parça dışındaki her şey elenmeli.
        let mut yaz = snapshot_yazici(store.clone(), 60_000);

        yaz(ilerleme(10, 100)); // ilk olay her zaman yazılır
        assert_eq!(okunan(&store), Some((10, 100)));

        yaz(ilerleme(50, 100)); // throttle → YAZILMAMALI
        assert_eq!(okunan(&store), Some((10, 100)), "throttle calismiyor");

        yaz(ilerleme(100, 100)); // SON PARÇA → throttle'a RAĞMEN yazılmalı
        assert_eq!(
            okunan(&store),
            Some((100, 100)),
            "son parca throttle'a takildi -> bar %99'da asili kalir"
        );
    }

    /// İlerleme gerçekten store'a AKMALI (yazıcı sessizce hiçbir şey yapmamalı).
    #[test]
    fn ilerleme_store_a_gercekten_yazilir() {
        let store: Arc<Mutex<Option<serde_json::Value>>> = Arc::new(Mutex::new(None));
        let mut yaz = snapshot_yazici(store.clone(), 0);
        assert!(store.lock().unwrap().is_none(), "baslangicta bos olmali");

        yaz(flow::Progress::Verifying { what: "deps".into() });
        let v = store.lock().unwrap().clone().expect("faz olayi yazilmadi");
        assert_eq!(v["step"], "verifying");
        assert_eq!(v["what"], "deps");

        yaz(ilerleme(7, 9));
        assert_eq!(okunan(&store), Some((7, 9)), "indirme olayi yazilmadi");
    }

    /// BG97: plan ekrana ADIM olarak gitmez (önceki görüntü kalır), sonraki görüntüler toplamı taşır.
    #[test]
    fn KRITIK_BG97_goruntu_toplam_yuzdeyi_tasir_plan_adim_degildir() {
        let store: Arc<Mutex<Option<serde_json::Value>>> = Arc::new(Mutex::new(None));
        let mut yaz = snapshot_yazici(store.clone(), 0);
        let parca = |what: &str, size, done| pemf_launcher_core::overall_progress::PlanItem { what: what.into(), size, done };
        yaz(flow::Progress::Plan { packages: vec![parca("deps", 300, 300), parca("app", 100, 0)] });
        assert!(store.lock().unwrap().is_none(), "plan olayı görüntüyü ezdi");
        yaz(ilerleme(50, 100));
        let v = store.lock().unwrap().clone().unwrap();
        assert_eq!((v["overall_done"].as_u64(), v["overall_total"].as_u64(), v["no"].as_u64()), (Some(350), Some(400), Some(2)), "{v}");
    }

    /// `total = 0` (Content-Length yok): son-parça kuralı yanlışlıkla tetiklenmemeli,
    /// ama olaylar yine de akmalı — UI orada belirsiz bar gösterir.
    #[test]
    fn toplam_bilinmiyorken_de_akar() {
        let store: Arc<Mutex<Option<serde_json::Value>>> = Arc::new(Mutex::new(None));
        let mut yaz = snapshot_yazici(store.clone(), 0);
        yaz(ilerleme(0, 0));
        assert_eq!(okunan(&store), Some((0, 0)));
        yaz(ilerleme(4096, 0));
        assert_eq!(okunan(&store), Some((4096, 0)));
    }

    /// LN L3 · Y82: backend STM32 firmware'i YAKARKEN otomatik güncelleme (self-update / runtime) ERTELENİR — self-update'in NSIS
    /// kancası ve runtime güncellemesi backend'i öldürür, yakma yarıda kalırdı. KARŞIT: yakma yoksa geçer.
    #[test]
    fn KRITIK_L3_yakma_surerken_guncelleme_ERTELENIR() {
        let (port, h) = sahte_backend(r#"{"service":"PEMF-Vet","sessionActive":false,"firmwareGuncelleme":{"yakiliyor":true}}"#, 4);
        let d = gecici_kok("yakma", port);
        let r = aktif_seans_kapisi_portla(&d, kapali_port());
        assert_eq!(r, Err(pemf_launcher_core::lang::t("rust.hata.guncellemeYakmaSuruyor")), "yakma sürerken güncelleme ertelenmedi");
        drop(h);
        let _ = std::fs::remove_dir_all(&d);
        let (port2, h2) = sahte_backend(r#"{"service":"PEMF-Vet","sessionActive":false,"firmwareGuncelleme":{"yakiliyor":false}}"#, 4);
        let d2 = gecici_kok("yakmayok", port2);
        assert!(aktif_seans_kapisi_portla(&d2, kapali_port()).is_ok(), "yakma yokken güncelleme engellendi");
        drop(h2);
        let _ = std::fs::remove_dir_all(&d2);
    }

    /// KRİTİK (KP-7 A1 · LN L3 / Y82): kimlik + seans yanıtı geldikten SONRA yakma yoklaması YANITSIZ kalırsa güncelleme ERTELENİR —
    /// "bilinmiyor" seans kuralıyla aynı (fail-safe). Sahte backend TAM İKİ isteği (kimlik, seans) yanıtlayıp dinleyiciyi kapatır; iki
    /// isteğin de alındığı (ret seans kolundan DEĞİL, yakma kolundan geldiği) sunucu iş parçacığının bitmesiyle kanıtlanır.
    #[test]
    fn KRITIK_KP7_A1_yakma_yoklamasi_YANITSIZ_ise_guncelleme_ERTELENIR() {
        let (port, h) = sahte_backend(r#"{"service":"PEMF-Vet","status":"ok","sessionActive":false}"#, 2);
        let d = gecici_kok("yakmayanitsiz", port);
        let r = aktif_seans_kapisi_portla(&d, kapali_port());
        assert_eq!(
            r,
            Err(pemf_launcher_core::lang::t("rust.hata.guncellemeBackendYanitsiz")),
            "yakma yoklaması yanıtsızken güncelleme ertelenmedi"
        );
        let iki_istek = (0..300).any(|_| h.is_finished() || {
            std::thread::sleep(std::time::Duration::from_millis(10));
            false
        });
        assert!(iki_istek, "sahte backend kimlik + seans isteklerini almadı — ret yakma kolundan gelmiyor");
        drop(h);
        let _ = std::fs::remove_dir_all(&d);
    }

    /// Backend hiç çalışmıyorsa kapı engel OLMAMALI (ilk kurulum / temiz makine).
    #[test]
    fn backend_yoksa_kapi_engellemez() {
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        drop(ln);
        let d = gecici_kok("yok", port);

        assert!(aktif_seans_kapisi_portla(&d, kapali_port()).is_ok(), "backend yokken guncelleme engellendi");

        let _ = std::fs::remove_dir_all(&d);
    }
    /// [L adım 3 / launcher-2] Pencere boyutu monitör çalışma alanına sığmalı.
    /// ÖLÇÜLEN: 1366×768 @%150 → mantıksal 911×480. Sabit 880×600 pencere + 700×540 asgari
    /// boyut ile pencere ekrandan taşıyor ve KÜÇÜLTÜLEMİYORDU (asgari 540 > 480).
    #[test]
    fn ana_pencere_calisma_alanina_sigar() {
        // 1366×768 @%150 maximize
        let ((w, h), (mw, mh)) = ana_pencere_boyutu(911.0, 480.0);
        assert!(h <= 480.0, "pencere yüksekliği çalışma alanını aşıyor: {h}");
        assert!(mh <= h, "asgari yükseklik pencereden büyük → küçültülemez: {mh} > {h}");
        assert_eq!((w, h), (871.0, 440.0));
        assert_eq!((mw, mh), (700.0, 440.0));

        // 1366×768 @%125 → 1093×576
        let ((w2, h2), (_, mh2)) = ana_pencere_boyutu(1093.0, 576.0);
        assert_eq!((w2, h2), (880.0, 536.0));
        assert_eq!(mh2, 460.0);

        // Geniş ekran: tavan aşılmaz.
        let ((w3, h3), _) = ana_pencere_boyutu(2560.0, 1440.0);
        assert_eq!((w3, h3), (880.0, 600.0));

        // Çok küçük sanal ekran: taban altına inilmez.
        let ((w4, h4), (mw4, mh4)) = ana_pencere_boyutu(500.0, 300.0);
        assert_eq!((w4, h4), (640.0, 400.0));
        assert!(mw4 <= w4 && mh4 <= h4);
    }

    /// [matris-9] Kurulu uygulama penceresi masaüstü kırılma noktasını (900 px) hedefler.
    #[test]
    fn uygulama_penceresi_masaustu_kirilma_noktasini_korur() {
        let ((w, _), (mw, _)) = uygulama_pencere_boyutu(1920.0, 1080.0);
        assert!(w >= 900.0);
        assert_eq!(mw, 900.0, "asgari genişlik kabuğu telefon düzenine düşürmemeli");

        // Dar ekranda asgari genişlik pencereyi AŞMAZ (aksi hâlde küçültülemez).
        let ((w2, _), (mw2, _)) = uygulama_pencere_boyutu(800.0, 600.0);
        assert!(mw2 <= w2);
    }

    /// Profil kaldırma komutu (inceleme 2026-09-06): (1) açık "app" penceresi KAPATILIR — aksi
    /// hâlde SPA eski `?profiles=` listesiyle açık kalır ve kaldırılan profil seçilebilir kalır;
    /// (2) kapatma `stop_tracked_backend`ten SONRA gelir — `state.proc` orada atomik alınıp E-stop →
    /// kill tamamlanır, Destroyed kancası boş bulur (yarış yok); (3) ilerleme YAYINLANMAZ —
    /// `ilerleme_yazici` "extracting"i "Kuruluyor…" diye bastırır, kaldırma sırasında yanıltıcı.
    #[test]
    fn profil_kaldirma_komutu_pencereyi_stop_SONRASI_kapatir_ilerleme_yayinlamaz() {
        let soy = f5_yorumlari_soy(include_str!("main.rs"));
        // KP-6 D4: gövde `remove_profiles_ile`de; durdurma / pencere kapatma `KomutOrtami` bağında (üretim impl'i shell.rs) — sıra
        // davranışla da ölçülür (KRITIK_KP6_D4_remove_profiles_*).
        // concat!: aranan metin bu testin KENDİ dizgesinde geçmesin (KP-5 B1 kör çapa dersi).
        let i = soy.find(concat!("async fn remove_", "profiles_ile<O: KomutOrtami>(")).expect("remove_profiles komutu yok");
        let son = soy[i..].find("\nfn ").map(|j| i + j).unwrap_or(soy.len());
        let govde = &soy[i..son];
        let stop = govde.find("izlenen_backendi_durdur(").expect("remove_profiles E-stop+kill (stop_tracked_backend) çağırmıyor");
        let pencere = govde
            .find("uygulama_penceresini_kapat()")
            .expect("remove_profiles açık \"app\" penceresini kapatmıyor — kaldırılan profil arayüzde seçilebilir kalır");
        let kab = kabuk_soy();
        let ks = kab.find("fn uygulama_penceresini_kapat(").expect("pencere kapatma bağı yok");
        let kb = &kab[ks..ks + 200];
        let kw = kb.find("get_webview_window(\"app\")").expect("bağ \"app\" penceresini bulmuyor");
        let kapat = kb[kw..].find(".close()").expect("\"app\" penceresi bulunuyor ama close() yok");
        assert!(kapat < 200, "get_webview_window(\"app\") ile close() arası kopuk");
        let d = kab.find("fn izlenen_backendi_durdur(").expect("durdurma bağı yok");
        assert!(kab[d..d + 200].contains("stop_tracked_backend(state, root)"), "durdurma bağı E-stop + kill (stop_tracked_backend) çağırmıyor");
        let spawn = govde.find("spawn_blocking(").expect("remove_profiles spawn_blocking yok");
        assert!(stop < pencere, "pencere kapatma stop_tracked_backend'ten ÖNCE — Destroyed kancası ile yarış (E-stop sırası)");
        assert!(pencere < spawn, "pencere kapatma dosya silme başladıktan SONRA — eski profil listesi açık kalır");
        assert!(
            !govde.contains("snapshot_yazici(") && !govde.contains("ilerleme_yazici("),
            "remove_profiles ilerleme yayınlıyor — UI bunu 'Kuruluyor…/Installing…' diye gösterir (yanıltıcı)"
        );
    }

    /// GK (istem 41 A) · GÜNCELLEME ONAYI Y253 / Y254: seans engeli yoklamasının sözleşmesi — kapı açıksa `engel: false`; kapı reddederse
    /// (etkin seans / kart yazılımı yükleme / yanıtsız backend / görev çöktü) `engel: true` + kapının seçili dildeki iletisi (arayüz
    /// bekler ve EKRANDA söyler). Engeli `false`a çeviren bir değişiklik etkin seansta yeniden başlatmanın yolunu açar.
    #[test]
    fn KRITIK_GK_seans_engeli_JSON_kapi_reddinde_ENGEL_VAR() {
        let acik = guncelleme_engeli_json(Ok(()));
        assert_eq!(acik["engel"], serde_json::json!(false), "{acik}");
        let red = guncelleme_engeli_json(Err("SEANS-SURUYOR".to_string()));
        assert_eq!(red["engel"], serde_json::json!(true), "kapı reddi engel sayılmadı: {red}");
        assert_eq!(red["mesaj"], serde_json::json!("SEANS-SURUYOR"), "kapının iletisi arayüze taşınmıyor: {red}");
        let soy = kabuk_soy(); // KP-4 A1: çapa S kabuğunda (shell.rs)
        let g = &soy[soy.find(concat!("async fn guncelleme_", "engeli(")).expect("komut yok")..];
        let g = &g[..g.find("\n}\n").expect("gövde sonu")];
        assert!(g.contains("aktif_seans_kapisi(") && g.contains("guncelleme_engeli_json(Err("), "engel TEK kapıdan / fail-safe değil: {g}");
    }

    /// GK · Y253 "oto yeniden başlasın uygulama": katman güncellemesi HAZIR olunca açık uygulama penceresi yeni arayüzü yükler — oturum
    /// devrinden SONRA, `on_backend_ready`den ÖNCE. Kurucu önbelleği: doğrulanmış kurucu varsa yeniden inmez, yoksa (doğrulama
    /// düşerse) İNER — ve her durumda kurulumdan önce yeniden doğrulanır.
    #[test]
    fn KRITIK_GK_hazir_kolu_pencereyi_YENILER_kurucu_onbellegi_dogrulamaya_bagli() {
        let soy = f5_yorumlari_soy(include_str!("main.rs")).replace("\r\n", "\n");
        let k = &soy[soy.find(concat!("GuncellemeSonucu::Hazir(child, url, port) =", "> {")).expect("hazır kolu yok")..];
        let k = &k[..k.find("\n        }").expect("kol sonu")];
        // KP-6 D6: hazır kolu gövdede (`apply_runtime_update_ile`); devir / yenile / hazır `KomutOrtami` bağında (davranış: KRITIK_KP6_D6_*).
        let devir = k.find("oturumu_devret(").expect("oturum devri yok");
        let yenile = k.find("uygulama_penceresini_yenile(port)").expect("hazır kolunda pencere yenileme yok");
        let hazir = k.find("backend_hazir(").expect("on_backend_ready yok");
        assert!(devir < yenile && yenile < hazir, "sıra: oturum devri → pencere yenile → on_backend_ready olmalı");
        let s = &soy[soy.find(concat!("async fn apply_", "self_update_ile<O: KomutOrtami>(")).expect("apply_self_update yok")..];
        let kosul = s.find("if verify::verify_file(&dest2, &sha).is_err() {").expect("kurucu önbellek koşulu yok");
        let indir = s.find("kurucu_indir(&u, &dest2").expect("indirme yok"); // KP-6 D7: üretim bağı `net::download_to_file`
        let dogrula = s.find("on(flow::Progress::Verifying").expect("indirme sonrası doğrulama yok");
        assert!(kosul < indir && indir < dogrula, "kurucu yalnız doğrulama DÜŞERSE inmeli ve her durumda yeniden doğrulanmalı");
    }

    // ==== KP-3 B2 (istem 38 / 41 C): main.rs "T" sınıfı işlevlerin testleri — dosya sonuna (üstteki satırlar KAYMAZ) ====

    /// KP-3 B2 · `ps_b64`: PowerShell `-EncodedCommand` UTF-16LE + base64 kodlaması — Python `base64.b64encode(s.encode("utf-16-le"))` ile
    /// birebir (1 / 2 / 3 karakterlik dolgu kolları + Türkçe / BMP dışı olmayan çok baytlı karakter). Yanlış kodlama yükseltilmiş betiği
    /// sessizce bozar (UAC penceresi açılır ama komut çalışmaz).
    #[test]
    fn kp3_b2_ps_b64_UTF16LE_base64_python_ile_BIREBIR() {
        for (girdi, beklenen) in [
            ("a", "YQA="),
            ("ab", "YQBiAA=="),
            ("abc", "YQBiAGMA"),
            ("Get-Date", "RwBlAHQALQBEAGEAdABlAA=="),
            ("şİ€", "XwEwAawg"),
            // alfabenin son iki karakteri (`+` = 62, `/` = 63) — ilk turda hiçbir vektör üretmiyordu, alfabe mutantı YAŞADI
            ("ûÿ", "+wD/AA=="),
            ("ÿû", "/wD7AA=="),
            ("", ""),
        ] {
            assert_eq!(ps_b64(girdi), beklenen, "girdi {girdi:?}");
        }
    }

    /// KP-3 B2 · `uygulama_url`: çekirdeğin profil URL'si + önbellek kırıcı (`_=<ms>`) — WebView2 eski index.html'i önbellekten
    /// yüklemesin. Kırıcı GERÇEK zaman damgası taşır (iki çağrı arası azalmaz) ve kurulu profiller URL'ye girer.
    #[test]
    fn kp3_b2_uygulama_url_profil_listesi_ve_ZAMAN_DAMGALI_onbellek_kirici() {
        let kurulu = vec!["vet".to_string(), "home".to_string()];
        let taban = flow::uygulama_url(8123, &kurulu);
        let once = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis();
        let u = uygulama_url(8123, &kurulu);
        let sonra = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis();
        assert!(u.starts_with(&taban), "çekirdek URL'si korunmadı: {u} / {taban}");
        assert!(u.contains("8123") && u.contains("vet") && u.contains("home"), "{u}");
        let ts: u128 = u.rsplit("_=").next().and_then(|x| x.parse().ok()).unwrap_or_else(|| panic!("önbellek kırıcı yok: {u}"));
        assert!(once <= ts && ts <= sonra, "kırıcı gerçek zaman değil: {ts} ∉ [{once}, {sonra}]");
    }

    /// KP-3 B2 · `unix_simdi_s`: saniye cinsinden duvar saati (onay kaydının yaşı buna göre ölçülür — milisaniye ya da 0 dönerse
    /// 7 günlük sınır anlamsızlaşır).
    #[test]
    fn kp3_b2_unix_simdi_s_SANIYE_ve_GERCEK_zaman() {
        let a = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs();
        let s = unix_simdi_s();
        let b = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs();
        assert!(a <= s && s <= b, "{s} ∉ [{a}, {b}] (saniye değil ya da sabit)");
    }

    /// KP-3 B2 · `ortam_ozeti`: arayüzün açılış ekranı kararı (kurulu mu / profiller / yarım kurulum) KÖKTEN okunur — sahte kökle,
    /// gerçek kuruluma dokunmadan. Kurulu olmayan kökte "kurulu" DENMEZ (yoksa Başlat anlaşılmaz hatayla düşer).
    #[test]
    fn kp3_b2_ortam_ozeti_KOKTEN_okur_kurulu_degilse_kurulu_DEMEZ() {
        // app crate'inde `tempfile` yok (yeni bağımlılık EKLENMEZ) → süreç + zaman damgalı geçici dizin; KP-4: `Drop` ile silinir
        // (eskiden yalnız doğrulamalar geçerse siliniyordu — düşen koşu TEMP'te `kp3_ortam_ozeti_*` bırakıyordu).
        let gecici = GeciciKok::yeni("kp3_ortam_ozeti");
        let kok = gecici.0.clone();
        std::fs::create_dir_all(&kok).unwrap();
        let e = ortam_ozeti(&kok);
        assert!(!e.already_installed, "boş kök kurulu sayıldı");
        assert!(e.installed_profiles.is_empty() && e.pending_profiles.is_empty());
        assert_eq!(e.install_root, kok.to_string_lossy());
        assert_eq!(e.launcher_version, env!("CARGO_PKG_VERSION"));
        assert_eq!(e.platform, platform::current());
        install::add_installed_profiles(&kok, &["vet".to_string()]);
        let e2 = ortam_ozeti(&kok);
        assert_eq!(e2.installed_profiles, vec!["vet".to_string()], "kurulu profil kaydı okunmadı");
        assert!(!e2.already_installed, "yalnız profil kaydı varken (exe / frontend yok) kurulu sayıldı");
    }

    /// KP-4 (KP4-LISTESI ilk iş): testlerin geçici kökü — `Drop`'ta silinir (doğrulama düşse / panik olsa da TEMP'te kalmaz).
    struct GeciciKok(std::path::PathBuf);
    impl GeciciKok {
        fn yeni(onek: &str) -> Self {
            let ns = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
            GeciciKok(std::env::temp_dir().join(format!("{onek}_{}_{ns}", std::process::id())))
        }
    }
    impl Drop for GeciciKok {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn KRITIK_KP4_gecici_kok_PANIKTE_de_silinir() {
        let yol = std::sync::Mutex::new(None);
        let sonuc = std::panic::catch_unwind(|| {
            let g = GeciciKok::yeni("kp4_drop_sinama");
            std::fs::create_dir_all(g.0.join("alt")).unwrap();
            std::fs::write(g.0.join("alt").join("x.txt"), b"x").unwrap();
            *yol.lock().unwrap() = Some(g.0.clone());
            panic!("doğrulama düştü (kasıtlı)");
        });
        assert!(sonuc.is_err(), "kasıtlı panik yakalanmadı");
        let yol = yol.lock().unwrap().clone().expect("geçici kök kurulmadı");
        assert!(!yol.exists(), "panikte geçici kök TEMP'te kaldı: {}", yol.display());
    }

    // ═══ KP-4 A2c (Y257 a) · kök-enjeksiyonlu gövdeler — SAHTE kök (GeciciKok), ağ / gerçek kurulum / gerçek ortam YOK ═══
    const A2C_SHA: &str = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";
    const A2C_KAYNAK: &str = "https://github.com/mert61-python/pemf-update/releases/download/client-app-v1.8.0";

    fn a2c_manifest(launcher_surumu: &str, rollout: u32) -> String {
        let plat = platform::current();
        format!(
            r#"{{"schema":2,"version":"1.9.60",
                "runtimes":{{"{plat}":{{"url":"{A2C_KAYNAK}/base.zip","sha256":"{A2C_SHA}","size":5}}}},
                "models":{{"vet":{{"url":"{A2C_KAYNAK}/vet.zip","sha256":"{A2C_SHA}","size":3}},
                           "home":{{"url":"{A2C_KAYNAK}/home.zip","sha256":"{A2C_SHA}","size":2}}}},
                "launcher":{{"version":"{launcher_surumu}","installer_url":"{A2C_KAYNAK}/PEMFVetClient-setup.exe",
                             "sha256":"{A2C_SHA}","size":10,"rollout":{rollout}}}}}"#
        )
    }

    fn kurulu_agac(kok: &std::path::Path, ad: &str) {
        let b = kok.join(ad).join("PEMF_Backend");
        std::fs::create_dir_all(b.join("_internal").join("frontend").join("dist")).unwrap();
        std::fs::write(b.join(platform::backend_exe_name()), b"exe").unwrap();
        std::fs::write(b.join("_internal").join("frontend").join("dist").join("index.html"), b"<html>").unwrap();
    }

    #[test]
    fn KRITIK_KP4_A2c_ortam_algila_YARIM_TAKASI_kurtarir_sonra_KURULU_der() {
        let g = GeciciKok::yeni("kp4_a2c_ortam");
        std::fs::create_dir_all(&g.0).unwrap();
        let e = ortam_algila(&g.0);
        assert!(!e.already_installed && e.installed_profiles.is_empty(), "boş kök kurulu sayıldı");
        // Güncellemenin iki rename'i arasında kesinti: `runtime` yok, sağlam `runtime.old` var → kurtarılır, KURULU görünür.
        kurulu_agac(&g.0, "runtime.old");
        let e = ortam_algila(&g.0);
        assert!(e.already_installed, "yarım takas kurtarılmadı → çalışan kurulum 'kurulu değil' göründü");
        assert!(install::runtime_dir(&g.0).is_dir() && !install::runtime_old_dir(&g.0).exists());
    }

    #[test]
    fn KRITIK_KP4_A2c_profiller_MANIFESTTEN_platform_ve_baslatici_guncellemesi_rollout_kapili() {
        let g = GeciciKok::yeni("kp4_a2c_profil");
        std::fs::create_dir_all(&g.0).unwrap();
        let ham = a2c_manifest("99.0.0", 100);
        let j = profilleri_getir(|| Ok(ham.clone()), &g.0).unwrap();
        assert_eq!(j["profiles"], serde_json::json!(["home", "vet"]), "profiller sıralı listelenmedi");
        assert_eq!(j["platform_supported"], serde_json::json!(true));
        assert_eq!(j["current_launcher"], serde_json::json!(env!("CARGO_PKG_VERSION")));
        assert_eq!(j["raw"], serde_json::json!(ham), "manifest metni arayüze taşınmadı");
        assert_eq!(j["update"]["version"], serde_json::json!("99.0.0"));
        assert_eq!(j["update"]["auto"], serde_json::json!(true), "rollout %100 + deneme yokken otomatik değil");
        assert_eq!(j["update"]["rollout_bekliyor"], serde_json::json!(false));
        // rollout 0 → yayın DURDURULDU: bildirim kalır, sessiz kurulum yok
        let j = profilleri_getir(|| Ok(a2c_manifest("99.0.0", 0)), &g.0).unwrap();
        assert_eq!((j["update"]["auto"].clone(), j["update"]["rollout_bekliyor"].clone()), (serde_json::json!(false), serde_json::json!(true)));
        // deneme sınırı dolmuş hedef otomatik kurulmaz
        for _ in 0..10 {
            install::record_selfupdate_attempt(&g.0, "99.0.0");
        }
        let j = profilleri_getir(|| Ok(a2c_manifest("99.0.0", 100)), &g.0).unwrap();
        assert_eq!(j["update"]["auto"], serde_json::json!(false), "deneme sınırı dolu hedef yine otomatik");
        // kendi sürümüne ULAŞILMIŞ deneme kaydı temizlenir; eşit sürümde güncelleme YOK
        install::record_selfupdate_attempt(&g.0, env!("CARGO_PKG_VERSION"));
        let j = profilleri_getir(|| Ok(a2c_manifest(env!("CARGO_PKG_VERSION"), 100)), &g.0).unwrap();
        assert!(j["update"].is_null(), "eşit sürüm güncelleme sayıldı");
        assert_eq!(install::read_selfupdate_attempt(&g.0), None, "ulaşılan hedefin deneme kaydı temizlenmedi");
    }

    #[test]
    fn KRITIK_KP4_A2c_profiller_cekim_ve_bozuk_manifest_HATASI_arayuze_doner() {
        let g = GeciciKok::yeni("kp4_a2c_profil_hata");
        let e = profilleri_getir(|| Err(net::NetError::Dns("dns".into())), &g.0).unwrap_err();
        assert!(!e.is_empty());
        assert!(profilleri_getir(|| Ok("{bozuk".to_string()), &g.0).is_err(), "bozuk manifest kabul edildi");
        assert!(!g.0.exists(), "hata yolunda köke yazıldı");
    }

    #[test]
    fn KRITIK_KP4_A2c_guncelleme_plani_ve_ozeti_KOKTEN_bozuk_manifest_HATA() {
        let g = GeciciKok::yeni("kp4_a2c_plan");
        std::fs::create_dir_all(&g.0).unwrap();
        let ham = a2c_manifest("99.0.0", 100);
        let plan = check_runtime_update_ile(&g.0, ham.clone()).unwrap();
        for k in ["needed", "cached", "recall", "otomatik_durduruldu"] {
            assert!(plan.get(k).is_some(), "plan JSON'unda {k} yok: {plan}");
        }
        assert!(check_runtime_update_ile(&g.0, "{bozuk".into()).is_err());
        let oz = guncelleme_ozeti_ile(&g.0, ham.clone(), 1_000).unwrap();
        assert!(oz.get("karar").is_some() && oz.get("zorunlu").is_some(), "özet JSON'u eksik: {oz}");
        assert!(guncelleme_ozeti_ile(&g.0, "{bozuk".into(), 1_000).is_err());
    }

    #[test]
    fn KRITIK_KP4_A2c_onay_kaydi_SIMDI_ile_yazilir_BAYAT_onay_ozette_TEMIZLENIR() {
        let g = GeciciKok::yeni("kp4_a2c_onay");
        std::fs::create_dir_all(&g.0).unwrap();
        let ham = a2c_manifest("99.0.0", 100);
        onay_kaydet_ile(&g.0, &ham, Some("99.0.0"), 5_000).unwrap();
        let k = update_approval::oku(&g.0).expect("onay kaydı yazılmadı");
        assert_eq!((k.launcher_hedefi.as_deref(), k.zaman), (Some("99.0.0"), 5_000));
        // Haftalar sonra özet: yaşı geçmiş onay habersiz kuruluma dönüşmez — kayıt SİLİNİR
        let _ = guncelleme_ozeti_ile(&g.0, ham.clone(), 5_000 + 365 * 24 * 3600).unwrap();
        assert!(update_approval::oku(&g.0).is_none(), "bayat onay kaydı temizlenmedi");
        // Taze onay korunur
        onay_kaydet_ile(&g.0, &ham, None, 9_000).unwrap();
        let _ = guncelleme_ozeti_ile(&g.0, ham.clone(), 9_001).unwrap();
        assert!(update_approval::oku(&g.0).is_some(), "taze onay silindi");
        assert!(onay_kaydet_ile(&g.0, "{bozuk", None, 1).is_err());
        // Kök yazılamaz (dosya) → hata arayüze döner
        let dosya = g.0.join("kok_dosya");
        std::fs::write(&dosya, b"x").unwrap();
        assert!(onay_kaydet_ile(&dosya, &ham, None, 1).is_err(), "yazılamayan onay başarılı sayıldı");
    }

    /// Yarım kurulumu bırak: kayıt HER iki kolda silinir. Manifest YOKSA yarım indirmelere dokunulmaz; manifest varsa GÜNCEL planın
    /// `.part`'ları korunur, plan DIŞINDAKİ (bayat) yarım indirmeler silinir (`install::clear_partials` koruma listesi).
    #[test]
    fn KRITIK_KP4_A2c_yarim_kurulum_IPTALI_kaydi_siler_bayat_yarim_indirmeyi_TEMIZLER() {
        let g = GeciciKok::yeni("kp4_a2c_iptal");
        std::fs::create_dir_all(&g.0).unwrap();
        let bayat = install::cache_dir(&g.0).join("eski.dddddddddddd.part");
        std::fs::create_dir_all(bayat.parent().unwrap()).unwrap();
        std::fs::write(&bayat, b"bayat").unwrap();
        install::write_pending(&g.0, &["vet".to_string()]);
        discard_pending_ile(&g.0, None).unwrap();
        assert!(install::read_pending(&g.0).is_empty(), "yarım kurulum kaydı silinmedi");
        assert!(bayat.exists(), "manifestsiz iptalde yarım indirme silindi");
        install::write_pending(&g.0, &["vet".to_string()]);
        discard_pending_ile(&g.0, Some(a2c_manifest("99.0.0", 100))).unwrap();
        assert!(install::read_pending(&g.0).is_empty(), "manifestli iptalde kayıt silinmedi");
        assert!(!bayat.exists(), "plan dışı (bayat) yarım indirme silinmedi");
    }

    #[test]
    fn KRITIK_KP4_A2c_kaldirma_veri_konumu_ENJEKTE_ortamdan_yedek_hedefi_KAYITTAN() {
        let ev = GeciciKok::yeni("kp4_a2c_ev");
        std::fs::create_dir_all(&ev.0).unwrap();
        let j = kaldirma_veri_konumu_ile(&ev.0, |_| None);
        let konum = j["konum"].as_str().unwrap().to_string();
        assert!(konum.starts_with(&*ev.0.to_string_lossy()) && konum.ends_with("PEMF_GUI"), "{konum}");
        assert!(j["diger"].as_array().unwrap().is_empty());
        assert_eq!(j["dis"], serde_json::json!([]), "olmayan dış kayıt yeri söylendi");
        let veri = ev.0.join("veri");
        std::fs::create_dir_all(&veri).unwrap();
        let kok = install::default_install_root(&ev.0);
        std::fs::create_dir_all(&kok).unwrap();
        // 2.4.5 #52: `veri_var` yalnız hasta dosyası diskteyse; boş veri klasörü "veri var" demek değildir
        let durum = || yedek_hedefi_durumu_ile(&ev.0, |_| None);
        assert_eq!(durum(), serde_json::json!({ "yol": null, "erisilebilir": false, "veri_var": false }));
        std::fs::create_dir_all(&konum).unwrap();
        assert_eq!(durum()["veri_var"], serde_json::json!(false), "boş klasör veri sayıldı");
        std::fs::write(std::path::Path::new(&konum).join("patients.db"), b"x").unwrap();
        assert_eq!(durum()["veri_var"], serde_json::json!(true));
        std::fs::remove_file(std::path::Path::new(&konum).join("patients.db")).unwrap();
        let eski = ev.0.join("ProgramData").join("PEMF_System").join("PEMF_GUI");
        std::fs::create_dir_all(&eski).unwrap();
        std::fs::write(eski.join("patients.db"), b"x").unwrap();
        install::veri_kokunu_kaydet(&kok, std::path::Path::new(&konum)).unwrap();
        let ortam = |k: &str| (k == "PROGRAMDATA").then(|| ev.0.join("ProgramData").to_string_lossy().into_owned());
        assert_eq!(yedek_hedefi_durumu_ile(&ev.0, ortam)["veri_var"], serde_json::json!(true), "öteki konumdaki kayıtlar görülmedi");
        std::fs::remove_file(install::veri_koku_yolu(&kok)).unwrap();
        install::backup_dir_yaz(&kok, &veri.to_string_lossy()).unwrap();
        let y = durum();
        assert_eq!((y["yol"].as_str(), y["erisilebilir"].as_bool()), (Some(&*veri.to_string_lossy()), Some(true)));
        // INC-C-35 (1)(b): arayüze giden biçim — tür + gerçek yol (klasörler kaldırma penceresi "Ayrıntı"sında)
        let raporlar = ev.0.join("PEMF Vet").join("Raporlar");
        std::fs::create_dir_all(&raporlar).unwrap();
        assert_eq!(
            kaldirma_veri_konumu_ile(&ev.0, |_| None)["dis"],
            serde_json::json!([
                { "tur": "rapor", "yol": raporlar.to_string_lossy() },
                { "tur": "yedek", "yol": veri.to_string_lossy() },
            ])
        );
        let dosya = ev.0.join("hedef_aslinda_dosya");
        std::fs::write(&dosya, b"x").unwrap();
        install::backup_dir_yaz(&kok, &dosya.to_string_lossy()).unwrap();
        assert_eq!(durum()["erisilebilir"], serde_json::json!(false), "yazılamayan hedef erişilebilir sayıldı");
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-5 B1 (sahip kararı 1, 11-11): güvenlik yolu metin çapaları (F5 / L3 / L6 / KI G1) ÖNCE aynı sıra iddiasını taşıyan DAVRANIŞ
    // testine çevrilir — eski çapa + bu test birlikte yeşil; enjeksiyon SONRA. GERÇEK `stop_backend_for_teardown`: sahte HTTP backend
    // (rastgele port; sözleşme yanıtları) + sahte SÜREÇ (bu test ikilisinin uyuyan kopyası). `kill_stray_backends` çekirdeğin
    // `test-kancasi` özelliğinde gerçek `taskkill` ÇALIŞTIRMAZ (çağrı + an kaydedilir) → sahibin kurulu backend'ine dokunulmaz.
    // ═════════════════════════════════════════════════════════════════════════════════════

    /// Sahte süreç: ortam işareti varsa uzun uyur (yoksa anında döner — normal koşuda iz bırakmaz). `#[ignore]`: yalnız çocuk koşar.
    #[test]
    #[ignore]
    fn kp5_b1_sahte_surec_uyur() {
        if std::env::var_os("PEMF_KP5_SAHTE_SUREC").is_some() {
            std::thread::sleep(std::time::Duration::from_secs(120));
        }
    }

    /// KP-5 B1 davranış testlerini sıraya sokar (gözlemci çekirdekte süreç geneli).
    static KP5_B1_KILIT: std::sync::Mutex<()> = std::sync::Mutex::new(());

    /// CY1 a2 (KP7_A1 kararsızlığı): sahte süreçlerin kimliğe bağlı izleri (PID → açık tutamaç). Tutamaç test süreci boyunca AÇIK
    /// kalır → öldürülen sahte sürecin PID'i paralel bir kısa çocuğa (KP6, aynı ikili adı) geçemez; "canlı mı" sonlanma sinyalinden okunur.
    #[cfg(windows)]
    static KP5_IZLER: Mutex<Vec<(u32, backend::test_kancasi::SurecIzi)>> = Mutex::new(Vec::new());

    #[cfg(windows)]
    fn kp5_izle(pid: u32) {
        let iz = backend::test_kancasi::SurecIzi::ac(pid).expect("sahte sürecin izi (tutamacı) açılamadı");
        KP5_IZLER.lock().unwrap_or_else(|e| e.into_inner()).push((pid, iz));
    }

    /// İZLENEN (`kp5_izle`) süreç çalışıyor VE `ad` adıyla listede — iz yoksa `false` (kimliği bilinmeyen PID "canlı" sayılmaz).
    #[cfg(windows)]
    fn kp5_cocuk_canli_mi(ad: &str, pid: u32) -> bool {
        let izler = KP5_IZLER.lock().unwrap_or_else(|e| e.into_inner());
        let calisiyor = izler.iter().find(|(p, _)| *p == pid).is_some_and(|(_, iz)| iz.calisiyor_mu());
        calisiyor && backend::surec_yollari(ad).iter().any(|(p, _)| *p == pid)
    }

    /// KRİTİK (CY1 a2 · KP7_A1 GitHub kararsızlığı): "sahte süreç canlı mı" KİMLİĞE bağlıdır, `(pid, ad)` eşleşmesine DEĞİL. Aynı test
    /// ikilisinden başlayan ama izlenmeyen bir süreç (ölen sahte sürecin PID'ini alan paralel KP6 kısa çocuğunun eşi) "canlı" SAYILMAZ;
    /// izlenen süreç öldürülüp beklendikten sonra — tutamaç hâlâ açıkken — "ölü"dür. Eski yüklem (yalnız Toolhelp) ilk iddiada KIRMIZI.
    #[cfg(windows)]
    #[test]
    fn KRITIK_CY1a2_IZLENMEYEN_ayni_adli_surec_CANLI_sayilmaz_izlenen_olunce_OLU() {
        use std::os::windows::process::CommandExt;
        let exe = std::env::current_exe().unwrap();
        let ad = exe.file_name().unwrap().to_string_lossy().to_string();
        let baslat = || {
            std::process::Command::new(&exe)
                .args(["tests::kp5_b1_sahte_surec_uyur", "--exact", "--ignored", "--test-threads=1", "-q"])
                .env("PEMF_KP5_SAHTE_SUREC", "1")
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
                .spawn()
                .expect("sahte süreç başlamadı")
        };
        let mut yabanci = baslat();
        let yabanci_pid = yabanci.id();
        assert!(backend::surec_yollari(&ad).iter().any(|(p, _)| *p == yabanci_pid), "senaryo: aynı adlı süreç listede değil");
        let yabanci_canli = kp5_cocuk_canli_mi(&ad, yabanci_pid);
        let _ = yabanci.kill();
        let _ = yabanci.wait();
        assert!(!yabanci_canli, "kimliği İZLENMEYEN aynı adlı süreç 'canlı' sayıldı (PID yeniden kullanımında ölü süreç canlı görünür)");
        let mut izlenen = baslat();
        let pid = izlenen.id();
        kp5_izle(pid);
        let iz = backend::test_kancasi::SurecIzi::ac(pid).expect("izlenen sürecin ikinci izi açılamadı");
        assert!(kp5_cocuk_canli_mi(&ad, pid), "izlenen sahte süreç canlıyken 'ölü' göründü");
        let _ = izlenen.kill();
        let _ = izlenen.wait();
        assert!(!iz.calisiyor_mu(), "öldürülüp beklenen sürecin izi 'çalışıyor' dedi (sonlanma sinyali okunmuyor)");
        assert!(!kp5_cocuk_canli_mi(&ad, pid), "öldürülüp beklenen süreç 'canlı' göründü (tutamaç açık)");
        // İzin kendisi: açılamayan PID → iz YOK (PID 0 = Sistem Boşta, açılamaz) · çalışan süreç çalışıyor · bırakılınca tutamaç kapanır (Drop).
        assert!(backend::test_kancasi::SurecIzi::ac(0).is_none(), "açılamayan PID için iz döndü");
        let kendi = backend::test_kancasi::SurecIzi::ac(std::process::id()).expect("test sürecinin izi açılamadı");
        assert!(kendi.calisiyor_mu(), "çalışan test süreci 'ölü' göründü");
        drop(kendi);
    }

    type Kp5Kayit = Arc<Mutex<Vec<(String, String, std::time::Instant, bool)>>>;

    /// Sahte backend: çocuk süreç CANLIYKEN istekleri yanıtlar ve (yöntem, yol, an, çocuk canlı mı) kaydeder; çocuk ölünce dinleyiciyi
    /// KAPATIR (gerçek ölü backend gibi: bağlantı reddi → port dosyası temizlenebilir).
    #[cfg(windows)]
    fn kp5_sahte_backend(ln: std::net::TcpListener, ad: String, pid: u32, kayit: Kp5Kayit) -> std::thread::JoinHandle<()> {
        kp5_sahte_backend_ile(ln, move || kp5_cocuk_canli_mi(&ad, pid), kayit)
    }

    /// `kp5_sahte_backend`in gövdesi — "backend canlı mı" yüklemi ENJEKTE (izlenen: çocuk süreç · orphan: test bayrağı).
    fn kp5_sahte_backend_ile(
        ln: std::net::TcpListener,
        canli_mi: impl Fn() -> bool + Send + 'static,
        kayit: Kp5Kayit,
    ) -> std::thread::JoinHandle<()> {
        kp7_sahte_backend_oturumlu(ln, canli_mi, kayit, "{}")
    }

    /// İsteğin bir parçasını okur; başlık + `Content-Length` kadar gövde henüz gelmediyse `true`. ureq ikisini AYRI yazabilir: tek `read`
    /// gövdeyi kaçırır, sunucu yanıtlayıp kapatınca istemci bağlantı sıfırlaması görür ve ACİL DURDUR yedeğine düşer (çekirdekteki
    /// `tam_istegi_oku` ile aynı neden; dolu makinede bir kez kırmızı görüldü, 30-12).
    fn kp5_istek_surer(c: &mut std::net::TcpStream, al: &mut Vec<u8>) -> bool {
        let mut buf = [0u8; 8192];
        let n = std::io::Read::read(c, &mut buf).unwrap_or(0);
        al.extend_from_slice(&buf[..n]);
        let metin = String::from_utf8_lossy(al).to_ascii_lowercase();
        let uzunluk = metin.split("content-length:").nth(1).and_then(|k| k.lines().next()).and_then(|k| k.trim().parse().ok()).unwrap_or(0);
        n > 0 && metin.split_once("\r\n\r\n").map(|(_, govde)| govde.len() < uzunluk).unwrap_or(true)
    }

    #[test]
    fn kp5_istek_surer_AYRI_yazilan_govdeyi_BEKLER_bos_baglantida_biter() {
        use std::io::Write;
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let adres = l.local_addr().unwrap();
        let oku = |parcalar: &'static [&'static str]| {
            // Yan yana koşan testlerin port yoklaması buraya boş bağlantı açabilir (2.4.5 #Z6: yük altında bir kez kırmızı) → yalnız bizimki okunur.
            drop(std::net::TcpStream::connect(adres).unwrap());
            let mut giden = std::net::TcpStream::connect(adres).unwrap();
            let bizim = giden.local_addr().unwrap();
            let istemci = std::thread::spawn(move || {
                for p in parcalar {
                    giden.write_all(p.as_bytes()).unwrap();
                    std::thread::sleep(std::time::Duration::from_millis(150));
                }
            });
            let mut c = std::iter::repeat_with(|| l.accept().unwrap()).find(|(_, kim)| *kim == bizim).unwrap().0;
            let mut al = Vec::new();
            while kp5_istek_surer(&mut c, &mut al) {}
            istemci.join().unwrap();
            String::from_utf8(al).unwrap()
        };
        assert_eq!(oku(&["POST /x HTTP/1.1\r\nContent-Le", "ngth: 5\r\n\r\n", "govde"]), "POST /x HTTP/1.1\r\nContent-Length: 5\r\n\r\ngovde");
        assert_eq!(oku(&["GET /y HTTP/1.1\r\n\r\n"]), "GET /y HTTP/1.1\r\n\r\n");
        assert_eq!(oku(&[]), "");
    }

    /// KP-7 A: `kp5_sahte_backend_ile` + son oturum çekiminin (`/api/auth/desktop-session`) yanıt gövdesi ENJEKTE (söküm belleği bağı).
    fn kp7_sahte_backend_oturumlu(
        ln: std::net::TcpListener,
        canli_mi: impl Fn() -> bool + Send + 'static,
        kayit: Kp5Kayit,
        oturum_govdesi: &'static str,
    ) -> std::thread::JoinHandle<()> {
        use std::io::Write;
        ln.set_nonblocking(true).unwrap();
        std::thread::spawn(move || {
            let bitis = std::time::Instant::now() + std::time::Duration::from_secs(60);
            while std::time::Instant::now() < bitis && canli_mi() {
                let Ok((mut c, _)) = ln.accept() else {
                    std::thread::sleep(std::time::Duration::from_millis(5));
                    continue;
                };
                let _ = c.set_nonblocking(false);
                let _ = c.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                let mut al = Vec::new();
                while kp5_istek_surer(&mut c, &mut al) {}
                if al.is_empty() {
                    continue; // yalnız TCP yoklaması (`backend_is_definitely_gone`) — istek değil, kaydedilmez
                }
                let istek = String::from_utf8_lossy(&al).to_string();
                let mut ilk = istek.lines().next().unwrap_or("").split_whitespace();
                let (yontem, yol) = (ilk.next().unwrap_or("").to_string(), ilk.next().unwrap_or("").to_string());
                let canli = canli_mi();
                kayit.lock().unwrap().push((yontem, yol.clone(), std::time::Instant::now(), canli));
                let (kod, govde) = match yol.as_str() {
                    "/api/hardware/kapanis_durdur" => {
                        ("200 OK", r#"{"status":"success","confirmed":true,"stmStopped":true,"mqttResults":[]}"#)
                    }
                    "/api/health" => ("200 OK", r#"{"service":"PEMF-Vet","status":"ok"}"#),
                    "/api/auth/desktop-session" => ("200 OK", oturum_govdesi),
                    _ => ("404 Not Found", "{}"),
                };
                let yanit = format!(
                    "HTTP/1.1 {kod}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{govde}",
                    govde.len()
                );
                let _ = c.write_all(yanit.as_bytes());
                let _ = c.flush();
            }
            drop(ln); // çocuk öldü → "ölü backend" (bağlantı reddi)
        })
    }

    /// KRİTİK (F5 + L3 + KI G1 davranışla): izlenen backend'in sökümünde sıra STOP (kapanış ucu) → yakma yoklaması → son oturum
    /// çekimi — üçü de süreç CANLIYKEN — → süreç öldürülür → artakalan temizliği SÜREÇ ÖLDÜKTEN SONRA → ölü backend'in port dosyası
    /// silinir. Eski metin çapaları DEĞİŞMEDEN yeşil (`f5_kapanis_sirasi_…`, `KRITIK_L3_…`, `KRITIK_KI_G1_…`).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP5_B1_teardown_SIRASI_DAVRANIS_stop_yakma_yakala_SUREC_CANLIYKEN_sonra_kill_sonra_artakalan() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let exe = std::env::current_exe().unwrap();
        let ad = exe.file_name().unwrap().to_string_lossy().to_string();
        let mut komut = std::process::Command::new(&exe);
        komut
            .args(["tests::kp5_b1_sahte_surec_uyur", "--exact", "--ignored", "--test-threads=1", "-q"])
            .env("PEMF_KP5_SAHTE_SUREC", "1")
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        {
            use std::os::windows::process::CommandExt;
            komut.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let cocuk = komut.spawn().expect("sahte süreç başlamadı");
        let pid = cocuk.id();
        kp5_izle(pid);
        assert!(kp5_cocuk_canli_mi(&ad, pid), "sahte süreç görünmüyor");
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let kayit: Kp5Kayit = Arc::new(Mutex::new(Vec::new()));
        let sunucu = kp5_sahte_backend(ln, ad.clone(), pid, kayit.clone());
        let kok = std::env::temp_dir().join(format!("pemf_kp5_b1_{}_{port}", std::process::id()));
        std::fs::create_dir_all(&kok).unwrap();
        std::fs::write(kok.join("backend.port"), port.to_string()).unwrap();
        let artakalan_aninda_canli = Arc::new(Mutex::new(None::<bool>));
        let (ad_g, a_g, kok_g) = (ad.clone(), artakalan_aninda_canli.clone(), kok.clone());
        backend::test_kancasi::gozlemci_kur(Some(Box::new(move |k: &std::path::Path| {
            if k == kok_g { *a_g.lock().unwrap() = Some(kp5_cocuk_canli_mi(&ad_g, pid)); } // CY2: tek satır
        })));
        let t0 = std::time::Instant::now();
        stop_backend_for_teardown(Some((cocuk, port)), &kok, Arc::new(Mutex::new(None)));
        let sure = t0.elapsed();
        backend::test_kancasi::gozlemci_kur(None);
        // Sahte süreç 120 sn uyur: söküm onu ÖLDÜRMEK yerine kendiliğinden çıkmasını beklerse (kill yok) bu sınır aşılır.
        assert!(sure < std::time::Duration::from_secs(30), "süreç öldürülmedi — söküm {sure:?} bekledi");
        let _ = sunucu.join();
        let k = kayit.lock().unwrap().clone();
        let yollar: Vec<(&str, &str)> = k.iter().map(|(y, p, _, _)| (y.as_str(), p.as_str())).collect();
        // 1) STOP ÖNCE (kapanış ucu, onaylı), sonra yakma yoklaması, sonra son oturum çekimi — başka istek YOK.
        assert_eq!(
            yollar,
            vec![("POST", "/api/hardware/kapanis_durdur"), ("GET", "/api/health"), ("GET", "/api/auth/desktop-session")],
            "söküm istek sırası STOP → yakma yoklaması → son oturum çekimi değil"
        );
        // 2) Üçü de süreç CANLIYKEN (kill bunlardan SONRA).
        assert!(k.iter().all(|(_, _, _, canli)| *canli), "bir istek süreç ÖLDÜKTEN sonra geldi (kill erken): {k:?}");
        // 3) Süreç öldürüldü; artakalan temizliği TAM BİR kez, bu kökle, süreç ÖLDÜKTEN sonra ve son istekten SONRA.
        assert!(!kp5_cocuk_canli_mi(&ad, pid), "izlenen backend öldürülmedi");
        let ak = backend::test_kancasi::cagrilar(&kok);
        assert_eq!(ak.len(), 1, "artakalan temizliği çağrı sayısı");
        assert_eq!(*artakalan_aninda_canli.lock().unwrap(), Some(false), "artakalan temizliği süreç CANLIYKEN (kill'den önce) çağrıldı");
        assert!(ak[0] > k.last().unwrap().2 && ak[0] > t0, "artakalan temizliği son istekten ÖNCE");
        // 4) Ölü backend'in E-stop adresi (port dosyası) temizlendi.
        assert!(!kok.join("backend.port").exists(), "ölü backend'in port dosyası kaldı");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KP-5 B1b ortak düzenek: bu test ikilisinin uyuyan kopyasını (sahte süreç) başlatır → (çocuk, pid, ikili adı).
    #[cfg(windows)]
    fn kp5_sahte_surec() -> (std::process::Child, u32, String) {
        use std::os::windows::process::CommandExt;
        let exe = std::env::current_exe().unwrap();
        let ad = exe.file_name().unwrap().to_string_lossy().to_string();
        let cocuk = std::process::Command::new(&exe)
            .args(["tests::kp5_b1_sahte_surec_uyur", "--exact", "--ignored", "--test-threads=1", "-q"])
            .env("PEMF_KP5_SAHTE_SUREC", "1")
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
            .expect("sahte süreç başlamadı");
        let pid = cocuk.id();
        kp5_izle(pid);
        assert!(kp5_cocuk_canli_mi(&ad, pid), "sahte süreç görünmüyor");
        (cocuk, pid, ad)
    }

    fn kp5_yollar(k: &Kp5Kayit) -> Vec<(String, String)> {
        k.lock().unwrap().iter().map(|(y, p, _, _)| (y.clone(), p.clone())).collect()
    }

    fn kp5_cift(y: &str, p: &str) -> (String, String) {
        (y.to_string(), p.to_string())
    }

    /// KRİTİK (KP-5 B1b · F5 + L3 + KI G1 + hotspot sırası DAVRANIŞLA): pencere kapanışının (Destroyed) işi — kabuktan BAYT AYNI taşınan
    /// `pencere_kapanis_isi` — STOP → yakma yoklaması → son oturum çekimi (süreç CANLIYKEN) → kill → artakalan (süreç ÖLDÜKTEN sonra) →
    /// ölü backend'in port dosyası silinir. Hotspot kapatma kurulu betik yokken (geçici kök) hiçbir şey yapmaz (sahibin ağına dokunulmaz).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP5_B1_pencere_kapanis_isi_SIRASI_DAVRANIS_stop_yakma_yakala_SUREC_CANLIYKEN_sonra_kill_sonra_artakalan() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let (cocuk, pid, ad) = kp5_sahte_surec();
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let kayit: Kp5Kayit = Arc::new(Mutex::new(Vec::new()));
        // Süreç ölünce soketi AYNI ANDA kapanır: dinleyici `kapat` ile de kapanır ve artakalan gözlemcisi (kill'den SONRA, port
        // yoklamasından ÖNCE) onu kapatıp bekler — "çocuk öldü mü" yoklamasıyla yarış YOK (beklemesiz port yoklaması belirlenimci).
        let kapat = Arc::new(AtomicBool::new(false));
        let (ad_s, kapat_s) = (ad.clone(), kapat.clone());
        let sunucu = Arc::new(Mutex::new(Some(kp5_sahte_backend_ile(
            ln,
            move || !kapat_s.load(Ordering::SeqCst) && kp5_cocuk_canli_mi(&ad_s, pid),
            kayit.clone(),
        ))));
        let kok = std::env::temp_dir().join(format!("pemf_kp5_b1p_{}_{port}", std::process::id()));
        std::fs::create_dir_all(&kok).unwrap();
        std::fs::write(kok.join("backend.port"), port.to_string()).unwrap();
        let aninda = Arc::new(Mutex::new(None::<bool>));
        let (ad_g, a_g, kok_g, kapat_g, sunucu_g) = (ad.clone(), aninda.clone(), kok.clone(), kapat.clone(), sunucu.clone());
        backend::test_kancasi::gozlemci_kur(Some(Box::new(move |k: &std::path::Path| {
            if k == kok_g {
                *a_g.lock().unwrap() = Some(kp5_cocuk_canli_mi(&ad_g, pid));
                kapat_g.store(true, Ordering::SeqCst);
                if let Some(h) = sunucu_g.lock().unwrap().take() { let _ = h.join(); } // CY2: tek satır
            }
        })));
        let t0 = std::time::Instant::now();
        pencere_kapanis_isi(cocuk, port, kok.clone(), Arc::new(Mutex::new(None)), backend::YakmaBeklemeSiniri::default());
        let sure = t0.elapsed();
        backend::test_kancasi::gozlemci_kur(None);
        kapat.store(true, Ordering::SeqCst);
        if let Some(h) = sunucu.lock().unwrap().take() {
            let _ = h.join();
        }
        assert!(sure < std::time::Duration::from_secs(30), "süreç öldürülmedi — iş {sure:?} bekledi");
        assert_eq!(
            kp5_yollar(&kayit),
            vec![
                kp5_cift("POST", "/api/hardware/kapanis_durdur"),
                kp5_cift("GET", "/api/health"),
                kp5_cift("GET", "/api/auth/desktop-session")
            ],
            "kapanış işi istek sırası STOP → yakma yoklaması → son oturum çekimi değil"
        );
        let k = kayit.lock().unwrap().clone();
        assert!(k.iter().all(|(_, _, _, c)| *c), "bir istek süreç ÖLDÜKTEN sonra geldi (kill erken): {k:?}");
        assert!(!kp5_cocuk_canli_mi(&ad, pid), "izlenen backend öldürülmedi");
        let ak = backend::test_kancasi::cagrilar(&kok);
        assert_eq!(ak.len(), 1, "artakalan temizliği çağrı sayısı");
        assert_eq!(*aninda.lock().unwrap(), Some(false), "artakalan temizliği süreç CANLIYKEN çağrıldı");
        assert!(ak[0] > k.last().unwrap().2, "artakalan temizliği son istekten ÖNCE");
        assert!(!kok.join("backend.port").exists(), "ölü backend'in port dosyası kaldı");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (KP-5 B1b · L6 / İG-8.27 + F5 "orphan HARİÇ" DAVRANIŞLA): izlenen backend YOKKEN `backend.port`taki (başka sürecin)
    /// backend STOP alır ve yakması beklenir — son oturum ÇEKİLMEZ (başka sürecin jetonu: zehirlenme); artakalan temizliği STOP'tan
    /// SONRA; backend hâlâ CANLI → E-stop adresi (port dosyası) KORUNUR. Varsayılan port dinleyicisiz (kesin ölü → hedef değil).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP5_B1_orphan_STOP_alir_son_oturum_CEKILMEZ_canli_backendin_port_dosyasi_KORUNUR() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let canli = Arc::new(AtomicBool::new(true));
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let kayit: Kp5Kayit = Arc::new(Mutex::new(Vec::new()));
        let c = canli.clone();
        let sunucu = kp5_sahte_backend_ile(ln, move || c.load(Ordering::SeqCst), kayit.clone());
        let bos = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let olu_port = bos.local_addr().unwrap().port();
        drop(bos); // dinleyicisiz → kesin ölü
        let kok = std::env::temp_dir().join(format!("pemf_kp5_b1o_{}_{port}", std::process::id()));
        std::fs::create_dir_all(&kok).unwrap();
        std::fs::write(kok.join("backend.port"), port.to_string()).unwrap();
        stop_backend_for_teardown_portla(None, &kok, Arc::new(Mutex::new(None)), olu_port);
        let son_istek = kayit.lock().unwrap().last().map(|x| x.2);
        canli.store(false, Ordering::SeqCst);
        let _ = sunucu.join();
        assert_eq!(
            kp5_yollar(&kayit),
            vec![kp5_cift("POST", "/api/hardware/kapanis_durdur"), kp5_cift("GET", "/api/health")],
            "orphan söküm sırası STOP → yakma yoklaması değil (ya da son oturum ÇEKİLDİ — başka sürecin jetonu)"
        );
        let ak = backend::test_kancasi::cagrilar(&kok);
        assert_eq!(ak.len(), 1, "artakalan temizliği çağrı sayısı");
        assert!(Some(ak[0]) > son_istek, "artakalan temizliği STOP'tan ÖNCE");
        assert!(kok.join("backend.port").exists(), "CANLI backend'in E-stop adresi silindi");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (KP-5 B1b · L6 / İG-8.27 DAVRANIŞLA): port dosyası YOKKEN varsayılan portta kimliği PEMF olan backend de STOP alır (eskiden
    /// STOP'suz ADLA öldürülüyordu) — kimlik yoklaması → STOP → yakma yoklaması; son oturum ÇEKİLMEZ; artakalan temizliği SONRA.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP5_B1_orphan_VARSAYILAN_porttaki_PEMF_backendi_de_STOP_alir() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let canli = Arc::new(AtomicBool::new(true));
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let varsayilan = ln.local_addr().unwrap().port();
        let kayit: Kp5Kayit = Arc::new(Mutex::new(Vec::new()));
        let c = canli.clone();
        let sunucu = kp5_sahte_backend_ile(ln, move || c.load(Ordering::SeqCst), kayit.clone());
        let kok = std::env::temp_dir().join(format!("pemf_kp5_b1v_{}_{varsayilan}", std::process::id()));
        std::fs::create_dir_all(&kok).unwrap();
        stop_backend_for_teardown_portla(None, &kok, Arc::new(Mutex::new(None)), varsayilan);
        let son_istek = kayit.lock().unwrap().last().map(|x| x.2);
        canli.store(false, Ordering::SeqCst);
        let _ = sunucu.join();
        assert_eq!(
            kp5_yollar(&kayit),
            vec![kp5_cift("GET", "/api/health"), kp5_cift("POST", "/api/hardware/kapanis_durdur"), kp5_cift("GET", "/api/health")],
            "varsayılan porttaki PEMF backend'i: kimlik → STOP → yakma yoklaması değil"
        );
        let ak = backend::test_kancasi::cagrilar(&kok);
        assert_eq!(ak.len(), 1, "artakalan temizliği çağrı sayısı");
        assert!(Some(ak[0]) > son_istek, "artakalan temizliği STOP'tan ÖNCE");
        let _ = std::fs::remove_dir_all(&kok);
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-7 A1 (madde 2 · Y257): `stop_tracked_backend` (GÜVENLİK YOLU) davranışı SABİTLEYEN test — ürün kodu DEĞİŞMEDİ; B1 sahte süreç +
    // rastgele portta sahte backend. İzlenen backend VARKEN orphan kolu çalışmaz → varsayılan porta (8000) istek YOK.
    // ═════════════════════════════════════════════════════════════════════════════════════

    /// KRİTİK (KP-7 A1 · Y257): `stop_tracked_backend` izlenen backend'i `state.proc`tan ALIR (sonra boş — ikinci söküm onu yeniden
    /// durdurmaz) ve söküm sırası AYNEN: STOP (kapanış ucu) → yakma yoklaması → son oturum çekimi — üçü süreç CANLIYKEN — → kill →
    /// artakalan temizliği süreç ÖLDÜKTEN sonra → ölü backend'in port dosyası silinir. Son oturum çekimi `state.session` BELLEĞİNİ
    /// tazeler (söküm `AppState`in belleğine bağlı; başka bir belleğe değil).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP7_A1_stop_tracked_backend_IZLENENI_ALIR_STOP_yakma_yakala_SUREC_CANLIYKEN_sonra_kill_BELLEK_tazelenir() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let (cocuk, pid, ad) = kp5_sahte_surec();
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let kayit: Kp5Kayit = Arc::new(Mutex::new(Vec::new()));
        let ad_s = ad.clone();
        let sunucu = kp7_sahte_backend_oturumlu(
            ln,
            move || kp5_cocuk_canli_mi(&ad_s, pid),
            kayit.clone(),
            r#"{"access_token":"a-kp7","refresh_token":"kp7-dondu","email":"vet@klinik.tr","expires_at":0}"#,
        );
        let kok = std::env::temp_dir().join(format!("pemf_kp7_a1_{}_{port}", std::process::id()));
        std::fs::create_dir_all(&kok).unwrap();
        std::fs::write(kok.join("backend.port"), port.to_string()).unwrap();
        let aninda = Arc::new(Mutex::new(None::<bool>));
        let (ad_g, a_g, kok_g) = (ad.clone(), aninda.clone(), kok.clone());
        backend::test_kancasi::gozlemci_kur(Some(Box::new(move |k: &std::path::Path| {
            if k == kok_g { *a_g.lock().unwrap() = Some(kp5_cocuk_canli_mi(&ad_g, pid)); } // CY2: tek satır
        })));
        let state = AppState::default();
        *state.proc.lock().unwrap() = Some((cocuk, port));
        *state.session.lock().unwrap() = Some(kp5_b4_oturum("kp7-eski", 0));
        let t0 = std::time::Instant::now();
        stop_tracked_backend(&state, &kok);
        let sure = t0.elapsed();
        backend::test_kancasi::gozlemci_kur(None);
        // Sahte süreç 120 sn uyur: söküm onu ÖLDÜRMEK yerine kendiliğinden çıkmasını beklerse (kill yok) bu sınır aşılır.
        assert!(sure < std::time::Duration::from_secs(30), "süreç öldürülmedi — söküm {sure:?} bekledi");
        let _ = sunucu.join();
        assert!(state.proc.lock().unwrap().is_none(), "izlenen backend state.proc'ta KALDI (alınmadı)");
        assert_eq!(
            kp5_yollar(&kayit),
            vec![
                kp5_cift("POST", "/api/hardware/kapanis_durdur"),
                kp5_cift("GET", "/api/health"),
                kp5_cift("GET", "/api/auth/desktop-session")
            ],
            "söküm istek sırası STOP → yakma yoklaması → son oturum çekimi değil"
        );
        let k = kayit.lock().unwrap().clone();
        assert!(k.iter().all(|(_, _, _, c)| *c), "bir istek süreç ÖLDÜKTEN sonra geldi (kill erken): {k:?}");
        assert!(!kp5_cocuk_canli_mi(&ad, pid), "izlenen backend öldürülmedi");
        let ak = backend::test_kancasi::cagrilar(&kok);
        assert_eq!(ak.len(), 1, "artakalan temizliği çağrı sayısı");
        assert_eq!(*aninda.lock().unwrap(), Some(false), "artakalan temizliği süreç CANLIYKEN (kill'den önce) çağrıldı");
        assert!(ak[0] > k.last().unwrap().2 && ak[0] > t0, "artakalan temizliği son istekten ÖNCE");
        assert!(!kok.join("backend.port").exists(), "ölü backend'in port dosyası kaldı");
        assert_eq!(
            state.session.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()),
            Some("kp7-dondu".into()),
            "son oturum çekimi AppState belleğini tazelemedi (söküm başka belleğe bağlı)"
        );
        let _ = std::fs::remove_dir_all(&kok);
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-5 B4 (A2 deseni): auth komutlarının gövdeleri — geçici kök (gerçek DPAPI kaydı, gerçek kurulum kökü DEĞİL) + sahte
    // yenileyici / backend temizleyici / ağ bildirimi. Gerçek ağ YOK, gerçek kimlik kasası YOK.
    // ═════════════════════════════════════════════════════════════════════════════════════

    fn kp5_b4_kok(ad: &str) -> std::path::PathBuf {
        let k = std::env::temp_dir().join(format!("pemf_kp5_b4_{ad}_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&k);
        std::fs::create_dir_all(&k).unwrap();
        k
    }

    fn kp5_b4_oturum(rt: &str, exp: i64) -> auth::Session {
        auth::Session { access_token: format!("a-{rt}"), refresh_token: rt.into(), email: "vet@klinik.tr".into(), expires_at: exp }
    }

    fn kp5_b4_durum(d: &AuthStatus) -> (bool, String, &'static str, bool) {
        (d.logged_in, d.email.clone(), d.source, d.offline)
    }

    /// KRİTİK (KP-5 B4): açılış oturum durumu 1)–3) — bellekte oturum → "fresh" (kayda bakılmaz) · kayıt yok → çıkış · taze kayıt →
    /// belleğe alınır, "cached" · bayat kayıt → sessiz yenilemeye (kayıt AYNEN döner).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP5_B4_oturum_ilk_durum_bellek_KAYITSIZ_TAZE_BAYAT() {
        let kok = kp5_b4_kok("ilk");
        let bellek = Mutex::new(Some(kp5_b4_oturum("bellek", 0)));
        match oturum_ilk_durum(&bellek, &kok, 1_000) {
            OturumIlkDurum::Sonuc(d) => assert_eq!(kp5_b4_durum(&d), (true, "vet@klinik.tr".into(), "fresh", false)),
            OturumIlkDurum::Yenile(_) => panic!("bellekte oturum varken yenilemeye gidildi"),
        }
        let bellek = Mutex::new(None);
        match oturum_ilk_durum(&bellek, &kok, 1_000) {
            OturumIlkDurum::Sonuc(d) => assert_eq!(kp5_b4_durum(&d), (false, String::new(), "none", false), "kayıt yokken giriş sayıldı"),
            OturumIlkDurum::Yenile(_) => panic!("kayıt yokken yenilemeye gidildi"),
        }
        assert!(secret_store::save(&kok, &kp5_b4_oturum("taze", 0)), "geçici köke kayıt yazılamadı");
        match oturum_ilk_durum(&bellek, &kok, 1_000) {
            OturumIlkDurum::Sonuc(d) => assert_eq!(kp5_b4_durum(&d), (true, "vet@klinik.tr".into(), "cached", false)),
            OturumIlkDurum::Yenile(_) => panic!("taze kayıt yenilemeye gitti"),
        }
        assert_eq!(bellek.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()), Some("taze".into()), "taze kayıt belleğe alınmadı");
        let bellek = Mutex::new(None);
        assert!(secret_store::save(&kok, &kp5_b4_oturum("bayat", 500)));
        match oturum_ilk_durum(&bellek, &kok, 1_000) {
            OturumIlkDurum::Yenile(k) => assert_eq!(k.refresh_token, "bayat"),
            OturumIlkDurum::Sonuc(_) => panic!("bayat kayıt yenilenmeden kullanıldı"),
        }
        assert!(bellek.lock().unwrap().is_none(), "bayat kayıt yenilenmeden belleğe alındı");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (KP-5 B4 · OFFLINE KARARI): sessiz yenileme sonucu — yenilendi → yeni refresh_token SAKLANIR + belleğe ("fresh") ·
    /// REDDEDİLDİ (oturum iptal) → nedeni günlüğe, kayıt SİLİNİR, çıkış · ulaşılamadı → nedeni günlüğe, kayıt KORUNUR, kayıtlı oturumla
    /// çevrimdışı devam ("cached", offline). Yenileyiciye kayıtlı refresh_token + e-posta gider.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP5_B4_oturum_yenileme_YENILENDI_SIL_CEVRIMDISI() {
        let kok = kp5_b4_kok("yenile");
        // (a) yenilendi
        assert!(secret_store::save(&kok, &kp5_b4_oturum("eski", 500)));
        let bellek = Mutex::new(None);
        let mut gelen = None;
        let d = oturum_yenileme_sonucu(&bellek, &kok, kp5_b4_oturum("eski", 500), |rt, e| {
            gelen = Some((rt.to_string(), e.to_string()));
            (Ok(kp5_b4_oturum("yeni", 9_999_999)), None)
        });
        assert_eq!(gelen, Some(("eski".into(), "vet@klinik.tr".into())));
        assert_eq!(kp5_b4_durum(&d), (true, "vet@klinik.tr".into(), "fresh", false));
        assert_eq!(secret_store::load(&kok).map(|s| s.refresh_token), Some("yeni".into()), "yenilenen jeton SAKLANMADI");
        assert_eq!(bellek.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()), Some("yeni".into()));
        // (b) reddedildi → sil
        let bellek = Mutex::new(None);
        let d = oturum_yenileme_sonucu(&bellek, &kok, kp5_b4_oturum("yeni", 500), |_, _| {
            (Err(auth::AuthError::SessionRevoked), Some("HTTP 400 refresh_token_not_found".into()))
        });
        assert_eq!(kp5_b4_durum(&d), (false, String::new(), "none", false));
        assert!(secret_store::load(&kok).is_none(), "iptal edilen oturumun kaydı SİLİNMEDİ (güvenlik)");
        assert!(bellek.lock().unwrap().is_none());
        let g = std::fs::read_to_string(secret_store::oturum_gunlugu_path(&kok)).unwrap_or_default();
        assert!(g.contains("REDDEDILDI (HTTP 400 refresh_token_not_found)") && g.contains("SILINDI"), "silme nedeni günlükte yok: {g}");
        // (c) ulaşılamadı → çevrimdışı devam, kayıt korunur
        assert!(secret_store::save(&kok, &kp5_b4_oturum("kayitli", 500)));
        let bellek = Mutex::new(None);
        let d = oturum_yenileme_sonucu(&bellek, &kok, kp5_b4_oturum("kayitli", 500), |_, _| {
            (Err(auth::AuthError::Offline), Some("HTTP 503".into()))
        });
        assert_eq!(kp5_b4_durum(&d), (true, "vet@klinik.tr".into(), "cached", true), "ulaşılamayınca cihaz kilitlendi (OFFLINE KARARI)");
        assert_eq!(secret_store::load(&kok).map(|s| s.refresh_token), Some("kayitli".into()), "çevrimdışıyken kayıt silindi");
        assert_eq!(bellek.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()), Some("kayitli".into()));
        let g = std::fs::read_to_string(secret_store::oturum_gunlugu_path(&kok)).unwrap_or_default();
        assert!(g.contains("basarisiz (HTTP 503) -> kayit KORUNDU"), "çevrimdışı nedeni günlükte yok: {g}");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (KP-5 B4): giriş sonrası kayıt — "Beni hatırla" İŞARETLİ → tercih + DPAPI kaydı; İŞARETSİZ → tercih "hayır" ve ÖNCEKİ kayıt
    /// SİLİNİR (kutucuk kaldırılınca eski jeton diskte kalmaz).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP5_B4_giris_kaydi_HATIRLA_kaydeder_HATIRLAMA_onceki_kaydi_SILER() {
        let kok = kp5_b4_kok("giris");
        giris_kaydini_isle(&kok, &kp5_b4_oturum("g1", 0), true);
        assert_eq!(secret_store::load(&kok).map(|s| s.refresh_token), Some("g1".into()), "hatırla işaretliyken kaydedilmedi");
        assert!(secret_store::hatirla_isareti_path(&kok).exists(), "tercih işareti yazılmadı");
        let isaret_evet = std::fs::read(secret_store::hatirla_isareti_path(&kok)).unwrap();
        giris_kaydini_isle(&kok, &kp5_b4_oturum("g2", 0), false);
        assert!(secret_store::load(&kok).is_none(), "hatırla işaretsizken ÖNCEKİ kayıt silinmedi");
        let isaret_hayir = std::fs::read(secret_store::hatirla_isareti_path(&kok)).unwrap_or_default();
        assert_ne!(isaret_evet, isaret_hayir, "işaretsiz giriş tercihi değiştirmedi");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (KP-5 B4): çıkış sırası — ÖNCE backend devir oturumu + "Beni hatırla" kaydı (kesin), SONRA ağ bildirimi (best-effort);
    /// backend yoksa backend temizliği çağrılmaz, bellekte oturum yoksa ağa çıkılmaz. Ağ bildirimi geldiğinde kayıt ZATEN silinmiş.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP5_B4_cikis_ONCE_yerel_temizlik_SONRA_ag() {
        let kok = kp5_b4_kok("cikis");
        assert!(secret_store::save(&kok, &kp5_b4_oturum("c1", 0)));
        let sira = std::cell::RefCell::new(Vec::<String>::new());
        let kok_g = kok.clone();
        cikis_isle(
            &kok,
            Some(8123),
            Some(kp5_b4_oturum("c1", 0)),
            |p| sira.borrow_mut().push(format!("backend {p} kayit={}", secret_store::load(&kok_g).is_some())),
            |j| sira.borrow_mut().push(format!("ag {j} kayit={}", secret_store::load(&kok_g).is_some())),
        );
        assert_eq!(*sira.borrow(), vec!["backend 8123 kayit=true".to_string(), "ag a-c1 kayit=false".to_string()]);
        assert!(secret_store::load(&kok).is_none());
        sira.borrow_mut().clear();
        cikis_isle(&kok, None, None, |p| sira.borrow_mut().push(format!("backend {p}")), |j| sira.borrow_mut().push(format!("ag {j}")));
        assert!(sira.borrow().is_empty(), "backend / oturum yokken çağrı yapıldı: {:?}", sira.borrow());
        let _ = std::fs::remove_dir_all(&kok);
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-7 A2 (madde 2) · `auth_status_ile` · `auth_login_ile` · `auth_logout_ile` · `calisan_backend_portu_ile` — auth komut
    // gövdeleri, kayıtçı sahte `KomutOrtami` (ağ / gerçek kök / varsayılan port yoklaması YOK) + geçici kök (gerçek DPAPI kaydı, gerçek
    // kurulum kökü DEĞİL). `spawn_blocking` görevi ÇÖKERSE (panik → JoinError) komut kendi iletisiyle Err döner — o kollar da davranışla.
    // ═════════════════════════════════════════════════════════════════════════════════════

    /// Komut hata iletisinin `{{e}}` / `{{err}}` ÖNCESİ sabit kısmı — etkin dilde, iddia anında hesaplanır.
    fn kp7_ileti_basi(anahtar: &str, yer: &str) -> String {
        pemf_launcher_core::lang::t_ile(anahtar, &[(yer, "")])
    }

    /// KRİTİK (KP-7 A2 · OFFLINE KARARI): açılış oturum durumu — kayıt yok → çıkış (ağa çıkılmaz) · bayat kayıt → kayıtlı refresh_token +
    /// e-posta ile sessiz yenileme; yenilendi → "fresh", yeni jeton belleğe VE diske · bellekte oturum → "fresh", ağa YENİDEN çıkılmaz ·
    /// bayat kayıt + sunucuya ulaşılamadı → kayıtlı oturumla çevrimdışı ("cached", offline) — cihaz kilitlenmez.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP7_A2_auth_status_ile_KAYITSIZ_cikis_BAYAT_yenilenir_BELLEK_aga_cikmaz_ULASILAMAZSA_cevrimdisi() {
        let kok = kp5_b4_kok("kp7_durum");
        let state = AppState::default();
        let o = Kp6Ortam::default();
        let d = tauri::async_runtime::block_on(auth_status_ile(&o, &state, kok.clone())).unwrap();
        assert_eq!(kp5_b4_durum(&d), (false, String::new(), "none", false), "kayıt yokken giriş sayıldı");
        assert!(o.izler().is_empty(), "kayıt yokken ağa çıkıldı: {:?}", o.izler());
        assert!(secret_store::save(&kok, &kp5_b4_oturum("kp7-bayat", 500)));
        *o.yenileme.lock().unwrap() = Some((Ok(kp5_b4_oturum("kp7-yeni", 0)), None));
        let d = tauri::async_runtime::block_on(auth_status_ile(&o, &state, kok.clone())).unwrap();
        assert_eq!(kp5_b4_durum(&d), (true, "vet@klinik.tr".into(), "fresh", false));
        assert_eq!(o.izler(), vec!["yenile:kp7-bayat:vet@klinik.tr".to_string()], "yenileyiciye kayıtlı jeton / e-posta gitmedi");
        assert_eq!(state.session.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()), Some("kp7-yeni".into()), "bellek tazelenmedi");
        assert_eq!(secret_store::load(&kok).map(|s| s.refresh_token), Some("kp7-yeni".into()), "yenilenen jeton diske işlenmedi");
        let d = tauri::async_runtime::block_on(auth_status_ile(&o, &state, kok.clone())).unwrap();
        assert_eq!(kp5_b4_durum(&d), (true, "vet@klinik.tr".into(), "fresh", false));
        assert_eq!(o.izler().len(), 1, "bellekte oturum varken ağa yeniden çıkıldı: {:?}", o.izler());
        let state2 = AppState::default();
        assert!(secret_store::save(&kok, &kp5_b4_oturum("kp7-kayitli", 500)));
        let d = tauri::async_runtime::block_on(auth_status_ile(&o, &state2, kok.clone())).unwrap();
        assert_eq!(kp5_b4_durum(&d), (true, "vet@klinik.tr".into(), "cached", true), "ulaşılamayınca cihaz kilitlendi (OFFLINE KARARI)");
        assert_eq!(secret_store::load(&kok).map(|s| s.refresh_token), Some("kp7-kayitli".into()), "çevrimdışıyken kayıt silindi");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (KP-7 A2): `auth_status`un iki `spawn_blocking` evresi ÇÖKERSE (okuma: bellek kilidi zehirli · yenileme: yenileyici
    /// panikler) komut süreci düşürmez, evrenin KENDİ iletisiyle Err döner.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP7_A2_auth_status_ile_GOREV_COKERSE_evrenin_iletisiyle_Err() {
        let kok = kp5_b4_kok("kp7_durum_cok");
        let state = AppState::default();
        let s = state.session.clone();
        let _ = std::thread::spawn(move || {
            let _g = s.lock().unwrap();
            panic!("KP7 bellek zehri");
        })
        .join();
        let Err(e) = tauri::async_runtime::block_on(auth_status_ile(&Kp6Ortam::default(), &state, kok.clone())) else {
            panic!("okuma evresi çöktüğü halde durum döndü")
        };
        assert!(e.starts_with(&kp7_ileti_basi("rust.hata.oturumOkumaGorevCoktu", "e")), "okuma evresi çöküşü iletisi değil: {e}");
        let state = AppState::default();
        assert!(secret_store::save(&kok, &kp5_b4_oturum("kp7-bayat", 500)));
        let o = Kp6Ortam { cokme: true, ..Default::default() };
        let Err(e) = tauri::async_runtime::block_on(auth_status_ile(&o, &state, kok.clone())) else {
            panic!("yenileme evresi çöktüğü halde durum döndü")
        };
        assert!(e.starts_with(&kp7_ileti_basi("rust.hata.oturumYenilemeGorevCoktu", "e")), "yenileme evresi çöküşü iletisi değil: {e}");
        assert_eq!(o.izler(), vec!["yenile:kp7-bayat:vet@klinik.tr".to_string()]);
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (KP-7 A2 · Y211): giriş — e-posta KIRPILIR · başarıda "Beni hatırla" kaydı + bellek, SONRA çalışan backend'e devir (devir
    /// anında oturum ZATEN bellekte) · izlenen backend varsa hedefe izlenen port gider · hatırla İŞARETSİZ → önceki kayıt silinir · hedef
    /// yoksa devir YOK · kimlik hatası arayüze `{kod, mesaj}` (kod `AuthError::kod`) ve bellek / kayıt / hedef / devir YOK · giriş görevi
    /// ÇÖKERSE `{kod: "gorev_coktu"}`.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP7_A2_auth_login_ile_KAYIT_BELLEK_sonra_DEVIR_izlenen_hedef_HATA_KODU_gorev_cokmesi() {
        let kok = kp5_b4_kok("kp7_giris");
        let state = AppState::default();
        let o = Kp6Ortam { hedef: Some(KP6_PORT), ..Default::default() };
        let Ok(d) = tauri::async_runtime::block_on(auth_login_ile(&o, &state, kok.clone(), "  vet@klinik.tr ".into(), "parola".into(), true))
        else {
            panic!("başarılı giriş Err döndü")
        };
        assert_eq!(kp5_b4_durum(&d), (true, "vet@klinik.tr".into(), "fresh", false));
        assert_eq!(o.izler(), vec!["giris:vet@klinik.tr:6".to_string(), "hedef:izlenen=None".into(), format!("devret:{KP6_PORT}")]);
        assert_eq!(*o.devirde_oturum.lock().unwrap(), vec![true], "oturum belleğe yazılmadan devredildi");
        assert_eq!(state.session.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()), Some("kp7-giris".into()));
        assert_eq!(secret_store::load(&kok).map(|s| s.refresh_token), Some("kp7-giris".into()), "hatırla işaretliyken kaydedilmedi");
        let state = AppState::default();
        *state.proc.lock().unwrap() = Some((kp6_kisa_cocuk(), 4321));
        let o = Kp6Ortam::default();
        let Ok(_) = tauri::async_runtime::block_on(auth_login_ile(&o, &state, kok.clone(), "vet@klinik.tr".into(), "p".into(), false)) else {
            panic!("başarılı giriş Err döndü")
        };
        assert_eq!(o.izler(), vec!["giris:vet@klinik.tr:1".to_string(), "hedef:izlenen=Some(4321)".into()], "hedefe izlenen port gitmedi / devir yapıldı");
        assert!(secret_store::load(&kok).is_none(), "hatırla işaretsizken önceki kayıt kaldı");
        if let Some((mut c, _)) = state.proc.lock().unwrap().take() { let _ = c.kill(); let _ = c.wait(); } // CY2: tek satır
        let state = AppState::default();
        let o = Kp6Ortam { hedef: Some(KP6_PORT), ..Default::default() };
        *o.giris.lock().unwrap() = Some(Err(auth::AuthError::BadCredentials));
        let Err(h) = tauri::async_runtime::block_on(auth_login_ile(&o, &state, kok.clone(), "vet@klinik.tr".into(), "yanlis".into(), true)) else {
            panic!("kimlik hatası başarı döndü")
        };
        assert_eq!((h.kod, h.mesaj), ("kimlik_hatali", auth::AuthError::BadCredentials.to_string()), "hata kodu / metni arayüze gitmiyor");
        assert_eq!(o.izler(), vec!["giris:vet@klinik.tr:6".to_string()], "kimlik hatasından sonra hedef / devir yapıldı");
        assert!(state.session.lock().unwrap().is_none(), "kimlik hatasında bellekte oturum var");
        let o = Kp6Ortam { cokme: true, ..Default::default() };
        let Err(h) = tauri::async_runtime::block_on(auth_login_ile(&o, &state, kok.clone(), "vet@klinik.tr".into(), "p".into(), true)) else {
            panic!("çöken giriş görevi başarı döndü")
        };
        assert_eq!(h.kod, "gorev_coktu");
        assert!(h.mesaj.starts_with(&kp7_ileti_basi("rust.hata.girisGorevCoktu", "err")), "giriş görevi çöküşü iletisi değil: {}", h.mesaj);
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (KP-7 A2): çıkış — bellekteki oturum ALINIR · hedef port (izlenen yok) → ÖNCE backend devir oturumu temizlenir, SONRA ağa
    /// bildirilir (bellekteki erişim jetonuyla) · "Beni hatırla" kaydı silinir · çıkış görevi ÇÖKERSE kendi iletisiyle Err (bellek yine boş).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP7_A2_auth_logout_ile_ONCE_backend_SONRA_ag_kayit_ve_BELLEK_bosalir_gorev_cokmesi() {
        let kok = kp5_b4_kok("kp7_cikis");
        assert!(secret_store::save(&kok, &kp5_b4_oturum("kp7-c", 0)));
        let state = AppState::default();
        *state.session.lock().unwrap() = Some(kp5_b4_oturum("kp7-c", 0));
        let o = Kp6Ortam { hedef: Some(KP6_PORT), ..Default::default() };
        let d = tauri::async_runtime::block_on(auth_logout_ile(&o, &state, kok.clone())).unwrap();
        assert_eq!(kp5_b4_durum(&d), (false, String::new(), "none", false));
        assert_eq!(
            o.izler(),
            vec!["hedef:izlenen=None".to_string(), format!("temizle:{KP6_PORT}"), "ag_cikis:a-kp7-c".into()],
            "çıkış sırası backend temizliği → ağ bildirimi değil"
        );
        assert!(state.session.lock().unwrap().is_none(), "çıkıştan sonra bellekte oturum kaldı");
        assert!(secret_store::load(&kok).is_none(), "çıkıştan sonra 'Beni hatırla' kaydı kaldı");
        let state = AppState::default();
        *state.session.lock().unwrap() = Some(kp5_b4_oturum("kp7-c2", 0));
        let o = Kp6Ortam { hedef: Some(KP6_PORT), cokme: true, ..Default::default() };
        let Err(e) = tauri::async_runtime::block_on(auth_logout_ile(&o, &state, kok.clone())) else {
            panic!("çıkış görevi çöktüğü halde durum döndü")
        };
        assert!(e.starts_with(&kp7_ileti_basi("rust.hata.cikisGorevCoktu", "e")), "çıkış görevi çöküşü iletisi değil: {e}");
        assert!(state.session.lock().unwrap().is_none(), "çöken çıkışta bellekte oturum kaldı");
        let _ = std::fs::remove_dir_all(&kok);
    }

    fn t245_40_giris(o: &Kp6Ortam, state: &AppState, kok: &std::path::Path, sifre: &str, hatirla: bool) -> Result<AuthStatus, GirisHatasi> {
        tauri::async_runtime::block_on(auth_login_ile(o, state, kok.to_path_buf(), "vet@klinik.tr".into(), sifre.into(), hatirla))
    }

    fn t245_40_cevrimdisi(o: &Kp6Ortam, state: &AppState, kok: &std::path::Path, email: &str, sifre: &str) -> (bool, String, &'static str, bool) {
        kp5_b4_durum(&tauri::async_runtime::block_on(auth_offline_ile(o, state, kok.to_path_buf(), email.into(), sifre.into())).unwrap())
    }

    /// 2.4.5 #40 ÖNCE-KIRMIZI: «Beni hatırla» İŞARETSİZ giriş yapılmış hesap, başlatıcı kapanıp internetsiz yeniden açılınca e-posta + şifreyle
    /// yerelde açılır (ağa çıkılmaz), jetonsuz oturum belleğe alınır ve çalışan arka uca devredilir. Hiç doğrulanmamış hesap ve yanlış
    /// şifre açılmaz: bellek boş kalır, devir yapılmaz. Pencerede o arada yapılmış gerçek giriş ezilmez.
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_40_cevrimdisi_baslat_DOGRULANMIS_hesabi_ACAR_digerini_ACMAZ() {
        let kok = kp5_b4_kok("245_40_ac");
        let yok = (false, String::new(), "none", true);
        let (o, state) = (Kp6Ortam { hedef: Some(KP6_PORT), ..Default::default() }, AppState::default());
        assert_eq!(t245_40_cevrimdisi(&o, &state, &kok, "vet@klinik.tr", "parola"), yok, "hiç doğrulanmamış hesap açıldı");
        assert!(t245_40_giris(&Kp6Ortam::default(), &AppState::default(), &kok, "parola", false).is_ok());
        assert!(secret_store::load(&kok).is_none(), "hatırla işaretsizken oturum diske yazıldı");
        for (e, s) in [("vet@klinik.tr", "Parola"), ("baska@klinik.tr", "parola")] {
            assert_eq!(t245_40_cevrimdisi(&o, &state, &kok, e, s), yok, "{e} yanlış bilgiyle açıldı");
        }
        assert!(state.session.lock().unwrap().is_none() && o.izler().is_empty(), "açılmayan hesap iz bıraktı: {:?}", o.izler());

        assert_eq!(t245_40_cevrimdisi(&o, &state, &kok, " vet@klinik.tr ", "parola"), (true, "vet@klinik.tr".into(), "cached", true));
        assert_eq!(o.izler(), vec!["hedef:izlenen=None".to_string(), format!("devret:{KP6_PORT}")], "arka uca devredilmedi ya da ağa çıkıldı");
        assert_eq!(*o.devirde_oturum.lock().unwrap(), vec![true], "oturum belleğe yazılmadan devredildi");
        assert!(state.session.lock().unwrap().as_ref().is_some_and(|s| s.cevrimdisi_mi() && s.email == "vet@klinik.tr"));
        assert!(secret_store::load(&kok).is_none(), "çevrimdışı açılış 'Beni hatırla' kaydı üretti");
        // İnternet gelince arayüz durumu yeniden sorar: hesap açık kalır, "sunucudan doğrulandı" denmez, çevrimdışı rozeti takılı kalmaz.
        let d = tauri::async_runtime::block_on(auth_status_ile(&o, &state, kok.clone())).unwrap();
        assert_eq!(kp5_b4_durum(&d), (true, "vet@klinik.tr".into(), "cached", false));

        let (o, state) = (Kp6Ortam::default(), AppState::default());
        *state.session.lock().unwrap() = Some(kp5_b4_oturum("pencere", 0));
        assert!(t245_40_cevrimdisi(&o, &state, &kok, "vet@klinik.tr", "parola").0);
        assert_eq!(state.session.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()), Some("pencere".into()), "gerçek oturum ezildi");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// 2.4.5 #40: hesabı internetsiz açma hakkı biter → başlatıcıda çıkış (jetonsuz oturumda ağa çıkılmaz) · pencerede çıkış · sunucunun
    /// iptal ettiği oturum · sunucunun artık kabul etmediği şifre. Yazım hatası ve internet kesintisi hakkı BİTİRMEZ.
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_40_cikis_iptal_ve_eskiyen_sifre_KAYDI_SILER_yazim_hatasi_SILMEZ() {
        let kok = kp5_b4_kok("245_40_sil");
        let acilir = || offline_account::dogrula(&kok, "vet@klinik.tr", "parola");
        let yaz = || assert!(offline_account::kaydet(&kok, "vet@klinik.tr", "parola", 100) && acilir());
        let o = Kp6Ortam::default();
        let state = AppState::default();
        yaz();
        *state.session.lock().unwrap() = Some(auth::Session::cevrimdisi("vet@klinik.tr"));
        tauri::async_runtime::block_on(auth_logout_ile(&o, &state, kok.clone())).unwrap();
        assert!(!acilir(), "başlatıcıda çıkıştan sonra hesap internetsiz açılıyor");
        assert_eq!(o.izler(), vec!["hedef:izlenen=None".to_string()], "jetonsuz oturum için ağa çıkıldı");
        // Pencerede çıkış: hesabın adı bellekten ya da (bellek boşken) "Beni hatırla" kaydından bilinir.
        for diskte in [false, true] {
            yaz();
            let bellek = Mutex::new((!diskte).then(|| kp5_b4_oturum("p", 0)));
            assert!(!diskte || secret_store::save(&kok, &kp5_b4_oturum("p", 0)));
            assert!(pencere_cikisini_uygula(&kok, &bellek));
            assert!(!acilir(), "pencerede çıkıştan sonra hesap internetsiz açılıyor (diskte={diskte})");
        }
        yaz();
        oturum_yenileme_sonucu(&Mutex::new(None), &kok, kp5_b4_oturum("iptal", 500), |_, _| (Err(auth::AuthError::SessionRevoked), None));
        assert!(!acilir(), "iptal edilen oturumun hesabı internetsiz açılıyor");
        yaz();
        for (sifre, hata, kalir) in [
            ("yazim-hatasi", auth::AuthError::BadCredentials, true),
            ("parola", auth::AuthError::Offline, true),
            ("parola", auth::AuthError::BadCredentials, false),
        ] {
            *o.giris.lock().unwrap() = Some(Err(hata));
            assert!(t245_40_giris(&o, &state, &kok, sifre, true).is_err());
            assert_eq!(acilir(), kalir, "{sifre}");
        }
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// 2.4.5 #Z1 ÖNCE-KIRMIZI: eski sitede boşlukla biten şifre koyulabiliyordu, pano ise doğru şifreye boşluk ekliyor. Başlatıcı yazılanı
    /// dener, sunucu reddederse boşluksuzunu; internetsiz kayıt KABUL EDİLEN hâli tutar. İki hâl de reddedilirse (şifre başka yerde değişmiş)
    /// kayıt silinir; ağ kesintisi ikinci denemeye ve kayda dokunmaz.
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_Z1_giris_sifreyi_YAZILDIGI_gibi_sonra_BOSLUKSUZ_dener_kayit_KABUL_edileni_tutar() {
        let kok = kp5_b4_kok("245_z1");
        let gir = |dogru: Option<&str>, yazilan: &str| {
            let o = Kp6Ortam { dogru_sifre: dogru.map(String::from), ..Default::default() };
            let sonuc = t245_40_giris(&o, &AppState::default(), &kok, yazilan, false);
            let denenen = o.izler().iter().filter(|i| i.starts_with("giris:")).count();
            (sonuc.map(|_| ()).map_err(|h| h.kod), denenen)
        };
        let acar = |s: &str| offline_account::dogrula(&kok, "vet@klinik.tr", s);
        assert_eq!(gir(Some("Gizli 1 "), "Gizli 1 "), (Ok(()), 1), "boşlukla biten şifre yazıldığı gibi gitmedi");
        assert!(acar("Gizli 1 ") && !acar("Gizli 1"), "kayıt sunucunun kabul ettiği şifreyi tutmuyor");
        assert_eq!(gir(Some("Gizli 1"), " Gizli 1 "), (Ok(()), 2), "panodan gelen boşluk girişi engelledi");
        assert!(acar("Gizli 1") && acar(" Gizli 1 "), "kayıt boşluksuz hâli tutmuyor");
        assert_eq!(gir(Some("Gizli 1"), "Baska"), (Err("kimlik_hatali"), 1), "boşluksuz yanlış şifre iki kez gönderildi");
        assert_eq!(gir(Some("Gizli 1"), "  "), (Err("kimlik_hatali"), 1), "yalnız boşluk ikinci kez (boş) gönderildi");
        assert!(acar("Gizli 1"), "yazım hatası kaydı sildi");
        assert_eq!(gir(Some("Degisti"), "Gizli 1 "), (Err("kimlik_hatali"), 2));
        assert!(!acar("Gizli 1"), "sunucunun artık kabul etmediği şifre internetsiz açıyor");
        assert_eq!(gir(Some("Bitis "), "Bitis "), (Ok(()), 1));
        assert_eq!(gir(Some("Degisti"), "Bitis "), (Err("kimlik_hatali"), 2));
        assert!(!acar("Bitis "), "boşlukla biten eski şifrenin kaydı kaldı");
        let o = Kp6Ortam::default();
        *o.giris.lock().unwrap() = Some(Err(auth::AuthError::Offline));
        assert_eq!(t245_40_giris(&o, &AppState::default(), &kok, "Gizli 1 ", false).map(|_| ()).map_err(|h| h.kod), Err("cevrimdisi"));
        assert_eq!(o.izler().len(), 1, "ağ yokken ikinci deneme yapıldı: {:?}", o.izler());
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// 147O O-1 ÖNCE-KIRMIZI: Supabase adresi küçük harfe çevirip arar (Go `strings.ToLower`: `İ` → `i`), oturum `ismail@…` ile döner; internetsiz
    /// açma kaydı YAZILAN `İsmail@…` adıyla saklanıyordu. Çıkışta kayıt silinmiyor, adresi küçük harfle yazan da internetsiz açamıyordu.
    #[cfg(windows)]
    #[test]
    fn KRITIK_147O_1_buyuk_I_ile_yazilan_adres_CIKISTA_silinir_ve_kucuk_harfle_ACILIR() {
        let kok = kp5_b4_kok("147o_1");
        let gir = || {
            let (o, state) = (Kp6Ortam::default(), AppState::default());
            *o.giris.lock().unwrap() = Some(Ok(auth::Session { email: "ismail@klinik.tr".into(), ..kp5_b4_oturum("g", 0) }));
            tauri::async_runtime::block_on(auth_login_ile(&o, &state, kok.clone(), "İsmail@klinik.tr".into(), "parola".into(), false)).ok().unwrap();
            (o, state)
        };
        let _ = gir();
        let kucuk = offline_account::dogrula(&kok, "ismail@klinik.tr", "parola");
        let (o3, state3) = (Kp6Ortam::default(), AppState::default());
        assert_eq!(t245_40_cevrimdisi(&o3, &state3, &kok, "İsmail@klinik.tr", "parola").1, "ismail@klinik.tr", "hesap sunucudakinden başka adla açıldı");
        assert!(kucuk, "küçük harfle yazan internetsiz açamıyor");
        for yol in ["baslatici", "pencere", "sifre_degisti"] {
            let (o, state) = gir();
            match yol {
                "baslatici" => drop(tauri::async_runtime::block_on(auth_logout_ile(&o, &state, kok.clone())).unwrap()),
                "pencere" => assert!(pencere_cikisini_uygula(&kok, &state.session)),
                _ => offline_account::eskiyse_sil(&kok, "ismail@klinik.tr", i64::MAX),
            }
            let (o2, state2) = (Kp6Ortam::default(), AppState::default());
            assert!(!t245_40_cevrimdisi(&o2, &state2, &kok, "İsmail@klinik.tr", "parola").0, "{yol}: silinmesi gereken kayıt hesabı açıyor");
        }
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KP-7 A2: auth komutlarının İNCE kabukları (shell.rs — ölçüm dışı) `#[tauri::command]`dır ve gövdeye gerçek kök + `AppHandle` ile
    /// bağlanır; `AppHandle` bağı her yeni dış bağı TEK üretim çağrısına verir. Aranan metin shell.rs'te (bu dosyada değil — kör çapa yok).
    #[test]
    fn KRITIK_KP7_A2_auth_kabuklari_GOVDEYE_ve_URETIM_baglarina_baglanir() {
        let kab = kabuk_soy();
        for (komut, govde) in [
            ("auth_status", "auth_status_ile(&app, state.inner(), install::default_install_root(&home_dir())).await"),
            (
                "auth_login",
                "auth_login_ile(&app, state.inner(), install::default_install_root(&home_dir()), email, password, remember).await",
            ),
            ("auth_offline", "auth_offline_ile(&app, state.inner(), install::default_install_root(&home_dir()), email, password).await"),
            ("auth_logout", "auth_logout_ile(&app, state.inner(), install::default_install_root(&home_dir())).await"),
        ] {
            let i = kab.find(&format!("async fn {komut}(")).unwrap_or_else(|| panic!("{komut} kabuğu shell.rs'te yok"));
            assert!(kab[..i].ends_with("#[tauri::command]\n"), "{komut} Tauri komutu değil");
            let blok = &kab[i..i + kab[i..].find("\n}\n").unwrap()];
            assert!(blok.contains(govde), "{komut} kabuğu gövdeye gerçek kök + AppHandle ile bağlanmıyor: {blok}");
        }
        let imp = &kab[kab.find("impl KomutOrtami for tauri::AppHandle {").expect("üretim bağı yok")..];
        for (yontem, cagri) in [
            ("fn oturumu_yenile(", "(auth::refresh_budgeted(refresh_token, eposta), auth::son_yenileme_reddi())"),
            ("fn giris_yap(", "auth::login_budgeted(eposta, parola)"),
            ("fn oturum_hedef_portu(", "backend::session_target_port(izlenen, root)"),
            ("fn backend_oturumunu_temizle(", "backend::clear_desktop_session(port)"),
            ("fn aga_cikis_bildir(", "let _ = auth::logout(jeton);"),
            // GI4-D1 (istem 110 R1): seans sorusunun backend'i güncelleme kapısıyla AYNI kimlik yoklaması
            ("fn seans_kapisi_backendi(", "backend::guncelleme_kapisi_backendi(root, install::DEFAULT_PORT)"),
        ] {
            let j = imp.find(yontem).unwrap_or_else(|| panic!("{yontem} üretim bağı yok"));
            let g = &imp[j..j + imp[j..].find("\n    }\n").unwrap()];
            assert!(g.contains(cagri), "{yontem} üretim bağı {cagri} çağırmıyor: {g}");
        }
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-5 B4b: güvenlik yolu yardımcılarının kalan KOLLARI davranışla — `son_oturumu_yakala` (oturum / çıkış) ve
    // `yakma_bitene_kadar_bekle` (yakma BİTTİ / azami bütçe DOLDU). Sahte HTTP backend (rastgele port; yol başına sıralı yanıt).
    // ═════════════════════════════════════════════════════════════════════════════════════

    /// Sıralı yanıt veren sahte backend: `yanitla(yol, o yola kaçıncı istek)` → gövde (200). `kapat` ile durur; gelen yollar kaydedilir.
    fn kp5_yanitlayan(
        yanitla: impl Fn(&str, usize) -> String + Send + 'static,
    ) -> (u16, Arc<AtomicBool>, Arc<Mutex<Vec<String>>>, std::thread::JoinHandle<()>) {
        use std::io::{Read, Write};
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        ln.set_nonblocking(true).unwrap();
        let (kapat, yollar) = (Arc::new(AtomicBool::new(false)), Arc::new(Mutex::new(Vec::<String>::new())));
        let (k, y) = (kapat.clone(), yollar.clone());
        let h = std::thread::spawn(move || {
            let bitis = std::time::Instant::now() + std::time::Duration::from_secs(60);
            while !k.load(Ordering::SeqCst) && std::time::Instant::now() < bitis {
                let Ok((mut c, _)) = ln.accept() else {
                    std::thread::sleep(std::time::Duration::from_millis(5));
                    continue;
                };
                let _ = c.set_nonblocking(false);
                let _ = c.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                let mut buf = vec![0u8; 8192];
                let n = c.read(&mut buf).unwrap_or(0);
                if n == 0 {
                    continue;
                }
                let istek = String::from_utf8_lossy(&buf[..n]).to_string();
                let yol = istek.lines().next().unwrap_or("").split_whitespace().nth(1).unwrap_or("").to_string();
                let kac = {
                    let mut g = y.lock().unwrap();
                    g.push(yol.clone());
                    g.iter().filter(|x| **x == yol).count() - 1
                };
                let govde = yanitla(&yol, kac);
                let _ = c.write_all(
                    format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{govde}", govde.len())
                        .as_bytes(),
                );
                let _ = c.flush();
            }
        });
        (port, kapat, yollar, h)
    }

    /// KRİTİK (KP-5 B4b · F5): söküm öncesi son oturum çekimi — backend döndürülmüş oturumu verirse "Beni hatırla" kaydı ve bellek
    /// TAZELENİR (sonraki açılışta bayat jeton → SessionRevoked olmaz); pencerede çıkış yapılmışsa ({"cikis": true}) kayıt ve bellek SİLİNİR.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP5_B4b_son_oturum_yakalama_OTURUM_tazeler_CIKIS_temizler() {
        let kok = kp5_b4_kok("yakala");
        assert!(secret_store::save(&kok, &kp5_b4_oturum("r1", 0)));
        let bellek = Mutex::new(Some(kp5_b4_oturum("r1", 0)));
        let (port, kapat, yollar, h) = kp5_yanitlayan(|yol, _| {
            if yol == "/api/auth/desktop-session" {
                r#"{"access_token":"a-r2","refresh_token":"r2","email":"vet@klinik.tr","expires_at":0}"#.to_string()
            } else {
                "{}".to_string()
            }
        });
        son_oturumu_yakala(port, &kok, &bellek);
        assert_eq!(secret_store::load(&kok).map(|s| s.refresh_token), Some("r2".into()), "döndürülmüş jeton diske işlenmedi");
        assert_eq!(bellek.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()), Some("r2".into()), "bellek tazelenmedi");
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert_eq!(*yollar.lock().unwrap(), vec!["/api/auth/desktop-session".to_string()]);
        let (port, kapat, _y, h) = kp5_yanitlayan(|_, _| r#"{"cikis":true}"#.to_string());
        son_oturumu_yakala(port, &kok, &bellek);
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert!(secret_store::load(&kok).is_none(), "pencere çıkışından sonra 'Beni hatırla' kaydı kaldı");
        assert!(bellek.lock().unwrap().is_none(), "pencere çıkışından sonra bellekte oturum kaldı");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (KP-5 B4b · L3 / Y82): söküm STOP'tan sonra yakmayı bekler — yakma sürerken yoklar, BİTİNCE döner (en az bir aralık
    /// bekledi); bütçe zaten dolmuşsa (aynı kapanışın önceki beklemesi tüketti — KI G1) yakma sürse de BEKLEMEDEN döner (tek yoklama).
    #[test]
    fn KRITIK_KP5_B4b_yakma_beklemesi_BITTI_ve_BUTCE_DOLDU() {
        let yakiyor = |sure: bool| format!(r#"{{"service":"PEMF-Vet","firmwareGuncelleme":{{"yakiliyor":{sure}}}}}"#);
        let (port, kapat, yollar, h) = kp5_yanitlayan(move |_, kac| yakiyor(kac == 0));
        let t0 = std::time::Instant::now();
        yakma_bitene_kadar_bekle(port, &backend::YakmaBeklemeSiniri::default());
        let sure = t0.elapsed();
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert_eq!(yollar.lock().unwrap().len(), 2, "yakma sürerken yeniden yoklanmadı");
        assert!(sure >= std::time::Duration::from_millis(900), "yakma sürerken BEKLEMEDİ ({sure:?})");
        let (port, kapat, yollar, h) = kp5_yanitlayan(move |_, _| r#"{"firmwareGuncelleme":{"yakiliyor":true}}"#.to_string());
        let sinir = backend::YakmaBeklemeSiniri::default();
        let _ = sinir.son_an(std::time::Instant::now(), std::time::Duration::ZERO); // bütçe önceki beklemede tükendi
        let t0 = std::time::Instant::now();
        yakma_bitene_kadar_bekle(port, &sinir);
        let sure = t0.elapsed();
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert_eq!(yollar.lock().unwrap().len(), 1, "bütçe dolmuşken yeniden yoklandı");
        assert!(sure < std::time::Duration::from_millis(900), "bütçe dolmuşken BEKLEDİ ({sure:?}) — kapanış ikinci azamiyi bekler");
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-6 D (madde 6) · `firmware_uyumsuz_geri_al` (LN L2 · Y16 + Y81) — Tauri'siz düz işlev: yeniden düzenleme GEREKMEDİ, GERÇEK
    // işlev KP-5 B1 aparatıyla (sahte süreç + sahte backend + çekirdeğin `test-kancasi` artakalan gözlemcisi) davranışla sabitlenir.
    // ═════════════════════════════════════════════════════════════════════════════════════

    /// KRİTİK (L2 · Y16 + Y81): kart yazılımı uyumsuz → sıra ⚠️ E-stop (STOP) → yakma yoklaması → son oturum çekimi (süreç CANLIYKEN)
    /// → kill → artakalan (süreç ÖLDÜKTEN sonra) → ANCAK SONRA deneme sayacı + eski sürüme dönüş (artakalan anında `runtime.old` henüz
    /// yerinde, sayaç yazılmamış) → `GeriAlindi { kod: firmware_uyumsuz }` + eylem söyleyen neden; eski sürüm geri gelir, bozuk yeni silinir.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D_firmware_uyumsuz_geri_al_SIRA_estop_kill_SONRA_sayac_ve_ESKI_surume_donus() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let (cocuk, pid, ad) = kp5_sahte_surec();
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let kayit: Kp5Kayit = Arc::new(Mutex::new(Vec::new()));
        let sunucu = kp5_sahte_backend(ln, ad.clone(), pid, kayit.clone());
        let kok = std::env::temp_dir().join(format!("pemf_kp6_d_fw_{}_{port}", std::process::id()));
        let _ = std::fs::remove_dir_all(&kok);
        let exe_yolu = |k: &std::path::Path| k.join("PEMF_Backend").join(pemf_launcher_core::platform::backend_exe_name());
        let yeni = install::runtime_dir(&kok);
        let eski = install::runtime_old_dir(&kok);
        for (dizin, icerik) in [(&yeni, b"YENI-SURUM".as_slice()), (&eski, b"ESKI-SURUM".as_slice())] {
            std::fs::create_dir_all(exe_yolu(dizin).parent().unwrap()).unwrap();
            std::fs::write(exe_yolu(dizin), icerik).unwrap();
        }
        install::record_base_sha(&kok, &"b".repeat(64));
        let plat = pemf_launcher_core::platform::current();
        let sha = "f".repeat(64);
        let manifest = format!(
            r#"{{"schema":2,"version":"9.9.9","runtimes":{{"{plat}":{{"url":"https://example.invalid/base.zip","sha256":"{sha}","size":5,"kind":"zip"}}}},"models":{{}},"model_parts":{{}}}}"#
        );
        std::fs::write(kok.join("backend.port"), port.to_string()).unwrap();
        let artakalan_ani: Arc<Mutex<Option<(bool, bool, bool)>>> = Arc::new(Mutex::new(None));
        let (ad_g, a_g, kok_g) = (ad.clone(), artakalan_ani.clone(), kok.clone());
        backend::test_kancasi::gozlemci_kur(Some(Box::new(move |k: &std::path::Path| {
            // CY2: tek satır (rustc 1.100 örtük else kolu kapanış satırında açık sayılıyordu)
            if k == kok_g { *a_g.lock().unwrap() = Some((kp5_cocuk_canli_mi(&ad_g, pid), install::runtime_old_dir(&kok_g).is_dir(), install::read_runtime_attempt(&kok_g).is_none())); }
        })));
        let geri = flow::GeriAlmaBilgisi { tam_takas: true, ..Default::default() };
        let t0 = std::time::Instant::now();
        let sonuc = firmware_uyumsuz_geri_al(cocuk, port, &kok, &manifest, &geri, Arc::new(Mutex::new(None)));
        let sure = t0.elapsed();
        backend::test_kancasi::gozlemci_kur(None);
        assert!(sure < std::time::Duration::from_secs(30), "süreç öldürülmedi — geri alma {sure:?} bekledi");
        let _ = sunucu.join();
        // 1) E-stop ÖNCE: STOP → yakma yoklaması → son oturum çekimi, üçü de süreç CANLIYKEN; başka istek YOK.
        assert_eq!(
            kp5_yollar(&kayit),
            vec![
                kp5_cift("POST", "/api/hardware/kapanis_durdur"),
                kp5_cift("GET", "/api/health"),
                kp5_cift("GET", "/api/auth/desktop-session")
            ],
            "geri almada istek sırası E-stop → yakma → son oturum değil"
        );
        assert!(kayit.lock().unwrap().iter().all(|(_, _, _, c)| *c), "bir istek süreç ÖLDÜKTEN sonra geldi (kill E-stop'tan önce)");
        // 2) Kill + artakalan: süreç öldü; artakalan anında süreç ölü, eski sürüm HENÜZ geri konmamış, sayaç HENÜZ yazılmamış.
        assert!(!kp5_cocuk_canli_mi(&ad, pid), "yeni sürümün backend'i öldürülmedi");
        assert_eq!(
            *artakalan_ani.lock().unwrap(),
            Some((false, true, true)),
            "(süreç canlı, runtime.old yerinde, sayaç yok) artakalan anında beklenen değil — geri alma / sayaç kill'den ÖNCE"
        );
        // 3) Döngü kırıcı sayaç bu hedef için 1 (aynı hedef 2 kez geri alınınca otomatik kurulum durur).
        assert_eq!(install::read_runtime_attempt(&kok), Some((format!("base:{sha}"), 1)), "geri alma deneme sayacı");
        // 4) Eski sürüm geri geldi, bozuk yeni kenara alınıp silindi; port dosyası (ölü backend) temizlendi.
        assert_eq!(std::fs::read(exe_yolu(&yeni)).unwrap(), b"ESKI-SURUM", "eski sürüme dönülmedi");
        assert!(!eski.exists() && !kok.join("runtime.bozuk").exists(), "geri alma artığı kaldı");
        assert!(!kok.join("backend.port").exists(), "ölü backend'in port dosyası kaldı");
        // 5) Sonuç: GeriAlindi + arayüz notu kodu + eylem söyleyen neden; geri alma hatası YOK.
        match sonuc {
            GuncellemeSonucu::GeriAlindi { sebep, geri_alma_hatasi, kod } => {
                assert_eq!(sebep, pemf_launcher_core::lang::t("rust.hata.guncellemeFirmwareUyumsuz"));
                assert!(!sebep.is_empty() && sebep != "rust.hata.guncellemeFirmwareUyumsuz", "neden metni katalogdan çözülmedi");
                assert_eq!(geri_alma_hatasi, None);
                assert_eq!(kod, Some(KOD_FIRMWARE_UYUMSUZ));
                assert_eq!(KOD_FIRMWARE_UYUMSUZ, "firmware_uyumsuz", "arayüz sözleşmesi (rtRollbackFirmware) kodu");
            }
            _ => panic!("firmware uyumsuzluğu GeriAlindi dönmedi"),
        }
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KARŞIT (L2): eski sürüm yoksa (runtime.old yok, app yedeği de yok) geri alma hatası SÖYLENİR (sessiz "dönüldü" YOK) ama E-stop →
    /// kill yine yapılır ve sayaç yine yazılır (döngü kırıcı çalışır).
    #[cfg(windows)]
    #[test]
    fn KP6_D_firmware_uyumsuz_geri_al_YEDEK_YOKSA_hata_SOYLENIR_estop_ve_sayac_YINE() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let (cocuk, pid, ad) = kp5_sahte_surec();
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let kayit: Kp5Kayit = Arc::new(Mutex::new(Vec::new()));
        let sunucu = kp5_sahte_backend(ln, ad.clone(), pid, kayit.clone());
        let kok = std::env::temp_dir().join(format!("pemf_kp6_d_fw_yok_{}_{port}", std::process::id()));
        let _ = std::fs::remove_dir_all(&kok);
        let exe = install::backend_path(&kok);
        std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
        std::fs::write(&exe, b"YENI-SURUM").unwrap();
        install::record_base_sha(&kok, &"b".repeat(64));
        let plat = pemf_launcher_core::platform::current();
        let sha = "e".repeat(64);
        let manifest = format!(
            r#"{{"schema":2,"version":"9.9.9","runtimes":{{"{plat}":{{"url":"https://example.invalid/base.zip","sha256":"{sha}","size":5,"kind":"zip"}}}},"models":{{}},"model_parts":{{}}}}"#
        );
        let geri = flow::GeriAlmaBilgisi { app_yedegi: true, app_degisti: true, ..Default::default() };
        let sonuc = firmware_uyumsuz_geri_al(cocuk, port, &kok, &manifest, &geri, Arc::new(Mutex::new(None)));
        let _ = sunucu.join();
        assert_eq!(kp5_yollar(&kayit).first(), Some(&kp5_cift("POST", "/api/hardware/kapanis_durdur")), "E-stop yapılmadı");
        assert!(!kp5_cocuk_canli_mi(&ad, pid), "backend öldürülmedi");
        assert_eq!(install::read_runtime_attempt(&kok), Some((format!("base:{sha}"), 1)), "yedek yokken sayaç yazılmadı");
        match sonuc {
            GuncellemeSonucu::GeriAlindi { geri_alma_hatasi, kod, .. } => {
                let h = geri_alma_hatasi.expect("yedek yokken geri alma hatası SÖYLENMEDİ (sessiz 'eski sürüme dönüldü')");
                assert!(h.contains(&pemf_launcher_core::lang::t("rust.kurulum.appYedegiYok")), "{h}");
                assert_eq!(kod, Some(KOD_FIRMWARE_UYUMSUZ));
            }
            _ => panic!("GeriAlindi dönmedi"),
        }
        assert_eq!(std::fs::read(&exe).unwrap(), b"YENI-SURUM", "yedek yokken canlı ağaca dokunuldu");
        let _ = std::fs::remove_dir_all(&kok);
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-6 D2 (madde 6) · `oturum_rotasyon_senkronu_baslat_ile` — rotasyon senkronunun GÖVDESİ (kök + aralık enjekte). Sahte backend
    // rastgele portta GERÇEK HTTP ile yanıtlar (`backend::devir_cek(port)` aynen koşar); kök geçici, "Beni hatırla" kaydı gerçek DPAPI.
    // ═════════════════════════════════════════════════════════════════════════════════════

    fn kp6_oturum(refresh: &str) -> String {
        format!(r#"{{"access_token":"a-{refresh}","refresh_token":"{refresh}","email":"vet@klinik.test","expires_at":2000000000}}"#)
    }

    fn kp6_bekle(kosul: impl Fn() -> bool, azami: std::time::Duration) -> bool {
        let bitis = std::time::Instant::now() + azami;
        while std::time::Instant::now() < bitis {
            if kosul() {
                return true;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        kosul()
    }

    /// KRİTİK (F4 + C3/L7 + S4 + 2026-10-18 çıkış, DAVRANIŞLA): döndürülen oturum diske ("Beni hatırla" işaretliyken) VE belleğe işlenir →
    /// pencerede çıkış ({"cikis": true}) kaydı + belleği temizler (günlüğe yazar) → oturumsuz ama CANLI backend (meşgul / `{}`) eşikten
    /// (5) fazla yoklamada thread'i ÖLDÜRMEZ ("meşgul ≠ ölü") → aktifken ikinci başlatma thread AÇMAZ → backend ölünce (TCP reddi) thread
    /// çıkar ve guard serbest kalır → sonraki backend için yeniden başlar.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D2_rotasyon_OTURUM_isler_CIKIS_temizler_MESGUL_yasar_OLU_cikar_guard_SERBEST() {
        let kok = std::env::temp_dir().join(format!("pemf_kp6_d2_{}_{}", std::process::id(), line!()));
        let _ = std::fs::remove_dir_all(&kok);
        std::fs::create_dir_all(&kok).unwrap();
        std::fs::write(secret_store::hatirla_isareti_path(&kok), b"1").unwrap();
        let bellek: Arc<Mutex<Option<auth::Session>>> = Arc::new(Mutex::new(None));
        // (disk refresh, bellek refresh) — 2. yoklama anında (1. turun işlenmesi bitmiş) okunur.
        let ara: Arc<Mutex<Option<(Option<String>, Option<String>)>>> = Arc::new(Mutex::new(None));
        let (kok_y, bellek_y, ara_y) = (kok.clone(), bellek.clone(), ara.clone());
        let (port, kapat, yollar, h) = kp5_yanitlayan(move |yol, kac| {
            if yol != "/api/auth/desktop-session" {
                return "{}".to_string();
            }
            if kac == 1 {
                *ara_y.lock().unwrap() = Some((
                    secret_store::load(&kok_y).map(|s| s.refresh_token),
                    bellek_y.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()),
                ));
            }
            match kac {
                0 => kp6_oturum("r-1"),
                2 => r#"{"cikis":true}"#.to_string(),
                _ => "{}".to_string(), // oturum yok ama backend CANLI (meşgul / boş)
            }
        });
        let aktif = Arc::new(AtomicBool::new(false));
        let aralik = std::time::Duration::from_millis(40);
        let t = oturum_rotasyon_senkronu_baslat_ile(aktif.clone(), port, bellek.clone(), kok.clone(), aralik).expect("ilk başlatma thread açmadı");
        assert!(aktif.load(Ordering::Acquire), "guard bayrağı kalkmadı");
        // Aktifken ikinci başlatma (sahiplenme dalı her Başlat'ta koşar) thread AÇMAZ.
        assert!(
            oturum_rotasyon_senkronu_baslat_ile(aktif.clone(), port, bellek.clone(), kok.clone(), aralik).is_none(),
            "aktifken ikinci rotasyon thread'i açıldı (L7)"
        );
        // Eşikten (5) fazla — 9 — "oturumsuz ama canlı" yoklama: thread YAŞAMALI.
        let say = || yollar.lock().unwrap().iter().filter(|y| y.as_str() == "/api/auth/desktop-session").count();
        assert!(kp6_bekle(|| say() >= 12, std::time::Duration::from_secs(20)), "rotasyon yoklaması sürmedi ({})", say());
        assert!(aktif.load(Ordering::Acquire) && !t.is_finished(), "canlı (meşgul) backend'te thread öldü — 'meşgul ≠ ölü' (F4)");
        assert_eq!(
            *ara.lock().unwrap(),
            Some((Some("r-1".to_string()), Some("r-1".to_string()))),
            "döndürülen oturum diske ve belleğe işlenmedi (S4)"
        );
        assert!(secret_store::load(&kok).is_none(), "pencerede çıkıştan sonra 'Beni hatırla' kaydı kaldı");
        assert!(bellek.lock().unwrap().is_none(), "pencerede çıkıştan sonra bellekte oturum kaldı");
        let gunluk = std::fs::read_to_string(secret_store::oturum_gunlugu_path(&kok)).unwrap_or_default();
        assert!(gunluk.contains("pencerede cikis"), "çıkış günlüğe yazılmadı: {gunluk}");
        // Backend öldü (dinleyici kapandı → TCP reddi): 5 ardışık kesin-ölü yoklamada thread çıkar, guard serbest.
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert!(kp6_bekle(|| t.is_finished(), std::time::Duration::from_secs(20)), "backend ölünce rotasyon thread'i çıkmadı (sızıntı)");
        let _ = t.join();
        assert!(!aktif.load(Ordering::Acquire), "thread bitti ama guard serbest bırakılmadı — sonraki backend için rotasyon başlamaz");
        // Serbest guard → sonraki backend (ölü port) için yeniden başlar ve o da kendiliğinden biter.
        let t2 = oturum_rotasyon_senkronu_baslat_ile(aktif.clone(), port, bellek.clone(), kok.clone(), aralik).expect("guard serbestken başlamadı");
        assert!(kp6_bekle(|| t2.is_finished(), std::time::Duration::from_secs(20)), "ölü backend'te ikinci thread çıkmadı");
        let _ = t2.join();
        assert!(!aktif.load(Ordering::Acquire));
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KARŞIT (F4 eşiği): backend BAŞTAN ölüyse thread tam 5 kesin-ölü yoklamadan sonra çıkar — daha erken DEĞİL (bir yoklamalık
    /// kesinti thread'i öldürmez); işlenecek oturum yoktur, kök / bellek değişmez.
    #[test]
    fn KP6_D2_rotasyon_OLU_backendte_ESIK_5_yoklama_ve_kok_DEGISMEZ() {
        let kok = std::env::temp_dir().join(format!("pemf_kp6_d2_olu_{}_{}", std::process::id(), line!()));
        let _ = std::fs::remove_dir_all(&kok);
        std::fs::create_dir_all(&kok).unwrap();
        let port = kapali_port();
        let aktif = Arc::new(AtomicBool::new(false));
        let bellek: Arc<Mutex<Option<auth::Session>>> = Arc::new(Mutex::new(None));
        // Aralık, Windows'ta reddedilen loopback bağlantısının (~2 sn) yanında büyük seçilir: alt sınır 5 × aralık eşiği ölçer.
        let aralik = std::time::Duration::from_millis(1500);
        let t0 = std::time::Instant::now();
        let t = oturum_rotasyon_senkronu_baslat_ile(aktif.clone(), port, bellek.clone(), kok.clone(), aralik).expect("thread açılmadı");
        assert!(kp6_bekle(|| t.is_finished(), std::time::Duration::from_secs(60)), "ölü backend'te thread çıkmadı");
        let sure = t0.elapsed();
        let _ = t.join();
        assert!(sure >= aralik * 5, "thread eşikten ÖNCE çıktı ({sure:?} < 5 yoklama) — tek kesinti senkronu öldürür");
        assert!(!aktif.load(Ordering::Acquire));
        assert!(bellek.lock().unwrap().is_none());
        assert_eq!(std::fs::read_dir(&kok).unwrap().count(), 0, "ölü backend'te köke yazıldı");
        let _ = std::fs::remove_dir_all(&kok);
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-6 D3 (madde 6) · `prefetch_runtime_update_ile` — arka plan ön-indirmesinin GÖVDESİ (kök + indirici enjekte). Geçici kök, sahte
    // indirici (gerçek `flow::prefetch_updates` ile AYNI imza); ağ / gerçek kurulum YOK.
    // ═════════════════════════════════════════════════════════════════════════════════════

    fn kp6_kok(ad: &str) -> std::path::PathBuf {
        let k = std::env::temp_dir().join(format!("pemf_kp6_{ad}_{}_{}", std::process::id(), line!()));
        let _ = std::fs::remove_dir_all(&k);
        std::fs::create_dir_all(&k).unwrap();
        k
    }

    /// KRİTİK (saha 2026-08-16 / 08-28 + Y253): ön-indirme ilerlemeyi AYRI kanala (`prefetch`) yazar — kurulum kanalına (`progress`)
    /// DOKUNMAZ; kanal başta sıfırlanır, bitişte KAPANIR (yüzde ekranda donmaz); indirici denetim kablosu `state.control`ü okur (Continue);
    /// başarı `prefetched`.
    #[test]
    fn KRITIK_KP6_D3_on_indirme_AYRI_kanal_basta_sifir_bitiste_KAPANIR_kurulum_kanalina_DOKUNMAZ() {
        let kok = kp6_kok("d3_kanal");
        let st = AppState::default();
        *st.progress.lock().unwrap() = Some(serde_json::json!("kurulum-ekrani"));
        *st.prefetch.lock().unwrap() = Some(serde_json::json!("onceki-tur"));
        let (kanal, kurulum) = (st.prefetch.clone(), st.progress.clone());
        let gozlem: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let g = gozlem.clone();
        let kok_ad = kok.file_name().unwrap().to_owned();
        let sonuc = tauri::async_runtime::block_on(prefetch_runtime_update_ile(
            &st,
            kok.clone(),
            "MANIFEST".to_string(),
            move |m: &str, r: &std::path::Path, on: &mut dyn FnMut(flow::Progress), c: &dyn Fn() -> net::Control| {
                let mut v = g.lock().unwrap();
                v.push(format!("manifest={m} kok_ayni={}", r.ends_with(&kok_ad)));
                v.push(format!("basta={:?}", kanal.lock().unwrap().clone()));
                on(flow::Progress::Downloading { what: "deps".into(), done: 10, total: 100 });
                let yazilan = kanal.lock().unwrap().clone();
                v.push(format!("yazilan_done={}", yazilan.as_ref().map(|x| x.to_string().contains("\"done\":10")).unwrap_or(false)));
                v.push(format!("kurulum={:?}", kurulum.lock().unwrap().clone()));
                v.push(format!("denetim_continue={}", matches!(c(), net::Control::Continue)));
                Ok(())
            },
        ));
        assert_eq!(sonuc, Ok(serde_json::json!({ "status": "prefetched" })));
        assert_eq!(
            *gozlem.lock().unwrap(),
            vec![
                "manifest=MANIFEST kok_ayni=true".to_string(),
                "basta=None".to_string(),
                "yazilan_done=true".to_string(),
                "kurulum=Some(String(\"kurulum-ekrani\"))".to_string(),
                "denetim_continue=true".to_string(),
            ],
            "kanal sıfırlama / yazma / kurulum kanalı ayrımı / denetim kablosu"
        );
        assert!(st.prefetch.lock().unwrap().is_none(), "bitişte ön-indirme kanalı KAPANMADI (yüzde donar)");
        assert_eq!(*st.progress.lock().unwrap(), Some(serde_json::json!("kurulum-ekrani")), "kurulum kanalına dokunuldu");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (saha 2026-08-28): duraklat / iptal KULLANICI KARARIDIR → `paused` / `cancelled` (hata DEĞİL); durum kodu hata TİPİNDEN.
    /// Ön-indirme kullanıcının "duraklat" bayrağını SIFIRLAMAZ (tur açılınca ilk yığında durur). Başka hata `failed` + neden (Ok döner —
    /// isteğe bağlı indirme). Her durumda kanal bitişte kapanır.
    #[test]
    fn KRITIK_KP6_D3_duraklat_iptal_KARAR_hata_DEGIL_bayrak_SIFIRLANMAZ_diger_hata_failed() {
        let kok = kp6_kok("d3_durum");
        for (bayrak, beklenen) in [(CTL_PAUSE, "paused"), (CTL_CANCEL, "cancelled")] {
            let st = AppState::default();
            st.control.store(bayrak, Ordering::Relaxed);
            let sonuc = tauri::async_runtime::block_on(prefetch_runtime_update_ile(
                &st,
                kok.clone(),
                "M".to_string(),
                |_: &str, _: &std::path::Path, on: &mut dyn FnMut(flow::Progress), c: &dyn Fn() -> net::Control| {
                    on(flow::Progress::Downloading { what: "app".into(), done: 1, total: 2 });
                    Err(flow::FlowError::Net(match c() {
                        net::Control::Pause => net::NetError::Paused,
                        net::Control::Cancel => net::NetError::Cancelled,
                        net::Control::Continue => panic!("denetim kablosu bayrağı okumuyor (sabit Continue)"),
                    }))
                },
            ));
            assert_eq!(sonuc, Ok(serde_json::json!({ "status": beklenen })), "{beklenen}");
            assert_eq!(st.control.load(Ordering::Relaxed), bayrak, "ön-indirme kullanıcının {beklenen} kararını EZDİ");
            assert!(st.prefetch.lock().unwrap().is_none(), "{beklenen}: kanal kapanmadı");
        }
        let st = AppState::default();
        let sonuc = tauri::async_runtime::block_on(prefetch_runtime_update_ile(
            &st,
            kok.clone(),
            "M".to_string(),
            |_: &str, _: &std::path::Path, _: &mut dyn FnMut(flow::Progress), _: &dyn Fn() -> net::Control| {
                Err(flow::FlowError::Io(std::io::Error::other("KP6 sahte ag kopuk")))
            },
        ))
        .expect("ön-indirme hatası komutu düşürdü (isteğe bağlı indirme Ok dönmeli)");
        assert_eq!(sonuc["status"], "failed");
        assert!(sonuc["reason"].as_str().unwrap_or("").contains("KP6 sahte ag kopuk"), "neden taşınmadı: {sonuc}");
        assert!(st.prefetch.lock().unwrap().is_none());
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (denetim 2026-08-16 Bulgu 3): kurulum / onarım kilidi tutuluyken ön-indirme BU TURU ATLAR (`skipped`), indirici HİÇ
    /// çağrılmaz ve kanala dokunulmaz; kilit boşsa yalnız YOKLANIR — ön-indirme sürerken (kilitsiz) başka akış kilidi alabilir.
    #[test]
    fn KRITIK_KP6_D3_kurulum_SURERKEN_atlar_INDIRMEZ_kilidi_TUTMAZ() {
        let kok = kp6_kok("d3_kilit");
        let st = AppState::default();
        *st.prefetch.lock().unwrap() = Some(serde_json::json!("onceki"));
        let kilit = install::kurulum_kilidi_al(&kok).expect("aparat: kilit alınamadı");
        let cagrildi = Arc::new(AtomicBool::new(false));
        let c2 = cagrildi.clone();
        let sonuc = tauri::async_runtime::block_on(prefetch_runtime_update_ile(
            &st,
            kok.clone(),
            "M".to_string(),
            move |_: &str, _: &std::path::Path, _: &mut dyn FnMut(flow::Progress), _: &dyn Fn() -> net::Control| {
                c2.store(true, Ordering::SeqCst);
                Ok(())
            },
        ))
        .unwrap();
        assert_eq!(sonuc["status"], "skipped", "{sonuc}");
        assert!(!sonuc["reason"].as_str().unwrap_or("").is_empty(), "atlama nedeni yok");
        assert!(!cagrildi.load(Ordering::SeqCst), "kurulum sürerken ön-indirme İNDİRDİ");
        assert_eq!(*st.prefetch.lock().unwrap(), Some(serde_json::json!("onceki")), "atlanan turda kanala dokunuldu");
        drop(kilit);
        let kok_i = kok.clone();
        let sonuc = tauri::async_runtime::block_on(prefetch_runtime_update_ile(
            &st,
            kok.clone(),
            "M".to_string(),
            move |_: &str, _: &std::path::Path, _: &mut dyn FnMut(flow::Progress), _: &dyn Fn() -> net::Control| {
                // indirme sürerken kurulum kilidi ALINABİLİR (ön-indirme kilidi yalnız yokladı, tutmuyor)
                let k = install::kurulum_kilidi_al(&kok_i).map_err(|e| flow::FlowError::Io(std::io::Error::other(e)))?;
                drop(k);
                Ok(())
            },
        ))
        .unwrap();
        assert_eq!(sonuc["status"], "prefetched", "ön-indirme kilidi indirme boyunca TUTUYOR (kurulum / onarım engellenir): {sonuc}");
        let _ = std::fs::remove_dir_all(&kok);
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-6 D4 (madde 6) · `install_and_launch_ile` · `repair_ile` · `remove_profiles_ile` · `start_installed_ile` — komut gövdeleri,
    // kayıtçı sahte `KomutOrtami` ile (pencere / olay / devir / gerçek akış / 8000 yoklaması YOK). Seans kapısı ve sahiplenme çekimi
    // rastgele portta sahte backend'e GERÇEK HTTP ile sorar. Geçici kök; gerçek kurulum / gerçek backend süreci YOK.
    // ═════════════════════════════════════════════════════════════════════════════════════

    /// Kayıtçı sahte dış bağ: her çağrı `iz`e yazılır (sıra iddiası); akış sonuçları ayarlanır.
    #[derive(Clone, Default)]
    struct Kp6Ortam {
        iz: Arc<Mutex<Vec<String>>>,
        calisan: Option<u16>,
        kur_hata: Arc<Mutex<Option<flow::FlowError>>>,
        onar_hata: Arc<Mutex<Option<flow::FlowError>>>,
        baslat_hata: bool,
        kaldir_hata: Arc<Mutex<Option<flow::FlowError>>>,
        /// D5: güvenlik duvarı temizliğinin sonucu (None → Ok(0)) · kaldırıcı yolu · kaldırıcı başlatma düşer mi · son betik.
        fw: Arc<Mutex<Option<Result<i32, String>>>>,
        kaldirici: Option<std::path::PathBuf>,
        kaldirici_hata: bool,
        betik: Arc<Mutex<String>>,
        /// D6: güncelleme kapısı engeli · güncelleme sonucu (None → yapıldı: tam takas) · kimlikli başlatmanın çocuğu + portu (None →
        /// kısa çocuk + KP6_PORT) · kimlikli başlatma düşer mi.
        kapi_engeli: Option<String>,
        guncelle_sonuc: Arc<Mutex<Option<Result<flow::GeriAlmaBilgisi, flow::FlowError>>>>,
        kimlikli: Arc<Mutex<Option<(std::process::Child, u16)>>>,
        kimlikli_hata: bool,
        /// D7: indirilecek kurucunun içeriği (None → indirme hatası) · güncelleme penceresi açılır mı · yeniden başlatıcı düşer mi.
        kurucu: Option<Vec<u8>>,
        pencere_hata: bool,
        batch_hata: bool,
        kilit_koku: Option<std::path::PathBuf>,
        /// KP-7 A2: sessiz yenileme sonucu (None → ulaşılamadı: `Offline`, ret nedeni yok) · giriş sonucu (None → başarılı oturum
        /// `kp7-giris`) · oturum hedef portu · görev ÇÖKSÜN mü (yenileme / giriş / backend temizliği panikler — `spawn_blocking`
        /// JoinError kolu) · devir anında bellekte oturum var mıydı.
        yenileme: Arc<Mutex<Option<(Result<auth::Session, auth::AuthError>, Option<String>)>>>,
        giris: Arc<Mutex<Option<Result<auth::Session, auth::AuthError>>>>,
        dogru_sifre: Option<String>,
        hedef: Option<u16>,
        cokme: bool,
        devirde_oturum: Arc<Mutex<Vec<bool>>>,
        /// KP-8: akış SÜRERKEN kullanıcının bastığı düğme (komutun denetim bayrağı + değer) — sahte akış denetimi okumadan hemen önce yazar.
        basilan: Arc<Mutex<Option<(Arc<AtomicU8>, u8)>>>,
        /// YS3 d · B12: Başlat'ın söküm bekleme azamisi (None → 5 sn).
        sokum_azami: Option<std::time::Duration>,
        /// GI4-D1 (istem 110 R1): sırrı KANITLAYAMAYAN ama kimlik yoklamasında tanınan backend'in portu (`seans_kapisi_backendi`).
        seans_backendi: Option<u16>,
        /// INC-C-34 (1): AÇIK uygulama penceresinin bağlı olduğu port (None → pencere kapalı).
        pencere_portu: Option<u16>,
        /// INC-C-34 (6): güncelleme görevi PANİKLESİN mi (`spawn_blocking` JoinError kolu); DC-04: kurulum / Onar görevi de.
        guncelle_cokme: bool,
        /// DC-06: pencere kapalıyken bu kurulumun yanıt vermeyen backend'i — kaç SORUDA daha "var" desin; bitince toparlar (`toparlayan`).
        yanitsiz: Arc<Mutex<u32>>,
        toparlayan: Option<u16>,
        /// DC-06: Başlat'ın yanıtsız bekleme azamisi (None → 0: tek yoklama).
        yanitsiz_azami: Option<std::time::Duration>,
        /// DK (istem 61) madde 3: zip saklama kuralının çağrıldığı an — AYRI kayıt (mevcut `iz` sıra iddiaları değişmesin): her çağrıda
        /// o anki `iz` uzunluğu (hangi adımdan SONRA çağrıldığı) + kilit tutuluyor muydu.
        saklama: Arc<Mutex<Vec<(usize, bool)>>>,
        /// INC-C-4: ilerleme yazıcısı GERÇEK kanala da yazsın mı (üretimdeki gibi) · `izlenen_backendi_durdur` anında
        /// kanalda ne vardı (AYRI kayıt — mevcut `iz` sıra iddiaları değişmesin).
        ilerleme_kanala: bool,
        durdurda_ilerleme: Arc<Mutex<Vec<Option<serde_json::Value>>>>,
        /// 2.4.5 #41: bekçinin yeniden başlatmaları sırayla ne verir (`None` ya da liste bitti → açılamadı) · başlatma SÜRERKEN kesilecek bekçi.
        yeniden: Arc<Mutex<std::collections::VecDeque<Option<(std::process::Child, u16)>>>>,
        kesilecek: Option<Arc<backend_watch::Bekci>>,
    }

    impl Kp6Ortam {
        fn yaz(&self, s: String) {
            self.iz.lock().unwrap().push(s);
        }
        fn izler(&self) -> Vec<String> {
            self.iz.lock().unwrap().clone()
        }
        /// Akış çağrısı sırasında: kilit TUTULUYOR mu (başka pencere alamıyor mu), yarım-kurulum kaydı, denetim bayrağı.
        /// KP-8: ayarlıysa kullanıcının düğmesine BAS (bayrağa yaz); akış `control()`ü bundan SONRA okur.
        fn dugmeye_bas(&self) {
            if let Some((bayrak, deger)) = self.basilan.lock().unwrap().take() {
                bayrak.store(deger, Ordering::Relaxed);
            }
        }
        fn akis_ani(&self, ad: &str, root: &std::path::Path, control: Option<&dyn Fn() -> net::Control>) {
            self.dugmeye_bas();
            let kilitli = install::kurulum_kilidi_al(root).is_err();
            let bekleyen = install::read_pending(root).join(",");
            let c = control.map(|c| format!("{:?}", c())).unwrap_or_default();
            self.yaz(format!("{ad} kilitli={kilitli} bekleyen=[{bekleyen}] denetim={c}"));
        }
    }

    #[cfg(windows)]
    fn kp6_kisa_cocuk() -> std::process::Child {
        use std::os::windows::process::CommandExt;
        // Sahte süreç işaretsiz → anında çıkar (gerçek backend süreci YOK).
        std::process::Command::new(std::env::current_exe().unwrap())
            .args(["tests::kp5_b1_sahte_surec_uyur", "--exact", "--ignored", "--test-threads=1", "-q"])
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(0x0800_0000)
            .spawn()
            .expect("kısa çocuk başlamadı")
    }

    const KP6_PORT: u16 = 49_871;

    impl KomutOrtami for Kp6Ortam {
        fn ilerleme_yazici(&self, store: Arc<Mutex<Option<serde_json::Value>>>) -> Box<dyn FnMut(flow::Progress) + Send> {
            let o = self.clone();
            Box::new(move |p: flow::Progress| {
                if o.ilerleme_kanala {
                    *store.lock().unwrap() = serde_json::to_value(&p).ok();
                }
                o.yaz(format!("ilerleme:{}", serde_json::to_value(&p).map(|v| v["step"].to_string()).unwrap_or_default()))
            })
        }
        fn oturumu_devret<'a>(
            &'a self,
            state: &'a AppState,
            port: u16,
        ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + 'a>> {
            Box::pin(async move {
                self.devirde_oturum.lock().unwrap().push(state.session.lock().unwrap().is_some());
                self.yaz(format!("devret:{port}"))
            })
        }
        fn backend_hazir(&self, state: &AppState, mut child: std::process::Child, url: &str, port: u16) {
            let _ = child.wait();
            self.yaz(format!("hazir:{port}:{url}:oturum={}", state.session.lock().unwrap().is_some()));
        }
        fn uygulama_penceresini_ac(&self, port: u16) {
            self.yaz(format!("pencere_ac:{port}"));
        }
        fn uygulama_penceresini_kapat(&self) {
            self.yaz("pencere_kapat".into());
        }
        fn izlenen_backendi_durdur(&self, state: &AppState, _root: &std::path::Path) {
            self.durdurda_ilerleme.lock().unwrap().push(state.progress.lock().unwrap().clone());
            let p = state.proc.lock().unwrap().take();
            self.yaz(format!("durdur:izlenen={}", p.is_some()));
            if let Some((mut c, _)) = p {
                let _ = c.kill();
                let _ = c.wait();
            }
        }
        fn baslat_sokum_azami(&self) -> std::time::Duration {
            self.sokum_azami.unwrap_or(std::time::Duration::from_secs(5))
        }
        fn calisan_backend(&self, _root: &std::path::Path) -> Option<u16> {
            self.yaz("calisan?".into());
            assert!(!self.cokme, "DC-06 baslat karari gorevi coktu");
            self.calisan.or(self.toparlayan.filter(|_| *self.yanitsiz.lock().unwrap() == 0))
        }
        fn yanitsiz_backend(&self, _root: &std::path::Path) -> bool {
            let mut kalan = self.yanitsiz.lock().unwrap(); // iz YAZMAZ (mevcut sıra iddiaları değişmesin)
            let var = *kalan > 0;
            *kalan = kalan.saturating_sub(1);
            var
        }
        fn yanitsiz_bekleme(&self) -> std::time::Duration {
            self.yanitsiz_azami.unwrap_or_default()
        }
        fn seans_kapisi_backendi(&self, _root: &std::path::Path) -> Option<u16> {
            self.seans_backendi // GI4-D1: iz YAZMAZ (mevcut sıra iddiaları değişmesin); kanıtsız ama kimliği tanınan backend
        }
        fn acik_pencere_portu(&self) -> Option<u16> {
            self.pencere_portu // INC-C-34 (1): iz YAZMAZ (mevcut sıra iddiaları değişmesin)
        }
        fn rotasyonu_baslat(&self, _state: &AppState, port: u16) {
            self.yaz(format!("rotasyon:{port}"));
        }
        fn profilleri_kur(
            &self,
            _m: &str,
            profiles: &[String],
            root: &std::path::Path,
            on: &mut dyn FnMut(flow::Progress),
            control: &dyn Fn() -> net::Control,
        ) -> Result<(), flow::FlowError> {
            self.akis_ani(&format!("kur:{}", profiles.join("+")), root, Some(control));
            assert!(!self.guncelle_cokme, "DC-04 kurulum gorevi coktu");
            on(flow::Progress::Downloading { what: "base".into(), done: 1, total: 1 });
            self.kur_hata.lock().unwrap().take().map_or(Ok(()), Err)
        }
        fn onar(
            &self,
            _m: &str,
            root: &std::path::Path,
            on: &mut dyn FnMut(flow::Progress),
            control: &dyn Fn() -> net::Control,
        ) -> Result<(), flow::FlowError> {
            self.akis_ani("onar", root, Some(control));
            assert!(!self.guncelle_cokme, "DC-04 onarim gorevi coktu");
            on(flow::Progress::Verifying { what: "base".into() });
            self.onar_hata.lock().unwrap().take().map_or(Ok(()), Err)
        }
        fn backend_baslat(
            &self,
            root: &std::path::Path,
            on: &mut dyn FnMut(flow::Progress),
        ) -> Result<(std::process::Child, String, u16), flow::FlowError> {
            self.akis_ani("baslat", root, None);
            on(flow::Progress::StartingBackend { port: KP6_PORT });
            if self.baslat_hata {
                return Err(flow::FlowError::Io(std::io::Error::other("KP6 backend acilmadi")));
            }
            Ok((kp6_kisa_cocuk(), backend::app_url(KP6_PORT), KP6_PORT))
        }
        fn profilleri_kaldir(
            &self,
            root: &std::path::Path,
            _manifest: &pemf_launcher_core::Manifest,
            profiles: &[String],
            _on: &mut dyn FnMut(flow::Progress),
        ) -> Result<flow::RemoveReport, flow::FlowError> {
            self.akis_ani(&format!("kaldir:{}", profiles.join("+")), root, None);
            if let Some(e) = self.kaldir_hata.lock().unwrap().take() {
                return Err(e);
            }
            Ok(flow::RemoveReport { removed: profiles.to_vec(), installed: vec!["home".into()], freed_bytes: 1234, kept_shared: 2 })
        }
        fn sokum(&self, tracked: Option<(std::process::Child, u16)>, root: &std::path::Path, _bellek: Arc<Mutex<Option<auth::Session>>>) {
            let kilitli = install::kurulum_kilidi_al(root).is_err();
            self.yaz(format!("sokum:izlenen={} kilitli={kilitli}", tracked.is_some()));
            if let Some((mut c, _)) = tracked {
                let _ = c.kill();
                let _ = c.wait();
            }
        }
        fn ps_yukselterek_kos_kodlu(&self, betik: &str) -> Result<i32, String> {
            *self.betik.lock().unwrap() = betik.to_string();
            self.yaz("fw".into());
            self.fw.lock().unwrap().take().unwrap_or(Ok(0))
        }
        fn kaldirici_yolu(&self) -> Option<std::path::PathBuf> {
            self.yaz("kaldirici?".into());
            self.kaldirici.clone()
        }
        fn kaldiriciyi_baslat(&self, yol: &std::path::Path) -> Result<(), String> {
            self.yaz(format!("kaldirici_baslat:{}", yol.file_name().unwrap_or_default().to_string_lossy()));
            if self.kaldirici_hata { Err("KP6 kaldirici baslamadi".into()) } else { Ok(()) }
        }
        fn cik(&self) {
            self.yaz("cik".into());
        }
        fn guncelleme_kapisi(&self, _root: &std::path::Path) -> Result<(), String> {
            self.yaz("kapi?".into());
            self.kapi_engeli.clone().map_or(Ok(()), Err)
        }
        fn guncelle(
            &self,
            _m: &str,
            root: &std::path::Path,
            on: &mut dyn FnMut(flow::Progress),
            control: &dyn Fn() -> net::Control,
        ) -> Result<flow::GeriAlmaBilgisi, flow::FlowError> {
            self.akis_ani("guncelle", root, Some(control));
            on(flow::Progress::Extracting { what: "app".into() });
            assert!(!self.guncelle_cokme, "INC-C-34 guncelleme gorevi coktu");
            self.guncelle_sonuc.lock().unwrap().take().unwrap_or_else(|| Ok(flow::GeriAlmaBilgisi { tam_takas: true, ..Default::default() }))
        }
        fn backend_baslat_kimlikli(
            &self,
            root: &std::path::Path,
            _on: &mut dyn FnMut(flow::Progress),
            paket_kimligi: Option<&str>,
        ) -> Result<(std::process::Child, String, u16), flow::FlowError> {
            self.akis_ani(&format!("baslat_kimlikli:{}", paket_kimligi.unwrap_or("-")), root, None);
            if self.kimlikli_hata {
                return Err(flow::FlowError::Io(std::io::Error::other("KP6 saglik kapisi acilmadi")));
            }
            let (c, p) = self.kimlikli.lock().unwrap().take().unwrap_or_else(|| (kp6_kisa_cocuk(), KP6_PORT));
            Ok((c, backend::app_url(p), p))
        }
        fn uygulama_penceresini_yenile(&self, port: u16) -> bool {
            self.yaz(format!("yenile:{port}"));
            true
        }
        fn backend_yeniden_baslat(
            &self,
            _root: &std::path::Path,
            eski_port: u16,
            iptal: &dyn Fn() -> bool,
        ) -> Result<(std::process::Child, u16), flow::FlowError> {
            if let Some(b) = &self.kesilecek {
                b.kes();
            }
            self.yaz(format!("yeniden_baslat:{eski_port}:iptal={}", iptal()));
            self.yeniden.lock().unwrap().pop_front().flatten().ok_or_else(|| flow::FlowError::Io(std::io::Error::other("245 acilmadi")))
        }
        fn baslaticiyi_one_getir(&self) {
            self.yaz("one_getir".into());
        }
        fn zip_saklamasi(&self, _m: &str, root: &std::path::Path) {
            let kilitli = install::kurulum_kilidi_al(root).is_err();
            self.saklama.lock().unwrap().push((self.iz.lock().unwrap().len(), kilitli));
        }
        fn kurucu_indir(
            &self,
            _url: &str,
            hedef: &std::path::Path,
            _boyut: u64,
            _sha: &str,
            ilerleme: &mut dyn FnMut(u64, u64),
            control: &dyn Fn() -> net::Control,
        ) -> Result<u64, net::NetError> {
            let kilitli = self.kilit_koku.as_deref().map(|k| install::kurulum_kilidi_al(k).is_err());
            self.dugmeye_bas();
            self.yaz(format!("indir:{} denetim={:?} kilitli={kilitli:?}", hedef.file_name().unwrap().to_string_lossy(), control()));
            ilerleme(1, 2);
            match &self.kurucu {
                Some(b) => {
                    std::fs::write(hedef, b).unwrap();
                    Ok(b.len() as u64)
                }
                None => Err(net::NetError::HttpStatus { status: 503, url: "kurucu".into() }),
            }
        }
        fn guncelleme_penceresini_ac(&self, sfx: &str) -> Result<std::path::PathBuf, String> {
            self.yaz(format!("pencere:{sfx}"));
            if self.pencere_hata { Err("KP6 pencere acilmadi".into()) } else { Ok(std::path::PathBuf::from("pencere.bat")) }
        }
        fn yeniden_baslaticiyi_baslat(&self, kurucu: &std::path::Path, pencere: Option<&std::path::Path>) -> Result<(), String> {
            self.yaz(format!("batch:{}:pencere={}", kurucu.file_name().unwrap().to_string_lossy(), pencere.is_some()));
            if self.batch_hata { Err("KP6 batch baslamadi".into()) } else { Ok(()) }
        }
        fn oturumu_yenile(&self, refresh_token: &str, eposta: &str) -> (Result<auth::Session, auth::AuthError>, Option<String>) {
            self.yaz(format!("yenile:{refresh_token}:{eposta}"));
            assert!(!self.cokme, "KP7 yenileme gorevi coktu");
            self.yenileme.lock().unwrap().take().unwrap_or((Err(auth::AuthError::Offline), None))
        }
        fn giris_yap(&self, eposta: &str, parola: &str) -> Result<auth::Session, auth::AuthError> {
            self.yaz(format!("giris:{eposta}:{}", parola.len()));
            assert!(!self.cokme, "KP7 giris gorevi coktu");
            if self.dogru_sifre.as_deref().is_some_and(|d| d != parola) { return Err(auth::AuthError::BadCredentials); }
            self.giris.lock().unwrap().take().unwrap_or_else(|| Ok(kp5_b4_oturum("kp7-giris", 0)))
        }
        fn oturum_hedef_portu(&self, izlenen: Option<u16>, _root: &std::path::Path) -> Option<u16> {
            self.yaz(format!("hedef:izlenen={izlenen:?}"));
            self.hedef
        }
        fn backend_oturumunu_temizle(&self, port: u16) {
            self.yaz(format!("temizle:{port}"));
            assert!(!self.cokme, "KP7 cikis gorevi coktu");
        }
        fn aga_cikis_bildir(&self, jeton: &str) {
            self.yaz(format!("ag_cikis:{jeton}"));
        }
    }

    const KISA_BEKLEMELER: [std::time::Duration; 3] = [std::time::Duration::from_millis(1); 3];

    /// #41 sahnesi: kurulu kök + sahiplik dosyası + `state.proc`ta kendi kendine BİTMİŞ süreç (kapalı portta).
    #[cfg(windows)]
    fn coken_backend_sahnesi(ad: &str) -> (AppState, std::path::PathBuf, u16) {
        let kok = kp6_kurulu_kok(ad);
        std::fs::write(kok.join(backend::SAHIPLIK_DOSYASI), "s").unwrap();
        let arayuz = install::runtime_dir(&kok).join("PEMF_Backend/_internal/frontend/dist/index.html");
        std::fs::create_dir_all(arayuz.parent().unwrap()).unwrap();
        std::fs::write(arayuz, "<html>").unwrap();
        install::record_base_sha(&kok, &"b".repeat(64));
        let st = AppState::default();
        let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let mut cocuk = kp6_kisa_cocuk();
        let _ = cocuk.wait();
        *st.proc.lock().unwrap() = Some((cocuk, port));
        st.bekci.izle();
        (st, kok, port)
    }

    /// `PENCERE_SAYFASI_OLU` süreç geneli: onu okuyan / yazan testler sıraya girer.
    static SAYFA_KILIDI: Mutex<()> = Mutex::new(());

    fn arka_uc(st: &AppState) -> serde_json::Value {
        serde_json::to_value(st.bekci.durum()).unwrap()
    }

    /// KRİTİK (2.4.5 #41, B07): arka uç bizim haberimiz olmadan kapanınca başlatıcı onu kendisi yeniden açar — düşen denemeden sonra yeniden
    /// dener, yeni süreç izlenmeye başlar, E-stop adresi (`backend.port`) yazılır, oturum yeniden devredilir. Aynı adresteki sağlam pencere
    /// yenilenmez; adres değiştiyse ya da sayfa backend kapalıyken yüklendiyse yenilenir. Pencere açılmaz, öne getirilmez.
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_41_beklenmedik_kapanista_YENIDEN_ACAR_izler_devreder() {
        let _k = SAYFA_KILIDI.lock().unwrap_or_else(|e| e.into_inner());
        for (ad, ayni_port, pencere, sayfa_olu, yenilenir) in [
            ("ayni", true, true, false, false),
            ("ayni_olu", true, true, true, true),
            ("baska", false, true, false, true),
            ("penceresiz", false, false, true, false),
        ] {
            let (st, kok, eski) = coken_backend_sahnesi(&format!("245_ac_{ad}"));
            let yeni = if ayni_port { eski } else { KP6_PORT };
            PENCERE_SAYFASI_OLU.store(sayfa_olu, Ordering::Release);
            let o = Kp6Ortam { pencere_portu: pencere.then_some(eski), ..Default::default() };
            o.yeniden.lock().unwrap().extend([None, Some((kp6_kisa_cocuk(), yeni))]);
            arka_uc_bekcisi_turu(&o, &st, &kok, &KISA_BEKLEMELER);
            PENCERE_SAYFASI_OLU.store(false, Ordering::Release);
            let dene = format!("yeniden_baslat:{eski}:iptal=false");
            let mut beklenen = vec!["calisan?".to_string(), dene.clone(), "calisan?".into(), dene, format!("devret:{yeni}"), format!("rotasyon:{yeni}")];
            beklenen.extend(yenilenir.then(|| format!("yenile:{yeni}")));
            assert_eq!(o.izler(), beklenen, "{ad}");
            assert_eq!(arka_uc(&st), serde_json::json!({ "durum": "calisiyor", "yeniden": 1 }), "{ad}");
            assert_eq!(std::fs::read_to_string(kok.join("backend.port")).unwrap(), yeni.to_string(), "{ad}: E-stop adresi yazılmadı");
            let gunluk = std::fs::read_to_string(secret_store::oturum_gunlugu_path(&kok)).unwrap();
            assert!(gunluk.contains(&format!("beklenmedik kapandi: port={eski}")) && gunluk.contains(&format!("yeniden acildi: port={yeni}")), "{gunluk}");
            let (mut c, p) = st.proc.lock().unwrap().take().expect("yeni süreç izlenmiyor");
            assert_eq!(p, yeni);
            let _ = c.wait();
            let _ = std::fs::remove_dir_all(&kok);
        }
    }

    /// KRİTİK (#41): hak SINIRLI — bitince arayüz "durdu"yu görür, başlatıcı öne gelir, denemeler sürmez. Kaldırma (sahiplik dosyası silindi) ·
    /// süren kurulum · doğrulanmamış sürüm · ayaktaki başka backend varken HİÇ açılmaz (ikinci süreç / yarım ağaç yok).
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_41_hak_bitince_ve_ENGEL_varken_DURDU_der_acmaz() {
        let kos = |ad: &str, hazirla: &dyn Fn(&AppState, &std::path::Path), calisan: Option<u16>| {
            let (st, kok, _) = coken_backend_sahnesi(&format!("245_durdu_{ad}"));
            hazirla(&st, &kok);
            let o = Kp6Ortam { calisan, ..Default::default() };
            arka_uc_bekcisi_turu(&o, &st, &kok, &KISA_BEKLEMELER);
            assert_eq!(arka_uc(&st), serde_json::json!({ "durum": "durdu" }), "{ad}: arayüze dürüst durum gitmiyor");
            assert!(st.proc.lock().unwrap().is_none(), "{ad}");
            let iz = o.izler();
            assert_eq!(iz.last().map(String::as_str), Some("one_getir"), "{ad}: {iz:?}");
            arka_uc_bekcisi_turu(&o, &st, &kok, &KISA_BEKLEMELER);
            assert_eq!(o.izler(), iz, "{ad}: durduktan sonra denemeler sürdü");
            let _ = std::fs::remove_dir_all(&kok);
            iz.iter().filter(|x| x.starts_with("yeniden_baslat")).count()
        };
        assert_eq!(kos("hak", &|_, _| {}, None), KISA_BEKLEMELER.len(), "deneme sayısı");
        assert_eq!(kos("kaldirma", &|_, k| std::fs::remove_file(k.join(backend::SAHIPLIK_DOSYASI)).unwrap(), None), 0, "kaldırılırken yeniden açıldı");
        assert_eq!(kos("dogrulanmamis", &|s, _| s.onarim_gerekli.store(true, Ordering::Relaxed), None), 0, "doğrulanmamış sürüm açıldı");
        assert_eq!(kos("baska_backend", &|_, _| {}, Some(KP6_PORT)), 0, "ayakta backend varken ikincisi açıldı");
        let kilit = Mutex::new(None);
        assert_eq!(kos("kurulum", &|_, k| *kilit.lock().unwrap() = install::kurulum_kilidi_al(k).ok(), None), 0, "kurulum sürerken açıldı");
    }

    /// KRİTİK (#41): bilinçli durdurma çöküş DEĞİLDİR — alınan süreç için kurtarma başlamaz, çalışan sürece dokunulmaz. Yeniden açma sürerken
    /// gelen durdurma kazanır: açılan süreç izlenmez, ÖNCE bobin STOP'u alır, SONRA öldürülür.
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_41_bilincli_durdurma_KAZANIR_acilan_surec_STOP_alip_olur() {
        let (st, kok, _) = coken_backend_sahnesi("245_bilincli");
        assert!(izlenen_backendi_al(&st).is_some());
        let o = Kp6Ortam::default();
        arka_uc_bekcisi_turu(&o, &st, &kok, &KISA_BEKLEMELER);
        assert!(o.izler().is_empty(), "bilinçli durdurmadan sonra yeniden açıldı: {:?}", o.izler());
        assert_eq!(arka_uc(&st), serde_json::json!({ "durum": "yok" }));
        let _ = std::fs::remove_dir_all(&kok);

        let (st, kok, eski) = coken_backend_sahnesi("245_kesilen");
        let (cocuk, pid, ad) = kp5_sahte_surec();
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let kayit: Kp5Kayit = Arc::default();
        let sunucu = kp5_sahte_backend(ln, ad.clone(), pid, kayit.clone());
        let o = Kp6Ortam { kesilecek: Some(st.bekci.clone()), ..Default::default() };
        o.yeniden.lock().unwrap().push_back(Some((cocuk, port)));
        arka_uc_bekcisi_turu(&o, &st, &kok, &KISA_BEKLEMELER);
        let _ = sunucu.join();
        assert_eq!(o.izler(), vec!["calisan?".to_string(), format!("yeniden_baslat:{eski}:iptal=true")], "kesilen kurtarma sürdü");
        assert!(st.proc.lock().unwrap().is_none(), "kesilen kurtarmanın süreci izlenmeye alındı");
        assert!(!kp5_cocuk_canli_mi(&ad, pid), "açılan süreç arkada kaldı");
        assert_eq!(kp5_yollar(&kayit), vec![kp5_cift("POST", "/api/hardware/kapanis_durdur")], "öldürmeden önce STOP gönderilmedi");
        assert_eq!(arka_uc(&st), serde_json::json!({ "durum": "yok" }));
        // çalışan sürece dokunulmaz
        let (cocuk, pid, ad) = kp5_sahte_surec();
        *st.proc.lock().unwrap() = Some((cocuk, eski));
        let o = Kp6Ortam::default();
        arka_uc_bekcisi_turu(&o, &st, &kok, &KISA_BEKLEMELER);
        assert!(o.izler().is_empty() && kp5_cocuk_canli_mi(&ad, pid));
        let mut c = st.proc.lock().unwrap().take().unwrap().0;
        let _ = c.kill();
        let _ = c.wait();
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (#41): güncelleme / kaldırma / kapanış, sürmekte olan yeniden açma GERÇEKTEN bitmeden ilerlemez (arkada açılan süreç dosyaları
    /// kilitlerdi). Kullanıcının Başlat'ı da onu bekler; o arada açılmış süreci bulursa ikincisini açmaz.
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_41_durdurma_ve_Baslat_suren_kurtarmayi_BEKLER() {
        let sahne = |ad: &str, is: &dyn Fn(&AppState, &std::path::Path)| {
            let (st, kok, port) = coken_backend_sahnesi(ad);
            let (bekci, bitti) = (st.bekci.clone(), Arc::new(AtomicBool::new(false)));
            let cocuk = izlenen_backendi_al(&st);
            let kusak = st.bekci.kusak();
            let (b, (hazir, hazir_mi)) = (bitti.clone(), std::sync::mpsc::channel());
            let kurtaran = std::thread::spawn(move || {
                let _suruyor = bekci.kurtarma_kilidi();
                hazir.send(()).unwrap();
                bekci.bekle(kusak, std::time::Duration::from_secs(20));
                std::thread::sleep(std::time::Duration::from_millis(100));
                b.store(true, Ordering::Release);
            });
            hazir_mi.recv().unwrap();
            if ad.ends_with("durdur") {
                *st.proc.lock().unwrap() = cocuk; // varsayılan porta (8000) istek gitmesin: izlenen süreç var
            }
            is(&st, &kok);
            assert!(bitti.load(Ordering::Acquire), "{ad}: süren kurtarma beklenmedi");
            kurtaran.join().unwrap();
            let _ = std::fs::remove_dir_all(&kok);
            port
        };
        sahne("245_bekle_durdur", &|st, kok| stop_tracked_backend(st, kok));
        sahne("245_bekle_baslat", &|st, kok| {
            let o = Kp6Ortam::default();
            tauri::async_runtime::block_on(start_installed_ile(&o, st, kok.to_path_buf())).unwrap();
            assert!(o.izler().iter().any(|x| x.starts_with("hazir:")), "Başlat backend'i açmadı");
        });
        sahne("245_bekle_kaldir", &|st, kok| {
            let _ = tauri::async_runtime::block_on(uninstall_ile(&Kp6Ortam::default(), st, kok.to_path_buf()));
        });
    }

    /// KRİTİK (2.4.5, 147U/2) ÖNCE-KIRMIZI: «Beni hatırla» açıkken pencerede çıkış yapıldı, başlatıcı okumadan (~60 sn) sunucu çöktü. Çıkış
    /// yalnız sunucunun belleğindeydi: bekçi eski oturumu yeni sunucuya geri veriyor, sonraki açılışta da çıkan kişi içeride görünüyordu.
    /// KARŞIT: çökme tek başına, şifre değişikliğinin işareti ve okunamayan işaret kayıtlı oturumu DÜŞÜRMEZ (sahip kararı 2026-10-18).
    #[cfg(windows)]
    #[test]
    fn KRITIK_147U_2_cikistan_sonra_sunucu_COKERSE_cikan_kisi_ICERIDE_KALMAZ() {
        const VET: &str = "00f720b9db758d3d6e3dcc084308f98da80b4d1fa62ebfb1011398e3d7c87bb4"; // sha256("vet@klinik.tr"), sunucu yazar
        let _k = SAYFA_KILIDI.lock().unwrap_or_else(|e| e.into_inner());
        for (ad, isaret, kalir) in [
            ("cikis", Some(format!(r#"{{"{VET}":200,"cikis":200}}"#)), false),
            ("yalniz_cokme", None, true),
            ("sifre_degisti", Some(format!(r#"{{"{VET}":200}}"#)), true),
            ("bozuk", Some(r#"{"cikis":"#.to_string()), true),
        ] {
            let (st, kok, eski) = coken_backend_sahnesi(&format!("147u_{ad}"));
            let isaret_yolu = kok.join(offline_account::SILME_ISARETI_DOSYASI);
            let kur = || {
                secret_store::hatirla_tercihini_yaz(&kok, true);
                assert!(secret_store::save(&kok, &kp5_b4_oturum("cikan", 5_000)));
                assert!(offline_account::kaydet(&kok, "vet@klinik.tr", "parola", 100));
                if let Some(i) = &isaret {
                    std::fs::write(&isaret_yolu, i).unwrap();
                }
            };
            // 1) Başlatıcı açık: bekçi sunucuyu yeniden açar.
            kur();
            *st.session.lock().unwrap() = Some(kp5_b4_oturum("cikan", 5_000));
            let o = Kp6Ortam::default();
            o.yeniden.lock().unwrap().push_back(Some((kp6_kisa_cocuk(), eski)));
            arka_uc_bekcisi_turu(&o, &st, &kok, &KISA_BEKLEMELER);
            assert_eq!(*o.devirde_oturum.lock().unwrap(), vec![kalir], "{ad}: yeni sunucuya devredilen oturum");
            assert_eq!(secret_store::load(&kok).is_some(), kalir, "{ad}: 'Beni hatırla' kaydı");
            let _ = st.proc.lock().unwrap().take().map(|(mut c, _)| c.wait());
            // 2) Bilgisayar / başlatıcı da kapandı: sonraki açılış, jeton taze ve internet yok.
            for (hal, simdi) in [("taze", 1_000), ("internetsiz", 9_000)] {
                kur();
                let bellek = Mutex::new(None);
                let iceride = match oturum_ilk_durum(&bellek, &kok, simdi) {
                    OturumIlkDurum::Sonuc(d) => d.logged_in,
                    OturumIlkDurum::Yenile(s) => oturum_yenileme_sonucu(&bellek, &kok, s, |_, _| (Err(auth::AuthError::Offline), None)).logged_in,
                };
                assert_eq!(iceride, kalir, "{ad}/{hal}: sonraki açılışta çıkan kişi");
                assert_eq!(std::fs::read(secret_store::hatirla_isareti_path(&kok)).unwrap(), b"1", "{ad}: kutunun kararı değişti");
                if !kalir {
                    assert!(!isaret_yolu.exists() && !offline_account::dogrula(&kok, "vet@klinik.tr", "parola"), "{ad}/{hal}");
                }
            }
            let _ = std::fs::remove_dir_all(&kok);
        }
    }

    /// 147U/2: önceki çıkışın diskteki işareti YENİ girişi silmez (giriş işareti önce uygular); internetsiz açma denemesi işareti harcamaz.
    #[cfg(windows)]
    #[test]
    fn KRITIK_147U_2_onceki_cikisin_isareti_YENI_girisi_SILMEZ() {
        let kok = kp5_b4_kok("147u_giris");
        let isaret = kok.join(offline_account::SILME_ISARETI_DOSYASI);
        std::fs::write(&isaret, format!(r#"{{"cikis":{}}}"#, auth::now_unix())).unwrap();
        assert!(!offline_account::dogrula(&kok, "vet@klinik.tr", "parola"));
        assert!(isaret.exists(), "çıkış işareti uygulanmadan silindi");
        let (o, state) = (Kp6Ortam::default(), AppState::default());
        assert!(t245_40_giris(&o, &state, &kok, "parola", true).is_ok());
        arka_uc_bekcisi_turu(&o, &state, &kok, &KISA_BEKLEMELER);
        assert!(!isaret.exists() && state.session.lock().unwrap().is_some() && secret_store::load(&kok).is_some(), "yeni giriş silindi");
        assert!(offline_account::dogrula(&kok, "vet@klinik.tr", "parola"));
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// #41: başlatıcının açmadığı (benimsenen) arka uç durursa söylenir; yeniden başlatılmaz, hiçbir süreç durdurulmaz.
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_41_BENIMSENEN_durursa_SOYLER_yeniden_baslatmaz() {
        let kok = kp6_kurulu_kok("245_benimsenen");
        let st = AppState::default();
        let (port, kapat, _y, h) = kp5_yanitlayan(|_, _| "{}".into());
        let o = Kp6Ortam { calisan: Some(port), ..Default::default() };
        tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap();
        assert_eq!(arka_uc(&st), serde_json::json!({ "durum": "calisiyor", "yeniden": 0 }));
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        let o = Kp6Ortam::default();
        for _ in 0..backend_watch::BENIMSENEN_ESIK + 2 {
            arka_uc_bekcisi_turu(&o, &st, &kok, &KISA_BEKLEMELER);
        }
        assert_eq!(o.izler(), vec!["one_getir".to_string()]);
        assert_eq!(arka_uc(&st), serde_json::json!({ "durum": "durdu" }));
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// #41: pencere yüklemesinin son sağlık sonucu bekçi için saklanır (ölü sayfa aynı portta da yenilensin).
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_41_olu_yuklenen_sayfa_HATIRLANIR() {
        let _k = SAYFA_KILIDI.lock().unwrap_or_else(|e| e.into_inner());
        let kapali = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert!(!pencere_sayfasi_saglikli_mi(kapali) && PENCERE_SAYFASI_OLU.load(Ordering::Acquire));
        let (port, kapat, _y, h) = kp5_yanitlayan(|_, _| r#"{"service":"PEMF-Vet"}"#.into());
        assert!(pencere_sayfasi_saglikli_mi(port) && !PENCERE_SAYFASI_OLU.load(Ordering::Acquire));
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
    }

    /// #41 kabuk bağı: bekçi gerçek kökle sürekli döner; kapanışta ÖNCE bekçi kesilir, ana pencerede süren açma beklenir, SONRA söküm.
    #[test]
    fn KRITIK_245_41_kabuk_bagi_bekci_doner_kapanista_ONCE_kesilir() {
        let soy = kabuk_soy();
        assert!(soy.contains("std::thread::sleep(backend_watch::YOKLAMA);\n                arka_uc_bekcisi_turu(&h, &h.state::<AppState>(), &install::default_install_root(&home_dir()), &backend_watch::BEKLEMELER);"));
        assert!(!soy.contains("proc.lock().unwrap().take()"), "kabuk izlenen süreci bekçiyi kesmeden alıyor");
        let d = &soy[soy.find("if let tauri::WindowEvent::Destroyed = event").unwrap()..];
        let (al, bekle, is) = (
            d.find("izlenen_backendi_al(&state)").expect("kapanış bekçiyi kesmiyor"),
            d.find("if is_main {\n                        drop(state.bekci.kurtarma_kilidi());").expect("ana pencere süren açmayı beklemiyor"),
            d.find("let job = move || pencere_kapanis_isi(").unwrap(),
        );
        assert!(al < bekle && bekle < is);
        let hazir = &soy[soy.find("fn on_backend_ready(").unwrap()..];
        assert!(hazir[..hazir.find("\n}").unwrap()].contains("state.bekci.izle();"), "başlatılan backend izlenmiyor");
    }

    fn kp6_bos_manifest() -> String {
        r#"{"schema":2,"version":"9.9.9","models":{},"model_parts":{}}"#.to_string()
    }

    /// KP-8 (başlatıcı): akış SÜRERKEN basılan "Duraklat" / "İptal" DENETİME ULAŞIR — kurulum, onarım, çalışma zamanı güncellemesi ve
    /// kendini güncelleme indirmesi bayrağı `Pause` / `Cancel` olarak okur (komut başında bayrak `RUN`a çekilir; düğme akış İÇİNDE
    /// basılır). Akış kararı geri döndürünce kurulum / onarım `paused` / `cancelled` (hata DEĞİL).
    #[cfg(windows)]
    #[test]
    fn KP8_akis_SURERKEN_basilan_DURAKLAT_IPTAL_denetime_ULASIR() {
        for (deger, ad, durum) in [(CTL_PAUSE, "Pause", "paused"), (CTL_CANCEL, "Cancel", "cancelled")] {
            let denetim = format!("denetim={ad}");
            let karar = || flow::FlowError::Net(if deger == CTL_PAUSE { net::NetError::Paused } else { net::NetError::Cancelled });
            // kurulum
            let st = AppState::default();
            let kok = kp6_kok(&format!("k8_kur_{ad}"));
            let o = Kp6Ortam::default();
            *o.basilan.lock().unwrap() = Some((st.control.clone(), deger));
            *o.kur_hata.lock().unwrap() = Some(karar());
            let r = tauri::async_runtime::block_on(install_and_launch_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()])).unwrap();
            assert!(o.izler().iter().any(|x| x.starts_with("kur:vet ") && x.ends_with(&denetim)), "kurulum {ad}: {:?}", o.izler());
            assert_eq!(r, serde_json::json!({ "status": durum }), "kurulum {ad}");
            let _ = std::fs::remove_dir_all(&kok);
            // onarım
            let st = AppState::default();
            let kok = kp6_kok(&format!("k8_onar_{ad}"));
            let o = Kp6Ortam::default();
            *o.basilan.lock().unwrap() = Some((st.control.clone(), deger));
            *o.onar_hata.lock().unwrap() = Some(karar());
            let r = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).unwrap();
            assert!(o.izler().iter().any(|x| x.starts_with("onar ") && x.ends_with(&denetim)), "onarım {ad}: {:?}", o.izler());
            assert_eq!(r, serde_json::json!({ "status": durum }), "onarım {ad}");
            let _ = std::fs::remove_dir_all(&kok);
            // çalışma zamanı güncellemesi
            let st = AppState::default();
            let kok = kp6_kok(&format!("k8_guncelle_{ad}"));
            let o = Kp6Ortam::default();
            *o.basilan.lock().unwrap() = Some((st.control.clone(), deger));
            *o.guncelle_sonuc.lock().unwrap() = Some(Err(karar()));
            let _ = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), kp6_bos_manifest()));
            assert!(o.izler().iter().any(|x| x.starts_with("guncelle ") && x.ends_with(&denetim)), "güncelleme {ad}: {:?}", o.izler());
            let _ = std::fs::remove_dir_all(&kok);
            // kendini güncelleme indirmesi (kurucu yok → indirme hatası; denetim okunmuş olmalı)
            let st = AppState::default();
            let kok = kp6_kok(&format!("k8_kendi_{ad}"));
            let tmp = kp6_kok(&format!("k8_kendi_tmp_{ad}"));
            let o = Kp6Ortam { kilit_koku: Some(kok.clone()), ..Default::default() };
            *o.basilan.lock().unwrap() = Some((st.control.clone(), deger));
            let e = tauri::async_runtime::block_on(apply_self_update_ile(&o, &st, kok.clone(), tmp.clone(), "https://u/k.exe".into(), "ab".repeat(32), 13, "1.9.99".into()));
            assert!(e.is_err(), "kurucu inmediği hâlde kendini güncelleme sürdü");
            assert!(o.izler().iter().any(|x| x.starts_with("indir:") && x.contains(&format!("{denetim} "))), "kendini güncelleme {ad}: {:?}", o.izler());
            let _ = std::fs::remove_dir_all(&kok);
            let _ = std::fs::remove_dir_all(&tmp);
        }
    }

    fn kp6_kurulu_kok(ad: &str) -> std::path::PathBuf {
        let k = kp6_kok(ad);
        let exe = install::backend_path(&k);
        std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
        std::fs::write(&exe, b"EXE").unwrap();
        k
    }

    /// INC-C-4 (R243 erken inceleme C-G3-1, ORTA): bir önceki akışın (Başlat / kurulum) ilerleme görüntüsü `ready` kanalda KALIYORDU →
    /// sonraki kurulum / onarım / güncellemenin başında, backend durdurulurken (E-stop + kill + 800 ms) UI onu okuyup Duraklat / İptal'i
    /// gizliyor, "Uygulama penceresi açılıyor…" yazıyordu. Artık: kilit alınınca kanal HEMEN boşalır (durdurma anında boş) ve akış hangi
    /// yoldan biterse bitsin (başarı · noop · duraklat · iptal · hata) kanal boş kalır; kilit BAŞKASINDAYSA o akışın görüntüsüne dokunulmaz.
    #[cfg(windows)]
    #[test]
    fn KRITIK_INC_C4_akis_BASINDA_durdurmadan_ONCE_ve_SONUNDA_ilerleme_kanali_BOS_bayat_ready_kalmaz() {
        let bayat = || Some(serde_json::json!({ "step": "ready", "port": 8123 }));
        // kurulum: başarı + duraklat + hata
        for (ad, hata) in [
            ("basari", None),
            ("duraklat", Some(flow::FlowError::Net(net::NetError::Paused))),
            ("hata", Some(flow::FlowError::Net(net::NetError::Transport("INC-C-4".into())))),
        ] {
            let kok = kp6_kok(&format!("inc_c4_kur_{ad}"));
            let st = AppState::default();
            *st.progress.lock().unwrap() = bayat();
            let o = Kp6Ortam { ilerleme_kanala: true, ..Default::default() };
            *o.kur_hata.lock().unwrap() = hata;
            let _ = tauri::async_runtime::block_on(install_and_launch_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()]));
            assert_eq!(*o.durdurda_ilerleme.lock().unwrap(), vec![None], "kurulum {ad}: durdurma sırasında bayat ilerleme okunuyor");
            assert!(o.izler().iter().any(|x| x.starts_with("ilerleme:")), "kurulum {ad}: akış ilerleme yazmadı (sınama geçersiz)");
            assert_eq!(*st.progress.lock().unwrap(), None, "kurulum {ad}: akış bitti ama ilerleme görüntüsü kanalda kaldı");
            let _ = std::fs::remove_dir_all(&kok);
        }
        // onarım: başarı + iptal
        for (ad, hata) in [("basari", None), ("iptal", Some(flow::FlowError::Net(net::NetError::Cancelled)))] {
            let kok = kp6_kok(&format!("inc_c4_onar_{ad}"));
            let st = AppState::default();
            *st.progress.lock().unwrap() = bayat();
            let o = Kp6Ortam { ilerleme_kanala: true, ..Default::default() };
            *o.onar_hata.lock().unwrap() = hata;
            let _ = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest()));
            assert_eq!(*o.durdurda_ilerleme.lock().unwrap(), vec![None], "onarım {ad}: durdurma sırasında bayat ilerleme okunuyor");
            assert_eq!(*st.progress.lock().unwrap(), None, "onarım {ad}: akış bitti ama ilerleme görüntüsü kanalda kaldı");
            let _ = std::fs::remove_dir_all(&kok);
        }
        // güncelleme: yalnız profil (noop — backend yeniden BAŞLATILMAZ) + güncelleme kapısı reddi (seans sürüyor)
        {
            let kok = kp6_kok("inc_c4_guncelle_noop");
            let st = AppState::default();
            *st.progress.lock().unwrap() = bayat();
            let o = Kp6Ortam { ilerleme_kanala: true, ..Default::default() };
            *o.guncelle_sonuc.lock().unwrap() = Some(Ok(flow::GeriAlmaBilgisi::default()));
            let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), kp6_bos_manifest())).unwrap();
            assert_eq!(r, serde_json::json!({ "status": "noop" }));
            assert_eq!(*o.durdurda_ilerleme.lock().unwrap(), vec![None], "güncelleme: durdurma sırasında bayat ilerleme okunuyor");
            assert!(o.izler().iter().any(|x| x.starts_with("ilerleme:")), "güncelleme ilerleme yazmadı (sınama geçersiz): {:?}", o.izler());
            assert_eq!(*st.progress.lock().unwrap(), None, "güncelleme bitti ama ilerleme görüntüsü kanalda kaldı");
            let _ = std::fs::remove_dir_all(&kok);
            let kok = kp6_kok("inc_c4_guncelle_kapi");
            let st = AppState::default();
            *st.progress.lock().unwrap() = bayat();
            let o = Kp6Ortam { ilerleme_kanala: true, kapi_engeli: Some("seans sürüyor".into()), ..Default::default() };
            assert!(tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), kp6_bos_manifest())).is_err());
            assert_eq!(*st.progress.lock().unwrap(), None, "kapı reddinde bayat ilerleme kanalda kaldı");
            let _ = std::fs::remove_dir_all(&kok);
        }
        // Başlat (yeni backend): `starting_backend` görüntüsü akış bitince silinir
        {
            let kok = kp6_kurulu_kok("inc_c4_baslat");
            let st = AppState::default();
            let o = Kp6Ortam { ilerleme_kanala: true, ..Default::default() };
            tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap();
            assert!(o.izler().iter().any(|x| x.starts_with("ilerleme:")), "Başlat ilerleme yazmadı (sınama geçersiz): {:?}", o.izler());
            assert_eq!(*st.progress.lock().unwrap(), None, "Başlat bitti ama ilerleme görüntüsü (sonraki akışın bayat `ready`i) kanalda kaldı");
            let _ = std::fs::remove_dir_all(&kok);
        }
        // kilit BAŞKASINDA (öteki pencere kuruyor): onun görüntüsüne DOKUNULMAZ, hiçbir şey durdurulmaz
        {
            let kok = kp6_kok("inc_c4_kilit");
            let st = AppState::default();
            *st.progress.lock().unwrap() = Some(serde_json::json!({ "step": "downloading" }));
            let _oteki = install::kurulum_kilidi_al(&kok).unwrap();
            let o = Kp6Ortam { ilerleme_kanala: true, ..Default::default() };
            assert!(tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).is_err());
            assert_eq!(*st.progress.lock().unwrap(), Some(serde_json::json!({ "step": "downloading" })), "kilidi alamayan akış ötekinin ilerlemesini sildi");
            assert!(o.durdurda_ilerleme.lock().unwrap().is_empty(), "kilit dolu ama backend durduruldu");
            drop(_oteki);
            let _ = std::fs::remove_dir_all(&kok);
        }
    }

    /// KRİTİK (kurulum · eşzamanlı client kapısı · migrasyon / pending sırası · oturum devri): kurulum akışı kilit TUTULURKEN ve
    /// yarım-kurulum kaydı YAZILMIŞKEN koşar; önce izlenen backend E-stop + kill; denetim bayrağı tur başında sıfırlanır (önceki
    /// "duraklat" bu turu durdurmaz); sıra kur → başlat → OTURUM DEVRİ → backend hazır (pencere devirden SONRA); bitince kayıt temizlenir.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D4_install_and_launch_SIRA_kilit_pending_devir_ONCE_hazir_SONRA() {
        let kok = kp6_kok("d4_kur");
        let st = AppState::default();
        st.control.store(CTL_PAUSE, Ordering::Relaxed);
        *st.progress.lock().unwrap() = Some(serde_json::json!("eski"));
        let o = Kp6Ortam::default();
        let r = tauri::async_runtime::block_on(install_and_launch_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["home".into(), "vet".into()]))
            .expect("kurulum düştü");
        assert_eq!(r, serde_json::json!({ "status": "ready", "url": backend::app_url(KP6_PORT) }));
        assert_eq!(
            o.izler(),
            vec![
                "durdur:izlenen=false".to_string(),
                "kur:home+vet kilitli=true bekleyen=[home,vet] denetim=Continue".to_string(),
                "ilerleme:\"downloading\"".to_string(),
                "baslat kilitli=true bekleyen=[home,vet] denetim=".to_string(),
                "ilerleme:\"starting_backend\"".to_string(),
                format!("devret:{KP6_PORT}"),
                format!("yenile:{KP6_PORT}"), // DC-05: açık pencere yeni backend'e geçer (devirden SONRA — çift giriş yok)
                format!("hazir:{KP6_PORT}:{}:oturum=false", backend::app_url(KP6_PORT)),
            ],
            "kurulum sırası"
        );
        assert!(install::read_pending(&kok).is_empty(), "kurulum bitti ama yarım-kurulum kaydı kaldı");
        assert!(install::kurulum_kilidi_al(&kok).is_ok(), "kurulum bitti ama kilit bırakılmadı");
        assert!(st.progress.lock().unwrap().is_none(), "ilerleme kanalı tur başında sıfırlanmadı");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (#109 + [5.10] + kurulum kapısı): duraklat → `paused`, yarım-kurulum kaydı KORUNUR ("Devam Et"), başlatma YOK · iptal (ağ
    /// ya da AÇMA iptali) → `cancelled`, kayıt + yarım `.part`lar SİLİNİR (boş plan: hepsi) · başka hata → `failed` (DC-04: backend
    /// durduruldu — `Err` yalnız hiçbir şeye dokunulmayan ret), kayıt KORUNUR · görev çökerse de `failed` · başka
    /// pencere kurulum yaparken (kilit dolu) HİÇBİR ŞEYE dokunulmaz (backend durdurulmaz, akış koşmaz).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D4_install_and_launch_DURAKLAT_korur_IPTAL_temizler_HATA_doner_KILIT_doluysa_dokunmaz() {
        let st = AppState::default();
        let kok = kp6_kok("d4_kur_durum");
        let o = Kp6Ortam::default();
        *o.kur_hata.lock().unwrap() = Some(flow::FlowError::Net(net::NetError::Paused));
        let r = tauri::async_runtime::block_on(install_and_launch_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()])).unwrap();
        assert_eq!(r, serde_json::json!({ "status": "paused" }));
        assert_eq!(install::read_pending(&kok), vec!["vet".to_string()], "duraklatılan kurulumun kaydı silindi (Devam Et kaybolur)");
        assert!(!o.izler().iter().any(|x| x.starts_with("baslat") || x.starts_with("hazir")), "duraklatılan kurulum backend başlattı");
        let _ = std::fs::remove_dir_all(&kok);
        for (ad, hata) in [
            ("ag", flow::FlowError::Net(net::NetError::Cancelled)),
            ("acma", flow::FlowError::Extract(extract::ExtractError::Cancelled)),
        ] {
            let kok = kp6_kok(&format!("d4_kur_iptal_{ad}"));
            let cache = install::cache_dir(&kok);
            std::fs::create_dir_all(&cache).unwrap();
            std::fs::write(cache.join("deps.zip.part"), b"yarim").unwrap();
            std::fs::write(cache.join("tamam.zip"), b"zip").unwrap();
            let o = Kp6Ortam::default();
            *o.kur_hata.lock().unwrap() = Some(hata);
            let r = tauri::async_runtime::block_on(install_and_launch_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()])).unwrap();
            assert_eq!(r, serde_json::json!({ "status": "cancelled" }), "{ad}: iptal kullanıcı kararı (hata değil)");
            assert!(install::read_pending(&kok).is_empty(), "{ad}: iptalde yarım-kurulum kaydı kaldı");
            assert!(!cache.join("deps.zip.part").exists(), "{ad}: iptalde yarım indirme kaldı");
            assert!(cache.join("tamam.zip").exists(), "{ad}: iptal tamamlanmış paketi sildi");
            let _ = std::fs::remove_dir_all(&kok);
        }
        let kok = kp6_kok("d4_kur_hata");
        let o = Kp6Ortam::default();
        *o.kur_hata.lock().unwrap() = Some(flow::FlowError::Io(std::io::Error::other("KP6 disk dolu")));
        let dustu = |o: &Kp6Ortam, kok: &std::path::Path| {
            let r = tauri::async_runtime::block_on(install_and_launch_ile(o, &st, kok.to_path_buf(), kp6_bos_manifest(), vec!["vet".into()])).unwrap();
            assert_eq!(r["status"], "failed", "durdurulan uygulama arayüze söylenmedi: {r}");
            r["reason"].as_str().unwrap().to_string()
        };
        let e = dustu(&o, &kok);
        assert!(e.contains("KP6 disk dolu"), "{e}");
        assert_eq!(install::read_pending(&kok), vec!["vet".to_string()], "hatada kayıt silindi (açılışta 'devam et?' sorulamaz)");
        // CY2 (istem 70): kurulum tamam ama backend AÇILMAZSA hata metni AYNEN döner (`map_err` kolu — GitHub derleyicisinde açıktı).
        let kok_b = kp6_kok("cy2_baslat_hata");
        let ob = Kp6Ortam { baslat_hata: true, ..Default::default() };
        let eb = dustu(&ob, &kok_b);
        assert!(eb.contains("KP6 backend acilmadi"), "{eb}");
        let coken = dustu(&Kp6Ortam { guncelle_cokme: true, ..Default::default() }, &kok_b);
        assert!(coken.starts_with(pemf_launcher_core::lang::t("rust.hata.kurulumGorevCoktu").split("{{").next().unwrap()), "{coken}");
        let _ = std::fs::remove_dir_all(&kok_b);
        let kilit = install::kurulum_kilidi_al(&kok).unwrap();
        let o = Kp6Ortam::default();
        let e = tauri::async_runtime::block_on(install_and_launch_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["home".into()])).unwrap_err();
        assert!(!e.is_empty());
        assert!(o.izler().is_empty(), "kilit doluyken (başka pencere kuruyor) dokunuldu: {:?}", o.izler());
        assert_eq!(install::read_pending(&kok), vec!["vet".to_string()], "kilit doluyken öteki pencerenin kaydı ezildi");
        drop(kilit);
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// GI4-D1 (istem 110 R1 · GENEL-INCELEME GI4, DÜŞÜK): GB-A3'ten sonra `calisan_backend` yalnız SIRRI KANITLAYAN backend'i görüyor;
    /// kanıtlayamayan GERÇEK PEMF backend'inde (eski runtime geçiş penceresi / `backend.sahiplik` yazılamadı / başka Windows hesabı) üç
    /// seans kapısı (Onar · profil kaldır · öz-güncelleme indirme sonrası) seansı HİÇ SORMADAN STOP → kill yoluna gidiyordu (süren seans
    /// kesilir). Artık seans, güncelleme kapısıyla aynı kimlik yoklamasıyla bulunan backend'e de sorulur; kanıtlı backend önce.
    #[cfg(windows)]
    #[test]
    fn KRITIK_R241_GI4D1_kanitsiz_PEMF_backendinde_UC_seans_kapisi_SEANSI_SORAR() {
        let st = AppState::default();
        let (port, kapat, _y, h) = kp5_yanitlayan(|yol, _| if yol == "/api/health" { r#"{"sessionActive":true}"#.into() } else { "{}".into() });
        let kok = kp6_kok("gi4d1");
        let o = Kp6Ortam { calisan: None, seans_backendi: Some(port), ..Default::default() };
        let e = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).unwrap_err();
        assert_eq!(e, pemf_launcher_core::lang::t("rust.hata.onarimSeansSuruyor"), "Onar kanıtsız backend'in seansını kesti");
        assert!(!o.izler().iter().any(|x| x.starts_with("durdur")), "etkin seansta backend durduruldu: {:?}", o.izler());
        let e = tauri::async_runtime::block_on(remove_profiles_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()]))
            .unwrap_err();
        assert_eq!(e, pemf_launcher_core::lang::t("rust.hata.profilKaldirmaSeansSuruyor"));
        let tmp = kp6_kok("gi4d1_tmp");
        let icerik = b"KURUCU-GI4".to_vec();
        let sha = kp6_kurucu_sha(&icerik, &tmp);
        let o = Kp6Ortam { kurucu: Some(icerik), calisan: None, seans_backendi: Some(port), ..Default::default() };
        let e = tauri::async_runtime::block_on(apply_self_update_ile(&o, &st, kok.clone(), tmp.clone(), "u".into(), sha, 10, "3.0.0".into()))
            .unwrap_err();
        assert_eq!(e, pemf_launcher_core::lang::t("rust.hata.seansBasladiGuncellemeErtelendi"));
        assert!(!o.izler().iter().any(|x| x.starts_with("pencere") || x.starts_with("batch") || x == "cik"));
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        // KARŞIT: kanıtsız backend seanssızsa Onar SÜRER (kesin bilgiyle durma kuralı AYNEN); kanıtlı backend varsa önce o sorulur.
        let (port2, kapat2, _y2, h2) = kp5_yanitlayan(|yol, _| if yol == "/api/health" { r#"{"sessionActive":false}"#.into() } else { "{}".into() });
        let o = Kp6Ortam { calisan: None, seans_backendi: Some(port2), ..Default::default() };
        let r = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).expect("seanssız kanıtsız backend Onar'ı kilitledi");
        assert_eq!(r["status"], serde_json::json!("ready"));
        let o = Kp6Ortam { calisan: Some(port2), seans_backendi: Some(port), ..Default::default() };
        tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).expect("kanıtlı (seanssız) backend yerine kapalı yoklama soruldu");
        kapat2.store(true, Ordering::SeqCst);
        let _ = h2.join();
        let _ = std::fs::remove_dir_all(&kok);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// KRİTİK (DENETİM 2026-08-09 · KATILIK FARKI): onarım YALNIZ kesin etkin seansta (`sessionActive: true`) durur — backend yanıtsızken
    /// (None) kullanıcı kilitlenmez; seanssızda sıra E-stop + kill → onar → başlat → devir → hazır; duraklat / iptal durum, başka hata Err.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D4_repair_YALNIZ_kesin_seansta_DURUR_yanitsizda_SURER_sira_ve_durumlar() {
        let st = AppState::default();
        let (port, kapat, _y, h) = kp5_yanitlayan(|yol, _| if yol == "/api/health" { r#"{"sessionActive":true}"#.into() } else { "{}".into() });
        let kok = kp6_kok("d4_onar_seans");
        let o = Kp6Ortam { calisan: Some(port), ..Default::default() };
        let e = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).unwrap_err();
        assert_eq!(e, pemf_launcher_core::lang::t("rust.hata.onarimSeansSuruyor"));
        assert_eq!(o.izler(), vec!["calisan?".to_string()], "etkin seansta backend durduruldu / onarıma girildi");
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        let (port, kapat, _y, h) = kp5_yanitlayan(|yol, _| if yol == "/api/health" { r#"{"sessionActive":false}"#.into() } else { "{}".into() });
        for (ad, calisan) in [("seanssiz", Some(port)), ("yanitsiz", Some(kapali_port())), ("backend_yok", None)] {
            let o = Kp6Ortam { calisan, ..Default::default() };
            let r = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).unwrap_or_else(|e| panic!("{ad}: {e}"));
            assert_eq!(r, serde_json::json!({ "status": "ready", "url": backend::app_url(KP6_PORT) }), "{ad}");
            assert_eq!(
                o.izler(),
                vec![
                    "calisan?".to_string(),
                    "durdur:izlenen=false".to_string(),
                    "onar kilitli=true bekleyen=[] denetim=Continue".to_string(),
                    "ilerleme:\"verifying\"".to_string(),
                    "baslat kilitli=true bekleyen=[] denetim=".to_string(),
                    "ilerleme:\"starting_backend\"".to_string(),
                    format!("devret:{KP6_PORT}"),
                    format!("yenile:{KP6_PORT}"), // DC-05 (INC-C-33): açık pencere eski arayüz / eski portta kalmaz
                    format!("hazir:{KP6_PORT}:{}:oturum=false", backend::app_url(KP6_PORT)),
                ],
                "{ad}: onarım sırası"
            );
        }
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        for (hata, beklenen) in [
            (flow::FlowError::Net(net::NetError::Paused), "paused"),
            (flow::FlowError::Net(net::NetError::Cancelled), "cancelled"),
            (flow::FlowError::Extract(extract::ExtractError::Cancelled), "cancelled"),
        ] {
            let o = Kp6Ortam::default();
            *o.onar_hata.lock().unwrap() = Some(hata);
            let r = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).unwrap();
            assert_eq!(r, serde_json::json!({ "status": beklenen }));
            assert!(!o.izler().iter().any(|x| x.starts_with("baslat")), "{beklenen}: onarım yarıda kaldı ama backend başlatıldı");
        }
        // DC-04 (INC-C-33): backend DURDURULDUKTAN sonraki hata (akış · başlatma · görev çökmesi) `failed` ile döner — arayüz uygulamayı yeniden açar
        let onar_hatasi = Kp6Ortam::default();
        *onar_hatasi.onar_hata.lock().unwrap() = Some(flow::FlowError::Io(std::io::Error::other("DC04 disk dolu")));
        for (o, beklenen) in [
            (Kp6Ortam { baslat_hata: true, ..Default::default() }, "KP6 backend acilmadi".to_string()),
            (onar_hatasi, "DC04 disk dolu".to_string()),
            (
                Kp6Ortam { guncelle_cokme: true, ..Default::default() },
                pemf_launcher_core::lang::t("rust.hata.onarimGorevCoktu").split("{{").next().unwrap().to_string(),
            ),
        ] {
            let r = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).unwrap();
            assert!(r["status"] == "failed" && r["reason"].as_str().unwrap().contains(&beklenen), "{beklenen}: {r}");
            assert!(
                !o.izler().iter().any(|x| x.starts_with("hazir") || x.starts_with("devret") || x.starts_with("yenile")),
                "backend açılmadı ama devir / yenileme / hazır çağrıldı"
            );
        }
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (inceleme 2026-09-06): profil kaldırma sırası kilit → kesin-seans kapısı → E-stop + kill → "app" penceresini KAPAT → kaldır
    /// (pencere durdurmadan SONRA, silmeden ÖNCE); ilerleme YAYINLANMAZ ve kanal sıfırlanır; rapor alanları UI'ya taşınır; etkin seansta
    /// HİÇBİR ŞEYE dokunulmaz; bozuk manifestte kaldırma çağrılmaz.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D4_remove_profiles_SIRA_durdur_PENCERE_kaldir_ilerleme_YOK_seansta_DOKUNMAZ() {
        let st = AppState::default();
        *st.progress.lock().unwrap() = Some(serde_json::json!("eski"));
        let kok = kp6_kok("d4_kaldir");
        let o = Kp6Ortam::default();
        let r = tauri::async_runtime::block_on(remove_profiles_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()])).unwrap();
        assert_eq!(
            r,
            serde_json::json!({ "status": "ok", "removed": ["vet"], "installed": ["home"], "freed_bytes": 1234, "kept_shared": 2 })
        );
        assert_eq!(
            o.izler(),
            vec![
                "calisan?".to_string(),
                "durdur:izlenen=false".to_string(),
                "pencere_kapat".to_string(),
                "kaldir:vet kilitli=true bekleyen=[] denetim=".to_string(),
            ],
            "profil kaldırma sırası / ilerleme yayını"
        );
        assert!(st.progress.lock().unwrap().is_none(), "kurulum kanalı sıfırlanmadı (eski ilerleme ekranda kalır)");
        let (port, kapat, _y, h) = kp5_yanitlayan(|yol, _| if yol == "/api/health" { r#"{"sessionActive":true}"#.into() } else { "{}".into() });
        let o = Kp6Ortam { calisan: Some(port), ..Default::default() };
        let e = tauri::async_runtime::block_on(remove_profiles_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()])).unwrap_err();
        assert_eq!(e, pemf_launcher_core::lang::t("rust.hata.profilKaldirmaSeansSuruyor"));
        assert_eq!(o.izler(), vec!["calisan?".to_string()], "etkin seansta durduruldu / pencere kapatıldı / silindi");
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        let o = Kp6Ortam::default();
        assert!(tauri::async_runtime::block_on(remove_profiles_ile(&o, &st, kok.clone(), "{bozuk".into(), vec!["vet".into()])).is_err());
        assert!(!o.izler().iter().any(|x| x.starts_with("kaldir")), "bozuk manifestle kaldırma çağrıldı");
        let o = Kp6Ortam::default();
        *o.kaldir_hata.lock().unwrap() = Some(flow::FlowError::Io(std::io::Error::other("KP6 silinemedi")));
        let e = tauri::async_runtime::block_on(remove_profiles_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()])).unwrap_err();
        assert!(e.contains("KP6 silinemedi"), "{e}");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (DENETİM 2026-08-04 + C3 + S4 + 2026-10-18): Başlat — kurulu değilse eylem söyleyen hata, hiçbir şey başlamaz · bu oturumun
    /// backend'i çalışıyorsa YENİ süreç YOK, devir → pencere · başka süreçte çalışan backend SAHİPLENİLİR: önce son oturum ÇEKİLİR (taze
    /// jeton belleğe + "Beni hatırla" kaydına), sonra devir, sonra ROTASYON senkronu, sonra pencere — başlatma YOK, `state.proc`a KONMAZ ·
    /// hiçbiri yoksa başlat → devir → hazır · başlatma düşerse hata, devir / hazır YOK.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D4_start_installed_KURULU_DEGIL_CALISAN_SAHIPLENME_once_cek_sonra_devret_ROTASYON_yeni_BASLAT() {
        let st = AppState::default();
        let bos = kp6_kok("d4_baslat_bos");
        let o = Kp6Ortam::default();
        let e = tauri::async_runtime::block_on(start_installed_ile(&o, &st, bos.clone())).unwrap_err();
        assert_eq!(e, pemf_launcher_core::lang::t("rust.hata.uygulamaKuruluDegil"));
        assert!(o.izler().is_empty(), "kurulu değilken bir şey yapıldı: {:?}", o.izler());
        let kok = kp6_kurulu_kok("d4_baslat");
        // 1) bu oturumda çalışıyor → yeni süreç YOK
        *st.proc.lock().unwrap() = Some((kp6_kisa_cocuk(), 51_234));
        let o = Kp6Ortam::default();
        let r = tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap();
        assert_eq!(r, backend::app_url(51_234));
        assert_eq!(o.izler(), vec!["devret:51234".to_string(), "pencere_ac:51234".to_string()]);
        if let Some((mut c, _)) = st.proc.lock().unwrap().take() { let _ = c.wait(); } // CY2: tek satır
        // 2) başka süreçte çalışan backend → sahiplen: çek (taze oturum) → devret → rotasyon → pencere; state.proc'a KONMAZ
        std::fs::write(secret_store::hatirla_isareti_path(&kok), b"1").unwrap();
        let (port, kapat, yollar, h) = kp5_yanitlayan(|yol, _| {
            if yol == "/api/auth/desktop-session" { kp6_oturum("r-sahip") } else { "{}".into() }
        });
        let o = Kp6Ortam { calisan: Some(port), ..Default::default() };
        let r = tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap();
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert_eq!(r, backend::app_url(port));
        assert_eq!(
            o.izler(),
            vec!["calisan?".to_string(), format!("devret:{port}"), format!("rotasyon:{port}"), format!("pencere_ac:{port}")],
            "sahiplenme sırası"
        );
        assert_eq!(*yollar.lock().unwrap(), vec!["/api/auth/desktop-session".to_string()], "sahiplenmede devirden ÖNCE çekilmedi (S4)");
        assert_eq!(st.session.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()), Some("r-sahip".into()), "taze oturum belleğe alınmadı");
        assert_eq!(secret_store::load(&kok).map(|s| s.refresh_token), Some("r-sahip".into()), "taze oturum diske işlenmedi");
        assert!(st.proc.lock().unwrap().is_none(), "sahiplenilen (bizim başlatmadığımız) backend state.proc'a kondu — kapanışta öldürülür");
        // 2a) CY2 (istem 70): AYNI (bellekten taze OLMAYAN) oturum yeniden çekilirse rotasyon İŞLENMEZ, bellek / kayıt aynı kalır.
        std::fs::write(secret_store::hatirla_isareti_path(&kok), b"1").unwrap();
        let (port, kapat, _y, h) = kp5_yanitlayan(|yol, _| if yol == "/api/auth/desktop-session" { kp6_oturum("r-sahip") } else { "{}".into() });
        let o = Kp6Ortam { calisan: Some(port), ..Default::default() };
        tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap();
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert_eq!(st.session.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()), Some("r-sahip".into()));
        assert_eq!(secret_store::load(&kok).map(|s| s.refresh_token), Some("r-sahip".into()));
        // 2b) sahiplenilen backend'te pencere çıkışı → bellek + kayıt temizlenir, devir yine yapılır (oturum yoktur)
        let (port, kapat, _y, h) = kp5_yanitlayan(|yol, _| if yol == "/api/auth/desktop-session" { r#"{"cikis":true}"#.into() } else { "{}".into() });
        let o = Kp6Ortam { calisan: Some(port), ..Default::default() };
        tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap();
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert!(st.session.lock().unwrap().is_none() && secret_store::load(&kok).is_none(), "sahiplenmede pencere çıkışı uygulanmadı");
        // 3) hiçbiri → başlat → devir → hazır
        let o = Kp6Ortam::default();
        let r = tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap();
        assert_eq!(r, backend::app_url(KP6_PORT));
        assert_eq!(
            o.izler(),
            vec![
                "calisan?".to_string(),
                "baslat kilitli=false bekleyen=[] denetim=".to_string(),
                "ilerleme:\"starting_backend\"".to_string(),
                format!("devret:{KP6_PORT}"),
                format!("yenile:{KP6_PORT}"), // INC-C-28: açık pencere ölü backend'in sayfasında kalmasın (devirden SONRA — çift giriş yok)
                format!("hazir:{KP6_PORT}:{}:oturum=false", backend::app_url(KP6_PORT)),
            ]
        );
        // 4) başlatma düşer → hata; devir / hazır YOK
        let o = Kp6Ortam { baslat_hata: true, ..Default::default() };
        let e = tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap_err();
        assert!(e.contains("KP6 backend acilmadi"), "{e}");
        assert!(!o.izler().iter().any(|x| x.starts_with("devret") || x.starts_with("yenile") || x.starts_with("hazir")));
        let _ = std::fs::remove_dir_all(&kok);
        let _ = std::fs::remove_dir_all(&bos);
    }

    /// KRİTİK (INC-C-34 (1) · G5b6-GY-1, ACİL DURDUR yolu; sıra testi): AÇIK pencere, sahiplenme yoklamasını (2 sn) kaçıran CANLI backend'den
    /// KOPARILMAZ. Sıra: yük altında yanıtsız → ikinci backend YOK, pencere yönlendirilmez, NEDEN söylenir (DC-06: eskiden sessizce donuk
    /// pencereye dönülüyordu), jeton devredilmez · aynı
    /// backend yanıt verince (kimliği tanınıyor, sırrı kanıtlanmadı) o pencereye dönülür · backend GERÇEKTEN ölünce yenisi başlar ve pencere ona geçer ·
    /// eski portu YANIT VEREN yabancı servis almışsa ölü sayılır (kullanıcı yabancı sayfada kilitli kalmaz).
    #[cfg(windows)]
    #[test]
    fn KRITIK_INC_C34_acik_pencere_CANLI_backendden_KOPARILMAZ_olunce_yenisine_gecer() {
        let st = AppState::default();
        let kok = kp6_kurulu_kok("inc_c34_pencere");
        let kos = |port: Option<u16>| {
            let o = Kp6Ortam { pencere_portu: port, ..Default::default() };
            let r = tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap();
            (r, o.izler())
        };
        let kaldi = |port: u16| (backend::app_url(port), vec!["calisan?".to_string(), format!("pencere_ac:{port}")]);
        // 1) yük altında: TCP kabul eder, HTTP yanıtı YAZMAZ (çekirdek kuyruğu bağlantıyı kabul eder)
        let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ln.local_addr().unwrap().port();
        let o = Kp6Ortam { pencere_portu: Some(port), ..Default::default() };
        let e = tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap_err();
        assert_eq!(e, pemf_launcher_core::lang::t("rust.hata.uygulamaYanitVermiyor"));
        assert_eq!(o.izler(), vec!["calisan?".to_string()], "açık pencere bobini sürebilen CANLI backend'den koparıldı (ACİL DURDUR ölü sürece gider)");
        assert!(st.proc.lock().unwrap().is_none(), "bizim başlatmadığımız backend state.proc'a kondu");
        drop(ln);
        // 2) yanıt veren PEMF backend'i, sahiplik kanıtı yok → yine o; jeton ucu ÇAĞRILMAZ
        let (canli, kapat, yollar, h) = kp5_yanitlayan(|_, _| r#"{"service":"PEMF-Vet"}"#.into());
        assert_eq!(kos(Some(canli)), kaldi(canli), "yanıt veren PEMF backend'inden koparıldı");
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert!(yollar.lock().unwrap().iter().all(|y| y.starts_with("/api/health")), "kanıtsız backend'e oturum isteği gitti: {yollar:?}");
        // 3) backend öldü (1'in portu da 2'ninki de kapalı) · 4) port YANIT VEREN yabancı serviste · 5) pencere kapalı → yeni backend + yönlendirme
        let (yabanci, kapat, _y, h) = kp5_yanitlayan(|_, _| r#"{"service":"baska"}"#.into());
        for (ad, p) in [("ölü", Some(canli)), ("yabancı", Some(yabanci)), ("pencere kapalı", None)] {
            let (r, iz) = kos(p);
            assert_eq!(r, backend::app_url(KP6_PORT), "{ad}");
            assert!(iz.iter().any(|x| x.starts_with("baslat ")) && iz.contains(&format!("yenile:{KP6_PORT}")), "{ad}: yeni backend'e geçilmedi: {iz:?}");
            assert!(!iz.iter().any(|x| x.starts_with("pencere_ac:")), "{ad}: ölü backend'in penceresine dönüldü: {iz:?}");
        }
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (DC-06 · INC-C-36 GY-4): pencere KAPALIYKEN de yanıt vermeyen backend varken ikincisi başlamaz. Süre içinde toparlarsa
    /// sahiplenilir; toparlamazsa süre KADAR beklenip neden söylenir; karar görevi çökerse hata döner (yeni backend açılmaz).
    #[cfg(windows)]
    #[test]
    fn KRITIK_DC06_yanitsiz_backend_varken_IKINCISI_baslamaz_toparlarsa_SAHIPLENILIR() {
        let st = AppState::default();
        let kok = kp6_kurulu_kok("dc06");
        let kos = |o: &Kp6Ortam| tauri::async_runtime::block_on(start_installed_ile(o, &st, kok.clone()));
        // toparladı: üçüncü yoklamada kanıtlı backend görünür (port kapalı → çekim yanıtsız, sıra yine sahiplenme sırası)
        let port = kapali_port();
        let o = Kp6Ortam {
            yanitsiz: Arc::new(Mutex::new(2)),
            toparlayan: Some(port),
            yanitsiz_azami: Some(std::time::Duration::from_secs(30)),
            ..Default::default()
        };
        assert_eq!(kos(&o).unwrap(), backend::app_url(port));
        let mut beklenen = vec!["calisan?".to_string(); 3];
        beklenen.extend([format!("devret:{port}"), format!("rotasyon:{port}"), format!("pencere_ac:{port}")]);
        assert_eq!(o.izler(), beklenen, "toparlayan backend sahiplenilmedi");
        // toparlamadı: azami kadar beklendi, hiçbir şey başlatılmadı / öne getirilmedi
        let azami = std::time::Duration::from_millis(700);
        let o = Kp6Ortam { yanitsiz: Arc::new(Mutex::new(u32::MAX)), yanitsiz_azami: Some(azami), ..Default::default() };
        let bas = std::time::Instant::now();
        assert_eq!(kos(&o).unwrap_err(), pemf_launcher_core::lang::t("rust.hata.uygulamaYanitVermiyor"));
        assert!(bas.elapsed() >= azami, "yanıt için beklenmedi");
        let iz = o.izler();
        assert!(iz.len() >= 2 && iz.iter().all(|x| x == "calisan?"), "yanıtsız backend varken başka adım atıldı: {iz:?}");
        // karar görevi çöktü → yeni backend AÇILMAZ
        let o = Kp6Ortam { cokme: true, ..Default::default() };
        let e = kos(&o).unwrap_err();
        assert!(e.starts_with(pemf_launcher_core::lang::t("rust.hata.baslatmaGorevCoktu").split("{{").next().unwrap()), "{e}");
        assert_eq!(o.izler(), vec!["calisan?".to_string()]);
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (DC-01 · INC-C-36): kurulum kilidi başka penceredeyken Başlat yeni backend AÇMAZ ve gerçek nedeni söyler (exe takas sırasında
    /// yerinde olmasa da); çalışan backend ise yine sahiplenilir (süren seans ulaşılır kalır). Açılış, öteki pencerenin takasını "kurtarmaz".
    #[cfg(windows)]
    #[test]
    fn KRITIK_DC01_kurulum_BASKA_pencerede_surerken_baslat_nedeni_soyler_acilis_takasa_DOKUNMAZ() {
        let st = AppState::default();
        let kok = kp6_kurulu_kok("dc01");
        let kos = |o: &Kp6Ortam| tauri::async_runtime::block_on(start_installed_ile(o, &st, kok.clone()));
        std::fs::create_dir_all(install::runtime_new_dir(&kok)).unwrap();
        let kilit = install::kurulum_kilidi_al(&kok).unwrap();
        let e = ortam_algila(&kok);
        assert!(e.kurulum_suruyor, "başka pencerenin kurulumu arayüze söylenmedi");
        assert!(install::runtime_new_dir(&kok).is_dir(), "açılış öteki pencerenin açtığı paketi SİLDİ");
        let baska = pemf_launcher_core::lang::t("rust.hata.baslatBaskaPencereKuruyor");
        let o = Kp6Ortam::default();
        assert_eq!(kos(&o).unwrap_err(), baska);
        assert_eq!(o.izler(), vec!["calisan?".to_string()], "kurulum sürerken yeni backend başlatıldı");
        let port = kapali_port();
        let o = Kp6Ortam { calisan: Some(port), ..Default::default() };
        assert_eq!(kos(&o).unwrap(), backend::app_url(port), "çalışan backend'e ulaşılamadı");
        // tam takas anı: canlı ağaç bir an yok
        std::fs::remove_dir_all(install::runtime_dir(&kok)).unwrap();
        assert_eq!(kos(&Kp6Ortam::default()).unwrap_err(), baska, "takas sırasında 'kurulu değil' dendi");
        drop(kilit);
        assert_eq!(kos(&Kp6Ortam::default()).unwrap_err(), pemf_launcher_core::lang::t("rust.hata.uygulamaKuruluDegil"));
        assert!(!ortam_algila(&kok).kurulum_suruyor);
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (DC-05 · INC-C-33): çalışan backend'in portu açık pencereninkinden farklıysa — eski backend ÖLÜYSE pencere yönlendirilir, eski
    /// backend CANLIYSA pencereye dokunulmaz (ACİL DURDUR bobini süren süreçten kopmaz); aynı portta yönlendirme yok (seçili ekran silinmez).
    #[cfg(windows)]
    #[test]
    fn KRITIK_DC05_pencere_OLU_portta_kalmaz_CANLI_porttan_koparilmaz() {
        let st = AppState::default();
        let kok = kp6_kurulu_kok("dc05");
        let olu = kapali_port();
        let (canli, kapat, _y, h) = kp5_yanitlayan(|_, _| r#"{"service":"PEMF-Vet"}"#.into());
        for (ad, pencere, yenilenir) in [("ölü", Some(olu), true), ("canlı", Some(canli), false), ("aynı", Some(KP6_PORT), false), ("kapalı", None, false)] {
            let mut beklenen = vec![format!("pencere_ac:{KP6_PORT}")];
            if yenilenir {
                beklenen.insert(0, format!("yenile:{KP6_PORT}"));
            }
            for izlenen in [true, false] {
                let o = Kp6Ortam { pencere_portu: pencere, calisan: Some(KP6_PORT), ..Default::default() };
                *st.proc.lock().unwrap() = izlenen.then(|| (kp6_kisa_cocuk(), KP6_PORT));
                tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap();
                let iz: Vec<String> = o.izler().into_iter().filter(|x| x.starts_with("yenile") || x.starts_with("pencere_ac")).collect();
                assert_eq!(iz, beklenen, "{ad} (izlenen={izlenen})");
                let _ = st.proc.lock().unwrap().take().map(|(mut c, _)| c.wait());
            }
        }
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// DC-01 / DC-06 / DC-07 kabuk bağı (S, yorum-soyulmuş): tek pencere kapısı güncelleme ekranı kipinden ve eski exe bekçisinden SONRA,
    /// Tauri kurulmadan ÖNCE; yanıt yalnız arayüz iş parçacığında pencere öne geldikten sonra; yanıtsız backend gerçek port + süreç sorgusu.
    #[test]
    fn DC01_DC06_DC07_kabuk_bagi() {
        let soy = kabuk_soy();
        let ana = &soy[soy.find("fn main() {").expect("main yok")..];
        let sira: Vec<usize> = ["GUNCELLEME_EKRANI_ARG", "guncelleme_bosluguna_dusen_eski_exe_mi(", "Acilis::OncekiGosterildi => return", "tauri::Builder::default()"]
            .iter()
            .map(|c| ana.find(c).unwrap_or_else(|| panic!("{c} yok")))
            .collect();
        assert!(sira.windows(2).all(|w| w[0] < w[1]), "tek pencere kapısının yeri değişti: {sira:?}");
        let goster = &ana[ana.find("while d.bekle()").expect("ikinci açılış dinlenmiyor")..];
        let adim: Vec<usize> = ["run_on_main_thread(", "get_webview_window(\"main\")", "w.unminimize()", "if w.set_focus().is_ok() {", "d2.onayla()"]
            .iter()
            .map(|c| goster.find(c).unwrap_or_else(|| panic!("{c} yok")))
            .collect();
        assert!(adim.windows(2).all(|w| w[0] < w[1]), "yanıt pencere öne gelmeden veriliyor: {adim:?}");
        assert!(soy.contains("backend::yanitsiz_backend_portu(root, install::DEFAULT_PORT, || backend::backend_sureci_var_mi(root)).is_some()"));
        assert!(soy.contains("fn yanitsiz_bekleme(&self) -> std::time::Duration {\n        YANITSIZ_BEKLEME_AZAMI\n    }"));
        assert!(soy.contains("\"okunamadi\": d == Durum::Okunamadi"), "okunamayan güvenlik duvarı durumu arayüze söylenmiyor");
    }

    /// KRİTİK (YS3 d · B12, YG2 LattePanda): "app" penceresi kapatılıp HEMEN Başlat → kapanmakta olan backend SAHİPLENİLMEZ. Başlat önce
    /// arka plan söküm işinin BİTMESİNİ bekler, ANCAK SONRA çalışan backend arar (söküm bitince port dosyası silinmiş, backend ölü → yeni
    /// backend başlar, pencere ona açılır). Söküm tutamağı YERİNDE kalır (ana pencere kapanışı onu join eder).
    #[cfg(windows)]
    #[test]
    fn KRITIK_YS3_B12_baslat_UCUSTAKI_sokum_BITMEDEN_calisan_backend_ARAMAZ() {
        let st = AppState::default();
        let kok = kp6_kurulu_kok("ys3_b12_sokum");
        let o = Kp6Ortam::default();
        let iz = o.iz.clone();
        *st.teardown.lock().unwrap() = Some(std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(400));
            iz.lock().unwrap().push("sokum_bitti".into());
        }));
        let r = tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap();
        assert_eq!(r, backend::app_url(KP6_PORT));
        let izler = o.izler();
        assert_eq!(izler.first().map(String::as_str), Some("sokum_bitti"), "çalışan backend söküm BİTMEDEN arandı (B12): {izler:?}");
        assert_eq!(izler.get(1).map(String::as_str), Some("calisan?"), "{izler:?}");
        assert!(izler.iter().any(|x| x.starts_with("hazir:")), "yeni backend başlatılmadı: {izler:?}");
        assert!(st.teardown.lock().unwrap().is_some(), "söküm tutamağı alındı — ana pencere kapanışı artık join edemez");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (YS3 d · B12): söküm azamide bitmezse Başlat eylem söyleyen hatayla döner — çalışan backend ARANMAZ (kapanmakta olan
    /// backend sahiplenilmez), pencere AÇILMAZ, başlatma YOK.
    #[cfg(windows)]
    #[test]
    fn KRITIK_YS3_B12_sokum_AZAMIDE_bitmezse_pencere_ACILMAZ_eylem_soylenir() {
        let st = AppState::default();
        let kok = kp6_kurulu_kok("ys3_b12_azami");
        let o = Kp6Ortam { sokum_azami: Some(std::time::Duration::from_millis(100)), calisan: Some(KP6_PORT), ..Default::default() };
        let (tx, rx) = std::sync::mpsc::channel::<()>();
        *st.teardown.lock().unwrap() = Some(std::thread::spawn(move || {
            let _ = rx.recv();
        }));
        let e = tauri::async_runtime::block_on(start_installed_ile(&o, &st, kok.clone())).unwrap_err();
        assert_eq!(e, pemf_launcher_core::lang::t("rust.hata.uygulamaHalaKapaniyor"));
        assert!(o.izler().is_empty(), "söküm sürerken bir şey yapıldı: {:?}", o.izler());
        tx.send(()).unwrap();
        // CY1 (istem 70): tek satır — `if let`in hiç koşmayan örtük else kolu kapanış satırında açık kalıyordu (GitHub fark kapsamı).
        if let Some(h) = st.teardown.lock().unwrap().take() { h.join().unwrap(); }
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (YS3 d · B12): pencere yükleme doğrulaması — sağlıklı yüklemede yönlendirme YOK (tek yoklama) · sağlık geç gelirse TAM bir
    /// kez yeniden yönlenir · hiç gelmezse 1 + `deneme` yoklamadan sonra vazgeçer (sonsuz döngü / yönlendirme fırtınası YOK) · aralık
    /// gerçekten beklenir.
    #[test]
    fn KRITIK_YS3_B12_pencere_yuklemesi_SAGLIK_gelince_yeniden_yonlenir_SINIRLI() {
        use std::cell::Cell;
        let z = std::time::Duration::ZERO;
        let (yok, yon) = (Cell::new(0u32), Cell::new(0u32));
        let saglikli = || {
            yok.set(yok.get() + 1);
            true
        };
        assert!(!pencere_yuklemesini_dogrula(&saglikli, &|| yon.set(yon.get() + 1), 5, z));
        assert_eq!((yok.get(), yon.get()), (1, 0), "sağlıklı yüklemede yeniden yoklandı / yönlendi");
        let (yok, yon) = (Cell::new(0u32), Cell::new(0u32));
        let ucuncude = || {
            yok.set(yok.get() + 1);
            yok.get() >= 3
        };
        assert!(pencere_yuklemesini_dogrula(&ucuncude, &|| yon.set(yon.get() + 1), 5, z));
        assert_eq!((yok.get(), yon.get()), (3, 1), "geç gelen sağlıkta bir kez yönlenmedi");
        let (yok, yon) = (Cell::new(0u32), Cell::new(0u32));
        let hic = || {
            yok.set(yok.get() + 1);
            false
        };
        assert!(!pencere_yuklemesini_dogrula(&hic, &|| yon.set(yon.get() + 1), 5, z));
        assert_eq!((yok.get(), yon.get()), (6, 0), "hiç gelmeyen sağlıkta deneme sınırı tutmadı");
        let bas = std::time::Instant::now();
        pencere_yuklemesini_dogrula(&|| false, &|| {}, 2, std::time::Duration::from_millis(30));
        assert!(bas.elapsed() >= std::time::Duration::from_millis(60), "yeniden deneme aralığı beklenmedi");
    }

    /// YS3 d · B12: söküm beklemesinin kolları — iş yok (hemen `true`) · süren iş (azami dolunca `false`, azami kadar beklenmiş) · biten
    /// iş (`true`) · tutamak her durumda YERİNDE.
    #[test]
    fn YS3_B12_sokum_beklemesi_kollari_tutamak_yerinde() {
        let t: Mutex<Option<std::thread::JoinHandle<()>>> = Mutex::new(None);
        assert!(sokum_bitene_kadar_bekle(&t, std::time::Duration::ZERO));
        let (tx, rx) = std::sync::mpsc::channel::<()>();
        *t.lock().unwrap() = Some(std::thread::spawn(move || {
            let _ = rx.recv();
        }));
        let bas = std::time::Instant::now();
        assert!(!sokum_bitene_kadar_bekle(&t, std::time::Duration::from_millis(80)));
        assert!(bas.elapsed() >= std::time::Duration::from_millis(80));
        tx.send(()).unwrap();
        assert!(sokum_bitene_kadar_bekle(&t, std::time::Duration::from_secs(5)));
        assert!(t.lock().unwrap().is_some(), "tutamak alındı");
    }

    /// YS3 d · B12 kabuk bağı (S, yorum-soyulmuş): üretim azamisi sabitten; pencere yükleme doğrulaması yüklemenin BİTİŞ olayında,
    /// GERÇEK imzalı sağlık yoklamasıyla ve sabit sınırla bağlı.
    #[test]
    fn YS3_B12_kabuk_bagi_uretim_azamisi_ve_yukleme_dogrulamasi() {
        let soy = kabuk_soy();
        assert!(soy.contains("fn baslat_sokum_azami(&self) -> std::time::Duration {\n        BASLAT_SOKUM_BEKLEME_AZAMI\n    }"));
        let ow = &soy[soy.find("fn open_app_window(").expect("open_app_window yok")..];
        let ow = &ow[..ow.find("\nfn ").expect("sonraki fn yok")];
        assert!(ow.contains("PageLoadEvent::Finished"), "yükleme bitiş olayına bağlı değil");
        assert!(
            ow.contains("pencere_yuklemesini_dogrula(&|| pencere_sayfasi_saglikli_mi(port()), &yenile, PENCERE_YENIDEN_DENEME, PENCERE_YENIDEN_ARALIK)"),
            "yükleme doğrulaması gerçek imzalı yoklamaya / sabit sınıra bağlı değil"
        );
        // INC-C-28: kapanımlar pencere kurulurken yakalanan ESKİ portu değil PENCERE_PORTU'nu O AN okur; port açılışta ve yenilemede yazılır.
        assert!(ow.contains("let port = || PENCERE_PORTU.load("), "yükleme doğrulaması eski portu yokluyor");
        let yaz = ow.find("PENCERE_PORTU.store(port").expect("port pencere açılırken yazılmıyor");
        assert!(yaz < ow.find("WebviewWindowBuilder::new").unwrap(), "port pencere kurulduktan SONRA yazılıyor");
        let py = &soy[soy.find("fn uygulama_penceresini_yenile(app").expect("pencere yenileme yok")..];
        let py = &py[..py.find("\nfn ").unwrap_or(py.len())];
        assert!(py.find("PENCERE_PORTU.store(port").expect("yenilemede port yazılmıyor") < py.find("win.navigate(").unwrap());
        // INC-C-34 (1): Başlat'ın "açık pencere canlı backend'e mi bağlı" sorusu GERÇEK pencereye ve o anki porta bakar.
        assert!(
            soy.contains("fn acik_pencere_portu(&self) -> Option<u16> {\n        self.get_webview_window(\"app\").map(|_| PENCERE_PORTU.load(Ordering::Acquire))\n    }"),
            "açık pencerenin portu gerçek pencereye / PENCERE_PORTU'na bağlı değil"
        );
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-6 D5 (madde 6) · `uninstall_ile` — kaldırmanın gövdesi, kayıtçı sahte `KomutOrtami` ile (gerçek UAC / NSIS / çıkış YOK).
    // ═════════════════════════════════════════════════════════════════════════════════════

    /// KRİTİK (🔴 KIRMIZI ÇİZGİ — TIBBİ GÜVENLİK + DENETİM 2026-08-06 + SON-A1.53): kaldırma kilit TUTULURKEN izlenen backend'i ÖNCE söker
    /// (E-stop + kill, `state.proc` alınır), SONRA BU kurulumun exe'sine ait güvenlik duvarı kurallarını yükseltilmiş betikle siler,
    /// SONRA kaldırıcıyı başlatır, EN SON çıkar (iş bitmeden çıkılmaz). Güvenlik duvarı temizliğinin hatası (UAC reddi / kod) YUTULUR.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D5_uninstall_SIRA_sokum_fw_kaldirici_CIK_fw_hatasi_YUTULUR() {
        for (ad, fw) in [
            ("tamam", None),
            ("uac_reddi_kodu", Some(Ok(pemf_launcher_core::share::KOD_UAC_REDDEDILDI))),
            ("calismadi", Some(Err("KP6 powershell yok".to_string()))),
        ] {
            let kok = kp6_kok(&format!("d5_{ad}"));
            let kaldirici = kok.join("uninstall.exe");
            std::fs::write(&kaldirici, b"NSIS").unwrap();
            let st = AppState::default();
            *st.proc.lock().unwrap() = Some((kp6_kisa_cocuk(), 51_777));
            let o = Kp6Ortam { kaldirici: Some(kaldirici.clone()), ..Default::default() };
            *o.fw.lock().unwrap() = fw;
            tauri::async_runtime::block_on(uninstall_ile(&o, &st, kok.clone())).unwrap_or_else(|e| panic!("{ad}: {e}"));
            assert_eq!(
                o.izler(),
                vec![
                    "sokum:izlenen=true kilitli=true".to_string(),
                    "fw".to_string(),
                    "kaldirici?".to_string(),
                    "kaldirici_baslat:uninstall.exe".to_string(),
                    "cik".to_string(),
                ],
                "{ad}: kaldırma sırası"
            );
            assert!(st.proc.lock().unwrap().is_none(), "{ad}: izlenen backend söküme verilmedi");
            let betik = o.betik.lock().unwrap().clone();
            assert_eq!(betik, pemf_launcher_core::firewall::silme_betigi(&install::backend_path(&kok)), "{ad}: temizlik BU kurulumun exe'siyle değil");
            assert!(install::kurulum_kilidi_al(&kok).is_ok(), "{ad}: kilit bırakılmadı");
            let _ = std::fs::remove_dir_all(&kok);
        }
    }

    /// KRİTİK: kaldırıcı YOKSA (ya da yolu var ama dosya yok) eylem söyleyen hata ve başlatıcı ÇIKMAZ (kullanıcı ekranda kalır); kaldırıcı
    /// BAŞLAMAZSA hata ve ÇIKMAZ; başka pencere kurulum yaparken (kilit dolu) HİÇBİR ŞEYE dokunulmaz (backend sökülmez).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D5_uninstall_KALDIRICI_yok_ya_da_baslamazsa_CIKMAZ_kilit_doluysa_DOKUNMAZ() {
        let kok = kp6_kok("d5_yok");
        let st = AppState::default();
        for kaldirici in [None, Some(kok.join("uninstall.exe"))] {
            let o = Kp6Ortam { kaldirici, ..Default::default() };
            let e = tauri::async_runtime::block_on(uninstall_ile(&o, &st, kok.clone())).unwrap_err();
            assert_eq!(e, pemf_launcher_core::lang::t("rust.hata.kaldiriciYok"));
            assert_eq!(o.izler(), vec!["sokum:izlenen=false kilitli=true".to_string(), "fw".to_string(), "kaldirici?".to_string()]);
        }
        std::fs::write(kok.join("uninstall.exe"), b"NSIS").unwrap();
        let o = Kp6Ortam { kaldirici: Some(kok.join("uninstall.exe")), kaldirici_hata: true, ..Default::default() };
        let e = tauri::async_runtime::block_on(uninstall_ile(&o, &st, kok.clone())).unwrap_err();
        assert!(e.contains("KP6 kaldirici baslamadi"), "{e}");
        assert!(!o.izler().contains(&"cik".to_string()), "kaldırıcı başlamadı ama başlatıcı çıktı");
        let kilit = install::kurulum_kilidi_al(&kok).unwrap();
        *st.proc.lock().unwrap() = Some((kp6_kisa_cocuk(), 51_778));
        let o = Kp6Ortam { kaldirici: Some(kok.join("uninstall.exe")), ..Default::default() };
        assert!(tauri::async_runtime::block_on(uninstall_ile(&o, &st, kok.clone())).is_err());
        assert!(o.izler().is_empty(), "kilit doluyken dokunuldu: {:?}", o.izler());
        assert!(st.proc.lock().unwrap().is_some(), "kilit doluyken izlenen backend söküldü");
        drop(kilit);
        if let Some((mut c, _)) = st.proc.lock().unwrap().take() { let _ = c.wait(); } // CY2: tek satır
        let _ = std::fs::remove_dir_all(&kok);
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-6 D6 (madde 6) · `apply_runtime_update_ile` — katman güncellemesinin gövdesi. Kayıtçı sahte `KomutOrtami` (kapı / güncelleme /
    // kimlikli başlatma / pencere); dbReady + firmware kararı, E-stop'lu söküm (KP-5 B1 sahte süreç + sahte backend + `test-kancasi`),
    // deneme sayacı, geri alma ve onay GERÇEK çağrılarla, geçici kökte. Gerçek ağ / gerçek backend / 8000 YOK.
    // ═════════════════════════════════════════════════════════════════════════════════════

    /// KP-5 B1 sahte backend'inin sağlık gövdesi ayarlanabilir eşi: çocuk CANLIYKEN yanıtlar, ölünce dinleyiciyi kapatır.
    #[cfg(windows)]
    fn kp6_saglikli_backend(ln: std::net::TcpListener, ad: String, pid: u32, saglik: &'static str, kayit: Kp5Kayit) -> std::thread::JoinHandle<()> {
        use std::io::{Read, Write};
        ln.set_nonblocking(true).unwrap();
        std::thread::spawn(move || {
            let bitis = std::time::Instant::now() + std::time::Duration::from_secs(60);
            while std::time::Instant::now() < bitis && kp5_cocuk_canli_mi(&ad, pid) {
                let Ok((mut c, _)) = ln.accept() else {
                    std::thread::sleep(std::time::Duration::from_millis(5));
                    continue;
                };
                let _ = c.set_nonblocking(false);
                let _ = c.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                let mut buf = vec![0u8; 8192];
                let n = c.read(&mut buf).unwrap_or(0);
                if n == 0 {
                    continue;
                }
                let istek = String::from_utf8_lossy(&buf[..n]).to_string();
                let mut ilk = istek.lines().next().unwrap_or("").split_whitespace();
                let (yontem, yol) = (ilk.next().unwrap_or("").to_string(), ilk.next().unwrap_or("").to_string());
                kayit.lock().unwrap().push((yontem, yol.clone(), std::time::Instant::now(), kp5_cocuk_canli_mi(&ad, pid)));
                let govde = match yol.as_str() {
                    "/api/hardware/kapanis_durdur" => r#"{"status":"success","confirmed":true,"stmStopped":true,"mqttResults":[]}"#,
                    "/api/health" => saglik,
                    _ => "{}",
                };
                let _ = c.write_all(
                    format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{govde}", govde.len())
                        .as_bytes(),
                );
                let _ = c.flush();
            }
            drop(ln);
        })
    }

    /// Kurulu kök: yeni sürüm `runtime` + eski sürüm `runtime.old` (tam takas bekliyor) + bayat base kaydı; manifest base sha'sı farklı
    /// (deneme sayacının hedefi "base:<sha>").
    fn kp6_guncelleme_koku(ad: &str, sha: &str) -> (std::path::PathBuf, String) {
        let kok = kp6_kok(ad);
        let exe = |k: &std::path::Path| k.join("PEMF_Backend").join(pemf_launcher_core::platform::backend_exe_name());
        for (d, icerik) in [(install::runtime_dir(&kok), b"YENI-SURUM".as_slice()), (install::runtime_old_dir(&kok), b"ESKI-SURUM".as_slice())] {
            std::fs::create_dir_all(exe(&d).parent().unwrap()).unwrap();
            std::fs::write(exe(&d), icerik).unwrap();
        }
        install::record_base_sha(&kok, &"b".repeat(64));
        let plat = pemf_launcher_core::platform::current();
        let m = format!(
            r#"{{"schema":2,"version":"9.9.9","runtimes":{{"{plat}":{{"url":"https://example.invalid/base.zip","sha256":"{sha}","size":5,"kind":"zip"}}}},"models":{{}},"model_parts":{{}}}}"#
        );
        (kok, m)
    }

    fn kp6_exe_icerigi(kok: &std::path::Path) -> Vec<u8> {
        std::fs::read(install::backend_path(kok)).unwrap()
    }

    /// KRİTİK (GK · Y253 + C2 + dbReady / firmware kapıları geçti): sıra kapı (kilit TUTULURKEN) → E-stop + kill → güncelleme (denetim
    /// bayrağı sıfırlanmış) → sağlık kapısı backend'i ONAYLANACAK paket kimliğiyle → dbReady + firmware "devam" → ONAY (runtime.old silinir,
    /// sha kaydı) + deneme sayacı SIFIRLANIR → hazır kolunda devir → pencere yenile → backend hazır; `ready`.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D6_guncelleme_BASARI_sira_kapi_durdur_guncelle_KIMLIKLE_baslat_ONAY_sayac_sifir_DEVIR_yenile_hazir() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let (kok, m) = kp6_guncelleme_koku("d6_basari", &"f".repeat(64));
        install::record_runtime_attempt(&kok, "base:eski");
        let (port, kapat, yollar, h) =
            kp5_yanitlayan(|yol, _| if yol == "/api/health" { r#"{"dbReady":true,"firmwareGuncelleme":{"kontrol_edildi":true}}"#.into() } else { "{}".into() });
        let st = AppState::default();
        st.control.store(CTL_CANCEL, Ordering::Relaxed);
        let o = Kp6Ortam::default();
        *o.kimlikli.lock().unwrap() = Some((kp6_kisa_cocuk(), port));
        let geri = flow::GeriAlmaBilgisi { tam_takas: true, app_sha: "a".repeat(64), base_sha: "c".repeat(64), ..Default::default() };
        *o.guncelle_sonuc.lock().unwrap() = Some(Ok(geri.clone()));
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m)).unwrap();
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert_eq!(r, serde_json::json!({ "status": "ready", "url": backend::app_url(port) }));
        assert_eq!(
            o.izler(),
            vec![
                "kapi?".to_string(),
                "durdur:izlenen=false".to_string(),
                "guncelle kilitli=true bekleyen=[] denetim=Continue".to_string(),
                "ilerleme:\"extracting\"".to_string(),
                format!("baslat_kimlikli:{} kilitli=true bekleyen=[] denetim=", "a".repeat(64)),
                format!("devret:{port}"),
                format!("yenile:{port}"),
                format!("hazir:{port}:{}:oturum=false", backend::app_url(port)),
            ],
            "güncelleme sırası"
        );
        assert!(yollar.lock().unwrap().iter().all(|y| y == "/api/health"), "sağlık kapısı dışında istek: {:?}", yollar.lock().unwrap());
        assert!(!install::runtime_old_dir(&kok).exists(), "onaylanan güncellemenin eski sürümü silinmedi");
        assert_eq!(install::read_runtime_attempt(&kok), None, "başarılı güncellemeden sonra deneme sayacı sıfırlanmadı");
        assert_eq!(kp6_exe_icerigi(&kok), b"YENI-SURUM");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (D1.37 · B-10.47 + LN L2 · Y16 + Y81 + B-10.46, DAVRANIŞLA — `launcher_ok_decision.py` pinli denetimlerinin karşılığı):
    /// yeni sürüm açıldı ama (a) dbReady=false → E-stop'lu söküm (STOP + yakma + son oturum, süreç CANLIYKEN → kill) → sayaç → ESKİ sürüm →
    /// `rolled_back` + DB nedeni, kod YOK · (b) kart yazılımı uyumsuz (`istemciGeriAlinmali`) → aynı sıra, kod `firmware_uyumsuz` ·
    /// (c) sağlık kapısı backend'i AÇILMADI → sayaç → eski sürüm, neden = açılış hatası. Hiçbirinde ONAY / devir / pencere YOK.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D6_GERI_ALMA_dbReady_FIRMWARE_saglik_kapisi_DUSTU_estoplu_sokum_SAYAC_eski_surum_ONAY_YOK() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        for (ad, saglik, kod) in [
            ("db", r#"{"service":"PEMF-Vet","dbReady":false,"firmwareGuncelleme":{"kontrol_edildi":true}}"#, None),
            ("fw", r#"{"service":"PEMF-Vet","dbReady":true,"firmwareGuncelleme":{"istemciGeriAlinmali":true}}"#, Some(KOD_FIRMWARE_UYUMSUZ)),
        ] {
            let sha = "d".repeat(64);
            let (kok, m) = kp6_guncelleme_koku(&format!("d6_geri_{ad}"), &sha);
            let (cocuk, pid, ikili) = kp5_sahte_surec();
            let ln = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let port = ln.local_addr().unwrap().port();
            let kayit: Kp5Kayit = Arc::new(Mutex::new(Vec::new()));
            let sunucu = kp6_saglikli_backend(ln, ikili.clone(), pid, saglik, kayit.clone());
            let st = AppState::default();
            let o = Kp6Ortam::default();
            *o.kimlikli.lock().unwrap() = Some((cocuk, port));
            let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m)).unwrap();
            let _ = sunucu.join();
            assert_eq!(r["status"], "rolled_back", "{ad}: {r}");
            assert_eq!(r["kod"], serde_json::json!(kod), "{ad}: arayüz notu kodu");
            assert_eq!(r["rollback_error"], serde_json::Value::Null, "{ad}: {r}");
            if ad == "db" {
                assert!(r["reason"].as_str().unwrap().contains("veritabanı hazır değil"), "{ad}: {r}");
            } else {
                assert_eq!(r["reason"], pemf_launcher_core::lang::t("rust.hata.guncellemeFirmwareUyumsuz"));
            }
            let yollar = kp5_yollar(&kayit);
            let stop = yollar.iter().position(|y| y == &kp5_cift("POST", "/api/hardware/kapanis_durdur")).expect("E-stop yapılmadı");
            assert!(yollar[..stop].iter().all(|(_, p)| p == "/api/health"), "{ad}: E-stop'tan önce sağlık dışı istek: {yollar:?}");
            assert_eq!(yollar.last(), Some(&kp5_cift("GET", "/api/auth/desktop-session")), "{ad}: söküm son oturum çekimiyle bitmedi");
            assert!(kayit.lock().unwrap().iter().all(|(_, _, _, c)| *c), "{ad}: istek süreç ÖLDÜKTEN sonra (kill E-stop'tan önce)");
            assert!(!kp5_cocuk_canli_mi(&ikili, pid), "{ad}: yeni sürümün backend'i öldürülmedi");
            assert_eq!(install::read_runtime_attempt(&kok), Some((format!("base:{sha}"), 1)), "{ad}: deneme sayacı");
            assert_eq!(kp6_exe_icerigi(&kok), b"ESKI-SURUM", "{ad}: eski sürüme dönülmedi");
            assert!(!o.izler().iter().any(|x| x.starts_with("devret") || x.starts_with("yenile") || x.starts_with("hazir")), "{ad}: geri alınan sürüm devralındı");
            let _ = std::fs::remove_dir_all(&kok);
        }
        let sha = "e".repeat(64);
        let (kok, m) = kp6_guncelleme_koku("d6_geri_acilmadi", &sha);
        let st = AppState::default();
        let o = Kp6Ortam { kimlikli_hata: true, ..Default::default() };
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m)).unwrap();
        assert_eq!(r["status"], "rolled_back");
        assert!(r["reason"].as_str().unwrap().contains("KP6 saglik kapisi acilmadi"), "{r}");
        assert_eq!(install::read_runtime_attempt(&kok), Some((format!("base:{sha}"), 1)), "sağlık kapısı düşünce sayaç yazılmadı (B-10.46)");
        assert!(!install::runtime_kurulamadi_mi(&kok, &format!("base:{sha}")), "başlayamayan sürüm 'kurulamadı' sayıldı (DC-08)");
        assert_eq!(kp6_exe_icerigi(&kok), b"ESKI-SURUM");
        assert!(install::runtime_old_dir(&kok).exists() == false);
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK (seans / yakma kapısı + kilit + C2 iç yol): kapı reddederse (etkin seans / yakma / yanıtsız) neden aynen döner, backend'e
    /// DOKUNULMAZ · kilit doluysa kapı bile sorulmaz · duraklat / iptal (ağ + açma) durum, sayaç YOK · değişiklik yoksa `noop`, başlatma YOK ·
    /// DETERMİNİSTİK hata sayaç (döngü kırıcı), GEÇİCİ ağ hatası sayaç YOK. INC-C-28: ikisi de backend DURDURULDUKTAN sonradır → `failed`
    /// (arayüz açık uygulamayı yeniden başlatır); `Err` yalnız kapı / kilit reddidir (backend'e dokunulmadı).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D6_KAPI_kilit_DURUMLAR_noop_DETERMINISTIK_hata_sayar_GECICI_saymaz() {
        let sha = "9".repeat(64);
        let (kok, m) = kp6_guncelleme_koku("d6_durum", &sha);
        let st = AppState::default();
        let o = Kp6Ortam { kapi_engeli: Some("SEANS-SURUYOR".into()), ..Default::default() };
        let e = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap_err();
        assert_eq!(e, "SEANS-SURUYOR");
        assert_eq!(o.izler(), vec!["kapi?".to_string()], "kapı reddinde backend'e dokunuldu");
        let kilit = install::kurulum_kilidi_al(&kok).unwrap();
        let o = Kp6Ortam::default();
        assert!(tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).is_err());
        assert!(o.izler().is_empty(), "kilit doluyken dokunuldu: {:?}", o.izler());
        drop(kilit);
        for (hata, beklenen) in [
            (flow::FlowError::Net(net::NetError::Paused), "paused"),
            (flow::FlowError::Net(net::NetError::Cancelled), "cancelled"),
            (flow::FlowError::Extract(extract::ExtractError::Cancelled), "cancelled"),
        ] {
            let o = Kp6Ortam::default();
            *o.guncelle_sonuc.lock().unwrap() = Some(Err(hata));
            let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap();
            assert_eq!(r, serde_json::json!({ "status": beklenen }));
            assert_eq!(install::read_runtime_attempt(&kok), None, "{beklenen}: kullanıcı kararı döngü kırıcıya sayıldı");
        }
        let o = Kp6Ortam::default();
        *o.guncelle_sonuc.lock().unwrap() = Some(Ok(flow::GeriAlmaBilgisi::default()));
        assert_eq!(tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap(), serde_json::json!({ "status": "noop" }));
        assert!(!o.izler().iter().any(|x| x.starts_with("baslat")), "değişiklik yokken sağlık kapısı backend'i başlatıldı");
        let o = Kp6Ortam::default();
        *o.guncelle_sonuc.lock().unwrap() = Some(Err(flow::FlowError::Net(net::NetError::HttpStatus { status: 503, url: "u".into() })));
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap();
        assert!(r["status"] == "failed" && r["reason"].as_str().unwrap().contains("503"), "{r}");
        assert!(o.izler().iter().any(|x| x.starts_with("durdur:")), "backend durdurulmadan hata (sınama geçersiz): {:?}", o.izler());
        assert_eq!(install::read_runtime_attempt(&kok), None, "GEÇİCİ ağ hatası döngü kırıcıya sayıldı (güncelleme kalıcı bloklanır)");
        // INC-C-34 (6) TD-6: görev ÇÖKERSE (JoinError) de backend DURDURULMUŞTUR → `failed` (Err DEĞİL): arayüz açık uygulamayı yeniden başlatır.
        let o = Kp6Ortam { guncelle_cokme: true, ..Default::default() };
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).expect("görev çökmesi kapı reddi gibi (Err) döndü");
        let onek = pemf_launcher_core::lang::t_ile("rust.hata.guncellemeGorevCoktu", &[("e", "")]);
        assert!(r["status"] == "failed" && r["reason"].as_str().unwrap().starts_with(onek.trim_end()), "{r}");
        assert!(o.izler().iter().any(|x| x.starts_with("durdur:")), "{:?}", o.izler());
        let o = Kp6Ortam::default();
        *o.guncelle_sonuc.lock().unwrap() = Some(Err(flow::FlowError::Io(std::io::Error::other("KP6 model kilitli"))));
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap();
        assert!(r["status"] == "failed" && r["reason"].as_str().unwrap().contains("KP6 model kilitli"), "{r}");
        assert_eq!(install::read_runtime_attempt(&kok), Some((format!("base:{sha}"), 1)), "DETERMİNİSTİK hata sayılmadı (C2 iç yol)");
        assert!(install::runtime_kurulamadi_mi(&kok, &format!("base:{sha}")), "açılamayan paket 'kuruldu ama başlayamadı' sayılır (DC-08)");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK · DK (istem 61) madde 3: zip saklama kuralı YALNIZ başarıda koşar — profil kurulumu / onarım bittikten SONRA (backend
    /// başlatılmadan, kilit TUTULURKEN) · güncellemede sağlık kapısı ONAYINDAN sonra ya da katman değişmediyse (profil güncellenmiş
    /// olabilir) · hata / duraklat / iptal / geri almada HİÇ. (Kural ve eşik çekirdekte: `cache::tests`.)
    #[cfg(windows)]
    #[test]
    #[allow(non_snake_case)]
    fn KRITIK_DK3_zip_saklamasi_YALNIZ_basarida_ve_ONAYDAN_sonra() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let st = AppState::default();
        let kok = kp6_kok("dk3_kur");
        let o = Kp6Ortam::default();
        tauri::async_runtime::block_on(install_and_launch_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()])).unwrap();
        // iz: durdur · kur · ilerleme → SAKLAMA (3) → baslat …
        assert_eq!(*o.saklama.lock().unwrap(), vec![(3, true)], "kurulum: saklama yeri / kilit — {:?}", o.izler());
        let o = Kp6Ortam::default();
        tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).unwrap();
        // iz: calisan? · durdur · onar · ilerleme → SAKLAMA (4)
        assert_eq!(*o.saklama.lock().unwrap(), vec![(4, true)], "onarım: {:?}", o.izler());
        for hata in [flow::FlowError::Net(net::NetError::Paused), flow::FlowError::Io(std::io::Error::other("KP6 disk dolu"))] {
            let o = Kp6Ortam::default();
            *o.kur_hata.lock().unwrap() = Some(hata);
            let _ = tauri::async_runtime::block_on(install_and_launch_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()]));
            assert!(o.saklama.lock().unwrap().is_empty(), "yarım / hatalı kurulumda saklama koştu");
        }
        let o = Kp6Ortam::default();
        *o.onar_hata.lock().unwrap() = Some(flow::FlowError::Net(net::NetError::Cancelled));
        let _ = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest()));
        assert!(o.saklama.lock().unwrap().is_empty(), "iptal edilen onarımda saklama koştu");
        let _ = std::fs::remove_dir_all(&kok);
        // güncelleme: katman değişmedi → SAKLAMA · sağlık kapısı düştü (geri alma) → YOK
        let (kok, m) = kp6_guncelleme_koku("dk3_gunc", &"9".repeat(64));
        let o = Kp6Ortam::default();
        *o.guncelle_sonuc.lock().unwrap() = Some(Ok(flow::GeriAlmaBilgisi::default()));
        tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap();
        // iz: kapi? · durdur · guncelle · ilerleme → SAKLAMA (4)
        assert_eq!(*o.saklama.lock().unwrap(), vec![(4, true)], "değişiklik yok: {:?}", o.izler());
        let o = Kp6Ortam { kimlikli_hata: true, ..Default::default() };
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m)).unwrap();
        assert_eq!(r["status"], "rolled_back");
        assert!(o.saklama.lock().unwrap().is_empty(), "geri alınan güncellemede saklama koştu");
        let _ = std::fs::remove_dir_all(&kok);
        // sağlık kapısı GEÇTİ → ONAY → SAKLAMA (5) → devir …
        let (kok, m) = kp6_guncelleme_koku("dk3_onay", &"f".repeat(64));
        let (port, kapat, _y, h) =
            kp5_yanitlayan(|yol, _| if yol == "/api/health" { r#"{"dbReady":true,"firmwareGuncelleme":{"kontrol_edildi":true}}"#.into() } else { "{}".into() });
        let o = Kp6Ortam::default();
        *o.kimlikli.lock().unwrap() = Some((kp6_kisa_cocuk(), port));
        *o.guncelle_sonuc.lock().unwrap() = Some(Ok(flow::GeriAlmaBilgisi { tam_takas: true, app_sha: "a".repeat(64), ..Default::default() }));
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m)).unwrap();
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert_eq!(r["status"], "ready", "{r}");
        assert_eq!(*o.saklama.lock().unwrap(), vec![(5, true)], "onay: {:?}", o.izler());
        assert!(!install::runtime_old_dir(&kok).exists(), "ÖN KOŞUL: onay yapılmadı");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// #56 sahnesi: `vet` profili kurulu ve manifestle aynı; diskte eski sürümden kalan küçük bir ürün dosyası. Döner: (kök, manifest, dosya).
    #[cfg(windows)]
    fn eski_modelli_kok(ad: &str) -> (std::path::PathBuf, String, std::path::PathBuf) {
        let (kok, m) = kp6_guncelleme_koku(ad, &"f".repeat(64));
        let vet = "d".repeat(64);
        let m = m.replace(r#""models":{}"#, &format!(r#""models":{{"vet":{{"url":"https://example.invalid/vet.zip","sha256":"{vet}","size":5,"kind":"zip"}}}}"#));
        install::add_installed_profiles(&kok, &["vet".into()]);
        install::record_model_sha(&kok, "vet", &vet);
        std::fs::write(kok.join("model_listeleri.json"), format!(r#"{{"vet":{{"sha":"{vet}","dosyalar":[]}}}}"#)).unwrap();
        let eski = kok.join("ai_models/ai_hub/inference_human_kidney_disease/best_model.txt");
        std::fs::create_dir_all(eski.parent().unwrap()).unwrap();
        std::fs::write(&eski, b"ExtraTrees\r\n").unwrap();
        (kok, m, eski)
    }

    /// KRİTİK · 2.4.5 #56 ÖNCE-KIRMIZI: hiçbir pakette olmayan eski model dosyası güncelleme ONAYLANINCA silinir; güncelleme geri alınırsa kalır
    /// (eski sürüm onu isteyebilir). Başlatıcı açılışında da silinir; o sırada başka pencere kurulum yapıyorsa dokunulmaz.
    #[cfg(windows)]
    #[test]
    fn KRITIK_245_56_eski_model_YALNIZ_onaydan_SONRA_ve_acilista_silinir() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let st = AppState::default();
        let (kok, m, eski) = eski_modelli_kok("m56_geri");
        let o = Kp6Ortam { kimlikli_hata: true, ..Default::default() };
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m)).unwrap();
        assert_eq!(r["status"], "rolled_back");
        assert!(eski.is_file(), "geri alınan güncellemede eski model silindi");
        let _ = std::fs::remove_dir_all(&kok);

        let (kok, m, eski) = eski_modelli_kok("m56_onay");
        let (port, kapat, _y, h) =
            kp5_yanitlayan(|yol, _| if yol == "/api/health" { r#"{"dbReady":true,"firmwareGuncelleme":{"kontrol_edildi":true}}"#.into() } else { "{}".into() });
        let o = Kp6Ortam::default();
        *o.kimlikli.lock().unwrap() = Some((kp6_kisa_cocuk(), port));
        *o.guncelle_sonuc.lock().unwrap() = Some(Ok(flow::GeriAlmaBilgisi { tam_takas: true, base_sha: "f".repeat(64), ..Default::default() }));
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap();
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert_eq!(r["status"], "ready", "{r}");
        assert!(!eski.exists(), "onaylanan güncellemeden sonra eski model dosyası kaldı");

        // Katman değişmedi (yalnız profil güncellendi) → burada da silinir.
        let koy = || {
            std::fs::create_dir_all(eski.parent().unwrap()).unwrap();
            std::fs::write(&eski, b"ExtraTrees\r\n").unwrap();
        };
        koy();
        let o = Kp6Ortam::default();
        *o.guncelle_sonuc.lock().unwrap() = Some(Ok(flow::GeriAlmaBilgisi::default()));
        tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap();
        assert!(!eski.exists(), "yalnız profil güncellenince eski model dosyası kaldı");

        // Başlatıcı açılışı: başka pencere kurulum yaparken dokunmaz, boştayken siler.
        koy();
        let kilit = install::kurulum_kilidi_al(&kok).unwrap();
        acilista_eski_modelleri_sil(&kok, &m, &|| false);
        assert!(eski.is_file(), "başka pencere kurulum yaparken model klasörüne dokunuldu");
        drop(kilit);
        acilista_eski_modelleri_sil(&kok, &m, &|| false);
        assert!(!eski.exists(), "başlatıcı açılışında eski model dosyası kaldı");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// KRİTİK · INC-C-35 (2)(3)(7): "GERİ ALINAMADI" üç akışta da (profil kurulumu · Onar · güncelleme) ve sağlık kapısından sonraki geri almanın
    /// düşmesinde uygulamanın KENDİLİĞİNDEN başlatılmasını kapatır; sıradan hata kapatmaz. Yalnız sağlık kapısından geçen akış yeniden açar.
    #[cfg(windows)]
    #[test]
    #[allow(non_snake_case)]
    fn KRITIK_INC_C35_GERI_ALINAMAYAN_surum_kendiliginden_BASLATILMAZ_yalniz_basarili_akis_acar() {
        let _k = KP5_B1_KILIT.lock().unwrap_or_else(|e| e.into_inner());
        let (kok, m) = kp6_guncelleme_koku("c35", &"f".repeat(64));
        let arayuz = install::runtime_dir(&kok).join("PEMF_Backend/_internal/frontend/dist/index.html");
        std::fs::create_dir_all(arayuz.parent().unwrap()).unwrap();
        std::fs::write(&arayuz, b"<html>").unwrap();
        let st = AppState::default();
        let sor = || kendiliginden_baslatilabilir_ile(&st, &kok);
        let uygun = || {
            let y = sor();
            assert!(y == true || y == flow::ENGEL_KURULUM, "engel nedeni: {y}");
            y == true
        };
        let geri_alinamadi = || flow::FlowError::GeriAlinamadi("C35 geri alınamadı".into());
        let siradan = || flow::FlowError::Io(std::io::Error::other("C35 disk dolu"));
        assert!(uygun(), "ÖN KOŞUL: sağlam kurulum");
        for (hata, sonra) in [(siradan(), true), (geri_alinamadi(), false)] {
            let o = Kp6Ortam::default();
            *o.kur_hata.lock().unwrap() = Some(hata);
            let r = tauri::async_runtime::block_on(install_and_launch_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()])).unwrap();
            assert_eq!(r["status"], "failed", "{r}");
            assert_eq!(uygun(), sonra, "profil kurulumu");
        }
        // DC-03: başka pencere kuruyorsa neden KİLİT (onarım bayrağı duruyor olsa da "onarın" demek onun işini bozardı)
        let kilit = install::kurulum_kilidi_al(&kok).unwrap();
        assert_eq!(sor(), flow::ENGEL_KILIT);
        drop(kilit);
        // DC-14 (G5b8-TD-1): bayrak dikiliyken başka bir akışın İPTALİ / DURAKLATILMASI / sıradan hatası / "değişiklik yok"u onu düşürmez
        let ag = |n: net::NetError| flow::FlowError::Net(n);
        for (hata, durum) in [(ag(net::NetError::Cancelled), "cancelled"), (ag(net::NetError::Paused), "paused"), (siradan(), "failed")] {
            let o = Kp6Ortam::default();
            *o.onar_hata.lock().unwrap() = Some(hata);
            let r = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).unwrap();
            assert_eq!(r["status"], durum, "{r}");
            assert!(!uygun(), "Onar {durum}: doğrulanmamış sürüm yeniden başlatılabilir oldu");
        }
        for (hata, durum) in [(ag(net::NetError::Cancelled), "cancelled"), (ag(net::NetError::Paused), "paused"), (siradan(), "failed")] {
            let o = Kp6Ortam::default();
            *o.kur_hata.lock().unwrap() = Some(hata);
            let r = tauri::async_runtime::block_on(install_and_launch_ile(&o, &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()])).unwrap();
            assert_eq!(r["status"], durum, "{r}");
            assert!(!uygun(), "profil kurulumu {durum}: doğrulanmamış sürüm yeniden başlatılabilir oldu");
        }
        let guncelleme = [
            (Err(ag(net::NetError::Cancelled)), "cancelled"),
            (Err(ag(net::NetError::Paused)), "paused"),
            (Err(siradan()), "failed"),
            (Ok(flow::GeriAlmaBilgisi::default()), "noop"),
        ];
        for (sonuc, durum) in guncelleme {
            let o = Kp6Ortam::default();
            *o.guncelle_sonuc.lock().unwrap() = Some(sonuc);
            let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap();
            assert_eq!(r["status"], durum, "{r}");
            assert!(!uygun(), "güncelleme {durum}: doğrulanmamış sürüm yeniden başlatılabilir oldu");
        }
        tauri::async_runtime::block_on(install_and_launch_ile(&Kp6Ortam::default(), &st, kok.clone(), kp6_bos_manifest(), vec!["vet".into()])).unwrap();
        assert!(uygun(), "başarılı profil kurulumu kaldırmadı");
        for (hata, sonra) in [(siradan(), true), (geri_alinamadi(), false)] {
            let o = Kp6Ortam::default();
            *o.onar_hata.lock().unwrap() = Some(hata);
            let r = tauri::async_runtime::block_on(repair_ile(&o, &st, kok.clone(), kp6_bos_manifest())).unwrap();
            assert_eq!(r["status"], "failed", "{r}");
            assert_eq!(uygun(), sonra, "onarım");
        }
        tauri::async_runtime::block_on(repair_ile(&Kp6Ortam::default(), &st, kok.clone(), kp6_bos_manifest())).unwrap();
        assert!(uygun(), "başarılı onarım kaldırmadı");
        for (hata, sonra) in [(siradan(), true), (geri_alinamadi(), false)] {
            let o = Kp6Ortam::default();
            *o.guncelle_sonuc.lock().unwrap() = Some(Err(hata));
            let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap();
            assert_eq!(r["status"], "failed", "{r}");
            assert_eq!(uygun(), sonra, "güncelleme");
        }
        // sonraki güncelleme sağlık kapısından geçti → yeniden serbest (eski sürüm onayla silinir)
        let (port, kapat, _y, h) =
            kp5_yanitlayan(|yol, _| if yol == "/api/health" { r#"{"dbReady":true,"firmwareGuncelleme":{"kontrol_edildi":true}}"#.into() } else { "{}".into() });
        let o = Kp6Ortam::default();
        *o.kimlikli.lock().unwrap() = Some((kp6_kisa_cocuk(), port));
        let takas_app = || flow::GeriAlmaBilgisi { app_sha: "a".repeat(64), base_sha: "c".repeat(64), ..Default::default() };
        *o.guncelle_sonuc.lock().unwrap() = Some(Ok(flow::GeriAlmaBilgisi { tam_takas: true, ..takas_app() }));
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap();
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert_eq!(r["status"], "ready", "{r}");
        assert!(uygun(), "sağlık kapısından geçen güncelleme kaldırmadı");
        // DC-14 (G5b8-TD-2): sağlık kapısı düştü ama geri alma BAŞARILI → eski sürüm kendiliğinden başlatılabilir (bayrak dikilmez)
        let eski = install::runtime_old_dir(&kok).join("PEMF_Backend");
        std::fs::create_dir_all(eski.join("_internal/frontend/dist")).unwrap();
        std::fs::write(eski.join("_internal/frontend/dist/index.html"), b"<html>").unwrap();
        std::fs::write(eski.join(pemf_launcher_core::platform::backend_exe_name()), b"ESKI-SURUM").unwrap();
        let o = Kp6Ortam { kimlikli_hata: true, ..Default::default() };
        *o.guncelle_sonuc.lock().unwrap() = Some(Ok(flow::GeriAlmaBilgisi { tam_takas: true, ..takas_app() }));
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m.clone())).unwrap();
        assert!(r["status"] == "rolled_back" && r["rollback_error"].is_null(), "{r}");
        assert_eq!(kp6_exe_icerigi(&kok), b"ESKI-SURUM", "ÖN KOŞUL: eski sürüme dönülmedi");
        assert!(uygun(), "başarıyla geri alınan sürüm kendiliğinden başlatılamaz sayıldı (açık pencere ölü arka uçta kalırdı)");
        // yalnız uygulama güncellendi, backend açılmadı ve YEDEK YOK → geri alma da düşer: doğrulanmamış sürüm canlıda
        assert!(!install::app_backup_dir(&kok).exists(), "ÖN KOŞUL: uygulama yedeği duruyor");
        let o = Kp6Ortam { kimlikli_hata: true, ..Default::default() };
        *o.guncelle_sonuc.lock().unwrap() = Some(Ok(flow::GeriAlmaBilgisi { app_yedegi: true, app_degisti: true, ..takas_app() }));
        let r = tauri::async_runtime::block_on(apply_runtime_update_ile(&o, &st, kok.clone(), m)).unwrap();
        assert!(r["status"] == "rolled_back" && r["rollback_error"].is_string(), "{r}");
        assert!(!uygun(), "geri alınamayan sürüm kendiliğinden başlatılabilir sayıldı");
        let _ = std::fs::remove_dir_all(&kok);
    }

    /// DK (istem 61) madde 4: "Depolama" satırının ve "Önbelleği temizle"nin komut gövdeleri — kök ENJEKTE; kilitliyken reddeder.
    #[test]
    #[allow(non_snake_case)]
    fn DK4_depolama_ozeti_ve_onbellegi_temizle_govdeleri() {
        let kok = kp6_kok("dk4");
        for (p, n) in [("runtime/PEMF_Backend/x.exe", 3usize), ("ai_models/vet/m.onnx", 5), ("cache/eski.zip", 7)] {
            let y = kok.join(p);
            std::fs::create_dir_all(y.parent().unwrap()).unwrap();
            std::fs::write(y, vec![0u8; n]).unwrap();
        }
        assert_eq!(depolama_ozeti_ile(&kok, None), serde_json::json!({ "uygulama": 3, "modeller": 5, "onbellek": 7 }));
        // istem 110 R1: manifestle silinebilir miktar (boş manifest: kurulu paket yok, koruma listesi boş → 0)
        assert_eq!(depolama_ozeti_ile(&kok, Some(&kp6_bos_manifest()))["silinebilir"], serde_json::json!(0));
        {
            let _kilit = install::kurulum_kilidi_al(&kok).unwrap();
            assert!(onbellegi_temizle_ile(&kok, &kp6_bos_manifest()).is_err(), "kurulum kilidi doluyken temizlendi");
        }
        assert!(onbellegi_temizle_ile(&kok, "{bozuk").is_err());
        let r = onbellegi_temizle_ile(&kok, &kp6_bos_manifest()).unwrap();
        // boş manifest: kurulu paket yok, koruma listesi boş → ölü temizliği "bilmiyoruz" der, HİÇBİR şey silinmez
        assert_eq!(r, serde_json::json!({ "silinen": 0, "ozet": { "uygulama": 3, "modeller": 5, "onbellek": 7, "silinebilir": 0 } }));
        let _ = std::fs::remove_dir_all(&kok);
    }

    // ═════════════════════════════════════════════════════════════════════════════════════
    // KP-6 D7 (madde 6) · `apply_self_update_ile` — başlatıcının kendini güncellemesinin gövdesi. Kayıtçı sahte `KomutOrtami` (kapı /
    // kurucu indirme / çalışan backend / pencere / batch / çıkış), geçici kök + geçici TEMP; F5 son yakalama rastgele portta sahte backend'e
    // GERÇEK HTTP. Gerçek indirme / görünür pencere / NSIS / çıkış YOK.
    // ═════════════════════════════════════════════════════════════════════════════════════

    fn kp6_kurucu_sha(icerik: &[u8], gecici: &std::path::Path) -> String {
        let p = gecici.join("_sha_hesap.bin");
        std::fs::write(&p, icerik).unwrap();
        let s = verify::sha256_file(&p).unwrap();
        let _ = std::fs::remove_file(&p);
        s
    }

    /// KRİTİK (GK · Y253 + F5 + güncelleme ekranı sırası): kilit TUTULURKEN kapı → kanal / bayrak sıfırlanmış indirme (eski sabit adlı kurucu
    /// silinir) → doğrulama → indirme SONRASI seans yeniden kontrolü → deneme kaydı → TRACKED backend'ten son oturum yakalama (taze jeton) →
    /// güncelleme işareti → pencere → batch (pencere yoluyla) → EN SON çıkış.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D7_kendini_guncelleme_SIRA_kapi_indir_dogrula_SEANS_kayit_YAKALA_isaret_pencere_batch_CIK() {
        let kok = kp6_kok("d7_kok");
        let tmp = kp6_kok("d7_tmp");
        std::fs::write(tmp.join("PEMFVetClient-Update.exe"), b"ESKI-SABIT-AD").unwrap();
        let icerik = b"KURUCU-1.9.99".to_vec();
        let sha = kp6_kurucu_sha(&icerik, &tmp);
        let sfx: String = sha.chars().take(16).collect();
        let (port, kapat, yollar, h) = kp5_yanitlayan(|yol, _| if yol == "/api/auth/desktop-session" { kp6_oturum("r-son") } else { "{}".into() });
        let st = AppState::default();
        st.control.store(CTL_PAUSE, Ordering::Relaxed);
        *st.progress.lock().unwrap() = Some(serde_json::json!("eski"));
        *st.proc.lock().unwrap() = Some((kp6_kisa_cocuk(), port));
        let o = Kp6Ortam { kurucu: Some(icerik.clone()), kilit_koku: Some(kok.clone()), ..Default::default() };
        tauri::async_runtime::block_on(apply_self_update_ile(&o, &st, kok.clone(), tmp.clone(), "https://u/k.exe".into(), sha.clone(), 13, "1.9.99".into()))
            .expect("kendini güncelleme düştü");
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        let kurucu = format!("PEMFVetClient-Update-{sfx}.exe");
        assert_eq!(
            o.izler(),
            vec![
                "kapi?".to_string(),
                format!("indir:{kurucu} denetim=Continue kilitli=Some(true)"),
                "ilerleme:\"downloading\"".to_string(),
                "ilerleme:\"verifying\"".to_string(),
                "calisan?".to_string(),
                format!("pencere:{sfx}"),
                format!("batch:{kurucu}:pencere=true"),
                "cik".to_string(),
            ],
            "kendini güncelleme sırası"
        );
        assert!(!tmp.join("PEMFVetClient-Update.exe").exists(), "eski sabit adlı kurucu silinmedi");
        assert_eq!(std::fs::read(tmp.join(&kurucu)).unwrap(), icerik);
        assert_eq!(install::read_selfupdate_attempt(&kok), Some(("1.9.99".to_string(), 1)), "deneme kaydı (döngü kırıcı)");
        let isaret = install::guncelleme_isareti_oku(&kok).expect("güncelleme işareti yazılmadı");
        assert_eq!((isaret.0.as_str(), isaret.1.as_str()), (env!("CARGO_PKG_VERSION"), "1.9.99"));
        assert_eq!(*yollar.lock().unwrap(), vec!["/api/auth/desktop-session".to_string()], "F5: son oturum TRACKED backend'ten yakalanmadı");
        assert_eq!(st.session.lock().unwrap().as_ref().map(|s| s.refresh_token.clone()), Some("r-son".into()));
        assert!(st.progress.lock().unwrap().is_none(), "kurulum kanalı tur başında sıfırlanmadı");
        assert!(tmp.join(format!("pemf_selfupdate_{}.log", std::process::id())).exists(), "pencere günlüğü yazılmadı");
        if let Some((mut c, _)) = st.proc.lock().unwrap().take() { let _ = c.wait(); } // CY2: tek satır
        let _ = std::fs::remove_dir_all(&kok);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// KRİTİK: sha boşsa (imzasız kurucu) HİÇBİR ŞEY yapılmaz · kilit doluysa / kapı reddederse dokunulmaz · önbellekte DOĞRULANMIŞ kurucu
    /// varsa yeniden İNMEZ · indirme düşerse ya da inen dosya doğrulanamazsa (dosya SİLİNİR) hata, pencere / batch / çıkış YOK.
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D7_SHA_yok_KILIT_KAPI_onbellek_INMEZ_indirme_ve_DOGRULAMA_hatasi_DURDURUR() {
        let kok = kp6_kok("d7_ret_kok");
        let tmp = kp6_kok("d7_ret_tmp");
        let st = AppState::default();
        let icerik = b"KURUCU-OK".to_vec();
        let sha = kp6_kurucu_sha(&icerik, &tmp);
        let cagir = |o: &Kp6Ortam, sha: &str| {
            tauri::async_runtime::block_on(apply_self_update_ile(o, &st, kok.clone(), tmp.clone(), "u".into(), sha.into(), 9, "2.0.0".into()))
        };
        let o = Kp6Ortam::default();
        assert_eq!(cagir(&o, "  ").unwrap_err(), pemf_launcher_core::lang::t("rust.hata.guncellemeSha256Yok"));
        assert!(o.izler().is_empty());
        let kilit = install::kurulum_kilidi_al(&kok).unwrap();
        let o = Kp6Ortam::default();
        assert!(cagir(&o, &sha).is_err());
        assert!(o.izler().is_empty(), "kilit doluyken dokunuldu: {:?}", o.izler());
        drop(kilit);
        let o = Kp6Ortam { kapi_engeli: Some("SEANS".into()), ..Default::default() };
        assert_eq!(cagir(&o, &sha).unwrap_err(), "SEANS");
        assert_eq!(o.izler(), vec!["kapi?".to_string()]);
        // önbellekte doğrulanmış kurucu → yeniden inmez
        let sfx: String = sha.chars().take(16).collect();
        std::fs::write(tmp.join(format!("PEMFVetClient-Update-{sfx}.exe")), &icerik).unwrap();
        let o = Kp6Ortam::default();
        cagir(&o, &sha).unwrap();
        assert!(!o.izler().iter().any(|x| x.starts_with("indir")), "doğrulanmış kurucu yeniden indirildi: {:?}", o.izler());
        assert!(o.izler().contains(&"cik".to_string()));
        install::guncelleme_isaretini_temizle(&kok);
        // indirme düşer → hata; pencere / batch / çıkış YOK
        let _ = std::fs::remove_file(tmp.join(format!("PEMFVetClient-Update-{sfx}.exe")));
        let o = Kp6Ortam::default();
        assert!(cagir(&o, &sha).is_err());
        assert!(!o.izler().iter().any(|x| x.starts_with("pencere") || x.starts_with("batch") || x == "cik"), "{:?}", o.izler());
        // inen dosya doğrulanamaz → hata + dosya SİLİNİR
        let o = Kp6Ortam { kurucu: Some(b"BOZUK".to_vec()), ..Default::default() };
        let e = cagir(&o, &sha).unwrap_err();
        let kalip = pemf_launcher_core::lang::t_ile("rust.hata.guncellemeDogrulanamadi", &[("e", "§KP6§")]);
        assert!(e.starts_with(kalip.split("§KP6§").next().unwrap()), "doğrulama hatası iletisi değil: {e}");
        assert!(!tmp.join(format!("PEMFVetClient-Update-{sfx}.exe")).exists(), "doğrulanamayan kurucu silinmedi");
        assert!(!o.izler().iter().any(|x| x.starts_with("batch") || x == "cik"));
        assert_eq!(install::read_selfupdate_attempt(&kok).map(|x| x.1), Some(1), "hatalı turlar deneme sayılmamalı (yalnız ilk başarılı tur)");
        let _ = std::fs::remove_dir_all(&kok);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// KRİTİK: indirme bittiğinde seans BAŞLAMIŞSA ertelenir (eylem söyleyen ileti; deneme sayılmaz, pencere / batch YOK) · backend
    /// yanıtsızsa ertelenir · güncelleme penceresi açılamazsa akış SÜRER (batch pencere yolsuz) · batch başlamazsa hata, güncelleme işareti
    /// TEMİZLENİR, başlatıcı ÇIKMAZ ve çalışan arka ucun izlenmesi sürer (#41).
    #[cfg(windows)]
    #[test]
    fn KRITIK_KP6_D7_SEANS_basladiysa_ERTELE_yanitsiz_ERTELE_pencere_hatasi_SURER_batch_hatasi_ISARET_temizler_CIKMAZ() {
        let kok = kp6_kok("d7_seans_kok");
        let tmp = kp6_kok("d7_seans_tmp");
        let st = AppState::default();
        let icerik = b"KURUCU-2".to_vec();
        let sha = kp6_kurucu_sha(&icerik, &tmp);
        let cagir = |o: &Kp6Ortam| {
            tauri::async_runtime::block_on(apply_self_update_ile(o, &st, kok.clone(), tmp.clone(), "u".into(), sha.clone(), 8, "3.0.0".into()))
        };
        let (port, kapat, _y, h) = kp5_yanitlayan(|yol, _| if yol == "/api/health" { r#"{"sessionActive":true}"#.into() } else { "{}".into() });
        let o = Kp6Ortam { kurucu: Some(icerik.clone()), calisan: Some(port), ..Default::default() };
        assert_eq!(cagir(&o).unwrap_err(), pemf_launcher_core::lang::t("rust.hata.seansBasladiGuncellemeErtelendi"));
        kapat.store(true, Ordering::SeqCst);
        let _ = h.join();
        assert!(!o.izler().iter().any(|x| x.starts_with("pencere") || x.starts_with("batch") || x == "cik"));
        assert_eq!(install::read_selfupdate_attempt(&kok), None, "ertelenen tur deneme sayıldı");
        let o = Kp6Ortam { kurucu: Some(icerik.clone()), calisan: Some(kapali_port()), ..Default::default() };
        assert_eq!(cagir(&o).unwrap_err(), pemf_launcher_core::lang::t("rust.hata.kurulumBackendYanitsiz"));
        let o = Kp6Ortam { kurucu: Some(icerik.clone()), pencere_hata: true, ..Default::default() };
        cagir(&o).expect("pencere hatası güncellemeyi durdurdu");
        let sfx: String = sha.chars().take(16).collect();
        assert!(o.izler().contains(&format!("batch:PEMFVetClient-Update-{sfx}.exe:pencere=false")), "{:?}", o.izler());
        assert_eq!(o.izler().last(), Some(&"cik".to_string()));
        let o = Kp6Ortam { kurucu: Some(icerik.clone()), batch_hata: true, ..Default::default() };
        *st.proc.lock().unwrap() = Some((kp6_kisa_cocuk(), kapali_port()));
        let e = cagir(&o).unwrap_err();
        assert!(e.contains("KP6 batch baslamadi"), "{e}");
        assert!(matches!(st.bekci.durum(), backend_watch::ArkaUcDurumu::Calisiyor { .. }), "güncelleme olmadı ama çalışan program izlenmiyor");
        let _ = st.proc.lock().unwrap().take().unwrap().0.wait();
        assert!(!o.izler().contains(&"cik".to_string()), "batch başlamadı ama başlatıcı çıktı");
        assert!(install::guncelleme_isareti_oku(&kok).is_none(), "batch hatasında güncelleme işareti kaldı (sonraki açılış yanlış ekran)");
        let _ = std::fs::remove_dir_all(&kok);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
