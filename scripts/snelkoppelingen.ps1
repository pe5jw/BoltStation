# Snelkoppelingen voor BoltStation en de BoltContestSuite (Windows).
#
#   .\snelkoppelingen.ps1 [-Dir C:\BoltStation] [-GeenBureaublad] [-Verwijder]
#   (of dubbelklik snelkoppelingen.cmd naast BoltStation, of in de map van Not1MM-plus of Renfield-plus)
#
# Zoekt in de BoltStation-map (standaard: de map van dit script, dus waar je de releasezip ook
# uitpakt; anders C:\BoltStation) en in de map daarnaast naar:
#   frontend\BoltStation.exe        BoltStation
#   not1mm\not1mm.exe               Not1MM
#   renfield\renfield.exe           Renfield (Renfield-plus, opent een terminalvenster)
#   boltcluster\boltcluster.exe     BoltCluster
#   BoltSimBridge\BoltSimBridge.exe BoltSimBridge
#   BoltTRXsim\BoltTRXsim.exe       BoltTRXsim
#   boltvoice\venv\                BoltVoice (alleen via install.ps1 -Voice)
#
# Maakt in het Startmenu de map "BoltContestSuite" met een snelkoppeling per gevonden programma
# plus BoltContest, BoltMMContest en BoltTest (meer programma's in één keer; wat al draait wordt niet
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
$Names    = "BoltStation", "BoltContest", "BoltMMContest", "BoltTest", "Not1MM-plus", "Renfield-plus", "Renfield-plus (N1MM)", "BoltCluster", "BoltSimBridge", "BoltTRXsim", "BoltVoice", "Contest starten", "Not1MM", "Renfield"   # laatste drie: oude namen

if ($Verwijder) {
    if (Test-Path $Folder) { Remove-Item -Recurse -Force $Folder }
    foreach ($n in $Names) { Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $Desktop "$n.lnk") }
    Write-Host "Snelkoppelingen verwijderd."
    return
}

if (-not $Dir) {
    $here = Split-Path -Parent $MyInvocation.MyCommand.Path
    # in de repo staat dit script in scripts\; in het releasepakket naast start.cmd, en in de zips van
    # Not1MM-plus en Renfield-plus naast het programma: dan is de map erboven de gezamenlijke map
    if ((Test-Path (Join-Path $here "not1mm-plus.exe")) -or (Test-Path (Join-Path $here "renfield-plus.exe"))) {
        $here = Split-Path -Parent $here
        $bolt = Join-Path $here "BoltStation"
        if (-not (Test-Path (Join-Path $here "frontend\BoltStation.exe")) -and (Test-Path (Join-Path $bolt "frontend\BoltStation.exe"))) { $here = $bolt }
    }
    foreach ($d in $here, "C:\BoltStation") {
        if ((Test-Path (Join-Path $d "frontend\BoltStation.exe")) -or (Test-Path (Join-Path $d "boltcluster\boltcluster.exe")) -or
            (Test-Path (Join-Path $d "BoltSimBridge\BoltSimBridge.exe")) -or (Test-Path (Join-Path $d "BoltTRXsim\BoltTRXsim.exe")) -or
            (Test-Path (Join-Path $d "not1mm*")) -or (Test-Path (Join-Path $d "renfield*"))) { $Dir = $d; break }
    }
    if (-not $Dir) { throw "Geen BoltStation-map gevonden. Geef hem op met -Dir." }
}
$Dir = (Resolve-Path $Dir).Path
Write-Host "BoltStation-map: $Dir"

