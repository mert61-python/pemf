# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Geçici dosya / klasör: `tempfile.mkstemp(dir=…)` ve `mkdtemp(dir=…)` yerine (2.4.5).

⚠️ Klasöre yazma izni yoksa Windows'ta o ikisi izin hatasını «ad dolu» sayar ve 2 147 483 647 kez yeniden dener: istek hiç bitmiyor, bir çekirdek
sonsuza dek dolu kalıyordu (ölçüldü: «şablonu kaydet» 70 sn'de yanıt vermedi). Burada ad rastgele, deneme tektir; izin hatası hemen yükselir.
Kapı: backend/server/tests/test_temp_files_fail_at_once.py"""

from __future__ import annotations

import os
import uuid


def _name(folder, prefix: str, suffix: str) -> str:
    return os.path.join(str(folder), f"{prefix}{uuid.uuid4().hex}{suffix}")


def new_temp_file(folder, *, prefix: str = "", suffix: str = ".tmp") -> tuple[int, str]:
    """(açık dosya tanıtıcısı, yol) — `mkstemp` ile aynı sözleşme; yazılamayan klasörde `PermissionError`."""
    path = _name(folder, prefix, suffix)
    flags = os.O_RDWR | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOINHERIT", 0)
    return os.open(path, flags, 0o600), path


def new_temp_folder(folder, *, prefix: str = "") -> str:
    path = _name(folder, prefix, "")
    os.mkdir(path, 0o700)
    return path
