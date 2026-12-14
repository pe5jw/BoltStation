# BoltStation – zelftest
#
# Controleert of de onderdelen van BoltStation werken en geeft per test OK / FOUT / OVERGESLAGEN.
# Standaard wordt er NIET gezonden. Met -Zend komen er korte zendtests bij (TUNE, CAT TX/RX,
# Winkeyer "E"): alleen op een dummyload of met laag vermogen!
#
# Gebruik (PowerShell 7):
#   pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1
#   pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1 -Zend
#   pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1 -WebCode geheim -CatPort 19090
#
# Alles gaat naar 127.0.0.1; er gaat niets naar internet. De frequentie, mode en het filter
# worden na de test teruggezet.

param(
  [int]$EnginePort = 4040,
  [int]$CatPort = 19090,
  [int]$TciPort = 40001,
  [int]$WinkeyPort = 4545,
  [int]$WebPort = 5809,
  [string]$WebCode = "",
  [switch]$Zend
)

if ($PSVersionTable.PSVersion.Major -lt 7) { Write-Host "Start dit script met PowerShell 7 (pwsh)." -ForegroundColor Red; exit 1 }
$ErrorActionPreference = "Stop"
$base = "http://127.0.0.1:$EnginePort"
$script:ok = 0; $script:fout = 0; $script:skip = 0
$results = New-Object System.Collections.Generic.List[string]

function Ok([string]$t)   { $script:ok++;   Write-Host "  OK    $t" -ForegroundColor Green;  $results.Add("OK    $t") }
function Fout([string]$t) { $script:fout++; Write-Host "  FOUT  $t" -ForegroundColor Red;    $results.Add("FOUT  $t") }
function Skip([string]$t) { $script:skip++; Write-Host "  --    $t" -ForegroundColor DarkGray; $results.Add("--    $t") }
function Kop([string]$t)  { Write-Host "`n== $t ==" -ForegroundColor Cyan }

function Get([string]$path) { Invoke-RestMethod "$base$path" -TimeoutSec 5 }
function Post([string]$path, $body) {
  Invoke-RestMethod "$base$path" -Method Post -ContentType "application/json" -Body ($body | ConvertTo-Json -Compress) -TimeoutSec 5
}
function Code([string]$url, [string]$method = "GET", [string]$body = $null) {
  try {
    $a = @{ Uri = $url; Method = $method; SkipCertificateCheck = $true; TimeoutSec = 5 }
    if ($body) { $a.Body = $body; $a.ContentType = "application/json" }
    (Invoke-WebRequest @a).StatusCode
  } catch { if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 } }
}

# Stuurt tekst naar een TCP-poort en geeft het antwoord terug (of $null als de poort dicht is).
function Tcp([int]$port, [string]$send, [int]$waitMs = 600) {
  try { $c = [System.Net.Sockets.TcpClient]::new("127.0.0.1", $port) } catch { return $null }
  try {
    $s = $c.GetStream(); $s.ReadTimeout = 300
    if ($send) { $b = [Text.Encoding]::ASCII.GetBytes($send); $s.Write($b, 0, $b.Length) }
    Start-Sleep -Milliseconds $waitMs
    $out = ""; $buf = New-Object byte[] 4096
    while ($c.Available -gt 0) { $n = $s.Read($buf, 0, $buf.Length); $out += [Text.Encoding]::ASCII.GetString($buf, 0, $n) }
    return $out
  } finally { $c.Close() }
}
function Wait-State([scriptblock]$cond, [int]$ms = 2000) {
  $end = [DateTime]::Now.AddMilliseconds($ms)
  do { $st = Get "/api/state"; if (& $cond $st) { return $st }; Start-Sleep -Milliseconds 150 } while ([DateTime]::Now -lt $end)
  return $st
}

Write-Host "BoltStation zelftest – engine op $base$(if ($Zend) { ' – MET zendtests' } else { ' – zonder zenden' })"

