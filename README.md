# Designer Studio

Describe a post in plain words and get a finished social carousel, poster, flyer or WhatsApp Status graphic, in every size, as PNG, JPG, PDF and ZIP.

An LLM does the art direction. It invents a look for each brand (type pairing, palette, picture style, layout) and writes a design spec. A small TypeScript engine draws that spec as vector slides. Nothing is a template: one renderer combines any look with any layout.

There are two ways to use it:

- **Studio**: a chat web app (`web/`). You talk, it designs, you steer slide by slide and export.
- **Designer connector**: a remote MCP server (`web/server/mcp/`). Your own Claude does the design work and the server only draws. You can add it to claude.ai or Claude Code with a single URL.

## Credit

This project exists because of [publikphigor](https://x.com/publikphigor), who [gave away a free PDF guide](https://x.com/publikphigor/status/2131420187429654548) with the prompts and skills behind their carousels. Their carousels are why I started building the studio, and the `loud` style was studied from their public Flyer Carousel examples. No assets were copied. Go follow them.

## Sample: a fan carousel made with the studio

Six slides about Kweku Smoke's run on Ghana Apple Music. Each slide uses a different photo of him, cut out so giant type sits behind him, and carries a short line from fans on X.

| | | |
|---|---|---|
| ![slide 1](docs/samples/kweku-smoke-01.jpg) | ![slide 2](docs/samples/kweku-smoke-02.jpg) | ![slide 3](docs/samples/kweku-smoke-03.jpg) |
| ![slide 4](docs/samples/kweku-smoke-04.jpg) | ![slide 5](docs/samples/kweku-smoke-05.jpg) | ![slide 6](docs/samples/kweku-smoke-06.jpg) |

The photos of Kweku Smoke belong to him and his photographers. They are shown here as an example of fan work and are **not** covered by this repository's licence. If you are the rights holder and want them removed, open an issue.

## How it works

```
prompt ──► brain (LLM, JSON-schema output) ──► Deck spec
                                                  │
                         pictures: generate / photo / cutout
                                                  │
Deck spec ──► style plug-in ──► element tree ──► satori (SVG, text as outlines)
                                                  │
                     resvg-wasm (PNG) ─► canvas (JPG/WebP) ─► pdf-lib (PDF) ─► fflate (ZIP)
```

- **Spec** (`web/src/engine/spec.ts`): a deck is a list of slides, and each slide has a layout (hook, statement, split, profile, number, list, closer, poster), copy, an optional picture and an optional code-drawn graphic. One spec renders to every size in `formats.ts`: 4:5, 1:1, 9:16, 16:9 and A4 at 300 dpi.
- **Styles** (`web/src/engine/styles/`): plug-ins that turn a spec into an element tree.
  - `loud`: flat bold colour, clay characters, heavy display type.
  - `clean`: Swiss minimal, profile and split slides.
  - `concept`: one renderer for any look the brain invents. The look picks the type pairing, colours, highlight style, picture treatment, ornaments, alignment and footer.
- **Graphics drawn in code** (`widgets.ts`): receipts, phone screens, checklists, calendars, stats, bars, chat bubbles, swatches, price cards, steps and before/after comparisons. They stay sharp at any size and need no picture.
- **Text** (`fonts.ts`): text is measured with opentype.js and fitted to its box. satori turns it into outlines, so an SVG opens the same in Figma, Illustrator or a browser.
- **Brain** (`web/server/brain.ts`): a Claude call with a long cached system prompt (the design brief, the 9 story playbooks and the truth rules). Its output is constrained to the deck schema. The API key stays on the server.
- **Pictures** (`web/server/art.ts`, `web/src/art/`):
  - AI pictures come from FLUX.2 klein 4B on Cloudflare Workers AI, using the free daily allowance. Each of the 7 picture looks is a prompt recipe.
  - Recurring characters get one reference picture each, so they look the same on every slide.
  - Every generated picture is checked by a vision model for broken hands and stray text (`check.ts`), and drawn again if it fails.
  - When the free allowance runs out, Puter's user-pays models act as a backup.
- **Cutouts**:
  - In the browser: MediaPipe selfie segmenter, two passes for a finer edge (`src/art/person.ts`). A white-backdrop lift for drawn characters (`src/art/cutout.ts`).
  - On the server: MODNet in ONNX through onnxruntime-node and sharp (`server/mcp/cutout.ts`). Only the largest person is kept. A cut is used only when it's clean: one person, crisp edge, a person's shape. Otherwise the whole photo is shown.

## Run the studio locally

```bash
cd web
npm install
cp ../.dev.vars.example ../.dev.vars   # then fill in your own keys
npx vite --port 5199
```

Keys (all yours, never committed; `.dev.vars` is gitignored):

| Name | What for |
|---|---|
| `ANTHROPIC_API_KEY` | the brain and the picture check |
| `CF_ACCOUNT_ID`, `CF_API_TOKEN` | Cloudflare Workers AI pictures (a token with Workers AI permission) |

Without the Cloudflare keys, the studio still designs and draws. Slides just come out without AI pictures.

## Run the Designer connector (MCP server)

```bash
cd web
npx vite build -c vite.mcp.config.ts        # -> dist-mcp/main.js, one file
PUBLIC_DIR=$PWD/public node dist-mcp/main.js # http://localhost:8790/mcp
```

- **Tools**: `designer_guide`, which gives your Claude the full design brief, and `render_design`, which takes a deck and returns a preview sheet plus PNG/PDF/ZIP links that last 24 hours.
- **Environment**: `PORT`, `PUBLIC_URL`, `FILES_DIR`, `PUBLIC_DIR`. `CF_ACCOUNT_ID` and `CF_AI_TOKEN` are optional, for AI pictures. `CUTOUT_MODEL` is the path to `modnet.onnx` ([Xenova/modnet](https://huggingface.co/Xenova/modnet), Apache-2.0, not in this repo).
- **Photo links**: links are fetched with guards. Only https is allowed, every redirect hop is checked against private addresses, and only images up to 8 MB are accepted. A page link uses its `og:image`.

A hosted copy runs at `https://designer.trustcheckapp.com/mcp`. To use it in claude.ai, go to Settings → Connectors → Add custom connector. In Claude Code, `plugin/` adds a `/designer` skill.

## Licences

- Code: MIT (see `LICENSE`).
- Fonts in `web/public/fonts/`: SIL Open Font License (Inter, Bowlby One, Familjen Grotesk and the rest; licence files sit next to them).
- `loud` was studied from publikphigor's public Flyer Carousel examples (see Credit). No assets were copied.
- Sample photos: see the note under the samples.
