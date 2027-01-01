# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SHP-13 KAPI (istem 136 G5-K) — `tools/ci/screen_scan.py` (tara.py'nin depo hâli) tarayıcısız kolları + gezinme sözleşmesi.

KİLİTLENEN: (1) gezinme MENÜ ADIYLA DEĞİL `menu-<rota>` testID ile (AppShell bu kimlikleri taşır) ve profil kartı katalog ANAHTARIYLA;
(2) 10 ekran × 7 boyut (21-12 ekran turunun ölçüsü); (3) bulgu anahtarı piksel sayısından arınmış, KARARLI (ölçekle oynamaz);
(4) çıkış sözleşmesi: 0 yalnız tabandakiler · 1 YENİ bulgu · 2 kullanım / gezinme kimliği bulunamadı (sahte boş ölçü olmasın).
Gerçek tarayıcı kolu (`tara`) kum243 ölçümünde koşar (pragma: no cover — gerekçeli).
"""

from __future__ import annotations

import importlib.util
import json
import re

from pemf_testkit import kok
from pemf_testkit.source_strip import bicimsiz

KOK = kok()
_spec = importlib.util.spec_from_file_location("ekran_taramasi_shp13", KOK / "tools" / "ci" / "screen_scan.py")
et = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(et)


def _olc(ekran="control", boyut="telefon", **k):
    """TAM bir ölçü (tarayıcıdaki OLC + SON ikisi de döndü) — eksik ölçü testleri alanı açıkça bozar."""
    return {
        "ekran": ekran,
        "boyut": boyut,
        "tik": True,
        "W": 360,
        "H": 800,
        "tasma": 0,
        "disari": [],
        "kesik": [],
        "binen": [],
        "kucuk": [],
        "son": {"kaydir": False},
        "hekim": {"baslik": True, "cip": True},
        **k,
    }


def test_KRITIK_gezinme_testID_ile_menu_adiyla_DEGIL():
    assert 'data-testid="' in et.TIK_KIMLIK
    assert "innerText" not in et.TIK_KIMLIK  # menü ADI aranmaz
    kabuk = (KOK / "frontend/ui/src/components/ui/AppShell.tsx").read_text(encoding="utf-8")
    assert "testID={`menu-${item.key}`}" in kabuk, "AppShell menü öğeleri menu-<rota> testID taşımıyor — ölçü gezinemez"
    rota_tipi = re.search(
        r"export type RouteKey\s*=([^;]+);", (KOK / "frontend/ui/src/types/domain.ts").read_text(encoding="utf-8")
    ).group(1)
    for e in et.EKRANLAR:
        assert f'"{re.split("[/+]", e)[0]}"' in rota_tipi, e
    # B4: ekran içi sekme görünümü (`rota/sekme`) HistoryScreen'in kalıcı sekme kimliğine ve erişim tablosundaki sekme adına bağlı
    gecmis = (KOK / "frontend/ui/src/screens/HistoryScreen.tsx").read_text(encoding="utf-8")
    erisim = (KOK / "frontend/ui/src/config/access.ts").read_text(encoding="utf-8")
    alt = [e for e in et.EKRANLAR if "/" in e and "+" not in e]
    assert alt == [
        "control/manual",
        "control/aipro",
        "control/sablon",
        "gecmis/yapayZeka",
        "settings/baglanti",
        "settings/yedek",
        "settings/hakkinda",
        "settings/servis",
    ]
    assert "testID: `gecmis-sekme-${s}`" in gecmis
    assert re.search(r'export type GecmisSekmesi\s*=[^;]*"yapayZeka"', erisim)
    # INC-A-43 B1 (R4a-12): Ayarlar bölümleri (B5) — `ayar-bolum-<bölüm>` kimliği ve veteriner profilinin KOŞULSUZ bölümleri
    liste = (KOK / "frontend/ui/src/components/domain/SettingsSections.tsx").read_text(encoding="utf-8")
    assert "testID={`ayar-bolum-${key}`}" in liste
    uzman = re.search(r"uzman:\s*\[([^\]]+)\]", erisim).group(1)
    for e in [a for a in alt if a.startswith("settings/")]:
        assert f'"{e.split("/")[1]}"' in uzman, e


def test_KRITIK_UX072_seyrek_ekran_Daha_fazla_acilarak_bulunur():
    """UX-072: Sensörler / Raporlar / Simülasyon / AI Geçmişi kenar çubuğunda kapalı "Daha fazla" altında — gezinme grubu açıp yeniden dener;
    grup da yoksa False (sahte boş ölçü yok). Görünen öğede grup AÇILMAZ (açık grubu kapatıp öğeyi gizlemesin)."""
    acik: set[str] = set()
    tiklanan: list[str] = []
    beklenen: list[float] = []

    def js(betik: str):
        kimlik, _, yalniz_bak = re.search(r'\("([^"]+)"(, (false))?\)$', betik).groups()
        if yalniz_bak:  # basılmaz, yalnız çizili mi bakılır
            return kimlik in gorunen
        tiklanan.append(kimlik)
        if kimlik == "menu-daha-fazla":
            acik.add("grup")
            return grup_var
        return kimlik in gorunen or ("grup" in acik and kimlik in seyrek)

    gorunen, seyrek, grup_var = {"menu-control"}, {"menu-kpi"}, True
    assert et.menuye_git(js, "control", bekle=beklenen.append) is True
    assert tiklanan == ["menu-control"] and beklenen == []
    tiklanan.clear()
    assert et.menuye_git(js, "kpi", bekle=beklenen.append) is True
    assert tiklanan == ["menu-kpi", "menu-daha-fazla", "menu-kpi"] and beklenen == [0.6]
    acik.clear()
    tiklanan.clear()
    grup_var = False
    assert et.menuye_git(js, "kpi", bekle=beklenen.append) is False
    assert tiklanan == ["menu-kpi", "menu-daha-fazla"]
    # B4: `rota/sekme` — önce rota, çizim beklenir, sonra ekran içi sekme; sekme yoksa False (sahte boş ölçü yok)
    tiklanan.clear()
    beklenen.clear()
    gorunen = {"menu-gecmis", "gecmis-sekme-yapayZeka"}
    assert et.menuye_git(js, "gecmis/yapayZeka", bekle=beklenen.append) is True
    assert tiklanan == ["menu-gecmis", "gecmis-sekme-yapayZeka"] and beklenen == [0.6]
    tiklanan.clear()
    gorunen = {"menu-gecmis"}
    assert et.menuye_git(js, "gecmis/yapayZeka", bekle=beklenen.append) is False
    assert tiklanan == ["menu-gecmis", "gecmis-sekme-yapayZeka"]
    tiklanan.clear()
    gorunen = set()
    assert et.menuye_git(js, "gecmis/yapayZeka", bekle=beklenen.append) is False
    assert tiklanan == ["menu-gecmis", "menu-daha-fazla"]  # rota da yoksa sekmeye hiç basılmaz
    # grup açıldı ama öğe yine yok (profil o ekrana erişemiyor) → False; sekmeye basılmaz
    tiklanan.clear()
    beklenen.clear()
    grup_var = True
    assert et.menuye_git(js, "gecmis/yapayZeka", bekle=beklenen.append) is False
    assert tiklanan == ["menu-gecmis", "menu-daha-fazla", "menu-gecmis"] and beklenen == [0.6]
    # INC-A-43 B1: Ayarlar bölümü `ayar-bolum-<bölüm>` ile seçilir (`settings-sekme-*` DEĞİL); bölüm yoksa False (sahte boş ölçü yok)
    tiklanan.clear()
    beklenen.clear()
    gorunen = {"menu-settings", "ayar-bolum-yedek"}
    assert et.menuye_git(js, "settings/yedek", bekle=beklenen.append) is True
    assert tiklanan == ["menu-settings", "ayar-bolum-yedek"] and beklenen == [0.6]
    tiklanan.clear()
    assert et.menuye_git(js, "settings/servis", bekle=beklenen.append) is False
    assert tiklanan == ["menu-settings", "ayar-bolum-servis"]
    # Onaylı tasarım (s. 64): geniş ekranda Hakkında yan sütunda hep çizilidir (sekmesi yok) → kutusu görünüyorsa ölçülür
    tiklanan.clear()
    gorunen = {"menu-settings", "ayar-bolumu-hakkinda"}
    assert et.menuye_git(js, "settings/hakkinda", bekle=beklenen.append) is True
    assert tiklanan == ["menu-settings", "ayar-bolum-hakkinda"]
    ayarlar = (KOK / "frontend/ui/src/screens/SettingsScreen.tsx").read_text(encoding="utf-8")
    assert "testID={`ayar-bolumu-${b}`}" in ayarlar
    # INC-A-56 (2): Kontrol sekmesi `kontrol-sekme-<sekme>` ile seçilir (ControlScreen TABS testID'leri — kaynakta VAR olmalı)
    tiklanan.clear()
    gorunen = {"menu-control", "kontrol-sekme-manual"}
    assert et.menuye_git(js, "control/manual", bekle=beklenen.append) is True
    assert tiklanan == ["menu-control", "kontrol-sekme-manual"]
    kontrol = (KOK / "frontend/ui/src/screens/ControlScreen.tsx").read_text(encoding="utf-8")
    for sekme in ("manual", "aipro", "sablon"):
        assert re.search(rf'key: "{sekme}",[^\n]*testID: "kontrol-sekme-{sekme}"', kontrol), (
            f"Kontrol sekmelerinde '{sekme}' yok — tarama ölçemez"
        )
    kabuk = (KOK / "frontend/ui/src/components/ui/AppShell.tsx").read_text(encoding="utf-8")
    assert 'testID="menu-daha-fazla"' in kabuk, (
        "AppShell 'Daha fazla' grubu menu-daha-fazla kimliğini taşımıyor — seyrek ekranlara gidilemez"
    )


def test_KRITIK_17_ekran_x_7_boyut_ve_profil_katalog_anahtarindan():
    # INC-A-43 B1: 10 → 14 (Ayarlar'ın dört koşulsuz bölümü — varsayılan "hesap" düz `settings`)
    # INC-A-56 (2) (Y701 · R4a16-TD-1 / BUT-1): 14 → 16 — UX-005'ten beri Kontrol "Hazır ayar" sekmesiyle açılır; Manuel (iki Başlat,
    # Parametreleri Uygula, Gelişmiş ▸, 7 bobin kartı) ve AI Pro sekmesi ölçülmüyordu. Düz `control` İLK (bellek boşken varsayılan sekme).
    # INC-A-65 (Y717): 16 → 17 — "Kayıtlı ayarım" sekmesi (SHP-24, B:G7b).
    # DS-20 (INC-D-74 TD-3): 17 → 22 — dokununca açılan beş görünüm.
    assert len(et.EKRANLAR) == 22 and len(set(et.EKRANLAR)) == 22 and et.EKRANLAR[17:] == list(et.ACILANLAR)
    i = et.EKRANLAR.index("control")
    assert et.EKRANLAR[i + 1 : i + 4] == ["control/manual", "control/aipro", "control/sablon"]
    assert et._alt_kimlik("control", "manual") == "kontrol-sekme-manual"
    assert [b[0] for b in et.BOYUTLAR] == [
        "telefon",
        "telefon-yan",
        "tablet",
        "tablet-yan",
        "dizustu",
        "fullhd",
        "buyuk",
    ]
    assert (360, 800) in [(w, h) for _, w, h in et.BOYUTLAR]
    etiket = et.katalog_degeri(*et.PROFIL_ANAHTARI)
    assert etiket and isinstance(etiket, str)
    giris = json.loads((KOK / "frontend/ui/src/i18n/tr/login.json").read_text(encoding="utf-8"))
    assert etiket == giris["hosGeldin"]["veterinerProfilEtiketi"]
    plan = et.plan(["control", "gecmis/yapayZeka"])
    assert any("[data-testid=menu-control]" in s and "telefon 360×800" in s and "buyuk 2560×1340" in s for s in plan)
    assert any("[data-testid=menu-gecmis] › [data-testid=gecmis-sekme-yapayZeka] ×" in s for s in plan)
    assert any(
        "[data-testid=menu-settings] › [data-testid=ayar-bolum-servis] ×" in s for s in et.plan(["settings/servis"])
    )
    assert plan[0].startswith("profil: aria-label")


def test_KRITIK_bulgu_anahtari_piksel_sayisindan_arinmis_ve_kararli():
    o = _olc(
        tasma=12,
        kesik=["Hoş Geldiniz (113/162)", "175:17 (81/91)"],
        disari=["Yeni Hasta [-4–380]"],
        binen=["7 / 7 ⨯ Ana Ekran"],
        kucuk=["aygun@x.com 113×29"],
        son={"orten": True, "sonYazi": "Hasta Ekle"},
    )
    b = et.bulgular(o)
    assert "control|telefon|tasma" in b
    assert "control|telefon|kesik|Hoş Geldiniz" in b
    assert "control|telefon|kesik|<saat>" in b  # kalan süre her koşuda farklı → değişken içerik arınır
    assert "control|telefon|disari|Yeni Hasta" in b
    assert "control|telefon|binen|7 / 7 ⨯ Ana Ekran" in b
    assert "control|telefon|kucuk|<eposta>" in b
    # INC-C-25 A kolu (R4a2-TD-2): örtme anahtarı son satırın (arınmış) METNİNİ taşır — taban yalnız o satırı affeder
    assert "control|telefon|acil-durdur-ortuyor|Hasta Ekle" in b
    assert "control|telefon|acil-durdur-ortuyor" not in b
    # aynı kusur farklı piksel ölçüsüyle AYNI anahtar
    assert et.bulgular(_olc(kesik=["Hoş Geldiniz (90/170)"])) == ["control|telefon|kesik|Hoş Geldiniz"]
    assert et.bulgular(_olc(tasma=1)) == []  # 1 px tolerans


def test_KRITIK_anahtar_DEGISKEN_icerikten_arinmis_kimlik_tarih_saat_yol_eposta():
    """22-12 SESSİZ ölçü: kum243 her açılışta YENİ cihaz kimliği, saat, kayıt yolu üretir → anahtarda kalırsa taban her koşuda "YENİ" der
    (kararsız kapı) ve depoya giren tabana makinenin kullanıcı yolu / gerçek e-posta yazılırdı."""
    a = _olc(
        kesik=[
            "Cihaz kimliği: 02a721b7ad012d0a1504f2c4d50879b5 (120/310)",
            "22.12.2026 10:40 (60/90)",
            "📄 Seans alan kaydı başladı: C:\\Users\\kisi\\AppData\\Local\\Te (207/943)",
            "175:17 (81/91)",
            "Bu cihazın eşleştirme kodu: TDSX998Q (100/210)",
        ],
        disari=["02a721b7ad012d0a1504f2c4d50879b5"],
        kucuk=["gercek.kisi+1@ornek.com.tr 113×29"],
    )
    b = _olc(
        kesik=[
            "Cihaz kimliği: 4235C0B9CFD3EEE9C04154D43EE0A1C6 (118/300)",
            "23.12.2026 9:05 (60/90)",
            "📄 Seans alan kaydı başladı: D:\\veri\\kum (207/943)",
            "19:24 (81/91)",
            "Bu cihazın eşleştirme kodu: 7KQ2MZ4P (100/214)",
        ],
        disari=["4235c0b9cfd3eee9c04154d43ee0a1c6"],
        kucuk=["demo@example.invalid 113×29"],
    )
    assert et.bulgular(a) == et.bulgular(b)
    k = et.bulgular(a)
    for beklenen in (
        "control|telefon|kesik|Cihaz kimliği: <kimlik>",
        "control|telefon|kesik|<tarih> <saat>",
        "control|telefon|kesik|📄 Seans alan kaydı başladı: <yol>",
        "control|telefon|kesik|<saat>",
        "control|telefon|kesik|Bu cihazın eşleştirme kodu: <kod>",  # G5b-1a: kum243 her açılışta yeni kod
        "control|telefon|disari|<kimlik>",
        "control|telefon|kucuk|<eposta>",
    ):
        assert beklenen in k, (beklenen, k)
    assert not any("kisi" in x or "Users" in x or "@" in x for x in k), k  # depoya kişisel yol / e-posta GİRMEZ
    # KARŞIT: sabit metin, bobin sayısı, kısa sayı ve onaltılık OLMAYAN uzun sözcük arınmaz
    assert et.bulgular(_olc(binen=["7 / 7 ⨯ Ana Ekran"], kesik=["Bobin 12 hazır", "Sınırlandırılmamış"])) == [
        "control|telefon|binen|7 / 7 ⨯ Ana Ekran",
        "control|telefon|kesik|Bobin 12 hazır",
        "control|telefon|kesik|Sınırlandırılmamış",
    ]
    # KARŞIT (<kod>): rakamsız büyük harf sözcük, harfsiz 8 rakam, 7 / 9 karakter ve küçük harfli parça arınmaz
    assert et.bulgular(_olc(kesik=["DURDURUN", "Seri 12345678 tamam", "STM32F4 kart", "TDSX998QZ", "tdsx998q"])) == [
        "control|telefon|kesik|DURDURUN",
        "control|telefon|kesik|STM32F4 kart",
        "control|telefon|kesik|Seri 12345678 tamam",
        "control|telefon|kesik|TDSX998QZ",
        "control|telefon|kesik|tdsx998q",
    ]


def test_degerlendir_yeni_ve_duzelmis():
    taban = ["control|telefon|kesik|Hoş Geldiniz", "kpi|tablet|tasma"]
    yeni, giden = et.degerlendir([_olc(kesik=["Hoş Geldiniz (1/2)", "Başlık (3/4)"])], taban)
    assert yeni == ["control|telefon|kesik|Başlık"]
    assert giden == ["kpi|tablet|tasma"]


def test_KRITIK_cikis_sozlesmesi(tmp_path, capsys):
    olc = tmp_path / "olcum.json"
    taban = tmp_path / "taban.json"
    olc.write_text(json.dumps([_olc(kesik=["Hoş Geldiniz (113/162)"])]), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban)]) == 1  # taban boş → YENİ
    assert "YENİ: control|telefon|kesik|Hoş Geldiniz" in capsys.readouterr().out
    taban.write_text(json.dumps({"aciklama": "x"}), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban), "--taban-yaz"]) == 0
    assert json.loads(taban.read_text(encoding="utf-8")) == {
        "aciklama": "x",
        "bulgular": ["control|telefon|kesik|Hoş Geldiniz"],
    }
    assert et.main(["--olcum", str(olc), "--taban", str(taban)]) == 0
    olc.write_text(json.dumps([_olc()]), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban)]) == 0
    assert "düzelmiş" in capsys.readouterr().out
    yeni_taban = tmp_path / "yok.json"
    assert et.main(["--olcum", str(olc), "--taban", str(yeni_taban), "--taban-yaz"]) == 0
    assert json.loads(yeni_taban.read_text(encoding="utf-8")) == {"bulgular": []}


def test_KRITIK_DS20_acilan_gorunumler_ACILDIGI_dogrulanarak_olculur():
    """Açık menü, hasta sayfası ve "Seç" kipi kapalıyken DOM'da yok → tarama onları hiç ölçmüyordu. Kimlikler ekranların kaynağında VAR olmalı."""
    ui = KOK / "frontend/ui/src"
    kaynak = "".join(
        (ui / d).read_text(encoding="utf-8")
        for d in (
            "screens/TreatmentHistoryScreen.tsx",
            "components/domain/SessionHistoryRow.tsx",
            "screens/AiHistoryScreen.tsx",
            "screens/PatientScreen.tsx",
            "components/domain/PatientPage.tsx",
        )
    )
    for bas, kanit in et.ACILANLAR.values():
        for kimlik in (bas, kanit):
            aranan = f"testID={{`{kimlik[:-1]}${{" if kimlik.endswith("*") else f'testID="{kimlik}"'
            assert aranan in kaynak, kimlik
    acik, tiklanan, beklenen = set(), [], []
    var = {"menu-dashboard", "menu-gecmis", "gecmis-sekme-yapayZeka", "ai-secim-kipi"}

    def js(betik: str):
        kimlik, _, bas = re.search(r'\(("[^"]+")((?:, (?:true|false))?)\)$', betik).group(0)[1:-1].partition(", ")
        kimlik = kimlik.strip('"')
        if bas != "false":
            tiklanan.append(kimlik)
        if kimlik == "ai-secim-kipi" and acilir:
            acik.add("ai-secim-cubugu")
        return kimlik in var | acik

    acilir = True
    assert et.menuye_git(js, "gecmis/yapayZeka+sec", bekle=beklenen.append) is True
    assert tiklanan == ["menu-dashboard", "menu-gecmis", "gecmis-sekme-yapayZeka", "ai-secim-kipi"]
    assert beklenen == [0.6, 0.6, 2.5, 0.6]
    acik.clear()
    acilir = False
    assert et.menuye_git(js, "gecmis/yapayZeka+sec", bekle=beklenen.append) is False, (
        "açılmayan görünüm ölçülmüş sayıldı"
    )
    var.discard("ai-secim-kipi")  # kayıt yok → "Seç" düğmesi çizilmez
    assert et.menuye_git(js, "gecmis/yapayZeka+sec", bekle=beklenen.append) is False
    var.discard("menu-gecmis")
    assert et.menuye_git(js, "gecmis/yapayZeka+sec", bekle=beklenen.append) is False
    var.discard("menu-dashboard")
    assert et.menuye_git(js, "gecmis+sec", bekle=beklenen.append) is False
    assert et._gezinme("gecmis+satirMenusu") == "[data-testid=menu-gecmis] › [data-testid=gecmis-diger-*]"
    # Önek kimliği GERÇEK seçicide: ilk satır; tam kimlik önek sayılmaz
    assert "[data-testid^=" in et.TIK_ONEK and "endsWith('*')" in et.TIK_ONEK


