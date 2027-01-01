# -*- coding: utf-8 -*-
"""DS-16 / DS-17: belgeler ekranda olan adı ve bugünkü durumu yazar — saha listesi, 2.4.3 notundaki "telefon", README'nin dal anlatımı."""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import i18n_helper as iy
from pemf_testkit import kok

ROOT = kok()


def _read(path: str) -> str:
    return (ROOT / path).read_text(encoding="utf-8")


def _row(text: str, number: str) -> str:
    return next(line for line in text.splitlines() if line.startswith(f"| {number} |"))


def test_field_checklist_uses_the_labels_on_screen():
    md, html = _read("docs/FIELD-TEST-LIST.md"), _read("docs/field-test-list.html")
    hotspot = iy.katalog("arayuz")["ayarlar.sistemDurumu.kablosuzBaglanti"]
    internet = iy.katalog("arayuz")["ayarlar.sistemDurumu.internetBaglantisi"]
    details = iy.katalog("arayuz")["ana.cihaz.ayrintiGoster"]
    assert f'"{details}" altındaki "{internet}"' in _row(md, "3.10") and "uzaktan erişim kapalı" not in md + html
    band = iy.katalog("arayuz")["bant.surumFarki.baslik"].split(":")[0]
    launcher = iy.katalog("launcher")
    assert f'"{hotspot}"' in _row(md, "3.16") and "Kablosuz Bağlantı" not in md
    assert f'"{iy.katalog("sunucu")["seans.durum.aborted_due_to_power"]}"' in _row(md, "1.3")
    export = iy.katalog("arayuz")["seans.gecmis.disaAktar"]
    assert all(f'"{export}" menüsünde' in _row(md, number) for number in ("4.16", "4.17"))
    row = _row(md, "8.7")
    assert "donduruldu" not in md + html, "yayın açık; liste hâlâ yeni sürüm gelmemeli diyor"
    for label in (band, launcher["ui.onayGuncelle"], launcher["ui.onaySimdiDegil"]):
        assert f'"{label}"' in row, label


@pytest.mark.parametrize(
    "field, box, profile",
    [("notes", "bu kutu", "veteriner profilinde"), ("notes_en", "this box", "veterinarian profile")],
)
def test_243_note_says_which_phone_and_where_it_is_not_shown(field, box, profile):
    note = json.loads(_read("docs/release_notes.json"))["app"]["2.4.3"][field]
    explanation = re.search(r"\((?:telefon|phone) = ([^)]*)\)", note).group(1)
    assert box in explanation and profile in explanation
    if field == "notes":
        log = _read("docs/CHANGELOG.md")
        section = log[log.index("## launcher 2.4.3") : log.index("## launcher 2.4.2")]
        assert box in section and "veterinerin iletişim telefonu" in section


def test_readme_describes_the_branches_without_a_commit_that_goes_stale():
    readme = _read(".github/README.md")
    section = readme[readme.index("## Depo düzeni") :].split("\n---\n", 1)[0]
    assert "`production-hardening`" in section and "`duzeltme/dalga-2`" in section
    assert not re.findall(r"`[0-9a-f]{7,40}`", section)
