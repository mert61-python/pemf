# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DC (istem 143, 2.4.4) — başlatıcıda arka ucun TEK durum kaynağı ve ona bağlı ekranlar (sıra testleri).

INC-C-39 kökü: "arka uç durduruldu" ve "kapalı kaldı" iki ayrı bayraktı; akışlar elle kuruyordu ve unutulan her kolda (İptal · seçim ekranı ·
duraklatılmışken çıkış · düşen Başlat / Onar · `rollback_error`) ekran "PEMF Vet çalışıyor" demeye devam ediyordu — açık pencere ölü arka uca
bağlıyken ACİL DURDUR ve sensörler çalışmaz. Kural burada DAVRANIŞLA ölçülür: `index.html`'in GERÇEK işlevleri, sahte DOM, Rust yanıtının sırası
senaryoda (`pemf_testkit.launcher_order_rig`). Aynı dosyada aynı pakete giren ekran işleri: DC-01 (ikinci pencere) · DC-03 (ileti duruma
bağlı) · DC-04 (Onar / iptal sonrası ortam) · DC-07 (güvenlik duvarı okunamadı) · DC-08 (paket kurulamadı) · BG85 / 86 / 97 / 98 · TG 60-62.
"""

import json
import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit import launcher_order_rig as d

_needs_node = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")
_LANGS = ["tr", "en"]


def _catalog(lang: str) -> dict:
    # sağlam: kaynak-metni — metin kataloğu ve uygulamanın yazı tipi sabiti veri olarak okunur; ekranın davranışını sahte DOM ölçer
    js = d.KATALOG.read_text(encoding="utf-8")
    return json.loads(re.search(r"=\s*(\{.*\});?\s*$", js, re.S).group(1))[lang]


def _block(head: str, tail: str) -> str:
    h = d.ham()
    i = h.index(head)
    return h[i : h.index(tail, i) + len(tail)]


_EYE = r"""
$("bar").appendChild(document.createElement("i")); for (const id of ["error", "notice", "fw-unread"]) $(id).hidden = true; // sayfadaki başlangıç
const err = () => ($("error").hidden ? null : $("error").textContent);
const note = () => ($("notice").hidden ? null : $("notice").textContent);
const look = () => ({ running: appRunning, title: $("t-ready-title").textContent, state: backendState, reason: closedReason, screen: EKRAN, err: err() });
const calls = (name) => KAYIT.cagri.filter((c) => c === name).length;
let ENV = { base: true, installed: ["vet"] };
refreshEnv = async () => { invoke("ENV"); baseInstalled = ENV.base; installed = ENV.installed; return { already_installed: ENV.base }; };
CEVAP.kendiliginden_baslatilabilir = true; CEVAP.app_window_open = true; CEVAP.start_installed = { status: "ok" };
manifestRaw = '{"m":1}';
"""


def _run(scenario: str, tmp_path, lang: str = "tr", extra: tuple = ()) -> dict:
    h = d.ham()
    parts = [
        *d.flow_parts(),
        d.satir(h, '$("btn-sel-cancel").onclick = '),
        _block('$("btn-logout").onclick = ', "{ danger: true });"),
        "function setAuthUi() {}",
        *extra,
    ]
    return d.kos(_EYE + scenario, parts, tmp_path, dil=lang, ad="state")


# ─────────────────────────── DC-02: arka uç durdurulmuşken hiçbir kolda "çalışıyor" denmez ───────────────────────────

# Her kol: Rust arka ucu DURDURDU ve yeniden açılmadı. `app_window_open` TRUE kalır (pencere duruyor, içindeki sayfa ölü).
_UPDATE = 'CEVAP.check_runtime_update = { needed: true, cached: true }; CEVAP.apply_runtime_update = "ertele"; tryRuntimeUpdate(); await bekle();'
_STOPPED = {
    "guncelleme_iptal": (_UPDATE + ' coz("apply_runtime_update", { status: "cancelled" });', "closed"),
    "guncelleme_duraklat_iptal": (
        _UPDATE + ' coz("apply_runtime_update", { status: "paused" }); await bekle(); $("btn-cancel").onclick();',
        "closed",
    ),
    "guncelleme_duraklatildi": (_UPDATE + ' coz("apply_runtime_update", { status: "paused" });', "pending"),
    "guncelleme_geri_alinamadi": (
        _UPDATE + ' coz("apply_runtime_update", { status: "rolled_back", rollback_error: "erişim" });',
        "closed",
    ),
    "guncelleme_hata": (
        _UPDATE + ' coz("apply_runtime_update", { status: "failed", reason: "model kilitli" });',
        "closed",
    ),
    "onar_hata": ('CEVAP.repair = { status: "failed", reason: "disk hatasi" }; doRepair();', "closed"),
    "kurulum_iptal_secim_ekrani": (
        'ENV = { base: true, installed: [] }; CEVAP.install_and_launch = { status: "cancelled" }; doInstall(["vet"]);',
        "pending",
    ),
    "elle_baslat_dustu": (
        'backendState = "ok"; CEVAP.start_installed = new Error("yanit yok"); $("btn-start").onclick();',
        "closed",
    ),
    "yeniden_baslatma_dustu": (
        'CEVAP.kendiliginden_baslatilabilir = true; CEVAP.start_installed = new Error("yanit yok");'
        + _UPDATE
        + ' coz("apply_runtime_update", { status: "cancelled" });',
        "closed",
    ),
}


@_needs_node
@pytest.mark.parametrize("path", sorted(_STOPPED))
def test_KRITIK_DC02_arka_uc_DURDURULMUSKEN_hicbir_kolda_CALISIYOR_denmez(tmp_path, path):
    steps, state = _STOPPED[path]
    out = _run(
        "CEVAP.kendiliginden_baslatilabilir = false; setRunningUi(true); OUT.before = look();"
        + steps
        + """ await bekle(); OUT.after = look();
  await syncRunningState(); OUT.focus = look();                       // pencere yeniden odaklandı: yalnız PENCEREYİ sorar
  CEVAP.app_window_open = false; await syncRunningState(); OUT.closed = look(); // pencere kapandı → ölü sayfa kalmadı