def test_KRITIK_gezinme_kimligi_bulunamazsa_2_sahte_bos_olcu_yok(tmp_path, capsys):
    olc = tmp_path / "olcum.json"
    olc.write_text(json.dumps([_olc(tik=False), _olc(ekran="kpi")]), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(tmp_path / "t.json")]) == 2
    assert "gezinme kimliği bulunamadı" in capsys.readouterr().out


def test_KRITIK_INCA4_olculemeyen_kol_cikis_2_sessiz_yesil_YOK(tmp_path, capsys):
    """INC-A-4 (A-G5K-3): tarayıcıdaki ölçü betiği istisna atınca `js()` None döner. Eskiden `js(OLC) or {}` boş ölçü = "temiz",
    `son=None` = "ACİL DURDUR örtmüyor" sayılıyor, kapı 0 veriyordu. GERÇEK: taban ilk dolumunda (22-12) KPI ekranı 5 boyutta `son: null`
    (react-native-chart-kit eksen yazıları SVG `<text>` — innerText yok) — sayfa sonu ölçüsü sessizce düşmüştü. Artık çıkış 2 ve taban yazılmaz."""
    olc = tmp_path / "olcum.json"
    taban = tmp_path / "taban.json"
    kpi = [_olc(ekran="kpi", boyut=b, son=None) for b in ("tablet", "tablet-yan", "dizustu", "fullhd", "buyuk")]
    olc.write_text(json.dumps([_olc(), *kpi]), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban)]) == 2
    cikti = capsys.readouterr().out
    assert "ölçülemedi" in cikti and "kpi|tablet" in cikti and "kpi|buyuk" in cikti and "SON" in cikti, cikti
    assert et.main(["--olcum", str(olc), "--taban", str(taban), "--taban-yaz"]) == 2
    assert not taban.exists(), "eksik ölçüyle taban YAZILMAZ (boşluk tabana kilitlenirdi)"
    capsys.readouterr()
    # OLC istisnası: tara() `js(OLC) or {}` + ekran / boyut / tik / son → ölçü alanı (W) YOK
    bos_olc = {"ekran": "sensors", "boyut": "telefon", "tik": True, "son": {"kaydir": False}}
    olc.write_text(json.dumps([bos_olc]), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban)]) == 2
    assert "sensors|telefon" in capsys.readouterr().out
    # SON sözleşmesi bozuk (kaydir alanı yok) da ölçülemedi sayılır
    olc.write_text(json.dumps([_olc(son={})]), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban)]) == 2
    # KARŞIT: kaydırılan kap yok ({kaydir: false}) GEÇERLİ ölçüdür; tam ölçü + boş taban → 0
    olc.write_text(
        json.dumps([_olc(), _olc(ekran="kpi", son={"kaydir": True, "sonYazi": "x", "orten": False})]), encoding="utf-8"
    )
    assert et.main(["--olcum", str(olc), "--taban", str(taban)]) == 0
    assert et.olcum_eksigi(_olc()) is None
    assert et.olcum_eksigi(_olc(son=None)) and et.olcum_eksigi(bos_olc)


