# Author: mertaygn, cglrgrkn
"""BAŞLATICI YERLEŞİM/ERİŞİLEBİLİRLİK KAPISI  [L, 2026-09-04 responsive denetimi].

ÖLÇÜLEN DURUM (headless Edge + CDP ile, `tools/ci/responsive_gate.py`):
  · 700×540'lık ASGARİ pencerede `login`, `select`, `ready` ve `error` ekranlarının başlığı üst
    şeridin ALTINDA kalıyordu (ilk içerik üstü 13-56 px < header altı 75 px) ve KAYDIRMAYLA DA
    ULAŞILAMIYORDU: `main { justify-content: center }` taşan içeriği iki uçtan birden kırpar.
  · `@media (max-width: 680px)` bloğu ÖLÜYDÜ — pencere asgari genişliği 700 px.
  · Profil kartları `<div>` idi: klavyeyle seçilemiyordu.
  · Modallar yalnız `hidden` ile açılıyordu: Tab arka plandaki "Kur ve Başlat"a gidiyordu.
  · Üst şerit ikon düğmelerinin kalıcı bir erişilebilir adı (title/aria-label) YOKTU. TG2d (PDF 132–139): düğmeler HER
    pencerede yalnız simgedir → bu ad artık tek addır.

⚠️ Bu kapı yorum-soyulmuş metinde çalışır (yorumlar sözleşmenin KENDİSİNİ içerir; ham metinde
arama yapan kapılar bu yüzden yanlış-yeşil/yanlış-kırmızı verir — S6/S7 kapılarında ölçüldü).
"""

import json
import re
import shutil
import subprocess

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

_KOK = kok()
_UI = _KOK / "launcher" / "app" / "ui" / "index.html"
_CONF = _KOK / "launcher" / "app" / "tauri.conf.json"
_RS = _KOK / "launcher" / "app" / "src" / "main.rs"
# KP-4 A1 (Y257 c): S sınıfı Tauri kabuğu (pencere / komut kabukları / `main`) shell.rs'te — main.rs onu `include!` ile katar.
_KABUK_RS = _KOK / "launcher" / "app" / "src" / "shell.rs"


@pytest.fixture(autouse=True)
def _launcher_kaynagi():
    """D5-L (L-2): `launcher/` İZLENEN ağaçtır — yoksa atla, `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de DÜŞ (F-P1 / D4.04 deseni).

    Eskiden modül düzeyi düz `skipif(not _UI.exists())` idi: zorunlu kipte de sessizce ATLIYORDU. Dosyadaki HER test launcher
    kaynağını (index.html / tauri.conf.json / main.rs) okur; varlık hedefi eski koşulla AYNI (index.html)."""
    capraz.atla_yoksa("launcher/app/ui/index.html", izlenen=True)


def _soy(metin: str) -> str:
    """HTML ve JS/CSS yorumlarını çıkar (sözleşme metni yorumlarda geçiyor)."""
    metin = re.sub(r"<!--.*?-->", " ", metin, flags=re.DOTALL)
    metin = re.sub(r"/\*.*?\*/", " ", metin, flags=re.DOTALL)
    metin = re.sub(r"^\s*//.*$", "", metin, flags=re.MULTILINE)
    return metin


def _ui() -> str:
    return _soy(_UI.read_text(encoding="utf-8"))


def test_KRITIK_dikey_tasma_icerigi_kirpmiyor():
    """`center` taşan içeriği İKİ UÇTAN kırpar; `flex-start` + `margin: auto 0` kırpmaz."""
    ui = _ui()
    m = re.search(r"\bmain\s*\{[^}]*\}", ui)
    assert m, "main kuralı bulunamadı (CSS yeniden yazıldıysa kapı güncellenmeli)"
    assert "justify-content: flex-start" in m.group(0), (
        "main hâlâ dikey ortalıyor: 700×540'ta başlık üst şeridin altında kalır ve kaydırmayla da ulaşılamaz."
    )
    st = re.search(r"\.stage\s*\{[^}]*\}", ui)
    assert st and "margin: auto 0" in st.group(0), (
        ".stage `margin: auto 0` taşımıyor: içerik sığdığında dikey ortalama kaybolur."
    )


