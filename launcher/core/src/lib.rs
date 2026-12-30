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

pub mod lang;
pub mod disk;
pub mod firewall;
pub mod auth;
pub mod backend;
pub mod backend_watch;
pub mod extract;
pub mod flow;
pub mod update_approval;
pub mod install;
pub mod manifest;
mod lock_retry;
pub mod model_list;
pub mod net;
pub mod offline_account;
pub mod cache;
pub mod overall_progress;
pub mod share;
pub mod platform;
pub mod secret_store;
pub mod single_instance;
pub mod verify;

// KP-4 (istem 42): yalnız TEST — kaynak çapası yardımcıları (davranış koruyan yeniden düzenlemenin SABİTLEYEN kapıları).
#[cfg(test)]
mod test_source;

pub use manifest::{is_newer, LauncherInfo, Manifest, Package};
