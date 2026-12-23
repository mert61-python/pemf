# -*- coding: utf-8 -*-
"""R4-F.1 (2.4.2 R4 FARK incelemesi, ORTA — R4-B.3'ün öbür yarısı) — sahne HİÇ eşleşmezse de "İşaretleri denetle" kilidi açar.

ÖLÇÜLEN (R4 `kos.sh f artik2`, gerçek kare çiftleri): referans kare ile şimdiki kare odak / pozlama yüzünden eşleşmiyor (< 25 eşleşme;
11 çiftin hepsinde bir taraf `0_acilis` — oturmamış açılış karesi), poz farkı 4,1–7,7 mm (≤ `POZ_FARK_MM` 10). Kare başına kapı
(`sabit_duzlem.sahne_denetle`) ÖLÇÜLEMEYEN sahneyi `kamera_oynamis` sayıp keser; `_sahne_kaymis` ise yalnız ÖLÇÜLÜP kaymış sahneyi
sayıyordu → "konum güncel" kısa yolu → yazılmaz → kilit KALIR (11 / 11 kilitli). "Kalibre etmeden devam" da ölçülemeyen sahneyi reddeder.
SÖZLEŞME: `_sahne_kaymis` kapıyla AYNI karar — referans sahne denetimine uygunsa (`referans.sahne_denetimi`) ölçülemeyen ya da eşiği aşan
sahne "kaymış" → ardışık doğrulamadan (3 mm) geçen işaret çözümü yazılır, referans kare tazelenir, kilit açılır. Referans kare yok /
sahne denetimine uygun değilse (kapı yalnız uyarır) karar poz farkında (AYNEN). TE-3 (dokunulmamış kamera, ölçülen sahne eşikte) AYNEN.

GERÇEK: ürünün `guncelle` (poz çözümü + ardışık doğrulama + `kaydet`) + `yukle` + kapı (`sahne_denetle`). Fikstürde kalite kapısından
geçen açılış karesi yok (22 çift tarandı: `0_acilis` yazımda `kalite`) → EN ALT katta yalnız `sahne_kaymasi`, YALNIZ eski (kayıtlı)
referansla R4'ün ölçtüğü sonucu verir (`az_eslesme`, 12); yeni referans yazılınca ölçüm GERÇEK.
"""

from __future__ import annotations

import hashlib

import cv2
import ka_fikstur_yardimci as fy
import numpy as np
from test_R4B3_kucuk_kamera_kaymasi_ISARETLERI_DENETLE_kilidi_ACAR import (  # noqa: F401
    KARE,
    _dosya,
    _kapi,
    _kik,
    _sd,
    ham,
    kok,
)


def _iz(a) -> str:
    return hashlib.sha256(np.ascontiguousarray(a).tobytes()).hexdigest()


def _eski_referans_ESLESMEZ(monkeypatch, kok):
    sd = _sd()
    kal, _h = sd.yukle(kok["yol"])
    eski = _iz(kal["_referans_gri"])
    asil = sd.sahne_kaymasi

    def _olc(ref, kare, **k):
        if _iz(ref) == eski:
            return {"olculdu": False, "neden": "az_eslesme", "eslesme": 12}
        return asil(ref, kare, **k)

    monkeypatch.setattr(sd, "sahne_kaymasi", _olc)


def test_KRITIK_sahne_ESLESMEZSE_ISARETLERI_DENETLE_yazar_ve_kilit_ACILIR(kok, ham, monkeypatch):
    _eski_referans_ESLESMEZ(monkeypatch, kok)
    simdi = cv2.convertScaleAbs(
        ham, alpha=1.0, beta=3
    )  # aynı sahne, odağı / pozlaması oturmuş kare (yeni referans eskisinden farklı)
    assert _kapi(kok, simdi)[0] == ["kamera_oynamis"], "senaryo: kapı ölçülemeyen sahnede kilitli olmalı"
    once = _dosya(kok)
    o = _kik().guncelle([simdi, simdi, simdi], dict(KARE), kaynak="ekran")
    assert o["farkMm"] is not None and o["farkMm"] <= 10.0, f"senaryo: poz farkı 'güncel' bandında değil: {o}"
    assert o["yazildi"] is True and o["neden"] is None and o["kameraOynadi"] is False, (
        f"'İşaretleri denetle' yazmadı — kilit KALIR: {o}"
    )
    assert _dosya(kok) != once and _kapi(kok, simdi)[0] == [], "yazımdan sonra kapı açılmalı (referans kare tazelendi)"


def test_KRITIK_kapiyla_AYNI_karar_olculemeyen_sahne_KAYMIS_sayilir(kok, ham):
    kal, _h = _sd().yukle(kok["yol"])
    und = fy.duzelt(ham)
    assert _kik()._sahne_kaymis(kal, und) is False, "ölçülen ve eşikte sahne kaymış SAYILMAZ (TE-3)"
    assert _kik()._sahne_kaymis(kal, np.zeros_like(und)) is True


def test_KARSIT_referans_SAHNE_DENETIMINE_uygun_degilse_OTOMATIK_yolda_olculemeyen_sahne_kaymis_SAYILMAZ(kok, ham):
    """Kapı bu referansla yalnız UYARIR (`sahne_denetimi_yok`) → otomatik yolda (seans içi `surus`) karar poz farkında kalır.
    INC-B-5: operatör eylemi ("İşaretleri denetle", `ekran`) uygun olmayan referansı yeni kare uygun referans olacaksa YENİLER (fantom
    hattı bu referansla keser); az öznitelikli yeni kareyle yenilemez — karar tablosu `test_INCB5_…`."""
    kal, _h = _sd().yukle(kok["yol"])
    kal["referans"] = {**kal["referans"], "sahne_denetimi": False}
    assert _kik()._sahne_kaymis(kal, np.zeros_like(fy.duzelt(ham)), "surus") is False
    assert _kik()._sahne_kaymis(kal, fy.duzelt(ham), "ekran") is True
    assert _kik()._sahne_kaymis(kal, np.zeros_like(fy.duzelt(ham)), "ekran") is False
    kal.pop("referans")
    assert _kik()._sahne_kaymis(kal, np.zeros_like(fy.duzelt(ham)), "surus") is False
