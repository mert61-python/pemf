# -*- coding: utf-8 -*-
"""YENİ-A5 (gerçek kullanıcı denemesi, 2.4.4) — PDF'te görünen her sayı rapor dilinin ondalığıyla yazar.

ÖLÇÜLEN: Türkçe seans raporunda "Ortalama Seans Süresi 7.0 dakika"; aynı raporda ağırlık "4,2 kg". Bobin tablosu, frekans, bobin ayarı,
kısa seans süresi ve yapay zekâ özetindeki yüzde de noktalıydı. İSTENEN: Türkçe "7 dakika" / "7,5 dakika", İngilizce "7.5 min".
CSV'nin okuduğu `coil_settings.seans_frekansi` noktalı KALIR (CSV yazıcısı kendi çevirir).

İki kat: (1) ondalıklı değerle dolu GERÇEK raporların metninde yanlış ayraçlı tek sayı yok; (2) kaynakta çıplak biçimlendirme yok
(AST; gerekçeli istisna listesi)."""

from __future__ import annotations

import ast
import json
import re
import textwrap

import pytest

from pemf_testkit import kok
from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import (  # noqa: F401
    T0,
    E,
    _iki_sutunlu,
    _pdf_metni,
    _rapor,
    _seans,
    o,
)

DILLER = ("tr", "en")
#: Tarih (24.10.2026) ve sürüm (2.4.4) üç parçalıdır, ondalık sayı sayılmaz.
YANLIS_ONDALIK = {
    "tr": re.compile(r"(?<![\d.])\d+\.\d+(?![\d.])"),
    "en": re.compile(r"(?<![\d,])\d+,\d+(?![\d,])"),
}


def _y(metin: str, dil: str) -> str:
    """Türkçe yazım → beklenen dildeki yazım."""
    return metin if dil == "tr" else metin.replace(",", ".")


def _dilde(dil, islev, *a, **k):
    from pemf_backend.common import translate as ceviri

    jeton = ceviri.istek_dili_var.set(dil)
    try:
        return islev(*a, **k)
    finally:
        ceviri.istek_dili_var.reset(jeton)


def test_kisa_sayi_metni_sondaki_sifirlari_atar():
    from pemf_backend.common import translate as ceviri

    tr = [(7.0, 1, "7"), (7.5, 1, "7,5"), (7.04, 1, "7"), (100, 2, "100"), (100, 0, "100"), (0.75, 2, "0,75")]
    assert [ceviri.kisa_sayi_metni(v, b, dil="tr") for v, b, _ in tr] == [m for *_, m in tr]
    assert ceviri.kisa_sayi_metni(7.5, 1, dil="en") == "7.5"
    assert ceviri.kisa_sayi_metni(-0.001, dil="tr") == "0" and ceviri.kisa_sayi_metni(-0.5, dil="tr") == "-0,5"
    assert _dilde("en", ceviri.kisa_sayi_metni, 7.83) == "7.83"


@pytest.mark.parametrize("dil", DILLER)
@pytest.mark.parametrize("dakikalar, ortalama", [((7,), "7"), ((7, 8), "7,5"), ((7, 7, 8), "7,3"), ((7.5,), "7,5")])
def test_KRITIK_ortalama_sure_tam_sayida_ondaliksiz_iki_raporda(o, dil, dakikalar, ortalama):  # noqa: F811
    sidler = [_seans(o, sure_sn=60.0 * d, dakika=d) for d in dakikalar]
    e = E[dil]
    for tur in ("seans", "hasta"):
        _, story = _rapor(o, sidler, dil, tur=tur)
        b = _iki_sutunlu(story, e["ortalama"])
        assert b[e["ortalama"]] == e["dk"].format(_y(ortalama, dil)), (tur, b)
        assert b[e["toplam"]] == e["dk"].format(_y(f"{sum(dakikalar):g}".replace(".", ","), dil)), (tur, b)


