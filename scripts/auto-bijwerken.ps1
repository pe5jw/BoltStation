# Houdt een kopie van de repo (bv. C:\dev\BoltStation) en de installatie vanzelf gelijk met GitHub (Windows).
#
#   .\scripts\auto-bijwerken.ps1 -Aan                  aanzetten: elke 5 minuten kijken (ook na opnieuw aanmelden)
#   .\scripts\auto-bijwerken.ps1 -Aan -AlleenCode      wel de code ophalen, niet installeren
#   .\scripts\auto-bijwerken.ps1 -Nu                   nu meteen kijken; probeert een mislukte installatie opnieuw
#   .\scripts\auto-bijwerken.ps1 -Status               staat het aan, en wat deed het laatst
#   .\scripts\auto-bijwerken.ps1 -Uit                  uitzetten
#
# Verder: -Repo <map van de kopie> (standaard de map van dit script), -Dir C:\BoltStation, -Minuten 5.
#
# Elke samenvoeging, release en testrelease komt via main en de tags binnen. Daarna draait install.ps1, maar:
#   - nooit terwijl een programma uit C:\BoltStation draait (ook niet in het systeemvak); dan wacht hij tot alles dicht is;
#   - niet als er alleen documentatie veranderd is;
#   - een mislukte installatie probeert hij na 6 uur opnieuw, of eerder bij een nieuwe versie.
# Eigen bestanden en wijzigingen in de kopie blijven staan: er wordt alleen vooruit gespoeld, nooit overschreven of opgeruimd.
# Zit een wijziging in de weg, of staat de kopie op een andere branch, dan meldt hij dat en doet hij niets met je bestanden.
#
# De taak draait op een eigen exemplaar in %LOCALAPPDATA%\BoltStation\bijwerken; daar staan ook bijwerken.log en installatie.log.
param(
    [string]$Repo = "",
    [string]$Dir = "C:\BoltStation",
    [ValidateRange(1, 720)][int]$Minuten = 5,
    [switch]$Aan,
    [switch]$Uit,
    [switch]$Nu,
    [switch]$Status,
    [switch]$AlleenCode
)
$ErrorActionPreference = "Stop"

$Taak  = "BoltStation bijwerken"
$Eigen = Join-Path $env:LOCALAPPDATA (Join-Path "BoltStation" "bijwerken")
$Script:Kopie = Join-Path $Eigen "auto-bijwerken.ps1"
$StandBestand = Join-Path $Eigen "stand.json"
$LogBestand   = Join-Path $Eigen "bijwerken.log"
$InstallLog   = Join-Path $Eigen "installatie.log"
if (-not $Repo -and $PSScriptRoot -ne $Eigen) { $Repo = Split-Path -Parent $PSScriptRoot }

function Log([string]$tekst) {
    $regel = "{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $tekst
    Write-Host $regel
    Add-Content -Encoding UTF8 $LogBestand $regel
}

# Melding rechtsonder in beeld. Lukt dat niet, dan staat het in elk geval in het log.
function Meld([string]$titel, [string]$tekst, [string]$soort = "Info") {
    Log "$titel - $tekst"
    try {
        Add-Type -AssemblyName System.Windows.Forms, System.Drawing
        $n = New-Object System.Windows.Forms.NotifyIcon
        $n.Icon = [System.Drawing.SystemIcons]::Information
        $n.Text = "BoltStation bijwerken"
        $n.Visible = $true
        $n.ShowBalloonTip(10000, $titel, $tekst, $soort)
        Start-Sleep -Seconds 8
        $n.Dispose()
    } catch { }
}

# git zonder vragen in beeld. Geeft de uitvoer; $Script:GitOk zegt of het lukte.
function Git {
    $oud = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    try { $uit = & git.exe -C $Repo @args 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $oud }
    $Script:GitOk = $LASTEXITCODE -eq 0
    ($uit -join "`n").Trim()
}

function LeesStand {
    $s = @{ gemeld = ""; mislukt = ""; misluktOp = "" }
    if (Test-Path $StandBestand) {
        try { (Get-Content $StandBestand -Raw | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $s[$_.Name] = "$($_.Value)" } } catch { }
    }
    $s
}
function BewaarStand { $Stand | ConvertTo-Json | Set-Content -Encoding UTF8 $StandBestand }

