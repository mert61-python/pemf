// Author: mertaygn, cglrgrkn
//! PEMF Vet Client launcher — çekirdek (UI'dan bağımsız).
//!
//! Sözleşme: `docs/LAUNCHER_SPEC.md`.
//!
//! Akış:
//! ```text
//! manifest indir → platform runtime'ını SEÇ (fallback yok) → base + profil paketini indir
//!   → SHA256 doğrula → zip-slip korumalı aç → backend'i başlat → /api/health bekle → tarayıcı
//! ```
//!
//! Bu crate UI içermez ve ağ katmanından bağımsızdır; böylece indirme/doğrulama/
//! kurulum mantığı headless olarak test edilebilir.

pub mod dil;
pub mod disk;
pub mod firewall;
pub mod auth;
pub mod backend;
pub mod extract;
pub mod flow;
pub mod guncelleme_onayi;
pub mod install;
pub mod manifest;
pub mod model_listesi;
pub mod net;
pub mod onbellek;
pub mod overall_progress;
pub mod paylasim;
pub mod platform;
pub mod secret_store;
pub mod single_instance;
pub mod verify;

// KP-4 (istem 42): yalnız TEST — kaynak çapası yardımcıları (davranış koruyan yeniden düzenlemenin SABİTLEYEN kapıları).
#[cfg(test)]
mod test_kaynak;

pub use manifest::{is_newer, LauncherInfo, Manifest, Package};
