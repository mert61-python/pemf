# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""TG2d (istem 144, Y784): başlatıcının yeni görünümünün DAVRANIŞI — tasarım PDF 132–139.

Görünümün kendisi `tools/ci/responsive_gate.py --hedef launcher` ve ekran çekimiyle ölçülür; burada görünümle birlikte gelen mantık:
  · giriş: boş alanın hatası kendi altında, yazınca kalkar, sunucuya istek gitmez
  · bölüm seçimi: düğmenin yanında neden kapalı / ne inecek
  · indirme: bilinmeyen değer tire olarak yazılmaz; duraklatınca "Kaldığı yerden sürer"; YOLDAKİ son ilerleme yanıtı bu ekranı bozmaz
  · sayılar: ondalık ayırıcı ve birim seçili dilde
  · hesap: üst şeritte simge, adres "Hakkında"da
  · şeritler: metin aynen kalır, yalnız ilk cümle / boyut öne çıkar; onay kartında güvenli seçenek önce
Gerçek işlevler kaynaktan çıkarılır (`launcher_order_rig`)."""

from __future__ import annotations

import json
import re
import struct

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import launcher_order_rig as d

_needs_node = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")
_LANGS = ["tr", "en"]


def _ui(lang: str) -> dict:
    return json.loads((d.KOK / "launcher" / "i18n" / f"{lang}.json").read_text(encoding="utf-8"))["ui"]


def _between(text: str, start: str, end: str) -> str:
    i = text.index(start)
    return text[i : text.index(end, i) + len(end)]


# ─────────────────────────── giriş ───────────────────────────


def _login_parts() -> list[str]:
    h = d.ham()
    return [
        "El.prototype.focus = function () { OUT.focus = this.id; };",
        "El.prototype.addEventListener = function (ad, f) { (this.dinleyen ||= {})[ad] = f; };",
        "let HATA = 'eski hata'; clearErr = () => { HATA = ''; }; fail = (m) => { HATA = m; };",
        "function setAuthUi() {} function clearNotice() {} async function afterLogin() { OUT.girdi = true; }",
        d.fonksiyon(h, "function fieldErrors(email, pass)"),
        d.fonksiyon(h, "async function doLogin()"),
        _between(h, 'for (const id of ["login-email", "login-pass"]) {', "\n      }"),
        """const G = () => ({ email: !$("err-email").hidden, pass: !$("err-pass").hidden, odak: OUT.focus, hata: HATA,
  gecersiz: [$("login-email").getAttribute("aria-invalid"), $("login-pass").getAttribute("aria-invalid")],
  istek: KAYIT.cagri.filter((a) => a === "auth_login").length });
$("login-email").value = ""; $("login-pass").value = "";""",
    ]


@_needs_node
def test_KRITIK_TG2d_bos_giris_alani_KENDI_ALTINDA_soylenir_yazinca_kalkar(tmp_path):
    out = d.kos(
        """
  await doLogin(); OUT.bos = G();
  $("login-email").value = "a@b.c"; $("login-email").dinleyen.input(); OUT.yazdi = G();
  await doLogin(); OUT.parolasiz = G();
  $("login-pass").value = "x"; $("login-pass").dinleyen.input(); OUT.tamam = G();
  $("login-email").value = "   "; await doLogin(); OUT.bosluk = G();
  $("login-pass").dinleyen.input(); OUT.oteki = G();
  $("login-email").value = "a@b.c"; $("login-pass").dinleyen.keydown({ key: "a" }); await bekle(); OUT.harf = G();
  $("login-pass").dinleyen.keydown({ key: "Enter" }); await bekle(); OUT.giris = G();
