import { uid } from '@/lib/id';
import type {
  AnimProp,
  CameraObject,
  DrawingObject,
  ImageObject,
  Layer,
  ProjectDoc,
  Scene,
  ShapeKind,
  ShapeObject,
  StoryboardPanel,
  Transform,
} from './types';

export interface SizePreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const SIZE_PRESETS: SizePreset[] = [
  { id: '16x9', label: '16:9 HD', width: 1920, height: 1080 },
  { id: '9x16', label: '9:16 Vertical', width: 1080, height: 1920 },
  { id: '1x1', label: '1:1 Square', width: 1080, height: 1080 },
  { id: '4x5', label: '4:5 Portrait', width: 1080, height: 1350 },
  { id: '2x3', label: '2:3 Pin', width: 1000, height: 1500 },
  { id: '4x3', label: '4:3 Classic', width: 1440, height: 1080 },
  { id: '720p', label: '16:9 720p', width: 1280, height: 720 },
];

export const FPS_OPTIONS = [12, 24, 25, 30, 60];

export interface MarketingPreset {
  id: string;
  label: string;
  icon: string;
  color: string;
  width: number;
  height: number;
  fps: number;
  seconds: number;
}

export const MARKETING_PRESETS: MarketingPreset[] = [
  { id: 'tiktok', label: 'TikTok', icon: 'ListMusic', color: '#25F4EE', width: 1080, height: 1920, fps: 30, seconds: 15 },
  { id: 'reels', label: 'Instagram Reels', icon: 'Camera', color: '#E1306C', width: 1080, height: 1920, fps: 30, seconds: 15 },
  { id: 'shorts', label: 'YouTube Shorts', icon: 'MonitorPlay', color: '#FF3B30', width: 1080, height: 1920, fps: 30, seconds: 30 },
  { id: 'pinterest', label: 'Pinterest video', icon: 'Pin', color: '#E60023', width: 1000, height: 1500, fps: 30, seconds: 15 },
  { id: 'product', label: 'Product ad', icon: 'ShoppingBag', color: '#FFC93D', width: 1080, height: 1080, fps: 30, seconds: 15 },
  { id: 'mascot', label: 'Mascot intro', icon: 'FaceSlightlySmiling', color: '#FF5C9E', width: 1080, height: 1920, fps: 24, seconds: 10 },
  { id: 'commercial', label: 'Commercial', icon: 'Tv', color: '#5AAEFF', width: 1920, height: 1080, fps: 24, seconds: 30 },
  { id: 'brand', label: 'Brand story', icon: 'BookHeart', color: '#A98BFF', width: 1920, height: 1080, fps: 24, seconds: 60 },
];

export function identityTransform(x = 0, y = 0): Transform {
  return { x, y, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1 };
}

export function newLayer(name: string): Layer {
  return { id: uid('ly'), name, visible: true, locked: false, objects: [] };
}

export function newScene(width: number, height: number, fps: number, durationFrames: number): Scene {
  return {
    width,
    height,
    fps,
    durationFrames,
    background: '#ffffff',
    layers: [newLayer('Background'), newLayer('Layer 1')],
    markers: [],
  };
}

export function newProject(opts: {
  name: string;
  width: number;
  height: number;
  fps: number;
  seconds: number;
  preset?: string;
  tags?: string[];
}): ProjectDoc {
  const now = Date.now();
  return {
    ...newScene(opts.width, opts.height, opts.fps, Math.max(1, Math.round(opts.seconds * opts.fps))),
    id: uid('pj'),
    name: opts.name,
    createdAt: now,
    updatedAt: now,
    tags: opts.tags ?? [],
    preset: opts.preset,
    characterIds: [],
  };
}

export function newShape(kind: ShapeKind, x: number, y: number, w: number, h: number, fill: string, stroke: string): ShapeObject {
  const names: Record<ShapeKind, string> = { rect: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', line: 'Line' };
  return {
    id: uid('ob'),
    type: 'shape',
    name: names[kind],
    shape: kind,
    width: Math.max(1, w),
    height: Math.max(1, h),
    transform: identityTransform(x, y),
    keyframes: [],
    fill: kind === 'line' ? null : fill,
    stroke: kind === 'line' ? stroke : null,
    strokeWidth: kind === 'line' ? 6 : 0,
  };
}

export function newImageObject(assetId: string, name: string, w: number, h: number, x: number, y: number, scale = 1): ImageObject {
  return {
    id: uid('ob'),
    type: 'image',
    name,
    assetId,
    width: w,
    height: h,
    transform: { ...identityTransform(x, y), scaleX: scale, scaleY: scale },
    keyframes: [],
  };
}

/** A camera framing the whole scene (no zoom). */
export function newCamera(sceneW: number, sceneH: number): CameraObject {
  return {
    id: uid('ob'),
    type: 'camera',
    name: 'Camera',
    width: sceneW,
    height: sceneH,
    transform: identityTransform(sceneW / 2, sceneH / 2),
    keyframes: [],
  };
}

export function newDrawing(sceneW: number, sceneH: number): DrawingObject {
  return {
    id: uid('ob'),
    type: 'drawing',
    name: 'Drawing',
    width: sceneW,
    height: sceneH,
    transform: identityTransform(sceneW / 2, sceneH / 2),
    keyframes: [],
    strokes: [],
  };
}

export function newPanel(width: number, height: number): StoryboardPanel {
  const scene = newScene(width, height, 24, 48);
  scene.layers = [newLayer('Photo'), newLayer('Sketch')];
  return {
    id: uid('pn'),
    duration: 2,
    shot: 'wide',
    camera: 'static',
    transition: 'cut',
    dialogue: '',
    notes: '',
    scene,
  };
}

/** Fit an image of w x h inside the scene at `fraction` of its size; returns the uniform scale. */
export function fitScale(w: number, h: number, sceneW: number, sceneH: number, fraction = 0.8): number {
  return Math.min(1, (sceneW * fraction) / w, (sceneH * fraction) / h);
}

export const SHOT_LABELS: Record<string, string> = {
  wide: 'Wide',
  medium: 'Medium',
  close: 'Close-up',
  'extreme-close': 'Extreme CU',
  'over-shoulder': 'Over shoulder',
  pov: 'POV',
  insert: 'Insert',
};

export const CAMERA_LABELS: Record<string, string> = {
  static: 'Static',
  'pan-left': 'Pan left',
  'pan-right': 'Pan right',
  'tilt-up': 'Tilt up',
  'tilt-down': 'Tilt down',
  'zoom-in': 'Zoom in',
  'zoom-out': 'Zoom out',
  shake: 'Shake',
};

export const EASING_LABELS: Record<string, string> = {
  linear: 'Linear',
  easeIn: 'Ease in',
  easeOut: 'Ease out',
  easeInOut: 'Ease in-out',
  hold: 'Hold',
};

/** Names shown for each keyable property group. Scale is called "Size" in the interface. */
export const PROP_LABELS: Record<AnimProp, string> = {
  position: 'Position',
  rotation: 'Rotation',
  scale: 'Size',
  opacity: 'Opacity',
};

export const CATEGORY_LABELS: Record<string, string> = {
  characters: 'Characters',
  backgrounds: 'Backgrounds',
  props: 'Props',
  objects: 'Objects',
  textures: 'Textures',
  sfx: 'Sound effects',
  music: 'Music',
  images: 'Images',
  clips: 'Animation clips',
};
