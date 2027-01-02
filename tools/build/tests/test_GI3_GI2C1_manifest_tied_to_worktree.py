# -*- coding: utf-8 -*-
"""GI3 · GI2-C.1 (ORTA): manifest, GitHub'ın gördüğü uca değil YALNIZ HEAD'e bağlı kalmasın — ÇALIŞMA AĞACI da o uçla aynı olmalı.

Bulgu: yerel yeşil-süit damgası `{head, zaman, kip}` taşırken süit geçtikten sonra değişen (commit'siz) bir kaynak dosya damgayı bozmuyordu →
test edilmemiş kodla derlenen paket yeşil damgayla mühürlenebiliyordu. Y877 damganın yerine GitHub'ın koşusunu koydu; GitHub yalnız
commit'leri görür, bu yüzden kural sıkılaştı: izlenen YA DA izlenmeyen her fark (`.gitignore`'daki derleme çıktısı hariç) yazımı durdurur,
durum okunamazsa yazım yine durur. Geçici git deposu + gerçek `make_manifest.py`; ağ YOK.
"""

from __future__ import annotations

import json
import os
import zipfile

import pytest

from pemf_testkit.shared import Y877_manifest_needs_github_full_run as ortak
from pemf_testkit.shared.Y877_manifest_needs_github_full_run import (  # noqa: F401
    commit,
    depo,
    git,
    github,
    manifest_kos,
)

_ARGUMAN = ("--version", "1.9.0", "--tag", "client-app-v1.9.0", "--repo", "mert61-python/pemf-update")


@pytest.fixture
def yesil(github):
    """GitHub'da tam koşusu yeşil, ağacı temiz, paketi derlenmiş depo: tek başına manifest YAZAR."""
    (github.depo / "izlenen.txt").write_bytes(b"once\n")
    commit(github.depo)
    github.kostu()
    with zipfile.ZipFile(github.depo / "assets" / "release" / "base-app.zip", "w") as z:
        z.writestr("PEMF_Backend/PEMF_Backend.exe", b"APP")
        z.writestr("PEMF_Backend/_app_roots.json", b'{"roots": []}')
    with zipfile.ZipFile(github.depo / "assets" / "release" / "base-deps.zip", "w") as z:
        z.writestr("PEMF_Backend/_internal/deps.bin", b"DEPS")
    return github


def _yaz(g):
    r = manifest_kos(g, "--dir", str(g.depo / "assets" / "release"), *_ARGUMAN, "--allow-missing-launcher")
    return r, (g.depo / "assets" / "release" / "manifest.json").exists()


def test_KARSIT_temiz_agac_ve_yok_sayilan_derleme_ciktisi_YAZAR(yesil):
    (yesil.depo / "assets" / "release" / "eski-base-app.zip").write_bytes(b"x")
    r, yazildi = _yaz(yesil)
    assert r.returncode == 0 and yazildi, r.stderr[-800:]


@pytest.mark.parametrize("sahne", [False, True], ids=["commitsiz", "yalniz_git_add"])
def test_KRITIK_kosudan_SONRA_izlenen_dosya_degisince_YAZILMAZ(yesil, sahne):
    (yesil.depo / "izlenen.txt").write_bytes(b"kirli \xc3\xa7\r\nikili \x00 bayt\n")
    if sahne:
        git(yesil.depo, "add", "izlenen.txt")
    r, yazildi = _yaz(yesil)
    assert r.returncode == 1 and not yazildi and "izlenen.txt" in r.stderr, r.stderr[-800:]


def test_KRITIK_izlenMEYEN_kaynak_dosya_YAZDIRMAZ(yesil):
    """Damga özeti izlenmeyeni saymıyordu; commit'i unutulan yeni modül pakete girer ama GitHub onu hiç görmez."""
    (yesil.depo / "yeni_modul.py").write_text("x = 1\n", encoding="utf-8")
    r, yazildi = _yaz(yesil)
    assert r.returncode == 1 and not yazildi and "yeni_modul.py" in r.stderr, r.stderr[-800:]


def test_KRITIK_eski_yerel_damga_artik_SAYILMAZ(yesil):
    """Geçiş: git dizininde kalmış, kendi kuralına göre geçerli bir damga kırmızı GitHub koşusunu örtmez."""
    sha = git(yesil.depo, "rev-parse", "HEAD")
    bos_ozet = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    damga = {"head": sha, "agac": bos_ozet, "zaman": int((yesil.depo / "izlenen.txt").stat().st_mtime), "kip": "TAM"}
    (yesil.depo / ".git" / "pemf-y30-damga.json").write_text(json.dumps(damga), encoding="utf-8")
    yesil.kostu(no=2, isler={"backend (windows-latest)": {"conclusion": "failure"}})
    r, yazildi = _yaz(yesil)
    assert r.returncode == 1 and not yazildi and "YEŞİL DEĞİL" in r.stderr, r.stderr[-800:]


@pytest.mark.parametrize("bozulma", ["git_yok", "git_dizini_yok"])
def test_KRITIK_agac_OKUNAMAZSA_fail_closed(yesil, monkeypatch, bozulma):
    if bozulma == "git_yok":
        monkeypatch.setattr(ortak, "ortam", lambda: {**_git_ortami(), "PATH": str(yesil.depo)})
    else:
        (yesil.depo / ".git").rename(yesil.depo.parent / "git-tasindi")
        monkeypatch.setattr(
            ortak, "ortam", lambda: {**_git_ortami(), "GIT_CEILING_DIRECTORIES": str(yesil.depo.parent)}
        )
    r, yazildi = _yaz(yesil)
    assert r.returncode == 1 and not yazildi and "OKUNAMADI" in r.stderr, r.stderr[-800:]


def _git_ortami() -> dict:
    return {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_") and k.upper() != "PATH"} | {
        "PYTHONIOENCODING": "utf-8",
        "PATH": os.environ.get("PATH", ""),
    }
