# -*- coding: utf-8 -*-
"""Y445 (sahip 06-12, bu PC'de 1.9.53 → 2.4.0 güncellemesi · istem 110 R1) — güncelleme arası geri bildirim: ADIM ADIM görünür ilerleme
+ eylem söyleyen hata metni (TR + EN). DAVRANIŞ: index.html'in GERÇEK işlevleri Node'da (sahte DOM / Tauri).

Sahip: "güncelleme sırasında uygulama kapanıp açılıyor, o aradaki boşlukta kullanıcı geri bildirimi yetersiz, ne olduğunu anlamıyor".
Önce: başlatıcı ekranında tek başlık + tek satır; boşluk penceresinde (`--guncelleme-ekrani`) yalnız hareketli bar + metin. Şimdi:
  * Güncelleme akışlarında (başlatıcının kendi güncellemesi `trySelfUpdate` · uygulama güncellemesi `tryRuntimeUpdate`) dört adım
    görünür: 1 İndiriliyor · 2 Doğrulanıyor · 3 Kuruluyor · 4 Yeniden başlatılıyor — çekirdeğin ilerleme olaylarıyla (`applyProgress`)
    ilerler; akış başarısız / iptal olunca liste kalkar (ekran geri alınır — mevcut kural).
  * Boşluk penceresi: 1–2 tamam, 3 etkin ("Kuruluyor"); 90 sn'de mevcut "uzun sürdü" ipucu; 150 sn'de eylem söyleyen HATA metni
    (kısayoldan / Başlat menüsünden aç → kurucuyu yeniden çalıştır → teknik destek). Pencere 180 sn'de kendiliğinden kapanır (Rust).
"""

from __future__ import annotations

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

pytestmark = pytest.mark.skipif((_NODE is None) and not capraz.ZORUNLU, reason="node yok")


def _fonksiyon(ham: str, imza: str, kapanis: str = "\n      }") -> str:
    i = ham.index(imza)
    j = ham.index(kapanis, i) + len(kapanis)
    return ham[i:j]


