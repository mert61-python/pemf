# -*- coding: utf-8 -*-
"""R4-D.10 (2.4.2 R4 mercek D, DÜŞÜK) — hiç sürülmemiş seansta kayıp kutusunun başlığı "Sürüş duraklatıldı" DEMEZ.

ÖLÇÜLEN (R4 `bulgular\\D.md`, kod okuması): petri seansında bobin HİÇ sürülmeden plaka doğrulanamayınca kutu başlığı koşulsuz
`ai.pro.kayip.baslik` ("⏸ Sürüş duraklatıldı — …"), hemen altındaki ayrıntı ise `ai.pro.sabitNumune.baslamadi` ("sürüş BAŞLAMADI …") —
aynı kutuda çelişki. SÖZLEŞME (sunucu kolu): panelin okuduğu kayıp duraklatması yükü (`/status` + WS `kayipDuraklatma`, aynı kaynak)
`surusBaslamadi` taşır — duraklatma etkin VE bu seansta sürüş muhasebesi "hiç sürülmedi" diyorsa True; sürüldüyse / muhasebe
bilinmiyorsa / duraklatma yoksa False (eski başlık AYNEN). Panel nötr başlığı seçer (`AiProPanel.R4D10…` jest). Duraklatma / Sürdür /
STOP davranışı DEĞİŞMEZ (yalnız ek alan).
"""

from __future__ import annotations

import pytest


@pytest.fixture()
def duraklatma(monkeypatch):
    from pemf_backend.ai import ai_pro_surus_muhasebesi as muh
    from pemf_backend.api import ai_router as air
    from pemf_backend.device import estop_mandali

    monkeypatch.setattr(air, "_muhasebe_sid", lambda: 5151)
    muh.basla(5151)
    estop_mandali.kayip_surdur()  # önceki testten kalan duraklatma olmasın
    yield {"muh": muh, "air": air, "mandal": estop_mandali}
    estop_mandali.kayip_surdur()


def test_KRITIK_hic_SURULMEMIS_seansta_duraklatma_yuku_surusBaslamadi_TRUE(duraklatma):
    duraklatma["mandal"].kayip_nesli_artir("plaka")
    assert duraklatma["air"]._duraklatma_yuku() == {"aktif": True, "neden": "plaka", "surusBaslamadi": True}


def test_KARSIT_SURULMUS_seansta_ve_duraklatma_YOKKEN_surusBaslamadi_FALSE(duraklatma):
    air = duraklatma["air"]
    assert air._duraklatma_yuku() == {"aktif": False, "neden": "", "surusBaslamadi": False}
    duraklatma["muh"].surdu(5151)
    duraklatma["mandal"].kayip_nesli_artir("hedef")
    assert air._duraklatma_yuku() == {"aktif": True, "neden": "hedef", "surusBaslamadi": False}


def test_KARSIT_muhasebe_BILINMIYORSA_eski_baslik_surusBaslamadi_FALSE(duraklatma, monkeypatch):
    monkeypatch.setattr(duraklatma["air"], "_muhasebe_sid", lambda: None)
    duraklatma["mandal"].kayip_nesli_artir("kamera")
    assert duraklatma["air"]._duraklatma_yuku()["surusBaslamadi"] is False
