import type { Deck } from './engine/spec';

// A made-up brand to show the engine before the AI brain is connected. Art is drawn in code (no image AI).
const cone = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 420">
<ellipse cx="200" cy="405" rx="120" ry="12" fill="#000" opacity=".18"/>
<g>${[[120,120],[170,96],[225,104],[272,128],[140,168],[196,150],[250,160],[300,176],[110,190],[168,206],[226,200],[282,214]]
  .map(([x, y], i) => `<g transform="translate(${x} ${y}) rotate(${(i * 37) % 60 - 30})"><rect x="-26" y="-22" width="52" height="44" rx="12" fill="${i % 3 ? '#C9601E' : '#E0892E'}"/><rect x="-20" y="-16" width="30" height="14" rx="7" fill="#F2B45A" opacity=".8"/><circle cx="12" cy="8" r="3" fill="#7A2E0E"/></g>`).join('')}</g>
<path d="M78 210 L322 210 L214 400 Q200 418 186 400 Z" fill="#F6E7C8" stroke="#141414" stroke-width="8" stroke-linejoin="round"/>
<path d="M120 246 L280 246 M146 292 L254 292 M172 338 L228 338" stroke="#141414" stroke-width="6" stroke-linecap="round" opacity=".25"/>
</svg>`;

const pepper = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 360">
<path d="M150 70 C150 40 170 22 196 18" stroke="#0B7A44" stroke-width="16" fill="none" stroke-linecap="round"/>
<path d="M92 92 Q150 58 208 92 Q226 104 214 120 Q150 100 86 120 Q74 104 92 92Z" fill="#0B7A44"/>
<path d="M86 116 C40 170 52 300 150 344 C248 300 260 170 214 116 Q150 96 86 116Z" fill="#D42A1F" stroke="#141414" stroke-width="8"/>
<path d="M112 150 C96 190 100 240 122 280" stroke="#FFB3AA" stroke-width="14" fill="none" stroke-linecap="round" opacity=".8"/>
<circle cx="128" cy="196" r="10" fill="#141414"/><circle cx="178" cy="196" r="10" fill="#141414"/>
<path d="M126 238 Q153 258 182 238" stroke="#141414" stroke-width="8" fill="none" stroke-linecap="round"/>
<path d="M112 172 L144 182 M196 172 L164 182" stroke="#141414" stroke-width="8" stroke-linecap="round"/>
</svg>`;

const clock = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320">
<circle cx="160" cy="166" r="132" fill="#000" opacity=".15"/>
<circle cx="160" cy="156" r="132" fill="#FFFFFF" stroke="#141414" stroke-width="12"/>
${Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6; return `<line x1="${160 + Math.sin(a) * 104}" y1="${156 - Math.cos(a) * 104}" x2="${160 + Math.sin(a) * 118}" y2="${156 - Math.cos(a) * 118}" stroke="#141414" stroke-width="${i % 3 ? 6 : 10}" stroke-linecap="round"/>`; }).join('')}
<line x1="160" y1="156" x2="160" y2="76" stroke="#141414" stroke-width="12" stroke-linecap="round"/>
<line x1="160" y1="156" x2="216" y2="190" stroke="#D42A1F" stroke-width="10" stroke-linecap="round"/>
<circle cx="160" cy="156" r="12" fill="#141414"/>
</svg>`;

export const SAMPLE: Deck = {
  title: 'Sample: a kelewele stand',
  style: 'loud',
  brand: { name: "Mama Esi's Kelewele", handle: '@mamaesi.kelewele', site: 'mamaesi.example' },
  slides: [
    { layout: 'hook', bg: '#F7C600', headline: 'Our kelewele has a waiting list.', sub: 'Osu people start queueing at 7 pm. Swipe for the evidence.', art: { kind: 'svg', svg: cone } },
    { layout: 'number', bg: '#FF7A00', figure: '12', figureWord: 'spices', headline: '', sub: 'Ginger, pepper, cloves and nine secrets Mama Esi will take to her grave.', art: { kind: 'svg', svg: pepper } },
    { layout: 'list', bg: '#3A6FD8', headline: 'The maths.', lines: ['Ripe plantain', '+ 12 spices', '+ hot palm oil', '+ one patient woman'], result: '= 1 cone, gone', sub: 'You pay for flavour, not filler.', art: { kind: 'svg', svg: pepper } },
    { layout: 'hook', bg: '#FF6FA8', headline: 'Grandma eats it for breakfast.', sub: 'Nobody asks questions. She is 81 and undefeated.', art: { kind: 'svg', svg: clock } },
    { layout: 'closer', bg: '#D42A1F', headline: 'Start with one cone.', sub: "Mama Esi's Kelewele. Osu, every night from 6.", cta: 'Order on WhatsApp' },
  ],
};
