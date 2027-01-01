# BoltStation — installatie op Windows x64
#
#   .\scripts\install.ps1                  alle programma's
#   .\scripts\install.ps1 -Renfield        alleen Renfield-plus; meer opties samen mag ook: -Renfield -Not1MM
#
# Kiezen wat je installeert of bijwerkt (zonder een van deze opties: alles):
#   -BoltStation      engine en app              -EngineOnly / -AppOnly: alleen dat deel ervan
#   -Not1MM           Not1MM-plus                <Dir>\not1mm-plus
#   -Renfield         Renfield-plus              <Dir>\renfield-plus; controleert ook de Windows-firewall
#   -BoltCluster      BoltCluster                <Dir>\boltcluster
#   -BoltSimBridge    BoltSimBridge              <Dir>\BoltSimBridge
#   -BoltTRXsim       BoltTRXsim                 <Dir>\BoltTRXsim
#   -Voice            BoltVoice                  <Dir>\boltvoice; te groot (PyTorch + ~3 GB model) om ongevraagd te
#                     installeren. Staat hij er al, dan werkt een installatie zonder opties hem wel bij (-NoVoice: niet).
#   -ContestOnly      Not1MM-plus, Renfield-plus en BoltCluster
#   -NoContest        alles behalve die drie
#   -RenfieldOnly     oude naam van -Renfield
#
# Verder: -Dir C:\BoltStation, -Port 4040, -GeenBureaublad (snelkoppelingen alleen in het Startmenu),
#   -ForceEngine en -ForceContest (ook bouwen als er niets veranderd is; -ForceContest geldt voor alles behalve de engine).
#
# Alleen wat veranderd is wordt opnieuw gebouwd, behalve de BoltStation-app zelf. De data-map van elk programma blijft staan.
# Programma's die je niet installeert, blijven zoals ze zijn en mogen blijven draaien.
#
# Nodig: git en de .NET 10 SDK (engine, BoltSimBridge, BoltTRXsim), Node 20+, Rust en VS Build Tools (BoltStation-app),
# Python 3.11+ (Not1MM-plus, Renfield-plus, BoltCluster).
param(
    [string]$Dir = "C:\BoltStation",
    [int]$Port = 4040,
    [switch]$BoltStation,
    [switch]$EngineOnly,
    [switch]$AppOnly,
    [switch]$Not1MM,
    [switch]$Renfield,
    [switch]$RenfieldOnly,
    [switch]$BoltCluster,
    [Alias("SimBridge")][switch]$BoltSimBridge,
    [Alias("TRXsim")][switch]$BoltTRXsim,
    [Alias("BoltVoice")][switch]$Voice,
    [switch]$NoVoice,
    [switch]$ContestOnly,
    [switch]$NoContest,
    [switch]$ForceEngine,
    [switch]$ForceContest,
    [switch]$GeenBureaublad
)
$ErrorActionPreference = "Stop"

$RepoDir    = Resolve-Path (Join-Path $PSScriptRoot "..")
$EngineRepo = "https://github.com/pe5jw/station-engine"
$EngineUpstream = "https://github.com/Zeus-SDR/station-engine"
$EngineRef  = ((Get-Content (Join-Path $RepoDir "engine.lock") -TotalCount 1) -split "\s+")[0]

function Need($cmd, $hint) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "'$cmd' niet gevonden. $hint" }
}
function Run($exe, [string[]]$argv) {
    # Meldingen op stderr (pip, PyInstaller) zijn geen fouten; alleen de exitcode telt.
    $eap = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    try { & $exe @argv } finally { $ErrorActionPreference = $eap }
    if ($LASTEXITCODE -ne 0) { throw "$exe $($argv -join ' ') mislukt (exit $LASTEXITCODE)" }
}

if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") { throw "Alleen Windows x64 wordt ondersteund." }
if ($EngineOnly -and $AppOnly) { throw "-EngineOnly gaat niet samen met -AppOnly." }
if ($AppOnly -and $ForceEngine) { throw "-AppOnly gaat niet samen met -ForceEngine." }
if ($Voice -and $NoVoice) { throw "-Voice gaat niet samen met -NoVoice." }
if ($NoContest -and ($ContestOnly -or $Not1MM -or $Renfield -or $RenfieldOnly -or $BoltCluster)) { throw "-NoContest gaat niet samen met -ContestOnly, -Not1MM, -Renfield of -BoltCluster." }