$Parent = Split-Path -Parent $Dir
# Een releasezip pak je uit tot een eigen map (BoltStation\, not1mm\, renfield\, boltcluster\).
# Daarom ook naast de BoltStation-map zoeken, bv. D:\Radio\BoltStation en D:\Radio\not1mm.
# Not1MM en Renfield heten in de suite ook not1mm-plus / renfield-plus: beide namen accepteren.
function Find([string[]]$rels) {
    foreach ($base in $Dir, $Parent) {
        if (-not $base) { continue }
        foreach ($rel in $rels) {
            $p = Join-Path $base $rel
            if (Test-Path $p) { return (Resolve-Path $p).Path }
        }
    }
    $null
}
$BS = Find "frontend\BoltStation.exe"
$N1 = Find "not1mm-plus\not1mm-plus.exe", "not1mm-plus\not1mm.exe", "not1mm\not1mm-plus.exe", "not1mm\not1mm.exe"
$RF = Find "renfield-plus\renfield-plus.exe", "renfield-plus\renfield.exe", "renfield\renfield-plus.exe", "renfield\renfield.exe"
$BC = Find "boltcluster\boltcluster.exe"
$SB = Find "BoltSimBridge\BoltSimBridge.exe"
$TS = Find "BoltTRXsim\BoltTRXsim.exe"
$BV = Find "boltvoice\venv\Scripts\pythonw.exe"
if (-not ($BS -or $N1 -or $RF -or $BC -or $SB -or $TS -or $BV)) { throw "Geen BoltStation of contest-programma's gevonden in $Dir" }

# Meer programma's in één keer, telkens in de volgorde waarin ze elkaar nodig hebben:
#   BoltContest    BoltStation, BoltCluster, Not1MM-plus
#   BoltMMContest  eerst Renfield-plus (eigen venster, met monitor), dan BoltContest
#   BoltTest       eerst BoltTRXsim en BoltSimBridge, dan BoltMMContest
# Wat al draait (zelfde exe-naam) wordt overgeslagen. Elk programma krijgt max. 20 s tot zijn poort luistert
# (BoltStation: poort uit config\engine.json), anders vinden de volgende het niet.
$Port = 4040
$cfg = Join-Path $Dir "config\engine.json"
if (Test-Path $cfg) { try { $p = (Get-Content $cfg -Raw | ConvertFrom-Json).port; if ($p) { $Port = [int]$p } } catch {} }
$StartCmd = Join-Path $Dir "contest-start.cmd"
$cmd = @"
@echo off
rem BoltContest, BoltMMContest (mm) en BoltTest (test) starten (gemaakt door snelkoppelingen.ps1)
cd /d "%~dp0"
if /i "%~1"=="test" (
  call :start BoltTRXsim.exe "$TS" && call :wacht 4061
  call :start BoltSimBridge.exe "$SB" "--start" && call :wacht 4060
)
if /i "%~1"=="test" call :renfield
if /i "%~1"=="mm" call :renfield
call :start BoltStation.exe "$BS" && call :wacht $Port
call :start boltcluster.exe "$BC"
call :start $(if ($N1) { Split-Path -Leaf $N1 } else { "not1mm.exe" }) "$N1"
exit /b 0

:renfield
rem Niet met --web: dan stopt de logserver zodra iemand de webpagina sluit of ververst
call :start $(if ($RF) { Split-Path -Leaf $RF } else { "renfield.exe" }) "$RF" "--monitor 0.0.0.0 8100" || exit /b 0
call :wacht 8100
start "" http://127.0.0.1:8100/
exit /b 0

:start
if "%~2"=="" exit /b 1
if not exist "%~2" exit /b 1
tasklist /fi "imagename eq %~1" /nh 2>nul | find /i "%~1" >nul && exit /b 1
start "" /d "%~dp2." "%~f2" %~3
exit /b 0