def test_INCA4_dikey_kirpik_anahtari_da_piksel_sayisindan_arinir():
    """INC-A-4 (A-PLT-4): dikey kırpılan (line-clamp) yazı `ad (clientHeight/scrollHeight)` biçiminde gelir — yatay kesikle AYNI anahtar."""
    assert et.bulgular(_olc(kesik=["Hazır ayar (literatür) (36/144)"])) == [
        "control|telefon|kesik|Hazır ayar (literatür)"
    ]


def test_KRITIK_INCA4_olcu_betiginin_jest_testi_frontend_suzgecinde():
    """OLC / SON betiklerinin DAVRANIŞ testi jest'te (`screenScan.INCA4.measureScript.web.test.ts`, jsdom) ve betiği depodaki .py'den
    okur → yalnız `tools/ci/screen_scan.py` değişince de frontend işi KOŞMALI (süzgeç = sözleşme `yollar`, GI3 · GB-C3)."""
    import yaml

    f = "tools/ci/screen_scan.py"
    jest_testi = KOK / "frontend/ui/src/components/ui/__tests__/screenScan.INCA4.measureScript.web.test.ts"
    assert jest_testi.exists() and f in jest_testi.read_text(encoding="utf-8")
    soz = json.loads((KOK / "tools/ci/ci_contract.json").read_text(encoding="utf-8"))
    assert f in next(g["yollar"] for g in soz["kosulluysa_gerekli"] if g["dosya"] == "frontend.yml")
    d = yaml.safe_load((KOK / ".github/workflows/frontend.yml").read_text(encoding="utf-8"))
    tetik = d.get("on") or d.get(True)
    assert f in tetik["push"]["paths"] and f in tetik["pull_request"]["paths"]


