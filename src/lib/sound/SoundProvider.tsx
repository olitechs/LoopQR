import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type SoundName =
  | "tap"
  | "success"
  | "redeemed"
  | "error"
  | "copy"
  | "send"
  | "lowRating";

const MUTE_KEY = "loopqr_sound_muted";

interface SoundContextValue {
  muted: boolean;
  setMuted: (muted: boolean) => void;
  toggleMuted: () => void;
  play: (name: SoundName) => void;
}

const SoundContext = createContext<SoundContextValue | null>(null);

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "true";
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

type AudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

export function SoundProvider({ children }: { children: ReactNode }) {
  const [muted, setMutedState] = useState(readMuted);
  const mutedRef = useRef(muted);
  const contextRef = useRef<AudioContext | null>(null);
  const masterRef = useRef<GainNode | null>(null);

  const ensureContext = useCallback((): AudioContext | null => {
    if (typeof window === "undefined") {
      return null;
    }

    if (!contextRef.current) {
      const AudioContextClass =
        window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
      if (!AudioContextClass) {
        return null;
      }

      const context = new AudioContextClass();
      const master = context.createGain();
      master.gain.value = 0.25;
      master.connect(context.destination);
      contextRef.current = context;
      masterRef.current = master;
    }

    if (contextRef.current.state === "suspended") {
      void contextRef.current.resume();
    }

    return contextRef.current;
  }, []);

  // Create the AudioContext on the first real gesture. No sound is made here.
  useEffect(() => {
    const prime = () => {
      ensureContext();
    };

    window.addEventListener("pointerdown", prime, { once: true, capture: true });
    window.addEventListener("keydown", prime, { once: true, capture: true });

    return () => {
      window.removeEventListener("pointerdown", prime, { capture: true });
      window.removeEventListener("keydown", prime, { capture: true });
    };
  }, [ensureContext]);

  const setMuted = useCallback((value: boolean) => {
    mutedRef.current = value;
    setMutedState(value);
    try {
      window.localStorage.setItem(MUTE_KEY, value ? "true" : "false");
    } catch {
      // Storage can be blocked; the toggle still works for this page.
    }
  }, []);

  const toggleMuted = useCallback(() => {
    setMuted(!mutedRef.current);
  }, [setMuted]);

  const play = useCallback(
    (name: SoundName) => {
      if (mutedRef.current) {
        return;
      }

      const essential = name === "redeemed" || name === "error";
      if (prefersReducedMotion() && !essential) {
        return;
      }

      const context = ensureContext();
      const master = masterRef.current;
      if (!context || !master) {
        return;
      }

      const now = context.currentTime + 0.012;

      const tone = (
        frequency: number,
        start: number,
        duration: number,
        type: OscillatorType = "sine",
        endFrequency?: number,
        level = 0.55,
      ) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(frequency, start);
        if (endFrequency) {
          oscillator.frequency.exponentialRampToValueAtTime(
            Math.max(40, endFrequency),
            start + duration,
          );
        }

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(level, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

        oscillator.connect(gain);
        gain.connect(master);
        oscillator.start(start);
        oscillator.stop(start + duration + 0.02);
      };

      switch (name) {
        case "tap":
          tone(920, now, 0.04, "triangle", 780, 0.35);
          break;
        case "copy":
          tone(720, now, 0.05, "sine", 520, 0.32);
          break;
        case "send":
          tone(440, now, 0.18, "sine", 880, 0.24);
          break;
        case "success":
          tone(523.25, now, 0.18, "sine", undefined, 0.42);
          tone(783.99, now + 0.16, 0.22, "sine", undefined, 0.4);
          break;
        case "redeemed":
          tone(659.25, now, 0.14, "sine", undefined, 0.5);
          tone(987.77, now + 0.13, 0.2, "sine", undefined, 0.48);
          tone(1318.51, now + 0.26, 0.14, "sine", undefined, 0.22);
          break;
        case "error":
          tone(196, now, 0.11, "square", undefined, 0.28);
          tone(196, now + 0.2, 0.11, "square", undefined, 0.28);
          break;
        case "lowRating":
          tone(523.25, now, 0.16, "sine", undefined, 0.26);
          tone(392, now + 0.14, 0.22, "sine", undefined, 0.24);
          break;
      }

      if (
        (name === "redeemed" || name === "error") &&
        typeof navigator !== "undefined" &&
        typeof navigator.vibrate === "function"
      ) {
        navigator.vibrate(name === "redeemed" ? 50 : [100, 100, 100]);
      }
    },
    [ensureContext],
  );

  const value = useMemo<SoundContextValue>(
    () => ({ muted, setMuted, toggleMuted, play }),
    [muted, play, setMuted, toggleMuted],
  );

  return (
    <SoundContext.Provider value={value}>{children}</SoundContext.Provider>
  );
}

export function useSound(): SoundContextValue {
  const context = useContext(SoundContext);
  if (!context) {
    throw new Error("useSound must be used inside SoundProvider.");
  }
  return context;
}

export { MUTE_KEY as SOUND_MUTE_KEY };
