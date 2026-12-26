# Laat Renfield-plus door de Windows-firewall: TCP 2239 voor stations via een VPN, de multicast van de
# stations op het eigen netwerk, en de contest-monitor. Alleen vanaf eigen netwerken en VPN's.
#
#   .\firewall-renfield.ps1 [-Exe <pad naar renfield-plus.exe>] [-Controle] [-Verwijder]
#
# Kijkt eerst of het al goed staat; alleen als er iets moet veranderen vraagt Windows om toestemming.
# Met -Controle verandert er niets. Exitcode 0: in orde, 1: niet.
param(
    [string]$Exe = (Join-Path $PSScriptRoot "renfield-plus.exe"),
    [switch]$Controle,
    [switch]$Verwijder
)
$ErrorActionPreference = "Stop"
$RuleName = "Renfield-plus (stations en monitor)"
# LAN, en de adressen van Tailscale (100.64.0.0/10)
$Netwerken = "LocalSubnet", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10"
$Exe = [IO.Path]::GetFullPath($Exe)

# Inkomende regels die voor dit programma gelden
function Regels {
    @(Get-NetFirewallApplicationFilter -Program $Exe -ErrorAction SilentlyContinue |
        Get-NetFirewallRule -ErrorAction SilentlyContinue |
        Where-Object { $_.Direction -eq "Inbound" -and $_.Enabled -eq "True" })
}
# Wie de vraag van Windows ooit wegklikte, heeft een blokkeerregel; die wint van elke regel die toestaat.
function Geblokkeerd { @(Regels | Where-Object { $_.Action -eq "Block" }).Count -gt 0 }
function InOrde {
    -not (Geblokkeerd) -and @(Regels | Where-Object { $_.DisplayName -eq $RuleName -and $_.Action -eq "Allow" }).Count -gt 0
}

if ($Controle) {
    if (InOrde) { Write-Host "   firewall: Renfield-plus mag erdoor"; exit 0 }
    Write-Host "   firewall: Renfield-plus staat er nog niet goed in$(if (Geblokkeerd) { ' (Windows blokkeert het)' })" -ForegroundColor Yellow
    exit 1
}
if (-not $Verwijder -and (InOrde)) { Write-Host "   firewall: al in orde"; exit 0 }

$q = { param($s) "'" + $s.Replace("'", "''") + "'" }
$opdracht = "`$ErrorActionPreference = 'Stop'; " +
    "Get-NetFirewallRule -DisplayName $(& $q $RuleName) -ErrorAction SilentlyContinue | Remove-NetFirewallRule; "
if (-not $Verwijder) {
    $opdracht += "Get-NetFirewallApplicationFilter -Program $(& $q $Exe) -ErrorAction SilentlyContinue | Get-NetFirewallRule | " +
        "Where-Object { `$_.Direction -eq 'Inbound' -and `$_.Action -eq 'Block' } | Remove-NetFirewallRule; " +
        "New-NetFirewallRule -DisplayName $(& $q $RuleName) -Direction Inbound -Action Allow -Profile Any " +
        "-Program $(& $q $Exe) -RemoteAddress $(($Netwerken | ForEach-Object { & $q $_ }) -join ',') | Out-Null"
}
Write-Host "   firewall-regel voor Renfield-plus (Windows vraagt om toestemming)"
try {
    $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($opdracht))
    Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList "-NoProfile", "-EncodedCommand", $enc
} catch {
    Write-Host "   geen toestemming: $($_.Exception.Message)" -ForegroundColor Yellow
}
if ($Verwijder) { exit 0 }
if (InOrde) { Write-Host "   firewall: TCP 2239, multicast en monitor staan open voor eigen netwerken en VPN's"; exit 0 }
Write-Host "   firewall-regel niet toegevoegd: stations op andere pc's kunnen misschien niet verbinden. Later alsnog: firewall-renfield.cmd in de map van Renfield-plus." -ForegroundColor Yellow
exit 1
