# Snelkoppelingen voor BoltStation en de BoltContestSuite (Windows).
#
#   .\snelkoppelingen.ps1 [-Dir C:\BoltStation] [-GeenBureaublad] [-Verwijder]
#   (of dubbelklik snelkoppelingen.cmd naast BoltStation)
#
# Zoekt in de BoltStation-map (standaard: de map van dit script, dus waar je de releasezip ook
# uitpakt; anders C:\BoltStation) en in de map daarnaast naar:
#   frontend\BoltStation.exe        BoltStation
#   not1mm\not1mm.exe               Not1MM
#   renfield\renfield.exe           Renfield (Renfield-plus, opent een terminalvenster)
#   boltcluster\boltcluster.exe     BoltCluster
#
# Maakt in het Startmenu de map "BoltContestSuite" met een snelkoppeling per gevonden programma
# plus "Contest starten" (BoltStation, BoltCluster en Not1MM in één keer; wat al draait wordt niet
# nog eens gestart), en dezelfde snelkoppelingen op het bureaublad. Opnieuw draaien mag altijd.
param(
    [string]$Dir = "",
    [switch]$GeenBureaublad,
    [switch]$Verwijder
)
$ErrorActionPreference = "Stop"

$Programs = [Environment]::GetFolderPath("Programs")
$Desktop  = [Environment]::GetFolderPath("Desktop")      # ook als die "Bureaublad" heet of in OneDrive staat
$Folder   = Join-Path $Programs "BoltContestSuite"
$Names    = "BoltStation", "Contest starten", "Not1MM", "Renfield", "BoltCluster"

if ($Verwijder) {
    if (Test-Path $Folder) { Remove-Item -Recurse -Force $Folder }
    foreach ($n in $Names) { Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $Desktop "$n.lnk") }
    Write-Host "Snelkoppelingen verwijderd."
    return
}

if (-not $Dir) {
    $here = Split-Path -Parent $MyInvocation.MyCommand.Path
    # in de repo staat dit script in scripts\; in het releasepakket naast start.cmd
    foreach ($d in $here, "C:\BoltStation") {
        if ((Test-Path (Join-Path $d "frontend\BoltStation.exe")) -or (Test-Path (Join-Path $d "not1mm\not1mm.exe")) -or
            (Test-Path (Join-Path $d "renfield\renfield.exe")) -or (Test-Path (Join-Path $d "boltcluster\boltcluster.exe"))) { $Dir = $d; break }
    }
    if (-not $Dir) { throw "Geen BoltStation-map gevonden. Geef hem op met -Dir." }
}
$Dir = (Resolve-Path $Dir).Path
Write-Host "BoltStation-map: $Dir"

$Parent = Split-Path -Parent $Dir
# Een releasezip pak je uit tot een eigen map (BoltStation\, not1mm\, renfield\, boltcluster\).
# Daarom ook naast de BoltStation-map zoeken, bv. D:\Radio\BoltStation en D:\Radio\not1mm.
function Find($rel) {
    foreach ($base in $Dir, $Parent) {
        if (-not $base) { continue }
        $p = Join-Path $base $rel
        if (Test-Path $p) { return (Resolve-Path $p).Path }
    }
    $null
}
$BS = Find "frontend\BoltStation.exe"
$N1 = Find "not1mm\not1mm.exe"
$RF = Find "renfield\renfield.exe"
$BC = Find "boltcluster\boltcluster.exe"
if (-not ($BS -or $N1 -or $RF -or $BC)) { throw "Geen BoltStation of contest-programma's gevonden in $Dir" }

