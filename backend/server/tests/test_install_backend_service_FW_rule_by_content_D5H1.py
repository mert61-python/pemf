# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""D5 H-1 (DEV-C4 / G-2 sınıfı) — `install_backend_service.ps1` (A-11'in ikinci kurulum yolu) 'PEMF Backend API' ve 'PEMF UDP Discovery'
kurallarını ADIYLA değil İÇERİĞİYLE doğrular; API kuralının portu servisin GERÇEKTEN dinleyeceği porttur (servis ortamı `PEMF_API_PORT`).

ÖLÇÜLEN (HEAD c1aaba61, `:279-293`): `if (-not (Get-NetFirewallRule -DisplayName "PEMF Backend API" …)) { New-NetFirewallRule … -LocalPort 8000 }`
— aynı adlı kural devre dışı, Block, giden, yanlış protokol, başka port (eski `PEMF_API_PORT`), dar profilli ya da başka programın (taşınmış
kurulum) olsa da "var" sayılıyor, hiçbir düzeltme / uyarı yok; servis LAN'dan (mobil / web istemci — ACİL DURDUR dahil) erişilemezken betik
"Backend servisi kuruldu" ile bitiyordu. Port SABİT 8000: profil (`deploy\\<Mode>.env`, servise `AppEnvironmentExtra` ile giden) başka port
verirse backend o portta dinler, kural 8000'i açar. Betiğin güvenlik duvarı adımına hiçbir kapı dokunmuyordu (D2.73 aparatı onu ATLAR).
SÖZLEŞME (setup_services.ps1 API döngüsünün İG-9.5 + 4B-3.5 ölçütü + DEV-C4'ün kural kural işleyişi): içerik = protokol · port · program ·
etkin · Allow · Inbound · tüm profiller. Uymayan aynı adlı kural silinir; uyan kural yoksa doğrusu kurulur (çift kural yok); silinemez /
kurulamaz → `False` + eylemli UYARI; son doğrulama adla değil içerikle; sonuç kurulum özetine girer. Uzak adres KAPSAMINA dokunulmaz (A-01:
LAN güvenilir; yeni kural uzak adres vermeden kurulur, mevcut kuralın uzak adresi değiştirilmez). API portu `PEMF_API_PORT` backend'in
`ortam_portu` kuralıyla (`Test-PemfApiPortDegeri` — setup_services.ps1 ile BİREBİR; eşlik Python `int()` anlamına karşı ölçülür); yoksa /
bozuksa backend gibi 8000 (bozuksa eylemli UYARI).
D5 M-1 TUR 3 (çürütücü 2): yalnız keşif sorgusu fırlarsa API sonucu doğru, keşif False, tek UYARI (n4) · kurulumun SON ÖZETİ gerçek
ifadesiyle 4 bileşimde KOŞAR (n5) · kör-denetim bekçisi koşullu tanımı ürün gerilemesi olarak söyler (n3i).
D5 M-1 TUR 3b (çürütücü 3): izin listesi (`_IzinDisi`, IG95 / 4B35 / D5M1 / bu dosya ORTAK) yönlendirmeyi ve sürücü nitelikli değişkeni de
reddeder — yük komutsuz / yöntemsiz GERÇEK diske yazamaz (n7r / n7v / a1r / a1v; araç kanıtı) · son özet BLOĞUNUN TAMAMI koşar, ikinci bir
"doğrulandı" satırı da görünür (n5f).
⛔ Gerçek güvenlik duvarı YOK: fonksiyonlar ve güvenlik duvarı adımı PowerShell parser'ıyla çekilir; NetSecurity cmdlet'leri durum tutan
sahtelerle gölgelenir, gölgelerin İŞLEV olduğu Get-Command ile KANITLANIR (değilse çıkış 99) ve modül OTOMATİK YÜKLEME KAPALI. Betiğin kendisi
(yönetici denetimi, NSSM, servis adımları) ÇALIŞTIRILMAZ.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit.shared.install_backend_service_FW_rule_by_content_D5H1 import (
    API,
    BETIK,
    DOGRU_API,
    DOGRU_KESIF,
    FONK,
    IZIN_PS,
    IZINLI_KOMUT,
    IZINLI_UYE,
    KESIF,
    PORT,
    PROG,
    _icerik,
    _uyari,
    betik_fonksiyonu,
    izin_disi_iletisi,
    ps_dizi,
    surucu_kos,
    tanim_cagri_sirasi,
    tanim_ust_duzey_iletisi,
)
from pemf_testkit.shared.setup_services_firewall_proof import PWSH, _extract_function, _ps_lit, _pwsh_file

pytestmark = pytest.mark.skipif(
    (PWSH is None) and not capraz.ZORUNLU, reason="pwsh (PowerShell 7) yok — PS fonksiyonu koşturulamaz"
)

PORT_FONK = "Get-PemfServisApiPortu"


# ── ARAÇ KANITI (D5 M-1 TUR 3b): `_IzinDisi` yönlendirmeyi ve sürücü nitelikli değişkeni GERÇEKTEN yakalar (sentetik gövde — ürün kodu
# KOŞMAZ, yalnız ayrıştırılır; yol `C:\SAHTE\…` hiç açılmaz). Bu sınıf aparat hatasını (kol hiç ateşlemiyor) mutant koşmadan gösterir.
_DOSYA_YAZIMI = {
    "yonlendirme_ekle": ("Select-Object -InputObject 'x' *>> 'C:\\SAHTE\\yok.txt'", "yonlendirme"),
    "yonlendirme_yaz": ("Get-Date > 'C:\\SAHTE\\yok.txt'", "yonlendirme"),
    "akis_yonlendirme": ("Get-Date 2> 'C:\\SAHTE\\yok.txt'", "yonlendirme"),
    "surucu_degiskeni_yaz": ("${C:\\SAHTE\\yok.txt} = 'x'", "surucu nitelikli"),
    "function_surucusu": ("${function:Log} = { 'x' }", "surucu nitelikli"),
    # SON-A1.56 (22 · A1b, C134 TUR 3b çürütmesi): tür DÖNÜŞÜMÜ yapıcıyı çağırır — `[System.IO.StreamWriter]'yol'` komut / yöntem /
    # yönlendirme / sürücü değişkeni OLMADAN dosyayı OLUŞTURUR ya da BOŞALTIR (ölçüldü: D5H1 aparatında işaret dosyası yazıldı).
    "donusum_kurucusu_yazar": ("$null = [System.IO.StreamWriter]'C:\\SAHTE\\yok.txt'", "donusum"),
    "donusum_kisa_ad": ("$null = [IO.StreamWriter]'C:\\SAHTE\\yok.txt'", "donusum"),
    "KARSIT_guvenli_donusumler": (
        "$a = [int]'5'; $b = [string]5; $c = [bool]1; $d = [long]2; $e = [ordered]@{}; $f = [pscustomobject]@{}; [void]0",
        None,
    ),
    "KARSIT_null_hedef": ("Select-Object -InputObject 'x' *>$null", None),
    "KARSIT_birlestirme": ("Get-Date 2>&1", None),
    "KARSIT_env_ve_kapsam": ("$x = $env:PEMF_API_PORT; $y = $script:z; $w = $variable:x", None),
}


@pytest.mark.parametrize("bicim", list(_DOSYA_YAZIMI))
def test_ARAC_izin_listesi_YONLENDIRME_ve_SURUCU_DEGISKENI_yakalar_kod_KOSMAZ(tmp_path, bicim):
    satir, beklenen = _DOSYA_YAZIMI[bicim]
    p = tmp_path / "sentetik.ps1"
    p.write_text("function Sentetik {\n    " + satir + "\n}\n", encoding="utf-8-sig")
    govde = (
        IZIN_PS
        + f"""
$t = $null; $h = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile({_ps_lit(p)}, [ref]$t, [ref]$h)
if ($h.Count) {{ Write-Output 'PARSE-ERROR'; exit 3 }}
$f = $ast.Find({{ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }}, $true)
Write-Output ("SONUC " + (_IzinDisi $f @('Select-Object', 'Get-Date') @()))
"""
    )
    r = _pwsh_file(tmp_path, "arac.ps1", govde)
    sonuc = [s for s in r.stdout.splitlines() if s.startswith("SONUC")]
    assert r.returncode == 0 and sonuc, f"araç koşamadı (rc={r.returncode}):\n{r.stdout}\n{r.stderr}"
    if beklenen:
        assert beklenen in sonuc[0], (
            f"izin listesi '{satir}' biçimini YAKALAMADI ({sonuc[0]!r}) — komut / yöntem olmadan GERÇEK diske yazan yük aparatta koşar"
        )
    else:
        assert sonuc[0].strip() == "SONUC", (
            f"KARŞIT: zararsız biçim '{satir}' IZIN-DISI sayıldı (sahte kırmızı): {sonuc[0]!r}"
        )


# Betiğin GERÇEK güvenlik duvarı adımı: üst düzeydeki NetFirewall / port / kural fonksiyonu çağrısı içeren ifadeler + sonuç değişkenlerinin
# (`$ApiFirewallOk` / `$KesifFirewallOk`) üst düzey atamaları (sırasıyla) + o fonksiyonların tanımları. HEAD'de bu, adla arayan
# `try { if (-not (Get-NetFirewallRule …)) … }` bloğudur (sonda aynı çekiciyi kullanır). D5 M-1 TUR 2: çekilen her parça İZİN LİSTESİNE karşı
# denetlenir (IZIN-DISI → çıkış 5); sonuç değişkenlerinin başlangıç ataması da adıma girer (dış `catch` yolunda sonuç ölçülür).
# D5 M-3 TUR 2: `Test-PemfApiPortDegeri` yalnız TANIM olarak alınır — onu doğrudan çağıran üst düzey ifade Y44 ön doğrulamasıdır (profil
# okur + `pause; exit 1`), güvenlik duvarı adımı DEĞİL (kendi kapısı: test_install_backend_service_bad_API_port_stops_Y44_D5M3.py).
_ADIM = r"""
using namespace System.Management.Automation.Language
@@IZIN_PS@@
$t = $null; $h = $null
$ast = [Parser]::ParseFile(@@BETIK@@, [ref]$t, [ref]$h)
if ($h.Count) { Write-Output "PARSE-ERROR"; exit 3 }
$adlar = @('Test-PemfApiPortDegeri', 'Get-PemfServisApiPortu', 'Ensure-PemfBackendFirewallKurali')
$adimAdlar = @('Get-PemfServisApiPortu', 'Ensure-PemfBackendFirewallKurali')
$parca = [System.Collections.Generic.List[string]]::new()
$fonklar = @($ast.EndBlock.Statements | Where-Object { $_ -is [FunctionDefinitionAst] -and $adlar -contains $_.Name })
foreach ($f in $fonklar) { $parca.Add($f.Extent.Text) }
$adim = @($ast.EndBlock.Statements | Where-Object { $_ -isnot [FunctionDefinitionAst] -and ($_.Find({ param($n)
    $n -is [CommandAst] -and ("$($n.GetCommandName())" -like '*-NetFirewall*' -or $adimAdlar -contains "$($n.GetCommandName())") }, $true) -or
    ($_ -is [AssignmentStatementAst] -and @('$ApiFirewallOk', '$KesifFirewallOk') -contains $_.Left.Extent.Text)) })
if (-not $adim.Count) { Write-Output "ADIM-YOK"; exit 4 }
foreach ($s in @($fonklar) + @($adim)) { $ihlal = _IzinDisi $s @@IZINLI@@ @@UYE@@; if ($ihlal) { Write-Output ("IZIN-DISI " + $ihlal); exit 5 } }
foreach ($s in $adim) { $parca.Add($s.Extent.Text) }
[System.IO.File]::WriteAllText(@@CIKTI@@, ($parca -join "`n"), [System.Text.UTF8Encoding]::new($false))
Write-Output ("OK " + $adim.Count)
"""


def betik_adimi(tmp_path: Path, betik: Path = BETIK) -> str:
    cikti = tmp_path / "adim.txt"
    govde = (
        _ADIM.replace("@@IZIN_PS@@", IZIN_PS)
        .replace("@@BETIK@@", _ps_lit(betik))
        .replace("@@CIKTI@@", _ps_lit(cikti))
        .replace("@@IZINLI@@", ps_dizi(IZINLI_KOMUT))
        .replace("@@UYE@@", ps_dizi(IZINLI_UYE))
    )
    r = _pwsh_file(tmp_path, "adim.ps1", govde)
    assert r.returncode != 5, izin_disi_iletisi(betik, "güvenlik duvarı adımı", r.stdout)
    assert r.returncode == 0 and r.stdout.startswith("OK"), f"güvenlik duvarı adımı çekilemedi:\n{r.stdout}\n{r.stderr}"
    return cikti.read_text(encoding="utf-8")


def adim_kos(tmp_path: Path, ortam: list[str], kurallar: list[dict], **bayrak) -> tuple[list[str], list[dict]]:
    """Betiğin güvenlik duvarı ADIMINI (servis ortamı `ortam`, program PROG) gölgeli sürücüde koştur. Son olaylar: `SONUC <Api> <Kesif>`."""
    on = f"$AppEnv = @({', '.join(_ps_lit(s) for s in ortam)})\n$FirewallProgram = {_ps_lit(PROG)}\n"
    son_ek = '\n_Olay ("SONUC " + "$ApiFirewallOk" + " " + "$KesifFirewallOk")\n_Olay \'ADIM-BITTI\'\n'
    satir, son = surucu_kos(tmp_path, on + betik_adimi(tmp_path) + son_ek, kurallar, **bayrak)
    assert "ADIM-BITTI" in satir, f"adım sonuna ulaşılmadı:\n{satir}"
    return satir, son


def _kos(
    tmp_path, kurallar: list[dict], *, ad: str = API, p: str = "TCP", port: int = PORT, **bayrak
) -> tuple[str, list[str], list[dict]]:
    kod = betik_fonksiyonu(tmp_path, FONK) + (
        f"\n$r = {FONK} -Ad {_ps_lit(ad)} -Protokol {_ps_lit(p)} -Port {port} -Program {_ps_lit(PROG)}\n"
        '_Olay ("SONUC " + $r + " " + $r.GetType().Name)\n'
    )
    satir, son = surucu_kos(tmp_path, kod, kurallar, **bayrak)
    sonuc = [s for s in satir if s.startswith("SONUC ")]
    assert sonuc and sonuc[-1].endswith(" Boolean"), f"fonksiyon [bool] döndürmedi:\n{satir}"
    return sonuc[-1].split()[1], satir, son


def _degisiklik(satir: list[str]) -> list[str]:
    return [s for s in satir if s.startswith(("SET ", "REMOVE ", "NEW "))]


def _yeni(k: dict) -> str:
    """Doğru kuralın New-NetFirewallRule argümanları (ad|yön|program|eylem|protokol|port|profil|uzak adres) — uzak adres VERİLMEZ (A-01)."""
    return f"NEW {k['n']}|Inbound|{PROG}|Allow|{k['p']}|{k['port']}|Any|"


BOZUK = {
    "devre_disi": {"en": "False"},
    "engelle": {"act": "Block"},
    "giden": {"dir": "Outbound"},
    "yanlis_protokol": {"p": "UDP"},
    "baska_port": {"port": "8000"},
    "dar_profil": {"prof": "Private"},
    "baska_program": {"prog": r"D:\ESKI\PEMF_Backend\PEMF_Backend.exe"},
}


@pytest.mark.parametrize("bozukluk", list(BOZUK))
def test_KRITIK_API_ayni_adli_ICERIGI_UYMAYAN_kural_silinir_DOGRUSU_kurulur(tmp_path, bozukluk):
    sonuc, satir, son = _kos(tmp_path, [dict(DOGRU_API, **BOZUK[bozukluk])])
    assert [_icerik(k) for k in son] == [_icerik(DOGRU_API)], (
        f"aynı adlı ama içeriği uymayan ({bozukluk}) API kuralı yerinde kaldı — yalnız ADA bakılıyor; servis LAN'dan erişilemez:\n"
        f"{son}\n{satir}"
    )
    assert f"REMOVE {API}" in satir and _yeni(DOGRU_API) in satir, (
        f"uymayan kural silinip yerine DOĞRU (TCP {PORT}, program, Inbound Allow Any) kural kurulmadı:\n{satir}"
    )
    assert sonuc == "True" and not _uyari(satir), f"doğrusu kuruldu ama sonuç {sonuc} / uyarı var:\n{satir}"


@pytest.mark.parametrize("bozukluk", [{"p": "TCP"}, {"port": "5052"}, {"en": "False"}])
def test_KRITIK_KESIF_ayni_adli_ICERIGI_UYMAYAN_kural_silinir_DOGRUSU_kurulur(tmp_path, bozukluk):
    sonuc, satir, son = _kos(tmp_path, [dict(DOGRU_KESIF, **bozukluk)], ad=KESIF, p="UDP", port=5051)
    assert [_icerik(k) for k in son] == [_icerik(DOGRU_KESIF)], (
        f"aynı adlı ama içeriği uymayan ({bozukluk}) keşif kuralı yerinde kaldı — mobil uygulama cihazı bulamaz:\n{son}\n{satir}"
    )
    assert _yeni(DOGRU_KESIF) in satir and sonuc == "True", (
        f"keşif kuralı DOĞRU argümanlarla (UDP 5051, program, Inbound Allow Any) kurulmadı ya da sonuç {sonuc}:\n{satir}"
    )


def _yeniden(son: list[dict]) -> list[dict]:
    """Bir koşunun son tablosu → sonraki koşunun girdisi (kimlikler sürücüde yeniden verilir)."""
    return [{x: k[x] for x in k if x != "id"} for k in son]


@pytest.mark.parametrize(
    "kural", [dict(DOGRU_API, en="False"), dict(DOGRU_API, port="8099")], ids=["devre_disi", "baska_port_Allow"]
)
def test_KRITIK_uymayan_kural_SILINEMEZSE_ona_DOKUNULMAZ_DOGRUSU_yine_kurulur_FALSE_ve_eylemli_UYARI(tmp_path, kural):
    """D5 M-1 TUR 2 ürün kararı (4B-3.5 'ilk koşuda doğru portlu kural kurulsun — LAN çalışsın', launcher I-1 ile aynı): silinemeyen
    (ilke deposu) uymayan aynı adlı kural yerinde kalır, yanına DOĞRU kural kurulur; sonuç yine False + eylemli UYARI (silinemeyen kural
    Block ise Allow'u ezer — özet görünür kılar). Eskiden (H-1) doğru kural HİÇ kurulmuyor, LAN (mobil ACİL DURDUR dahil) kapalı kalıyordu."""
    sonuc, satir, son = _kos(tmp_path, [kural], silduser=True)
    assert sonuc == "False", f"uymayan kural silinemedi ama sonuç True:\n{satir}"
    assert _icerik(kural) in [_icerik(k) for k in son], (
        f"silinemeyen kurala dokunuldu / tablodan düştü:\n{son}\n{satir}"
    )
    assert _yeni(DOGRU_API) in satir and sorted(_icerik(k) for k in son) == sorted(
        [_icerik(kural), _icerik(DOGRU_API)]
    ), (
        f"silinemeyen uymayan kural varken DOĞRU kural (TCP {PORT}, program, Inbound Allow Any) kurulmadı — LAN erişimi kapalı kalır:\n"
        f"{son}\n{satir}"
    )
    assert [
        s for s in _uyari(satir) if "silinemedi" in s and "Remove-NetFirewallRule" in s and "New-NetFirewallRule" in s
    ], f"silinemeyen kural için eylem söyleyen UYARI yok:\n{satir}"


def test_KRITIK_silinemeyen_kural_varken_IKINCI_kosuda_BIRIKMEZ_ve_SIL_KUR_dongusu_yok(tmp_path):
    """İdempotens: ilk koşu doğruyu yanına kurar; ikinci koşuda doğru kural UYAR → yenisi kurulmaz, uyan silinmez, tablo AYNI kalır."""
    kural = dict(DOGRU_API, port="8099")
    (tmp_path / "1").mkdir()
    (tmp_path / "2").mkdir()
    birinci, satir1, son1 = _kos(tmp_path / "1", [kural], silduser=True)
    ikinci, satir2, son2 = _kos(tmp_path / "2", _yeniden(son1), silduser=True)
    assert len([s for s in satir1 if s.startswith("NEW ")]) == 1, f"ilk koşu doğru kuralı kurmadı:\n{satir1}"
    assert not [s for s in satir2 if s.startswith(("NEW ", "REMOVE "))], (
        f"ikinci koşuda kural yeniden kuruldu / silindi:\n{satir2}"
    )
    assert sorted(_icerik(k) for k in son2) == sorted(_icerik(k) for k in son1) and len(son2) == 2, (
        f"silme düşünce aynı adlı kural BİRİKİYOR / değişiyor:\n{son1}\n{son2}"
    )
    assert birinci == ikinci == "False", f"silinemeyen uymayan kural duruyor ama sonuç {birinci}/{ikinci}"


def test_KARSIT_ayni_adli_IKI_DOGRU_kural_dokunulmaz_TRUE(tmp_path):
    """Çürütücü x1 (eşik +1: `Count -gt 0` → `-eq 1`): aynı adlı iki doğru kural (ör. elle eklenmiş kopya) LAN'ı açar — dokunulmaz, True."""
    sonuc, satir, son = _kos(tmp_path, [DOGRU_API, dict(DOGRU_API)])
    assert not _degisiklik(satir) and not _uyari(satir), f"iki doğru kural varken değişiklik / sahte UYARI:\n{satir}"
    assert len(son) == 2 and sonuc == "True", (
        f"aynı adlı iki DOĞRU kural varken sonuç {sonuc} (beklenen True):\n{satir}"
    )


def test_KRITIK_uyan_kuralin_YANINDA_silinemeyen_uymayan_kural_varsa_FALSE(tmp_path):
    """Windows güvenlik duvarında Block, Allow'u ezer: uyan kural dursa da silinemeyen aynı adlı Block kuralı LAN erişimini keser."""
    sonuc, satir, son = _kos(tmp_path, [DOGRU_API, dict(DOGRU_API, act="Block")], silduser=True)
    assert sonuc == "False", (
        f"uyan kuralın yanında silinemeyen Block kuralı kaldı (erişim kesik) ama sonuç 'doğrulandı' (True):\n{satir}"
    )
    assert len(son) == 2 and not [s for s in satir if s.startswith("NEW ")], (
        f"silinemeyen ikizde tablo değişti:\n{son}\n{satir}"
    )
    assert [s for s in _uyari(satir) if "silinemedi" in s and "Remove-NetFirewallRule" in s], (
        f"silinemeyen kural için eylem söyleyen UYARI yok:\n{satir}"
    )


def test_KRITIK_uymayan_silindi_ama_YENISI_kurulamadi_FALSE_ve_YOK_uyarisi(tmp_path):
    sonuc, satir, son = _kos(tmp_path, [dict(DOGRU_API, act="Block")], yeniduser=True)
    assert not [k for k in son if k["n"] == API], f"aparat: yeni kural kurulamadığı hâlde tabloda kural var:\n{son}"
    assert sonuc == "False", f"kural silindi, yenisi kurulamadı (kural YOK) ama sonuç {sonuc}:\n{satir}"
    assert [s for s in _uyari(satir) if "kuralı YOK" in s and "New-NetFirewallRule" in s and str(PORT) in s], (
        f"kural kurulamadı ama 'kuralı YOK' + elle kurma komutu söyleyen UYARI yok:\n{satir}"
    )


def test_KRITIK_SON_DOGRULAMA_adla_degil_ICERIKLE_kurulan_kural_uymuyorsa_FALSE(tmp_path):
    """Cmdlet 'başarılı' ama ortaya çıkan kural devre dışı (ör. ilke) → son sorgu adla değil içerikle: False + UYARI."""
    sonuc, satir, _son = _kos(tmp_path, [], yenibozuk=True)
    assert _yeni(DOGRU_API) in satir, f"kural doğru argümanlarla kurulmadı (beklenen {_yeni(DOGRU_API)!r}):\n{satir}"
    assert sonuc == "False", f"kurulan kural devre dışı ama son doğrulama yalnız ADA baktı (True):\n{satir}"
    assert [s for s in _uyari(satir) if API in s], f"içerikle doğrulanamayan kural için UYARI yok:\n{satir}"


def test_KARSIT_uyan_kural_VARKEN_dokunulmaz_uyari_yok(tmp_path):
    sonuc, satir, son = _kos(tmp_path, [DOGRU_API])
    assert not _degisiklik(satir) and not _uyari(satir), satir
    assert [_icerik(k) for k in son] == [_icerik(DOGRU_API)] and sonuc == "True"


def test_KARSIT_program_yolu_BUYUK_KUCUK_harf_farki_UYAN_sayilir(tmp_path):
    """Windows yolları harf duyarsız (setup_services `-ne` ile aynı) — yalnız harf farkı yüzünden kural silinip yeniden kurulmaz."""
    kural = dict(DOGRU_API, prog=PROG.upper())
    sonuc, satir, _son = _kos(tmp_path, [kural])
    assert not _degisiklik(satir) and sonuc == "True", satir


def test_KARSIT_uyan_ve_uymayan_IKIZ_yalniz_uymayan_silinir_CIFT_kural_kurulmaz(tmp_path):
    sonuc, satir, son = _kos(tmp_path, [DOGRU_API, dict(DOGRU_API, act="Block")])
    assert [_icerik(k) for k in son] == [_icerik(DOGRU_API)], (
        f"ikizden yanlış olan kaldı ya da çift kural kuruldu:\n{son}\n{satir}"
    )
    assert not [s for s in satir if s.startswith("NEW ")] and sonuc == "True", satir


def test_KARSIT_kural_yoksa_DOGRU_icerikle_ve_uzak_adres_VERILMEDEN_kurulur(tmp_path):
    sonuc, satir, son = _kos(tmp_path, [])
    assert _yeni(DOGRU_API) in satir, (
        f"kural TCP {PORT} · program · Inbound Allow Any (uzak adres verilmeden) kurulmadı:\n{satir}"
    )
    assert [_icerik(k) for k in son] == [_icerik(DOGRU_API)] and sonuc == "True" and not _uyari(satir), satir


@pytest.mark.parametrize("ra", [["LocalSubnet"], ["192.168.1.0/24", "192.168.137.0/24"]])
def test_KARSIT_uzak_adres_KAPSAMI_DEGISTIRILMEZ_A01(tmp_path, ra):
    """A-01 (LAN güvenilir): kapsam kararı bu düzeltmenin işi değil — içeriği uyan kuralın uzak adresi ne genişletilir ne daraltılır."""
    kural = dict(DOGRU_API, ra=ra)
    sonuc, satir, son = _kos(tmp_path, [kural])
    assert not _degisiklik(satir) and [_icerik(k) for k in son] == [_icerik(kural)], (
        f"uzak adres kapsamı değiştirildi (A-01 kararı olmadan):\n{satir}"
    )
    assert sonuc == "True", satir


# ── Betik ADIMI (gerçek üst düzey ifadeler): port servis ortamından, iki kural, içerikle ──
def test_KRITIK_ADIM_API_kurali_PROFIL_portunu_acar_SABIT_8000_degil(tmp_path):
    satir, son = adim_kos(tmp_path, ["PEMF_HEADLESS=1", f"PEMF_API_PORT={PORT}", "PEMF_LOG_DIR=C:\\x"], [])
    assert sorted(_icerik(k) for k in son) == sorted([_icerik(DOGRU_API), _icerik(DOGRU_KESIF)]), (
        f"servis {PORT}'da dinler (profil PEMF_API_PORT) ama güvenlik duvarı başka port açtı — LAN erişimi engelli:\n{son}\n{satir}"
    )


def test_KRITIK_ADIM_ayni_adli_bozuk_IKI_kural_da_duzeltilir(tmp_path):
    kurallar = [dict(DOGRU_API, en="False"), dict(DOGRU_KESIF, act="Block")]
    satir, son = adim_kos(tmp_path, [f"PEMF_API_PORT={PORT}"], kurallar)
    assert sorted(_icerik(k) for k in son) == sorted([_icerik(DOGRU_API), _icerik(DOGRU_KESIF)]), (
        f"betik adımı aynı adlı bozuk kuralları 'var' sayıp bıraktı:\n{son}\n{satir}"
    )


def test_KRITIK_ADIM_eski_PORTLU_kural_yeni_profil_portuna_TASINIR(tmp_path):
    """İG-9.5'in 'eski PEMF_API_PORT' kolu: kural 8000'de, profil 8010 → 8000 kuralı silinir, 8010 açılır."""
    satir, son = adim_kos(tmp_path, [f"PEMF_API_PORT={PORT}"], [dict(DOGRU_API, port="8000"), DOGRU_KESIF])
    assert sorted(_icerik(k) for k in son) == sorted([_icerik(DOGRU_API), _icerik(DOGRU_KESIF)]), (
        f"eski porttaki (8000) aynı adlı kural profil portuna ({PORT}) taşınmadı:\n{son}\n{satir}"
    )


def test_KRITIK_ADIM_NetSecurity_sorgusu_FIRLATIRSA_denetlenemedi_UYARISI_ve_sonuc_FALSE(tmp_path):
    """Çürütücü x2 sınıfı (dış catch yolu): kural işlevi FIRLATIRSA (NetSecurity modülü yok / MpsSvc durmuş) sonuç başlangıç değerinde
    kalır — o değer False olmalı ve günlük 'denetlenemedi' demeli; özet 'kural DOĞRULANAMADI' der."""
    satir, _son = adim_kos(tmp_path, [f"PEMF_API_PORT={PORT}"], [], sorguduser=True)
    assert [s for s in _uyari(satir) if "denetlenemedi" in s], (
        f"kural denetimi fırladı ama 'denetlenemedi' UYARIsı yok:\n{satir}"
    )
    assert "SONUC False False" in satir, f"kural denetimi fırladı ama sonuç (Api / Keşif) 'doğrulandı' kaldı:\n{satir}"


def test_KARSIT_ADIM_kural_YOKSA_ikisi_kurulur_sonuc_TRUE(tmp_path):
    satir, _son = adim_kos(tmp_path, [f"PEMF_API_PORT={PORT}"], [])
    assert "SONUC True True" in satir and not _uyari(satir), f"iki kural kuruldu ama sonuç / UYARI:\n{satir}"


def test_KRITIK_ADIM_yalniz_KESIF_sorgusu_FIRLATIRSA_tek_denetlenemedi_Api_True_Kesif_FALSE(tmp_path):
    """Çürütücü 2 n4 sınıfı (sonuç taşınması): 1. kural (API) doğrulanır, 2. kuralın (keşif) denetimi fırlar → API sonucu doğru (True)
    kalır, keşif sonucu başlangıç değerinde (False) kalır; günlükte TEK 'denetlenemedi' UYARIsı (özet 'DOĞRULANAMADI' der)."""
    satir, son = adim_kos(tmp_path, [f"PEMF_API_PORT={PORT}"], [], kesifsorguduser=True)
    den = [s for s in _uyari(satir) if "denetlenemedi" in s]
    assert len(den) == 1, (
        f"yalnız keşif kuralının denetimi fırladı ama 'denetlenemedi' UYARIsı {len(den)} kez:\n{satir}"
    )
    assert "SONUC True False" in satir, (
        f"keşif kuralının denetimi fırladı ama sonuç (Api / Keşif) 'True False' değil — önceki kuralın sonucu taşındı ya da API "
        f"sonucu kayboldu:\n{satir}"
    )
    assert [_icerik(k) for k in son] == [_icerik(DOGRU_API)], f"API kuralı doğru kurulmadı:\n{son}\n{satir}"


# ── Kurulum SON ÖZETİ (gerçek üst düzey ifade, KOŞAR): biri doğrulanamadıysa "DOĞRULANAMADI" ──
# Özet `if`i betikten parser ile çekilir (koşulunda $KesifFirewallOk'u taşıyan TEK üst düzey `if`), İZİN LİSTESİ yalnız `Write-Host` (gölge,
# yöntem çağrısı YOK) ve 4 bileşimde gölgeli sürücüde koşar (çürütücü 2 n5: `-and` → `-or` metin kapısında görünmüyordu).
_OZET_CEK = r"""
using namespace System.Management.Automation.Language
@@IZIN_PS@@
$t = $null; $h = $null
$ast = [Parser]::ParseFile(@@BETIK@@, [ref]$t, [ref]$h)
if ($h.Count) { Write-Output "PARSE-ERROR"; exit 3 }
$s = @($ast.EndBlock.Statements | Where-Object { $_ -is [IfStatementAst] -and $_.Clauses[0].Item1.Find({ param($n)
    $n -is [VariableExpressionAst] -and $n.VariablePath.UserPath -eq 'KesifFirewallOk' }, $true) })
if ($s.Count -ne 1) { Write-Output "OZET-YOK $($s.Count)"; exit 4 }
$ihlal = _IzinDisi $s[0] @('Write-Host') @(); if ($ihlal) { Write-Output ("IZIN-DISI " + $ihlal); exit 5 }
[System.IO.File]::WriteAllText(@@CIKTI@@, $s[0].Extent.Text, [System.Text.UTF8Encoding]::new($false))
Write-Output "OK"
"""


def install_ozeti(tmp_path: Path, betik: Path = BETIK) -> str:
    cikti = tmp_path / "ozet.txt"
    govde = (
        _OZET_CEK.replace("@@IZIN_PS@@", IZIN_PS)
        .replace("@@BETIK@@", _ps_lit(betik))
        .replace("@@CIKTI@@", _ps_lit(cikti))
    )
    r = _pwsh_file(tmp_path, "ozet_cek.ps1", govde)
    assert r.returncode != 5, izin_disi_iletisi(betik, "son özet ifadesi", r.stdout)
    assert r.returncode == 0 and r.stdout.startswith("OK"), (
        f"{betik.name}: son özet ifadesi (koşulunda $KesifFirewallOk taşıyan TEK üst düzey `if`) bulunamadı — özet keşif kuralının "
        f"sonucuna bakmıyorsa keşif kuralı doğrulanamasa da 'içerikle doğrulandı' der:\n{r.stdout}\n{r.stderr}"
    )
    return cikti.read_text(encoding="utf-8")


@pytest.mark.parametrize(("api", "kesif"), [(True, True), (True, False), (False, True), (False, False)])
def test_KRITIK_install_SON_OZETI_biri_DOGRULANAMADIYSA_dogrulandi_DEMEZ(tmp_path, api, kesif):
    ozet = install_ozeti(tmp_path)
    kod = f"$ApiFirewallOk = ${str(api).lower()}\n$KesifFirewallOk = ${str(kesif).lower()}\n$ApiPort = {PORT}\n" + ozet
    satir, _son = surucu_kos(tmp_path, kod, [])
    host = [s for s in satir if s.startswith("HOST ") and "Firewall:" in s]
    assert len(host) == 1, f"özet tam bir 'Firewall:' satırı basmadı:\n{satir}"
    if api and kesif:
        assert "içerikle doğrulandı" in host[0] and str(PORT) in host[0] and "DOĞRULANAMADI" not in host[0], (
            f"iki kural da doğrulandı ama install özeti 'içerikle doğrulandı' (TCP {PORT} + UDP 5051) demiyor:\n{satir}"
        )
    else:
        assert "DOĞRULANAMADI" in host[0] and "içerikle doğrulandı" not in host[0], (
            f"(Api={api}, Keşif={kesif}) bir kural doğrulanamadı ama install özeti 'içerikle doğrulandı' diyor — mobil / web istemci "
            f"(ACİL DURDUR dahil) LAN'dan bağlanamayabilir:\n{satir}"
        )


# ── Kurulum SON ÖZET BLOĞUNUN TAMAMI (D5 M-1 TUR 3b, çürütücü 3 n5f — ikiz çağrı yeri): yukarıdaki kol yalnız koşulunda $KesifFirewallOk
# taşıyan TEK `if`i çeker; aynı bloğa eklenen ikinci bir "doğrulandı" satırı (ör. `if ($ApiFirewallOk) { Write-Host "… doğrulandı" }`)
# görünmüyordu — operatör (Api=True, Keşif=False)'ta "içerikle doğrulandı" okurdu. Burada "Backend servisi kuruldu." satırından betiğin
# SONUNA kadar bütün üst düzey ifadeler çekilir; İZİN LİSTESİ yalnız `Write-Host` + `pause` (kayıtçı gölgeler) — başka komut / yöntem /
# yönlendirme → IZIN-DISI (süzülüp atlanmaz, KIRMIZI), blok 4 bileşimde KOŞAR ve sonuna (`pause`) ulaşır.
_SON_OZET_CEK = r"""
using namespace System.Management.Automation.Language
@@IZIN_PS@@
$t = $null; $h = $null
$ast = [Parser]::ParseFile(@@BETIK@@, [ref]$t, [ref]$h)
if ($h.Count) { Write-Output "PARSE-ERROR"; exit 3 }
$ust = @($ast.EndBlock.Statements)
$bas = -1
for ($i = 0; $i -lt $ust.Count; $i++) { if ($ust[$i].Extent.Text -like 'Write-Host "Backend servisi kuruldu."*') { $bas = $i; break } }
if ($bas -lt 0) { Write-Output "OZET-YOK"; exit 4 }
$sec = @($ust[$bas..($ust.Count - 1)])
foreach ($s in $sec) { $ihlal = _IzinDisi $s @('Write-Host', 'pause') @(); if ($ihlal) { Write-Output ("IZIN-DISI " + $ihlal); exit 5 } }
[System.IO.File]::WriteAllText(@@CIKTI@@, (($sec | ForEach-Object { $_.Extent.Text }) -join "`n"), [System.Text.UTF8Encoding]::new($false))
Write-Output ("OK " + $sec.Count)
"""


def install_son_ozet_blogu(tmp_path: Path, betik: Path = BETIK) -> str:
    cikti = tmp_path / "son_ozet.txt"
    govde = (
        _SON_OZET_CEK.replace("@@IZIN_PS@@", IZIN_PS)
        .replace("@@BETIK@@", _ps_lit(betik))
        .replace("@@CIKTI@@", _ps_lit(cikti))
    )
    r = _pwsh_file(tmp_path, "son_ozet_cek.ps1", govde)
    assert r.returncode != 5, izin_disi_iletisi(
        betik, "son özet bloğu ('Backend servisi kuruldu.' → betik sonu)", r.stdout
    )
    assert r.returncode == 0 and r.stdout.startswith("OK"), (
        f"{betik.name}: son özet bloğu ('Write-Host \"Backend servisi kuruldu.\"' ile başlayan üst düzey ifade) bulunamadı:\n"
        f"{r.stdout}\n{r.stderr}"
    )
    return cikti.read_text(encoding="utf-8")


@pytest.mark.parametrize(("api", "kesif"), [(True, True), (True, False), (False, True), (False, False)])
def test_KRITIK_install_SON_OZET_BLOGUNUN_TAMAMI_biri_DOGRULANAMADIYSA_hicbir_satir_dogrulandi_DEMEZ(
    tmp_path, api, kesif
):
    blok = install_son_ozet_blogu(tmp_path)
    kod = (
        "function pause { _Olay 'PAUSE' }\n"
        "if ((Get-Command pause).CommandType -ne 'Function') { _Olay 'GOLGE-YOK pause'; exit 99 }\n"
        f"$ApiFirewallOk = ${str(api).lower()}\n$KesifFirewallOk = ${str(kesif).lower()}\n$ApiPort = {PORT}\n"
        "$ServiceName = 'PemfBackend_D5H1_SAHTE'; $UsingExe = $true; $LogDir = 'C:\\SAHTE\\logs'\n"
        "$ProfilDosyasi = 'C:\\SAHTE\\deploy\\device.env'; $NssmExe = 'C:\\SAHTE\\nssm.exe'\n" + blok
    )
    satir, _son = surucu_kos(tmp_path, kod, [])
    assert satir and satir[-1] == "PAUSE", f"son özet bloğu sonuna (pause) kadar koşmadı:\n{satir}"
    dogrulandi = [s for s in satir if s.startswith("HOST ") and "doğrulandı" in s]
    if api and kesif:
        assert len(dogrulandi) == 1 and str(PORT) in dogrulandi[0], (
            f"iki kural doğrulandı ama son özet bloğunda TAM bir 'doğrulandı' (TCP {PORT}) satırı yok:\n{satir}"
        )
        assert not [s for s in satir if "DOĞRULANAMADI" in s], (
            f"iki kural doğrulandı ama 'DOĞRULANAMADI' basıldı:\n{satir}"
        )
    else:
        assert not dogrulandi, (
            f"(Api={api}, Keşif={kesif}) bir kural doğrulanamadı ama install son özet bloğunda 'doğrulandı' satırı var — operatör "
            f"'içerikle doğrulandı' okur, mobil / web istemci (ACİL DURDUR dahil) LAN'dan bağlanamayabilir:\n{dogrulandi}\n{satir}"
        )
        assert [s for s in satir if s.startswith("HOST ") and "DOĞRULANAMADI" in s], (
            f"(Api={api}, Keşif={kesif}) son özet bloğu 'DOĞRULANAMADI' demiyor:\n{satir}"
        )


def test_KRITIK_islev_TANIMI_ilk_UST_DUZEY_cagrisindan_ONCE(tmp_path):
    """Çürütücü x3 (tanım YERİ): işlev tanımı çağıran ifadenin ARKASINA taşınırsa metin birebir kalır, parser ile çeken aparat işlevi
    dilimin önüne koyduğu için yeşil kalır — ama gerçek betikte çağrı anında işlev YOKTUR (CommandNotFound → dış catch → kural HİÇ
    kurulmaz, her kurulumda 'kural DOĞRULANAMADI'). TUR 3: koşullu (iç içe) tanım da aynı sınıf — iletisi ürün gerilemesini söyler."""
    a = tanim_cagri_sirasi(tmp_path, BETIK)
    eksik = sorted({FONK, PORT_FONK} - set(a["denetlenen"]))
    assert not eksik, tanim_ust_duzey_iletisi(BETIK, eksik, a)
    assert not a["ihlal"], (
        f"{BETIK.name}: işlev ilk üst düzey çağrısından SONRA tanımlanmış — çağrı anında işlev YOK: {a['ihlal']}"
    )


def test_KARSIT_ADIM_profilde_port_YOKSA_8000(tmp_path):
    satir, son = adim_kos(tmp_path, ["PEMF_HEADLESS=1"], [])
    beklenen = dict(DOGRU_API, port="8000")
    assert sorted(_icerik(k) for k in son) == sorted([_icerik(beklenen), _icerik(DOGRU_KESIF)]), (
        f"profilde PEMF_API_PORT yokken (backend 8000) güvenlik duvarı 8000 + 5051 açmadı:\n{son}\n{satir}"
    )
    assert not _uyari(satir), f"geçerli kurulumda UYARI basıldı:\n{satir}"


_Y44_SIRA = r"""
using namespace System.Management.Automation.Language
$t = $null; $h = $null
$ast = [Parser]::ParseFile(@@BETIK@@, [ref]$t, [ref]$h)
$ust = @($ast.EndBlock.Statements)
function _Ilk([scriptblock]$k) { for ($i = 0; $i -lt $ust.Count; $i++) { if ($ust[$i] -isnot [FunctionDefinitionAst] -and $ust[$i].Find($k, $true)) { return $i } }; -1 }
$y44 = -1
for ($i = 0; $i -lt $ust.Count; $i++) {
    $s = $ust[$i]
    if ($y44 -lt 0 -and $s -isnot [FunctionDefinitionAst] -and $s.Find({ param($n) $n -is [CommandAst] -and $n.GetCommandName() -eq 'Test-PemfApiPortDegeri' }, $true) -and
        $s.Find({ param($n) $n -is [ExitStatementAst] }, $true)) { $y44 = $i }
}
[pscustomobject]@{
    y44 = $y44
    port = (_Ilk { param($n) $n -is [CommandAst] -and $n.GetCommandName() -eq 'Get-PemfServisApiPortu' })
    fw = (_Ilk { param($n) $n -is [CommandAst] -and $n.GetCommandName() -eq 'Ensure-PemfBackendFirewallKurali' })
} | ConvertTo-Json -Compress
"""


def test_KRITIK_ADIM_SAVUNMA_profilde_port_BOZUKSA_islev_8000_ve_UYARI_servis_yolunda_Y44_ONCE_durur(tmp_path):
    """Backend `ortam_portu` bozuk değerde uyarıyla 8000'e düşer — güvenlik duvarı adımı (savunma) kuralı 8000'e açar ve SÖYLER.
    D5 M-3 TUR 2 (Y44, sahip kararı): servis yolunda bu dala artık ULAŞILMAZ — bozuk `PEMF_API_PORT` kurulumu D2.73'ten hemen sonra, port
    hesabından ve güvenlik duvarı adımından ÖNCE durdurur (davranış + setup eşliği: D5M3 kapısı). Kapı ZAYIFLAMADI: adım davranışı aynen
    ölçülür + bu kol Y44'ün o adımdan ÖNCE olduğunu pinler."""
    r = _pwsh_file(tmp_path, "y44_sira.ps1", _Y44_SIRA.replace("@@BETIK@@", _ps_lit(BETIK)))
    assert r.returncode == 0, f"{r.stdout}\n{r.stderr}"
    a = json.loads(r.stdout.strip().splitlines()[-1])
    assert 0 <= a["y44"] < a["port"] <= a["fw"], (
        f"bozuk PEMF_API_PORT Y44 ön doğrulamasıyla port hesabından / güvenlik duvarı adımından ÖNCE durmuyor — servis bozuk değerle kurulur: {a}"
    )
    satir, son = adim_kos(tmp_path, ["PEMF_API_PORT=80O0"], [])
    beklenen = dict(DOGRU_API, port="8000")
    assert sorted(_icerik(k) for k in son) == sorted([_icerik(beklenen), _icerik(DOGRU_KESIF)]), (
        f"bozuk PEMF_API_PORT'ta backend 8000'de dinler ama güvenlik duvarı 8000 + 5051 açmadı:\n{son}\n{satir}"
    )
    assert [s for s in _uyari(satir) if "PEMF_API_PORT" in s and "80O0" in s and "8000" in s], (
        f"bozuk PEMF_API_PORT sessiz geçti (eylemli UYARI yok):\n{satir}"
    )


# ── Port: backend `ortam_portu` (Python int() + 1..65535) anlamı; setup_services.ps1 ile EŞLİK ──
_PORT_GIRDILERI = [
    "8000",
    "8010",
    " 8010 ",
    "+8010",
    "08000",
    "8_010",
    "8_0_10",
    "\u0668\u0660\u0661\u0660",
    "1",
    "65535",
    "0",
    "65536",
    "-1",
    "80O0",
    "",
    "sekizbin",
    "1_",
    "_1",
    "8__0",
    "1e3",
    "8010.0",
]


def _backend_portu(ham: str) -> int:
    """`backend_service.ortam_portu`nun anlamı (Python int(); 1..65535; aksi 8000) — ürün kodu İÇE AKTARILMADAN."""
    try:
        p = int(ham)
    except ValueError:
        return 8000
    return p if 1 <= p <= 65535 else 8000


def test_KRITIK_API_portu_backend_anlaminda_ve_setup_services_ile_ESLIK(tmp_path):
    kendi = betik_fonksiyonu(tmp_path, "Test-PemfApiPortDegeri") + "\n" + betik_fonksiyonu(tmp_path, PORT_FONK)
    kurulum = _extract_function(tmp_path, "Test-PemfApiPortDegeri").replace(
        "Test-PemfApiPortDegeri", "Test-PemfApiPortDegeri_SetupServices", 1
    )
    satirlar = []
    for i, ham in enumerate(_PORT_GIRDILERI):
        s = _ps_lit(ham)
        satirlar.append(
            f'Write-Output ("{i} " + ({PORT_FONK} @({_ps_lit("PEMF_API_PORT=" + ham)})) + " " + '
            f"$(if ((Test-PemfApiPortDegeri_SetupServices {s}).Port) {{ (Test-PemfApiPortDegeri_SetupServices {s}).Port }} else {{ 8000 }}))"
        )
    govde = "function Write-Status($m, $c) { }\n" + "\n".join([kendi, kurulum, *satirlar]) + "\n"
    r = _pwsh_file(tmp_path, "port.ps1", govde)
    assert r.returncode == 0, f"{r.stdout}\n{r.stderr}"
    sonuc = {int(s.split()[0]): s.split()[1:] for s in r.stdout.splitlines() if s.strip()}
    for i, ham in enumerate(_PORT_GIRDILERI):
        beklenen = str(_backend_portu(ham))
        assert sonuc.get(i, [None])[0] == beklenen, (
            f"PEMF_API_PORT={ham!r} → güvenlik duvarı portu {sonuc.get(i)} — backend {beklenen}'de dinler (ortam_portu)"
        )
        assert sonuc[i][0] == sonuc[i][1], f"setup_services.ps1 ile API portu AYRIŞTI ({ham!r}): {sonuc[i]}"


@pytest.mark.parametrize(
    ("ortam", "beklenen"),
    [
        ([], "8000"),
        (["PEMF_HEADLESS=1"], "8000"),
        (["PEMF_API_PORTU=9000"], "8000"),
        (["X_PEMF_API_PORT=9000"], "8000"),
        (["PEMF_API_HOST=0.0.0.0", "PEMF_API_PORT=8123"], "8123"),
    ],
)
def test_KRITIK_API_portu_YALNIZ_PEMF_API_PORT_anahtarindan(tmp_path, ortam, beklenen):
    kod = betik_fonksiyonu(tmp_path, "Test-PemfApiPortDegeri") + "\n" + betik_fonksiyonu(tmp_path, PORT_FONK)
    dizi = ", ".join(_ps_lit(s) for s in ortam)
    kod += f"\n_Olay (\"PORT \" + ({PORT_FONK} @({dizi})))\n"
    satir, _son = surucu_kos(tmp_path, kod, [])
    assert f"PORT {beklenen}" in satir, f"servis ortamı {ortam} → port {satir} (beklenen {beklenen})"


# ── Betik bağlantısı (AST): eski ad-araması geri gelemez, iki çağrı, port servis ortamından, sonuç özete girer ──
_AST = r"""
using namespace System.Management.Automation.Language
$t = $null; $h = $null
$ast = [Parser]::ParseFile(@@BETIK@@, [ref]$t, [ref]$h)
function _FonkIci($n) { $p = $n.Parent; while ($p) { if ($p -is [FunctionDefinitionAst]) { return $true }; $p = $p.Parent }; $false }
function _TryIci($n) { $p = $n.Parent; while ($p) { if ($p -is [TryStatementAst]) { return $true }; $p = $p.Parent }; $false }
function _Arg($c, [string]$ad) {
    for ($i = 0; $i -lt $c.CommandElements.Count; $i++) {
        $e = $c.CommandElements[$i]
        if ($e -is [CommandParameterAst] -and $e.ParameterName -eq $ad) {
            if ($e.Argument) { return $e.Argument } elseif ($i + 1 -lt $c.CommandElements.Count) { return $c.CommandElements[$i + 1] }
        }
    }
    $null
}
function _Deger($e) { if ($e -is [StringConstantExpressionAst]) { $e.Value } elseif ($e) { $e.Extent.Text } else { '' } }
function _Atanan($c) { $p = $c.Parent; while ($p -and -not ($p -is [AssignmentStatementAst])) { $p = $p.Parent }; if ($p) { $p.Left.VariablePath.UserPath } else { '' } }
function _SonraIfte($ad, $sonra) {
    [bool]@($ast.FindAll({ param($n) $n -is [IfStatementAst] -and -not (_FonkIci $n) -and $n.Extent.StartOffset -gt $sonra }, $true) |
        Where-Object { $_.Clauses | Where-Object { $_.Item1.FindAll({ param($v) $v -is [VariableExpressionAst] -and $v.VariablePath.UserPath -eq $ad }, $true) } }).Count
}
$komut = @($ast.FindAll({ param($n) $n -is [CommandAst] }, $true))
$fw = @($komut | Where-Object { "$($_.GetCommandName())" -like '*-NetFirewall*' })
$cagri = @($komut | Where-Object { $_.GetCommandName() -eq @@FONK@@ -and -not (_FonkIci $_) })
$portCagri = @($komut | Where-Object { $_.GetCommandName() -eq @@PORTFONK@@ -and -not (_FonkIci $_) })
$ortamCagri = $komut | Where-Object { $_.Extent.Text -match 'AppEnvironmentExtra' } | Select-Object -First 1
$ortamDeg = ''
if ($ortamCagri) { $y = $ortamCagri.CommandElements | Where-Object { $_ -is [VariableExpressionAst] -and $_.Splatted } | Select-Object -First 1; if ($y) { $ortamDeg = $y.VariablePath.UserPath } }
$portDeg = ''; $portArg = ''
if ($portCagri.Count -eq 1) {
    $portDeg = _Atanan $portCagri[0]
    $a = $portCagri[0].CommandElements | Select-Object -Skip 1 | Select-Object -First 1
    if ($a -is [VariableExpressionAst]) { $portArg = $a.VariablePath.UserPath }
}
$kurallar = @($cagri | ForEach-Object {
    $pe = _Arg $_ 'Port'; $pr = _Arg $_ 'Program'
    [pscustomobject]@{
        ad = _Deger (_Arg $_ 'Ad'); protokol = _Deger (_Arg $_ 'Protokol'); port = _Deger $pe
        port_degisken = $(if ($pe -is [VariableExpressionAst]) { $pe.VariablePath.UserPath } else { '' })
        program = $(if ($pr -is [VariableExpressionAst]) { $pr.VariablePath.UserPath } else { '' })
        hedef = _Atanan $_; sonra = (_SonraIfte (_Atanan $_) $_.Extent.EndOffset)
    } })
$url = @($ast.FindAll({ param($n) $n -is [ExpandableStringExpressionAst] -and $n.Value -match 'localhost:' -and -not (_FonkIci $n) }, $true) |
    ForEach-Object { @($_.NestedExpressions | Where-Object { $_ -is [VariableExpressionAst] } | ForEach-Object { $_.VariablePath.UserPath }) -join ',' })
$sabitUrl = @($ast.FindAll({ param($n) $n -is [StringConstantExpressionAst] -and $n.Value -match 'localhost:\d' }, $true) | ForEach-Object { $_.Value })
[pscustomobject]@{
    hata = @($h | ForEach-Object { $_.Message })
    fonk_disi_fw = @($fw | Where-Object { -not (_FonkIci $_) } | ForEach-Object { $_.Extent.Text })
    new_kosulsuz = @($fw | Where-Object { $_.GetCommandName() -eq 'New-NetFirewallRule' -and -not ((_TryIci $_) -and $_.Extent.Text -match '-ErrorAction\s+Stop') } | ForEach-Object { $_.Extent.Text })
    kurallar = $kurallar; port_cagri = $portCagri.Count; port_deg = $portDeg; port_arg = $portArg; ortam_deg = $ortamDeg
    url = $url; sabit_url = $sabitUrl
} | ConvertTo-Json -Depth 5 -Compress
"""


def test_KRITIK_betik_FW_adimi_icerik_fonksiyonuna_BAGLI_port_TEK_kaynaktan_ve_ozete_girer(tmp_path):
    govde = (
        _AST.replace("@@BETIK@@", _ps_lit(BETIK))
        .replace("@@FONK@@", _ps_lit(FONK))
        .replace("@@PORTFONK@@", _ps_lit(PORT_FONK))
    )
    r = _pwsh_file(tmp_path, "ast.ps1", govde)
    assert r.returncode == 0, f"{r.stdout}\n{r.stderr}"
    a = json.loads(r.stdout.strip().splitlines()[-1])
    assert not a["hata"], f"betik ayrıştırılamadı: {a['hata']}"
    assert not a["fonk_disi_fw"], (
        f"fonksiyon DIŞINDA NetFirewall çağrısı var — adla arayan eski adım geri mi geldi? {a['fonk_disi_fw']}"
    )
    assert not a["new_kosulsuz"], f"New-NetFirewallRule try dışında / -ErrorAction Stop'suz: {a['new_kosulsuz']}"
    kurallar = a["kurallar"] if isinstance(a["kurallar"], list) else [a["kurallar"]]
    gorulen = sorted((k["ad"], k["protokol"].upper()) for k in kurallar)
    assert gorulen == [(API, "TCP"), (KESIF, "UDP")], (
        f"{FONK} betikte API (TCP) + keşif (UDP) için birer kez çağrılmalı (görülen {gorulen}) — güvenlik duvarı adımı bağlı değil"
    )
    assert a["ortam_deg"] and a["port_cagri"] == 1 and a["port_arg"] == a["ortam_deg"], (
        f"API portu servise giden ortamdan (${a['ortam_deg'] or '?'}, AppEnvironmentExtra) hesaplanmıyor: {PORT_FONK} "
        f"{a['port_cagri']} kez, argüman ${a['port_arg'] or '?'}"
    )
    for k in kurallar:
        assert k["program"] == "FirewallProgram", (
            f"{k['ad']} kuralı servis ikilisine ($FirewallProgram) bağlı değil: {k}"
        )
        assert k["hedef"] and k["sonra"], (
            f"{k['ad']} sonucu (${k['hedef'] or '?'}) sonraki bir koşulda kullanılmıyor — kurulum özeti doğrulanamayan kuralı söylemez"
        )
    api = next(k for k in kurallar if k["ad"] == API)
    kesif = next(k for k in kurallar if k["ad"] == KESIF)
    assert api["port_degisken"] and api["port_degisken"] == a["port_deg"], (
        f"API kuralının portu ({api['port']}) servis ortamından hesaplanan değişken (${a['port_deg']}) değil — sabit port mu?"
    )
    assert kesif["port"] == "5051", f"keşif kuralı backend'in keşif portunu (UDP 5051, headless_core) açmıyor: {kesif}"
    url = a["url"] if isinstance(a["url"], list) else [a["url"]]
    assert url and all(a["port_deg"] in u.split(",") for u in url) and not a["sabit_url"], (
        f"kurulum özetindeki URL servis portunu (${a['port_deg']}) göstermiyor: {url} / sabit {a['sabit_url']}"
    )