def test_KRITIK_Y578_genis_ekranda_hekim_cipi_baslikta_ihlal_tabana_YAZILMAZ(tmp_path, capsys):
    """Y578 (sahip 22-12): geniş ekranda (tablet ve üstü) yalnız-e-posta hekim çipi BAŞLIKTA — hekim penceresi 1 dokunuş (Y556). Telefon /
    yan telefonda profil menüsünde (SHP-13 a). İhlal bir sahip kararı ihlalidir: tabana yazılmaz, tabanda olsa da YENİ sayılır."""
    assert et.GENIS_BOYUTLAR == ("tablet", "tablet-yan", "dizustu", "fullhd", "buyuk")
    assert set(et.GENIS_BOYUTLAR) | {"telefon", "telefon-yan"} == {b[0] for b in et.BOYUTLAR}
    yok = {"baslik": True, "cip": False}
    assert et.bulgular(_olc(boyut="dizustu", hekim=yok)) == ["control|dizustu|hekim-iki-dokunus"]
    assert et.bulgular(_olc(boyut="tablet", hekim=yok)) == ["control|tablet|hekim-iki-dokunus"]
    assert (
        et.bulgular(_olc(boyut="telefon", hekim=yok)) == [] and et.bulgular(_olc(boyut="telefon-yan", hekim=yok)) == []
    )
    assert et.bulgular(_olc(boyut="fullhd")) == []  # KARŞIT: çip başlıkta → bulgu yok
    olc = tmp_path / "olcum.json"
    taban = tmp_path / "taban.json"
    olc.write_text(json.dumps([_olc(boyut="dizustu", hekim=yok, kesik=["Başlık (1/2)"])]), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban), "--taban-yaz"]) == 1
    assert json.loads(taban.read_text(encoding="utf-8"))["bulgular"] == ["control|dizustu|kesik|Başlık"]
    assert "tabana yazılmaz — Y578): control|dizustu|hekim-iki-dokunus" in capsys.readouterr().out
    taban.write_text(
        json.dumps({"bulgular": ["control|dizustu|hekim-iki-dokunus", "control|dizustu|kesik|Başlık"]}),
        encoding="utf-8",
    )
    assert et.main(["--olcum", str(olc), "--taban", str(taban)]) == 1  # tabanda olsa da YENİ
    assert "YENİ: control|dizustu|hekim-iki-dokunus" in capsys.readouterr().out
    # ÖLÇÜLEMEDİ: geniş boyutta HEKIM ölçüsü yok / başlık bulunamadı → 2 (sessiz yeşil yok); telefonda gerekmez
    for bozuk in (None, {}, {"baslik": False, "cip": False}):
        assert et.olcum_eksigi(_olc(boyut="buyuk", hekim=bozuk)) == "HEKIM (Y578 hekim çipi başlıkta mı)"
    assert et.olcum_eksigi(_olc(boyut="telefon", hekim=None)) is None
    olc.write_text(json.dumps([_olc(boyut="tablet-yan", hekim=None)]), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban)]) == 2
    assert "HEKIM" in capsys.readouterr().out
    assert "hekim=js(HEKIM)" in (KOK / "tools/ci/screen_scan.py").read_text(
        encoding="utf-8"
    )  # tarayıcı kolu ölçüyü ALIR


