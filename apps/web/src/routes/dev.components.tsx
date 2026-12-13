// /dev/components: every NeoPOP primitive in one place, for visual and a11y checks.
import { createFileRoute } from '@tanstack/react-router';
import { type CSSProperties, useState } from 'react';
import { Dialog, Sheet } from '../components/Dialog.tsx';
import { Dropzone } from '../components/Dropzone.tsx';
import { FileRow } from '../components/FileRow.tsx';
import { PageThumb } from '../components/PageThumb.tsx';
import { toast } from '../components/Toast.tsx';
import {
  Checkbox,
  ElevatedCard,
  EmptyState,
  Icon,
  Input,
  PlunkButton,
  ProgressBar,
  SegmentedControl,
  Select,
  Slider,
  Tag,
  TextButton,
  Toggle,
} from '../components/ui.tsx';
import { PositionGrid } from '../tools/kit.tsx';
import { addFiles, useWorkspace } from '../workspace/store.ts';

export const Route = createFileRoute('/dev/components')({ component: Showcase });

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="pn-section" aria-label={title}>
      <h2 className="np-eyebrow">{title}</h2>
      <div className="pn-row" style={{ '--gap': '20px', alignItems: 'flex-start' } as CSSProperties}>
        {children}
      </div>
    </section>
  );
}

function Showcase() {
  const [on, setOn] = useState(true);
  const [check, setCheck] = useState(false);
  const [n, setN] = useState(150);
  const [seg, setSeg] = useState<'a' | 'b' | 'c'>('a');
  const [text, setText] = useState('');
  const [pos, setPos] = useState('mc');
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  const pdf = useWorkspace((s) => s.files.find((f) => f.pageCount && !f.encrypted));
  return (
    <>
      <header className="pn-pagehead">
        <p className="np-eyebrow">dev</p>
        <h1 className="np-title" tabIndex={-1}>
          components
        </h1>
      </header>
      <Block title="plunk buttons">
        <PlunkButton size="lg" color="white" arrow>
          process
        </PlunkButton>
        <PlunkButton color="lime" shimmer>
          shimmer
        </PlunkButton>
        <PlunkButton color="purple">purple</PlunkButton>
        <PlunkButton color="black">black</PlunkButton>
        <PlunkButton kind="flat">flat</PlunkButton>
        <PlunkButton size="sm" icon={<Icon name="plus" size={14} />}>
          small
        </PlunkButton>
        <PlunkButton disabled>disabled</PlunkButton>
        <TextButton>text link</TextButton>
      </Block>
      <Block title="category accents">
        {(['organize', 'optimize', 'convert', 'edit', 'security', 'smart'] as const).map((c) => (
          <div key={c} data-cat={c}>
            <PlunkButton color="cat" depth={6}>
              {c}
            </PlunkButton>
          </div>
        ))}
      </Block>
      <Block title="tool tile">
        <div className="pn-tiles" style={{ width: '100%' }}>
          <ElevatedCard category="edit" to="/$toolId" params={{ toolId: 'sign' }}>
            <span className="pn-tile-name">sign</span>
            <span className="pn-tile-blurb">draw, type or upload your signature</span>
            <span className="pn-tile-arrow">
              <Icon name="arrow" />
            </span>
          </ElevatedCard>
        </div>
      </Block>
      <Block title="controls">
        <Toggle label="toggle" checked={on} onChange={setOn} />
        <Checkbox label="checkbox" checked={check} onChange={setCheck} />
        <div style={{ width: 280 }}>
          <Slider label="slider" min={72} max={600} value={n} format={(v) => `${v} dpi`} onChange={setN} />
        </div>
        <SegmentedControl
          label="segmented"
          value={seg}
          onChange={setSeg}
          options={[
            ['a', 'one'],
            ['b', 'two'],
            ['c', 'three'],
          ]}
        />
        <PositionGrid value={pos} onChange={setPos} />
      </Block>
      <Block title="inputs">
        <div style={{ width: 280 }}>
          <Input label="pages" placeholder="1-3,5" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div style={{ width: 280 }}>
          <Input label="pages" error="page 9 doesn’t exist (1–8)" value="9" readOnly />
        </div>
        <Select label="select" defaultValue="b">
          <option value="a">a4</option>
          <option value="b">letter</option>
        </Select>
      </Block>
      <Block title="progress, tags">
        <div style={{ width: 280 }}>
          <ProgressBar value={0.63} label="installing…" />
        </div>
        <div style={{ width: 280 }}>
          <ProgressBar value={null} label="working…" />
        </div>
        <Tag kind="success">ready</Tag>
        <Tag kind="warning">present</Tag>
        <Tag kind="error">failed</Tag>
        <Tag kind="info">on demand</Tag>
      </Block>
      <Block title="toasts, dialog, sheet, palette">
        <PlunkButton size="sm" onClick={() => toast.ok('done', '12.4 MB → 1.8 MB')}>
          success toast
        </PlunkButton>
        <PlunkButton size="sm" onClick={() => toast.error('merge failed', 'file 2 is password protected')}>
          error toast
        </PlunkButton>
        <PlunkButton size="sm" onClick={() => setDialog(true)}>
          dialog
        </PlunkButton>
        <PlunkButton size="sm" onClick={() => setSheet(true)}>
          sheet
        </PlunkButton>
        <PlunkButton size="sm" onClick={() => window.dispatchEvent(new Event('panna:palette'))}>
          palette
        </PlunkButton>
      </Block>
      <Block title="dropzone">
        <div style={{ width: '100%' }}>
          <Dropzone onFiles={(f) => addFiles(f)} title="drop a pdf here" />
        </div>
      </Block>
      <Block title="file row, page thumbs">
        {pdf ? (
          <div className="pn-stack" style={{ width: '100%' }}>
            <FileRow file={pdf} />
            <div className="pn-pages">
              {Array.from({ length: Math.min(4, pdf.pageCount ?? 0) }, (_, i) => (
                <PageThumb key={i} fileId={pdf.id} index={i} selected={i === 1} rotation={i === 2 ? 90 : 0} />
              ))}
            </div>
          </div>
        ) : (
          <p className="np-body">add a pdf to the workspace to see thumbnails.</p>
        )}
      </Block>
      <Block title="empty state">
        <EmptyState eyebrow="workspace" title="empty, for now" body="drop files anywhere." />
      </Block>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="a dialog"
        actions={<PlunkButton onClick={() => setDialog(false)}>ok</PlunkButton>}
      >
        <p className="np-body">light-dismiss: click outside or press escape.</p>
      </Dialog>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="a bottom sheet">
        <p className="np-body">the mobile options panel uses this.</p>
      </Sheet>
    </>
  );
}