# ---------------------------------------------------------------- engine
Kop "Engine en HTTP-API"
$st = $null
try { $st = Get "/api/state" }
catch {
  $why = $_.Exception.Message
  Write-Host "  (op poort $EnginePort: $why)" -ForegroundColor DarkGray
  # zelf zoeken: de engine-poort is instelbaar. Eerst de poorten waarop het engine-proces luistert.
  $ports = @()
  try {
    $procs = Get-Process -Name "StationEngine" -ErrorAction SilentlyContinue
    foreach ($pr in $procs) { $ports += (Get-NetTCPConnection -State Listen -OwningProcess $pr.Id -ErrorAction SilentlyContinue).LocalPort }
    if ($ports) { Write-Host "  engine-proces luistert op: $((($ports | Sort-Object -Unique) -join ', '))" -ForegroundColor DarkGray }
  } catch {}
  foreach ($p in (@($ports | Sort-Object -Unique) + (4040..4060))) {
    if ($p -eq $EnginePort) { continue }
    try {
      $x = Invoke-RestMethod "http://127.0.0.1:$p/api/state" -TimeoutSec 1
      if ($x.PSObject.Properties.Name -contains "vfoHz") { $EnginePort = $p; $base = "http://127.0.0.1:$p"; $st = $x; Write-Host "  engine gevonden op poort $p" -ForegroundColor Yellow; break }
    } catch {}
  }
}
if ($st) { Ok "engine bereikbaar op $base" }
else {
  Fout "engine niet gevonden (poort 4040–4060). Draait BoltStation en is de radio-engine gestart? Kijk in BoltStation bij Instellingen welke poort de engine heeft en geef die mee met -EnginePort."
  Write-Host ""; exit 1
}
$radio = $st.status -eq "Connected"
if ($radio) { Ok "radio verbonden" } else { Skip "radio niet verbonden ($($st.status)) – radiotests worden overgeslagen" }
try { $cap = Get "/api/capabilities"; Ok "capabilities ($(@($cap.PSObject.Properties).Count) velden)" } catch { Skip "/api/capabilities niet beschikbaar" }
try { $d = @((Get "/api/boltstation/dvk") | ForEach-Object { $_ }); Ok "spraakgeheugens: $($d.Count) van 8 gevuld$(if ($d.Count) { ' (F' + (($d | ForEach-Object slot) -join ', F') + ')' })" }
catch { Fout "spraakgeheugen-API (patch 10) ontbreekt" }
try { $m = Get "/api/boltstation/macros?after=0"; Ok "macro-wachtrij (patch 13) aanwezig, volgnummer $($m.seq)" }
catch { Fout "macro-API (patch 13) ontbreekt – oude engine?" }
$c = Code "$base/api/boltstation/macros" "POST" '{"kind":"bestaatniet","arg":""}'
if ($c -eq 400) { Ok "onbekende macro wordt geweigerd (400)" } else { Fout "onbekende macro gaf $c (verwacht 400)" }

# ---------------------------------------------------------------- afstemmen
$orig = $null
if ($radio) {
  Kop "Afstemmen, mode en filter (via de API)"
  $orig = [pscustomobject]@{ hz = $st.vfoHz; mode = $st.mode; lo = $st.filterLowHz; hi = $st.filterHighHz }
  try {
  $testHz = if ($st.vfoHz -ge 7000000 -and $st.vfoHz -le 7200000) { 7151000 } else { [int64]$st.vfoHz + 1000 }
  Post "/api/vfo" @{ hz = $testHz; receiver = 0 } | Out-Null
  $s2 = Wait-State { param($x) $x.vfoHz -eq $testHz }
  if ($s2.vfoHz -eq $testHz) { Ok "VFO naar $testHz Hz" } else { Fout "VFO staat op $($s2.vfoHz), verwacht $testHz" }
  Post "/api/mode" @{ mode = "USB"; receiver = 0 } | Out-Null
  $s2 = Wait-State { param($x) $x.mode -eq "USB" }
  if ($s2.mode -eq "USB") { Ok "mode naar USB" } else { Fout "mode is $($s2.mode), verwacht USB" }
  Post "/api/bandwidth" @{ low = 200; high = 2600 } | Out-Null
  $s2 = Wait-State { param($x) $x.filterLowHz -eq 200 -and $x.filterHighHz -eq 2600 }
  if ($s2.filterLowHz -eq 200 -and $s2.filterHighHz -eq 2600) { Ok "filter 200–2600 Hz" } else { Fout "filter is $($s2.filterLowHz)–$($s2.filterHighHz)" }
  } catch { Fout "afstemmen via de API: $($_.Exception.Message)" }
}

