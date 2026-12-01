# BoltStation install script — Windows x64
# Gebruik: .\install.ps1 [-Port 4040] [-Dir C:\BoltStation]
param(
    [int]$Port = 4040,
    [string]$Dir = "C:\BoltStation"
)

$ErrorActionPreference = "Stop"
$ScriptDir  = Split-Path -Parent $MyInvocation.MyCommand.Path
$EngineRepo = "https://github.com/pe5jw/station-engine"
$EngineRef  = (Get-Content (Join-Path $ScriptDir "..\engine.lock")).Split(" ")[0]
$PatchDir   = Join-Path $ScriptDir "..\engine-patches"

Write-Host "=== BoltStation installatie ===" -ForegroundColor Cyan
Write-Host "Installatiemap: $Dir"
Write-Host "Engine poort:   $Port"

# Vereisten controleren
if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    Write-Error "FOUT: .NET SDK niet gevonden. Installeer .NET 10 SDK van https://dot.net"
}
$dotnetVer = [int]((dotnet --version).Split('.')[0])
if ($dotnetVer -lt 10) {
    Write-Error "FOUT: .NET 10 of hoger vereist (gevonden: $(dotnet --version))"
}
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Error "FOUT: git niet gevonden. Installeer Git for Windows."
}

# Mappen aanmaken
@("$Dir\engine", "$Dir\frontend", "$Dir\config") | ForEach-Object {
    New-Item -ItemType Directory -Path $_ -Force | Out-Null
}

# ── Stap 1: Station Engine klonen ─────────────────────────────────────────
Write-Host "`n── Stap 1/4: Station Engine klonen..." -ForegroundColor Yellow
$EngineSrc = "$Dir\engine-src"
if (Test-Path "$EngineSrc\.git") {
    Write-Host "   Bestaande kloon gevonden, updaten..."
    git -C $EngineSrc fetch origin
} else {
    git clone $EngineRepo $EngineSrc
}
git -C $EngineSrc checkout -q --force $EngineRef
git -C $EngineSrc clean -fdq

# ── Stap 2: PE5JW-patches toepassen ───────────────────────────────────────
Write-Host "`n── Stap 2/4: PE5JW-patches toepassen..." -ForegroundColor Yellow
Push-Location $EngineSrc
Get-ChildItem "$PatchDir\0[1-9]-*.diff" | Sort-Object Name | ForEach-Object {
    Write-Host "   Patch: $($_.Name)"
    git apply $_.FullName
    if ($LASTEXITCODE -ne 0) { throw "Patch past niet op ${EngineRef}: $($_.Name)" }
}
Pop-Location

# ── Stap 3: Engine bouwen ──────────────────────────────────────────────────
Write-Host "`n── Stap 3/4: Station Engine bouwen (self-contained)..." -ForegroundColor Yellow
$PublishDir = "$Dir\engine\publish"
dotnet publish "$EngineSrc\StationEngine\StationEngine.csproj" `
    -c Release `
    -r win-x64 `
    --self-contained `
    -o $PublishDir `
    -p:PublishSingleFile=true `
    --nologo -v q

# Native libs kopiëren
@("wdsp.dll", "zeus_rade.dll", "zeus_rade_c.dll") | ForEach-Object {
    $lib = $_
    $found = Get-ChildItem $EngineSrc -Recurse -Filter $lib -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) {
        Copy-Item $found.FullName $PublishDir
        Write-Host "   Gekopieerd: $lib"
    }
}

# ── Stap 4: Config wegschrijven ────────────────────────────────────────────
Write-Host "`n── Stap 4/4: Configuratie aanmaken..." -ForegroundColor Yellow
$Config = "$Dir\config\engine.json"
if (-not (Test-Path $Config)) {
    @{
        port    = $Port
        bind    = "loopback"
        webroot = "$Dir\frontend\dist"
        optional = @{
            dxCluster = @{ enabled = $false; host = ""; port = 7300 }
            qrz       = @{ enabled = $false }
            aprsIs    = @{ enabled = $false }
            ntpCheck  = @{ enabled = $false }
        }
    } | ConvertTo-Json -Depth 5 | Set-Content $Config
    Write-Host "   Aangemaakt: $Config"
} else {
    Write-Host "   Bestaande config behouden: $Config"
}

# Start-script aanmaken
@"
@echo off
for /f "tokens=*" %%p in ('powershell -Command "(Get-Content '$Config' | ConvertFrom-Json).port"') do set PORT=%%p
for /f "tokens=*" %%b in ('powershell -Command "(Get-Content '$Config' | ConvertFrom-Json).bind"') do set BIND=%%b
for /f "tokens=*" %%w in ('powershell -Command "(Get-Content '$Config' | ConvertFrom-Json).webroot"') do set WEBROOT=%%w

echo Station Engine starten op poort %PORT%...
start "" "$Dir\engine\publish\StationEngine.exe" --port %PORT% --bind %BIND% --webroot "%WEBROOT%"
timeout /t 2 /nobreak >nul

echo BoltStation frontend starten...
set BOLTSTATION_ENGINE_URL=http://127.0.0.1:%PORT%
start "" "$Dir\frontend\BoltStation.exe"
"@ | Set-Content "$Dir\start.bat"

Write-Host ""
Write-Host "╔══════════════════════════════════════════╗" -ForegroundColor Green
Write-Host "║  BoltStation installatie voltooid!       ║" -ForegroundColor Green
Write-Host "╚══════════════════════════════════════════╝" -ForegroundColor Green
Write-Host ""
Write-Host "Starten:   $Dir\start.bat"
Write-Host "Config:    $Config"
Write-Host "Engine:    $Dir\engine\publish\StationEngine.exe"
Write-Host ""
Write-Host "Frontend binary nog installeren:"
Write-Host "  Kopieer BoltStation.exe naar $Dir\frontend\"
