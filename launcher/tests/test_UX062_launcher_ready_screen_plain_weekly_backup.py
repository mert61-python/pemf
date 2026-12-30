# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-062 — LISTE-243-TAMAM (Y562, sahip "hepsi önerilen"; SERIT-ATAMA: "yedek uyarısı KALIR, haftada bir").

"Hazır!" ekranında HER açılışta bakım kalabalığı vardı: Onar / Kaldır / depolama satırı (3 sayı) / Önbelleği temizle / "Yedekler hasta
verisiyle AYNI diskte… ağ paylaşımı seçin". Önerilen: ekranda yalnız [Başlat] + profil çipi (+ Profilleri değiştir); bakım "⚙ Ayarlar"
altında (kapalı başlar, düğme aria-expanded); yedek uyarısı KALIR ama haftada bir, [Sonra hatırlat] bir hafta erteler (kalıcı —
localStorage; depolanamazsa eskisi gibi her açılışta: güvenli yön). İlk kurulumun yedek sorusu her zaman sorulur.
"""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit import launcher_order_rig as d

KOK = kok()
_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")
GUN = 24 * 60 * 60 * 1000


def _ui(dil: str) -> dict:
    return json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]


def _hazir_bolumu() -> str:
    h = d.ham()
    i = h.index('<section id="s-ready"')
    return h[i : h.index("</section>", i)]


def test_KRITIK_UX062_HAZIR_ekraninda_bakim_AYARLAR_altinda_baslat_ve_yedek_DISARIDA():
    b = _hazir_bolumu()
    assert 'id="bakim"' in b and 'id="btn-bakim"' in b, "UX-062: 'Ayarlar' bakım paneli yok"
    m = re.search(r'<div class="bakim" id="bakim"( hidden)?>', b)
    assert m and m.group(1), "UX-062: Ayarlar paneli KAPALI başlamıyor (hidden yok)"
    panel = b[m.start() : b.index("<!-- /bakim -->", m.start())]
    for kimlik in ("btn-repair", "btn-uninstall", 'id="storage"', "btn-cache-clear"):
        assert kimlik in panel, f"UX-062: {kimlik} hâlâ Hazır ekranında açıkta (Ayarlar panelinde değil)"
    for kimlik in ('id="btn-start"', 'id="chips"', 'id="btn-change"', 'id="yedek-soru"'):
        assert kimlik in b and kimlik not in panel, f"{kimlik} Ayarlar'a saklanmamalı"
    assert 'aria-expanded="false"' in b[b.index('id="btn-bakim"') - 80 : b.index('id="btn-bakim"') + 120]
    assert _ui("tr")["bakim"] == "Ayarlar" and _ui("en")["bakim"] == "Settings"


def _yedek_parcalari() -> list[str]:
    h = d.ham()
    return [
        d.satir(h, "const tf = (k, p) =>"),
        d.varsa_satir(h, "const YEDEK_HATIRLATMA_MS = "),
        d.varsa_satir(h, "const YEDEK_HATIRLATMA_ANAHTARI = "),
        d.varsa_islev(h, "function yedekHatirlatmaZamaniMi(simdi)"),
        d.varsa_islev(h, "function yedekHatirlatildi(simdi)"),
        d.satir(h, "let yedekIlkSoru = false, yedekSorusuErtelendi = false, yedekSorusuSon = null;"),
        d.fonksiyon(h, "function yedekSorusuCiz()"),
        d.fonksiyon(h, "async function yedekSorusuGoster(ilk)"),
        d.fonksiyon(h, "function yedekNotuCiz(d)"),
        d.fonksiyon(h, "async function yedekHedefiKontrol()"),
        d.fonksiyon(h, "function kutuyuDevral()"),  # INC-C-14
        d.fonksiyon(h, "function notice(msg, onRetry)"),
        d.fonksiyon(h, "function clearNotice()"),
        "let agNotuGorunur = false; function stopPrefetchPoll() {}",
        # INC-C-17: oturumluk hatırlatma durumu + kutudan karta geçiş (eski kaynakta yok → boş; önce-KIRMIZI davranışta düşer)
        d.varsa_satir(h, "let yedekHatirlatmaAcik = false"),
        d.varsa_satir(h, "const yedekUyarisiBos = "),
        d.varsa_islev(h, "function yedekHatirlatmaGerekli()"),
        d.varsa_islev(h, "function yedekHatirlatmaKapat(kayit)"),
        d.varsa_islev(h, "function yedekNotuKartaTasi(d)"),
        d.varsa_islev(h, "function ilkSoruKartta()"),
        # INC-C-21: kutudaki notun kimliği + "beklerken yeni not geldi mi" (eski kaynakta yok → boş; önce-KIRMIZI davranışta düşer)
        d.varsa_islev(h, "function kutuNotu()"),
        d.varsa_islev(h, "function kutuBeklerkenDoldu(onceki)"),
    ]


# Kalıcı depo (WebView2 localStorage) sahtesi + saat senaryonun elinde.
_DEPO = r"""
const DEPO = {}; globalThis.localStorage = { getItem: (k) => (k in DEPO ? DEPO[k] : null), setItem: (k, v) => { DEPO[k] = String(v); } };
let SIMDI = 1_800_000_000_000; Date.now = () => SIMDI;
CEVAP.yedek_hedefi_durumu = { yol: null, erisilebilir: false };   // hedef seçilmemiş → "AYNI diskte" uyarısı
const gorunur = () => ({ not: !$("notice").hidden ? $("notice").textContent : null, kart: !$("yedek-soru").hidden ? $("yedek-soru").textContent : null });
// Başlatıcı yeniden açıldı: JS durumu sıfırlanır, kalıcı depo (DEPO) KALIR (INC-C-17: hatırlatma OTURUM içinde ertelenene dek kalır).
const yeniOturum = () => { yedekHatirlatmaAcik = false; if (typeof yedekErtelemeAni !== "undefined") yedekErtelemeAni = 0; yedekSorusuErtelendi = false; yedekIlkSoru = false; yedekSorusuSon = null;
  clearNotice(); yedekSorusuCiz(); };
