import { useState, type ReactNode } from "react";
import { Appearance } from "./Appearance";
import { Icon } from "./Icons";
import { SettingsRowButton, SettingsSection } from "./SettingsRows";

/**
 * The parts of Settings that work without the server: the tab list, the
 * connection and sign-out controls, and About. Tabs that change account data
 * live in the lazy panels module.
 */

export type SettingsTab =
  "account" | "security" | "agents" | "appearance" | "about";

type IconName = Parameters<typeof Icon>[0]["name"];

export const settingsTabs: {
  id: SettingsTab;
  label: string;
  icon: IconName;
}[] = [
  { id: "account", label: "Account", icon: "user" },
  { id: "security", label: "Security & devices", icon: "lock" },
  { id: "agents", label: "Connected agents", icon: "agent" },
  { id: "appearance", label: "Appearance", icon: "sun" },
  { id: "about", label: "About", icon: "info" },
];

function settingsLabel(tab: SettingsTab) {
  return settingsTabs.find((entry) => entry.id === tab)!.label;
}

/** `/settings` or `/settings/<tab>`; null for any other path. */
export function settingsRoute(
  pathname: string,
): { tab: SettingsTab | null } | null {
  const match = /^\/settings(?:\/([a-z]+))?\/?$/.exec(pathname);
  if (!match) return null;
  const tab = settingsTabs.find((entry) => entry.id === match[1]);
  return { tab: tab?.id ?? null };
}

export interface SessionInfo {
  status: string;
  connected: boolean;
  detail: string | null;
  canSignOut: boolean;
  onRetry: () => void;
  onSignOut: () => Promise<unknown>;
}

/**
 * One page of Settings: its title, and on phones the way back. Mount it with
 * a key per tab, so a question left open does not follow to the next one.
 */
export function SettingsPane({
  tab,
  phone,
  session,
  onOpen,
  onUp,
  children,
}: {
  /** Null is the phone's list of tabs. */
  tab: SettingsTab | null;
  phone: boolean;
  session: SessionInfo;
  onOpen: (tab: SettingsTab) => void;
  /** From a tab to the list, from the list to the notes. */
  onUp: () => void;
  /** The part of a tab that needs the server. */
  children: ReactNode;
}) {
  const [signingOut, setSigningOut] = useState(false);
  const title = signingOut
    ? "Sign out?"
    : tab
      ? settingsLabel(tab)
      : "Settings";
  const up = signingOut ? "Account" : tab ? "Settings" : "Notes";
  return (
    <>
      <header className={tab ? "settings-header" : "settings-header is-list"}>
        {phone && (
          <div className="settings-up">
            <button
              type="button"
              onClick={signingOut ? () => setSigningOut(false) : onUp}
            >
              <span aria-hidden="true">‹ </span>
              {up}
            </button>
          </div>
        )}
        <h2>{title}</h2>
      </header>
      <div className="settings-body">
        {signingOut ? (
          <SignOut session={session} onDone={() => setSigningOut(false)} />
        ) : tab === null ? (
          <SettingsList onOpen={onOpen} />
        ) : tab === "appearance" ? (
          <Appearance />
        ) : tab === "about" ? (
          <About />
        ) : (
          <>
            {children}
            {tab === "account" && (
              <ThisDevice
                session={session}
                onSignOut={() => setSigningOut(true)}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}

function SettingsList({ onOpen }: { onOpen: (tab: SettingsTab) => void }) {
  return (
    <nav className="settings-list" aria-label="Settings sections">
      {settingsTabs.map((tab) => (
        <button key={tab.id} type="button" onClick={() => onOpen(tab.id)}>
          <Icon name={tab.icon} size={20} />
          <span>{tab.label}</span>
          <Icon name="chevron" size={16} />
        </button>
      ))}
    </nav>
  );
}

/** The connection and signing out: there even while offline. */
function ThisDevice({
  session,
  onSignOut,
}: {
  session: SessionInfo;
  onSignOut: () => void;
}) {
  return (
    <SettingsSection title="This device">
      <div className="settings-row">
        <span className="settings-row-label">Sync</span>
        <span
          className="settings-row-value"
          role="status"
          data-testid="settings-session-status"
        >
          {session.status}
        </span>
        {!session.connected && (
          <button
            type="button"
            className="settings-row-action"
            aria-label="Retry connection"
            onClick={session.onRetry}
          >
            Retry
          </button>
        )}
      </div>
      {session.detail && <p className="settings-hint">{session.detail}</p>}
      <SettingsRowButton
        label="Sign out"
        danger
        disabled={!session.canSignOut}
        onClick={onSignOut}
      />
    </SettingsSection>
  );
}

function SignOut({
  session,
  onDone,
}: {
  session: SessionInfo;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <SettingsSection label="Sign out">
      <p className="settings-text">
        Notes saved to your account stay there. This device forgets its copies.
        If any drafts have not reached the server, you choose what to do with
        them first.
      </p>
      {failed && (
        <p role="alert" className="error">
          Sign out could not finish. Your notes remain protected from switching
          accounts.
        </p>
      )}
      <button
        type="button"
        className="settings-action danger-text"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setFailed(false);
          session.onSignOut().then(onDone, () => {
            setFailed(true);
            setBusy(false);
          });
        }}
      >
        {busy ? "Signing out…" : "Sign out of this device"}
      </button>
      <button
        type="button"
        className="settings-action"
        disabled={busy}
        onClick={onDone}
      >
        Cancel
      </button>
    </SettingsSection>
  );
}

function About() {
  const built = __NOTES_VERSION__.date
    ? new Date(__NOTES_VERSION__.date).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;
  return (
    <SettingsSection label="About Palladian">
      <dl className="about-facts">
        <div className="settings-row">
          <dt className="settings-row-label">Version</dt>
          <dd className="settings-row-value mono">
            {__NOTES_VERSION__.commit}
          </dd>
        </div>
        {built && (
          <div className="settings-row">
            <dt className="settings-row-label">Built</dt>
            <dd className="settings-row-value mono">{built}</dd>
          </div>
        )}
      </dl>
      <p className="settings-hint">
        A new version downloads in the background and starts once every
        Palladian window is closed. On iPhone, swipe Palladian away in the app
        switcher and open it again.
      </p>
    </SettingsSection>
  );
}
