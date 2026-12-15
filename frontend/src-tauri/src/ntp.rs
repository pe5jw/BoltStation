//! Tijdcontrole via (S)NTP. Alleen op verzoek van de gebruiker (standaard uit).
//! Meet de afwijking van de pc-klok; de klok zelf wordt NIET verzet
//! (dat vraagt beheerrechten). BoltStation rekent de afwijking zelf door.

use std::net::{ToSocketAddrs, UdpSocket};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const NTP_UNIX_DELTA: f64 = 2_208_988_800.0;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NtpResult {
    /// echte tijd − pc-tijd, ms (positief: de pc loopt achter)
    offset_ms: f64,
    rtt_ms: f64,
    server: String,
    stratum: u8,
}

impl NtpResult {
    pub fn offset_ms(&self) -> f64 {
        self.offset_ms
    }
}

fn now_secs() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64()).unwrap_or(0.0)
}

fn ts(b: &[u8]) -> f64 {
    let s = u32::from_be_bytes([b[0], b[1], b[2], b[3]]) as f64;
    let f = u32::from_be_bytes([b[4], b[5], b[6], b[7]]) as f64 / 4_294_967_296.0;
    s + f - NTP_UNIX_DELTA
}

fn put_ts(b: &mut [u8], t: f64) {
    let t = t + NTP_UNIX_DELTA;
    let s = t.floor();
    b[0..4].copy_from_slice(&(s as u32).to_be_bytes());
    b[4..8].copy_from_slice(&(((t - s) * 4_294_967_296.0) as u32).to_be_bytes());
}

/// Eén meting. Geeft (offset, rtt, stratum).
fn once(sock: &UdpSocket) -> Result<(f64, f64, u8), String> {
    let mut req = [0u8; 48];
    req[0] = 0x23; // LI 0, versie 4, client
    let t1 = now_secs();
    put_ts(&mut req[40..48], t1);
    sock.send(&req).map_err(|e| format!("verzenden: {e}"))?;
    let mut buf = [0u8; 64];
    let n = sock.recv(&mut buf).map_err(|_| tr!("geen antwoord van de tijdserver", "no answer from the time server", "keine Antwort vom Zeitserver"))?;
    let t4 = now_secs();
    if n < 48 {
        return Err(tr!("onvolledig antwoord", "incomplete answer", "unvollständige Antwort"));
    }
    let mode = buf[0] & 7;
    let stratum = buf[1];
    if mode != 4 || stratum == 0 || stratum > 15 {
        return Err(tr!("de server gaf geen geldige tijd", "the server gave no valid time", "der Server lieferte keine gültige Zeit"));
    }
    // het antwoord moet bij ons verzoek horen
    if buf[24..32] != req[40..48] {
        return Err(tr!("antwoord hoort niet bij het verzoek", "answer does not match the request", "Antwort passt nicht zur Anfrage"));
    }
    let t2 = ts(&buf[32..40]);
    let t3 = ts(&buf[40..48]);
    let offset = ((t2 - t1) + (t3 - t4)) / 2.0;
    let rtt = (t4 - t1) - (t3 - t2);
    Ok((offset * 1000.0, rtt * 1000.0, stratum))
}

pub fn query(server: &str) -> Result<NtpResult, String> {
    let host = server.trim();
    if host.is_empty() {
        return Err(tr!("geen tijdserver ingesteld", "no time server set", "kein Zeitserver eingestellt"));
    }
    let target = if host.contains(':') && !host.starts_with('[') && host.matches(':').count() == 1 {
        host.to_string()
    } else {
        format!("{host}:123")
    };
    let addr = target
        .to_socket_addrs()
        .map_err(|e| tr!("{host} niet gevonden: {e}", "{host} not found: {e}", "{host} nicht gefunden: {e}"))?
        .next()
        .ok_or_else(|| tr!("{host} niet gevonden", "{host} not found", "{host} nicht gefunden"))?;
    let sock = UdpSocket::bind(if addr.is_ipv4() { "0.0.0.0:0" } else { "[::]:0" }).map_err(|e| e.to_string())?;
    sock.set_read_timeout(Some(Duration::from_millis(1500))).ok();
    sock.connect(addr).map_err(|e| e.to_string())?;
    // vier metingen, de snelste (kleinste rtt) is het betrouwbaarst
    let mut best: Option<(f64, f64, u8)> = None;
    let mut last_err = String::new();
    for _ in 0..4 {
        match once(&sock) {
            Ok(r) => {
                if best.map_or(true, |b| r.1 < b.1) {
                    best = Some(r)
                }
            }
            Err(e) => last_err = e,
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    let (offset_ms, rtt_ms, stratum) = best.ok_or(last_err)?;
    Ok(NtpResult { offset_ms, rtt_ms, server: addr.to_string(), stratum })
}

#[tauri::command]
pub async fn ntp_query(server: String) -> Result<NtpResult, String> {
    tauri::async_runtime::spawn_blocking(move || query(&server)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tijdstempel_heen_en_terug() {
        let mut b = [0u8; 8];
        let t = 1_796_595_123.456;
        put_ts(&mut b, t);
        assert!((ts(&b) - t).abs() < 1e-6);
    }

    /// Nep-NTP-server die 2,5 s voorloopt op de pc.
    #[test]
    fn meet_afwijking() {
        let srv = UdpSocket::bind("127.0.0.1:0").unwrap();
        let port = srv.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let mut b = [0u8; 48];
            for _ in 0..4 {
                let (_, from) = srv.recv_from(&mut b).unwrap();
                let mut r = [0u8; 48];
                r[0] = 0x24;
                r[1] = 2;
                r[24..32].copy_from_slice(&b[40..48]);
                let t = now_secs() + 2.5;
                put_ts(&mut r[32..40], t);
                put_ts(&mut r[40..48], t);
                srv.send_to(&r, from).unwrap();
            }
        });
        let r = query(&format!("127.0.0.1:{port}")).unwrap();
        assert!((r.offset_ms - 2500.0).abs() < 20.0, "offset {}", r.offset_ms);
        assert_eq!(r.stratum, 2);
    }
}
