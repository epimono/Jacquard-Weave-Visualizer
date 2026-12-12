# Jacquard Weave Visualizer

Type a sequence of binary codes. Each code is one weft pick, and digit k says whether warp end k is lifted (1) or not (0), left to right. The app draws the woven unit and its repeat, names the weave structure (plain, twill, satin, basket, rib…), turns images into jacquard designs, and keeps floats within a limit. It can also turn the light (silk damask flips), show the back of the cloth, add yarn texture and uneven pick spacing, blur the view as from a distance, map float lengths and weave regions, and show any pick or end from the side.

- **Run:** open `index.html` in a browser. There is no build step.
- **Test:** open `tests/index.html`.
- **Deploy:** GitHub Pages from the repository root.

Example: `1100 0110 0011 1001` is a 2/2 twill.

Project details, design decisions and status are in [PROJECT.md](PROJECT.md).
