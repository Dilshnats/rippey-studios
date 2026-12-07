// Icons that are stored by name in data (topics, presets, AI tools).
// Listed explicitly so the bundle only includes what we use.
import {
  Bandage,
  Blend,
  BookHeart,
  BookOpen,
  Camera,
  Clapperboard,
  FaceSlightlySmiling,
  Lightbulb,
  ListMusic,
  Megaphone,
  MonitorPlay,
  Mountain,
  Move,
  Palette,
  PersonArmsSpread,
  PersonRunning,
  Pin,
  ScanFace,
  ShoppingBag,
  Sparkles,
  Spline,
  Sun,
  Timer,
  Tv,
  Video,
  BookBookmark,
  type LucideIcon,
} from 'lucide-react';

export const ICONS: Record<string, LucideIcon> = {
  Bandage,
  Blend,
  BookHeart,
  BookOpen,
  BookBookmark,
  Camera,
  Clapperboard,
  FaceSlightlySmiling,
  Lightbulb,
  ListMusic,
  Megaphone,
  MonitorPlay,
  Mountain,
  Move,
  Palette,
  PersonArmsSpread,
  PersonRunning,
  Pin,
  ScanFace,
  ShoppingBag,
  Sparkles,
  Spline,
  Sun,
  Timer,
  Tv,
  Video,
};

export const TOPIC_ICON_CHOICES = ['BookBookmark', 'Sparkles', 'PersonRunning', 'Timer', 'Clapperboard', 'Video', 'Camera', 'Sun', 'BookOpen', 'Palette', 'Megaphone', 'Lightbulb'];

export function NamedIcon({ name, size = 16, color }: { name: string; size?: number; color?: string }) {
  const Icon = ICONS[name] ?? Sparkles;
  return <Icon size={size} color={color} />;
}
