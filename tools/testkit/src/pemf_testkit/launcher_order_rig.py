# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Başlatıcı SIRA DÜZENEĞİ (R243 G3 — SHP-1 · R4-C.1 · R4-C.2 · R4-C.4 ortak sıra testleri).

`launcher/app/ui/index.html`'in GERÇEK işlevleri kaynaktan çıkarılır ve Node'da, küçük bir sahte DOM (ağaç: `appendChild` / `remove` /
`textContent = ""` çocukları SÖKER, `querySelector(All)` sınıf / etiket seçicisi, `getElementById` yalnız BAĞLI düğümü bulur) ve sahte
`invoke` ile koşturulur. Senaryo, Rust komutlarının (`prefetch_runtime_update`, `depolama_ozeti`, `fetch_profiles`, `start_installed` …)
NE ZAMAN döneceğini seçer (`CEVAP[ad] = "ertele"` → `coz(ad, değer)`): geç gelen veri / olay sırası (proje CLAUDE.md "GEÇ GELEN VERİ").

Neden sahte DOM ağacı: SHP-1'in kökü tam bir DOM olayıdır — `notice()` kutuyu `textContent = ""` ile yeniden yazınca `#bg-pause` /
`#bg-cancel` AĞAÇTAN kopuyor, `getElementById` onları bulamıyordu. Düz sözlükle (`el[id] ||= …`) bu görünmezdi.

Kullanım: `kos(senaryo_js, islevler, tmp_path, dil=…, ek=…)` → senaryonun `OUT`'a yazdığı JSON. Eski kaynakta olmayan (düzeltmeyle
GELEN) işlevler `varsa_islev` ile boş geçilir: önce-KIRMIZI koşusu ReferenceError'la çökmek yerine DAVRANIŞTA kırmızı verir.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
UI = KOK / "launcher" / "app" / "ui" / "index.html"
KATALOG = KOK / "launcher" / "app" / "ui" / "i18n_catalog.js"
NODE = shutil.which("node")

KAPANIS = "\n      }"


def ham() -> str:
    return UI.read_text(encoding="utf-8").replace("\r\n", "\n")


def fonksiyon(metin: str, imza: str) -> str:
    """6 boşluk girintili `function …` gövdesi (kapanış `\\n      }`); tek satırlık işlev (`function f() { … }`) yalnız o satırdır."""
    i = metin.index(imza)
    ilk = metin[i : metin.index("\n", i)]
    if ilk.rstrip().endswith("}") and ilk.count("{") == ilk.count("}"):
        return ilk
    j = metin.index(KAPANIS, i) + len(KAPANIS)
    return metin[i:j]


def atama(metin: str, bas: str) -> str:
    """`$("x").onclick = async () => { … };` biçimli atama bloğu (kapanış `\\n      };`)."""
    i = metin.index(bas)
    j = metin.index(KAPANIS + ";", i) + len(KAPANIS) + 1
    return metin[i:j]


def satir(metin: str, parca: str) -> str:
    return next(s for s in metin.splitlines() if parca in s)


def varsa_islev(metin: str, imza: str) -> str:
    return fonksiyon(metin, imza) if imza in metin else ""


def varsa_satir(metin: str, parca: str) -> str:
    return satir(metin, parca) if parca in metin else ""


