# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""CY1 a (istem 70 · Y345-2) — gerçek-model testinin AYRI ZAMAN SINIRI: asılan iş SÜİTİ değil YALNIZ o testi kırmızı yapar.

ÖLÇÜLEN (istem 66 CT3, GitHub run 46104950664): `test_scratch_real_model.py::test_KRITIK_gercek_model_referans_TOLERANSLI`
gw1'de 05:17:09'da başladı, 36 dk bitmedi (önceki turlar 112–113 sn) → backend işi 120 dk sınırında İPTAL, junit / kapsam YOK, biten
13 001 testin sonucu da kayboldu. Yeni bağımlılık yok (pytest-timeout kurulu değil): iş bir iş parçacığında koşar, `join(sınır)`;
süre aşılırsa test `pytest.fail` ile KIRMIZI ve iletide TÜM iş parçacıklarının yığını + bellek + ağır-import kilidinin sahibi
(sonraki asılmada kök neden günlükte görünsün). Test ATLANMAZ, beklenen değer gevşemez, iş süresi değişmez.

2.4.5: gerçek model hesabı TAZE bir süreçte koşar (`time_limit.taze_surecte`), sınırda süreç ÖLDÜRÜLÜR. 21–29 Aralık 2026'da bakılan 16
koşunun 6'sında aynı hesap uzun yaşayan işçide 600 sn'yi aştı; öldürülemeyen iş parçacıkları aynı işçideki süre testleriyle yarıştı.
"""

from __future__ import annotations

import ast
import os
import re
import subprocess
import sys
import textwrap
import threading
import time

import psutil
import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok, suit_dosyasi, time_limit

KOK = kok()
GERCEK_MODEL_TESTI = suit_dosyasi("test_scratch_real_model.py")
CPN_HARITA_TESTI = suit_dosyasi("test_xai_cell_score_target_cam_AI1_X5.py")


def _bekleyen_is(ev: threading.Event):
    def _asili_kalan_is_CY1a():
        ev.wait(30)  # mutant (join'de sınır yok) 30 sn sonra döner → test yine KIRMIZI (süre denetimi)
        return "bitti"

    return _asili_kalan_is_CY1a


def test_KRITIK_sure_asilinca_YALNIZ_o_test_KIRMIZI_ve_yigin_basilir():
    ev = threading.Event()
    bas = time.monotonic()
    try:
        with pytest.raises(pytest.fail.Exception) as hata:
            time_limit.sure_sinirli(_bekleyen_is(ev), sinir_sn=0.5, ad="CY1a-sinama")
        gecen = time.monotonic() - bas
    finally:
        ev.set()
    ileti = str(hata.value)
    assert gecen < 10, f"süre sınırı uygulanmadı: {gecen:.1f} sn beklendi (sınır 0,5 sn)"
    assert "CY1a-sinama" in ileti and "0.5" in ileti, ileti[:400]
    # yığın dökümü: asılan işin KENDİ çerçevesi iletide (kök neden görünür olmalı)
    assert "_asili_kalan_is_CY1a" in ileti, f"asılan iş parçacığının yığını iletide yok:\n{ileti[:1500]}"
    assert "heavy_import" in ileti and "bellek" in ileti, f"kilit / bellek tanısı iletide yok:\n{ileti[:1500]}"
    # CH3 (S-CH2.2): asılan iş dönüyor mu / kilitli mi — OS iş parçacığı CPU penceresi iletide
    assert "iş parçacığı CPU" in ileti and "dönen" in ileti, f"iş parçacığı CPU tanısı iletide yok:\n{ileti[:1500]}"


def test_KRITIK_tani_DONEN_is_parcacigini_gosterir_BEKLEYENI_gostermez():
    """CH3 (istem 99 · S-CH2.2): CPU yakan (meşgul bekleme / hesap) iş parçacığı "dönen" listesinde, olayda bekleyen YOK — asılmanın
    türü (yerli havuzda dönme ↔ kilitlenme) günlükten okunur."""
    dur, bekle = threading.Event(), threading.Event()
    kimlik: dict = {}

    def _donen():
        kimlik["donen"] = threading.get_native_id()
        while not dur.is_set():
            pass

    def _bekleyen():
        kimlik["bekleyen"] = threading.get_native_id()
        bekle.wait(30)

    iplikler = [threading.Thread(target=_donen, daemon=True), threading.Thread(target=_bekleyen, daemon=True)]
    try:
        for t in iplikler:
            t.start()
        while len(kimlik) < 2:
            time.sleep(0.01)
        satir = time_limit._is_parcacigi_cpu(pencere=1.0)
    finally:
        dur.set()
        bekle.set()
        for t in iplikler:
            t.join(5)
    donen = {int(k) for k, _d in re.findall(r"\((\d+), ([\d.]+)\)", satir)}
    assert kimlik["donen"] in donen, f"CPU yakan iş parçacığı 'dönen' listesinde yok: {satir}"
    assert kimlik["bekleyen"] not in donen, f"bekleyen iş parçacığı 'dönen' sayıldı: {satir}"


def test_KARSIT_zamaninda_biten_isin_DEGERI_doner_ve_HATASI_aynen_yukselir():
    assert time_limit.sure_sinirli(lambda: 41 + 1, sinir_sn=30, ad="hizli") == 42

    class _Ozgun(RuntimeError):
        pass

    def _patlayan():
        raise _Ozgun("model yüklenemedi")

    with pytest.raises(_Ozgun, match="model yüklenemedi"):
        time_limit.sure_sinirli(_patlayan, sinir_sn=30, ad="patlayan")


def test_KRITIK_tani_ISLEMCI_sayfa_hatasi_ve_calisma_kumesi_SINIRINI_soyler():
    """2.4.5: yavaş koşuda neyin farklı olduğu günlükten okunsun: işlemci türü, belleği geri okuma sayısı, Windows'un RAM payı sınırı."""
    tani = time_limit._tani()
    assert re.search(r"sayfa hatası: toplam \d+ · pencerede \d+", tani), tani
    if sys.platform != "win32":
        assert "işlemci: okunamadı" in tani and "çalışma kümesi sınırı: okunamadı" in tani
        return
    assert int(re.search(r"sayfa hatası: toplam (\d+)", tani)[1]) > 0, tani
    assert re.search(r"işlemci: \S.+ · \d+ mantıksal çekirdek", tani), tani
    alt, ust = map(float, re.search(r"en az ([\d.]+) MiB · en çok ([\d.]+) MiB \((?:KESİN|esnek)\)", tani).groups())
    assert (alt, ust) == tuple(b / 2**20 if b % 2**20 == 0 else round(b / 2**20, 1) for b in _windows_siniri())


