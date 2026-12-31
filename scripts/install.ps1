# BoltStation — installatie op Windows x64
#
#   .\scripts\install.ps1 [-Dir C:\BoltStation] [-Port 4040] [-EngineOnly] [-AppOnly] [-ForceEngine]
#                         [-NoContest] [-ContestOnly] [-ForceContest] [-GeenBureaublad] [-Voice] [-NoVoice] [-Renfield]
#                         [-RenfieldOnly]
#
# De engine wordt alleen opnieuw gebouwd als engine.lock of engine-patches\ veranderd
# zijn sinds de vorige keer (of met -ForceEngine). -AppOnly slaat de engine altijd over.
#
# 1. haalt station-engine op (vaste versie uit engine.lock)
# 2. past engine-patches\ toe
# 3. bouwt de engine (self-contained, .NET 10 SDK nodig)
# 4. bouwt de BoltStation-app (Node 20+, Rust en VS Build Tools nodig; overslaan met -EngineOnly)
# 5. schrijft config\engine.json en start.bat
# 6. bouwt de BoltContestSuite (Python 3.11+ nodig; overslaan met -NoContest):
#    Not1MM-plus en BoltCluster in <Dir>\not1mm-plus en \boltcluster.
#    Renfield-plus (<Dir>\renfield-plus) is een optie: alleen met -Renfield, want die hoeft maar op
#    één pc (de master of een server). Ook bijwerken alleen met -Renfield. Dan ook de Windows-firewall:
#    controleren, en als het nodig is een regel toevoegen (TCP 2239 voor stations via een VPN, multicast, monitor).
#    -ContestOnly: alleen stap 6 (engine en app blijven zoals ze zijn en blijven draaien).
#    -RenfieldOnly: alleen Renfield-plus, bv. op een pc die alleen een N1MM Logger+-netwerk volgt.
#    Alleen opnieuw gebouwd als hun bron in de repo veranderd is (of met -ForceContest).
#    De data-map van elk programma blijft staan.
# 7. BoltVoice (Chatterbox-spraak voor de DVK-macro's), alleen op verzoek: -Voice.
#    Groot (PyTorch + ~3 GB model bij de eerste start), daarom niet standaard: ook bijwerken alleen
#    met -Voice. Zonder -Voice blijft een bestaande BoltVoice zoals hij is.
#    Alleen met een NVIDIA-kaart die PyTorch aankan (compute 5.0+, 4 GB) komt de CUDA-build erin.
# 8. snelkoppelingen: Startmenu-map "BoltContestSuite" en het bureaublad (-GeenBureaublad: alleen Startmenu)
param(
    [string]$Dir = "C:\BoltStation",
    [int]$Port = 4040,
    [switch]$EngineOnly,
    [switch]$AppOnly,
    [switch]$ForceEngine,
    [switch]$NoContest,
    [switch]$ContestOnly,
    [switch]$ForceContest,
    [switch]$GeenBureaublad,
    [switch]$Voice,
    [switch]$NoVoice,
    [switch]$Renfield,
    [switch]$RenfieldOnly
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
if ($RenfieldOnly) {
    if ($Voice) { throw "-RenfieldOnly gaat niet samen met -Voice." }
    $ContestOnly = $true; $Renfield = $true; $NoVoice = $true
}
if ($ContestOnly -and ($NoContest -or $EngineOnly -or $AppOnly)) { throw "-ContestOnly (of -RenfieldOnly) gaat niet samen met -NoContest, -EngineOnly of -AppOnly." }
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

if ($ContestOnly) {
    $BuildEngine = $false
} elseif ($AppOnly) {
    if (-not (Test-Path (Join-Path $Publish "StationEngine.exe"))) { throw "Geen engine in $Publish; draai eerst zonder -AppOnly." }
    $BuildEngine = $false
} elseif ($EngineOnly -or $ForceEngine) {
    $BuildEngine = $true
} else {
    $BuildEngine = -not $EngineCurrent
}

Write-Host "=== BoltStation installatie ===" -ForegroundColor Cyan
Write-Host "map: $Dir   poort: $Port   engine: $EngineRef"
if (-not $ContestOnly) { "engine", "frontend", "config" | ForEach-Object { New-Item -ItemType Directory -Force -Path (Join-Path $Dir $_) | Out-Null } }

# Draaiende BoltStation/engine houdt bestanden vast; eerst netjes stoppen.
# Met -ContestOnly blijven die bestanden zoals ze zijn, dus dan mag BoltStation doordraaien.
$running = if ($ContestOnly) { $null } else {
    Get-Process -Name "BoltStation", "StationEngine" -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -and $_.Path.StartsWith($Dir, [StringComparison]::OrdinalIgnoreCase) }
}
if ($running) {
    Write-Host "   BoltStation draait nog; wordt gestopt" -ForegroundColor Yellow
    $running | Stop-Process -Force
    Start-Sleep -Seconds 1
}

