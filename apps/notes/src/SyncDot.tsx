import { useEffect, useRef, useState } from "react";

/**
 * One coloured dot for "is everything saved", after Deltos's SyncIndicator:
 * green when the server has it all, a ring that keeps pinging while something
 * is on its way, grey when offline, yellow only when something is wrong.
 */
export type SyncState = "synced" | "syncing" | "offline" | "problem";

export function SyncDot({
  state,
  title,
  hint,
  onPress,
}: {
  state: SyncState;
  title: string;
  /** What a tap does. */
  hint: string;
  onPress: () => void;
}) {
  // A ping under way when syncing ends still runs to its end.
  const [ring, setRing] = useState(false);
  const syncing = useRef(false);
  syncing.current = state === "syncing";
  useEffect(() => {
    if (state === "syncing") setRing(true);
  }, [state]);
  return (
    <button
      type="button"
      className={`sync-dot ${state}`}
      title={`${title} · ${hint}`}
      aria-label={`Sync status: ${title}. ${hint}.`}
      // Keeps the editor focused, so its keyboard stays up.
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
    >
      <span className="sync-dot-core" />
      {ring && (
        <span
          className="sync-dot-ring"
          onAnimationIteration={() => {
            if (!syncing.current) setRing(false);
          }}
        />
      )}
    </button>
  );
}
