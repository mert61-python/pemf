# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Hiçbir şey ölçmeden biten test YEŞİL sayılmaz (Y847, H sınıfı): boş küme üzerinde dönen, erken çıkan ya da iddiası olmayan test.

Sayılan: gövdede geçen `assert` (test dosyası ve `pemf_testkit`) ile yakalanan `pytest.raises` / `pytest.warns`. Hiçbiri yoksa ve gövde
`assert_…` adlı bir yardımcı (numpy, mock) da çağırmıyorsa test kırmızıdır. Arayüz eşi: jest.setup.ts `expect.hasAssertions()`, sitede
`expect.requireAssertions`. Kapı: `tools/ci/tests/test_measured_tests.py`.
"""

from __future__ import annotations

import ast

import pytest

ILETI = (
    "TEST HİÇBİR ŞEY ÖLÇMEDİ: gövde tek bir `assert` koşmadan bitti. Döngü boş kümede dönmüş ya da test erken çıkmış olabilir. "
    "Kümenin dolu olduğunu ölçün (`assert kume`); «düşmemesi» yetiyorsa dönen değeri ya da bıraktığı hâli ölçün."
)


def saymayi_ac() -> None:
    """Kök conftest çağırır, testler ve eklenti içe aktarılmadan ÖNCE: pytest'in yeniden yazdığı her `assert`in ardına bir sayaç çağrısı konur.

    pytest'in kendi ayarı (`enable_assertion_pass_hook`) kullanılmaz: geçen her iddiada yerel değişkenlerin kopyasını çıkarıyor, test
    «nesne bırakıldı mı» diye bakarken nesneyi kendisi tutuyordu. Derlenmiş dosya ayrı adla saklanır: eskisi sayaçsızdır, okunursa bütün
    testler «hiçbir şey ölçmedi» diye düşer."""
    from _pytest.assertion import rewrite

    if hasattr(rewrite, "_olculdu"):
        return
    asil = rewrite.AssertionRewriter.visit_Assert

    def visit_Assert(self, assert_):
        deyimler = asil(self, assert_)
        cagri = ast.copy_location(ast.Expr(self.helper("_olculdu")), assert_)
        return [*deyimler, ast.fix_missing_locations(cagri)]

    rewrite._olculdu = lambda: None
    rewrite.AssertionRewriter.visit_Assert = visit_Assert
    rewrite.PYC_TAIL = "-sayac" + rewrite.PYC_TAIL


class OlcumSayaci:
    def __init__(self):
        self.sayi = 0

    def olculdu(self) -> None:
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
    from _pytest.assertion import rewrite
    from _pytest.raises import AbstractRaises
    from _pytest.recwarn import WarningsChecker

    if not hasattr(rewrite, "_olculdu"):
        return  # kök conftest'siz iç koşu (`-p pemf_testkit.plugin`): iddia sayılmıyor, kural konursa dolu testler de düşer (TS-4)
    sayac = OlcumSayaci()
    rewrite._olculdu = sayac.olculdu
    for sinif in (*AbstractRaises.__subclasses__(), WarningsChecker):
        sayac.cikisi_say(sinif)
    config.pluginmanager.register(sayac, "testkit-olcum")
