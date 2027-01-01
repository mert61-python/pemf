# -*- coding: utf-8 -*-
"""INC-D-50 (1) (Y665, R4a-8 VG-1 / MET-2) — seans bildirimleri kullanıcıyı YANLIŞ yere yollamaz. İlk metin "alan kaydı Seans Detayı'nda"
diyordu (orada yok), sonraki "kayıt: Geçmiş › Seanslar". Aynı ileti her profile ve telefona gider: evcil hayvan sahibinde Seanslar sekmesi ve
Başlat düğmesi YOK, telefonda Geçmiş «Daha Fazla»nın altında (göz bulgusu R1-13, R2-15, R2-46) → başlangıç iletisi yalnız bitiş saatini
söyler, kilit iletisi düğme adı anmaz. Dosya adı / yolu, hasta adı YOK (UX-009 / INC-A-10 / BLD-K aynen).
"""

from __future__ import annotations

import json
import re

from pemf_testkit import kok
from tools.i18n.common import katalog_yolu

_KOK = kok()


def _ui(dil: str, ad: str) -> dict:
    return json.loads(katalog_yolu("arayuz", dil, ad).read_text(encoding="utf-8"))


def test_KRITIK_INCD50_seans_bildirimleri_profilde_olmayan_yere_yollamaz_TR_EN():
    from pemf_backend.common import translate as ceviri

    for dil in ("tr", "en"):
        basladi = ceviri.t("bildirim.alanKaydiBasladi", dil=dil, bitis="23:38")
        bitti = ceviri.t("bildirim.alanKaydiYazildi", dil=dil)
        kilit = ceviri.t("bildirim.mandalSifirlandi", dil=dil)
        kabuk, seans, kontrol = _ui(dil, "kabuk"), _ui(dil, "seans"), _ui(dil, "kontrol")
        assert "23:38" in basladi, f"{dil}: bitiş saati yok: {basladi!r}"
        for m in (basladi, bitti, kilit):
            # DG-4: «📂 Klasörü aç» yalnız cihaz bilgisayarında var, zil iletisi telefona da gider.
            for ad in (
                "›",
                kabuk["gecmis"]["seanslar"],
                seans["indir"]["klasoruAc"],
                "Seans Detayı",
                "Session Details",
                ".csv",
            ):
                assert ad not in m, f"{dil}: her profilde ve cihazda olmayan yeri anıyor ({ad}): {m!r}"
            assert "\\" not in m and "/" not in m, f"{dil}: dosya yolu var: {m!r}"
        assert not re.search(rf"\b{kontrol['panel']['baslat']}\b", kilit), (
            f"{dil}: sahip ekranında olmayan düğme: {kilit!r}"
        )
        # INC-D-54 (Y676): Ana Ekran'ın son bildirim satırı telefonda ~59 karakterden sonra KESİLİYORDU.
        for m in (basladi, bitti):
            assert len(m) <= 58, f"{dil}: Ana Ekran satırına sığmaz ({len(m)} > 58): {m!r}"
