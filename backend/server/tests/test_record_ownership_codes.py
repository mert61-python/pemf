"""Kayıt sahipliği (2.4.5 · Y839, kabul testi 8–9): başkasının kaydı 404, listesi boş; olmayan kayıt için sunucu hatası ya da «oldu» yok.

Kliniğin sınırı bu bilgisayardır: kayıtlar onun defterindedir ve kimlikli hekim «Tüm Klinik» listesini görür (sahip kararı A-02). Kişiye bağlı
tek ret silmededir (Y349: cihaz dışından yalnız kendi kaydı); eskiden 403 dönüyor, olmayan kayıtla farkı «böyle bir kayıt var» diyordu."""

from __future__ import annotations

import pytest

from pemf_testkit.shared.delete_unowned_with_id_any_vet_anywhere_Y104 import (
    AYSE,
    MEHMET,
    TURLER,
    _b,
    _Hasta,
    _iki_hekim,
    o,  # noqa: F401
)

MISSING = 987654


def _delete_one(client, kind, key, headers):
    """İki tekil silme yolu (yeni ve eski arayüz)."""
    if kind is _Hasta:
        return [
            client.delete(f"/api/patients/{key}", headers=headers),
            client.post(f"/api/patients/{key}/delete", json={}, headers=headers),
        ]
    return [
        client.delete(f"/api/history/{key}", headers=headers),
        client.post("/api/history/delete", json={"session_id": key}, headers=headers),
    ]


@TURLER
@pytest.mark.parametrize("owner", [MEHMET, ""], ids=["another_vet", "no_owner"])
def test_someone_elses_record_answers_exactly_like_a_missing_one(o, t, owner):  # noqa: F811
    headers = _b(_iki_hekim(o)[AYSE])
    theirs = t.tohum(o, owner)[0]
    refused, missing = _delete_one(o.lan, t, theirs, headers), _delete_one(o.lan, t, MISSING, headers)
    assert {r.status_code for r in refused + missing} == {404}
    assert len({r.content for r in refused + missing}) == 1, [r.text for r in refused + missing]
    assert t.var_olan(o, [theirs]) == 1
    # Yerel kayıtta fark durur: başkasının kaydını silme denemesi «bulunamadı» diye geçmez.
    outcomes = [row["outcome"] for row in o.tdb.denetim_oku(50, t.iz_tekil)]
    assert sorted(outcomes) == ["bulunamadi", "bulunamadi", "reddedildi", "reddedildi"]


@TURLER
def test_a_selection_with_someone_elses_record_deletes_nothing(o, t):  # noqa: F811
    headers = _b(_iki_hekim(o)[AYSE])
    selection = t.tohum(o, AYSE) + t.tohum(o, MEHMET)
    r = t.toplu(o, o.lan, selection, headers)
    assert r.status_code == 404 and "cihazın kendi ekranından" in r.json()["detail"]
    assert t.var_olan(o, selection) == 2


@TURLER
def test_own_record_and_the_device_screen_still_delete(o, t):  # noqa: F811
    headers = _b(_iki_hekim(o)[AYSE])
    mine, theirs = t.tohum(o, AYSE)[0], t.tohum(o, MEHMET)[0]
    assert _delete_one(o.lan, t, mine, headers)[0].status_code == 200
    assert _delete_one(o.yerel, t, theirs, headers)[0].status_code == 200
    assert t.var_olan(o, [mine, theirs]) == 0


@TURLER
def test_missing_record_keeps_its_own_words_where_everything_may_be_deleted(o, t):  # noqa: F811
    """Hekimsiz klinik ve cihazın kendi ekranı: «sizin değil» denmez, kayıt gerçekten yoktur."""
    alone = _delete_one(o.lan, t, MISSING, {})
    headers = _b(_iki_hekim(o)[AYSE])
    screen = _delete_one(o.yerel, t, MISSING, headers)
    for r in alone + screen:
        assert r.status_code == 404 and "zaten silinmiş" in r.json()["detail"] and "size ait" not in r.json()["detail"]


def test_lists_are_empty_and_single_records_are_404_when_there_is_nothing(o):  # noqa: F811
    headers = _b(_iki_hekim(o)[AYSE])

    def get(path):
        return o.lan.get(path, headers=headers)

    assert get("/api/patients").json()["data"] == [] and get("/api/history/").json() == []
    assert get("/api/ai/log?operator_email=yok@ornek.test").json()["data"] == []
    for path in (
        f"/api/history/{MISSING}",
        f"/api/history/{MISSING}/details",
        f"/api/ai/log/{MISSING}",
        f"/api/ai/log/{MISSING}/pdf",
        "/api/history/export_patient_pdf?patient_name=Yok",
        "/api/history/export_patient_pdf?patient_name=Yok&patient_uuid=yok",
    ):
        assert get(path).status_code == 404, path


def test_patient_without_sessions_is_told_so_in_both_languages(o):  # noqa: F811
    """Eskiden 500 «İşlem başarısız»."""
    path = "/api/history/export_patient_pdf?patient_name=Yok"
    assert "seans kaydı bulunamadı" in o.lan.get(path).json()["detail"]
    assert "No session records" in o.lan.get(path, headers={"X-PEMF-Dil": "en"}).json()["detail"]


def test_note_for_a_missing_session_is_not_reported_as_saved(o):  # noqa: F811
    r = o.lan.post("/api/history/update_notes", json={"session_id": MISSING, "notes": "x"})
    assert r.status_code == 404 and "not kaydedilmedi" in r.json()["detail"]
    assert [row["outcome"] for row in o.tdb.denetim_oku(5, "history.notes")] == ["bulunamadi"]
