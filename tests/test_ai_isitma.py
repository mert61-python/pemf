# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""AI ISITMA — ses hattının JIT maliyeti açılışta, arka planda ödenir (2026-08-12).

ARIZA: kedi-sesi analizi diğer modellerden belirgin şekilde geç sonuç veriyordu; peş peşe
analiz başlatıldığında istemci zaman aşımına düşüyordu (bkz. `test_ai_zaman_asimi.py`).

ÖLÇÜM (temiz süreç, adım adım — sebep MODEL DEĞİL, librosa/numba katmanı):
    librosa.load (ilk)              36,7 sn   ← baskın maliyet
    librosa.effects.trim (ilk)       6,5 sn
    imageio_ffmpeg yol çözümü        3,0 sn
    mel + delta + power_to_db        0,03 sn
    ONNX yükle + çalıştır            0,17 sn
Kıyas (aynı koşullar): böbrek CT **0,6 sn** (model 42,7 MB), böbrek hastalığı 1,7 sn,
ses 4,5 sn (model 14,1 MB). CT'nin modeli 3 kat BÜYÜK ama 7 kat HIZLI → maliyet modelde
değil, ses hattının numba-JIT ön-işlemesinde. Ses, JIT kullanan TEK model.

ÇÖZÜMÜN ÖLÇÜLEN ETKİSİ (kullanıcının gördüğü ilk analiz süresi):
                          ısıtma YOK   ısıtma VAR
    yeni kurulum            38,2 sn      0,28 sn
    sonraki açılışlar        4,7 sn      0,27 sn

Kilitlenen değişmezler:
  1) Isıtma açılış akışında ÇAĞRILIR (unutulursa maliyet yine kullanıcıya biner).
  2) Açılışı BLOKLAMAZ (ayrı thread) ve hata hâlinde servisi DÜŞÜRMEZ — ısıtma bir
     optimizasyondur, tıbbi işlevin ön koşulu değildir.
  3) Isıtma, modelin KENDİ ön-işleme fonksiyonunu çağırır. Ayrı bir kopya yazılırsa
     ısıtılan yol ile çıkarım yolu ayrışır ve ısıtma sessizce işe yaramaz hâle gelir.
  4) Bayrakla kapatılabilir (`PEMF_AI_WARMUP=0`) — düşük çekirdekli sahada kapatmak
     istenebilir; kapatma yolu kaybolmamalı.

⚠️ KOD KORUMASI DOĞRULANDI: üretim paketinde `pemf_ai` düz `.py` DEĞİL, Cython `.pyd`'dir
(`inference_cat_sound.cp310-win_amd64.pyd`). Isıtmanın kullandığı `audio_to_mel_image`
paketin `__init__.py`sinde re-export EDİLMEZ — alt-modülden alınır. Bu yüzden yayınlanan
paketin KENDİ `.pyd`'si doğrudan yüklenip sembolün var ve çağrılabilir olduğu ölçüldü
(2026-08-12). Varsayılmadı: derleme sembolü düşürseydi ısıtma sessizce "atlandı" loglayıp
hiçbir işe yaramazdı.

