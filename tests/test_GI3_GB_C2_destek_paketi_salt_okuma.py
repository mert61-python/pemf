# -*- coding: utf-8 -*-
"""GI3 · GB-C2 (ORTA) — destek paketi CLI'ı (`PEMF_Backend.exe --destek-paketi`, D6.47) AYRI SÜREÇTE tedavi DB'sini kurucuyla
açıyordu: kurucunun açılış kurtarması (`recover_stale_active_sessions(max_age_hours=0)`) "açılışta hiçbir seans canlı olamaz"
varsayımıyla backend AYAKTAYKEN SÜREN seansı `ABORTED_DUE_TO_POWER` mühürlüyordu. Kural: destek paketi DB'yi SALT OKUMA açar —
kurtarma / göç / şema yazımı YOK, bağlantı yazamaz (`PRAGMA query_only`); DB yoksa yeni DB KURULMAZ. Paket içeriği (PII maskesi,
at-rest bayrağı, denetim sayımı) AYNEN.

Ayrı süreç benzetimi: tekil örnek (`_treatment_db_instance`) ve açılış kilidi boşaltılır — yeni süreçte de boştur."""

from __future__ import annotations

import json
import sqlite3
import zipfile

import pytest


@pytest.fixture
def kok(tmp_path, monkeypatch):
    import pemf_backend.security.secrets_manager as sm
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    sm._cache = None
    monkeypatch.delenv("PEMF_ENCRYPT_AT_REST", raising=False)
    monkeypatch.delenv("PEMF_LOG_DIR", raising=False)
    monkeypatch.setattr(TreatmentHistoryDB, "_import_sqlcipher", lambda self: None)
    yield tmp_path / "PEMF_GUI"
    sm._cache = None


def _ayri_surec(monkeypatch):
    import pemf_backend.database.treatment_history_db as thdb_mod

    monkeypatch.setattr(thdb_mod, "_treatment_db_instance", None)
    monkeypatch.setattr(thdb_mod, "_acilis_kilidi", {})
    return thdb_mod


def _cli(kok, hedef):
    from pemf_backend.destek_paketi import main as destek_main

    return destek_main(["--veri-dizini", str(kok), "--cikti", str(hedef)])


def _durum(kok, sid):
    with sqlite3.connect(kok / "pemf_treatment_history.db") as c:
        return c.execute("SELECT session_status FROM treatment_sessions WHERE id=?", (sid,)).fetchone()[0]


def test_GB_C2_destek_paketi_CLI_SUREN_seansi_MUHURLEMEZ_ve_paket_DByi_okur(kok, tmp_path, monkeypatch):
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    backend = TreatmentHistoryDB(kok)  # ayakta olan backend'in örneği
    try:
        sid = backend.start_session("Manuel", patient_name="Pamuk")
        assert backend.denetim_yaz("veri_disa_aktarma", scope="test")
        assert _durum(kok, sid) == "active"
        (kok / "logs").mkdir()
        (kok / "logs" / "pemf.log").write_text("seans basladi hasta=Pamuk\n", encoding="utf-8")

        thdb_mod = _ayri_surec(monkeypatch)
        assert _cli(kok, tmp_path / "paket.zip") == 0, "öncül: destek paketi üretilemedi"
        cli_orn = thdb_mod._treatment_db_instance
        assert cli_orn is not None and cli_orn is not backend and cli_orn._salt_okuma
        assert not cli_orn._live_conns, "CLI salt-okuma örneğinin bağlantılarını KAPATMADI (dosya tutamağı açık kaldı)"
        durum = _durum(kok, sid)
    finally:
        backend.close_connections()
    assert durum == "active", f"destek paketi CLI'ı SÜREN seansı '{durum}' olarak mühürledi (backend hâlâ sürüyor)"

    # Karşıt: paket içeriği AYNEN — DB'den okunan ad maskeli, sağlık özeti DB'yi okuyabilmiş, denetim sayımı var.
    with zipfile.ZipFile(tmp_path / "paket.zip") as z:
        log = z.read("logs/pemf.log").decode("utf-8")
        saglik = json.loads(z.read("saglik.json"))
        denetim = json.loads(z.read("denetim_ozeti.json"))
    assert "Pamuk" not in log and "[PII]" in log
    assert "db_hatasi" not in saglik and saglik["at_rest_encrypted"] is False and saglik["audit_event_count"] >= 1
    assert denetim.get("veri_disa_aktarma") == 1


