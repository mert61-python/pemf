# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""R4-C (2.4.2 bağımsız incelemesi, mercek C — `DENETIM\\ZINCIR\\R242\\r4\\bulgular\\C.md`) — başlatıcıda geç gelen veriyle BAYAT kalan göstergeler.

R4-C.2: "Beni hatırla" kaydı yok + internetsiz → "Çevrimdışı başlat" → hazır ekranı; internet gelince rozet kalkıyor ama "İnternet bağlantısı yok"
bildirimi ve depolama satırındaki "Güncel paket listesi alınamadı" KALIYORDU (`agiYenidenDene` oturumsuzken yalnız giriş ekranında temizliyor,
alınan manifesti ATIYORDU). Ortak sıra (SHP-1): temizlik duraklatılmış indirme kartını SİLMEZ (`test_SHP1_…` "ag_oturumsuz").

Düzenek: `tests/baslatici_sira_duzenegi.py` (GERÇEK işlevler, sahte DOM ağacı, Rust yanıtlarının sırası senaryoda).
"""

import json
import re

import baslatici_sira_duzenegi as d
import capraz
import pytest

_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")

_ISLEVLER = [
    "function notice(msg, onRetry)",
    "function clearNotice()",
    "function stopPrefetchPoll()",
    "function agDenemeyiPlanla(hemen)",
    "async function agiYenidenDene()",
    "function depolamaCiz()",
    "function onbellekEngeli()",
    "async function depolamaYenile()",
    "function manifestiAta(raw)",
    "function renderChips()",
]
_YENI = ["function bgNotYaz(metin)", "function bgDuraklatildiYaz()", "function agNotunuKaldir()"]


def _parcalar() -> list[str]:
    h = d.ham()
    satirlar = [
        "const tf = (k, p) =>",
        "const fmtBytes = (n) =>",
        "let prefetchTimer = null, prefetchSeen = false",
        "let prefetchDuraklatildi = false, prefetchIptalEdildi = false;",
        "let prefetchSonIlerleme = null;",
        "const AG_DENEME_MS = ",
        "let agDenemeTimer = null;",
        "let agDenemeSayac = 0;",
        "let agDeneniyor = false;",
        "let depolamaSon = null;",
        "let depolamaSira = 0;",
    ]
    p = [d.satir(h, s) for s in satirlar]
    p += [d.fonksiyon(h, imza) for imza in _ISLEVLER]
    p += [d.varsa_islev(h, imza) for imza in _YENI]
    p.append(d.atama(h, '$("btn-offline-start").onclick = async () => {'))
    return p


_GOZ = r"""
const GB = 1073741824;
// Çekirdeğin gerçek kuralı (`onbellek::depolama_ozeti`): manifest yoksa `silinebilir` YOK.
CEVAP.depolama_ozeti = (a) => (a.manifestRaw ? { uygulama: GB, modeller: GB, onbellek: 5 * GB, silinebilir: 3 * GB } : { uygulama: GB, modeller: GB, onbellek: 5 * GB });
const durum = () => ({ ekran: EKRAN, bildirim: $("notice").hidden ? null : $("notice").textContent, neden: $("st-cache-neden").hidden ? null : $("st-cache-neden").textContent,
  onb: $("st-cache").textContent, manifest: manifestRaw, rozet: netOffline });
"""


def _kos(senaryo: str, tmp_path, dil: str = "tr") -> dict:
    return d.kos(_GOZ + senaryo, _parcalar(), tmp_path, dil=dil, ad="r4c")


def _katalog(dil: str) -> dict:
    js = d.KATALOG.read_text(encoding="utf-8")
    return json.loads(re.search(r"=\s*(\{.*\});?\s*$", js, re.S).group(1))[dil]


# Oturumsuz + internetsiz açılış: giriş ekranı → "Çevrimdışı başlat" → hazır ekranı (bildirim + manifestsiz depolama satırı).
_CEVRIMDISI_BASLAT = """
  authed = false; OTURUM = { logged_in: false }; netOffline = true; EKRAN = "s-login";
  await $("btn-offline-start").onclick(); await bekle(); OUT.once = durum();
