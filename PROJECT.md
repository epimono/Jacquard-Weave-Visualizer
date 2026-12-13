# PROJECT.md — Jacquard Weave Visualizer

Living project context. Read this first; then `js/core.js`. Keep it current.

## 1. Goals and requirements

A static web app that turns a sequence of binary codes into a picture of a woven
cloth (single-layer warp/weft weaving).

Decided with the user (2026-12-11):

| Topic | Decision |
|---|---|
| Meaning of a code | One weft **pick** (row). Digit *k* (left to right) is warp end *k*, so a code looks exactly like its row in the drawdown. Each code is one jacquard card: every end is lifted individually. |
| Width W (warp ends) | User-settable; default **auto** = length of the longest code. |
| Too-long codes | Codes with more than W digits are **truncated automatically** to their first W digits, with a warning naming the picks. Shorter codes are padded with 0s on the right, with a warning. |
| Meaning of 1 | Toggle: warp on top (default) / weft on top. |
| Full draft (threading/tie-up/treadling) | **Not needed.** Per-end jacquard codes only. |
| Windows | **Unit** (one W×H repeat, click/drag-editable) and **Repeat** (unit tiled nx×ny). |
| Tiling | Straight tiling only (no half-drop/brick). |
| Float control | Float limit (default 6, min 3). Floats longer than it are outlined in the unit; "Add binding points" flips single cells until every float fits, shows them as dots, and can be undone. The image panel applies it automatically (option, on by default). Added 2026-12-11. |
| Brocade | Optional supplementary **pattern weft** over the ground: a motif (binary codes, presets, or an image) tiled over the cloth; one pattern pick per 1–3 ground picks; tie-downs every *n* ends stepping sideways; continuous (floats on the back) or discontinuous (hand brocade) outside the motif; face or back view; one pattern colour. Added 2026-12-11. |
| Cellular automaton | "Designs itself" patterns after L. Taalman, *AutoScarf: The Scarf That Designs Itself* (Bridges 2026): each generation (pick band) follows from the one before by a rule on the three cells above it, L, C, R (the paper's grid layout; brick and lock were tried and removed the same day at the user's request); used as weave structures per cell, raw pick codes, or the brocade motif. Added 2026-12-13. |
| OEIS sequence | Brought back 2026-12-13 as its own card under Cellular automaton: each term of an integer sequence is one pick in binary (1 bit = live cell). Terms are fetched from oeis.org by A-number (JSON API, CORS allowed; only the A-number is sent, only on request) or typed/pasted; suggestions list; bits as written (right-aligned), centred, or mirrored (bit k = end k+1, the old LSB-left reading); used as weave structures per bit (the default, like the cellular automaton: 1 = 5-end warp satin, 0 = 5-end weft sateen), pick codes, or brocade motif. |
| Image → jacquard | Load an image (or a built-in sample), scale to ends × picks, and make a jacquard design. Default method maps tones to weave structures (true jacquard); dither and threshold are offered too. The image never leaves the browser. Added 2026-12-11. |
| Repeat size | Default: **in threads** (ends × picks, default 48 × 48), partial units allowed at the right/bottom edge. Alternative: whole weave units (nx × ny). Added 2026-12-11 so small units with long colour orders show the full plaid. |
| Rendering | Three styles, per window: flat **drawdown**, **silk** (densely set lustrous silk; called "brocade silk" until 2026-12-12; added 2026-12-11), and **woven vinyl** (look of coated-vinyl woven placemats, à la Chilewich®; added 2026-12-11). **Multiple warp and weft colours**, each system with its own repeating colour order (wefts and warps added 2026-12-11). **Colour gradients** per system (added 2026-12-13): thread mix (weavable dégradé) or smooth blend. |
| Jacquard | Treat designs as jacquard: every pick is an arbitrary row, so figured patterns (mixed structures) are first-class. One digit per end means no shaft limits. |
| Structure feedback | Identify known structures (plain, twill, satin, basket, ribs…) and warn about non-interlacing threads. |
| Input | **Binary codes only** (0/1), separated by spaces, commas, semicolons or new lines. Changed 2026-12-11 at the user's request: decimal input, the bit-order toggle and the OEIS panel were removed. Old decimal links/files still open (converted). The OEIS panel came back on 2026-12-13 as a card that turns terms into binary codes. |
| Platform | Standalone HTML + CSS + plain JS; no build step; GitHub (Pages) friendly. |
| Repeat cell by style | Each repeat style starts at its own cell size: woven vinyl 12 px, silk 2 px (silk is finely set). Choosing a style, or opening a link/file with it, sets that size; the slider still changes it, within 1–40 px for woven and 1–5 px for silk (larger sizes are lowered to 5). The repeat size defaults to weave units (24 × 24 of the starting plain weave); designs made by the image, automaton and OEIS cards show 2 × 2 units (brocade motifs: two motifs, in threads). Silk is the default repeat style (since 2026-12-13; links always carry their style in `st`). Added 2026-12-13. |
| Layout | Controls in a left column that can be minimised to a narrow strip (choice kept in `localStorage`, key `jacquard-weave.sidebarCollapsed`); the Display card (Material, Colour, Size, Look) is in the left column before File; on wide windows the left and right columns scroll separately. Left cards fold to their heading (click it); all but the first (Picks) and last (File) start folded on every visit. Added 2026-12-13. |
| Export | SVG (each window) and JSON (design). |
| Visual effects | Added 2026-12-12 at the user's request (all of: light direction, back of cloth, yarn texture, pick spacing, float heat map, weave-region map, hover highlight + cross-section). The hover highlight is not exported; the rest is part of the SVG. A "view from afar" blur was added the same day and removed at the user's request ("doing too much"). |
| Icon and link preview | `assets/`: tab icon (`icon-64.png`), Apple touch icon (180 px), `social-preview.jpg` (1280 × 640, also for GitHub's Social preview) and `avatar.jpg` (1024², for a GitHub avatar), all cropped from a woven jacquard render; `og:`/`twitter:` tags in `index.html` use absolute Pages URLs. Added 2026-12-13. |
| Brand naming | The UI says "Woven vinyl", never the trademark; Chilewich is only the visual reference. |
| Sibling projects | The `weave/` parent folder holds unrelated gyroid/mad-weave files; ignore them. |

Interpretation note: the user's answer to the "float warning" question was "if number is
longer than k thread truncate it automatically". This was implemented as *bit-width
truncation* (above). A float-length limit came later, at the user's request, as
**float control** (§2 "Float control").

## 2. Mathematical definitions

- Input: codes `s_0 … s_{H-1}`, strings over {0,1}. Auto width `W = max_r |s_r|`
  (≥ 1, ≤ 256); leading and trailing 0s count.
- Internally each pick is a BigInt `v_r = Σ_k s_r[k]·2^k` (digit k = bit k, i.e. "LSB =
  leftmost end"); `valueToCode(v, W)` gives back exactly W digits. Core still supports
  MSB-left (`lsbLeft: false`), used only to convert old decimal links/files.
- Cell: `M[r][c] = b` if "1 = warp up", else `1-b`, where `b = s_r[c]` (0 if c ≥ |s_r|).
  `M[r][c] = 1` always means **warp on top** after this mapping.
- Truncation: digits beyond W are dropped (`v ↦ v mod 2^W`).
- Display orientation: **pick 1 (row 0) is drawn at the top**; rows go down.
- The cloth is the unit tiled on a torus, so all analysis is **cyclic** (wraps around).
- Minimal repeat: smallest `px | W` with `M[r][c] = M[r][(c+px) mod W]` ∀r,c, likewise
  `py | H`. Classification runs on the `px × py` crop R.
- Floats: weft float = longest cyclic horizontal run of equal cells in a row; warp
  float = longest cyclic vertical run in a column (either face). A constant row/column
  has float ∞ = that pick/end never interlaces (warning).
- Face: share of warp-up cells in R: >½ warp-faced, <½ weft-faced, =½ balanced.

### Thread colour orders (warp and weft)
Each system (warp, weft) has a colour list A, B, C… (≤ 8) and an **order**. The order names colours with letters,
optionally preceded by a count: `2A B 2A C` = A A B A A C. Spaces/commas ignored, case-
insensitive, empty = `A`, ≤ 1024 entries (`WeaveCore.parseColorOrder`). The order is cyclic
and independent of the weave: pick r (0-based, from the top) uses `weftOrder[r mod Lf]`;
end c (0-based, from the left, i.e. display column) uses
`warpOrder[c mod Lw]`. Weave and colours together repeat every **lcm(W, Lw)** ends ×
**lcm(H, Lf)** picks; the repeat window's `<pattern>` tile is that size
(`WeaveRender.tileRows`, used for both axes), so colours stay correct across tiles. If
either lcm exceeds 2048 the tile falls back to the unit size on that axis (colour order
restarts each unit) and the UI warns. The unit window always starts both orders at end 1 /
pick 1 and shows them as a swatch row above the grid (warp) and a swatch column right of it
(weft). Colour-and-weave check: 2/2 twill (`3,6,12,9`) with `4A 4B` black/cream in both
systems must show houndstooth; plain weave with the same colours must show gingham — both
verified by eye.

**Gradients** (added 2026-12-13). Instead of its order, a system can fade through its colour
list A → B → … (≥ 2 colours; turning a gradient on with one colour adds a second) over
`length` threads (2–1024), optionally **there and back** (`mirror`: then 2·length − 2
threads, reversed without repeating either end, so the cycle has no seam). Thread i of the
forward half sits at t = i / (length − 1) (`WeaveCore.gradientPositions`), in segment
s = ⌊t·(n−1)⌋ with local u (`gradientSegment`). **Smooth**: the RGB mix of stops s and s+1 at u
(not weavable with solid yarns; shows the colour idea). **Thread mix** (`gradientMix`): each
thread is stop s or s+1, chosen by 1-D error diffusion on u (err += u; take s+1 when
err ≥ ½, then err −= 1), so the share of the next colour rises evenly — the way an ombré is
actually woven. The result is just a longer per-thread colour list, so tiling, the back view
and the lcm rule above apply unchanged; the order field is disabled while a gradient is on.

### Image → jacquard (`js/jacquard.js`)
1. The app draws the image onto a canvas of exactly **ends × picks** pixels (high-quality
   smoothing, one pixel per cell; "keep shape" sets picks = round(ends·imgH/imgW)).
2. `toGray`: Rec. 709 luminance, composited over white (transparent = light).
3. `adjust`: optional contrast stretch to 0…1, optional invert.
4. Methods (`convert`):
   - **structures** (default): `quantize` into k equal luminance bands (0 = darkest), then
     cell (r, c) = `S_tone[r mod h_S][c mod w_S]`, sampled in **cloth coordinates** so a
     structure continues seamlessly across its region. Defaults, darkest first:
     k=2 satin/sateen; 3 adds plain; 4 satin, 3/1, 1/3, sateen; 5 adds plain in the middle.
     The darkest tone gets the most warp on top, so with a dark warp and light weft the
     cloth reads like the image.
   - **dither**: Floyd–Steinberg, dark → warp up; warp-up density ≈ 1 − gray.
   - **threshold**: gray < 0.5 → warp up.
5. The matrix becomes pick numbers in the current encoding; W is fixed to `ends`
   (auto width off), the unit cell and repeat window are refitted (repeat = 2 × 2 images).
Structure library (`STRUCTURES`, ordered by warp cover): 5-end satin 80 %, 3/1 75 %,
2/1 67 %, 2/2 twill / plain / 2×2 basket 50 %, 1/2 33 %, 1/3 25 %, 5-end sateen 20 %.
Every structure interlaces fully. Longest floats inside one region are bounded by its
structure; where regions meet, or where a structure's size does not divide the unit (the
tile seam), floats can be longer (e.g. 8 at the seam in the sample, since 5 ∤ 64). Float
control (below) fixes these by default.
Dither/threshold can leave large flat areas as threads that never interlace; the status
line and the analysis both say so.

### Float control (`core.js: cyclicRuns, findLongFloats, bindFloats`)
- A **float** is a cyclic run of equal cells in a row (weft float, value 0 = weft on top;
  1 = warp on top, i.e. a warp float "seen" along the pick) or in a column (warp float).
  Runs are cyclic because the unit tiles. A line that is constant over the whole unit
  never interlaces; its float is endless and reported as length ∞, however short W or H is.
- `findLongFloats(m, limit)` lists every run longer than `limit` in both directions,
  longest first, as `{dir, index, start, length, value}`.
- `bindFloats(m, limit)` (limit clamped to ≥ 3) repeats: take the longest remaining
  float, flip one cell in it. Candidates: every cell when one flip can finish the float
  (L ≤ 2·limit+1, or a constant line), otherwise cells 1…limit from its start (cut off a
  piece, finish the rest next round). Score, lexicographically: number of new over-limit
  runs (piece before, piece after, the flipped cell's own run — an end cell joins the
  neighbouring run — and its run in the crossing line); then the longest of those runs;
  then distance from the middle. Stops when nothing is over the limit or after 4·W·H+10
  steps; returns the new matrix, the flipped cells and any floats left.
- Greedy, not minimal. Measured on 1 400 random matrices (4–43 × 4–43, any density):
  limits 3–8 always succeeded; limit 2 failed ~30 % and oscillated, hence the minimum of 3.
- The app keeps `bindState {points, undo, report}`; any other edit clears it. Binding a
  regular weave can change its structure (the 8-end satin at limit 6 becomes a 3/1 twill).

### Cellular automaton (`js/automaton.js`, added 2026-12-13)
After L. Taalman, "AutoScarf: The Scarf That Designs Itself", Bridges 2026 (stitches coloured by
an elementary cellular automaton on knit/crochet layouts). A generation is a row of n cells
(0 = off, 1 = live); the rule number (0–255, Wolfram) gives the next state of neighbourhood
L C R as bit 4L + 2C + R. Named rules from the paper: LR-different = 90, LCR-one = 22,
LCR-odd = 150, LCR-even = 105. **Grid layout** only: L, C, R = (r−1, k−1), (r−1, k),
(r−1, k+1); each cell becomes b × b threads (`toMatrix`). (The paper's staggered brick and
lock layouts were implemented and then removed at the user's request, 2026-12-13.) Edges
wrap, or count as always off / always live. Starts: one live cell (index ⌊(n−1)/2⌋), random
(seeded mulberry32), mirror-symmetric random, or a typed code repeated to fill. **Repeat**:
the first row seen twice gives { start, period }; "only the repeating part" weaves one period,
so the design tiles with no seam.
The paper draws generation 1 at the bottom (stitched bottom-up); here generation 1 is pick 1,
at the top like every pick. Uses: weave structures per cell (live → one library structure,
off → another, sampled in cloth coordinates as in Image → jacquard), the cells as pick codes
(live = warp up; binding points added within the float limit if asked), or the brocade
motif (live = pattern weft on the face).

### OEIS sequences (`js/oeis.js`, added 2026-12-13)
Term t (BigInt, sign dropped) is one pick. Width W = longest term in binary, capped at
⌊256 / cell size⌋ (longer terms keep their lowest W bits, reported). Layouts: **as written**
— MSB left, right-aligned (pad 0s on the left; A001317 gives Pascal's triangle mod 2);
**centred** — as written, ⌊pad/2⌋ 0s on the left, the rest on the right (centred CA rows such
as A038183 rule 90); **mirrored** — LSB left, left-aligned, bit k lifts end k + 1. Fetch:
`https://oeis.org/search?fmt=json&q=id:Annnnnn` (the API's `data` field, ~30–50 terms; b-files
send no CORS header so are not used). The cells then go through the same `applyCells` as the
cellular automaton (pick codes / structures per bit / brocade motif, block × block threads).
Suggestions (checked on oeis.org 2026-12-13): A001317, A038183, A110240, A038184, A118108,
A118173, A006977, A000045, A001045, A001333, A000695, A001196, A000225, A000040 (primes, rule
`nextprime(a(n-1))`).

**Recurrences** (added 2026-12-13): the API gives only ~25–50 terms, so a recurrence
`a(n) = …` calculates more. It is parsed by a small grammar (never `eval`), on BigInt: numbers,
`n`, `a(<expr>)` (any earlier index), `nextprime(x)` (least prime > x) and `isprime(x)` (1/0;
Miller–Rabin, first 13 prime bases: exact below 3.3·10²⁴), `( )`, unary −, `^`/`**` (power, right-assoc.),
`* / mod %` (`/` rounds down, `mod` is ≥ 0), `+ −`, `<< >>`, `and &`, `xor`, `or |`
(loosest last); a leading `a(n) =` is ignored. `n` of the first term is the OEIS offset (input
"first term is n ="). Given terms are kept; each one the rule can compute from earlier ones is
checked and the first mismatch is reported. With a count larger than the terms given, the rest
are calculated (up to the pick limit; a term over 65536 bits stops it). Every suggestion
carries a rule that reproduces all terms oeis.org returns from the first one or two
(checked against the live data); cellular automata rows combine shifted copies of the row
before: rows growing one cell on each side use L = a, C = a << 1, R = a << 2 (rule 30:
`a(n-1) xor ((a(n-1) << 1) or (a(n-1) << 2))`), rows growing on one side shift by one.

### Brocade (`js/brocade.js`)
- Terminology (decided 2026-12-12): "brocade" here is the weaver's sense, a figure made by a
  supplementary (pattern) weft. The UI card is "Pattern weft (brocade)", with a note that the
  picks alone already give a jacquard figure (e.g. damask). The "Silk" render style is only a
  look and is independent of the brocade layer.
- Ground `G` (H×W, the codes) and motif `M` (Hm×Wm, 1 = pattern weft on the face), both
  tiled in cloth coordinates. Options: `ratio` ρ (one pattern pick after every ρ-th ground
  pick), `tie` t, `step` s, `mode`.
- Unit: `U_W = lcm(W, Wm, t)`, `U_H = lcm(H, Hm, ρ·t/gcd(t, s))` (tie-down layout repeats
  after t/gcd(t,s) pattern picks); limit 256 × 1024, else an error and the ground alone.
- Pattern pick p follows ground pick r = (p+1)ρ − 1 and uses motif row r mod Hm. Per end c:
  FACE (1) if motif and (c − p·s) mod t ≠ 0; BIND (2) if motif and = 0 (pattern weft
  under that end); else BACK (3, continuous) or NONE (0, discontinuous).
- Inside a full-width motif the longest face float is exactly t − 1.
- `analyze`: pattern picks per unit, FACE share, longest cyclic FACE run, longest BACK
  run (∞ when a pattern pick has no motif), picks without motif, max segments (= bobbins
  per pick in hand brocade).
- Back view (`backView`): columns mirrored, ground complemented, FACE→BACK (hidden),
  BIND/BACK→FACE (visible). The app first widens the unit to lcm(U_W, warp-order length)
  so mirrored warp colours stay exact.
- Drawing (`render.js: brocadeLayer`): the pattern pick is drawn **across ground pick r**
  (a visual simplification: in cloth it lies between picks r and r+1), height
  min(1, 1.12·cover)·cell in woven style (0.62·cell flat), merged per float, with a soft
  drop shadow and brighter gradient; at BIND cells the yarn is re-shaded "under" and the
  warp segment drawn over it, with dips on the neighbouring floats.
- The ground analysis, float control and the float-limit bind act on the ground unit only;
  while brocade tiles the unit, float outlines/dots are hidden (status line still reports).
  Clicks edit the ground (cell mod H, W) or the motif (mod Hm, Wm) per "Clicks edit";
  the back view is not editable.

### Silk rendering model (`render.js: silkStops/silkCells`)
- Shares the woven-vinyl defs/ids (`wovenDefs(..., silk=true)`), with `silkStops`: no rolled
  edge, broad soft lustre band; dips at float ends at 0.32 opacity (vinyl 0.55).
- Densely set: thread width 0.94·cell whatever the yarn-width slider says (the pattern weft
  uses cover 0.94 too, via `silkOpts`).
- Layers: dark ground → every pick "under" → **warp floats merged down each end** → **weft
  floats merged along each pick** → dips (found cyclically). One rect per float gives each
  float one unbroken lustre line, which is what makes satin and brocade floats shine.
- Instead of vinyl grain, a diagonal `sheen` gradient (userSpaceOnUse, `spreadMethod=reflect`,
  ~0.5–0.6 of the window size) over the whole cloth, outside the pattern so it never repeats.
- Hash `st` letters: `f` flat, `w` woven vinyl, `s` silk (e.g. `fs86`); JSON
  `style.unit/repeat` = `flat`|`woven`|`silk`.

### Woven-vinyl rendering model (`render.js: wovenCells/wovenDefs`)
Each thread is a coated yarn of width `cover × cell` ("Vinyl strip width" slider — called "Yarn width" until 2026-12-12 — 50–100 %, default
86 %) centred in its cell; the remainder is a dark gap (`darken(mix(warp, weft), 0.78)`).
Cross-section shading is a 6-stop linear gradient (dark rolled edges, off-centre
specular highlight); "under" variants are darker. Layer order gives correct occlusion:
gap → every warp end full length (under) → every weft pick full width (over) → for each
warp-up cell, the weft re-shaded as under, then the warp segment on top → float-end
"dip" shadows (32 % of a cell) where a float ends. Float ends are found **cyclically**,
so tiles join seamlessly in the repeat `<pattern>`. A low-opacity `feTurbulence` grain is
laid over the whole cloth (outside the pattern, so the grain does not visibly repeat).
Gradient/filter ids get a random suffix per SVG so two woven SVGs can share the page.
One over/under gradient pair is made per **distinct** warp colour and per distinct weft
colour; the gap colour mixes warp A and weft A.
All colours pass through `normHex` (parse → re-serialise), so no markup can reach the SVG.

### Visual effects (added 2026-12-12)
All settings live in the **Look** card (side, light, texture, pick spacing) or under
the unit (overlay); hover works in the unit window.
- **Side** (`state.side`): the back is the face mirrored left↔right with every crossing
  swapped (`Brocade.backView`), the warp colour order mirrored after widening to
  lcm(W, warp-order length). It applies to the ground alone and to brocade (replaces the old
  brocade face/back menu; `brocade.view` is kept equal to it). The back is not editable;
  float outlines and binding dots are hidden; the analysis still describes the face.
- **Light** (`state.light`, degrees, 0 = from the top/along the warp, default 45): a filament
  glints most when it lies across the light, so the gains are warp = −k·cos 2θ, weft =
  +k·cos 2θ (k = 0.34 silk, 0.14 woven vinyl; flat drawdown unaffected). Each yarn colour is
  lightened (gain > 0) or darkened (gain < 0, ×0.85) before its gradient stops are made, so
  the cost is zero extra elements; at 45° both gains are 0 and the look is the original.
  The silk sheen gradient turns with the light (angle θ − 16°, so 45° gives the old ~29°).
  "Turn the light" sweeps 360° in 8 s, redrawing only the SVGs (`drawViews`, no analysis).
  Check: the 2-tone image sample in silk, one colour for warp and weft, is a damask whose
  figure is dark at 0° and light at 90°.
- **Yarn texture** (`state.texture`: none / twist / strands): the "over" yarns are filled with a
  `<pattern>` (`texturePattern`) holding the yarn gradient plus clipped fine lines, diagonal
  (twist, pitch 0.9 × yarn width) or along the yarn (6 filaments). Tiles are one cell across
  and aligned to the grid via the pattern x/y; the weft tile is the warp tile mirrored on
  the diagonal with a left→right copy of the weft gradient. Under-yarns stay gradients.
- **Pick spacing** (`state.weftSpacing`, 50–200 %, repeat window only): the whole cloth group is
  scaled `scale(1 k)`, so picks (and the weft yarns) get taller; borders use
  `vector-effect: non-scaling-stroke`.
- **Overlays** (`state.overlay`, unit window, on the displayed matrix): *float lengths* — each
  cell gets the length of the face float through it (`Core.faceFloatLengths`: warp-up cells their
  cyclic column run of 1s, weft-up cells their row run of 0s, ∞ for dead threads), on a
  7-step sequential blue ramp, limit+1 and longer = darkest; *weave regions* —
  `Jacquard.detectRegions`: a cell belongs to library structure S if some cyclic window of
  max(4, size of S) per axis containing it matches S tiled at some phase (cyclic 2-D prefix
  sums of mismatches; duplicate phases skipped); first match in library order wins. Colours:
  one hue per family, the weft-faced twin hatched (satin/sateen blue, 3/1·1/3 orange, 2/1·1/2
  aqua, 2/2 twill yellow, plain magenta, basket green); legend lists % of cells. Cached per
  matrix; ~1.5 s at 256 × 960, instant at typical sizes.
- **Hover** (unit window only; the user turned it off for the repeat window, 2026-12-12): the
  pick and end under the pointer are outlined (DOM `g.hover-hl` added after drawing, not in
  exports), and the inspector
  shows the float figures and two cross-sections (`Render.crossSectionSVG`): the thread as a
  wave over/under circles for the crossing threads; circles it passes over are drawn before the
  thread, the rest after. Colours follow the displayed side.
- Hash: `sd=b`, `la=<deg>` (≠45), `tx=t|s`, `ws=<%>` (≠100), `ov=f|r`; an old
  `br=…-b` still opens the back. JSON: `view: {side, light, texture, weftSpacing, overlay}`.

### Classification algorithm (`WeaveCore.classify`, in this order)
1. `px = py = 1` → **no interlacing** (`solid`).
2. Block checkerboard: R is `2bx × 2by` and `R[r][c] = R[0][0] ⊕ ((⌊r/by⌋+⌊c/bx⌋) mod 2)`.
   - bx=by=1 **plain**; bx=by>1 **bx×bx basket (hopsack)**;
   - bx=1, by>1 **by/by warp rib** (by picks act as one; ribs run weft-way);
   - by=1, bx>1 **bx/bx weft rib**; else **extended plain** (irregular basket).
3. Square R (n×n) whose every row is the previous row rotated right by a constant s
   (cyclic, last→first included; s normalised to (−n/2, n/2], smallest |s| preferred):
   - |s| = 1 → **twill**, named by the run notation of row 0 starting with a warp-up run
     (`2/2`, `3/1`, `2/1/1/2`…). s=+1 → **S-twill (\\)**, s=−1 → **Z-twill (/)** in the
     displayed orientation (mirroring the codes left↔right swaps S and Z).
   - n ≥ 5, gcd(s,n)=1, exactly one up (or one down) per row → **n-end sateen**
     (weft-faced) / **satin** (warp-faced), "move number" = s mod n.
   - otherwise → **regular shifted weave** (reports s).
4. Anything else → **not recognized**.

Naming (2026-12-11): the app was renamed from "Lift-Plan" to "Jacquard Weave
Visualizer". A lift plan's columns are *shafts* (needs a threading to give the cloth);
here each column is one *end*, controlled individually, which is the jacquard model (one
punched card per pick). The two coincide only for a straight draw with one shaft per end,
impractical beyond ~24–32 shafts. The JSON format id stays `weave-lift-plan` so files
saved before the rename still identify as the same format.

References: standard weaving terminology (drawdown, lift plan, jacquard, twill/satin "counter"
or move number) as in e.g. Watson's *Textile Design and Colour*.

## 3. Architecture and decisions

- **Plain classic `<script>` files, no ES modules.** ES modules are blocked from
  `file://`, and the user wants to open `index.html` directly. Each file is an IIFE that
  sets a global (`WeaveCore`, `WeaveRender`, `WeaveJacquard`, `WeaveApp`) and also `module.exports`
  if present (so Node could test it later).
- **Codes are the source of truth**, stored as `state.values` (BigInt[], digit k = bit k)
  plus `state.codeLengths` (digits typed per pick; null after an edit). BigInt keeps the
  existing matrix code unchanged and handles W up to 256. The text box is rewritten as one
  code of exactly W digits per line whenever the picks change other than by typing.
  Toggling 1-meaning changes the picture, not the codes. Cell edits write codes back.
- **Auto width** = longest typed code; when picks come from an edit/image (no lengths),
  the current width is kept (`state.width`), so trailing 0 columns never vanish.
- **Editing freezes the width** (unticks "auto").
- **Repeat auto-fit** (2026-12-12, user request; `state.repeatFit`, on by default): the repeat cell
  used is min(slider, ⌊(window width − 16) / ends across the piece⌋), at least 1 px, so the whole
  width fits; the slider is the largest size. Recomputed on every render and on window resize
  (redraw only if it changes). Height still scrolls. Hint "now N px (slider max M)" when shrunk.
  Hash `rf=0` when off; JSON `repeat.fit`. The view column is `minmax(0, 1fr)` so a wide picture
  (fit off) cannot stretch the page and spoil the measurement.
- **Sidebar** (2026-12-12, user request): the old "Encoding" card (warp ends W + auto, "A 1 means")
  is merged into the **Picks** card, right under the codes box.
- **Unit card width** (2026-12-12, user request): the unit card is `fit-content` — as wide as its
  drawing or its header (min 420 px), up to the column width, beyond which the drawing scrolls.
  Analysis, float control, legend and inspector take that width and wrap (`width: 0; min-width: 100%`).
  Cross-section SVGs are at least as wide as their caption.
- **Undo / Redo for unit edits** (added 2026-12-12; buttons in the unit header, ⌘Z / Ctrl+Z,
  ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y outside text fields): one step per stroke (pointer down → up),
  ground or motif, up to 200 steps. A step stores the design before and after (values, typed
  lengths, width, auto width, motif), so undo also restores "auto". If the design changes any
  other way (typing, preset, image, invert, binding…), the step no longer matches and the
  history is dropped, so undo never discards work that was not a click edit. Settings
  (colours, styles…) are not part of the history.
- The unit window prints each pick's code to the right of the grid when W ≤ 32.
- **SVG for both windows**, built as strings by `render.js` (pure, no DOM) so the screen and
  the exported file are identical. The repeat window uses one SVG `<pattern>` so its element
  count is independent of nx×ny. Horizontal warp-up runs are merged into single rects.
- **Old decimal data**: `legacyValues` (app.js) converts old links (`p=` numbers + `b=l|m`)
  and old JSON (`picks` + `bitOrder`) with `Core.parseInput`; they open with auto width
  off at their stored/inferred width. Nothing writes decimals any more.
- **URL hash** encodes the whole design (`#c=<codes joined by .>&w=…&o=u|d&wc&fc&st=<u><r><cover>`,
  `t=EndsxPicks` (thread mode) or `r=NxM` (unit mode; old links without `t` open in unit mode),
  `st` e.g. `fw86` = unit flat, repeat woven vinyl, vinyl strip width 86 % (`s` = silk); `wc` / `fc` = warp / weft
  colours joined by `-`; `ao` / `wo` = warp / weft order, only when not plain `A`;
  `ag` / `fg` = warp / weft gradient, only when on: `<m|s><length>[r]` (m = thread mix, s = smooth, r = there and back);
  `fl` = float limit, only when not 6; `rf=0` = repeat auto-fit off; brocade only when on: `br=<c|d><ratio>-<tie>-<step>[-b]`,
  `bm` = motif codes joined by `.`, `bc` = pattern colour), so
  links are shareable and reload-safe. JSON is the file format.
- Limits: ≤ 1024 picks, W ≤ 256, repeat window ≤ 2048 × 2048 threads
  or ≤ 64 × 64 units.
- **Repeat size modes** share one pair of inputs (`#nx`, `#ny`); `state.ends/picks` and
  `state.nx/ny` are stored separately, and switching mode converts the current size
  (rounding to whole units) so the window stays about the same size.
- **A link is the whole design:** `readHash` sets every field, using defaults for omitted
  parameters, and a `hashchange` listener re-reads it (pasted link, Back/Forward). The app's
  own `replaceState` writes are recognised via `lastHash` and not re-read.

### JSON file format (`format: "weave-lift-plan"`, `version: 1`)
```json
{ "format": "weave-lift-plan", "version": 1, "codes": ["1100","0110","0011","1001"],
  "width": 4, "autoWidth": true, "oneMeans": "warp-up",
  "colors": {"warp": "#1f2a44", "warps": ["#1f2a44", "#efe4cc"], "warpOrder": "4A 4B",
             "weft": "#efe4cc", "wefts": ["#efe4cc", "#b8443a"], "weftOrder": "6A 2B",
             "warpGradient": {"mode": "none", "length": 48, "mirror": false},
             "weftGradient": {"mode": "mix", "length": 48, "mirror": true}},
  "repeat": {"mode": "threads", "ends": 48, "picks": 48, "x": 4, "y": 4},
  "style": {"unit": "flat", "repeat": "woven", "yarnWidth": 86},
  "floats": {"limit": 6},
  "brocade": {"on": true, "motif": ["0110","1111","0110"], "mode": "continuous",
              "ratio": 1, "tie": 4, "step": 2, "color": "#c9a227", "view": "face"} }
```
Every code has exactly `width` digits. `colors.warp` / `colors.weft` (= first colour) are kept so
older readers still work; files without `warps` / `wefts` load as a single colour (order `A`).
Files whose `repeat` has no `mode`/`ends` (older format) load in unit mode. Loading also accepts a bare JSON
array of code strings, and old files with decimal `picks` (+ `bitOrder`).

## 4. Code organisation

```
index.html          page layout; loads js/*.js in order core → render → jacquard → brocade → automaton → oeis → app
css/style.css       styles
js/core.js          pure math: parseCodes/codeToValue/valueToCode (+ legacy decimal
                    parseInput), encode/decode, periods, floats, classify, analyze,
                    float control (findLongFloats, bindFloats)
js/render.js        pure SVG-string builders: unitSVG (with labels + click layout), repeatSVG,
                    crossSectionSVG; styles flat/woven/silk, light gains, yarn textures,
                    cell overlays; colour helpers (mix/darken/lighten)
js/brocade.js       brocade model: build (unit + per-pick states), analyze, backView,
                    built-in motifs (pure; no DOM)
js/automaton.js     cellular automata (AutoScarf rules, grid layout): run (+ repeat detection),
                    firstRow, toMatrix (pure; no DOM)
js/oeis.js          integer sequences as picks: suggestions, A-number, term parsing (BigInt),
                    binary layouts, OEIS JSON reading (pure; the app does the fetch)
js/jacquard.js      image → jacquard design: gray conversion, tone quantisation, structure library,
                    structure mapping, dither, threshold (pure; no DOM)
js/app.js           UI state, events, cell painting, image panel, JSON/SVG export, URL hash;
                    warp and weft colour controls share code via SYSTEMS {warp, weft};
                    exposes window.WeaveApp {state,current,setCell,fromJSON,toJSON,render}
tests/index.html    browser test runner (title becomes "PASS n" / "FAIL k/n")
tools/stamp-version.sh  sets ?v=<timestamp> on asset links in both pages (cache-proofing)
.githooks/pre-commit    runs it on commits touching js/css/pages (git config core.hooksPath .githooks)
tests/harness.js    tiny test harness; window.TEST_RESULTS for automation
tests/*.test.js     core / render / jacquard / brocade / automaton / oeis tests (jacquard uses
                    synthetic gray arrays, so no canvas or image files are needed)
.claude/launch.json local preview server config (machine-specific, see §8)
```

## 5. Development status

Implemented and tested (2026-12-11):
- [x] Binary-code input (only 0/1), width = longest code, truncation and padding warnings,
      1-meaning toggle, encode/decode round trip; old decimal links/files still open
- [x] Unit window with end/pick numbers and per-pick codes (W ≤ 32); click and drag painting
- [x] Repeat window (pattern tiling, optional unit borders and grid)
- [x] Structure identification (plain, basket, warp/weft rib, extended plain, twill incl.
      compound notation and S/Z, satin/sateen with move number, regular shifted, solid)
- [x] Float lengths, non-interlacing end/pick warnings, minimal-repeat report
- [x] SVG export (both windows), JSON save/load, URL-hash state, examples menu
- [x] Woven-vinyl style (per window: unit default drawdown, repeat default woven), yarn
      width slider, colour palettes, jacquard examples (24×24 textured patch, 16×16 diamond);
      unrecognised structures are labelled "Figured / jacquard design"
- [x] Multi-colour wefts: colour list A–H with +/−, order text with counts, multi-colour
      palettes (tonal navy 3 wefts, fil-à-fil, heather, cream with stripes), swatch column in
      the unit, colour-correct repeat tile (lcm), JSON + URL persistence
- [x] Multi-colour warps: same controls as wefts (list A–H, order), swatch row above the
      unit, colour runs in flat style, per-colour gradients in woven style, tile width =
      lcm(W, Lw); palettes: gingham, houndstooth (4-and-4, use 2/2 twill), navy pinstripe,
      tartan-style plaid
- [x] Repeat window sized in threads (default) or weave units; header shows both
      ("48 ends × 48 picks · 24 × 24 weave units"); unit borders stop at the piece edge;
      links re-read on hash change and reset omitted settings
- [x] Image → jacquard panel: file or built-in sample, ends/picks with keep-shape,
      structures-per-tone (2–5 tones, editable), dither, threshold, contrast stretch,
      invert, tone-map preview, live update on option changes
- [x] 118 automated tests passing (109 before the visual effects); manual browser check of preset, editing,
      truncation warning, JSON round trip, woven look in navy and natural palettes
      (no console errors); multi-colour stripes checked pick by pick in both windows;
      houndstooth and gingham checked by eye; mode switching, old `r=` links, pasted links
      and Back/Forward checked in the browser; image → jacquard checked with the sample
      (canvas path) and an <img> from a data URL (file path), all three methods, 5 tones,
      resizing
- [x] Float control: limit input, outlines (split where a float wraps the unit edge),
      binding points with dots and Undo, automatic binding in the image panel, limit in
      hash (`fl`) and JSON (`floats.limit`); checked in the browser on the 8-end satin
      (16 floats → 8 binding points), the sample image (16 seam floats of 8 → 16 points)
      and a dithered image (354 long floats incl. dead threads → 523 points, max float 6)
- [x] Silk style ("Silk" in the menus) in both windows (style menus, hash `s`, JSON `silk`); checked by eye
      on an 8-end satin ground (burgundy) with a gold diamond brocade; no console errors
- [x] Brocade (stages 1 and 2): panel, motif codes + presets + image (threshold/dither) +
      click editing, ratio, tie/step, continuous/discontinuous, face/back view, pattern
      colour, analysis + warnings, flat and woven drawing in both windows, hash and JSON;
      checked in the browser (diamond on plain weave in woven/flat, back view, discontinuous,
      ratio 2, tie 8, motif/ground click editing, motif error, link and JSON round trip,
      sample image as motif on a 2/2 twill); no console errors
- [x] Undo / Redo for click and drag edits in the unit (2026-12-12); checked in the browser:
      click, drag as one step, buttons and shortcuts, redo, motif edits, history dropped after typing
- [x] Visual effects (2026-12-12): light direction + turn-the-light animation, back of cloth
      (ground and brocade), yarn texture (twist / filaments), pick spacing,
      float-length heat map, weave-region map with legend, hover highlight in the unit window,
      pick/end cross-sections; checked in the browser (damask flip 0°/90°, twisted 2/2 twill at
      150 % pick spacing, textured-patch regions = 4 quadrants, satin heat map and back view,
      hash and JSON round trip, old `-b` brocade link); no console errors
- [x] Switched to binary codes and removed OEIS + bit order (2026-12-11); checked in the
      browser: typing, invalid digits, padding warning, presets, + pick, invert, cell edit,
      old LSB and MSB decimal links, new `c=` links with `fl`, JSON round trip, old decimal
      JSON, bare code array, image sample (no labels at W = 64); no console errors

Outstanding / ideas (not started):
- [ ] Recognise more structures: broken twill, point/herringbone twill, waffle, crepe,
      unequal ribs (2-1), irregular 4-end "crowfoot" satin
- [ ] Float control: smarter binding (choose cells that match the neighbouring structure,
      e.g. continue the satin's binding pattern; minimise visual change); bind only warp
      or only weft floats
- [ ] Brocade: several pattern colours (colour order per pattern pick), binder warp for
      back floats, tie-downs that adapt to motif edges, pattern picks drawn between ground
      picks, ground warp floats that account for pattern picks
- [ ] Jacquard: more structures (e.g. 8-end satins, broken twills), tone bands by
      quantiles instead of equal luminance, colour images mapped to warp/weft colours
- [ ] Woven look: PNG export; pick spacing in the unit window too (repeat only for now)
- [ ] Faster region detection for very large designs (bitsets or a worker)
- [ ] Half-drop / brick tiling (user said straight only for now)
- [ ] Full draft (threading/tie-up/treadling), WIF export (user said not needed)
- [ ] Node-based test runner (Node is not installed on the dev machine)
- [ ] Toggle for pick 1 at bottom (weaving direction)

## 6. Correctness criteria (each has a test in `tests/core.test.js`)

1. Parsing accepts exactly tokens of 0s and 1s; anything else is an error; leading and
   trailing 0s count towards the width; a code reads exactly as its row (digit k = end
   k+1); `valueToCode(codeToValue(s), |s|) = s`.
2. `rowToValue(buildMatrix(v)) = v` for all four encoding combinations (W ≥ bitLength).
3. Truncation keeps the first W digits (`v mod 2^W`) and reports the affected picks.
4. MSB-left is the left-right mirror of LSB-left (legacy conversion); "weft up" is the
   cell complement.
5. Minimal periods of a k×l tiling of a unit equal those of the unit.
6. Classification is invariant under tiling the unit and under cyclic row/column shifts.
7. Known references (codes): `10 01` plain; `110 011 101` 2/1 twill; `1100 0110 0011 1001`
   2/2 S-twill; `1100 1001 0011 0110` Z-twill; `1110 0111 1011 1101` 3/1 twill (inverted →
   1/3); `10000 00100 00001 01000 00010` 5-end sateen move 2; the 8-end satin preset move 3;
   `1100 1100 0011 0011` 2×2 basket; `10 10 01 01` 2/2 warp rib; `1100 0011` 2/2 weft rib;
   `1000 0010 0100 0001` is not a satin. (Many core tests still write these as legacy
   decimals through `mat()`; a test checks decimal and code forms give the same rows.)
8. Floats: plain = 1, 3/1 twill = 3; constant rows/columns are reported as never interlacing.
9. Woven render (`tests/render.test.js`): one over-warp segment per warp-up cell; every
   end and pick drawn once underneath; float-end dips counted cyclically (an endless float
   has none; plain weave has a top and bottom dip per warp-up cell); yarn width = cover × cell.
   The look itself is checked by eye in the browser.
10. Thread colours: pick r has weft colour `weftOrder[r mod Lf]`, end c has warp colour
    `warpOrder[c mod Lw]`, in both windows; same-colour neighbours merge (flat bands/runs,
    swatches); repeat tile = lcm(W, Lw) × lcm(H, Lf) (each ≤ 2048); one gradient pair per
    distinct colour per system; colour strings are sanitised.
11. Repeat size: in thread mode the SVG is exactly ends·cell × picks·cell whatever the unit
    size (partial tiles allowed); unit borders lie at multiples of the unit within the piece.
12. Jacquard (`tests/jacquard.test.js`): every library structure interlaces and matches the
    classifier's name; covers are ordered; quantise bands are exact; a uniform image gives
    exactly the tiled structure; two-tone halves give warp-/weft-faced regions with no dead
    threads; dither density ≈ 1 − gray (±3 %); aspect ratio kept; matrix ↔ numbers round trip.
13. Float control (`tests/core.test.js`): runs are cyclic; a constant line is an endless
    float; standard weaves within the limit are reported clean and left untouched; a 7-float
    needs 1 binding point at limit 6 and a 14-float 2; dead threads get bound; the 8-end
    satin and 40 random designs (limits 3–8) end with every float ≤ limit; limits < 3 are
    raised to 3; a two-tone satin/sateen block needs ≤ 40 points; the input is not modified.

14. Brocade (`tests/brocade.test.js`): unit = lcm sizes; tiePeriod; one pattern pick per
    ratio; FACE/BIND layout follows (c − p·s) mod t; outside the motif BACK or NONE by
    mode; max face float = t − 1 in a full motif; coverage/back/empty/segment figures;
    cyclic runs; oversize units refused; back view mirrors and swaps visibility; motifs are
    rectangular codes; all styles and windows draw the layer, and nothing without it.
15. Silk style (`tests/render.test.js`): SVG parses; sheen gradient used and no grain filter;
    exactly one warp rect per vertical run of 1s and one weft rect per horizontal run of 0s;
    the repeat uses the sheen; the pattern weft is drawn.
16. Visual effects (`tests/*.test.js`): light gains are opposite for warp and weft, 0 at 45°,
    weft brighter with light from the top, vinyl weaker than silk; 45° keeps the original
    colours; textures parse and fill the over yarns in both woven styles and windows; pick
    spacing changes only the height; overlay merges equal runs and hatches only where asked;
    cross-section layer order follows over/under; `faceFloatLengths` on plain, 3/1 twill,
    wrapping and dead lines; `detectRegions` finds plain|satin halves and every library
    structure tiled alone (60 × 60, no seam).
17. Colour gradients: positions run 0 → 1 evenly and the mirrored half reverses without
    repeating the ends; thread mix uses only stop colours, starts on the first and ends on
    the last, the next colour's share rises quarter by quarter (≈ half overall for two
    stops), three stops pass A → B → C, and the mirrored sequence is symmetric.
18. Cellular automata (`tests/automaton.test.js`): the four named rules match their
    sentences on all 8 neighbourhoods; rule 90 from one cell is Pascal's triangle mod 2
    (Lucas); edges wrap / off / live; symmetric starts are palindromes and seeded starts
    reproducible; every detected repeat really repeats (five rules); each cell becomes
    block × block threads.
19. OEIS (`tests/oeis.test.js`, no network): A-number normalisation and URL; BigInt terms,
    junk errors, dropped signs; A001317 as written is Pascal's triangle mod 2 cell by cell;
    mirrored and centred layouts (A038183 centred is the rule 90 triangle); 0 is a blank pick;
    truncation keeps the lowest bits; the JSON answer is read. Recurrences: each suggestion's
    rule rebuilds its first 16 OEIS terms from one or two and matches all given terms;
    precedence, power, floor division, mod, `a(n/2)`; errors (bad syntax, unknown words, too
    few first terms) are reported, mismatches found, runaway growth stopped; the offset sets n.

## 7. Known bugs, limitations, open questions

- Brocade continuous mode leaves back floats unbound (a motif-free pattern pick floats
  the full width, reported as ∞); real cloth would clip them or use a binder warp.

- Links for large designs are long (one digit per cell: ~5 kB for 64 × 80). Fine in
  browsers; a compact encoding (e.g. hex per row) is possible if it matters.
- A link without `t=`/`r=` keeps the current repeat size instead of resetting it.
- Very large units (W·H ≫ 10⁴) re-render the whole SVG on each painted cell; fine at the
  current limits, not optimised.
- S/Z naming follows the on-screen orientation (pick 1 on top); weavers who read drafts
  bottom-up would see the opposite. Documented, not configurable.

## 8. Running, testing, deploying

- **Run:** open `index.html` in any modern browser (works from `file://`; no network needed).
- **Test:** open `tests/index.html`; the page lists results and its title is `PASS 118`.
- **Local server (Claude preview pane):** the macOS sandbox stops the preview server from
  reading this Dropbox folder, so `.claude/launch.json` serves a mirror copy. Sync before
  testing:
  `rsync -a --delete --exclude .claude ./ /private/tmp/claude-501/s/196282854981/scratchpad/mirror/`
  (that path is session-specific; any static server on the project folder works elsewhere,
  e.g. `python3 -m http.server`). Port 8765 is used by an unrelated project; we use 8766.
  The preview browser caches scripts aggressively; to be sure tests run the latest code,
  copy the project to a fresh sub-path (e.g. `mirror/_v<timestamp>/`) and open
  `http://localhost:8766/_v<timestamp>/tests/index.html`. Tests currently report `PASS 118`.
- **Deploy:** push to GitHub and enable Pages (root of the default branch). No build step.
- **Cache-proofing (2026-12-12):** GitHub Pages sends `Cache-Control: max-age=600`, so right after a
  push a browser could combine the new `index.html` with an old cached `js/app.js`; the old script
  then stopped at a missing control and nothing worked (seen by the user as "examples don't load").
  Two fixes: (1) every local script/stylesheet link carries `?v=<UTC timestamp>`
  (`tools/stamp-version.sh`, also stamps `tests/index.html`), refreshed automatically by
  `.githooks/pre-commit` whenever a commit touches `js/`, `css/`, test scripts or the pages;
  **each clone must enable it once:** `git config core.hooksPath .githooks` (done in the
  original clone). (2) `app.js` looks controls up with `control(id)`: a missing one becomes a
  detached stand-in plus a console warning, so the app still starts.