def test_GB_C2_destek_paketi_CLI_DB_YOKSA_yeni_DB_KURMAZ(kok, tmp_path, monkeypatch):
    kok.mkdir(parents=True)
    _ayri_surec(monkeypatch)
    assert _cli(kok, tmp_path / "paket.zip") == 0
    assert not (kok / "pemf_treatment_history.db").exists(), (
        "salt-okuma destek paketi veri kökünde YENİ tedavi DB'si kurdu"
    )
    with zipfile.ZipFile(tmp_path / "paket.zip") as z:
        saglik = json.loads(z.read("saglik.json"))
    assert "db_hatasi" in saglik  # okunamadığı pakette görünür


def test_GB_C2_destek_paketi_CLI_veri_koku_YOKSA_klasor_KURMAZ(kok, tmp_path, monkeypatch):
    """Yanlış `--veri-dizini` (yazım hatası) veri kökü klasörü YARATMAZ — salt okuma hiçbir şey kurmaz."""
    _ayri_surec(monkeypatch)
    assert not kok.exists()
    assert _cli(kok, tmp_path / "paket.zip") == 0
    assert not kok.exists(), "salt-okuma destek paketi var olmayan veri kökü klasörünü YARATTI"


def test_GB_C2_salt_okuma_ornegi_YAZAMAZ_ve_kurtarma_KOSMAZ(kok, monkeypatch):
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    backend = TreatmentHistoryDB(kok)
    try:
        sid = backend.start_session("Manuel", patient_name="Pamuk")
        # Açılış adımları (şifre göçü, şema / karantina, göçler, kurtarma, bütünlük) salt-okuma örneğinde HİÇ çağrılmaz —
        # `query_only` yalnız SQL yazımını keser; karantina dosya TAŞIR, onu kesmez.
        cagrilan = []
        for ad in (
            "_migrate_to_encrypted_if_needed",
            "_init_database",
            "_run_startup_migrations_with_rollback",
            "recover_stale_active_sessions",
            "run_integrity_check",
        ):
            monkeypatch.setattr(TreatmentHistoryDB, ad, lambda self, *a, _ad=ad, **k: cagrilan.append(_ad))
        ro = TreatmentHistoryDB(kok, salt_okuma=True)
        try:
            assert cagrilan == [], f"salt-okuma örneği açılış adımlarını çağırdı: {cagrilan}"
            assert _durum(kok, sid) == "active"
            with pytest.raises(sqlite3.OperationalError, match="readonly"):
                with ro._get_connection() as c:
                    c.execute("UPDATE treatment_sessions SET session_status='x' WHERE id=?", (sid,))
            assert ro.denetim_sayisi() >= 0
        finally:
            ro.close_connections()
    finally:
        backend.close_connections()
    assert _durum(kok, sid) == "active"


def test_GB_C2_KARSIT_backend_surecindeki_paket_TEKIL_ornegi_kullanir(kok, tmp_path, monkeypatch):
    """Arayüz düğmesi (`POST /api/support/bundle`) backend sürecinde koşar: var olan tekil örnek kullanılır, salt-okuma örneği KURULMAZ."""
    import pemf_backend.database.treatment_history_db as thdb_mod
    from pemf_backend.maintenance.support_bundle import olustur

    _ayri_surec(monkeypatch)
    tekil = thdb_mod.get_treatment_db(kok)
    try:
        tekil.start_session("Manuel", patient_name="Pamuk")
        _, ozet = olustur(kok, tmp_path / "p.zip")
        assert thdb_mod._treatment_db_instance is tekil
        assert "db_hatasi" not in ozet
    finally:
        tekil.close_connections()
