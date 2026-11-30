import { useEffect, useRef, useState } from "react";
import { skippedLines } from "../skipped.ts";
import { useStore } from "../store.ts";
import { KeyboardLauncher } from "./SanskritKeyboard.tsx";
import { useSanskritTextField } from "../sanskritKeyboardBridge.ts";
import { speakText, speakPhrases, scriptPhrases, stopSpeaking, onPlan, currentPlan, spokenWordNow, speakingNow, ipaToPhrases, transcribe, g2p } from "../speech.ts";
import { mouthWords } from "../mouthWords.ts";
import { tokenizeIpa } from "../../wasm/engine.ts";
import { Menu, Slider } from "./Controls.tsx";
import { Chip, Screen } from "./Screen.tsx";
import { ActionBar, PrimaryButton } from "./ActionBar.tsx";
import { ScoreView, planNow } from "./ScoreView.tsx";
import { TubeView } from "./TubeView.tsx";
import { Stroboscope } from "./Stroboscope.tsx";
import type { InfoFn, SlotsFn } from "./AnatomyView.tsx";
import { V } from "../colors.ts";
import { engine } from "../../audio/AudioEngine.ts";

const EXAMPLES = ["Hello. Can you hear me?", "She sells sea shells by the sea shore.", "Every sound here is air moving through a throat.", "ॐ नमः शिवाय।", "सर्वे भवन्तु सुखिनः।", "The quick brown fox jumps over the lazy dog."];

// IPA pulmonic consonant chart (rows = manner, columns = place); empty cells are null
const PLACES = ["Bilabial", "Labiodental", "Dental", "Alveolar", "Postalveolar", "Retroflex", "Palatal", "Velar", "Uvular", "Pharyngeal", "Glottal"];
/** short headings for the chart's narrow columns (the full names are the cells' titles) */
const PLACE_SHORT = ["Bilab", "Labdent", "Dental", "Alveol", "Postalv", "Retrofl", "Palatal", "Velar", "Uvular", "Pharyn", "Glottal"];
const MANNER_SHORT: Record<string, string> = { "Lateral fricative": "Lat fric", Approximant: "Approx" };
const CHART: [string, (string | null)[][]][] = [
  ["Plosive", [["p", "b"], [null, null], [null, null], ["t", "d"], [null, null], ["ʈ", "ɖ"], ["c", "ɟ"], ["k", "g"], ["q", "ɢ"], [null, null], ["ʔ", null]]],
  ["Nasal", [[null, "m"], [null, "ɱ"], [null, null], [null, "n"], [null, null], [null, "ɳ"], [null, "ɲ"], [null, "ŋ"], [null, "ɴ"], [null, null], [null, null]]],
  ["Trill", [[null, "ʙ"], [null, null], [null, null], [null, "r"], [null, null], [null, null], [null, null], [null, null], [null, "ʀ"], [null, null], [null, null]]],
  ["Tap", [[null, null], [null, null], [null, null], [null, "ɾ"], [null, null], [null, "ɽ"], [null, null], [null, null], [null, null], [null, null], [null, null]]],
  ["Fricative", [["ɸ", "β"], ["f", "v"], ["θ", "ð"], ["s", "z"], ["ʃ", "ʒ"], ["ʂ", "ʐ"], ["ç", "ʝ"], ["x", "ɣ"], ["χ", "ʁ"], ["ħ", "ʕ"], ["h", "ɦ"]]],
  ["Lateral fricative", [[null, null], [null, null], [null, null], ["ɬ", "ɮ"], [null, null], [null, null], [null, null], [null, null], [null, null], [null, null], [null, null]]],
  ["Approximant", [[null, null], [null, "ʋ"], [null, null], [null, "ɹ"], [null, null], [null, "ɻ"], [null, "j"], [null, "ɰ"], [null, null], [null, null], [null, null]]],
  ["Lateral", [[null, null], [null, null], [null, null], [null, "l"], [null, null], [null, "ɭ"], [null, "ʎ"], [null, null], [null, null], [null, null], [null, null]]],
];

/** the segment sounding now in the current utterance */
function soundingSegment(): string | null {
  const sp = currentPlan();
  const now = planNow(sp);
  if (!sp || now < 0) return null;
  return sp.plan.segments.find((s) => now >= s.t0 && now < s.t1)?.ipa ?? null;
}

