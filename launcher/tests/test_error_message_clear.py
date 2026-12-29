# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KURULUM HATASI KULLANICIYA ANLAŞILIR SÖYLENİR — saha bildirimi 2026-08-29.

Klinik ekranında kurulum şu ham metinle düştü:

    indirme aktarımı başarısız: https://…/base-deps.zip: Dns Failed: resolve dns name
    'github.com:443': Bilinen böyle bir ana bilgisayar yok. (os error 11001)

İki kusur:
  1. Cümle kullanıcıya NE YAPACAĞINI söylemiyor (ağını mı kontrol etsin, bekleyip tekrar mı
     denesin, destek mi arasın?).
  2. "indirme aktarımı başarısız" ifadesi sorunu SUNUCUDA sandırıyor — oysa `os error 11001`
     (WSAHOST_NOT_FOUND) neredeyse her zaman YEREL bir sebeple oluşur: Wi-Fi düştü, DNS sunucusu
     yanıtsız, uyanma sonrası çözümleyici geç toparlandı. Ölçüldü: aynı makinede sistem DNS'i
     sağlıklıydı (`github.com -> 140.82.121.3`, curl 200) — yani kalıcı bir arıza değildi.

⚠️ Teknik ayrıntı SİLİNMEZ: ikinci satırda, ikincil ağırlıkta korunur — destek mühendisinin
`os error` koduna ihtiyacı var. Kaybolan tek şey, kullanıcının o metni TEK başına görmesi.

