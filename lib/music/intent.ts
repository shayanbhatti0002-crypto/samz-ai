/**
 * SoulTalk voice/text commands that are handled on the device instead of by the AI:
 * play a song, stop the song, dance. Roman Urdu / Hindi / English.
 */
import { pickDance } from "../robot/dance";

export type SoulCommand =
  | { type: "none" }
  | { type: "play"; query: string; dance: string }
  | { type: "ask-song" }
  | { type: "stop-music" }
  | { type: "next-song" }
  | { type: "prev-song" }
  | { type: "seek"; seconds: number }
  | { type: "dance"; dance: string }
  | { type: "stop-dance" };

const PLAY = /\b(play|chala|chalao|chalado|chala do|chalana|laga|lagao|lagana|laga do|baja|bajao|bajana|baja do|suna|sunao|sunana|sunna|sunwao|sunado|sun na|suno|sunein|sunen|sunaiye|sunaye|sunadein|sunaen|chalaiye|chalayein|chalaen|lagaiye|lagayein|bajaiye|bajayein|dhoondo|dhundo|find)\b/;
const SONG = /\b(song|songs|gana|gaana|gaane|gane|music|track|naat|nasheed|ghazal)\b/;
const STOP = /\b(stop|band|bund|ruk|ruko|rok|rokdo|rok do|pause|chup)\b/;
const DANCE = /\b(dance|danc|naach|nach|nachna|naachna|nacho|naacho)\b/;
const FILLER = new Set(
  ("suno sunein sunen sunaiye sunaye sunadein sunaen chalaiye chalayein chalaen lagaiye lagayein bajaiye bajayein dhoondo dhundo find play chala chalao chalado chalana laga lagao lagana baja bajao bajana suna sunao sunana sunna sunwao sunado kar karo kardo do de dena den dijiye dijye mujhe mjhe muje hamein humein ye yeh wo woh wala wali wale ka ki ke ko se par pe per on the a an to me for my please plz pls zara zra ek aur or and with also saath sath ab abhi jaldi youtube yt video audio song songs gana gaana gaane gane music track naat nasheed ghazal dance naach nach nachna sath saath bhi bas bs yaar yar samz sam bhai bro").split(" "),
);

const COMMAND = new Set(
  ("suno sunein sunen sunaiye sunaye sunadein sunaen chalaiye chalayein chalaen lagaiye lagayein bajaiye bajayein dhoondo dhundo find play chala chalao chalado chalana laga lagao lagana baja bajao bajana suna sunao sunana sunna sunwao sunado youtube yt video audio song songs gana gaana gaane gane music track naat nasheed ghazal dance naach nach nachna samz").split(" "),
);
const TALK = new Set(
  ("mujhe mjhe muje meri mera mere main mai mein kya kaise kaisa kaisi kyun kyon kab kahan kaun kon kuch koi baat baatein batao bata batana kahani kahaniyan story joke latifa shayari tum aap hum tumhe aapko ho hai hain tha thi raha rahi aaj kal din raat mushkil motivate").split(" "),
);
// "agay kro", "next song", "agla gana" / "peeche kro", "pichla gana", "previous"
const NEXT = /\b(next|agla|agli|agle|aagay|aagey|agay|agey|aage|agy|skip|doosra|dusra|dosra|dusri|doosri|naya|nayi)\b/;
const PREV = /\b(previous|prev|pichla|pichli|pichle|peeche|piche|pichhe|peechay|pecha|pehla|pehle|wapas|wapis|back|purana|puraana)\b/;
const NAV_WORDS = new Set("next agla agli agle aagay aagey agay agey aage agy skip doosra dusra dosra dusri doosri naya nayi previous prev pichla pichli pichle peeche piche pichhe peechay pecha pehla pehle wapas wapis back purana puraana wala wali wale gana gaana gaane gane song songs track kro karo kar do de dena chalao chala laga lagao baja bajao jao ja chalo please plz zara".split(" "));
// "ye song 5 sec agy kro", "10 second peeche", "1 minute aage": any number of seconds
const FORWARD = /^(aage|aagay|aagey|agay|agey|agy|age|agye|agee|forward|next|skip|agla)$/;
const BACKWARD = /^(peeche|piche|pichhe|peche|peechay|pechay|pichay|peechy|pechy|pichy|back|backward|rewind|wapas|wapis|pehle)$/;
const UNIT = /^(s|sec|secs|second|seconds|saikand|sakend|min|mins|minute|minutes|minat|mint)$/;
const SEEK_FILLER = new Set("kr kro karo karein krdo kardo kar do de dena dein dijiye hojaye hojay ho jaye jao ja chalo chala chalao bole bolo isko usko ise gane gaane gaany music".split(" "));
function parseSeek(t: string): number | null {
  const words = t.replace(/(\d)([a-z])/g, "$1 $2").split(" ");
  const nums = words.filter((w) => /^\d+$/.test(w));
  const back = words.some((w) => BACKWARD.test(w));
  if (nums.length !== 1 || (!back && !words.some((w) => FORWARD.test(w)))) return null;
  if (!words.every((w) => /^\d+$/.test(w) || FORWARD.test(w) || BACKWARD.test(w) || UNIT.test(w) || SEEK_FILLER.has(w) || FILLER.has(w))) return null;
  const seconds = Number(nums[0]) * (words.some((w) => /^min/.test(w) || w === "mint") ? 60 : 1);
  return seconds > 0 ? (back ? -seconds : seconds) : null;
}