@pytest.mark.parametrize("dil", DILLER)
def test_bir_dakikanin_altindaki_kesirli_sure_saniyeyle_yazar(dil):
    """Eşik yazılan metne değil süreye bakar: 0,96 dakika "1" diye yuvarlanıp "1 dakika" olmaz."""
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    sn, dk = E[dil]["sn"], E[dil]["dk"]
    for dakika, saniye, beklenen in (
        ("0.7", 42.0, sn.format(42)),
        ("0.96", 57.6, sn.format(57)),
        ("1.0", 59.9, dk.format(1)),
        ("0.7", 60.0, dk.format(_y("0,7", dil))),
        ("0.7", None, dk.format(_y("0,7", dil))),
    ):
        yazilan = _dilde(dil, PDFReportGenerator._sure_metni, {"duration": {"value": dakika}}, {}, saniye)
        assert yazilan == beklenen, (dakika, saniye)


def _dolu_seans(o):  # noqa: F811
    """Her sayısal hücresi ondalıklı bir seans: bobin koşusu + sıcaklık özeti, bobin ayarı, sensör konumu, ondalık süre parametresi."""
    sid = _seans(o, sure_sn=450.0, dakika=7, kosular=((1, 7.83, 25.5, 2.25),))
    kosu = o.db.get_session_coil_runs(sid)[0]["id"]
    o.db.add_sensor_run_summary(kosu, sample_count=3, temp_avg=36.54, temp_max=38.21)
    ayar = {"coil_id": 1, "frequency": 7.8, "duty": 25.5, "phase": 12.5, "duration_minutes": 1.5}
    o.db.set_session_parameter(sid, "baslatma_turu", "bobin", "")
    o.db.set_session_parameter(sid, "bobin_ayarlari", json.dumps([ayar, {**ayar, "coil_id": 2, "frequency": 9.25}]), "")
    o.db.set_session_parameter(sid, "duration", "7.5", "")
    o.db.sensor_konumu_ekle(sid, T0 + 1.0, serbest=False, sol_cm=0.75, on_cm=1.5, yukseklik_cm=12.25)
    return sid


@pytest.mark.parametrize("dil", DILLER)
def test_KRITIK_seans_raporunda_yanlis_ayracli_sayi_YOK(o, dil):  # noqa: F811
    sid = _dolu_seans(o)
    yol, story = _rapor(o, [sid], dil)
    metin = _pdf_metni(yol)
    assert not YANLIS_ONDALIK[dil].findall(metin), metin
    b = _iki_sutunlu(story, E[dil]["sure"])
    assert b[E[dil]["sure"]] == E[dil]["dk"].format(_y("7,5", dil))
    ayar = {"tr": "7,8–9,2 Hz · Duty %25,5 · 12,5° · 1,5 dk", "en": "7.8–9.2 Hz · Duty 25.5% · 12.5° · 1.5 min"}[dil]
    assert ayar in b.values(), b
    for beklenen in ("7,8–9,25 Hz", "7,83", "25,5", "2,25", "36,5", "38,2", "0,75 / 1,5 / 12,25"):
        assert _y(beklenen, dil) in metin, (beklenen, metin)


@pytest.mark.parametrize("dil", DILLER)
def test_KRITIK_hasta_raporunda_yanlis_ayracli_sayi_YOK(o, dil):  # noqa: F811
    _dolu_seans(o)
    _seans(o, sure_sn=45.0, dakika=0)
    yol, _ = _rapor(o, ["hasta"], dil, tur="hasta")
    metin = _pdf_metni(yol)
    assert not YANLIS_ONDALIK[dil].findall(metin), metin
    for beklenen in ("4,2 kg", "0,75", "3,5", "7,8–9,25"):
        assert _y(beklenen, dil) in metin, (beklenen, metin)


ANALIZLER = [
    {
        "module_id": "cell_scratch",
        "result_summary": "Kapanma %43.21 · 120 hücre",
        "result_detail": {"closure": {"closure_pct": 43.21, "mean_gap_um": 539.6}, "n_cells": 120},
    },
    {
        "module_id": "kidney_disease",
        "result_summary": "Böbrek hastalığı var %87.3",
        "confidence": 0.873,
        "result_detail": {"label": "ckd", "prob_pct": 87.3, "entered_values": {"sc": 1.25, "sg": 1.02}},
    },
    {"module_id": "landmark", "result_summary": "FGS 1/10 (Ağrı yok)", "result_detail": {"fgs_total": 0.5}},
]


def _analiz_metni(kayit) -> str:
    from pemf_backend.reports.ai_record_language import in_request_language
    from pemf_backend.reports.ai_report_items import analiz_pdf_ogeleri

    return json.dumps(analiz_pdf_ogeleri(in_request_language(kayit)), ensure_ascii=False)