""",
        _login_parts(),
        tmp_path,
        ad="tg2d_giris",
    )
    b = out["bos"]
    assert (b["email"], b["pass"], b["gecersiz"], b["odak"]) == (True, True, ["true", "true"], "login-email"), b
    assert b["istek"] == 0 and b["hata"] == "", f"boş girişte sunucuya gidildi ya da eski genel hata ekranda kaldı: {b}"
    y = out["yazdi"]
    assert (y["email"], y["pass"], y["gecersiz"]) == (False, True, ["false", "true"]), (
        f"yazılan alanın hatası kalkmadı: {y}"
    )
    p = out["parolasiz"]
    assert (p["email"], p["pass"], p["odak"], p["istek"]) == (False, True, "login-pass", 0), p
    assert (out["tamam"]["email"], out["tamam"]["pass"]) == (False, False), out["tamam"]
    assert (out["bosluk"]["email"], out["bosluk"]["pass"], out["bosluk"]["istek"]) == (True, False, 0), out["bosluk"]
    assert out["oteki"]["email"] is True, "şifreye yazınca e-posta hatası da silindi"
    assert out["harf"]["istek"] == 0 and out["giris"]["istek"] == 1 and out["girdi"] is True, out
    assert out["giris"]["email"] is False, f"dolu alanın hatası giriş denemesinde kalkmadı: {out['giris']}"


def test_KRITIK_TG2d_giris_hatasi_alanina_BAGLI():
    """Ekran okuyucu hatayı alanla birlikte okur; hata kutusu gelince de duyurulur."""
    h = d.ham()
    for ad in ("email", "pass"):
        alan = re.search(rf'<input id="login-{ad}"[^>]*>', h).group(0)
        assert f'aria-describedby="t-err-{ad}"' in alan, alan
        assert re.search(rf'<p class="field-err" id="err-{ad}" role="alert" hidden>.*?<span id="t-err-{ad}">', h), ad


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_TG2d_giris_hatalari_ve_hesap_etiketi_secili_dilde(tmp_path, lang):
    out = d.kos(
        f"""
  $("lang-{lang}").onclick(); await bekle();
  OUT.metin = ["t-err-email", "t-err-pass", "t-about-acc"].map((id) => $(id).textContent);
""",
        [
            d.satir(d.ham(), "const tf = (k, p) =>"),
            "let depolamaSon = null; function yedekSorusuCiz() {}",
            *d.dil_parcalari(),
            "function bgDiliYenile() {} function kutuDiliYenile() {}",
        ],
        tmp_path,
        dil="en" if lang == "tr" else "tr",
        ad="tg2d_dil",
    )
    x = _ui(lang)
    assert out["metin"] == [x["loginEmailEmpty"], x["loginPassEmpty"], x["aboutAccount"]], out


# ─────────────────────────── bölüm seçimi ───────────────────────────


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_TG2d_secim_dugmesinin_YANINDA_neden_kapali_ne_inecek(tmp_path, lang):
    h = d.ham()
    out = d.kos(
        """
  const N = () => [$("btn-install").disabled, $("sel-note").className, $("t-sel-note").textContent];
  baseInstalled = false; installed = []; FARK = { secili: 0, ekle: new Set(), kaldir: new Set(), bytes: 0 };
  updateInstallBtn(); OUT.bos = N();
  FARK = { secili: 1, ekle: new Set(["vet"]), kaldir: new Set(), bytes: 1073741824 * 1.84 }; updateInstallBtn(); OUT.secili = N();
""",
        [
            d.satir(h, "const gb = (n) =>"),
            "let FARK = null; function profilFarki() { return FARK; }",
            d.fonksiyon(h, "function updateInstallBtn()"),
            d.fonksiyon(h, "function drawSelectNote(empty)"),
        ],
        tmp_path,
        dil=lang,
        ad="tg2d_secim",
    )
    x = _ui(lang)
    assert out["bos"] == [True, "hint need", x["selNoteEmpty"]], out
    assert out["secili"] == [False, "hint", x["selNote"]], out


# ─────────────────────────── indirme / duraklatma ───────────────────────────


def _install_parts() -> list[str]:
    h = d.ham()
    cubuk = '$("bar").appendChild(document.createElement("i"));'
    return [*d.flow_parts(), d.fonksiyon(h, "function showPaused()"), cubuk]


_META = 'const M = () => ["dl-bytes", "dl-speed", "dl-eta"].map((id) => [$(id).textContent, $(id).className]);\n'
_STEP = 'const P = (done) => ({ step: "downloading", what: "app", done, total: 858 * 1048576 });\n'


@_needs_node
@pytest.mark.parametrize(
    ("lang", "satir"),
    [("tr", ["375 MB / 858 MB", "12,4 MB/sn"]), ("en", ["375 MB / 858 MB", "12.4 MB/s"])],
)
def test_KRITIK_TG2d_indirme_satiri_dilinde_BILINMEYEN_deger_TIRE_yazilmaz(tmp_path, lang, satir):
    out = d.kos(
        _META
        + _STEP
        + """
  resetInstallUI(); OUT.sifir = M();
  applyProgress(P(362.6 * 1048576)); OUT.ilk = M(); SAAT += 1000; applyProgress(P(375 * 1048576)); OUT.olculdu = M();
  applyProgress({ step: "reconnecting", what: "app", attempt: 1, max: 5 }); OUT.koptu = M();