TEŞHİS KOLAYLIĞI: ısıtma bitince `AI ısıtma tamam (ses ön-işleme): X sn` loglanır. Bir
kurulumda bu satır her açılışta ~38 sn gösteriyorsa numba disk önbelleği YAZILAMIYOR
demektir (beklenen: ilk açılışta ~38 sn, sonrakilerde ~4 sn).
"""

import ast
import inspect
import textwrap

import pytest

from pemf_testkit import kok

KOK = kok()


@pytest.fixture(scope="module")
def bs():
    import pemf_backend.backend_service as backend_service

    return backend_service


def test_KRITIK_suitte_isitma_KAPALI_thread_KURULMAZ(bs, monkeypatch):
    """D0Ö.10 (B-10.105): conftest `PEMF_AI_WARMUP=0`'ı ZORLA verir (dış kabuk 1 verse de) → süitte
    ai-warmup daemon'ı kurulmaz. Bu test ortamı DEĞİŞTİRMEZ: conftest'in bıraktığı değerle koşar."""
    import logging
    import os
    import threading as _t

    kurulan = []

    class _KayitThread(_t.Thread):
        def start(self):
            kurulan.append(self.name)

    monkeypatch.setattr(_t, "Thread", _KayitThread)
    bs._start_ai_warmup_safe(logging.getLogger("test_ai_isitma"))
    assert kurulan == [], (
        f"süit ortamında ai-warmup thread'i KURULDU: {kurulan} (PEMF_AI_WARMUP={os.environ.get('PEMF_AI_WARMUP')!r})"
    )


def test_KRITIK_acilista_CAGRILIYOR(bs):
    """Çağrılmazsa maliyet yine ilk analize biner — düzeltme sessizce ölür."""
    src = inspect.getsource(bs)
    assert "_start_ai_warmup_safe(logger)" in src, (
        "AI isitma acilis akisinda CAGRILMIYOR — ses analizi yine 38 sn'ye kadar bekletir"
    )


def test_KRITIK_acilisi_BLOKLAMAZ(bs, monkeypatch):
    """Isıtma ~38 sn sürebilir; `main()` bunu beklerse backend O KADAR geç açılır."""
    import threading as _t

    baslatilan = {}

    class _SahteThread:
        def __init__(self, target=None, name=None, daemon=None, **kw):
            baslatilan["daemon"] = daemon
            baslatilan["name"] = name

        def start(self):
            baslatilan["start"] = True

    monkeypatch.setattr(_t, "Thread", _SahteThread)
    monkeypatch.delenv("PEMF_AI_WARMUP", raising=False)

    import logging

    bs._start_ai_warmup_safe(logging.getLogger("t"))
    assert baslatilan.get("start"), "isitma ARKA PLANDA baslatilmadi (acilis bloklanir)"
    assert baslatilan.get("daemon") is True, "thread daemon degil — yarim kalan isitma KAPANISI GECIKTIRIR"


def test_KRITIK_bayrakla_KAPATILABILIR(bs, monkeypatch):
    """Düşük çekirdekli sahada kapatma yolu bulunmalı."""
    import logging
    import threading as _t

    cagrildi = {}
    monkeypatch.setenv("PEMF_AI_WARMUP", "0")
    monkeypatch.setattr(_t, "Thread", lambda **kw: cagrildi.setdefault("thread", True) and None)
    bs._start_ai_warmup_safe(logging.getLogger("t"))
    assert "thread" not in cagrildi, "PEMF_AI_WARMUP=0 iken bile isitma baslatildi"


def test_KRITIK_MODELIN_KENDI_on_islemesini_cagirir(bs):
    """⚠️ Isıtma ayrı bir kopya ön-işleme yazarsa, ısıtılan kod yolu ile çıkarımda
    kullanılan yol AYRIŞIR: librosa'nın gerçekten çağrılan fonksiyonları derlenmemiş kalır
    ve ısıtma sessizce hiçbir işe yaramaz. Tek kaynak `audio_to_mel_image` olmalı."""
    src = textwrap.dedent(inspect.getsource(bs._start_ai_warmup_safe))

    # ⚠️ `"audio_to_mel_image" in src` YETMEZ: mutasyon turunda ÇAĞRI kendi librosa kopyasıyla
    # değiştirildi ama `from ... import audio_to_mel_image` satırı kaldığı için dize eşleşmesi
    # testi GEÇTİ. İddia ÇAĞRININ KENDİSİNE bağlanmalı (aynı tuzağa `test_ai_zaman_asimi` ve
    # `test_hotspot_autostart` SSID testinde de düşülmüştü).
    #
    # INC-D-35 (R243 D:G2a2, Y616): SHP-15 (D:G2a) çağrıyı A9 kilit sarmalayıcısına aldı —
    # `_a9_kilidinde(_ses.audio_to_mel_image, yol, logger=…)`. Bu da modelin KENDİ ön-işlemesinin
    # ÇAĞRISIDIR, ama YALNIZ şu ikisi birlikte doğruysa: (1) sarmalayıcının İLK konumsal argümanı
    # `audio_to_mel_image`'ın kendisi (başka işlev / kopya / ikinci argüman SAYILMAZ); (2) sarmalayıcı
    # ilk parametresini her dönüş yolunda gerçekten ÇAĞIRIR (çağırmayan sarmalayıcı = çağrı yok) ve hiçbir yol return'süz
    # bitmez (INC-D-36: açık return'ler + düşüş denetimi birlikte).
    def _ad(dugum):
        return dugum.id if isinstance(dugum, ast.Name) else getattr(dugum, "attr", "")

    agac = ast.parse(src)
    cagri_dugumleri = [n for n in ast.walk(agac) if isinstance(n, ast.Call)]
    cagrilar = {_ad(n.func) for n in cagri_dugumleri}
    dogrudan = "audio_to_mel_image" in cagrilar
    kilit_sarmalayicisinda = any(
        _ad(n.func) == "_a9_kilidinde" and n.args and _ad(n.args[0]) == "audio_to_mel_image" for n in cagri_dugumleri
    )
    assert dogrudan or kilit_sarmalayicisinda, (
        "isitma modelin KENDI on-islemesini CAGIRMIYOR (yalniz import etmis olabilir) — "
        f"isitilan yol cikarim yoluyla ayrisir; bulunan cagrilar: {sorted(cagrilar)}"
    )
    if kilit_sarmalayicisinda:
        sarmalayici = ast.parse(textwrap.dedent(inspect.getsource(bs._a9_kilidinde))).body[0]
        islev_param = sarmalayici.args.args[0].arg
        donusler = [n for n in ast.walk(sarmalayici) if isinstance(n, ast.Return)]
        assert donusler and all(isinstance(r.value, ast.Call) and _ad(r.value.func) == islev_param for r in donusler), (
            f"_a9_kilidinde ilk parametresini ({islev_param}) her donus yolunda CAGIRMIYOR — "
            "sarmalayiciya verilen audio_to_mel_image hic kosmayabilir (isitma sessizce bos)"
        )

        # INC-D-36 (erken inceleme D:G2a2): açık `return`'lerin hepsi çağırsa da gövde return'SÜZ bitebilir (ör. `try: pass`) →
        # o yol işlevi hiç çağırmadan döner. Gövdenin HER yolu `return <param>(…)` ile bitmeli (If: iki kol · Try: gövde + her
        # yakalayıcı — `finally` dönmez · With: gövde); başka bir son deyim = düşüş.
        def _hep_cagirarak_biter(govde) -> bool:
            if not govde:
                return False
            son = govde[-1]
            if isinstance(son, ast.Return):
                return isinstance(son.value, ast.Call) and _ad(son.value.func) == islev_param
            if isinstance(son, ast.If):
                return _hep_cagirarak_biter(son.body) and _hep_cagirarak_biter(son.orelse)
            if isinstance(son, ast.Try):
                return _hep_cagirarak_biter(son.body) and all(_hep_cagirarak_biter(h.body) for h in son.handlers)
            if isinstance(son, ast.With):
                return _hep_cagirarak_biter(son.body)
            return False

        assert _hep_cagirarak_biter(sarmalayici.body), (
            f"_a9_kilidinde return'suz bitebiliyor — o yolda {islev_param} HIC CAGRILMAZ (isitma sessizce bos)"
        )
    # Uç de aynı fonksiyonu kullanmalı; biri değişip diğeri kalırsa kapı burada kırılır.
    router = (KOK / "backend/ai/src/pemf_ai" / "inference_cat_sound" / "inference_cat_sound.py").read_text(
        encoding="utf-8"
    )
    assert "def audio_to_mel_image" in router, (
        "audio_to_mel_image kayboldu/yeniden adlandirildi — isitma da guncellenmeli"
    )


def test_KRITIK_HATA_servisi_DUSURMEZ(bs, monkeypatch):
    """Isıtma bir optimizasyondur; librosa/model yoksa servis normal açılmaya devam etmeli.

    ⚠️ D0Ö.10 (B-10.105): eskiden GERÇEK bir daemon thread başlatılıp BEKLENMİYORDU ("bitmesini bekle"
    diyen yorum yanlıştı). İş gövdesindeki istisna yalnız `PytestUnhandledThreadExceptionWarning` olarak
    kalıyordu — `_calistir`'in except gövdesine `raise` eklense bile test YEŞİL — ve ağır ses-hattı
    importu SONRAKİ testlerle yarışıyordu (A9 sınıfı). Artık iş gövdesi SATIR İÇİ koşar; "model/librosa
    yok" durumu sahte `agir_import` ile kurulur → istisna sızarsa bu test düşer ve test bitince yaşayan
    bir iş parçacığı kalmaz.
    """
    import threading as _t

    import pemf_backend.ai.agir_import as _ai

    monkeypatch.delenv("PEMF_AI_WARMUP", raising=False)

    class _SatirIciThread(_t.Thread):
        """GERÇEK Thread kurucusu (argüman/imza doğrulaması korunur — ör. `Thread(_calistir, ...)`
        konumsal hatası üretimde açılışı düşürür, burada da düşer); yalnız `start` işi SATIR İÇİ koşar."""

        def start(self):
            self.run()  # iş gövdesi test thread'inde: sızan istisna testi DÜŞÜRÜR

    def _model_yok(ad, *a, **k):
        raise ImportError(f"sahte: {ad} yüklenemedi (librosa/model yok)")

    monkeypatch.setattr(_t, "Thread", _SatirIciThread)
    monkeypatch.setattr(_ai, "agir_import", _model_yok)
    kayit = []

    class _Kaydedici:
        def __getattr__(self, duzey):
            def _yaz(msg, *a, **k):
                kayit.append((duzey, msg % a if a else msg))

            return _yaz

    bs._start_ai_warmup_safe(_Kaydedici())  # istisna ATMAMALI
    assert any(d in ("warning", "error", "exception") and "BAŞARISIZ" in m for d, m in kayit), (
        f"hata dalı uyarı üretmedi — ürün hatayı SESSİZCE yutuyor ya da senaryo kurulamadı: {kayit}"
    )

    # Yapısal: iş gövdesi geniş bir `except` ile sarılı olmalı (thread içindeki istisna
    # sessizce kaybolur ama `finally` temizliği ve log yolu korunmalı).
    agac = ast.parse(textwrap.dedent(inspect.getsource(bs._start_ai_warmup_safe)))
    ic_fonksiyonlar = [n for n in ast.walk(agac) if isinstance(n, ast.FunctionDef) and n.name == "_calistir"]
    assert ic_fonksiyonlar, "isitma is govdesi (_calistir) bulunamadi"
    denemeler = [n for n in ast.walk(ic_fonksiyonlar[0]) if isinstance(n, ast.Try)]
    assert any(h.type is None or "Exception" in ast.unparse(h.type) for t in denemeler for h in t.handlers), (
        "isitma govdesi genis bir except ile sarilmamis — hata thread'i patlatir"
    )
    assert any(t.finalbody for t in denemeler), "gecici ses dosyasi finally ile SILINMIYOR — her acilista temp birikir"
