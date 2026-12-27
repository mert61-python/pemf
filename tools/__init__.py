# Author: mertaygn, cglrgrkn
"""Yardımcı araçlar paketi.

⚠️ 2026-08-09'da EKLENDİ (denetim, ENGEL): `tools/` bir namespace-dizindi ve frozen EXE'ye
girmiyordu. `backend/server/src/pemf_backend/kurtarma.py` (felaket kurtarma) sahada ÇALIŞTIRILAMIYORDU — makinesi ölen
veterinerde Python yok. Artık `backend/server/src/pemf_backend/backend_service.py --kurtarma` ile çağrılıyor ve PyInstaller'ın
modülü paketleyebilmesi için bu dosya gerekli (bkz. tools/build/PEMF_Backend_onedir.spec).

D6.47 (Y32): `backend/server/src/pemf_backend/destek_paketi.py` da aynı yolla sahaya gider (`backend_service.py --destek-paketi`).

Buradaki diğer araçlar (simülatör, e2e, sniffer) geliştirme içindir ve pakete GİRMEZ:
spec yalnız `pemf_backend.kurtarma` ve `pemf_backend.destek_paketi`yi açıkça bundle eder.
"""
