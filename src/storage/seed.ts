// First-run starter content. Runs once per browser (tracked in settings).
import { uid } from '@/lib/id';
import { addAsset, getSetting, put, saveProject, setSetting, getBackend, notify } from './repo';
import type { AcademyItem, AcademyTopic, Character, MarketingEntry, ProjectDoc } from '@/model/types';
import { newProject, newShape } from '@/model/defaults';
import { sceneThumbnail } from '@/render/renderer';

const SEED_KEY = 'seed-v1';

export const ACADEMY_TOPICS: Omit<AcademyTopic, 'id'>[] = [
  { title: '12 principles', icon: 'Sparkles', color: '#ff5c9e', order: 0, builtIn: true },
  { title: 'Character movement', icon: 'PersonArmsSpread', color: '#f59e0b', order: 1, builtIn: true },
  { title: 'Walk & run cycles', icon: 'PersonRunning', color: '#34d399', order: 2, builtIn: true },
  { title: 'Timing & spacing', icon: 'Timer', color: '#60a5fa', order: 3, builtIn: true },
  { title: 'Storyboarding', icon: 'Clapperboard', color: '#a78bfa', order: 4, builtIn: true },
  { title: 'Cinematography', icon: 'Video', color: '#f472b6', order: 5, builtIn: true },
  { title: 'Camera movement', icon: 'Camera', color: '#22d3ee', order: 6, builtIn: true },
  { title: 'Lighting', icon: 'Sun', color: '#fbbf24', order: 7, builtIn: true },
  { title: 'Visual storytelling', icon: 'BookOpen', color: '#fb7185', order: 8, builtIn: true },
  { title: 'Color theory', icon: 'Palette', color: '#4ade80', order: 9, builtIn: true },
  { title: 'Ad & marketing psychology', icon: 'Megaphone', color: '#f97316', order: 10, builtIn: true },
];

const PRINCIPLES: [string, string][] = [
  ['Squash & stretch', 'Volume stays the same while the shape deforms.'],
  ['Anticipation', 'A small opposite move before the main action.'],
  ['Staging', 'One clear idea per shot.'],
  ['Straight ahead & pose to pose', 'Draw in order, or key poses first then fill in.'],
  ['Follow through & overlap', 'Parts keep moving and settle at different times.'],
  ['Slow in & slow out', 'More frames near the start and end of a move.'],
  ['Arcs', 'Natural motion travels on curved paths.'],
  ['Secondary action', 'A smaller action that supports the main one.'],
  ['Timing', 'Frame count sets weight, mood and speed.'],
  ['Exaggeration', 'Push poses past real life for clarity.'],
  ['Solid drawing', 'Forms feel 3D, with weight and balance.'],
  ['Appeal', 'A design the audience wants to watch.'],
];

const MARKETING_STARTERS: [string, string][] = [
  ['Hook in the first second', 'Movement or a question before anything else.'],
  ['One message per ad', 'One product, one benefit, one action.'],
  ['Show the product early', 'Within the first 3 seconds.'],
  ['End on a loop or a call to action', 'Last frame should flow back to the first or ask for the click.'],
];