def _windows_siniri() -> tuple[int, int]:
    """Bağımsız okuma: aynı sınırı `GetProcessWorkingSetSize` (eski çağrı) verir."""
    import ctypes

    k = ctypes.WinDLL("kernel32")
    k.GetCurrentProcess.restype = ctypes.c_void_p
    alt, ust = ctypes.c_size_t(), ctypes.c_size_t()
    assert k.GetProcessWorkingSetSize(ctypes.c_void_p(k.GetCurrentProcess()), ctypes.byref(alt), ctypes.byref(ust))
    return alt.value, ust.value


# ── TAZE SÜREÇ ──────────────────────────────────────────────────────────────────────────────────────────────────────
class _KendiHatasi(Exception):
    pass


def _is_deger():
    return os.getpid(), {"dizi": b"x" * 3_000_000}


def _is_hata():
    raise ValueError("model yüklenemedi")


def _is_kendi_hatasi():
    raise _KendiHatasi("yalnız bu dosyada tanımlı tür")


def _is_atla():
    capraz.atla("ağırlık yok")


def _pid_yaz():
    with open(os.environ["TAZE_SUREC_PID"], "w", encoding="utf-8") as f:
        f.write(str(os.getpid()))


def _is_donen():
    _pid_yaz()
    while True:
        pass


def _is_sonucsuz_olen():
    print("son söz", flush=True)
    os._exit(7)


@pytest.fixture
def pid_dosyasi(tmp_path, monkeypatch):
    monkeypatch.setenv("TAZE_SUREC_PID", str(tmp_path / "pid"))
    return tmp_path / "pid"