# Sahte DOM + zamanlayıcı + invoke. `$` gerçek kaynaktaki gibi `document.getElementById`: önceden bilinen (statik) kimlikler istekte
# yaratılır; DİNAMİK kimlikler (kutunun içinde kurulan düğmeler) YALNIZ ağaca bağlıysa bulunur.
_ON = r"""
const DINAMIK = new Set(["bg-pause", "bg-cancel", "onay-evet", "onay-hayir"]);
class El {
  constructor(tag, id) { this.tagName = tag; this.id = id || ""; this.children = []; this.parent = null; this.hidden = false; this.disabled = false;
    this.className = ""; this.style = {}; this._t = ""; this.dataset = {}; this.attrs = {}; this.onclick = null; this.innerHTML = ""; this.ariaDisabled = null; this.value = ""; }
  get textContent() { return this._t + this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { for (const c of this.children) c.parent = null; this.children = []; this._t = String(v); }
  appendChild(c) { if (c.parent) c.remove(); c.parent = this; this.children.push(c); return c; }
  remove() { if (this.parent) { this.parent.children = this.parent.children.filter((x) => x !== this); this.parent = null; } }
  get classList() { const e = this; const s = () => e.className.split(/\s+/).filter(Boolean);
    return { contains: (k) => s().includes(k), add: (k) => { if (!s().includes(k)) e.className = s().concat(k).join(" "); },
      remove: (k) => { e.className = s().filter((x) => x !== k).join(" "); },
      toggle(k, on) { const v = on === undefined ? !this.contains(k) : !!on; if (v) this.add(k); else this.remove(k); return v; } }; }
  _uyar(sec) { return sec.startsWith(".") ? this.classList.contains(sec.slice(1)) : this.tagName === sec; }
  querySelectorAll(sec) { const p = sec.split(",").map((x) => x.trim()); const out = [];
    const gez = (n) => { for (const c of n.children) { if (p.some((x) => c._uyar(x))) out.push(c); gez(c); } }; gez(this); return out; }
  querySelector(sec) { return this.querySelectorAll(sec)[0] || null; }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; }
  scrollIntoView(o) { (globalThis.KAYDIRILAN ||= []).push([this.id, o && o.block]); }
}
const STATIK = {};
function bul(id) {
  if (!DINAMIK.has(id)) return (STATIK[id] ||= new El("div", id));
  let r = null; const gez = (n) => { for (const c of n.children) { if (r) return; if (c.id === id) { r = c; return; } gez(c); } };
  for (const k of Object.keys(STATIK)) { gez(STATIK[k]); if (r) break; } return r;
}
const document = { createElement: (tag) => new El(tag), getElementById: bul, createTextNode: (s) => { const e = new El("#t"); e._t = String(s); return e; } };
const $ = (id) => document.getElementById(id);
function gorunur(e) { if (!e || !e.parent && !STATIK[e.id]) return false;
  for (let n = e; n; n = n.parent) if (n.hidden || n.style.display === "none") return false; return true; }

// Zamanlayıcılar senaryonun elinde: `aralikTik()` her kurulu aralığı BİR kez koşturur; `setTimeout` kaydedilir, kendiliğinden ÇALIŞMAZ.
const ZAMAN = { aralik: new Map(), bekleme: [], no: 0 };
globalThis.setInterval = (f) => { const id = ++ZAMAN.no; ZAMAN.aralik.set(id, f); return id; };
globalThis.clearInterval = (id) => { ZAMAN.aralik.delete(id); };
globalThis.setTimeout = (f, ms) => { const id = ++ZAMAN.no; ZAMAN.bekleme.push({ id, f, ms }); return id; };
globalThis.clearTimeout = (id) => { ZAMAN.bekleme = ZAMAN.bekleme.filter((b) => b.id !== id); };
const bekle = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
// Saat de senaryonun elinde (`SAAT = …`): hız / kalan süre hesabı `performance.now()` farkına bakar.
let SAAT = 0;
Object.defineProperty(globalThis, "performance", { value: { now: () => SAAT }, configurable: true, writable: true });
async function aralikTik() { for (const f of [...ZAMAN.aralik.values()]) await f(); await bekle(); }

let LANG = "__DIL__"; const t = () => KAT[LANG] || {};
const KAYIT = { cagri: [], hata: [], ekran: [], onay: [] };
const BEKLEYEN = {};
const CEVAP = {};
async function invoke(ad, arg) {
  KAYIT.cagri.push(ad);
  const h = CEVAP[ad];
  if (h === "ertele") return new Promise((coz, red) => (BEKLEYEN[ad] ||= []).push({ arg, coz, red }));
  if (h instanceof Error) throw h;
  if (typeof h === "function") return h(arg);
  return h === undefined ? null : h;
}
function coz(ad, deger) { const b = (BEKLEYEN[ad] || []).shift(); if (!b) throw new Error("bekleyen yok: " + ad); b.coz(deger); }
function reddet(ad, e) { const b = (BEKLEYEN[ad] || []).shift(); if (!b) throw new Error("bekleyen yok: " + ad); b.red(e); }
"""

# Uygulama durumu + gerçekte BAŞKA alt sistemlere ait (bu testlerin ölçmediği) işlevlerin sahteleri.
_DURUM = r"""
let busy = false, baseInstalled = true, manifestRaw = null, installed = ["vet"], authed = true, netOffline = false;
let profileKeys = [], sizes = {}, baseBytes = 0, ver = "—", pkgVersion = "—", envCache = { already_installed: true, pending_profiles: [] };
let appRunning = false, resumeOp = null, yedekNotuDurum = null, sonBildirim = "", onayDevam = null;
const profName = (k) => k;
let EKRAN = "s-ready"; function show(id) { EKRAN = id; KAYIT.ekran.push(id); } const curScreen = () => EKRAN;
function fail(e) { KAYIT.hata.push(String(e)); } function clearErr() {}
function setOffline(on) { netOffline = !!on; }
function startKapisiKapat() {} function startKapisiAc() {} function startUpdateWatch() {} function renderCards() {}
function resetInstallUI() {} function startPolling() {} function stopPolling() {} function indet() {} function guncAdimBaslat() {} function guncAdimBitir() {}
function setInstallControls() {} function showPaused() {}
async function firewallKontrol() {}
function askConfirm(baslik, govde, cb, opts) { KAYIT.onay.push({ baslik, cb }); }
async function refreshEnv() { return envCache; }
let OTURUM = { logged_in: true }; async function refreshAuth() { authed = !!OTURUM.logged_in; if (OTURUM.offline) setOffline(true); return OTURUM; }
async function guncellemeyiDegerlendir() { return ""; }
function setRunningUi() {} function depolamaCiz() {} function renderChips() {}
async function syncRunningState() {} async function durdurulanUygulamayiBaslat() {}
"""