:wacht
powershell -NoProfile -Command "for(`$i=0;`$i -lt 20;`$i++){try{(New-Object Net.Sockets.TcpClient).Connect('127.0.0.1',%~1);exit}catch{Start-Sleep 1}}"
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
function Samen($name, $what, $icon, $description) {   # /c ""pad" wat": cmd haalt de buitenste aanhalingstekens weg
    Link $name $env:ComSpec "/c `"`"$StartCmd`" $what`"" $Dir $icon $description $true
}
$basis = @($BS, $N1, $BC | Where-Object { $_ }).Count
$icon = if ($BS) { $BS } elseif ($N1) { $N1 } else { $BC }
# met één programma valt er niets samen te starten
if ($basis -ge 2) { Samen "BoltContest" "contest" $icon "BoltStation, BoltCluster en Not1MM-plus in één keer" }
if ($RF -and $basis) { Samen "BoltMMContest" "mm" $RF "Multi-op: Renfield-plus (met monitor), BoltStation, BoltCluster en Not1MM-plus" }
if (($SB -or $TS) -and $basis) { Samen "BoltTest" "test" $(if ($TS) { $TS } else { $SB }) "Alle programma's in de juiste volgorde, met BoltTRXsim en BoltSimBridge" }
if ($N1) { Link "Not1MM-plus" $N1 $null (Split-Path $N1) $N1 "Contestlogger (BoltStation-build)" $false }
if ($RF) { Link "Renfield-plus" $RF $null (Split-Path $RF) $RF "Multi-op logserver (Renfield met BoltStation-verbeteringen)" $false }
# Alleen in het Startmenu: wie geen N1MM gebruikt heeft hem niet nodig op het bureaublad
if ($RF) { Link "Renfield-plus (N1MM)" $RF "--n1mm --monitor 0.0.0.0 8100" (Split-Path $RF) $RF "Contest-monitor voor een N1MM Logger+-netwerk" $false }
if ($BC) { Link "BoltCluster" $BC $null (Split-Path $BC) $BC "DX-spots naar BoltStation en Not1MM-plus" $false }
if ($SB) { Link "BoltSimBridge" $SB $null (Split-Path $SB) $SB "Een andere radio dan de HL2 in BoltStation, via Hamlib" $false }
if ($TS) { Link "BoltTRXsim" $TS $null (Split-Path $TS) $TS "Radiosimulator om BoltSimBridge te testen" $false }
if ($BV) {   # draait in een eigen Python, dus het icoon is een los bestand
    $bvDir = Split-Path (Split-Path (Split-Path $BV))
    $ico = Join-Path $bvDir "boltvoice.ico"
    Link "BoltVoice" $BV "-m boltvoice" $bvDir $(if (Test-Path $ico) { $ico }) "Spraak voor de DVK-macro's en de letters van Not1MM-plus" $false
}

# De oude losse snelkoppeling uit install.ps1 zit nu in de map; oude namen weg
Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $Programs "BoltStation.lnk")
foreach ($old in "Contest starten", "Not1MM", "Renfield") {
    Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $Folder "$old.lnk")
    if (-not $GeenBureaublad) { Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $Desktop "$old.lnk") }
}

if (-not $GeenBureaublad) {
    foreach ($n in $made | Where-Object { $_ -ne "Renfield-plus (N1MM)" }) { Copy-Item -Force (Join-Path $Folder "$n.lnk") (Join-Path $Desktop "$n.lnk") }
    Write-Host "   ook op het bureaublad"
}

# Windows onthoudt iconen per pad: na een nieuwe build bleef het oude icoon van hetzelfde programma staan
try {
    & (Join-Path $env:WINDIR "System32\ie4uinit.exe") -show
    Add-Type -Namespace BoltStation -Name Shell -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, uint f, IntPtr a, IntPtr b);'
    [BoltStation.Shell]::SHChangeNotify(0x08000000, 0x1000, [IntPtr]::Zero, [IntPtr]::Zero)   # SHCNE_ASSOCCHANGED, SHCNF_FLUSH
} catch { Write-Host "   (iconen niet ververst: $($_.Exception.Message))" -ForegroundColor Yellow }

if (-not $N1) { Write-Host "   (Not1MM-plus niet gevonden: pak not1mm-plus-...-windows-x64.zip uit in $Dir of ernaast)" -ForegroundColor Yellow }
if (-not $RF) { Write-Host "   (Renfield-plus niet gevonden: pak renfield-plus-...-windows-x64.zip uit in $Dir of ernaast)" -ForegroundColor Yellow }
if (-not $BC) { Write-Host "   (BoltCluster niet gevonden: pak boltcluster-...-windows-x64.zip uit in $Dir of ernaast)" -ForegroundColor Yellow }
Write-Host "Klaar. Verwijderen: snelkoppelingen.ps1 -Verwijder"
