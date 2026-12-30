# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GY-B3 (Y337 · istem 61 5b) — makine dışı yedek hedefi İLK KURULUMDA SORULUR (başlatıcı; DAVRANIŞ, Node'da gerçek işlevler).

Önce: hedef kurulumda hiç sorulmuyordu, varsayılan YOK; hatırlatma yalnız SONRAKİ açılışlarda ve bildirim kutusunu paylaştığı için
paylaşım / güvenlik duvarı notu varken GÖRÜNMÜYORDU. Şimdi: ilk kurulum bitince soru KENDİ kartında (`#yedek-soru`, hazır ekranı);
"Yedek hedefi seç" / "Sonra hatırlat" (yalnız bu oturum); hedef kurulu + erişilebilirse kart yok; hedef kurulana dek her açılışta
hatırlatılır (bildirim kutusu doluysa kartta). İlk kurulumun sorusu çıkınca kutudaki eski hatırlatma ÇİFT çıkmaz.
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

_DOM = r"""
function eleman(tag) {
  return { tag, children: [], hidden: false, disabled: false, className: "", _t: "", onclick: null,
    appendChild(c) { this.children.push(c); return c; }, querySelector() { return null; },
    set textContent(v) { this._t = v; if (v === "") this.children = []; }, get textContent() { return this._t; } };
}
globalThis.document = { createElement: eleman };
const el = {}; const $ = (id) => (el[id] ||= Object.assign(eleman("div"), { hidden: true }));
"""


def _fonksiyon(ham: str, imza: str, kapanis: str = "\n      }") -> str:
    i = ham.index(imza)
    return ham[i : ham.index(kapanis, i) + len(kapanis)]