_ARKA = r"""
const OUT = {};
(async () => {
__SENARYO__
  console.log(JSON.stringify(OUT));
})().catch((e) => { console.log(JSON.stringify({ CRASH: String((e && e.stack) || e) })); });
"""


def state_parts(without: tuple[str, ...] = ()) -> list[str]:
    """DC (istem 143): akışların ORTAK gerçek parçaları — arka ucun tek durum kaynağı (`backendState`), akış sonu, gerçek ekran, kartın yeri,
    toplam yüzde. `kos` bunları kendisi ekler; kendi düzeneğini kuran testler listeyi kullanır (`without`: o düzeneğin sahte DOM'unun
    taşıyamadığı işlev adları). `let` satırları yalnız BİR kez eklenir."""
    h = ham()
    lines = (
        "let backendState = ",
        "const CLOSED_TEXT = ",
        "let backendAsking = ",  # 2.4.5 #41
        "const crashShown = ",
        "let prefetchFloor = ",
        "let fwUnread = ",
        "let cancelAsking = ",
        "const partNo = ",
    )
    functions = (
        "function downloadShare(p, floor)",
        "function keepShare(p)",
        "function setBackendState(state, reason)",
        "async function watchBackend()",
        "function backendStatusArrived(d)",
        "async function flowAnswered(r)",
        "function drawClosedMessage()",
        "async function backToRealScreen(needProfile)",
        "function flowDone()",
        "function cancelNow()",
        "function placeNotice()",
        "function whyNotice(msg)",
        "function drawFwUnread()",
        "function drawMeta()",  # TG2d
    )
    chosen = [f for f in functions if not any(f"function {ad}(" in f for ad in without)]
    return [*(varsa_satir(h, s) for s in lines), *(varsa_islev(h, f) for f in chosen)]


_FLOW_FUNCTIONS = [
    "function resetInstallUI()",
    "function guncAdimNo(step)",
    "function guncAdimlariCiz(kutu, aktif)",
    "function guncAdimBaslat()",
    "function guncAdimBitir()",
    "function guncAdimIlerle(step)",
    "function applyProgress(p)",
    "function startPolling()",
    "function stopPolling()",
    "function setInstallControls(mode)",
    "async function tryRuntimeUpdate()",
    "function kutuyuDevral()",  # INC-C-14: notice / clearNotice kutuyu bununla devralır
    "function notice(msg, onRetry)",
    "function clearNotice()",
    "function stopPrefetchPoll()",
    "function startKapisiKapaliMi()",
    "function startEtiketi(x)",
    "function setRunningUi(on)",
    # INC-C-28: İptal (duraklatılmışken de), pencere durumu yoklaması, hata kutusu, Onar ve profil ekleme de GERÇEK
    "function showPaused()",
    "function iptalTiklandi()",
    "async function syncRunningState()",
    "function hataCumlesi(msg)",
    "function fail(msg)",
    "function hataGorunsun(laterLayout)",
    "function bakimYoluVarsaAc(metin)",
    "function clearErr()",
    "async function doRepair()",
    "async function doInstall(profiles)",
]
_WINDOW_FUNCTIONS = [
    "function pencereDurumuYaz()",
    "function pencereYuklendiIsle()",
    "async function pencereYuklenmesiniBekle()",
]