const dugme = (kutu, metin) => $(kutu).querySelectorAll("button").find((b) => b.textContent === metin);
$("notice").hidden = true; $("yedek-soru").hidden = true;   // açılışta ikisi de kapalı (gerçek HTML `hidden`)
"""


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_UX062_yedek_uyarisi_HAFTADA_bir_SONRA_HATIRLAT_bir_hafta_erteler(tmp_path, dil):
    out = d.kos(
        _DEPO
        + f"""
  await yedekHedefiKontrol(); await bekle(); OUT.ilk = gorunur();
  yeniOturum(); SIMDI += 1 * {GUN}; await yedekHedefiKontrol(); await bekle(); OUT.ertesiGun = gorunur();
  yeniOturum(); SIMDI += 6 * {GUN} + 1000; await yedekHedefiKontrol(); await bekle(); OUT.birHafta = gorunur();
  // "Sonra hatırlat": hemen gizlenir, bir hafta sorulmaz
  const sonra = $("notice").querySelectorAll("button").find((b) => b.textContent === t().backupLater);
  OUT.sonraVar = !!sonra; if (sonra) sonra.onclick(); OUT.sonraSonra = gorunur();
  SIMDI += 3 * {GUN}; await yedekHedefiKontrol(); await bekle(); OUT.ucGun = gorunur();
  // Uzun açık kalan oturum: gösterildikten 3 gün SONRA basılan "Sonra hatırlat" haftayı BASIŞTAN sayar
  clearNotice(); SIMDI += 5 * {GUN}; await yedekHedefiKontrol(); await bekle(); OUT.tekrar = gorunur();
  SIMDI += 3 * {GUN}; const sonra2 = $("notice").querySelectorAll("button").find((b) => b.textContent === t().backupLater);
  if (sonra2) sonra2.onclick(); SIMDI += 5 * {GUN}; await yedekHedefiKontrol(); await bekle(); OUT.basistanSay = gorunur();
  // Hazır ekranının kartı (kutu doluyken refreshEnv bu yolu kullanır) da aynı haftalık kurala uyar; İLK kurulum sorusu HER ZAMAN
  await yedekSorusuGoster(false); await bekle(); OUT.kartKural = gorunur();
  await yedekSorusuGoster(true); await bekle(); OUT.ilkKurulum = gorunur();
""",
        _yedek_parcalari(),
        tmp_path,
        dil=dil,
        ad="ux062",
    )
    x = _ui(dil)
    assert out["ilk"]["not"] and x["backupSameDisk"] in out["ilk"]["not"], f"yedek uyarısı KALMALI: {out['ilk']}"
    assert out["ertesiGun"]["not"] is None, (
        f"UX-062: yedek uyarısı ertesi gün YİNE çıktı (her açılışta): {out['ertesiGun']}"
    )
    assert out["birHafta"]["not"] and x["backupSameDisk"] in out["birHafta"]["not"], (
        f"bir hafta sonra hatırlatılmadı: {out}"
    )
    assert out["sonraVar"], "UX-062: uyarıda [Sonra hatırlat] yok"
    assert out["sonraSonra"]["not"] is None and out["ucGun"]["not"] is None, (
        f"Sonra hatırlat bir hafta ertelemedi: {out}"
    )
    assert out["tekrar"]["not"], f"ertelemeden bir hafta sonra hatırlatılmadı: {out['tekrar']}"
    assert out["basistanSay"]["not"] is None, (
        f"'Sonra hatırlat' haftayı BASIŞTAN değil gösterimden saydı (basıştan 5 gün sonra yine çıktı): {out['basistanSay']}"
    )
    assert out["kartKural"]["kart"] is None, f"Hazır kartı haftalık kurala uymuyor: {out['kartKural']}"
    assert out["ilkKurulum"]["kart"] and x["backupAsk"] in out["ilkKurulum"]["kart"], (
        f"ilk kurulum sorusu sorulmadı: {out}"
    )


def _kos_yedek(senaryo: str, tmp_path, dil: str, ad: str) -> dict:
    return d.kos(_DEPO + senaryo.replace("__GUN__", str(GUN)), _yedek_parcalari(), tmp_path, dil=dil, ad=ad)


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C17_ezilen_hatirlatma_KENDI_kartinda_KALIR_ikinci_refreshEnv_onu_GIZLEMEZ(tmp_path, dil):
    """INC-C-17 (erken inceleme C:G5-L — C-G5L-3 / GY-2; sahip "yedek uyarısı KALIR, haftada bir"): haftalık kayıt not ÇİZİLİNCE yazılıyordu;
    paralel açılış adımı (onay kartı · "İnternet yok" · rtBlocked) kutuyu ezince uyarı kullanıcı görmeden gidiyor ve bir hafta dönmüyordu;
    aynı oturumda ikinci refreshEnv kartı da (kayıt artık taze) "Sonra hatırlat"sız gizliyordu. Artık oturumda açılan hatırlatma ertelenene
    dek KALIR: kutu ezilince / temizlenince KENDİ kartına geçer, kutu boşalınca kutuya döner (iki yerde birden değil)."""
    out = _kos_yedek(
        """
  await yedekHedefiKontrol(); await bekle(); OUT.ciz = gorunur();
  notice("BASKA-NOT"); OUT.ezildi = gorunur();                                   // kutuyu başka not devraldı
  await yedekSorusuGoster(false); await bekle(); OUT.ikinci = gorunur();        // aynı oturumda ikinci refreshEnv (kutu dolu)
  await yedekSorusuGoster(false); await bekle(); OUT.ucuncu = gorunur();
  clearNotice(); OUT.temiz = gorunur();
  await yedekHedefiKontrol(); await bekle(); OUT.kutuyaDondu = gorunur();       // kutu boş → not kutuda, kartta İKİNCİ kopya yok
