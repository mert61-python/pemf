# -*- coding: utf-8 -*-
"""INC-A-26 (R243 R4 artımlı, R4a2-X-1 — Y621): uygulamanın web dışa aktarımı görünüm kapısı (`frontend.yml` SHP-13 KAPI adımı)
GitHub ubuntu koşucusunda KIRMIZI olurdu. Kapı tarayıcıyı `--lang=tr-TR` ile açıyordu; o bayrak yalnız Windows'ta dili belirler (YS1h
dersi, site hedefi). Koşucuda LANG=C.UTF-8 → Chrome en-US → uygulama `cihazYereli()` ile İngilizce açılır ("Sign in"); kritik öğeler ve
hazırlık adımı yalnız Türkçe metinle (`^Giriş Yap$` …) tanımlıydı → giriş durumunda üç kritik YOK, kayıt durumunda `hazirla: eleman yok`,
çıkış 1 → gerekli CI işi kırmızı (Y428 SAHIP-YAYINLA'yı tıkar). Windows'taki yerel ölçüm (16 ölçüm / 0 bulgu) bunu göstermez.

KAPI:
  1. Uygulama hedefinin her durumu İKİ DİLDE ölçülür: TR aynı adla (bilinen bulgu anahtarları değişmez), EN `-en` ekiyle.
  2. Dil, uygulamanın KENDİ öncelik yoluyla sabitlenir: sayfa betikleri koşmadan ÖNCE `localStorage["pemf.dil"]` (`lang.ts` kayıtlı
     seçim — cihaz dilinin önünde, Y161). Tarayıcı dili ne olursa olsun (Windows tr-TR, ubuntu en-US) aynı dil ölçülür.
  3. Kritik öğe ve hazırlık metinleri uygulamanın kataloğundan (`login.json`) o dilde kurulur — sabit Türkçe metin yok.
  4. `--tarayici-dili` ile koşucunun dili yerelde de taklit edilir (ubuntu benzeri koşu: `--tarayici-dili en-US`).
"""

from __future__ import annotations

import importlib.util
import json
import re

from pemf_testkit import kok

KOK = kok()
BETIK = KOK / "tools" / "ci" / "responsive_gate.py"
KATALOG = KOK / "frontend" / "ui" / "src" / "i18n"
DIL_TS = KATALOG / "lang.ts"


def _modul():
    spec = importlib.util.spec_from_file_location("responsive_kapisi_inca26", BETIK)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def _giris(dil: str) -> dict:
    g = json.loads((KATALOG / dil / "login.json").read_text(encoding="utf-8"))
    return {**g, "kayitOl": g["gecis"]["kayitOl"]}  # kayda geçiş bağlantısı (onaylı tasarım s. 128)


def _uygulama(m) -> dict:
    return m.HEDEFLER[m.UYGULAMA_HEDEFI]


# ── 1 + 3: iki dil, katalogdan kurulan kritikler ─────────────────────────────────────────────────────────────────────────


def test_KRITIK_uygulama_hedefi_her_durum_IKI_DILDE_ve_dili_SABIT():
    m = _modul()
    durumlar = _uygulama(m)
    assert set(durumlar) == {"giris", "kayit", "giris-en", "kayit-en"}, sorted(durumlar)
    for ad, tanim in durumlar.items():
        beklenen = "en" if ad.endswith("-en") else "tr"
        assert tanim.get("dil") == beklenen, f"{ad}: dil sabit değil ({tanim.get('dil')!r}) — tarayıcı diline düşer"


