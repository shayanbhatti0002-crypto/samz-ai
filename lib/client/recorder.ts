/**
 * Records one spoken sentence: waits for a voice, stops after a short silence and hands back the audio. Used so that the speech can be
 * transcribed by a model that works out the language by itself.
 */
export interface Recording {
  /** Finish now and use what was heard. */
  stop: () => void;
  /** Close the microphone and throw the audio away. */
  abort: () => void;
}

export const canRecord = (): boolean => typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== "undefined";

export interface SilenceState { heard: boolean; quietMs: number; totalMs: number; noise?: number }
/** When to end a turn: 1.6 s of quiet after speech, 8 s with nobody talking, 25 s at the very most. */
export function turnStep(s: SilenceState, level: number, stepMs: number): { state: SilenceState; done: boolean } {
  // the room's own noise (fan, traffic): it drops at once in a quiet moment and creeps up slowly, so a voice stands out above it
  const noise = s.noise === undefined ? Math.min(level, 0.024) : Math.min(level, Math.max(s.noise, 0.001) * 1.01);
  // 0.012: phones with noise suppression deliver quiet speech; 0.06: a clear voice always counts, however noisy the room
  const loud = level > Math.min(0.06, Math.max(0.012, noise * 2.5));
  const state = { heard: s.heard || loud, quietMs: loud ? 0 : s.quietMs + stepMs, totalMs: s.totalMs + stepMs, noise };
  return { state, done: (state.heard && state.quietMs >= 1600) || (!state.heard && state.totalMs >= 8000) || state.totalMs >= 25000 };
}

export function recordSentence(on: { start: () => void; partial?: (audio: Blob) => void; level?: (rms: number) => void; done: (audio: Blob | null) => void; fail: (denied: boolean) => void }): Recording {
  let aborted = false, finish = () => {};
  let stopAsked = false;
  void (async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, voiceIsolation: true } as MediaTrackConstraints });
    } catch (e) {
      if (!aborted) on.fail((e as DOMException)?.name === "NotAllowedError");
      return;
    }
    const release = () => stream.getTracks().forEach((t) => t.stop());
    if (aborted || stopAsked) {
      release();
      if (!aborted) on.done(null);
      return;
    }
    const ctx = new AudioContext();
    try {
      await ctx.resume();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const media = new MediaRecorder(stream, { audioBitsPerSecond: 64000 });
      const chunks: Blob[] = [];
      let state: SilenceState = { heard: false, quietMs: 0, totalMs: 0 };
      let sinceShown = 0, shownTimes = 0;
      media.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const level = Math.sqrt(samples.reduce((n, v) => n + v * v, 0) / samples.length);
        on.level?.(level);
        const next = turnStep(state, level, 50);
        state = next.state;
        // while the person is still talking, hand over what has been said so far so it can be typed out live
        if (state.heard && !next.done) sinceShown += 50;
        if (on.partial && !aborted && shownTimes < 12 && sinceShown >= (shownTimes ? 1200 : 700) && chunks.length) {
          sinceShown = 0;
          shownTimes++;
          on.partial(new Blob(chunks, { type: media.mimeType || "audio/webm" }));
        }
        if (next.done) finish();
      }, 50);
      media.onstop = () => {
        clearInterval(timer);
        release();
        void ctx.close();
        if (!aborted) on.done(state.heard && chunks.length ? new Blob(chunks, { type: media.mimeType || "audio/webm" }) : null);
      };
      finish = () => {
        if (media.state !== "inactive") media.stop();
      };
      media.start(250);
      on.start();
    } catch {
      release();
      void ctx.close();
      if (!aborted) on.fail(false);
    }
  })();
  return {
    stop: () => {
      stopAsked = true;
      finish();
    },
    abort: () => {
      aborted = true;
      finish();
    },
  };
}
