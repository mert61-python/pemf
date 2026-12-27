# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SHP-3 (sahip 21-12, ekran görüntüsü; 2.4.1 → 2.4.2 geçişi) — başlatıcı güncelleme sonrası açılış: başlık "Başlatılıyor…" iken %100 +
"hazır — uygulama penceresi açıldı" yazıyordu, pencere ise yoktu (ölçüm: backend 21:51:11'de açıldı, pencereye oturum devri 21:52:02 = 51 sn).

KÖK: `applyProgress` "ready" adımı = backend SAĞLIKLI; ardından güncellemede kart yazılımı kararı (en çok 45 sn — kart takılı değilse bütçenin
TAMAMI; çekirdek kolu `launcher/core/src/backend.rs` testleri), oturum devri ve pencerenin sayfa yüklemesi gelir. İstenen: pencere GERÇEKTEN
yüklenene dek dürüst yazı + belirsiz çubuk; "açıldı", %100 ve 4/4 "Yeniden başlatılıyor" YALNIZ sayfa yükleme bitişinde (`pemf://uygulama-penceresi-yuklendi`);
bu aşamada işe yaramayan Duraklat / İptal gizli. Aynı yazı normal "Başlat"ta da kullanılıyordu → o yol da dürüst. GEÇ GELEN VERİ: olay geç /
hiç gelmezse / erken gelirse sıra testleri. Düzenek: `tools/testkit/src/pemf_testkit/baslatici_sira_duzenegi.py` (GERÇEK işlevler, sahte DOM, Rust yanıt sırası senaryoda).
"""

import json
import re

import pytest

from pemf_testkit import baslatici_sira_duzenegi as d
from pemf_testkit import capraz

_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")

_ISLEVLER = [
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
    "function hataGorunsun()",
    "function bakimYoluVarsaAc(metin)",
    "function clearErr()",
    "async function doRepair()",
    "async function doInstall(profiles)",
]
_YENI = ["function pencereDurumuYaz()", "function pencereYuklendiIsle()", "async function pencereYuklenmesiniBekle()"]


def _parcalar() -> list[str]:
    h = d.ham()
    satirlar = [
        "const tf = (k, p) =>",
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
    p = [d.satir(h, s) for s in satirlar]
    p += [
        d.varsa_satir(h, s)
        for s in (
            "const PENCERE_YUKLEME_MS = ",
            "let pencereAsamasi = null;",
            "let pencereOnceYuklendi = false;",
            "let pencereBekleyen = null;",
            "const BASLATMA_GEC_MS = ",  # INC-D-23
            "let baslatmaAni = null",
            "let backendDurduruldu = false;",  # INC-C-28
            "let uygulamaKapali = false;",  # INC-C-37 (2)
        )
    ]
    p += [d.varsa_islev(h, imza) for imza in ("function baslatmaBitir()", "function baslatmaDurumu(port)")]
    p.append(d.atama(h, "const fmtEta = (sec) => {"))
    # GERÇEK `indet` (düzenekteki boş sahteyi ezer — sahte `function` bildirimi, gerçek `const` ile çakışmasın diye atama)
    p.append(d.satir(h, "const indet = (on) =>").replace("const indet =", "indet =", 1))
    p += [d.fonksiyon(h, imza) for imza in _ISLEVLER]
    p += [d.varsa_islev(h, imza) for imza in _YENI]
    p += [  # INC-C-28
        d.varsa_islev(h, imza)
        for imza in ("async function durdurulanUygulamayiBaslat(hata)", "function onarimYoluSoyler(metin)")
    ]
    p += [d.satir(h, s) for s in ('$("btn-resume").onclick = ', '$("btn-cancel").onclick = ')]
    p.append(d.atama(h, '$("btn-start").onclick = async () => {'))
    p.append(
        "function renderChips() {} function depolamaCiz() {} function duraklatilmisKartCizilebilir() { return false; }"
        " let lastProfiles = [], yedekIlkSoru = false; async function yedekSorusuGoster() {} function prefetchSonucIsle() {} function startPrefetchPoll() {} function stopPrefetchPoll() {}"
    )  # Hazır ekranı yardımcıları (başka testlerin konusu)
    # Olay köprüsü: gerçek kaynaktaki `listen("pemf://uygulama-penceresi-yuklendi", …)` satırı (yoksa olay HİÇ işlenmez → davranış kırmızısı).
    p.append("const OLAYLAR = {}; function listen(ad, f) { OLAYLAR[ad] = f; }")
    p.append(d.varsa_satir(h, 'listen("pemf://uygulama-penceresi-yuklendi"'))
    p.append('function pencereOlayi() { const f = OLAYLAR["pemf://uygulama-penceresi-yuklendi"]; if (f) f({}); }')
    return p


_GOZ = r"""
const PYMS = typeof PENCERE_YUKLEME_MS === "number" ? PENCERE_YUKLEME_MS : -1;
const asama = () => (typeof pencereAsamasi === "undefined" ? "YOK" : pencereAsamasi);
const gor = (id) => !$(id).hidden;
const durum = () => ({ ekran: EKRAN, baslik: $("inst-title").textContent, status: $("status").textContent, pct: $("pct").textContent,
  belirsiz: $("bar").classList.contains("indet"), dolu: ($("bar").querySelector("i") || { style: {} }).style.width || "",
  duraklat: gor("btn-pause"), iptal: gor("btn-cancel"), devam: gor("btn-resume"),
  adimlar: [1, 2, 3, 4].map((n) => $("inst-adimlar-" + n).className), bildirim: $("notice").hidden ? null : $("notice").textContent });
// Çubuk: gerçek HTML'de #bar'ın içinde <i> var.
$("bar").appendChild(document.createElement("i"));
// get_progress yoklaması: Rust'ın son ilerleme durumu (150 ms'de bir yeniden okunur — aynı adım TEKRAR TEKRAR gelir).
let ILERLEME = null; CEVAP.get_progress = () => ILERLEME;
async function adim(step, ek) { ILERLEME = Object.assign({ step }, ek || {}); await aralikTik(); await aralikTik(); }
"""


def _kos(senaryo: str, tmp_path, dil: str = "tr") -> dict:
    return d.kos(_GOZ + senaryo, _parcalar(), tmp_path, dil=dil, ad="shp3")


def _katalog(dil: str) -> dict:
    js = d.KATALOG.read_text(encoding="utf-8")
    return json.loads(re.search(r"=\s*(\{.*\});?\s*$", js, re.S).group(1))[dil]


# Güncelleme akışı (onaylı / zorunlu): plan önbellekte → apply_runtime_update (Rust: takas → backend → sağlık → KART KARARI → devir → pencere yenile).
_GUNCELLEME = """
  manifestRaw = '{"m":1}'; CEVAP.check_runtime_update = { needed: true, cached: true }; CEVAP.apply_runtime_update = "ertele";
  const akis = tryRuntimeUpdate(); await bekle();
  await adim("extracting", { what: "base" }); OUT.kurulum = durum();
  await adim("starting_backend", { port: 8123 }); OUT.basliyor = durum();
  await adim("ready", { port: 8123 }); OUT.kart = durum();
"""


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_SHP3_guncellemede_ready_ACILDI_demez_KART_denetleniyor_sonra_PENCERE_aciliyor(tmp_path, dil):
    out = _kos(
        _GUNCELLEME
        + """
  coz("apply_runtime_update", { status: "ready", url: "http://127.0.0.1:8123" }); await bekle(); OUT.pencere = durum();
  await adim("ready", { port: 8123 }); OUT.yoklamaTekrar = durum();
  pencereOlayi(); await akis; await bekle(); OUT.sonra = durum(); OUT.basla = KAYIT.ekran.slice();
""",
        tmp_path,
        dil,
    )
    x = _katalog(dil)
    k, p, s = out["kart"], out["pencere"], out["sonra"]
    assert out["kurulum"]["duraklat"] and out["kurulum"]["iptal"], (
        f"kurulumda Duraklat / İptal görünür kalmalı: {out['kurulum']}"
    )
    assert not out["basliyor"]["duraklat"] and not out["basliyor"]["iptal"], (
        f"SHP-3: backend başlarken işe yaramayan Duraklat / İptal görünüyor: {out['basliyor']}"
    )
    assert k["status"] != x["ready"] and k["pct"] != "%100", (
        f"SHP-3: backend sağlıklı olunca 'açıldı' + %100 yazıldı (pencere yok): {k}"
    )
    assert k["status"] == x["kartDenetimi"].replace("{{sn}}", "45") and k["belirsiz"], k
    assert k["adimlar"] == ["tamam", "tamam", "tamam", "aktif"], f"4/4 pencere açılmadan işaretlendi: {k}"
    assert p["ekran"] == "s-install" and p["status"] == x["pencereAciliyor"] and p["belirsiz"], (
        f"kart kararı bitti, pencere açılıyor — dürüst yazı yok: {p}"
    )
    assert out["yoklamaTekrar"]["status"] == x["pencereAciliyor"], (
        "yoklama son 'ready'yi yeniden okuyunca yazı geri döndü"
    )
    assert s["ekran"] == "s-ready" and s["bildirim"] == x["rtDone"], s


@_node_gerek
def test_KRITIK_SHP3_ACILDI_ve_4_4_YALNIZ_pencere_olayiyla(tmp_path):
    """Olay gelince — ekran değişmeden önce — "hazır — uygulama penceresi açıldı" + %100 + 4/4 ✓ (sonra Hazır ekranı)."""
    out = _kos(
        _GUNCELLEME
        + """
  coz("apply_runtime_update", { status: "ready", url: "u" }); await bekle();
  const eskiShow = show; let olayAni = null; show = (id) => { if (id === "s-ready" && !olayAni) olayAni = durum(); eskiShow(id); };
  pencereOlayi(); await akis; await bekle(); OUT.olayAni = olayAni;
""",
        tmp_path,
    )
    x = _katalog("tr")
    o = out["olayAni"]
    assert o["status"] == x["ready"] and o["pct"] == "%100" and o["dolu"] == "100%" and not o["belirsiz"], o
    assert o["adimlar"] == ["tamam", "tamam", "tamam", "tamam"], o


@_node_gerek
def test_KRITIK_SHP3_olay_HIC_gelmezse_ACILDI_denmez_ve_akis_TAKILMAZ(tmp_path):
    """Pencere kurulamadı (tarayıcıya düşüldü) / emit ulaşmadı: en çok PENCERE_YUKLEME_MS beklenir; "açıldı" DENMEZ; akış biter."""
    out = _kos(
        _GUNCELLEME
        + """
  coz("apply_runtime_update", { status: "ready", url: "u" }); await bekle();
  const zaman = ZAMAN.bekleme.filter((b) => b.ms === PYMS); OUT.sure = zaman.length ? zaman[0].ms : null;
  OUT.bekliyor = durum(); zaman.forEach((b) => b.f()); await akis; await bekle();
  OUT.sonra = durum(); OUT.busy = busy;
""",
        tmp_path,
    )
    x = _katalog("tr")
    assert out["sure"] and 5000 <= out["sure"] <= 60000, out
    assert out["bekliyor"]["status"] == x["pencereAciliyor"], out["bekliyor"]
    s = out["sonra"]
    assert s["ekran"] == "s-ready" and out["busy"] is False and s["status"] != x["ready"], (
        f"olay yokken 'açıldı' dendi / akış takıldı: {s}"
    )


@_node_gerek
def test_SHP3_olay_YANITTAN_ONCE_gelirse_kaybolmaz(tmp_path):
    """Pencerenin yeniden yüklenmesi `apply_runtime_update` yanıtından ÖNCE biterse (yarış) olay saklanır; 30 sn beklenmez."""
    out = _kos(
        _GUNCELLEME
        + """
  pencereOlayi(); await bekle(); OUT.kartta = durum();
  coz("apply_runtime_update", { status: "ready", url: "u" }); await akis; await bekle(); OUT.sonra = durum();
  OUT.bekleme = ZAMAN.bekleme.filter((b) => b.ms === PYMS).length;
""",
        tmp_path,
    )
    x = _katalog("tr")
    assert out["kartta"]["status"] == x["kartDenetimi"].replace("{{sn}}", "45"), "kart kararı sürerken 'açıldı' dendi"
    assert out["sonra"]["ekran"] == "s-ready" and out["bekleme"] == 0, out


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_SHP3_normal_BASLAT_ta_da_ready_ACILDI_demez(tmp_path, dil):
    """Aynı `ready` yazısı normal "Başlat"ta da kullanılıyordu: backend sağlıklı → "pencere açılıyor"; olay gelince "açıldı"."""
    out = _kos(
        """
  CEVAP.start_installed = "ertele"; const b = $("btn-start").onclick(); await bekle();
  await adim("starting_backend", { port: 8123 }); await adim("ready", { port: 8123 }); OUT.hazir = durum();
  pencereOlayi(); await adim("ready", { port: 8123 }); OUT.olay = durum();
  coz("start_installed", { status: "ok" }); await b; await bekle(); OUT.sonra = durum();
""",
        tmp_path,
        dil,
    )
    x = _katalog(dil)
    assert out["hazir"]["status"] == x["pencereAciliyor"] and out["hazir"]["pct"] == "" and out["hazir"]["belirsiz"], (
        out["hazir"]
    )
    assert out["olay"]["status"] == x["ready"] and out["olay"]["pct"] == "%100", out["olay"]
    assert out["sonra"]["ekran"] == "s-ready", out["sonra"]


@_node_gerek
def test_SHP3_ESKI_akistan_kalan_olay_YENI_akista_sayilmaz(tmp_path):
    """Önceki akışın pencere olayı (ya da akış dışı bir yeniden yükleme) yeni akışta "açıldı" saydırmaz; olay ready'den ÖNCE yok sayılır."""
    out = _kos(
        """
  pencereOlayi(); OUT.akisDisi = asama();
  CEVAP.start_installed = "ertele"; const b = $("btn-start").onclick(); await bekle();
  pencereOlayi(); await adim("starting_backend", { port: 1 }); await adim("ready", { port: 1 }); OUT.hazir = durum();
  coz("start_installed", { status: "ok" }); await b; await bekle();
""",
        tmp_path,
    )
    assert out["akisDisi"] is None, out
    assert out["hazir"]["status"] == _katalog("tr")["pencereAciliyor"], out["hazir"]


@_node_gerek
def test_SHP3_ardisik_akislar_ONCEKI_acildi_yi_TASIMAZ(tmp_path):
    """Güncelleme akışı pencere olayıyla biter ("açıldı") → kullanıcı sonra yeniden "Başlat"ır: yeni akışın "ready"si yine "pencere açılıyor"."""
    out = _kos(
        _GUNCELLEME
        + """
  coz("apply_runtime_update", { status: "ready", url: "u" }); await bekle(); pencereOlayi(); await akis; await bekle();
  CEVAP.start_installed = "ertele"; const b = $("btn-start").onclick(); await bekle();
  await adim("starting_backend", { port: 1 }); await adim("ready", { port: 1 }); OUT.ikinci = durum();
  coz("start_installed", { status: "ok" }); await b; await bekle();
""",
        tmp_path,
    )
    i = out["ikinci"]
    assert i["status"] == _katalog("tr")["pencereAciliyor"] and i["pct"] == "", f"önceki akışın 'açıldı'sı taşındı: {i}"


def test_SHP3_kaynak_SOZLESMESI_ready_kolu_ACILDI_yazmaz():
    """Tamamlayıcı: `applyProgress` "ready" kolu `x.ready`'yi DOĞRUDAN yazmaz (yalnız pencere olayı yolu); olay dinleyicisi bağlı."""
    h = d.ham()
    ap = d.fonksiyon(h, "function applyProgress(p)")
    ready = ap[ap.index('case "ready":') : ap.index("break;", ap.index('case "ready":'))]
    assert "x.ready" not in ready and "%100" not in ready, ready
    assert 'listen("pemf://uygulama-penceresi-yuklendi", () => pencereYuklendiIsle())' in h
    tru = d.fonksiyon(h, "async function tryRuntimeUpdate()")
    assert tru.index("await pencereYuklenmesiniBekle()") < tru.index('notice(t().rtDone)'), (
        "Hazır ekranına pencere yüklenmeden geçiliyor"
    )


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C5_noop_guncellemede_PENCERE_beklenmez_HEMEN_hazir(tmp_path, dil):
    """INC-C-5 (R243 erken inceleme C-G3-2, ORTA): yalnız profil / model değişen yayında `apply_runtime_update` backend'i durdurup
    profili yeniler ve yeniden BAŞLATMADAN `noop` döner — pencere hiç yüklenmez, olay gelmez. Eskiden koşulsuz pencere beklemesi
    30 sn "Uygulama penceresi açılıyor…" + belirsiz çubuk + busy (Başlat kilitli) bırakıyordu. Artık: bekleme YALNIZ `ready`de;
    noop hemen Hazır ekranı + "tamamlandı" notu, "açılıyor" yazısı HİÇ görünmez."""
    out = _kos(
        """
  manifestRaw = '{"m":1}'; CEVAP.check_runtime_update = { needed: true, cached: true }; CEVAP.apply_runtime_update = "ertele";
  let BITTI = false; const akis = tryRuntimeUpdate().then(() => { BITTI = true; }); await bekle();
  await adim("extracting", { what: "home" });
  coz("apply_runtime_update", { status: "noop" }); await bekle(); await bekle();
  OUT.bitti = BITTI; OUT.busy = busy; OUT.sonra = durum();
  OUT.pencereBeklemesi = ZAMAN.bekleme.filter((b) => b.ms === PYMS).length; OUT.asama = asama();
""",
        tmp_path,
        dil,
    )
    x = _katalog(dil)
    s = out["sonra"]
    assert out["pencereBeklemesi"] == 0, (
        f"INC-C-5: noop'ta gelmeyecek pencere için {out['pencereBeklemesi']} bekleme kuruldu"
    )
    assert out["bitti"] is True and out["busy"] is False, f"INC-C-5: noop akışı pencereyi bekliyor (busy): {out}"
    assert s["ekran"] == "s-ready" and s["bildirim"] == x["rtDone"], f"noop sonrası Hazır + tamamlandı yok: {s}"
    assert s["status"] != x["pencereAciliyor"] and out["asama"] != "pencere", (
        f"INC-C-5: backend durdurulmuşken 'Uygulama penceresi açılıyor' yazıldı: {out}"
    )


def test_INC_C5_kaynak_SOZLESMESI_pencere_beklemesi_YALNIZ_ready_durumunda():
    """Tamamlayıcı: tryRuntimeUpdate'te pencere beklemesi `status === "ready"` koşuluna bağlı (noop / bilinmeyen durumda bekleme yok)."""
    tru = d.fonksiyon(d.ham(), "async function tryRuntimeUpdate()")
    i = tru.index("await pencereYuklenmesiniBekle()")
    satir = tru[tru.rindex("\n", 0, i) : tru.index("\n", i)]
    assert 'status === "ready"' in satir, satir


# ── INC-D-23 (DY-4, istem 135 DY2; Y597 K-d14): yoğun makinede soğuk açılışta backend 2,5–4 dk yanıtsız (sakinken 7–16 sn) — "Başlat"ın
# tek yazısı "başlatılıyor (:port)" takılmış gibi görünüyordu. Eşik aşılınca "Cihaz hazırlanıyor…"; GEÇ GELEN VERİ: yoklama aynı adımı
# yeniden getirir (yazı geri dönmemeli) · yoklama hiç gelmezse eşikte yazılır · akış bittiyse yazılmaz · yeni akış sayacı taşımaz.
_BASLAT = """
  const BGMS = typeof BASLATMA_GEC_MS === "number" ? BASLATMA_GEC_MS : -1;
  CEVAP.start_installed = "ertele"; const b = $("btn-start").onclick(); await bekle();
  await adim("starting_backend", { port: 8123 }); OUT.ilk = durum();
"""


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_D23_uzun_baslatmada_CIHAZ_HAZIRLANIYOR_der_yoklamada_GERI_DONMEZ(tmp_path, dil):
    out = _kos(
        _BASLAT
        + """
  OUT.esik = BGMS;
  SAAT += BGMS - 1000; await adim("starting_backend", { port: 8123 }); OUT.esikOncesi = durum();
  SAAT += 1000; await adim("starting_backend", { port: 8123 }); OUT.esikte = durum();
  SAAT += 150000; await adim("starting_backend", { port: 8123 }); await adim("starting_backend", { port: 8123 }); OUT.uzun = durum();
  await adim("ready", { port: 8123 }); OUT.hazir = durum();
  ZAMAN.bekleme.filter((x) => x.ms === BGMS).forEach((x) => x.f()); OUT.hazirSonraZamanlayici = durum();
  coz("start_installed", { status: "ok" }); await b; await bekle(); OUT.sonra = durum();
""",
        tmp_path,
        dil,
    )
    x = _katalog(dil)
    bas = f"{x['starting']} (:8123)"
    assert 10000 <= out["esik"] <= 30000, (
        f"INC-D-23: 'hazırlanıyor' eşiği yok / makul değil (sakin açılış 7–16 sn): {out['esik']}"
    )
    assert out["ilk"]["status"] == bas and out["esikOncesi"]["status"] == bas, out
    assert out["esikte"]["status"] == x["cihazHazirlaniyor"] and out["esikte"]["belirsiz"], (
        f"INC-D-23: uzun başlatmada 'Cihaz hazırlanıyor…' yok: {out['esikte']}"
    )
    assert out["esikte"]["baslik"] == x["instStart"], out["esikte"]
    assert out["uzun"]["status"] == x["cihazHazirlaniyor"], (
        f"yoklama aynı adımı yeniden getirince yazı geri döndü: {out['uzun']}"
    )
    assert out["hazir"]["status"] == x["pencereAciliyor"], f"backend hazır olunca 'hazırlanıyor' kaldı: {out['hazir']}"
    assert out["hazirSonraZamanlayici"]["status"] == x["pencereAciliyor"], (
        f"aşama bitince eşik zamanlayıcısı kalkmadı — 'Kart / pencere' yazısını ezdi: {out['hazirSonraZamanlayici']}"
    )
    assert out["sonra"]["ekran"] == "s-ready", out["sonra"]


@_node_gerek
def test_INC_D23_yoklama_GELMEZSE_esikte_yazar_akis_BITINCE_yazmaz_YENI_akis_sayaci_TASIMAZ(tmp_path):
    out = _kos(
        _BASLAT
        + """
  SAAT += BGMS + 5000; const z = ZAMAN.bekleme.filter((x) => x.ms === BGMS); OUT.zamanlayici = z.length;
  z.forEach((x) => x.f()); OUT.yoklamasiz = durum();
  reddet("start_installed", new Error("backend 180 sn içinde hazır olmadı")); await b; await bekle(); OUT.hataSonrasi = durum();
  $("status").textContent = "ESKI"; ZAMAN.bekleme.filter((x) => x.ms === BGMS).forEach((x) => x.f()); OUT.bayatZamanlayici = durum();
  const b2 = $("btn-start").onclick(); await bekle();
  await adim("starting_backend", { port: 8124 }); OUT.yeniAkis = durum();
  coz("start_installed", { status: "ok" }); await b2; await bekle();
""",
        tmp_path,
    )
    x = _katalog("tr")
    assert out["zamanlayici"] == 1, f"INC-D-23: eşik zamanlayıcısı kurulmadı (yoklama durursa yazı hiç değişmez): {out}"
    assert out["yoklamasiz"]["status"] == x["cihazHazirlaniyor"], out["yoklamasiz"]
    assert out["hataSonrasi"]["ekran"] == "s-ready", out["hataSonrasi"]
    assert out["bayatZamanlayici"]["status"] == "ESKI", f"bitmiş akışın zamanlayıcısı yazdı: {out['bayatZamanlayici']}"
    assert out["yeniAkis"]["status"] == f"{x['starting']} (:8124)", (
        f"önceki akışın süresi yeni 'Başlat'a taşındı (hemen 'hazırlanıyor'): {out['yeniAkis']}"
    )


# ── INC-C-18 (C-G5L-7) + INC-C-28 (R243 erken inceleme C:G5b-6a — G5b6a-GY-1 / D1 / P2, ORTA): Rust (`apply_runtime_update_ile`) backend'i
# güncellemeden ÖNCE her durumda durdurur (E-stop → kill), yalnız `ready`de yeniden açar. noop / İptal / geri alındı / durdurmadan SONRAKİ hata /
# duraklat → İptal kollarında açık uygulama penceresi ölü backend'e bağlı kalıyordu ("Uygulama kullanılabilir" derken ACİL DURDUR ve
# sensörler çalışmıyor; bobin tehlikesi yok, STOP gitti). Pencere AÇIKSA (GY-2: `app_window_open`a O AN sorulur — `appRunning` bayat
# olabilir) uygulama GERÇEK btn-start → start_installed ile yeniden başlatılır; pencere kapalıysa açılmaz. GEÇ GELEN VERİ sırası: neden
# notu / hatası başlatmadan ÖNCE yazılır → başlatma bitince de EKRANDA kalır.
_KAPANAN = r"""
  $("error").hidden = true; $("bakim").hidden = true;
  manifestRaw = '{"m":1}'; CEVAP.check_runtime_update = { needed: true, cached: true }; CEVAP.apply_runtime_update = "ertele";
  CEVAP.start_installed = "ertele"; appRunning = __ESKI__; CEVAP.app_window_open = __ACIK__;
  CEVAP.kendiliginden_baslatilabilir = true; // INC-C-35: Rust — kurulum sağlam, kilit boş (olumsuz kollar ayrı testte)
  const say = () => KAYIT.cagri.filter((c) => c === "start_installed").length;
  const hata = () => ($("error").hidden ? null : $("error").textContent);
  const akis = tryRuntimeUpdate(); await bekle();
  __YANIT__; await bekle();
  __ARA__
  OUT.cagri = say(); OUT.ara = { ekran: EKRAN, busy };
  if (OUT.cagri) { __BASLAT__; }
  await akis; await bekle();
  OUT.sonra = durum(); OUT.hata = hata(); OUT.calisiyor = appRunning; OUT.busy = busy; OUT.toplam = say();
"""
_COZ = 'coz("apply_runtime_update", { status: "%s"%s })'
_IPTAL = 'OUT.duraklatildi = { cagri: say(), ekran: EKRAN, devam: gor("btn-resume") }; $("btn-cancel").onclick(); await bekle();'
# kol → (Rust yanıtı, araya giren kullanıcı adımı, beklenen not anahtarı, beklenen hata metni)
_KOLLAR = {
    "noop": (_COZ % ("noop", ""), "", "rtDone", None),
    "iptal": (_COZ % ("cancelled", ""), "", None, None),
    "geri_alindi": (_COZ % ("rolled_back", ', reason: "x"'), "", "rtRollback", None),
    "geri_alindi_kart": (_COZ % ("rolled_back", ', kod: "firmware_uyumsuz"'), "", "rtRollbackFirmware", None),
    "hata": (_COZ % ("failed", ', reason: "model kilitli"'), "", None, "model kilitli"),
    # durdurmadan SONRAKİ hata metninde "session" geçse de "seans sürüyor" DENMEZ (seans kapısı durdurmadan ÖNCEDİR)
    "hata_session": (_COZ % ("failed", ', reason: "session store locked"'), "", None, "session store locked"),
    "duraklat_iptal": (_COZ % ("paused", ""), _IPTAL, None, None),
}


def _kapanan(tmp_path, kol: str, acik: str, eski: str = "true", baslat: str = "") -> dict:
    yanit, ara, _, _ = _KOLLAR[kol]
    s = _KAPANAN.replace("__YANIT__", yanit).replace("__ARA__", ara).replace("__ACIK__", acik).replace("__ESKI__", eski)
    return _kos(s.replace("__BASLAT__", baslat or 'coz("start_installed", { status: "ok" })'), tmp_path)


@_node_gerek
@pytest.mark.parametrize("kol", sorted(_KOLLAR))
def test_KRITIK_INC_C28_backend_DURDURULAN_her_kolda_ACIK_uygulama_YENIDEN_baslatilir(tmp_path, kol):
    out = _kapanan(tmp_path, kol, acik="true")
    x = _katalog("tr")
    _, _, not_, hata = _KOLLAR[kol]
    if kol == "duraklat_iptal":
        assert out["duraklatildi"] == {"cagri": 0, "ekran": "s-install", "devam": True}, (
            f"duraklatılmışken (Devam Et bekleniyor) uygulama kendiliğinden başlatıldı: {out}"
        )
    assert out["cagri"] == 1 and out["toplam"] == 1, (
        f"INC-C-28 {kol}: güncelleme backend'i durdurdu, açık uygulama yeniden başlatılmadı (ölü backend): {out}"
    )
    assert out["sonra"]["ekran"] == "s-ready" and out["busy"] is False and out["calisiyor"] is True, out
    assert out["sonra"]["bildirim"] == (x[not_] if not_ else None), f"{kol}: neden notu başlatmayla kayboldu: {out}"
    assert out["hata"] == hata, f"{kol}: hata nedeni başlatmayla kayboldu / uydurma hata: {out}"


@_node_gerek
@pytest.mark.parametrize("kol", sorted(_KOLLAR))
def test_KRITIK_INC_C28_GY2_KAPALI_pencere_BAYAT_appRunning_ile_kendiliginden_ACILMAZ(tmp_path, kol):
    """Kullanıcı uygulama penceresini kapattı ama odak başlatıcıya dönmedi → `appRunning` bayat TRUE. Pencere o an sorulur: kapalıysa
    backend / pencere kendiliğinden açılmaz ve "Uygulamaya dön" yazısı "Başlat"a döner; neden notu / hatası yerinde."""
    out = _kapanan(tmp_path, kol, acik="false")
    x = _katalog("tr")
    _, _, not_, hata = _KOLLAR[kol]
    assert out["cagri"] == 0, f"{kol}: kapalı uygulama kendiliğinden açıldı: {out}"
    assert out["calisiyor"] is False, f"{kol}: kapalı pencere için 'Uygulamaya dön' kaldı: {out}"
    assert out["sonra"]["ekran"] == "s-ready" and out["busy"] is False, out
    assert out["sonra"]["bildirim"] == (x[not_] if not_ else None) and out["hata"] == hata, out


@_node_gerek
def test_INC_C28_pencere_ACIK_ama_appRunning_bayat_FALSE_ise_de_baslatilir(tmp_path):
    out = _kapanan(tmp_path, "iptal", acik="true", eski="false")
    assert out["cagri"] == 1, f"açık pencere bayat `appRunning` yüzünden ölü backend'de bırakıldı: {out}"


# Yeniden başlatma YAPILMAYAN kollar: durdurma hiç olmadı (kapı / kilit reddi — Rust `Err`) · geri alma TAMAMLANAMADI (cihaz doğrulanmamış
# sürümde kalabilir → kullanıcı ‘Kurulumu onar’a yönlendirilir, doğrulanmamış sürüm KENDİLİĞİNDEN açılmaz; iki biçimde gelir). İkinci biçimi
# (`failed` + çekirdeğin GERİ ALINAMADI hatası) Rust hata TÜRÜNDEN bilir (INC-C-35 (7)) → sorguya "hayır" der; ileti metnine BAKILMAZ.
_BASLATILMAZ = {
    "seans_kapisi": ('reddet("apply_runtime_update", "seans sürüyor")', "rtBusy", None),
    "kilit": ('reddet("apply_runtime_update", "başka pencere kuruyor")', None, "başka pencere kuruyor"),
    "geri_alma_tamamlanamadi": (_COZ % ("rolled_back", ', rollback_error: "erişim"'), None, "rtRollbackFail"),
    "cekirdek_GERI_ALINAMADI": (
        'CEVAP.kendiliginden_baslatilabilir = false; coz("apply_runtime_update", { status: "failed", reason: "yol anilmayan ileti" })',
        None,
        "yol anilmayan ileti",
    ),
}


@_node_gerek
@pytest.mark.parametrize("kol", sorted(_BASLATILMAZ))
def test_KRITIK_INC_C28_DURDURULMAYAN_ya_da_DOGRULANMAMIS_surumde_kendiliginden_BASLATILMAZ(tmp_path, kol):
    yanit, not_, hata = _BASLATILMAZ[kol]
    s = (
        _KAPANAN.replace("__YANIT__", yanit)
        .replace("__ARA__", "")
        .replace("__ACIK__", "true")
        .replace("__ESKI__", "true")
    )
    out = _kos(s.replace("__BASLAT__", 'coz("start_installed", { status: "ok" })'), tmp_path)
    x = _katalog("tr")
    assert out["cagri"] == 0, f"{kol}: uygulama kendiliğinden başlatıldı / öne getirildi: {out}"
    assert out["sonra"]["bildirim"] == (x[not_] if not_ else None), out
    assert out["hata"] == (x.get(hata, hata) if hata else None), out


@_node_gerek
def test_INC_C28_yeniden_baslatma_DUSERSE_baslatma_hatasi_gorunur_ilk_hata_onu_EZMEZ(tmp_path):
    out = _kapanan(tmp_path, "hata", acik="true", baslat='reddet("start_installed", "backend acilamadi")')
    assert out["cagri"] == 1 and out["hata"] == "backend acilamadi", f"başlatma hatası görünmedi: {out}"
    assert out["sonra"]["ekran"] == "s-ready" and out["calisiyor"] is False and out["busy"] is False, out


@_node_gerek
def test_KRITIK_INC_C28_DEVAM_ET_paket_artik_onbellekte_degilse_durdurulan_uygulama_YENIDEN_baslatilir(tmp_path):
    """Duraklatılmışken 6 saatlik tur manifesti değiştirdi → "Devam Et" planı `cached` değil: ekran Hazır'a döner, indirme arka plana geçer
    ve kurulum "bir sonraki açılışa" kalır — durdurulmuş backend o zamana dek ölü kalırdı."""
    s = (
        _KAPANAN.split("__ARA__")[0]
        .replace("__YANIT__", _COZ % ("paused", ""))
        .replace("__ACIK__", "true")
        .replace("__ESKI__", "true")
        + """
  CEVAP.check_runtime_update = { needed: true, cached: false }; CEVAP.prefetch_runtime_update = "ertele"; await akis;
  $("btn-resume").onclick(); await bekle();
  OUT.cagri = say(); OUT.ekran = EKRAN; if (OUT.cagri) coz("start_installed", { status: "ok" }); await bekle();
  OUT.sonra = durum(); OUT.busy = busy;
"""
    )
    out = _kos(s, tmp_path)
    assert out["cagri"] == 1, f"INC-C-28: duraklatılıp sürdürülemeyen güncellemede uygulama ölü backend'de kaldı: {out}"
    assert out["sonra"]["ekran"] == "s-ready" and out["busy"] is False, out


# INC-C-34 (6) TD-2 (R243 erken inceleme C:G5b-6): başarı kolu (`ready`) pencere AÇIKKEN hiç sınanmıyordu — Rust uygulamayı kendisi açtı; "Başlat" bir
# kez daha çağrılırsa ekran "Başlatılıyor…"a döner, pencere öne atlar (`status !== "ready"` koşulu silinse testler yeşildi).
@_node_gerek
@pytest.mark.parametrize(
    ("komut", "cagri"),
    [
        ("apply_runtime_update", "tryRuntimeUpdate()"),
        ("repair", "doRepair()"),
        ("install_and_launch", 'doInstall(["vet"])'),
    ],
)
def test_KRITIK_INC_C34_BASARILI_akistan_sonra_ACIK_uygulama_IKINCI_kez_baslatilmaz(tmp_path, komut, cagri):
    s = _KAPANAN.replace("tryRuntimeUpdate()", cagri).replace(
        "CEVAP.start_installed =", f'CEVAP.{komut} = "ertele"; CEVAP.start_installed ='
    )
    s = s.replace("__YANIT__", f'coz("{komut}", {{ status: "ready" }}); await bekle(); pencereOlayi()').replace(
        "__ARA__", ""
    )
    s = s.replace("__ACIK__", "true").replace("__ESKI__", "true")
    out = _kos(s.replace("__BASLAT__", 'coz("start_installed", { status: "ok" })'), tmp_path)
    assert out["cagri"] == 0 and out["toplam"] == 0, f"{komut}: başarıdan sonra uygulama yeniden başlatıldı: {out}"
    assert out["sonra"]["ekran"] == "s-ready" and out["busy"] is False and out["hata"] is None, out


_SORGU = 'KAYIT.cagri.filter((c) => c === "kendiliginden_baslatilabilir").length'
# Kullanıcı biten akışın hatasını kapatıp (yeni iş `clearErr` yapar) başka ekrana / işe geçti.
_BASKA_IS = ['$("error").hidden = true; EKRAN = "s-select"', '$("error").hidden = true; busy = true']


@_node_gerek
@pytest.mark.parametrize("engel", _BASKA_IS)
def test_INC_C34_pencere_sorulurken_kullanici_BASKA_ise_gectiyse_uygulama_kendiliginden_baslatilmaz(tmp_path, engel):
    """TD-2 mutant B: pencere durumu sorulurken (`app_window_open` GEÇ yanıt) kullanıcı "Profilleri değiştir"e geçti / yeni iş başlattı →
    kendiliğinden "Başlat" onun ekranını ele geçirmez; biten akışın hatası da yeni işin ekranına YAZILMAZ (INC-C-35 (8) TD-7: "Başlat"
    `busy` iken zaten çıkar — `busy` koşulunun tek gözlenebilir farkı budur)."""
    s = (
        _KAPANAN.split("__ARA__")[0]
        .replace("__YANIT__", _COZ % ("failed", ', reason: "eski hata"'))
        .replace("__ESKI__", "true")
    )
    s = (
        s.replace("__ACIK__", '"ertele"')
        + f'OUT.once = hata(); {engel}; coz("app_window_open", true); await bekle(); OUT.cagri = say(); OUT.acik = appRunning; OUT.hata = hata(); OUT.sorgu = {_SORGU};'
    )
    out = _kos(s, tmp_path)
    assert out == {"once": "eski hata", "cagri": 0, "acik": True, "hata": None, "sorgu": 0}, (
        f"başka işe geçilmişken uygulama kendiliğinden başlatıldı / soruldu / eski hata yeniden yazıldı: {out}"
    )


# Aynı sınıfın öteki iki akışı: "Onar" ve profil ekleme de backend'i İŞTEN ÖNCE durdurur; İptal'de (ya da duraklat → İptal'de) açmaz.
@_node_gerek
@pytest.mark.parametrize("duraklat", [False, True])
@pytest.mark.parametrize(("komut", "cagri"), [("repair", "doRepair()"), ("install_and_launch", 'doInstall(["vet"])')])
def test_KRITIK_INC_C28_ONAR_ve_profil_ekleme_IPTALinde_de_ACIK_uygulama_yeniden_baslatilir(
    tmp_path, komut, cagri, duraklat
):
    yanit = f'coz("{komut}", {{ status: "{"paused" if duraklat else "cancelled"}" }})'
    s = _KAPANAN.replace("tryRuntimeUpdate()", cagri).replace(
        "CEVAP.start_installed =", f'CEVAP.{komut} = "ertele"; CEVAP.start_installed ='
    )
    s = (
        s.replace("__YANIT__", yanit)
        .replace("__ARA__", _IPTAL if duraklat else "")
        .replace("__ACIK__", "true")
        .replace("__ESKI__", "true")
    )
    out = _kos(s.replace("__BASLAT__", 'coz("start_installed", { status: "ok" })'), tmp_path)
    if duraklat:
        assert out["duraklatildi"]["cagri"] == 0, f"duraklatılmışken başlatıldı: {out}"
    assert out["cagri"] == 1 and out["toplam"] == 1, (
        f"INC-C-28 {komut}: İptal sonrası açık uygulama ölü backend'de kaldı: {out}"
    )
    assert out["sonra"]["ekran"] == "s-ready" and out["busy"] is False and out["hata"] is None, out


# ── INC-C-34 (3) (R243 erken inceleme C:G5b-6 — DG-3 / G5b6-GY-2): Duraklat → "Devam Et". İlk tur backend'i durdurdu; devam turu bayrağı baştan
# sıfırlıyordu → o tur `Err` dönerse (ağ koptu · kurulum kilidi başka pencerede) açık uygulama penceresi ölü backend'de kalıyordu.
_DEVAM_KOLLARI = {
    "onar": ("repair", "doRepair()"),
    "profil": ("install_and_launch", 'doInstall(["vet"])'),
    "guncelleme": ("apply_runtime_update", "tryRuntimeUpdate()"),
}
_DEVAM = r"""
  $("btn-resume").onclick(); await bekle(); OUT.devam = { cagri: say(), ekran: EKRAN, duraklat: gor("btn-pause") };
  __ARADA__
  reddet("__KOMUT__", __HATA__); await bekle();
  OUT.cagri = say(); if (OUT.cagri) coz("start_installed", { status: "ok" }); await bekle();
  OUT.sonra = durum(); OUT.hata = hata(); OUT.calisiyor = appRunning; OUT.busy = busy; OUT.toplam = say();
  // sonraki BAĞIMSIZ tur durdurmadan ÖNCE reddedildi (kurulum kilidi) → eski bayrak başlatma tetiklemez
  __CAGRI__; await bekle(); reddet("__KOMUT__", "kilit"); await bekle(); OUT.bagimsiz = say() - OUT.toplam;
"""


def _devam_et(tmp_path, kol: str, acik: str = "true", hata: str = '"ag koptu"', arada: str = "") -> dict:
    komut, cagri = _DEVAM_KOLLARI[kol]
    s = _KAPANAN.split("__ARA__")[0].replace("tryRuntimeUpdate()", cagri)
    s = s.replace("CEVAP.start_installed =", f'CEVAP.{komut} = "ertele"; CEVAP.start_installed =')
    s = s.replace("__YANIT__", f'coz("{komut}", {{ status: "paused" }}); await akis')
    s = s.replace("__ACIK__", acik).replace("__ESKI__", "true")
    devam = _DEVAM.replace("__ARADA__", arada).replace("__KOMUT__", komut).replace("__HATA__", hata)
    return _kos(s + devam.replace("__CAGRI__", cagri), tmp_path)


@_node_gerek
@pytest.mark.parametrize("kol", sorted(_DEVAM_KOLLARI))
def test_KRITIK_INC_C34_DEVAM_ET_turu_HATA_donerse_de_ACIK_uygulama_yeniden_baslatilir(tmp_path, kol):
    out = _devam_et(tmp_path, kol)
    assert out["devam"] == {"cagri": 0, "ekran": "s-install", "duraklat": True}, f"düzenek devam turunu kuramadı: {out}"
    assert out["cagri"] == 1 and out["toplam"] == 1, (
        f"INC-C-34 (3) {kol}: devam turu hata döndü, açık uygulama ilk turda durdurulan (ölü) backend'de kaldı: {out}"
    )
    assert out["sonra"]["ekran"] == "s-ready" and out["busy"] is False and out["calisiyor"] is True, out
    assert out["hata"] == "ag koptu", f"{kol}: hatanın nedeni yeniden başlatmayla kayboldu: {out}"
    assert out["bagimsiz"] == 0, (
        f"{kol}: backend durdurulmadan reddedilen sonraki tur uygulamayı yeniden başlattı: {out}"
    )


@_node_gerek
@pytest.mark.parametrize("kol", sorted(_DEVAM_KOLLARI))
def test_KRITIK_INC_C34_DEVAM_ET_hatasinda_KAPALI_pencere_ve_ONARIM_yolu_kendiliginden_BASLATILMAZ(tmp_path, kol):
    """Karşıt kollar: pencere bu arada kapatıldıysa açılmaz; Rust "kendiliğinden başlatılamaz" derse (INC-C-35: açılım yarıda kaldı · geri
    alınamadı · kilit başka pencerede) başlatılmaz. İkisinde de hata ekranda kalır."""
    kapali = _devam_et(tmp_path, kol, acik="false")
    assert kapali["cagri"] == 0 and kapali["hata"] == "ag koptu" and kapali["calisiyor"] is False, kapali
    onarim = _devam_et(tmp_path, kol, arada="CEVAP.kendiliginden_baslatilabilir = false;")
    assert onarim["cagri"] == 0 and onarim["hata"] == "ag koptu", onarim


@_node_gerek
@pytest.mark.parametrize("kol", sorted(_DEVAM_KOLLARI))
def test_KRITIK_INC_C34_DEVAM_ET_turu_yine_DURAKLATILIRSA_beklenir_BASARIDA_ikinci_kez_baslatilmaz(tmp_path, kol):
    """İki kez duraklatma: ikinci duraklatmada da başlatılmaz (Devam Et beklenir). Başarıyla biten devam turunda Rust uygulamayı kendisi açtı →
    "Başlat" yeniden çağrılmaz; sonraki BAĞIMSIZ turun durdurmadan ÖNCEKİ reddi de eski bayrakla başlatma tetiklemez."""
    komut, cagri = _DEVAM_KOLLARI[kol]
    ikinci = f'coz("{komut}", {{ status: "paused" }}); await bekle(); OUT.ikinci = [say(), EKRAN]; $("btn-resume").onclick(); await bekle();'
    basari = f"""
  coz("{komut}", {{ status: "ready" }}); await bekle(); pencereOlayi(); await bekle(); OUT.basari = [say(), EKRAN, busy];
  {cagri}; await bekle();"""
    out = _devam_et(tmp_path, kol, arada=ikinci + basari)
    assert out["ikinci"] == [0, "s-install"], f"ikinci duraklatmada uygulama kendiliğinden başlatıldı: {out}"
    assert out["basari"] == [0, "s-ready", False], f"başarılı devam turundan sonra yeniden başlatıldı: {out}"
    assert out["cagri"] == 0 and out["hata"] == "ag koptu", (
        f"bitmiş akışın bayrağı bağımsız turda uygulamayı başlattı: {out}"
    )


# ── INC-C-35 (2)(3)(7) (R243 erken inceleme C:G5b-7 — DG-2 / GY-1 / GY-2 / GY-5): kendiliğinden başlatmadan önce Rust'a sorulur
# (`kendiliginden_baslatilabilir`: ağaç yapısal sağlam + açılım bitmiş + kurulum kilidi boş + "GERİ ALINAMADI" yok — kararın kendisi Rust
# testlerinde). Yarım ağaç başlatılınca "Uygulama bileşenleri bulunamadı" hatası, Onar'ın asıl hatasını (disk dolu …) EZİYORDU.


@_node_gerek
@pytest.mark.parametrize("sorgu", ["false", '() => { throw new Error("komut yok"); }', "undefined", '"true"'])
@pytest.mark.parametrize("kol", sorted(_DEVAM_KOLLARI))
def test_KRITIK_INC_C35_kurulum_YARIM_ya_da_KILITLIYSE_baslatilmaz_ASIL_hata_EKRANDA_kalir(tmp_path, kol, sorgu):
    """Yanıt "hayır" · komut düştü · anlaşılmaz yanıt: hepsinde başlatılmaz (güvenli yön) ve akışın kendi hatası görünür kalır."""
    ara = f"CEVAP.kendiliginden_baslatilabilir = {sorgu}; OUT.onceSorgu = {_SORGU};"
    out = _devam_et(tmp_path, kol, hata='"C35 asil hata"', arada=ara)
    assert out["onceSorgu"] == 0, f"{kol}: duraklatılmışken sorulmamalı (akış bitmedi): {out}"
    assert out["cagri"] == 0 and out["toplam"] == 0, f"INC-C-35 (2)(3) {kol}: uygulama kendiliğinden başlatıldı: {out}"
    assert out["hata"] == "C35 asil hata", f"INC-C-35 (2) {kol}: asıl hata ekrandan silindi: {out}"
    assert out["sonra"]["ekran"] == "s-ready" and out["busy"] is False, out


@_node_gerek
@pytest.mark.parametrize("kol", sorted(_DEVAM_KOLLARI))
def test_KRITIK_INC_C35_onarim_YOLUNU_anan_ama_kurulumu_BOZMAYAN_hatada_ACIK_uygulama_baslatilir(tmp_path, kol):
    """(7) "eski model dosyası silinemedi … ‘Ayarlar’ › ‘Kurulumu onar’" iletisi GERİ ALINAMADI ile aynı yolu söyler ama kurulum sağlamdır:
    karar metinden verilince açık uygulama ölü backend'de kalıyordu (ACİL DURDUR ve sensörler çalışmaz)."""
    out = _devam_et(tmp_path, kol, hata='`silinemedi: ‘${t().bakim}’ › ‘${t().repair}’`')
    x = _katalog("tr")
    assert out["cagri"] == 1 and out["calisiyor"] is True, f"INC-C-35 (7) {kol}: uygulama yeniden başlatılmadı: {out}"
    assert out["hata"] == f"silinemedi: ‘{x['bakim']}’ › ‘{x['repair']}’", out


@_node_gerek
@pytest.mark.parametrize("engel", _BASKA_IS)
def test_INC_C35_sorgu_GEC_donerken_kullanici_BASKA_ise_gectiyse_baslatilmaz(tmp_path, engel):
    """GEÇ GELEN VERİ (S-242.5): sorgunun yanıtı beklenirken kullanıcı başka ekrana / işe geçti → "Başlat" onun ekranını ele geçirmez.
    Karşıt: geçmediyse geç yanıt da başlatır."""
    s = _KAPANAN.split("__ARA__")[0].replace("__YANIT__", _COZ % ("failed", ', reason: "eski hata"'))
    s = s.replace("__ESKI__", "true").replace("__ACIK__", "true")
    s = s.replace("CEVAP.kendiliginden_baslatilabilir = true;", 'CEVAP.kendiliginden_baslatilabilir = "ertele";')
    son = 'OUT.once = say(); __E__; coz("kendiliginden_baslatilabilir", true); await bekle(); OUT.cagri = say(); OUT.hata = hata();'
    assert _kos(s + son.replace("__E__", engel), tmp_path) == {"once": 0, "cagri": 0, "hata": None}
    son += 'coz("start_installed", { status: "ok" }); await bekle(); OUT.hata = hata();'
    assert _kos(s + son.replace("__E__", ""), tmp_path) == {"once": 0, "cagri": 1, "hata": "eski hata"}


@_node_gerek
@pytest.mark.parametrize(("kurulu", "ekran"), [("true", "s-ready"), ("false", "s-select")])
def test_KRITIK_INC_C35_ONAR_acilimin_ORTASINDA_iptal_edildiyse_ortam_YENIDEN_okunur(tmp_path, kurulu, ekran):
    """(2) Onar canlı ağacı silip açar; açarken iptal → kurulum yok. Ortam yeniden okunmadan "Hazır!" deniyordu (Başlat düşer)."""
    s = f"""
  manifestRaw = '{{"m":1}}'; baseInstalled = true; installed = ["vet"]; CEVAP.repair = "ertele"; CEVAP.app_window_open = false;
  const akis = doRepair(); await bekle();
  refreshEnv = async () => {{ baseInstalled = {kurulu}; installed = ["vet"]; return {{}}; }};
  coz("repair", {{ status: "cancelled" }}); await akis; await bekle(); OUT.ekran = EKRAN; OUT.busy = busy;
"""
    assert _kos(s, tmp_path) == {"ekran": ekran, "busy": False}


# INC-C-35 (4) (C:G5b-7): bayrak yalnız DURAKLATILMIŞKEN true kalır; o arada kullanıcı "Başlat"la uygulamayı kendisi açtıysa ya da çıkış yaptıysa
# duraklatılan akışın borcu biter — sonraki BAĞIMSIZ turun durdurmadan önceki reddi (kilit) çalışan uygulamayı yeniden başlatıp öne atmaz.
_BAYRAK = r"""
  manifestRaw = '{"m":1}'; CEVAP.repair = "ertele"; CEVAP.start_installed = "ertele"; CEVAP.app_window_open = true;
  CEVAP.kendiliginden_baslatilabilir = true; __CIKIS_YANITI__
  const say = () => KAYIT.cagri.filter((c) => c === "start_installed").length;
  const akis = doRepair(); await bekle(); coz("repair", { status: "paused" }); await akis; await bekle(); OUT.duraklat = [say(), EKRAN];
  EKRAN = "s-ready"; __ARA__; await bekle();
  const once = say(); EKRAN = "s-ready"; doRepair(); await bekle(); reddet("repair", "kilit"); await bekle(); OUT.sonra = say() - once;
"""
_BASLAT_ADIMI = '$("btn-start").onclick(); await bekle(); %s("start_installed", "yanit")'


@_node_gerek
@pytest.mark.parametrize(
    ("ara", "yanit", "beklenen"),
    [
        (_BASLAT_ADIMI % "coz", "", 0),  # Başlat BAŞARILI
        ('$("btn-logout").onclick(); await KAYIT.onay[0].cb(); authed = true', "", 0),
        (
            '$("btn-logout").onclick(); await KAYIT.onay[0].cb(); authed = true',
            'CEVAP.auth_logout = new Error("ag");',
            0,
        ),
        (_BASLAT_ADIMI % "reddet", "", 1),  # Başlat DÜŞTÜ → arka uç hâlâ kapalı: borç sürer
        ("", "", 1),
    ],
    ids=["baslat_basarili", "cikis", "cikis_aginda_hata", "baslat_dustu", "karsit"],
)
def test_KRITIK_INC_C35_bayrak_BASARILI_Baslat_ve_CIKISTA_duser(tmp_path, ara, yanit, beklenen):
    h = d.ham()
    i = h.index('$("btn-logout").onclick = () => askConfirm(')
    cikis = "function setAuthUi() {}\n" + h[i : h.index("{ danger: true });", i) + len("{ danger: true });")]
    s = _BAYRAK.replace("__ARA__", ara).replace("__CIKIS_YANITI__", yanit)
    out = d.kos(_GOZ + s, [*_parcalar(), cikis], tmp_path, ad="c35bayrak")
    assert out["duraklat"] == [0, "s-install"], f"düzenek duraklatmayı kuramadı: {out}"
    assert out["sonra"] == beklenen, f"INC-C-35 (4): bağımsız turun reddinden sonra başlatma sayısı yanlış: {out}"


# ── INC-C-37 (2) (R243 erken inceleme C:G5b-8 — GY-1 / DG-1): Rust "kendiliğinden başlatılamaz" deyince HATASI OLMAYAN kollarda (iptal · duraklat →
# İptal · geri alındı · yalnız model güncellendi) arayüz sessizce çıkıyordu: arka uç kapalı, başlatıcı "PEMF Vet çalışıyor" diyordu.
_KAPALI = r"""
  const hazir = () => ({ baslik: $("t-ready-title").textContent, alt: $("t-ready-lead").textContent, dugme: $("t-start").textContent });
  OUT.kapali = hazir(); OUT.panel = !$("bakim").hidden;
  await syncRunningState(); OUT.odak = hazir(); // pencere odağı "açık" der — sayfa ölü arka uçta, "çalışıyor" yazılmaz
  __SONRA__
"""


def _kapali(tmp_path, kol: str, sonra: str = "", dil: str = "tr", sorgu: str = "false") -> dict:
    """`kol`: `_KOLLAR` (güncelleme) ya da `repair` / `install_and_launch` / `repair_duraklat` (İptal)."""
    s = _KAPANAN + _KAPALI.replace("__SONRA__", sonra)
    s = s.replace("CEVAP.kendiliginden_baslatilabilir = true;", f"CEVAP.kendiliginden_baslatilabilir = {sorgu};", 1)
    if kol in _KOLLAR:
        yanit, ara, _, _ = _KOLLAR[kol]
    else:
        komut = kol.removesuffix("_duraklat")
        s = s.replace("tryRuntimeUpdate()", "doRepair()" if komut == "repair" else 'doInstall(["vet"])', 1)
        s = s.replace("CEVAP.start_installed =", f'CEVAP.{komut} = "ertele"; CEVAP.start_installed =', 1)
        yanit = f'coz("{komut}", {{ status: "{"paused" if kol.endswith("_duraklat") else "cancelled"}" }})'
        ara = _IPTAL if kol.endswith("_duraklat") else ""
    s = s.replace("__YANIT__", yanit).replace("__ARA__", ara).replace("__ACIK__", "true").replace("__ESKI__", "true")
    return _kos(s.replace("__BASLAT__", ""), tmp_path, dil=dil)


def _hazir(dil: str, calisiyor: bool) -> dict:
    x = _katalog(dil)
    if calisiyor:
        return {"baslik": "PEMF Vet", "alt": x["runningLead"], "dugme": x["backToApp"]}
    return {"baslik": x["readyTitle"], "alt": x["readyLead"], "dugme": x["start"]}


@_node_gerek
@pytest.mark.parametrize("sorgu", ["false", '() => { throw new Error("komut yok"); }'])
@pytest.mark.parametrize(
    "kol", ["iptal", "noop", "geri_alindi", "duraklat_iptal", "repair", "repair_duraklat", "install_and_launch"]
)
def test_KRITIK_INC_C37_HATASIZ_kolda_baslatilmayan_uygulama_SESSIZ_kalmaz_CALISIYOR_denmez(tmp_path, kol, sorgu):
    out = _kapali(tmp_path, kol, sorgu=sorgu)
    x = _katalog("tr")
    assert out["cagri"] == 0 and out["sonra"]["ekran"] == "s-ready" and out["busy"] is False, out
    assert out["hata"] == x.get("uygulamaKapaliKaldi", "ANAHTAR YOK"), (
        f"{kol}: uygulamanın kapalı kaldığı söylenmedi: {out}"
    )
    assert out["panel"] is True, f"{kol}: ileti 'Kurulumu onar' diyor ama Ayarlar paneli kapalı: {out}"
    assert out["kapali"] == out["odak"] == _hazir("tr", False), f"{kol}: arka uç kapalıyken 'çalışıyor' deniyor: {out}"
    not_ = _KOLLAR[kol][2] if kol in _KOLLAR else None
    assert out["sonra"]["bildirim"] == (x[not_] if not_ else None), f"{kol}: neden notu ezildi: {out}"


def test_INC_C37_ileti_KAPALI_oldugunu_ve_IKI_yolu_da_soyler_dugme_adlariyla():
    for dil, kapali in (("tr", "kapalı"), ("en", "closed")):
        x = json.loads((d.KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]
        m = x.get("uygulamaKapaliKaldi", "")
        assert kapali in m, f"{dil}: {m!r}"
        onar, baslat = m.find(f"‘{x['bakim']}’ › ‘{x['repair']}’"), m.find(f"‘{x['start']}’")
        assert -1 < onar < baslat, f"{dil}: onarım yolu / Başlat düğmesi gerçek adıyla söylenmiyor: {m!r}"


@_node_gerek
def test_KRITIK_INC_C37_akisin_KENDI_hatasi_varsa_ileti_onu_EZMEZ_baslik_yine_CALISIYOR_demez(tmp_path):
    out = _kapali(tmp_path, "hata")
    assert out["hata"] == "model kilitli", f"asıl neden ezildi: {out}"
    assert out["kapali"] == out["odak"] == _hazir("tr", False), out


# Kapalı durumu ne düşürür: gerçekten yeniden açılma (Başlat · üç akışın başarısı) ya da pencerenin kapanıp yeniden açılması. Düşen "Başlat" ve
# arka ucu hiç durdurmadan reddedilen akış (kilit) DÜŞÜRMEZ.
_ODAK = "await syncRunningState(); OUT.son = hazir();"
_ACILIR = {
    "baslat": '$("btn-start").onclick(); await bekle(); coz("start_installed", "u"); await bekle();',
    "onar": 'CEVAP.repair = "ertele"; doRepair(); await bekle(); coz("repair", { status: "ready" }); await bekle();',
    "profil": 'CEVAP.install_and_launch = "ertele"; doInstall(["vet"]); await bekle(); coz("install_and_launch", { status: "ready" }); await bekle();',
    "guncelleme": 'tryRuntimeUpdate(); await bekle(); coz("apply_runtime_update", { status: "ready" }); await bekle(); pencereOlayi(); await bekle();',
    "pencere_kapandi": "CEVAP.app_window_open = false; await syncRunningState(); CEVAP.app_window_open = true;",
}


@_node_gerek
@pytest.mark.parametrize("yol", sorted(_ACILIR))
def test_KRITIK_INC_C37_uygulama_YENIDEN_acilinca_CALISIYOR_geri_gelir(tmp_path, yol):
    out = _kapali(tmp_path, "iptal", sonra=_ACILIR[yol] + _ODAK)
    assert out["odak"] == _hazir("tr", False), out
    assert out["son"] == _hazir("tr", True), f"{yol}: uygulama açıldı, başlatıcı hâlâ kapalı gösteriyor: {out}"


@_node_gerek
@pytest.mark.parametrize(
    ("adim", "hata"),
    [
        (
            '$("btn-start").onclick(); await bekle(); reddet("start_installed", "acilamadi"); await bekle();',
            "acilamadi",
        ),
        ('CEVAP.repair = "ertele"; doRepair(); await bekle(); reddet("repair", "kilit"); await bekle();', "kilit"),
    ],
    ids=["baslat_dustu", "onar_kilitte"],
)
def test_KRITIK_INC_C37_arka_uc_ACILMADIYSA_CALISIYOR_denmez(tmp_path, adim, hata):
    out = _kapali(tmp_path, "iptal", sonra=adim + _ODAK + "OUT.sonHata = hata();")
    assert out["son"] == _hazir("tr", False) and out["sonHata"] == hata, out


@_node_gerek
def test_KRITIK_INC_C37_sonraki_iptalde_yeniden_SORULUR_uygunsa_baslatilir(tmp_path):
    """Kapalı işareti sonraki akışın kararını kilitlemez: engel kalktıysa (kilit boşaldı) açık pencere yine canlı arka uca bağlanır."""
    adim = """CEVAP.kendiliginden_baslatilabilir = true; CEVAP.repair = "ertele"; doRepair(); await bekle();
  coz("repair", { status: "cancelled" }); await bekle(); OUT.yeni = say(); coz("start_installed", "u"); await bekle(); OUT.sonHata = hata();"""
    out = _kapali(tmp_path, "iptal", sonra=adim + _ODAK)
    assert out["yeni"] == 1 and out["son"] == _hazir("tr", True) and out["sonHata"] is None, out


@_node_gerek
def test_INC_C37_sorgu_GEC_donerken_kullanici_BASKA_ise_gectiyse_ileti_o_ise_YAZILMAZ(tmp_path):
    """GEÇ GELEN VERİ (S-242.5): "hayır" yanıtı geç geldi. Yeni iş sürüyorsa dokunulmaz (o iş kendi sonucunu yazar); başka ekrandaysa ileti
    yazılmaz ama Hazır'a dönünce "çalışıyor" denmez."""
    s = _KAPANAN.split("__ARA__")[0].replace("__YANIT__", _COZ % ("cancelled", ""))
    s = s.replace("__ESKI__", "true").replace("__ACIK__", "true")
    s = s.replace("CEVAP.kendiliginden_baslatilabilir = true;", 'CEVAP.kendiliginden_baslatilabilir = "ertele";')
    son = '__E__; coz("kendiliginden_baslatilabilir", false); await bekle(); OUT.hata = hata(); OUT.acik = appRunning;'
    assert _kos(s + son.replace("__E__", "busy = true"), tmp_path) == {"hata": None, "acik": True}
    assert _kos(s + son.replace("__E__", 'EKRAN = "s-select"'), tmp_path) == {"hata": None, "acik": False}
    out = _kos(s + son.replace("__E__", ""), tmp_path)
    assert out == {"hata": _katalog("tr").get("uygulamaKapaliKaldi", "ANAHTAR YOK"), "acik": False}, out


# INC-C-37 (3) (DG-2, G5b-8 gerilemesi): `installed_profiles.json`'u olmayan SAĞLAM eski kurulumda Onar iptali "Hazır!" yerine seçim ekranına
# düşürüyor, açık uygulama ölü arka uçta kalıyordu. Onar profil seçmez → yalnız kurulumun kendisi sorulur (`bootLocal` ile aynı).
@_node_gerek
@pytest.mark.parametrize("duraklat", [False, True], ids=["iptal", "duraklat_iptal"])
@pytest.mark.parametrize(("kurulu", "beklenen"), [("true", ["s-ready", 1]), ("false", ["s-select", 0])])
def test_KRITIK_INC_C37_ONAR_iptali_profil_KAYDI_olmayan_SAGLAM_kurulumda_HAZIRa_doner(
    tmp_path, kurulu, beklenen, duraklat
):
    yanit = 'coz("repair", { status: "cancelled" })'
    if duraklat:
        yanit = 'coz("repair", { status: "paused" }); await bekle(); $("btn-cancel").onclick()'
    s = f"""
  manifestRaw = '{{"m":1}}'; baseInstalled = true; installed = []; CEVAP.repair = "ertele"; CEVAP.app_window_open = true;
  CEVAP.kendiliginden_baslatilabilir = true; CEVAP.start_installed = "ertele";
  refreshEnv = async () => {{ baseInstalled = {kurulu}; installed = []; return {{}}; }};
  doRepair(); await bekle(); {yanit}; await bekle();
  const n = KAYIT.cagri.filter((c) => c === "start_installed").length; if (n) coz("start_installed", "u"); await bekle(); OUT.son = [EKRAN, n];
"""
    assert _kos(s, tmp_path) == {"son": beklenen}


@_node_gerek
@pytest.mark.parametrize(("kurulu", "beklenen"), [("[]", "s-select"), ('["vet"]', "s-ready")])
def test_KARSIT_INC_C37_ILK_profil_kurulumunda_duraklat_iptal_SECIM_ekranina_doner(tmp_path, kurulu, beklenen):
    """Yukarıdaki kuralın sınırı: profil kaydını yok sayma YALNIZ Onar içindir. Hiç profili kurulu değilken ilk profil kurulumu duraklatılıp
    iptal edilirse "Hazır!" denmez (başlatılacak profil yok); profili olan kurulumda Hazır'a dönülür."""
    s = f"""
  manifestRaw = '{{"m":1}}'; baseInstalled = true; installed = {kurulu}; CEVAP.install_and_launch = "ertele"; CEVAP.app_window_open = false;
  refreshEnv = async () => {{ baseInstalled = true; installed = {kurulu}; return {{}}; }};
  doInstall(["vet"]); await bekle(); coz("install_and_launch", {{ status: "paused" }}); await bekle(); OUT.ara = [EKRAN, gor("btn-resume")];
  $("btn-cancel").onclick(); await bekle(); OUT.son = EKRAN;
"""
    assert _kos(s, tmp_path) == {"ara": ["s-install", True], "son": beklenen}