""",
        tmp_path,
    )
    x = _catalog("tr")
    assert out["before"]["running"] is True and out["before"]["title"] == "PEMF Vet", (
        f"VAKUM: düzenek çalışır başlamadı: {out}"
    )
    for when in ("after", "focus"):
        assert out[when]["running"] is False and out[when]["title"] == x["readyTitle"], (
            f"DC-02 {path}/{when}: arka uç durdurulmuşken ekran 'çalışıyor' diyor: {out[when]}"
        )
        assert out[when]["state"] == state, out[when]
    assert out["closed"]["state"] == "ok" and out["closed"]["running"] is False, out["closed"]


@_needs_node
def test_KRITIK_DC02_secim_ekraninda_iptalden_sonra_HAZIRa_donunce_uygulama_YENIDEN_baslatilir(tmp_path):
    """INC-C-39 DG-2: profil ekleme iptal edildi → seçim ekranı; borç düşmez, Hazır'a dönünce yeniden bakılır ve uygulama açılır."""
    out = _run(
        """
  setRunningUi(true); ENV = { base: true, installed: [] }; CEVAP.install_and_launch = { status: "cancelled" };
  await doInstall(["vet"]); await bekle(); OUT.select = look(); OUT.early = calls("start_installed");
  ENV = { base: true, installed: ["vet"] }; $("btn-sel-cancel").onclick(); await bekle();
  OUT.back = look(); OUT.started = calls("start_installed"); OUT.link = $("sel-back-wrap").hidden;
""",
        tmp_path,
    )
    assert out["select"]["screen"] == "s-select" and out["select"]["state"] == "pending" and out["early"] == 0, out
    assert out["started"] == 1 and out["back"]["state"] == "ok" and out["back"]["running"] is True, (
        f"Hazır'a dönüldü, açık pencere ölü arka uçta kaldı: {out}"
    )


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_DC02_duraklatilmisken_CIKIS_yeniden_giriste_NEDEN_kapali_oldugunu_yazar(tmp_path, lang):
    out = _run(
        "setRunningUi(true);"
        + _UPDATE
        + """ coz("apply_runtime_update", { status: "paused" }); await bekle();
  $("btn-logout").onclick(); KAYIT.onay.at(-1).cb(); await bekle(); OUT.login = look(); OUT.paused = [pausedOp, resumeOp];
  show("s-ready"); setRunningUi(appWindowOpen); OUT.back = look(); OUT.started = calls("start_installed");
""",
        tmp_path,
        lang,
    )
    x = _catalog(lang)
    assert (
        out["login"]["screen"] == "s-login" and out["login"]["running"] is False and out["paused"] == [False, None]
    ), out
    assert (
        out["back"]["reason"] == "yarim" and out["back"]["err"] == x["uygulamaKapaliYarim"] and out["started"] == 0
    ), out


@_needs_node
def test_KARSIT_DC02_kapi_REDDInde_arka_uc_durmadi_CALISIYOR_kalir(tmp_path):
    """Karşı yön: seans kapısı / kurulum kilidi `Err` ile düşer — arka uç hiç durdurulmadı → "çalışıyor" DOĞRUDUR, ileti yazılmaz."""
    out = _run(
        "setRunningUi(true);"
        + _UPDATE
        + ' reddet("apply_runtime_update", "seans sürüyor"); await bekle(); OUT.after = look(); OUT.note = note();',
        tmp_path,
    )
    assert out["after"]["running"] is True and out["after"]["state"] == "ok" and out["after"]["err"] is None, out
    assert out["note"] == _catalog("tr")["rtBusy"], out


@_needs_node
def test_DC02_basarili_akis_ve_BASLAT_durumu_TEMIZLER(tmp_path):
    out = _run(
        """
  setRunningUi(true); setBackendState("closed", "kurulum"); OUT.closed = look();
  $("btn-start").onclick(); await bekle(); OUT.started = look();
  setBackendState("closed", "kurulum"); CEVAP.repair = { status: "ready" }; doRepair(); await bekle(); OUT.repaired = look();
""",
        tmp_path,
    )
    assert out["closed"]["running"] is False
    for k in ("started", "repaired"):
        assert out[k]["state"] == "ok" and out[k]["running"] is True and out[k]["err"] is None, out


# ─────────────────────────── DC-01 / DC-03: "şu an kapalı" iletisi DURUMA bağlıdır ───────────────────────────

_REASONS = {'"kilit"': "uygulamaKapaliBaskaPencere", "false": "uygulamaKapaliKaldi"}


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
@pytest.mark.parametrize("answer", sorted(_REASONS))
def test_KRITIK_DC03_kapali_iletisi_nedeni_DOGRU_soyler_pencere_KAPANINCA_kalkar(tmp_path, answer, lang):
    out = _run(
        f"setRunningUi(true); CEVAP.kendiliginden_baslatilabilir = {answer};"
        + _UPDATE
        + """ coz("apply_runtime_update", { status: "cancelled" }); await bekle(); OUT.after = look(); OUT.lead = $("t-ready-lead").textContent;
  CEVAP.app_window_open = false; await syncRunningState(); OUT.gone = look();
""",
        tmp_path,
        lang,
    )
    x = _catalog(lang)
    assert out["after"]["err"] == x[_REASONS[answer]], f"DC-01 / DC-03: kapalı kalma nedeni yanlış / yok: {out}"
    assert out["lead"] == x["readyLead"] != x["runningLead"], f"'kullanılabilir' ile 'şu an kapalı' birlikte: {out}"
    assert out["gone"]["err"] is None, f"DC-03: pencere kapandı, 'şu an kapalı' iletisi bayat kaldı: {out}"