def _kos(senaryo: str, tmp_path: Path) -> dict:
    ham = _UI.read_text(encoding="utf-8").replace("\r\n", "\n")
    kod = "\n".join(
        [
            _KATALOG.read_text(encoding="utf-8").replace("window.PEMF_I18N_KATALOG", "globalThis.KAT"),
            'const LANG = "tr"; const t = () => KAT[LANG];',
            next(s for s in ham.splitlines() if s.strip().startswith("const tf = ")),
            _DOM,
            next(s for s in ham.splitlines() if s.strip().startswith("let yedekIlkSoru = false")),
            "let yedekNotuDurum = null, agNotuGorunur = false; const kutu = [];",
            "function notice() {} function clearNotice() {}",
            "const cagri = []; let yanit = {};",
            "async function invoke(ad) { cagri.push(ad); const y = yanit[ad]; if (y instanceof Error) throw y; return typeof y === 'function' ? y() : y; }",
            # UX-062: haftalık hatırlatma kuralı (kalıcı depo yoksa — bu düzenekte — her açılışta hatırlatır: eski davranış)
            next(s for s in ham.splitlines() if s.strip().startswith("const YEDEK_HATIRLATMA_MS = ")),
            next(s for s in ham.splitlines() if s.strip().startswith("const YEDEK_HATIRLATMA_ANAHTARI = ")),
            _fonksiyon(ham, "function yedekHatirlatmaZamaniMi(simdi)"),
            _fonksiyon(ham, "function yedekHatirlatildi(simdi)"),
            _fonksiyon(ham, "function yedekSorusuCiz()"),
            _fonksiyon(ham, "async function yedekSorusuGoster(ilk)"),
            # INC-C-17: oturumluk hatırlatma + ilk soru koruması
            next(s for s in ham.splitlines() if s.strip().startswith("let yedekHatirlatmaAcik = false")),
            next(s for s in ham.splitlines() if s.strip().startswith("const yedekUyarisiBos = ")),
            _fonksiyon(ham, "function yedekHatirlatmaGerekli()"),
            _fonksiyon(ham, "function yedekHatirlatmaKapat(kayit)"),
            _fonksiyon(ham, "function yedekNotuKartaTasi(d)"),
            _fonksiyon(ham, "function ilkSoruKartta()"),
            _fonksiyon(ham, "function kutuyuDevral()"),  # INC-C-14: yedek notu kutuyu bununla devralır
            _fonksiyon(ham, "function yedekNotuCiz(d)").replace('$("notice")', '$("notice")'),
            _fonksiyon(ham, "async function yedekHedefiKontrol()"),
            # INC-C-21: yedekHedefiKontrol yanıt GEÇ gelince bekleyişte yazılan notu ezmez (kutunun not kimliği)
            next(s for s in ham.splitlines() if s.strip().startswith("function kutuNotu()")),
            _fonksiyon(ham, "function kutuBeklerkenDoldu(onceki)"),
            "function kart() { const k = $('yedek-soru'); return { gizli: k.hidden, metin: k.children[0] ? k.children[0].textContent : null,"
            " dugmeler: k.children.slice(1).map((b) => b.textContent) }; }",
            "(async () => {",
            senaryo,
            "})().catch((e) => { console.log(JSON.stringify({ CRASH: String(e && e.stack || e) })); });",
        ]
    )
    js = tmp_path / "b3.js"
    js.write_text(kod, encoding="utf-8")
    r = subprocess.run([_NODE, str(js)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr[-3000:]
    cikti = json.loads([s for s in r.stdout.splitlines() if s.startswith("{")][-1])
    assert "CRASH" not in cikti, cikti["CRASH"]
    return cikti


def test_KRITIK_B3_HEDEFSIZ_ilk_kurulumda_SORU_karti_cikar_sonra_hatirlat_gizler(tmp_path):
    c = _kos(
        """
      yanit.yedek_hedefi_durumu = { yol: null, erisilebilir: false };
      await yedekSorusuGoster(true); const ilk = kart();
      $('yedek-soru').children[2].onclick(); const ertelendi = kart();
      await yedekSorusuGoster(false); const ayniOturum = kart();
      console.log(JSON.stringify({ ilk, ertelendi, ayniOturum }));
    """,
        tmp_path,
    )
    assert c["ilk"]["gizli"] is False and c["ilk"]["metin"].startswith(
        "Yedeklerinizin bir kopyasını harici bir diske"
    ), c["ilk"]
    assert c["ilk"]["dugmeler"] == ["Yedek hedefi seç", "Sonra hatırlat"], c["ilk"]
    assert c["ertelendi"]["gizli"] is True and c["ayniOturum"]["gizli"] is True, (
        "\"Sonra hatırlat\" aynı oturumda yeniden sordu"
    )


def test_KRITIK_B3_hedef_KURULU_ve_erisilebilirse_kart_YOK_erisilemezse_HATIRLATIR(tmp_path):
    c = _kos(
        """
      yanit.yedek_hedefi_durumu = { yol: "E:\\\\PEMF", erisilebilir: true };
      await yedekSorusuGoster(true); const kurulu = kart();
      yanit.yedek_hedefi_durumu = { yol: "E:\\\\PEMF", erisilebilir: false };
      await yedekSorusuGoster(false); const erisilemez = kart();
      yanit.yedek_hedefi_durumu = { yol: null, erisilebilir: false };
      await yedekSorusuGoster(false); const sonraki = kart();
      yanit.yedek_hedefi_durumu = new Error("komut çöktü");
      await yedekSorusuGoster(false); const coktu = kart();
      console.log(JSON.stringify({ kurulu, erisilemez, sonraki, coktu }));
    """,
        tmp_path,
    )
    assert c["kurulu"]["gizli"] is True, c
    assert c["erisilemez"]["gizli"] is False and "E:\\PEMF" in c["erisilemez"]["metin"], c["erisilemez"]
    assert c["sonraki"]["metin"].startswith("Yedekler şu anda hasta verisiyle AYNI diskte"), c["sonraki"]
    assert c["coktu"] == c["sonraki"], "komut çökünce kart bozuldu"


def test_B3_hedef_SECILINCE_kart_kalkar_secilmezse_dugme_yeniden_acilir(tmp_path):
    c = _kos(
        """
      yanit.yedek_hedefi_durumu = { yol: null };
      await yedekSorusuGoster(true);
      yanit.yedek_hedefi_sec = { status: "cancelled" };
      const sec = () => $('yedek-soru').children[1];
      await sec().onclick(); const vazgecti = { kart: kart(), acik: !sec().disabled };
      yanit.yedek_hedefi_sec = new Error("klasör seçici açılamadı");
      await sec().onclick(); const hata = kart();
      yanit.yedek_hedefi_sec = { status: "ok" };
      await sec().onclick(); const secildi = kart();
      console.log(JSON.stringify({ vazgecti, hata, secildi, ilkSoru: yedekIlkSoru, cagri }));
    """,
        tmp_path,
    )
    assert c["vazgecti"]["kart"]["gizli"] is False and c["vazgecti"]["acik"] is True, c["vazgecti"]
    assert c["hata"]["metin"] == "Error: klasör seçici açılamadı", c["hata"]
    assert c["secildi"]["gizli"] is True and c["ilkSoru"] is False, c
    assert c["cagri"].count("yedek_hedefi_sec") == 3


def test_KRITIK_B3_ilk_kurulum_sorusu_varken_kutudaki_hatirlatma_CIFT_cikmaz(tmp_path):
    c = _kos(
        """
      yanit.yedek_hedefi_durumu = { yol: null };
      yedekIlkSoru = true; await yedekHedefiKontrol(); const ciftYok = $('notice').hidden;
      yedekIlkSoru = false; await yedekHedefiKontrol(); const sonra = $('notice').hidden;
      console.log(JSON.stringify({ ciftYok, sonra, cagri }));
    """,
        tmp_path,
    )
    assert c["ciftYok"] is True and c["sonra"] is False, c
    assert c["cagri"] == ["yedek_hedefi_durumu"], "ilk soru varken kutu yine sordu"


def test_B3_kurulum_ve_acilis_yollari_KABLOLU():
    ham = _UI.read_text(encoding="utf-8").replace("\r\n", "\n")
    kur = _fonksiyon(ham, "async function doInstall(profiles)")
    assert "const ilkKurulum = !baseInstalled;" in kur
    i, j, k = (
        kur.index("if (ilkKurulum) yedekIlkSoru = true;"),
        kur.index('await refreshEnv(); renderChips(); show("s-ready");'),
        kur.index("if (ilkKurulum) await yedekSorusuGoster(true);"),
    )
    assert i < j < k, "ilk kurulum sorusu hazır ekranından SONRA, kutu hatırlatmasından ÖNCE işaretlenmeli"
    env = _fonksiyon(ham, "async function refreshEnv()")
    assert 'if (typeof yedekSorusuGoster === "function") return yedekSorusuGoster(false);' in env, (
        "kutu doluyken hatırlatma kartta değil"
    )
    hazir = ham[ham.index('<section id="s-ready"') : ham.index("</section>", ham.index('<section id="s-ready"'))]
    assert 'id="yedek-soru"' in hazir
    assert "yedekSorusuCiz();" in _fonksiyon(ham, "function applyLang()")