if ($ContestOnly) {
    Write-Host "`n── 1-5/6 engine, app en configuratie overgeslagen (-ContestOnly)" -ForegroundColor Yellow
} else {
if (-not $BuildEngine) {
    Write-Host "`n── 1-3/6 engine overgeslagen ($(if ($AppOnly) { '-AppOnly' } else { 'engine.lock en patches ongewijzigd' }))" -ForegroundColor Yellow
} else {
Need git "Installeer Git for Windows."
Need dotnet "Installeer de .NET 10 SDK: https://dot.net"
if ([int]((dotnet --version).Split('.')[0]) -lt 10) { throw ".NET 10 SDK nodig (gevonden $(dotnet --version))." }

# ── 1. engine-broncode ────────────────────────────────────────────────────
Write-Host "`n── 1/6 engine-broncode ophalen" -ForegroundColor Yellow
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
Write-Host "── 2/6 patches toepassen" -ForegroundColor Yellow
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
Write-Host "── 3/6 engine bouwen (kan enkele minuten duren)" -ForegroundColor Yellow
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
    Write-Host "── 4/6 BoltStation bouwen" -ForegroundColor Yellow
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
    Write-Host "── 4/6 BoltStation overgeslagen (-EngineOnly)" -ForegroundColor Yellow
}

# ── 5. config + start ─────────────────────────────────────────────────────
Write-Host "── 5/6 configuratie" -ForegroundColor Yellow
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

}  # einde -not $ContestOnly

