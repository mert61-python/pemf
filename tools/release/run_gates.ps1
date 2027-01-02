# =============================================================================
# PEMF - YAYIN KAPILARINI YAN YANA KOSTURUR (Y877, hiz). Nokta ile yuklenir: . (Join-Path $PSScriptRoot 'run_gates.ps1')
# YALNIZ ASCII: publish_release.ps1 bunu Windows PowerShell 5.1'de de yukler (4A-1.6).
# -----------------------------------------------------------------------------
# Kapilar (yerel suit, GitHub kosusu, mutasyon, kart, paket yolu, cevrimdisi paket) birbirinin sonucunu kullanmaz; sirayla kosmalari yalniz
# zaman kaybiydi ve ilk kirmizi digerlerini gizliyordu. Her kapi ayri gizli surecte baslar, HEPSI beklenir, ciktilar verilen sirayla
# basilir. Bir kapi bile 0'dan farkli biterse, baslayamazsa ya da cikis kodu okunamazsa butun nedenler tek hatada firlatilir:
# cagiran hicbir sey yazmadan / yuklemeden DURUR. Atlama anahtari YOK.
# Kapi: tools/build/tests/test_Y877_gates_run_side_by_side.py
# =============================================================================

# Windows komut satiri kurali (CommandLineToArgvW): tirnaktan onceki ters boluler ikilenir. 5.1'de ProcessStartInfo.ArgumentList yok.
function ConvertTo-KomutArgumani {
  param([string]$Deger)
  if ($Deger -and $Deger -notmatch '[\s"]') { return $Deger }
  return '"' + (($Deger -replace '(\\*)"', '$1$1\"') -replace '(\\+)$', '$1$1') + '"'
}

# Bu betigi kosan kabugun kendisi (pwsh 7 ya da powershell 5.1) ile bir .ps1 kapisi: PATH'e guvenmez.
function New-BetikKapisi {
  param([string]$Ad, [string]$Betik, [string[]]$Argumanlar = @(), [string]$Hata)
  $kabuk = (Get-Process -Id $PID).Path
  return @{ Ad = $Ad; Program = $kabuk; Hata = $Hata
    Argumanlar = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $Betik) + $Argumanlar }
}

# Kapinin ciktisi: baska bir surec (yetim cocuk) dosyayi hala acik tutsa da okunur.
function Read-KapiCiktisi {
  param([string]$Yol)
  $akis = New-Object IO.FileStream($Yol, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]'ReadWrite, Delete')
  try { return (New-Object IO.StreamReader($akis, [Text.Encoding]::UTF8)).ReadToEnd().TrimEnd() } finally { $akis.Dispose() }
}

# Sureci ve butun torunlarini kapatir: once surecin KENDISI, sonra cocuklari. taskkill /T agacin resmini once cekiyordu, tam o anda dogan
# torun sahipsiz kaliyordu; olmus surec ise yeni cocuk acamaz. Yabanci surece dokunulmaz: tutamak acikken surec numarasi yeniden verilmez,
# cocuk annesinden once dogmus olamaz, acilan surecin dogum saati listedekiyle ayni olmalidir.
function Stop-KapiAgaci {
  param([Diagnostics.Process]$Kok)
  $duzey = @($Kok)
  while ($duzey.Count -gt 0) {
    $olen = @{}
    foreach ($s in $duzey) {
      $olen[[int]$s.Id] = $s.StartTime
      try { $s.Kill() } catch { Write-Verbose "surec zaten bitmis: $($s.Id)" }
      $null = $s.WaitForExit(5000)
    }
    $cocuk = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CreationDate | Where-Object {
        $_.CreationDate -and $olen.ContainsKey([int]$_.ParentProcessId) -and $_.CreationDate -ge $olen[[int]$_.ParentProcessId].AddMilliseconds(-1) })
    $duzey = @(foreach ($c in $cocuk) {
        try {
          $s = [Diagnostics.Process]::GetProcessById([int]$c.ProcessId)
          $null = $s.Handle
          if ([Math]::Abs(($s.StartTime - $c.CreationDate).TotalMilliseconds) -lt 2) { $s }
        } catch { Write-Verbose "surec listelendikten sonra bitti: $($c.ProcessId)" }
      })
  }
}

