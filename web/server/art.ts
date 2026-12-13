// Picture generation. Server side: the prompt recipe and the Cloudflare credentials never reach the browser.
// Backend: Cloudflare Workers AI, FLUX.2 [klein]. 10,000 free Neurons a day per account (about 50 pictures at
// 1280px on klein-4b), then about $0.002 a picture on the Workers paid plan.
// Dev: REST with the cf CLI's own login. Production (Worker): the same request through the AI binding.

export interface ArtRequest {
  look: 'clay' | 'photo' | 'flat' | 'line' | 'painterly' | 'bwphoto' | 'render3d';
  prompt: string;            // what the picture shows (from the brain)
  castLook?: string;         // the recurring character's description, when there is one
  ref?: string;              // data URI of the character's reference picture (keeps it the same across slides)
  cutout: boolean;           // drawn on white so the browser can lift it off
  width?: number; height?: number;
  quality?: 'fast' | 'best';
  seed?: number;
  style?: string;            // photo preset id
  mood?: string;             // the look from the person's mood pictures, in words
}

const MODELS = { fast: '@cf/black-forest-labs/flux-2-klein-4b', best: '@cf/black-forest-labs/flux-2-klein-9b' };

const CLAY = 'Cute 3D clay character, soft matte plasticine with faint fingerprint marks, rounded chunky shapes, expressive face with big readable eyes, claymation look, soft even studio lighting, high detail, crisp focus.';
// Illustrated looks: each is a recipe; the subject and the cast description come first.
const ILLUSTRATED: Record<string, string> = {
  clay: CLAY,
  flat: 'Flat vector illustration, bold simple geometric shapes, no outlines, a limited palette of 4 to 5 saturated colours, subtle flat shading, clean modern editorial illustration style, crisp edges.',
  line: 'Cartoon illustration with thick confident black outlines and flat bright fills, playful expressive characters, simple shapes, modern sticker-style comic look, crisp clean lines.',
  painterly: 'Rich digital painting, luxurious and cinematic, soft painterly brushwork with fine detail, glowing warm highlights, deep jewel-tone colours, elegant fashion-illustration feel.',
  render3d: 'Glossy 3D render of objects, soft studio lighting, smooth plastic and metal materials, gentle reflections, playful isometric-leaning composition, high detail, Blender/Octane quality.',
};
// Photo presets. All of them fight the "AI photo" look: real skin, real proportions, real places.
const REAL = 'Anatomically correct hands with exactly five fingers each, natural relaxed hand poses. Realistic skin texture with pores, real body proportions, real everyday places in West Africa unless stated otherwise, no plastic or airbrushed look, no glossy AI sheen, not a staged stock photo.';
const PHOTO_STYLES: Record<string, string> = {
  editorial: 'Editorial magazine photograph, natural light, considered composition, true-to-life colour, fine grain, full-frame camera with a 50mm lens.',
  street: 'Candid street documentary photograph, available light, slightly off-centre framing, a real environment with everyday clutter and life around the subject, 35mm lens, an unposed moment.',
  studio: 'Studio portrait photograph, soft key light with gentle fill, crisp detail on skin and fabric, natural retouching.',
  film: 'Warm 35mm film photograph, Kodak Portra colours, soft highlight roll-off, visible film grain, golden-hour light, sharp subject.',
  phone: 'Real smartphone photo as a customer would take it: natural light, slight wide-angle lens, everyday setting, true colours, unpolished but in focus.',
};
const WHITE = 'Correct anatomy, every hand with five fingers. Full body with generous margin on every side, isolated on a pure plain white #FFFFFF seamless background, nothing else in the frame, no floor line, no text, no letters, no logos. The subject has no white, cream or very pale grey clothing, fabric or props (use rich, saturated colours instead), so it stands out clearly from the white background.';
const NO_TEXT = 'Correct anatomy, every hand with five fingers. No text, no letters, no captions, no watermark, no logos.';
// Real people are never drawn from a name: only the person's own uploaded photos show real people.
const SAFE = 'Do not depict any real, identifiable public figure.';