# Dezelfde melding niet elke 5 minuten herhalen
function MeldEenmaal([string]$sleutel, [string]$titel, [string]$tekst, [string]$soort = "Warning") {
    if ($Stand.gemeld -eq $sleutel) { return }
    $Stand.gemeld = $sleutel; BewaarStand
    Meld $titel $tekst $soort
}

# Programma's die nu uit de installatiemap draaien
function Draait {
    $map = $Dir.TrimEnd("\", "/") + [IO.Path]::DirectorySeparatorChar
    @(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($map, [StringComparison]::OrdinalIgnoreCase) } |
        ForEach-Object { $_.ProcessName } | Sort-Object -Unique)
}

function Ophalen {
    $tagsVoor = @((Git tag --list) -split "`n")
    $uit = Git fetch --quiet --no-tags origin "+refs/heads/main:refs/remotes/origin/main"
    if (-not $GitOk) { Log "GitHub niet bereikbaar, later opnieuw: $uit"; return $false }
    # Apart: een verplaatste tag mag het ophalen van de code niet tegenhouden
    $uit = Git fetch --quiet origin "refs/tags/*:refs/tags/*"
    if (-not $GitOk) { Log "niet alle tags opgehaald: $uit" }
    $nieuweTags = @((Git tag --list "v*") -split "`n" | Where-Object { $_ -and $tagsVoor -notcontains $_ })

    $doel = Git rev-parse origin/main
    $branch = Git rev-parse --abbrev-ref HEAD
    if ($branch -ne "main") {
        MeldEenmaal "branch:$branch" "BoltStation niet bijgewerkt" "$Repo staat op '$branch' in plaats van main. Met 'git checkout main' gaat het weer vanzelf."
        return $false
    }
    $voor = Git rev-parse HEAD
    if ($voor -ne $doel) {
        $uit = Git merge --ff-only --quiet origin/main
        if (-not $GitOk) {
            if ($uit -match "index\.lock") { Log "git is elders bezig, later opnieuw"; return $false }
            if ($Stand.gemeld -ne "merge:$doel") { Log $uit }
            MeldEenmaal "merge:$doel" "BoltStation niet bijgewerkt" "Een eigen wijziging in $Repo zit in de weg. Er is niets overschreven; zie $LogBestand."
            return $false
        }
        # Eigen commits die nog niet op GitHub staan: HEAD loopt dan voor en er valt niets op te halen
        $na = Git rev-parse HEAD
        if ($na -ne $voor) {
            $n = Git rev-list --count --first-parent "$voor..$na"
            Log "code bijgewerkt: $($voor.Substring(0, 7)) -> $($na.Substring(0, 7)), $n nieuw op main"
        }
    }
    if ($Stand.gemeld -match "^(branch|merge):") { $Stand.gemeld = ""; BewaarStand }   # opgelost; een volgende keer weer melden
    if ($nieuweTags) { Log "nieuwe release: $($nieuweTags -join ', ')" }
    $true
}

function Installeren {
    $head = Git rev-parse HEAD
    $stempel = Join-Path $Dir (Join-Path "build" ".geinstalleerd")    # schrijft install.ps1 zelf, dus ook na een installatie met de hand
    $vorige = if (Test-Path $stempel) { (Get-Content $stempel -Raw).Trim() } else { "" }
    if ($vorige -eq $head) { return }
    if ($vorige) {
        [void](Git diff --quiet $vorige $head "--" frontend engine-patches engine.lock contest boltsimbridge scripts ":(exclude)*.md")
        if ($GitOk) { return }      # alleen documentatie en dergelijke
    }
    if ($Stand.mislukt -eq $head -and -not $Nu -and ((Get-Date) - [datetime]$Stand.misluktOp).TotalHours -lt 6) { return }

    $versie = Git describe --tags --match "v*" --always HEAD
    $open = Draait
    if ($open) {
        MeldEenmaal "wacht:$head" "Nieuwe BoltStation staat klaar ($versie)" "De installatie begint vanzelf als je alles hebt afgesloten. Nu open: $($open -join ', ')." "Info"
        return
    }
    Meld "BoltStation wordt bijgewerkt ($versie)" "Start de programma's nog even niet; je krijgt een melding als het klaar is."
    $opties = @("-Dir", $Dir)
    $bureaublad = [Environment]::GetFolderPath("Desktop")
    if (-not $bureaublad -or -not (Test-Path (Join-Path $bureaublad "BoltStation.lnk"))) { $opties += "-GeenBureaublad" }
    $ps = (Get-Process -Id $PID).Path
    $oud = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    try {
        & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Repo (Join-Path "scripts" "install.ps1")) @opties 2>&1 |
            ForEach-Object { "$_" } | Set-Content -Encoding UTF8 $InstallLog
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $oud }
    if ($code -eq 0) {
        # install.ps1 schrijft dit ook; hier zeker, anders begint elke ronde opnieuw
        New-Item -ItemType Directory -Force -Path (Split-Path $stempel) | Out-Null
        Set-Content -Encoding ASCII $stempel $head
        $Stand.mislukt = ""; $Stand.misluktOp = ""; BewaarStand
        Meld "BoltStation is bijgewerkt ($versie)" "Alles is geinstalleerd in $Dir; je kunt de programma's weer starten."
    } else {
        $Stand.mislukt = $head; $Stand.misluktOp = (Get-Date).ToString("s"); BewaarStand
        Meld "BoltStation bijwerken is mislukt ($versie)" "De code is wel opgehaald. Zie $InstallLog." "Error"
    }
}