def test_KRITIK_kritik_ve_hazirlik_metinleri_KATALOGDAN_o_dilde_eslesir():
    m = _modul()
    d = _uygulama(m)
    for dil, ek in (("tr", ""), ("en", "-en")):
        g, oteki = _giris(dil), _giris("en" if dil == "tr" else "tr")
        giris = d[f"giris{ek}"]["kritik"]
        beklenen = [(giris[0], "girisYap"), (giris[1], "kayitOl"), (giris[2], "sifremiUnuttum")]
        for k, anahtar in beklenen:
            assert re.search(k["metin"], g[anahtar]), (
                f"{dil}: {k['ad']} {k['metin']!r} katalog metnini ({g[anahtar]!r}) bulmuyor"
            )
            # KARŞIT: öteki dilin metni eşleşmez — eşleşseydi kapı dili ölçmüyor demekti (".*" gibi gevşek desen)
            assert not re.search(k["metin"], oteki[anahtar]), (
                f"{dil}: {k['ad']} öteki dili de kabul ediyor ({oteki[anahtar]!r})"
            )
        assert giris[0].get("son") is True, "gönder düğmesi sekme adıyla aynı metni taşır — SON eşleşme seçilmeli"
        kayit = d[f"kayit{ek}"]
        hazirla = kayit["hazirla"]
        assert hazirla.startswith("tikla:metin:"), hazirla
        assert re.search(hazirla[len("tikla:metin:") :], g["kayitOl"]), (
            f"{dil}: hazırlık adımı Kayıt sekmesini bulmuyor ({hazirla})"
        )
        assert not re.search(hazirla[len("tikla:metin:") :], oteki["kayitOl"]), (
            f"{dil}: hazırlık öteki dili de kabul ediyor"
        )
        gonder = kayit["kritik"][0]
        assert gonder.get("son") is True
        assert re.search(gonder["metin"], g["hesapOlustur"]), f"{dil}: kayıt gönder {gonder['metin']!r}"
        assert not re.search(gonder["metin"], g["kayitOl"]), f"{dil}: geçiş bağlantısı gönder düğmesi sayılıyor"


def test_KRITIK_TR_durumlarinin_adlari_ve_kritik_adlari_DEGISMEDI_bilinen_anahtarlar_korunur():
    d = _uygulama(_modul())
    assert [k["ad"] for k in d["giris"]["kritik"]] == ["Giriş Yap (gönder)", "Kayıt Ol sekmesi", "Şifremi unuttum"]
    assert [k["ad"] for k in d["kayit"]["kritik"]] == ["Kayıt Ol (gönder)"]
    assert [k["ad"] for k in d["giris-en"]["kritik"]] == [k["ad"] for k in d["giris"]["kritik"]]


def test_KRITIK_JS_kacis_ozel_karakterleri_kacar_ve_metni_birebir_eslestirir():
    m = _modul()
    for metin in ("Şifremi unuttum?", "Sign in", "a.b*c+(d)|[e]{f}^$\\/"):
        desen = "^" + m._js_kacis(metin) + "$"
        assert re.fullmatch(desen, metin), (metin, desen)
    assert not re.search("^" + m._js_kacis("a.b") + "$", "axb"), "nokta kaçmadı"


# ── 2: dil sayfa betiklerinden ÖNCE sabitlenir ──────────────────────────────────────────────────────────────────────────


class _SahteWs:
    def __init__(self, cagrilar: list):
        self.cagrilar = cagrilar

    def cagir(self, yontem, params=None):
        self.cagrilar.append((yontem, params or {}))
        if yontem == "Runtime.evaluate":
            return {"result": {"value": {"sw": 1, "bodySW": 1, "vw": 1, "kucuk": [], "kritik": []}}}
        return {}

    def olay_bekle(self, ad, sure):
        return True

    def kapat(self):
        pass


def _olc_cagrilari(monkeypatch, dil):
    m = _modul()
    cagrilar: list = []
    monkeypatch.setattr(m, "sekme_ac", lambda port: {"webSocketDebuggerUrl": "ws://x", "id": "1"})
    monkeypatch.setattr(m, "CdpWs", lambda url: _SahteWs(cagrilar))
    monkeypatch.setattr(m.urllib.request, "urlopen", lambda *a, **k: (_ for _ in ()).throw(OSError("kapali")))
    monkeypatch.setattr(m.time, "sleep", lambda s: None)
    m.olc(1, "http://127.0.0.1:1/", 360, 800, True, {"kritik": []}, 0, None, None, dil=dil)
    return m, [y for y, _ in cagrilar], cagrilar


def test_KRITIK_olc_dili_sayfa_betiklerinden_ONCE_kayitli_secimle_sabitler(monkeypatch):
    m, yontemler, cagrilar = _olc_cagrilari(monkeypatch, "en")
    assert "Page.addScriptToEvaluateOnNewDocument" in yontemler, yontemler
    assert yontemler.index("Page.addScriptToEvaluateOnNewDocument") < yontemler.index("Page.navigate"), (
        "dil sayfa yüklendikten SONRA yazılırsa uygulama ilk karede cihaz dilini okur"
    )
    kaynak = dict(cagrilar)["Page.addScriptToEvaluateOnNewDocument"]["source"]
    assert f"localStorage.setItem({json.dumps(m.PF_DIL_ANAHTARI)},{json.dumps('en')})" in kaynak, kaynak