@pytest.mark.parametrize("dil", DILLER)
@pytest.mark.parametrize("kayit", ANALIZLER, ids=lambda k: k["module_id"])
def test_KRITIK_analiz_raporunda_yanlis_ayracli_sayi_YOK(kayit, dil):
    metin = _dilde(dil, _analiz_metni, kayit)
    assert not YANLIS_ONDALIK[dil].findall(metin), metin
    beklenen = {
        "cell_scratch": ["43,21", "539,6"],
        "kidney_disease": ["87,3", "1,25", "1,02"],
        "landmark": ["0,5/10"],
    }[kayit["module_id"]]
    assert not [b for b in beklenen if _y(b, dil) not in metin], metin


def test_kayittaki_ozetin_yalniz_yuzdesi_cevrilir():
    """Kaydın kendisi değişmez; özetteki yüzde dışındaki nokta (sürüm, ad) olduğu gibi kalır."""
    from pemf_backend.reports.ai_report_items import _sonuc_ozeti

    kayit = {"result_summary": "Örnek 2.4 · Kapanma %43.21"}
    assert _dilde("tr", _sonuc_ozeti, kayit) == "Örnek 2.4 · Kapanma %43,21"
    assert _dilde("en", _sonuc_ozeti, kayit) == kayit["result_summary"] == "Örnek 2.4 · Kapanma %43.21"
    assert _dilde("tr", _sonuc_ozeti, {}) is None


def test_ingilizce_kapanma_ozeti_sayisiz_kayitta_kayittaki_metne_duser():
    from pemf_backend.reports.ai_record_language import in_request_language

    kayit = {**ANALIZLER[0], "result_detail": {"closure": {"closure_pct": None}, "n_cells": 120}}
    assert _dilde("en", in_request_language, kayit)["result_summary"] == kayit["result_summary"]
    for deger, yazilan in ((43.21, "43.21%"), (43.0, "43%")):
        kayit["result_detail"]["closure"]["closure_pct"] = deger
        assert f" {yazilan} " in f" {_dilde('en', in_request_language, kayit)['result_summary']} ", deger


@pytest.mark.parametrize("dil", DILLER)
def test_KARSIT_CSV_frekansi_noktali_KALIR(dil):
    from pemf_backend.session import coil_settings

    satir = {"frequency_hz": 50.0, "baslatma_turu": "bobin"}
    ayar = {"duty": 25.0, "phase": 0.0, "duration_minutes": 1.0}
    satir["bobin_ayarlari"] = json.dumps([{"coil_id": i, "frequency": f, **ayar} for i, f in ((1, 7.8), (2, 100.0))])
    assert _dilde(dil, coil_settings.satir_frekansi, satir) == "7.8–100"


# ── kaynak taraması ─────────────────────────────────────────────────────────────────────────────────────────────────────────

