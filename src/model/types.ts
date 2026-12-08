// Core data model for Rippey Studios.
// Everything here is plain JSON (no class instances) so it can be stored in
// IndexedDB today and synced to cloud storage later without changes.

export type ID = string;

/** Animatable properties of an object. Position is the object's centre, in project pixels. */
export interface Transform {
  x: number;
  y: number;
  /** Degrees, clockwise. Not wrapped, so 0 -> 360 spins once. */
  rotation: number;
  scaleX: number;
  scaleY: number;
  /** 0..1 */
  opacity: number;
}

export const TRANSFORM_KEYS = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'] as const;
export type TransformKey = (typeof TRANSFORM_KEYS)[number];

export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold';

/** Property groups that can be keyed on their own timing. */
export const ANIM_PROPS = ['position', 'rotation', 'scale', 'opacity'] as const;
export type AnimProp = (typeof ANIM_PROPS)[number];

export const PROP_FIELDS: Record<AnimProp, readonly TransformKey[]> = {
  position: ['x', 'y'],
  rotation: ['rotation'],
  scale: ['scaleX', 'scaleY'],
  opacity: ['opacity'],
};

/**
 * A keyframe at one frame. `easing` shapes the segment that starts here.
 * `props` lists the property groups this key sets; when it is missing the key
 * sets all of them (keys saved before per-property keys existed look like this).
 * Values of groups not listed are ignored by interpolation.
 */
export interface Keyframe extends Transform {
  id: ID;
  frame: number;
  easing: Easing;
  props?: AnimProp[];
  /** Per-group easing that overrides `easing`. */
  eases?: Partial<Record<AnimProp, Easing>>;
}

interface ObjectBase {
  id: ID;
  name: string;
  /** Untransformed size of the object's content box. */
  width: number;
  height: number;
  /** Values for every property group that has no keyframes. */
  transform: Transform;
  /** Sorted by frame, unique frames. */
  keyframes: Keyframe[];
  /** First and last frame the object is visible (inclusive). Undefined = whole timeline. */
  inFrame?: number;
  outFrame?: number;
  /** Character this object came from, so AI requests can attach its rules. */
  characterId?: ID;
  /** How it mixes with what is drawn below it. Missing = normal. */
  blend?: BlendMode;
}

export type BlendMode = 'normal' | 'add' | 'screen' | 'multiply' | 'overlay' | 'color' | 'saturation';

export interface ImageObject extends ObjectBase {
  type: 'image';
  assetId: ID;
}

export type ShapeKind = 'rect' | 'ellipse' | 'triangle' | 'line';

export interface ShapeObject extends ObjectBase {
  type: 'shape';
  shape: ShapeKind;
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  /** For lines: endpoints in local (top-left origin) coordinates. */
  line?: [number, number, number, number];
}

export type StrokeTool = 'pencil' | 'brush' | 'eraser';

export interface Stroke {
  id: ID;
  tool: StrokeTool;
  color: string;
  size: number;
  /** Flat list of x, y, pressure triples in the drawing's local coordinates (top-left origin). */
  points: number[];
}

export interface DrawingObject extends ObjectBase {
  type: 'drawing';
  strokes: Stroke[];
}

/**
 * The scene camera. Its box is what the video shows: move it to pan, make it
 * smaller to zoom in, rotate it to tilt. It is never drawn itself.
 */
export interface CameraObject extends ObjectBase {
  type: 'camera';
}

export type SceneObject = ImageObject | ShapeObject | DrawingObject | CameraObject;
export type SceneObjectType = SceneObject['type'];

export interface Layer {
  id: ID;
  name: string;
  visible: boolean;
  locked: boolean;
  /** Screen layers stay still when the camera moves (titles, captions, flashes). */
  screen?: boolean;
  /** Bottom to top (render order). */
  objects: SceneObject[];
}

export interface Marker {
  id: ID;
  frame: number;
  label: string;
}

/** A sound placed on the timeline. */
export interface AudioClip {
  id: ID;
  assetId: ID;
  name: string;
  /** Frame where it starts playing. */
  startFrame: number;
  /** Seconds skipped at the start of the sound. */
  offset: number;
  /** Seconds played. */
  duration: number;
  /** 0..1 */
  volume: number;
  muted?: boolean;
}

/** The editable content shared by projects and storyboard panels. */
export interface Scene {
  width: number;
  height: number;
  fps: number;
  /** Total length in frames. */
  durationFrames: number;
  background: string;
  /** Bottom to top (render order). */
  layers: Layer[];
  markers: Marker[];
  /** Music and sound effects. */
  audio?: AudioClip[];
}