def test_KRITIK_dil_anahtari_uygulamanin_kayitli_secim_anahtariyla_AYNI():
    m = _modul()
    ts = re.search(r'DIL_DEPO_ANAHTARI\s*=\s*"([^"]+)"', DIL_TS.read_text(encoding="utf-8"))
    assert ts, "lang.ts DIL_DEPO_ANAHTARI bulunamadı"
    assert m.PF_DIL_ANAHTARI == ts.group(1)


def test_KARSIT_dil_verilmezse_ENJEKSIYON_YOK_site_ve_baslatici_aynen(monkeypatch):
    _, yontemler, _ = _olc_cagrilari(monkeypatch, None)
    assert "Page.addScriptToEvaluateOnNewDocument" not in yontemler, yontemler
    m = _modul()
    for hedef in ("site", "launcher"):
        assert not any("dil" in t for t in m.HEDEFLER[hedef].values()), hedef


# ── 4: main durumun dilini ölçüme geçirir + tarayıcı dili parametresi ─────────────────────────────────────────────────────


def _main_kos(monkeypatch, tmp_path, *ek):
    m = _modul()
    dist = tmp_path / "dist"
    dist.mkdir(parents=True)
    (dist / "index.html").write_text("<html></html>", encoding="utf-8")
    goruldu: dict = {"olc": [], "lang": []}

    class _Proc:
        def terminate(self):
            pass

    class _Srv:
        def shutdown(self):
            pass

    def _olc(port, url, w, h, mobil, spec, bekle, png, mutasyon, dil=None):
        goruldu["olc"].append(dil)
        return {
            "sw": w,
            "bodySW": w,
            "vw": w,
            "kucuk": [],
            "kritik": [{"ad": k["ad"], "durum": "OK"} for k in spec["kritik"]],
        }

    def _tarayici_baslat(exe, profil, dil="tr-TR"):
        goruldu["lang"].append(dil)
        return _Proc(), 1

    monkeypatch.setattr(m, "tarayici_bul", lambda x: "tarayici.exe")
    monkeypatch.setattr(m, "tarayici_baslat", _tarayici_baslat)
    monkeypatch.setattr(m, "sunucu_baslat", lambda d: (_Srv(), 1))
    monkeypatch.setattr(m, "olc", _olc)
    kod = m.main(
        [
            "--hedef",
            m.UYGULAMA_HEDEFI,
            "--pf-dist",
            str(dist),
            "--cikti",
            str(tmp_path / "c"),
            "--png-yok",
            "--gorunum",
            "360x800",
            *ek,
        ]
    )
    return kod, goruldu


def test_KRITIK_main_her_durumun_dilini_olcume_gecirir(monkeypatch, tmp_path):
    kod, g = _main_kos(monkeypatch, tmp_path)
    assert kod == 0
    assert g["olc"] == ["tr", "tr", "en", "en"], g["olc"]


def test_KRITIK_tarayici_dili_varsayilan_tr_TR_ve_ubuntu_taklidi_en_US(monkeypatch, tmp_path):
    _, g = _main_kos(monkeypatch, tmp_path)
    assert g["lang"] == ["tr-TR"], g["lang"]
    _, g2 = _main_kos(monkeypatch, tmp_path / "ikinci", "--tarayici-dili", "en-US")
    assert g2["lang"] == ["en-US"], g2["lang"]


def test_KRITIK_tarayici_baslat_lang_bayragini_parametreden_alir(monkeypatch, tmp_path):
    m = _modul()
    goruldu: list = []

    class _Popen:
        def __init__(self, argv, **k):
            goruldu.append(argv)

        def poll(self):
            return None

    class _Yanit:
        def read(self):
            return b"{}"

    monkeypatch.setattr(m.subprocess, "Popen", _Popen)
    monkeypatch.setattr(m.urllib.request, "urlopen", lambda *a, **k: _Yanit())
    m.tarayici_baslat("tarayici.exe", tmp_path / "p", "en-US")
    m.tarayici_baslat("tarayici.exe", tmp_path / "p2")
    assert "--lang=en-US" in goruldu[0] and "--lang=tr-TR" not in goruldu[0], goruldu[0]
    assert "--lang=tr-TR" in goruldu[1], goruldu[1]
