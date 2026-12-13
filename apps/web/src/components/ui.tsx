// NeoPOP primitives built on neopop.css. Copy is lowercase; caps come from CSS.
import { Link, type LinkProps } from '@tanstack/react-router';
import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  useId,
} from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ---------- icons: 1.5px square-capped line icons ----------
const PATHS = {
  arrow: 'M1 4.5h19M16.4.5c0 2.6 2 4.75 4.6 4.75M21 3.75c-2.6 0-4.6 2.15-4.6 4.75',
  back: 'M31 6H1M7 12A6 6 0 0 0 1 6M1 6a6 6 0 0 0 6-6',
  chevron: 'M2 9.5l4-4-4-4',
  plus: 'M10 3v14M3 10h14',
  close: 'M4 4l12 12M16 4L4 16',
  check: 'M3.5 10.5l4 4 9-9',
  search: 'M8.5 15a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM13.5 13.5L18 18',
  trash: 'M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12M8.5 8.5v6M11.5 8.5v6',
  rotate: 'M15.5 7.5A6.5 6.5 0 1 0 16.5 11M16 3v4.5h-4.5',
  rotateLeft: 'M4.5 7.5A6.5 6.5 0 1 1 3.5 11M4 3v4.5h4.5',
  download: 'M10 2.5v10M5.5 8l4.5 4.5L14.5 8M3 17.5h14',
  upload: 'M10 13V3M5.5 7.5L10 3l4.5 4.5M3 17.5h14',
  copy: 'M6.5 6.5h10v10h-10zM13.5 6.5v-3h-10v10h3',
  // an 8-tooth gear with square teeth (the old circle-with-rays read as a theme toggle)
  settings:
    'M8.52 4.08L8.5 1.89L11.5 1.89L11.48 4.08L13.14 4.77L14.67 3.2L16.8 5.33L15.23 6.86L15.92 8.52L18.11 8.5L18.11 11.5L15.92 11.48L15.23 13.14L16.8 14.67L14.67 16.8L13.14 15.23L11.48 15.92L11.5 18.11L8.5 18.11L8.52 15.92L6.86 15.23L5.33 16.8L3.2 14.67L4.77 13.14L4.08 11.48L1.89 11.5L1.89 8.5L4.08 8.52L4.77 6.86L3.2 5.33L5.33 3.2L6.86 4.77zM12.75 10a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0z',
  layers: 'M10 2.5l7.5 4-7.5 4-7.5-4zM2.5 10l7.5 4 7.5-4M2.5 13.5l7.5 4 7.5-4',
  flow: 'M3 3h5v5H3zM12 12h5v5h-5zM5.5 8v6.5H12M14.5 12V5.5H8',
  undo: 'M7 4L3 8l4 4M3 8h9a5 5 0 0 1 0 10H9',
  redo: 'M13 4l4 4-4 4M17 8H8a5 5 0 0 0 0 10h3',
  file: 'M4.5 1.5h7l4 4v13h-11zM11.5 1.5v4h4',
  grip: 'M7 5h.01M13 5h.01M7 10h.01M13 10h.01M7 15h.01M13 15h.01',
  pause: 'M6.5 4v12M13.5 4v12',
  play: 'M6 3.5l10 6.5-10 6.5z',
  blank: 'M4.5 1.5h11v17h-11z',
  duplicate: 'M6.5 6.5h10v12h-10zM3.5 13.5v-12h10',
  info: 'M10 18.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM10 9v5.5M10 5.5v.01',
  camera: 'M2.5 6h3l2-2.5h5l2 2.5h3v10.5h-15zM10 14a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  keyboard: 'M1.5 4.5h17v11h-17zM5 8h.01M8.5 8h.01M12 8h.01M15.5 8h.01M5.5 12h9',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, label }: { name: IconName; size?: number; label?: string }) {
  if (name === 'arrow')
    return (
      <svg width="21" height="9" viewBox="0 0 21 9" fill="none" aria-hidden="true">
        <path
          fill="currentColor"
          d="M1 3.75H.25v1.5H1v-1.5Zm0 1.5h19v-1.5H1v1.5ZM16.379.5c0 2.6 2.046 4.75 4.621 4.75v-1.5c-1.7 0-3.121-1.432-3.121-3.25h-1.5ZM21 3.75c-2.575 0-4.621 2.15-4.621 4.75h1.5c0-1.818 1.42-3.25 3.121-3.25v-1.5Z"
        />
      </svg>
    );
  const fixed = name === 'back' || name === 'chevron'; // drawn at their natural size
  const vb = name === 'back' ? '0 0 32 12' : name === 'chevron' ? '0 0 8 11' : '0 0 20 20';
  const [, , w, h] = vb.split(' ').map(Number) as [number, number, number, number];
  const width = fixed ? w : size;
  const height = fixed ? h : size;
  return (
    <svg
      width={width}
      height={height}
      viewBox={vb}
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'grip' ? 2.5 : 1.5}
      strokeLinecap="square"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

// ---------- plunk buttons ----------
export type PlunkColor = 'white' | 'black' | 'cat' | 'lime' | 'green' | 'purple' | 'orange' | 'pink' | 'yellow';
interface PlunkStyle {
  kind?: 'elevated' | 'flat';
  size?: 'sm' | 'md' | 'lg';
  color?: PlunkColor;
  block?: boolean;
  arrow?: boolean;
  shimmer?: boolean;
  depth?: number;
  icon?: ReactNode;
}

const plunkClass = ({ kind = 'elevated', size = 'md', color = 'white', block, shimmer }: PlunkStyle, extra?: string) =>
  cx(
    'np-pop np-btn',
    kind === 'flat' && 'np-flat',
    size !== 'md' && `np-btn--${size}`,
    `np-c-${color}`,
    color === 'white' && 'np-stroke-black',
    block && 'np-btn--block',
    shimmer && 'np-shimmer',
    extra,
  );
const depthStyle = (depth?: number, style?: CSSProperties) => (depth ? ({ ...style, '--np-depth': `${depth}px` } as CSSProperties) : style);

export function PlunkButton({
  kind,
  size,
  color,
  block,
  arrow,
  shimmer,
  depth,
  icon,
  className,
  style,
  children,
  ...rest
}: PlunkStyle & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={plunkClass({ kind, size, color, block, shimmer }, className)}
      style={depthStyle(depth, style)}
      {...rest}
    >
      <span className="np-face">
        {icon}
        {children}
        {arrow && <Icon name="arrow" />}
      </span>
    </button>
  );
}