def test_KRITIK_taze_surec_BASKA_surecte_kosar_degeri_ve_hatayi_tasir():
    pid, deger = time_limit.taze_surecte(_is_deger, sinir_sn=60, ad="deger")
    assert pid != os.getpid() and len(deger["dizi"]) == 3_000_000
    with pytest.raises(ValueError, match="model yüklenemedi") as hata:
        time_limit.taze_surecte(_is_hata, sinir_sn=60, ad="hata")
    assert "_is_hata" in "".join(hata.value.__notes__), "alt süreçteki yığın kayboldu"
    with pytest.raises(RuntimeError, match="_KendiHatasi: yalnız bu dosyada"):
        time_limit.taze_surecte(_is_kendi_hatasi, sinir_sn=60, ad="kendi türü")
    with pytest.raises((pytest.skip.Exception, pytest.fail.Exception), match="ağırlık yok"):
        time_limit.taze_surecte(_is_atla, sinir_sn=60, ad="atla")


@pytest.mark.parametrize(("zorunlu", "beklenen"), [("1", pytest.fail.Exception), ("0", pytest.skip.Exception)])
def test_KRITIK_ZORUNLU_kipte_alt_surecteki_atlama_DUSER(monkeypatch, zorunlu, beklenen):
    """Alt süreç ortamı devralır: eser zorunluyken oradaki `capraz.atla` düşer, ana süreç onu atlamaya çevirmez."""
    monkeypatch.setenv("PEMF_CAPRAZ_KAYNAK_ZORUNLU", zorunlu)
    with pytest.raises(beklenen, match="ağırlık yok"):
        time_limit.taze_surecte(_is_atla, sinir_sn=60, ad="atla")


def test_KRITIK_sinir_asilinca_surec_OLDURULUR_ve_tani_ALT_SURECTEN_gelir(pid_dosyasi):
    with pytest.raises(pytest.fail.Exception) as hata:
        time_limit.taze_surecte(_is_donen, sinir_sn=1, ad="dönen iş")
    ileti = str(hata.value)
    assert "ZAMAN SINIRI AŞILDI — dönen iş" in ileti and "_is_donen" in ileti, ileti[:1500]
    assert "çalışma kümesi sınırı" in ileti and "işlemci:" in ileti, ileti[:1500]
    assert not psutil.pid_exists(int(pid_dosyasi.read_text(encoding="utf-8"))), (
        "süreç yaşıyor: işlemciyi harcamayı sürdürür"
    )


def test_KRITIK_yanit_VERMEYEN_surec_disaridan_olculur_ve_OLDURULUR(pid_dosyasi):
    """Alt süreç kendi sınırını uygulayamazsa (yerli kod yorumlayıcıyı kilitlerse) ana süreç bekleyip öldürür."""
    bas = time.monotonic()
    with pytest.raises(pytest.fail.Exception) as hata:
        time_limit.taze_surecte(_is_donen, sinir_sn=600, ad="kilitli iş", acilis_payi_sn=-592)
    ileti = str(hata.value)
    assert "yanıt vermedi, öldürüldü" in ileti and "bellek: süreç rss" in ileti and "dönen (" in ileti, ileti[:1500]
    assert time.monotonic() - bas < 60
    assert not psutil.pid_exists(int(pid_dosyasi.read_text(encoding="utf-8")))


def test_KRITIK_sonuc_yazmadan_olen_surec_KIRMIZI_ve_cikti_iletide():
    with pytest.raises(pytest.fail.Exception, match=r"çıkış kodu 7") as hata:
        time_limit.taze_surecte(_is_sonucsuz_olen, sinir_sn=60, ad="ölen iş")
    assert "son söz" in str(hata.value)


def test_ic_islev_taze_surecte_REDDEDILIR():
    with pytest.raises(AssertionError, match="modül düzeyi"):
        time_limit.taze_surecte(lambda: 1, sinir_sn=1, ad="iç işlev")