@_needs_node
def test_KRITIK_DC03_kapali_iletisi_DIL_degisince_yeni_dilde(tmp_path):
    """PUI-5: dil düğmesi iletiyi de çevirir; akışın kendi hatası (ayrıntılı kutu) da yeni dile geçer, teknik ayrıntı olduğu gibi kalır."""
    h = d.ham()
    extra = (
        "globalThis.window = { PEMF_I18N_KATALOG: globalThis.KAT }; document.documentElement = {}; $('guide').hidden = true;",
        "function applyRememberLabel() {} function renderGuide() {}",
        d.fonksiyon(h, "function kutuDiliYenile()"),
        d.fonksiyon(h, "function applyLang()"),
        *[d.satir(h, f'$("lang-{k}").onclick = ') for k in ("tr", "en")],
    )
    out = _run(
        """
  setRunningUi(true); setBackendState("closed", "kurulum"); OUT.tr = err();
  $("lang-en").onclick(); await bekle(); OUT.en = err(); $("lang-tr").onclick(); await bekle(); OUT.again = err();
  setBackendState("ok"); OUT.none = err();
  $("lang-en").onclick(); await bekle(); OUT.running = look(); $("lang-tr").onclick(); await bekle();
  fail("HTTP 503 — https://depo.example/a.zip"); OUT.note = $("error").querySelector(".kayit-notu").textContent;
  OUT.detail = [$("error").children[0].textContent, $("error").querySelector("summary").textContent, $("error").textContent];
  $("lang-en").onclick(); await bekle(); OUT.noteEn = $("error").querySelector(".kayit-notu").textContent; OUT.detailEn = [$("error").children[0].textContent, $("error").querySelector("summary").textContent, $("error").textContent];
""",
        tmp_path,
        extra=extra,
    )
    tr, en = _catalog("tr"), _catalog("en")
    assert out["tr"] == out["again"] == tr["uygulamaKapaliKaldi"] and out["en"] == en["uygulamaKapaliKaldi"], out
    assert out["none"] is None, out
    assert out["running"]["running"] is True and out["running"]["title"] == "PEMF Vet", (
        f"dil değişince açık uygulama 'Hazır!' görünüyor: {out}"
    )
    assert (out["note"], out["noteEn"]) == (tr["errKayitlar"], en["errKayitlar"]), out
    assert out["detail"][:2] == [tr["errSunucu"], tr["ayrinti"]] and out["detailEn"][:2] == [
        en["errSunucu"],
        en["ayrinti"],
    ], out
    assert all(out[k][2].endswith("HTTP 503 — https://depo.example/a.zip") for k in ("detail", "detailEn")), out


@_needs_node
def test_KRITIK_DC03_kapali_iletisi_akisin_KENDI_hatasini_EZMEZ_ve_yalniz_HAZIRda(tmp_path):
    out = _run(
        """
  setRunningUi(true); fail("asıl neden"); setBackendState("closed", "kurulum"); OUT.own = err();
  clearErr(); EKRAN = "s-select"; drawClosedMessage(); OUT.select = err();
  busy = true; EKRAN = "s-ready"; drawClosedMessage(); OUT.busy = err(); busy = false; drawClosedMessage(); OUT.ready = err();
  setBackendState("closed", "kilit"); OUT.changed = err(); fail("yeni hata"); setBackendState("ok"); OUT.kept = err();
  clearErr(); setRunningUi(false); setBackendState("closed", "kurulum"); OUT.noWindow = err(); // ileti "açık kalan pencere" der: pencere yok
""",
        tmp_path,
    )
    x = _catalog("tr")
    assert out == {
        "own": "asıl neden",
        "select": None,
        "busy": None,
        "ready": x["uygulamaKapaliKaldi"],
        "changed": x["uygulamaKapaliBaskaPencere"],
        "kept": "yeni hata",
        "noWindow": None,
    }, out


@_needs_node
def test_KRITIK_DC03_gercek_show_HAZIRa_donunce_iletiyi_geri_getirir(tmp_path):
    """`show` GERÇEK işlev: durum "closed" iken seçim ekranından Hazır'a dönülür → ileti yeniden çizilir (GEÇ GELEN VERİ kuralı)."""
    h = d.ham()
    real_show = d.fonksiyon(h, "function show(id)").replace("function show(id)", "function realShow(id)")
    extra = (d.satir(h, 'const SCREENS = ["s-detect"'), real_show, "show = (id) => { EKRAN = id; realShow(id); };")
    out = _run(
        """
  setRunningUi(true); show("s-select"); setBackendState("closed", "kurulum"); OUT.select = err(); show("s-ready"); OUT.ready = err();
  OUT.visible = SCREENS.filter((s) => !$(s).hidden);
""",
        tmp_path,
        extra=extra,
    )
    assert out == {"select": None, "ready": _catalog("tr")["uygulamaKapaliKaldi"], "visible": ["s-ready"]}, out


@_needs_node
@pytest.mark.parametrize(("answer", "started"), [("false", 0), ("true", 1)])
def test_KRITIK_DC14_GEC_yanit_BASKA_ekrandayken_gelirse_HAZIRda_CALISIYOR_denmez(tmp_path, answer, started):
    """G5b9-TD-3 (GEÇ GELEN VERİ): "kendiliğinden başlatılabilir mi" yanıtı kullanıcı seçim ekranındayken gelir. Hazır'a dönüp pencereye
    odaklanınca ölü arka uç için "çalışıyor" yazılmaz: engel varsa nedeni görünür, yoksa uygulama o anda yeniden başlatılır."""
    h = d.ham()
    real_show = d.fonksiyon(h, "function show(id)").replace("function show(id)", "function realShow(id)")
    extra = (d.satir(h, 'const SCREENS = ["s-detect"'), real_show, "show = (id) => { EKRAN = id; realShow(id); };")
    out = _run(
        'setRunningUi(true); CEVAP.kendiliginden_baslatilabilir = "ertele";'
        + _UPDATE
        + f""" coz("apply_runtime_update", {{ status: "cancelled" }}); await bekle(); OUT.asked = calls("kendiliginden_baslatilabilir");
  show("s-select"); coz("kendiliginden_baslatilabilir", {answer}); await bekle(); OUT.select = look(); OUT.early = calls("start_installed");
  CEVAP.kendiliginden_baslatilabilir = {answer}; $("btn-sel-cancel").onclick(); await bekle(); await syncRunningState();
  OUT.back = look(); OUT.started = calls("start_installed");
""",
        tmp_path,
        extra=extra,
    )
    x = _catalog("tr")
    assert out["asked"] == 1 and out["select"]["screen"] == "s-select" and out["select"]["running"] is False, (
        f"VAKUM: {out}"
    )
    assert out["early"] == 0 and out["select"]["err"] is None, f"başka ekranda başlatıldı / ileti yazıldı: {out}"
    assert out["started"] == started, out
    if started:
        assert out["back"]["running"] is True and out["back"]["err"] is None, out
    else:
        assert out["back"]["running"] is False and out["back"]["title"] == x["readyTitle"], (
            f"ölü arka uca 'çalışıyor' dendi: {out}"
        )
        assert out["back"]["err"] == x["uygulamaKapaliKaldi"], f"kapalı kaldığı söylenmedi: {out}"


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_DC01_ikinci_pencere_kurulum_surerken_NEDENI_soyler(tmp_path, lang):
    """Kilit başka pencerede → kurulum ağacı o an eksik görünür; ikinci pencere "sıfırdan kur" demek yerine ne olduğunu söyler."""
    boot = d.fonksiyon(d.ham(), "async function bootLocal()")
    out = _run(
        """
  refreshEnv = async () => ({ already_installed: false, kurulum_suruyor: true, pending_profiles: [] });
  await bootLocal(); OUT.busy = [EKRAN, note(), $("notice").parent.id];
  clearNotice(); refreshEnv = async () => ({ already_installed: true, kurulum_suruyor: true, pending_profiles: [] });
  await bootLocal(); OUT.update = [EKRAN, note(), $("notice").parent.id]; notice("bilgi"); OUT.other = $("notice").parent.id;
  clearNotice(); refreshEnv = async () => ({ already_installed: true, kurulum_suruyor: false, pending_profiles: [] });
  await bootLocal(); OUT.free = [EKRAN, note(), $("notice").parent.id];
""",
        tmp_path,
        lang,
        extra=(boot,),
    )
    why = _catalog(lang)["kurulumBaskaPencerede"]
    assert out == {
        "busy": ["s-select", why, "select-slot"],
        "update": ["s-ready", why, "notice-slot"],
        "other": "notice-home",
        "free": ["s-ready", None, "notice-home"],
    }, f"DC-01: neden yazmıyor ya da içeriğin altında kaldı: {out}"