""",
        _install_parts(),
        tmp_path,
        dil=lang,
        ad="tg2d_satir",
    )
    assert out["sifir"] == [["—", "none"]] * 3, out["sifir"]
    assert [c for _, c in out["ilk"]] == ["", "none", "none"], f"hız ölçülmeden tire görünüyor: {out['ilk']}"
    assert [m for m, _ in out["olculdu"][:2]] == satir and [c for _, c in out["olculdu"]] == ["", "", ""], out[
        "olculdu"
    ]
    kalan = {"tr": "yaklaşık 39 sn kaldı", "en": "about 39 s left"}[lang]
    assert out["olculdu"][2][0] == kalan, out["olculdu"]
    assert [c for _, c in out["koptu"]] == ["", "none", "none"], out["koptu"]


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_TG2d_DURAKLATINCA_yoldaki_son_yanit_ekrani_INDIRILIYORa_CEVIRMEZ(tmp_path, lang):
    """150 ms'lik yoklama, komut "paused" ile dönerken yolda olabilir: yanıt sonradan gelip başlığı yeniden "İndiriliyor…" yapıyordu —
    ekranda "Devam Et" düğmesi, üstünde süren indirme yazısı (TG2d ekran çekiminde yakalandı)."""
    out = d.kos(
        _META
        + _STEP
        + """
  const E = () => ({ baslik: $("inst-title").textContent, durum: $("status").textContent, meta: M(), devam: !$("btn-resume").hidden });
  resetInstallUI(); setInstallControls("running"); startPolling();
  CEVAP.get_progress = P(436 * 1048576); await aralikTik(); SAAT += 1000;
  CEVAP.get_progress = P(449 * 1048576); await aralikTik(); OUT.suruyor = E();
  CEVAP.get_progress = "ertele"; const bekleyenTur = aralikTik(); await bekle();
  showPaused(); OUT.durdu = E(); coz("get_progress", P(451 * 1048576)); await bekleyenTur; OUT.gecYanit = E();
  setInstallControls("running"); startPolling(); CEVAP.get_progress = P(460 * 1048576); await aralikTik(); OUT.devam = E();
""",
        _install_parts(),
        tmp_path,
        dil=lang,
        ad="tg2d_duraklat",
    )
    x = _ui(lang)
    assert out["suruyor"]["baslik"] == x["instDl"] and out["suruyor"]["meta"][1][1] == "", f"düzenek: {out['suruyor']}"
    durdu = out["durdu"]
    assert (durdu["baslik"], durdu["durum"], durdu["devam"]) == (x["pausedTitle"], x["pausedLead"], True), durdu
    assert durdu["meta"] == [["449 MB / 858 MB", ""], ["—", "none"], [x["pausedEta"], ""]], durdu["meta"]
    assert out["gecYanit"] == durdu, f"geç gelen ilerleme yanıtı duraklatılmış ekranı bozdu: {out['gecYanit']}"
    assert (out["devam"]["baslik"], out["devam"]["meta"][0][0]) == (x["instDl"], "460 MB / 858 MB"), out["devam"]


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_TG2d_boyut_hiz_ve_sure_secili_dilin_AYIRICISIYLA(tmp_path, lang):
    h = d.ham()
    out = d.kos(
        """
  const G = 1073741824;
  OUT.s = [gb(1.42 * G), gb(0.47 * G), fmtBytes(1.42 * G), fmtBytes(391 * 1048576), fmtSpeed(12.4 * 1048576), fmtSpeed(300 * 1024),
    etaText(40), etaText(5400), etaText(Infinity)];
