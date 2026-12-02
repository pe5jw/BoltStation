# BoltStation — installatie op Windows x64
#
#   .\scripts\install.ps1 [-Dir C:\BoltStation] [-Port 4040] [-EngineOnly] [-AppOnly] [-ForceEngine]
#
# De engine wordt alleen opnieuw gebouwd als engine.lock of engine-patches\ veranderd
# zijn sinds de vorige keer (of met -ForceEngine). -AppOnly slaat de engine altijd over.
#
# 1. haalt station-engine op (vaste versie uit engine.lock)
# 2. past engine-patches\ toe
# 3. bouwt de engine (self-contained, .NET 10 SDK nodig)
# 4. bouwt de BoltStation-app (Node 20+, Rust en VS Build Tools nodig; overslaan met -EngineOnly)
# 5. schrijft config\engine.json, start.bat en een snelkoppeling in het Startmenu
param(
    [string]$Dir = "C:\BoltStation",
    [int]$Port = 4040,
    [switch]$EngineOnly,
    [switch]$AppOnly,
    [switch]$ForceEngine
)
$ErrorActionPreference = "Stop"

$RepoDir    = Resolve-Path (Join-Path $PSScriptRoot "..")
$EngineRepo = "https://github.com/pe5jw/station-engine"
$EngineRef  = ((Get-Content (Join-Path $RepoDir "engine.lock") -TotalCount 1) -split "\s+")[0]

function Need($cmd, $hint) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "'$cmd' niet gevonden. $hint" }
}
function Run($exe, [string[]]$argv) {
    & $exe @argv
    if ($LASTEXITCODE -ne 0) { throw "$exe $($argv -join ' ') mislukt (exit $LASTEXITCODE)" }
}

if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") { throw "Alleen Windows x64 wordt ondersteund." }
if ($AppOnly -and ($EngineOnly -or $ForceEngine)) { throw "-AppOnly gaat niet samen met -EngineOnly of -ForceEngine." }

$Publish  = Join-Path $Dir "engine\publish"
$StampFile = Join-Path $Publish ".boltstation-build"

# Vingerafdruk van alles waar de engine-build van afhangt.
function EngineStamp {
    $parts = @((Get-FileHash (Join-Path $RepoDir "engine.lock")).Hash)
    Get-ChildItem (Join-Path $RepoDir "engine-patches") -File |
        Where-Object { $_.Name -match '^\d\d-.+\.diff$' } | Sort-Object Name |
        ForEach-Object { $parts += "$($_.Name)=$((Get-FileHash $_.FullName).Hash)" }
    $parts -join ";"
}
$Stamp = EngineStamp
$EngineCurrent = (Test-Path (Join-Path $Publish "StationEngine.exe")) -and
                 (Test-Path $StampFile) -and ((Get-Content $StampFile -Raw).Trim() -eq $Stamp)

if ($AppOnly) {
    if (-not (Test-Path (Join-Path $Publish "StationEngine.exe"))) { throw "Geen engine in $Publish; draai eerst zonder -AppOnly." }
    $BuildEngine = $false
} elseif ($EngineOnly -or $ForceEngine) {
    $BuildEngine = $true
} else {
    $BuildEngine = -not $EngineCurrent
}

Write-Host "=== BoltStation installatie ===" -ForegroundColor Cyan
Write-Host "map: $Dir   poort: $Port   engine: $EngineRef"
"engine", "frontend", "config" | ForEach-Object { New-Item -ItemType Directory -Force -Path (Join-Path $Dir $_) | Out-Null }

# Draaiende BoltStation/engine houdt bestanden vast; eerst netjes stoppen.
$running = Get-Process -Name "BoltStation", "StationEngine" -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($Dir, [StringComparison]::OrdinalIgnoreCase) }
if ($running) {
    Write-Host "   BoltStation draait nog; wordt gestopt" -ForegroundColor Yellow
    $running | Stop-Process -Force
    Start-Sleep -Seconds 1
}