export function PlunkLink({
  kind,
  size,
  color,
  block,
  arrow,
  depth,
  icon,
  children,
  className,
  ...rest
}: PlunkStyle & LinkProps & { className?: string; children?: ReactNode }) {
  return (
    <Link className={plunkClass({ kind, size, color, block }, className)} style={depthStyle(depth)} {...rest}>
      <span className="np-face">
        {icon}
        {children}
        {arrow && <Icon name="arrow" />}
      </span>
    </Link>
  );
}

export function TextButton({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={cx('np-link', className)} {...rest} />;
}

/** Tool tile: dark face, category-coloured plunk. */
export function ElevatedCard({ category, children, ...rest }: LinkProps & { category: string; children: ReactNode }) {
  return (
    <Link className="np-pop np-card np-c-tile pn-tile" data-cat={category} {...rest}>
      <span className="np-face">{children}</span>
    </Link>
  );
}

// ---------- form controls ----------
export function Toggle({
  label,
  checked,
  onChange,
  ...rest
}: { label: ReactNode; checked: boolean; onChange(v: boolean): void } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'onChange' | 'checked'
>) {
  return (
    <label className="np-toggle">
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        {...rest}
      />
      <span className="np-toggle__track">
        <span className="np-toggle__knob" />
      </span>
      <span className="np-body" style={{ color: 'var(--np-text-2)' }}>
        {label}
      </span>
    </label>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
  ...rest
}: { label: ReactNode; checked: boolean; onChange(v: boolean): void } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'onChange' | 'checked'
>) {
  return (
    <label className="np-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} {...rest} />
      <span className="np-check__box">
        <span className="np-check__mark">
          <svg width="10" height="8" viewBox="0 0 11 8" fill="none" aria-hidden="true">
            <path d="M1.45456 3.99973L4.18183 6.72701L10.5455 1.27246" stroke="currentColor" strokeWidth="1.36364" />
          </svg>
        </span>
      </span>
      {label && (
        <span className="np-body" style={{ color: 'var(--np-text-2)' }}>
          {label}
        </span>
      )}
    </label>
  );
}

export function Slider({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  format = String,
}: {
  label: string;
  value: number;
  onChange(v: number): void;
  min: number;
  max: number;
  step?: number;
  format?(v: number): string;
}) {
  const id = useId();
  const p = `${((value - min) / (max - min)) * 100}%`;
  return (
    <div className="pn-opt">
      <label className="pn-opt-label" htmlFor={id}>
        {label}
      </label>
      <div className="pn-range-row">
        <input
          id={id}
          className="pn-range"
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          style={{ '--p': p } as CSSProperties}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <output htmlFor={id}>{format(value)}</output>
      </div>
    </div>
  );
}

export function SegmentedControl<T extends string | number>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange(v: NoInfer<T>): void;
  options: readonly (readonly [NoInfer<T>, string])[];
}) {
  const name = useId();
  return (
    <fieldset className="pn-opt">
      <legend>{label}</legend>
      <div className="pn-seg">
        {options.map(([v, text]) => (
          <label key={String(v)}>
            <input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Input({
  label,
  error,
  hint,
  small = true,
  ...rest
}: { label: string; error?: string | null; hint?: ReactNode; small?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className={cx('np-field', small && 'pn-field-sm', error && 'is-error')}>
      <label htmlFor={id}>{error || label}</label>
      <input id={id} className="np-input" aria-invalid={error ? true : undefined} {...rest} />
      {hint && (
        <p className="pn-hint" style={{ marginTop: 8 }}>
          {hint}
        </p>
      )}
    </div>
  );
}

export function Select({ label, children, ...rest }: { label: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className="pn-opt">
      <label className="pn-opt-label" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="pn-select" {...rest}>
        {children}
      </select>
    </div>
  );
}

export function ProgressBar({ value, label, detail }: { value: number | null; label?: string; detail?: string }) {
  const id = useId();
  return (
    <div className="pn-stack" style={{ '--gap': '8px' } as CSSProperties}>
      {(label || detail) && (
        <div className="pn-progress-label" id={id}>
          <span>{label}</span>
          <span className="mono">{detail ?? (value === null ? '' : `${Math.round(value * 100)}%`)}</span>
        </div>
      )}
      <progress
        className="pn-progress"
        max={1}
        {...(value === null ? {} : { value })}
        aria-labelledby={label ? id : undefined}
        aria-label={label ? undefined : 'progress'}
      />
    </div>
  );
}

export function Tag({ kind = 'info', children }: { kind?: 'success' | 'error' | 'warning' | 'info'; children: ReactNode }) {
  return <span className={`np-tag np-tag--${kind} pn-tag`}>{children}</span>;
}

export function EmptyState({ eyebrow, title, body, action }: { eyebrow?: string; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="pn-empty">
      {eyebrow && <p className="np-eyebrow">{eyebrow}</p>}
      <h2 className="np-title">{title}</h2>
      {body && <p className="np-body">{body}</p>}
      {action && <div style={{ marginTop: 10 }}>{action}</div>}
    </div>
  );
}