# ── 6. BoltContestSuite ───────────────────────────────────────────────────
if ($NoContest -or $EngineOnly) {
    Write-Host "── 6/6 BoltContestSuite overgeslagen" -ForegroundColor Yellow
} else {
    Write-Host "── 6/6 BoltContestSuite ($(if ($RenfieldOnly) { 'alleen Renfield-plus' } else { "Not1MM-plus, BoltCluster$(if ($Renfield) { ', Renfield-plus' })" }))" -ForegroundColor Yellow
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
        Write-Host "   Python 3.11+ niet gevonden: BoltContestSuite overgeslagen (https://www.python.org, of: winget install Python.Python.3.12)" -ForegroundColor Red
    } else {
        Need git "Installeer Git for Windows."
        $Contest = Join-Path $RepoDir "contest"
        $Build   = Join-Path $Dir "build\contest"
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

        # Vingerafdruk van een map in de repo (alle bestanden behalve caches en build-mappen)
        function SrcStamp([string[]]$paths) {
            $parts = @()
            foreach ($p in $paths) {
                Get-ChildItem $p -Recurse -File | Where-Object { $_.FullName -notmatch '\\(__pycache__|build|dist|data|\.pytest_cache|[^\\]+\.egg-info)\\' } |
                    Sort-Object FullName | ForEach-Object { $parts += "$($_.FullName.Substring($RepoDir.Path.Length))=$((Get-FileHash $_.FullName).Hash)" }
            }
            (Get-FileHash -InputStream ([IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($parts -join ";")))).Hash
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

        # PyInstaller-uitvoer naar <Dir>\<app>, de data-map laten staan
        function Deploy($app, $exeName) {
            $target = Join-Path $Dir $app
            Get-Process -Name $exeName -ErrorAction SilentlyContinue |
                Where-Object { $_.Path -and $_.Path.StartsWith($target, [StringComparison]::OrdinalIgnoreCase) } |
                ForEach-Object { Write-Host "   $exeName draait nog; wordt gestopt" -ForegroundColor Yellow; $_ | Stop-Process -Force; Start-Sleep -Seconds 1 }
            New-Item -ItemType Directory -Force -Path $target | Out-Null
            Get-ChildItem $target -Force | Where-Object { $_.Name -ne "data" } | Remove-Item -Recurse -Force
            Copy-Item (Join-Path $Build "dist\$app\*") $target -Recurse -Force
        }

        $apps = @(
            # name = map en exe onder <Dir>; up = de bron (fork/upstream, contest\<up>)
            @{ name = "not1mm-plus";   exe = "not1mm-plus";   up = "not1mm";      src = @("contest\not1mm", "contest\migrate_data.py", "contest\iconen\not1mm-plus.ico") },
            @{ name = "renfield-plus"; exe = "renfield-plus"; up = "renfield";    src = @("contest\renfield", "contest\migrate_data.py", "contest\iconen\renfield-plus.ico") },
            @{ name = "boltcluster";   exe = "boltcluster";   up = "boltcluster"; src = @("contest\boltcluster", "contest\iconen\boltcluster.ico") }
        )
        if ($RenfieldOnly) { $apps = @($apps | Where-Object { $_.name -eq "renfield-plus" }) }
        foreach ($a in $apps) {
            $app = $a.name
            $up = $a.up
            $stampFile = Join-Path $Dir "$app\.boltstation-build"
            $stamp = SrcStamp ($a.src | ForEach-Object { Join-Path $RepoDir $_ })
            $exe = Join-Path $Dir "$app\$($a.exe).exe"
            if ($app -eq "renfield-plus" -and -not $Renfield) {
                if (Test-Path $exe) { Write-Host "   ${app}: optie, niet bijgewerkt (bijwerken met -Renfield)" -ForegroundColor DarkGray }
                else { Write-Host "   ${app}: optie, niet geïnstalleerd (alleen op de master- of server-pc: -Renfield)" -ForegroundColor DarkGray }
                continue
            }
            if (-not $ForceContest -and (Test-Path $exe) -and (Test-Path $stampFile) -and ((Get-Content $stampFile -Raw).Trim() -eq $stamp)) {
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
            Deploy $app $a.exe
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
if ($Renfield -and -not $NoContest -and -not $EngineOnly -and (Test-Path $RenfieldExe)) {
    Copy-Item (Join-Path $PSScriptRoot "firewall-renfield.ps1"), (Join-Path $PSScriptRoot "firewall-renfield.cmd") (Split-Path $RenfieldExe) -Force
    try {
        & (Join-Path $PSScriptRoot "firewall-renfield.ps1") -Exe $RenfieldExe
    } catch {
        Write-Warning "Firewall voor Renfield-plus niet gecontroleerd: $($_.Exception.Message)"
    }
}

# ── 7. BoltVoice (Chatterbox) ─────────────────────────────────────────────
$VoiceDir = Join-Path $Dir "boltvoice"
$VoiceVenv = Join-Path $VoiceDir "venv"
if ($Voice -and $NoVoice) { throw "-Voice gaat niet samen met -NoVoice." }
if ((Test-Path $VoiceVenv) -and -not $Voice -and -not $NoVoice) {
    Write-Host "── 7 BoltVoice niet bijgewerkt (optioneel; bijwerken met -Voice)" -ForegroundColor DarkGray
}
if ($Voice -and -not $EngineOnly) {
    Write-Host "── 7 BoltVoice (Chatterbox-spraak, Engels)" -ForegroundColor Yellow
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

if (-not $ContestOnly) { Write-Host "`nKlaar. Starten: $Dir\start.bat of via het Startmenu." -ForegroundColor Green } else { Write-Host "`nKlaar." -ForegroundColor Green }
if (-not $NoContest -and -not $EngineOnly) {
    if (-not $RenfieldOnly) { Write-Host "Contest-programma's: $Dir\not1mm-plus\not1mm-plus.exe, $Dir\boltcluster\boltcluster.exe" -ForegroundColor Green }
    if (Test-Path (Join-Path $Dir "renfield-plus\renfield-plus.exe")) { Write-Host "Renfield-plus: $Dir\renfield-plus\renfield-plus.exe" -ForegroundColor Green }
}
if (Test-Path (Join-Path $Dir "boltvoice\boltvoice.bat")) { Write-Host "Spraak (Chatterbox): $Dir\boltvoice\boltvoice.bat" -ForegroundColor Green }
