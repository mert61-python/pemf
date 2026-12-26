# -*- coding: utf-8 -*-
"""C3 (istem 91 · PLAN-C §a, 2026-12-26) — Vault'a ulaşılamayınca `vault_emanet.py`nin operatöre söylediği compose dosyası DEPODA VAR.

RİSK (sessiz): `docker/` → `infra/docker/` taşındı. Betik üç yerde (`--durum` · kurtarma token'ı sınaması · `--tatbikat`) "konteyner kapalı
olabilir → `docker compose -f <yol> up -d`" der; yol bayat kalırsa operatör anahtar kurtarma anında ÇALIŞMAYAN komutla baş başa kalır.

Kapı: betiğin kendi işlevleri (süreç içi), işletim sisteminin verdiği, tutulan ama DİNLENMEYEN loopback portuna karşı → bağlantı gerçekten
reddedilir. Gerçek Vault'a (8200) ve gerçek kurtarma dosyasına dokunulmaz.
"""

from __future__ import annotations

import re
import socket
from pathlib import Path

import pytest
from betik_alt_sureci import betik_modulu

KOK = Path(__file__).resolve().parents[1]
YASAK = {8000, 8100, 1883, 5173, 8177, 8200}


@pytest.fixture()
def ve(tmp_path, monkeypatch):
    for ad in ("PROGRAMDATA", "APPDATA"):
        (tmp_path / ad.lower()).mkdir()
        monkeypatch.setenv(ad, str(tmp_path / ad.lower()))
    monkeypatch.setenv("PEMF_DATA_DIR", str(tmp_path / "veri"))
    m = betik_modulu("vault_emanet")
    monkeypatch.setattr(m, "KURTARMA_DOSYASI", tmp_path / "yok.json")
    tutulan = []
    while not tutulan or tutulan[-1].getsockname()[1] in YASAK:
        s = socket.socket()
        s.bind(("127.0.0.1", 0))  # dinlenmez: bağlanan reddedilir, port başkasına da verilmez
        tutulan.append(s)
    monkeypatch.setattr(m, "ADRES", f"http://127.0.0.1:{tutulan[-1].getsockname()[1]}")
    yield m
    for s in tutulan:
        s.close()


def _compose_yolu_gercek(metin: str) -> None:
    yollar = re.findall(r"docker compose -f (\S+) up -d", metin)
    assert len(yollar) == 1, f"kapalı Vault'ta tek bir başlatma komutu söylenmeli: {metin}"
    assert (KOK / yollar[0]).is_file(), f"operatöre söylenen compose dosyası depoda YOK: {yollar[0]}"


def test_KRITIK_durum_vault_KAPALIYKEN_GERCEK_compose_yolunu_soyler(ve, capsys):
    assert ve.durum() == 1
    _compose_yolu_gercek(capsys.readouterr().out)


def test_KRITIK_kurtarma_tokeni_vault_KAPALIYKEN_GERCEK_compose_yolunu_soyler(ve, monkeypatch):
    monkeypatch.setattr(ve, "_KURTARMA_TOKENI", "sahte-kurtarma-c3")
    with pytest.raises(SystemExit) as hata:
        ve._kurtarma_tokeni()
    assert "ULASILAMIYOR" in str(hata.value)
    _compose_yolu_gercek(str(hata.value))


def test_KRITIK_tatbikat_emanet_okunurken_vault_KAPANIRSA_GERCEK_compose_yolunu_soyler(ve, monkeypatch, capsys):
    monkeypatch.setattr(ve, "_kurtarma_tokeni", lambda: "sahte-kurtarma-c3")  # token sınandı, ardından Vault düştü
    assert ve.tatbikat() == 1
    _compose_yolu_gercek(capsys.readouterr().out)
