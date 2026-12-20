// Ghost sprite from the landing (body path and faces). ponytail: lives in the web app until the MCP App (E3) needs it, then it moves to packages/ui.
const BODY = "M12 52C12 24 29 8 50 8s38 16 38 44v44c-4 7-9 7-13 0s-9-7-13 0-9 7-13 0-9-7-12 0-9 7-13 0-9-7-12 0z";
export type Mood = "happy" | "neutral" | "sad" | "gone";
const TINT: Record<Mood, string> = { happy: "#58c08a", neutral: "#9fb4ff", sad: "#e39a74", gone: "#6b7280" };

export function moodFor(status: string): Mood {
  return status === "passed" ? "happy" : status === "failed" ? "sad" : status === "error" || status === "canceled" ? "gone" : "neutral";
}

export function Ghost({ mood, size = 40, label }: { mood: Mood; size?: number; label?: string }) {
  const c = "#0c0e13";
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={label ?? mood} style={{ opacity: mood === "gone" ? 0.55 : 1 }}>
      <path d={BODY} fill={TINT[mood]} />
      {mood === "gone" ? (
        <g stroke={c} strokeWidth="4" strokeLinecap="round"><path d="M32 42l12 12M44 42L32 54M56 42l12 12M68 42L56 54" /></g>
      ) : (
        <g fill={c}><circle cx="38" cy="48" r="5" /><circle cx="62" cy="48" r="5" /></g>
      )}
      <path d={mood === "happy" ? "M40 64q10 11 20 0" : mood === "sad" ? "M40 72q10-11 20 0" : "M42 68h16"} fill="none" stroke={c} strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