def _bosta(boyut="telefon", **k):
    return _olc(ekran="dashboard/ayrinti", boyut=boyut, **{"kartlar": {"is": 1, "olcu": 3, "binen": []}, **k})


def test_KRITIK_INCA79_bosta_ayrinti_acik_kart_kesisimi_KIRMIZI_tabana_YAZILMAZ(tmp_path, capsys):
    """INC-A-79 (Y743, telefon kontrolü): veteriner Ana Ekran'ında "Ayrıntı" açılınca ölçü kartları iş kartlarının üstüne biniyordu; asıl
    tarama seans SÜRERKEN koşar (iş kartları çizilmez) → hata görünmedi. `--bosta` adımı 360 + 412'de iki kart kutusu kesişirse KIRMIZI."""
    assert et.BOSTA_EKRANLAR == ["dashboard/ayrinti"] and not set(et.BOSTA_EKRANLAR) & set(et.EKRANLAR)
    assert et.BOSTA_BOYUTLAR == [("telefon", 360, 800), ("telefon-genis", 412, 915)]
    assert et._alt_kimlik("dashboard", "ayrinti") == "ana-ayrinti"
    ui = KOK / "frontend/ui/src"
    for dosya, kimlik in (
        ("screens/DashboardScreen.tsx", "ana-ekran"),
        ("components/domain/HomeHero.tsx", "ana-ayrinti"),
        ("components/domain/HomeHero.tsx", "ana-yeni-seans"),
        ("components/domain/CoilTable.tsx", "coil-table"),
    ):
        assert f'"{kimlik}"' in (ui / dosya).read_text(encoding="utf-8"), f"{dosya} {kimlik} kimliğini taşımıyor"
    assert "ana-ekran" in et.KARTLAR and "ana-yeni-" in et.KARTLAR and "coil-table" in et.KARTLAR
    binen = {"is": 1, "olcu": 3, "binen": ["Son hastalar ⨯ AKTİF FREKANS"]}
    olc, taban = tmp_path / "olcum.json", tmp_path / "taban.json"
    anahtar = "dashboard/ayrinti|telefon-genis|kart-binen|Son hastalar ⨯ AKTİF FREKANS"
    taban.write_text(json.dumps({"bulgular": [anahtar, "kpi|tablet|tasma"]}), encoding="utf-8")
    olc.write_text(json.dumps([_bosta(), _bosta("telefon-genis", kartlar=binen)]), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban), "--bosta"]) == 1  # tabanda olsa da YENİ
    cikti = capsys.readouterr().out
    assert f"YENİ: {anahtar}" in cikti and "düzelmiş 0" in cikti, cikti  # ölçülmeyen görünümler "düzelmiş" görünmez
    # KARŞIT: kesişim yok → 0; öteki türler asıl taramanın işi (bu adımın tabanı yok)
    temiz = [
        _bosta(),
        _bosta("telefon-genis", kesik=["uygulanan — (66/76)"], binen=["▶ Yeni seans ⨯ Hastalar"], tasma=9),
    ]
    olc.write_text(json.dumps(temiz), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban), "--bosta"]) == 0
    # tabana yazma yolu asıl tabanı SİLEMEZ
    onceki = taban.read_text(encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(taban), "--bosta", "--taban-yaz"]) == 2
    assert taban.read_text(encoding="utf-8") == onceki
    olc.write_text(json.dumps([_bosta(kartlar=binen)]), encoding="utf-8")
    capsys.readouterr()
    assert et.main(["--olcum", str(olc), "--taban", str(tmp_path / "t2.json"), "--taban-yaz"]) == 1
    assert "tabana yazılmaz — INC-A-79): dashboard/ayrinti|telefon|kart-binen" in capsys.readouterr().out
    assert json.loads((tmp_path / "t2.json").read_text(encoding="utf-8"))["bulgular"] == []


