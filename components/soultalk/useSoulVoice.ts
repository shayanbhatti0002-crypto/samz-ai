"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { RobotBrain } from "@/lib/robot/brain";
import type { EmotionMeta } from "@/lib/robot/emotion-types";
import { NeuralSpeechProvider } from "@/lib/robot/voice";
import { canRecord, recordSentence } from "@/lib/client/recorder";
import { needsRoman, romanize } from "@/lib/client/romanize";
import { writeInRoman } from "@/lib/client/heard";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Recognition = any;

export interface SoulVoice {
  /** Call from a click/tap so audio is allowed to play (Safari/iOS). */
  prime: () => void;
  ttsAvailable: boolean;
  sttAvailable: boolean;
  /** Human-readable truth about what the voice can do (shown in the UI). */
  capability: string;
  speaking: boolean;
  listening: boolean;
  /** How loud the microphone is right now (read by the waveform; changing it does not re-render). */
  micLevel: RefObject<number>;
  /** Live transcript while the user talks. */
  interim: string;
  error: string | null;
  speak: (text: string, meta?: Pick<EmotionMeta, "voiceStyle" | "intensity"> & Partial<Pick<EmotionMeta, "emotion" | "reaction" | "nuance">> | null, onEnd?: () => void) => void;
  cancelSpeech: () => void;
  /** Start one listening turn. `onFinal` receives the recognised sentence. Returns false when unsupported. */
  listen: (onFinal: (text: string) => void, onStop?: (reason: "ended" | "denied" | "error") => void) => boolean;
  stopListening: () => void;
  /** Close the mic at once and throw away what it was hearing. */
  abortListening: () => void;
}