PAKET = kok() / "backend" / "server" / "src" / "pemf_backend"
#: `reports/` dışında, PDF'e giden sayı metnini üreten işlevler.
DIS_ISLEVLER = {
    "session/coil_settings.py": {"ozet_metni"},
    "cabin/sensor_pos.py": {"cm_metni", "konum_metni"},
    "ai/ai_gate_text.py": {"bobrek_degerleri", "_okunan_sayi"},
}
#: (dosya, işlev, ifade) → neden ondalık sayı yazmaz.
ISTISNALAR = {
    ("ai/ai_gate_text.py", "bobrek_degerleri", "str(v)"): "seçenek metni; sayı `_okunan_sayi`den geçer",
    ("ai_report_items.py", "_bant", "round(s, 1)"): "olasılık eşiği karşılaştırması; yazılmaz",
    ("ai_report_items.py", "_gizli_mi", "str(anahtar)"): "alan adı",
    ("ai_report_items.py", "_metne_cevir", "str(k)"): "alan adı",
    ("ai_report_items.py", "analiz_pdf_ogeleri", "str(anahtar)"): "alan adı",
    ("ai_report_items.py", "owner_module_name", "str(kayit.get('module_id'))"): "modül kimliği",
    ("ai_report_items.py", "_etkileyen_belirtiler", "str(f['feature'])"): "model girdisinin adı",
    ("ai_report_items.py", "uyari_satirlari", "str(u)"): "uyarı metni",
    ("ai_report_items.py", "turkce_deger", "str(v if v is not None else '')"): "metin değeri; sayı `_metne_cevir`de `_sayi`den geçer",
    ("ai_report_items.py", "_tarih", "str(v or '')"): "ISO tarih",
    ("ai_report_items.py", "_painless_unverified_score", "str(kayit.get('result_summary') or '')"): "kayıttaki özet metni",
    ("ai_report_items.py", "_sonuc_ozeti", "str(ozet or '')"): "kayıttaki özet metni",
    ("pdf_report_generator.py", "", "str(kaynak_kokunu_bul(__file__))"): "dosya yolu",
    ("pdf_report_generator.py", "_esc", "str(text)"): "yazdırılacak hazır metin",
    ("pdf_report_generator.py", "_tarih_metni", "str(deger or '')"): "ISO tarih",
    ("pdf_report_generator.py", "_kayitli_sayi", "str(deger)"): "kayıttaki metin sayıya ÇEVRİLİRKEN; yazılmaz",
    ("pdf_report_generator.py", "_sayi_yazimi", "repr(sayi)"): "kaydın kaç ondalığı olduğunu saymak için; yazılmaz",
    ("pdf_report_generator.py", "_fmt_num", "str(v)"): "sayı olmayan metin aynen",
    ("pdf_report_generator.py", "generate_xai_report", "str(g)"): "görüntü yolu",
    ("pdf_report_generator.py", "generate_xai_report", "str(satir)"): "hazır satır metni",
    ("pdf_report_generator.py", "_sure_dakikasi", "str(duration)"): "kayıttaki metin sayıya ÇEVRİLİRKEN; yazılmaz",
    ("pdf_report_generator.py", "_add_report_info", "str(session_count)"): "seans adedi (tam sayı)",
    ("pdf_report_generator.py", "_add_patient_statistics", "str(total_sessions)"): "seans adedi (tam sayı)",
    ("pdf_report_generator.py", "_build_coil_runs_table", "str(r.get('coil_id', '-'))"): "bobin numarası (tam sayı)",
    ("pdf_report_generator.py", "_session_info_rows", "map(str, tur_irk)"): "tür ve ırk adı",
    ("pdf_report_generator.py", "_add_patient_header", "str(patient_name or '')"): "hasta adı",
}  # fmt: skip

_SAYI_BICIMI = re.compile(r"[eEfFgGn%]$")
_SABLON = re.compile(r"\{[^{}]*:[^{}]*[eEfFgGn%]\}")
_YUZDE_SABLONU = re.compile(r"%[-+ #0]*\d*(?:\.\d+)?[eEfFgG]")


def _cagri_ciplak_mi(n: ast.Call) -> bool:
    f = n.func
    if isinstance(f, ast.Attribute):
        return f.attr == "format"
    if not isinstance(f, ast.Name):
        return False
    if f.id == "map":
        return isinstance(n.args[0], ast.Name) and n.args[0].id in ("str", "repr", "round")
    if f.id == "str" and n.args:  # adet ve tam sayının ondalığı yoktur
        a = n.args[0]
        return not (isinstance(a, ast.Call) and isinstance(a.func, ast.Name) and a.func.id in ("len", "int"))
    return f.id in ("round", "repr", "format")


def _gunluk_mu(n: ast.AST) -> bool:
    """`self.logger.info(…)`: günlük iletisi okuyucuya görünmez."""
    hedef = n.func.value if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) else None
    return getattr(hedef, "attr", getattr(hedef, "id", "")) in ("logger", "_log")


def ciplak_bicimler(kaynak: str, islevler: set[str] | None = None) -> set[tuple[str, str]]:
    """Kaynakta dile bakmadan sayı yazan yerler → {(işlev, ifade)}. `islevler` verilirse yalnız onların içi."""
    bulunan: set[tuple[str, str]] = set()

    def gez(n: ast.AST, islev: str) -> None:
        if _gunluk_mu(n) or (isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant)):  # günlük / belge metni
            return
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
            islev = n.name if islevler is None or islev not in islevler else islev
        ciplak = (
            (isinstance(n, ast.Call) and _cagri_ciplak_mi(n))
            or (isinstance(n, ast.Constant) and isinstance(n.value, str) and bool(_SABLON.search(n.value)))
            or (
                isinstance(n, ast.BinOp)
                and isinstance(n.op, ast.Mod)
                and isinstance(n.left, ast.Constant)
                and bool(_YUZDE_SABLONU.search(str(n.left.value)))
            )
        )
        if isinstance(n, ast.FormattedValue) and n.format_spec is not None:
            parcalar = [p.value for p in n.format_spec.values if isinstance(p, ast.Constant)]
            ciplak = bool(parcalar and _SAYI_BICIMI.search(parcalar[-1]))
        if ciplak and (islevler is None or islev in islevler):
            ifade = ast.unparse(n)
            if isinstance(n, ast.FormattedValue) and ifade.startswith("f"):  # 3.10 `f'{x:.1f}'`, 3.11 `{x:.1f}` yazar
                ifade = ifade[2:-1]
            bulunan.add((islev, ifade))
        for c in ast.iter_child_nodes(n):
            gez(c, islev)

    gez(ast.parse(kaynak), "")
    return bulunan


