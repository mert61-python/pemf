# -*- coding: utf-8 -*-
"""R4-A.3 (2.4.2 bağımsız incelemesi, DÜŞÜK; istem 136 G1) — eşleştirme kodu yenilenirken `pairing_code.txt`'yi okuyan yoklamalarla yarış.

ÖLÇÜLEN KUSUR (R4 sondası `ZINCIR\\R242\\r4\\bulgular\\A_sonda\\kayit_sonda2.log`, 3 okuyucu aralıksız: 117 / 300 yenileme PermissionError → takas
503; 3 / 300 ekrandaki kod ≠ takas kodu): `eslesme.kodu_yenile` dosyayı SİLİP (`unlink`) `get_pairing_code`'a yeniden ürettiriyordu; her
`/api/health` de `get_pairing_code` çağırır → (a) okuyucu dosyayı açık tutarken silme WinError 32 → takas 503, (b) silme ile yazma
arasında okuyucu da üretip yazarsa ekran ≠ sır → ekrandaki kod "Kodu yenile"ye dek 403. TE-8 (tek kullanımlık kod) bunu her başarılı
takasta koşturuyor.
DÜZELTME: kod bellekte üretilir, geçici dosya + `os.replace` ile yazılır (dosya HİÇ yokken görülmez), paylaşım hatasında kısa yeniden deneme.
GERÇEK: `pemf_backend.security.pairing.kodu_yenile`, `pemf_backend.common.path_utils`, sır deposu (koşucunun sahte evi). Sahte EN ALT: `os.replace` / `Path.unlink` hatası.
"""

from __future__ import annotations

import os
import threading
import time
from pathlib import Path

import pytest

from pemf_testkit.time_limit import DUZENEK_SN


@pytest.fixture
def k():
    from pemf_backend.common import path_utils
    from pemf_backend.security import pairing as eslesme
    from pemf_backend.security import secrets_manager as sm

    eslesme.kodu_yenile()
    return type(
        "K",
        (),
        {"es": eslesme, "pu": path_utils, "sm": sm, "dosya": path_utils.get_app_data_directory() / "pairing_code.txt"},
    )


def test_KRITIK_yenileme_kod_dosyasini_HIC_SILMEZ_okuyucu_her_an_gecerli_kod_gorur(k, monkeypatch):
    silinen = []
    gercek_unlink = Path.unlink

    def _unlink(self, *a, **kw):
        if self.name == "pairing_code.txt":
            silinen.append(str(self))
        return gercek_unlink(self, *a, **kw)

    monkeypatch.setattr(Path, "unlink", _unlink)
    eski = k.pu.get_pairing_code()
    yeni = k.es.kodu_yenile()
    assert not silinen, "kod dosyası silindi — okuyucu o arada kendi kodunu üretip yazabilir (ekran ≠ sır)"
    assert yeni != eski and k.pu.get_pairing_code() == yeni == k.sm.get_secret("pairing_code")


def test_KRITIK_okuyucu_dosyayi_acik_tutarken_PAYLASIM_HATASI_yenilemeyi_dusurmez(k, monkeypatch):
    """Windows: okuyucu dosyayı açık tutarken silme / değiştirme WinError 32 / 5 (PermissionError) → eskiden takas 503."""
    sayac = {"replace": 0, "unlink": 0}
    gercek_replace = os.replace
    gercek_unlink = Path.unlink

    def _replace(src, dst, *a, **kw):
        if str(dst).endswith("pairing_code.txt") and sayac["replace"] < 2:
            sayac["replace"] += 1
            raise PermissionError(32, "Dosya başka bir işlem tarafından kullanıldığından işlem dosyaya erişemiyor")
        return gercek_replace(src, dst, *a, **kw)

    def _unlink(self, *a, **kw):
        if self.name == "pairing_code.txt" and sayac["unlink"] < 2:
            sayac["unlink"] += 1
            raise PermissionError(32, "Dosya başka bir işlem tarafından kullanıldığından işlem dosyaya erişemiyor")
        return gercek_unlink(self, *a, **kw)

    monkeypatch.setattr(os, "replace", _replace)
    monkeypatch.setattr(Path, "unlink", _unlink)
    yeni = k.es.kodu_yenile()
    assert sayac["replace"] == 2, sayac  # aparat: paylaşım hatası GERÇEKTEN yaşandı ve yeniden denendi
    assert k.pu.get_pairing_code() == yeni == k.sm.get_secret("pairing_code")
    assert not [p for p in k.dosya.parent.iterdir() if p.name.startswith("pairing_code.txt.")], (
        "geçici dosya artığı kaldı"
    )


