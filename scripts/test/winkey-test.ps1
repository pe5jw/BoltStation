# BoltStation – Winkeyer-test (TCP) voor test-engine-v2.0.85
# Praat het WK-protocol met de Winkeyer-emulatie van BoltStation, net als N1MM via com0com/com2tcp.
# Gebruik:  powershell -ExecutionPolicy Bypass -File winkey-test.ps1 [-Port 4545]
# Vooraf: Instellingen → Koppelingen → Winkeyer (TCP) aan; radio op CW, dummyload of laag vermogen.
param([int]$Port = 4545, [string]$HostName = "127.0.0.1")

$ErrorActionPreference = "Stop"
try { $c = New-Object System.Net.Sockets.TcpClient($HostName, $Port) }
catch { Write-Host "Kan niet verbinden met ${HostName}:$Port – staat de Winkeyer in BoltStation aan?" -ForegroundColor Red; exit 1 }
$s = $c.GetStream()
$s.ReadTimeout = 200
$t0 = [Diagnostics.Stopwatch]::StartNew()

function Send([byte[]]$b, [string]$what) {
  $s.Write($b, 0, $b.Length)
  Write-Host ("{0,7:N2} s  → {1}" -f $t0.Elapsed.TotalSeconds, $what) -ForegroundColor DarkGray
}
function SendText([string]$t) { Send ([Text.Encoding]::ASCII.GetBytes($t)) "tekst '$t'" }

# Leest wat de Winkeyer terugstuurt: status (0xC0..), echo van geseinde tekens, versie.
$script:busySeen = $false
function Listen([double]$seconds) {
  $end = $t0.Elapsed.TotalSeconds + $seconds
  $echo = ""
  while ($t0.Elapsed.TotalSeconds -lt $end) {
    try { $b = $s.ReadByte() } catch { continue }
    if ($b -lt 0) { Write-Host "verbinding dicht" -ForegroundColor Red; return $echo }
    $at = "{0,7:N2} s" -f $t0.Elapsed.TotalSeconds
    if (($b -band 0xC0) -eq 0xC0) {
      $busy = ($b -band 0x04) -ne 0
      if ($busy) { $script:busySeen = $true }
      Write-Host ("$at  ← status 0x{0:X2} {1}" -f $b, $(if ($busy) { "BEZIG (seinen)" } else { "klaar" })) -ForegroundColor Yellow
    } elseif ($b -ge 0x20 -and $b -lt 0x7F) {
      $echo += [char]$b
      Write-Host "$at  ← echo '$([char]$b)'" -ForegroundColor Green
    } else {
      Write-Host ("$at  ← 0x{0:X2}" -f $b)
    }
  }
  return $echo
}

Write-Host "== Openen (host open) =="
Send ([byte[]](0x00, 0x02)) "host open"
Start-Sleep -Milliseconds 300
try { $v = $s.ReadByte(); Write-Host "Versie: $v (verwacht 31 = WK3.1)" -ForegroundColor Cyan } catch { Write-Host "Geen versie ontvangen!" -ForegroundColor Red }

Write-Host "`n== Test 1: snelheid 25 WPM en 'TEST PE5JW' – echo en terug naar klaar? =="
Send ([byte[]](0x02, 25)) "snelheid 25 WPM"
SendText "TEST PE5JW"
$e = Listen 7
Write-Host "Echo: '$e'  (verwacht: TEST PE5JW)" -ForegroundColor Cyan

Write-Host "`n== Test 2: snelheid wisselen (18 en dan 32 WPM) – hoor je het verschil? =="
Send ([byte[]](0x02, 18)) "snelheid 18 WPM"
SendText "VVV"
Listen 4 | Out-Null
Send ([byte[]](0x02, 32)) "snelheid 32 WPM"
SendText "VVV"
Listen 3 | Out-Null

Write-Host "`n== Test 3: afbreken (clear buffer, zoals Esc in N1MM) – stopt de radio direct? =="
Send ([byte[]](0x02, 20)) "snelheid 20 WPM"
SendText "CQ CQ CQ TEST DE PE5JW PE5JW TEST"
Listen 2 | Out-Null
Send ([byte[]](0x0A)) "clear buffer (afbreken)"
Listen 3 | Out-Null
Write-Host "Is de radio binnen een halve seconde na 'clear buffer' gestopt en terug op RX?" -ForegroundColor Cyan

Write-Host "`n== Sluiten (host close) =="
Send ([byte[]](0x00, 0x03)) "host close"
$c.Close()
if (-not $script:busySeen) { Write-Host "Let op: nooit status BEZIG gezien." -ForegroundColor Red }
Write-Host "Klaar."