# ── uitzetten en status ───────────────────────────────────────────────────
if ($Uit) {
    Unregister-ScheduledTask -TaskName $Taak -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Automatisch bijwerken staat uit."
    return
}
if ($Status) {
    $t = Get-ScheduledTask -TaskName $Taak -ErrorAction SilentlyContinue
    if ($t) {
        $i = $t | Get-ScheduledTaskInfo
        Write-Host "Automatisch bijwerken staat aan ($($t.State)). Laatst: $($i.LastRunTime), volgende: $($i.NextRunTime)."
    } else { Write-Host "Automatisch bijwerken staat uit." }
    if (Test-Path $LogBestand) { Get-Content $LogBestand -Tail 10 -Encoding UTF8 }
    return
}

if (-not $Repo -or -not (Test-Path (Join-Path $Repo ".git"))) { throw "Geen kopie van de repo gevonden in '$Repo'; geef hem op met -Repo." }
$Repo = (Resolve-Path $Repo).Path
if (-not (Get-Command git.exe -ErrorAction SilentlyContinue)) { throw "git niet gevonden. Installeer Git for Windows." }
New-Item -ItemType Directory -Force -Path $Eigen | Out-Null

# ── aanzetten ─────────────────────────────────────────────────────────────
if ($Aan) {
    if ($PSCommandPath -ne $Kopie) { Copy-Item $PSCommandPath $Kopie -Force }
    $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$Kopie`" -Repo `"$Repo`" -Dir `"$Dir`""
    if ($AlleenCode) { $arg += " -AlleenCode" }
    $ps = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
    # conhost --headless: geen venster dat elke 5 minuten even opflitst
    $actie = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot "System32\conhost.exe") -Argument "--headless `"$ps`" $arg"
    $klok  = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $Minuten)
    $regels = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 3) `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    $wie = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive
    Register-ScheduledTask -TaskName $Taak -Action $actie -Trigger $klok -Settings $regels -Principal $wie -Force `
        -Description "Haalt nieuwe BoltStation-code op in $Repo en installeert die in $Dir." | Out-Null
    Write-Host "Automatisch bijwerken staat aan: elke $Minuten minuten, $Repo $(if ($AlleenCode) { '(alleen code)' } else { "-> $Dir" }). Log: $LogBestand"
    return
}

# ── een ronde ─────────────────────────────────────────────────────────────
try { $slot = [IO.File]::Open((Join-Path $Eigen "bezig.lock"), "OpenOrCreate", "ReadWrite", "None") }
catch { Write-Host "Er loopt al een ronde."; return }
try {
    $env:GIT_TERMINAL_PROMPT = "0"; $env:GCM_INTERACTIVE = "never"
    if ((Test-Path $LogBestand) -and (Get-Item $LogBestand).Length -gt 1MB) { Move-Item $LogBestand "$LogBestand.oud" -Force }
    $Stand = LeesStand
    if (Ophalen) {
        # Het eigen exemplaar meenemen; geldt vanaf de volgende ronde
        $bron = Join-Path $Repo (Join-Path "scripts" "auto-bijwerken.ps1")
        if ((Test-Path $bron) -and (Test-Path $Kopie) -and (Get-FileHash $bron).Hash -ne (Get-FileHash $Kopie).Hash) { Copy-Item $bron $Kopie -Force }
        if (-not $AlleenCode) { Installeren }
    }
} catch {
    Log "fout: $($_.Exception.Message)"
    throw
} finally { $slot.Dispose() }
