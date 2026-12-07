import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ImageOff, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export function IconButton(props: {
  icon: LucideIcon;
  tip?: string;
  keyHint?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  active?: boolean;
  disabled?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  iconSize?: number;
  ariaLabel?: string;
}) {
  const { icon: Icon, size = 'md' } = props;
  const px = props.iconSize ?? (size === 'xs' ? 13 : size === 'sm' ? 15 : 17);
  return (
    <button
      type="button"
      className={`ibtn ${size !== 'md' ? size : ''} ${props.active ? 'active' : ''} ${props.className ?? ''}`}
      onClick={props.onClick}
      disabled={props.disabled}
      data-tip={props.tip}
      data-key={props.keyHint}
      aria-label={props.ariaLabel ?? props.tip}
      aria-pressed={props.active}
    >
      <Icon size={px} />
    </button>
  );
}

export function PageHeader(props: { icon: LucideIcon; title: string; children?: ReactNode }) {
  const Icon = props.icon;
  return (
    <header className="page-head">
      <h1>
        <Icon size={17} />
        {props.title}
      </h1>
      <div className="grow" />
      {props.children}
    </header>
  );
}

export function Thumb(props: { src?: string; aspect?: number; icon?: LucideIcon; cover?: boolean; bg?: string; alt?: string }) {
  const Icon = props.icon ?? ImageOff;
  return (
    <div className={`thumb ${props.cover ? 'cover' : ''}`} style={{ aspectRatio: String(props.aspect ?? 16 / 9), background: props.bg }}>
      {props.src ? <img src={props.src} alt={props.alt ?? ''} draggable={false} /> : <Icon size={26} />}
    </div>
  );
}

export function Empty(props: { icon: LucideIcon; label: string; children?: ReactNode }) {
  const Icon = props.icon;
  return (
    <div className="empty">
      <Icon size={36} />
      <div>{props.label}</div>
      {props.children}
    </div>
  );
}

export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label?: string; icon?: LucideIcon; tip?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg" role="radiogroup">
      {props.options.map((o) => {
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            className={o.value === props.value ? 'on' : ''}
            onClick={() => props.onChange(o.value)}
            data-tip={o.tip}
            role="radio"
            aria-checked={o.value === props.value}
          >
            {Icon && <Icon size={14} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Number input whose label can be dragged left/right to scrub the value. */
export function ScrubNumber(props: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  onBegin?: () => void;
  onEnd?: () => void;
  step?: number;
  min?: number;
  max?: number;
  digits?: number;
  tip?: string;
  className?: string;
  suffix?: string;
}) {
  const { step = 1, digits = 1 } = props;
  const fmt = (v: number) => (Number.isFinite(v) ? String(Number(v.toFixed(digits))) : '0');
  const [text, setText] = useState(fmt(props.value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(fmt(props.value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.value]);
  const clampV = (v: number) => Math.min(props.max ?? Infinity, Math.max(props.min ?? -Infinity, v));
  const commit = () => {
    const v = parseFloat(text);
    if (Number.isFinite(v)) props.onChange(clampV(v));
    else setText(fmt(props.value));
  };
  const onLabelDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const start = props.value;
    const x0 = e.clientX;
    let moved = false;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 2) return;
      if (!moved) {
        moved = true;
        props.onBegin?.();
      }
      const mult = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
      props.onChange(clampV(start + Math.round(dx) * step * mult));
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      if (moved) props.onEnd?.();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return (
    <div className={`scrub ${props.className ?? ''}`} data-tip={props.tip}>
      <span className="lbl" onPointerDown={onLabelDown}>
        {props.label}
      </span>
      <input
        value={text}
        inputMode="decimal"
        onFocus={(e) => {
          focused.current = true;
          e.target.select();
        }}
        onBlur={() => {
          focused.current = false;
          commit();
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setText(fmt(props.value));
            (e.target as HTMLInputElement).blur();
          }
          e.stopPropagation();
        }}
      />
      {props.suffix && <span className="dim" style={{ paddingRight: 6, fontSize: 11 }}>{props.suffix}</span>}
    </div>
  );
}

export function FileButton(props: {
  accept?: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  children: ReactNode;
  className?: string;
  tip?: string;
  capture?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={props.className ?? 'btn'} onClick={() => ref.current?.click()} data-tip={props.tip}>
        {props.children}
      </button>
      <input
        ref={ref}
        type="file"
        hidden
        accept={props.accept}
        multiple={props.multiple}
        {...(props.capture ? { capture: 'environment' } : {})}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) props.onFiles(files);
        }}
      />
    </>
  );
}

/** Opens the file picker programmatically. */
export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.click();
  });
}

export function TagInput(props: { tags: string[]; onChange: (t: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState('');
  const add = () => {
    const t = text.trim().toLowerCase();
    if (t && !props.tags.includes(t)) props.onChange([...props.tags, t]);
    setText('');
  };
  return (
    <div className="tag-input">
      {props.tags.map((t) => (
        <span key={t} className="chip">
          {t}
          <span className="x" onClick={() => props.onChange(props.tags.filter((x) => x !== t))}>
            <X size={12} />
          </span>
        </span>
      ))}
      <input
        value={text}
        placeholder={props.tags.length ? '' : (props.placeholder ?? 'Add tag')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          } else if (e.key === 'Backspace' && !text && props.tags.length) props.onChange(props.tags.slice(0, -1));
        }}
        onBlur={add}
      />
    </div>
  );
}

/** Text that turns into an input on double-click. */
export function InlineEdit(props: { value: string; onChange: (v: string) => void; className?: string; tip?: string }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(props.value);
  if (editing)
    return (
      <input
        className="input sm"
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => {
          setEditing(false);
          if (text.trim() && text !== props.value) props.onChange(text.trim());
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setText(props.value);
            setEditing(false);
          }
        }}
        onClick={(e) => e.stopPropagation()}
      />
    );
  return (
    <span
      className={props.className}
      data-tip={props.tip ?? 'Double-click to rename'}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setText(props.value);
        setEditing(true);
      }}
    >
      {props.value}
    </span>
  );
}

/** Whole-page file drop zone; shows a hint while dragging files. */
export function useFileDrop(onFiles: (files: File[]) => void, enabled = true): boolean {
  const [over, setOver] = useState(false);
  const cb = useRef(onFiles);
  cb.current = onFiles;
  useEffect(() => {
    if (!enabled) return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const overFn = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length) cb.current(files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', overFn);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', overFn);
      window.removeEventListener('drop', drop);
    };
  }, [enabled]);
  return over;
}

export function SoonBadge({ label = 'Planned' }: { label?: string }) {
  return <span className="badge soon">{label}</span>;
}