# ---------------------------------------------------------------- CAT
Kop "CAT (Kenwood TS-2000) op poort $CatPort"
$r = Tcp $CatPort "FA;"
if ($null -eq $r) {
  Skip "CAT-poort $CatPort dicht – zet CAT aan in Instellingen → Koppelingen (werkt na herstart van de engine), of geef -CatPort"
} else {
  if ($r -match "^FA(\d{11});") { Ok "FA; → $($Matches[1].TrimStart('0')) Hz" } else { Fout "FA; gaf '$r'" }
  $r = Tcp $CatPort "MD;"
  if ($r -match "^MD\d;") { Ok "MD; → $r" } else { Fout "MD; gaf '$r'" }
  $r = Tcp $CatPort "IF;"
  if ($r -match "^IF.{30,}?;") { Ok "IF; ($($r.Length) tekens)" } else { Fout "IF; gaf '$r'" }
  if ($radio) {
    $catHz = if ($orig) { [int64]$orig.hz + 2000 } else { 7152000 }
    Tcp $CatPort ("FA{0:D11};" -f $catHz) 300 | Out-Null
    $s2 = Wait-State { param($x) $x.vfoHz -eq $catHz }
    if ($s2.vfoHz -eq $catHz) { Ok "frequentie zetten via CAT ($catHz Hz)" } else { Fout "via CAT gezet: $catHz, engine staat op $($s2.vfoHz)" }
  }
  # macro-commando's (patch 13) – alleen vragen en stop, dus niets zenden
  $r = Tcp $CatPort "PB;KY;BSXX;"
  if ($r -eq "PB0;KY0;?;") { Ok "macro-commando's: PB; KY; en onbekend BSXX; geven 'PB0;KY0;?;'" } else { Fout "macro-commando's gaven '$r' (verwacht 'PB0;KY0;?;')" }
  $before = (Get "/api/boltstation/macros?after=0").seq
  Tcp $CatPort "BSST;" 300 | Out-Null
  $q = Get "/api/boltstation/macros?after=$before"
  if (@($q.items | Where-Object kind -eq "stop").Count -ge 1) { Ok "BSST; komt in de macro-wachtrij (BoltStation voert 'alles stoppen' uit)" } else { Fout "BSST; niet in de wachtrij" }
}

# ---------------------------------------------------------------- TCI
Kop "TCI op poort $TciPort"
$ws = [System.Net.WebSockets.ClientWebSocket]::new()
try {
  $cts = [Threading.CancellationTokenSource]::new(4000)
  $ws.ConnectAsync([Uri]"ws://127.0.0.1:$TciPort", $cts.Token).Wait()
  $text = ""; $buf = [byte[]]::new(65536); $end = [DateTime]::Now.AddSeconds(2)
  while ([DateTime]::Now -lt $end -and $text -notmatch "ready;") {
    $seg = [ArraySegment[byte]]::new($buf)
    $t = $ws.ReceiveAsync($seg, $cts.Token)
    if (-not $t.Wait(1500)) { break }
    if ($t.Result.MessageType -eq "Text") { $text += [Text.Encoding]::UTF8.GetString($buf, 0, $t.Result.Count) }
  }
  if ($text -match "protocol:([^;]+);") { Ok "TCI verbonden, protocol $($Matches[1])" } else { Fout "TCI: geen protocol-regel ontvangen" }
  if ($text -match "ready;") { Ok "TCI meldt ready" } else { Fout "TCI: geen 'ready;'" }
  if ($text -match "vfo:0,0,(\d+);") { Ok "TCI VFO A = $($Matches[1]) Hz" } elseif ($radio) { Fout "TCI: geen vfo:0,0 in de begintoestand" }
  $ws.CloseAsync("NormalClosure", "", [Threading.CancellationToken]::None).Wait(1000) | Out-Null
} catch {
  Skip "TCI-poort $TciPort dicht – zet TCI aan in Instellingen → Koppelingen, of geef -TciPort"
} finally { $ws.Dispose() }

