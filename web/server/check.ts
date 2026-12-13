// Looks at every drawn picture before it reaches a slide. Picture models still get bodies wrong
// (six fingers, fused hands, extra limbs, melted faces, stray letters); one bad hand makes a whole
// design look like cheap AI. A failed picture is drawn again with another seed.
import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['ok', 'problem'],
  properties: { ok: { type: 'boolean' }, problem: { type: 'string' } },
};

const INSTRUCTIONS = `You check one picture made by an image model before it is used in a professional design. Be strict: a viewer who spots one of these will call the whole design fake.
Fail it (ok false) for any of:
- a hand with more or fewer than five fingers, fused, twisted, melted or extra fingers, a thumb on the wrong side, a hand with no clear wrist
- extra, missing or impossibly bent arms, legs or heads; two bodies merged together
- a distorted, melted or asymmetric face, odd eyes or teeth
- prominent gibberish lettering (fake words on a sign, shirt or package that a viewer reads first) or a watermark. Small, blurred or background print in a real scene (market crates, distant signs, money) is fine, as in any real photo.
- objects that melt into each other or make no physical sense (a needle passing through a finger, floating limbs)
Count the fingers on every visible hand one by one before you decide. Fingers hidden behind an object are fine.
Clay or cartoon characters may have simple mitten hands or four fingers if the style clearly does that on purpose; still fail extra limbs, merged bodies and text.
If everything is fine: ok true, problem "". Otherwise ok false and problem = the defect in a few words.`;

export async function checkPicture(apiKey: string, image: string, what: string): Promise<{ ok: boolean; problem: string }> {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(image);
  if (!m) throw new Error('picture must be a data URL');
  const client = new Anthropic({ apiKey });
  const msg = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: INSTRUCTIONS,
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: m[1] as 'image/jpeg', data: m[2] } },
        { type: 'text', text: `The picture was meant to show: ${what.slice(0, 600)}` },
      ],
    }],
  } as never) as unknown as Anthropic.Beta.BetaMessage;
  if (msg.stop_reason === 'refusal') return { ok: false, problem: 'refused' };
  const text = msg.content.filter(b => b.type === 'text').map(b => (b as { text: string }).text).join('');
  const out = JSON.parse(text) as { ok: boolean; problem: string };
  return { ok: !!out.ok, problem: String(out.problem ?? '').slice(0, 200) };
}
