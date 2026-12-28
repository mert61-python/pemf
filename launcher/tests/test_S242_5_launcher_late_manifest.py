# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""S-242.5 (2.4.1 gerilemesi; saha 11-12 + tezgâh 15-12 LattePanda) — başlatıcı "Güncel paket listesi alınamadı" internet VARKEN kalıyordu.

Açılış sırası: `bootLocal` → `renderChips()` → `depolamaYenile()` manifest GELMEDEN (`manifestRaw = null`) koşar → neden satırı
`cacheNoManifest`; `bootNetwork` manifesti alınca (`manifestRaw = info.raw`) depolama satırını YENİDEN ÇİZMİYORDU → bayat uyarı +
`silinebilir` miktarı yok (manifestsiz hesap). Düzeltme: manifest ATANDIĞI HER yerde (`manifestiAta` — `bootNetwork`, ağ geri gelince
oradan, `recheckUpdates`) satır yeniden hesaplanır; manifestsiz eski hesap manifestli hesaptan SONRA dönse de onu ezmez (sıra).

Proje CLAUDE.md "GEÇ GELEN VERİ": saf işlev testi YETMEZ — burada GERÇEK `bootLocal` / `bootNetwork` / `recheckUpdates` /
`agiYenidenDene` / `renderChips` / depolama işlevleri Node'da, manifest ve boyut yanıtları İSTENEN SIRADA çözülür.
"""

import json
import re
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

_node_gerek = pytest.mark.skipif((_NODE is None) and not capraz.ZORUNLU, reason="node yok")

GB = 1073741824
_METIN = {
    "tr": ("Güncel paket listesi alınamadı", "İndirme önbelleği: 5.00 GB (silinebilir: 3.00 GB)"),
    "en": ("The current package list could not be fetched", "Download cache: 5.00 GB (can be freed: 3.00 GB)"),
}


def _ham() -> str:
    return _UI.read_text(encoding="utf-8").replace("\r\n", "\n")


def _fonksiyon(ham: str, imza: str) -> str:
    i = ham.index(imza)
    kapanis = "\n      }"
    j = ham.index(kapanis, i) + len(kapanis)
    return ham[i:j]


def _satir(ham: str, parca: str) -> str:
    return next(s for s in ham.splitlines() if parca in s)


def _varsa(ham: str, parca: str, cikar) -> str:
    """Düzeltmeyle GELEN parça (sıra sayacı, `manifestiAta`) eski kaynakta yoktur: önce-KIRMIZI koşusu çökmek yerine DAVRANIŞTA
    kırmızı versin diye eksikse boş. Yeni kaynakta silinirse çağıranı ReferenceError'la, kaynak sözleşmesi testi açıkça düşer."""
    return cikar(ham, parca) if parca in ham else ""


_ISLEVLER = [
    "function renderChips()",
    "function depolamaCiz()",
    "function onbellekEngeli()",
    "async function depolamaYenile()",
    # R4-C.4 (R243 G3): bootNetwork / recheckUpdates kart boyutlarını `boyutlariAta` ile atar (bootLocal / bootNetwork SONDA kalır)
    "function boyutlariAta(info)",
    "async function recheckUpdates()",
    "function agDenemeyiPlanla(hemen)",
    "async function agiYenidenDene()",
    "async function bootLocal()",
    "async function bootNetwork(env)",
]

