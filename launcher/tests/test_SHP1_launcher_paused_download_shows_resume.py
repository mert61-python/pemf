# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SHP-1 (sahip 21-12, ekran görüntüsü; 2.4.1 kurulu, 2.4.2 kodunda da AYNI) — başlatıcı: arka plan güncelleme indirmesi DURAKLATILINCA bildirim
"Devam et ile kaldığı yerden sürer" diyor ama DÜĞME YOKTU → kullanıcı başlatıcıyı kapatıp açmak zorundaydı.

KÖK (`index.html:prefetchSonucIsle` "paused" kolu): `notice(rtBgPaused)` kutunun içini `textContent = ""` ile yeniden yazıyor → çubuk + `#bg-pause` /
`#bg-cancel` ağaçtan sökülüyor, ardından `bgButonlariYaz` düğme bulamayıp dönüyordu. İstenen: duraklatılmışken Devam et + İptal HER ZAMAN görünür
(uygulama çalışırken "Uygulamaya dön" ekranında, pencere yeniden odaklanınca / açılınca ve ağ geri gelince de); çubuk SON yüzdede kalır.

ORTAK SIRA TESTİ (R4-C.2 ile): ağ geri gelince bildirim kutusunu temizleyen yollar (`bootNetwork`, oturumsuz `agiYenidenDene`) duraklatılmış
indirmenin kartını SİLMEZ. Düzenek: `tools/testkit/src/pemf_testkit/launcher_order_rig.py` (GERÇEK işlevler, sahte DOM ağacı, olay sırası senaryoda).
"""

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import launcher_order_rig as d

_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")

_ISLEVLER = [
    "function kutuyuDevral()",  # INC-C-14: notice / clearNotice kutuyu bununla devralır
    "function notice(msg, onRetry)",
    "function clearNotice()",
    "function stopPrefetchPoll()",
    "function bgButonlariYaz()",
    "function prefetchSonucIsle(r)",
    "function bgTemizle()",
    "function bgDenetimKur(box)",
    "function renderPrefetch(p)",
    "async function katmanlariIndir()",
    "function startPrefetchPoll()",
    "function startKapisiKapaliMi()",
    "function startEtiketi(x)",
    "function setRunningUi(on)",
    "async function syncRunningState()",
    "function agDenemeyiPlanla(hemen)",
    "async function agiYenidenDene()",
    "async function bootNetwork(env)",
    "function depolamaCiz()",
    "function onbellekEngeli()",
    "async function depolamaYenile()",
    "function manifestiAta(raw)",
    "function boyutlariAta(info)",  # R4-C.4: bootNetwork kart boyutları
]
# Düzeltmeyle GELEN işlevler (eski kaynakta yok → önce-KIRMIZI davranışta kırmızı verir, çökmez).
_YENI = [
    "function bgNotYaz(metin)",
    "function bgDuraklatildiYaz()",
    "function agNotunuKaldir()",
    "function duraklatilmisKartCizilebilir()",  # INC-C-6
    "function agNotuYaz(msg, onRetry)",  # INC-C-9
]


def _parcalar() -> list[str]:
    h = d.ham()
    satirlar = [
        "const tf = (k, p) =>",
        "const fmtPct = (p) =>",
        "const fmtBytes = (n) =>",
        "const fmtSpeed = (bps) =>",
        "const pkgLabel = (what) =>",
        "let prefetchTimer = null, prefetchSeen = false",
        "let prefetchDuraklatildi = false, prefetchIptalEdildi = false;",
        "const AG_DENEME_MS = ",
        "let agDenemeTimer = null;",
        "let agDenemeSayac = 0;",
        "let agDeneniyor = false;",
        "let depolamaSon = null;",
        "let depolamaSira = 0;",
    ]
    p = [d.satir(h, s) for s in satirlar]
    p.append(d.varsa_satir(h, "let prefetchSonIlerleme = null;"))
    p.append(d.varsa_satir(h, "let prefetchOturumIptal = false;"))  # INC-C-8
    p.append(d.varsa_satir(h, "let prefetchIptalManifesti = null;"))  # INC-C-18 (C-G5L-4)
    p.append(d.varsa_satir(h, "let baslatSuruyor = false;"))  # INC-C-18 (C-G5L-5)
    p.append(d.varsa_satir(h, "let agNotuGorunur = false;"))  # INC-C-9
    p.append(d.atama(h, "const fmtEta = (sec) => {"))
    p += [d.fonksiyon(h, imza) for imza in _ISLEVLER]
    p += [d.varsa_islev(h, imza) for imza in _YENI]
    p.append(d.atama(h, '$("btn-start").onclick = async () => {'))
    return p


# Kartın gözlemi: not metni, düğmeler (AĞAÇTA mı, görünür mü, etiketi), çubuk yüzdesi + genişliği.
_KART = r"""
function kart() {
  const box = $("notice");
  const msg = box.children.find((c) => !["bgline", "bgsub", "bgact"].some((k) => c.classList.contains(k)));
  const dug = (id) => { const e = $(id); return e ? { gorunur: gorunur(e), etiket: e.textContent } : null; };
  const bar = box.querySelector(".bgbar"), i = bar ? bar.querySelector("i") : null;
  return { gorunur: !box.hidden, metin: msg ? msg.textContent : null, devam: dug("bg-pause"), iptal: dug("bg-cancel"),
    yuzde: box.querySelector(".bgpct") ? box.querySelector(".bgpct").textContent : null, genislik: i ? i.style.width : null,
    alt: box.querySelector(".bgsub") ? box.querySelector(".bgsub").textContent : null };
}
const GB = 1073741824;
const ILERLEME = (pay) => ({ step: "downloading", what: "Güncelleme", done: pay * GB, total: GB });
// Rust: indirme başlar, ilerleme %42'ye gelir, kullanıcı Duraklat'a basar → `prefetch_runtime_update` {status:"paused"} döner.
async function indirVeDuraklat() {
  CEVAP.prefetch_runtime_update = "ertele"; let p = ILERLEME(0.40); CEVAP.get_prefetch_progress = () => p;
  manifestRaw = '{"m":1}';
  katmanlariIndir(); await bekle(); await aralikTik();
  SAAT = 1000; p = ILERLEME(0.42); await aralikTik(); OUT.indiriyor = kart();  // 1 sn'de 0,02 GB → hız + kalan süre yazılır
  await $("bg-pause").onclick(); await bekle();
  CEVAP.get_prefetch_progress = null; coz("prefetch_runtime_update", { status: "paused" }); await bekle();
  return (yeni) => { p = yeni; CEVAP.get_prefetch_progress = () => p; };
}
"""


def _kos(senaryo: str, tmp_path, dil: str = "tr") -> dict:
    return d.kos(_KART + senaryo, _parcalar(), tmp_path, dil=dil, ad="shp1")


def _yuzde(n: int, x: dict) -> str:
    """YENİ-C8: yüzde ekran dilinin yazımıyla (TR «%42», EN «42%»); `x` = o dilin kataloğu."""
    return f"%{n}" if x == _katalog("tr") else f"{n}%"


def _duraklatildi_mi(k: dict, x: dict) -> None:
    assert k["gorunur"] and k["metin"] == x["rtBgPaused"], f"duraklatma notu görünmüyor: {k}"
    assert k["devam"] and k["devam"]["gorunur"] and k["devam"]["etiket"] == x["bgResume"], (
        f"SHP-1: duraklatılmışken 'Devam et' düğmesi YOK / görünmüyor (kart yeniden yazılınca söküldü): {k}"
    )
    assert k["iptal"] and k["iptal"]["gorunur"] and k["iptal"]["etiket"] == x["bgCancel"], f"İptal düğmesi YOK: {k}"
    assert k["yuzde"] == _yuzde(42, x) and k["genislik"] == "42.0%", f"çubuk son yüzdede kalmadı: {k}"


def _katalog(dil: str) -> dict:
    import json
    import re

    js = d.KATALOG.read_text(encoding="utf-8")
    return json.loads(re.search(r"=\s*(\{.*\});?\s*$", js, re.S).group(1))[dil]


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_SHP1_duraklatilinca_DEVAM_ET_ve_IPTAL_gorunur_cubuk_SON_yuzdede(tmp_path, dil):
    out = _kos("  await indirVeDuraklat(); OUT.duraklatildi = kart();", tmp_path, dil)
    x = _katalog(dil)
    i = out["indiriyor"]
    assert i["metin"] == x["rtBg"] and i["devam"]["etiket"] == x["bgPause"] and i["yuzde"] == _yuzde(42, x), i
    assert x["etaLeft"] in i["alt"], f"düzenek hız / kalan süre oluşturmadı (aşağıdaki kontrol boşa düşerdi): {i}"
    _duraklatildi_mi(out["duraklatildi"], x)
    # Duraklatılmış indirmenin hızı / kalan süresi YOKTUR (eski hız + "kaldı" yalan olurdu).
    assert x["etaLeft"] not in (out["duraklatildi"]["alt"] or ""), out["duraklatildi"]


@_node_gerek
def test_KRITIK_SHP1_DEVAM_ET_kaldigi_yerden_surer_ve_biter(tmp_path):
    """Devam et → `resume_install` + YENİ `prefetch_runtime_update` (Range ile kaldığı yerden), not yeniden "indiriliyor", çubuk ilerler."""
    out = _kos(
        """
  const ilerle = await indirVeDuraklat();
  // INC-C-8: indirmeyi başlatan açık onay (katmanlariIndir) da bayrağı sıfırlar → yalnız Devam et'ten SONRAKİ çağrılar sayılır
  const onceki = KAYIT.cagri.length;
  CEVAP.prefetch_runtime_update = "ertele"; ilerle(ILERLEME(0.43));
  await $("bg-pause").onclick(); await bekle(); await aralikTik(); OUT.surdu = kart();
  OUT.cagri = KAYIT.cagri.slice(onceki);
  coz("prefetch_runtime_update", { status: "prefetched" }); await bekle(); OUT.bitti = kart();
