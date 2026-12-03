//! MIDI-berichten en een parser voor een ruwe byte-stroom (Linux raw MIDI).
//! Overgenomen uit BoltCatControl (BoltCat.Core/Midi/MidiMessage.cs).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MidiKind {
    NoteOff,
    NoteOn,
    ControlChange,
    Other,
}

/// Eén MIDI-bericht. Kanaal 1–16 (zoals op de controller), nummer = noot of CC.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MidiMessage {
    pub kind: MidiKind,
    pub channel: u8,
    pub number: u8,
    pub value: u8,
}

impl MidiMessage {
    pub fn from_bytes(status: u8, d1: u8, d2: u8) -> Self {
        let channel = (status & 0x0F) + 1;
        let kind = match status & 0xF0 {
            0x80 => MidiKind::NoteOff,
            0x90 => MidiKind::NoteOn,
            0xB0 => MidiKind::ControlChange,
            _ => MidiKind::Other,
        };
        MidiMessage { kind, channel, number: d1 & 0x7F, value: d2 & 0x7F }
    }

    /// Note On met velocity 0 telt als loslaten (veel controllers doen dat zo).
    pub fn is_press(&self) -> bool {
        match self.kind {
            MidiKind::NoteOn => self.value > 0,
            MidiKind::ControlChange => self.value >= 64,
            _ => false,
        }
    }

    pub fn is_release(&self) -> bool {
        matches!(self.kind, MidiKind::NoteOff)
            || (self.kind == MidiKind::NoteOn && self.value == 0)
            || (self.kind == MidiKind::ControlChange && self.value < 64)
    }
}

/// Byte-stroom → berichten. Running status; SysEx en realtime worden overgeslagen.
#[derive(Default)]
pub struct MidiParser {
    status: u8,
    data: [u8; 2],
    count: usize,
    in_sysex: bool,
}

impl MidiParser {
    pub fn feed(&mut self, bytes: &[u8], out: &mut Vec<MidiMessage>) {
        for &b in bytes {
            if b >= 0xF8 {
                continue; // realtime (clock, active sensing)
            }
            if b == 0xF0 {
                self.in_sysex = true;
                continue;
            }
            if b == 0xF7 {
                self.in_sysex = false;
                continue;
            }
            if self.in_sysex {
                continue;
            }
            if b & 0x80 != 0 {
                self.status = if b >= 0xF0 { 0 } else { b };
                self.count = 0;
                continue;
            }
            if self.status == 0 {
                continue;
            }
            self.data[self.count] = b;
            self.count += 1;
            let needed = if matches!(self.status & 0xF0, 0xC0 | 0xD0) { 1 } else { 2 };
            if self.count < needed {
                continue;
            }
            let m = MidiMessage::from_bytes(self.status, self.data[0], if needed == 2 { self.data[1] } else { 0 });
            if m.kind != MidiKind::Other {
                out.push(m);
            }
            self.count = 0; // running status: zelfde status blijft gelden
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn running_status_and_realtime() {
        let mut p = MidiParser::default();
        let mut out = vec![];
        // CC 10 = 65, dan running status CC 10 = 63, met een clock-byte ertussen
        p.feed(&[0xB0, 10, 65, 0xF8, 10, 63], &mut out);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].kind, MidiKind::ControlChange);
        assert_eq!((out[0].channel, out[0].number, out[0].value), (1, 10, 65));
        assert_eq!(out[1].value, 63);
    }

    #[test]
    fn note_on_zero_is_release() {
        let m = MidiMessage::from_bytes(0x91, 36, 0);
        assert!(m.is_release() && !m.is_press());
        assert_eq!(m.channel, 2);
    }
}