# Boyut / manifest yanıtları ERTELENEBİLİR: senaryo hangi çağrının ne zaman döneceğini seçer (geç gelen veri sırası).
_SURUCU = r"""
const el = {};
const $ = (id) => (el[id] ||= { id, hidden: true, disabled: false, textContent: "", children: [], className: "", innerHTML: "",
  appendChild(c) { this.children.push(c); return c; } });
const document = { createElement: () => ({ appendChild() {}, className: "", innerHTML: "", textContent: "" }) };
globalThis.setTimeout = () => 1; globalThis.clearTimeout = () => {};
let LANG = "__DIL__"; const t = () => KAT[LANG];
let busy = false, baseInstalled = false, manifestRaw = null, installed = ["standard"], authed = true, netOffline = false;
let profileKeys = [], sizes = {}, baseBytes = 0, ver = "—", pkgVersion = "—", envCache = null;
let EKRAN = null; const show = (id) => { EKRAN = id; }; const curScreen = () => EKRAN;
const profName = (k) => k;
const kayit = { cagri: [], bildirim: [], hata: [], karar: 0, guncTuru: 0 };
function notice(m) { kayit.bildirim.push(String(m)); } function clearNotice() {} function fail(e) { kayit.hata.push(String(e)); }
function agNotunuKaldir() {} // SHP-1: ağ notu temizliği (duraklatılmış indirme kartı ayrı testte: test_SHP1_…)
function agNotuYaz(m) { notice(m); } // INC-C-9: "İnternet yok" notu (yalnız o kaldırılır — test_R4C_…)
function setOffline(on) { netOffline = !!on; }
function startKapisiKapat() {} function startKapisiAc() {} function startUpdateWatch() { kayit.guncTuru++; } function renderCards() {}
function askConfirm() {}
async function refreshEnv() { return { already_installed: true, pending_profiles: [] }; }
async function refreshAuth() { return {}; }
async function guncellemeyiDegerlendir() { kayit.karar++; return null; }
// Ertelenen yanıtlar: invoke("depolama_ozeti") sırayla BEKLEYEN listesine düşer, senaryo `coz(i)` ile çözer.
const BEKLEYEN = [];
let MANIFEST = { raw: '{"m":1}', platform_supported: true, profiles: [], version: "2.4.2" };
async function invoke(ad, arg) {
  kayit.cagri.push([ad, arg ?? null]);
  if (ad === "fetch_profiles") { if (MANIFEST instanceof Error) throw MANIFEST; return MANIFEST; }
  if (ad === "depolama_ozeti") return new Promise((coz) => BEKLEYEN.push({ arg, coz }));
  return null;
}
// Çekirdeğin gerçek kuralı (`cache::depolama_ozeti`): manifest yoksa `silinebilir` YOK.
function cevap(i) { const b = BEKLEYEN[i]; if (!b) return; b.coz(b.arg.manifestRaw
  ? { uygulama: 1, modeller: 1, onbellek: 5 * 1073741824, silinebilir: 3 * 1073741824 }
  : { uygulama: 1, modeller: 1, onbellek: 5 * 1073741824 }); }
const bekle = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
const durum = () => ({ neden: $("st-cache-neden").textContent, nedenGizli: $("st-cache-neden").hidden, onb: $("st-cache").textContent,
  gizli: $("storage").hidden, manifest: manifestRaw, istek: BEKLEYEN.length, ekran: EKRAN });
__KOD__
const OUT = {};
(async () => {
__SENARYO__
  console.log(JSON.stringify(OUT));
})().catch((e) => { console.log(JSON.stringify({ CRASH: String((e && e.stack) || e) })); });
"""