# ── wat installeren ───────────────────────────────────────────────────────
$Do = @()
if ($BoltStation -or $EngineOnly -or $AppOnly) { $Do += "BoltStation" }
if ($Not1MM -or $ContestOnly) { $Do += "not1mm-plus" }
if ($Renfield -or $RenfieldOnly -or $ContestOnly) { $Do += "renfield-plus" }
if ($BoltCluster -or $ContestOnly) { $Do += "boltcluster" }
if ($BoltSimBridge) { $Do += "BoltSimBridge" }
if ($BoltTRXsim) { $Do += "BoltTRXsim" }
if ($Voice) { $Do += "boltvoice" }
$Alles = -not $Do -and -not $NoContest
if (-not $Do) {
    $Do = @("BoltStation")
    if (-not $NoContest) { $Do += "not1mm-plus", "renfield-plus", "boltcluster" }
    $Do += "BoltSimBridge", "BoltTRXsim"
    if (-not $NoVoice -and (Test-Path (Join-Path $Dir "boltvoice\venv"))) { $Do += "boltvoice" }
}
$DoBolt = $Do -contains "BoltStation"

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

if (-not $DoBolt) {
    $BuildEngine = $false
} elseif ($AppOnly) {
    if (-not (Test-Path (Join-Path $Publish "StationEngine.exe"))) { throw "Geen engine in $Publish; draai eerst zonder -AppOnly." }
    $BuildEngine = $false
} elseif ($EngineOnly -or $ForceEngine) {
    $BuildEngine = $true
} else {
    $BuildEngine = -not $EngineCurrent
}

# Niet twee installaties tegelijk (met de hand en via auto-bijwerken.ps1): ze gebruiken dezelfde bouwmappen
New-Item -ItemType Directory -Force -Path (Join-Path $Dir "build") | Out-Null
trap { if ($Lock) { $Lock.Dispose() }; break }
$Lock = $null
try { $Lock = [IO.File]::Open((Join-Path $Dir "build\.bezig"), "OpenOrCreate", "ReadWrite", "None") }
catch { throw "Er loopt al een installatie in $Dir. Wacht tot die klaar is." }
# Voor auto-bijwerken.ps1: welke versie er staat, alleen na een volledige installatie
$Commit = if ($Alles -and (Get-Command git -ErrorAction SilentlyContinue)) { & git -C $RepoDir rev-parse HEAD }

Write-Host "=== BoltStation installatie ===" -ForegroundColor Cyan
Write-Host "map: $Dir   poort: $Port   engine: $EngineRef"
Write-Host "programma's: $($Do -join ', ')"
if ($DoBolt) { "engine", "frontend", "config" | ForEach-Object { New-Item -ItemType Directory -Force -Path (Join-Path $Dir $_) | Out-Null } }

# Draaiende BoltStation/engine houdt bestanden vast; eerst netjes stoppen.
# Installeer je BoltStation zelf niet, dan mag hij doordraaien.
$running = if (-not $DoBolt) { $null } else {
    Get-Process -Name "BoltStation", "StationEngine" -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -and $_.Path.StartsWith($Dir, [StringComparison]::OrdinalIgnoreCase) }
}
if ($running) {
    Write-Host "   BoltStation draait nog; wordt gestopt" -ForegroundColor Yellow
    $running | Stop-Process -Force
    Start-Sleep -Seconds 1
}