def test_KRITIK_INCA79_is_ya_da_olcu_karti_cizilmemisse_2_sessiz_yesil_YOK(tmp_path, capsys):
    """Seans sürerken iş kartları, "Ayrıntı" kapalıyken ölçü kartları çizilmez → kesişim 0 "temiz" DEĞİL, ölçülemedi."""
    for bozuk in (None, {}, {"is": 0, "olcu": 3, "binen": []}, {"is": 1, "olcu": 0, "binen": []}):
        eksik = et.olcum_eksigi(_bosta(kartlar=bozuk))
        assert eksik and eksik.startswith("KARTLAR"), (bozuk, eksik)
    assert et.olcum_eksigi(_bosta()) is None
    assert et.olcum_eksigi(_olc(ekran="dashboard")) is None  # KARŞIT: asıl taramada aranmaz
    olc = tmp_path / "olcum.json"
    olc.write_text(json.dumps([_bosta(kartlar={"is": 0, "olcu": 3, "binen": []})]), encoding="utf-8")
    assert et.main(["--olcum", str(olc), "--taban", str(tmp_path / "t.json"), "--bosta"]) == 2
    assert "seans sürüyor ya da Ayrıntı kapalı" in capsys.readouterr().out
    kaynak = (KOK / "tools/ci/screen_scan.py").read_text(encoding="utf-8")
    assert bicimsiz('o["kartlar"] = js(KARTLAR)') in bicimsiz(kaynak)  # tarayıcı kolu ölçüyü ALIR