⚠️ Bu sınıf hiç ölçülmüyordu: hata YOLLARI test ediliyordu (hangi hata hangi sınıfa düşer,
yeniden denenir mi) ama kullanıcının GÖRDÜĞÜ CÜMLE hiçbir kapıda yoktu.
"""

from __future__ import annotations

import re

import pytest

from pemf_testkit import kok
from pemf_testkit.i18n_helper import katalog
from pemf_testkit.i18n_helper import launcher_ui as ui

_KOK = kok()
_UI = _KOK / "launcher" / "app" / "ui" / "index.html"
_NET_RS = _KOK / "launcher" / "core" / "src" / "net.rs"
_FLOW_RS = _KOK / "launcher" / "core" / "src" / "flow.rs"


def _ui() -> str:
    return _UI.read_text(encoding="utf-8")


# ── 1) DNS ayrı bir hata sınıfı ──────────────────────────────────────────────


def test_KRITIK_DNS_ayri_hata_sinifi():
    """`Transport` içinde erirse arayüz doğru cümleyi kuramaz."""
    kaynak = _NET_RS.read_text(encoding="utf-8")
    assert "Dns(String)" in kaynak, "DNS hatası ayrı NetError varyantı değil"
    # I18N-P1 · 11c: DNS varyantının iletisi katalogda (`rust.ag.dns`); TR "ağ adı çözümlenemedi" (arayüz koşulu buna bakar)
    assert re.search(r'#\[error\("\{\}", crate::lang::t_ile\("rust\.ag\.dns"', kaynak), "DNS varyantının mesajı yok"
    assert katalog("launcher", "tr")["rust.ag.dns"].startswith("ağ adı çözümlenemedi")


def test_KRITIK_DNS_varyanti_GERCEKTEN_URETILIYOR():
    """⚠️ ZAYIF-ÇIPA KORUMASI: varyant TANIMLI olabilir ama hiç ÜRETİLMİYORSA hiçbir şey değişmez.

    Ölçüldü: sınıflandırıcıyı `Transport`a geri döndüren mutasyon, yalnız tanıma bakan kapıyı
    YEŞİL bırakıyordu."""
    kaynak = _NET_RS.read_text(encoding="utf-8")
    i = kaynak.find("fn ureq_hatasi")
    assert i != -1, "sınıflandırıcı yok"
    govde = kaynak[i : kaynak.find("\n}", i)]
    assert "NetError::Dns(" in govde, (
        "sınıflandırıcı DNS varyantını hiç ÜRETMİYOR → hata yine 'aktarım başarısız' diye görünür"
    )
    assert re.search(r'Dns Failed|resolve dns name|dns error', govde), "DNS tespiti için hiçbir imza aranmıyor"


def test_KRITIK_DNS_siniflandirmasi_TEK_YERDE():
    """⚠️ İki çağrı yeri (paket indirme + manifest) aynı sınıflandırıcıyı kullanmalı; ayrışırsa
    manifest hatası ham, indirme hatası anlaşılır olur (ya da tersi)."""
    kaynak = _NET_RS.read_text(encoding="utf-8")
    assert "fn ureq_hatasi" in kaynak, "ortak sınıflandırıcı yok"
    # Ham `ureq::Error::Status` eşlemesi YALNIZ o yardımcıda kalmalı.
    i = kaynak.find("fn ureq_hatasi")
    j = kaynak.find("\n}", i)
    disarida = kaynak[:i] + kaynak[j:]
    assert "ureq::Error::Status" not in disarida, (
        "ureq hatası hâlâ birden çok yerde elle eşleniyor → DNS ayrımı bir yolda kaybolur"
    )


def test_KRITIK_DNS_hatasi_YENIDEN_DENENIR():
    """DNS anlık düşüp toparlanabilir; tek denemede pes etmek kullanıcıyı boşuna düşürür."""
    # LN L10 · D4.15: kural TEK kaynakta (`net::gecici_hata_mi` — manifest çekimi de onu kullanır); `flow::is_retriable` delege eder.
    kaynak = _FLOW_RS.read_text(encoding="utf-8")
    i = kaynak.find("fn is_retriable")
    assert i != -1
    govde = kaynak[kaynak.index("{", i) + 1 : kaynak.find("\n}", i)]
    # YLI-A2.5: gövde YORUMSUZ okunur — yorumdaki `net::gecici_hata_mi(e)` ayrı bir kopyayı gizlemesin (m11a / m11c).
    kod = "\n".join(s.split("//")[0] for s in govde.splitlines()).strip()
    assert re.fullmatch(r"net::gecici_hata_mi\(e\)", kod), (
        f"is_retriable tek kaynağa (net::gecici_hata_mi) delege etmiyor — iki kopya ayrışır: {kod!r}"
    )
    net = (_FLOW_RS.parent / "net.rs").read_text(encoding="utf-8")
    j = net.find("pub fn gecici_hata_mi")
    assert j != -1, "net::gecici_hata_mi yok"
    kural = "\n".join(s.split("//")[0] for s in net[j : net.find("\n}", j)].splitlines())
    assert re.search(r"NetError::Dns\(_\)\s*=>\s*true", kural), (
        "DNS hatası geçici sayılmıyor → anlık bir çözümleme hatası kurulumu tamamen düşürür"
    )


# ── 2) Arayüz: kullanıcı cümlesi + korunan teknik ayrıntı ───────────────────


def test_KRITIK_arayuz_HAM_metni_TEK_BASINA_gostermiyor():
    """`fail()` ham hatayı olduğu gibi basıyorsa bulgu geri gelir."""
    m = _ui()
    assert "function hataCumlesi" in m, "hata çeviri katmanı yok"
    i = m.find("function fail(msg)")
    assert i != -1
    govde = m[i : m.index("\n      }", i)]  # işlevin gövdesi
    assert "hataCumlesi" in govde, "fail() çeviri katmanını kullanmıyor → ham metin gösterilir"


@pytest.mark.parametrize("anahtar", ["errDns", "errTimeout", "errSunucu", "errDisk"])
def test_hata_metinleri_IKI_DILDE(anahtar):
    assert ui("tr").get(anahtar) and ui("en").get(anahtar), (
        f"'{anahtar}' iki dilde tanımlı değil"
    )  # I18N-P1 · 11a: katalog


def test_KRITIK_DNS_cumlesi_DOGRU_YERI_isaret_ediyor():
    """Kullanıcı ağını kontrol etmeli; "sunucu hatası" demek yanlış yöne sokar."""
    cumle = ui("tr")["errDns"]  # I18N-P1 · 11a: sözlük kataloğa taşındı
    assert re.search(r"Wi-?Fi|ağ bağlantı", cumle, re.I), "DNS mesajı kullanıcıyı ağına yönlendirmiyor"
    assert "sunucu hatası" not in cumle, "DNS hatası 'sunucu hatası' diye sunulmuş (yanlış yön)"


def test_KRITIK_teknik_ayrinti_KORUNUYOR():
    """Destek mühendisi `os error 11001` gibi kodu görebilmeli — sadece ikincil ağırlıkta."""
    m = _ui()
    i = m.find("function fail(msg)")
    govde = m[i : m.index("\n      }", i)]  # işlevin gövdesi
    assert "errdetail" in govde, "teknik ayrıntı tamamen atılmış — destek teşhis edemez"
    assert "String(msg)" in govde, "ham mesaj hiç gösterilmiyor"
    assert "#error .errdetail" in m, "teknik ayrıntı için ikincil stil yok"


def test_KARSIT_KANIT_taninmayan_hata_OLDUGU_GIBI_gosterilir():
    """Bilinmeyen bir hata sınıfı sessizce yutulmamalı: ham metin yine görünür."""
    m = _ui()
    i = m.find("function fail(msg)")
    govde = m[i : m.index("\n      }", i)]  # işlevin gövdesi
    assert "else" in govde and "kutu.textContent = String(msg)" in govde, (
        "tanınmayan hatada ham metin gösterilmiyor → kullanıcı boş kutu görür"
    )
