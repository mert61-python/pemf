# -*- coding: utf-8 -*-
"""INC-D-50 (1) (Y665, R4a-8 VG-1 / MET-2) — seans başlangıç bildirimi alan kaydının (PEMF_alan_seans…csv) GERÇEK yerini söyler. Eski
metin "alan kaydı Seans Detayı'nda" diyordu; Seans Detayı'nda alan kaydı YOK (oradaki "Bu seansın CSV'si" bobin koşu tablosu,
coil_runs.csv) → kullanıcı yanlış dosyayı alan kaydı sanabiliyordu. Gerçek yer: Geçmiş › Seanslar'daki «📂 Seans CSV klasörü» düğmesi.
Metin arayüzün KENDİ adlarını kullanır (menü + sekme + düğme, iki dil); dosya yolu / hasta adı YOK (UX-009 / INC-A-10 / BLD-K aynen).
"""

from __future__ import annotations

import json

from pemf_testkit import kok
from tools.i18n.common import katalog_yolu

_KOK = kok()


def _ui(dil: str, ad: str) -> dict:
    return json.loads(katalog_yolu("arayuz", dil, ad).read_text(encoding="utf-8"))


def test_KRITIK_INCD50_baslangic_bildirimi_alan_kaydinin_GERCEK_yerini_soyler_TR_EN():
    from pemf_backend.common import translate as ceviri

    for dil in ("tr", "en"):
        m = ceviri.t("bildirim.alanKaydiBasladi", dil=dil, bitis="23:38")
        kabuk, seans = _ui(dil, "kabuk"), _ui(dil, "seans")
        yer = f"{kabuk['menu']['gecmis']} › {kabuk['gecmis']['seanslar']}"
        assert yer in m, f"{dil}: menü yolu ({yer}) yok: {m!r}"
        # INC-D-54 (Y676, Bİ-9j tara) + INC-D-53 DG-4: Ana Ekran son bildirim satırı telefon / tablette ~59 karakterden sonra KESİLİYORDU
        # ve zil iletisi telefona / uzak istemciye de gider — orada «📂 Seans CSV klasörü» düğmesi YOK (yalnız cihaz bilgisayarında) → ileti
        # kısa kalır ve yalnız HER istemcide var olan yolu (menü › sekme) anar.
        assert seans["gecmis"]["csvKlasoru"] not in m, (
            f"{dil}: yalnız cihaz bilgisayarında olan düğmeyi anıyor (DG-4): {m!r}"
        )
        assert len(m) <= 58, f"{dil}: Ana Ekran satırına sığmaz ({len(m)} > 58, INC-D-54): {m!r}"
        assert "Seans Detayı" not in m and "Session Details" not in m, (
            f"{dil}: alan kaydı Seans Detayı'nda DEĞİL: {m!r}"
        )
        assert "23:38" in m and "\\" not in m and "/" not in m.replace("23:38", ""), (
            f"{dil}: bitiş saati var, yol yok: {m!r}"
        )