# Contest starten: BoltStation eerst (Not1MM en BoltCluster praten via TCI met de engine).
# Wat al draait (zelfde exe-naam) wordt overgeslagen. Wacht na het starten van BoltStation tot de
# engine luistert (poort uit config\engine.json, max. 20 s).
$Port = 4040
$cfg = Join-Path $Dir "config\engine.json"
if (Test-Path $cfg) { try { $p = (Get-Content $cfg -Raw | ConvertFrom-Json).port; if ($p) { $Port = [int]$p } } catch {} }
$StartCmd = Join-Path $Dir "contest-start.cmd"
$cmd = @"
@echo off
rem BoltStation, BoltCluster en Not1MM starten (gemaakt door snelkoppelingen.ps1)
cd /d "%~dp0"
call :start BoltStation.exe "$BS" && call :wacht
call :start boltcluster.exe "$BC"
call :start not1mm.exe "$N1"
exit /b 0

:start
if "%~2"=="" exit /b 1
if not exist "%~2" exit /b 1
tasklist /fi "imagename eq %~1" /nh 2>nul | find /i "%~1" >nul && exit /b 1
start "" /d "%~dp2." "%~f2"
exit /b 0

:wacht
powershell -NoProfile -Command "for(`$i=0;`$i -lt 20;`$i++){try{(New-Object Net.Sockets.TcpClient).Connect('127.0.0.1',$Port);exit}catch{Start-Sleep 1}}"
exit /b 0
"@
# cmd wil CRLF (met alleen LF gaan sprongen naar :labels soms mis)
[IO.File]::WriteAllText($StartCmd, ($cmd -replace "`r?`n", "`r`n"), [Text.Encoding]::ASCII)

$Shell = New-Object -ComObject WScript.Shell
New-Item -ItemType Directory -Force -Path $Folder | Out-Null
$made = @()
function Link($name, $target, $arguments, $workdir, $icon, $description, $minimized) {
    $lnk = Join-Path $Folder "$name.lnk"
    $s = $Shell.CreateShortcut($lnk)
    $s.TargetPath = $target
    if ($arguments) { $s.Arguments = $arguments }
    $s.WorkingDirectory = $workdir
    if ($icon) { $s.IconLocation = "$icon,0" }
    $s.Description = $description
    if ($minimized) { $s.WindowStyle = 7 }
    $s.Save()
    $script:made += $name
    Write-Host "   Startmenu: $name"
}

if ($BS) { Link "BoltStation" $BS $null (Split-Path $BS) $BS "Hermes-Lite 2 bediening" $false }
if ($BS -or $N1 -or $BC) {
    $icon = if ($BS) { $BS } elseif ($N1) { $N1 } else { $BC }
    Link "Contest starten" $env:ComSpec "/c `"$StartCmd`"" $Dir $icon "BoltStation, BoltCluster en Not1MM in één keer" $true
}
if ($N1) { Link "Not1MM" $N1 $null (Split-Path $N1) $N1 "Contestlogger (BoltStation-build)" $false }
if ($RF) { Link "Renfield" $RF $null (Split-Path $RF) $RF "Multi-op logserver (Renfield-plus)" $false }
if ($BC) { Link "BoltCluster" $BC $null (Split-Path $BC) $BC "DX-spots naar BoltStation en Not1MM" $false }

# De oude losse snelkoppeling uit install.ps1 zit nu in de map
Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $Programs "BoltStation.lnk")

if (-not $GeenBureaublad) {
    foreach ($n in $made) { Copy-Item -Force (Join-Path $Folder "$n.lnk") (Join-Path $Desktop "$n.lnk") }
    Write-Host "   ook op het bureaublad"
}

if (-not $N1) { Write-Host "   (Not1MM niet gevonden: pak not1mm-...-windows-x64.zip uit in $Dir of ernaast)" -ForegroundColor Yellow }
if (-not $RF) { Write-Host "   (Renfield niet gevonden: pak renfield-...-windows-x64.zip uit in $Dir of ernaast)" -ForegroundColor Yellow }
if (-not $BC) { Write-Host "   (BoltCluster niet gevonden: pak boltcluster-...-windows-x64.zip uit in $Dir of ernaast)" -ForegroundColor Yellow }
Write-Host "Klaar. Verwijderen: snelkoppelingen.ps1 -Verwijder"