# ---------------------------------------------------------------- Winkeyer
Kop "Winkeyer-emulatie (TCP) op poort $WinkeyPort"
try {
  $wk = [System.Net.Sockets.TcpClient]::new("127.0.0.1", $WinkeyPort)
  $s = $wk.GetStream(); $s.ReadTimeout = 800
  $s.Write([byte[]](0x00, 0x02), 0, 2); Start-Sleep -Milliseconds 300
  $v = -1; try { $v = $s.ReadByte() } catch {}
  if ($v -eq 31) { Ok "host open → versie 31 (WK3.1)" } else { Fout "host open gaf versie $v (verwacht 31)" }
  $s.Write([byte[]](0x02, 22), 0, 2)   # snelheid zetten (zendt niets)
  Ok "snelheid 22 WPM gezet"
  if ($Zend -and $radio) {
    # Winkeyer seint alleen in CW: even naar CWU, daarna terug
    $modeNu = (Get "/api/state").mode
    if ($modeNu -ne "CWU" -and $modeNu -ne "CWL") { Post "/api/mode" @{ mode = "CWU"; receiver = 0 } | Out-Null; Start-Sleep -Milliseconds 500 }
    $s.Write([byte[]](0x02, 20), 0, 2); $s.Write([byte[]][char[]]"E", 0, 1)
    $echo = ""; $busy = $false; $end = [DateTime]::Now.AddSeconds(3)
    while ([DateTime]::Now -lt $end) { try { $b = $s.ReadByte() } catch { continue }; if (($b -band 0xC4) -eq 0xC4) { $busy = $true } elseif ($b -ge 0x20 -and $b -lt 0x7F) { $echo += [char]$b } }
    if ($echo -eq "E") { Ok "'E' geseind in CW, echo terug$(if ($busy) { ', status bezig gezien' })" } else { Fout "seinen 'E' in CW: echo '$echo'" }
    if ($modeNu -ne "CWU" -and $modeNu -ne "CWL") { Post "/api/mode" @{ mode = $modeNu; receiver = 0 } | Out-Null }
  }
  $s.Write([byte[]](0x00, 0x03), 0, 2); $wk.Close()
} catch { Skip "Winkeyer-poort $WinkeyPort dicht – zet de Winkeyer aan in Instellingen → Koppelingen, of geef -WinkeyPort" }

# ---------------------------------------------------------------- webtoegang
Kop "Webtoegang (HTTPS) op poort $WebPort"
$c = Code "https://127.0.0.1:$WebPort/index.html"
if ($c -eq 0) {
  Skip "webtoegang uit of andere poort (-WebPort)"
} else {
  if ($c -eq 200) { Ok "HTTPS-pagina bereikbaar" } else { Fout "HTTPS gaf $c" }
  try {
    $tcp = [System.Net.Sockets.TcpClient]::new("127.0.0.1", $WebPort)
    $ssl = [System.Net.Security.SslStream]::new($tcp.GetStream(), $false, { $true })
    $ssl.AuthenticateAsClient("127.0.0.1")
    $cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($ssl.RemoteCertificate)
    $tcp.Close()
    Ok "certificaat: $($cert.Subject), geldig tot $($cert.NotAfter.ToString('yyyy-MM-dd'))"
    $chain = [System.Security.Cryptography.X509Certificates.X509Chain]::new()
    $chain.ChainPolicy.RevocationMode = "NoCheck"
    if ($chain.Build($cert)) { Ok "certificaat wordt door Windows vertrouwd (BoltStation-CA geïnstalleerd)" }
    else { Skip "certificaat (nog) niet vertrouwd door Windows – CA installeren in Instellingen → Web als je het slotje wilt" }
  } catch { Fout "certificaat uitlezen mislukt: $($_.Exception.Message)" }
  $c = Code "https://127.0.0.1:$WebPort/api/boltstation/web-login" "POST" '{"code":"zeker-fout-123"}'
  if ($c -eq 401) { Ok "foute toegangscode wordt geweigerd (401)" }
  elseif ($c -eq 200) { Skip "geen toegangscode ingesteld (iedereen op je LAN kan erbij)" }
  else { Fout "web-login gaf $c" }
  if ($WebCode) {
    $c = Code "https://127.0.0.1:$WebPort/api/boltstation/web-login" "POST" (@{ code = $WebCode } | ConvertTo-Json -Compress)
    if ($c -eq 200) { Ok "juiste toegangscode werkt" } else { Fout "juiste toegangscode gaf $c" }
  }
}

