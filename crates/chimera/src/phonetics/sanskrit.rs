//! Sanskrit (Devanagari) lyrics → CHIMERA's shared sung-syllable format.
//! No custom oscillator: the existing physical airway, gesture planner and live anatomy render
//! every phoneme. This is an initial text frontend, not a validated chanting pronunciation model.
//! Assumes conservative classical spelling (inherent a, matras, halant, vargas) and no schwa deletion.
use super::syllables::FrontEnd;
use super::{Segment, Syllable};

/// One native Devanagari word, not danda punctuation or numerals.
pub fn is_devanagari(c: char) -> bool {
    matches!(c as u32, 0x0904..=0x0939 | 0x0958..=0x095f | 0x0960..=0x0961 | 0x0972..=0x097f) || c == 'ॐ'
}

fn devanagari_continuation(c: char) -> bool {
    is_devanagari(c) || matches!(c as u32, 0x0900..=0x0903 | 0x093a..=0x094f | 0x0951..=0x0957 | 0x0962..=0x0963)
}

/// Sanskrit vowel duration is phonemic, unlike the English G2P defaults.
fn vowel(c: char) -> Option<Segment> {
    let (ipa, dur) = match c {
        'अ' | 'ा' if c == 'अ' => ("ɐ", None),
        'आ' | 'ा' => ("a", Some(0.29)),
        'इ' | 'ि' => ("i", None),
        'ई' | 'ी' => ("i", Some(0.29)),
        'उ' | 'ु' => ("u", None),
        'ऊ' | 'ू' => ("u", Some(0.29)),
        // Syllabic r/l are not yet CHIMERA vowel targets: documented rhotic/central approximations.
        'ऋ' | 'ृ' => ("ɝ", None),
        'ॠ' | 'ॄ' => ("ɝ", Some(0.29)),
        'ऌ' | 'ॢ' => ("ə", None),
        'ॡ' | 'ॣ' => ("ə", Some(0.29)),
        'ए' | 'े' => ("e", Some(0.27)),
        'ऐ' | 'ै' => ("aɪ", Some(0.32)),
        'ओ' | 'ो' => ("o", Some(0.27)),
        'औ' | 'ौ' => ("aʊ", Some(0.32)),
        _ => return None,
    };
    Some(Segment { dur, ..Segment::new(ipa) })
}

fn consonant(c: char) -> Option<Segment> {
    // Five traditional places, each with voiceless, aspirated, voiced, breathy-voiced and nasal.
    // Sanskrit affricates use CHIMERA's calibrated alveolo-palatal closures provisionally.
    let (ipa, aspirated, vot, breathy) = match c {
        'क' => ("k", Some(false), None, None),
        'ख' => ("k", Some(true), Some(0.095), None),
        'ग' => ("g", None, None, None),
        'घ' => ("g", None, None, Some(true)),
        'ङ' => ("ŋ", None, None, None),
        'च' => ("tɕ", Some(false), None, None),
        'छ' => ("tɕ", Some(true), Some(0.095), None),
        'ज' => ("dʑ", None, None, None),
        'झ' => ("dʑ", None, None, Some(true)),
        'ञ' => ("ɲ", None, None, None),
        'ट' => ("ʈ", Some(false), None, None),
        'ठ' => ("ʈ", Some(true), Some(0.095), None),
        'ड' => ("ɖ", None, None, None),
        'ढ' => ("ɖ", None, None, Some(true)),
        'ण' => ("ɳ", None, None, None),
        'त' => ("t̪", Some(false), None, None),
        'थ' => ("t̪", Some(true), Some(0.095), None),
        'द' => ("d̪", None, None, None),
        'ध' => ("d̪", None, None, Some(true)),
        'न' => ("n̪", None, None, None),
        'प' => ("p", Some(false), None, None),
        'फ' => ("p", Some(true), Some(0.095), None),
        'ब' => ("b", None, None, None),
        'भ' => ("b", None, None, Some(true)),
        'म' => ("m", None, None, None),
        'य' => ("j", None, None, None),
        'र' => ("ɾ", None, None, None),
        'ल' => ("l", None, None, None),
        'ळ' => ("ɭ", None, None, None),
        'व' => ("ʋ", None, None, None),
        'श' => ("ɕ", None, None, None),
        'ष' => ("ʂ", None, None, None),
        'स' => ("s", None, None, None),
        'ह' => ("ɦ", None, None, None),
        _ => return None,
    };
    Some(Segment { aspirated, vot, breathy, ..Segment::new(ipa) })
}

