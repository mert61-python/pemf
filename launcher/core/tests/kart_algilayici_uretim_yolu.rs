// Author: mertaygn, cglrgrkn
//! INC-C-12 (R243 erken inceleme C-G3-3 + C-G3-7, DÜŞÜK) — SHP-3'ün asıl kazancı ÜRETİM yolunda davranışla kilitli.
//!
//! SHP-3 (sahip 21-12, ölçüm 51 sn): kart takılı DEĞİLSE güncelleme sağlık kapısı firmware kararını 45 sn beklememeli. Birim testi
//! (`backend.rs` `SHP3_uretim_yolu_KURULU_algilayiciyi_kullanir`) küresel `KART_ALGILAYICI`'yı `Var` kuruyordu — `Var` ile `Bilinmiyor`
//! aynı davranır (ikisi de bekler), bu yüzden `firmware_kararini_bekle` algılayıcıyı yok sayıp hep `Bilinmiyor` geçse de testler
//! YEŞİLDİ (sahada 45 sn beklemesi sessizce geri gelirdi). `OnceLock` küresel olduğu için `Yok` AYRI test ikilisinde (bu dosya) kurulur.
//! Ayrıca `kart_varligi_sistemden` gerçekten `PEMF_STM_PORT`'u okur (okumayı bırakan değişiklik "panik yok" denetiminden geçiyordu).

use pemf_launcher_core::backend::{self, FirmwareKarari, KartVarligi};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddrV4, TcpListener};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Her isteğe 200 + "karar henüz yok" (`Bekliyor`) yanıtlayan sahte backend; gelen istek sayısını tutar.
fn bekleyen_backend() -> (u16, Arc<AtomicUsize>) {
    let ln = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = ln.local_addr().unwrap().port();
    let sayac = Arc::new(AtomicUsize::new(0));
    let s2 = sayac.clone();
    std::thread::spawn(move || {
        let govde = r#"{"firmwareGuncelleme":{"kontrol_edildi":false,"istemciGeriAlinmali":false}}"#;
        for akis in ln.incoming() {
            let Ok(mut s) = akis else { continue };
            let mut b = [0u8; 4096];
            let n = s.read(&mut b).unwrap_or(0);
            if n == 0 {
                continue;
            }
            s2.fetch_add(1, Ordering::SeqCst);
            let yanit = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{govde}", govde.len());
            let _ = s.write_all(yanit.as_bytes());
        }
    });
    (port, sayac)
}

#[test]
fn KRITIK_INC_C12_uretim_yolu_kart_YOKSA_45_sn_BEKLEMEZ() {
    // Üretimde `kabuk.rs` `.setup` algılayıcıyı kurar; burada sistem yerine KESİN "takılı değil".
    let _ = backend::KART_ALGILAYICI.set(|| KartVarligi::Yok);
    let (port, sayac) = bekleyen_backend();
    let t0 = Instant::now();
    let k = backend::firmware_kararini_bekle(port, Duration::from_secs(10), Duration::from_millis(50));
    assert_eq!(k, FirmwareKarari::Bilinmiyor);
    assert!(
        t0.elapsed() < Duration::from_secs(4),
        "INC-C-12 / SHP-3: kart takılı değilken üretim yolu bütçe boyunca bekledi ({:?}) — algılayıcı kullanılmıyor",
        t0.elapsed()
    );
    assert_eq!(sayac.load(Ordering::SeqCst), 1, "kart yokken karar yine yoklandı (tek yoklama beklenirdi)");
}

#[test]
fn INC_C12_kart_varligi_sistemden_PEMF_STM_PORT_u_okur() {
    // INC-C-18 (C-G5L T5) → INC-C-29 (C:G5b-6a T1): yoklama düşerse `auto` da `Bilinmiyor` verir ve test BOŞA geçerdi. Eski bekçi AYRI, 30 sn'lik
    // bir yoklamayı doğruluyordu; üretimin 3 sn sınırlı yoklaması yükte düşse `PEMF_STM_PORT`'u okumayan kod da yeşildi. Artık ön koşul AYNI
    // üretim yolunda ölçülür: değişken YOKKEN kesin karar (Var / Yok) → SIM → yine kesin karar. Yoklama düşerse tur sayılmaz, yinelenir.
    // INC-C-34 (6) (C:G5b-6 TD-4 / KAPI-1): SIM'li ORTADAKİ yoklamanın düşmesi de `Bilinmiyor` verir (beklenen değerle AYNI) → süre sınırına
    // (`KART_YOKLAMA_AZAMI`) takılan tur da sayılmaz; yoksa `PEMF_STM_PORT`'u okumayan kod o turda yeşil geçerdi.
    let env = pemf_launcher_core::install::ENV_STM_PORT;
    std::env::remove_var(env);
    let mut sim = None;
    for _ in 0..if cfg!(windows) { 30 } else { 1 } {
        let once = backend::kart_varligi_sistemden();
        // Seri olmayan hedef (simülatör) → bilinemez → beklenir; ortam değişkeni okunmasaydı `auto` kuralı uygulanırdı (Var / Yok).
        std::env::set_var(env, "SIM");
        let t0 = Instant::now();
        let k = backend::kart_varligi_sistemden();
        let zamaninda = t0.elapsed() < backend::KART_YOKLAMA_AZAMI;
        std::env::remove_var(env);
        let sonra = backend::kart_varligi_sistemden();
        if !cfg!(windows) || (zamaninda && once != KartVarligi::Bilinmiyor && sonra != KartVarligi::Bilinmiyor) {
            sim = Some(k);
            break;
        }
    }
    let k = sim.expect("üretim yolunun seri port yoklaması 30 turda kesin karar vermedi — aşağıdaki iddia boşa geçerdi");
    assert_eq!(k, KartVarligi::Bilinmiyor, "PEMF_STM_PORT=SIM okunmadı (auto kuralı uygulandı)");
}
