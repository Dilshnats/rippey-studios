import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Box,
  Brain,
  Castle,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Eraser,
  Eye,
  Film,
  Flag,
  Footprints,
  Gauge,
  Hand,
  HardDrive,
  Play,
  Repeat,
  Scissors,
  Smile,
  type LucideIcon,
} from 'lucide-react';
import { Empty, PageHeader, Thumb } from '@/components/ui/kit';
import {
  API,
  DECISIONS,
  countDecisions,
  fenBoard,
  fileUrl,
  fmtTime,
  thumbFor,
  type Decision,
  type GameStates,
  type Production,
  type ProductionSummary,
  type ProductionTest,
  type Shot,
} from './production';
import './productions.css';

const FIX_ICONS: Record<string, LucideIcon> = {
  'brain-mouth': Brain,
  'oobie-mouth': Smile,
  skin: Hand,
  scratch: Footprints,
  chess: Castle,
  pace: Gauge,
  repeat: Repeat,
  ending: Flag,
};
const METHOD_ICONS: Record<string, LucideIcon> = { edit: Scissors, 'local-inpaint': Eraser, '3d': Box };
const DECISION_LABEL: Record<Decision, string> = { keep: 'Keep', fix: 'Fix', replace: 'Replace', move: 'Move', cut: 'Cut' };
const STATUS_LABEL = { pass: 'Pass', review: 'Your look', fail: 'Fail' } as const;
const GLYPH: Record<string, string> = { k: '\u265A', q: '\u265B', r: '\u265C', b: '\u265D', n: '\u265E', p: '\u265F\uFE0E' };

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error(`${url}: ${r.status}`);
  return (await r.json()) as T;
}

export default function ProductionsPage() {
  const { name } = useParams();
  return name ? <ProductionView name={name} /> : <ProductionList />;
}