""",
        tmp_path,
    )
    x = _katalog("tr")
    s = out["surdu"]
    assert out["cagri"].count("resume_install") == 1 and out["cagri"].count("prefetch_runtime_update") == 1, out
    assert s["metin"] == x["rtBg"] and s["devam"]["etiket"] == x["bgPause"] and s["yuzde"] == "%43", (
        f"Devam et'ten sonra not hâlâ 'duraklatıldı' ya da çubuk ilerlemiyor: {s}"
    )
    b = out["bitti"]
    assert b["metin"] == x["rtBgDone"] and b["devam"] is None and b["yuzde"] is None, b


@_node_gerek
@pytest.mark.parametrize(
    "olay",
    [
        # Uygulama açılır (Başlat → "Uygulamaya dön" ekranı); `start_installed` GEÇ döner.
        "baslat",
        # Başlatıcı penceresi yeniden odaklanır / açılır (`focus` → syncRunningState).
        "odak",
        # Ağ gider gelir, oturum açık: `agiYenidenDene` → `bootNetwork` (eskiden `clearNotice()` kartı SİLİYORDU).
        "ag_oturumlu",
        # ORTAK SIRA (R4-C.2): oturumsuz "Çevrimdışı başlat"tan sonra ağ gelir — bildirim temizliği kartı SİLMEZ.
        "ag_oturumsuz",
    ],
)
def test_KRITIK_SHP1_SIRA_duraklatilmis_kart_sonraki_olaylarda_KALIR(tmp_path, olay):
    olaylar = {
        "baslat": """
  CEVAP.start_installed = "ertele"; const b = $("btn-start").onclick(); await bekle(); OUT.basliyor = kart();
  coz("start_installed", { status: "ok" }); await b; await bekle(); OUT.ekran = EKRAN; OUT.calisiyor = appRunning;""",
        "odak": """
  CEVAP.app_window_open = true; await syncRunningState(); await bekle(); OUT.calisiyor = appRunning;""",
        "ag_oturumlu": """
  netOffline = true; CEVAP.fetch_profiles = { raw: '{"m":2}', platform_supported: true, profiles: [], version: "2.4.3" };
  await agiYenidenDene(); await bekle(); OUT.agGeldi = !netOffline;""",
        "ag_oturumsuz": """
  netOffline = true; OTURUM = { logged_in: false }; authed = false;
  CEVAP.fetch_profiles = { raw: '{"m":2}', platform_supported: true, profiles: [], version: "2.4.3" };
  await agiYenidenDene(); await bekle(); OUT.agGeldi = !netOffline;""",
    }
    out = _kos("  await indirVeDuraklat();" + olaylar[olay] + "\n  OUT.son = kart();", tmp_path)
    x = _katalog("tr")
    if olay == "baslat":
        _duraklatildi_mi(out["basliyor"], x)
        assert out["ekran"] == "s-ready" and out["calisiyor"], out
    if olay == "odak":
        assert out["calisiyor"], out
    if olay.startswith("ag_"):
        assert out["agGeldi"], out
    _duraklatildi_mi(out["son"], x)


@_node_gerek
def test_KRITIK_SHP1_kart_SILINDIYSE_odakta_geri_gelir_ve_ilk_ilerlemeden_once_duraklatma(tmp_path):
    """(a) Duraklatılmış kartı başka bir akış kutuyla birlikte temizlediyse (`clearNotice`), pencere yeniden odaklanınca Devam et + İptal +
    son yüzde GERİ çizilir. (b) İlk ilerleme gelmeden duraklatıldıysa da düğmeler kurulur (çubuksuz)."""
    out = _kos(
        """
  await indirVeDuraklat(); clearNotice(); OUT.silindi = kart();
  await syncRunningState(); await bekle(); OUT.odak = kart();
  // (b) ayrı bir indirme: ilerleme hiç gelmeden Rust "paused" döner (paylaşılan denetim kurulum ekranında duraklatılmıştı)
  bgTemizle(); clearNotice();
  CEVAP.prefetch_runtime_update = "ertele"; CEVAP.get_prefetch_progress = null;
  katmanlariIndir(); await bekle();
  coz("prefetch_runtime_update", { status: "paused" }); await bekle(); OUT.erken = kart();
  // ağ gelir (oturum açık): düğmesi olan kart yeniden KURULMAZ (çift Devam et yok)
  netOffline = true; CEVAP.fetch_profiles = { raw: '{"m":2}', platform_supported: true, profiles: [], version: "2.4.3" };
  await agiYenidenDene(); await bekle(); OUT.erkenAg = kart(); OUT.devamSayisi = $("notice").querySelectorAll(".bgact").length;