""",
        tmp_path,
        dil,
        "c17a",
    )
    x = _ui(dil)
    uyari = x["backupSameDisk"]
    assert uyari in (out["ciz"]["not"] or "") and out["ciz"]["kart"] is None, out["ciz"]
    e = out["ezildi"]
    assert e["not"] == "BASKA-NOT" and uyari in (e["kart"] or ""), (
        f"INC-C-17: kutu ezilince hatırlatma kullanıcı görmeden kayboldu (kendi kartına geçmeli): {e}"
    )
    for an in ("ikinci", "ucuncu", "temiz"):
        assert uyari in (out[an]["kart"] or ""), (
            f"INC-C-17: aynı oturumda hatırlatma ertelenmeden gizlendi ({an}): {out[an]}"
        )
    k = out["kutuyaDondu"]
    assert uyari in (k["not"] or "") and k["kart"] is None, f"hatırlatma kutuya dönmedi ya da iki yerde birden: {k}"


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C17_giris_ekraninda_cizilen_hatirlatma_HAZIR_ekraninda_yine_gorunur(tmp_path, dil):
    """GY-2 doğrulayıcısı: "Beni hatırla" işaretsiz açılış — hatırlatma giriş ekranında (parola yazılırken) çiziliyor, doLogin kutuyu
    temizliyor, afterLogin'in refreshEnv'i "zamanı değil" deyip dönüyordu → Hazır ekranında HİÇ çıkmıyordu."""
    out = _kos_yedek(
        """
  EKRAN = "s-login"; await yedekHedefiKontrol(); await bekle(); OUT.giris = gorunur();
  clearNotice();                                                                // doLogin
  EKRAN = "s-ready"; await yedekHedefiKontrol(); await bekle(); OUT.hazir = gorunur();   // afterLogin → refreshEnv (kutu boş)
""",
        tmp_path,
        dil,
        "c17b",
    )
    uyari = _ui(dil)["backupSameDisk"]
    assert uyari in (out["giris"]["not"] or ""), out["giris"]
    assert uyari in (out["hazir"]["not"] or "") and out["hazir"]["kart"] is None, (
        f"INC-C-17: girişte görünen hatırlatma Hazır ekranında yok: {out['hazir']}"
    )


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C17_SONRA_HATIRLAT_kartta_da_bir_hafta_erteler_SEC_karti_diriltmez(tmp_path, dil):
    """Hatırlatma kartta (ezilmiş not) iken "Sonra hatırlat": oturumda bir daha çıkmaz, kayıt BASIŞTAN sayar (6 gün sonra yok, 7 gün sonra
    var; uzun açık kalan başlatıcıda da). Hedef seçilince ("Yedek hedefi seç" → ok) sonraki ezilmede kart DİRİLMEZ."""
    out = _kos_yedek(
        """
  await yedekHedefiKontrol(); await bekle(); notice("BASKA-NOT"); SIMDI += 2 * __GUN__;
  const sonra = dugme("yedek-soru", t().backupLater); OUT.sonraVar = !!sonra; if (sonra) sonra.onclick(); OUT.ertelendi = gorunur();
  clearNotice(); await yedekHedefiKontrol(); await bekle(); await yedekSorusuGoster(false); await bekle(); OUT.ayniOturum = gorunur();
  // uzun açık kalan başlatıcı: bir hafta sonra AYNI oturumda kutu doluyken yeniden hatırlatır (önceki kart ertelemesi gizlemez)
  SIMDI += 7 * __GUN__ + 1000; notice("BASKA-NOT"); await yedekSorusuGoster(false); await bekle(); OUT.uzunOturum = gorunur();
  yeniOturum(); SIMDI += 6 * __GUN__; await yedekHedefiKontrol(); await bekle(); OUT.altiGun = gorunur();
  yeniOturum(); SIMDI += 1 * __GUN__ + 1000; await yedekHedefiKontrol(); await bekle(); OUT.yediGun = gorunur();
  CEVAP.yedek_hedefi_sec = { status: "ok" }; const sec = dugme("notice", t().backupChoose); OUT.secVar = !!sec;
  if (sec) { await sec.onclick(); await bekle(); } notice("BASKA-NOT"); OUT.secSonra = gorunur();