# ─────────────────────────── DC-04: Onar / kurulum yarıda → ortam YENİDEN okunur, kartlar kilitli kalmaz ───────────────────────────


@_needs_node
@pytest.mark.parametrize(
    ("answer", "base", "screen"),
    [
        ('{ status: "failed", reason: "açılamadı" }', "false", "s-select"),
        ('{ status: "failed", reason: "açılamadı" }', "true", "s-ready"),
        ('new Error("kilit başka pencerede")', "true", "s-ready"),
    ],
)
def test_KRITIK_DC04_ONAR_dusunce_ortam_yeniden_okunur_ekran_GERCEGE_gore(tmp_path, answer, base, screen):
    out = _run(
        f"""
  const drawn = []; renderCards = () => {{ drawn.push([busy, EKRAN]); }}; setRunningUi(true);
  ENV = {{ base: {base}, installed: {base} ? ["vet"] : [] }}; CEVAP.repair = {answer};
  await doRepair(); await bekle(); OUT.after = look(); OUT.env = calls("ENV"); OUT.drawn = drawn.at(-1) || null; OUT.busy = busy;
  OUT.started = calls("start_installed");
""",
        tmp_path,
    )
    assert out["env"] >= 1, f"DC-04: Onar düştü, ortam yeniden OKUNMADI: {out}"
    assert out["after"]["screen"] == screen and out["busy"] is False, f"DC-04: kurulum yokken 'Hazır!': {out}"
    if screen == "s-select":
        assert out["drawn"] == [False, "s-select"], (
            f"DC-04: seçim kartları busy sürerken çizildi (kilitli kalır): {out}"
        )
        assert out["started"] == 0, out
    # Durdurmadan ÖNCEKİ ret (Err) arka uca dokunmadı → yeniden başlatma yok; SONRAKİ hata → uygulama yeniden açılır.
    elif "status" in answer:
        assert out["started"] == 1, f"DC-04: arka uç durduktan sonraki hatada uygulama açılmadı: {out}"
    else:
        assert out["started"] == 0 and out["after"]["state"] == "ok", out


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_DC04_onarim_YARIDA_iptal_edilince_NEDEN_secim_ekraninda_oldugunu_soyler(tmp_path, lang):
    out = _run(
        """
  ENV = { base: false, installed: [] }; CEVAP.repair = { status: "cancelled" };
  await doRepair(); await bekle(); OUT.cut = [EKRAN, note(), $("sel-back-wrap").hidden, $("notice").parent.id];
  clearNotice(); ENV = { base: true, installed: ["vet"] }; baseInstalled = true; await doRepair(); await bekle(); OUT.intact = [EKRAN, note()];
""",
        tmp_path,
        lang,
    )
    assert out["intact"] == ["s-ready", None], out
    assert out["cut"][:3] == ["s-select", _catalog(lang)["repairInterrupted"], True], out
    assert out["cut"][3] == "select-slot", f"neden, kartların ALTINDA (görünür alanın dışında) kaldı: {out}"


# ─────────────────────────── DC-07: güvenlik duvarı durumu OKUNAMADI ───────────────────────────


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_DC07_okunamayan_guvenlik_duvari_UYARI_degil_AYRINTI(tmp_path, lang):
    h = d.ham()
    extra = (
        d.fonksiyon(h, "async function firewallKontrol(backendCalisti)"),
        d.varsa_islev(h, "function kutudaKart()"),
        "let paylasimNotu = null, fwBekleyen = null, agNotuGorunur = false;",
    )
    extra = tuple(p for p in extra if p)
    out = _run(
        """
  const seen = () => [note(), $("fw-unread").hidden, $("t-fw-unread").textContent, $("fw-unread-text").textContent];
  CEVAP.firewall_durumu = { okunamadi: true, engelli: false, kural_yok: false, gereksiz: false };
  OUT.answered = await firewallKontrol(true); OUT.unread = seen();
  CEVAP.firewall_durumu = { okunamadi: false, engelli: true, kural_yok: false, gereksiz: false };
  await firewallKontrol(true); OUT.blocked = [note() !== null, $("fw-unread").hidden];
""",
        tmp_path,
        lang,
        extra=extra,
    )
    x = _catalog(lang)
    assert out["answered"] is True and out["unread"] == [None, False, x["fwOkunamadiBaslik"], x["fwOkunamadi"]], (
        f"DC-07: okunamayan durum yanlış alarm verdi ya da ayrıntıda görünmüyor: {out}"
    )
    assert out["blocked"] == [True, True], f"DC-07: gerçek engel uyarısı kayboldu / 'okunamadı' bayat kaldı: {out}"