fn nasal_before(next: Option<char>) -> &'static str {
    match next {
        Some('क' | 'ख' | 'ग' | 'घ' | 'ङ') => "ŋ",
        Some('च' | 'छ' | 'ज' | 'झ' | 'ञ') => "ɲ",
        Some('ट' | 'ठ' | 'ड' | 'ढ' | 'ण') => "ɳ",
        Some('त' | 'थ' | 'द' | 'ध' | 'न') => "n̪",
        _ => "m", // verse-final anusvāra varies by recitation tradition
    }
}

fn push_vowel(out: &mut Vec<Syllable>, onset: &mut Vec<Segment>, text: &mut String, nucleus: Segment) {
    let mut onset = std::mem::take(onset);
    // For a medial conjunct, transfer the first consonant into the previous coda,
    // e.g. शान्ति -> शान्-ति, मन्त्र -> मन्-त्र (a provisional syllabification rule).
    if onset.len() > 1 && !out.is_empty() {
        out.last_mut().unwrap().coda.push(onset.remove(0));
    }
    out.push(Syllable {
        text: std::mem::take(text),
        onset,
        nucleus,
        ..Default::default()
    });
}

/// One Devanagari word to syllables. Every emitted nucleus is a physical-engine vowel.
/// Consonants written with halant at word end become the preceding syllable's coda.
pub fn word_syllables(word: &str) -> Vec<Syllable> {
    if word == "ॐ" {
        return vec![Syllable {
            text: word.into(), nucleus: Segment { dur: Some(0.30), ..Segment::new("o") },
            coda: vec![Segment::new("m")], ..Default::default()
        }];
    }
    let mut out: Vec<Syllable> = Vec::new();
    let mut onset: Vec<Segment> = Vec::new();
    let mut written = String::new();
    let mut halant = false;
    let chars: Vec<char> = word.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        if let Some(cons) = consonant(c) {
            if !onset.is_empty() && !halant {
                push_vowel(&mut out, &mut onset, &mut written, Segment::new("ɐ"));
            }
            onset.push(cons);
            written.push(c);
            halant = false;
        } else if c == '्' {
            if !onset.is_empty() {
                written.push(c);
                halant = true;
            }
        } else if let Some(v) = vowel(c) {
            if is_devanagari(c) && !matches!(c, 'ृ' | 'ॄ' | 'ॢ' | 'ॣ') {
                // Independent vowel, not a sign after a consonant: finish the previous one.
                if !onset.is_empty() {
                    if halant {
                        if let Some(last) = out.last_mut() { last.coda.append(&mut onset); last.text.push_str(&written); }
                        written.clear();
                    } else {
                        push_vowel(&mut out, &mut onset, &mut written, Segment::new("ɐ"));
                    }
                }
                out.push(Syllable { text: c.to_string(), nucleus: v, ..Default::default() });
            } else if !onset.is_empty() {
                written.push(c);
                push_vowel(&mut out, &mut onset, &mut written, v);
            } else if let Some(last) = out.last_mut() {
                // Malformed lone matra: preserve the glyph for review; do not invent a note.
                last.text.push(c);
            }
            halant = false;
        } else if c == 'ं' || c == 'ः' || c == 'ँ' {
            if !onset.is_empty() && !halant {
                push_vowel(&mut out, &mut onset, &mut written, Segment::new("ɐ"));
            }
            if let Some(last) = out.last_mut() {
                last.text.push(c);
                if c == 'ं' { last.coda.push(Segment::new(nasal_before(chars.get(i + 1).copied()))); }
                if c == 'ः' { last.coda.push(Segment::new("h")); }
                if c == 'ँ' { last.nucleus.nasalized = Some(true); }
            }
        } else if c == 'ऽ' {
            if let Some(last) = out.last_mut() { last.text.push(c); }
        } else if c == '॑' || c == '॒' || c == '᳚' || c == '᳛' {
            // Vedic pitch accents need their own validated prosody system: ignored, not synthesized.
            if let Some(last) = out.last_mut() { last.text.push(c); }
        }
    }
    if !onset.is_empty() {
        if halant {
            if let Some(last) = out.last_mut() {
                last.coda.append(&mut onset);
                last.text.push_str(&written);
            }
        } else {
            push_vowel(&mut out, &mut onset, &mut written, Segment::new("ɐ"));
        }
    }
    if let Some(last) = out.last_mut() { last.word_end = true; }
    out
}

