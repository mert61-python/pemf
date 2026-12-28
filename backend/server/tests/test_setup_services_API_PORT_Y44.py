# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Y44 (sahip — 1-B açık madde 5, i1-B3) — kurulum `PEMF_API_PORT`'u backend'le AYNI kuralla doğrular; bozuksa
servis adımlarına BAŞLAMADAN açık hatayla durur; sağlık sondası DOĞRULANMIŞ portu kullanır.

ÖLÇÜLEN KUSUR (89cc4b2): `setup_services.ps1` profildeki değeri hiç doğrulamıyordu — servis bozuk değerle kuruluyor
(backend uyarıyla 8000'e düşer), sağlık sondası HAM değeri URL'ye koyuyordu (`http://localhost:80O0/api/health`) →
8 deneme sonra "CİHAZ ÇALIŞMIYOR" yanlış teşhisi. Backend'in kabul ettiği yazımlar (`+8000`, `08000`, `8_000`) da
sondayı bozuyordu.

KURAL EŞLİĞİ ÖLÇÜLÜR (metin değil): PowerShell işlevi AST'den çekilip bir değer tablosunda koşar, sonuç GERÇEK
`backend_service.ortam_portu()` ile karşılaştırılır.

⛔ Betik GERÇEKTEN koşmaz (görev kuralı): yalnız ilgili işlevler ve üst-düzey ifadeler AST'den çekilir; çalıştırmadan
ÖNCE her komut bir izin listesine karşı denetlenir (ihlalde çıkış 3). Sahte kök geçici dizindedir; `Log` kayıtçıdır.
"""

from __future__ import annotations

import sys

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit.shared.setup_services_API_PORT_Y44 import _PWSH, _kos, _profil

KOK = kok()

pytestmark = [
    pytest.mark.skipif(sys.platform != "win32", reason="pwsh aparatı Windows betik anlamını ölçer"),
    pytest.mark.skipif((_PWSH is None) and not capraz.ZORUNLU, reason="pwsh (PowerShell 7) bulunamadı"),
]

#: Backend'in (`int()`) kabul ettiği/etmediği yazımlar — sınırlar, işaret, alt çizgi, Unicode rakam, ondalık/onaltılık.
TABLO = [
    "8000",
    " 8000 ",
    "\t8001",
    "+8000",
    "08000",
    "0008000",
    "8_000",
    "1",
    "65535",
    "65536",
    "0",
    "-1",
    "-8000",
    "+0",
    "80O0",
    "sekizbin",
    "",
    " ",
    "8000.0",
    "0x1F40",
    "1e3",
    "8 000",
    "8__000",
    "_8000",
    "8000_",
    "++8000",
    "٨٠٠٠",  # Arapça-Hint rakamları 8000
    "８０００",  # tam genişlik 8000
    "99999999999999999999999",
    "000000000000000000065535",
]


def test_KRITIK_kural_ESLIGI_kurulum_dogrulamasi_backend_ortam_portu_ile_AYNI(tmp_path, monkeypatch):
    import pemf_backend.backend_service as bs

    p, veri = _kos(tmp_path, "kural", TABLO)
    assert p.returncode == 0 and veri is not None, f"rc={p.returncode} {p.stdout[-800:]} {p.stderr[-800:]}"
    assert [v["ham"] for v in veri] == TABLO, "aparat: tablo eksik/bozuk aktarıldı"
    farklar = []
    for v in veri:
        monkeypatch.setenv("PEMF_API_PORT", v["ham"])
        port, uyari = bs.ortam_portu()
        backend_gecerli = uyari is None
        kurulum_gecerli = not v["hata"]
        if backend_gecerli != kurulum_gecerli or (backend_gecerli and v["port"] != port):
            farklar.append(
                (
                    v["ham"],
                    f"backend={port if backend_gecerli else 'GECERSIZ'}",
                    f"kurulum={v['port'] if kurulum_gecerli else 'GECERSIZ'}",
                )
            )
    assert not farklar, f"kurulum doğrulaması backend kuralından AYRIŞIYOR: {farklar}"
    hatali = next(v for v in veri if v["ham"] == "80O0")
    assert "PEMF_API_PORT geçersiz: '80O0'" in hatali["hata"] and "düzeltin" in hatali["hata"], hatali["hata"]


@pytest.mark.parametrize(
    "satir", ["PEMF_API_PORT=80O0", "PEMF_API_PORT=70000", "PEMF_API_PORT=", "PEMF_API_PORT = sekiz bin"]
)
def test_KRITIK_bozuk_portta_kurulum_SERVIS_ADIMLARINA_BASLAMADAN_acik_hatayla_DURUR(tmp_path, satir):
    _profil(tmp_path, satir)
    p, veri = _kos(tmp_path, "kurulum")
    assert "YOK_ON_DOGRULAMA" not in p.stdout, (
        "kaldırma dalından sonra PEMF_API_PORT ön doğrulaması YOK — kurulum bozuk portla servisi kurar "
        f"(backend 8000'e düşer, sonda ham değere bakar): {p.stdout[-300:]}"
    )
    assert veri is not None, f"rc={p.returncode} {p.stdout[-800:]} {p.stderr[-800:]}"
    assert "CIKIS 1" in veri["kayit"] and "DEVAM" not in veri["kayit"], f"bozuk portta kurulum DURMADI: {veri}"
    hata = [k for k in veri["kayit"] if "PEMF_API_PORT geçersiz" in k]
    assert hata and "düzeltin" in hata[0] and "device.env" in hata[0], (
        f"hata metni nedeni/eylemi/dosyayı söylemiyor: {veri}"
    )


@pytest.mark.parametrize("satir", ["PEMF_API_PORT=8000", "PEMF_API_PORT=+8001", None])
def test_KARSIT_gecerli_ya_da_YOK_portta_kurulum_SURER(tmp_path, satir):
    _profil(tmp_path, satir)
    p, veri = _kos(tmp_path, "kurulum")
    assert p.returncode == 0 and veri is not None and veri["kayit"][-1] == "DEVAM", (
        f"{p.returncode} {veri} {p.stdout[-400:]}"
    )
    assert not any("geçersiz" in k for k in veri["kayit"]), veri


def test_KRITIK_saglik_sondasi_DOGRULANMIS_portu_kullanir(tmp_path):
    """i1-B3: sonda `$EnvMap['PEMF_API_PORT']`ı HAM kullanıyordu → backend'in kabul ettiği `+8000`/`08001`/`8_002`
    yazımlarında URL bozuk (`localhost:+8000`), sağlıklı kurulum "CİHAZ ÇALIŞMIYOR" ile düşüyordu."""
    girdi = ["+8000", "08001", "8_002", " 8003", None]
    p, veri = _kos(tmp_path, "sonda", girdi)
    assert p.returncode == 0 and veri is not None, f"rc={p.returncode} {p.stdout[-800:]} {p.stderr[-800:]}"
    bulunan = {(v["ham"] if v["ham"] is not None else "YOK"): v["sonda"] for v in veri}
    assert bulunan == {"+8000": "8000", "08001": "8001", "8_002": "8002", " 8003": "8003", "YOK": "8000"}, bulunan
