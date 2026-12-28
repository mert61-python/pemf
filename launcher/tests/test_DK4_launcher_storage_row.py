# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DK (istem 61) madde 4 — başlatıcı "Depolama" satırı + "Önbelleği temizle" (DAVRANIŞ, Node'da gerçek işlevler).

Kullanıcı istemcinin diskte ne kadar yer kapladığını göremiyordu (uygulama / modeller / indirme önbelleği ayrı ayrı). Satır hazır
ekranında; boyutlar ARKA PLANDA (`depolama_ozeti` async komut — senkron komut pencereyi dondurur) hesaplanır. "Önbelleği temizle":
onay metni "onarım için internet gerekir" der; kurulum / onarım / güncelleme sürerken (`busy`) çalışmaz; çekirdek ayrıca kurulum
kilidini alır (reddi kullanıcıya hata olarak gösterilir). Metinler TR + EN katalogdan (`launcher/i18n` → `i18n_catalog.js`).
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

_KOK = kok()
_UI = _KOK / "launcher" / "app" / "ui" / "index.html"
_KATALOG = _KOK / "launcher" / "app" / "ui" / "i18n_catalog.js"
_NODE = shutil.which("node")

pytestmark = pytest.mark.skipif((_NODE is None) and not capraz.ZORUNLU, reason="node yok")

GB = 1073741824


def _fonksiyon(ham: str, imza: str, kapanis: str = "\n      }") -> str:
    i = ham.index(imza)
    j = ham.index(kapanis, i) + len(kapanis)
    return ham[i:j]