/** Speak mode's readouts under the chin: the sound being made, jaw, lip shape, soft palate */
/** the word being spoken, at the mouth */
export const speechWords = mouthWords(spokenWordNow, V.white);

export const speechSlots: SlotsFn = (_m, a, f) => {
  const sound = soundingSegment();
  const lips = a.lipAp < 0.05 ? "Closed" : a.lipWidth < 0.55 ? "Round" : a.lipAp > 1.3 ? "Open" : "Spread";
  return [
    sound ? { label: "Sound", value: sound, color: V.green, ipa: true } : { label: "Sound", value: "-", color: V.green },
    { label: "Jaw", value: a.jaw.toFixed(1), unit: "cm", color: V.red },
    { label: "Lips", value: lips, color: V.pink },
    { label: "Soft palate", value: f.velumPort > 0.02 ? "Open" : "Shut", color: V.white },
  ];
};

/** what the voice is doing: voiced or not, where the noise is, the lungs */
export const speechInfo: InfoFn = (m, _f, tele) => {
  if (!tele) return [];
  const t = tele.t;
  const out = [t.voicing > 0.3 ? `Voiced ${t.f0.toFixed(0)} Hz` : "Voiceless"];
  if (t.noiseLevel > 1 && t.noiseNode >= 0) {
    const s = m.branchS(t.noiseNode, t.phLen, t.orLen);
    if (s >= 0) out.push(`Noise at ${s.toFixed(1)} cm`);
  }
  out.push(`Lungs ${t.pLung.toFixed(1)} cmH₂O`);
  return out;
};

