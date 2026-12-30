//! tinyasr-hear <model.tzf> <silero_vad.onnx> <language> <threads> [hint words, separated by |]
//! Reads paths of 16 kHz mono 16-bit WAV files, one a line; answers each with one line, its fields parted by tabs:
//!   file <ms> <text>       the whole clip at once
//!   live <first> <last> <busy> <text>   the clip as it comes in, 50 ms at a time:
//!     first: ms from the start of the speech to the first word shown; last: ms from the end of the speech to the last
//!     final word; busy: ms of work for the whole clip. The clock is the audio's, plus the time the work really took.
use std::io::{self, BufRead, Write};
use std::time::Instant;
use tinyasr::{Event, Models, Options, Session, Transcription, Word};

fn join(words: &[Word]) -> String {
    let mut out = String::new();
    for w in words {
        if !out.is_empty() && !w.join {
            out.push(' ');
        }
        out.push_str(&w.text);
    }
    out.replace(['\t', '\n', '\r'], " ")
}

fn ms(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1000.0
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let start = Instant::now();
    let mut models = Models::load_file(&a[1], &a[2]).expect("the model");
    models.set_threads(a[4].parse().expect("threads"));
    println!("load\t{:.0}", ms(start));
    let hints: Vec<&str> = a.get(5).map(|h| h.split('|').filter(|x| !x.is_empty()).collect()).unwrap_or_default();
    for path in io::stdin().lock().lines() {
        let bytes = std::fs::read(path.expect("a path").trim()).expect("the clip");
        // As whisper.js wav() writes it: 44 bytes of header, then the samples.
        let pcm: Vec<f32> = bytes[44..].chunks_exact(2).map(|b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0).collect();

        let t = Instant::now();
        let mut f = Transcription::new(&models, &a[3], 4).expect("the language");
        f.set_context_phrases(&hints, 0.0);
        f.push(&pcm);
        f.finish();
        let whole: Vec<Word> = f.flatten().collect();
        println!("file\t{:.0}\t{}", ms(t), join(&whole));

        let clock = Instant::now();
        let options = Options { clock: Some(Box::new(move || clock.elapsed().as_secs_f64())), ..Options::default() };
        let mut s = Session::new(&models, &a[3], options).expect("the language");
        s.set_context_phrases(&hints, 0.0);
        // Two seconds of quiet follow, as when a person has stopped: the end is heard, not told.
        let mut heard = pcm.clone();
        heard.resize(pcm.len() + 32_000, 0.0);
        let (mut now, mut busy, mut first, mut last) = (0.0f64, 0.0f64, None, 0.0f64);
        let mut said: Vec<Word> = Vec::new();
        for (i, piece) in heard.chunks(800).enumerate() {
            let t = Instant::now();
            let events = s.push(piece);
            let took = ms(t);
            busy += took;
            // Work that takes longer than the audio puts off all that follows.
            now = now.max((i + 1) as f64 * 50.0) + took;
            for e in events {
                match e {
                    Event::Commit(w) => {
                        if !w.is_empty() {
                            first.get_or_insert(now);
                            last = now;
                            said.extend(w);
                        }
                    }
                    Event::Partial { open, tail } if !open.is_empty() || !tail.is_empty() => {
                        first.get_or_insert(now);
                    }
                    _ => {}
                }
            }
        }
        for e in s.finish() {
            match e {
                Event::Commit(w) if !w.is_empty() => {
                    last = now;
                    said.extend(w);
                }
                Event::Replace(w) => said = w,
                _ => {}
            }
        }
        let (from, to) = (whole.first().map_or(0.0, |w| f64::from(w.start)), whole.last().map_or(0.0, |w| f64::from(w.end)));
        println!("live\t{:.0}\t{:.0}\t{:.0}\t{}", first.unwrap_or(now) - from * 1000.0, last - to * 1000.0, busy, join(&said));
        io::stdout().flush().expect("stdout");
    }
}
