import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";

import { type Act, type SceneKey, type Line, timeline } from "./acts";
import { createPlayer, type Film } from "./player";

type Invitation = {
  acts: readonly Act[];
  scenes: readonly SceneKey[] | null;
  lines: readonly Line[];
};
type Showing = {
  play: () => void;
  loading: boolean;
};

const ShowingContext = createContext<Showing | null>(null);

export function Story({ acts, scenes, lines, children }: Invitation & { children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<ReturnType<typeof createPlayer> | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const rail = useRef<HTMLInputElement>(null);
  const focus = useRef<"toggle" | "watch" | null>(null);
  const [state, setState] = useState<Film>("rest");
  const [caption, setCaption] = useState(-1);
  const { captions, seconds } = timeline(acts);
  const active = state === "playing" || state === "paused";

  useEffect(() => {
    if (!canvas.current || !scenes) return;
    const { captions, seconds } = timeline(acts);
    let last = -1;
    const instance = createPlayer(canvas.current, acts, scenes, setState, (time) => {
      if (rail.current) {
        rail.current.value = String(time);
        rail.current.parentElement?.style.setProperty("--progress", String(time / seconds));
      }
      const index = captions.findIndex(([start, end]) => time >= start && time < end);
      if (index !== last) {
        setCaption(index);
        last = index;
      }
    });
    player.current = instance;
    return () => {
      player.current = null;
      instance.dispose();
    };
  }, [acts, scenes]);

  useEffect(() => {
    if (state === "playing" && focus.current === "toggle") {
      toggle.current?.focus({ preventScroll: true });
      focus.current = null;
    }
    if (state === "rest" && focus.current === "watch") {
      canvas.current?.parentElement?.querySelector<HTMLButtonElement>(".lulo-watch")?.focus({ preventScroll: true });
      focus.current = null;
    }
  }, [state]);

  function dismiss() {
    focus.current = "watch";
    player.current?.dismiss();
  }

  useEffect(() => {
    if (!active) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") dismiss();
      if (event.target !== toggle.current || !canvas.current) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        player.current?.seek((player.current?.time() ?? 0) + (event.key === "ArrowRight" ? 1 : -1));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  function play() {
    focus.current = "toggle";
    player.current?.play();
  }

  return (
    <ShowingContext value={scenes && state !== "failed" ? { play, loading: state === "loading" } : null}>
      <div className="lulo-story relative overflow-hidden" data-film={state}>
        <div className="lulo-story-cover" inert={active}>
          {children}
        </div>
        <canvas ref={canvas} className="lulo-story-world" aria-hidden />
        {active ? (
          <>
            <div className="lulo-story-captions">
              {lines.map((line, index) => (
                <p
                  key={line.text}
                  data-on={caption === index || undefined}
                  aria-hidden={caption !== index}
                  className="lulo-story-caption flex flex-col items-center gap-2 lg:gap-3"
                >
                  <span className="lulo-story-eyebrow font-display text-xs leading-4 font-semibold tracking-caps uppercase lg:text-[13px]">
                    {line.eyebrow}
                  </span>
                  <span className="font-display text-[26px] leading-[32px] text-balance lg:text-[40px] lg:leading-[48px]">
                    {line.text} <em className="lulo-story-turn block">{line.turn}</em>
                  </span>
                </p>
              ))}
            </div>
            <label className="lulo-route">
              <input
                ref={rail}
                aria-label="Story position"
                type="range"
                min={0}
                max={seconds}
                step={0.04}
                defaultValue={0}
                onInput={(event) => player.current?.seek(event.currentTarget.valueAsNumber)}
              />
              <span aria-hidden className="lulo-cable">
                {captions.map(([start]) => (
                  <i key={start} style={{ left: `${(start / seconds) * 100}%` }} />
                ))}
                <svg viewBox="0 0 28 29" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                  <path d="M11 2h6m-3 0v5q0 2-3 3l-3 1q-3 1-3 5v6q0 3 3 3h12q3 0 3-3v-6q0-5-5-5h-7M5 20h18M14 12v8" />
                </svg>
              </span>
            </label>
            <div className="lulo-story-controls">
              <button type="button" aria-label="Close story" onClick={dismiss}>
                <svg aria-hidden viewBox="0 0 16 16" className="size-4 stroke-current" strokeWidth="1.5">
                  <path d="M2 2l12 12M14 2L2 14" />
                </svg>
              </button>
              <button
                type="button"
                ref={toggle}
                data-story="toggle"
                aria-label={state === "playing" ? "Pause story" : "Resume story"}
                onClick={() => player.current?.toggle()}
              >
                {state === "playing" ? (
                  <svg aria-hidden viewBox="0 0 12 12" className="size-3 fill-current">
                    <path d="M2.2 1.2h2.7v9.6H2.2zM7.1 1.2h2.7v9.6H7.1z" />
                  </svg>
                ) : (
                  <PlayIcon />
                )}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </ShowingContext>
  );
}

function PlayIcon() {
  return (
    <svg aria-hidden viewBox="0 0 12 12" className="size-3 fill-current">
      <path d="M2.6 1.2l8 4.8-8 4.8z" />
    </svg>
  );
}

export function WatchStory() {
  const showing = useContext(ShowingContext);
  if (!showing) return null;
  return (
    <button
      type="button"
      className="lulo-watch lulo-rise"
      style={{ "--rise-delay": "2200ms" } as React.CSSProperties}
      disabled={showing.loading}
      onClick={showing.play}
    >
      <span className="grid size-7 place-items-center rounded-full border border-ink/50">
        <PlayIcon />
      </span>
      {showing.loading ? "Loading our story…" : "Watch our story"}
    </button>
  );
}
