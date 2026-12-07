import { Droplet, Move, RotateCw, Scaling, type LucideIcon } from 'lucide-react';
import type { AnimProp } from '@/model/types';

/** Icon for each keyable property group (timeline rows and Properties key buttons). */
export const PROP_ICONS: Record<AnimProp, LucideIcon> = {
  position: Move,
  rotation: RotateCw,
  scale: Scaling,
  opacity: Droplet,
};
