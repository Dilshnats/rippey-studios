import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

// ---------- tooltips (event delegation on [data-tip]) ----------

export function TooltipLayer() {
  const [tip, setTip] = useState<{ text: string; key?: string; x: number; y: number; below: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    let current: Element | null = null;
    const hide = () => {
      window.clearTimeout(timer.current);
      current = null;
      setTip(null);
    };
    const over = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]');
      if (el === current) return;
      hide();
      if (!el) return;
      current = el;
      timer.current = window.setTimeout(() => {
        if (!current || !document.contains(current)) return;
        const r = current.getBoundingClientRect();
        const below = r.top < 60;
        setTip({
          text: current.getAttribute('data-tip') ?? '',
          key: current.getAttribute('data-key') ?? undefined,
          x: r.left + r.width / 2,
          y: below ? r.bottom + 6 : r.top - 6,
          below,
        });
      }, 380);
    };
    window.addEventListener('pointerover', over);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('wheel', hide, { passive: true });
    return () => {
      window.removeEventListener('pointerover', over);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('wheel', hide);
    };
  }, []);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const w = ref.current.offsetWidth;
    const h = ref.current.offsetHeight;
    const left = Math.max(6, Math.min(window.innerWidth - w - 6, tip.x - w / 2));
    const top = tip.below ? tip.y : tip.y - h;
    setPos({ left, top });
  }, [tip]);
  if (!tip || !tip.text) return null;
  return createPortal(
    <div className="tooltip" ref={ref} style={pos}>
      <span>{tip.text}</span>
      {tip.key && <kbd>{tip.key}</kbd>}
    </div>,
    document.body,
  );
}

// ---------- modal ----------

export function Modal(props: {
  title: ReactNode;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [props]);
  return createPortal(
    <div className="backdrop" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal" style={{ ['--w' as string]: `${props.width ?? 440}px` }} role="dialog">
        <div className="modal-head">
          {props.icon}
          <span className="grow">{props.title}</span>
          <button className="ibtn sm" onClick={props.onClose} data-tip="Close" data-key="Esc">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-foot">{props.footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- menus ----------

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
  divider?: boolean;
}

interface MenuState {
  open: { x: number; y: number; items: MenuItem[] } | null;
  show: (x: number, y: number, items: MenuItem[]) => void;
  close: () => void;
}

const useMenuStore = create<MenuState>((set) => ({
  open: null,
  show: (x, y, items) => set({ open: { x, y, items } }),
  close: () => set({ open: null }),
}));

/** Open a menu under an element (or at a pointer position). */
export function openMenu(at: HTMLElement | { x: number; y: number }, items: MenuItem[]) {
  if (at instanceof HTMLElement) {
    const r = at.getBoundingClientRect();
    useMenuStore.getState().show(r.left, r.bottom + 4, items);
  } else useMenuStore.getState().show(at.x, at.y, items);
}

function MenuHost() {
  const { open, close } = useMenuStore();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const w = ref.current.offsetWidth;
    const h = ref.current.offsetHeight;
    setPos({
      left: Math.max(6, Math.min(window.innerWidth - w - 6, open.x)),
      top: open.y + h > window.innerHeight - 6 ? Math.max(6, open.y - h - 8) : open.y,
    });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', close);
    };
  }, [open, close]);
  if (!open) return null;
  return createPortal(
    <div className="menu" ref={ref} style={pos} role="menu">
      {open.items.map((it, i) =>
        it.divider ? (
          <hr key={i} />
        ) : (
          <button
            key={i}
            className={it.danger ? 'danger' : ''}
            disabled={it.disabled}
            onClick={() => {
              close();
              it.onClick?.();
            }}
          >
            {it.icon}
            {it.label}
            {it.hint && <span className="hint">{it.hint}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

// ---------- confirm / prompt ----------

type Dialog =
  | { kind: 'confirm'; title: string; body?: string; ok: string; danger?: boolean; resolve: (v: boolean) => void }
  | { kind: 'prompt'; title: string; value: string; ok: string; resolve: (v: string | null) => void };

const useDialog = create<{ d: Dialog | null; set: (d: Dialog | null) => void }>((set) => ({
  d: null,
  set: (d) => set({ d }),
}));

export function askConfirm(title: string, opts: { body?: string; ok?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) =>
    useDialog.getState().set({ kind: 'confirm', title, body: opts.body, ok: opts.ok ?? 'OK', danger: opts.danger, resolve }),
  );
}

export function askText(title: string, value = '', ok = 'Save'): Promise<string | null> {
  return new Promise((resolve) => useDialog.getState().set({ kind: 'prompt', title, value, ok, resolve }));
}

function DialogHost() {
  const { d, set } = useDialog();
  const [text, setText] = useState('');
  useEffect(() => {
    if (d?.kind === 'prompt') setText(d.value);
  }, [d]);
  if (!d) return null;
  const done = (v: boolean) => {
    set(null);
    if (d.kind === 'confirm') d.resolve(v);
    else d.resolve(v && text.trim() ? text.trim() : null);
  };
  return (
    <Modal
      title={d.title}
      icon={d.kind === 'confirm' && d.danger ? <AlertTriangle size={16} color="var(--danger)" /> : undefined}
      onClose={() => done(false)}
      width={380}
      footer={
        <>
          <button className="btn ghost" onClick={() => done(false)}>
            Cancel
          </button>
          <button className={`btn ${d.kind === 'confirm' && d.danger ? 'danger solid' : 'primary'}`} onClick={() => done(true)} autoFocus={d.kind === 'confirm'}>
            {d.ok}
          </button>
        </>
      }
    >
      {d.kind === 'confirm' ? (
        d.body ? <div className="muted">{d.body}</div> : null
      ) : (
        <input
          className="input"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => e.key === 'Enter' && done(true)}
        />
      )}
    </Modal>
  );
}

// ---------- toasts ----------

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'error' | 'info';
}
const useToasts = create<{ list: Toast[]; push: (t: Omit<Toast, 'id'>) => void; drop: (id: number) => void }>((set) => ({
  list: [],
  push: (t) => {
    const id = Date.now() + Math.random();
    set((s) => ({ list: [...s.list.slice(-3), { ...t, id }] }));
    setTimeout(() => set((s) => ({ list: s.list.filter((x) => x.id !== id) })), t.kind === 'error' ? 5000 : 2600);
  },
  drop: (id) => set((s) => ({ list: s.list.filter((x) => x.id !== id) })),
}));

export function toast(text: string, kind: Toast['kind'] = 'ok') {
  useToasts.getState().push({ text, kind });
}

function ToastHost() {
  const list = useToasts((s) => s.list);
  return createPortal(
    <div className="toasts">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.kind === 'ok' ? <CheckCircle2 size={15} /> : t.kind === 'error' ? <AlertTriangle size={15} /> : <Info size={15} />}
          {t.text}
        </div>
      ))}
    </div>,
    document.body,
  );
}

export function OverlayHosts() {
  return (
    <>
      <TooltipLayer />
      <MenuHost />
      <DialogHost />
      <ToastHost />
    </>
  );
}
