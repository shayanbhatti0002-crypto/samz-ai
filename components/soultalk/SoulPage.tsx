"use client";

import { isTurnDrag, turnBy, turntable } from "@/lib/robot/turntable";
import { useRef, useState, type RefObject } from "react";
import { useStillStage } from "./useStillStage";
import { MicWave } from "./MicWave";
import { useTyped } from "./useTyped";
import { cursorFlick, swipeSlap, type CursorPoint } from "@/lib/robot/slap";
import { PROFILES } from "@/lib/robot/emotion-mapper";
import { fxAccent } from "@/lib/robot/fx-spec";
import { normalizeNuance } from "@/lib/robot/nuances";
import type { RobotBrain } from "@/lib/robot/brain";
import { IconArrow, IconChat, IconMic, IconSkipBack, IconSkipNext, IconStop, IconVolume, IconVolumeOff } from "../Icons";
import { RobotSlot } from "../robot/RobotProvider";
import { ACCENT, PHASE_TEXT, useEmotion, type SoulPhase } from "./SoulStage";
import { type SoulVoice } from "./useSoulVoice";

interface Props {
  robot: RobotBrain;
  voice: SoulVoice;
  phase: SoulPhase;
  busy: boolean;
  voiceChat: boolean;
  onToggleVoiceChat: () => void;
  speakReplies: boolean;
  onToggleSpeakReplies: () => void;
  /** What SAMZ is saying / last said (captions only, never a chat history). */
  caption: string;
  starters: Array<{ label: string; text: string }>;
  onStarter: (text: string) => void;
  onStop: () => void;
  /** A line the user typed (answered by SAMZ's voice and captions only, never a chat thread). */
  onType: (text: string) => void;
  music: { active: boolean; status: string; title: string; onStop: () => void; onPrev: () => void; onNext: () => void };
  /** Where the hidden YouTube player is mounted. */
  musicMount: RefObject<HTMLDivElement | null>;
  dancing: boolean;
  onExit: () => void;
  onSettings: () => void;
  /** A quick swipe across the robot (+1 to the right, -1 to the left). */
  onSlap: (dir: 1 | -1) => void;
}

const HINT: Record<SoulPhase, string> = {
  idle: "Talk to SAMZ, ask for a song, or ask him to dance.",
  listening: "Listening…",
  thinking: "SAMZ is thinking…",
  speaking: "SAMZ is speaking",
};