""",
        tmp_path,
    )
    x = _katalog("tr")
    assert out["silindi"]["gorunur"] is False and out["silindi"]["devam"] is None, out["silindi"]
    _duraklatildi_mi(out["odak"], x)
    e = out["erken"]
    assert (
        e["metin"] == x["rtBgPaused"] and e["devam"] and e["devam"]["gorunur"] and e["devam"]["etiket"] == x["bgResume"]
    ), e
    assert e["iptal"] and e["iptal"]["gorunur"] and e["yuzde"] is None, e
    assert (
        out["devamSayisi"] == 1 and out["erkenAg"]["devam"]["gorunur"] and out["erkenAg"]["metin"] == x["rtBgPaused"]
    ), out


@_node_gerek
def test_SHP1_BASARISIZ_indirmenin_son_yuzdesi_SONRAKI_duraklatmaya_tasinmaz(tmp_path):
    """İndirme %42'de başarısız olur → yeni indirme ilk ilerlemeden önce duraklatılır: eski %42 çizilmez (yanlış ilerleme olurdu)."""
    out = _kos(
        """
  CEVAP.prefetch_runtime_update = "ertele"; CEVAP.get_prefetch_progress = () => ILERLEME(0.42); manifestRaw = '{"m":1}';
  katmanlariIndir(); await bekle(); await aralikTik(); coz("prefetch_runtime_update", { status: "failed" }); await bekle();
  OUT.hata = kart();
  CEVAP.get_prefetch_progress = null; katmanlariIndir(); await bekle();
  coz("prefetch_runtime_update", { status: "paused" }); await bekle(); OUT.duraklatildi = kart();
""",
        tmp_path,
    )
    x = _katalog("tr")
    assert out["hata"]["metin"] == x["rtBgFail"], out["hata"]
    k = out["duraklatildi"]
    assert k["metin"] == x["rtBgPaused"] and k["devam"]["gorunur"] and k["yuzde"] is None, (
        f"başarısız indirmenin yüzdesi taşındı: {k}"
    )


