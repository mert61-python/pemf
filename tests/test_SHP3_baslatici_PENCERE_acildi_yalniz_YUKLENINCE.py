# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SHP-3 (sahip 21-12, ekran görüntüsü; 2.4.1 → 2.4.2 geçişi) — başlatıcı güncelleme sonrası açılış: başlık "Başlatılıyor…" iken %100 +
"hazır — uygulama penceresi açıldı" yazıyordu, pencere ise yoktu (ölçüm: backend 21:51:11'de açıldı, pencereye oturum devri 21:52:02 = 51 sn).

KÖK: `applyProgress` "ready" adımı = backend SAĞLIKLI; ardından güncellemede kart yazılımı kararı (en çok 45 sn — kart takılı değilse bütçenin
TAMAMI; çekirdek kolu `launcher/core/src/backend.rs` testleri), oturum devri ve pencerenin sayfa yüklemesi gelir. İstenen: pencere GERÇEKTEN
yüklenene dek dürüst yazı + belirsiz çubuk; "açıldı", %100 ve 4/4 "Yeniden başlatılıyor" YALNIZ sayfa yükleme bitişinde (`pemf://uygulama-penceresi-yuklendi`);
bu aşamada işe yaramayan Duraklat / İptal gizli. Aynı yazı normal "Başlat"ta da kullanılıyordu → o yol da dürüst. GEÇ GELEN VERİ: olay geç /
hiç gelmezse / erken gelirse sıra testleri. Düzenek: `tests/baslatici_sira_duzenegi.py` (GERÇEK işlevler, sahte DOM, Rust yanıt sırası senaryoda).
"""

import json
import re

import baslatici_sira_duzenegi as d
import capraz
import pytest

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
        )
    ]
    p += [d.varsa_islev(h, imza) for imza in ("function baslatmaBitir()", "function baslatmaDurumu(port)")]
    p.append(d.atama(h, "const fmtEta = (sec) => {"))
    # GERÇEK `indet` (düzenekteki boş sahteyi ezer — sahte `function` bildirimi, gerçek `const` ile çakışmasın diye atama)
    p.append(d.satir(h, "const indet = (on) =>").replace("const indet =", "indet =", 1))
    p += [d.fonksiyon(h, imza) for imza in _ISLEVLER]
    p += [d.varsa_islev(h, imza) for imza in _YENI]
    p.append(d.atama(h, '$("btn-start").onclick = async () => {'))
    p.append(
        "function renderChips() {} function depolamaCiz() {}"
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


# ── INC-C-18 (erken inceleme C-G5-L, C-G5L-7 = T·C-G5L-4): `noop`ta Rust backend'i durdurup (E-stop → kill) yeniden BAŞLATMIYOR — açık
# uygulama penceresi ölü backend'e bağlı kalıyordu, UI "Uygulama güncellendi" diyordu. Pencere açıksa akış bitince uygulama yeniden
# başlatılır (GERÇEK btn-start → start_installed); pencere kapalıysa açılmaz.
_NOOP = """
  manifestRaw = '{"m":1}'; CEVAP.check_runtime_update = { needed: true, cached: true }; CEVAP.apply_runtime_update = "ertele";
  CEVAP.start_installed = "ertele"; appRunning = __ACIK__;
  const akis = tryRuntimeUpdate(); await bekle();
  coz("apply_runtime_update", { status: "noop" }); await akis; await bekle();
  OUT.cagri = KAYIT.cagri.filter((c) => c === "start_installed").length; OUT.ekran = EKRAN;
  if (OUT.cagri) { coz("start_installed", { status: "ok" }); await bekle(); }
  OUT.sonra = durum(); OUT.calisiyor = appRunning; OUT.busy = busy;
"""


@_node_gerek
def test_KRITIK_INC_C18_noop_guncellemede_ACIK_uygulama_YENIDEN_baslatilir(tmp_path):
    out = _kos(_NOOP.replace("__ACIK__", "true"), tmp_path)
    assert out["cagri"] == 1, (
        f"INC-C-18: noop backend'i durdurdu, açık uygulama yeniden başlatılmadı (ölü backend): {out}"
    )
    assert out["sonra"]["ekran"] == "s-ready" and out["busy"] is False, out


@_node_gerek
def test_INC_C18_noop_guncellemede_KAPALI_uygulama_kendiliginden_ACILMAZ(tmp_path):
    out = _kos(_NOOP.replace("__ACIK__", "false"), tmp_path)
    x = _katalog("tr")
    assert out["cagri"] == 0, f"pencere kapalıyken uygulama kendiliğinden açıldı: {out}"
    assert out["sonra"]["ekran"] == "s-ready" and out["sonra"]["bildirim"] == x["rtDone"], out