def _kos(senaryo: str, tmp_path: Path, dil: str = "tr") -> dict:
    ham = _UI.read_text(encoding="utf-8").replace("\r\n", "\n")
    parcalar = [
        _fonksiyon(ham, "function depolamaCiz()"),
        _fonksiyon(ham, "async function depolamaYenile()"),
        _fonksiyon(ham, "async function onbellegiTemizle()"),
        _fonksiyon(ham, '$("btn-cache-clear").onclick = () => {', "\n      };"),
        _fonksiyon(ham, "function onbellekEngeli()"),  # istem 110 R1: neden (çizim + tıklama ortak)
    ]
    assert (
        'invoke("depolama_ozeti", { manifestRaw })' in parcalar[1]
        and 'invoke("onbellegi_temizle", { manifestRaw })' in parcalar[2]
    ), "çıkarım YARIM"
    kod = "\n".join(
        [
            _KATALOG.read_text(encoding="utf-8").replace("window.PEMF_I18N_KATALOG", "globalThis.KAT"),
            f'const LANG = "{dil}"; const t = () => KAT[LANG];',
            next(s for s in ham.splitlines() if s.strip().startswith("const tf = ")),
            next(s for s in ham.splitlines() if s.strip().startswith("const fmtBytes = ")),
            "const el = {}; const $ = (id) => (el[id] ||= { id, hidden: true, disabled: false, textContent: '' });",
            "let busy = false, manifestRaw = '{}', depolamaSon_kopya = null;",
            # S-242.5: depolamaYenile yalnız EN SON istenen hesabı çizer — sıra sayacı GERÇEK kaynaktan
            next(s for s in ham.splitlines() if s.strip().startswith("let depolamaSira = ")),
            "const kayit = { invoke: [], onay: [], bildirim: [], hata: [], temizHata: 0 };",
            "let yanit = {};",
            "async function invoke(ad, arg) { kayit.invoke.push([ad, arg ?? null]); const y = yanit[ad];"
            " if (y instanceof Error) throw y; return typeof y === 'function' ? y(arg) : y; }",
            "function askConfirm(baslik, govde, cb, opts) { kayit.onay.push({ baslik, govde, opts }); kayit.onayCb = cb; }",
            "function notice(m) { kayit.bildirim.push(m); } function fail(e) { kayit.hata.push(String(e)); }",
            "function clearErr() { kayit.temizHata++; }",
            *parcalar,
            "function durum() { return { gizli: $('storage').hidden, uyg: $('st-app').textContent, mod: $('st-models').textContent,"
            " onb: $('st-cache').textContent, dugme: $('btn-cache-clear').disabled, baslik: $('t-storage').textContent,"
            " etiket: $('t-cache-clear').textContent, busy, neden: $('st-cache-neden').textContent,"
            " nedenGizli: $('st-cache-neden').hidden, pasif: $('btn-cache-clear').ariaDisabled }; }",
            "(async () => {",
            senaryo,
            "})().catch((e) => { console.log(JSON.stringify({ CRASH: String(e && e.stack || e) })); });",
        ]
    )
    js = tmp_path / "dk4.js"
    js.write_text(kod, encoding="utf-8")
    r = subprocess.run([_NODE, str(js)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr[-3000:]
    son = [s for s in r.stdout.splitlines() if s.startswith("{")][-1]
    cikti = json.loads(son)
    assert "CRASH" not in cikti, cikti["CRASH"]
    return cikti


def test_KRITIK_DK4_boyutlar_ARKA_PLAN_komutundan_uc_kalem_TR_ve_EN(tmp_path):
    senaryo = f"""
      yanit.depolama_ozeti = {{ uygulama: {int(1.5 * GB)}, modeller: {int(3.89 * GB)}, onbellek: {int(5.11 * GB)} }};
      await depolamaYenile(); const a = durum();
      yanit.depolama_ozeti = new Error("görev çöktü"); await depolamaYenile(); const b = durum();
      console.log(JSON.stringify({{ a, b, cagri: kayit.invoke }}));
    """
    for dil, beklenen in (
        (
            "tr",
            ("Depolama", "Uygulama: 1.50 GB", "Modeller: 3.89 GB", "İndirme önbelleği: 5.11 GB", "Önbelleği temizle"),
        ),
        ("en", ("Storage", "App: 1.50 GB", "Models: 3.89 GB", "Download cache: 5.11 GB", "Clear cache")),
    ):
        c = _kos(senaryo, tmp_path, dil)
        a = c["a"]
        assert (a["baslik"], a["uyg"], a["mod"], a["onb"], a["etiket"]) == beklenen, a
        assert a["gizli"] is False and a["dugme"] is False, a
        assert c["b"]["gizli"] is True, "komut çökünce eski / boş satır gösterildi"
        assert [x[0] for x in c["cagri"]] == ["depolama_ozeti", "depolama_ozeti"], c["cagri"]


def test_KRITIK_DK4_temizle_ONAYLA_sorar_internet_der_KILIT_reddini_gosterir_mesgulken_calismaz(tmp_path):
    c = _kos(
        f"""
      yanit.depolama_ozeti = {{ uygulama: 1, modeller: 1, onbellek: {2 * GB} }};
      await depolamaYenile();
      busy = true; $("btn-cache-clear").onclick(); const mesgulOnay = kayit.onay.length; busy = false;
      $("btn-cache-clear").onclick(); const onay = kayit.onay[0];
      yanit.onbellegi_temizle = (a) => ({{ silinen: {GB}, ozet: {{ uygulama: 1, modeller: 1, onbellek: {GB} }} }});
      await kayit.onayCb(); const sonra = durum(); const bildirim1 = kayit.bildirim.slice();
      yanit.onbellegi_temizle = new Error("Başka bir pencere kurulum yapıyor");
      $("btn-cache-clear").onclick(); await kayit.onayCb(); const red = durum();
      yanit.onbellegi_temizle = {{ silinen: 0, ozet: {{ uygulama: 1, modeller: 1, onbellek: 0 }} }};
      await onbellegiTemizle(); const bos = durum();
      manifestRaw = null; $("btn-cache-clear").onclick(); const manifestsiz = kayit.onay.length;
      await onbellegiTemizle();
      console.log(JSON.stringify({{ mesgulOnay, onay, sonra, bildirim1, red, bos, hata: kayit.hata, bildirim: kayit.bildirim,
        manifestsiz, cagri: kayit.invoke, temizHata: kayit.temizHata }}));
    """,
        tmp_path,
    )
    assert c["mesgulOnay"] == 0, "kurulum / güncelleme sürerken (busy) temizlik onayı açıldı"
    o = c["onay"]
    assert o["baslik"] == "İndirme önbelleği temizlensin mi?" and "internet gerekir" in o["govde"], o
    assert o["opts"]["yesLabel"] == "Önbelleği temizle" and o["opts"]["danger"] is True, o
    temizle = [x for x in c["cagri"] if x[0] == "onbellegi_temizle"]
    assert temizle[0] == ["onbellegi_temizle", {"manifestRaw": "{}"}], temizle
    # istem 110 R1: meşgulken tıklama SESSİZ değil — neden iletisi (onay açılmaz), sonra temizlik bildirimi
    assert c["bildirim1"][-1] == "Önbellek temizlendi: 1.00 GB boşaldı." and c["bildirim1"][0].startswith(
        "Başka bir işlem"
    ), c["bildirim1"]
    assert c["sonra"]["onb"] == "İndirme önbelleği: 1.00 GB" and c["sonra"]["busy"] is False, c["sonra"]
    assert c["hata"] == ["Error: Başka bir pencere kurulum yapıyor"] and c["red"]["busy"] is False, (
        c["hata"],
        c["red"],
    )
    assert c["bildirim"][-2].startswith("Silinecek önbellek yok"), c[
        "bildirim"
    ]  # son: manifestsiz tıklamanın nedeni (R241)
    assert c["bos"]["dugme"] is True, "silinecek önbellek yokken düğme açık kaldı"
    assert c["manifestsiz"] == 2, f"manifest yokken onay açıldı ({c['manifestsiz']})"
    assert c["bildirim"][-1].startswith("Güncel paket listesi alınamadı"), "manifest yokken tıklama SESSİZ kaldı"
    assert len(temizle) == 3, f"manifest yokken temizlik komutu çağrıldı ya da sayı tutmuyor: {temizle}"
    assert c["temizHata"] >= 3


def test_DK4_satir_HAZIR_ekraninda_her_cizimde_yenilenir_dil_degisince_cizilir():
    ham = _UI.read_text(encoding="utf-8").replace("\r\n", "\n")
    hazir = ham[ham.index('<section id="s-ready"') : ham.index("</section>", ham.index('<section id="s-ready"'))]
    for parca in ('id="storage"', 'id="st-app"', 'id="st-models"', 'id="st-cache"', 'id="btn-cache-clear"'):
        assert parca in hazir, f"{parca} hazır ekranında değil"
    assert "depolamaYenile();" in _fonksiyon(ham, "function renderChips()"), (
        "hazır ekranı çizilince depolama yenilenmiyor"
    )
    assert "depolamaCiz();" in _fonksiyon(ham, "function applyLang()"), (
        "dil değişince satır yeniden çizilmiyor (EN'de TR kalır)"
    )


def test_R241_DK_temizle_SESSIZ_CIKMAZ_neden_satiri_ve_PASIF_gorunum_TR_EN(tmp_path):
    """İstem 110 R1 (tezgâh 09-12 LattePanda): "Önbelleği temizle" `busy || !manifestRaw` iken SESSİZ çıkıyordu (onay penceresi bile
    yok; düğme pasifken de etkin görünüyordu). Artık: düğmenin altında NEDEN satırı + pasif görünüm (`aria-disabled`), tıklayınca
    neden iletisi; onay / temizlik komutu YOK."""
    senaryo = f"""
      yanit.depolama_ozeti = {{ uygulama: 1, modeller: 1, onbellek: {5 * GB}, silinebilir: {3 * GB} }};
      manifestRaw = null; await depolamaYenile(); const manifestsiz = durum();
      $("btn-cache-clear").onclick();
      manifestRaw = '{{}}'; busy = true; depolamaCiz(); const mesgul = durum(); $("btn-cache-clear").onclick();
      busy = false; depolamaCiz(); const acik = durum();
      console.log(JSON.stringify({{ manifestsiz, mesgul, acik, bildirim: kayit.bildirim, onay: kayit.onay.length,
        cagri: kayit.invoke }}));
    """
    for dil, internet, islem in (
        ("tr", "Güncel paket listesi alınamadı", "Başka bir işlem"),
        ("en", "The current package list could not be fetched", "Another operation"),
    ):
        c = _kos(senaryo, tmp_path, dil)
        m, b, a = c["manifestsiz"], c["mesgul"], c["acik"]
        assert m["neden"].startswith(internet) and m["nedenGizli"] is False and m["pasif"] == "true", m
        assert m["dugme"] is False, "düğme disabled → tıklama hiçbir şey söylemezdi (tezgâh: onay bile çıkmıyor)"
        assert b["neden"].startswith(islem) and b["pasif"] == "true", b
        assert c["bildirim"][0].startswith(internet) and c["bildirim"][1].startswith(islem), c["bildirim"]
        assert c["onay"] == 0 and not [x for x in c["cagri"] if x[0] == "onbellegi_temizle"], c
        assert a["nedenGizli"] is True and a["pasif"] == "false" and a["dugme"] is False, a
        assert c["cagri"][0] == ["depolama_ozeti", {"manifestRaw": None}], c["cagri"]


def test_R241_DK_depolama_satiri_SILINEBILIR_miktari_gosterir_hepsi_korunuyorsa_PASIF(tmp_path):
    """İstem 110 R1 (tezgâh 09-12: LattePanda önbelleği 5 GB = kurulu paketlerin onarım kopyası): satır silinebilir miktarı söyler;
    silinebilir 0 iken (hepsi korunuyor) düğme pasif + neden satırı; alan yoksa (eski çekirdek) satır ESKİSİ gibi."""
    senaryo = f"""
      yanit.depolama_ozeti = {{ uygulama: 1, modeller: 1, onbellek: {int(5.11 * GB)}, silinebilir: {int(3.21 * GB)} }};
      await depolamaYenile(); const a = durum();
      yanit.depolama_ozeti = {{ uygulama: 1, modeller: 1, onbellek: {2 * GB}, silinebilir: 0 }};
      await depolamaYenile(); const b = durum();
      yanit.depolama_ozeti = {{ uygulama: 1, modeller: 1, onbellek: {2 * GB} }};
      await depolamaYenile(); const c = durum();
      console.log(JSON.stringify({{ a, b, c }}));
    """
    for dil, metin in (
        ("tr", "İndirme önbelleği: 5.11 GB (silinebilir: 3.21 GB)"),
        ("en", "Download cache: 5.11 GB (can be freed: 3.21 GB)"),
    ):
        r = _kos(senaryo, tmp_path, dil)
        assert r["a"]["onb"] == metin and r["a"]["dugme"] is False, r["a"]
        assert r["b"]["dugme"] is True and r["b"]["nedenGizli"] is False and r["b"]["pasif"] == "true", r["b"]
        assert r["c"]["onb"] == ("İndirme önbelleği: 2.00 GB" if dil == "tr" else "Download cache: 2.00 GB"), r["c"]
        assert r["c"]["dugme"] is False and r["c"]["nedenGizli"] is True, r["c"]
