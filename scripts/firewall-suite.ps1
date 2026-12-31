# Zet de Windows-firewall open voor alle programma's van de suite die op deze pc staan.
# BoltStation gebruikt dit script voor de knop bij Instellingen > Web (ingebouwd in de app).
#
#   .\firewall-suite.ps1 [-Dir C:\BoltStation] [-Only engine] [-Status] [-Json]
#
# Per programma een regel, dus elke poort die dat programma zelf opent werkt: ook een
# aangepaste webpoort. Een poort is pas bereikbaar als het programma hem echt opent.
# Blokkeerregels voor deze programma's gaan weg: Windows maakt die als je zijn vraag
# wegklikt, en ze winnen van elke regel die toestaat.
# -Status verandert niets. Anders vraagt Windows een keer om toestemming.
# Alleen ASCII in dit bestand: zo leest Windows PowerShell 5.1 het zonder BOM goed.
param(
    [string]$Dir = "C:\BoltStation",
    [string[]]$Only,
    [switch]$Status,
    [switch]$Json
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$Dir = [IO.Path]::GetFullPath($Dir).TrimEnd("\")
$Parent = Split-Path -Parent $Dir

# LAN en VPN (Tailscale: 100.64.0.0/10), zoals firewall-renfield.ps1
$Net = "LocalSubnet", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10"

# Contest-programma's staan in de BoltStation-map of ernaast (zelfde als snelkoppelingen.ps1)
function Zoek([string[]]$rels) {
    foreach ($base in $Dir, $Parent) {
        if (-not $base) { continue }
        foreach ($rel in $rels) {
            $p = Join-Path $base $rel
            if (Test-Path -LiteralPath $p) { return [IO.Path]::GetFullPath($p) }
        }
    }
}
$Apps = @(
    # De engine controleert zelf op deze naam; de HL2 kan overal staan, dus zonder netwerkgrens (als install.ps1)
    @{ id = "engine"; rule = "ZeusSDR (HPSDR receive)"; exe = (Zoek "engine\publish\StationEngine.exe"); from = @("Any") }
    @{ id = "boltstation"; rule = "BoltStation (BoltContestSuite)"; exe = (Zoek "frontend\BoltStation.exe"); from = $Net }
    @{ id = "not1mm"; rule = "Not1MM-plus (BoltContestSuite)"; exe = (Zoek "not1mm-plus\not1mm-plus.exe", "not1mm\not1mm-plus.exe"); from = $Net }
    # zelfde naam als firewall-renfield.ps1, zodat die twee elkaar herkennen
    @{ id = "renfield"; rule = "Renfield-plus (stations en monitor)"; exe = (Zoek "renfield-plus\renfield-plus.exe", "renfield\renfield-plus.exe"); from = $Net }
    @{ id = "boltcluster"; rule = "BoltCluster (BoltContestSuite)"; exe = (Zoek "boltcluster\boltcluster.exe"); from = $Net }
) | Where-Object { $_.exe }
$Apps = @($Apps)
# BoltVoice draait in de Python van de pc: daar geen programmaregel voor, alleen zijn eigen poort
if (Zoek "boltvoice\venv") { $Apps += @{ id = "boltvoice"; rule = "BoltVoice (BoltContestSuite)"; port = 8076; from = $Net } }
if ($Only) { $Apps = @($Apps | Where-Object { $Only -contains $_.id }) }

function Regels($app) {
    if ($app.exe) {
        Get-NetFirewallApplicationFilter -Program $app.exe -ErrorAction SilentlyContinue |
            Get-NetFirewallRule -ErrorAction SilentlyContinue |
            Where-Object { $_.Direction -eq "Inbound" -and $_.Enabled -eq "True" }
    } else {
        Get-NetFirewallRule -DisplayName $app.rule -ErrorAction SilentlyContinue |
            Where-Object { $_.Direction -eq "Inbound" -and $_.Enabled -eq "True" }
    }
}
function Stand($app) {
    $r = @(Regels $app)
    if (@($r | Where-Object { $_.Action -eq "Block" }).Count) { return "blocked" }
    if (@($r | Where-Object { $_.Action -eq "Allow" -and $_.DisplayName -eq $app.rule }).Count) { return "open" }
    "closed"
}
function Overzicht { @($Apps | ForEach-Object { @{ id = $_.id; state = (Stand $_) } }) }

$now = @(Overzicht)
$canceled = $false
$todo = @($Apps | Where-Object { $id = $_.id; @($now | Where-Object { $_.id -eq $id -and $_.state -ne "open" }).Count })
if (-not $Status -and $todo.Count) {
    $q = { param($s) "'" + $s.Replace("'", "''") + "'" }
    $cmd = "`$ErrorActionPreference='Stop'`n" +
        "function Zet(`$n,`$f,`$m){Get-NetFirewallRule -DisplayName `$n -EA 0|Remove-NetFirewallRule`n" +
        "if(`$m.Program){Get-NetFirewallApplicationFilter -Program `$m.Program -EA 0|Get-NetFirewallRule|?{`$_.Direction -eq 'Inbound' -and `$_.Action -eq 'Block'}|Remove-NetFirewallRule}`n" +
        "New-NetFirewallRule -DisplayName `$n -Direction Inbound -Action Allow -Profile Any -RemoteAddress `$f @m|Out-Null}`n"
    foreach ($a in $todo) {
        $from = ($a.from | ForEach-Object { & $q $_ }) -join ","
        $match = if ($a.exe) { "@{Program=$(& $q $a.exe)}" } else { "@{Protocol='TCP';LocalPort=$($a.port)}" }
        $cmd += "Zet $(& $q $a.rule) @($from) $match`n"
    }
    try {
        $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd))
        Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList "-NoProfile", "-EncodedCommand", $enc
    } catch {
        $canceled = $true
    }
    $now = @(Overzicht)
}

if ($Json) {
    @{ programs = @($now); canceled = $canceled } | ConvertTo-Json -Compress -Depth 4
} else {
    foreach ($p in $now) { Write-Host ("   firewall: {0,-12} {1}" -f $p.id, $p.state) }
    if ($canceled) { Write-Host "   geen toestemming gegeven" -ForegroundColor Yellow }
}
if (@($now | Where-Object { $_.state -ne "open" }).Count) { exit 1 }
exit 0