"""


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_R4C2_oturumsuz_cevrimdisi_baslat_AG_GELINCE_bildirim_ve_alinamadi_KALKAR(tmp_path, dil):
    out = _kos(
        _CEVRIMDISI_BASLAT
        + """
  CEVAP.fetch_profiles = { raw: '{"m":1}', platform_supported: true, profiles: [], version: "2.4.3" };
  await agiYenidenDene(); await bekle(); OUT.sonra = durum();
""",
        tmp_path,
        dil,
    )
    x = _katalog(dil)
    o, s = out["once"], out["sonra"]
    assert o["ekran"] == "s-ready" and o["bildirim"] == x["offlineReady"] and o["neden"] == x["cacheNoManifest"], o
    assert s["rozet"] is False, s
    assert s["bildirim"] is None, f"R4-C.2: ağ geldi (rozet kalktı) ama 'İnternet bağlantısı yok' bildirimi KALDI: {s}"
    assert s["manifest"] == '{"m":1}' and s["neden"] is None, (
        f"R4-C.2: alınan manifest atıldı, 'alınamadı' uyarısı KALDI: {s}"
    )
    assert s["onb"] == d_satir(dil), s


def d_satir(dil: str) -> str:
    return {
        "tr": "İndirme önbelleği: 5.00 GB (silinebilir: 3.00 GB)",
        "en": "Download cache: 5.00 GB (can be freed: 3.00 GB)",
    }[dil]


@_node_gerek
def test_R4C2_ag_hala_YOKSA_bildirim_ve_uyari_KALIR(tmp_path):
    """Karşıt kanıt: sunucuya ulaşılamıyorsa (fetch_profiles fırlatır) bildirim ve uyarı DOĞRUDUR, kalır; yeniden deneme planlanır."""
    out = _kos(
        _CEVRIMDISI_BASLAT
        + """
  CEVAP.fetch_profiles = new Error("ag yok"); await agiYenidenDene(); await bekle(); OUT.sonra = durum(); OUT.plan = ZAMAN.bekleme.length;
""",
        tmp_path,
    )
    x = _katalog("tr")
    s = out["sonra"]
    assert (
        s["rozet"]
        and s["bildirim"] == x["offlineReady"]
        and s["neden"] == x["cacheNoManifest"]
        and s["manifest"] is None
    ), s
    assert out["plan"] >= 1, out


@_node_gerek
def test_R4C2_giris_ekraninda_da_temizlenir_manifest_atanir(tmp_path):
    """Eski davranışın kapsadığı yol (giriş ekranındayken ağ döner) bozulmaz: bildirim kalkar; manifest artık o yolda da atanır."""
    out = _kos(
        """
  authed = false; OTURUM = { logged_in: false }; netOffline = true; EKRAN = "s-login"; notice(t().offlineLogin);
  CEVAP.fetch_profiles = { raw: '{"m":7}', platform_supported: true, profiles: [], version: "2.4.3" };
  await agiYenidenDene(); await bekle(); OUT.sonra = durum();
""",
        tmp_path,
    )
    s = out["sonra"]
    assert s["ekran"] == "s-login" and s["bildirim"] is None and s["manifest"] == '{"m":7}', s


@_node_gerek
def test_R4C2_ham_manifestsiz_yanitta_bildirim_kalkar_manifest_ATANMAZ(tmp_path):
    """Sunucuya ulaşıldı ama yanıtta ham manifest yok (eski / bozuk yanıt): bildirim kalkar, `manifestRaw` uydurulmaz (uyarı doğru kalır)."""
    out = _kos(
        _CEVRIMDISI_BASLAT
        + """
  CEVAP.fetch_profiles = { platform_supported: true, profiles: [] }; await agiYenidenDene(); await bekle(); OUT.sonra = durum();
""",
        tmp_path,
    )
    s = out["sonra"]
    assert s["bildirim"] is None and s["manifest"] is None and s["neden"] == _katalog("tr")["cacheNoManifest"], s