// With a reference picture (drawn on white), the model tends to copy its blank white backdrop into a scene.
const SCENE = (r: ArtRequest) => r.ref
  ? 'Only the subject comes from image 0: do not keep its plain white studio background. The whole frame, edge to edge, is the full, detailed real scene described, with no blank, white or empty areas. '
  : '';

export function buildPrompt(r: ArtRequest) {
  const subject = r.prompt.trim().slice(0, 900);
  if (ILLUSTRATED[r.look]) {
    const kind = r.look === 'clay' ? 'clay character' : r.look === 'render3d' ? 'object or character' : 'character';
    const who = r.ref
      ? `The same ${kind} as in image 0: keep its exact design, colours, face, accessories and proportions, in the same art style. Now: ${subject}`
      : r.castLook ? `${r.castLook.trim().slice(0, 600)}. ${subject}` : subject;
    return [who, ILLUSTRATED[r.look], r.cutout ? WHITE : `${SCENE(r)}${NO_TEXT}`, SAFE].filter(Boolean).join(' ');
  }
  const subj = r.ref
    ? `The same person as in image 0: keep the exact face, skin tone, hair, build and clothing. Now: ${subject}`
    : r.castLook ? `${r.castLook.trim().slice(0, 600)}. ${subject}` : subject;
  const person = r.cutout
    ? 'Waist-up portrait of the subject: the body is cut off by the bottom edge of the frame, with clear space above the head and at the sides. Isolated on a pure plain white #FFFFFF seamless studio background, nothing else in the frame, no text, no logos. No white or very pale clothing, so the person stands out from the background.'
    : NO_TEXT;
  const look = r.look === 'bwphoto'
    ? 'Black and white documentary photograph, high contrast, deep blacks, visible grain, raw photojournalism feel, strong real moment.'
    : PHOTO_STYLES[r.style ?? ''] ?? PHOTO_STYLES.editorial;
  const mood = r.mood && !r.cutout ? `Mood and look to match: ${r.mood.trim().slice(0, 500)}` : '';
  return [subj, look, mood, REAL, r.cutout ? '' : SCENE(r), person, SAFE].filter(Boolean).join(' ');
}

export type FluxRunner = (model: string, form: FormData) => Promise<{ image: string }>;

/** Draws one picture and returns it as a JPEG data URI. */
export async function draw(r: ArtRequest, run: FluxRunner): Promise<{ src: string; model: string; ms: number }> {
  const quality = r.quality === 'best' ? 'best' : 'fast';
  const model = MODELS[quality];
  const clamp = (n: number | undefined, d: number) => Math.max(256, Math.min(1920, Math.round((n ?? d) / 16) * 16));
  const side = quality === 'best' ? 1536 : 1280;
  const form = new FormData();
  form.append('prompt', buildPrompt(r));
  form.append('width', String(clamp(r.width, side)));
  form.append('height', String(clamp(r.height, side)));
  if (r.seed !== undefined) form.append('seed', String(r.seed));
  if (r.ref) {
    const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(r.ref);
    if (m) form.append('input_image_0', new Blob([Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))], { type: m[1] }), 'ref');
  }
  const t = Date.now();
  const out = await run(model, form);
  if (!out?.image) throw new Error('The picture service returned nothing.');
  return { src: 'data:image/jpeg;base64,' + out.image, model, ms: Date.now() - t };
}

/** Dev runner: Cloudflare REST API with a token (the cf CLI login works too). */
export function restRunner(accountId: string, token: () => Promise<string>): FluxRunner {
  return async (model, form) => {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + (await token()) }, body: form,
    });
    const j = await res.json() as { success?: boolean; result?: { image: string }; errors?: { message: string }[] };
    if (!res.ok || !j.result) throw new Error(j.errors?.[0]?.message ?? `Picture service error ${res.status}`);
    return j.result;
  };
}
