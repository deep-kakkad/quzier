import { AlignLeft, BarChart3, CheckCheck, Image, ListOrdered, SlidersHorizontal, ThumbsUp, Trophy, Type, type LucideIcon } from 'lucide-react';
import type { SlideType } from '../../shared/types';

export const SLIDE_ICONS: Record<SlideType, LucideIcon> = {
  mcq: BarChart3,
  ynm: ThumbsUp,
  scale: SlidersHorizontal,
  rank: ListOrdered,
  quiz: Trophy,
  tf: CheckCheck,
  type: Type,
  heading: AlignLeft,
  image: Image,
};
