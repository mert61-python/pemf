# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GY-B5 (Y337 · istem 61 5b) — hiçbir yönerge / ileti / dosya kurtarma kodunu KOMUT SATIRINA yazdırmaz.

`KURTARMA-KODU.txt`, `OKU-KURTARMA.txt`, RUNBOOK ve aracın kendi DURDURULDU / "önce anahtarları yerleştirin" satırları `--kod <KOD>`
örneği veriyordu → kod (tüm hasta verisinin ana anahtarı) kabuk geçmişine ve süreç listesine giriyordu. Araç `--kod`suz koşunca kodu
gizli istemle (getpass) sorar; yönergeler artık bu yolu söyler ("Kod soruldugunda yazin (ekranda gorunmez)."). `--kod` yalnız
otomasyon / test içindir (bu dizindeki testler — kapsam dışı).
METİN KAPISI: depo metinlerinde `--kod` ardından yer tutucu / kod değeri (`<…>`, `ABCDE-`, `...`) deseni YOK; ürünün ÜRETTİĞİ yönerge
metinleri ve aracın iletileri `--kod` İÇERMEZ ve gizli istem cümlesini taşır.
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

import pemf_backend.kurtarma as k
from pemf_backend.maintenance import backup_recovery as br
from pemf_backend.security import secrets_manager as sm

from pemf_testkit import kok, suit_yolu_mu

DEPO = kok()
DESEN = re.compile(r"--kod\s*\"?\s*(?:<|\"<|[A-Z2-7]{5}-|ABCDE|\.\.\.)", re.I)
UZANTI = {".py", ".md", ".txt", ".json", ".ts", ".tsx", ".ps1", ".nsi", ".iss", ".bat", ".cmd", ".rs", ".html"}


def _izlenen_metinler() -> list[str]:
    cikti = subprocess.run(["git", "-C", str(DEPO), "ls-files", "-z"], capture_output=True, check=True).stdout.decode(
        "utf-8"
    )
    return [
        y
        for y in cikti.split("\0")
        if y and Path(y).suffix in UZANTI and not suit_yolu_mu(y) and "node_modules" not in y
    ]


def test_KRITIK_B5_depo_metinlerinde_KOD_KOMUT_SATIRINA_ornegi_YOK():
    dosyalar = _izlenen_metinler()
    assert len(dosyalar) > 500, f"VAKUM: izlenen metin dosyası {len(dosyalar)}"
    for ek in (
        "backend/server/src/pemf_backend/kurtarma.py",
        "docs/RUNBOOK.md",
        "backend/server/src/pemf_backend/maintenance/backup_recovery.py",
        "backend/server/src/pemf_backend/maintenance/headless_db_maintenance.py",
    ):
        assert ek in dosyalar, f"VAKUM: {ek} taranmıyor"
    bulunan = []
    for y in dosyalar:
        try:
            metin = (DEPO / y).read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for no, satir in enumerate(metin.splitlines(), 1):
            if DESEN.search(satir):
                bulunan.append(f"{y}:{no}: {satir.strip()[:140]}")
    assert not bulunan, "kurtarma kodunu komut satırına yazdıran yönerge:\n" + "\n".join(bulunan)


def test_KRITIK_B5_URUNUN_yazdigi_yonergeler_kodu_SORAR():
    kod = br.generate_recovery_code()
    from pemf_backend.maintenance import headless_db_maintenance as hdm

    for ad, metin in (("KURTARMA-KODU.txt", br.kod_dosyasi_metni(kod)), ("OKU-KURTARMA.txt", hdm._OFFSITE_README_TEXT)):
        assert "--kod" not in metin, f"{ad} kodu komut satırına yazdırıyor"
        assert "Kod soruldugunda yazin (ekranda gorunmez)." in metin, f"{ad} gizli istemi söylemiyor"
        assert "--ilk-acilis" in metin and "--yaz" in metin, f"{ad} B4 yolunu söylemiyor"
    assert "henuz baslatmadan" not in hdm._OFFSITE_README_TEXT, (
        "OKU-KURTARMA sahada tutmayan 'başlatma' adımını söylüyor (B4)"
    )


def test_KRITIK_B5_aracin_KENDI_iletileri_kodu_SORAR(tmp_path, monkeypatch, capsys):
    kod = br.generate_recovery_code()
    zarf = tmp_path / br.ENVELOPE_NAME
    zarf.write_bytes(br.build_envelope(kod, {"sqlcipher_key": "b5-sql"}))
    monkeypatch.setenv("PEMF_DATA_DIR", str(tmp_path / "veri"))
    monkeypatch.setattr(sm, "get_secret", lambda ad, default="", generate=False: "var")
    sorulan = []
    monkeypatch.setattr("getpass.getpass", lambda istem="": sorulan.append(istem) or kod)
    assert k.main(["--zarf", str(zarf), "--yaz"]) == 3  # --kod YOK → gizli istem; anahtar var → DURDURULDU
    assert len(sorulan) == 1, sorulan  # kod komut satırında değil, gizli istemde
    monkeypatch.setattr(sm, "get_secret", lambda ad, default="", generate=False: "")
    yedek = tmp_path / "pemf_auth_users_20261128_010000.db"
    yedek.write_bytes(b"\x00" * 64)
    assert k.main(["--hesap-yedegi", str(yedek), "--cikti", str(tmp_path / "auth_users.db")]) == 2
    out = capsys.readouterr().out
    satirlar = [s for s in out.splitlines() if "--kurtarma" in s]
    assert len(satirlar) >= 2, out
    assert all("--kod" not in s for s in satirlar), out
    assert out.count(k.KOD_SORULUR) >= 2, out