@_node_gerek
def test_SHP1_ONAY_karti_ustune_duraklatma_DEVAM_ET_yine_gorunur(tmp_path):
    """Kutuda güncelleme onay kartı (kendi `.bgact` satırı, `.nmsg` YOK) varken süren indirmenin yoklaması çubuğu + düğmeleri kartın altına
    çizer, sonra indirme duraklatılır: Devam et + İptal görünür, çubuk son yüzdede; onay kartının metni bozulmaz (yazılacak not düğümü yok)."""
    out = _kos(
        """
  const box = $("notice"); box.textContent = "";
  const b = document.createElement("div"); b.className = "onay-baslik"; b.textContent = "ONAY"; box.appendChild(b);
  const e = document.createElement("div"); e.className = "bgact"; const ev = document.createElement("button"); ev.id = "onay-evet";
  e.appendChild(ev); box.appendChild(e); box.hidden = false; manifestRaw = '{"m":1}';
  prefetchSonIlerleme = ILERLEME(0.30); renderPrefetch(prefetchSonIlerleme);
  prefetchSonucIsle({ status: "paused" }); await bekle(); OUT.k = kart(); OUT.dugme = box.querySelectorAll(".bgbtn").length;
""",
        tmp_path,
    )
    x = _katalog("tr")
    k = out["k"]
    assert (
        k["devam"]["gorunur"]
        and k["devam"]["etiket"] == x["bgResume"]
        and k["iptal"]["gorunur"]
        and k["yuzde"] == "%30"
    ), k
    assert k["metin"] == "ONAY" and out["dugme"] == 2, out


@_node_gerek
def test_SHP1_IPTAL_duraklatilmisken_de_calisir_dugmeler_kalkar(tmp_path):
    """Duraklatılmış kartta İptal → onay (uygulamanın KENDİ modalı) → `cancel_install`. Duraklatılmış indirmenin süren isteği YOKTUR (Rust
    "cancelled" dönmez) → kart kendisi "iptal edildi"ye geçer; eskiden "duraklatıldı — Devam et ile sürer" düğmesiz kalıyordu."""
    out = _kos(
        """
  await indirVeDuraklat();
  $("bg-cancel").onclick(); await bekle(); OUT.onay = KAYIT.onay.length;
  await KAYIT.onay[0].cb(); await bekle(); OUT.iptal = kart(); OUT.cagri = KAYIT.cagri.slice();
  OUT.odak0 = (await syncRunningState(), kart());
  // SÜREN indirmede İptal: düğmeler gizlenir, kartı Rust'ın "cancelled" sonucu kapatır.
  bgTemizle(); clearNotice(); KAYIT.onay = [];
  CEVAP.prefetch_runtime_update = "ertele"; CEVAP.get_prefetch_progress = () => ILERLEME(0.10);
  katmanlariIndir(); await bekle(); await aralikTik();
  $("bg-cancel").onclick(); await KAYIT.onay[0].cb(); await bekle(); OUT.surenIptal = kart();
  coz("prefetch_runtime_update", { status: "cancelled" }); await bekle(); OUT.surenBitti = kart();
""",
        tmp_path,
    )
    x = _katalog("tr")
    assert out["onay"] == 1 and "cancel_install" in out["cagri"], out
    assert (
        out["iptal"]["metin"] == x["rtBgCancelled"] and out["iptal"]["devam"] is None and out["iptal"]["yuzde"] is None
    ), out["iptal"]
    # İptal edilmiş indirme odakta GERİ GELMEZ.
    assert out["odak0"]["devam"] is None or out["odak0"]["devam"]["gorunur"] is False, out["odak0"]
    si, sb = out["surenIptal"], out["surenBitti"]
    assert si["metin"] == x["rtBg"] and si["devam"]["gorunur"] is False and si["iptal"]["gorunur"] is False, si
    assert sb["metin"] == x["rtBgCancelled"] and sb["devam"] is None, sb


def test_SHP1_kaynak_SOZLESMESI_paused_kolu_kutuyu_YENIDEN_yazmaz():
    """Davranış testlerinin tamamlayıcısı: "paused" kolu `notice(...)` ile kartı sökmez; temizleyen ağ yolları kartı korur."""
    h = d.ham()
    isle = d.fonksiyon(h, "function prefetchSonucIsle(r)")
    paused = next(s for s in isle.splitlines() if '"paused"' in s)
    assert "notice(" not in paused and "bgDuraklatildiYaz()" in paused, paused
    for imza in (
        "async function bootNetwork(env)",
        "async function agiYenidenDene()",
    ):  # agiYenidenDene: R4-C.2 (ortak sıra)
        assert "agNotunuKaldir()" in d.fonksiyon(h, imza), f"{imza} duraklatılmış kartı koruyan yolu kullanmıyor"