# Kapilar: @{ Ad; Program; Argumanlar; Hata } ('{0}' = cikis kodu). Hepsi 0 ise sessizce doner, degilse firlatir.
function Invoke-KapilarYanYana {
  param([object[]]$Kapilar, [string]$Dizin)
  if (-not $Kapilar -or $Kapilar.Count -eq 0) { throw "Yayin kapisi listesi BOS - yayin DURDU (Y877)." }
  $gecici = Join-Path ([IO.Path]::GetTempPath()) ('pemf-kapi-' + [Guid]::NewGuid().ToString('N'))
  $null = New-Item -ItemType Directory -Path $gecici
  $kosan = @()
  $dusen = @()
  try {
    foreach ($k in $Kapilar) {
      $cikti = Join-Path $gecici "$($kosan.Count).txt"
      $komut = (@($k.Argumanlar) | ForEach-Object { ConvertTo-KomutArgumani $_ }) -join ' '
      try {
        $surec = Start-Process -FilePath $k.Program -ArgumentList $komut -WorkingDirectory $Dizin -WindowStyle Hidden -PassThru `
          -RedirectStandardOutput $cikti -RedirectStandardError "$cikti.hata" -ErrorAction Stop
      } catch { throw "Yayin kapisi BASLATILAMADI: $($k.Ad) ($($k.Program)) - yayin DURDU (Y877). $($_.Exception.Message)" }
      $null = $surec.Handle   # tutamak alinmazsa surec bittikten sonra ExitCode bos doner
      $kosan += @{ Kapi = $k; Surec = $surec; Cikti = $cikti; Saat = [Diagnostics.Stopwatch]::StartNew() }
      Write-Host "[KAPI] basladi: $($k.Ad)"
    }
    $bekleyen = $kosan
    while ($bekleyen.Count -gt 0) {
      $kalan = @()
      foreach ($b in $bekleyen) {
        if ($b.Surec.WaitForExit(100)) { Write-Host "[KAPI] bitti: $($b.Kapi.Ad) (cikis=$($b.Surec.ExitCode), $([int]$b.Saat.Elapsed.TotalSeconds) sn)" }
        else { $kalan += $b }
      }
      $bekleyen = $kalan
    }
    foreach ($b in $kosan) {
      Write-Host "----- $($b.Kapi.Ad) -----"
      foreach ($yol in @($b.Cikti, "$($b.Cikti).hata")) { $metin = Read-KapiCiktisi $yol; if ($metin) { Write-Host $metin } }
      $kod = $b.Surec.ExitCode
      if ($kod -ne 0) { $dusen += ($b.Kapi.Hata -f $(if ($null -eq $kod) { 'yok' } else { $kod })) }
    }
  } finally {
    # Yarida kesilen ya da baslatilamayan dizi: yalniz BURADA baslatilan surecler agaciyla kapatilir, yetim suit kalmaz.
    foreach ($b in $kosan) {
      if ($b.Surec.HasExited) { continue }
      try { Stop-KapiAgaci $b.Surec } catch { Write-Host "!!! [KAPI] $($b.Kapi.Ad): cocuk surecleri aranamadi, elle bakin: $($_.Exception.Message)" }
    }
    Remove-Item -LiteralPath $gecici -Recurse -Force -ErrorAction SilentlyContinue
  }
  foreach ($n in $dusen) { Write-Host "!!! $n" }   # kabuk uzun hatayi pencere genisliginde boler; neden burada tek satir kalir
  if ($dusen.Count -gt 0) { throw ($dusen -join "`n") }
}
