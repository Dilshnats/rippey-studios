// Contracts for future AI generation providers. No provider is connected yet:
// the studio shows these tools as "not connected" until one is registered.
import type { ID, Scene, Keyframe, ProjectDoc } from '@/model/types';

export type AiCapability =
  | 'inbetween'
  | 'consistency'
  | 'movement'
  | 'expression'
  | 'camera'
  | 'background'
  | 'lighting'
  | 'transition'
  | 'style'
  | 'frameFix';

/** Exactly what the AI may touch. Everything outside the scope must be left alone. */
export interface GenerationScope {
  projectId: ID;
  /** Inclusive frame range; undefined = the current frame only. */
  frames: { start: number; end: number };
  /** Objects the request targets; empty = whole frame. */
  objectIds: ID[];
  layerIds: ID[];
}

export interface CharacterBrief {
  id: ID;
  name: string;
  description: string;
  rules: string[];
  palette: { name: string; hex: string }[];
  /** Asset ids of reference pictures the provider may upload. */
  referenceAssetIds: ID[];
}

export interface GenerationContext {
  canvas: { width: number; height: number; fps: number };
  /** Keyframes of the targeted objects, so in-betweens can follow the user's poses. */
  keyframes: { objectId: ID; name: string; keys: Keyframe[] }[];
  characters: CharacterBrief[];
  /** Saved Academy notes the user chose to share with the assistant. */
  knowledge: string[];
}

export interface GenerationRequest {
  capability: AiCapability;
  prompt: string;
  scope: GenerationScope;
  context: GenerationContext;
  /** Always true: results are added as new layers/versions, originals are never overwritten. */
  preserveOriginal: true;
  /** Version saved right before the request, so the user can roll back. */
  baseVersionId?: ID;
}

/** A generated frame image to place at a given frame (on a new layer). */
export interface GeneratedFrame {
  frame: number;
  image: Blob;
  /** Optional placement; defaults to filling the canvas. */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export interface GenerationResult {
  frames: GeneratedFrame[];
  label: string;
}

export interface GenerationProgress {
  fraction: number;
  message?: string;
}

export interface GenerationProvider {
  id: string;
  name: string;
  capabilities: AiCapability[];
  /** True once the user has connected the provider (key, account...). */
  isReady(): boolean;
  generate(req: GenerationRequest, opts: { signal?: AbortSignal; onProgress?: (p: GenerationProgress) => void }): Promise<GenerationResult>;
}

export const CAPABILITY_INFO: Record<AiCapability, { label: string; icon: string; tip: string }> = {
  inbetween: { label: 'In-betweens', icon: 'Spline', tip: 'Fill frames between your keyframes or sketches' },
  consistency: { label: 'Consistency', icon: 'ScanFace', tip: 'Keep characters on-model using their rules' },
  movement: { label: 'Movement', icon: 'Move', tip: 'Refine motion of the selected object' },
  expression: { label: 'Expressions', icon: 'FaceSlightlySmiling', tip: 'Change a face in the selected frames' },
  camera: { label: 'Camera', icon: 'Video', tip: 'Camera angle or move for the range' },
  background: { label: 'Background', icon: 'Mountain', tip: 'Generate or extend the background' },
  lighting: { label: 'Lighting', icon: 'Sun', tip: 'Relight the selected frames' },
  transition: { label: 'Transition', icon: 'Blend', tip: 'Make a transition between two scenes' },
  style: { label: 'Style', icon: 'Palette', tip: 'Restyle the range' },
  frameFix: { label: 'Fix frames', icon: 'Bandage', tip: 'Correct only the selected frames' },
};

export type { Scene, ProjectDoc };