async function seedOobie(): Promise<void> {
  let coverId: string | undefined;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}seed/oobie_profile.png`);
    if (res.ok) {
      const blob = await res.blob();
      const asset = await addAsset(blob, 'Oobie profile.png', { category: 'characters', tags: ['oobie', 'mascot'] });
      coverId = asset.id;
    }
  } catch {
    /* image is optional */
  }
  const now = Date.now();
  const oobie: Character = {
    id: uid('ch'),
    name: 'Oobie',
    description: 'Cozy Rippey mascot. A hand-shaped creature on a long arm.',
    coverAssetId: coverId,
    references: coverId ? [{ id: uid('li'), assetId: coverId, label: 'Profile picture (final)' }] : [],
    views: {},
    expressions: [],
    poses: [],
    styles: coverId ? [{ id: uid('li'), assetId: coverId, label: 'Cozy Rippey style' }] : [],
    animationRefs: [],
    palette: [
      { id: uid('pc'), name: 'Skin', hex: '#FDBA8C' },
      { id: uid('pc'), name: 'Shadow', hex: '#DE7C78' },
      { id: uid('pc'), name: 'Outline', hex: '#4A1A12' },
      { id: uid('pc'), name: 'Eye white', hex: '#FFF7F0' },
      { id: uid('pc'), name: 'Pupil', hex: '#3B1510' },
      { id: uid('pc'), name: 'Brand pink', hex: '#FAE6E9' },
    ],
    rules: [
      { id: uid('rl'), text: 'Three legs: two in front, one at the back' },
      { id: uid('rl'), text: 'Googly eyes with a blank stare' },
      { id: uid('rl'), text: 'No mouth, ever' },
      { id: uid('rl'), text: 'Long thick arm as the neck, ending in the hand' },
      { id: uid('rl'), text: 'Rounded feet, never flat pads' },
    ],
    tags: ['mascot'],
    createdAt: now,
    updatedAt: now,
  };
  await put('characters', oobie);
}

async function seedAcademy(): Promise<void> {
  const topics: AcademyTopic[] = ACADEMY_TOPICS.map((t) => ({ ...t, id: uid('at') }));
  await getBackend().putMany('academyTopics', topics);
  const now = Date.now();
  const items: AcademyItem[] = PRINCIPLES.map(([title, body], i) => ({
    id: uid('ai'),
    topicId: topics[0].id,
    kind: 'note',
    title: `${i + 1}. ${title}`,
    body,
    done: false,
    tags: [],
    createdAt: now + i,
  }));
  await getBackend().putMany('academyItems', items);
  notify('academyTopics');
  notify('academyItems');
}

async function seedMarketing(): Promise<void> {
  const now = Date.now();
  const entries: MarketingEntry[] = MARKETING_STARTERS.map(([title, body], i) => ({
    id: uid('mk'),
    kind: 'principle',
    title,
    body,
    date: new Date().toISOString().slice(0, 10),
    createdAt: now + i,
  }));
  await getBackend().putMany('marketing', entries);
  notify('marketing');
}

/** A tiny bouncing-ball scene that shows keyframes and easing. */
export function demoProject(): ProjectDoc {
  const p = newProject({ name: 'Bounce demo', width: 1920, height: 1080, fps: 24, seconds: 3 });
  p.background = '#fae6e9';
  const [bg, top] = p.layers;
  bg.objects.push({ ...newShape('rect', 960, 980, 1920, 200, '#4a1a12', '#000'), name: 'Floor' });
  const ball = { ...newShape('ellipse', 260, 300, 180, 180, '#ff5c9e', '#000'), name: 'Ball' };
  const k = (frame: number, x: number, y: number, sx = 1, sy = 1, rotation = 0) => ({
    id: uid('kf'),
    frame,
    easing: 'easeInOut' as const,
    x,
    y,
    rotation,
    scaleX: sx,
    scaleY: sy,
    opacity: 1,
  });
  ball.keyframes = [
    { ...k(0, 260, 300), easing: 'easeIn' },
    { ...k(18, 760, 790, 1.2, 0.8, 90), easing: 'easeOut' },
    { ...k(40, 1260, 420, 1, 1, 180), easing: 'easeIn' },
    k(60, 1660, 790, 1.2, 0.8, 270),
    k(71, 1700, 760, 1, 1, 300),
  ];
  top.objects.push(ball);
  return p;
}

let seeding: Promise<void> | null = null;

/** Safe to call more than once (React StrictMode runs effects twice in dev). */
export function seedIfNeeded(): Promise<void> {
  seeding ??= runSeed();
  return seeding;
}

async function runSeed(): Promise<void> {
  if (await getSetting(SEED_KEY, false)) return;
  await setSetting(SEED_KEY, true);
  await seedOobie();
  await seedAcademy();
  await seedMarketing();
  const demo = demoProject();
  try {
    demo.thumbnail = await sceneThumbnail(demo, 18);
  } catch {
    /* thumbnail optional */
  }
  await saveProject(demo);
}
