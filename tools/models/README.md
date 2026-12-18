# Model pipeline

Turns character art into the rigged, animated 3D models the game's 3D
character layer uses (`js/render3d.js`, on with `?3d` in the game's address).
Claude runs these steps; Danny reviews the results.

## One-time setup

1. A Meshy account on a paid plan (the API refuses free accounts).
2. Create an API key in Meshy (account settings → API), and paste it as the
   only line of a new text file saved as `tools/models/meshy_key.txt`
   (TextEdit: Format → Make Plain Text before saving). The file is gitignored,
   so the key never reaches GitHub. Don't paste the key into chat.
3. `npm install` in this folder (Claude does this; `node_modules` is gitignored).

## Making a character

1. Add the character to `characters.json`: its art, `biped` or `quadruped`,
   height, and a prompt describing a full-body front view. The portraits are
   waist-up, so the first step paints a full-body picture to model from.
2. `node generate.mjs concept <id>` → `review/<id>_concept.png`. A few credits.
   **Review point 1:** is this the right character, head to feet, hands empty?
3. `node generate.mjs model <id>` → 3D model, rig, idle + walk animations,
   processed into `assets/models/<id>.glb`, listed in
   `assets/models/manifest.json` with status `pending`.
4. **Review point 2:** open `models.html` (in the game folder, or on the live
   site) and look at it turning, walking and from the game's angle. Then try it
   in the game with `?3d`. Approved models get status `approved`.

## Other tools

- `node process.mjs --id <id> --in <file.glb> --idle <clip> --walk <clip>`
  processes any GLB (from Meshy's website, an asset pack, Blender): keeps only
  the two clips, drops held props (`--drop-mesh`), compresses, and updates the
  manifest. The current placeholders were made this way.
- `node generate.mjs library biped walk` lists Meshy's animation ids.

## Manifest fields (`assets/models/manifest.json`)

- `src`, `height` (written by process.mjs), `status`: placeholder / pending /
  approved / rejected, `source`.
- `heightMul`: size relative to a standard person (Gaffer 0.55).
- `walkSpeed`: map pixels per second the walk clip is made for; sets how fast
  the legs move.
- `yaw`: degrees to turn the model if it doesn't face forward.