def flow_parts() -> list[str]:
    """Başlatıcının GERÇEK akış kodu (güncelleme · Onar · profil kurulumu · Başlat · İptal · pencere durumu) — SHP-3 / INC-C-28 / DC-02 sıra
    testlerinin ortak parça listesi; `kos(…, flow_parts(), …)`."""
    h = ham()
    satirlar = [
        "const tf = (k, p) =>",
        "const fmtPct = (p) =>",
        "const fmtBytes = (n) =>",
        "const fmtSpeed = (bps) =>",
        "const pkgLabel = (what) =>",
        "let dl = { what: null",
        "const GUNC_ADIMLARI = ",
        "let guncAdimKutusu = null;",
        "let pollTimer = null;",
        "let prefetchTimer = null, prefetchSeen = false",
        "let pausedOp = false;",
    ]
    p = [satir(h, s) for s in satirlar]
    p += [
        varsa_satir(h, s)
        for s in (
            "const PENCERE_YUKLEME_MS = ",
            "let pencereAsamasi = null;",
            "let pencereOnceYuklendi = false;",
            "let pencereBekleyen = null;",
            "const BASLATMA_GEC_MS = ",  # INC-D-23
            "let baslatmaAni = null",
        )
    ]
    p += [varsa_islev(h, imza) for imza in ("function baslatmaBitir()", "function baslatmaDurumu(port)")]
    p.append(atama(h, "const fmtEta = (sec) => {"))
    p.append(varsa_islev(h, "function etaText(sec)"))  # TG2d
    # GERÇEK `indet` (düzenekteki boş sahteyi ezer — sahte `function` bildirimi, gerçek `const` ile çakışmasın diye atama)
    p.append(satir(h, "const indet = (on) =>").replace("const indet =", "indet =", 1))
    p += [fonksiyon(h, imza) for imza in _FLOW_FUNCTIONS]
    p += [varsa_islev(h, imza) for imza in _WINDOW_FUNCTIONS]
    p += [  # INC-C-28
        varsa_islev(h, imza)
        for imza in ("async function durdurulanUygulamayiBaslat(hata)", "function onarimYoluSoyler(metin)")
    ]
    p += [satir(h, s) for s in ('$("btn-resume").onclick = ', '$("btn-cancel").onclick = ')]
    p.append(atama(h, '$("btn-start").onclick = async () => {'))
    p.append(
        "function renderChips() {} function depolamaCiz() {} function duraklatilmisKartCizilebilir() { return false; }"
        " let lastProfiles = [], yedekIlkSoru = false; async function yedekSorusuGoster() {} function prefetchSonucIsle() {} function startPrefetchPoll() {} function stopPrefetchPoll() {}"
    )  # Hazır ekranı yardımcıları (başka testlerin konusu)
    # Olay köprüsü: gerçek kaynaktaki `listen("pemf://uygulama-penceresi-yuklendi", …)` satırı (yoksa olay HİÇ işlenmez → davranış kırmızısı).
    p.append("const OLAYLAR = {}; function listen(ad, f) { OLAYLAR[ad] = f; }")
    p.append(varsa_satir(h, 'listen("pemf://uygulama-penceresi-yuklendi"'))
    p.append('function pencereOlayi() { const f = OLAYLAR["pemf://uygulama-penceresi-yuklendi"]; if (f) f({}); }')
    return p


def dil_parcalari() -> list[str]:
    """GERÇEK dil düğmeleri + `applyLang` + kutuyu / kartı çevirenler: senaryo `$("lang-en").onclick()` der (kaynak metni araması değil)."""
    h = ham()
    return [
        "globalThis.window = { PEMF_I18N_KATALOG: globalThis.KAT }; document.documentElement = {}; $('guide').hidden = true;",
        "function renderChips() {} function setRunningUi() {} function applyRememberLabel() {} function renderGuide() {}",
        "function startEtiketi(x) { return x.start; }",
        *[varsa_islev(h, f"function {ad}()") for ad in ("kutuDiliYenile", "bgDiliYenile", "applyLang")],
        *[satir(h, f'$("lang-{k}").onclick = ') for k in ("tr", "en")],
    ]


def katalog_js() -> str:
    return KATALOG.read_text(encoding="utf-8").replace("window.PEMF_I18N_KATALOG", "globalThis.KAT")


def kos(senaryo: str, parcalar: list[str], tmp_path: Path, dil: str = "tr", ad: str = "sira") -> dict:
    """`parcalar` = index.html'den çıkarılmış GERÇEK kod (işlev / satır / atama) — `_DURUM`'daki sahteleri GÖLGELER (sonra tanımlanır)."""
    js = "\n".join(
        [
            katalog_js(),
            _ON.replace("__DIL__", dil),
            _DURUM,
            *state_parts(),
            *parcalar,
            _ARKA.replace("__SENARYO__", senaryo),
        ]
    )
    f = tmp_path / f"{ad}_{dil}.js"
    f.write_text(js, encoding="utf-8")
    r = subprocess.run([NODE, str(f)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr[-3000:]
    satirlar = [s for s in r.stdout.splitlines() if s.startswith("{")]
    assert satirlar, f"senaryo çıktı vermedi: {r.stdout[-2000:]} {r.stderr[-2000:]}"
    out = json.loads(satirlar[-1])
    assert "CRASH" not in out, out["CRASH"]
    return out