@_node_gerek
def test_SHP1_duraklatilan_kart_GORUNUR_alana_getirilir(tmp_path):
    """Başsız Edge (880 × 600): kart Hazır ekranının altında, Devam et görünür alanın DIŞINDA kalabiliyordu → onay kartıyla aynı yöntemle
    (`scrollIntoView({block: "nearest"})`) görünür alana gelir — duraklatınca da, odakta yeniden kurulunca da."""
    out = _kos(
        """
  await indirVeDuraklat(); OUT.duraklat = (globalThis.KAYDIRILAN || []).slice();
  clearNotice(); globalThis.KAYDIRILAN = []; await syncRunningState(); await bekle(); OUT.odak = globalThis.KAYDIRILAN.slice();
""",
        tmp_path,
    )
    assert ["notice", "nearest"] in out["duraklat"], out
    assert out["odak"] == [["notice", "nearest"]], out


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C6_duraklatilmis_kart_YALNIZ_hazir_ekraninda_ve_akis_YOKKEN_geri_gelir(tmp_path, dil):
    """INC-C-6 (R243 erken inceleme C-G3-3 + P1, ORTA): duraklatılmış indirmenin kartı odakta (ve ağ notu kaldırılırken) HER ekranda
    yeniden çiziliyordu — Onar / profil kurulumu / güncelleme SÜRERKEN kurulum ekranında da. Kartın İptal'i ortak denetim bayrağına
    (`cancel_install`) yazdığı için ÖN PLANDAKİ kurulumu iptal ediyor, Devam et "tamamlanamadı" yazdırıyordu; çıkıştan sonra giriş
    ekranında da çıkıyordu. Artık kart YALNIZ Hazır ekranında ve ön planda akış yokken geri gelir."""
    out = _kos(
        """
  await indirVeDuraklat();
  // Onar başladı: kutuyu temizler, kurulum ekranı, busy
  clearNotice(); busy = true; show("s-install");
  await syncRunningState(); await bekle(); OUT.kurulumOdak = kart();
  agNotunuKaldir(); await bekle(); OUT.kurulumAg = kart();
  // Kaldır / önbellek temizliği HAZIR ekranında sürüyor (busy) → kart çizilmez (Devam et kilitte "tamamlanamadı" derdi)
  show("s-ready"); clearNotice(); await syncRunningState(); await bekle(); OUT.hazirBusy = kart();
  // akış bitti ama kullanıcı çıkış yaptı → giriş ekranı
  busy = false; show("s-login"); clearNotice();
  await syncRunningState(); await bekle(); OUT.girisOdak = kart();
  // Hazır ekranı, akış yok → kart (Devam et + İptal + son yüzde) geri gelir
  show("s-ready"); await syncRunningState(); await bekle(); OUT.hazirOdak = kart();
  OUT.cancel = KAYIT.cagri.filter((c) => c === "cancel_install").length;
""",
        tmp_path,
        dil,
    )
    x = _katalog(dil)
    for ad in ("kurulumOdak", "kurulumAg", "hazirBusy", "girisOdak"):
        k = out[ad]
        assert not k["gorunur"] and k["devam"] is None and k["iptal"] is None, (
            f"INC-C-6 {ad}: duraklatılmış kart Hazır ekranı dışında / akış sürerken yeniden çizildi "
            f"(İptal'i ön plandaki kurulumu keser): {k}"
        )
    _duraklatildi_mi(out["hazirOdak"], x)
    assert out["cancel"] == 0, out


def test_INC_C6_kaynak_SOZLESMESI_kart_yeniden_cizimi_EKRAN_ve_BUSY_kapili():
    """Tamamlayıcı: kartı yeniden çizen iki yol (odak + ağ notu) ortak kapıdan geçer: Hazır ekranı + `!busy`."""
    h = d.ham()
    kapi = d.fonksiyon(h, "function duraklatilmisKartCizilebilir()")
    assert "!busy" in kapi and 'curScreen() === "s-ready"' in kapi, kapi
    assert "duraklatilmisKartCizilebilir()" in d.fonksiyon(h, "async function syncRunningState()")
    assert "duraklatilmisKartCizilebilir()" in d.fonksiyon(h, "function agNotunuKaldir()")


# Rust `state.control` modeli (shell.rs: pause_install → PAUSE, cancel_install → CANCEL, resume_install → RUN; ön-indirme bayrağı
# SIFIRLAMAZ ve ilk yığında okur — main.rs prefetch_runtime_update_ile).
_CTL = r"""
let CTL = "run";
CEVAP.pause_install = () => { CTL = "pause"; return null; };
CEVAP.cancel_install = () => { CTL = "cancel"; return null; };
CEVAP.resume_install = () => { CTL = "run"; return null; };
const ONINDIR = () => ({ status: CTL === "cancel" ? "cancelled" : CTL === "pause" ? "paused" : "prefetched" });
"""


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C8_iptalden_SONRA_onayli_indirme_kendiliginden_IPTAL_olmaz(tmp_path, dil):
    """INC-C-8 (R243 erken inceleme C-G3-4, DÜŞÜK): duraklatılmış indirmenin İptal'i `cancel_install` ile Rust denetim bayrağını CANCEL'a
    çekiyordu; okuyacak görev olmadığı için bayrak KALIYORDU ve bir sonraki onaylı "Güncelle" (katmanlariIndir) ilk yığında kullanıcı
    basmadan "İndirme iptal edildi"ye düşüyordu (yalnız Duraklat bayrağı sıfırlanıyordu). Açık onay YENİ karardır: önceki Duraklat
    da İptal de bu indirmeyi durdurmaz. Ön planda akış sürerken (busy) bayrağa DOKUNULMAZ (onun Duraklat'ını ezmesin)."""
    out = _kos(
        _CTL
        + """
  await indirVeDuraklat();
  $("bg-cancel").onclick(); await bekle(); await KAYIT.onay[0].cb(); await bekle(); OUT.iptal = kart(); OUT.ctlIptal = CTL;
  // ertesi gün onay kartında "Güncelle" → katmanlariIndir
  CEVAP.prefetch_runtime_update = () => ONINDIR(); CEVAP.get_prefetch_progress = null;
  OUT.sonuc = await katmanlariIndir(); await bekle(); OUT.sonra = kart();
  // ön planda kurulum sürerken (busy) kurulumun Duraklat'ı ezilmez
  CTL = "pause"; busy = true; KAYIT.cagri = []; await katmanlariIndir(); await bekle(); OUT.busyCagri = KAYIT.cagri.slice(); OUT.busyCtl = CTL;
""",
        tmp_path,
        dil,
    )
    x = _katalog(dil)
    assert out["iptal"]["metin"] == x["rtBgCancelled"] and out["ctlIptal"] == "cancel", out
    assert out["sonuc"] == "prefetched", (
        f"INC-C-8: iptalden sonraki ONAYLI indirme kullanıcı basmadan '{out['sonuc']}' oldu (Rust bayrağı CANCEL'da kaldı): {out['sonra']}"
    )
    assert out["sonra"]["metin"] == x["rtBgDone"], out["sonra"]
    assert "resume_install" not in out["busyCagri"] and out["busyCtl"] == "pause", (
        f"ön planda akış sürerken denetim bayrağı ezildi: {out['busyCagri']} {out['busyCtl']}"
    )