# ─────────────────────────── DC-08: hiç kurulamayan paket "kuruldu ama açılamadı" diye anılmaz ───────────────────────────


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
@pytest.mark.parametrize(("flag", "key"), [("true", "rtBlockedKurulamadi"), ("false", "rtBlocked")])
def test_KRITIK_DC08_durdurulan_guncelleme_DOGRU_cumleyi_yazar(tmp_path, flag, key, lang):
    out = _run(
        f"""
  CEVAP.check_runtime_update = {{ needed: true, otomatik_durduruldu: true, kurulamadi: {flag} }};
  OUT.ran = await tryRuntimeUpdate(); OUT.note = note();
""",
        tmp_path,
        lang,
    )
    assert out == {"ran": False, "note": _catalog(lang)[key]}, out
    assert _catalog(lang)["rtBlockedKurulamadi"] != _catalog(lang)["rtBlocked"]


@_needs_node
@pytest.mark.parametrize(("flag", "key"), [("true", "rtBlockedKurulamadi"), ("false", "rtBlocked")])
def test_KRITIK_DC08_acilistaki_OZET_de_DOGRU_cumleyi_yazar(tmp_path, flag, key):
    """Aynı ayrım açılıştaki sürüm denetiminde (`guncelleme_ozeti`): kullanıcının ilk gördüğü ileti budur."""
    real = d.fonksiyon(d.ham(), "async function guncellemeyiDegerlendir(info)")
    out = _run(
        f"""
  CEVAP.guncelleme_ozeti = {{ karar: "yok", katmanDurduruldu: true, katmanKurulamadi: {flag} }};
  OUT.ran = await guncellemeyiDegerlendir(null); OUT.note = note();
""",
        tmp_path,
        extra=("onayAkisiSuruyor = false; sonBildirim = '';", real),
    )
    assert out == {"ran": "", "note": _catalog("tr")[key]}, out


# ─────────────────────────── BG85: YENİ hata her ekranda görünür alana gelir ───────────────────────────


@_needs_node
@pytest.mark.parametrize("screen", ["s-login", "s-select", "s-install", "s-ready"])
def test_KRITIK_BG85_yeni_hata_HER_ekranda_gorunur_alana_gelir(tmp_path, screen):
    out = _run(
        f"""
  EKRAN = "{screen}"; globalThis.KAYDIRILAN = []; fail("parola yanlış"); OUT.fresh = globalThis.KAYDIRILAN;
  globalThis.KAYDIRILAN = []; hataGorunsun(true); OUT.later = globalThis.KAYDIRILAN;
  clearErr(); globalThis.KAYDIRILAN = []; hataGorunsun(); OUT.hidden = globalThis.KAYDIRILAN;
""",
        tmp_path,
    )
    near = [["error", "nearest"]]
    assert out["fresh"] == near, f"BG85: {screen} ekranında hata görünür alana gelmedi: {out}"
    assert out["later"] == ([] if screen == "s-select" else near) and out["hidden"] == [], out


@_needs_node
def test_KRITIK_BG85_yanlis_parola_hatasi_ODAK_ve_NOTtan_sonra_da_gorunur(tmp_path):
    """Kök: hata yazıldıktan SONRA parola alanına odak sayfayı yukarı, parola notu kutuyu aşağı itiyordu."""
    out = _run(
        """
  EKRAN = "s-login"; const order = []; const hg = hataGorunsun; hataGorunsun = (l) => { order.push("error"); hg(l); };
  const nt = notice; notice = (m) => { order.push("note"); nt(m); };
  $("login-pass").focus = (o) => { order.push("focus:" + JSON.stringify(o || null)); };
  $("login-email").value = "a@b.c"; $("login-pass").value = " x"; $("login-remember").checked = false;
  invoke = async () => { throw { kod: "kimlik_hatali", mesaj: "E-posta ya da parola hatalı" }; };
  await doLogin(); OUT.order = order; OUT.err = err(); OUT.pass = $("login-pass").value;
""",
        tmp_path,
        extra=(
            d.fonksiyon(d.ham(), "async function doLogin()"),
            d.fonksiyon(d.ham(), "function fieldErrors(email, pass)"),
            'function parolaUyarisi() { return "başta boşluk"; } function pwGoster() {} async function afterLogin() {} function agNotuYaz() {}',
        ),
    )
    assert out["err"] == "E-posta ya da parola hatalı" and out["pass"] == "", out
    assert out["order"] == ["error", 'focus:{"preventScroll":true}', "note", "error"], (
        f"BG85: hata, odak ve nottan sonra yeniden görünür alana getirilmedi: {out}"
    )


# ─────────────────────────── BG86: inen kısmı silen İptal ÖNCE sorar ───────────────────────────

_DOWNLOADING = """
  CEVAP.install_and_launch = "ertele"; doInstall(["vet"]); await bekle(); setInstallControls("running");
  applyProgress({ step: "downloading", what: "app", done: 5e8, total: 1e9 });
"""


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_BG86_indirme_surerken_IPTAL_once_SORAR(tmp_path, lang):
    out = _run(
        """
  const asked = []; askConfirm = (title, body, cb, opts) => { asked.push({ title, body, opts, cb }); };
"""
        + _DOWNLOADING
        + """
  $("btn-cancel").onclick(); await bekle(); OUT.first = [asked.length, calls("cancel_install")];
  OUT.text = [asked[0].title, asked[0].body, asked[0].opts.yesLabel, asked[0].opts.noLabel, asked[0].opts.danger];
  asked[0].cb(); await bekle(); OUT.yes = calls("cancel_install");
""",
        tmp_path,
        lang,
    )
    x = _catalog(lang)
    assert out["first"] == [1, 0], f"BG86: inen kısım sorulmadan silindi: {out}"
    assert out["text"] == [x["instCancelTitle"], x["instCancelConfirm"], x["bgCancelYes"], x["bgCancelNo"], True], out
    assert out["yes"] == 1, out


