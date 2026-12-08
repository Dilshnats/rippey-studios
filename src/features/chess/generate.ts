// Makes a chess edit project: draws the art, saves it as assets, builds the
// animated scene, renders the beat and move sounds, and saves the project.
import { uid, round } from '@/lib/id';
import { canvasToBlob } from '@/lib/media';
import { newProject } from '@/model/defaults';
import type { AssetFolder, AudioClip, ProjectDoc } from '@/model/types';
import { addAsset, put, saveProject } from '@/storage/repo';
import { drawChessArt } from './art';
import { buildChessScene, type ArtMap } from './build';
import { BOOK_PUZZLES, CHESS_GAMES } from './games';
import { combinedPeak, editSeconds, renderMusic, renderSfx, wavBlob } from './music';
import { planEdit } from './plan';

export interface ChessEditOptions {
  gameIds: string[];
  /** Open with this book puzzle (BOOK_PUZZLES) and answer it at the end. */
  puzzleNo?: number;
  name?: string;
  onStep?: (label: string, fraction: number) => void;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

export async function generateChessEdit(o: ChessEditOptions): Promise<string> {
  const step = async (label: string, f: number) => {
    o.onStep?.(label, f);
    await tick();
  };
  const puzzle = o.puzzleNo === undefined ? undefined : BOOK_PUZZLES.find((p) => p.no === o.puzzleNo);
  if (o.puzzleNo !== undefined && !puzzle) throw new Error(`No book puzzle ${o.puzzleNo}`);
  const plan = planEdit(
    CHESS_GAMES.filter((g) => o.gameIds.includes(g.id)),
    puzzle,
  );

  await step('Drawing the board and pieces', 0.03);
  const art = await drawChessArt(plan);
  const folder: AssetFolder = { id: uid('fd'), name: `Chess edit ${new Date().toLocaleString()}`, createdAt: Date.now() };
  await put('folders', folder);
  const map: ArtMap = {};
  for (let i = 0; i < art.length; i++) {
    const a = art[i];
    if (i % 6 === 0) await step('Saving the pictures', 0.08 + 0.4 * (i / art.length));
    const blob = await canvasToBlob(a.canvas, 'image/png');
    const asset = await addAsset(blob, `${a.key}.png`, { category: a.category, folderId: folder.id, tags: ['chess-edit'], name: a.name });
    map[a.key] = { id: asset.id, w: a.canvas.width, h: a.canvas.height };
  }

  await step('Animating the moves', 0.5);
  const { scene, sfx } = buildChessScene(plan, map);

  await step('Making the beat', 0.56);
  const seconds = editSeconds(plan);
  const music = renderMusic(plan);
  await step('Making the move sounds', 0.78);
  const fx = renderSfx(sfx, plan.fps, seconds);
  let vm = 1;
  let vf = 0.85;
  const peak = combinedPeak(music, vm, fx, vf);
  if (peak > 0.97) {
    vm *= 0.97 / peak;
    vf *= 0.97 / peak;
  }

  await step('Saving the sound', 0.88);
  const tags = ['chess-edit'];
  const beat = await addAsset(wavBlob(music), 'chess-phonk-beat.wav', { category: 'music', folderId: folder.id, tags, name: 'Chess phonk beat (original)' });
  const sounds = await addAsset(wavBlob(fx), 'chess-move-sounds.wav', { category: 'sfx', folderId: folder.id, tags, name: 'Chess move sounds' });
  const clip = (assetId: string, name: string, volume: number): AudioClip => ({
    id: uid('au'),
    assetId,
    name,
    startFrame: 0,
    offset: 0,
    duration: round(seconds, 3),
    volume: round(volume, 3),
  });
  scene.audio = [clip(beat.id, 'Phonk beat', vm), clip(sounds.id, 'Move sounds', vf)];

  const games = plan.games.filter((g) => !g.def.answer);
  const base = games.length > 1 ? `Chess edit: ${games.length} sacrifices` : games.length ? `Chess edit: ${games[0].def.title}` : 'Chess puzzle';
  const doc: ProjectDoc = {
    ...newProject({
      name: o.name ?? (puzzle ? `${base} + book puzzle ${puzzle.no}` : base),
      width: scene.width,
      height: scene.height,
      fps: scene.fps,
      seconds,
      preset: 'tiktok',
      tags: puzzle ? ['ad', 'chess', 'book'] : ['ad', 'chess'],
    }),
    ...scene,
  };
  await saveProject(doc);
  await step('Done', 1);
  return doc.id;
}