@_node_gerek
def test_KRITIK_INC_C8_IPTAL_karari_OTURUMLUK_tur_indirmeyi_kendiliginden_yeniden_BASLATMAZ(tmp_path):
    """INC-C-8 karşıt kolu: iptal bildirimi "bir sonraki açılışta yeniden sorulacak" der ve `guncellemeyiDegerlendir` "karar oturumluktur"
    der — ama iptal sonucu `bgTemizle` oturumluk iptal kararını (`prefetchIptalEdildi`) siliyordu: 6 saatlik / ağ dönüşü turu onaylı /
    zorunlu indirmeyi kendiliğinden yeniden başlatıyordu (eskiden Rust bayrağı CANCEL'da kaldığı için anında "iptal edildi"ye düşüyordu;
    bayrak sıfırlanınca 1,4 GB sessizce inerdi). Artık tur bu oturumda başlatmaz; kullanıcının onay kartındaki "Güncelle"si yeni karardır."""
    ek = [
        d.fonksiyon(d.ham(), "async function guncellemeyiDegerlendir(info)"),
        "function guncellemeyiUygula(oz, kip) { (globalThis.UYGULA ||= []).push(kip); }",
        "let onayAkisiSuruyor = false, sonOnaySorusu = 0;",
    ]
    out = d.kos(
        _KART
        + _CTL
        + """
  await indirVeDuraklat();
  $("bg-cancel").onclick(); await bekle(); await KAYIT.onay[0].cb(); await bekle();
  CEVAP.guncelleme_ozeti = { karar: "onayli" };
  await guncellemeyiDegerlendir(null); OUT.tur = (globalThis.UYGULA || []).slice();
  // açık onay (kart "Güncelle" → katmanlariIndir) yeni karardır → sonraki tur yeniden uygulayabilir
  CEVAP.prefetch_runtime_update = () => ONINDIR(); CEVAP.get_prefetch_progress = null;
  OUT.onay = await katmanlariIndir(); await bekle();
  globalThis.UYGULA = []; await guncellemeyiDegerlendir(null); OUT.onaydanSonraTur = globalThis.UYGULA.slice();
""",
        _parcalar() + ek,
        tmp_path,
        dil="tr",
        ad="inc8",
    )
    assert out["tur"] == [], (
        f"INC-C-8: kullanıcı iptal ettiği hâlde tur indirmeyi bu oturumda yeniden başlattı: {out['tur']}"
    )
    assert out["onay"] == "prefetched" and out["onaydanSonraTur"] == ["onayli"], out


@_node_gerek
def test_INC_C18_duraklatilan_kart_PROFILLERI_DEGISTIR_ekranindayken_KAYDIRMAZ(tmp_path):
    """INC-C-18 (C-G5L-6): `bgDuraklatildiYaz` de ekran denetimsiz kaydırıyordu (ön indirme 'paused' dönünce "Profilleri değiştir"de)."""
    out = _kos(
        """
  EKRAN = "s-select"; globalThis.KAYDIRILAN = [];
  await indirVeDuraklat(); OUT.duraklat = (globalThis.KAYDIRILAN || []).slice();
""",
        tmp_path,
    )
    assert ["notice", "nearest"] not in out["duraklat"], (
        f"INC-C-18: seçim ekranında duraklatılmış kart sayfayı kaydırdı: {out}"
    )


# ── INC-C-18 (erken inceleme C-G5-L, C-G5L-4 / C-G5L-5 — INC-C-8'in kalanları)
@_node_gerek
def test_KRITIK_INC_C18_iptalden_sonra_YENI_manifestle_ZORUNLU_guncelleme_BASTIRILMAZ(tmp_path):
    """C-G5L-4: oturumluk İptal kararı (`prefetchOturumIptal`) ZORUNLU geri çağırmayı da (min_supported_version) oturum boyunca sessizce
    bastırıyordu — rtRecall bile çıkmıyordu; iptal edilen sürümle geri çağırmanın sürümü farklı olsa da. Karar iptal edilen HEDEFE aittir:
    YENİ manifestle gelen zorunlu güncelleme uygulanır; aynı manifestle (ve onaylı kararla) bastırma sürer."""
    ek = [
        d.fonksiyon(d.ham(), "async function guncellemeyiDegerlendir(info)"),
        "function guncellemeyiUygula(oz, kip) { (globalThis.UYGULA ||= []).push(kip); }",
        "let onayAkisiSuruyor = false, sonOnaySorusu = 0;",
    ]
    out = d.kos(
        _KART
        + _CTL
        + """
  manifestRaw = '{"surum":"2.4.3"}';
  await indirVeDuraklat();
  $("bg-cancel").onclick(); await bekle(); await KAYIT.onay[0].cb(); await bekle();
  CEVAP.guncelleme_ozeti = { karar: "zorunlu" }; globalThis.UYGULA = [];
  await guncellemeyiDegerlendir(null); OUT.ayniManifest = globalThis.UYGULA.slice();
  CEVAP.guncelleme_ozeti = { karar: "onayli" }; manifestRaw = '{"surum":"2.4.4"}'; globalThis.UYGULA = [];
  await guncellemeyiDegerlendir(null); OUT.yeniOnayli = globalThis.UYGULA.slice();
  CEVAP.guncelleme_ozeti = { karar: "zorunlu" }; globalThis.UYGULA = [];
  await guncellemeyiDegerlendir(null); OUT.yeniZorunlu = globalThis.UYGULA.slice();
""",
        _parcalar() + ek,
        tmp_path,
        dil="tr",
        ad="inc18z",
    )
    assert out["ayniManifest"] == [], f"iptal edilen AYNI hedef tur ile yeniden uygulandı: {out}"
    assert out["yeniOnayli"] == [], f"onaylı karar oturumluk bastırmayı aştı: {out}"
    assert out["yeniZorunlu"] == ["zorunlu"], (
        f"INC-C-18: iptalden sonra YENİ zorunlu güncelleme oturum boyu bastırıldı: {out}"
    )