""",
        [
            *(
                d.satir(h, s)
                for s in ("const tf = (k, p) =>", "const gb = (n) =>", "const fmtBytes = ", "const fmtSpeed = ")
            ),
            d.atama(h, "const fmtEta = (sec) => {"),
            d.fonksiyon(h, "function etaText(sec)"),
        ],
        tmp_path,
        dil=lang,
        ad="tg2d_sayi",
    )
    beklenen = {
        "tr": [
            "1,4",
            "0,47",
            "1,42 GB",
            "391 MB",
            "12,4 MB/sn",
            "300 KB/sn",
            "yaklaşık 40 sn kaldı",
            "yaklaşık 1,5 sa kaldı",
        ],
        "en": ["1.4", "0.47", "1.42 GB", "391 MB", "12.4 MB/s", "300 KB/s", "about 40 s left", "about 1.5 h left"],
    }[lang]
    assert out["s"] == [*beklenen, _ui(lang)["calc"]], out["s"]


# ─────────────────────────── ayarlar · şeritler · onay kartı ───────────────────────────


@_needs_node
def test_KRITIK_TG2d_depolama_boyutlari_KALIN_ayni_sayi_IKI_KEZ_yazilmaz(tmp_path):
    h = d.ham()
    out = d.kos(
        """
  const S = () => ["st-app", "st-models", "st-cache"].map((id) => [$(id).textContent, $(id).children.filter((c) => c.tagName === "b").map((c) => c.textContent)]);
  const MB = 1048576; depolamaSon = { uygulama: 1.42 * 1024 * MB, modeller: 391 * MB, onbellek: 210 * MB, silinebilir: 210 * MB }; depolamaCiz(); OUT.hepsi = S();
  depolamaSon.silinebilir = 60 * MB; depolamaCiz(); depolamaCiz(); OUT.bir = S();
""",
        [
            *(d.satir(h, s) for s in ("const tf = (k, p) =>", "const fmtBytes = ")),
            "let depolamaSon = null; function onbellekEngeli() { return ''; }",
            d.fonksiyon(h, "function depolamaCiz()"),
            d.fonksiyon(h, "function boldAmounts(el)"),
        ],
        tmp_path,
        ad="tg2d_depo",
    )
    assert out["hepsi"] == [
        ["Uygulama: 1,42 GB", ["1,42 GB"]],
        ["Modeller: 391 MB", ["391 MB"]],
        ["İndirme önbelleği: 210 MB", ["210 MB"]],
    ], out["hepsi"]
    assert out["bir"][2] == ["İndirme önbelleği: 210 MB (silinebilir: 60 MB)", ["210 MB", "60 MB"]], out["bir"]


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_TG2d_yedek_seridi_ilk_CUMLE_one_cikar_metin_AYNEN(tmp_path, lang):
    h = d.ham()
    out = d.kos(
        """
  const e = document.createElement("div"); headline(e, t().backupSameDisk);
  OUT.tam = e.textContent; OUT.parca = e.children.map((c) => [c.tagName, c.className, c.textContent]);
  headline(e, "Tek cümle."); OUT.tek = [e.textContent, e.children.length];