def _taranan() -> list[tuple[str, str, set[str] | None]]:
    ic = [(p.name, p.read_text(encoding="utf-8"), None) for p in sorted((PAKET / "reports").glob("*.py"))]
    return ic + [(d, (PAKET / d).read_text(encoding="utf-8"), i) for d, i in DIS_ISLEVLER.items()]


def test_KRITIK_PDF_kaynaginda_ciplak_sayi_bicimi_YOK():
    bulunan = {(d, *b) for d, kaynak, islevler in _taranan() for b in ciplak_bicimler(kaynak, islevler)}
    yeni, bayat = sorted(bulunan - set(ISTISNALAR)), sorted(set(ISTISNALAR) - bulunan)
    assert not yeni, f"sayı `ceviri.sayi_metni` / `kisa_sayi_metni`den geçmiyor (Türkçede nokta yazar): {yeni}"
    assert not bayat, f"karşılığı kalmayan istisna: {bayat}"


def test_KARSIT_dis_islevlerin_hepsi_kaynakta_VAR():
    for dosya, kaynak, islevler in _taranan():
        adlar = {n.name for n in ast.walk(ast.parse(kaynak)) if isinstance(n, ast.FunctionDef)}
        assert not (islevler or set()) - adlar, f"{dosya}: taranacak işlev yok (ad değişti mi?)"


@pytest.mark.parametrize(
    "ifade",
    [
        'f"{x:.1f}"',
        'f"{x:.{b}f}"',
        'f"{x:g}"',
        'f"{x:.0%}"',
        '"{:.1f}".format(x)',
        'fmt.format(x)',
        '_fmt_num(x, "{:.0f}")',
        '"%.1f dk" % x',
        'format(x, ".1f")',
        "round(x, 1)",
        "repr(x)",
        "str(x)",
        '" / ".join(map(str, xs))',
    ],
)
def test_KARSIT_tarama_her_ciplak_bicimi_YAKALAR(ifade):
    assert ciplak_bicimler(f"def f(x):\n    return {ifade}\n"), ifade
    assert ciplak_bicimler(f"def f(x):\n    def g():\n        return {ifade}\n    return g\n", {"f"}), "iç işlev"
    assert not ciplak_bicimler(f"def f(x):\n    return {ifade}\n", {"baska"})


def test_KARSIT_tarama_dogru_kullanimi_ve_gunlugu_SAYMAZ():
    temiz = textwrap.dedent('''
        def f(self, x, an):
            """Eskiden `{:.0f}` yazıyordu."""
            self.logger.info(f"{x:.1f} sn", str(x))
            gun = an.strftime(f"%d{x}%m") + f"{x:>5}" + f"{x}"
            return ceviri.sayi_metni(x, 1) + str(len(x)) + str(int(x)) + gun
    ''')
    assert not ciplak_bicimler(temiz)


def test_KARSIT_urun_kaynagina_geri_konan_nokta_YAKALANIR():
    ad = "pdf_report_generator.py"
    kaynak = (PAKET / "reports" / ad).read_text(encoding="utf-8")
    dogru = "ceviri.kisa_sayi_metni(avg_duration, 1)"
    assert kaynak.count(dogru) == 1, "aparat: ortalama süre satırı bulunamadı"
    bozuk = ciplak_bicimler(kaynak.replace(dogru, 'f"{avg_duration:.1f}"'))
    assert [b for b in bozuk if (ad, *b) not in ISTISNALAR] == [("_sure_ozeti", "{avg_duration:.1f}")]