@_needs_node
@pytest.mark.parametrize(
    ("case", "steps"),
    [
        ("henuz_inmedi", 'applyProgress({ step: "downloading", what: "app", done: 0, total: 1e9 });'),
        ("dogrulama", 'applyProgress({ step: "verifying", what: "app" });'),
        ("duraklatilmis", 'coz("install_and_launch", { status: "paused" }); await bekle();'),
    ],
)
def test_KARSIT_BG86_silinecek_indirme_YOKSA_sorulmaz(tmp_path, case, steps):
    before = _DOWNLOADING if case != "henuz_inmedi" else _DOWNLOADING.rsplit("applyProgress", 1)[0]
    out = _run(
        before
        + steps
        + ' $("btn-cancel").onclick(); await bekle(); OUT.asked = KAYIT.onay.length; OUT.done = calls("cancel_install") + calls("discard_pending");',
        tmp_path,
    )
    assert out == {"asked": 0, "done": 1}, f"{case}: {out}"


@_needs_node
def test_KRITIK_BG86_soru_acikken_indirme_BITERSE_soru_kapanir_ve_GEC_onay_iptal_ETMEZ(tmp_path):
    h = d.ham()
    real_show = d.fonksiyon(h, "function show(id)").replace("function show(id)", "function realShow(id)")
    out = _run(
        """
  const shut = []; closeModal = (id) => { shut.push(id); cancelAsking = false; };
"""
        + _DOWNLOADING
        + """
  $("btn-cancel").onclick(); const late = KAYIT.onay.at(-1).cb; OUT.asking = cancelAsking;
  coz("install_and_launch", { status: "ready" }); await bekle(); for (const b of [...ZAMAN.bekleme]) b.f(); await bekle();
  OUT.after = [EKRAN, shut, cancelAsking]; late(); await bekle(); OUT.cancels = calls("cancel_install");
""",
        tmp_path,
        extra=(
            "function closeModal() {}",
            d.satir(h, 'const SCREENS = ["s-detect"'),
            real_show,
            "show = (id) => { EKRAN = id; realShow(id); };",
        ),
    )
    assert out["asking"] is True and out["after"] == ["s-ready", ["confirm"], False], out
    assert out["cancels"] == 0, f"BG86: biten kurulum geç onayla iptal edildi: {out}"


# ─────────────────────────── BG97: tek toplam yüzde, geri gitmez; teknik satır «Ayrıntı»da ───────────────────────────


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_BG97_yuzde_TEK_ve_GERI_GITMEZ_paket_sirasi_yazar(tmp_path, lang):
    out = _run(
        """
  const g = 1e9, step = (s, what, no, done, extra) => { applyProgress(Object.assign({ step: s, what, no, count: 2, overall_done: done, overall_total: 4 * g }, extra));
    return [$("pct").textContent, $("bar").querySelector("i").style.width, $("status").textContent, $("bar").classList.contains("indet")]; };
  resetInstallUI(); OUT.list = [
    step("downloading", "app", 1, 1 * g, { done: 1 * g, total: 1 * g }),
    step("verifying", "app", 1, 1 * g),
    step("downloading", "deps", 2, 1 * g, { done: 0, total: 3 * g }),
    step("reconnecting", "deps", 2, 2 * g, { attempt: 1, max: 5 }),
    step("downloading", "deps", 2, 1.5 * g, { done: 0.5 * g, total: 3 * g }),   // bozuk parça baştan iniyor: çubuk geri gitmez
    step("downloading", "deps", 2, 3 * g, { done: 2 * g, total: 3 * g }),
    step("downloading", "deps", 2, 2 * g, { done: 1 * g, total: 3 * g }),       // iki indirme görüntüsü arasında da geri gitmez
    step("cached", "vet-p2", 2, 4 * g) ];
  pausedOp = true; resetInstallUI(); OUT.resumed = step("downloading", "deps", 2, 1 * g, { done: 0, total: 3 * g })[0];
  pausedOp = false; resetInstallUI(); OUT.fresh = step("downloading", "deps", 2, 1 * g, { done: 0, total: 3 * g })[0];
""",
        tmp_path,
        lang,
        extra=("const _pn = { vet: t().profilMeta.vet.ad };",),
    )
    x = _catalog(lang)
    pct = [int(row[0].strip("%")) for row in out["list"]]
    assert pct == [25, 25, 25, 50, 50, 75, 75, 100], f"BG97: yüzde tek değil / geri gitti: {out}"
    assert all(row[3] is False for row in out["list"]), out
    texts = [row[2] for row in out["list"]]
    assert texts[0] == f"{x['appName']} {x['dl']} (1/2)" and texts[2] == f"{x['appName']} {x['dl']} (2/2)", texts
    assert not any(re.search(r"\b(app|deps)\b|-p\d", s) for s in texts), f"iç paket adı ekranda: {texts}"
    assert [out["resumed"], out["fresh"]] == (["%100", "%25"] if lang == "tr" else ["100%", "25%"]), (  # YENİ-C8
        f"'Devam Et' tabanı / yeni akış sıfırlaması yanlış: {out}"
    )


@_needs_node
def test_KRITIK_BG97_ARKA_PLAN_indirmesi_de_TEK_yuzde_GERI_GITMEZ(tmp_path):
    out = _run(
        """
  const g = 1e9, step = (what, no, done) => { renderPrefetch({ step: "downloading", what, no, count: 2, done: 1, total: 2, overall_done: done, overall_total: 4 * g });
    return [$("notice").querySelector(".bgpct").textContent, $("notice").querySelector(".bgsub").textContent]; };
  OUT.list = [step("deps", 1, 1 * g), step("deps", 1, 3 * g), step("app", 2, 2 * g), step("app", 2, 4 * g)];
""",
        tmp_path,
        extra=(
            "performance.now = () => 0;",
            d.fonksiyon(d.ham(), "function renderPrefetch(p)"),
            "function bgDenetimKur() {}",
        ),
    )
    assert [row[0] for row in out["list"]] == ["%25", "%75", "%75", "%100"], (
        f"BG97: arka plan yüzdesi geri gitti: {out}"
    )
    name = _catalog("tr")["appName"]
    assert out["list"][0][1].startswith(f"{name} (1/2)") and out["list"][2][1].startswith(f"{name} (2/2)"), out