""",
        [d.fonksiyon(h, "function headline(el, text)")],
        tmp_path,
        dil=lang,
        ad="tg2d_serit",
    )
    metin = _ui(lang)["backupSameDisk"]
    ilk, gerisi = re.fullmatch(r"(.+?\.)\s+(.+)", metin, re.S).groups()
    assert out["tam"] == metin and out["parca"] == [["b", "", ilk + " "], ["div", "small", gerisi]], out
    assert out["tek"] == ["Tek cümle.", 0], out
    # iki yerde de kullanılır: bildirim kutusu ve ilk kurulumun kendi kartı
    assert h.count("headline(p1, x.backupSameDisk);") == 1 and h.count("headline(p, p.textContent);") == 1


@_needs_node
def test_KRITIK_TG2d_guncelleme_karti_metin_tek_govdede_GUVENLI_secenek_once(tmp_path):
    h = d.ham()
    out = d.kos(
        """
  onayKartiGoster({ uygulama: { suanki: "2.4.4", yeni: "2.4.5", notTr: "Rapor düzeltmeleri." }, toplamBayt: 336 * 1048576 });
  const box = $("notice"); OUT.cocuk = box.children.map((c) => c.className);
  OUT.govde = box.children[0].children.map((c) => c.className); OUT.dugme = box.children[1].children.map((c) => [c.id, c.className]);
  $("onay-hayir").onclick(); OUT.kapandi = KAYIT.temiz;
""",
        [
            *(d.satir(h, s) for s in ("const tf = (k, p) =>", "const fmtBytes = ")),
            "function kutuyuDevral() { return $('notice'); } function clearNotice() { KAYIT.temiz = true; } function guncellemeyiUygula() {}",
            *(d.fonksiyon(h, f"function {ad}(oz)") for ad in ("onaySatirlari", "onayNotu", "onayKartiGoster")),
        ],
        tmp_path,
        ad="tg2d_onay",
    )
    assert out["cocuk"] == ["onay-govde", "bgact"], out
    assert out["govde"] == ["onay-baslik", "onay-liste", "onay-boyut", "onay-not", "onay-acik"], out
    assert out["dugme"] == [["onay-hayir", "bgbtn quiet"], ["onay-evet", "bgbtn onay-evet"]], out
    assert out["kapandi"] is True


# ─────────────────────────── hesap · sürüm ───────────────────────────


@_needs_node
def test_KRITIK_TG2d_hesap_simgesi_HAKKINDAyi_acar_adres_orada_okunur(tmp_path):
    h = d.ham()
    out = d.kos(
        """
  const A = () => [$("about-acc").textContent, !$("about-acc-row").hidden];
  setAuthUi({ logged_in: true, email: "hekim@example.invalid" }); $("btn-account").onclick(); OUT.acik = A(); OUT.pencere = ACILAN.slice();
  setAuthUi({ logged_in: false }); $("btn-about").onclick(); OUT.cikinca = A();
""",
        [
            "let authEmail = '', persistAvailable = true, platform = 'win-x64'; function applyRememberLabel() {}",
            "const ACILAN = []; function openModal(id, odak) { ACILAN.push([id, odak]); }",
            d.fonksiyon(h, "function setAuthUi(st)"),
            d.atama(h, '$("btn-about").onclick = () => {'),
            d.satir(h, '$("btn-account").onclick = '),
        ],
        tmp_path,
        ad="tg2d_hesap",
    )
    assert out["acik"] == ["hekim@example.invalid", True] and out["pencere"] == [["about", "about-close"]], out
    assert out["cikinca"] == ["", False], f"oturum kapalıyken boş 'Hesap' satırı: {out}"


def test_TG2d_ust_seritte_surum_V_harfsiz():
    """PDF 132–139: "PEMF Vet 2.4.4". İki yazım yeri de aynı (yerel sürüm · sunucu manifesti)."""
    yazimlar = re.findall(r'\$\("ver"\)\.textContent = ([^;]+);', d.ham())
    assert yazimlar == ["ver.slice(1)"] * len(yazimlar) and len(yazimlar) == 2, yazimlar


@_needs_node
def test_TG2d_uygulama_calisirken_UZUN_cumle_kendi_satirinda(tmp_path):
    """Hazır ekranında "PEMF Vet kuruldu · Veteriner Hekim" tek satırdır; uygulama çalışırken cümle uzar, bölüm adları alta iner."""
    h = d.ham()
    out = d.kos(
        """
  const G = () => [$("t-ready-lead").className, $("t-ready-lead").textContent];
  setRunningUi(true); OUT.calisiyor = G(); setRunningUi(false); OUT.kurulu = G();
