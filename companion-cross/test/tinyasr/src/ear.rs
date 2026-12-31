//! maya-ear <model.tzf> <silero_vad.onnx> <language> <threads>
//! What the Companion hears short requests with (src/ear.js): loaded once, then asked over and over. On stdin, a request is
//! two little-endian u32 (bytes of hint words, bytes of sound), the hint words separated by |, and 16 kHz mono 16-bit
//! samples; its answer is one line on stdout. "ready" is the first line. Nothing is written to disk. Ends with its stdin.
use std::io::{self, Read, Write};
use tinyasr::{Models, Transcription};

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let mut models = Models::load_file(&a[1], &a[2]).expect("the model");
    models.set_threads(a[4].parse().expect("threads"));
    let (mut input, mut out) = (io::stdin().lock(), io::stdout().lock());
    writeln!(out, "ready").and_then(|()| out.flush()).expect("stdout");
    let mut head = [0u8; 8];
    while input.read_exact(&mut head).is_ok() {
        let size = |i: usize| u32::from_le_bytes([head[i], head[i + 1], head[i + 2], head[i + 3]]) as usize;
        // Two minutes of sound at the most, as the listener keeps.
        assert!(size(0) <= 65_536 && size(4) <= 4_000_000, "a request too big");
        let (mut hints, mut sound) = (vec![0u8; size(0)], vec![0u8; size(4)]);
        input.read_exact(&mut hints).expect("the hints");
        input.read_exact(&mut sound).expect("the sound");
        let hints = String::from_utf8_lossy(&hints).into_owned();
        let hints: Vec<&str> = hints.split('|').filter(|h| !h.is_empty()).collect();
        let pcm: Vec<f32> = sound.chunks_exact(2).map(|b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0).collect();
        sound.fill(0);
        let mut t = Transcription::new(&models, &a[3], 4).expect("the language");
        t.set_context_phrases(&hints, 0.0);
        t.push(&pcm);
        t.finish();
        let mut text = String::new();
        for w in t.flatten() {
            if !text.is_empty() && !w.join {
                text.push(' ');
            }
            text.push_str(&w.text);
        }
        writeln!(out, "{}", text.replace(['\t', '\n', '\r'], " ")).and_then(|()| out.flush()).expect("stdout");
    }
}
