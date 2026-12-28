# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GY-B4 (Y337 · istem 61 5b) — kurtarma aracı "uygulama ÖNCE açıldı" hâlini KENDİSİ tanır ve toparlar (`--ilk-acilis`).

Sahadaki gerçek sıra: kurulum programı (launcher) kurulumu bitirince uygulamayı KENDİSİ açar → yeni makinede YENİ boş anahtarlar
ve boş DB'ler oluşur; RUNBOOK'un "kur ama başlatma" adımı tutmaz. GY1 bunu ölçtü: araç DURDURULDU der (rc 3) ve kenara alınmayan
boş `auth_users.db` `--hesap-yedegi`ni durdurur. Artık: veri tablolarında (hasta · seans · AI analizi · hesap) HİÇ kayıt yoksa ilk
açılışın dosyaları (`-wal` / `-shm` dahil) zaman damgalı klasöre TAŞINIR (silinmez) ve anahtarlar yazılır; veri olan ya da
OKUNAMAYAN kökte hiçbir şeye dokunulmaz (rc 3); taşıma düşerse (açık uygulama dosyayı kilitler) taşınanlar YERİNE konur (rc 4).
Süreç içi (kapsam ölçülür); sır deposu en alt katta (`get_secret` / `set_secrets`) yönlendirilir — gerçek kök / kasa YOK.
"""

from __future__ import annotations

import shutil
import sqlite3
from pathlib import Path

import pemf_backend.recovery as k
import pytest
from pemf_backend.maintenance import backup_recovery as br
from pemf_backend.security import secrets_manager as sm


def _db(yol: Path, tablolar: dict[str, int]) -> None:
    yol.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(yol)
    for t, n in tablolar.items():
        c.execute(f'CREATE TABLE "{t}" (x)')
        c.executemany(f'INSERT INTO "{t}" VALUES (?)', [(i,) for i in range(n)])
    c.commit()
    c.close()


@pytest.fixture()
def kok(tmp_path, monkeypatch):
    """İlk açılışın BOŞ hâli: üç DB (veri tabloları 0 satır, yan tablolar dolu) + `-wal` · sır deposunda anahtar VAR."""
    monkeypatch.setenv("PEMF_DATA_DIR", str(tmp_path / "veri"))
    monkeypatch.delenv("PEMF_KURTARMA_USTUNE_YAZ", raising=False)
    veri = tmp_path / "veri" / "PEMF_GUI"
    _db(veri / "pemf_treatment_history.db", {"treatment_sessions": 0, "ai_analyses": 0, "system_settings": 3})
    _db(veri / "patients.db", {"patients": 0, "bakim_durumu": 2})
    _db(veri / "auth_users.db", {"device_operators": 0, "app_users": 0})
    (veri / "patients.db-wal").write_bytes(b"")
    (veri / "config.json").write_text("{}", encoding="utf-8")  # ilk açılışın dosyası değil → YERİNDE kalır
    yazilan: list[str] = []
    monkeypatch.setattr(sm, "get_secret", lambda ad, default="", generate=True: "var")
    monkeypatch.setattr(sm, "set_secrets", lambda d: yazilan.extend(sorted(d)))
    kod = br.generate_recovery_code()
    zarf = tmp_path / br.ENVELOPE_NAME
    zarf.write_bytes(br.build_envelope(kod, {"sqlcipher_key": "b4-sql", "patient_fernet_key": "b4-fer"}))
    return {"veri": veri, "zarf": zarf, "kod": kod, "yazilan": yazilan}


def _kos(k_, *ek):
    return k.main(["--zarf", str(k_["zarf"]), "--kod", k_["kod"], "--yaz", *ek])


def _kenar(veri: Path) -> list[Path]:
    return [p for p in veri.iterdir() if p.name.startswith("ilk-acilisin-bos-dosyalari-")]


def test_KRITIK_B4_ilk_acilis_BOS_dosyalari_kenara_alir_ve_anahtarlari_yazar(kok, capsys):
    assert _kos(kok, "--ilk-acilis") == 0
    out = capsys.readouterr().out
    kenar = _kenar(kok["veri"])
    assert len(kenar) == 1, out
    assert sorted(p.name for p in kenar[0].iterdir()) == [
        "auth_users.db",
        "patients.db",
        "patients.db-wal",
        "pemf_treatment_history.db",
    ]
    assert not (kok["veri"] / "patients.db").exists() and (kok["veri"] / "config.json").is_file(), (
        "yanlış dosya taşındı"
    )
    assert kok["yazilan"] == ["patient_fernet_key", "sqlcipher_key"], "anahtarlar yazılmadı"
    assert "kenara alindi (4 dosya)" in out and "Anahtarlar bu makinenin sir deposuna yazildi" in out, out


@pytest.mark.parametrize(
    "ad,tablo",
    [("patients.db", "patients"), ("pemf_treatment_history.db", "ai_analyses"), ("auth_users.db", "app_users")],
)
def test_KRITIK_B4_VERI_olan_kokte_ASLA_dokunmaz(kok, capsys, ad, tablo):
    (kok["veri"] / ad).unlink()
    _db(kok["veri"] / ad, {tablo: 2})
    dbler = lambda: sorted(p.name for p in kok["veri"].iterdir() if ".db" in p.name)  # noqa: E731 — veri kökü çözücüsünün işaretleri hariç
    once = dbler()
    assert _kos(kok, "--ilk-acilis") == 3
    out = capsys.readouterr().out
    assert f"{ad} icinde 2 kayit var" in out and "HICBIR sey degismedi" in out, out
    assert dbler() == once and len(once) == 4 and not _kenar(kok["veri"]), "veri olan kökte dosya taşındı"
    assert kok["yazilan"] == [], "veri olan kökte anahtarların ÜSTÜNE yazıldı"


def test_KRITIK_B4_OKUNAMAYAN_db_veri_sayilir_dokunulmaz(kok, capsys):
    (kok["veri"] / "patients.db").write_bytes(b"\x00" * 4096)  # SQLite başlığı yok → şifreli sanılır, anahtar tutmaz
    assert _kos(kok, "--ilk-acilis") == 3
    out = capsys.readouterr().out
    assert "patients.db okunamadi" in out and kok["yazilan"] == [] and not _kenar(kok["veri"]), out


def test_KRITIK_B4_tasima_DUSERSE_tasinanlar_YERINE_konur_anahtar_yazilmaz(kok, capsys, monkeypatch):
    gercek = shutil.move
    sayac = {"n": 0}

    def dusen(src, dst):
        sayac["n"] += 1
        if sayac["n"] == 3:  # üçüncü dosya açık uygulama tarafından kilitli
            raise PermissionError(13, "kilitli")
        return gercek(src, dst)

    monkeypatch.setattr(shutil, "move", dusen)
    assert _kos(kok, "--ilk-acilis") == 4
    out = capsys.readouterr().out
    assert "TASINAMADI" in out and "KAPATIP" in out, out
    for ad in ("auth_users.db", "patients.db", "patients.db-wal", "pemf_treatment_history.db"):
        assert (kok["veri"] / ad).is_file(), f"{ad} yerine konmadı"
    assert kok["yazilan"] == []


def test_B4_bayraksiz_BOS_kokte_ilk_acilis_ONERIR_zorlama_satiri_YOK(kok, capsys):
    assert _kos(kok) == 3
    out = capsys.readouterr().out
    assert "--ilk-acilis" in out and "uygulama bir kez acilmis" in out, out
    assert "PEMF_KURTARMA_USTUNE_YAZ" not in out, "boş kökte tehlikeli zorlama satırı önerildi"
    assert "--kod" not in out and k.KOD_SORULUR in out, "yönerge kodu komut satırına yazdırıyor (B5)"
    assert kok["yazilan"] == [] and not _kenar(kok["veri"])


def test_B4_bayraksiz_VERI_olan_kokte_nedenli_DURDURULDU(kok, capsys):
    (kok["veri"] / "patients.db").unlink()
    _db(kok["veri"] / "patients.db", {"patients": 1})
    assert _kos(kok) == 3
    out = capsys.readouterr().out
    assert (
        "patients.db icinde 1 kayit var" in out and 'set "PEMF_KURTARMA_USTUNE_YAZ=1"' in out and "--kod" not in out
    ), out


def test_B4_db_dosyasi_hic_yoksa_ve_kok_yoksa_tasima_yok_yazar(kok, capsys, tmp_path, monkeypatch):
    shutil.rmtree(kok["veri"])
    assert _kos(kok, "--ilk-acilis") == 0  # anahtar var ama hiç DB yok (kök bile yok) → taşınacak bir şey yok, yazılır
    assert kok["yazilan"] == ["patient_fernet_key", "sqlcipher_key"]
    assert "kenara alindi" not in capsys.readouterr().out


def test_B4_SIFRELI_bos_db_anahtarla_acilir_ve_BOS_sayilir(kok, monkeypatch):
    sqlcipher = pytest.importorskip("sqlcipher3.dbapi2")
    yol = kok["veri"] / "patients.db"
    yol.unlink()
    c = sqlcipher.connect(str(yol))
    c.execute("PRAGMA key='b4-anahtar'")
    c.execute("CREATE TABLE patients (x)")
    c.commit()
    c.close()
    monkeypatch.setattr(sm, "get_secret", lambda ad, default="", generate=True: "b4-anahtar")
    assert k._veri_kayit_sayisi(yol) == 0
    assert k._ilk_acilis_dosyalari(kok["veri"])[1] is None