/** Speech output + microphone input, wired to the robot (speaking / listening poses and speech-synced motion). */
export function useSoulVoice(robot: RobotBrain): SoulVoice {
  const provider = useMemo(() => new NeuralSpeechProvider(), []);
  const [engine, setEngine] = useState<"neural" | "browser" | null>(null);
  const autoStt = useRef(false); // the server can transcribe and detect the language itself
  const [ttsAvailable, setTts] = useState(false);
  const [sttAvailable, setStt] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<Recognition | null>(null);
  const micLevel = useRef(0);

  const partialPause = useRef(0); // live typing rests for a minute after the speech service refuses it

  const prime = useCallback(() => provider.prime(), [provider]);

  useEffect(() => {
    setTts(provider.available());
    if (canRecord()) {
      void fetch("/api/transcribe")
        .then((r) => r.json())
        .then((j: { available?: boolean }) => {
          autoStt.current = !!j.available;
          if (autoStt.current) setStt(true);
        })
        .catch(() => {});
    }
    setStt(autoStt.current || (typeof window !== "undefined" && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)));
    return () => {
      provider.cancel();
      try {
        recRef.current?.abort();
      } catch {
        /* already stopped */
      }
      robot.setSpeaking(false);
      robot.setListening(false);
    };
  }, [provider, robot]);

  const cancelSpeech = useCallback(() => {
    provider.cancel();
    robot.setSpeaking(false);
    setSpeaking(false);
  }, [provider, robot]);

  const speak = useCallback<SoulVoice["speak"]>(
    (text, meta, onEnd) => {
      if (!provider.available()) {
        onEnd?.();
        return;
      }
      provider.speak(text, meta?.voiceStyle ?? "neutral", meta?.intensity ?? 50, {
        onEngine: setEngine,
        onStart: () => {
          robot.setSpeaking(true);
          setSpeaking(true);
        },
        onWord: () => robot.pulseSpeech(0.8),
        onEnd: () => {
          robot.setSpeaking(false);
          setSpeaking(false);
          onEnd?.();
        },
      }, { emotion: meta?.emotion, reaction: meta?.reaction, nuance: meta?.nuance });
    },
    [provider, robot],
  );

  const stopListening = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      /* not running */
    }
  }, []);

  const abortListening = useCallback(() => {
    const rec = recRef.current;
    if (!rec) return;
    recRef.current = null;
    rec.onstart = rec.onresult = rec.onerror = rec.onspeechstart = rec.onspeechend = null;
    rec.onend = null;
    try {
      rec.abort();
    } catch {
      /* not running */
    }
    micLevel.current = 0;
    rec.quiet?.();
    setListening(false);
    setInterim("");
    robot.setListening(false);
  }, [robot]);

  const listen = useCallback<SoulVoice["listen"]>(
    (onFinal, onStop) => {
      const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      // the phone's own recogniser types while you talk; record-and-upload is only for browsers that have none
      if (!SR && autoStt.current) {
        // record the sentence and let the model detect the language
        provider.cancel();
        robot.setSpeaking(false);
        setSpeaking(false);
        const turn: Recognition = {};
        const current = () => recRef.current === turn;
        const close = () => {
          micLevel.current = 0;
          setListening(false);
          setInterim("");
          robot.setListening(false);
        };
        let finished = false;
        let asking = false;
        const recording = recordSentence({
          partial: async (audio) => {
            if (asking || !current() || Date.now() < partialPause.current) return;
            asking = true;
            try {
              const res = await fetch("/api/transcribe?partial=1", { method: "POST", headers: { "Content-Type": audio.type }, body: audio });
              if (res.ok) {
                const heard = (await res.json()) as { text?: string; language?: string | null };
                let said = (heard.text ?? "").trim();
                if (needsRoman(said) && writeInRoman(heard.language)) said = await romanize(said);
                // still useful if it lands while the full sentence is being written; the final text replaces it
                if (said && current()) setInterim((shown) => (finished && shown !== "…" ? shown : said));
              } else partialPause.current = Date.now() + 10_000;
            } catch {
              /* only the preview is lost; the whole sentence is still sent at the end */
            }
            asking = false;
          },
          level: (rms) => {
            if (current()) micLevel.current = rms;
          },
          start: () => {
            if (!current()) return;
            setError(null);
            setListening(true);
            robot.setListening(true);
          },
          done: async (audio) => {
            if (!current()) return;
            finished = true;
            micLevel.current = 0;
            let text = "";
            if (audio) {
              setInterim((shown) => shown || "…");
              try {
                const res = await fetch("/api/transcribe", { method: "POST", headers: { "Content-Type": audio.type }, body: audio });
                if (res.ok) {
                  const heard = (await res.json()) as { text?: string; language?: string | null };
                  text = heard.text ?? "";
                  if (writeInRoman(heard.language)) text = await romanize(text);
                } else {
                  if (res.status !== 429) autoStt.current = false; // fall back to the browser's recogniser from the next turn
                  setError("Speech service is busy. Please say that again.");
                }
              } catch {
                setError("I couldn't hear that. Try again.");
              }
            }
            if (!current()) return; // the mic was switched off in the meantime
            recRef.current = null;
            close();
            if (text.trim()) onFinal(text.trim());
            else onStop?.("ended");
          },
          fail: (denied) => {
            if (!current()) return;
            recRef.current = null;
            close();
            setError(denied ? "Microphone permission is blocked. Allow it in your browser to talk with SAMZ." : "I couldn't open the microphone.");
            onStop?.(denied ? "denied" : "error");
          },
        });
        turn.stop = recording.stop;
        turn.abort = recording.abort;
        recRef.current = turn;
        return true;
      }
      if (!SR) return false;
      provider.cancel(); // never listen to ourselves
      robot.setSpeaking(false);
      setSpeaking(false);
      const rec: Recognition = new SR();
      recRef.current = rec;
      rec.lang = "ur-PK"; // Urdu recogniser; English comes back in Urdu letters and is rewritten by romanize()
      rec.interimResults = true;
      rec.continuous = true; // we decide when the sentence is over (below), not the browser
      let finalText = "";
      let lastText = "";
      let romanizing = false;
      // the Urdu recogniser writes Urdu letters: show them as Roman Urdu while the person is still talking
      const show = async (said: string) => {
        if (!needsRoman(said)) return setInterim(said);
        if (romanizing) return;
        romanizing = true;
        const roman = await romanize(said);
        romanizing = false;
        if (recRef.current !== rec) return;
        if (!needsRoman(roman)) setInterim(roman);
        if (lastText !== said) void show(lastText); // more was said meanwhile
      };
      let silence: ReturnType<typeof setTimeout> | null = null;
      let hardStop: ReturnType<typeof setTimeout> | null = null;
      let wave: ReturnType<typeof setInterval> | null = null;
      // this recogniser gives no volume, only "a voice started / stopped": move the bars for as long as it hears one
      const bounce = (on: boolean) => {
        if (wave) clearInterval(wave);
        wave = on ? setInterval(() => (micLevel.current = 0.008 + Math.random() * 0.06), 80) : null;
        if (!on) micLevel.current = 0;
      };
      rec.onspeechstart = () => bounce(true);
      rec.onspeechend = () => bounce(false);
      rec.quiet = () => bounce(false); // used when the mic is thrown away
      const clearTimers = () => {
        if (silence) clearTimeout(silence);
        if (hardStop) clearTimeout(hardStop);
        silence = hardStop = null;
      };
      let reason: "ended" | "denied" | "error" = "ended";
      rec.onstart = () => {
        hardStop = setTimeout(() => stopListening(), 25_000); // never listen forever
        setError(null);
        setListening(true);
        robot.setListening(true);
      };
      rec.onresult = (ev: any) => {
        let interimText = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interimText += r[0].transcript;
        }
        lastText = (finalText + interimText).trim();
        if (!wave) bounce(true); // some phones never report "speech started"
        void show(lastText);
        // end of speech: ~0.9 s of quiet after a finished phrase, ~1.3 s after a half-heard one
        if (silence) clearTimeout(silence);
        if (lastText)
          silence = setTimeout(() => {
            bounce(false);
            stopListening();
          }, interimText ? 1600 : 1200);
      };
      rec.onerror = (ev: any) => {
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          reason = "denied";
          setError("Microphone permission is blocked. Allow it in your browser to talk with SAMZ.");
        } else if (ev.error !== "no-speech" && ev.error !== "aborted") {
          reason = "error";
          setError("I couldn't hear that. Try again.");
        }
      };
      rec.onend = () => {
        clearTimers();
        bounce(false);
        setListening(false);
        robot.setListening(false);
        setInterim("");
        if (recRef.current === rec) recRef.current = null;
        const text = (finalText.trim() || lastText).trim();
        if (text) onFinal(text);
        else onStop?.(reason);
      };
      try {
        rec.start();
        return true;
      } catch {
        robot.setListening(false);
        return false;
      }
    },
    [provider, robot, stopListening],
  );

  const capability = !ttsAvailable
    ? "Speech output isn't available in this browser."
    : engine === "neural"
      ? "Natural voice (Urdu / Hindi / English) with emotion."
      : engine === "browser"
        ? "Browser voice (server voice unavailable): tone follows emotion through pitch and speed. Set GOOGLE_GEMINI_API_KEY for the natural voice."
        : "Natural voice when available, browser voice otherwise.";

  return { prime, ttsAvailable, sttAvailable, capability, speaking, listening, micLevel, interim, error, speak, cancelSpeech, listen, stopListening, abortListening };
}