""",
        tmp_path,
        dil,
        "c17c",
    )
    uyari = _ui(dil)["backupSameDisk"]
    assert out["sonraVar"], f"INC-C-17: ezilen hatırlatma kartta değil ('Sonra hatırlat' yok): {out}"
    assert out["ertelendi"] == {"not": "BASKA-NOT", "kart": None}, out["ertelendi"]
    assert out["ayniOturum"] == {"not": None, "kart": None}, f"ertelenen hatırlatma aynı oturumda geri geldi: {out}"
    assert uyari in (out["uzunOturum"]["kart"] or ""), (
        f"uzun oturumda bir hafta sonra hatırlatılmadı: {out['uzunOturum']}"
    )
    assert out["altiGun"] == {"not": None, "kart": None}, f"'Sonra hatırlat' haftayı basıştan saymadı: {out['altiGun']}"
    assert uyari in (out["yediGun"]["not"] or ""), f"bir hafta sonra hatırlatılmadı: {out['yediGun']}"
    assert out["secVar"] and out["secSonra"] == {"not": "BASKA-NOT", "kart": None}, (
        f"hedef seçildikten sonra hatırlatma kartta dirildi: {out}"
    )


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C17_hedef_SECILINCE_hatirlatma_iki_yerden_de_kalkar_kutudaki_BASKA_not_KALIR(tmp_path, dil):
    """Çürütme (G5-L2, B1): "Yedek hedefi seç" diyaloğu açıkken (yanıt GEÇ gelir) açılışın ağ adımı kutuyu devralır → hatırlatma karta geçer;
    seçim bitince kart Hazır'da KALIYORDU ve "Seç" kutuyu koşulsuz temizleyip oradaki BAŞKA notu (güncelleme sorusu) siliyordu. Ters yön:
    karttan "Seç" açıkken kutuya çizilen not seçimden sonra bayat kalıyordu."""
    out = _kos_yedek(
        """
  CEVAP.yedek_hedefi_sec = "ertele";
  await yedekHedefiKontrol(); await bekle(); const s1 = dugme("notice", t().backupChoose).onclick();   // diyalog açık
  notice("BASKA-NOT"); OUT.diyalogda = gorunur();
  coz("yedek_hedefi_sec", { status: "ok" }); await s1; await bekle(); OUT.secildi = gorunur();
  yeniOturum(); SIMDI += 8 * __GUN__;
  await yedekHedefiKontrol(); await bekle(); notice("BASKA-NOT");                                   // hatırlatma kartta
  const s2 = dugme("yedek-soru", t().backupChoose).onclick();                                       // karttan seç, diyalog açık
  clearNotice(); await yedekHedefiKontrol(); await bekle(); OUT.kutuda = gorunur();                 // akış sonrası refreshEnv: kutu boş
  coz("yedek_hedefi_sec", { status: "ok" }); await s2; await bekle(); OUT.karttanSecildi = gorunur();
""",
        tmp_path,
        dil,
        "c17e",
    )
    uyari = _ui(dil)["backupSameDisk"]
    assert uyari in (out["diyalogda"]["kart"] or ""), out["diyalogda"]
    assert out["secildi"] == {"not": "BASKA-NOT", "kart": None}, (
        f"INC-C-17: hedef seçildi ama hatırlatma kaldı / kutudaki başka not silindi: {out['secildi']}"
    )
    assert uyari in (out["kutuda"]["not"] or ""), out["kutuda"]
    assert out["karttanSecildi"] == {"not": None, "kart": None}, (
        f"karttan seçimden sonra kutuda bayat not: {out['karttanSecildi']}"
    )


@_node_gerek
def test_KRITIK_INC_C17_hedefe_yeniden_ULASILINCA_karttaki_ulasilamiyor_uyarisi_kalkar(tmp_path):
    """Çürütme (B2): "Yedek hedefine ulaşılamıyor" kartta (kutu doluydu) — disk takıldı; sonraki refreshEnv kutuyu boş bulup
    yedekHedefiKontrol'e gider, hedef erişilebilir diye DÖNÜYOR ve karttaki yanlış uyarı kalıyordu."""
    out = _kos_yedek(
        """
  CEVAP.yedek_hedefi_durumu = { yol: "YEDEK-DISKI", erisilebilir: false };
  await yedekHedefiKontrol(); await bekle(); notice("BASKA-NOT"); OUT.kartta = gorunur();
  CEVAP.yedek_hedefi_durumu = { yol: "YEDEK-DISKI", erisilebilir: true };
  clearNotice(); await yedekHedefiKontrol(); await bekle(); OUT.ulasildi = gorunur();
""",
        tmp_path,
        "tr",
        "c17f",
    )
    assert "YEDEK-DISKI" in (out["kartta"]["kart"] or ""), out["kartta"]
    assert out["ulasildi"] == {"not": None, "kart": None}, (
        f"INC-C-17: hedef erişilebilir ama 'ulaşılamıyor' uyarısı kaldı: {out}"
    )


@_node_gerek
def test_KRITIK_INC_C17_kalici_depo_YAZILAMASA_da_SONRA_HATIRLAT_oturumda_bir_hafta_erteler(tmp_path):
    """Çürütme (B4): kalıcı depo yazılamazsa haftalık kural hep "zamanı" der; kartta "Sonra hatırlat"tan sonra ilk refreshEnv hatırlatmayı
    AYNI oturumda geri getiriyordu (G5-L'de erteleme oturum boyunca kalıyordu). Yeni açılışta yine hatırlatır (güvenli yön)."""
    out = _kos_yedek(
        """
  globalThis.localStorage = { getItem: () => { throw new Error("yok"); }, setItem: () => { throw new Error("yok"); } };
  await yedekHedefiKontrol(); await bekle(); notice("BASKA-NOT");
  dugme("yedek-soru", t().backupLater).onclick(); OUT.ertelendi = gorunur();
  await yedekSorusuGoster(false); await bekle(); clearNotice(); await yedekHedefiKontrol(); await bekle(); OUT.ayniOturum = gorunur();
  yeniOturum(); await yedekHedefiKontrol(); await bekle(); OUT.yeniAcilis = gorunur();
""",
        tmp_path,
        "tr",
        "c17g",
    )
    assert out["ertelendi"] == {"not": "BASKA-NOT", "kart": None}, out["ertelendi"]
    assert out["ayniOturum"] == {"not": None, "kart": None}, (
        f"INC-C-17: depo yazılamayınca erteleme aynı oturumda bozuldu: {out}"
    )
    assert _ui("tr")["backupSameDisk"] in (out["yeniAcilis"]["not"] or ""), (
        f"yeni açılışta hatırlatmadı: {out['yeniAcilis']}"
    )