export interface ProjectDoc extends Scene {
  id: ID;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Small data-URL preview. */
  thumbnail?: string;
  /** When true the thumbnail was set by hand and is not replaced automatically. */
  customThumbnail?: boolean;
  tags: string[];
  /** Marketing / size preset id the project was created from. */
  preset?: string;
  characterIds: ID[];
  storyboardId?: ID;
}

/** Light copy of a project for lists. */
export type ProjectMeta = Pick<
  ProjectDoc,
  | 'id'
  | 'name'
  | 'width'
  | 'height'
  | 'fps'
  | 'durationFrames'
  | 'createdAt'
  | 'updatedAt'
  | 'thumbnail'
  | 'customThumbnail'
  | 'tags'
  | 'preset'
>;

export interface ProjectVersion {
  id: ID;
  projectId: ID;
  label: string;
  createdAt: number;
  thumbnail?: string;
  doc: ProjectDoc;
}

// ---------- Assets ----------

export const ASSET_CATEGORIES = [
  'characters',
  'backgrounds',
  'props',
  'objects',
  'textures',
  'sfx',
  'music',
  'images',
  'clips',
] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export type AssetKind = 'image' | 'audio' | 'video' | 'other';

export interface Asset {
  id: ID;
  name: string;
  category: AssetCategory;
  kind: AssetKind;
  mime: string;
  size: number;
  width?: number;
  height?: number;
  /** Seconds, for audio and video. */
  duration?: number;
  thumbnail?: string;
  folderId: ID | null;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface AssetFolder {
  id: ID;
  name: string;
  createdAt: number;
}

// ---------- Characters ----------

export interface LabeledImage {
  id: ID;
  assetId: ID;
  label: string;
}

export interface PaletteColor {
  id: ID;
  name: string;
  hex: string;
}

export interface DesignRule {
  id: ID;
  text: string;
}

export interface Character {
  id: ID;
  name: string;
  description: string;
  /** Main picture used for cards and when added to a scene. */
  coverAssetId?: ID;
  references: LabeledImage[];
  views: { front?: ID; side?: ID; back?: ID };
  expressions: LabeledImage[];
  poses: LabeledImage[];
  styles: LabeledImage[];
  animationRefs: LabeledImage[];
  palette: PaletteColor[];
  rules: DesignRule[];
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

// ---------- Storyboards ----------

export type ShotType = 'wide' | 'medium' | 'close' | 'extreme-close' | 'over-shoulder' | 'pov' | 'insert';
export type CameraMove =
  | 'static'
  | 'pan-left'
  | 'pan-right'
  | 'tilt-up'
  | 'tilt-down'
  | 'zoom-in'
  | 'zoom-out'
  | 'shake';
export type Transition = 'cut' | 'fade' | 'dissolve';

export interface StoryboardPanel {
  id: ID;
  /** Seconds. */
  duration: number;
  shot: ShotType;
  camera: CameraMove;
  transition: Transition;
  dialogue: string;
  notes: string;
  /** Drawing / photo / character refs for this panel; edited with the studio canvas. */
  scene: Scene;
  thumbnail?: string;
}

export interface Storyboard {
  id: ID;
  name: string;
  width: number;
  height: number;
  panels: StoryboardPanel[];
  projectId?: ID;
  createdAt: number;
  updatedAt: number;
  thumbnail?: string;
}

// ---------- Academy ----------

export type AcademyItemKind = 'note' | 'link' | 'image' | 'video';

export interface AcademyTopic {
  id: ID;
  title: string;
  icon: string;
  color: string;
  order: number;
  builtIn: boolean;
}

export interface AcademyItem {
  id: ID;
  topicId: ID;
  kind: AcademyItemKind;
  title: string;
  body: string;
  url?: string;
  assetId?: ID;
  done: boolean;
  tags: string[];
  createdAt: number;
}

// ---------- Marketing ----------

export type MarketingEntryKind = 'strategy' | 'principle' | 'result';

export interface MarketingEntry {
  id: ID;
  kind: MarketingEntryKind;
  title: string;
  body: string;
  platform?: string;
  projectId?: ID;
  /** Only for results. Kept as entered; nothing is estimated. */
  metrics?: { views?: number; likes?: number; shares?: number; clicks?: number; sales?: number };
  date: string;
  createdAt: number;
}
