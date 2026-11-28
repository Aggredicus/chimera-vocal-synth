import { describe,expect,test } from "bun:test";
import { CONSONANTS,VOWELS,keyChoice,flickDirection,insertGlyph,deleteGrapheme,moveCaret } from "../src/ui/sanskritKeyboardModel.ts";
const end=(text:string)=>({start:text.length,end:text.length});
describe("Svara screenshot keyboard independent Unicode model",()=>{
  test("the five alternatives remain in their original directional positions",()=>{
    expect(CONSONANTS).toHaveLength(8);
    expect(VOWELS).toHaveLength(7);
    expect(CONSONANTS[0]).toMatchObject({center:"क",up:"ख",right:"ग",down:"घ",left:"ङ"});
    expect(keyChoice(CONSONANTS[2],"left")).toBe("ण");
    expect(flickDirection(0,-28)).toBe("up");
    expect(flickDirection(29,0)).toBe("right");
    expect(flickDirection(0,31)).toBe("down");
    expect(flickDirection(-28,0)).toBe("left");
    expect(flickDirection(2,3)).toBe("center");
  });
  test("independent vowel becomes a dependent mātrā and strips virāma",()=>{
    expect(insertGlyph("क",end("क"),"आ","vowel").text).toBe("का");
    expect(insertGlyph("क्",end("क्"),"इ","vowel").text).toBe("कि");
    expect(insertGlyph("",end(""),"आ","vowel").text).toBe("आ");
    expect(insertGlyph("क",end("क"),"अ","vowel").text).toBe("क");
    expect(insertGlyph("क",end("क"),"अं","vowel").text).toBe("कं");
    expect(insertGlyph("क",end("क"),"अः","vowel").text).toBe("कः");
    expect(insertGlyph("क",end("क"),"अँ","vowel").text).toBe("कँ");
  });
  test("conjuncts, selections and insertion at the caret",()=>{
    const start=insertGlyph("क",end("क"),"्","literal");
    expect(start.text).toBe("क्");
    expect(insertGlyph(start.text,start.caret,"ष","consonant").text).toBe("क्ष");
    expect(insertGlyph("नमः",{start:1,end:2},"ा","literal").text).toBe("नाः");
    expect(insertGlyph("hello",end("hello"),"्","literal").text).toBe("hello");
  });
  test("backspace removes one grapheme, not half a Devanagari vowel",()=>{
    expect(deleteGrapheme("का",end("का")).text).toBe("");
    expect(deleteGrapheme("नमः",end("नमः")).text).toBe("नम");
    expect(moveCaret("नमः",end("नमः"),-1).start).toBeLessThan(3);
  });
  test("length bounded and caret remains valid",()=>{
    const s="a".repeat(12000);
    const n=insertGlyph(s,end(s),"ख","consonant");
    expect(n.text).toHaveLength(12000);
    expect(n.caret.start).toBeLessThanOrEqual(n.text.length);
  });
});
