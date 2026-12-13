import type { Format } from './spec';

// Every size is drawn from the same spec. Layouts scale from a 1080 wide base.
export const FORMATS: Format[] = [
  { id: 'portrait', label: 'Carousel / post 4:5', width: 1080, height: 1350, note: 'Instagram, LinkedIn, Facebook, X' },
  { id: 'tall', label: 'LinkedIn carousel 3:4', width: 1080, height: 1440, note: 'LinkedIn document carousels, Instagram' },
  { id: 'square', label: 'Square 1:1', width: 1080, height: 1080, note: 'Instagram, WhatsApp, Facebook' },
  { id: 'story', label: 'Story / Status 9:16', width: 1080, height: 1920, note: 'Instagram and WhatsApp Status, TikTok, Reels cover' },
  { id: 'landscape', label: 'Landscape 16:9', width: 1600, height: 900, note: 'X, YouTube thumbnail, website banner' },
  { id: 'a4', label: 'Print A4 (300 dpi)', width: 2480, height: 3508, note: 'Flyers and posters for print' },
];

export const formatById = (id: string) => FORMATS.find(f => f.id === id) ?? FORMATS[0];
