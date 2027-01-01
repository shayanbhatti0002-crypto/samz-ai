"use client";

import { useSyncExternalStore } from "react";
import type { RobotBrain } from "@/lib/robot/brain";
import { PROFILES } from "@/lib/robot/emotion-mapper";
import { fxAccent } from "@/lib/robot/fx-spec";
import { normalizeNuance } from "@/lib/robot/nuances";
import type { Emotion } from "@/lib/robot/emotion-types";
import { IconMic, IconStop, IconVolume, IconVolumeOff } from "../Icons";
import { RobotSlot } from "../robot/RobotProvider";
import { type SoulVoice } from "./useSoulVoice";

export type SoulPhase = "idle" | "listening" | "thinking" | "speaking";

export const PHASE_TEXT: Record<SoulPhase, string> = { idle: "Ready", listening: "Listening…", thinking: "Thinking…", speaking: "Speaking…" };

/** Accent per emotion (kept inside the blue-neon family; warm tones only where the robot's eyes turn warm too). */
export const ACCENT: Record<Emotion, string> = {
  idle: "#5cc8ff", happy: "#43e0ff", sad: "#6f8bff", angry: "#ff6b7d", love: "#ff8fb4", caring: "#ffa8c2", excited: "#7cf0ff",
  shy: "#ffa1bd", surprised: "#9ff2ff", confused: "#b497ff", curious: "#68d9ff", bored: "#8aa0b8", playful: "#5ff0d0", calm: "#7fb6ff",
};

/** Subscribes to the robot's emotion engine. React re-renders only when the emotion actually changes. */
export function useEmotion(robot: RobotBrain) {
  return useSyncExternalStore(
    (cb) => robot.onEmotionChange(cb),
    () => robot.emotionStatus,
    () => robot.emotionStatus,
  );
}

interface Props {
  robot: RobotBrain;
  voice: SoulVoice;
  phase: SoulPhase;
  voiceChat: boolean;
  onToggleVoiceChat: () => void;
  speakReplies: boolean;
  onToggleSpeakReplies: () => void;
}

export function SoulStage({ robot, voice, phase, voiceChat, onToggleVoiceChat, speakReplies, onToggleSpeakReplies }: Props) {
  const emo = useEmotion(robot);
  const profile = PROFILES[emo.emotion];
  const accent = fxAccent(emo.emotion, normalizeNuance(emo.nuance)) ?? ACCENT[emo.emotion];
  return (
    <section className="soul-stage glass-soft" data-phase={phase} data-emotion={emo.emotion} style={{ ["--emo" as string]: accent }} aria-label="SoulTalk companion">
      <div className="soul-robot">
        <div className="soul-aura" aria-hidden />
        <RobotSlot live variant="stage" />
      </div>

      <div className="soul-info">
        <div className="soul-title">
          <span className="soul-name">SOULTALK</span>
          <span className="soul-sub">SAMZ · Intelligent AI Companion</span>
        </div>

        <div className="soul-status" role="status" aria-live="polite">
          <span className={`phase-pill phase-${phase}`}>
            <span className="phase-dot" aria-hidden />
            {PHASE_TEXT[phase]}
          </span>
          <span className="emotion-chip" title={profile.body.gesture}>
            <span className="emo-dot" aria-hidden />
            <span className="emo-name">{emo.emotion === "idle" ? "Neutral" : emo.nuance ? emo.nuance.charAt(0).toUpperCase() + emo.nuance.slice(1) : profile.label}</span>
            {emo.emotion !== "idle" && (
              <span className="emo-meter" aria-label={`Intensity ${emo.intensity} percent`}>
                <i style={{ width: `${emo.intensity}%` }} />
              </span>
            )}
          </span>
        </div>

        <div className="soul-readout" data-idle={emo.emotion === "idle"}>
          <div className="readout-top">
            <span className="readout-label">Feeling</span>
            <span className="readout-val">{emo.emotion === "idle" ? "—" : `${emo.intensity}%`}</span>
          </div>
          <div className="readout-bar" aria-hidden>
            <i style={{ width: `${emo.emotion === "idle" ? 0 : emo.intensity}%` }} />
          </div>
          <p className="readout-note">{emo.emotion === "idle" ? "Calm and attentive" : profile.body.gesture}</p>
        </div>

        {voice.interim && <p className="soul-transcript">“{voice.interim}”</p>}
        {voice.error && <p className="soul-error">{voice.error}</p>}

        <div className="soul-controls">
          <button
            className={`voice-orb ${voiceChat ? "on" : ""} ${phase === "listening" ? "hot" : ""}`}
            onClick={onToggleVoiceChat}
            disabled={!voice.sttAvailable}
            aria-pressed={voiceChat}
            title={voice.sttAvailable ? (voiceChat ? "End voice conversation" : "Start voice conversation") : "Microphone input isn't supported in this browser"}
          >
            <span className="orb-ring" aria-hidden />
            {voiceChat ? <IconStop size={16} /> : <IconMic size={18} />}
            <span className="orb-label">{voiceChat ? "End voice chat" : "Voice conversation"}</span>
          </button>
          <button
            className={`soul-toggle ${speakReplies ? "on" : ""}`}
            onClick={onToggleSpeakReplies}
            disabled={!voice.ttsAvailable || voiceChat}
            aria-pressed={speakReplies}
            title={voice.ttsAvailable ? "Read replies aloud" : "Speech output isn't supported in this browser"}
          >
            {speakReplies ? <IconVolume size={16} /> : <IconVolumeOff size={16} />}
            <span>Speak replies</span>
          </button>
        </div>
        <p className="soul-hint">{voice.capability}</p>
      </div>
    </section>
  );
}