if (-not $BuildEngine) {
    Write-Host "`n── 1-3/5 engine overgeslagen ($(if ($AppOnly) { '-AppOnly' } else { 'engine.lock en patches ongewijzigd' }))" -ForegroundColor Yellow
} else {
Need git "Installeer Git for Windows."
Need dotnet "Installeer de .NET 10 SDK: https://dot.net"
if ([int]((dotnet --version).Split('.')[0]) -lt 10) { throw ".NET 10 SDK nodig (gevonden $(dotnet --version))." }

# ── 1. engine-broncode ────────────────────────────────────────────────────
Write-Host "`n── 1/5 engine-broncode ophalen" -ForegroundColor Yellow
$Src = Join-Path $Dir "engine-src"
if (Test-Path (Join-Path $Src ".git")) { Run git @("-C", $Src, "fetch", "-q", "origin") }
else { Run git @("-c", "core.autocrlf=false", "clone", "-q", $EngineRepo, $Src) }
Run git @("-C", $Src, "config", "core.autocrlf", "false")
Run git @("-C", $Src, "checkout", "-q", "--force", $EngineRef)
Run git @("-C", $Src, "clean", "-fdq")

# ── 2. patches ────────────────────────────────────────────────────────────
Write-Host "── 2/5 patches toepassen" -ForegroundColor Yellow
# Let op: -Filter kent geen [0-9]; daarom filteren met een regex.
$Patches = Get-ChildItem (Join-Path $RepoDir "engine-patches") -File |
    Where-Object { $_.Name -match '^\d\d-.+\.diff$' } | Sort-Object Name
if ($Patches.Count -eq 0) { throw "Geen patches gevonden in engine-patches\" }
foreach ($patch in $Patches) {
    Write-Host "   $($patch.Name)"
    & git -C $Src apply --ignore-whitespace $patch.FullName
    if ($LASTEXITCODE -ne 0) { throw "$($patch.Name) past niet op $EngineRef" }
}

# ── 3. engine bouwen ──────────────────────────────────────────────────────
Write-Host "── 3/5 engine bouwen (kan enkele minuten duren)" -ForegroundColor Yellow
if (Test-Path $Publish) { Remove-Item -Recurse -Force $Publish }
Run dotnet @("publish", (Join-Path $Src "StationEngine\StationEngine.csproj"),
    "-c", "Release", "-r", "win-x64", "--self-contained", "true", "-o", $Publish, "--nologo", "-v", "q")

# Firewall: de HL2 stuurt UDP naar de engine. Met Tailscale/VPN staat het netwerk vaak
# op "Openbaar" en blokkeert Windows dat. Regelnaam = die waar de engine zelf op controleert.
$EngineExe = Join-Path $Publish "StationEngine.exe"
$RuleName  = "ZeusSDR (HPSDR receive)"
Write-Host "   firewall-regel voor de engine (Windows vraagt om toestemming)"
$fw = "netsh advfirewall firewall delete rule name=`"$RuleName`" | Out-Null; " +
      "netsh advfirewall firewall add rule name=`"$RuleName`" dir=in action=allow program=`"$EngineExe`" enable=yes profile=any"
try {
    $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($fw))
    Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList "-NoProfile", "-EncodedCommand", $enc
} catch {
    Write-Warning "Firewall-regel niet toegevoegd ($($_.Exception.Message)). Kan later via de knop in BoltStation."
}

# Controle: zit de webroot-patch echt in de gebouwde engine?
$dll = [IO.File]::ReadAllBytes((Join-Path $Publish "StationEngine.dll"))
$needle = [Text.Encoding]::Unicode.GetBytes("--webroot")
$hex = [BitConverter]::ToString($dll)
if (-not $hex.Contains([BitConverter]::ToString($needle))) {
    throw "De gebouwde engine bevat de BoltStation-patches niet. Installatie gestopt."
}
Write-Host "   patches zitten in de engine"
Set-Content -Encoding ASCII $StampFile $Stamp
}

# ── 4. BoltStation-app bouwen ─────────────────────────────────────────────
$App = Join-Path $Dir "frontend\BoltStation.exe"
if (-not $EngineOnly) {
    Write-Host "── 4/5 BoltStation bouwen" -ForegroundColor Yellow
    Need npm "Installeer Node.js 20 of nieuwer."
    Need cargo "Installeer Rust via https://rustup.rs (met de MSVC-toolchain)."
    Push-Location (Join-Path $RepoDir "frontend")
    try {
        Run npm @("ci", "--no-audit", "--no-fund")
        Run npx @("tauri", "build", "--no-bundle")
    } finally { Pop-Location }
    Copy-Item (Join-Path $RepoDir "frontend\src-tauri\target\release\boltstation.exe") $App -Force
    # De engine serveert deze bestanden zelf (--webroot): zelfde origin als de API.
    $Dist = Join-Path $Dir "frontend\dist"
    if (Test-Path $Dist) { Remove-Item -Recurse -Force $Dist }
    Copy-Item (Join-Path $RepoDir "frontend\dist") $Dist -Recurse
} else {
    Write-Host "── 4/5 BoltStation overgeslagen (-EngineOnly)" -ForegroundColor Yellow
}

# ── 5. config + start ─────────────────────────────────────────────────────
Write-Host "── 5/5 configuratie" -ForegroundColor Yellow
$Cfg = Join-Path $Dir "config\engine.json"
if (-not (Test-Path $Cfg)) {
    [ordered]@{
        port              = $Port
        bind              = "loopback"
        nativeAudioOutput = $true
        optional          = [ordered]@{
            dxCluster = [ordered]@{ enabled = $false; host = ""; port = 7300 }
            qrz       = @{ enabled = $false }
            aprsIs    = @{ enabled = $false }
            ntpCheck  = @{ enabled = $false }
        }
    } | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 $Cfg
    Write-Host "   $Cfg aangemaakt"
} else {
    Write-Host "   bestaande $Cfg behouden"
}

@"
@echo off
rem BoltStation start de engine zelf (en stopt hem bij afsluiten).
cd /d "$Dir"
if exist "frontend\BoltStation.exe" (
  start "" "frontend\BoltStation.exe"
) else (
  "engine\publish\StationEngine.exe" --port $Port --bind loopback --native-audio-output true
)
"@ | Set-Content -Encoding ASCII (Join-Path $Dir "start.bat")

if (Test-Path $App) {
    $lnk = Join-Path ([Environment]::GetFolderPath("Programs")) "BoltStation.lnk"
    $sh = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
    $sh.TargetPath = $App
    $sh.WorkingDirectory = Join-Path $Dir "frontend"
    $sh.Save()
    Write-Host "   snelkoppeling in het Startmenu aangemaakt"
}

Write-Host "`nKlaar. Starten: $Dir\start.bat of via het Startmenu." -ForegroundColor Green
