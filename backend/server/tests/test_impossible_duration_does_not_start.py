# Author: mertaygn, cglrgrkn
"""BG78 · Y777 (1) — olmaz süre (0, eksi, ondalık, boş, sayı değil) seansı BAŞLATMAZ; yanıt nedeni söyler.

Sunucu ve kart süreyi tam DAKİKA olarak taşır (`duration_minutes`): «0,5 dakika» taşınamaz → başlamaz ve "en az 1 dakika" yazar.
Seans yolu zaten 422 veriyordu ama yalnız "Geçersiz istek verisi." diyordu; AI Pro ise 0 ve eksi süreyi sessizce 1 dakikaya çeviriyordu."""

import pytest

from pemf_testkit.ortak.KT1b_iki_baslat_bobin_basina_sure_Y402 import _BOBINLER, _govde, _paketler, _satirlar, ortam

IMPOSSIBLE = [0, -5, 0.5, 1.5, None, "", "abc"]
TEXT = {
    "tr": "Süre en az 1 dakika olmalı ve tam sayı yazılmalı. Seans başlamadı.",
    "en": "The duration must be a whole number of at least 1 minute. The session did not start.",
}


@pytest.mark.parametrize("value", IMPOSSIBLE)
@pytest.mark.parametrize("lang", ["tr", "en"])
def test_session_with_impossible_duration_drives_nothing(ortam, value, lang):
    before = len(_paketler(ortam.hc))
    body = {**_govde([_BOBINLER[0]], []), "duration_minutes": value}
    r = ortam.c.post("/api/session/start", json=body, headers={"X-PEMF-Dil": lang})
    assert (r.status_code, r.json()["detail"]) == (422, TEXT[lang])
    assert len(_paketler(ortam.hc)) == before, "reddedilen istekte karta paket gitti"


def test_impossible_duration_of_one_coil_is_named_too(ortam):
    b1, b2 = _BOBINLER[:2]
    before = len(_paketler(ortam.hc))
    r = ortam.c.post("/api/session/start", json=_govde([b1, b2], _satirlar({b1: 1, b2: 0}), baslatma_turu="bobin"))
    assert (r.status_code, r.json()["detail"]) == (422, TEXT["tr"])
    assert len(_paketler(ortam.hc)) == before


def test_other_invalid_fields_keep_the_general_message(ortam):
    r = ortam.c.post("/api/session/start", json={**_govde([_BOBINLER[0]], []), "frequency": "abc"})
    assert (r.status_code, r.json()["detail"]) == (422, "Geçersiz istek verisi.")


@pytest.mark.parametrize("path", ["/api/ai/pro/propose", "/api/ai/pro/start"])
@pytest.mark.parametrize("value", IMPOSSIBLE)
def test_ai_pro_does_not_turn_it_into_another_value(ortam, path, value):
    r = ortam.c.post(path, json={"organ_id": 0, "duration_minutes": value})
    assert (r.status_code, r.json()["detail"]) == (422, TEXT["tr"])