def test_olu_medya_sorgusu_yok_kisa_pencere_sorgusu_var():
    ui = _ui()
    # ⚠️ Ölçüt MEDYA SORGUSU, ham metin değil: "@media (min-width: 1600px)" bloğu içindeki
    # ".stage { max-width: 680px }" MEŞRU (geniş ekranda sahne genişler) ve kapının ilk sürümü
    # onu ihlal saymıştı.
    assert "@media (max-width: 680px)" not in ui, "ölü kural geri gelmiş (pencere asgari genişliği 700)"
    assert "max-height: 620px" in ui, "kısa pencere (1366@%150 → 480 px) sorgusu yok"
    assert "pointer: coarse" in ui, "dokunmatik (Surface) taban kuralı yok"


def test_KRITIK_ikon_dugmelerin_kalici_erisilebilir_adi_var():
    """Etiket <span>'i ekranda çizilmez → title/aria-label KALICI ad olmalı."""
    ui = _ui()
    for dugme in ("btn-web", "btn-guide", "btn-about", "btn-logout"):
        m = re.search(rf'<button[^>]*id="{dugme}"[^>]*>', ui)
        assert m, f"{dugme} bulunamadı"
        assert "aria-label" in m.group(0) and "title=" in m.group(0), (
            f"{dugme} kalıcı erişilebilir ad taşımıyor (ekranda yalnız simgesi var)"
        )


def test_KRITIK_profil_kartlari_klavyeyle_secilebilir():
    ui = _ui()
    # ⚠️ Çıpa KART DEĞİŞKENİNE pinli: dosyada başka `createElement("button")` çağrıları da var,
    # genel arama kartın <div>'e geri dönmesini YAKALAMIYORDU (mutasyonla ölçüldü).
    assert 'const card = document.createElement("button")' in ui, (
        "profil kartı <button> değil (Tab ile seçilemez, Enter/Space çalışmaz)"
    )
    assert 'setAttribute("aria-pressed"' in ui, "seçili durum ekran okuyucuya bildirilmiyor"


def test_KRITIK_modal_arka_plani_etkisizlestiriyor_ve_geri_aciyor():
    """`inert` kaldırılmazsa Başlat/E-stop'a giden TÜM yol klavyeden kilitlenir."""
    ui = _ui()
    assert "inert = true" in ui and "inert = false" in ui, "modal odak yönetimi yok"
    # ⚠️ D5.28 (B-10.240): eskiden `\{[^}]*\}` ile gövdenin İLK `}`'sine kadar bakılıyordu → `inert = false`'u `if (m) { … }` içine
    # alan (koşullu) mutant YEŞİL kalıyordu. Artık gövde süslü / normal parantez dengesiyle ÜST DÜZEY deyimlere bölünür: `inert = false`
    # içeren her deyim ÜST DÜZEYDE ve tam olarak `$("app-root").inert = false` olmalı (if / && / ?: ile koşula BAĞLANAMAZ).
    m = re.search(r"function closeModal\([^)]*\)\s*\{", ui)
    assert m, "closeModal bulunamadı"
    deyimler, derinlik, bas, j = [], 0, m.end(), m.end()
    while derinlik >= 0 and j < len(ui):
        c = ui[j]
        if c in "{(":
            derinlik += 1
        elif c in "})":
            derinlik -= 1
            if derinlik < 0:  # gövdenin kapanışı
                deyimler.append(("ust", ui[bas:j]))
                break
            if c == "}" and derinlik == 0:
                deyimler.append(("ust", ui[bas : j + 1]))
                bas = j + 1
        elif c == ";" and derinlik == 0:
            deyimler.append(("ust", ui[bas:j]))
            bas = j + 1
        j += 1
    inert = [d.strip() for _t, d in deyimler if "inert = false" in d]
    assert inert and all(re.fullmatch(r'\$\("app-root"\)\.inert\s*=\s*false', d) for d in inert), (
        f"closeModal inert'i KOŞULSUZ kaldırmıyor (koşula bağlı deyim: {inert}) — arka plan klavyeden kalıcı kilitlenir."
    )
    assert 'e.key === "Escape"' in ui, "Escape ile kapatma yok"


def test_pencere_asgari_boyutu_kisa_ekranda_kucultmeye_izin_veriyor():
    conf = json.loads(_CONF.read_text(encoding="utf-8"))
    w = conf["app"]["windows"][0]
    assert w["minHeight"] <= 460, (
        f"asgari yükseklik {w['minHeight']}: 1366×768 @%150 çalışma alanı 480 px, kullanıcı pencereyi küçültemez."
    )
    assert w.get("visible") is False, "pencere ilk karede görünür: boyutlandırma sonrası show() ile zıplama önlenir."