pub struct Sanskrit;
impl FrontEnd for Sanskrit {
    fn starts(&self, c: char) -> bool { is_devanagari(c) }
    fn continues(&self, c: char) -> bool { devanagari_continuation(c) }
    fn word(&self, word: &str) -> Vec<Syllable> { word_syllables(word) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anatomy::human::BodyMix;
    use crate::phonetics::inventory::phoneme;

    #[test]
    fn five_vargas_are_distinct_in_the_physical_inventory() {
        for (written, ipa) in [
            ("कखगघङ", ["k", "k", "g", "g", "ŋ"]),
            ("चछजझञ", ["tɕ", "tɕ", "dʑ", "dʑ", "ɲ"]),
            ("टठडढण", ["ʈ", "ʈ", "ɖ", "ɖ", "ɳ"]),
            ("तथदधन", ["t̪", "t̪", "d̪", "d̪", "n̪"]),
            ("पफबभम", ["p", "p", "b", "b", "m"]),
        ] {
            let syls = word_syllables(written);
            assert_eq!(syls.len(), 5, "{written}");
            for (syl, symbol) in syls.iter().zip(ipa) {
                assert_eq!(syl.onset[0].ipa, symbol);
                assert!(phoneme(symbol, BodyMix::MALE).is_some(), "{symbol} must change airway geometry");
            }
            assert_eq!(syls[0].onset[0].aspirated, Some(false));
            assert_eq!(syls[1].onset[0].aspirated, Some(true));
            assert_eq!(syls[3].onset[0].breathy, Some(true));
        }
    }

    #[test]
    fn vowels_marks_and_virama() {
        let rama = word_syllables("राम");
        assert_eq!(rama.len(), 2);
        assert_eq!(rama[0].nucleus.ipa, "a");
        assert_eq!(rama[0].nucleus.dur, Some(0.29));
        assert_eq!(rama[1].nucleus.ipa, "ɐ");
        let shanti = word_syllables("शान्तिः");
        assert_eq!(shanti.len(), 2);
        assert_eq!(shanti[0].coda[0].ipa, "n̪");
        assert_eq!(shanti[1].onset[0].ipa, "t̪");
        assert_eq!(shanti[1].coda[0].ipa, "h");
        let mantra = word_syllables("मन्त्र");
        assert_eq!(mantra.len(), 2);
        assert_eq!(mantra[0].coda[0].ipa, "n̪");
        assert_eq!(mantra[1].onset.len(), 2);
    }

    #[test]
    fn nasal_and_chanting_symbols() {
        assert_eq!(word_syllables("अंक")[0].coda[0].ipa, "ŋ");
        assert_eq!(word_syllables("अंच")[0].coda[0].ipa, "ɲ");
        assert_eq!(word_syllables("अंट")[0].coda[0].ipa, "ɳ");
        assert_eq!(word_syllables("अंत")[0].coda[0].ipa, "n̪");
        assert_eq!(word_syllables("अंप")[0].coda[0].ipa, "m");
        assert_eq!(word_syllables("आँ")[0].nucleus.nasalized, Some(true));
        assert_eq!(word_syllables("ॐ")[0].nucleus.ipa, "o");
    }
}
