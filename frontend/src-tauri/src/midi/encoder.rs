//! Decodering en herkenning van encoders (eindeloze draaiknoppen).
//! Overgenomen uit BoltCatControl (BoltCat.Core/Midi/Encoder.cs), zonder snelheidszones.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum EncoderMode {
    /// Rond een midden (meestal 64): 65 = +1, 63 = −1, 70 = +6. Ook 64/66 (midden 65).
    #[default]
    Offset,
    /// 1…63 = rechtsom, 127 = −1, 126 = −2 (two's complement).
    TwosComplement,
    /// 1…63 = rechtsom, 65 = −1, 66 = −2 (signed bit).
    SignedBit,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncoderSettings {
    #[serde(default)]
    pub mode: EncoderMode,
    #[serde(default = "default_center")]
    pub center: f64,
    #[serde(default)]
    pub invert: bool,
}

fn default_center() -> f64 {
    64.0
}

impl Default for EncoderSettings {
    fn default() -> Self {
        EncoderSettings { mode: EncoderMode::Offset, center: 64.0, invert: false }
    }
}

impl EncoderSettings {
    /// CC-waarde → aantal stappen (positief = rechtsom/omhoog, 0 = niets).
    pub fn decode(&self, value: u8) -> i32 {
        let d = self.raw(value);
        if self.invert { -d } else { d }
    }

    pub fn raw(&self, value: u8) -> i32 {
        let v = value as i32;
        match self.mode {
            EncoderMode::TwosComplement => {
                if v == 0 { 0 } else if v < 64 { v } else { v - 128 }
            }
            EncoderMode::SignedBit => {
                if v < 64 { v } else { -(v - 64) }
            }
            EncoderMode::Offset => {
                let d = v as f64 - self.center;
                if d.abs() < 0.25 {
                    0
                } else {
                    // midden kan tussen twee waarden liggen (64/65): elke afwijking ≥ 1 stap
                    (d.signum() as i32) * (d.abs().round() as i32).max(1)
                }
            }
        }
    }
}

/// Herkent het type encoder uit wat de knop stuurt bij rechtsom en linksom draaien.
pub fn infer(right: &[u8], left: &[u8]) -> Result<EncoderSettings, String> {
    if right.is_empty() || left.is_empty() {
        return Err(tr!("Te weinig gegevens: draai de knop een paar klikjes rechtsom én linksom.", "Not enough data: turn the knob a few clicks clockwise and counter-clockwise.", "Zu wenige Daten: Knopf ein paar Rasten rechts und links herum drehen."));
    }
    let near = |v: &[u8]| v.iter().all(|&x| (x as i32 - 64).abs() <= 24);
    let (rmin, rmax) = (*right.iter().min().unwrap(), *right.iter().max().unwrap());
    let (lmin, lmax) = (*left.iter().min().unwrap(), *left.iter().max().unwrap());
    if near(right) && near(left) {
        if rmin > lmax {
            return Ok(EncoderSettings { mode: EncoderMode::Offset, center: (rmin as f64 + lmax as f64) / 2.0, invert: false });
        }
        if lmin > rmax {
            return Ok(EncoderSettings { mode: EncoderMode::Offset, center: (lmin as f64 + rmax as f64) / 2.0, invert: true });
        }
        return Err(tr!(
            "Rechtsom ({rmin}–{rmax}) en linksom ({lmin}–{lmax}) overlappen. Is dit een gewone draaiknop (0–127)?",
            "Clockwise ({rmin}–{rmax}) and counter-clockwise ({lmin}–{lmax}) overlap. Is this a plain knob (0–127)?",
            "Rechts ({rmin}–{rmax}) und links ({lmin}–{lmax}) überlappen. Ist das ein normaler Drehregler (0–127)?"
        ));
    }
    let low = |v: &[u8]| v.iter().all(|&x| (1..=63).contains(&x));
    let high = |v: &[u8]| v.iter().all(|&x| x >= 64);
    let avg = |v: &[u8]| v.iter().map(|&x| x as f64).sum::<f64>() / v.len() as f64;
    if low(right) && high(left) {
        let mode = if avg(left) >= 96.0 { EncoderMode::TwosComplement } else { EncoderMode::SignedBit };
        return Ok(EncoderSettings { mode, center: 64.0, invert: false });
    }
    if low(left) && high(right) {
        let mode = if avg(right) >= 96.0 { EncoderMode::TwosComplement } else { EncoderMode::SignedBit };
        return Ok(EncoderSettings { mode, center: 64.0, invert: true });
    }
    Err(tr!("Onbekend patroon: rechtsom {rmin}–{rmax}, linksom {lmin}–{lmax}.", "Unknown pattern: clockwise {rmin}–{rmax}, counter-clockwise {lmin}–{lmax}.", "Unbekanntes Muster: rechts {rmin}–{rmax}, links {lmin}–{lmax}."))
}

/// Gewone draaiknop of schuif (absoluut 0–127): rechtsom loopt op, linksom af (of andersom).
pub fn looks_absolute(right: &[u8], left: &[u8]) -> bool {
    fn trend(v: &[u8]) -> f64 {
        if v.len() < 3 {
            return 0.0;
        }
        let (mut up, mut down) = (0, 0);
        for w in v.windows(2) {
            if w[1] > w[0] { up += 1 } else if w[1] < w[0] { down += 1 }
        }
        (up - down) as f64 / (v.len() - 1) as f64
    }
    let distinct = |v: &[u8]| {
        let mut s = v.to_vec();
        s.sort();
        s.dedup();
        s.len()
    };
    if distinct(right) < 3 || distinct(left) < 3 {
        return false;
    }
    let (r, l) = (trend(right), trend(left));
    (r >= 0.6 && l <= -0.6) || (r <= -0.6 && l >= 0.6)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offset_64() {
        let e = infer(&[65, 65, 66], &[63, 63, 62]).unwrap();
        assert_eq!(e.mode, EncoderMode::Offset);
        assert_eq!(e.decode(65), 1);
        assert_eq!(e.decode(62), -2);
        assert!(!e.invert);
    }

    #[test]
    fn offset_65_between() {
        let e = infer(&[66, 66], &[64, 64]).unwrap();
        assert_eq!(e.center, 65.0);
        assert_eq!(e.decode(66), 1);
        assert_eq!(e.decode(64), -1);
    }

    #[test]
    fn twos_complement_and_inverted() {
        let e = infer(&[1, 1, 2], &[127, 127, 126]).unwrap();
        assert_eq!(e.mode, EncoderMode::TwosComplement);
        assert_eq!(e.decode(126), -2);
        let inv = infer(&[127, 127], &[1, 1]).unwrap();
        assert!(inv.invert);
        assert_eq!(inv.decode(127), 1);
    }

    #[test]
    fn signed_bit() {
        let e = infer(&[1, 2], &[65, 66]).unwrap();
        assert_eq!(e.mode, EncoderMode::SignedBit);
        assert_eq!(e.decode(66), -2);
    }

    #[test]
    fn absolute_knob() {
        assert!(looks_absolute(&[10, 11, 12, 13], &[13, 12, 11, 10]));
        assert!(infer(&[10, 11, 12, 13], &[13, 12, 11, 10]).is_err());
    }
}