/** SoulTalk: a dedicated, full-screen voice-conversation page. No chat thread, no text composer. */
export function SoulPage({ robot, voice, phase, busy, voiceChat, onToggleVoiceChat, speakReplies, onToggleSpeakReplies, caption, starters, onStarter, onStop, onType, music, musicMount, dancing, onExit, onSettings, onSlap }: Props) {
  const [draft, setDraft] = useState("");
  const pageRef = useStillStage();
  const submit = () => {
    const t = draft.trim();
    if (!t || busy) return;
    setDraft("");
    onType(t);
  };
  const emo = useEmotion(robot);
  const touch = useRef<{ x: number; y: number; t: number; last: number; turned: boolean } | null>(null);
  const trail = useRef<CursorPoint[]>([]);
  const lastSlap = useRef(0);
  /** Slap at a spot on the stage (stage coordinates). */
  const smack = (x: number, y: number, key: number, dir: 1 | -1) => {
    lastSlap.current = key;
    trail.current = [];
    setHit({ x, y, key, dir });
    onSlap(dir);
  };
  const release = () => {
    touch.current = null;
    turntable.dragging = false;
  };
  const [hit, setHit] = useState<{ x: number; y: number; key: number; dir: number } | null>(null);
  const profile = PROFILES[emo.emotion];
  const accent = fxAccent(emo.emotion, normalizeNuance(emo.nuance)) ?? ACCENT[emo.emotion];
  const feeling = emo.emotion === "idle" ? "Neutral" : emo.nuance ? emo.nuance.charAt(0).toUpperCase() + emo.nuance.slice(1) : profile.label;
  const shown = caption;
  const heard = voice.interim === "…" ? "" : voice.interim;
  const typed = useTyped(heard.length > 150 ? `…${heard.slice(-150)}` : heard);

  return (
    <div ref={pageRef} className="soulpage" data-dancing={dancing} data-phase={phase} data-emotion={emo.emotion} style={{ ["--emo" as string]: accent }}>
      <div className="sp-bg" aria-hidden>
        <i className="sp-aurora a1" />
        <i className="sp-aurora a2" />
        <i className="sp-rays" />
        <i className="sp-dust" />
        <i className="sp-dust d2" />
        <i className="sp-ground" />
        <i className="sp-vignette" />
      </div>
      <header className="soulpage-top">
        <button className="sp-chip" onClick={onExit} aria-label="Back to chat">
          <IconChat size={16} /> <span>Chat</span>
        </button>
        <div className="sp-brand">
          <span className="sp-mark">SAMZ <b>AI</b></span>
          <span className="sp-name">SOULTALK</span>
          <span className="sp-sub">
            <i className="sp-live" aria-hidden /> SAMZ · Voice Companion
          </span>
        </div>
        <button
          type="button"
          className={`sp-voice ${speakReplies ? "on" : ""}`}
          onClick={onToggleSpeakReplies}
          disabled={!voice.ttsAvailable || voiceChat}
          aria-pressed={speakReplies}
          aria-label="Voice replies"
          title={`Voice replies ${speakReplies ? "on" : "off"}`}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M11 5.2 6.6 8.8H4a1 1 0 0 0-1 1v4.4a1 1 0 0 0 1 1h2.6l4.4 3.6a.6.6 0 0 0 1-.47V5.67a.6.6 0 0 0-1-.47Z" fill="currentColor" />
            {speakReplies ? (
              <>
                <path d="M15.4 9a4.2 4.2 0 0 1 0 6" />
                <path d="M18.2 6.4a8 8 0 0 1 0 11.2" opacity="0.7" />
              </>
            ) : (
              <path d="m16 9.5 5 5m0-5-5 5" />
            )}
          </svg>
        </button>
      </header>

      <section
        className="soulpage-stage"
        aria-label="SAMZ"
        onPointerDown={(e) => {
          touch.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, last: e.clientX, turned: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const from = touch.current;
          const box = e.currentTarget.getBoundingClientRect();
          if (!from) {
            // mouse only, no button held: a fast flick of the cursor across SAMZ is a slap too
            if (e.pointerType !== "mouse" || e.buttons) return;
            const y = e.clientY - box.top;
            if (y > box.height * 0.68 || e.timeStamp - lastSlap.current < 900) return void (trail.current = []);
            const now = { x: e.clientX - box.left, y, t: e.timeStamp };
            trail.current = [...trail.current.filter((p) => now.t - p.t < 180), now];
            const flick = cursorFlick(trail.current, box.width / 2);
            if (flick) smack(box.width / 2, y, e.timeStamp, flick);
            return;
          }
          if (!isTurnDrag(from.y - box.top, box.height, e.timeStamp - from.t)) {
            from.last = e.clientX; // no jump if this becomes a turn later
            return;
          }
          if (!from.turned && Math.abs(e.clientX - from.x) < 4) return;
          turnBy(e.clientX - from.last);
          from.last = e.clientX;
          from.turned = turntable.dragging = true;
        }}
        onPointerLeave={() => (trail.current = [])}
        onPointerCancel={release}
        onPointerUp={(e) => {
          const from = touch.current;
          release();
          if (!from || from.turned) return;
          let dir = swipeSlap(e.clientX - from.x, e.clientY - from.y, e.timeStamp - from.t);
          // only over SAMZ himself (the middle of the stage), not the empty sides
          const box = e.currentTarget.getBoundingClientRect();
          const mid = (from.x + e.clientX) / 2 - box.left;
          const y = (from.y + e.clientY) / 2 - box.top;
          const off = mid - box.width / 2;
          // a plain mouse click on SAMZ slaps as well; the head flies away from the clicked side
          if (!dir && e.pointerType === "mouse" && e.button === 0 && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6 && Math.abs(off) <= box.height * 0.18 && y < box.height * 0.68) dir = off > 0 ? -1 : 1;
          if (!dir || Math.abs(off) > Math.max(90, box.height * 0.3) || e.timeStamp - lastSlap.current < 300) return;
          smack(mid, y, e.timeStamp, dir);
        }}
      >
        {hit && (
          <span key={hit.key} className="sp-slap" style={{ left: hit.x, top: hit.y, ["--dir" as string]: hit.dir }} onAnimationEnd={() => setHit(null)} aria-hidden>
            <i>✋</i>
            <b>CHATAAK!</b>
          </span>
        )}
        <div className="sp-halo" aria-hidden>
          <i />
        </div>
        <div className="sp-aura" aria-hidden />
        <div className="sp-floor" aria-hidden />
        <div className="sp-robot">
          <RobotSlot live variant="stage" />
        </div>
        <div className="sp-badges">
          <span className="sp-badge feel" role="status" aria-live="polite">
            <span className="emo-dot" aria-hidden />
            <b>{feeling}</b>
            {emo.emotion !== "idle" && <em>{emo.intensity}%</em>}
            <span className="sp-badge-meter" aria-hidden>
              <i style={{ width: `${emo.emotion === "idle" ? 4 : Math.max(6, emo.intensity)}%` }} />
            </span>
          </span>
          {(dancing || music.active) && (
            <span className="sp-badge play">
              <span className="sp-eq" aria-hidden><i /><i /><i /><i /></span>
              {dancing ? "Dancing" : "Music"}
            </span>
          )}
        </div>
      </section>

      <div className="sp-title" aria-hidden>
        <span className="sp-title-name">SOULTALK</span>
        <span className="sp-title-sub">
          <i className="sp-live" /> SAMZ · Voice Companion
        </span>
      </div>

      <section className="soulpage-dock">
        <div className="sp-caption" aria-live="polite">
          <span className={`phase-pill phase-${phase}`}>
            <span className="phase-dot" aria-hidden />
            {PHASE_TEXT[phase]}
          </span>
          {voice.listening && <MicWave level={voice.micLevel} />}
          {phase === "speaking" && (
            <span className="sp-wave" aria-hidden>
              <i /><i /><i /><i /><i /><i /><i />
            </span>
          )}
          {voice.interim || phase === "listening" ? (
            heard ? (
              <p className="sp-you">
                {typed}
                <i className="sp-caret" aria-hidden />
              </p>
            ) : (
              <p className="sp-you waiting">
                {voice.interim ? "Aap ki awaaz likh raha hoon" : "Boliye, main sun raha hoon"}
                <span className="sp-typing" aria-hidden><i /><i /><i /></span>
              </p>
            )
          ) : shown ? (
            <p className="sp-samz">{shown}</p>
          ) : (
            <p className="sp-idle">{HINT[phase]}</p>
          )}
          {voice.error && (
            <p className="soul-error sp-error">
              {voice.error}{" "}
              {/blocked/i.test(voice.error) && (
                <button type="button" className="sp-link" onClick={onSettings}>
                  Open settings
                </button>
              )}
            </p>
          )}
        </div>

        {music.active && (
          <div className="sp-now" role="status">
            <span className="sp-eq" aria-hidden><i /><i /><i /><i /></span>
            <span className="sp-now-title">{music.status === "searching" || music.status === "loading" ? "Finding your song…" : music.title || "Now playing"}</span>
            <button className="sp-chip small icon" onClick={music.onPrev} aria-label="Previous song" title="Previous song">
              <IconSkipBack size={14} />
            </button>
            <button className="sp-chip small icon" onClick={music.onNext} aria-label="Next song" title="Next song">
              <IconSkipNext size={14} />
            </button>
            <button className="sp-chip small" onClick={music.onStop}>
              <IconStop size={13} /> <span>Stop</span>
            </button>
          </div>
        )}

        {!voiceChat && !busy && !music.active && !dancing && starters.length > 0 && (
          <div className="sp-starters" role="list">
            {starters.map((t) => (
              <button key={t.label} role="listitem" className="sp-starter" onClick={() => onStarter(t.text)}>
                {t.label}
              </button>
            ))}
          </div>
        )}

        <form className="sp-bar" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <button
            type="button"
            className={`sp-mic ${voiceChat ? "on" : ""} ${phase === "listening" ? "hot" : ""}`}
            onClick={onToggleVoiceChat}
            disabled={!voice.sttAvailable}
            aria-pressed={voiceChat}
            aria-label={voiceChat ? "End voice conversation" : "Start voice conversation"}
            title={voice.sttAvailable ? undefined : "Microphone input isn't supported in this browser"}
          >
            <span className="sp-mic-ring" aria-hidden />
            <span className="sp-mic-ring r2" aria-hidden />
            {voiceChat ? <IconStop size={22} /> : <IconMic size={24} />}
          </button>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={voiceChat ? "Voice chat is on — start speaking…" : "Type a message or tap the mic…"}
            aria-label="Type to SAMZ"
            enterKeyHint="send"
            autoComplete="off"
            maxLength={600}
          />
          {busy ? (
            <button type="button" className="sp-send stop" onClick={onStop} aria-label="Stop">
              <IconStop size={16} />
            </button>
          ) : (
            <button type="submit" className="sp-send" disabled={!draft.trim()} aria-label="Send">
              <IconArrow size={18} />
            </button>
          )}
        </form>

      </section>
      <div ref={musicMount} className="sp-player" aria-hidden />
    </div>
  );
}