@_node_gerek
def test_KRITIK_INC_C17_ilk_kurulum_sorusu_hatirlatma_koluyla_GIZLENMEZ_gec_gelen_yanit_dahil(tmp_path):
    """P4 / C-G5L-3: refreshEnv zincirinin `yedekSorusuGoster(false)`ı yedekIlkSoru'ya bakmıyordu — haftalık kayıt tazeyken (WebView deposu
    korunmuş yeniden kurulum) ilk kurulum sorusunu (`yedekSorusuGoster(true)`) siliyordu. Geç gelen sırada da: (false)'ın yanıtı (true)'dan
    SONRA gelirse ilk soru kalır."""
    out = _kos_yedek(
        """
  DEPO[YEDEK_HATIRLATMA_ANAHTARI] = String(SIMDI - __GUN__);                     // son 7 gün içinde hatırlatılmış
  yedekIlkSoru = true; await yedekSorusuGoster(true); await bekle(); OUT.ilk = gorunur();
  await yedekSorusuGoster(false); await bekle(); OUT.zincir = gorunur();
  yedekIlkSoru = false; yedekSorusuSon = null; yedekSorusuCiz();
  CEVAP.yedek_hedefi_durumu = "ertele";
  const p1 = yedekSorusuGoster(true), p2 = yedekSorusuGoster(false);
  coz("yedek_hedefi_durumu", { yol: null, erisilebilir: false }); await p1; await bekle(); OUT.gecIlk = gorunur();
  coz("yedek_hedefi_durumu", { yol: null, erisilebilir: false }); await p2; await bekle(); OUT.gecSonra = gorunur();
""",
        tmp_path,
        "tr",
        "c17d",
    )
    soru = _ui("tr")["backupAsk"]
    assert soru in (out["ilk"]["kart"] or ""), out["ilk"]
    assert soru in (out["zincir"]["kart"] or ""), (
        f"INC-C-17: refreshEnv zinciri ilk kurulum sorusunu sildi: {out['zincir']}"
    )
    assert soru in (out["gecIlk"]["kart"] or ""), out["gecIlk"]
    assert soru in (out["gecSonra"]["kart"] or ""), (
        f"INC-C-17: geç gelen hatırlatma yanıtı ilk kurulum sorusunu ezdi: {out['gecSonra']}"
    )


@_node_gerek
def test_KRITIK_S245_52_veri_YOKKEN_ayni_diskte_uyarisi_YOK_hafta_YAKILMAZ_veri_gelince_cikar(tmp_path):
    """2.4.5 #52: hiç başlatılmamış kurulumda «Yedekler şu anda hasta verisiyle AYNI diskte» yazıyordu; ne veri ne yedek vardı. Uyarı veri
    oluşunca çıkar (haftalık kayıt boşa yazılmaz); seçilmiş hedefe ulaşılamaması ve ilk kurulumun sorusu veriden bağımsızdır."""
    out = _kos_yedek(
        """
  CEVAP.yedek_hedefi_durumu = { yol: null, erisilebilir: false, veri_var: false };
  await yedekHedefiKontrol(); await bekle(); OUT.bos = gorunur();
  await yedekSorusuGoster(false); await bekle(); OUT.bosKart = gorunur();
  await yedekSorusuGoster(true); await bekle(); OUT.ilkSoru = gorunur();
  yeniOturum(); CEVAP.yedek_hedefi_durumu = { yol: null, erisilebilir: false, veri_var: true };
  await yedekHedefiKontrol(); await bekle(); OUT.veriVar = gorunur();
  yeniOturum(); SIMDI += 8 * __GUN__; CEVAP.yedek_hedefi_durumu = { yol: "E:/yedek", erisilebilir: false, veri_var: false };
  await yedekHedefiKontrol(); await bekle(); OUT.ulasilamiyor = gorunur();
""",
        tmp_path,
        "tr",
        "s245b",
    )
    x = _ui("tr")
    assert out["bos"] == {"not": None, "kart": None}, f"#52: veri yokken uyarı çıktı: {out['bos']}"
    assert out["bosKart"] == {"not": None, "kart": None}, f"#52: veri yokken uyarı kartta çıktı: {out['bosKart']}"
    assert x["backupAsk"] in (out["ilkSoru"]["kart"] or ""), "ilk kurulumun sorusu veriden bağımsız sorulur"
    assert x["backupSameDisk"] in (out["veriVar"]["not"] or ""), f"veri oluşunca uyarı çıkmalı: {out['veriVar']}"
    assert "E:/yedek" in (out["ulasilamiyor"]["not"] or ""), out["ulasilamiyor"]


