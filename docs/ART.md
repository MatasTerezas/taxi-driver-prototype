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
| Kit house roofs (one per house, phase 8) | `#D98C8C` `#C98466` `#7F9CC7` `#A890CF` `#6FA6A0` `#B88A6E` `#C7A27C` |
| Kit house walls / trim / glass / brick | cream ramp `#E9DCC6`→`#FFF6E0` / `#3A3A48`→`#7A7A86` (3 steps) / `#BCD6EE` / `#E07B54` |
| Garage / garage pad | `#E07B54` / `#F2B632` |
| Cab paint (default; shop tints `Paint`) | `#FFC83A` (Taxi Yellow); Cherry `#EC5A64`, Mint `#5FD3A8`, Sky `#5AA9E6`, Grape `#A07EE6` |
| Cab glass / trim / chequer dark / cream | `#46506C` / `#3A3A48` / `#2B2B35` / `#FFF6E0` |
| Roof sign / headlights / brake lights / tyres / hubs | `#FF6B4A` / `#FFF3CF` / `#D8453A` / `#2E2F38` / `#D8D4CB` |
| Passenger outfits / skin | `#E86A92` `#3FB59A` `#9B6AD6` `#F08A3C` `#4AA3DF` / `#F2C9A8` |

Rules: saturation stays mid (pastel) except gameplay signals (cab, sign, route `#39D7FF`, drop zone `#5BE37D`, ring `#FFE066`). Darks are blue-grey, never pure black. No green roofs (they read as park or drop zone).

**Tint key (phase 8):** a kit vertex coloured pure white `#FFFFFF` takes the instance's colour in game (house roofs, tree crowns, bushes), so a few models give a varied town at one draw call each. Pure white is reserved for this; nothing else may use it.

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
Cab ~3k (built: **2,856**) · character ~800 (built: body 676 + one accessory 68–192) · building ~1k (garage built 2.4k: it is the one landmark building) · prop ≤ 300 (built 56–344) · traffic car ~1k (built 836–992) · road tile ≤ 200. Scene ≤ 100k (DESIGN §12).

## Naming, materials, nodes
- **Kit pieces (town.glb):** one mesh per piece, named in `TOWN_PIECES` (`src/config/townArt.ts`): `Road_Straight`, `Road_Cross`, `Road_T`, `Road_Corner`, `Road_End`, `Lamp`, `House_A/H/I/M`, `Parasol`, `Tree_Round/Oak/Fat`, `Bush`, `Flowers_Red/Yellow`, `Rock`. Front faces +z (game); roads are 10 × 10 m tiles, 1 cm thick. The loader (`src/render/townKit.ts`) requires every name.
- **Exactly two material names exist:** `Palette` (vertex colours, attribute `Color`, base colour from a Color Attribute node; everything) and `Paint` (cab body panels only, white base colour; the game sets its colour). No other materials, no textures.
- Node names in PascalCase, fixed per asset type. Cab: `Cab` (root) → `Body` (Paint), `Trim`, `TaxiSign`, `Headlights`, `BrakeLights`, `Wheel_FL`/`Wheel_FR`/`Wheel_RL`/`Wheel_RR` (origin at the axle centre). The loader (`src/render/cabModel.ts`) requires these names.
- **Hero pieces (hero.glb, phase 9):** one mesh per name in `HERO_PIECES` (`src/config/heroArt.ts`), built by `art/hero_build.py`: `Garage_Body`, `Garage_Door` (rolls about the bay top); `Char_Torso`, `Char_Head`, `Char_Arm` (pivot: shoulder), `Char_Leg` (pivot: hip) and `Acc_TopHat/Cap/Bun/Bowtie/Shades/Camera/Beanie/Scarf`; `Shop_Awning`, `Prop_Ring/Flowers/Gift/Balloons/Camera/Skate/IceCream/Telescope/Candle/Pizza/Bread`, `Park_Fountain`, `Park_Bench`, `Harbour_Pier/Boat/Crates/Lamp/Bollard`; `Car_Hatch`, `Car_Sedan`, `Car_Van`. Geometry stays in model space (pivots from `heroArt.ts` are applied in game). A missing name only keeps that view's placeholder.
- **Tint key:** pure white vertices (`#FFFFFF`, never used as a real colour) take the instance colour in game: kit roofs and tree crowns, character shirts / hair / trousers, the beanie, the awning stripes, boat hulls, traffic car bodies. One material (`src/render/paletteMaterial.ts`) for the kit and the hero assets.
- Parts that never move separately and share `Palette` are merged in-engine into one draw call (the static landmarks: one mesh).