@pytest.mark.parametrize("isci", [[], ["-n", "1"]], ids=["seri", "xdist"])
def test_KRITIK_alt_surecin_KAPSAMI_kosunun_verisine_girer(tmp_path, isci):
    """Hesap alt sürece taşınınca kapsam kaybolursa paket tabanı ve değişen satır kapısı yanlış kırmızı olur."""
    capraz.paket_yoksa_atla("pytest_cov")
    capraz.paket_yoksa_atla("xdist")
    import coverage

    (tmp_path / "urun.py").write_text(
        "def hesap():\n    x = 1\n    return x\n\n\ndef kosmayan():\n    return 2\n", encoding="utf-8"
    )
    (tmp_path / "test_u.py").write_text(
        textwrap.dedent("""\
            import urun
            from pemf_testkit import time_limit


            def _is():
                return urun.hesap()


            def test_u():
                assert time_limit.taze_surecte(_is, sinir_sn=60, ad="kapsam") == 1
            """),
        encoding="utf-8",
    )
    (tmp_path / "pytest.ini").write_text("[pytest]\n", encoding="utf-8")
    veri = tmp_path / "olcum.dat"
    ortam = {k: v for k, v in os.environ.items() if not k.startswith(("PYTEST_", "COV_"))}
    ortam.update(COVERAGE_FILE=str(veri), PYTHONPATH=os.pathsep.join([str(tmp_path), *sys.path]))
    komut = [
        sys.executable,
        "-c",
        f"import sys; sys.path[:0] = {[str(tmp_path), *sys.path]!r}; import pytest; sys.exit(pytest.main())",
    ]
    r = subprocess.run(
        [*komut, "-q", "-p", "no:cacheprovider", "--cov=urun", "--cov-report=", *isci, "test_u.py"],
        cwd=tmp_path, env=ortam, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180,
    )  # fmt: skip
    assert r.returncode == 0, r.stdout[-2000:] + r.stderr[-2000:]
    olculen = coverage.CoverageData(str(veri))
    olculen.read()
    dosya = next((d for d in olculen.measured_files() if d.endswith("urun.py")), None)
    satirlar = set(olculen.lines(dosya) or []) if dosya else set()
    assert {2, 3} <= satirlar and 7 not in satirlar, f"alt süreçte koşan satırlar kayıp: {satirlar}"


@pytest.mark.parametrize(
    ("yol", "fikstur_adi", "icerik"),
    [
        (GERCEK_MODEL_TESTI, "sonuclar", ("m.isit()", "m.scratch_analiz(")),
        (CPN_HARITA_TESTI, "cpn", (".predict(", "m.hucre_cam_haritasi(", "m._xai_cpn_bellekte(")),
    ],
    ids=["scratch", "cpn-haritalari"],
)
def test_YAPISAL_gercek_model_fiksturu_TAZE_SURECTEN_gecer_ve_sinir_ISIN_SURESINE_sigar(yol, fikstur_adi, icerik):
    agac = ast.parse(yol.read_text(encoding="utf-8"))
    islevler = {n.name: n for n in agac.body if isinstance(n, ast.FunctionDef)}
    fikstur = islevler[fikstur_adi]
    donusler = [n for n in ast.walk(fikstur) if isinstance(n, ast.Return)]
    assert (
        len(donusler) == 1
        and donusler[0] in fikstur.body
        and isinstance(donusler[0].value, ast.Call)
        and ast.unparse(donusler[0].value.func) == "time_limit.taze_surecte"
    ), "gerçek-model fikstürü SONUCU time_limit.taze_surecte'den almıyor — asılırsa backend işi 120 dk'da İPTAL olur"
    govde = ast.unparse(islevler[donusler[0].value.args[0].id])
    assert all(c in govde for c in icerik), "sınırlı iş model yüklemesini + hesabın tamamını içermiyor"
    # model yükleme + hesap fikstürün ya da testlerin GÖVDESİNDE değil, sınırlı işin içinde (yoksa sınır kör)
    disarida = [
        ad
        for ad, n in islevler.items()
        if ad != donusler[0].value.args[0].id
        and (ad == fikstur_adi or fikstur_adi in {a.arg for a in n.args.args})
        and any(c in ast.unparse(n) for c in icerik)
    ]
    assert not disarida, f"model işi sınırın DIŞINDA çağrılıyor: {disarida}"
    sinir = next(
        n.value.value
        for n in ast.walk(agac)
        if isinstance(n, ast.Assign) and any(getattr(t, "id", "") == "GERCEK_MODEL_SURE_SINIRI_SN" for t in n.targets)
    )
    # GitHub'da normal 112–113 sn (CT3) · yerel 42–60 sn (CY1). Sınır ≥ 4× normal (yavaş koşucuda sahte kırmızı yok) ve
    # ≤ 15 dk (asılınca backend işi tam kipte ~73 dk test + ~10 dk kurulum + sınır < 120 dk iş süresi).
    assert 450 <= sinir <= 900, f"süre sınırı {sinir} sn — 450…900 aralığında olmalı"
