# -*- coding: utf-8 -*-
"""`test_license_surface` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from pemf_testkit import kok

KOK = kok()
PAKET = KOK / "assets" / "release" / "base-deps.zip"
#: BİLİNEN ve KARARI BEKLEYEN istisna. Buraya bir şey eklemek, hukuki bir karar vermektir —
#: `docs/AGPL-KARARI.md` güncellenmeden eklenmemelidir.
_BILINEN_ISTISNALAR = {"ultralytics"}


def _paket_kopyleft():
    """4A-3.7 (A3 incelemesi): kopyleft KARARI tüm lisans alanlarından (`paket_kopyleft`) — NOTICE'in tek alanı
    (`metadata_lisansi`) `License: UNKNOWN`/serbest metin/ilk sınıflandırıcı arkasında GPL sınıflandırıcısını gizliyordu."""
    from tools.release.lisans_envanteri_uret import paket_kopyleft

    return paket_kopyleft(PAKET)


def yeni_kopyleft_YOK() -> None:
    """Kapının gövdesi (maskeli metadata testi de sahte `PAKET`le bunu koşar)."""
    kopyleft = _paket_kopyleft()
    yeni = kopyleft - _BILINEN_ISTISNALAR
    assert not yeni, (
        f"Pakete YENİ kopyleft bağımlılık girdi: {sorted(yeni)}. "
        "Kapalı kaynak + ücretli üründe bu, kaynak açma yükümlülüğü doğurur. "
        "Bilinçli bir karar ise docs/AGPL-KARARI.md'yi güncelleyip istisna listesine ekleyin."
    )
