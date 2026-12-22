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
from pathlib import Path

import baslatici_sira_duzenegi as d
import capraz
import pytest

KOK = Path(__file__).resolve().parents[1]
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
    ]


# Kalıcı depo (WebView2 localStorage) sahtesi + saat senaryonun elinde.
_DEPO = r"""
const DEPO = {}; globalThis.localStorage = { getItem: (k) => (k in DEPO ? DEPO[k] : null), setItem: (k, v) => { DEPO[k] = String(v); } };
let SIMDI = 1_800_000_000_000; Date.now = () => SIMDI;
CEVAP.yedek_hedefi_durumu = { yol: null, erisilebilir: false };   // hedef seçilmemiş → "AYNI diskte" uyarısı
const gorunur = () => ({ not: !$("notice").hidden ? $("notice").textContent : null, kart: !$("yedek-soru").hidden ? $("yedek-soru").textContent : null });
"""


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_UX062_yedek_uyarisi_HAFTADA_bir_SONRA_HATIRLAT_bir_hafta_erteler(tmp_path, dil):
    out = d.kos(
        _DEPO
        + f"""
  await yedekHedefiKontrol(); await bekle(); OUT.ilk = gorunur();
  clearNotice(); SIMDI += 1 * {GUN}; await yedekHedefiKontrol(); await bekle(); OUT.ertesiGun = gorunur();
  clearNotice(); SIMDI += 6 * {GUN} + 1000; await yedekHedefiKontrol(); await bekle(); OUT.birHafta = gorunur();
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
        [d.atama(h, '$("btn-bakim").onclick = () => {')],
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
