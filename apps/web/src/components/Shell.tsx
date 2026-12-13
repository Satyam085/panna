// App chrome: header + offline badge, workspace tray, offline-install card, update banner.
import { formatBytes } from '@panna/tool-sdk';
import { Link, useRouterState } from '@tanstack/react-router';
import { type CSSProperties, useEffect, useState } from 'react';
import { pauseInstall, useInstall } from '../engines/install.ts';
import { manifest } from '../engines/manifest.ts';
import { applyUpdate, offlineSize, startFullInstall, usePwa } from '../pwa.ts';
import { pickAndAdd } from '../workspace/intake.ts';
import { useWorkspace } from '../workspace/store.ts';
import { useThumb } from '../workspace/thumbs.ts';
import { Icon, PlunkButton, ProgressBar } from './ui.tsx';

function Logo() {
  return (
    <Link to="/" className="pn-logo" aria-label="panna home">
      <svg width="22" height="26" viewBox="0 0 22 26" aria-hidden="true">
        <path d="M0 0h15l4 4v19H0z" fill="#fff" />
        <path d="M15 0v4h4" fill="none" stroke="#0d0d0d" strokeWidth="1.5" />
        <path d="M19 4l3 3v19l-3-3z" fill="#e0e0e0" />
        <path d="M0 23h19l3 3H3z" fill="#8a8a8a" />
      </svg>
      <span>panna</span>
      <small lang="hi">पन्ना</small>
    </Link>
  );
}

export function useInstallPercent() {
  const packs = useInstall((s) => s.packs);
  const done = Object.values(packs).reduce((n, p) => n + p.done, 0);
  const total = Object.values(packs).reduce((n, p) => n + p.total, 0);
  return total ? Math.floor((done / total) * 100) : 100;
}

function OfflineBadge() {
  const { ready, running, paused, checked } = useInstall();
  const standalone = usePwa((s) => s.standalone);
  const pct = useInstallPercent();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', on);
    };
  }, []);
  if (!checked) return null;
  if (ready)
    return (
      <span className="pn-badge" data-state="ready" role="status">
        <span className="pn-badge-text">offline ready</span>
      </span>
    );
  if (running || paused || standalone)
    return (
      <Link to="/settings" className="pn-badge" data-state="busy" role="status">
        <span className="pn-badge-text">{paused ? 'paused' : 'installing…'}</span>
        <span className="mono">{pct}%</span>
      </Link>
    );
  if (!online)
    return (
      <span className="pn-badge" data-state="offline" role="status">
        <span className="pn-badge-text">offline</span>
      </span>
    );
  return null;
}

export function Header() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <header className="pn-top">
      <Logo />
      <span className="pn-spacer" />
      <OfflineBadge />
      <button
        type="button"
        className="pn-iconbtn"
        aria-label="search tools (ctrl+k)"
        onClick={() => window.dispatchEvent(new Event('panna:palette'))}
      >
        <Icon name="search" />
      </button>
      <Link to="/workspace" className="pn-iconbtn" aria-label="workspace" aria-current={path === '/workspace' ? 'page' : undefined}>
        <Icon name="layers" />
      </Link>
      <Link to="/workflows" className="pn-iconbtn" aria-label="workflows" aria-current={path === '/workflows' ? 'page' : undefined}>
        <Icon name="flow" />
      </Link>
      <Link to="/settings" className="pn-iconbtn" aria-label="settings" aria-current={path === '/settings' ? 'page' : undefined}>
        <Icon name="settings" />
      </Link>
    </header>
  );
}

function Chip({ id, name, image }: { id: string; name: string; image: boolean }) {
  const [ref, url] = useThumb<HTMLSpanElement>(id, 0, 64, image);
  return (
    <Link to="/workspace" className="pn-chip" title={name}>
      <span ref={ref} className="pn-chip-ph">
        {url && <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
      </span>
      <span>{name}</span>
    </Link>
  );
}

/** Workspace tray pinned to the bottom of browse screens. */
export function Tray() {
  const files = useWorkspace((s) => s.files);
  const bytes = files.reduce((n, f) => n + f.size, 0);
  return (
    <section className="pn-tray" aria-label="workspace">
      <div className="pn-tray-row">
        <div style={{ flex: 'none' }}>
          <p className="np-eyebrow" style={{ fontSize: 10, lineHeight: '13px' }}>
            workspace
          </p>
          <p className="mono pn-muted" style={{ fontSize: 12 }}>
            {files.length} file{files.length === 1 ? '' : 's'} · {formatBytes(bytes)}
          </p>
        </div>
        <div className="pn-tray-files">
          {files.slice(0, 12).map((f) => (
            <Chip key={f.id} id={f.id} name={f.name} image={f.type.startsWith('image/')} />
          ))}
        </div>
        <PlunkButton size="sm" icon={<Icon name="plus" size={14} />} onClick={() => pickAndAdd()}>
          add
        </PlunkButton>
      </div>
    </section>
  );
}

/** Rule 7 first-run card: shown while the installed app makes itself fully offline. */
export function InstallCard() {
  const { packs, running, paused, ready, checked } = useInstall();
  const standalone = usePwa((s) => s.standalone);
  const [hidden, setHidden] = useState(false);
  const pct = useInstallPercent();
  if (!checked || ready || hidden || !(standalone && (running || paused))) return null;
  return (
    <aside
      className="pn-install pn-panel"
      aria-label="offline install"
      style={{ position: 'fixed', right: 20, bottom: 90, width: 'min(420px, calc(100% - 40px))', zIndex: 70 } as CSSProperties}
    >
      <p className="np-eyebrow">first run · {pct}%</p>
      <h2 className="np-heading">making panna fully offline — {offlineSize()}</h2>
      <p className="np-body-sm">keep using it meanwhile. this happens once; updates only fetch what changed.</p>
      {Object.values(manifest.packs).map((p) => {
        const s = packs[p.id];
        if (!s) return null;
        return (
          <div key={p.id} className="pn-pack">
            <span className="pn-pack-name">{p.label}</span>
            <span className="pn-pack-meta">
              {formatBytes(s.done)} / {formatBytes(s.total)}
            </span>
            <ProgressBar value={s.total ? s.done / s.total : 1} />
          </div>
        );
      })}
      <div className="pn-row">
        {running ? (
          <PlunkButton kind="flat" size="sm" icon={<Icon name="pause" size={14} />} onClick={pauseInstall}>
            pause
          </PlunkButton>
        ) : (
          <PlunkButton size="sm" icon={<Icon name="play" size={14} />} onClick={() => startFullInstall()}>
            resume
          </PlunkButton>
        )}
        <button type="button" className="np-link" onClick={() => setHidden(true)}>
          hide
        </button>
      </div>
    </aside>
  );
}

export function UpdateBanner() {
  const ready = usePwa((s) => s.updateReady);
  if (!ready) return null;
  return (
    <div className="pn-banner" role="status">
      <span style={{ flex: 1 }}>new version ready</span>
      <PlunkButton color="black" size="sm" onClick={applyUpdate}>
        reload
      </PlunkButton>
    </div>
  );
}
