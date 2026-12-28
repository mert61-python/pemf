"""GI3 · GI2-C.4 = GB-C1 (YÜKSEK): Ayarlar → Veri taşıma `sensor_konumlari` (Y308) ve `ai_pro_kararlari` (Y119) tablolarını TAŞIR.

Önce: dışa → içe aktarma sonrası (seans, konum, AI Pro karar) = (1, 0, 0) ve içe aktarma "success" diyordu → eski bilgisayar silinince
hekimin AI Pro onay / RET gerekçesi ve sensör konum kayıtları geri dönüşsüz kayboluyordu; REPLACE_ALL hedefin konum satırlarını
silmediği için sahipsiz konum satırı kalıyordu.
Şimdi: iki tablo da pakette; konum satırı YENİ seans kimliğine bağlanır (ilişki korunur). S-GI2.2 (a, önerilen): REPLACE_ALL'da
`ai_pro_kararlari` Y131 kritik olay deseniyle KORUNUR (hedefteki kararlar silinmez; yedekteki aynı karar ÇİFTLENMEZ).
Kapı: tedavi DB şemasındaki HER tablo ya taşınan ya da gerekçeli "taşınmaz" listesinde (yeni tablo sessizce dışarıda kalamaz).
"""

from __future__ import annotations

import json

import pytest


@pytest.fixture(autouse=True)
def _izole():
    import pemf_backend.security.secrets_manager as sm

    sm._cache = None
    yield
    sm._cache = None


@pytest.fixture
def duz(monkeypatch):
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    monkeypatch.delenv("PEMF_ENCRYPT_AT_REST", raising=False)
    monkeypatch.setattr(TreatmentHistoryDB, "_import_sqlcipher", lambda self: None)
    return TreatmentHistoryDB


def _say(db, tablo):
    with db._get_connection() as c:
        return c.execute(f"SELECT count(*) FROM {tablo}").fetchone()[0]


def _satirlar(db, sql):
    with db._get_connection() as c:
        return [tuple(r) for r in c.execute(sql).fetchall()]


def _paket(db):
    return json.loads(json.dumps(db.export_rows(), default=str))


def test_KRITIK_tasima_konum_ve_ai_pro_kararini_ILISKISIYLE_tasir(tmp_path, duz):
    a = duz(tmp_path / "A")
    sid = a.start_session("Manuel", patient_name="Pamuk")
    a.sensor_konumu_ekle(sid, 1000.0, serbest=False, sol_cm=3.0, on_cm=4.0, yukseklik_cm=5.0, not_metni="sol arka")
    a.ai_pro_karari_yaz("oneri-1", "red", gerekce="hasta huzursuz", operator_email="vet@x", patient_uuid="u-1")

    b = duz(tmp_path / "B")
    b.start_session("Manuel", patient_name="Baska")  # hedefte önceden bir seans → kimlikler KAYAR
    n = b.import_rows(_paket(a), replace=False)

    assert (n["sensor_konumlari"], n["ai_pro_kararlari"]) == (1, 1)
    hedef = _satirlar(
        b,
        "SELECT k.sol_cm, k.not_metni, s.session_uuid FROM sensor_konumlari k JOIN treatment_sessions s ON s.id = k.session_id",
    )
    kaynak_uuid = _satirlar(a, f"SELECT session_uuid FROM treatment_sessions WHERE id = {sid}")[0][0]
    assert hedef == [(3.0, "sol arka", kaynak_uuid)], hedef
    assert _satirlar(b, "SELECT proposal_id, karar, gerekce, patient_uuid FROM ai_pro_kararlari") == [
        ("oneri-1", "red", "hasta huzursuz", "u-1")
    ]


