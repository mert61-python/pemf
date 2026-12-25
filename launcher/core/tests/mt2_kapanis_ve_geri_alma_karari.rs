// Author: mertaygn, cglrgrkn
//! MT2 (istem 67 · Y326) — MUTASYON TESTİNİN BULDUĞU AÇIKLAR: başlatıcı kapanışı (bobin HER kill'den önce durur) ve Y16 geri
//! alma kararı. Her test, mutasyon koşusunda HAYATTA kalan bir mutantı öldürür (mutantsız YEŞİL, mutantla KIRMIZI ölçüldü):
//!
//! * `safe_stop_coils` STOP'tan SONRA boşaltma bütçesini (`ESTOP_FLUSH_MS`) tanımazsa kill, STM kuyruğu porta yazılmadan gelir
//!   (mutant R1-E14: bekleme satırı silindi → bütün testler yeşildi).
//! * Kapanış ucu YAVAŞ bir HTTP hatası dönerse (eski / yüklü backend → 404 iki saniyeden geç) yine ACİL DURDUR ucuna düşülür;
//!   hata "yanıtsız" sayılırsa yavaş yanıtta yedek ATLANIR ve bobinler durdurulmadan backend öldürülür (mutant R1-E19).
//! * `firmware_kararini_bekle` bütçeyi AŞMAZ (mutant: `now + aralik > son` → `now - aralik > son`, bekleme iki yoklama uzar).
//! * Tek bir YANITSIZ yoklama (yük altındaki backend, 200 dışı yanıt) beklemeyi BİTİRMEZ — karar bütçe içinde gelirse geri alma
//!   uygulanır (mutant R2-E30: `None` → `Bilinmiyor`; geç gelen "client geri alınmalı" kararı kaçar).
//! * R243 INC-C-7: kart sorusu bütçeyi TÜKETMEDEN ama bir aralıktan az süre bırakarak dönerse de SON yoklama yapılır (mutant:
//!   `now + aralik > son` → `now - aralik > son`; bütçeyi tümüyle aşan kart sorusuyla ölçen test bunu görmez).
//!
//! Sahte backend yalnız 127.0.0.1'de, işletim sisteminin verdiği boş portta dinler (yasak portlar 8000/8100/… KULLANILMAZ).
#![allow(non_snake_case)]

use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddrV4, TcpListener};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};

use pemf_launcher_core::backend::{firmware_kararini_bekle, firmware_kararini_bekle_ile, safe_stop_coils, FirmwareKarari, KartVarligi};

/// Backend'in GERÇEK durdurma yanıtı (PEMF imzası: status + stmStopped + mqttResults; `confirmed: true` = doğrulandı).
const TEYITLI: &str =
    r#"{"status":"success","confirmed":true,"stmStopped":true,"mqttResults":[{"coilId":6,"mqtt":"success"}],"reason":"manual"}"#;
const BEKLIYOR: &str = r#"{"status":"ok","firmwareGuncelleme":{"kontrol_edildi":false}}"#;
const GERI_AL: &str = r#"{"status":"ok","firmwareGuncelleme":{"kontrol_edildi":true,"istemciGeriAlinmali":true}}"#;

