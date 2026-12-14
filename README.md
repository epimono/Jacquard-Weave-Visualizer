# Jacquard Weave Visualizer

![A woven repeat made with the app: a teal, gold and cream figured cloth](assets/social-preview.jpg)

Type a sequence of binary codes. Each code is one weft pick, and digit k says whether warp end k is lifted (1) or not (0), left to right. The app draws the woven unit and its repeat, names the weave structure (plain, twill, satin, basket, rib…), and keeps floats within a limit.

**Live:** <https://epimono.github.io/Jacquard-Weave-Visualizer/>

Example: `1100 0110 0011 1001` is a 2/2 twill.

## What it does

The controls are cards in the left column. Picks and File start open; the others start folded, so click a heading to open one. The column itself can be hidden to give the views the full width, and on wide windows the controls and views scroll separately.

- **Picks:** type, paste or edit the codes. You can also click or drag on cells in the Unit view, with undo and redo.
- **Image → jacquard:** turn a picture into a design, either with weave structures per tone or as pick codes directly.
- **Cellular automaton:** a one-dimensional rule (90, 30, 150 or any number 0–255) grows a pattern down the cloth, one generation per row of cells. It can weave only the repeating part, so the design tiles without a seam. After Taalman's AutoScarf (Bridges 2026).
- **OEIS sequence:** each term of an integer sequence is one pick, written in binary.
  - Get a sequence from [oeis.org](https://oeis.org) by its A-number, choose one of the suggestions, or paste terms.
  - Suggestions include Sierpiński's triangle, cellular automaton rules, Fibonacci and the primes.
  - A recurrence such as `a(n-1) + a(n-2)` or `nextprime(a(n-1))` calculates more terms than oeis.org gives, and checks the ones you have.
  - *Mirror into a symmetric motif* runs each row on into its own reverse, so the design is symmetric left to right.
- **Pattern weft (brocade):** an extra pattern weft that floats over the ground to make a figure.
- **Display:**
  - *Material:* the repeat style is silk (the default) or woven vinyl, with yarn texture, strip width and uneven pick spacing.
  - *Colour:* several warp and weft colours with colour orders, and gradients (thread mix or smooth).
  - *Size:* the repeat size, in weave units (the default) or in threads.
  - *Look:* the face or back of the cloth, and the light angle.
- **File:** save and open designs as JSON, and export each view as SVG. The page link also keeps the whole design.

The image, cellular automaton and OEIS cards can each make a design in three ways:

- *Weave structures per cell:* by default, 1 is 5-end warp satin and 0 is 5-end weft sateen.
- *Pick codes directly.*
- *A brocade motif.*

The Unit view also maps float lengths and weave regions, and shows any pick or end from the side.

## Cross-stitch

A companion page, [`cross-stitch/`](cross-stitch/) (live at <https://epimono.github.io/Jacquard-Weave-Visualizer/cross-stitch/>), does the same for cross stitch: type or paint a chart of letters (A–P, one per thread colour; `.` is bare fabric), see it stitched on Aida and tiled, and read the thread key with lengths and skeins. Charts can also come from an image (k-means colours, optional dither), the cellular automaton or an OEIS sequence, which it shares with the weave app.

## Run, test, deploy

- **Run:** open `index.html` in a browser. It is plain HTML, CSS and JavaScript, with no build step. Only the OEIS card uses the network, and only when you ask it to fetch a sequence.
- **Test:** open `tests/index.html`.
- **Deploy:** GitHub Pages from the repository root. The pre-commit hook (`.githooks`, which runs `tools/stamp-version.sh`) stamps the asset versions.

Project details, design decisions and status are in [PROJECT.md](PROJECT.md).