""",
        [
            "function startKapisiKapaliMi() { return false; } function startEtiketi(x) { return x.start; }",
            d.fonksiyon(h, "function setRunningUi(on)"),
        ],
        tmp_path,
        ad="tg2d_calisiyor",
    )
    x = _ui("tr")
    assert out == {"calisiyor": ["lead run", x["runningLead"]], "kurulu": ["lead", x["readyLead"]]}, out
    assert re.search(r"\.ready-line \.lead\.run \{ display: block; \}", h)


def test_TG2d_tam_ekranda_GUNCELLEME_seridi_YEDEK_seridinin_ustunde():
    """Tasarım 139: tam ekranda iki şerit birlikte durur; `order` yalnız güncelleme kutusuna verilince yedek şeridi onun ÜSTÜNE çıkıyordu."""
    h = d.ham()
    blok = h[h.index("@media (min-width: 1600px) and (min-height: 820px)") :].split("\n      }\n")[0]
    sira = {k: int(v) for k, v in re.findall(r"(#[\w-]+) \{ order: (\d+); \}", blok)}
    assert sira == {"#notice-slot": 1, "#yedek-soru": 2}, sira


# ─────────────────────────── iskelet ───────────────────────────


def test_KRITIK_TG2d_betigin_aradigi_her_KIMLIK_sayfada_BIR_kez_var():
    """Sayfa iskeleti baştan kuruldu: betiğin `$("…")` ile aradığı öğe silinirse o akış TypeError ile ölür."""
    h = re.sub(r"<!--.*?-->|/\*.*?\*/", "", d.ham(), flags=re.S)
    i = h.index('<script type="module">')
    govde, betik = h[h.index("<body>") : i], h[i:]
    kimlikler = re.findall(r'\bid="([\w-]+)"', govde)
    cift = {k for k in kimlikler if kimlikler.count(k) > 1}
    assert not cift, f"aynı kimlik iki kez: {sorted(cift)}"
    aranan = set(re.findall(r'\$\("([\w-]+)"\)', betik))
    assert len(aranan) > 100, "tarama boş — düzenek kör"
    dinamik = set(re.findall(r'\.id = "([\w-]+)"', betik)) | set(re.findall(r'id="([\w-]+)"', betik))
    assert not aranan - set(kimlikler) - dinamik, (
        f"betik olmayan öğeyi arıyor: {sorted(aranan - set(kimlikler) - dinamik)}"
    )
    # çizim parçaları ve etiket / açıklama bağları da var olan öğeye gider
    baglar = set(re.findall(r'(?:href="#|\bfor="|aria-(?:controls|describedby|labelledby)=")([\w-]+)"', govde))
    assert len(baglar) >= 9 and not baglar - set(kimlikler), sorted(baglar - set(kimlikler))


def test_KRITIK_TG2d_kabin_cizimi_TANIMDAKI_parcanin_kendi_sinifiyla_boyanir():
    """`<use>` ile çizilen parça `.cabin`ın altında SAYILMAZ (tanımı <defs>'tedir): `.cabin .glass` hiç eşleşmiyor, kutu siyah çıkıyordu."""
    h = d.ham()
    tanim = _between(h, '<g id="cabin-box">', "</g>")
    stil = h[h.index("<style>") : h.index("</style>")]
    siniflar = set(re.findall(r'class="([\w-]+)"', tanim))
    assert siniflar == {"glass", "frame", "cat"}, siniflar
    for ad in siniflar:
        assert re.search(rf"(?m)^\s*\.{ad} \{{ [^}}]*fill:", stil), f".{ad}: kendi başına boyanmıyor"
    assert h.count('class="coil on"') == 3, "giriş çizimindeki yanan bobin sayısı (PDF 132: üçü)"


def test_TG2d_logo_sayfayla_gelir_yerel_ve_kucuk():
    h = d.ham()
    assert h.count('src="logo.png"') == 2 and "http" not in " ".join(re.findall(r'<img[^>]*src="([^"]+)"', h))
    veri = (d.UI.parent / "logo.png").read_bytes()
    assert veri[:8] == b"\x89PNG\r\n\x1a\n" and struct.unpack(">II", veri[16:24]) == (128, 128) and len(veri) < 30_000