@_node_gerek
def test_KRITIK_INC_C29_T2_iptalden_sonra_YENI_indirme_DURAKLATILDIYSA_yeni_ZORUNLU_onu_EZMEZ(tmp_path):
    """INC-C-29 (C:G5b-6a T2 — INC-C-18 C-G5L-4'ün ikinci yanı, testi yoktu): İptal (M1) → "Güncelle" dışı koldan yeni indirme (tryRuntimeUpdate
    `!plan.cached`, `prefetchIptalManifesti`'ni SIFIRLAMAZ) → Duraklat → M2 manifestiyle ZORUNLU güncelleme gelir. Kullanıcının Duraklat kararı ve
    Devam et / İptal kartı korunur (yeniden indirme başlatılmaz); duraklatma kalkınca zorunlu güncelleme uygulanır."""
    h = d.ham()
    ek = [
        d.fonksiyon(h, "async function guncellemeyiDegerlendir(info)"),
        d.fonksiyon(h, "async function tryRuntimeUpdate()"),
        "function guncellemeyiUygula(oz, kip) { (globalThis.UYGULA ||= []).push(kip); }",
        "let onayAkisiSuruyor = false, sonOnaySorusu = 0, pausedOp = false; async function durdurulanUygulamayiBaslat() {}",
    ]
    out = d.kos(
        _KART
        + _CTL
        + """
  const surdur = await indirVeDuraklat();                              // manifest {"m":1}
  $("bg-cancel").onclick(); await bekle(); await KAYIT.onay[0].cb(); await bekle(); OUT.iptal = [prefetchIptalManifesti, prefetchDuraklatildi];
  CEVAP.check_runtime_update = { needed: true, cached: false }; CEVAP.prefetch_runtime_update = "ertele"; surdur(ILERLEME(0.1));
  await tryRuntimeUpdate(); await bekle(); await aralikTik();
  await $("bg-pause").onclick(); await bekle(); coz("prefetch_runtime_update", { status: "paused" }); await bekle(); OUT.dur = kart();
  CEVAP.guncelleme_ozeti = { karar: "zorunlu" }; manifestRaw = '{"surum":"2.4.4"}'; globalThis.UYGULA = [];
  await guncellemeyiDegerlendir(null); OUT.duraklatilmisken = globalThis.UYGULA.slice(); OUT.kart = kart();
  prefetchDuraklatildi = false; await guncellemeyiDegerlendir(null); OUT.sonra = globalThis.UYGULA.slice();
""",
        _parcalar() + ek,
        tmp_path,
        dil="tr",
        ad="inc29t2",
    )
    assert out["iptal"] == ['{"m":1}', False], f"düzenek iptal kararını kuramadı: {out}"
    assert out["dur"]["devam"] and out["dur"]["devam"]["gorunur"], f"düzenek yeni indirmeyi duraklatamadı: {out}"
    assert out["duraklatilmisken"] == [], f"T2: kullanıcının DURAKLATTIĞI indirme yeni zorunlu turla ezildi: {out}"
    assert out["kart"] == out["dur"], f"Devam et / İptal kartı değişti: {out}"
    assert out["sonra"] == ["zorunlu"], f"duraklatma kalkınca zorunlu güncelleme bastırıldı: {out}"


@_node_gerek
def test_KRITIK_INC_C18_BASLAT_surerken_onayli_indirme_onceki_IPTAL_bayragina_takilmaz(tmp_path):
    """C-G5L-5: INC-C-8'in `busy` istisnası ön plandaki akışın kurulum kilidini TUTTUĞUNU varsayıyordu; "Başlat" (start_installed) busy yapar
    ama kilit / denetim bayrağı tutmaz → Başlat sürerken onay kartında "Güncelle" önceki iptalden kalan CANCEL'ı sıfırlamıyor, indirme
    kullanıcı basmadan "iptal edildi"ye düşüyordu. Kurulum / onarım (busy, kilit tutan) sürerken bayrağa yine DOKUNULMAZ."""
    out = _kos(
        _CTL
        + """
  await indirVeDuraklat();
  $("bg-cancel").onclick(); await bekle(); await KAYIT.onay[0].cb(); await bekle(); OUT.ctl = CTL;
  CEVAP.start_installed = "ertele"; const b = $("btn-start").onclick(); await bekle(); OUT.busy = busy;
  CEVAP.prefetch_runtime_update = () => ONINDIR(); CEVAP.get_prefetch_progress = null;
  OUT.sonuc = await katmanlariIndir(); await bekle();
  coz("start_installed", { status: "ok" }); await b; await bekle(); OUT.sonraBusy = busy;
  CTL = "pause"; busy = true; KAYIT.cagri = []; await katmanlariIndir(); await bekle(); OUT.kurulumCagri = KAYIT.cagri.slice(); OUT.kurulumCtl = CTL;
""",
        tmp_path,
    )
    assert out["ctl"] == "cancel" and out["busy"] is True, out
    assert out["sonuc"] == "prefetched", (
        f"INC-C-18: Başlat sürerken onaylı indirme önceki iptal bayrağıyla '{out['sonuc']}' oldu: {out}"
    )
    assert out["sonraBusy"] is False, out
    assert "resume_install" not in out["kurulumCagri"] and out["kurulumCtl"] == "pause", (
        f"kilit tutan ön plan akışının Duraklat'ı ezildi: {out}"
    )


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INC_C18_ag_notu_KALKINCA_duraklatilmis_kart_YALNIZ_hazirda_geri_gelir_DAVRANIS(tmp_path, dil):
    """INC-C-18 (erken inceleme C-G5-L, C-G5L-7 test boşluğu): INC-C-9'dan sonra `agNotunuKaldir` ağ notu GÖRÜNÜRKEN çalışır; INC-C-6 testi
    önce clearNotice() çağırdığı için ilk satırda dönüyor, kartı geri getiren kol (`duraklatilmisKartCizilebilir` → bgDuraklatildiYaz) yalnız
    kaynak metniyle korunuyordu. Şimdi ağ notu gerçekten görünürken: Hazır + akış yok → kart (Devam et + İptal) geri gelir · giriş ekranında /
    kurulum sürerken gelmez, not yine kalkar."""
    out = _kos(
        """
  await indirVeDuraklat();
  agNotuYaz(t().offlineReady); await bekle(); OUT.agNotu = kart();
  agNotunuKaldir(); await bekle(); OUT.hazir = kart();
  show("s-login"); agNotuYaz(t().offlineLogin); await bekle(); agNotunuKaldir(); await bekle(); OUT.giris = kart();
  show("s-install"); busy = true; agNotuYaz(t().offlineReady); await bekle(); agNotunuKaldir(); await bekle(); OUT.kurulum = kart();
  OUT.cancel = KAYIT.cagri.filter((c) => c === "cancel_install").length;
""",
        tmp_path,
        dil,
    )
    x = _katalog(dil)
    assert out["agNotu"]["metin"] == x["offlineReady"], out["agNotu"]
    _duraklatildi_mi(out["hazir"], x)
    for ad in ("giris", "kurulum"):
        k = out[ad]
        assert not k["gorunur"] and k["devam"] is None and k["iptal"] is None, (
            f"INC-C-6 / 18 {ad}: kart Hazır dışında çizildi: {k}"
        )
    assert out["cancel"] == 0, out