@_node_gerek
def test_UX062_kalici_depo_YOKSA_eskisi_gibi_her_acilista_hatirlatir(tmp_path):
    """Depo (localStorage) yoksa / hata verirse erteleme kaydedilemez → GÜVENLİ yön: her açılışta hatırlat (eski davranış)."""
    out = d.kos(
        r"""
  globalThis.localStorage = { getItem: () => { throw new Error("yok"); }, setItem: () => { throw new Error("yok"); } };
  CEVAP.yedek_hedefi_durumu = { yol: null, erisilebilir: false };
  await yedekHedefiKontrol(); await bekle(); OUT.a = !$("notice").hidden;
  clearNotice(); await yedekHedefiKontrol(); await bekle(); OUT.b = !$("notice").hidden;
""",
        _yedek_parcalari(),
        tmp_path,
        ad="ux062b",
    )
    assert out["a"] and out["b"], out


@_node_gerek
def test_UX062_AYARLAR_dugmesi_paneli_acar_kapatir(tmp_path):
    h = d.ham()
    out = d.kos(
        """
  $("bakim").hidden = true; const once = $("bakim").hidden; globalThis.KAYDIRILAN = [];
  $("btn-bakim").onclick(); OUT.acik = [$("bakim").hidden, $("btn-bakim").getAttribute("aria-expanded")]; OUT.kaydir = globalThis.KAYDIRILAN.slice();
  $("btn-bakim").onclick(); OUT.kapali = [$("bakim").hidden, $("btn-bakim").getAttribute("aria-expanded")]; OUT.once = once;
""",
        # INC-C-23: panel açılırken yerleşim gözlemcisi iki kare bastırılır (davranış test_R4C_…)
        [
            "let panelAciliyor = false;",
            d.fonksiyon(h, "function panelAcilisiniKoru()"),
            d.atama(h, '$("btn-bakim").onclick = () => {'),
        ],
        tmp_path,
        ad="ux062c",
    )
    assert out["once"] is True and out["acik"] == [False, "true"] and out["kapali"] == [True, "false"], out
    assert out["kaydir"] == [["bakim", "nearest"]], (
        f"açılan panel görünür alana getirilmedi (dar pencerede alttan taşar): {out}"
    )


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_UX062_KILAVUZ_onar_ve_kaldir_YOLUNU_Ayarlar_uzerinden_anlatir(dil):
    """BAYATLAMA (ürün içi belge): sorun giderme "bu penceredeki ‘Onar’a basın" diyordu; düğmeler artık "Ayarlar" altında ve gerçek
    etiketleri `ui.repair` / `ui.uninstall` — kılavuz yolu katalogdaki GERÇEK adlarla söyler (düğme adı değişirse burada kırmızı)."""
    x = _ui(dil)
    tr = x["kilavuz"]["trouble"]
    assert f"‘{x['bakim']}’" in tr["k01"]["b"] and f"‘{x['repair']}’" in tr["k01"]["b"], tr["k01"]
    assert f"‘{x['bakim']}’" in tr["k03"]["b"] and f"‘{x['uninstall']}’" in tr["k03"]["b"], tr["k03"]


# INC-C-15 (R243 erken inceleme C:G5-L — C-G5L-2 / P1): onarım düğmesine yönlendiren kurtarma / hata iletileri
_ONARIM_ILETILERI = ["ui.rtBlocked", "ui.rtRollbackFail"] + [
    f"rust.kurulum.{k}"
    for k in (
        "appGeriAlinamadi",
        "guncellemeGeriAlinamadi",
        "katmanEksikGeriAlinamadi",
        "kalanOnbellekYok",
        "onbellekBozuk",
        "onbellekOkunamadi",
        "onbellekYok",
        "paketGuvensiz",
        "silinemedi",
    )
]
# INC-C-22 (C-G5L2-T1): açılış tırnağı kelime içi kesme olamaz ("Vet'i kapatıp 'Kurulumu onar'" — eskiden "'i kapatıp '" eşleşip asıl anmayı
# tüketiyordu → bayat ileti yeşil geçerdi).
_TIRNAKLI = re.compile(r"(?<!\w)[‘'\"“]([^‘’'\"“”]{1,40})[’'\"”]")


def _bayat_onarim_anmalari(deger: dict, adlar: set, on: str) -> list:
    return [
        (a, v)
        for a, v in deger.items()
        if isinstance(v, str)
        for m in _TIRNAKLI.finditer(v)
        if m.group(1).strip() in adlar and not v[: m.start()].endswith(on)
    ]


def test_INC_C22_bayat_anma_kapisi_KELIME_ICI_kesmeye_kaymaz():
    """Kapının kendi gücü (C-G5L2-T1): kelime içi kesmeli bayat ileti yakalanır; doğru yazılmış yol yakalanmaz."""
    on, adlar = "‘Ayarlar’ › ", {"Kurulumu onar", "Onar"}
    bayat = {"a": "PEMF Vet'i kapatıp 'Kurulumu onar' ile deneyin", "b": "Windows'ta \"Onar\" deyin"}
    assert [a for a, _ in _bayat_onarim_anmalari(bayat, adlar, on)] == ["a", "b"]
    assert _bayat_onarim_anmalari({"c": "Vet'i kapatıp ‘Ayarlar’ › ‘Kurulumu onar’ çalıştırın"}, adlar, on) == []