def _kos(senaryo: str, tmp_path: Path, dil: str = "tr") -> dict:
    ham = _ham()
    parcalar = [
        _KATALOG.read_text(encoding="utf-8").replace("window.PEMF_I18N_KATALOG", "globalThis.KAT"),
        _satir(ham, "const tf = (k, p) =>"),
        _satir(ham, "const fmtBytes = (n) =>"),
        _satir(ham, "const AG_DENEME_MS = "),
        "let agDenemeTimer = null, agDenemeSayac = 0, agDeneniyor = false;",
        _satir(ham, "let depolamaSon = null;"),
        _varsa(ham, "let depolamaSira = 0;", _satir),
        _varsa(ham, "function manifestiAta(raw)", _fonksiyon),
    ] + [_fonksiyon(ham, imza) for imza in _ISLEVLER]
    kod = "\n".join(parcalar)
    # ÇIKARIM TAMLIĞI: kesik çıkarım testleri sessizce anlamsızlaştırır.
    assert 'invoke("fetch_profiles")' in parcalar[-1] and "guncellemeyiDegerlendir(info)" in parcalar[-1], (
        "bootNetwork YARIM"
    )
    assert "renderChips()" in parcalar[-2] and "depolamaYenile()" in parcalar[8], "bootLocal / renderChips YARIM"
    js = _SURUCU.replace("__DIL__", dil).replace("__KOD__", kod).replace("__SENARYO__", senaryo)
    f = tmp_path / f"s2425_{dil}.js"
    f.write_text(js, encoding="utf-8")
    r = subprocess.run([_NODE, str(f)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr[-3000:]
    out = json.loads([s for s in r.stdout.splitlines() if s.startswith("{")][-1])
    assert "CRASH" not in out, out["CRASH"]
    return out


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_S242_5_manifest_bootLocal_dan_SONRA_gelir_UYARI_KALKAR_silinebilir_gorunur(tmp_path, dil):
    """Saha sırası: hazır ekranı manifestsiz çizilir (uyarı o an DOĞRU) → manifest 0,5–0,9 sn sonra gelir → satır yeniden hesaplanır."""
    out = _kos(
        """
  const env = await bootLocal(); await bekle(); cevap(0); await bekle(); OUT.yerel = durum();
  await bootNetwork(env); await bekle(); OUT.istendi = durum(); cevap(1); await bekle(); OUT.ag = durum();
""",
        tmp_path,
        dil,
    )
    uyari, satir = _METIN[dil]
    y, a = out["yerel"], out["ag"]
    assert y["ekran"] == "s-ready" and y["manifest"] is None and y["neden"].startswith(uyari) and not y["nedenGizli"], y
    assert out["istendi"]["istek"] == 2, f"manifest gelince depolama YENİDEN hesaplanmadı (S-242.5): {out['istendi']}"
    assert a["nedenGizli"] and a["neden"] == "" and a["onb"] == satir, f"bayat uyarı / silinebilir yok: {a}"


@_node_gerek
def test_KRITIK_S242_5_manifestsiz_ESKI_hesap_GEC_donerse_yenisini_EZMEZ(tmp_path):
    """Boyut hesabı GB'lık ağaçta saniyeler sürer: bootLocal'ın manifestsiz isteği manifestli istekten SONRA dönebilir."""
    out = _kos(
        """
  const env = await bootLocal(); await bekle(); await bootNetwork(env); await bekle();
  cevap(1); await bekle(); OUT.yeni = durum(); cevap(0); await bekle(); OUT.eskiGeldi = durum();
""",
        tmp_path,
    )
    uyari, satir = _METIN["tr"]
    assert out["yeni"]["onb"] == satir and out["yeni"]["nedenGizli"], out["yeni"]
    assert out["eskiGeldi"]["onb"] == satir and out["eskiGeldi"]["nedenGizli"], (
        f"manifestsiz eski hesap yenisini ezdi (silinebilir kayboldu): {out['eskiGeldi']}"
    )


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_S242_5_manifest_HIC_gelmezse_uyari_KALIR(tmp_path, dil):
    """Çevrimdışı (fetch_profiles fırlatır): neyin korunacağı bilinmiyor → uyarı DOĞRU ve kalır; temizlik yine kapalı."""
    out = _kos(
        """
  MANIFEST = new Error("ag yok");
  const env = await bootLocal(); await bekle(); cevap(0); await bekle();
  await bootNetwork(env); await bekle(); OUT.cevrimdisi = durum(); OUT.bildirim = kayit.bildirim;
""",
        tmp_path,
        dil,
    )
    uyari, _ = _METIN[dil]
    c = out["cevrimdisi"]
    assert c["manifest"] is None and c["neden"].startswith(uyari) and not c["nedenGizli"], c
    assert c["istek"] == 1, f"manifest gelmeden ikinci hesap: {c}"


@_node_gerek
def test_KRITIK_S242_5_AG_GERI_GELINCE_ve_PERIYODIK_turda_satir_yeniden_hesaplanir(tmp_path):
    """Çevrimdışı açılış → ağ geri gelir (`agiYenidenDene` → bootNetwork) uyarı kalkar; ayrıca 6 saatlik `recheckUpdates` yeni manifesti
    atadığında da satır o manifestle yeniden hesaplanır (yeni sürüm → silinebilir değişebilir)."""
    out = _kos(
        """
  MANIFEST = new Error("ag yok");
  const env = await bootLocal(); await bekle(); cevap(0); await bekle(); envCache = env;
  await bootNetwork(env); await bekle(); OUT.once = durum();
  MANIFEST = { raw: '{"m":2}', platform_supported: true, profiles: [], version: "2.4.2" };
  await agiYenidenDene(); await bekle(); cevap(1); await bekle(); OUT.agGeldi = durum();
  baseInstalled = true; MANIFEST = { raw: '{"m":3}', platform_supported: true, profiles: [], version: "2.4.3" };
  await recheckUpdates(); await bekle(); OUT.turIstek = durum(); cevap(2); await bekle(); OUT.tur = durum();
  OUT.son = BEKLEYEN.map((b) => b.arg.manifestRaw); OUT.karar = kayit.karar;
""",
        tmp_path,
    )
    uyari, satir = _METIN["tr"]
    assert out["once"]["neden"].startswith(uyari), out["once"]
    assert out["agGeldi"]["nedenGizli"] and out["agGeldi"]["onb"] == satir, (
        f"ağ geri gelince uyarı kalktı mı: {out['agGeldi']}"
    )
    assert out["turIstek"]["istek"] == 3, (
        f"periyodik tur yeni manifestte depolamayı yeniden hesaplamadı: {out['turIstek']}"
    )
    assert out["son"] == [None, '{"m":2}', '{"m":3}'] and out["karar"] == 2, out


def test_KRITIK_S242_5_manifestRaw_YALNIZ_manifestiAta_icinde_atanir():
    """Kaynak sözleşmesi (davranış testlerinin tamamlayıcısı): yeni bir atama yeri eklenirse depolama satırı yine bayat kalırdı."""
    ham = _ham()
    assert "function manifestiAta(raw)" in ham, (
        "manifestiAta yok — manifest atanınca depolama satırı yeniden hesaplanmıyor"
    )
    atamalar = [
        (m.start(), ham[ham.rfind("\n", 0, m.start()) + 1 : ham.find("\n", m.start())].strip())
        for m in re.finditer(r"\bmanifestRaw\s*=(?!=)", ham)
    ]
    yardimci = _fonksiyon(ham, "function manifestiAta(raw)")
    i = ham.index(yardimci)
    disarida = [
        s for (p, s) in atamalar if not (i <= p < i + len(yardimci)) and not s.startswith("let manifestRaw = null;")
    ]
    assert disarida == [], f"manifestRaw manifestiAta DIŞINDA atanıyor (depolama satırı bayat kalır): {disarida}"
    assert "depolamaYenile();" in yardimci, "manifestiAta depolama satırını yeniden hesaplamıyor"
    for imza in ("async function bootNetwork(env)", "async function recheckUpdates()"):
        assert "manifestiAta(info.raw)" in _fonksiyon(ham, imza), f"{imza} manifesti manifestiAta ile atamıyor"
