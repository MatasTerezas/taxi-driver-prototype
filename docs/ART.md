# ART — style guide (one page)

> 2026-12-05 · companion to DESIGN §13. The hero cab (`art/cab.blend`) is the reference for everything below.

## Look
Cosy, sunny, toy-like low poly. The yellow cab is the star; the town is a soft pastel backdrop with a darker road, so cars and passengers pop.
**No textures** on models: colour comes from one shared vertex-colour palette. No post-processing; depth comes from light, fog and blob shadows.

## Palette (sRGB hex; source of truth: `src/config/render.ts`)
| Use | Hex |
|---|---|
| Asphalt / lane marks / sidewalk | `#5C6170` / `#F3EFE2` / `#D9D2C4` |
| Grass / park / hedge / tree crown / trunk | `#9DCF7A` / `#8CC96B` / `#5E9E4C` / `#6FB35A` / `#8A6448` |
| Water | `#6CC3D9` |
| Buildings (pick per building) | `#F4C7A1` `#F6E2B3` `#C9E2D0` `#BCD6EE` `#F2B8B8` `#E8D3F0` `#FBE0C4` |
| Garage / garage pad | `#E07B54` / `#F2B632` |
| Cab paint (default; shop tints `Paint`) | `#FFC83A` (Taxi Yellow); Cherry `#EC5A64`, Mint `#5FD3A8`, Sky `#5AA9E6`, Grape `#A07EE6` |
| Cab glass / trim / chequer dark / cream | `#46506C` / `#3A3A48` / `#2B2B35` / `#FFF6E0` |
| Roof sign / headlights / brake lights / tyres / hubs | `#FF6B4A` / `#FFF3CF` / `#D8453A` / `#2E2F38` / `#D8D4CB` |
| Passenger outfits / skin | `#E86A92` `#3FB59A` `#9B6AD6` `#F08A3C` `#4AA3DF` / `#F2C9A8` |

Rules: saturation stays mid (pastel) except gameplay signals (cab, sign, route `#39D7FF`, drop zone `#5BE37D`, ring `#FFE066`). Darks are blue-grey, never pure black.

## Light (same in Blender preview and in game)
- Sun from the south-west, high: direction toward the sun (game, x east / y up / z south) = **(−0.45, 1, 0.35)**, warm `#FFF1D6`, intensity 2.1. In Blender: a Sun light pointing along −(−0.45, −0.35, 1) (the `art/*.blend` files already have it).
- Hemisphere sky `#CFE8FF` / ground `#B59F86`, 1.25. Fog and background `#BFE3EE`.
- Judge assets under this light only; never tune a colour under a different light.

## Shape language and proportions
- **Rounded, chunky, soft bevels:** every box gets a bevel of ~5–12% of its smallest side (1–3 segments). No knife-sharp edges, no thin spikes.
- **Toy proportions:** big cabins, big wheels poking out of the body, oversized readable details (roof sign, lights, chequer stripe). Silhouettes must read from the 55°, ~50–100 m game camera.
- **Big flat colour areas**, details as separate coloured shapes (not texture). Smooth shading with sharp edges from angle (42°).

## Scale and axes
- 1 Blender unit = 1 m. Origin at the base centre (ground = 0). Apply scale/rotation before export.
- Blender: Z up, **front faces −Y**, left side is +X → glTF/game: Y up, **forward +Z**, left +X.
- Cab: 3.96 × 2.18 × 2.0 m incl. bumpers/wheels (collision: two r = 1 m circles ±0.85 m). Road tile 10 m; lane ~5 m; door 2 m; people ~1.7 m (read bigger: heads 1.2× real).

## Triangle budgets (per asset, visible)
Cab ~3k (built: **2,856**) · character ~800 · building ~1k · prop ≤ 300 · road tile ≤ 200. Scene ≤ 100k (DESIGN §12).

## Naming, materials, nodes
- **Exactly two material names exist:** `Palette` (vertex colours, attribute `Color`, base colour from a Color Attribute node; everything) and `Paint` (cab body panels only, white base colour; the game sets its colour). No other materials, no textures.
- Node names in PascalCase, fixed per asset type. Cab: `Cab` (root) → `Body` (Paint), `Trim`, `TaxiSign`, `Headlights`, `BrakeLights`, `Wheel_FL`/`Wheel_FR`/`Wheel_RL`/`Wheel_RR` (origin at the axle centre). The loader (`src/render/cabModel.ts`) requires these names.
- Parts that never move separately and share `Palette` are merged in-engine into one draw call.

## Pipeline
1. Model in Blender (MCP); save `art/<asset>.blend` (committed).
2. Export glTF binary: selected hierarchy, Y up, apply modifiers, vertex colours from material → `art/<asset>.raw.glb` (gitignored).
3. `npm run assets:cab` (gltf-transform optimize: meshopt + quantize, no join/flatten/palette/simplify) → `public/assets/<asset>.glb`.
4. In game: the placeholder shows first; the model swaps in when loaded and the placeholder stays if loading fails.

## CC0 kits: candidates (licenses checked on the official pages, 2026-12-05; nothing downloaded yet)
Kenney's support page: "all game assets on the asset pages are public domain licensed (CC0)". Each Quaternius page below shows "CC0".

| Need | Pick | Why | Watch out |
|---|---|---|---|
| Roads (straight, corner, T, cross) | **Kenney City Kit (Roads)**, 90 assets, CC0 | Modular tile set matching our grid; low poly | Rescale to 10 m tiles; Kenney models usually use a small colormap texture → bake to vertex colours on import (formats/style to confirm after download) |
| Buildings | **Kenney City Kit (Suburban)**, 40, and **(Commercial)**, 50, CC0 | Same family as the roads, so one style; suburban fits "cosy" | Recolour to the pastel building list; keep ≤ 1k tris; tall commercial blocks only downtown |
| Trees, bushes, rocks | **Kenney Nature Kit**, 330, CC0 | Simple faceted low poly, same family | Pick 3–4 trees; recolour to the palette |
| Traffic cars (Should) | **Kenney Car Kit**, 45, CC0; alt. **Quaternius Cars Pack**, 8, CC0, untextured flat colours | Car Kit matches the city kits; Quaternius cars are already flat-colour | Traffic must stay visually below the hero cab: muted colours, no roof sign |
| Rejected for now | Quaternius Ultimate Stylized Nature (textures + normal maps), Ultimate Buildings (atlas textures), Downtown City MegaKit (textured; only part free) | Textures break the one-palette rule and add GPU memory | — |

Every pack used gets listed in `docs/CREDITS.md` (CC0 only; no CC-BY even if a site mixes licenses).
