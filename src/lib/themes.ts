import type { ThemeId } from '../../shared/types';

/** Theme metadata for pickers and thumbnails. The actual tokens live in index.css under [data-slide-theme]. */
export interface ThemeMeta {
  id: ThemeId;
  name: string;
  blurb: string;
  dark: boolean;
  /** Colours for miniature previews (match the CSS tokens). */
  preview: { bg: string; surface: string; ink: string; accent: string; options: string[]; serif?: boolean };
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'paper',
    name: 'Paper',
    blurb: 'Clean, bright, no distractions',
    dark: false,
    preview: { bg: '#f5f5f7', surface: '#ffffff', ink: '#1d1d1f', accent: '#2563eb', options: ['#3a6ff7', '#e8833a', '#1f9e89', '#d9486d'] },
  },
  {
    id: 'editorial',
    name: 'Editorial',
    blurb: 'Cream paper and a serif headline',
    dark: false,
    preview: { bg: '#f3eee4', surface: '#fffdf8', ink: '#1a1714', accent: '#c8321f', options: ['#c8321f', '#1f5f8b', '#2e7d4f', '#b8860b'], serif: true },
  },
  {
    id: 'sorbet',
    name: 'Sorbet',
    blurb: 'Soft gradient, playful colours',
    dark: false,
    preview: { bg: 'linear-gradient(135deg,#ffe4d1,#e9ddfb)', surface: '#ffffff', ink: '#2b1d2e', accent: '#f0566b', options: ['#f0566b', '#ff9f43', '#2ec27e', '#3b82f6'] },
  },
  {
    id: 'chalk',
    name: 'Chalk',
    blurb: 'Green board, chalk-white type',
    dark: true,
    preview: { bg: '#243631', surface: '#2e443e', ink: '#f3f1e7', accent: '#f7d774', options: ['#f7d774', '#8fd3c7', '#f4a6a6', '#a8c5f4'] },
  },
  {
    id: 'midnight',
    name: 'Midnight',
    blurb: 'Near-black with a violet glow',
    dark: true,
    preview: { bg: 'radial-gradient(circle at 20% 10%,#2a2150,#0b0b12 55%)', surface: '#17172200', ink: '#f2f2f7', accent: '#8b7cf6', options: ['#8b7cf6', '#f59e0b', '#34d399', '#f472b6'] },
  },
  {
    id: 'ocean',
    name: 'Ocean',
    blurb: 'Deep blue to teal',
    dark: true,
    preview: { bg: 'linear-gradient(160deg,#052b4a,#0a6a7a)', surface: '#0f4d68', ink: '#eaf6fb', accent: '#2dd4bf', options: ['#2dd4bf', '#fbbf24', '#f472b6', '#93c5fd'] },
  },
];

export const themeMeta = (id: ThemeId | undefined) => THEMES.find((t) => t.id === id) ?? THEMES[0];