def test_kullanim_hatasi_ve_kuru(capsys):
    assert et.main([]) == 2
    assert et.main(["--kuru", "--ekranlar", "dashboard"]) == 0
    assert "menu-dashboard" in capsys.readouterr().out
    assert et.main(["--kuru", "--bosta"]) == 0
    cikti = capsys.readouterr().out
    assert "[data-testid=menu-dashboard] › [data-testid=ana-ayrinti] × telefon 360×800, telefon-genis 412×915" in cikti
    assert "menu-control" not in cikti


def test_depo_tabani_gecerli_ve_aciklamali():
    d = json.loads((KOK / "tools/ci/screen_scan_base.json").read_text(encoding="utf-8"))
    assert "aciklama" in d and isinstance(d["bulgular"], list)
    assert et.taban_oku(KOK / "tools/ci/screen_scan_base.json") == d["bulgular"]
    assert et.taban_oku(KOK / "tools/ci/YOK_ekran_taramasi.json") == []


#: DA-45 (R4a19-TD-1): bilinen bulgu sayısı YALNIZ iner. Artıyorsa sınır burada, gerekçesi (karar numarasıyla) `aciklama`da yazılır.
TABAN_SINIRI = 0


def test_KRITIK_taban_buyuyemez_artis_gerekcesi_karar_numarasi_tasir():
    d = json.loads((KOK / "tools/ci/screen_scan_base.json").read_text(encoding="utf-8"))
    assert len(d["bulgular"]) == len(set(d["bulgular"])) <= TABAN_SINIRI
    gecisler = [
        (int(m[1]), int(m[2]), y)
        for y in d["aciklama"].split("YENİLEME ")[1:]
        if (m := re.search(r"\b(\d+) → (\d+)\b", y))
    ]
    assert [g[:2] for g in gecisler][-1][1] == len(d["bulgular"]), (
        "son yenilemenin sayısı taban dosyasındaki sayı değil"
    )
    for onceki, sonraki, yenileme in gecisler:
        if sonraki > onceki:
            assert re.search(r"istisna.{0,160}(Y\d{3}|INC-[A-E]-\d+)", yenileme), yenileme[:80]


