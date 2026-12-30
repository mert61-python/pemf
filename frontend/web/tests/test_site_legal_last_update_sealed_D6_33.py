# -*- coding: utf-8 -*-
"""D6.33 (B-7.21) — yasal sayfaların "Son güncelleme" tarihi YAYINLANAN metnin son değişikliğiyle AYNI (içerik mührü).

🔴 ÖLÇÜLEN (HEAD ebf1c3fe): yedi yasal sayfa (`frontend/web/src/pages/Legal.tsx:603` `t('yasal.kabuk.sonGuncelleme', { tarih: COMPANY.updated })`)
"Son güncelleme: 7 Ağustos 2026" diyordu (`config.ts:48` → `content.json` `sirket.guncelleme`). Oysa bağlayıcı Türkçe metin o tarihten sonra
değişti: 2026-08-22 iletişim e-postası (COMPANY.email), 2026-10-10 KVKK metni (`92e86e6c` D2.54 anonimleştirme onayı, `bc4469fb` D2.55 maskeleme
onayının süreye bağlılığı — `git show bc4469fb -- apps/web/src/pages/Legal.tsx`). 2026-10-21 i18n göçü (`f69b529e`) metni TR BAYT BAYT aynı taşıdı;
2026-10-22 `52a71d68` yalnız İNGİLİZCE çeviriyi düzeltti (bağlayıcı metin Türkçedir). → Bağlayıcı metnin son değişikliği 10 Ekim 2026.
2026-12-24 INC-D-64 (sahip onayı Y700): KVKK metninde yalnız menü yolu düzeltildi → son değişiklik 24 Aralık 2026.
2026-12-27 WS1 (sahip kararı Y767 madde 5): çerez politikasından YALNIZ analitik çerez cümlesi çıktı (sitede analitik çerez yok) → 27 Aralık 2026.
2026-12-30 WS2 (sahip kararı Y771): KVKK metninde adların saklama cümlesi tek cümleye indi → 30 Aralık 2026.
2026-12-30 WS3 (Y799, Y771'in devamı): Kullanım Şartları'nda "Akıllı teşhis" yerine "Yapay zekâ ile ön değerlendirme" → tarih aynı gün.
2026-12-30 (sahip kararı Y801): Mesafeli Satış Sözleşmesi ve Ön Bilgilendirme Formu'nda "analiz/teşhis modülleri" yerine "ön değerlendirme ve analiz modülleri" → tarih aynı gün.
2026-12-30 (sahip kararları Y811 ve Y813): KVKK 6, Gizlilik 6 ve Kullanım Şartları'na hesap silmenin cümleleri, Gizlilik'e internetsiz açılış için saklanan
değerin cümlesi eklendi (eski cümleler değişmedi) → tarih aynı gün.

ÖLÇÜT (git geçmişine BAĞIMLI DEĞİL — CI `actions/checkout` fetch-depth=1, orkestratör notu C2b): yayınlanan TR yasal içeriğin ÖZETİ (SHA-256:
`legal.json` TR — sayfa kabuğu hariç · yasal belge başlıkları · COMPANY satıcı kimliği) bu dosyadaki MÜHÜRLE eşit olmalı ve ekrandaki tarih mührün
tarihine eşit olmalı. Metin değişip tarih / mühür değişmezse KIRMIZI. Geçmiş kolu (mührün kaynak commit'i gerçekten o gün yasal metni değiştirdi mi)
yalnız geçmiş varken koşar; geçmiş yoksa varsayılan kipte ATLAR, `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de DÜŞER.

YASAL METİN DEĞİŞİNCE: (1) `icerik.sirket.guncelleme` TR + EN'i değişikliğin gününe getirin, (2) aşağıdaki `MUHUR`un `ozet`ini (kırmızı iletisindeki
değer), tarihlerini ve `kaynak_commit`ini yenileyin. Yalnız biçim / kod değişikliği (metin aynı) özeti DEĞİŞTİRMEZ.
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
from pathlib import Path

from pemf_testkit import kok

KOK = kok()

from pemf_testkit import cross as capraz  # noqa: E402

MUHUR = {
    "ozet": "999efe3980761cadf5450c76b7398c52cf5fd069f7e818a59fb3ce63619a4203",
    "tarih_tr": "30 Aralık 2026",
    "tarih_en": "December 30, 2026",
    "tarih_iso": "2026-12-30",
    #: Bağlayıcı TR metni son değiştiren commit (internetsiz açılış için saklanan değer, Y813) — geçmiş kolu bunu doğrular. Dal yeniden tabanlanırsa kimlik değişir → yenileyin.
    "kaynak_commit": "939d65f9",
}

_WEB = KOK / "frontend" / "web"
_YASAL_DOSYALARI = ("frontend/web/src/pages/Legal.tsx", "frontend/web/src/i18n/tr/legal.json")
#: C12 ve C6 (istem 145 / 91) taşımalarından ÖNCEKİ commit'lerdeki yerleri: `git log` / `git show` geçmişi eski adla tutar.
_YASAL_C6 = ("frontend/web/src/pages/Legal.tsx", "frontend/web/src/i18n/tr/yasal.json")
_YASAL_ESKI = (_YASAL_C6[1], *(y.replace("frontend/", "apps/", 1) for y in _YASAL_C6))


def _json(rel: str) -> dict:
    return json.loads((KOK / rel).read_text(encoding="utf-8"))


def _company_kimligi(config_src: str) -> dict[str, str]:
    """`config.ts` COMPANY bloğunun DEĞİŞMEZ alanları (`updated` getter'ı hariç) — satıcı kimliği yasal metnin parçasıdır."""
    m = re.search(r"export const COMPANY = \{(.*?)\n\} as const", config_src, re.S)
    assert m, "config.ts'de COMPANY bloğu bulunamadı — mühür kapısı bayat"
    alanlar = {}
    for k, v in re.findall(r"^\s{2}(\w+):\s*('(?:[^'\\]|\\.)*'|\d+)\s*,", m.group(1), re.M):
        alanlar[k] = v.strip("'")
    assert {"legalName", "address", "taxNo", "mersis", "email", "withdrawalDays"} <= alanlar.keys(), (
        f"COMPANY alanları okunamadı: {sorted(alanlar)}"
    )
    return alanlar


def yasal_icerik_ozeti(kok: Path = KOK) -> str:
    """Yayınlanan TÜRKÇE yasal içeriğin özeti: belgeler (`legal.json` TR, `kabuk` hariç) + belge başlıkları + satıcı kimliği."""
    yasal = json.loads((kok / "frontend/web/src/i18n/tr/legal.json").read_text(encoding="utf-8"))
    yasal.pop("kabuk", None)
    icerik = json.loads((kok / "frontend/web/src/i18n/tr/content.json").read_text(encoding="utf-8"))
    hesap = json.loads((kok / "frontend/web/src/i18n/tr/account.json").read_text(encoding="utf-8"))
    basliklar = {
        **icerik["yasal"],
        "kvkk": hesap["kayit"]["kvkk"],
        "gizlilik": hesap["kayit"]["gizlilik"],
        "kullanimSartlari": hesap["kayit"]["kullanimSartlari"],
    }
    company = _company_kimligi((kok / "frontend/web/src/config.ts").read_text(encoding="utf-8"))
    govde = json.dumps(
        {"belgeler": yasal, "basliklar": basliklar, "satici": company}, ensure_ascii=False, sort_keys=True
    )
    return hashlib.sha256(govde.encode("utf-8")).hexdigest()


def test_KRITIK_yasal_metin_DEGISTIYSE_son_guncelleme_ve_muhur_DEGISIR():
    ozet = yasal_icerik_ozeti()
    gorunen = _json("frontend/web/src/i18n/tr/content.json")["sirket"]["guncelleme"]
    assert ozet == MUHUR["ozet"], (
        "Yayınlanan Türkçe yasal içerik MÜHÜRLENDİĞİ hâlden farklı (legal.json TR / belge başlıkları / COMPANY satıcı kimliği) ama yasal sayfalar "
        f"'Son güncelleme: {gorunen}' diyor. `icerik.sirket.guncelleme` TR + EN'i değişikliğin gününe getirin ve bu dosyadaki MUHUR'u "
        f"yenileyin: ozet={ozet!r}, tarih_tr / tarih_en / tarih_iso / kaynak_commit."
    )


def test_KRITIK_ekrandaki_tarih_MUHUR_tarihi():
    tr = _json("frontend/web/src/i18n/tr/content.json")["sirket"]["guncelleme"]
    en = _json("frontend/web/src/i18n/en/content.json")["sirket"]["guncelleme"]
    assert tr == MUHUR["tarih_tr"], (
        f"yasal sayfalar 'Son güncelleme: {tr}' diyor; mühür {MUHUR['tarih_tr']} (bağlayıcı metnin son değişikliği)"
    )
    assert en == MUHUR["tarih_en"], f"EN 'Last updated: {en}' ↔ mühür {MUHUR['tarih_en']} (aynı gün, iki dil)"


def test_KRITIK_COMPANY_updated_KATALOGDAN():
    """Tarih TEK yerde: COMPANY.updated kataloğu okur (sabit tarih yazılırsa mühür kolu atlanırdı)."""
    src = (_WEB / "src" / "config.ts").read_text(encoding="utf-8")
    assert re.search(r"get updated\(\)\s*\{\s*return i18n\.t\('icerik\.sirket\.guncelleme'\)\s*\}", src), (
        "COMPANY.updated katalogdan okunmuyor"
    )


def _git(*arg: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["git", *arg], cwd=KOK, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60
    )


def _yalniz_tasima(commit: str, yollar: tuple[str, ...]) -> bool:
    """Commit bu dosyaları yalnız BAYT-EŞİT taşıdı mı (`R100`)? İçeriği değişen taşıma (`R0xx` / `M` / `A`) sayılmaz."""
    durum = _git("show", "-M", "--name-status", "--format=", commit, "--", *yollar).stdout.split("\n")
    durum = [s.split("\t")[0] for s in durum if s.strip()]
    return bool(durum) and set(durum) == {"R100"}


def _yorumsuz(kaynak: str) -> str:
    return re.sub(r"/\*.*?\*/", "", kaynak, flags=re.S)


def _yalniz_yorum(commit: str, yollar: tuple[str, ...]) -> bool:
    """Commit bu dosyalarda yalnız `/* … */` yorumunu mu değiştirdi? (C8: yorumdaki backend dosya yolu; ekrandaki metin aynı) Bayt-eşit
    taşınan dosya (`R100`) sayılır (C12: `yasal.json` → `legal.json` ile Legal.tsx yorumu aynı commit'te)."""
    durum = _git("show", "-M", "--name-status", "--format=", commit, "--", *yollar).stdout.split("\n")
    satirlar = [s.split("\t") for s in durum if s.strip()]
    if not satirlar or any(s[0] not in ("M", "R100") for s in satirlar):
        return False
    return all(
        _yorumsuz(_git("show", f"{commit}^:{yol}").stdout) == _yorumsuz(_git("show", f"{commit}:{yol}").stdout)
        for durum_, yol, *_yeni in satirlar
        if durum_ == "M"
    )


def _ebeveynden_gelir(birlesik: str, ebeveynler: list[str]) -> bool:
    return _yorumsuz(birlesik) in {_yorumsuz(e) for e in ebeveynler}


def _yeni_metin_getirmeyen_birlestirme(commit: str, yollar: tuple[str, ...]) -> bool:
    """Birleştirme commit'i her yasal dosyayı ebeveynlerinden BİRİNDEN mi alıyor (yalnız yorum farkıyla)? Metin iki dalın hiçbirinde
    olmayan bir hâle geldiyse False. Dallardaki değişikliklerin kendisi `git log`da ayrı commit olarak denetlenir."""
    ebeveyn = _git("show", "-s", "--format=%P", commit).stdout.split()
    if len(ebeveyn) < 2:
        return False
    var = {e: set(_git("ls-tree", "-r", "--name-only", e, "--", *yollar).stdout.split()) for e in (commit, *ebeveyn)}
    return bool(var[commit]) and all(
        _ebeveynden_gelir(
            _git("show", f"{commit}:{yol}").stdout,
            [_git("show", f"{e}:{y}").stdout for e in ebeveyn for y in var[e] if Path(y).suffix == Path(yol).suffix],
        )
        for yol in var[commit]
    )


def test_KARSIT_KANIT_birlestirme_ebeveynde_OLMAYAN_metni_GECIRMEZ():
    a, b = "<p>eski</p>", "/* yol: servers/x */<p>yeni</p>"
    assert _ebeveynden_gelir("/* yol: network/x */<p>yeni</p>", [a, b])
    assert not _ebeveynden_gelir("<p>yeni ve eklenmiş cümle</p>", [a, b])


def test_GECMIS_muhur_kaynak_commiti_O_GUN_yasal_metni_degistirdi():
    """Geçmiş varken: mührün kaynak commit'i tarihle AYNI gün ve yasal metin dosyasına dokunuyor; ondan SONRA bağlayıcı TR metni değiştiren
    commit'ler yalnız bilinen BAYT-EŞİT göç (`f69b529e`, i18n — TR görünüm aynı) olabilir."""
    if _git("cat-file", "-e", f"{MUHUR['kaynak_commit']}^{{commit}}").returncode != 0:
        capraz.atla(
            f"git geçmişinde {MUHUR['kaynak_commit']} yok (sığ klon / CI fetch-depth=1) — mühür geçmiş kolu koşamaz"
        )
    # Yazar günü (%as): metnin değiştiği gündür; yeniden tabanlama / cherry-pick yalnız commit gününü (%cs) değiştirir.
    gun = _git("show", "-s", "--format=%as", MUHUR["kaynak_commit"]).stdout.strip()
    assert gun == MUHUR["tarih_iso"], f"mührün kaynak commit'i {gun} tarihli, mühür {MUHUR['tarih_iso']}"
    dokunan = _git("show", "--name-only", "--format=", MUHUR["kaynak_commit"]).stdout.split()
    yollar = (*_YASAL_DOSYALARI, *_YASAL_ESKI)
    assert any(d in yollar for d in dokunan), f"kaynak commit yasal metne dokunmuyor: {dokunan}"
    sonra = _git("log", "--format=%h", f"{MUHUR['kaynak_commit']}..HEAD", "--", *yollar).stdout.split()
    assert not _yalniz_tasima(MUHUR["kaynak_commit"], yollar), "ölçücü kör: metni DEĞİŞTİREN commit taşıma sayılıyor"
    assert not _yalniz_yorum(MUHUR["kaynak_commit"], yollar), "ölçücü kör: metni DEĞİŞTİREN commit yorum sayılıyor"
    assert not _yeni_metin_getirmeyen_birlestirme(MUHUR["kaynak_commit"], yollar), "ölçücü kör: düz commit birleştirme"
    bilinmeyen = [
        h
        for h in sonra
        if not "f69b529e".startswith(h[:7])
        and not _yalniz_tasima(h, yollar)
        and not _yalniz_yorum(h, yollar)
        and not _yeni_metin_getirmeyen_birlestirme(h, yollar)
    ]
    assert not bilinmeyen, (
        f"mühürden SONRA TR yasal metin dosyasına dokunan commit(ler): {bilinmeyen} — metin değiştiyse tarih + mühür yenilenmeli "
        "(yalnız biçim değiştiyse mührün kaynak commit'ini değil bu listeyi gerekçeyle genişletin)"
    )


def test_KARSIT_KANIT_ozet_METNE_duyarli_bicime_duyarsiz(tmp_path):
    """Özet bir cümle eklenince DEĞİŞİR; JSON girinti / anahtar sırası değişince DEĞİŞMEZ."""
    for rel in (
        "frontend/web/src/i18n/tr/legal.json",
        "frontend/web/src/i18n/tr/content.json",
        "frontend/web/src/i18n/tr/account.json",
        "frontend/web/src/config.ts",
    ):
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / rel).write_bytes((KOK / rel).read_bytes())
    asil = yasal_icerik_ozeti(tmp_path)
    yol = tmp_path / "frontend/web/src/i18n/tr/legal.json"
    veri = json.loads(yol.read_text(encoding="utf-8"))
    yol.write_text(json.dumps(dict(reversed(list(veri.items()))), ensure_ascii=False, indent=4), encoding="utf-8")
    assert yasal_icerik_ozeti(tmp_path) == asil, (
        "özet yalnız biçim değişikliğine (girinti / anahtar sırası) duyarlı olmamalı"
    )
    veri["kvkk"]["01"] = veri["kvkk"]["01"] + " Ek cümle."
    yol.write_text(json.dumps(veri, ensure_ascii=False), encoding="utf-8")
    assert yasal_icerik_ozeti(tmp_path) != asil, "özet metne eklenen cümleyi GÖRMÜYOR"
    veri["kabuk"]["sonGuncelleme"] = "Değişti: {{tarih}}"
    veri["kvkk"]["01"] = veri["kvkk"]["01"].removesuffix(" Ek cümle.")
    yol.write_text(json.dumps(veri, ensure_ascii=False), encoding="utf-8")
    assert yasal_icerik_ozeti(tmp_path) == asil, "sayfa kabuğu (`kabuk`) yasal metin sayılmamalı"