/// Sıradaki her İSTEĞE (boş yoklama bağlantıları sayılmaz) `(gecikme, durum, gövde)` ile yanıt verir; liste bitince son yanıtı
/// tekrarlar. İstek ilk satırları kanala yazılır.
fn sahte_backend(yanitlar: Vec<(u64, u16, &'static str)>) -> (u16, Receiver<String>) {
    let dinleyici = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = dinleyici.local_addr().unwrap().port();
    let (tx, rx) = channel();
    std::thread::spawn(move || {
        let mut i = 0usize;
        for baglanti in dinleyici.incoming() {
            let Ok(mut s) = baglanti else { continue };
            let mut al: Vec<u8> = Vec::new();
            let mut buf = [0u8; 2048];
            loop {
                let n = s.read(&mut buf).unwrap_or(0);
                if n == 0 {
                    break;
                }
                al.extend_from_slice(&buf[..n]);
                let metin = String::from_utf8_lossy(&al).to_string();
                if let Some(son) = metin.find("\r\n\r\n") {
                    let uzunluk = metin[..son]
                        .lines()
                        .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").map(|v| v.trim().to_string()))
                        .and_then(|v| v.parse::<usize>().ok())
                        .unwrap_or(0);
                    if al.len() >= son + 4 + uzunluk {
                        break;
                    }
                }
            }
            if al.is_empty() {
                continue; // boş yoklama bağlantısı (port_is_free deseni)
            }
            let ilk = String::from_utf8_lossy(&al).lines().next().unwrap_or_default().to_string();
            let (gecikme, durum, govde) = yanitlar[i.min(yanitlar.len() - 1)];
            i += 1;
            std::thread::sleep(Duration::from_millis(gecikme));
            let _ = write!(
                s,
                "HTTP/1.1 {durum} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{govde}",
                govde.len()
            );
            let _ = tx.send(ilk);
        }
    });
    (port, rx)
}

fn istekler(rx: &Receiver<String>) -> Vec<String> {
    let mut v = Vec::new();
    while let Ok(s) = rx.recv_timeout(Duration::from_millis(300)) {
        v.push(s);
    }
    v
}

/// TIBBİ GÜVENLİK: doğrulanmış kapanış STOP'undan SONRA da boşaltma bütçesi beklenir (STM komut kuyruğu porta yazılsın) — kill
/// ancak ondan sonra gelir. Bekleme ALT sınırı ölçülür (uyku en az o kadar sürer → yük altında da kararlı).
#[test]
fn KRITIK_MT2_dogrulanmis_kapanis_STOPundan_sonra_BOSALTMA_butcesi_beklenir() {
    let (port, rx) = sahte_backend(vec![(0, 200, TEYITLI)]);
    let bas = Instant::now();
    safe_stop_coils(port);
    let sure = bas.elapsed();
    let v = istekler(&rx);
    assert_eq!(v.len(), 1, "doğrulanmış kapanışta tek istek beklenirdi: {v:?}");
    assert!(v[0].starts_with("POST /api/hardware/kapanis_durdur "), "kapanış ucu değil: {}", v[0]);
    assert!(
        sure >= Duration::from_millis(1200),
        "STOP sonrası boşaltma beklemesi YOK ({sure:?}) — kill STM kuyruğu porta yazılmadan gelir"
    );
}

/// TIBBİ GÜVENLİK: kapanış ucu YAVAŞ bir HTTP hata durumu dönerse (404 — eski runtime; iki saniyelik "hızlı hata" eşiğinden GEÇ)
/// uç bu backend'de YOK sayılır ve ACİL DURDUR ucuna düşülür. Hata "yanıtsız" sayılırsa yavaş yanıtta yedek atlanır.
#[test]
fn KRITIK_MT2_YAVAS_HTTP_hatasinda_da_ACIL_DURDUR_ucuna_dusulur() {
    let (port, rx) = sahte_backend(vec![(2300, 404, r#"{"detail":"Not Found"}"#), (0, 200, TEYITLI)]);
    safe_stop_coils(port);
    let v = istekler(&rx);
    assert_eq!(v.len(), 2, "yavaş 404'ten sonra ACİL DURDUR denenmedi (bobinler durdurulmadan kill): {v:?}");
    assert!(v[0].starts_with("POST /api/hardware/kapanis_durdur "), "{}", v[0]);
    assert!(v[1].starts_with("POST /api/hardware/emergency_stop "), "ACİL DURDUR'a DÜŞMEDİ: {}", v[1]);
}

/// Y16: karar gelmezse bekleme BÜTÇEYİ AŞMAZ — 1 sn bütçe + 600 ms aralık = en çok 2 yoklama (aşan sürüm 4 yoklar).
#[test]
fn KRITIK_MT2_firmware_karari_beklemesi_BUTCEYI_asmaz() {
    let (port, rx) = sahte_backend(vec![(0, 200, BEKLIYOR)]);
    let k = firmware_kararini_bekle(port, Duration::from_millis(1000), Duration::from_millis(600));
    let v = istekler(&rx);
    assert_eq!(k, FirmwareKarari::Bilinmiyor, "karar gelmeden bütçe bitti → Bilinmiyor (geri alma YOK) beklenirdi");
    assert!(
        (1..=2).contains(&v.len()),
        "bütçe aşıldı: 1 sn / 600 ms aralıkta {} yoklama (en çok 2): {v:?}",
        v.len()
    );
    assert!(v.iter().all(|s| s.starts_with("GET /api/health ")), "{v:?}");
}

/// Y16 + Y81: tek bir YANITSIZ yoklama (yük altındaki backend 200 dışı döndü) beklemeyi BİTİRMEZ — bütçe içinde gelen
/// "client geri alınmalı" kararı UYGULANIR (kaçarsa uyumsuz kartla yeni sürüm onaylanır).
#[test]
fn KRITIK_MT2_yanitsiz_yoklama_BEKLEMEYI_bitirmez_gec_gelen_GERI_AL_kacmaz() {
    let (port, rx) = sahte_backend(vec![(0, 503, r#"{"detail":"mesgul"}"#), (0, 200, GERI_AL)]);
    let k = firmware_kararini_bekle(port, Duration::from_secs(5), Duration::from_millis(100));
    let v = istekler(&rx);
    assert_eq!(k, FirmwareKarari::GeriAl, "yanıtsız ilk yoklamadan sonra bekleme bitti — geri alma kararı KAÇTI: {v:?}");
    assert_eq!(v.len(), 2, "{v:?}");
}

/// Y16 + Y81 · INC-C-7: kart sorusu 1 sn'lik bütçenin yarısını yerse kalan süre bir aralığa (800 ms) yetmez → `Bilinmiyor` dönmeden
/// ÖNCE bir kez daha yoklanır; o arada yayınlanan geri alma kararı KAÇMAZ.
#[test]
fn KRITIK_MT2_kart_sorusundan_sonra_ARALIK_sigmiyorsa_SON_yoklama_yapilir() {
    let (port, rx) = sahte_backend(vec![(0, 200, BEKLIYOR), (0, 200, GERI_AL)]);
    let yavas_kart = || {
        std::thread::sleep(Duration::from_millis(500));
        KartVarligi::Var
    };
    let k = firmware_kararini_bekle_ile(port, Duration::from_millis(1000), Duration::from_millis(800), &yavas_kart);
    let v = istekler(&rx);
    assert_eq!(k, FirmwareKarari::GeriAl, "kart sorusu sürerken gelen geri alma kararı okunmadan bekleme bitti: {v:?}");
    assert_eq!(v.len(), 2, "{v:?}");
}
