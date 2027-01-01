<#
  setup.ps1 — PEMF Vet GELİŞTİRİCİ ortamını depodan kurar (C1 · istem 91 · Y364-6 · Y365 · PLAN-C §e). Ürün (sahadaki kurulum) DEĞİL.
  Windows PowerShell 5.1 ve PowerShell 7 ile çalışır. Hiçbir adım pencere / UAC açmaz.

  Yeni makine:
    git clone <depo> <KÖK>\guii ; cd <KÖK>\guii
    .\tools\dev\setup.ps1 -Kaynak E:\PEMF-cevrimdisi -Cevrimdisi     # internetsiz (çevrimdışı paket: tools\release\offline_package.ps1)
    .\tools\dev\setup.ps1                                            # internetli (python.org / PyPI / npm / crates.io; SHA-256 doğrulamalı)
    .\tools\dev\test.ps1 -Tam
  Yalnız denetim (hiçbir şey yazmaz):  .\tools\dev\setup.ps1 -SadeceDogrula

  Sıra: 1 ön koşul tablosu (git · node · rustc · arm-none-eabi-gcc — sürümler tools\ci\ci_contract.json'dan, CI ile tek kaynak)
        2 Python: <KÖK>\python.exe (depo kökünün ÜSTÜ, Y355 — bütün worktree'ler paylaşır). VARSA üstüne yazılmaz (sürüm farklıysa KIRMIZI).
          Yoksa gömülü zip + dev.msi (C başlıkları + python3XY.lib — Cython kod koruması) + pip tekerleği: önce paketten, yoksa ağdan;
          SHA-256 = tools\python\python-version.json, tutmazsa DURUR.
        3 Paketler: tools\python\lock\{build,runtime,test,dev}.txt — `pip install --no-deps --require-hashes` (önce build kilidi;
          kaynak paketler --no-build-isolation ile onunla derlenir). Paketle `--no-index`.
        4 npm ci: frontend\ui (--legacy-peer-deps) · frontend\web · frontend\dema-simulator (paketle --offline + paket önbelleği)
        5 cargo: paketle <KÖK>\.cargo\config.toml → <KÖK>\.cargo-vendor (yalnız -Cevrimdisi; internetliyse cargo kendisi indirir)
        6 Modeller: -ModelKaynagi <dizin> (assets\models\ai_models kopyası) ya da internetle tools\release\restore_assets.ps1
        7 git: pre-commit kancası (kurulur VE denenir) · sır şablonları skip-worktree (secrets_backup.py sir-korumasi) · i18n TR tabanı · backend\server\bin\nssm
        8 Doğrulama tablosu: Python sürümü · pip check · kilit ↔ kurulu (eksik / sürüm farkı KIRMIZI) · kilit kuralları · npm · cargo ·
          model SHA · Cython başlıkları
  Sırlar (secrets_backup.py restore, gh auth login, imza anahtarı) tasarım gereği makineye özel — elle (docs\CLEAN-MACHINE.md).
  Çıkış: 0 = KIRMIZI yok · 1 = en az bir KIRMIZI (her satır EYLEM söyler).
#>
[CmdletBinding()]
param(
    [string]$Kaynak = $env:PEMF_CEVRIMDISI_KAYNAK,
    [switch]$Cevrimdisi,
    [switch]$SadeceDogrula,
    [string]$Kok,
    [string]$ModelKaynagi,
    [switch]$ModelAtla,
    [switch]$NpmAtla,
    [switch]$YalnizPython,
    [switch]$KilitSha8Yaz
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2
$Depo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not $Kok) {
    # KÖK = depo kökünün üstü (Y355). Worktree düzeni KÖK\is\<ad> (TK1) → bir üstte python.exe varsa orası.
    $Kok = Split-Path -Parent $Depo
    $ust = Split-Path -Parent $Kok
    if (-not (Test-Path (Join-Path $Kok 'python.exe')) -and $ust -and (Test-Path (Join-Path $ust 'python.exe')) -and (Test-Path (Join-Path $Depo '.git') -PathType Leaf)) { $Kok = $ust }
}
$Py = Join-Path $Kok 'python.exe'
$env:PYTHONIOENCODING = 'utf-8'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$Surum = Get-Content (Join-Path $Depo 'tools\python\python-version.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$PyAd = 'python' + (($Surum.python -split '\.')[0..1] -join '')   # python311 — _pth / .lib adı sürümden türer
$CiS = Get-Content (Join-Path $Depo 'tools\ci\ci_contract.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$NpmProjeleri = @(
    @{ Yol = 'frontend\ui'; Ek = @('--legacy-peer-deps') },
    @{ Yol = 'frontend\web'; Ek = @() },
    @{ Yol = 'frontend\dema-simulator'; Ek = @() }
)  # launcher\app npm projesi değil (yalnız artık package-lock.json)
$Kilitler = @('build', 'lock', 'test', 'dev')
$Sonuc = New-Object System.Collections.ArrayList

function Satir([string]$Ad, [string]$Durum, [string]$Ayrinti) {
    [void]$Sonuc.Add([pscustomobject]@{ Ad = $Ad; Durum = $Durum; Ayrinti = $Ayrinti })
    $renk = @{ TAMAM = 'Green'; UYARI = 'Yellow'; KIRMIZI = 'Red'; ATLANDI = 'DarkGray' }[$Durum]
    Write-Host ("[{0}] {1}: {2}" -f $Durum, $Ad, $Ayrinti) -ForegroundColor $renk
}
function Adim([string]$Baslik) { Write-Host ""; Write-Host "== $Baslik" -ForegroundColor Cyan }
function Kos([string]$Exe, [string[]]$Argv) {
    # Çıktı ekrana (Out-Host) — fonksiyonun dönüş değerine KARIŞMAZ; yalnız çıkış kodu döner.
    $ErrorActionPreference = 'Continue'
    & $Exe @Argv | Out-Host
    return $LASTEXITCODE
}
function Cikti([string]$Exe, [string[]]$Argv) {
    # PS 5.1: 'Stop' + 2>&1 yerel komutun stderr satırını hata sayıp DURDURUR → burada yerel 'Continue'.
    $ErrorActionPreference = 'Continue'
    $m = ((& $Exe @Argv 2>&1) | ForEach-Object { "$_" }) -join "`n"
    return [pscustomobject]@{ Rc = $LASTEXITCODE; Metin = $m.Trim() }
}
function Ilk([string]$Metin, [int]$N) { return ((($Metin -split "`n") | Select-Object -First $N) -join ' · ') }
function Son([string]$Metin, [int]$N) { return ((($Metin -split "`n") | Select-Object -Last $N) -join ' · ') }
function Surumu([string]$Komut, [string[]]$Argv) {
    if (-not (Get-Command $Komut -ErrorAction SilentlyContinue)) { return $null }
    return (Ilk (Cikti $Komut $Argv).Metin 1)
}
function BagMi([string]$Yol) {
    if (-not (Test-Path -LiteralPath $Yol)) { return $false }
    return [bool]((Get-Item -LiteralPath $Yol -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)
}

function KilitYolu([string]$Grup) {
    # tools\python\lock_hash.py DOSYA ile AYNI
    return (Join-Path $Depo ("tools\python\lock\{0}.txt" -f $(if ($Grup -eq 'lock') { 'runtime' } else { $Grup })))
}
function KilitSha8 {
    # tools\python\lock_hash.py kilitsha8 ile AYNI tanım: grup sırası lock,test,dev,build; ad + "\n" + içerik (CRLF → LF);
    # sonra EK_KILITLER (npm + cargo, K1): etiket + "\n" + dış paketlerin parmak izleri (dosya sırasıyla, "\n" ayraçlı) + "\n".
    $ms = New-Object System.IO.MemoryStream
    foreach ($g in @('lock', 'test', 'dev', 'build')) {
        $b = [Text.Encoding]::UTF8.GetBytes("requirements-$g.txt`n")
        $ms.Write($b, 0, $b.Length)
        $c = [IO.File]::ReadAllBytes((KilitYolu $g))
        $t = New-Object System.Collections.Generic.List[byte]
        for ($i = 0; $i -lt $c.Length; $i++) {
            if ($c[$i] -eq 13 -and ($i + 1) -lt $c.Length -and $c[$i + 1] -eq 10) { continue }
            $t.Add($c[$i])
        }
        $a = $t.ToArray()
        $ms.Write($a, 0, $a.Length)
    }
    $npmIz = '"integrity": "([^"]+)"'
    foreach ($e in @(
            @('npm-ui', 'frontend\ui\package-lock.json', $npmIz),
            @('npm-web', 'frontend\web\package-lock.json', $npmIz),
            @('npm-dema', 'frontend\dema-simulator\package-lock.json', $npmIz),
            @('cargo-launcher', 'launcher\Cargo.lock', '(?m)^checksum = "([0-9a-f]{64})"'))) {
        $izler = @([regex]::Matches([IO.File]::ReadAllText((Join-Path $Depo $e[1])), $e[2]) | ForEach-Object { $_.Groups[1].Value })
        if ($izler.Count -eq 0) { throw "$($e[1]) içinde paket parmak izi yok. EYLEM: dosyayı depodan geri alın" }
        $a = [Text.Encoding]::UTF8.GetBytes($e[0] + "`n" + ($izler -join "`n") + "`n")
        $ms.Write($a, 0, $a.Length)
    }
    $h = [Security.Cryptography.SHA256]::Create().ComputeHash($ms.ToArray())
    return -join ($h[0..3] | ForEach-Object { $_.ToString('x2') })
}

function PaketBul {
    # -Kaynak: paket dizini (paket.json) · ya da altında <kilitsha8>\ · ya da pemf-cevrimdisi-<kilitsha8>-pN.zip parçaları (KÖK\.kur-paket'e açılır)
    if (-not $Kaynak) { return $null }
    $sha8 = KilitSha8
    $adaylar = @($Kaynak, (Join-Path $Kaynak $sha8))
    foreach ($d in $adaylar) {
        if (Test-Path (Join-Path $d 'paket.json')) {
            $p = Get-Content (Join-Path $d 'paket.json') -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($p.kilitsha8 -ne $sha8) {
                throw "çevrimdışı paket BAYAT: paket kilitsha8=$($p.kilitsha8), depo kilitleri=$sha8. EYLEM: güncel paketi kullanın ya da internetli makinede tools\release\offline_package.ps1 ile yeniden üretin"
            }
            return (Resolve-Path $d).Path
        }
    }
    $parcalar = @(Get-ChildItem -Path $Kaynak -Filter "pemf-cevrimdisi-$sha8-p*.zip" -ErrorAction SilentlyContinue | Sort-Object Name)
    if ($parcalar.Count -gt 0) {
        $hedef = Join-Path $Kok ".kur-paket\$sha8"
        if (-not (Test-Path (Join-Path $hedef 'paket.json'))) {
            New-Item -ItemType Directory -Force -Path $hedef | Out-Null
            # Windows 10 1803+ yerleşik tar.exe (bsdtar) zip açar ve 27 bin dosyada Expand-Archive'den kat kat hızlıdır (ölçüldü: PS 5.1
            # Expand-Archive ~6 dk); yoksa Expand-Archive.
            $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
            foreach ($z in $parcalar) {
                Write-Host "  parça açılıyor: $($z.Name)"
                if (Test-Path $tar) {
                    if ((Kos $tar @('-xf', $z.FullName, '-C', $hedef)) -ne 0) { throw "$($z.Name) açılamadı (tar.exe). EYLEM: parçayı yeniden indirin" }
                }
                else { Expand-Archive -LiteralPath $z.FullName -DestinationPath $hedef -Force }
            }
        }
        return $hedef
    }
    throw "-Kaynak '$Kaynak' içinde kilitsha8=$sha8 paketi yok (paket.json / pemf-cevrimdisi-$sha8-p*.zip). EYLEM: doğru paketi verin ya da -Kaynak'sız (internetli) kurun"
}

function DosyaGetir($o, [string]$PaketDizini, [string]$Indir) {
    $yol = $null
    if ($PaketDizini) {
        $aday = Join-Path $PaketDizini ("python\" + $o.ad)
        if (Test-Path $aday) { $yol = $aday }
    }
    if (-not $yol) {
        if ($Cevrimdisi) { throw "çevrimdışı kip ama $($o.ad) pakette yok. EYLEM: -Kaynak'a tam paketi verin" }
        New-Item -ItemType Directory -Force -Path $Indir | Out-Null
        $yol = Join-Path $Indir $o.ad
        Write-Host "  indiriliyor: $($o.url)"
        Invoke-WebRequest -UseBasicParsing -Uri $o.url -OutFile $yol
    }
    $h = (Get-FileHash -Algorithm SHA256 -LiteralPath $yol).Hash.ToLower()
    if ($h -ne $o.sha256) {
        throw "$($o.ad) SHA-256 TUTMADI (beklenen $($o.sha256), gelen $h). EYLEM: dosyayı yeniden indirin / paketi yeniden kopyalayın — python-version.json'u değiştirmeyin"
    }
    return $yol
}

if ($KilitSha8Yaz) { KilitSha8; exit 0 }   # tanı + kapı (PS ↔ lock_hash.py kilitsha8 AYNI)

# ---------------------------------------------------------------- 1. ön koşullar
function OnKosullar {
    Adim "1) Ön koşullar (tools\ci\ci_contract.json ile aynı sürümler)"
    $g = Surumu 'git' @('--version')
    if ($g) { Satir 'git' 'TAMAM' $g } else { Satir 'git' 'KIRMIZI' 'yok. EYLEM: winget install Git.Git (ya da tools\dev\bootstrap.ps1)' }
    if ($YalnizPython) { return }
    $n = Surumu 'node' @('--version')
    if (-not $n) { Satir 'node' 'KIRMIZI' "yok. EYLEM: Node $($CiS.ci_node) LTS kurun (tools\dev\bootstrap.ps1)" }
    elseif ($n -match '^v(\d+)\.' -and $Matches[1] -eq [string]$CiS.ci_node) { Satir 'node' 'TAMAM' $n }
    else { Satir 'node' 'UYARI' "$n — CI Node $($CiS.ci_node) ile koşar (fark davranış farkı doğurabilir)" }
    $r = Surumu 'rustc' @('--version')
    if (-not $r) { Satir 'rustc' 'KIRMIZI' "yok. EYLEM: rustup ile $($CiS.urun_rust) kurun (tools\dev\bootstrap.ps1)" }
    elseif ($r -match ('^rustc ' + [regex]::Escape($CiS.urun_rust) + '\b')) { Satir 'rustc' 'TAMAM' $r }
    else { Satir 'rustc' 'UYARI' "$r — başlatıcı ürünü rustc $($CiS.urun_rust) ile derlenir (CY2). EYLEM: rustup toolchain install $($CiS.urun_rust)" }
    $a = Surumu 'arm-none-eabi-gcc' @('--version')
    if (-not $a) { Satir 'arm-none-eabi-gcc' 'UYARI' "yok — yalnız kart yazılımı derlemesi için (CI $($CiS.ci_arm_gcc)). EYLEM: Arm GNU Toolchain kurun" }
    elseif ($a -match [regex]::Escape(($CiS.ci_arm_gcc -replace '\.rel\d+$', ''))) { Satir 'arm-none-eabi-gcc' 'TAMAM' $a }
    else { Satir 'arm-none-eabi-gcc' 'UYARI' "$a — CI $($CiS.ci_arm_gcc) ile derler" }
}

# ---------------------------------------------------------------- 2. Python
function PythonKur([string]$PaketDizini) {
    Adim "2) Python $($Surum.python) → $Py"
    if (Test-Path $Py) {
        $v = (Cikti $Py @('-I', '-c', "import sys; print('%d.%d.%d' % sys.version_info[:3])")).Metin
        if ($v -ne $Surum.python) {
            Satir 'Python' 'KIRMIZI' "var ama sürüm $v ≠ $($Surum.python) — setup.ps1 var olan Python'un ÜSTÜNE YAZMAZ. EYLEM: başka -Kok seçin ya da o Python'u elle kaldırın"
            return $false
        }
        Satir 'Python' 'TAMAM' "var ($v) — yeniden kurulmadı"
    }
    else {
        $indir = Join-Path $Kok '.kur-indir'
        $zip = DosyaGetir $Surum.gomulu_zip $PaketDizini $indir
        New-Item -ItemType Directory -Force -Path $Kok | Out-Null
        Expand-Archive -LiteralPath $zip -DestinationPath $Kok -Force
        $pth = Join-Path $Kok "$PyAd._pth"
        $icerik = [IO.File]::ReadAllText($pth) -replace '(?m)^#\s*import site\s*$', 'import site'
        [IO.File]::WriteAllText($pth, $icerik, (New-Object Text.ASCIIEncoding))
        Satir 'Python' 'TAMAM' "gömülü zip açıldı + 'import site' (SHA-256 doğrulandı)"
    }
    if (-not (Test-Path (Join-Path $Kok "libs\$PyAd.lib"))) {
        $msi = DosyaGetir $Surum.gelistirici_msi $PaketDizini (Join-Path $Kok '.kur-indir')
        if ((Kos $Py @('-I', (Join-Path $Depo 'tools\python\msi_get.py'), $msi, $Kok)) -ne 0) { Satir 'dev.msi' 'KIRMIZI' 'açılamadı (yukarıdaki EYLEM)'; return $false }
        Satir 'dev.msi' 'TAMAM' "include\ + libs\$PyAd.lib (Cython kod koruması)"
    }
    $pipVar = (Kos $Py @('-I', '-m', 'pip', '--version')) -eq 0
    if (-not $pipVar) {
        $whl = DosyaGetir $Surum.pip $PaketDizini (Join-Path $Kok '.kur-indir')
        # `python <whl>\pip install` Windows'ta REDDEDİLİR (pip argv[0]='pip' görünce "python -m pip kullanın" der — temiz-oda provasında
        # ölçüldü) → tekerlek sys.path'e konup pip runpy ile modül olarak koşulur (argv[0] = pip\__main__.py).
        $onyukle = "import sys, runpy; w = sys.argv.pop(1); sys.path.insert(0, w); runpy.run_module('pip', run_name='__main__', alter_sys=True)"
        if ((Kos $Py @('-I', '-c', $onyukle, $whl, 'install', '--no-index', '--disable-pip-version-check', '--no-warn-script-location', $whl)) -ne 0) {
            Satir 'pip' 'KIRMIZI' 'tekerlekten kurulamadı'; return $false
        }
        Satir 'pip' 'TAMAM' "$($Surum.pip.surum) (get-pip.py gerekmedi)"
    }
    $ind = Join-Path $Kok '.kur-indir'
    if (Test-Path $ind) { Remove-Item -Recurse -Force -LiteralPath $ind }
    return $true
}

# ---------------------------------------------------------------- 3. paketler
function PaketleriKur([string]$PaketDizini) {
    Adim "3) Python paketleri (hash'li kilitler, --require-hashes)"
    $ortak = @('-I', '-m', 'pip', 'install', '--disable-pip-version-check', '--no-warn-script-location', '--no-deps', '--require-hashes')
    if ($PaketDizini) { $ortak += @('--no-index', '--find-links', (Join-Path $PaketDizini 'tekerlekler')) }
    else { $ortak += @('--extra-index-url', $Surum.torch_dizini) }
    if ((Kos $Py ($ortak + @('-r', (KilitYolu 'build')))) -ne 0) { Satir 'pip build kilidi' 'KIRMIZI' 'kurulamadı'; return }
    $rc = Kos $Py ($ortak + @('--no-build-isolation', '-r', (KilitYolu 'lock'), '-r', (KilitYolu 'test'), '-r', (KilitYolu 'dev')))
    if ($rc -ne 0) {
        $pd = @($Surum.pypi_disi.PSObject.Properties | Where-Object { $_.Name -ne 'aciklama' } | ForEach-Object { "$($_.Name)==$($_.Value.surum)" }) -join ', '
        $eylem = if ($PaketDizini) { 'paketi `offline_package.ps1 -Dogrula` ile denetleyin' } else { "PyPI'den kalkmış sürümler ($pd) yalnız çevrimdışı pakette — -Kaynak verin" }
        Satir 'pip kilitler' 'KIRMIZI' "çıkış $rc. EYLEM: $eylem"
        return
    }
    Satir 'pip kilitler' 'TAMAM' "build + lock + test + dev kuruldu"
}

# ---------------------------------------------------------------- 4. npm
function NpmKur([string]$PaketDizini) {
    Adim "4) npm ci"
    if ($NpmAtla) { Satir 'npm' 'ATLANDI' '-NpmAtla'; return }
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Satir 'npm' 'KIRMIZI' 'npm yok (Node). EYLEM: ön koşul 1'; return }
    $ek = @()
    if ($PaketDizini -and $Cevrimdisi) {
        # Paketin npm önbelleği npm'in KENDİ önbellek dizinine EKLENİR (var olan girdi ezilmez, hiçbir şey silinmez): sonraki npm ci'lar
        # (derleme betiklerininki dahil — build_backend_exe.ps1 frontend\ui'de her derlemede npm ci koşar) da ağsız çalışır.
        $onb = (Cikti 'npm' @('config', 'get', 'cache')).Metin
        $rb = Cikti 'robocopy' @((Join-Path $PaketDizini 'npm-onbellek'), $onb, '/E', '/XC', '/XN', '/XO', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:1', '/W:1')
        if ($rb.Rc -ge 8) { Satir 'npm önbelleği' 'KIRMIZI' "robocopy çıkış $($rb.Rc) → $onb"; return }
        Satir 'npm önbelleği' 'TAMAM' "$onb (pakettekiler eklendi; çevrimdışı derleme için npm_config_offline=true)"
        $ek = @('--offline')
    }
    foreach ($p in $NpmProjeleri) {
        $d = Join-Path $Depo $p.Yol
        if (BagMi (Join-Path $d 'node_modules')) {
            Satir "npm $($p.Yol)" 'KIRMIZI' 'node_modules bir BAĞ (junction) — npm ci hedefin İÇİNİ siler. EYLEM: bağı kaldırın, sonra yeniden koşun'
            continue
        }
        Push-Location $d
        try { $rc = Kos 'npm' (@('ci', '--no-audit', '--no-fund') + $p.Ek + $ek) } finally { Pop-Location }
        if ($rc -eq 0) { Satir "npm $($p.Yol)" 'TAMAM' 'npm ci' } else { Satir "npm $($p.Yol)" 'KIRMIZI' "npm ci çıkış $rc" }
    }
}

# ---------------------------------------------------------------- 5. cargo
function CargoKur([string]$PaketDizini) {
    Adim "5) cargo (vendor)"
    if (-not ($PaketDizini -and $Cevrimdisi)) { Satir 'cargo vendor' 'ATLANDI' 'internetli kurulum — cargo crates.io''dan kendisi indirir'; return }
    $v = Join-Path $PaketDizini 'cargo-vendor'
    if (-not (Test-Path $v)) { Satir 'cargo vendor' 'KIRMIZI' 'pakette cargo-vendor\ yok'; return }
    $cfg = Join-Path $Kok '.cargo\config.toml'
    if ((Test-Path $cfg) -and -not ((Get-Content $cfg -Raw) -match '(?:setup|kur)\.ps1 \(C1\)')) {
        Satir 'cargo vendor' 'KIRMIZI' "$cfg zaten var (setup.ps1'in değil) — üstüne yazılmadı. EYLEM: içeriği birleştirin"
        return
    }
    $hedef = Join-Path $Kok '.cargo-vendor'
    if (-not (Test-Path $hedef)) { Copy-Item -Recurse -LiteralPath $v -Destination $hedef }
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $cfg) | Out-Null
    $toml = (Get-Content (Join-Path $PaketDizini 'cargo-vendor.toml') -Raw).Replace('{VENDOR}', ($hedef -replace '\\', '/'))
    [IO.File]::WriteAllText($cfg, "# setup.ps1 (C1) — çevrimdışı crate kaynağı; silinirse cargo crates.io'ya döner`n" + $toml, (New-Object Text.UTF8Encoding $false))
    Satir 'cargo vendor' 'TAMAM' "$cfg → $hedef"
}

# ---------------------------------------------------------------- 6. modeller
function ModelKur {
    Adim "6) AI modelleri (assets\models\ai_models)"
    if ($ModelAtla) { Satir 'modeller' 'ATLANDI' '-ModelAtla'; return }
    $hedef = Join-Path $Depo 'assets\models\ai_models'
    if ($ModelKaynagi) {
        $rb = Cikti 'robocopy' @($ModelKaynagi, $hedef, '/E', '/XC', '/XN', '/XO', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:1', '/W:1')
        if ($rb.Rc -ge 8) { Satir 'modeller' 'KIRMIZI' "robocopy çıkış $($rb.Rc)"; return }
        Satir 'modeller' 'TAMAM' "$ModelKaynagi kopyalandı (var olan dosyalar korunur)"
    }
    elseif (-not $Cevrimdisi) {
        $rc = Kos 'powershell' @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $Depo 'tools\release\restore_assets.ps1'))
        if ($rc -eq 0) { Satir 'modeller' 'TAMAM' 'tools\release\restore_assets.ps1' } else { Satir 'modeller' 'KIRMIZI' "restore_assets.ps1 çıkış $rc" }
    }
    else { Satir 'modeller' 'UYARI' 'çevrimdışı ve -ModelKaynagi yok — modeller kurulmadı (testlerin bir kısmı ve derleme modelsiz KIRMIZI). EYLEM: -ModelKaynagi <ai_models kopyası>' }
}

# ---------------------------------------------------------------- 7. git kancaları + sır koruması
function KayittakiPythonYollari {
    # `<KÖK>\python.exe` kaydı okumaz (._pth); pre-commit'in ondan kurduğu sanal ortam okur ve standart kitaplığı oradan yükler.
    $kisa = ($Surum.python -split '\.')[0..1] -join '.'
    return @(foreach ($kovan in 'HKCU:', 'HKLM:') {
        $a = Get-Item "$kovan\Software\Python\PythonCore\$kisa\PythonPath" -ErrorAction SilentlyContinue
        if ($a) { [string]$a.GetValue('') }
    })
}
$KancaAyari = 'tools/ci/pre-commit-config.yaml'   # kökte değil: pre-commit onu yalnız -c ile bulur
function KancaDene {
    # Kurulu kanca çalışmayabilir: ortamı ilk çalıştırmada kurulur ve o hata ilk `git commit`te çıkardı.
    $c = Cikti $Py @('-I', '-m', 'pre_commit', 'run', '-c', $KancaAyari, '--files', 'pyproject.toml')
    if ($c.Rc -eq 0) { Satir 'pre-commit' 'TAMAM' 'kanca kurulu ve çalışıyor (gitleaks + ruff + büyük dosya)'; return }
    $kayit = @(KayittakiPythonYollari)
    if ($c.Metin -match 'DLL load failed' -and $kayit) {
        Satir 'pre-commit' 'KIRMIZI' "kanca kuruldu ama ÇALIŞMIYOR: kayıt defterindeki başka bir Python ($($kayit -join ' · ')) sanal ortamı bozuyor. EYLEM: kancayı kaydı olmayan bir Python sürümünden kurun: <python.exe> -m pre_commit install -c $KancaAyari"
        return
    }
    $durum = if ($Cevrimdisi) { 'UYARI' } else { 'KIRMIZI' }
    Satir 'pre-commit' $durum "kanca kuruldu ama ÇALIŞMIYOR (çıkış $($c.Rc)): $(Son $c.Metin 4). EYLEM: hatayı giderip yineleyin (kanca ortamları ilk çalıştırmada internetten kurulur): $Py -m pre_commit run -c $KancaAyari --files pyproject.toml"
}
function GitKur {
    Adim "7) git: pre-commit · sır koruması · i18n tabanı · nssm"
    $git = Join-Path $Depo '.git'
    if (Test-Path $git -PathType Container) {
        Push-Location $Depo
        try {
            $rc = Kos $Py @('-I', '-m', 'pre_commit', 'install', '-c', $KancaAyari)
            if ($rc -eq 0) { KancaDene } else { Satir 'pre-commit' 'KIRMIZI' "install çıkış $rc" }
        }
        finally { Pop-Location }
        Push-Location $Depo
        try { $rc = Kos $Py @('-I', '.\tools\build\secrets_backup.py', 'sir-korumasi') } finally { Pop-Location }
        if ($rc -eq 0) { Satir 'sır koruması' 'TAMAM' 'skip-worktree' } else { Satir 'sır koruması' 'KIRMIZI' "secrets_backup.py sir-korumasi çıkış $rc" }
    }
    else { Satir 'pre-commit' 'ATLANDI' '.git dizin değil (worktree / kopya) — kancalar ana depoda kurulur' }
}

# ---------------------------------------------------------------- 8. doğrulama
function Dogrula {
    Adim "8) Doğrulama tablosu"
    if (-not (Test-Path $Py)) { Satir 'Python' 'KIRMIZI' "$Py yok. EYLEM: .\tools\dev\setup.ps1"; return }
    $v = (Cikti $Py @('-I', '-c', "import sys; print('%d.%d.%d' % sys.version_info[:3])")).Metin
    if ($v -eq $Surum.python) { Satir 'Python sürümü' 'TAMAM' $v } else { Satir 'Python sürümü' 'KIRMIZI' "$v ≠ $($Surum.python)" }
    $c = Cikti $Py @('-I', (Join-Path $Depo 'tools\python\lock_hash.py'), 'pip-check', '--python', $Py)
    if ($c.Rc -eq 0) { Satir 'pip check' 'TAMAM' $c.Metin } else { Satir 'pip check' 'KIRMIZI' (Ilk $c.Metin 3) }
    $s = Cikti $Py @('-I', (Join-Path $Depo 'tools\python\lock_hash.py'), 'sapma', '--python', $Py)
    if ($s.Rc -eq 0) { Satir 'kilit ↔ kurulu' 'TAMAM' (Ilk $s.Metin 1) } else { Satir 'kilit ↔ kurulu' 'KIRMIZI' (Ilk $s.Metin 4) }
    $d = Cikti $Py @('-I', (Join-Path $Depo 'tools\python\lock_hash.py'), 'denetle')
    if ($d.Rc -eq 0) { Satir 'kilit kuralları' 'TAMAM' $d.Metin } else { Satir 'kilit kuralları' 'KIRMIZI' (Ilk $d.Metin 3) }
    if ((Test-Path (Join-Path $Kok 'include\Python.h')) -and (Test-Path (Join-Path $Kok "libs\$PyAd.lib"))) { Satir 'Cython başlıkları' 'TAMAM' 'include\ + libs\' }
    else { Satir 'Cython başlıkları' 'KIRMIZI' "include\Python.h / libs\$PyAd.lib yok — compile_pyd derleyemez. EYLEM: .\tools\dev\setup.ps1 (dev.msi)" }
    if ($YalnizPython) { return }
    foreach ($p in $NpmProjeleri) {
        $nm = Join-Path (Join-Path $Depo $p.Yol) 'node_modules'
        if (BagMi $nm) { Satir "node_modules $($p.Yol)" 'UYARI' 'bağ (junction)' }
        elseif (Test-Path $nm) { Satir "node_modules $($p.Yol)" 'TAMAM' 'var' }
        else { Satir "node_modules $($p.Yol)" 'KIRMIZI' 'yok. EYLEM: .\tools\dev\setup.ps1' }
    }
    if (Get-Command cargo -ErrorAction SilentlyContinue) {
        $cm = Cikti 'cargo' @('metadata', '--format-version', '1', '--locked', '--offline', '--manifest-path', (Join-Path $Depo 'launcher\Cargo.toml'))
        if ($cm.Rc -eq 0) { Satir 'cargo crate''leri' 'TAMAM' 'cargo metadata --locked --offline' }
        else { Satir 'cargo crate''leri' 'KIRMIZI' 'eksik crate (çevrimdışı). EYLEM: internetle `cargo fetch --locked` ya da -Kaynak -Cevrimdisi' }
    }
    Push-Location $Depo
    try { $m = Cikti $Py @('-I', 'tools\release\model_seal.py', '--dogrula', 'assets\models\ai_models') } finally { Pop-Location }
    if ($m.Rc -eq 0) { Satir 'model SHA' 'TAMAM' (Son $m.Metin 1) }
    elseif ($ModelAtla) { Satir 'model SHA' 'UYARI' 'modeller kurulmadı (-ModelAtla)' }
    else { Satir 'model SHA' 'KIRMIZI' (Son $m.Metin 2) }
    $taban = if ($env:PEMF_I18N_TABAN) { $env:PEMF_I18N_TABAN } else { Join-Path $Kok 'DENETIM\I18N\taban-tr-metinler.json' }
    if (Test-Path $taban) { Satir 'i18n TR tabanı' 'TAMAM' $taban } else { Satir 'i18n TR tabanı' 'UYARI' "yok ($taban) — K-2 TR gerilemesi kapısı bu makinede koşmaz (yayın / denetim makinesinde ŞART). EYLEM: PEMF_I18N_TABAN" }
    $nssm = Join-Path $Depo 'backend\server\bin\nssm\nssm.exe'
    if (Test-Path $nssm) { Satir 'backend\server\bin\nssm' 'TAMAM' 'var' } else { Satir 'backend\server\bin\nssm' 'UYARI' 'yok — yalnız Windows hizmeti kurulumu / derlemesi için. EYLEM: nssm 2.24 win64 nssm.exe → backend\server\bin\nssm\' }
}

# ---------------------------------------------------------------- akış
Write-Host "PEMF setup.ps1 · depo $Depo · KÖK $Kok" -ForegroundColor Cyan
try {
    OnKosullar
    if (-not $SadeceDogrula) {
        if ($Cevrimdisi) { $env:PIP_NO_INDEX = '1'; $env:npm_config_offline = 'true'; $env:CARGO_NET_OFFLINE = 'true' }
        $paket = PaketBul
        if ($Cevrimdisi -and -not $paket) { throw "-Cevrimdisi için -Kaynak <çevrimdışı paket> gerekli" }
        if ($paket) { Satir 'çevrimdışı paket' 'TAMAM' "$paket (kilitsha8 $(KilitSha8))" }
        if (PythonKur $paket) {
            PaketleriKur $paket
            if ($paket) {
                $dg = Cikti $Py @('-I', (Join-Path $Depo 'tools\release\offline_package.py'), 'dogrula', $paket)
                if ($dg.Rc -eq 0) { Satir 'paket SHA256SUMS' 'TAMAM' $dg.Metin } else { Satir 'paket SHA256SUMS' 'KIRMIZI' (Ilk $dg.Metin 3) }
            }
            if (-not $YalnizPython) {
                NpmKur $paket
                CargoKur $paket
                ModelKur
                GitKur
            }
        }
    }
    Dogrula
}
catch {
    Satir 'setup.ps1' 'KIRMIZI' $_.Exception.Message
}
$k = @($Sonuc | Where-Object { $_.Durum -eq 'KIRMIZI' })
$u = @($Sonuc | Where-Object { $_.Durum -eq 'UYARI' })
Write-Host ""
Write-Host ("SONUÇ: {0} satır · KIRMIZI {1} · UYARI {2}" -f $Sonuc.Count, $k.Count, $u.Count) -ForegroundColor $(if ($k.Count) { 'Red' } else { 'Green' })
if ($k.Count) { exit 1 }
exit 0
