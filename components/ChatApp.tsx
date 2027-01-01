"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, useSyncExternalStore } from "react";
import { IconBrain, IconBulb, IconCode, IconCompass, IconDownload, IconImage, IconMenu, IconPen, IconPlus, IconSigma, IconSpark, IconMic, IconSoul } from "./Icons";
import { applyEvent, initialStreamState } from "@/lib/ai/events";
import { SHOW_PROVIDER_INFO } from "@/lib/ai/public";
import { RobotBrain } from "@/lib/robot/brain";
import { fallbackCue } from "@/lib/robot/emotion-detect";
import { validateEmotionMeta } from "@/lib/robot/emotion-protocol";
import type { EmotionMeta } from "@/lib/robot/emotion-types";
import type { ProviderStatus } from "@/lib/ai/provider-manager";
import type { ChatMode, ChatRequest, RoutingSettings } from "@/lib/ai/types";
import { streamChat } from "@/lib/client/stream";
import {
  chatToMarkdown,
  DEFAULT_SETTINGS,
  download,
  loadChats,
  loadSettings,
  saveChats,
  saveSettings,
  toApiMessages,
  uid,
  type Attachment,
  type Chat,
  type Doc,
  type Msg,
  type Settings,
} from "@/lib/client/store";
import { Composer } from "./Composer";
import { MessageView } from "./MessageView";
import { ChatPictures, chatPictures } from "@/lib/client/chat-pictures";
import { RobotProvider, ROBOT_3D, RobotSlot } from "./robot/RobotProvider";
import { loadWardrobe, subscribeWardrobe } from "@/lib/studio/wardrobe";
import { ModelSelector } from "./ModelSelector";
import { addLog, setSwitchedTo } from "@/lib/client/modelLog";
import { SettingsModal } from "./SettingsModal";
import { Sidebar } from "./Sidebar";
import { ModeToggle } from "./soultalk/ModeToggle";
import type { SoulPhase } from "./soultalk/SoulStage";
import { SoulPage } from "./soultalk/SoulPage";
import { detectIntent, requestedImageFormat } from "@/lib/ai/intent";
import { fixRequestWords } from "@/lib/ai/spelling";
import { isMakeRequest } from "@/lib/ai/make-request";
import { createPicture, pictureSource } from "@/lib/client/image-job";
import { convertImage } from "@/lib/client/image-format";
import { make4k } from "@/lib/client/photo-4k";
import { extractPlayTag, stripMeta } from "@/lib/ai/soultalk";
import { parseSoulCommand } from "@/lib/music/intent";
import { DANCES, isDanceClip, mixClips, namedDance, type DanceClip } from "@/lib/robot/dance";
import { isSlapCommand, playSlapSound, slapLine } from "@/lib/robot/slap";
import { romanize } from "@/lib/client/romanize";
import { useMusicPlayer } from "./soultalk/useMusicPlayer";
import { useSoulVoice } from "./soultalk/useSoulVoice";
import dynamic from "next/dynamic";

// The 3D Fashion & Product Studio loads on demand (three.js is heavy) and never runs unless it is opened.
const StudioPage = dynamic(() => import("./studio/StudioPage"), { ssr: false, loading: () => <div className="studio st-loading">Loading the 3D studio…</div> });

const SUGGESTIONS: Array<{ icon: ReactNode; tone: string; title: string; prompt: string }> = [
  { icon: <IconPen size={18} />, tone: "violet", title: "Write", prompt: "Write a short, persuasive announcement for a new productivity app launching next month." },
  { icon: <IconCode size={18} />, tone: "blue", title: "Code", prompt: "Write a TypeScript debounce function with usage examples and unit tests." },
  { icon: <IconBrain size={18} />, tone: "pink", title: "Explain", prompt: "Explain how transformer models work, step by step, in simple terms." },
  { icon: <IconCompass size={18} />, tone: "cyan", title: "Research", prompt: "Compare microservices and a monolith for an early-stage startup: pros, cons, and when to switch." },
  { icon: <IconSigma size={18} />, tone: "green", title: "Math", prompt: "Solve 2x² − 5x − 3 = 0 and show every step." },
  { icon: <IconBulb size={18} />, tone: "amber", title: "Ideas", prompt: "Brainstorm 10 creative side-project ideas for a software engineering student." },
];

/** Shown in English; the text is what SAMZ actually hears (he answers in Roman Urdu). */
const SOUL_STARTERS: Array<{ label: string; text: string }> = [
  { label: "Say hello", text: "Assalam o alaikum SAMZ" },
  { label: "Tell me something fun", text: "Koi mazedar baat batao" },
  { label: "I had a rough day", text: "Aaj ka din thoda mushkil tha" },
  { label: "Motivate me", text: "Mujhe motivate karo" },
  { label: "Play a song", text: "Koi achha sa song chalao" },
];

interface Streaming {
  chatId: string;
  msgId: string;
  status: string | null;
}

const titleFrom = (text: string, fallback = "New chat") => {
  const line = text.split("\n").find((l) => l.trim()) ?? fallback;
  return line.trim().slice(0, 48) || "New chat";
};

/** The user's local hour and the hours since the previous SoulTalk message (kept only in this browser). */
function soulClock(): { hour: number; awayHours?: number } {
  const now = Date.now();
  let last = 0;
  try {
    last = Number(localStorage.getItem("samz-last-talk")) || 0;
    localStorage.setItem("samz-last-talk", String(now));
  } catch {
    /* private mode: just no "welcome back" */
  }
  return { hour: new Date(now).getHours(), awayHours: last ? (now - last) / 3_600_000 : undefined };
}