def test_KRITIK_pencere_boyutu_monitore_gore_kirpiliyor():
    """Saf fonksiyon `cargo test` ile ölçülür; burada BAĞLANTI kilitlenir."""
    rs = _RS.read_text(encoding="utf-8")
    kabuk = _KABUK_RS.read_text(
        encoding="utf-8"
    )  # saf boyut işlevleri main.rs'te (K); kurulum / pencere kabuğu shell.rs'te (S)
    assert "fn ana_pencere_boyutu(" in rs and "fn uygulama_pencere_boyutu(" in rs
    assert "ana_pencere_boyutu(" in kabuk and "uygulama_pencere_boyutu(" in kabuk, (
        "saf fonksiyon tanımlı ama KULLANILMIYOR (setup'ta çağrı yok)"
    )
    assert "min_inner_size(" in kabuk, "app penceresi asgari boyut vermiyor (matris-9)"


def test_KRITIK_TG2d_ust_serit_YALNIZ_SIMGE_her_dugmenin_ADI_var():
    """TG2d (PDF 132–139): üst şeritte her pencerede yalnız simge var (eskiden etiket oturum açılınca kayboluyordu). Bu yüzden HER
    düğmenin kalıcı adı olmalı: sabit düğmelerde title + aria-label, hesapta e-posta adresinin kendisi."""
    ui = _ui()
    kural = re.search(r"\.hbtn span\s*\{([^}]*)\}", ui)
    assert kural and "display: none" in kural.group(1), (
        "üst şeritte etiket yeniden çiziliyor (dar pencerede marka kırpılır)"
    )
    assert "authed .hbtn" not in ui, "etiket yine oturum durumuna bağlı"
    dugmeler = re.findall(r'<button class="hbtn"[^>]*>', ui)
    assert len(dugmeler) == 5, dugmeler
    for b in dugmeler:
        assert ("aria-label=" in b and "title=" in b) or 'aria-labelledby="auth-email"' in b, f"adsız simge düğme: {b}"


def test_KRITIK_erisilebilir_ad_DILE_gore_guncellenir():
    """Etiket gizlendiğinde kalıcı ad title/aria-label'dır; dil değişince o da değişmeli."""
    ui = _ui()
    i = ui.find("function applyLang(")
    assert i > -1, "applyLang bulunamadı"
    govde = ui[i : i + 2000]
    assert 'setAttribute("aria-label"' in govde, (
        "applyLang aria-label güncellemiyor → EN'e geçince ekran okuyucu Türkçe ad okur"
    )
    assert "btn-logout" in govde


def _responsive_kapisi():
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "responsive_kapisi_inc_c16", _KOK / "tools" / "ci" / "responsive_gate.py"
    )
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def test_KRITIK_INC_C16_kapi_AYARLAR_panelindeki_Onar_ve_Kaldiri_ACIK_panelde_olcer():
    """INC-C-16 (R243 erken inceleme C:G5-L — P2; birleşmeyi düşürürdü): UX-062 Onar / Kaldır'ı kapalı "Ayarlar" paneline (#bakim) taşıdı;
    `responsive_gate.py --hedef launcher`'ın ready / error kritikleri onları GIZLI ölçtü (çıkış 1, taban 0 bulgu). Kritik satırları SİLMEK
    kapıyı gevşetir: ready "Ayarlar" düğmesini de kritik sayar, ölçüm paneli AÇARAK alınır — ready: kullanıcı "Ayarlar"ı açtı; error:
    INC-C-15 (Hazır'da onarım yolunu söyleyen hata paneli açar), örnek hata da o yolu GERÇEK adlarla söyler."""
    m = _responsive_kapisi()
    hedef = m.HEDEFLER["launcher"]

    def css(durum):
        return {k.get("css") for k in hedef[durum]["kritik"]}

    assert {"#btn-start", "#btn-change", "#btn-bakim", "#btn-repair", "#btn-uninstall", "#foot-support"} <= css(
        "ready"
    ), css("ready")
    assert {"#error", "#btn-repair"} <= css("error"), css("error")
    inj = m.LAUNCHER_INJECT
    blok = inj[inj.index('if (v === "ready" || v === "error")') :]
    assert re.search(r'\$\("bakim"\)\.hidden\s*=\s*false', blok), (
        "INC-C-16: ready / error ölçümü 'Ayarlar' panelini açmıyor"
    )
    assert '$("btn-bakim").setAttribute("aria-expanded","true")' in blok.replace(" ", ""), (
        "panel açık ama düğme aria-expanded false"
    )
    x = json.loads((_KOK / "launcher" / "i18n" / "tr.json").read_text(encoding="utf-8"))["ui"]
    assert f"‘{x['bakim']}’ › ‘{x['repair']}’" in blok, "error örneği onarım yolunu (panelin açılma nedeni) söylemiyor"


