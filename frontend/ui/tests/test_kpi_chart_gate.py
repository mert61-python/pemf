# -*- coding: utf-8 -*-
# Author: mertaygn
"""KPI GRAFİĞİ — "Son 7 gün" çubukları sayıyı ÇARPITMADAN gösteriyor mu (2026-09-12; TG2e'de grafik kendi bileşenine geçti).

===============================================================================
NE İSTENDİ
===============================================================================
Sahip: "bu grafiği daha belirgin ve tasarım olarak daha güzel hale getir."

⚠️ EN GÖZE BATAN KUSUR TASARIM DEĞİL, ANLAMDI: y ekseni "11.00 · 8.25 · 5.50 · 2.75"
yazıyordu. Seans sayısı TAM SAYIDIR; "8,25 seans" diye bir birim yoktur. Yeni tasarımda (s. 60)
eksen hiç çizilmez: tam sayı çubuğun üstünde yazar, çubuğun boyu SIFIRDAN başlar.

Saf hesap `utils/__tests__/sessionReport.test.ts`te (`barHeight`), çizim `KpiDashboard.SHP9ce…` testlerinde ölçülür;
bu kapı ikisinin BAĞINI tutar: grafik hesabı kullanmayı bırakırsa saf test yeşil kalırdı.

===============================================================================
NEDEN BU KAPI PYTHON TARAFINDA
===============================================================================
⚠️ ÖLÇÜLDÜ (2026-09-12): aynı çıpalar önce jest tarafında düz `src.includes(...)` ile
yazıldı ve MUTASYONDA YEŞİL KALDI — çünkü aranan ifadeler ekranın AÇIKLAMA YORUMLARINDA da
geçiyordu. Kapı, kodu değil kendi yorumumu ölçüyordu. `c_strip.c_soy` yorumları söküp string
literallerini koruduğu için çıpa burada güvenli.
"""

from __future__ import annotations

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

_KOK = kok()
_GRAFIK = "frontend/ui/src/components/domain/DailySessionsChart.tsx"
_EKRAN = "frontend/ui/src/screens/KpiDashboardScreen.tsx"


@pytest.fixture(autouse=True)
def _arayuz_kaynagi():
    """D5-F (K5-F P1): `frontend/ui/` İZLENEN ağaçtır — yoksa atla, `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de DÜŞ.

    Eskiden modül düzeyi düz `skipif(not ….exists())` idi: zorunlu kipte de sessizce ATLIYORDU (D4.04 sınıfı; klasör
    taşıması yayın makinesinde bu kapıyı susturuyordu). Dosyadaki HER test bu ağacı okur.
    """
    capraz.atla_yoksa(_GRAFIK, izlenen=True)


def _kod(bagil: str = _GRAFIK) -> str:
    """Dosyayı YORUMLARI SÖKÜLMÜŞ döndürür."""
    from pemf_testkit.c_strip import c_soy

    return c_soy((_KOK / bagil).read_text(encoding="utf-8"))


def test_KRITIK_ondalikli_eksen_GERI_GELMEZ():
    """MUTASYON: grafik kitaplığını (`BarChart`) geri koy → KIRMIZI (ekseni sabit 4 bölüte ayırır: "8.25 seans")."""
    for bagil in (_GRAFIK, _EKRAN):
        assert "chart-kit" not in _kod(bagil), f"{bagil}: grafik kitaplığı geri gelmiş -> ondalikli eksen"


def test_KRITIK_cubuk_boyu_SIFIR_TABANLI_hesaptan():
    """⚠️ Taban sıfır değilse 10 ile 11 seans çok farklı görünür — grafik yanıltır.

    MUTASYON: `barHeight(...)` yerine elle boy yaz → KIRMIZI.
    """
    assert "height: barHeight(x.count, max, s.full.height)" in _kod(), "cubuk boyu sifir tabanli hesaptan gelmiyor"


def test_KRITIK_sayi_cubugun_USTUNDE_yazili():
    """⚠️ Eksen yok: sayı yazılmazsa çubuğun kaç seans olduğu hiçbir yerden okunamaz."""
    assert "<Text style={s.count}>{x.count}</Text>" in _kod(), "cubuk degerleri gizlenmis"


def test_KRITIK_ekran_grafigi_CIZIYOR():
    assert "<DailySessionsChart days={report.days} />" in _kod(_EKRAN), "Raporlar ekrani grafigi cizmiyor"


def test_KRITIK_kapi_YORUMLA_kandirilamaz():
    """⚠️ KARŞIT KANIT: çıpalar yorum metnini SAYMAMALI (jest tarafındaki ilk sürüm sayıyordu)."""
    from pemf_testkit.c_strip import c_soy

    kod = _kod()
    assert "barHeight(" in kod and "barHeight(" not in c_soy(
        "// height: barHeight(x.count, max, s.full.height)\n/* barHeight( */\n"
    )
