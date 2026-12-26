# pemf_gui/ — Eski PyQt GUI Kalıntısı · **GUI ÖLÜ, `config.py` CANLI**

Eski PyQt masaüstü GUI'nin paketi. GUI kaynağı (pencereler/thread'ler/stiller/main) **silindi** (headless'a
geçildi), **ama paket ölü değil** — `config.py` hâlâ kullanılıyor:

| Yol | Durum |
|---|---|
| `config.py` | ✅ **CANLI** — `ConfigManager` (Fernet-şifreli sırlar, keyring/DPAPI, eski-anahtar migrasyonu). Import edenler: `../apps/backend/backend_service.py`, `../apps/backend/database/patient_database.py` |
| `__init__.py` | paket işareti (KP-3 Y242: sahipsiz `get_icon_path()` silindi). İkon, resim ve kılavuz C4'te [`../assets/brand/`](../assets/README.md)'e taşındı |
| (GUI pencere/entrypoint kodu) | ❌ **YOK** — silindi |

## ⚠️ Dikkat
- **Silme** — GUI olarak bayat ama `config.py` **canlı** (backend import ediyor).
- PyInstaller spec'i bu paketi EXE'den **çıkarmaz** (`Analysis(excludes=…)`'ta yok). `tools/build/check_headless_imports.py`
  exclude listesini spec'in kendisinden okur (D4.28) — bu yüzden `pemf_gui` importu headless guard'ı kızdırmaz;
  pakete Qt importu girerse guard yine KIRMIZI olur.

---
İlgili: [apps/backend/utils/secrets_manager](../apps/backend/utils/README.md) · [apps/backend/database/](../apps/backend/database/README.md) · [proje geneli](../README.md)