## Pipeline
1. Model in Blender (MCP); save `art/<asset>.blend` (committed).
2. Export glTF binary: selected hierarchy, Y up, apply modifiers, vertex colours from material → `art/<asset>.raw.glb` (gitignored).
3. `npm run assets:cab` / `npm run assets:town` / `npm run assets:hero` (gltf-transform optimize: meshopt + quantize, no join/flatten/palette/simplify) → `public/assets/<asset>.glb`.
   - **Town kit (phase 8):** zips in `art/kits/<pack>/` (gitignored), unpacked to `x/`; run `art/town_build.py` in Blender (MCP: `exec(open(...).read())`). It samples each face's atlas colour, remaps it to this palette by role, drops ground-facing faces, scales to metres (origin base centre) and writes `art/town.blend` + `art/town.raw.glb`.
   - **Hero assets (phase 9):** run `art/hero_build.py` in Blender (MCP: `HERO_REPO = r"<repo>"; exec(open(HERO_REPO + r"\art\hero_build.py").read())`). Everything is built from bevelled primitives on `Palette`, so a rebuild is one call; it writes `art/hero.blend` + `art/hero.raw.glb` and prints triangles and sizes per piece. 200 KB shipped.
4. In game: the placeholder shows first; the model swaps in when loaded and the placeholder stays if loading fails.
5. Before committing a `.blend` (phase 10): `blender -b --factory-startup --python art/blend_clean.py -- art/<asset>.blend`. A `.blend` saved from the GUI keeps local absolute paths (file-browser directory, packed-image origins); the script removes them and drops unused data. Check: the decompressed file has no `C:\` string.

## Hero assets (phase 9, 2026-12-09): modelled, not from kits
CC0 first: the kits in use (Kenney City and Nature) have no garage, no characters with separate limbs and no errand icons, and every errand needed its own prop anyway. The candidate car packs (Kenney Car Kit, Quaternius Cars, table below) were not downloaded: three cars built from the same bevelled primitives as everything else were quicker than re-pointing another kit to the palette, and they share the cab's chunky language without its taxi cues. So the garage, characters, storefront props, landmarks and traffic cars were modelled in Blender via MCP (original, nothing to credit). Kit houses stay the shops: a stop gets an awning in its colour and an icon prop on the sidewalk (on the roof ridge for stops south of a road, phase 10), no new buildings.

## CC0 kits: used (phase 8, 2026-12-08)
Kenney City Kit Roads 2.2, Suburban 2.0, Commercial 2.1 (parasol only) and Nature Kit 2.1: licenses re-checked on each official page and in each zip's License.txt; listed in `docs/CREDITS.md`. Picked for the cosy suburban look (houses read as roofs from the game camera) and low triangle counts (houses 716–1,109, trees 48–170, road tiles 40–114). Commercial towers and the Car Kit are not used (phase 9 traffic cars were modelled, see above). Planters were dropped: every free paved spot in the map is drivable.

## CC0 kits: candidates (licenses checked on the official pages, 2026-12-05)
Kenney's support page: "all game assets on the asset pages are public domain licensed (CC0)". Each Quaternius page below shows "CC0".

| Need | Pick | Why | Watch out |
|---|---|---|---|
| Roads (straight, corner, T, cross) | **Kenney City Kit (Roads)**, 90 assets, CC0 | Modular tile set matching our grid; low poly | Rescale to 10 m tiles; Kenney models usually use a small colormap texture → bake to vertex colours on import (formats/style to confirm after download) |
| Buildings | **Kenney City Kit (Suburban)**, 40, and **(Commercial)**, 50, CC0 | Same family as the roads, so one style; suburban fits "cosy" | Recolour to the pastel building list; keep ≤ 1k tris; tall commercial blocks only downtown |
| Trees, bushes, rocks | **Kenney Nature Kit**, 330, CC0 | Simple faceted low poly, same family | Pick 3–4 trees; recolour to the palette |
| Traffic cars (Should) | **Kenney Car Kit**, 45, CC0; alt. **Quaternius Cars Pack**, 8, CC0, untextured flat colours | Car Kit matches the city kits; Quaternius cars are already flat-colour | Traffic must stay visually below the hero cab: muted colours, no roof sign |
| Rejected for now | Quaternius Ultimate Stylized Nature (textures + normal maps), Ultimate Buildings (atlas textures), Downtown City MegaKit (textured; only part free) | Textures break the one-palette rule and add GPU memory | — |

Every pack used gets listed in `docs/CREDITS.md` (CC0 only; no CC-BY even if a site mixes licenses).