def test_KRITIK_INC_C34_kapi_KALDIRMA_sorusunu_GERCEK_metinle_iki_dilde_olcer(tmp_path):
    """INC-C-34 (2): görünüm kapısı onay pencerelerini hiç ölçmüyordu — uzayan kaldırma sorusu "Vazgeç / Devam"ı 700×540 … 1024×576'da
    pencerenin DIŞINA itti (`.overlay` sabit konumlu → kaydırılamaz), 36 ölçüm 0 bulguydu. Durumlar katalogdaki GERÇEK metni iki dilde,
    "Ayrıntı" AÇIK (en uzun hâl) ölçer; başlık + iki düğme kritik."""
    m = _responsive_kapisi()
    hedef = m.HEDEFLER["launcher"]
    m.launcher_varyanti_hazirla(tmp_path)
    kopya = (tmp_path / "_launcher" / "index.html").read_text(encoding="utf-8")
    assert "%KALDIR%" not in kopya, "yer tutucu doldurulmadı — ölçüm betiği söz dizimi hatasıyla ölür, durum ÖLÇÜLMEZ"
    metinler = json.loads(re.search(r"var k=(\{.*?\})\[v\];", kopya).group(1))
    for durum, dil in (("kaldir", "tr"), ("kaldir_en", "en")):
        assert {"#confirm-title", "#confirm-no", "#confirm-yes"} == {k["css"] for k in hedef[durum]["kritik"]}, durum
        x = json.loads((_KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]
        k = metinler[durum]
        assert (k["baslik"], k["govde"], k["hayir"], k["evet"]) == (
            x["uninTitle"],
            x["uninBody"],
            x["cancel"],
            x["cont"],
        )
        assert "PEMF_System" in k["ayrinti"] and "Roaming" in k["ayrinti"] and "{{" not in k["ayrinti"], k["ayrinti"]
        # INC-C-35 (1) + DC-10: en uzun hâl veri klasörünün dışındaki altı kaydı da taşır; TG 62: uzun metin "Ayrıntı"nın başında
        dis = [
            x[ad].split("{{")[0]
            for ad in (
                "uninDisCsv",
                "uninDisCsv",
                "uninDisRapor",
                "uninDisMasaustuCsv",
                "uninDisMasaustuYedek",
                "uninDisYedek",
            )
        ]
        assert [s[: len(o)] for s, o in zip(k["ayrinti"].split("\n")[-6:], dis)] == dis, k["ayrinti"]
        assert k["ayrinti"].startswith(x["uninBodyAyrinti"]), k["ayrinti"]
    blok = m.LAUNCHER_INJECT[m.LAUNCHER_INJECT.index('if (v === "kaldir"') :]
    assert '$("confirm-ayrinti").open=true' in blok.split("return;")[0], "en uzun hâl (Ayrıntı açık) ölçülmüyor"
    # INC-C-35 (8) TD-4: kapı düğmeyi ölçmeden önce kaydırıyordu → `position: sticky` silinse de "OK" derdi
    assert {k["css"] for k in m.KALDIR_KRITIK if k.get("kaydirmadan")} == {"#confirm-no", "#confirm-yes"}
    assert m.METRIK_JS.index("ilkHal.set(") < m.METRIK_JS.index("scrollIntoView("), "kaydırmadan önceki hâl ölçülmüyor"
    assert "ilkHal.get(k.ad) === false ? 'KAYDIRINCA'" in m.METRIK_JS


#: METRIK_JS'in okuduğu kadar tarayıcı: 540 px pencere; `scrollIntoView` öğeyi görünür alana getirir (gerçek sayfadaki gibi).
_SAHTE_TARAYICI = r"""
const vh = 540; globalThis.innerWidth = 700; globalThis.innerHeight = vh;
class Oge { constructor(id, top, left) { this.id = id; this.tagName = "BUTTON"; this.innerText = id; this.top = top; this.left = left; this.children = []; }
  getBoundingClientRect() { return { left: this.left, right: this.left + 120, top: this.top, bottom: this.top + 40, width: 120, height: 40 }; }
  getAttribute() { return null; } closest() { return null; } contains(e) { return e === this; } scrollIntoView() { this.top = Math.min(this.top, vh - 60); } }
const ogeler = { "#altta": new Oge("altta", 900, 10), "#sabit": new Oge("sabit", 480, 200), "#kayan": new Oge("kayan", 900, 400) };
const govde = { scrollWidth: 700, scrollHeight: 540, style: {} };
const gizli = new Oge("gizli", 0, 0); gizli.getBoundingClientRect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 });
const bolum = { children: [gizli, new Oge("baslik", __UST__, 0)] }, ana = Object.assign(new Oge("ana", 77, 0), { scrollWidth: 700, clientWidth: 700, scrollHeight: __BOY__, clientHeight: 380, querySelectorAll: () => [] });
const tek = { main: ana, header: new Oge("ust", 37, 0), "main section:not([hidden])": bolum };
globalThis.document = { body: govde, documentElement: govde, scrollingElement: govde, querySelector: (s) => tek[s] || null,
  querySelectorAll: (s) => (ogeler[s] ? [ogeler[s]] : []), elementFromPoint: (x, y) => Object.values(ogeler).find((o) => x >= o.left && x <= o.left + 120 && y >= o.top && y <= o.top + 40) || null };
globalThis.window = { scrollTo() {} }; globalThis.requestAnimationFrame = (f) => setImmediate(f);
globalThis.getComputedStyle = () => ({ visibility: "visible", display: "block", opacity: "1" });
"""


def _metrik(tmp_path, kritik: list[dict], ust: int = 100, boy: int = 380) -> dict:
    node = shutil.which("node")
    if node is None and not capraz.ZORUNLU:
        pytest.skip("node yok")
    spec = json.dumps({"kritik": kritik, "dokunmaMin": 24, "ustKesik": True})
    js = tmp_path / "metrik.js"
    js.write_text(
        _SAHTE_TARAYICI.replace("__UST__", str(ust)).replace("__BOY__", str(boy))
        + "Promise.resolve("
        + _responsive_kapisi().METRIK_JS.replace("%SPEC%", spec).strip()
        + ").then((o) => console.log(JSON.stringify(o)));",
        encoding="utf-8",
    )
    r = subprocess.run([node, str(js)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr[-2000:]
    return json.loads(r.stdout)


def test_KRITIK_TG60_ustten_kesik_olcumu_ilk_GORUNUR_ogeye_bakar(tmp_path):
    """Soru varken onay işareti gizlidir (kutusu 0,0) → "üstten kesik" ölçümü ilk GÖRÜNÜR öğeye bakar; o öğe gerçekten kesikse yakalar."""
    assert _metrik(tmp_path, [], ust=100)["ustKesik"]["kesik"] is False
    assert _metrik(tmp_path, [], ust=40)["ustKesik"]["kesik"] is True


def test_KRITIK_DC14_kapi_kaydirinca_gorunen_SABIT_dugmeyi_KAYDIRINCA_sayar(tmp_path):
    """DC-14 (G5b8-TD-5): yukarıdaki üç iddia metne bakar; ölçümün KENDİSİ burada koşar — ilk hâli ölçmeyen kapı kaydırınca görünen
    düğmeye 'OK' derdi. `kaydirmadan` istemeyen öğe için kaydırınca görünmek YETER."""
    kritik = [
        {"ad": "altta", "css": "#altta", "kaydirmadan": True},
        {"ad": "sabit", "css": "#sabit", "kaydirmadan": True},
        {"ad": "kayan", "css": "#kayan"},
    ]
    durumlar = [(k["ad"], k["durum"]) for k in _metrik(tmp_path, kritik)["kritik"]]
    assert durumlar == [("altta", "KAYDIRINCA"), ("sabit", "OK"), ("kayan", "OK")], durumlar


def test_KRITIK_TG2d_kapi_DIKEY_KAYMAYI_tasarimin_sigan_ekranlarinda_yakalar(tmp_path):
    """Tasarım 135–136: en küçük pencerede bölüm seçimi, indirme ve "Ayarlar" açık ekranı kaydırmadan sığar. Kapı yalnız yatay taşmayı
    ölçüyordu; 7 px'lik kayma (kaydırma çubuğu) YEŞİL geçti. En kalabalık hâller (`ready`, `select`) kayabilir."""
    m = _responsive_kapisi()
    kayan, sigan = (_metrik(tmp_path, [], boy=b) for b in (387, 380))
    ek = {"bodySW": 700, "mainSW": 700, "mainCW": 700}
    say = lambda durum, met: [  # noqa: E731
        b["anahtar"]
        for b in m.bulgular_uret("launcher", durum, 700, 460, False, {**met, **ek})
        if "dikey" in b["anahtar"]
    ]
    kaymaz = sorted(ad for ad, h in m.HEDEFLER["launcher"].items() if h.get("kaymaz"))
    assert kaymaz == ["ayarlar", "install", "login", "login_bos", "secim"]
    for ad in kaymaz:
        assert say(ad, kayan) == [f"launcher/{ad}/dikey-kayma@{m.kova(700)}"] and say(ad, sigan) == [], ad
    assert say("ready", kayan) == []
    for ad in ("secim", "ayarlar"):
        assert f'v === "{ad}"' in m.LAUNCHER_INJECT, f"{ad} durumu sayfada kurulmuyor — boş ekran ölçülür"


def test_KRITIK_TG60_guncelleme_sorusu_iki_dilde_EN_KUCUK_pencerede_de_olculur(tmp_path):
    m = _responsive_kapisi()
    pencere = json.loads(_CONF.read_text(encoding="utf-8"))["app"]["windows"][0]
    assert (pencere["minWidth"], pencere["minHeight"], False) in m.GORUNUMLER["launcher"], (
        "pencerenin izin verilen en küçük boyu ölçülmüyor"
    )
    m.launcher_varyanti_hazirla(tmp_path)
    kopya = tmp_path / "_launcher" / "index.html"
    sorular = json.loads(re.search(r"var q=(\{.*?\})\[v\], b=", kopya.read_text(encoding="utf-8")).group(1))
    for durum, dil in (("soru", "tr"), ("soru_en", "en")):
        x = json.loads((_KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]
        assert {"#onay-evet", "#onay-hayir", "#btn-start"} == {
            k["css"] for k in m.HEDEFLER["launcher"][durum]["kritik"]
        }
        assert (sorular[durum]["baslik"], sorular[durum]["evet"]) == (x["onayBaslik"], x["onayGuncelle"])
        assert len(sorular[durum]["satirlar"]) == 4 and "{{" not in json.dumps(sorular[durum]), sorular[durum]
    assert sorted(f.name for f in (kopya.parent / "fonts").glob("*.woff2")) == sorted(
        f.name for f in (_UI.parent / "fonts").glob("*.woff2")
    ), "kapı yedek yazı tipiyle ölçer"
    assert (kopya.parent / "logo.png").read_bytes() == (_UI.parent / "logo.png").read_bytes(), "kapı logosuz ölçer"


def test_KRITIK_INC_C34_onay_penceresinde_metin_KAYAR_dugmeler_ALTTA_SABIT():
    """INC-C-34 (2): onay penceresi pencereyi aşınca metin İÇERİDE kaymalı, "Vazgeç / Devam" her boyda görünür kalmalı. Gerçek ölçüm
    `responsive_gate.py --hedef launcher` (kaldir / kaldir_en); burada kuralın kendisi — tarayıcısız koşucuda da kırmızı olur."""
    ui = _ui()
    modal = re.search(r"\.modal \{([^}]*)\}", ui).group(1)
    overlay = re.search(r"\.overlay \{([^}]*)\}", ui).group(1)
    bosluk = int(re.search(r"padding:\s*(\d+)px", overlay).group(1))
    assert re.search(rf"max-height:\s*calc\(100vh - {2 * bosluk}px\)", modal), (
        f"onay penceresi ekranı aşabiliyor: {modal}"
    )
    assert re.search(r"overflow-y:\s*auto", modal), f"aşan metin kaydırılamıyor: {modal}"
    assert re.search(r"padding:\s*24px 24px 0;", modal), (
        f"alt boşluk pencerede: metin düğmelerin ALTINDAN geçer: {modal}"
    )
    eylem = re.search(r"\.modal-actions \{([^}]*)\}", ui).group(1)
    assert re.search(r"position:\s*sticky", eylem) and re.search(r"(?<!-)bottom:\s*0", eylem), (
        f"düğmeler metinle kayıyor: {eylem}"
    )
    assert re.search(r"background:\s*var\(--surface\)", eylem), f"kayan metin düğmelerin arkasında okunur: {eylem}"
