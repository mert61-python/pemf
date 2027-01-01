# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Hiçbir şey ölçmeden biten test YEŞİL sayılmaz (Y847, H sınıfı): boş küme üzerinde dönen, erken çıkan ya da iddiası olmayan test.

Sayılan: gövdede geçen `assert` (test dosyası ve `pemf_testkit`) ile yakalanan `pytest.raises` / `pytest.warns`. Hiçbiri yoksa ve gövde
`assert_…` adlı bir yardımcı (numpy, mock) da çağırmıyorsa test kırmızıdır. Arayüz eşi: jest.setup.ts `expect.hasAssertions()`, sitede
`expect.requireAssertions`. Kapı: `tools/ci/tests/test_measured_tests.py`.
"""

from __future__ import annotations

import pytest

ILETI = (
    "TEST HİÇBİR ŞEY ÖLÇMEDİ: gövde tek bir `assert` koşmadan bitti. Döngü boş kümede dönmüş ya da test erken çıkmış olabilir. "
    "Kümenin dolu olduğunu ölçün (`assert kume`); «düşmemesi» yetiyorsa dönen değeri ya da bıraktığı hâli ölçün."
)


class OlcumSayaci:
    def __init__(self):
        self.sayi = 0

    def pytest_assertion_pass(self):
        self.sayi += 1

    def cikisi_say(self, sinif: type) -> None:
        """`with pytest.raises(…)`: beklenen hata gelmediyse çıkış zaten düşürür, dönen çıkış ölçülmüş sayılır."""
        asil = sinif.__exit__

        def cikis(nesne, *hata):
            sonuc = asil(nesne, *hata)
            self.sayi += 1
            return sonuc

        sinif.__exit__ = cikis

    @pytest.hookimpl(wrapper=True)
    def pytest_runtest_call(self, item):
        self.sayi = 0  # fikstürlerin iddiaları testin ölçümü değildir
        sonuc = yield
        adlar = getattr(getattr(item, "function", None), "__code__", None)
        if not self.sayi and adlar and not any(ad.startswith("assert_") for ad in adlar.co_names):
            pytest.fail(ILETI, pytrace=False)
        return sonuc


def kur(config) -> None:
    from _pytest.raises import AbstractRaises
    from _pytest.recwarn import WarningsChecker

    sayac = OlcumSayaci()
    for sinif in (*AbstractRaises.__subclasses__(), WarningsChecker):
        sayac.cikisi_say(sinif)
    config.pluginmanager.register(sayac, "testkit-olcum")
