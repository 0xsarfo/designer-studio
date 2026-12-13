// The design spec: everything the AI brain writes and the renderer draws.
// One spec renders to every format (carousel, poster, story, banner, print) and every file type.

/** How a generated picture is made. Each is a prompt recipe on the server. */
export const ART_LOOKS = ['clay', 'photo', 'flat', 'line', 'painterly', 'bwphoto', 'render3d'] as const;
export type ArtLook = (typeof ART_LOOKS)[number];
/** Looks that are drawn as real-looking photographs (the stricter cutout and photo styles apply). */
export const PHOTO_LIKE: ArtLook[] = ['photo', 'bwphoto'];

/** Picture on a slide. Generated pictures start with src '' and are filled in by the art queue. */
export type Art =
  | {
      kind: 'image';
      src: string;               // data URI once drawn ('' while waiting)
      look?: ArtLook;            // how the picture is made (clay character, photo, flat vector...)
      prompt?: string;           // what the picture shows (brain's words)
      cast?: string;             // id of a recurring character in deck.cast
      cutout?: boolean;          // background removed, sits on the slide colour
      frame?: boolean;           // shown as a framed rectangle photo
      status?: 'waiting' | 'drawing' | 'done' | 'failed';
      seed?: number;
      raw?: string;              // the picture as drawn, before the cutout (lets a cutout be redone for free)
      cutv?: number;             // version of the cutout method that made src
    }
  | { kind: 'upload'; photo: string; frame?: boolean; prompt?: string } // one of the person's own photos (deck.photos id)
  | { kind: 'svg'; svg: string; prompt?: string }  // older decks: flat art drawn in code
  | { kind: 'none'; prompt?: string };

export type SlideLayout =
  | 'hook'      // headline top, short line, art fills the rest (Clean: dark cover slide)
  | 'statement' // headline + paragraph + picture under it
  | 'split'     // text on a light panel at the top, picture fills the bottom half
  | 'profile'   // a name, what they are known for, a portrait
  | 'number'    // a giant figure, a word under it, art beside or below
  | 'list'      // headline + a card with lines (+ a result line)
  | 'closer'    // big headline + call to action
  | 'poster';   // single poster / flyer: headline, art, details, call to action

export interface Slide {
  layout: SlideLayout;
  bg: string;              // background colour, e.g. #F7C600
  ink?: string;            // text colour; picked from the background when left out
  headline: string;        // '\n' forces a line break; *word* is highlighted
  sub?: string;            // short supporting text
  figure?: string;         // 'number' layout: '36'
  figureWord?: string;     // 'number' layout: 'hours'
  fill?: 'bottom' | 'top' | 'behind' | 'cutout'; // photo slides: text low, text high, giant type behind the person, person cut out on a flat colour
  lines?: string[];        // 'list' layout
  result?: string;         // 'list' layout, under the rule
  details?: string[];      // 'poster' layout: date, place, price ...
  cta?: string;            // call to action
  art?: Art;
  widget?: Widget;         // a graphic drawn in code (receipt, phone screen, checklist...)
}

/** Graphics drawn in code: sharp at any size, no picture needed. */
export const WIDGETS = ['receipt', 'phone', 'checklist', 'calendar', 'stat', 'bars', 'bubble', 'swatches', 'prices', 'steps', 'compare'] as const;
export interface Widget {
  kind: (typeof WIDGETS)[number];
  title?: string;
  items: { label: string; value?: string }[];
}

/**
 * A design concept: the designer's choices that make a look. Any combination is valid, so one renderer
 * draws thousands of looks (Loud and Clean are two ready-made concepts).
 */
export interface Concept {
  name: string;            // e.g. "Protest poster"
  display: string;         // TYPE id for headlines
  body: string;            // BODY_TYPE id
  upper: boolean;          // headlines in capitals
  ink: string;             // main text colour ('' = black or white, whichever reads)
  accent: string;          // highlight colour
  paper: string;           // cards, frames, panels
  highlight: 'marker' | 'color' | 'underline' | 'none';
  align: 'left' | 'center';
  picture: 'cutout' | 'framed' | 'polaroid' | 'rounded' | 'bleed' | 'circle';
  ornament: 'none' | 'arrow' | 'label' | 'wall' | 'grid' | 'tape';
  footer: 'handle' | 'brand' | 'none';
  art: ArtLook;            // default picture look
}

export interface Brand {
  name: string;
  handle?: string;  // @crumbhouse.ng
  site?: string;    // crumbhouse.ng
  logo?: string;    // data URI
  accent?: string;  // highlight colour (Clean look)
  palette?: string[];
}

/** A recurring character: drawn once as a reference, then reused so it looks the same on every slide. */
export interface CastMember { id: string; look: string; ref?: string }

/** A photo the person uploaded (data URI, already resized). */
export interface Photo { id: string; name: string; src: string; thumb?: string; mood?: boolean; cut?: string; box?: { x: number; y: number; w: number; h: number }; person?: boolean } // mood: a look to follow, never placed on a slide

export interface Deck {
  id?: string;
  title: string;
  style: string;      // style id: 'loud' | 'clean' | 'concept'
  concept?: Concept;  // used when style is 'concept'
  brand: Brand;
  slides: Slide[];
  cast?: CastMember[];
  mood?: string;      // the look taken from the person's mood pictures (light, colour, grain, framing), in words
  photoStyle?: string; // photo preset id (see PHOTO_STYLES)
  photos?: Photo[];
}

export interface Format {
  id: string;
  label: string;
  width: number;
  height: number;
  note: string;
}

/** Photo looks for generated photos. The words live on the server; these are the choices. */
export const PHOTO_STYLES = [
  { id: 'editorial', label: 'Editorial' },
  { id: 'street', label: 'Street / documentary' },
  { id: 'studio', label: 'Studio portrait' },
  { id: 'film', label: 'Warm film' },
  { id: 'phone', label: 'Phone camera' },
] as const;