# ── SHP-13 KAPI · CI kolu (K1, koordinatör 22-12): frontend-ci uygulamanın GERÇEK web dışa aktarımını tarayıcıda ölçer ──────────────
# `screen_scan.py` 10 ekranı gerçek backend + sahte kartla (kum243) ölçer — CI'da backend yok. CI'da backend'siz açılan ekranlar
# (giriş + kayıt) `responsive_gate.py --hedef pf` ile 8 görünüm alanında ölçülür: yatay taşma · dokunma hedefi · kritik düğme görünür.


def _frontend_adimlari() -> list[dict]:
    import yaml

    return yaml.safe_load((KOK / ".github/workflows/frontend.yml").read_text(encoding="utf-8"))["jobs"]["test"]["steps"]


def _sira(adimlar: list[dict], kosul, ad: str) -> int:
    i = next((i for i, a in enumerate(adimlar) if kosul(a)), None)
    assert i is not None, f"frontend.yml `test` işinde adım YOK: {ad}"
    return i


def test_KRITIK_frontend_isi_pf_gorunum_kapisini_dis_aktarimdan_sonra_ZORUNLU_kosar():
    adimlar = _frontend_adimlari()
    i_disa = _sira(adimlar, lambda a: "npm run export:web" in str(a.get("run", "")), "web dışa aktarımı")
    i_tar = _sira(adimlar, lambda a: "setup-chrome" in str(a.get("uses", "")), "tarayıcı kurulumu")
    i_kapi = _sira(adimlar, lambda a: "tools/ci/responsive_gate.py" in str(a.get("run", "")), "uygulama görünüm kapısı")
    kapi, tar = adimlar[i_kapi], adimlar[i_tar]
    assert i_disa < i_kapi and i_tar < i_kapi, (
        "ölçü dışa aktarımdan ve tarayıcı kurulumundan ÖNCE koşamaz (boş dist → sahte yeşil)"
    )
    assert "working-directory" not in adimlar[i_disa], "dışa aktarım frontend/ui'de (iş varsayılanı) koşmalı"
    komut = f" {' '.join(str(kapi['run']).split())} "
    assert " --hedef pf " in komut and " --pf-dist frontend/ui/dist " in komut, komut
    assert " --zorunlu " in komut, "tarayıcı / dist yoksa kapı ATLANMAZ (zorunlu kipte 2 → kırmızı)"
    assert kapi.get("working-directory") == "."
    kimlik = tar.get("id")
    assert kimlik and kapi.get("env", {}).get("PEMF_TARAYICI") == "${{ steps.%s.outputs.chrome-path }}" % kimlik, (
        "kurulan Chrome açıkça verilmeli — runner'daki Edge CDP portunu açamıyor (site.yml 2026-09-18 dersi)"
    )
    for a in (kapi, tar):
        assert not a.get("continue-on-error") and "if" not in a, f"kapı yumuşatılamaz: {a.get('name')}"
    assert "||" not in komut, "kapının çıkış kodu yutulamaz"


def test_KRITIK_gorunum_kapisinin_okudugu_TABAN_da_suzgecte_ve_sozlesmede():
    """GI3 · GB-C3 kapısı yalnız `run:` metnindeki dosyaları görür; `responsive_gate.py` tabanı (baseline) DOLAYLI okur → burada kilitli."""
    import yaml

    soz = json.loads((KOK / "tools/ci/ci_contract.json").read_text(encoding="utf-8"))
    yollar = next(g["yollar"] for g in soz["kosulluysa_gerekli"] if g["dosya"] == "frontend.yml")
    d = yaml.safe_load((KOK / ".github/workflows/frontend.yml").read_text(encoding="utf-8"))
    tetik = d.get("on") or d.get(True)
    for f in ("tools/ci/responsive_gate.py", "tools/ci/responsive_gate_baseline.json"):
        assert f in yollar, f"sözleşme (frontend.yml yollar) {f} içermiyor"
        assert f in tetik["push"]["paths"] and f in tetik["pull_request"]["paths"], (
            f"frontend.yml süzgeci {f} içermiyor"
        )
