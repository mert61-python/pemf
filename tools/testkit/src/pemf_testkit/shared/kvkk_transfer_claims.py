# -*- coding: utf-8 -*-
"""`test_kvkk_transfer_claims` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
LEGAL = KOK / "frontend/web" / "src" / "pages" / "Legal.tsx"


def gorunen_legal() -> str:
    """Legal.tsx'in GÖRÜNEN kaynağı (I18N-P1, 12e): belge metni kataloğa taşındı → kaynak + her <Trans i18nKey> yerine katalog TR değeri.
    Bu dosyanın fikstürü VE Legal'i metin olarak okuyan başka kapılar (F234) AYNI işlevi kullanır."""
    kaynak = LEGAL.read_text(encoding="utf-8")
    from pemf_testkit import i18n_helper as iy

    tr = iy.katalog("site", "tr")

    def yerlestir(m):
        return (
            tr[m.group(1)]
            .replace("<kalin>", "<strong>")
            .replace("</kalin>", "</strong>")
            .replace("<kod>", "<code>")
            .replace("</kod>", "</code>")
        )

    return re.sub(r'<Trans\s+i18nKey="([^"]+)"[^>]*?/>', yerlestir, kaynak)


@pytest.fixture(scope="module")
def metin():
    capraz.atla_yoksa(
        "frontend/web/src/pages/Legal.tsx", izlenen=True
    )  # D5-F: eski düz pytest.skip — ZORUNLU kipte DÜŞER
    return gorunen_legal()


#: Gönderilen alan → metinde geçmesi gereken Türkçe karşılık. YENİ alan eklenince buraya VE metne yazılmadan kapı geçmez.
_CIHAZ_KARSILIK = {
    "device_id": "cihaz kimliği",
    "name": "cihaz kimliği ve adı",
    "tunnel_url": "uzaktan erişim adresi",
    "local_ip": "yerel IP",
    "api_port": "port",
    "pairing_code": "eşleştirme kodu",
    "last_seen": "son görülme",
    "app_version": "yazılım sürüm",
    "launcher_version": "yazılım sürüm",
    "base_sha": "yazılım sürüm",
    "at_rest_encrypted": "şifreleme",
    "secret": "doğrulama anahtarı",
}


def _cihaz_maddesi(metin: str) -> str:
    bolum = metin.split("Yurt Dışına Aktarım", 1)[1].split("<H2>6.", 1)[0]
    maddeler = [m for m in re.findall(r"<li>(.*?)</li>", bolum, re.S) if "Cihaz kayıt defteri verileri" in m]
    assert len(maddeler) == 1, "metinde tek bir 'Cihaz kayıt defteri verileri' maddesi olmalı"
    return re.sub(r"\s+", " ", maddeler[0])


def _saklama_maddeleri(metin: str) -> dict:
    bolum = metin.split("<H2>6. Saklama Süresi</H2>", 1)[1].split("<H2>7.", 1)[0]
    return {k: re.sub(r"\s+", " ", v) for k, v in re.findall(r'<li data-saklama="(\w+)">(.*?)</li>', bolum, re.S)}