def test_KRITIK_REPLACE_ALL_hedefin_KARARLARINI_korur_konumlarini_temizler_ciftlemez(tmp_path, duz):
    a = duz(tmp_path / "A")
    sid = a.start_session("Manuel", patient_name="Pamuk")
    a.sensor_konumu_ekle(sid, 1000.0, serbest=True)
    a.ai_pro_karari_yaz("oneri-1", "onay", operator_email="vet@x", patient_uuid="u-1")
    paket = _paket(a)

    # Hedef: yedeği daha önce yüklemiş (aynı karar), sonra yeni bir karar + kendi seansında konum yazılmış.
    b = duz(tmp_path / "B")
    b.import_rows(paket, replace=False)
    b.ai_pro_karari_yaz("oneri-2", "red", gerekce="yedekten SONRA", operator_email="vet@x", patient_uuid="u-2")
    bsid = b.start_session("Manuel", patient_name="Yeni")
    b.sensor_konumu_ekle(bsid, 2000.0, serbest=True)

    n = b.import_rows(paket, replace=True)

    kararlar = sorted(_satirlar(b, "SELECT proposal_id, karar FROM ai_pro_kararlari"))
    assert kararlar == [("oneri-1", "onay"), ("oneri-2", "red")], kararlar  # korundu + çiftlenmedi
    assert n["ai_pro_kararlari"] == 0  # yedekteki karar hedefte zaten vardı
    sahipsiz = _satirlar(
        b, "SELECT count(*) FROM sensor_konumlari WHERE session_id NOT IN (SELECT id FROM treatment_sessions)"
    )[0][0]
    assert (sahipsiz, _say(b, "sensor_konumlari"), _say(b, "treatment_sessions")) == (0, 1, 1)


def test_CIFTLEME_ANAHTARI_ayri_kararlar_ayri_kalir_maskeli_gerekce_geri_GELMEZ(tmp_path, duz):
    """İçerik anahtarı = (zaman, öneri, karar, operatör, hasta) — gerekçe DEĞİL: (1) aynı öneriye verilmiş iki ayrı karar (farklı hasta /
    karar) çiftleme sayılmaz, ikisi de taşınır; (2) hedefte KVKK ile maskelenmiş gerekçe, yedekteki maskesiz kopyayla YENİDEN eklenmez."""
    a = duz(tmp_path / "A")
    a.ai_pro_karari_yaz("oneri-1", "onay", operator_email="vet@x", patient_uuid="u-1")
    a.ai_pro_karari_yaz("oneri-1", "red", gerekce="Pamuk huzursuz", operator_email="vet@x", patient_uuid="u-2")
    paket = _paket(a)

    b = duz(tmp_path / "B")
    assert b.import_rows(paket, replace=False)["ai_pro_kararlari"] == 2
    with b._get_connection() as c:  # KVKK anonimleştirmesinin etkisi (thdb_pii gerekçeyi maskeler)
        c.execute("UPDATE ai_pro_kararlari SET gerekce = '***' WHERE patient_uuid = 'u-2'")
        c.commit()
    n = b.import_rows(paket, replace=True)
    assert n["ai_pro_kararlari"] == 0
    assert sorted(_satirlar(b, "SELECT patient_uuid, karar, gerekce FROM ai_pro_kararlari")) == [
        ("u-1", "onay", ""),
        ("u-2", "red", "***"),
    ]


def test_KARSIT_yeni_tablolari_TASIMAYAN_eski_paket_ice_aktarilir(tmp_path, duz):
    a = duz(tmp_path / "A")
    a.start_session("Manuel", patient_name="Pamuk")
    paket = _paket(a)
    for t in ("sensor_konumlari", "ai_pro_kararlari"):
        paket.pop(t)  # 2.4.0 öncesi sürümün paketi
    b = duz(tmp_path / "B")
    n = b.import_rows(paket, replace=False)
    assert (n["treatment_sessions"], n["sensor_konumlari"], n["ai_pro_kararlari"]) == (1, 0, 0)


def test_KAPI_semadaki_her_tablo_TASINAN_ya_da_gerekceli_TASINMAZ(tmp_path, duz):
    db = duz(tmp_path / "S")
    tablolar = {
        r[0] for r in _satirlar(db, "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    }
    tasinan, tasinmaz = set(duz._TASINAN_TABLOLAR), dict(duz._TASINMAYAN_TABLOLAR)
    assert not (tasinan & set(tasinmaz)), "bir tablo hem taşınan hem taşınmaz"
    assert all(isinstance(g, str) and len(g.strip()) >= 20 for g in tasinmaz.values()), "taşınmaz gerekçesi boş / kısa"
    sahipsiz = tablolar - tasinan - set(tasinmaz)
    assert not sahipsiz, (
        f"şemada taşıma kararı VERİLMEMİŞ tablo (ya _TASINAN_TABLOLAR'a ya gerekçeyle _TASINMAYAN_TABLOLAR'a): {sahipsiz}"
    )
    assert set(duz._REPLACE_ALL_KORUNAN) <= tasinan
    assert set(tasinmaz) <= tablolar, f"taşınmaz listesinde şemada OLMAYAN (bayat) tablo: {set(tasinmaz) - tablolar}"
    assert set(tasinan) <= tablolar, f"taşınan listesinde şemada OLMAYAN tablo: {set(tasinan) - tablolar}"