if ($DoBolt) {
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
# Staat de commit nog niet in de fork (die is dan nog niet gesynchroniseerd), dan van upstream.
$oldEap = $ErrorActionPreference; $ErrorActionPreference = "Continue"
& git -C $Src cat-file -e "$EngineRef^{commit}" 2>$null
$inFork = $LASTEXITCODE -eq 0
$ErrorActionPreference = $oldEap
if (-not $inFork) {
    Write-Host "   engine: commit niet in de fork, van upstream (Zeus-SDR)" -ForegroundColor Yellow
    Run git @("-C", $Src, "fetch", "-q", $EngineUpstream, "+refs/tags/*:refs/tags/*", "+refs/heads/*:refs/remotes/upstream/*")
}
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

# Firewall: de HL2 stuurt UDP naar de engine. Met Tailscale/VPN staat het netwerk vaak op "Openbaar" en
# blokkeert Windows dat. Ook als de engine niet gebouwd is: de regel kan bij een andere kopie horen (Zeus
# gebruikt dezelfde naam) of er kan een blokkade zijn. Staat hij goed, dan vraagt Windows niets.
Write-Host "   firewall-regel voor de engine controleren (Windows vraagt zo nodig om toestemming)"
try {
    & (Join-Path $PSScriptRoot "firewall-suite.ps1") -Dir $Dir -Only engine
} catch {
    Write-Warning "Firewall-regel niet gecontroleerd ($($_.Exception.Message)). Kan later via de knop in BoltStation."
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

}  # einde $DoBolt

$Build = Join-Path $Dir "build\contest"

# Vingerafdruk van een map in de repo (alle bestanden behalve caches en build-mappen)
function SrcStamp([string[]]$paths) {
    $parts = @()
    foreach ($p in $paths) {
        Get-ChildItem $p -Recurse -File | Where-Object { $_.FullName -notmatch '\\(__pycache__|bin|obj|build|dist|data|\.pytest_cache|[^\\]+\.egg-info)\\' } |
            Sort-Object FullName | ForEach-Object { $parts += "$($_.FullName.Substring($RepoDir.Path.Length))=$((Get-FileHash $_.FullName).Hash)" }
    }
    (Get-FileHash -InputStream ([IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($parts -join ";")))).Hash
}

# Uitvoer uit build\contest\dist naar <Dir>\<app>, de data-map laten staan
function Deploy($app) {
    $target = Join-Path $Dir $app
    # ook wat het programma zelf gestart heeft (rigctld en rtl_tcp bij BoltSimBridge)
    $busy = @(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith("$target\", [StringComparison]::OrdinalIgnoreCase) })
    if ($busy) {
        Write-Host "   $app draait nog; wordt gestopt" -ForegroundColor Yellow
        $busy | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
    }
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    Get-ChildItem $target -Force | Where-Object { $_.Name -ne "data" } | Remove-Item -Recurse -Force
    Copy-Item (Join-Path $Build "dist\$app\*") $target -Recurse -Force
}

# Klaar en ongewijzigd sinds de vorige keer?
function UpToDate($app, $stamp) {
    $f = Join-Path $Dir "$app\.boltstation-build"
    -not $ForceContest -and (Test-Path (Join-Path $Dir "$app\$app.exe")) -and (Test-Path $f) -and ((Get-Content $f -Raw).Trim() -eq $stamp)
}

# ── BoltContestSuite ──────────────────────────────────────────────────────
$ContestApps = @($Do | Where-Object { $_ -in "not1mm-plus", "renfield-plus", "boltcluster" })
if ($ContestApps) {
    Write-Host "── BoltContestSuite ($($ContestApps -join ', '))" -ForegroundColor Yellow
    # Python 3.11 of nieuwer: liefst via de py-launcher
    $Py = $null
    $oldEap = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    foreach ($v in "3.13", "3.12", "3.11") {
        if (Get-Command py -ErrorAction SilentlyContinue) {
            & py "-$v" -c "import sys" 2>$null
            if ($LASTEXITCODE -eq 0) { $Py = @("py", "-$v"); break }
        }
    }
    if (-not $Py -and (Get-Command python -ErrorAction SilentlyContinue)) {
        & python -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" 2>$null
        if ($LASTEXITCODE -eq 0) { $Py = @("python") }
    }
    $ErrorActionPreference = $oldEap
    if (-not $Py) {
        Write-Host "   Python 3.11+ niet gevonden: $($ContestApps -join ', ') overgeslagen (https://www.python.org, of: winget install Python.Python.3.12)" -ForegroundColor Red
    } else {
        Need git "Installeer Git for Windows."
        $Contest = Join-Path $RepoDir "contest"
        New-Item -ItemType Directory -Force -Path $Build | Out-Null
        $Venv    = Join-Path $Build "venv"
        $VPy     = Join-Path $Venv "Scripts\python.exe"
        $VenvReady = $false
        function EnsureVenv {
            if ($script:VenvReady) { return }
            if (-not (Test-Path $VPy)) { Run $Py[0] (@($Py | Select-Object -Skip 1) + @("-m", "venv", $Venv)) }
            Run $VPy @("-m", "pip", "install", "-q", "--disable-pip-version-check", "--upgrade", "pip", "pyinstaller")
            $script:VenvReady = $true
        }

        # Bron ophalen op de commit uit <app>\lock (fork pe5jw/<app>, anders upstream) en patches toepassen
        function FetchApp($app, $dest) {
            $commit = ((Get-Content (Join-Path $Contest "$app\lock") -TotalCount 1) -split "\s+")[0]
            if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
            Run git @("init", "-q", $dest)
            $oldEap = $ErrorActionPreference; $ErrorActionPreference = "Continue"
            & git -C $dest fetch -q --depth 1 "https://github.com/pe5jw/$app.git" $commit 2>$null
            $ok = $LASTEXITCODE -eq 0
            $ErrorActionPreference = $oldEap
            if (-not $ok) {
                Write-Host "   ${app}: commit niet in de fork, van upstream (mbridak)" -ForegroundColor Yellow
                Run git @("-C", $dest, "fetch", "-q", "--depth", "1", "https://github.com/mbridak/$app.git", $commit)
            }
            Run git @("-C", $dest, "checkout", "-q", "FETCH_HEAD")
            Get-ChildItem (Join-Path $Contest "$app\patches") -Filter *.diff | Sort-Object { [int]($_.Name -replace '^[A-Za-z]*(\d+).*$', '$1') } | ForEach-Object {
                Write-Host "   patch: $($_.Name)"
                Run git @("-C", $dest, "apply", "--whitespace=nowarn", $_.FullName)
            }
        }

        $apps = @(
            # name = map en exe onder <Dir>; up = de bron (fork/upstream, contest\<up>)
            @{ name = "not1mm-plus";   exe = "not1mm-plus";   up = "not1mm";      src = @("contest\not1mm", "contest\migrate_data.py", "contest\iconen\not1mm-plus.ico") },
            @{ name = "renfield-plus"; exe = "renfield-plus"; up = "renfield";    src = @("contest\renfield", "contest\migrate_data.py", "contest\iconen\renfield-plus.ico") },
            @{ name = "boltcluster";   exe = "boltcluster";   up = "boltcluster"; src = @("contest\boltcluster", "contest\iconen\boltcluster.ico") }
        )
        foreach ($a in $apps | Where-Object { $ContestApps -contains $_.name }) {
            $app = $a.name
            $up = $a.up
            $stampFile = Join-Path $Dir "$app\.boltstation-build"
            $stamp = SrcStamp ($a.src | ForEach-Object { Join-Path $RepoDir $_ })
            $exe = Join-Path $Dir "$app\$($a.exe).exe"
            if (UpToDate $app $stamp) {
                Write-Host "   ${app}: ongewijzigd, overgeslagen"
                continue
            }
            Write-Host "   $app bouwen"
            EnsureVenv
            $work = Join-Path $Build "work"
            if (Test-Path $work) { Remove-Item -Recurse -Force $work }
            $dist = Join-Path $Build "dist"
            if (Test-Path (Join-Path $dist $app)) { Remove-Item -Recurse -Force (Join-Path $dist $app) }
            $pyi = @("-m", "PyInstaller", "--noconfirm", "--clean", "--log-level", "WARN", "--distpath", $dist, "--workpath", $work, "--specpath", $work,
                "--icon", (Join-Path $Contest "iconen\$app.ico"))
            if ($app -eq "boltcluster") {
                Run $VPy @("-m", "pip", "install", "-q", "websockets", "certifi")
                $cl = Join-Path $Contest "boltcluster"
                # Vanuit de BoltCluster-map bouwen: --collect-data zoekt het pakket via de huidige map
                # (--paths geldt daar niet voor). Anders ontbreken index.html en cty.json.
                Push-Location $cl
                try {
                    Run $VPy ($pyi + @("--name", "boltcluster", "--paths", $cl,
                        "--collect-submodules", "boltcluster", "--collect-data", "boltcluster", "--collect-all", "websockets", "--collect-data", "certifi",
                        (Join-Path $cl "launcher.py")))
                } finally { Pop-Location }
                foreach ($f in "index.html", "cty.json") {
                    if (-not (Test-Path (Join-Path $dist "boltcluster\_internal\boltcluster\$f"))) { throw "BoltCluster-build mist $f" }
                }
                Copy-Item (Join-Path $cl "LEES-MIJ.md"), (Join-Path $RepoDir "LICENSE") (Join-Path $dist "boltcluster")
                foreach ($t in "en", "de") { Copy-Item (Join-Path $cl "LEES-MIJ.$t.md") (Join-Path $dist "boltcluster\README.$t.md") }
            } else {
                $src = Join-Path $Build "src-$up"
                FetchApp $up $src
                Run $VPy @("-m", "pip", "install", "-q", $src)
                if ($up -eq "not1mm") {
                    Run $VPy ($pyi + @("--name", $app, "--windowed", "--paths", $Contest,
                        "--collect-submodules", "not1mm", "--collect-data", "not1mm",
                        # De contestlijst komt uit plugins\*.py op schijf; --collect-data neemt geen .py mee
                        "--add-data", "$(Join-Path $src 'not1mm\plugins');not1mm\plugins",
                        "--add-data", "$(Join-Path $Contest 'iconen\not1mm-plus.ico');.",
                        "--collect-all", "notctyparser", "--collect-all", "sounddevice", "--collect-all", "soundfile", "--collect-all", "adif_io",
                        (Join-Path $Contest "not1mm\launcher.py")))
                    $n = @(Get-ChildItem (Join-Path $dist "$app\_internal\not1mm\plugins") -Filter *.py -ErrorAction SilentlyContinue).Count
                    if ($n -lt 50) { throw "Not1MM-build mist de contest-plugins ($n gevonden)" }
                } else {
                    Run $VPy @("-m", "pip", "install", "-q", "textual-serve")
                    Run $VPy @("-m", "pip", "install", "-q", "--no-deps", (Join-Path $Contest "renfield\plus"))
                    Run $VPy ($pyi + @("--name", $app, "--paths", $Contest,
                        "--collect-submodules", "renfield", "--collect-data", "renfield", "--collect-submodules", "renfield_plus", "--collect-data", "renfield_plus",
                        "--collect-all", "textual", "--collect-all", "textual_serve", "--collect-all", "rich",
                        (Join-Path $Contest "renfield\launcher.py")))
                    foreach ($f in "static\index.html", "static\world.json", "data\cty.json") {
                        if (-not (Test-Path (Join-Path $dist "$app\_internal\renfield_plus\monitor\$f"))) { throw "Renfield-plus-build mist de contest-monitor ($f)" }
                    }
                }
                Get-ChildItem $src -Filter "LICENSE*" | Select-Object -First 1 | ForEach-Object { Copy-Item $_.FullName (Join-Path $dist "$app\LICENSE-$up.txt") }
                Copy-Item (Join-Path $Contest "$up\patches\*.diff"), (Join-Path $Contest "LEES-MIJ.md") (Join-Path $dist $app)
                Copy-Item (Join-Path $RepoDir "docs\handleiding\contest.md") (Join-Path $dist "$app\HANDLEIDING.md")
                Copy-Item (Join-Path $RepoDir "docs\handleiding\contest.en.md") (Join-Path $dist "$app\MANUAL.en.md")
                Copy-Item (Join-Path $RepoDir "docs\handleiding\contest.de.md") (Join-Path $dist "$app\HANDBUCH.de.md")
                foreach ($t in "en", "de") { Copy-Item (Join-Path $Contest "LEES-MIJ.$t.md") (Join-Path $dist "$app\README.$t.md") }
            }
            Deploy $app
            Set-Content -Encoding ASCII $stampFile $stamp
            Write-Host "   $app -> $exe"
            $old = Join-Path $Dir $up
            if ($up -ne $app -and (Test-Path $old)) {
                Write-Host "   oude map ${old}: data wordt bij de eerste start van $($a.exe) overgenomen; daarna mag de oude map weg" -ForegroundColor Yellow
            }
        }
    }
}

# Firewall voor Renfield-plus: ook als er niets gebouwd is, want hij kan sindsdien geblokkeerd zijn.
$RenfieldExe = Join-Path $Dir "renfield-plus\renfield-plus.exe"
if ($Do -contains "renfield-plus" -and (Test-Path $RenfieldExe)) {
    Copy-Item (Join-Path $PSScriptRoot "firewall-renfield.ps1"), (Join-Path $PSScriptRoot "firewall-renfield.cmd") (Split-Path $RenfieldExe) -Force
    try {
        & (Join-Path $PSScriptRoot "firewall-renfield.ps1") -Exe $RenfieldExe
    } catch {
        Write-Warning "Firewall voor Renfield-plus niet gecontroleerd: $($_.Exception.Message)"
    }
}

# ── BoltSimBridge en BoltTRXsim ───────────────────────────────────────────
# Hamlib en rtl_tcp voor BoltSimBridge: ongewijzigd overgenomen uit het pakket van de nieuwste BoltStation-release die ze
# heeft, zodat je hier geen C-compiler nodig hebt. Geeft de map ermee, of niets als het niet lukt.
function SimParts {
    $parts = Join-Path $Build "boltsimbridge-delen"
    $from  = Join-Path $parts "bron.txt"
    $oldProgress = $ProgressPreference; $ProgressPreference = "SilentlyContinue"
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        $h = @{ "User-Agent" = "BoltStation-install" }
        if ($env:GH_TOKEN) { $h.Authorization = "Bearer $env:GH_TOKEN" }
        $rels = Invoke-RestMethod "https://api.github.com/repos/pe5jw/BoltStation/releases?per_page=30" -Headers $h -UseBasicParsing
        $asset = $rels | ForEach-Object { $_.assets } | Where-Object { $_.name -like "boltsimbridge-*-windows-x64.zip" } | Select-Object -First 1
        if (-not $asset) { throw "geen release met BoltSimBridge gevonden" }
        if (-not (Test-Path $from) -or (Get-Content $from -Raw).Trim() -ne $asset.browser_download_url) {
            Write-Host "   Hamlib en rtl_tcp ophalen uit $($asset.name)"
            $zip = Join-Path $Build $asset.name
            Invoke-WebRequest $asset.browser_download_url -OutFile $zip -UseBasicParsing
            if ($asset.digest -and "sha256:$((Get-FileHash $zip).Hash)" -ne $asset.digest) { throw "$($asset.name) is beschadigd binnengekomen" }
            if (Test-Path $parts) { Remove-Item -Recurse -Force $parts }
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            $z = [IO.Compression.ZipFile]::OpenRead($zip)
            try {
                foreach ($e in $z.Entries) {
                    $n = $e.FullName -replace '\\', '/'
                    if ($n -notmatch '^BoltSimBridge/((hamlib|rtl-sdr|licenses)/.*[^/])$' -or $n -match '\.\.') { continue }
                    $out = Join-Path $parts ($Matches[1] -replace '/', '\')
                    New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
                    [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $out, $true)
                }
            } finally { $z.Dispose() }
            Remove-Item -Force $zip
            foreach ($f in "hamlib\rigctld.exe", "rtl-sdr\rtl_tcp.exe") { if (-not (Test-Path (Join-Path $parts $f))) { throw "$f ontbreekt in $($asset.name)" } }
            Set-Content -Encoding ASCII $from $asset.browser_download_url
        }
    } catch {
        if (-not (Test-Path $from)) {
            Write-Host "   Hamlib en rtl_tcp niet opgehaald: $($_.Exception.Message)" -ForegroundColor Red
            return
        }
        Write-Host "   Hamlib en rtl_tcp: eerder opgehaalde versie gebruikt ($($_.Exception.Message))" -ForegroundColor Yellow
    } finally { $ProgressPreference = $oldProgress }
    $parts
}

$SimApps = @($Do | Where-Object { $_ -in "BoltSimBridge", "BoltTRXsim" })
if ($SimApps) {
    Write-Host "── $($SimApps -join ' en ')" -ForegroundColor Yellow
    $SimSrc = Join-Path $RepoDir "boltsimbridge"
    $stamp = SrcStamp @($SimSrc, (Join-Path $RepoDir "contest\iconen"))
    foreach ($app in $SimApps) {
        if (UpToDate $app $stamp) { Write-Host "   ${app}: ongewijzigd, overgeslagen"; continue }
        if (-not (Get-Command dotnet -ErrorAction SilentlyContinue) -or [int]((dotnet --version).Split('.')[0]) -lt 10) {
            Write-Host "   .NET 10 SDK niet gevonden: $app overgeslagen (https://dot.net)" -ForegroundColor Red
            continue
        }
        New-Item -ItemType Directory -Force -Path $Build | Out-Null
        if ($app -eq "BoltSimBridge") {
            $parts = SimParts
            if (-not $parts) { Write-Host "   BoltSimBridge overgeslagen; een bestaande blijft staan" -ForegroundColor Red; continue }
        }
        Write-Host "   $app bouwen"
        $out = Join-Path $Build "dist\$app"
        if (Test-Path $out) { Remove-Item -Recurse -Force $out }
        Run dotnet @("publish", (Join-Path $SimSrc "src\$app"), "-c", "Release", "-r", "win-x64", "--self-contained", "-o", $out, "--nologo", "-v", "q")
        if ($app -eq "BoltSimBridge") {
            foreach ($d in "hamlib", "rtl-sdr", "licenses") { Copy-Item (Join-Path $parts $d) $out -Recurse -Force }
            Copy-Item (Join-Path $SimSrc "LEES-MIJ*.md") $out
        } else { Copy-Item (Join-Path $SimSrc "BoltTRXsim*.md") $out }
        Copy-Item (Join-Path $SimSrc "THIRD-PARTY-NOTICES.txt"), (Join-Path $RepoDir "LICENSE") $out
        Deploy $app
        Set-Content -Encoding ASCII (Join-Path $Dir "$app\.boltstation-build") $stamp
        Write-Host "   $app -> $(Join-Path $Dir "$app\$app.exe")"
    }
}

# ── BoltVoice (Chatterbox) ────────────────────────────────────────────────
$VoiceDir = Join-Path $Dir "boltvoice"
$VoiceVenv = Join-Path $VoiceDir "venv"
if ($Do -contains "boltvoice") {
    Write-Host "── BoltVoice (Chatterbox-spraak, Engels)" -ForegroundColor Yellow
    $VSrc = Join-Path $RepoDir "contest\boltvoice"
    $VPyw = Join-Path $VoiceVenv "Scripts\pythonw.exe"
    $VPy2 = Join-Path $VoiceVenv "Scripts\python.exe"
    # PyTorch 2.6 (vast in chatterbox-tts): Python 3.10 t/m 3.12; 3.11 heeft de voorkeur
    $VoicePy = $null
    $oldEap = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    foreach ($v in "3.11", "3.12", "3.10") {
        if (Get-Command py -ErrorAction SilentlyContinue) {
            & py "-$v" -c "import sys" 2>$null
            if ($LASTEXITCODE -eq 0) { $VoicePy = @("py", "-$v"); break }
        }
    }
    if (-not $VoicePy -and (Get-Command python -ErrorAction SilentlyContinue)) {
        & python -c "import sys; sys.exit(0 if (3, 10) <= sys.version_info[:2] <= (3, 12) else 1)" 2>$null
        if ($LASTEXITCODE -eq 0) { $VoicePy = @("python") }
    }
    $ErrorActionPreference = $oldEap
    $vstampFile = Join-Path $VoiceDir ".boltstation-build"
    $vstamp = (Get-ChildItem $VSrc -Recurse -File | Where-Object { $_.FullName -notmatch '\\(__pycache__|build|\.pytest_cache|[^\\]+\.egg-info)\\' } |
        Sort-Object FullName | ForEach-Object { "$($_.Name)=$((Get-FileHash $_.FullName).Hash)" }) -join ";"
    if (-not (Test-Path $VPy2) -and -not $VoicePy) {
        Write-Host "   Python 3.10, 3.11 of 3.12 niet gevonden: BoltVoice overgeslagen (winget install Python.Python.3.11)" -ForegroundColor Red
    } elseif ((Test-Path $VPy2) -and (Test-Path $vstampFile) -and ((Get-Content $vstampFile -Raw).Trim() -eq $vstamp)) {
        Write-Host "   boltvoice: ongewijzigd, overgeslagen"
    } else {
        Get-CimInstance Win32_Process -Filter "Name = 'pythonw.exe' OR Name = 'python.exe'" -ErrorAction SilentlyContinue |
            Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($VoiceVenv, [StringComparison]::OrdinalIgnoreCase) } |
            ForEach-Object { Write-Host "   BoltVoice draait nog; wordt gestopt" -ForegroundColor Yellow; Stop-Process -Id $_.ProcessId -Force; Start-Sleep -Seconds 1 }
        New-Item -ItemType Directory -Force -Path $VoiceDir | Out-Null
        # BoltVoice vindt BoltStation aan de map data ernaast (daar komen F1.wav … en letters\)
        New-Item -ItemType Directory -Force -Path (Join-Path $Dir "data") | Out-Null
        if (-not (Test-Path $VPy2)) {
            Write-Host "   venv maken in $VoiceVenv"
            Run $VoicePy[0] (@($VoicePy | Select-Object -Skip 1) + @("-m", "venv", $VoiceVenv))
        }
        Run $VPy2 @("-m", "pip", "install", "-q", "--disable-pip-version-check", "--upgrade", "pip")
        # NVIDIA-kaart: CUDA-build van PyTorch (de gewone uit PyPI rekent op Windows alleen op de processor)
        # Alleen een kaart die PyTorch 2.6 aankan: compute 5.0+ (Maxwell of nieuwer) en 4 GB of meer
        $gpuOk = $false
        if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
            $oldEap = $ErrorActionPreference; $ErrorActionPreference = "Continue"
            $q = & nvidia-smi --query-gpu=name,compute_cap,memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1
            $ErrorActionPreference = $oldEap
            if ($LASTEXITCODE -eq 0 -and $q) {
                $f = $q -split ",\s*"
                $gpuOk = ([double]::Parse($f[1], [Globalization.CultureInfo]::InvariantCulture) -ge 5.0) -and ([int]$f[2] -ge 3500)
                Write-Host "   NVIDIA-kaart: $($f[0]) (compute $($f[1]), $($f[2]) MB)$(if (-not $gpuOk) { ': te oud of te klein, dus de processor' })"
            } else {
                Write-Host "   NVIDIA-kaart te oud voor PyTorch (driver kent compute_cap niet): de processor" -ForegroundColor Yellow
            }
        }
        if ($gpuOk) {
            Write-Host "   PyTorch met CUDA (download ~2,5 GB, even geduld)"
            Run $VPy2 @("-m", "pip", "install", "-q", "--disable-pip-version-check", "torch==2.6.0", "torchaudio==2.6.0",
                "--index-url", "https://download.pytorch.org/whl/cu124")
        } else {
            Write-Host "   PyTorch voor de processor (werkt, maar traag)" -ForegroundColor Yellow
        }
        Write-Host "   Chatterbox installeren (dit duurt de eerste keer lang)"
        Run $VPy2 @("-m", "pip", "install", "-q", "--disable-pip-version-check", "-r", (Join-Path $VSrc "requirements.txt"))
        Run $VPy2 @("-m", "pip", "install", "-q", "--disable-pip-version-check", "--no-deps", "--force-reinstall", $VSrc)
        # Starten zonder consolevenster; de data-map (instellingen, eigen stem, model) blijft altijd staan
        Set-Content -Encoding ASCII (Join-Path $VoiceDir "boltvoice.bat") @(
            "@echo off",
            "cd /d ""%~dp0""",
            "start """" ""%~dp0venv\Scripts\pythonw.exe"" -m boltvoice %*"
        )
        Copy-Item (Join-Path $VSrc "LEES-MIJ.md") $VoiceDir -Force
        foreach ($t in "en", "de") { Copy-Item (Join-Path $VSrc "LEES-MIJ.$t.md") (Join-Path $VoiceDir "README.$t.md") -Force }
        # In de Startmenu-map BoltContestSuite, naast de andere programma's
        $lnkDir = Join-Path ([Environment]::GetFolderPath("Programs")) "BoltContestSuite"
        New-Item -ItemType Directory -Force -Path $lnkDir | Out-Null
        $lnk = Join-Path $lnkDir "BoltVoice.lnk"
        $sh = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
        $sh.TargetPath = $VPyw
        $sh.Arguments = "-m boltvoice"
        $sh.WorkingDirectory = $VoiceDir
        $sh.Save()
        Set-Content -Encoding ASCII $vstampFile $vstamp
        Write-Host "   boltvoice -> $VoiceDir\boltvoice.bat (Startmenu: BoltContestSuite → BoltVoice)"
    }
}

# ── snelkoppelingen ───────────────────────────────────────────────────────
# Startmenu-map BoltContestSuite (BoltStation, BoltContest, BoltMMContest, BoltTest, Not1MM, Renfield, BoltCluster) en bureaublad
if (-not $EngineOnly) {
    Write-Host "── snelkoppelingen" -ForegroundColor Yellow
    try {
        & (Join-Path $PSScriptRoot "snelkoppelingen.ps1") -Dir $Dir -GeenBureaublad:$GeenBureaublad
        Copy-Item (Join-Path $PSScriptRoot "snelkoppelingen.ps1"), (Join-Path $PSScriptRoot "snelkoppelingen.cmd") $Dir -Force
    } catch {
        Write-Warning "Snelkoppelingen niet gemaakt: $($_.Exception.Message)"
    }
}

if ($Commit) { Set-Content -Encoding ASCII (Join-Path $Dir "build\.geinstalleerd") $Commit }
$Lock.Dispose()

Write-Host "`nKlaar.$(if ($DoBolt) { " Starten: $Dir\start.bat of via het Startmenu." })" -ForegroundColor Green
foreach ($app in $Do | Where-Object { $_ -ne "BoltStation" }) {
    $exe = Join-Path $Dir $(if ($app -eq "boltvoice") { "boltvoice\boltvoice.bat" } else { "$app\$app.exe" })
    if (Test-Path $exe) { Write-Host "   $exe" -ForegroundColor Green }
}