def _yapraklar(o: dict, on: str = ""):
    for k, v in o.items():
        if isinstance(v, dict):
            yield from _yapraklar(v, f"{on}{k}.")
        else:
            yield f"{on}{k}", v


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C15_onarima_yonlendiren_HER_ileti_AYARLAR_yolunu_GERCEK_adlarla_soyler(dil):
    """UX-062 "Kurulumu onar"ı kapalı "Ayarlar" paneline taşıdı; kılavuz düzeldi ama kurtarma / hata iletileri (geri alma tamamlanamadı ·
    otomatik deneme durduruldu · çekirdeğin GERİ ALINAMADI / önbellek / silinemedi iletileri) hâlâ "'Onar' ile…" diyordu — ekranda öyle
    görünen bir düğme yok. Yol katalogdaki GERÇEK `ui.bakim` / `ui.repair` değerleriyle kurulur (ad değişirse kırmızı). Genel kapı:
    katalogda onarım düğmesini TIRNAKLA anan her ileti ("Onar" / "Repair" ya da tam adı) yolu söyler — yeni ileti bayat yazılamaz."""
    kat = json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))
    x = kat["ui"]
    on = f"‘{x['bakim']}’ › "
    yol = f"{on}‘{x['repair']}’"
    deger = dict(_yapraklar(kat))
    eksik = [a for a in _ONARIM_ILETILERI if yol not in deger[a]]
    assert not eksik, f"INC-C-15: onarıma yönlendiren ileti ‘Ayarlar’ yolunu söylemiyor ({dil}): {eksik}"
    adlar = {x["repair"], "Onar" if dil == "tr" else "Repair"}
    bayat = _bayat_onarim_anmalari(deger, adlar, on)
    assert not bayat, f"onarım düğmesini 'Ayarlar' yolu olmadan anan ileti ({dil}): {bayat}"


# ── INC-C-21 (R243 erken inceleme C:G5-L2 — C-G5L2-DG-1 / R1 / UI-2, ORTA, önceden var) ──────────────────────────────────────────────
# GEÇ GELEN VERİ: refreshEnv zinciri kutuyu BOŞ görüp `yedek_hedefi_durumu`nu bekler (yanıt vermeyen ağ paylaşımında saniyeler — shell.rs);
# bu arada bootNetwork kutuya güncelleme sorusunu (onay kartı, Y253) ya da rtBlocked'ı yazar; yanıt gelince yedekNotuCiz kutuyu koşulsuz
# devralıp onları siliyordu — `sonOnaySorusu` / `sonBildirim` yüzünden o oturumda geri gelmiyorlardı (başsız Edge'de de: 880 × 600, 2,5 sn
# geç yanıt → onay kartı yerine yedek notu). Artık bekleyişte kutuya YENİ not geldiyse hatırlatma KENDİ kartına (#yedek-soru) gider.
def _c21_parcalari() -> list[str]:
    h = d.ham()
    return _yedek_parcalari() + [
        d.satir(h, "const fmtBytes = (n) =>"),
        d.fonksiyon(h, "function onayKartiGoster(oz)"),
        d.fonksiyon(h, "function onayNotu(oz)"),
        "function onaySatirlari() { return ['ONAY-SATIRI']; }",
    ]


_C21_GELEN = {"onay_karti": "onayKartiGoster({ toplamBayt: 1 });", "rtBlocked": "notice(t().rtBlocked);"}


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize("gelen", sorted(_C21_GELEN))
def test_KRITIK_INC_C21_yedek_yaniti_GEC_gelince_bekleyiste_yazilan_notu_SILMEZ_hatirlatma_KARTTA(tmp_path, dil, gelen):
    out = d.kos(
        _DEPO
        + """
  CEVAP.yedek_hedefi_durumu = "ertele";
  const k = yedekHedefiKontrol(); await bekle();                 // zincir kutuyu BOŞ gördü, yanıt asılı
  __YAZ__ OUT.once = gorunur();                                  // bu arada bootNetwork kutuya yazdı
  coz("yedek_hedefi_durumu", { yol: "N:/klinik-yedek", erisilebilir: false }); await k; await bekle();
  OUT.sonra = gorunur(); OUT.onayDugmesi = !!$("onay-evet");
""".replace("__YAZ__", _C21_GELEN[gelen]),
        _c21_parcalari(),
        tmp_path,
        dil=dil,
        ad="c21y",
    )
    x = _ui(dil)
    once = out["once"]["not"]
    assert once and (x["onayBaslik"] if gelen == "onay_karti" else x["rtBlocked"]) in once, (
        f"düzenek notu kuramadı: {out}"
    )
    s = out["sonra"]
    assert s["not"] == once, f"INC-C-21: GEÇ gelen yedek yanıtı bekleyişte yazılan notu ({gelen}) sildi: {s}"
    if gelen == "onay_karti":
        assert out["onayDugmesi"], f"INC-C-21: güncelleme sorusunun 'Güncelle' düğmesi kayboldu: {out}"
    assert "N:/klinik-yedek" in (s["kart"] or ""), f"INC-C-21: hatırlatma kendi kartına geçmedi (kayboldu): {s}"


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C21_yedek_yaniti_GEC_bekleyiste_kutu_BOS_kaldiysa_ya_da_KENDI_notuysa_KUTUDA(tmp_path, dil):
    """Karşı kollar (aşırı düzeltme olmasın): bekleyişte kutu boş kaldı · yazılıp TEMİZLENDİ · kutuda zaten yedek notunun kendisi var (başka
    zincir) → hatırlatma KUTUDA (kartta ikinci kopya yok)."""
    out = _kos_yedek(
        """
  const yanit = { yol: "N:/klinik-yedek", erisilebilir: false };
  CEVAP.yedek_hedefi_durumu = "ertele";
  let k = yedekHedefiKontrol(); await bekle(); coz("yedek_hedefi_durumu", yanit); await k; await bekle(); OUT.bos = gorunur();
  yeniOturum(); SIMDI += 8 * __GUN__;
  k = yedekHedefiKontrol(); await bekle(); notice("GECICI"); clearNotice(); coz("yedek_hedefi_durumu", yanit); await k; await bekle();
  OUT.temizlendi = gorunur();
  yeniOturum(); SIMDI += 8 * __GUN__;
  k = yedekHedefiKontrol(); await bekle(); yedekHatirlatmaGerekli(); yedekNotuCiz(yanit); coz("yedek_hedefi_durumu", yanit); await k; await bekle();
  OUT.kendi = gorunur();
""",
        tmp_path,
        dil,
        "c21y2",
    )
    for kol in ("bos", "temizlendi", "kendi"):
        g = out[kol]
        assert "N:/klinik-yedek" in (g["not"] or "") and g["kart"] is None, (
            f"INC-C-21 ({kol}): hatırlatma kutuda olmalıydı (iki yerde / yalnız kartta): {g}"
        )