@_needs_node
def test_BG97_toplam_BILINMIYORSA_eski_davranis_belirsiz_cubuk(tmp_path):
    """Karşı yön: başlatıcının kendi güncellemesi tek dosya indirir, `overall_*` gelmez; boyut da yoksa belirsiz çubuk."""
    out = _run(
        """
  const see = () => [$("pct").textContent, $("bar").classList.contains("indet"), $("dl-bytes").textContent];
  resetInstallUI(); applyProgress({ step: "downloading", what: "Güncelleme", done: 30e6, total: 60e6 }); OUT.one = see();
  applyProgress({ step: "verifying", what: "Güncelleme" }); OUT.verify = see().slice(0, 2);
  applyProgress({ step: "downloading", what: "Güncelleme", done: 6e6, total: 60e6 }); OUT.again = see()[0];
  applyProgress({ step: "downloading", what: "Güncelleme", done: 30e6, total: 0 }); OUT.unknown = see();
""",
        tmp_path,
    )
    assert out["one"][:2] == ["%50", False] and out["verify"] == ["", True] and out["again"] == "%10", out
    assert out["unknown"][:2] == ["", True] and "/" not in out["unknown"][2], out


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_BG97_adres_ve_HTTP_kodu_ANA_iletide_degil_AYRINTIda(tmp_path, lang):
    raw = "İndirme başarısız: https://depo.example/app-2.4.4.zip — HTTP 404"
    out = _run(
        f"fail({json.dumps(raw)}); const k = $('error'), a = k.querySelector('details'); OUT.main = k.children[0].textContent; OUT.box = a.tagName; OUT.open = !!a.open;"
        " OUT.sum = a.children[0].textContent; OUT.raw = a.children[1].textContent;",
        tmp_path,
        lang,
    )
    x = _catalog(lang)
    assert out == {"main": x["errIndirme"], "box": "details", "open": False, "sum": x["ayrinti"], "raw": raw}, out


# ─────────────────────────── BG98: geri alma iletileri kayıtların etkilenmediğini söyler ───────────────────────────


@pytest.mark.parametrize("key", ["rtRollback", "rtRollbackFirmware", "rtRollbackFail"])
def test_KRITIK_BG98_geri_alma_iletisi_KAYITLAR_etkilenmedi_der(key):
    assert "Hasta kayıtlarınız etkilenmedi." in _catalog("tr")[key], _catalog("tr")[key]
    assert "Your patient records were not affected." in _catalog("en")[key], _catalog("en")[key]


# ─────────────────────────── GK6 YENİ-4: indirme hatası kayıtların etkilenmediğini söyler ───────────────────────────

_ADDRESS = "https://depo.example/base-app.zip"
_NOTE = "const kept = () => { const n = $('error').querySelector('.kayit-notu'); return n && n.textContent; };"


@_needs_node
@pytest.mark.parametrize(
    ("raw", "key"),
    [
        (f"indirme aktarımı başarısız: {_ADDRESS}: operation timed out (os error 10060)", "errTimeout"),
        (f"ağ adı çözümlenemedi (DNS): {_ADDRESS}: Dns Failed: resolve dns name", "errDns"),
        (f"HTTP 503 — {_ADDRESS}", "errSunucu"),
        (f"HTTP 404 — {_ADDRESS}", "errIndirme"),
    ],
)
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_YENI4_indirme_hatasi_KAYITLAR_etkilenmedi_der(tmp_path, raw, key, lang):
    out = _run(
        _NOTE
        + f"fail({json.dumps(raw)}); OUT.main = $('error').children[0].textContent; OUT.second = $('error').children[1].textContent; OUT.note = kept();",
        tmp_path,
        lang,
    )
    x = _catalog(lang)
    assert out == {"main": x[key], "second": x["errKayitlar"], "note": x["errKayitlar"]}, out


@_needs_node
@pytest.mark.parametrize(
    ("raw", "screen"),
    [
        (f"diske yazılamadı: {_ADDRESS}: yer kalmadı (os error 112)", "s-select"),  # çekirdeğin iletisi değil: tanınmaz
        ("backend oturumu kabul etmedi (HTTP 500)", "s-ready"),  # indirme değil
        ("backend başlatılamadı: http://127.0.0.1:9/health timed out", "s-ready"),
        ("Kurulu profil kaydı okunamadı", "s-ready"),
        (f"HTTP 503 — {_ADDRESS}", "s-login"),  # girişte kayıtlar konu değil
    ],
)
def test_KARSIT_YENI4_baska_hatada_bu_soz_VERILMEZ(tmp_path, raw, screen):
    out = _run(
        _NOTE + f"EKRAN = '{screen}'; fail({json.dumps(raw)}); OUT.shown = !$('error').hidden; OUT.note = kept();",
        tmp_path,
    )
    assert out == {"shown": True, "note": None}, out


def _core(lang: str, key: str, **values: str) -> str:
    """Çekirdeğin iletisi — kendi kataloğundan (metin değişir de arayüz tanımazsa bu dosya kırmızı olur)."""
    node = json.loads((d.KOK / "launcher" / "i18n" / f"{lang}.json").read_text(encoding="utf-8"))["rust"]
    for part in key.split("."):
        node = node[part]
    return re.sub(r"\{\{(\w+)\}\}", lambda m: values[m.group(1)], node)


_FULL = "There is not enough space on the disk. (os error 112)"


def _disk_full(lang: str, where: str) -> str:
    gate = _core(lang, "kurulum.yetersizDisk", gerek="3,1 GB", bos="0,4 GB")
    return {
        "kapi": gate,  # indirmeden hemen önceki yer denetimi (B06)
        "kapi_sarili": _core(lang, "acma.dosyaSistemi", hata=gate),
        "yazarken": _core(lang, "ag.yerelDosya", hata=_core(lang, "ag.yazilamadi", hata=_FULL)),
        "bitirirken": _core(lang, "ag.yerelDosya", hata=_core(lang, "ag.yazilamadiFlush", hata=_FULL)),
        "dosya_acarken": _core(
            lang, "ag.yerelDosya", hata=_core(lang, "ag.olusturulamadi", yol="C:/x.part", hata=_FULL)
        ),
    }[where]