# ---------------------------------------------------------------- zenden
if ($Zend -and $radio) {
  Kop "Zenden (dummyload!)"
  try {
  Post "/api/tx/tun" @{ on = $true } | Out-Null; Start-Sleep -Milliseconds 1500
  $p = Get "/api/radio/ptt-status"
  if ($p.tunOn) { Ok "TUNE aan" } else { Fout "TUNE niet aan (engine meldt tunOn=false)" }
  Post "/api/tx/tun" @{ on = $false } | Out-Null; Start-Sleep -Milliseconds 400
  $p = Get "/api/radio/ptt-status"
  if (-not $p.tunOn -and -not $p.moxOn) { Ok "TUNE uit, terug op ontvangst" } else { Fout "na TUNE uit nog niet op ontvangst" }
  $r = Tcp $CatPort "TX;" 800
  if ($null -ne $r) {
    $p = Get "/api/radio/ptt-status"
    if ($p.moxOn) { Ok "CAT TX; zet de zender aan" } else { Fout "CAT TX; zette de zender niet aan" }
    Start-Sleep -Milliseconds 300; Tcp $CatPort "RX;" 300 | Out-Null; Start-Sleep -Milliseconds 400
    $p = Get "/api/radio/ptt-status"
    if (-not $p.moxOn) { Ok "CAT RX; terug op ontvangst" } else { Fout "na CAT RX; nog in zenden!"; Post "/api/tx/mox" @{ on = $false } | Out-Null }
  }
  } catch {
    Fout "zendtest: $($_.Exception.Message)"
    try { Post "/api/tx/tun" @{ on = $false } | Out-Null; Post "/api/tx/mox" @{ on = $false } | Out-Null } catch {}
  }
} elseif ($Zend) { Skip "zendtests: radio niet verbonden" }
else { Kop "Zenden"; Skip "zendtests overgeslagen (start met -Zend, op een dummyload)" }

# ---------------------------------------------------------------- terugzetten
if ($orig) {
  try {
    Post "/api/mode" @{ mode = $orig.mode; receiver = 0 } | Out-Null
    Post "/api/vfo" @{ hz = [int64]$orig.hz; receiver = 0 } | Out-Null
    Post "/api/bandwidth" @{ low = $orig.lo; high = $orig.hi } | Out-Null
    Write-Host "`nFrequentie, mode en filter teruggezet ($($orig.hz) Hz, $($orig.mode))." -ForegroundColor DarkGray
  } catch { Write-Host "Terugzetten mislukt: $($_.Exception.Message)" -ForegroundColor Yellow }
}

# ---------------------------------------------------------------- samenvatting
Write-Host "`n== Samenvatting ==" -ForegroundColor Cyan
Write-Host ("  {0} OK, {1} FOUT, {2} overgeslagen" -f $script:ok, $script:fout, $script:skip) -ForegroundColor $(if ($script:fout) { "Red" } else { "Green" })
$log = Join-Path $PSScriptRoot ("boltstation-test-{0:yyyyMMdd-HHmmss}.txt" -f (Get-Date))
try { $results | Set-Content -Path $log -Encoding UTF8; Write-Host "  Uitslag bewaard in $log" -ForegroundColor DarkGray } catch {}
if ($script:fout) { exit 1 }