def test_KARSIT_paylasim_hatasi_SURERSE_istisna_cagirana_gider_kod_DEGISMEZ_gecici_dosya_kalmaz(k, monkeypatch):
    """Yeniden deneme tükenirse takas fail-closed (TE-8: kod harcanamıyorsa anahtar verilmez); ekran ve sır ESKİ kodda kalır."""
    eski = k.pu.get_pairing_code()

    def _hep_kilitli(src, dst, *a, **kw):
        raise PermissionError(32, "kilitli")

    monkeypatch.setattr(os, "replace", _hep_kilitli)
    monkeypatch.setattr(k.pu, "_KOD_YAZ_BEKLE_SN", 0.0)
    with pytest.raises(PermissionError):
        k.es.kodu_yenile()
    assert k.pu.get_pairing_code() == eski == k.sm.get_secret("pairing_code")
    assert not [p for p in k.dosya.parent.iterdir() if p.name.startswith("pairing_code.txt.")]


def test_KRITIK_uc_okuyucu_aralıksiz_yoklarken_yenileme_HATASIZ_ve_ekran_SIR_ile_AYNI(k):
    """R4 sondasının gerçek yarışı (3 iş parçacığı `get_pairing_code` döngüsü) — kısaltılmış: 120 yenileme."""
    dur = threading.Event()

    def _yokla():
        while not dur.is_set():
            k.pu.get_pairing_code()

    ts = [threading.Thread(target=_yokla, daemon=True) for _ in range(3)]
    for t in ts:
        t.start()
    farkli = hata = 0
    try:
        for _ in range(120):
            try:
                k.es.kodu_yenile()
            except PermissionError:
                hata += 1
                continue
            time.sleep(0.002)
            if k.pu.get_pairing_code() != k.sm.get_secret("pairing_code"):
                farkli += 1
    finally:
        dur.set()
        for t in ts:
            t.join(DUZENEK_SN)
    assert (hata, farkli) == (0, 0), f"paylaşım hatası (takas 503) {hata} · ekran ≠ sır {farkli} / 120"


def test_yeni_kod_ALFABE_ve_UZUNLUK_kurali(k):
    kod = k.pu.yeni_eslestirme_kodu()
    assert len(kod) == k.pu._PAIRING_CODE_LENGTH and all(c in k.pu._PAIRING_CODE_ALPHABET for c in kod)


def test_KRITIK_okuyucu_dosya_degistirilirken_PAYLASIM_HATASINDA_yeni_kod_URETMEZ_bekleyip_okur(k, monkeypatch):
    """Ekran ≠ sır yarışının ASIL kökü: okuyucu (`/api/health`) değiştirilmekte olan dosyayı okuyamayınca kendi kodunu üretip
    YAZIYORDU (R4-A.3 (b); düzeltilmiş yazıcıyla bile 37 / 120 ölçüldü)."""
    kod = k.pu.get_pairing_code()
    gercek = Path.read_text
    sayac = {"n": 0}

    def _bir_kez_kilitli(self, *a, **kw):
        if self.name == "pairing_code.txt" and sayac["n"] < 1:
            sayac["n"] += 1
            raise PermissionError(32, "kullanımda")
        return gercek(self, *a, **kw)

    monkeypatch.setattr(Path, "read_text", _bir_kez_kilitli)
    assert k.pu.get_pairing_code() == kod
    assert sayac["n"] == 1  # aparat: paylaşım hatası gerçekten yaşandı
    assert gercek(k.dosya, encoding="utf-8").strip() == kod == k.sm.get_secret("pairing_code")


def test_KARSIT_okuyucu_SUREKLI_okuyamazsa_eski_davranis_kod_uretir_cokmez(k, monkeypatch):
    def _hep_kilitli(self, *a, **kw):
        raise PermissionError(32, "kullanımda")

    monkeypatch.setattr(Path, "read_text", _hep_kilitli)
    monkeypatch.setattr(k.pu, "_KOD_YAZ_BEKLE_SN", 0.0)
    kod = k.pu.get_pairing_code()
    assert len(kod) == k.pu._PAIRING_CODE_LENGTH  # /api/health düşmez (bugünkü davranış)


def test_KARSIT_bozuk_kod_dosyasi_YENIDEN_uretilir(k):
    k.dosya.write_text("bozuk!", encoding="utf-8")
    kod = k.pu.get_pairing_code()
    assert kod != "BOZUK!" and len(kod) == k.pu._PAIRING_CODE_LENGTH
    assert k.dosya.read_text(encoding="utf-8").strip() == kod


def test_KARSIT_kod_dosyasi_YOKSA_ilk_kod_uretilir_ve_yazilir(k):
    k.dosya.unlink()
    kod = k.pu.get_pairing_code()
    assert len(kod) == k.pu._PAIRING_CODE_LENGTH and k.dosya.read_text(encoding="utf-8").strip() == kod
