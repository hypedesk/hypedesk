// SPDX-License-Identifier: AGPL-3.0-only
// Spike #8 — shared dummy widgets, fake event stream and harness chrome.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

export const css = `
:root {
  --bg-app:#1B1C20; --bg-panel:#24262B; --bg-header:#2C2F35; --bg-hover:#31343B;
  --border:#373A41; --text:#E4E5E7; --text-2:#9DA1A9; --accent:#3B82F6;
  --twitch:#9146FF; --kick:#53FC18; --tiktok:#FE2C55; --youtube:#FF0000;
}
* { box-sizing:border-box }
html,body,#root { margin:0; height:100%; background:var(--bg-app); color:var(--text); font:13px/1.35 Inter,system-ui,sans-serif }
.bar { display:flex; gap:6px; align-items:center; padding:6px 8px; background:var(--bg-header); border-bottom:1px solid var(--border); flex-wrap:wrap }
.bar button { background:var(--bg-panel); color:var(--text); border:1px solid var(--border); border-radius:3px; padding:3px 8px; cursor:pointer }
.bar button[aria-pressed=true] { border-color:var(--accent); color:var(--accent) }
.bar .meter { margin-left:auto; font-family:"JetBrains Mono",monospace; color:var(--text-2) }
.stage { height:calc(100% - 37px); overflow:auto; margin:0 auto }
.w { height:100%; display:flex; flex-direction:column; overflow:hidden; background:var(--bg-panel) }
.w-body { flex:1; overflow:auto; padding:4px 6px }
.msg { border-left:2px solid var(--p); padding:1px 6px; margin:1px 0 }
.msg b { color:var(--text) } .msg span { color:var(--text-2) }
.kv { display:flex; justify-content:space-between; padding:2px 0; font-family:"JetBrains Mono",monospace }
.dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px }
pre.json { position:fixed; right:8px; bottom:8px; max-width:45vw; max-height:60vh; overflow:auto; background:var(--bg-panel); border:1px solid var(--border); padding:8px; font-size:11px; z-index:1000 }
`;

const PLATFORMS = ["twitch", "kick", "tiktok", "youtube"] as const;
type Platform = (typeof PLATFORMS)[number];
interface Msg { id: number; platform: Platform; user: string; text: string }

// --- fake event stream: N chat msgs/sec, ring buffer of 200, external store
const rate = Number(new URLSearchParams(location.search).get("rate") ?? 50);
let msgs: Msg[] = [];
let seq = 0;
const subs = new Set<() => void>();
setInterval(() => {
  const n = Math.max(1, Math.round(rate / 20));
  const next = msgs.slice(-(200 - n));
  for (let k = 0; k < n; k++) {
    const p = PLATFORMS[seq % 4];
    next.push({ id: seq++, platform: p, user: `viewer${seq % 997}`, text: `message number ${seq} lorem ipsum dolor` });
  }
  msgs = next;
  subs.forEach((f) => f());
}, 50);
const useMsgs = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => msgs);

// --- widgets
export function Chat() {
  const m = useMsgs();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollTo(0, ref.current.scrollHeight); }, [m]);
  return (
    <div className="w"><div className="w-body" ref={ref}>
      {m.map((x) => (
        <div key={x.id} className="msg" style={{ ["--p" as string]: `var(--${x.platform})` }}>
          <b>{x.user}</b> <span>{x.text}</span>
        </div>
      ))}
    </div></div>
  );
}
export function Feed() {
  const m = useMsgs().filter((x) => x.id % 37 === 0);
  return (
    <div className="w"><div className="w-body">
      {m.slice(-20).reverse().map((x) => (
        <div key={x.id} className="msg" style={{ ["--p" as string]: `var(--${x.platform})` }}>
          <b>{x.user}</b> <span>gifted {x.id % 9 + 1} subs</span>
        </div>
      ))}
    </div></div>
  );
}
export function Metrics() {
  const n = useMsgs().length ? seq : 0;
  return (
    <div className="w"><div className="w-body">
      {PLATFORMS.map((p, i) => <div key={p} className="kv"><span>{p}</span><span>{1000 + ((n * (i + 3)) % 500)}</span></div>)}
    </div></div>
  );
}
export function Status() {
  return (
    <div className="w"><div className="w-body">
      {PLATFORMS.map((p, i) => (
        <div key={p}><span className="dot" style={{ background: i === 2 ? "#F5A524" : "#3DD68C" }} />{p} — {i === 2 ? "reconnecting" : "connected"}</div>
      ))}
    </div></div>
  );
}
export const WIDGETS: Record<string, { title: string; C: () => ReactNode }> = {
  chat: { title: "Chat", C: Chat },
  feed: { title: "Activity", C: Feed },
  metrics: { title: "Viewers", C: Metrics },
  status: { title: "Connections", C: Status },
};

// --- harness: width presets (desktop / OBS dock / mobile), edit toggle, FPS meter, JSON dump
export const PRESETS = { desktop: "100%", dock: "350px", mobile: "420px" } as const;
export type Preset = keyof typeof PRESETS;

function useFps() {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0, last = performance.now(), raf = 0;
    const tick = (t: number) => {
      frames++;
      if (t - last >= 1000) { setFps(frames); frames = 0; last = t; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return fps;
}

export function Harness(props: {
  name: string; preset: Preset; setPreset: (p: Preset) => void;
  edit: boolean; setEdit: (e: boolean) => void; json: () => unknown; children: ReactNode; extra?: ReactNode;
}) {
  const fps = useFps();
  const [dump, setDump] = useState<string | null>(null);
  return (
    <>
      <style>{css}</style>
      <div className="bar">
        <strong>{props.name}</strong>
        {(Object.keys(PRESETS) as Preset[]).map((p) => (
          <button key={p} aria-pressed={props.preset === p} onClick={() => props.setPreset(p)}>{p}</button>
        ))}
        <button aria-pressed={props.edit} onClick={() => props.setEdit(!props.edit)}>edit layout</button>
        <button onClick={() => setDump(dump ? null : JSON.stringify(props.json(), null, 1))}>json</button>
        {props.extra}
        <span className="meter">{rate} msg/s · {fps} fps</span>
      </div>
      <div className="stage" style={{ width: PRESETS[props.preset] }}>{props.children}</div>
      {dump && <pre className="json">{dump}</pre>}
    </>
  );
}