export default function ChatApp() {
  const [ready, setReady] = useState(false);
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [providersLoading, setProvidersLoading] = useState(true);
  // chat and SoulTalk each have their own request, so one can keep working while the other is used
  const [jobs, setJobs] = useState<Record<ChatMode, Streaming | null>>({ normal: null, soultalk: null });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  // the chat welcome screen always shows the logo; SoulTalk shows the dressed 3D character once an outfit is saved
  const wardrobe = useSyncExternalStore(subscribeWardrobe, loadWardrobe, () => null);
  const dressed = !!wardrobe && Object.keys(wardrobe.worn).length > 0;
  const [exportOpen, setExportOpen] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const [composerCmd, setComposerCmd] = useState<{ id: number; kind: "attach" | "voice" } | null>(null);

  // The robot mascot's animation brain. Chat events call robot.play*(); it never re-renders React.
  const [robot] = useState(() => new RobotBrain());

  // SoulTalk: voice (speech out + microphone in), the hands-free conversation loop and its refs
  const voice = useSoulVoice(robot);
  const [voiceChat, setVoiceChat] = useState(false);
  const [replying, setReplying] = useState(false); // a spoken reply is queued or playing
  const [listenTick, setListenTick] = useState(0);
  const voiceRef = useRef(voice);
  // the speaker button in SoulTalk: off means SAMZ makes no spoken sound at all, whatever asked for it
  voiceRef.current = {
    ...voice,
    speak: (text, meta, onEnd) => {
      const s = settingsRef.current;
      if (s.mode === "soultalk" && !s.soulVoice) onEnd?.();
      else voice.speak(text, meta, onEnd);
    },
  };
  const voiceChatRef = useRef(false);
  voiceChatRef.current = voiceChat;
  const spokeRef = useRef(false); // last message was spoken into the mic -> answer by voice
  const listenLock = useRef(false);
  const soulRetry = useRef(false);
  const pendingSong = useRef<string | null>(null);
  const runChatRef = useRef<(chatId: string, history: Msg[], attempt?: number, lane?: ChatMode) => Promise<void>>(async () => {});
  // dancing: starts on request, stops on its own (a few loops, or when the song ends) and whenever the user says something else
  const [dancing, setDancing] = useState(false);
  const danceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const danceOff = useCallback(() => {
    if (danceTimer.current) clearTimeout(danceTimer.current);
    danceTimer.current = null;
    robot.stopDance();
    setDancing(false);
  }, [robot]);
  const danceOn = useCallback(
    (clip: DanceClip, maxMs?: number) => {
      if (danceTimer.current) clearTimeout(danceTimer.current);
      danceTimer.current = null;
      robot.playDance(clip);
      setDancing(true);
      if (maxMs) danceTimer.current = setTimeout(danceOff, maxMs);
    },
    [robot, danceOff],
  );
  useEffect(() => () => {
    if (danceTimer.current) clearTimeout(danceTimer.current);
  }, []);
  // songs (hidden YouTube player)
  const music = useMusicPlayer((playing) => {
    if (!playing) danceOff();
  });
  const musicRef = useRef(music);
  musicRef.current = music;
  const danceCache = useRef(new Map<string, DanceClip>());
  const loadDance = useCallback(async (id: string): Promise<DanceClip | null> => {
    const hit = danceCache.current.get(id);
    if (hit) return hit;
    try {
      const fetchClip = async (name: string): Promise<unknown> => (await fetch(`/dances/${name}.json`)).json();
      // "mix" is every dance step taking turns, so SAMZ never repeats one move for a whole song
      const clip = id === "mix" ? mixClips((await Promise.all(DANCES.map((d) => fetchClip(d.id)))).filter(isDanceClip)) : await fetchClip(id);
      if (!isDanceClip(clip)) return null;
      danceCache.current.set(id, clip);
      return clip;
    } catch {
      return null;
    }
  }, []);

  const abortRefs = useRef<Record<ChatMode, AbortController | null>>({ normal: null, soultalk: null });
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const soul = settings.mode === "soultalk";

  // ----- hydrate -----
  useEffect(() => {
    setChats(loadChats());
    setSettings(loadSettings());
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => saveChats(chats), 250);
    return () => clearTimeout(t);
  }, [chats, ready]);
  useEffect(() => {
    if (!ready) return;
    saveSettings(settings);
    document.documentElement.dataset.theme = settings.mode === "soultalk" ? "dark" : settings.theme; // SoulTalk is dark only
    document.documentElement.dataset.skin = settings.skin;
    // the phone's browser bar takes the theme's colour too
    const bar = settings.mode === "soultalk" ? "" : getComputedStyle(document.documentElement).getPropertyValue("--k-page").trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bar || "#070b1a");
  }, [settings, ready]);

  const loadProviders = useCallback(async (refresh = false) => {
    setProvidersLoading(true);
    try {
      const res = await fetch(`/api/models${refresh ? "?refresh=1" : ""}`);
      const data = (await res.json()) as { providers: ProviderStatus[] };
      setProviders(data.providers ?? []);
    } catch {
      /* model list is optional; chat still works */
    } finally {
      setProvidersLoading(false);
    }
  }, []);
  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  const active = useMemo(() => chats.find((c) => c.id === activeId) ?? null, [chats, activeId]);
  const streaming = jobs[settings.mode]; // the request of the screen in front
  const busy = streaming !== null;

  // ----- auto-scroll -----
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [active?.messages, streaming?.status]);

  const patchMessage = useCallback((chatId: string, msgId: string, patch: Partial<Msg>) => {
    setChats((prev) => prev.map((c) => (c.id !== chatId ? c : { ...c, updatedAt: Date.now(), messages: c.messages.map((m) => (m.id === msgId ? { ...m, ...patch } : m)) })));
  }, []);

  // ----- core: send a conversation and stream ONE answer -----
  const runChat = useCallback(
    async (chatId: string, history: Msg[], attempt = 0, lane: ChatMode = settingsRef.current.mode) => {
      const s = settingsRef.current;
      const setStreaming = (next: Streaming | null | ((cur: Streaming | null) => Streaming | null)) =>
        setJobs((all) => {
          const value = typeof next === "function" ? next(all[lane]) : next;
          return value === all[lane] ? all : { ...all, [lane]: value };
        });
      // while the user is on the other screen, this request leaves the character and the voice alone
      const here = () => settingsRef.current.mode === lane;
      const act = (move: () => void) => {
        if (here()) move();
      };
      const spoken = spokeRef.current;
      let retryLater = false;
      const assistant: Msg = { id: uid(), role: "assistant", content: "", createdAt: Date.now() };
      setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, updatedAt: Date.now(), messages: [...history, assistant] } : c)));

      const ctl = new AbortController();
      abortRefs.current[lane] = ctl;
      setStreaming({ chatId, msgId: assistant.id, status: null });
      stickRef.current = true;
      act(() => robot.playThinking());

      const routing: RoutingSettings = !SHOW_PROVIDER_INFO ? { mode: "auto" } : {
        mode: s.routing.mode,
        provider: s.routing.provider,
        model: s.routing.model,
        fallback: s.routing.fallback,
        priority: s.routing.priority,
        models: s.routing.models,
      };
      const payload: ChatRequest = {
        requestId: uid(),
        mode: lane === "soultalk" ? "soultalk" : undefined,
        local: lane === "soultalk" ? soulClock() : undefined,
        messages: toApiMessages(history, { soul: lane === "soultalk" }),
        settings: { systemPrompt: s.systemPrompt || undefined, temperature: s.temperature, maxTokens: s.maxTokens },
        routing: routing.mode === "manual" && !routing.provider ? { ...routing, mode: "auto" } : routing,
      };

      let state = initialStreamState();
      const isSoul = lane === "soultalk";
      const lastUserText = history[history.length - 1]?.content ?? "";
      let fallbackMeta: EmotionMeta | null = null;

      // Pictures are made as a background job (no server time limit), with a live progress animation.
      let pictureDone = false;
      // "creat a picutre" is still a picture request
      const asked = payload.messages.map((m, i) => (i === payload.messages.length - 1 ? { ...m, content: fixRequestWords(m.content) } : m));
      if (!isSoul && detectIntent(asked) === "image") {
        const say = (pct: number, t: string) => setStreaming((cur) => (cur && cur.msgId === assistant.id ? { ...cur, status: `pic|${pct}|${t}` } : cur));
        say(2, "Starting your picture… (quick studio first)");
        const began = Date.now();
        let shown = 2;
        try {
          const raw = await createPicture(asked, ctl.signal, (p) => {
            shown = p.percent;
            if (p.stage === "queued") say(p.percent, `In queue${p.position ? ` · position ${p.position}` : ""}${p.waitSec ? ` · about ${p.waitSec}s left` : ""}`);
            else say(p.percent, "Painting your picture…");
          });
          const out = await convertImage(raw, requestedImageFormat(lastUserText));
          const made = { ...out, source: pictureSource() };
          // the same loading stays on until the 4K copy is ready, so the picture appears once, already in 4K
          await make4k(made).catch(() => {});
          // the whole animation gets to play (globe, picture, star and all four steps) even when the picture is ready early
          const LOADER_MS = 10_000;
          const readyAt = Date.now() - began;
          for (let t = readyAt; t < LOADER_MS && !ctl.signal.aborted; t = Date.now() - began) {
            const pct = Math.round(shown + (99 - shown) * ((t - readyAt) / (LOADER_MS - readyAt)));
            say(pct, pct < 90 ? "Painting your picture…" : "Finishing touches…");
            await new Promise((r) => setTimeout(r, 250));
          }
          patchMessage(chatId, assistant.id, { content: "Your picture is ready.", images: [made] });
          act(() => robot.playImageGeneration());
          pictureDone = true;
        } catch (err) {
          if (!ctl.signal.aborted) {
            // show the real reason instead of a vague text answer, with a Try again button
            const why = err instanceof Error ? err.message : "unknown error";
            patchMessage(chatId, assistant.id, { content: `I couldn't create the picture. ${why}. Tap Try again.`, failed: true });
            act(() => robot.playConfused());
            pictureDone = true;
          }
        }
      }
      // Model that is answering right now, so a Stop can be logged against it.
      let current: { provider: string; model: string } | null = null;
      let failed = false;
      if (!pictureDone && !ctl.signal.aborted) await streamChat(payload, ctl.signal, (e) => {
        if (e.type === "model_log") {
          if (e.phase === "fail") {
            addLog(e.provider, e.model, e.kind ?? "", e.status);
            current = null;
            failed = true;
          } else {
            if (failed) setSwitchedTo(`${e.provider} (${e.model})`);
            current = { provider: e.provider, model: e.model };
            failed = false;
          }
          return;
        }
        if (e.type === "done") current = null;
        const hadText = state.content.length > 0;
        const hadImages = state.images.length > 0;
        state = applyEvent(state, e);
        // robot reactions: only on real transitions (first token, first image, reset, done, error), never per delta
        if (e.type === "emotion") {
          // SoulTalk: the AI's validated emotion. The brain holds it until the robot is free, so it starts with the first words.
          const v = isSoul ? validateEmotionMeta(e) : null;
          if (v?.meta) act(() => robot.playEmotion({ ...v.meta, source: "model" }));
        } else if (e.type === "delta" && !hadText && state.content) act(() => robot.playGenerating());
        else if (e.type === "image" && !hadImages) act(() => robot.playImageGeneration());
        else if (e.type === "reset") {
          act(() => robot.playThinking());
          if (isSoul) act(() => robot.clearEmotion()); // a failed provider's emotion must not carry over to the next one
        } else if (e.type === "done" && !state.images.length) {
          if (isSoul) {
            act(() => robot.playIdle());
            if (!state.emotion) {
              const cue = fallbackCue(state.content, lastUserText);
              if (cue) {
                const { source, ...meta } = cue;
                fallbackMeta = meta;
                act(() => robot.playEmotion({ ...meta, source }));
              }
            }
          } else act(() => robot.playHappy());
        } else if (e.type === "error") act(() => robot.playConfused());
        if (e.type === "done") {
          if (isSoul) {
            const song = extractPlayTag(state.content);
            if (song && here()) pendingSong.current = song;
            state = { ...state, content: stripMeta(state.content) };
          }
          patchMessage(chatId, assistant.id, {
            content: state.content,
            images: state.images.length ? state.images : undefined,
            provider: SHOW_PROVIDER_INFO ? e.providerLabel : undefined,
            model: SHOW_PROVIDER_INFO ? e.model : undefined,
            note: SHOW_PROVIDER_INFO && e.substituted && e.requestedModel ? `Used ${e.model} (${e.requestedModel} was unavailable)` : undefined,
            emotion: isSoul ? (state.emotion ?? fallbackMeta ?? undefined) : undefined,
          });
          if (state.images.length && !isSoul) {
            // deliver the file type that was asked for: PNG by default, JPG when the request says jpg/jpeg
            const wanted = requestedImageFormat(lastUserText);
            void Promise.all(state.images.map((im) => convertImage(im, wanted))).then((imgs) => {
              if (imgs.some((im, i) => im !== state.images[i])) patchMessage(chatId, assistant.id, { images: imgs });
            });
          }
          if (here() && state.content.trim() && (spoken || (isSoul && (s.soulVoice || voiceChatRef.current)))) {
            speakReplyRef.current(state.content, state.emotion ?? fallbackMeta);
          }
        } else if (e.type === "error") {
          if (isSoul && !ctl.signal.aborted) {
            // SoulTalk never shows a provider error: try once more quietly, then answer with a friendly line
            if (attempt < 1) {
              retryLater = true;
              soulRetry.current = true;
              patchMessage(chatId, assistant.id, { content: "", images: undefined });
            } else {
              act(() => robot.playConfused());
              patchMessage(chatId, assistant.id, { content: "Maaf kijiye, abhi meri connection thodi slow hai. Aap ek baar phir bol dein, main yahin hoon.", images: undefined, failed: true });
            }
          } else patchMessage(chatId, assistant.id, { content: e.message, images: undefined, failed: true });
        } else {
          patchMessage(chatId, assistant.id, { content: state.content, images: state.images.length ? state.images : undefined });
        }
        setStreaming((cur) => (cur && cur.msgId === assistant.id ? { ...cur, status: state.status } : cur));
      });

      if (ctl.signal.aborted) {
        const c = current as { provider: string; model: string } | null;
        addLog(c?.provider ?? "SAMZ AI", c?.model ?? "not started", "cancelled");
        act(() => robot.playIdle());
        // Stop pressed: keep whatever text was already shown, or drop the empty placeholder.
        setChats((prev) =>
          prev.map((c) => {
            if (c.id !== chatId) return c;
            const msgs = c.messages.flatMap((m) => (m.id !== assistant.id ? [m] : m.content.trim() || m.images?.length ? [{ ...m, stopped: true }] : []));
            return { ...c, messages: msgs };
          }),
        );
      }
      if (abortRefs.current[lane] === ctl) abortRefs.current[lane] = null;
      if (retryLater) {
        setTimeout(() => {
          soulRetry.current = false;
          void runChatRef.current(chatId, history, attempt + 1, lane);
        }, 900);
      } else {
        setStreaming((cur) => (cur && cur.msgId === assistant.id ? null : cur));
      }
    },
    [patchMessage, robot],
  );

  const stop = useCallback(() => abortRefs.current[settingsRef.current.mode]?.abort(), []);

  // ----- SoulTalk voice -----
  const speakReply = useCallback((text: string, meta: EmotionMeta | null) => {
    setReplying(true);
    voiceRef.current.speak(text, meta, () => setReplying(false));
  }, []);
  const speakReplyRef = useRef(speakReply);
  speakReplyRef.current = speakReply;

  const endVoice = useCallback(() => {
    setVoiceChat(false);
    setReplying(false);
    listenLock.current = false;
    voiceRef.current.stopListening();
    voiceRef.current.cancelSpeech();
  }, []);

  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const chatBeforeSoul = useRef<string | null>(null);
  const chatDone = useRef(false); // a chat request ran while SoulTalk was in front
  // jobs asked for in SoulTalk (a picture, a file ...) are done in a text chat of their own
  const taskChat = useRef<string | null>(null);
  const taskPending = useRef(false);
  const changeMode = useCallback(
    (mode: ChatMode) => {
      if (settingsRef.current.mode === mode) return;
      if (mode === "normal") {
        musicRef.current.stop();
        danceOff();
        endVoice();
        robot.clearEmotion();
        setActiveId(chatBeforeSoul.current); // back to the chat you left, where its answer has been arriving
      } else {
        chatBeforeSoul.current = activeIdRef.current;
        taskChat.current = null;
        setActiveId(null); // SoulTalk starts a fresh conversation; it never continues the text thread
        robot.playGreeting();
      }
      setSettings((cur) => ({ ...cur, mode }));
    },
    [endVoice, robot],
  );

  const toggleVoiceChat = useCallback(() => {
    voiceRef.current.prime();
    if (musicRef.current.active) {
      // the microphone would hear the song, so talking to SAMZ pauses the music
      musicRef.current.stop();
      danceOff();
    }
    if (voiceChatRef.current) endVoice();
    else {
      voiceRef.current.cancelSpeech();
      setVoiceChat(true);
    }
  }, [endVoice, robot, danceOff]);

  runChatRef.current = runChat;

  const send = useCallback(
    (text: string, attachments: Attachment[] = [], docs: Doc[] = []) => {
      if (streaming) return; // never duplicate a message while one is in flight
      robot.playReading();
      const userMsg: Msg = {
        id: uid(),
        role: "user",
        content: text,
        createdAt: Date.now(),
        attachments: attachments.length ? attachments : undefined,
        docs: docs.length ? docs : undefined,
      };
      let chatId = activeId;
      let history: Msg[];
      if (!chatId || !chats.some((c) => c.id === chatId)) {
        chatId = uid();
        history = [userMsg];
        const chat: Chat = { id: chatId, title: titleFrom(text, attachments[0]?.name ?? docs[0]?.name ?? "New chat"), createdAt: Date.now(), updatedAt: Date.now(), messages: history };
        setChats((prev) => [chat, ...prev]);
        setActiveId(chatId);
      } else {
        history = [...(chats.find((c) => c.id === chatId)?.messages ?? []), userMsg];
      }
      void runChat(chatId, history);
    },
    [streaming, activeId, chats, runChat, robot],
  );

  const sendRef = useRef(send);
  sendRef.current = send;

  /** Adds a turn that never goes to the AI (a command SAMZ handled itself) to the conversation. */
  const addLocalTurn = useCallback(
    (userText: string, reply: string) => {
      const now = Date.now();
      const u: Msg | null = userText ? { id: uid(), role: "user", content: userText, createdAt: now } : null;
      const a: Msg = { id: uid(), role: "assistant", content: reply, createdAt: now + 1 };
      const cur = chats.find((c) => c.id === activeId);
      if (cur) setChats((prev) => prev.map((c) => (c.id === cur.id ? { ...c, updatedAt: now, messages: [...c.messages, ...(u ? [u] : []), a] } : c)));
      else {
        const id = uid();
        setChats((prev) => [{ id, title: titleFrom(userText), createdAt: now, updatedAt: now, messages: u ? [u, a] : [a] }, ...prev]);
        setActiveId(id);
      }
    },
    [chats, activeId],
  );

  /** Searches and plays a song, then dances to it; says so politely when nothing could be played. */
  const playSong = useCallback(
    async (query: string) => {
      const title = await musicRef.current.play(query);
      if (title) {
        const clip = await loadDance(namedDance(query) ?? "mix");
        if (clip) danceOn(clip);
      } else {
        robot.playEmotion({ emotion: "sad", intensity: 60, source: "detected" });
        addLocalTurnRef.current("", "Maaf kijiye, yeh gana play nahi ho saka. Kisi aur gaane ka naam batayein?");
      }
    },
    [loadDance, danceOn, robot],
  );

  // a slap: the head flies aside, SAMZ gets angry (red eyes, steam) and tells you off
  const slaps = useRef({ count: 0, at: 0 });
  const slapSamz = useCallback(
    (dir: 1 | -1, said = "Thappar!") => {
      const now = Date.now();
      const s = slaps.current;
      if (now - s.at < 500) return;
      s.count = now - s.at < 20000 ? s.count + 1 : 1;
      s.at = now;
      playSlapSound();
      navigator.vibrate?.(60);
      danceOff();
      robot.slap(dir);
      const intensity = Math.min(100, 60 + s.count * 15);
      const nuance = s.count > 2 ? "furious" : undefined;
      robot.playEmotion({ emotion: "angry", intensity, nuance, source: "detected" });
      if (streaming) return; // an answer is on its way: react, but don't talk over it
      const reply = slapLine(s.count);
      addLocalTurn(said, reply);
      voiceRef.current.prime();
      voiceRef.current.abortListening(); // the mic must not hear SAMZ himself
      voiceRef.current.cancelSpeech();
      if (voiceRef.current.ttsAvailable) {
        listenLock.current = false;
        setReplying(true);
        voiceRef.current.speak(reply, { emotion: "angry", intensity, voiceStyle: "firm" }, () => setReplying(false));
      }
    },
    [robot, danceOff, streaming, addLocalTurn],
  );

  /** A short line from SAMZ in SoulTalk, spoken aloud when voice is on. */
  const soulSay = useCallback(
    (userText: string, reply: string, aloud: boolean) => {
      addLocalTurn(userText, reply);
      if (!aloud || !voiceRef.current.ttsAvailable) return;
      voiceRef.current.abortListening(); // the mic must not hear SAMZ himself
      voiceRef.current.cancelSpeech();
      listenLock.current = false;
      setReplying(true);
      voiceRef.current.speak(reply, { emotion: "happy", intensity: 75, voiceStyle: "cheerful" }, () => setReplying(false));
    },
    [addLocalTurn],
  );

  /** Starts the job in the text chat and lets SoulTalk carry on talking. */
  const startTask = useCallback(
    (text: string, aloud: boolean) => {
      if (jobs.normal) {
        soulSay(text, "Chat mein ek kaam abhi chal raha hai. Wo ho jaye to dobara boliye.", aloud);
        return;
      }
      const now = Date.now();
      const userMsg: Msg = { id: uid(), role: "user", content: text, createdAt: now };
      const old = chats.find((c) => c.id === taskChat.current);
      // what was just talked about goes along, so "is ka PDF bana do" knows what "is" means
      const talk = chats.find((c) => c.id === activeId)?.messages.slice(-6) ?? [];
      const history = old ? [...old.messages, userMsg] : [...talk.filter((m) => m.content.trim()).map((m) => ({ ...m, id: uid(), emotion: undefined })), userMsg];
      const id = old?.id ?? uid();
      if (!old) setChats((prev) => [{ id, title: titleFrom(text), createdAt: now, updatedAt: now, messages: history }, ...prev]);
      taskChat.current = id;
      chatBeforeSoul.current = id; // switching to Chat opens this job
      taskPending.current = true;
      spokeRef.current = false; // a long file or code reply must not be read aloud
      void runChat(id, history, 0, "normal");
      soulSay(text, "Theek hai, main chat mein bana raha hoon. Aap normal chat dekh lein.", aloud);
    },
    [jobs.normal, chats, activeId, runChat, soulSay],
  );

  // tell the person when the job is finished, if they are still in SoulTalk
  useEffect(() => {
    if (!taskPending.current || jobs.normal) return;
    if (!soul) {
      taskPending.current = false;
      return;
    }
    if (jobs.soultalk) return; // let the current answer finish first
    taskPending.current = false;
    const last = chats.find((c) => c.id === taskChat.current)?.messages.slice(-1)[0];
    if (!last || last.role !== "assistant" || last.stopped) return;
    soulSay("", last.failed ? "Maaf kijiye, chat wala kaam poora nahi ho saka. Chat khol kar Try again dabayein." : "Aapka kaam ho gaya hai. Normal chat mein dekh lein.", voiceChatRef.current || settingsRef.current.soulVoice);
  }, [jobs.normal, jobs.soultalk, soul, chats, soulSay]);

  /** SoulTalk input (typed or spoken): songs and dances are handled here, everything else goes to the AI. */
  const soulInput = useCallback(
    (text: string, spoken: boolean) => {
      const cmd = parseSoulCommand(text, Math.random, { musicPlaying: musicRef.current.active });
      // while a song plays the mic keeps listening, but only song/dance commands count (lyrics and noise are ignored)
      if (spoken && musicRef.current.active && cmd.type === "none") return;
      // anything the user says next ends a dance that is not tied to a song
      if (!musicRef.current.active && cmd.type !== "dance") danceOff();
      if (cmd.type === "none" && isSlapCommand(text)) {
        slapSamz(Math.random() < 0.5 ? -1 : 1, text);
        return;
      }
      if (cmd.type === "none" && !streaming && isMakeRequest(text)) {
        startTask(text, spoken || voiceChatRef.current || settingsRef.current.soulVoice);
        return;
      }
      if (cmd.type === "none") {
        spokeRef.current = spoken;
        sendRef.current(text);
        return;
      }
      if (streaming) return;
      const wantsVoice = spoken || voiceChatRef.current || settingsRef.current.soulVoice;
      const say = (reply: string, emotion: "excited" | "happy" | "curious" | "sad", after?: () => void) => {
        addLocalTurn(text, reply);
        robot.playEmotion({ emotion, intensity: 85, source: "detected" });
        if (wantsVoice && voiceRef.current.ttsAvailable) {
          setReplying(true);
          voiceRef.current.speak(reply, { emotion, intensity: 85, voiceStyle: "cheerful" }, () => {
            setReplying(false);
            after?.();
          });
        } else after?.();
      };
      const startDance = async (id: string, withSong: boolean) => {
        const clip = await loadDance(id);
        if (!clip) return;
        // with a song it dances until the song ends or is stopped; on its own it dances for about 12 seconds (whole loops)
        const loop = (clip.frames / clip.fps) * 1000;
        danceOn(clip, withSong ? undefined : Math.max(loop, Math.ceil(12000 / loop) * loop));
      };
      switch (cmd.type) {
        case "ask-song":
          say("Ji zaroor! Kaun sa gana chalaun? Gaane ka ya singer ka naam bata dein.", "curious");
          break;
        case "stop-music":
          musicRef.current.stop();
          danceOff();
          say(music.active ? "Theek hai, gana band kar diya." : "Abhi koi gana nahi chal raha, lekin jab kahein chala dunga.", "happy");
          break;
        case "next-song":
        case "prev-song": {
          addLocalTurn(text, cmd.type === "next-song" ? "Agla gana chala raha hoon…" : "Pichla gana chala raha hoon…");
          void (cmd.type === "next-song" ? musicRef.current.next() : musicRef.current.prev()).then(async (title) => {
            if (title) {
              const clip = await loadDance("mix");
              if (clip) danceOn(clip);
            } else addLocalTurnRef.current("", cmd.type === "next-song" ? "Aur koi gana nahi mila. Kisi gaane ka naam bata dein?" : "Pichla gana nahi hai.");
          });
          break;
        }
        case "seek": {
          const n = Math.abs(cmd.seconds);
          const moved = musicRef.current.seek(cmd.seconds);
          addLocalTurn(text, !moved ? "Abhi gana aage peeche nahi ho sakta." : `Gana ${n} second ${cmd.seconds > 0 ? "aage" : "peeche"} kar diya.`);
          break;
        }
        case "stop-dance":
          danceOff();
          say("Theek hai, dance rok diya.", "happy");
          break;
        case "dance":
          say("Lo ji, dekhiye mera dance!", "excited", () => void 0);
          void startDance(namedDance(text) ?? "mix", false);
          break;
        case "play":
          say(`Ji zaroor! "${cmd.query}" dhoond kar chala raha hoon.`, "excited", () => {
            void playSong(cmd.query);
          });
          break;
      }
    },
    [streaming, addLocalTurn, loadDance, robot, music.active, danceOn, danceOff, playSong, slapSamz, startTask],
  );
  const soulInputRef = useRef(soulInput);
  soulInputRef.current = soulInput;
  const addLocalTurnRef = useRef(addLocalTurn);
  addLocalTurnRef.current = addLocalTurn;

  // Hands-free voice conversation: listen -> (you speak) -> send -> reply streams -> reply is spoken -> listen again.
  useEffect(() => {
    if (!voiceChat || !soul || busy || replying || voice.listening || listenLock.current || soulRetry.current) return;
    const t = setTimeout(() => {
      if (listenLock.current) return;
      listenLock.current = true;
      const started = voiceRef.current.listen(
        (heard) => {
          // stays locked until the sentence is in Roman letters, so the mic does not reopen in between
          void romanize(heard).then((text) => {
            listenLock.current = false;
            soulInputRef.current(text, true);
          });
        },
        (reason) => {
          listenLock.current = false;
          if (reason === "denied") setVoiceChat(false); // microphone blocked: stop instead of looping
          else setListenTick((n) => n + 1); // silence / short error: keep listening
        },
      );
      if (!started) {
        listenLock.current = false;
        setVoiceChat(false);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [voiceChat, soul, busy, replying, voice.listening, listenTick]);

  const regenerate = useCallback(() => {
    if (streaming || !active || Object.values(jobs).some((j) => j?.chatId === active.id)) return;
    const msgs = [...active.messages];
    if (msgs[msgs.length - 1]?.role === "assistant") msgs.pop();
    if (msgs[msgs.length - 1]?.role !== "user") return;
    void runChat(active.id, msgs);
  }, [streaming, jobs, active, runChat]);

  const editMessage = useCallback(
    (id: string, text: string) => {
      if (streaming || !active || Object.values(jobs).some((j) => j?.chatId === active.id)) return;
      const idx = active.messages.findIndex((m) => m.id === id);
      if (idx < 0) return;
      robot.playReading();
      const history = [...active.messages.slice(0, idx), { ...active.messages[idx], content: text, createdAt: Date.now() }];
      void runChat(active.id, history);
    },
    [streaming, jobs, active, runChat, robot],
  );

  // ----- chat management -----
  const newChat = useCallback(() => {
    if (streaming) stop();
    setActiveId(null);
    setSidebarOpen(false);
    setFocusSignal((n) => n + 1);
  }, [streaming, stop]);

  const deleteChat = (id: string) => {
    for (const lane of ["normal", "soultalk"] as const) if (jobs[lane]?.chatId === id) abortRefs.current[lane]?.abort();
    setChats((prev) => prev.filter((c) => c.id !== id));
    if (activeId === id) setActiveId(null);
  };

  // ----- keyboard shortcuts -----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        newChat();
      } else if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSidebarOpen(true);
        setTimeout(() => searchRef.current?.focus(), 50);
      } else if (mod && e.key === ",") {
        e.preventDefault();
        setSettingsOpen(true);
      } else if (e.key === "Escape") {
        if (settingsOpen) setSettingsOpen(false);
        else if (exportOpen) setExportOpen(false);
        else stop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newChat, stop, settingsOpen, exportOpen]);

  const phase: SoulPhase = voice.listening ? "listening" : voice.speaking ? "speaking" : busy ? "thinking" : "idle";

  // the microphone switches itself off while SAMZ is thinking and while a song plays; tap it to talk again
  useEffect(() => {
    if (!soul || !(phase === "thinking" || music.active)) return;
    if (voiceChatRef.current) setVoiceChat(false);
    listenLock.current = false;
    voiceRef.current.abortListening();
  }, [soul, phase, music.active, voice.listening]);

  // a song the AI asked for with [[play:...]] starts once SAMZ has finished talking
  useEffect(() => {
    if (soul && pendingSong.current && !busy && !replying && !voice.speaking) {
      const q = pendingSong.current;
      pendingSong.current = null;
      void playSong(q);
    }
  }, [soul, busy, replying, voice.speaking, playSong]);

  // SAMZ strikes a thinking pose (Mixamo "Thinking" clip) while it works on an answer (SoulTalk and normal chat)
  const thinkPose = useRef(false);
  // normal chat: think while the reply has not started to appear yet; SoulTalk: for the whole "thinking" phase
  const waitingReply = !!streaming && !((active?.messages ?? []).find((m) => m.id === streaming.msgId)?.content ?? "").trim();
  const thinking = soul ? phase === "thinking" : waitingReply;
  useEffect(() => {
    if (thinking && !dancing && !music.active) {
      let cancelled = false;
      void loadDance("thinking").then((clip) => {
        if (clip && !cancelled && !robot.dancing) {
          thinkPose.current = true;
          robot.playDance(clip);
        }
      });
      return () => {
        cancelled = true;
      };
    }
    if (thinkPose.current) {
      thinkPose.current = false;
      if (!dancing && !music.active) robot.stopDance(); // a real dance that started meanwhile keeps going
    }
  }, [thinking, dancing, music.active, loadDance, robot]);
  const lastAssistantId = [...(active?.messages ?? [])].reverse().find((m) => m.role === "assistant")?.id;
  const soulCaption = soul ? stripMeta([...(active?.messages ?? [])].reverse().find((m) => m.role === "assistant")?.content ?? "") : "";
  const noneConfigured = providers.length > 0 && providers.every((p) => !p.configured);

  if (studioOpen) return <StudioPage onExit={() => setStudioOpen(false)} />;

  // SoulTalk shows how the chat's request is doing, and takes you back to it
  const chatJob = jobs.normal;
  if (!soul && chatDone.current) chatDone.current = false;
  if (chatJob) chatDone.current = true;

  if (soul) {
    return (
      <RobotProvider brain={robot}>
        <div className="app app-soul">
          {(chatJob || chatDone.current) && (
            <button type="button" className={`job-pill${chatJob ? " working" : ""}`} onClick={() => changeMode("normal")}>
              <i aria-hidden />
              {chatJob ? "Chat ka kaam chal raha hai…" : "Chat ka kaam ho gaya ✓ Dekho"}
            </button>
          )}
          <SoulPage
            robot={robot}
            voice={voice}
            phase={phase}
            busy={busy}
            voiceChat={voiceChat}
            onToggleVoiceChat={toggleVoiceChat}
            speakReplies={settings.soulVoice}
            onToggleSpeakReplies={() => {
              if (settings.soulVoice) {
                voiceRef.current.cancelSpeech(); // switched off: stop the sentence being spoken right now
                setReplying(false);
              }
              setSettings((cur) => ({ ...cur, soulVoice: !cur.soulVoice }));
            }}
            caption={soulCaption}
            starters={SOUL_STARTERS}
            onStarter={(t) => {
              voiceRef.current.prime();
              soulInput(t, true);
            }}
            onType={(t) => {
              voiceRef.current.prime();
              soulInput(t, false);
            }}
            music={{ active: music.active, status: music.status, title: music.title, onStop: () => { music.stop(); danceOff(); }, onPrev: () => void music.prev(), onNext: () => void music.next() }}
            dancing={dancing}
            musicMount={music.mountRef}
            onStop={stop}
            onExit={() => changeMode("normal")}
            onSettings={() => setSettingsOpen(true)}
            onSlap={(dir) => slapSamz(dir)}
          />
          {settingsOpen && <SettingsModal settings={settings} onChange={setSettings} onClose={() => setSettingsOpen(false)} />}
        </div>
      </RobotProvider>
    );
  }

  return (
    <RobotProvider brain={robot}>
    <div className="app">
      <div className="bg-aurora" aria-hidden>
        {/* floating shards and sparkles: shown by the two crystal themes only */}
        {[1, 2, 3, 4, 5, 6].map((n) => <i key={`s${n}`} className={`cx-shard cx-s${n}`} />)}
        {Array.from({ length: 14 }, (_, n) => <i key={`k${n}`} className={`cx-spark cx-k${n + 1}`} />)}
      </div>
      <Sidebar
          onStudio={() => { setStudioOpen(true); setSidebarOpen(false); }}
          onSettings={() => { setSettingsOpen(true); setSidebarOpen(false); }}
        chats={chats}
        activeId={activeId}
        open={sidebarOpen}
        searchRef={searchRef}
        onClose={() => setSidebarOpen(false)}
        onNew={newChat}
        onSelect={(id) => {
          setActiveId(id);
          setSidebarOpen(false);
          if (id !== activeId && !streaming) robot.playGreeting();
        }}
        onRename={(id, title) => setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title } : c)))}
        onDelete={deleteChat}
        onClear={() => {
          Object.values(abortRefs.current).forEach((c) => c?.abort());
          setChats([]);
          setActiveId(null);
        }}
      />

      <main className="main">
        <header className="topbar glass-soft">
          <div className="topbar-left">
            <button className="icon-btn mobile-only" onClick={() => setSidebarOpen(true)} aria-label="Open sidebar">
              <IconMenu />
            </button>
            <div className="brand">
              <span className="mascot-badge" aria-hidden>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/samz-logo.png" alt="" draggable={false} />
              </span>
              <span className="brand-name">SAMZ <b>AI</b></span>
            </div>
            <ModeToggle mode={settings.mode} onChange={changeMode} />
          </div>
          <div className="topbar-right">
            <button className="btn ghost hide-mobile topbar-new" onClick={newChat}>
              <IconPlus size={16} /> New chat
            </button>
            <button className="icon-btn mobile-only" onClick={newChat} aria-label="New chat">
              <IconPlus />
            </button>
            {SHOW_PROVIDER_INFO ? (
              <ModelSelector
                providers={providers}
                loading={providersLoading}
                routing={settings.routing}
                onChange={(routing) => setSettings((s) => ({ ...s, routing }))}
                onRefresh={() => loadProviders(true)}
              />
            ) : null}
            {active && active.messages.length > 0 && (
              <div className="menu-wrap">
                <button className="icon-btn" onClick={() => setExportOpen((o) => !o)} aria-label="Export conversation" title="Export">
                  <IconDownload />
                </button>
                {exportOpen && (
                  <div className="menu glass" onClick={() => setExportOpen(false)}>
                    <button onClick={() => download(`${active.title}.md`, chatToMarkdown(active), "text/markdown")}>Export as Markdown</button>
                    <button onClick={() => download(`${active.title}.json`, JSON.stringify(active, null, 2), "application/json")}>Export as JSON</button>
                    <button onClick={() => navigator.clipboard?.writeText(chatToMarkdown(active)).catch(() => {})}>Copy conversation</button>
                  </div>
                )}
              </div>
            )}
            <div className="profile" title="Profile">
              U
            </div>
          </div>
        </header>

        <div
          className="scroll"
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
          }}
        >
          {!active || active.messages.length === 0 ? (
            <section className="welcome">
              {soul && dressed && ROBOT_3D ? (
                <div className="hero-robot">
                  <RobotSlot live variant="stage" />
                </div>
              ) : (
                <div className="hero-logo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/samz-logo.png" alt="SAMZ AI" draggable={false} />
                </div>
              )}
              {soul && (
                <div className="hero-badge">
                  <IconSpark size={14} /> SoulTalk
                </div>
              )}
              <h1>
                {soul ? (
                  <>
                    Hey, I&apos;m SAMZ. <span className="grad">Let&apos;s talk.</span>
                  </>
                ) : (
                  <>Hello! 👋</>
                )}
              </h1>
              <p>{soul ? "Your AI companion. Say anything, or tap the mic and just talk." : "How can I help you today?"}</p>
              {soul ? (
                <div className="soul-starters">
                  {SOUL_STARTERS.map((t) => (
                    <button key={t.label} className="soul-starter" disabled={busy} onClick={() => send(t.text, [], [])}>
                      {t.label}
                    </button>
                  ))}
                </div>
              ) : (
              <div className="quick-row">
                <button className="quick-chip tone-cyan" disabled={busy} onClick={() => send("Explain in simple words how a rocket reaches orbit.", [], [])}>
                  <IconSpark size={18} /> Instant answers
                </button>
                <button className="quick-chip tone-blue" disabled={busy} onClick={() => send("Write a TypeScript debounce function and solve 2x² − 5x − 3 = 0, step by step.", [], [])}>
                  <IconCode size={18} /> Code &amp; math
                </button>
                <button className="quick-chip tone-violet" onClick={() => setComposerCmd({ id: Date.now(), kind: "attach" })}>
                  <IconImage size={18} /> Images &amp; files
                </button>
                <button className="quick-chip tone-green" onClick={() => setComposerCmd({ id: Date.now(), kind: "voice" })}>
                  <IconMic size={18} /> Voice typing
                </button>
                <button className="quick-chip tone-pink" onClick={() => changeMode("soultalk")}>
                  <IconSoul size={18} /> SoulTalk companion
                </button>
              </div>
              )}
              {SHOW_PROVIDER_INFO && noneConfigured && <div className="banner">No AI provider is configured yet. Add your API keys in the deployment environment variables, then reload.</div>}
            </section>
          ) : (
            <div className="thread">
              {active.messages.map((m, i) => (
                <ChatPictures.Provider key={m.id} value={() => chatPictures(active.messages.slice(0, i + 1))}>
                <MessageView
                  asked={m.role === "assistant" ? active.messages[i - 1]?.content : undefined}
                  msg={m}
                  streaming={Object.values(jobs).some((j) => j?.msgId === m.id)}
                  status={Object.values(jobs).find((j) => j?.msgId === m.id)?.status ?? null}
                  canRegenerate={!busy && m.id === lastAssistantId}
                  robotLive={m.id === lastAssistantId && !soul}
                  onSpeak={voice.ttsAvailable && !busy ? (msg) => { voiceRef.current.prime(); speakReply(msg.content, msg.emotion ?? null); } : undefined}
                  onRegenerate={regenerate}
                  onEdit={editMessage}
                />
                </ChatPictures.Provider>
              ))}
            </div>
          )}
        </div>

        <Composer
          busy={busy}
          onSend={(t, a, d) => {
            spokeRef.current = false;
            send(t, a, d);
          }}
          onStop={stop}
          focusSignal={focusSignal}
          command={composerCmd}
        />
      </main>

      {settingsOpen && <SettingsModal settings={settings} onChange={setSettings} onClose={() => setSettingsOpen(false)} />}
    </div>
    </RobotProvider>
  );
}
