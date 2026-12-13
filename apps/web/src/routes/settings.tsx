import { formatBytes, packBytes } from '@panna/tool-sdk';
import { createFileRoute, Link } from '@tanstack/react-router';
import { type CSSProperties, useEffect, useState } from 'react';
import { toast } from '../components/Toast.tsx';
import { Icon, PlunkButton, ProgressBar, SegmentedControl, Tag } from '../components/ui.tsx';
import { pauseInstall, refreshStatus, useInstall } from '../engines/install.ts';
import { manifest } from '../engines/manifest.ts';
import { offlineSize, startFullInstall, usePwa } from '../pwa.ts';
import { db } from '../workspace/db.ts';
import { refreshUsage, requestPersist, useWorkspace } from '../workspace/store.ts';

export const Route = createFileRoute('/settings')({ component: Settings });

export type Theme = 'dark' | 'light';
export const applyTheme = (t: Theme) => {
  document.documentElement.dataset.npTheme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#0d0d0d' : '#ffffff');
};

function Settings() {
  const { packs, running, ready } = useInstall();
  const { usage, quota, persisted } = useWorkspace();
  const standalone = usePwa((s) => s.standalone);
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('panna:theme') as Theme) || 'dark');
  useEffect(() => {
    refreshStatus();
    refreshUsage();
  }, []);

  return (
    <>
      <header className="pn-pagehead">
        <p className="np-eyebrow">panna</p>
        <h1 className="np-title" tabIndex={-1}>
          settings
        </h1>
      </header>

      <section className="pn-section" aria-labelledby="packs-h">
        <div className="pn-row">
          <h2 id="packs-h" className="np-heading">
            offline packs
          </h2>
          <span className="pn-spacer" />
          {ready ? (
            <Tag kind="success">offline ready</Tag>
          ) : running ? (
            <PlunkButton size="sm" kind="flat" icon={<Icon name="pause" size={14} />} onClick={pauseInstall}>
              pause
            </PlunkButton>
          ) : (
            <PlunkButton size="sm" color="lime" onClick={() => startFullInstall()}>
              make everything offline · {offlineSize()}
            </PlunkButton>
          )}
        </div>
        <p className="np-body-sm">
          {standalone
            ? 'the installed app keeps every pack on this device.'
            : 'in a browser tab, packs download the first time a tool needs them. install panna to get them all at once.'}
        </p>
        <table className="pn-table">
          <caption className="vh">offline packs</caption>
          <thead>
            <tr>
              <th scope="col">pack</th>
              <th scope="col">version · size · license</th>
              <th scope="col">status</th>
            </tr>
          </thead>
          <tbody>
            {Object.values(manifest.packs).map((p) => {
              const s = packs[p.id];
              return (
                <tr key={p.id}>
                  <td>{p.label}</td>
                  <td className="mono">
                    {p.version} · {formatBytes(packBytes(p))} · {p.license}
                  </td>
                  <td style={{ minWidth: 140 }}>
                    {s && s.total > 0 && s.done >= s.total ? (
                      <Tag kind="success">ready</Tag>
                    ) : s && s.done > 0 ? (
                      <ProgressBar value={s.total ? s.done / s.total : null} detail={`${formatBytes(s.done)} / ${formatBytes(s.total)}`} />
                    ) : (
                      <Tag kind="info">on demand</Tag>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="pn-section" aria-labelledby="storage-h">
        <h2 id="storage-h" className="np-heading">
          storage
        </h2>
        {quota > 0 && <ProgressBar value={usage / quota} label="used by panna" detail={`${formatBytes(usage)} of ${formatBytes(quota)}`} />}
        <p className="np-body-sm">
          {persisted ? (
            <Tag kind="success">storage: persistent ✓</Tag>
          ) : (
            <>
              not persistent: the browser may clear packs and files under storage pressure.{' '}
              <button
                type="button"
                className="np-link"
                onClick={async () =>
                  toast.show({
                    kind: (await requestPersist()) ? 'success' : 'warning',
                    title: persisted ? 'storage is persistent' : 'the browser said no — installing panna usually helps',
                  })
                }
              >
                ask again
              </button>
            </>
          )}
        </p>
      </section>

      <section className="pn-section" aria-labelledby="look-h">
        <h2 id="look-h" className="np-heading">
          look
        </h2>
        <SegmentedControl
          label="theme"
          value={theme}
          onChange={(t) => {
            setTheme(t);
            localStorage.setItem('panna:theme', t);
            applyTheme(t);
          }}
          options={[
            ['dark', 'dark'],
            ['light', 'light'],
          ]}
        />
      </section>

      <section className="pn-section" aria-labelledby="defaults-h">
        <h2 id="defaults-h" className="np-heading">
          tool defaults
        </h2>
        <p className="np-body-sm">each tool remembers the options you last processed with.</p>
        <div>
          <PlunkButton
            size="sm"
            kind="flat"
            onClick={async () => {
              const d = await db;
              for (const k of await d.getAllKeys('kv')) if (String(k).startsWith('opts:')) await d.delete('kv', k);
              toast.ok('tool options reset');
            }}
          >
            reset all tool options
          </PlunkButton>
        </div>
      </section>

      <section className="pn-section" aria-labelledby="about-h">
        <h2 id="about-h" className="np-heading">
          about
        </h2>
        <p className="np-body-sm">
          build <span className="mono">{manifest.build}</span>. no analytics, no tracking, no servers touching your files.
        </p>
        <div className="pn-row" style={{ '--gap': '20px' } as CSSProperties}>
          <Link to="/about" className="np-link">
            open-source licenses
          </Link>
          <Link to="/dev/components" className="np-link">
            component showcase
          </Link>
        </div>
      </section>
    </>
  );
}