@_needs_node
@pytest.mark.parametrize("where", ["kapi", "kapi_sarili", "yazarken", "bitirirken", "dosya_acarken"])
@pytest.mark.parametrize("lang", _LANGS)
def test_KRITIK_YENI4_indirirken_disk_DOLUNCA_yalniz_BU_INDIRME_icin_soz_verilir(tmp_path, where, lang):
    raw = _disk_full(lang, where)
    assert "https://" not in raw  # adres yok: indirme, iletinin çekirdekteki kalıbından tanınır
    out = _run(
        _NOTE
        + f"EKRAN = 's-select'; fail({json.dumps(raw)}); const k = $('error'); OUT.rows = k.children.map((c) => c.textContent).slice(0, 2); OUT.note = kept();",
        tmp_path,
        lang,
    )
    x = _catalog(lang)
    narrow = {
        "tr": "Bu indirme hasta kayıtlarınızı değiştirmedi.",
        "en": "This download did not change your patient records.",
    }[lang]
    assert out == {"rows": [x["errDisk"], narrow], "note": narrow}, out


@_needs_node
@pytest.mark.parametrize("lang", _LANGS)
@pytest.mark.parametrize("case", ["kurarken", "yedek", "tasima", "giris"])
def test_KARSIT_YENI4_indirme_DISI_disk_hatasinda_soz_YOK(tmp_path, case, lang):
    raw = {
        "kurarken": _core(lang, "acma.dosyaSistemi", hata=_FULL),
        "yedek": _core(lang, "yedek.ayniSurucu"),
        "tasima": f"C:/PEMF/pemf.db: {_FULL}",
        "giris": _disk_full(lang, "yazarken"),
    }[case]
    out = _run(
        _NOTE
        + f"EKRAN = '{'s-login' if case == 'giris' else 's-ready'}'; fail({json.dumps(raw)}); OUT.main = $('error').children[0].textContent; OUT.note = kept();",
        tmp_path,
        lang,
    )
    assert out == {"main": _catalog(lang)["errDisk"], "note": None}, out


def test_KRITIK_YENI4_taninan_iki_kalibi_cekirdekte_YALNIZ_indirme_uretir():
    """Söz iletinin kalıbına bağlı → aynı kalıbı indirme dışında bir iş üretmeye başlarsa kırmızı."""
    core = {f.name: f.read_text(encoding="utf-8") for f in (d.KATALOG.parents[2] / "core" / "src").glob("*.rs")}
    app = (d.KATALOG.parents[1] / "src" / "main.rs").read_text(encoding="utf-8")
    everywhere = "".join(core.values()) + app
    assert everywhere.count('"rust.ag.yerelDosya"') == core["net.rs"].count('"rust.ag.yerelDosya"') == 1
    assert everywhere.count('"rust.kurulum.yetersizDisk"') == core["flow.rs"].count('"rust.kurulum.yetersizDisk"') == 1
    made = "NetError::LocalIo(crate::lang::"
    net = core["net.rs"]
    download = net[net.index("fn download_to_file_ile(") : net.index("pub fn fetch_string_pinned(")]
    assert everywhere.count(made) == download.count(made) >= 6
    flow = core["flow.rs"]
    gate = flow[flow.index("fn disk_kapisi_ile(") : flow.index("fn profil_paketleri")]
    assert '"rust.kurulum.yetersizDisk"' in gate


# ─────────────────────────── TG 60: yanıt bekleyen kart "Başlat"ın ÜSTÜNDE ───────────────────────────


@_needs_node
def test_KRITIK_TG60_yanit_bekleyen_kart_BASLATIN_ustune_tasinir_not_YERINDE_kalir(tmp_path):
    out = _run(
        """
  $("notice-home").appendChild($("notice"));
  const seen = () => [$("notice").parent.id, $("s-ready").classList.contains("asks"), $("notice-slot").children.length + $("notice-home").children.length];
  const card = (id) => { const b = document.createElement("button"); b.id = id; $("notice").appendChild(b); placeNotice(); };
  notice("bilgi"); OUT.info = seen(); card("onay-evet"); OUT.question = seen(); OUT.alive = !!$("onay-evet");
  EKRAN = "s-install"; placeNotice(); OUT.install = seen(); EKRAN = "s-ready"; placeNotice(); OUT.back = seen();
  notice("sonuç"); OUT.answered = seen(); card("bg-pause"); OUT.download = seen(); clearNotice(); OUT.cleared = seen();
""",
        tmp_path,
    )
    home, slot = ["notice-home", False, 1], ["notice-slot", True, 1]
    assert out == {
        "info": home,
        "question": slot,
        "alive": True,
        "install": home,
        "back": slot,
        "answered": home,
        "download": slot,
        "cleared": home,
    }, out


def test_KRITIK_TG60_TG61_sayfa_YERLESIMI_koyu_kaydirma_AYNI_yazi_tipi():
    h = d.ham()
    assert re.search(r"color-scheme:\s*dark;", h), "TG 60: kaydırma çubuğu / form öğeleri koyu değil"
    assert 0 < h.index('id="notice-slot"') < h.index('id="btn-start"') < h.index('id="notice-home"'), (
        "TG 60: kart yeri 'Başlat'ın üstünde değil"
    )
    kaynak = (kok() / "frontend" / "ui" / "src" / "theme" / "fonts.ts").read_text(encoding="utf-8")
    yigin = re.search(r"WEB_FONT_STACK = '([^']+)'", kaynak).group(1)
    assert yigin.startswith("system-ui,"), "Y871: bilgisayarda seçili yazı tipi başta değil"
    assert f"font: 15px/1.45 {yigin};" in h, "TG 61 / Y871: başlatıcının yazı tipi uygulamadakiyle aynı değil"
    assert "@font-face" not in h and not (d.UI.parent / "fonts").exists(), "Y871: başlatıcı yazı tipi dosyası taşıyor"


def test_KRITIK_TG61_DUGME_YARICAPI_uygulamadakiyle_AYNI():
    """Tek kaynak: tasarım belirteçleri (`radius.control`)."""
    h = d.ham()
    tokens = (d.KOK / "frontend/ui/src/theme/tokens.ts").read_text(encoding="utf-8")
    radius = re.search(r"\bconst CONTROL_RADIUS = (\d+);", tokens)
    assert radius, "VAKUM: tokens.ts'te denetim yarıçapı (CONTROL_RADIUS) bulunamadı"
    assert re.search(rf"\.btn \{{[^}}]*border-radius:\s*{radius.group(1)}px", h), (
        "TG 61: düğme yarıçapı uygulamadakinden farklı"
    )