# ── INC-C-22 (erken inceleme C-G5-L2 DÜŞÜK'leri)
@_node_gerek
def test_INC_C22_DG2_ilk_soru_GEREKMEDIYSE_oturumun_hatirlatma_kolu_KAPANMAZ(tmp_path):
    """C-G5L2-DG-2 (KISMEN): `ilkSoruKartta()` `yedekIlkSoru`yu da sayıyor; ilk kurulumda hedef ZATEN erişilebilirse kart hiç çizilmiyor ama
    bayrak oturum boyunca true kalıyor → disk sonra çıkarılınca kutu doluyken refreshEnv'in `yedekSorusuGoster(false)`ı hemen dönüyor,
    "yedek hedefine ulaşılamıyor" o oturumda hiçbir yerde çıkmıyordu. İlk soru gerekmediyse (ya da sorulamadıysa) bayrak düşer."""
    out = _kos_yedek(
        """
  CEVAP.yedek_hedefi_durumu = { yol: "YEDEK-DISKI", erisilebilir: true };
  yedekIlkSoru = true; await yedekSorusuGoster(true); await bekle(); OUT.ilk = gorunur();
  CEVAP.yedek_hedefi_durumu = { yol: "YEDEK-DISKI", erisilebilir: false }; notice("BASKA-NOT");
  await yedekSorusuGoster(false); await bekle(); OUT.diskCikti = gorunur();
""",
        tmp_path,
        "tr",
        "c22a",
    )
    assert out["ilk"] == {"not": None, "kart": None}, out["ilk"]
    assert "YEDEK-DISKI" in (out["diskCikti"]["kart"] or ""), (
        f"INC-C-22: ilk soru gerekmediği hâlde bayrak hatırlatmayı oturum boyu kapattı: {out['diskCikti']}"
    )


@_node_gerek
def test_INC_C22_R2_kutuda_YEDEK_notu_varken_kartta_IKINCI_kez_cizilmez_ulasilinca_KALKAR(tmp_path):
    """C-G5L2-R2: kutuda yedek notu dururken refreshEnv `yedekSorusuGoster(false)` koluna giriyor, hatırlatma oturumda açık olduğu için
    aynı uyarı KARTTA da çiziliyordu (iki yerde birden); hedef bu arada erişilebilir olduysa kutudaki "ulaşılamıyor" notu da kalkmıyordu."""
    out = _kos_yedek(
        """
  CEVAP.yedek_hedefi_durumu = { yol: "YEDEK-DISKI", erisilebilir: false };
  await yedekHedefiKontrol(); await bekle(); OUT.kutuda = gorunur();
  await yedekSorusuGoster(false); await bekle(); OUT.zincir = gorunur();
  CEVAP.yedek_hedefi_durumu = { yol: "YEDEK-DISKI", erisilebilir: true };
  await yedekSorusuGoster(false); await bekle(); OUT.ulasildi = gorunur();
""",
        tmp_path,
        "tr",
        "c22b",
    )
    assert "YEDEK-DISKI" in (out["kutuda"]["not"] or "") and out["kutuda"]["kart"] is None, out["kutuda"]
    assert out["zincir"]["kart"] is None and "YEDEK-DISKI" in (out["zincir"]["not"] or ""), (
        f"INC-C-22: aynı yedek uyarısı kutuda VE kartta: {out['zincir']}"
    )
    assert out["ulasildi"] == {"not": None, "kart": None}, (
        f"hedefe ulaşıldı ama 'ulaşılamıyor' notu kaldı: {out['ulasildi']}"
    )


@_node_gerek
def test_INC_C22_DG2_ilk_soru_SORULAMAZSA_da_bayrak_duser(tmp_path):
    """DG-2 (hata kolu): `yedek_hedefi_durumu` hata verirse ilk soru çizilemez — bayrak yine oturum boyu kalmaz."""
    out = _kos_yedek(
        """
  CEVAP.yedek_hedefi_durumu = new Error("komut yok");
  yedekIlkSoru = true; await yedekSorusuGoster(true); await bekle(); OUT.bayrak = yedekIlkSoru; OUT.gor = gorunur();
""",
        tmp_path,
        "tr",
        "c22c",
    )
    assert out["bayrak"] is False and out["gor"] == {"not": None, "kart": None}, out