const clean = (t: string) => t.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim();

export function parseSoulCommand(text: string, rnd: () => number = Math.random, opts: { musicPlaying?: boolean } = {}): SoulCommand {
  const t = clean(text);
  if (!t) return { type: "none" };
  const seek = opts.musicPlaying ? parseSeek(t) : null;
  if (seek !== null) return { type: "seek", seconds: seek };
  // next / previous song: only the navigation words (plus filler like "kro", "song") may be in the sentence, so "play next to you" is still a song title
  if ((NEXT.test(t) || PREV.test(t)) && (opts.musicPlaying || SONG.test(t)) && t.split(" ").every((w) => NAV_WORDS.has(w) || FILLER.has(w))) {
    return PREV.test(t) && !NEXT.test(t) ? { type: "prev-song" } : { type: "next-song" };
  }
  const wantsDance = DANCE.test(t);
  const hasPlay = PLAY.test(t);
  const hasSong = SONG.test(t);
  const hasStop = STOP.test(t);

  if (hasStop && (hasSong || /\b(isko|usko|ise|use|yeh|ye)\b/.test(t) || t.split(" ").length <= 3) && !hasPlay) {
    if (wantsDance && !hasSong) return { type: "stop-dance" };
    return { type: "stop-music" };
  }
  if (hasStop && wantsDance) return { type: "stop-dance" };

  if (hasPlay || (hasSong && /\b(chahiye|sunna|sunni|suna)\b/.test(t))) {
    if (!hasSong && !hasPlay) return { type: "none" };
    // "play" alone is too vague to be a song request unless it is clearly one ("play despacito")
    // command / "song" words go everywhere; small filler words (ho, ka, ek ...) only at the edges so titles like "Tum Hi Ho" survive
    const words = t.split(" ").filter((w) => !COMMAND.has(w));
    while (words.length && FILLER.has(words[0])) words.shift();
    while (words.length && FILLER.has(words[words.length - 1])) words.pop();
    const query = words.join(" ").trim();
    if (!hasSong && !query) return { type: "none" };
    if (!query) return { type: "ask-song" };
    // a lone verb like "sunao" with only a stray word is a request for a story/anything else, so require song hint or "play"
    if (!hasSong && !/\bplay\b/.test(t) && !/\b(chala|chalao|laga|lagao|baja|bajao)\b/.test(t)) {
      // "<title> <artist> suno": accept a short title-like phrase, but not ordinary sentences ("suno meri baat")
      if (words.length > 6 || words.some((w) => TALK.has(w))) return { type: "none" };
    }
    return { type: "play", query, dance: pickDance(t, rnd) };
  }
  if (wantsDance) return { type: "dance", dance: pickDance(t, rnd) };
  return { type: "none" };
}