def _kos(senaryo: str, tmp_path: Path, dil: str = "tr") -> dict:
    ham = _UI.read_text(encoding="utf-8").replace("\r\n", "\n")
    parcalar = [
        next(s for s in ham.splitlines() if s.strip().startswith("const GUNC_ADIMLARI = ")),
        next(s for s in ham.splitlines() if s.strip().startswith("const GUNC_HATA_MS = ")),
        "let guncAdimKutusu = null;",
        _fonksiyon(ham, "function guncAdimNo(step)"),
        _fonksiyon(ham, "function guncAdimlariCiz(kutu, aktif)"),
        _fonksiyon(ham, "function guncAdimBaslat()"),
        _fonksiyon(ham, "function guncAdimBitir()"),
        _fonksiyon(ham, "function guncAdimIlerle(step)"),
        _fonksiyon(ham, "function guncellemeEkrani()"),
        _fonksiyon(ham, "async function trySelfUpdate(u)"),
    ]
    kod = "\n".join(
        [
            _KATALOG.read_text(encoding="utf-8").replace("window.PEMF_I18N_KATALOG", "globalThis.KAT"),
            f'const LANG = "{dil}"; const t = () => KAT[LANG];',
            next(s for s in ham.splitlines() if s.strip().startswith("const tf = ")),
            "const el = {}; const $ = (id) => (el[id] ||= { id, hidden: true, disabled: false, textContent: '', className: '' });",
            "const zaman = []; global.setTimeout = (fn, ms) => { zaman.push([ms, fn]); return zaman.length; };",
            "const doc = { documentElement: { classList: { add() {} } } }; global.document = doc;",
            "let EKRAN = 's-ready'; const show = (id) => { EKRAN = id; }; const curScreen = () => EKRAN;",
            "const resetInstallUI = () => {}; const startPolling = () => {}; const stopPolling = () => {}; const indet = () => {};",
            "const startKapisiKapat = () => {}; const notlar = []; const notice = (m) => notlar.push(String(m));",
            "let RET = null; const invoke = async (ad) => { if (ad === 'apply_self_update' && RET) throw new Error(RET); return null; };",
            *parcalar,
            "const adimlar = (k) => [1, 2, 3, 4].map((n) => [$(`${k}-${n}`).className, $(`${k}-${n}`).textContent]);",
            "(async () => {",
            senaryo,
            "})().catch((e) => { console.log(JSON.stringify({ CRASH: String(e && e.stack || e) })); });",
        ]
    )
    js = tmp_path / "y445.js"
    js.write_text(kod, encoding="utf-8")
    r = subprocess.run([_NODE, str(js)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr[-3000:]
    son = [s for s in r.stdout.splitlines() if s.startswith("{")][-1]
    cikti = json.loads(son)
    assert "CRASH" not in cikti, cikti["CRASH"]
    return cikti


def test_KRITIK_Y445_adim_eslemesi_cekirdek_ilerleme_olaylarindan():
    c = None
    senaryo = """
      const n = ["downloading", "reconnecting", "cached", "verifying", "extracting", "starting_backend", "ready", "bilinmeyen"]
        .map((s) => guncAdimNo(s));
      console.log(JSON.stringify({ n }));
    """
    import tempfile

    with tempfile.TemporaryDirectory() as d:
        c = _kos(senaryo, Path(d))
    assert c["n"] == [1, 1, 1, 2, 3, 4, 5, 0], c


@pytest.mark.parametrize(
    ("dil", "beklenen"),
    [
        ("tr", ["✓ 1/4 · İndiriliyor", "✓ 2/4 · Doğrulanıyor", "… 3/4 · Kuruluyor", " 4/4 · Yeniden başlatılıyor"]),
        ("en", ["✓ 1/4 · Downloading", "✓ 2/4 · Verifying", "… 3/4 · Installing", " 4/4 · Restarting"]),
    ],
)
def test_KRITIK_Y445_kendi_guncellemesi_ADIMLARI_gosterir_ilerledikce_doldurur_basarisizlikta_KALDIRIR(
    tmp_path, dil, beklenen
):
    senaryo = """
      RET = null; await trySelfUpdate({ installer_url: "u", sha256: "s", version: "3.0.0" });
      const basta = { gorunur: !$("inst-adimlar").hidden, adim: adimlar("inst-adimlar"), kutu: guncAdimKutusu };
      guncAdimIlerle("downloading"); guncAdimIlerle("verifying"); guncAdimIlerle("extracting");
      const ucte = adimlar("inst-adimlar");
      guncAdimIlerle("bilinmeyen"); const degismez = adimlar("inst-adimlar");
      RET = "indirme kesildi"; await trySelfUpdate({ installer_url: "u", sha256: "s", version: "3.0.0" });
      const hata = { gorunur: !$("inst-adimlar").hidden, kutu: guncAdimKutusu, notlar };
      guncAdimIlerle("verifying"); // akış bitti → olay listeyi YENİDEN açmaz
      console.log(JSON.stringify({ basta, ucte, degismez, hata, sonra: !$("inst-adimlar").hidden }));
    """
    c = _kos(senaryo, tmp_path, dil)
    # başarılı istekte Rust çıkar (true döner) — liste görünür kalır; ilk adım etkin
    assert c["basta"]["gorunur"] is True and c["basta"]["adim"][0][0] == "aktif", c["basta"]
    assert [x[0] for x in c["ucte"]] == ["tamam", "tamam", "aktif", "bekliyor"], c["ucte"]
    assert [x[1] for x in c["ucte"]] == beklenen, c["ucte"]
    assert c["degismez"] == c["ucte"], "bilinmeyen olay adımları değiştirdi"
    assert c["hata"]["gorunur"] is False and c["hata"]["kutu"] is None, (
        "başarısız güncellemede adım listesi ekranda kaldı"
    )
    assert c["hata"]["notlar"], "başarısızlık SESSİZ kaldı"
    assert c["sonra"] is False


def test_KRITIK_Y445_bosluk_penceresi_adimlar_3_ETKIN_90sn_ipucu_150sn_EYLEM_soyleyen_hata(tmp_path):
    for dil, metin in (
        ("tr", "PEMF Vet kurucusunu yeniden çalıştırın"),
        ("en", "run the PEMF Vet installer again"),
    ):
        c = _kos(
            """
          guncellemeEkrani();
          const ilk = { adim: adimlar("gunc-adimlar"), yavas: $("gunc-slow").hidden, hata: $("gunc-hata").hidden, ekran: EKRAN };
          const sureler = zaman.map((z) => z[0]).sort((a, b) => a - b);
          for (const [, fn] of zaman.slice().sort((a, b) => a[0] - b[0])) fn();
          console.log(JSON.stringify({ ilk, sureler, yavas: $("gunc-slow").hidden, hata: $("gunc-hata").hidden,
            hataMetni: $("gunc-hata").textContent }));
        """,
            tmp_path,
            dil,
        )
        assert [x[0] for x in c["ilk"]["adim"]] == ["tamam", "tamam", "aktif", "bekliyor"], c["ilk"]
        assert c["ilk"]["yavas"] is True and c["ilk"]["hata"] is True and c["ilk"]["ekran"] == "s-guncelleme", c["ilk"]
        assert c["sureler"] == [90000, 150000], c["sureler"]
        assert c["yavas"] is False and c["hata"] is False and metin in c["hataMetni"], c


def test_Y445_uygulama_guncellemesi_ve_ilerleme_olayi_KANCALI():
    """`tryRuntimeUpdate` adım listesini açar ve her çıkışta kapatır; `applyProgress` her olayda `guncAdimIlerle` çağırır (kanca)."""
    ham = _UI.read_text(encoding="utf-8").replace("\r\n", "\n")
    rt = _fonksiyon(ham, "async function tryRuntimeUpdate()")
    # INC-C-11: finally sonunda depolama satırı da yeniden çizilir (adım listesi yine HER çıkışta kapanır)
    assert "guncAdimBaslat();" in rt, rt[-600:]
    assert re.search(r"finally \{\s*guncAdimBitir\(\); flowDone\(\);", rt), rt[-600:]
    assert "busy = false; stopPolling();" in _fonksiyon(ham, "function flowDone()"), (
        "akış sonu ekranı serbest bırakmıyor"
    )
    ap = _fonksiyon(ham, "function applyProgress(p)")
    assert "guncAdimIlerle(p.step);" in ap.split("switch (p.step)")[0], "ilerleme olayı adım listesine bağlı değil"
    for parca in ('id="inst-adimlar"', 'id="gunc-adimlar"', 'id="gunc-hata"'):
        assert parca in ham, parca