function ProductionList() {
  const nav = useNavigate();
  const [items, setItems] = useState<ProductionSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    getJson<ProductionSummary[]>(API)
      .then(setItems)
      .catch(() => setFailed(true));
  }, []);
  return (
    <div className="page">
      <PageHeader icon={Film} title="Productions" />
      <div className="page-body">
        {failed ? (
          <Empty icon={HardDrive} label="Productions live on the studio PC" />
        ) : items && items.length === 0 ? (
          <Empty icon={Film} label="No productions yet" />
        ) : (
          <div className="grid" style={{ '--card': '280px' } as CSSProperties}>
            {(items ?? []).map((p) => (
              <div key={p.name} className="card" onClick={() => nav(`/productions/${encodeURIComponent(p.name)}`)}>
                <Thumb src={p.thumb ? fileUrl(p.name, p.thumb) : undefined} icon={Film} cover />
                <div className="card-foot">
                  <div className="card-title">{p.title}</div>
                  <div className="card-sub">
                    {p.shots} shots · {p.tests} tests
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ProductionView({ name }: { name: string }) {
  const nav = useNavigate();
  const [p, setP] = useState<Production | null>(null);
  const [game, setGame] = useState<GameStates | null>(null);
  const [failed, setFailed] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [filter, setFilter] = useState<Decision | 'all'>('all');
  const [ply, setPly] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const loop = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    let live = true;
    getJson<Production>(fileUrl(name, 'production.json'))
      .then((prod) => {
        if (!live) return;
        setP(prod);
        setSel(prod.shots[0]?.id ?? null);
        if (prod.game)
          getJson<GameStates>(fileUrl(name, prod.game))
            .then((g) => live && setGame(g))
            .catch(() => undefined);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [name]);

  const counts = useMemo(() => countDecisions(p?.shots ?? []), [p]);
  const shot = p?.shots.find((s) => s.id === sel) ?? null;
  const marked = (n: number) => !!p?.tests.some((t) => t.plies && n >= t.plies[0] && n <= t.plies[1]);

  function playShot(s: Shot) {
    setSel(s.id);
    loop.current = { start: s.start, end: s.end };
    const v = video.current;
    if (!v) return;
    v.currentTime = s.start + 0.01;
    void v.play().catch(() => undefined);
  }
  function playAll() {
    loop.current = null;
    const v = video.current;
    if (!v) return;
    v.currentTime = 0;
    void v.play().catch(() => undefined);
  }
  function onTime() {
    const v = video.current;
    const l = loop.current;
    if (v && l && v.currentTime >= l.end - 0.04) v.currentTime = l.start + 0.01;
  }

  return (
    <div className="page prod">
      <PageHeader icon={Film} title={p?.title ?? name}>
        <button type="button" className="btn" onClick={() => nav('/productions')}>
          <ArrowLeft size={15} />
          All
        </button>
      </PageHeader>
      <div className="page-body">
        {failed ? (
          <Empty icon={HardDrive} label="Productions live on the studio PC" />
        ) : !p ? null : (
          <>
            <div className="prod-top">
              <video ref={video} className="prod-player" src={fileUrl(name, p.original)} controls preload="metadata" onTimeUpdate={onTime} />
              {shot && <ShotPanel p={p} shot={shot} />}
            </div>

            <div className="prod-filters">
              <button type="button" className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>
                All {p.shots.length}
              </button>
              {DECISIONS.filter((d) => counts[d]).map((d) => (
                <button key={d} type="button" className={`chip dec-${d} ${filter === d ? 'on' : ''}`} onClick={() => setFilter(d)}>
                  <i className="dot" />
                  {DECISION_LABEL[d]} {counts[d]}
                </button>
              ))}
              <div className="grow" />
              <button type="button" className="chip" onClick={playAll}>
                <Play size={13} />
                Whole film
              </button>
            </div>

            <div className="shot-strip">
              {p.shots
                .filter((s) => filter === 'all' || s.decision === filter)
                .map((s) => (
                  <button key={s.id} type="button" className={`shot dec-${s.decision} ${s.id === sel ? 'sel' : ''}`} onClick={() => playShot(s)} data-tip={s.what}>
                    <img src={fileUrl(name, thumbFor(p, s))} alt="" loading="lazy" draggable={false} />
                    <span className="shot-id">{s.id}</span>
                    <span className="shot-len">{(s.end - s.start).toFixed(1)}s</span>
                    <span className="shot-fixes">
                      {s.fixes.map((f) => {
                        const I = FIX_ICONS[f] ?? Flag;
                        return <I key={f} size={13} />;
                      })}
                    </span>
                  </button>
                ))}
            </div>

            {p.tests.length > 0 && (
              <>
                <h2 className="prod-h">Tests</h2>
                <div className="prod-tests">
                  {p.tests.map((t) => (
                    <TestCard key={t.id} name={name} t={t} />
                  ))}
                </div>
              </>
            )}

            {game && (
              <>
                <h2 className="prod-h">Game · {game.plies.length} moves</h2>
                <GamePanel game={game} ply={ply} setPly={setPly} marked={marked} />
              </>
            )}

            {p.characters && (
              <>
                <h2 className="prod-h">Character rules</h2>
                <div className="rules">
                  {Object.entries(p.characters).map(([who, rules]) => (
                    <div key={who} className="rules-row">
                      <span className="rules-who">{who === 'brain' ? <Brain size={15} /> : <Hand size={15} />}</span>
                      {rules.map((r) => (
                        <span key={r} className="chip">
                          {r}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ShotPanel({ p, shot }: { p: Production; shot: Shot }) {
  const methods = [...new Set(shot.fixes.map((f) => p.fixes[f]?.method).filter((m): m is string => !!m))];
  return (
    <aside className="shot-panel">
      <div className="sp-head">
        <b>{shot.id}</b>
        <span className="muted">
          {fmtTime(shot.start)} – {fmtTime(shot.end)}
        </span>
        <div className="grow" />
        <span className={`chip on dec-${shot.decision}`}>
          <i className="dot" />
          {DECISION_LABEL[shot.decision]}
        </span>
      </div>
      <div className="sp-what">{shot.what}</div>
      {shot.fixes.length > 0 && (
        <div className="sp-row">
          {shot.fixes.map((f) => {
            const I = FIX_ICONS[f] ?? Flag;
            return (
              <span key={f} className="chip">
                <I size={13} />
                {p.fixes[f]?.label ?? f}
              </span>
            );
          })}
        </div>
      )}
      {methods.length > 0 && (
        <div className="sp-row">
          {methods.map((m) => {
            const I = METHOD_ICONS[m] ?? Box;
            return (
              <span key={m} className="chip method">
                <I size={13} />
                {p.methods[m] ?? m}
              </span>
            );
          })}
        </div>
      )}
      {shot.note && <div className="sp-note">{shot.note}</div>}
    </aside>
  );
}

function TestCard({ name, t }: { name: string; t: ProductionTest }) {
  const I = METHOD_ICONS[t.method] ?? Box;
  return (
    <div className="test-card">
      {t.video ? (
        <video src={fileUrl(name, t.video)} controls preload="metadata" loop muted playsInline />
      ) : t.image ? (
        <img src={fileUrl(name, t.image)} alt="" />
      ) : null}
      <div className="test-foot">
        <span className="test-id">{t.id}</span>
        <span className="test-title">{t.title}</span>
        <span className={`chip st-${t.status}`}>
          {t.status === 'pass' ? <CircleCheck size={13} /> : <Eye size={13} />}
          {STATUS_LABEL[t.status]}
        </span>
      </div>
      {t.stats && (
        <div className="test-meta">
          <I size={13} />
          {t.stats}
        </div>
      )}
    </div>
  );
}

function GamePanel(props: { game: GameStates; ply: number; setPly: (n: number) => void; marked: (n: number) => boolean }) {
  const { game, ply, setPly, marked } = props;
  const last = ply > 0 ? game.plies[ply - 1] : undefined;
  const rows: [GameStates['plies'][number], GameStates['plies'][number] | undefined][] = [];
  for (let i = 0; i < game.plies.length; i += 2) rows.push([game.plies[i], game.plies[i + 1]]);
  const max = game.plies.length;
  return (
    <div className="game">
      <div className="game-board">
        <MiniBoard fen={game.positions[ply]?.fen ?? game.positions[0].fen} from={last?.from} to={last?.to} />
        <div className="game-nav">
          <button type="button" className="ibtn" onClick={() => setPly(Math.max(0, ply - 1))} disabled={ply === 0} aria-label="Back">
            <ChevronLeft size={17} />
          </button>
          <span className="game-label">{last ? `${last.moveNumber}${last.color === 'w' ? '.' : '...'} ${last.san}` : 'Start'}</span>
          <button type="button" className="ibtn" onClick={() => setPly(Math.min(max, ply + 1))} disabled={ply === max} aria-label="Next">
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="moves">
        {rows.map(([w, b]) => (
          <div key={w.ply} className="mv-row">
            <span className="mv-n">{w.moveNumber}.</span>
            {[w, b].map((m, k) =>
              m ? (
                <button key={m.ply} type="button" className={`mv ${m.ply === ply ? 'sel' : ''} ${marked(m.ply) ? 'marked' : ''}`} onClick={() => setPly(m.ply)}>
                  {m.san}
                </button>
              ) : (
                <span key={`e${k}`} />
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function MiniBoard({ fen, from, to }: { fen: string; from?: string; to?: string }) {
  const squares = fenBoard(fen);
  const idx = (s?: string) => (s ? (8 - Number(s[1])) * 8 + (s.charCodeAt(0) - 97) : -1);
  const hi = new Set([idx(from), idx(to)]);
  return (
    <svg className="mini-board" viewBox="0 0 8 8" role="img" aria-label="Board">
      {squares.map((pc, i) => {
        const x = i % 8;
        const y = Math.floor(i / 8);
        return (
          <g key={i}>
            <rect x={x} y={y} width={1} height={1} className={hi.has(i) ? 'hi' : (x + y) % 2 ? 'dk' : 'lt'} />
            {pc && (
              <text x={x + 0.5} y={y + 0.56} dominantBaseline="central" className={pc === pc.toUpperCase() ? 'pw' : 'pb'}>
                {GLYPH[pc.toLowerCase()]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