function ConsonantChart(props: { onPad: (c: string) => void }) {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const id = setInterval(() => setNow(engine.latest ? soundingSegment() : null), 60);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="chart-scroll">
      <table className="ipa-chart">
        <thead>
          <tr>
            <th />
            {PLACES.map((p, i) => (
              <th key={p} scope="col" title={p} aria-label={p}>
                {PLACE_SHORT[i]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {CHART.map(([manner, cells]) => (
            <tr key={manner}>
              <th scope="row" title={manner} aria-label={manner}>
                {MANNER_SHORT[manner] ?? manner}
              </th>
              {cells.map((pair, i) => (
                <td key={i}>
                  {pair.map((sym, j) =>
                    sym ? (
                      <button key={j} className={`ipa${sym === now ? " now" : ""}`} onClick={() => props.onPad(sym)} title={`Say it between two vowels`}>
                        {sym}
                      </button>
                    ) : (
                      <span key={j} className="ipa-empty" />
                    ),
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Sanskrit is not pronounced through a separate JS sampler. Each key invokes the same Rust
 * Sanskrit -> Syllable -> Plan -> moving-airway pipeline as the main Sing and Speak controls. */
const SANSKRIT_VARGAS = [
  [["क","ka"],["ख","kha"],["ग","ga"],["घ","gha"],["ङ","ṅa"]],
  [["च","ca"],["छ","cha"],["ज","ja"],["झ","jha"],["ञ","ña"]],
  [["ट","ṭa"],["ठ","ṭha"],["ड","ḍa"],["ढ","ḍha"],["ण","ṇa"]],
  [["त","ta"],["थ","tha"],["द","da"],["ध","dha"],["न","na"]],
  [["प","pa"],["फ","pha"],["ब","ba"],["भ","bha"],["म","ma"]],
] as const;
const SANSKRIT_VOWELS = [
  ["अ","","a"],["आ","ा","ā"],["इ","ि","i"],["ई","ी","ī"],["उ","ु","u"],["ऊ","ू","ū"],
  ["ऋ","ृ","ṛ"],["ए","े","e"],["ऐ","ै","ai"],["ओ","ो","o"],["औ","ौ","au"]
] as const;
const SANSKRIT_OTHER = [
  ["य","ya"],["र","ra"],["ल","la"],["व","va"],["श","śa"],["ष","ṣa"],["स","sa"],["ह","ha"]
] as const;

function SanskritGrid(props: { vowel: string; onVowel: (vowel: string) => void; onPad: (letter: string) => void }) {
  return (
    <div className="sanskrit-phonetics">
      <div className="sanskrit-vowels" role="group" aria-label="Sanskrit vowel to pronounce after each consonant">
        {SANSKRIT_VOWELS.map(([dev,,name]) => (
          <Chip key={dev} on={props.vowel === dev} onClick={() => props.onVowel(dev)} title={name + " · play the vowel"}>{dev}</Chip>
        ))}
      </div>
      <div className="sanskrit-vargas" role="group" aria-label="Five Sanskrit consonant families">
        {SANSKRIT_VARGAS.flatMap((row,i) => row.map(([dev,name]) => (
          <button type="button" className="sanskrit-phone" key={dev} onClick={() => props.onPad(dev)}
            aria-label={name + " · " + ["velar","palatal","retroflex","dental","labial"][i]}>
            <b lang="sa">{dev}</b><small>{name}</small>
          </button>
        )))}
      </div>
      <div className="sanskrit-vowels" role="group" aria-label="Sanskrit semivowels and sibilants">
        {SANSKRIT_OTHER.map(([dev,name]) => (
          <Chip key={dev} toggle={false} onClick={() => props.onPad(dev)} title={name}>{dev}</Chip>
        ))}
      </div>
      <p className="dim">Sound comes from CHIMERA’s modeled lungs, vocal folds and airway. Sanskrit pronunciation is preliminary; Vedic accents and syllabic ṛ/ḷ need calibration.</p>
    </div>
  );
}

/** Whether speech is sounding, polled each frame (re-renders only when it changes). */
function useSpeaking(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setOn(speakingNow());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return on;
}

/** Speak mode's right column: the speak button, what to say, the gestural score, the consonant chart, the tube and folds. */
export function SpeakRight() {
  const body = useStore((s) => s.body);
  const f0 = useStore((s) => s.source.f0);
  const start = useStore((s) => s.start);
  const stopAll = useStore((s) => s.stopAll);
  const request = useRef(0);
  const [text, setText] = useState(EXAMPLES[0]);
  const keyboardField = useSanskritTextField("speak",text,setText);
  const [ipa, setIpa] = useState(false);
  const [rate, setRate] = useState(1);
  const [busy, setBusy] = useState(false);
  const [trans, setTrans] = useState(currentPlan()?.transcription ?? "");
  const [vowel, setVowel] = useState("ɑ");
  const [sanskritVowel, setSanskritVowel] = useState("अ");
  const [chartMode, setChartMode] = useState<"sanskrit" | "ipa">("sanskrit");
  const speaking = useSpeaking();
  useEffect(() => onPlan((p) => setTrans(p?.transcription ?? "")), []);
  // in IPA mode: the symbols in the box that the voice will not say, updated as the text changes
  const [previewText,setPreviewText]=useState<string|null>(null);
  const [skipped,setSkipped]=useState<ReturnType<typeof skippedLines>>([]);
  const [phoneticsStatus,setPhoneticsStatus]=useState("Not calculated");
  const calculatePhonetics=()=>{
    try{
      const phrases=ipa?ipaToPhrases(text):/[\u0900-\u097f]/u.test(text)?scriptPhrases(text):g2p.toPhrases(text);
      setTrans(transcribe(phrases));
      setSkipped(ipa?skippedLines(text):[]);
      setPreviewText(text+(ipa?"|IPA":"|text"));
      setPhoneticsStatus("Preview calculated");
    }catch(e){setPhoneticsStatus("Calculation failed: "+String(e));}
  };

  const speak = async () => {
    const run = ++request.current, stopVersion = engine.stopVersion;
    setBusy(true);
    try {
      await start();
      // A user may press Stop while WASM is still loading or when returning from
      // a backgrounded tab; never schedule that cancelled voice afterwards.
      if (run !== request.current || stopVersion !== engine.stopVersion) return;
      if (!useStore.getState().started || useStore.getState().mode !== "speak") return;
      await speakText(text, { ipa, body, rate, f0 });
    } finally {
      if (run === request.current) setBusy(false);
    }
  };
  const pad = async (c: string) => {
    const stopVersion = engine.stopVersion;
    await start();
    if (stopVersion !== engine.stopVersion) return;
    if (!useStore.getState().started || useStore.getState().mode !== "speak") return;
    speakPhrases([{ segments: tokenizeIpa(`ˈ${vowel}${c}${vowel}`), intonation: "flat" }], { body, rate, f0 });
  };

  const playSanskrit = async (text: string) => {
    const stopVersion = engine.stopVersion;
    await start();
    if (stopVersion !== engine.stopVersion) return;
    if (!useStore.getState().started || useStore.getState().mode !== "speak") return;
    const phrases = scriptPhrases(text);
    if (phrases.length) speakPhrases(phrases, { body, rate, f0 });
  };
  const sanskritLetter = (letter: string) => {
    const marker = SANSKRIT_VOWELS.find(([v]) => v === sanskritVowel)?.[1] ?? "";
    void playSanskrit(letter + marker);
  };
  const press = () => {
    if (speaking || busy) {
      request.current++;
      setBusy(false);
      stopAll();
    } else void speak();
  };

  return (
    <div className="right right-speak">
      <ActionBar label="Speak" onSpace={press}>
        <PrimaryButton label="Speak" playing={speaking} busy={busy ? "Preparing…" : null} onClick={press} />
        {/* puts an example in the box: the menu always reads Examples, since the box shows the words */}
        <Menu
          label="Examples"
          value=""
          options={[{ value: "", label: "Examples", disabled: true }, ...EXAMPLES.map((ex) => ({ value: ex, label: ex }))]}
          onChange={(ex) => {
            setText(ex);
            setIpa(false);
          }}
        />
        <div className="act-slider">
          <Slider label="Rate" value={rate} min={0.5} max={1.8} onChange={setRate} format={(v) => `${v.toFixed(2)}×`} />
        </div>
        <Chip on={ipa} onClick={() => setIpa(!ipa)}>
          Text is IPA
        </Chip>
        <button type="button" className="phonetics-calculate" aria-label="Calculate speech phonetics"
          onClick={calculatePhonetics}>Calculate phonetics</button>
      </ActionBar>
      <Screen className="s-say" label="What to say">
        <div className="say">
          <div className="say-row"><KeyboardLauncher target="speak" label="अ Compose Sanskrit" />
            <span className="phonetics-state" role="status">{previewText===text+(ipa?"|IPA":"|text")?phoneticsStatus:"Preview out of date · calculation is manual"}</span>
          </div>
          <div className="say-row">
            <textarea
              value={text}
              {...keyboardField}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void speak();
                e.stopPropagation();
              }}
              rows={2}
              spellCheck={!ipa}
              aria-label={ipa ? "IPA to speak" : "Text to speak in English or Devanagari Sanskrit"}
              placeholder={ipa ? "Type IPA, for example ˈhɛloʊ" : "English or Sanskrit: ॐ नमः शिवाय।"}
            />
          </div>
          <div className="say-row">
            <div className="say-read">
              <p className="transcription" aria-live="polite">
                {trans ? `/${trans}/` : ""}
              </p>
              <div className="say-skipped" aria-live="polite">
                {skipped.map((l) => (
                  <p key={l.what}>
                    {l.what}: <span className="say-skipped-sym">{l.symbols.join(" ")}</span>
                  </p>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Screen>
      <Screen className="s-score" title="Gestural score">
        <ScoreView />
      </Screen>
      <Screen
        className="s-chart"
        title="Phonemes"
        sub={chartMode === "sanskrit" ? "Five Sanskrit places · one CHIMERA airway" : "IPA consonants · between two vowels"}
        tools={
          <div className="vowel-pick" role="group" aria-label="Phoneme chart">
            <Chip on={chartMode === "sanskrit"} onClick={() => setChartMode("sanskrit")}>Sanskrit</Chip>
            <Chip on={chartMode === "ipa"} onClick={() => setChartMode("ipa")}>IPA</Chip>
            {chartMode === "ipa" && ["ɑ", "i", "u", "ə"].map((v) => (
              <Chip key={v} on={vowel === v} onClick={() => setVowel(v)} className="ipa-chip">{v}</Chip>
            ))}
          </div>
        }
      >
        {chartMode === "sanskrit" ?
          <SanskritGrid vowel={sanskritVowel} onVowel={(v) => { setSanskritVowel(v); void playSanskrit(v); }} onPad={sanskritLetter} /> :
          <ConsonantChart onPad={(c) => void pad(c)} />
        }
      </Screen>
      <Screen className="s-tube" title="Tube" sub="Glottis to lips">
        <TubeView />
      </Screen>
      <Screen className="s-folds" title="Vocal folds" sub="Slowed 100×">
        <Stroboscope />
      </Screen>
    </div>
  );
}
