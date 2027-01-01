"use client";

import { romanize } from "@/lib/client/romanize";
import { IconClip, IconFile, IconMic, IconSend, IconStop } from "./Icons";
import { useEffect, useRef, useState } from "react";
import { MAX_ATTACH_BASE64, processFile, type Attachment, type Doc } from "@/lib/client/files";

const MAX_FILES = 5;

export function Composer({
  busy,
  onSend,
  onStop,
  focusSignal,
  onVoiceSend,
  command,
}: {
  busy: boolean;
  onSend: (text: string, attachments: Attachment[], docs: Doc[]) => void;
  onStop: () => void;
  focusSignal: number;
  /** SoulTalk: text spoken into the mic is sent right away and the reply is answered by voice. */
  onVoiceSend?: (text: string) => void;
  /** Welcome-screen chips: open the file picker or start voice typing. */
  command?: { id: number; kind: "attach" | "voice" } | null;
}) {
  const [text, setText] = useState("");
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceOk, setVoiceOk] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<any>(null);
  const voiceSendRef = useRef(onVoiceSend);
  voiceSendRef.current = onVoiceSend;
  const draftRef = useRef("");
  draftRef.current = text;
  const submitRef = useRef<() => void>(() => {});

  useEffect(() => {
    setVoiceOk(typeof window !== "undefined" && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition));
  }, []);
  useEffect(() => {
    ref.current?.focus();
  }, [focusSignal]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [text]);

  const toggleVoiceRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!command) return;
    if (command.kind === "attach") fileRef.current?.click();
    else if (!listening) toggleVoiceRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.id]);

  const hasFiles = atts.length + docs.length > 0;
  const canSend = !busy && !reading && (text.trim().length > 0 || hasFiles);

  const submit = () => {
    if (!canSend) return;
    if (listening) recRef.current?.stop();
    onSend(text.trim(), atts, docs);
    setText("");
    setAtts([]);
    setDocs([]);
    setNotice(null);
  };

  submitRef.current = submit;

  const onFiles = async (list: FileList | File[] | null) => {
    if (!list || !list.length) return;
    setReading(true);
    setNotice(null);
    let nextAtts = [...atts];
    let nextDocs = [...docs];
    const problems: string[] = [];
    for (const f of Array.from(list)) {
      if (nextAtts.length + nextDocs.length >= MAX_FILES) {
        problems.push(`You can attach up to ${MAX_FILES} files at a time.`);
        break;
      }
      const r = await processFile(f);
      if (!r.ok) {
        problems.push(r.reason);
        continue;
      }
      if (r.attachment) {
        const total = nextAtts.reduce((n, a) => n + a.data.length, 0) + r.attachment.data.length;
        if (total > MAX_ATTACH_BASE64) {
          problems.push(`"${r.attachment.name}" would make this message too large. Send it separately.`);
          continue;
        }
        nextAtts = [...nextAtts, r.attachment];
      }
      if (r.doc) {
        nextDocs = [...nextDocs, r.doc];
        if (r.doc.truncated) problems.push(`"${r.doc.name}" is long, so only the first part is used.`);
      }
    }
    setAtts(nextAtts);
    setDocs(nextDocs);
    if (problems.length) setNotice(problems.join(" "));
    setReading(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  useEffect(() => {
    toggleVoiceRef.current = toggleVoice;
  });

  /** Dictation: speak, the words appear live in the text box; edit them, then send. */
  const toggleVoice = () => {
    if (listening) {
      recRef.current?.stop();
      const typed = draftRef.current;
      void romanize(typed).then((roman) => roman !== typed && setText(roman));
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.interimResults = true;
    rec.continuous = true;
    rec.lang = "ur-PK";
    const base = draftRef.current.trim();
    let finals = "";
    let silence: ReturnType<typeof setTimeout> | null = null;
    rec.onresult = (e: any) => {
      // after the person stops talking, send automatically (SAMZ starts thinking at once)
      if (silence) clearTimeout(silence);
      silence = setTimeout(() => {
        try {
          rec.stop();
        } catch {
          /* already stopped */
        }
        // type Urdu speech in Roman letters before sending
        setTimeout(() => {
          const typed = draftRef.current;
          void romanize(typed).then((roman) => {
            if (roman !== typed) setText(roman);
            setTimeout(() => submitRef.current(), 60);
          });
        }, 250);
      }, 1500);
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finals += r[0].transcript + " ";
        else interim += r[0].transcript;
      }
      setText([base, (finals + interim).trim()].filter(Boolean).join(" "));
    };
    const end = () => {
      if (silence) clearTimeout(silence);
      setListening(false);
      ref.current?.focus();
    };
    rec.onend = end;
    rec.onerror = (ev: any) => {
      if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") setNotice("Microphone permission is blocked. Allow it in your browser to use voice typing.");
      end();
    };
    recRef.current = rec;
    setNotice(null);
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="composer-wrap">
      <div className="composer glass">
        {(hasFiles || reading) && (
          <div className="chips">
            {atts.map((a, i) =>
              a.kind === "image" ? (
                <span className="chip thumb" key={`a${i}`}>
                  <img src={`data:${a.mime};base64,${a.data}`} alt="" />
                  <span className="chip-name">{a.name}</span>
                  <button aria-label="Remove attachment" onClick={() => setAtts((p) => p.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </span>
              ) : (
                <span className="chip" key={`a${i}`}>
                  <IconFile size={14} /> {a.name}
                  <button aria-label="Remove attachment" onClick={() => setAtts((p) => p.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </span>
              ),
            )}
            {docs.map((d, i) => (
              <span className="chip" key={`d${i}`}>
                <IconClip size={14} /> {d.name}
                <button aria-label="Remove attachment" onClick={() => setDocs((p) => p.filter((_, j) => j !== i))}>
                  ×
                </button>
              </span>
            ))}
            {reading && <span className="chip reading">Reading file...</span>}
          </div>
        )}
        <textarea
          ref={ref}
          value={text}
          rows={1}
          placeholder={listening ? "Listening… your words will appear here" : hasFiles ? "Add a message about your file (optional)..." : "Ask SAMZ AI anything..."}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const files = Array.from((e.clipboardData?.files ?? []) as ArrayLike<File>);
            if (files.length) {
              e.preventDefault();
              void onFiles(files);
            }
          }}
          onKeyDown={(e) => {
            // on a phone the keyboard's Enter starts a new line; only the round button sends
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia("(pointer: coarse)").matches) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="composer-row">
          <div className="composer-left">
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
            <button className="icon-btn round" title="Attach files: images, PDF, Word, Excel, PowerPoint, text, code" aria-label="Attach file" onClick={() => fileRef.current?.click()}>
              <IconClip />
            </button>
            {voiceOk && (
              <button className={`icon-btn round ${listening ? "active" : ""}`} title={listening ? "Stop voice typing" : "Voice typing: speak and it is written here"} aria-label={listening ? "Stop voice typing" : "Voice typing"} onClick={toggleVoice}>
                <IconMic />
              </button>
            )}
          </div>
          {busy ? (
            <button className="send stop" onClick={onStop} aria-label="Stop generation" title="Stop (Esc)">
              <IconStop size={16} />
            </button>
          ) : (
            <button className="send" disabled={!canSend} onClick={submit} aria-label="Send message" title="Send (Enter)">
              <IconSend />
            </button>
          )}
        </div>
      </div>
      {notice && <div className="composer-notice">{notice}</div>}
      <div className="composer-hint">SAMZ AI can make mistakes. Check important information.</div>
    </div>
  );
}
