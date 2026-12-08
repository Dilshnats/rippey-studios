import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown } from 'lucide-react';
import { Modal } from '@/components/ui/overlays';
import { CHESS_GAMES } from './games';

/** Picks the games and makes a chess edit project. */
export function ChessEditDialog({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const [picked, setPicked] = useState<string[]>(CHESS_GAMES.map((g) => g.id));
  const [busy, setBusy] = useState<{ label: string; f: number } | null>(null);
  const [error, setError] = useState('');

  const make = async () => {
    setError('');
    setBusy({ label: 'Starting', f: 0 });
    try {
      // The generator (chess rules, art, synth) loads only when it is used.
      const { generateChessEdit } = await import('./generate');
      const id = await generateChessEdit({ gameIds: picked, onStep: (label, f) => setBusy({ label, f }) });
      onClose();
      nav(`/studio/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  return (
    <Modal
      title="Chess edit"
      icon={<Crown size={16} />}
      onClose={() => !busy && onClose()}
      width={500}
      footer={
        <>
          <button className="btn ghost" onClick={onClose} disabled={!!busy}>
            Cancel
          </button>
          <button className="btn primary" onClick={make} disabled={!!busy || !picked.length}>
            {busy ? 'Making…' : 'Make it'}
          </button>
        </>
      }
    >
      <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
        9:16 · 30 fps · move effects · brilliant moves · checkmate freeze · original phonk beat. Built on this computer as a normal project.
      </div>
      <div style={{ display: 'grid', gap: 6 }}>
        {CHESS_GAMES.map((g) => {
          const on = picked.includes(g.id);
          return (
            <label key={g.id} className="card" style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 10px', cursor: busy ? 'default' : 'pointer' }}>
              <input
                type="checkbox"
                checked={on}
                disabled={!!busy}
                onChange={() => setPicked((p) => (on ? p.filter((x) => x !== g.id) : CHESS_GAMES.filter((x) => x.id === g.id || p.includes(x.id)).map((x) => x.id)))}
              />
              <span style={{ flex: 1 }}>
                <span style={{ fontWeight: 600 }}>{g.title}</span>
                <span className="dim" style={{ display: 'block', fontSize: 11 }}>
                  {g.white} vs {g.black} · {g.place}
                </span>
              </span>
              <span className="dim num" style={{ fontSize: 11 }}>
                {Math.ceil(g.moves.split(/\s+/).length / 2)} moves
              </span>
            </label>
          );
        })}
      </div>
      {busy && (
        <div style={{ marginTop: 14 }}>
          <div className="dim" style={{ fontSize: 12, marginBottom: 6 }}>
            {busy.label}…
          </div>
          <div style={{ height: 6, borderRadius: 3, background: 'var(--line, rgba(128,128,140,0.25))', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.round(busy.f * 100)}%`, background: 'var(--accent, #5aaeff)', transition: 'width 0.2s' }} />
          </div>
        </div>
      )}
      {error && (
        <div style={{ marginTop: 12, color: 'var(--danger, #ff6b6b)', fontSize: 12 }} role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}