# INC-C-35 (6) (C:G5b-7): dil değişince kartın NOTU çevriliyor (INC-C-34 (7)), düğmeleri ve alt satırı eski dilde kalıyordu. GERÇEK dil düğmesi →
# GERÇEK `applyLang` → kart (kaynak metni araması değil; TD-6). Duraklatılmışken yoklama yoktur: alt satırı da `applyLang` yazmalı.
@_node_gerek
@pytest.mark.parametrize(("once", "sonra"), [("tr", "en"), ("en", "tr")])
def test_KRITIK_INC_C35_dil_DEGISINCE_indirme_kartinin_DUGMELERI_ve_ALT_satiri_da_yeni_dilde(tmp_path, once, sonra):
    s = f"""
  const surdur = await indirVeDuraklat(); OUT.once = kart(); $("lang-{sonra}").onclick(); await bekle(); OUT.duraklatildi = kart();
  // indirme sürerken: düğmeler hemen, alt satır sonraki yoklamada; hız / kalan süre dil değişiminden etkilenmez
  surdur(ILERLEME(0.42)); $("bg-pause").onclick(); await bekle(); await aralikTik();
  SAAT += 1000; surdur(ILERLEME(0.44)); await aralikTik(); const hiz = prefetchDl.speed; SAAT += 1000;
  $("lang-{once}").onclick(); await bekle(); OUT.suruyor = kart(); OUT.hizAyni = hiz > 0 && prefetchDl.speed === hiz;
  // DC-14 (G5b8-TD-4): indirme DURAKLATILMIŞKEN kutuyu başka not devraldı → dil değişimi o notun altına çubuk / düğme EKLEMEZ
  $("bg-pause").onclick(); await bekle(); notice(t().offlineReady); $("lang-{sonra}").onclick(); await bekle();
  OUT.baskaNot = kart(); OUT.hala = prefetchDuraklatildi; $("lang-{once}").onclick(); await bekle();
  // kart yokken dil değişimi kart KURMAZ
  bgTemizle(); clearNotice(); $("lang-{sonra}").onclick(); await bekle(); OUT.kartsiz = kart();
"""
    out = d.kos(_KART + s, [*_parcalar(), *d.dil_parcalari()], tmp_path, dil=once, ad="shp1dil")
    x, y = _katalog(once), _katalog(sonra)
    assert out["once"]["alt"].startswith(x["updateWhat"]) and x["updateWhat"] != y["updateWhat"], f"düzenek: {out}"
    _duraklatildi_mi(out["duraklatildi"], y)
    ayirici = {"tr": ",", "en": "."}  # TG2d: ondalık ayırıcı da seçili dilde
    assert ayirici[once] in out["once"]["alt"].split("/")[1], f"düzenek: {out}"
    beklenen = out["once"]["alt"].replace(x["updateWhat"], y["updateWhat"]).replace(ayirici[once], ayirici[sonra])
    assert out["duraklatildi"]["alt"] == beklenen, (
        f"INC-C-35 (6): duraklatılmış kartın alt satırı eski dilde kaldı: {out}"
    )
    assert [out["suruyor"][k]["etiket"] for k in ("devam", "iptal")] == [x["bgPause"], x["bgCancel"]], (
        f"INC-C-35 (6): süren indirmenin düğmeleri eski dilde: {out['suruyor']}"
    )
    assert out["hizAyni"] is True, f"dil değişimi ölçülen indirme hızını bozdu: {out}"
    assert out["kartsiz"]["devam"] is None and out["kartsiz"]["alt"] is None, out["kartsiz"]
    assert out["hala"] is True and out["baskaNot"]["metin"] == y["offlineReady"], f"düzenek: {out}"
    assert out["baskaNot"]["devam"] is None and out["baskaNot"]["alt"] is None, (
        f"dil değişimi başka notun altına indirme kartı kurdu: {out['baskaNot']}"
    )
