# -*- coding: utf-8 -*-
"""CT3 (istem 66) — META KAPI: YS2 a'nın AI Pro sürüş muhasebesi testler arası SIZMAZ (conftest
`_ai_pro_surus_muhasebesi_sizmaz`).

ÖLÇÜLEN (ilk GitHub koşusu, critical-path-tests 46088377503 @ 6d1ebb75, xdist 4 işçi): `test_mid_session_time_means_left_Y5_D170::
test_KRITIK_Y5_KISALTMA_seans_KALAN_sureyle_biter_kayit_GERCEK_sureyi_yazar` KIRMIZI — "kayıt GERÇEK süreyi yazmalı (15 dk):
durum='stopped' süre=0"; yerel CT1 / CT2 tam koşularında (farklı işçi dağılımı) yeşil. Kök neden: `pemf_backend.ai.ai_pro_drive_accounting.
_kayitlar` (anahtar = `db_session_id`) modül-geneldir; AI Pro döngüsünü (`basla`) koşturup seansı tek kapanış yolundan
(`_finalize_session_db` / `/session/stop`) kapatmayan test kaydı BIRAKIR. Aynı süreçte sonraki testin TAZE DB'sindeki seans da
`id=1` alır → kapanışta bayat kayıt "hiç sürülmedi" sayılır → Manuel seans "Durduruldu · 0 dk · doz 0" yazılır.

KAPI (dosya içi SIRA — pytest dosyayı yukarıdan aşağı koşar): 1. kol döngünün yaptığını yapar (`basla(1)`) ve kapatmadan çıkar;
2. kol temiz başlamalı ve kimlik 1'in kapanışı DÜZELTİLMEMELİ (Manuel seans aynen "completed"). Tek başına koşulduğunda da anlamlı.
"""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.dosya_sirasi
_BASTA: dict = {}


def test_1_SIZDIRAN_kol_AI_Pro_dongusu_basla_cagirip_KAPATMADAN_cikar():
    from pemf_backend.ai import ai_pro_drive_accounting as m

    with m._kilit:
        _BASTA["kayitlar"] = dict(m._kayitlar)
    m.basla(1)  # `ai_router._ai_pro_loop` seans başı (db_session_id 1 = taze test DB'sinin ilk seansı)
    assert _BASTA["kayitlar"] == {}, f"aparat: test zaten muhasebe kaydıyla başladı: {_BASTA}"


def test_2_SONRAKI_test_TEMIZ_baslar_MANUEL_seans_kapanisi_DUZELTILMEZ():
    from pemf_backend.ai import ai_pro_drive_accounting as m

    with m._kilit:
        kalan = dict(m._kayitlar)
    assert kalan == {}, (
        f"önceki testin bıraktığı AI Pro sürüş muhasebesi bu teste SIZDI: {kalan} — taze DB'deki seans aynı kimliği alır, "
        "kapanışı 'stopped · 0 dk' yazılır (sıraya bağlı kırmızı)"
    )
    assert m.kapanis_duzeltmesi(1, "completed") is None, "muhasebesi olmayan (Manuel) seansın kapanışı düzeltildi"


# ── BG76: hedefin son görüldüğü an (`ai_router._dogrulama`) — aynı sızıntı sınıfı ─────────────────────────────────────────
def test_1_last_sighting_is_left_behind():
    from pemf_backend.api import ai_router as air

    air._dogrulandi(1.0)
    assert air._gorulmeyeli_s() is not None


def test_2_next_test_starts_without_a_sighting():
    from pemf_backend.api import ai_router as air

    assert air._gorulmeyeli_s() is None, "önceki testin görülme anı sızdı"


# ── Y847: hedef sağlayıcıları süreçte tektir; önceki testin hedef adı sonrakinin "Tümör T1"ini "Tümör 1" yapıyordu (karışık sıra buldu) ────
def test_1_target_names_and_a_fake_method_are_left_on_the_provider():
    from pemf_backend.ai import ai_pro_target

    saglayici = ai_pro_target.saglayici_al("fantom")
    saglayici._kimlikler.append({"id": 1, "ad": "Tümör 1", "px": (0, 0), "organ_id": 0})
    saglayici.yukle = lambda: None  # örneğe yazılan sahte, sınıfa yazılan sahteyi gölgeler
    assert saglayici._kimlikler and "yukle" in vars(saglayici)


def test_2_next_test_gets_a_fresh_provider():
    from pemf_backend.ai import ai_pro_target

    saglayici = ai_pro_target.saglayici_al("fantom")
    assert saglayici._kimlikler == [] and "yukle" not in vars(saglayici)


def test_1_sensor_rows_of_an_open_session_are_left_behind():
    from pemf_backend.api import api_server as api

    api._sensor_sample_buffer.append({"coil_id": "1"})
    api._minute_acc[1] = {"n": 5, "t_sum": 150.0, "t_n": 5}
    assert api._sensor_sample_buffer and api._minute_acc


def test_2_next_test_starts_without_sensor_rows():
    from pemf_backend.api import api_server as api

    assert (api._sensor_sample_buffer, api._minute_acc) == ([], {})


def _tick(written: list) -> bool:
    from types import SimpleNamespace

    from pemf_backend.session import last_seen

    db = SimpleNamespace(set_session_parameter=lambda *a: written.append(a) or True)
    return last_seen.tick({"is_active": True, "db_session_id": 1}, lambda: db)


def test_1_last_seen_mark_of_session_1_was_just_written():
    assert _tick([]) is True and _tick([]) is False, "aparat: ikinci yazım 5 sn beklemeli"


def test_2_next_tests_session_1_is_marked_at_once():
    written: list = []
    assert _tick(written) is True and written, "önceki testin 1 numaralı seansı yüzünden ilk yazım atlandı"
