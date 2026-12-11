"""
Hero assets (phase 9, DESIGN §13, docs/ART.md): garage, characters, landmarks, traffic cars, modelled from
bevelled primitives on the shared `Palette` material (vertex colours, no textures) -> art/hero.blend ->
art/hero.raw.glb -> `npm run assets:hero` -> public/assets/hero.glb.

Run inside Blender (Blender MCP): HERO_REPO = r"<repo>"; exec(open(HERO_REPO + r"\art\hero_build.py").read())

Axes as ART.md: 1 unit = 1 m, Blender Z up, front faces -Y (game +Z, south, toward the camera), origin at the
base centre. Every exported mesh is one node with the name the game looks up (`src/config/heroArt.ts`).
"""
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

REPO = globals().get("HERO_REPO") or (os.path.dirname(os.path.dirname(bpy.data.filepath)) if bpy.data.filepath else None)
if not REPO:
    raise RuntimeError("Set HERO_REPO to the repository root before running hero_build.py")


def hx(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


# ART.md palette (sRGB). Pure white is the tint key (never used here except on purpose: KEY).
C = {
    "cream": "#FFF6E0", "wall": "#F6E2B3", "wallShade": "#E9DCC6", "garage": "#E07B54", "pad": "#F2B632",
    "trim": "#3A3A48", "trimMid": "#5A5A68", "trimLight": "#7A7A86", "dark": "#2B2B35", "glass": "#BCD6EE",
    "asphalt": "#5C6170", "concrete": "#B9B2A6", "door": "#D9D2C4", "doorRib": "#C9C1B3", "tyre": "#2E2F38",
    "hub": "#D8D4CB", "red": "#D8453A", "sign": "#FF6B4A", "wood": "#B88A6E", "woodDark": "#8A6448",
    "rope": "#E9DCC6", "water": "#6CC3D9", "skin": "#F2C9A8", "hair": "#6B4A3A", "white": "#FFFFFF",
}
KEY = "#FFFFFF"


def palette_material():
    m = bpy.data.materials.get("Palette")
    if m:
        return m
    m = bpy.data.materials.new("Palette")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 1.0
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Color"
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    return m


def _finish(bm, color):
    """bmesh -> a new object with one corner colour."""
    me = bpy.data.meshes.new("part")
    bm.to_mesh(me)
    bm.free()
    col = me.color_attributes.new("Color", "BYTE_COLOR", "CORNER")
    c = hx(C.get(color, color))
    for d in col.data:
        d.color_srgb = (c[0], c[1], c[2], 1.0)
    ob = bpy.data.objects.new("part", me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def box(size, loc, color, bevel=0.08, rot=(0, 0, 0)):
    """A bevelled box, size (x, y, z) m, `loc` = centre of its base (z = bottom)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2] + size[2] / 2))
    b = min(bevel, min(size) * 0.45)
    if b > 0.004:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=b, segments=1, affect="EDGES", profile=0.5)
    m = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X")
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return _finish(bm, color)


def cyl(radius, depth, loc, color, segs=10, axis="Z", bevel=0.0, rot=None):
    """A cylinder of `depth` along `axis`, `loc` = centre (for Z: centre of its base)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=radius, radius2=radius, depth=depth)
    if axis == "Z":
        bmesh.ops.translate(bm, vec=Vector((0, 0, depth / 2)), verts=bm.verts)
    if bevel > 0:
        caps = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-5]
        bmesh.ops.bevel(bm, geom=caps, offset=bevel, segments=1, affect="EDGES", profile=0.5)
    r = Matrix.Identity(4)
    if axis == "X":
        r = Matrix.Rotation(math.pi / 2, 4, "Y")
    elif axis == "Y":
        r = Matrix.Rotation(math.pi / 2, 4, "X")
    if rot:
        r = Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X") @ r
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(loc)) @ r, verts=bm.verts)
    return _finish(bm, color)


def cone(r1, r2, depth, loc, color, segs=8):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r1, radius2=r2, depth=depth)
    bmesh.ops.translate(bm, vec=Vector((loc[0], loc[1], loc[2] + depth / 2)), verts=bm.verts)
    return _finish(bm, color)


def ball(radius, loc, color, rings=4, segs=8, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    for v in bm.verts:
        v.co = Vector((v.co.x * scale[0] + loc[0], v.co.y * scale[1] + loc[1], v.co.z * scale[2] + loc[2]))
    return _finish(bm, color)


def node(name, parts, origin=(0, 0, 0)):
    """Joins parts into one triangulated mesh named `name` on the Palette material; geometry relative to `origin`."""
    if len(parts) > 1:
        # MCP runs scripts from a timer, outside any window context: join needs an explicit one.
        win = bpy.context.window_manager.windows[0]
        with bpy.context.temp_override(window=win, screen=win.screen, view_layer=bpy.context.view_layer, active_object=parts[0],
                                       selected_objects=parts, selected_editable_objects=parts):
            bpy.ops.object.join()
    ob = parts[0]
    ob.name = name
    ob.data.name = name
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.translate(bm, vec=-Vector(origin), verts=bm.verts)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.materials.clear()
    me.materials.append(palette_material())
    ob.location = Vector(origin)
    return ob


# --------------------------------------------------------------------------------------------------------------
# B1 Garage (2 x 1 tiles, 20 x 10 m; the pad lies south of it). Front (doors) faces -Y = game south = the camera.
# Body inside the 1.3 m sidewalk inset: 17.4 x 7.4 m. Two open bays; one roller-door node rolls up into the lintel.
# --------------------------------------------------------------------------------------------------------------
GARAGE = {"w": 17.4, "d": 7.4, "h": 4.6, "bayW": 6.4, "bayH": 3.4, "bayDepth": 2.6, "pillar": 1.5, "roofRise": 1.6}


def prism_x(width, tri, loc, color):
    """A triangle in the YZ plane (three (y, z) points) extruded `width` along X, centred on loc."""
    bm = bmesh.new()
    vs = [bm.verts.new((-width / 2, y, z)) for y, z in tri] + [bm.verts.new((width / 2, y, z)) for y, z in tri]
    bm.faces.new(vs[0:3][::-1])
    bm.faces.new(vs[3:6])
    for i in range(3):
        j = (i + 1) % 3
        bm.faces.new((vs[i], vs[j], vs[3 + j], vs[3 + i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return _finish(bm, color)


def gable_roof(w, d, eave, rise, color="garage", ridge_color="cream"):
    """Two slabs meeting at a ridge along X (front slope faces -Y, the camera), gable ends in wall colour."""
    half = d / 2
    ang = math.atan2(rise, half)
    slab = math.hypot(half, rise) + 0.15
    parts = []
    for s in (-1, 1):
        # slab centre half-way up its slope, tilted about X
        parts.append(box((w, slab, 0.28), (0, s * half / 2, eave + rise / 2 - 0.14), color, 0.08, rot=(-s * ang, 0, 0)))
    parts.append(box((w + 0.1, 0.5, 0.22), (0, 0, eave + rise - 0.05), ridge_color, 0.08))
    parts.append(prism_x(w - 0.7, [(-half + 0.35, 0.0), (half - 0.35, 0.0), (0.0, rise - 0.1)], (0, 0, eave), "wallShade"))
    return parts


def wrench_on_slope(d, eave, rise):
    """A flat cream wrench (open jaw top-right, ring bottom-left) lying on the front roof slope."""
    half = d / 2
    ang = math.atan2(rise, half)
    up = Vector((0, math.cos(ang), math.sin(ang)))       # up the slope
    n = Vector((0, -math.sin(ang), math.cos(ang)))       # slope normal (toward the camera)
    mid = Vector((0, -half / 2, eave + rise / 2 + 0.16))  # slope surface, half-way up

    def at(u, v, lift=0.0):
        return mid + Vector((u, 0, 0)) + up * v + n * lift

    def flat(sx, sy, u, v, color, spin=0.0, lift=0.0):
        # a thin box on the slope: size along the roof (sx) and up the slope (sy), spun about the slope normal
        ob = box((sx, sy, 0.1), (0, 0, 0), color, 0.03)
        m = Matrix.Translation(at(u, v, lift)) @ Matrix.Rotation(ang, 4, "X") @ Matrix.Rotation(spin, 4, "Z")
        ob.data.transform(m)
        return ob

    k = 1.25  # overall size: reads at the widest driving zoom
    parts = [flat(4.4 * k, 0.8 * k, 0, 0, "cream", spin=math.radians(18))]
    # Open jaw: a C of six blocks around the top-right end, opening to the upper right.
    for i in range(6):
        a = math.radians(70 + i * 45)
        parts.append(flat(0.6 * k, 0.55 * k, (2.55 + math.cos(a) * 0.66) * k, (0.8 + math.sin(a) * 0.53) * k, "cream", spin=a))
    # Ring end: a cream disc with a roof-coloured hole.
    parts.append(cyl(0.7 * k, 0.1, (0, 0, 0), "cream", segs=12))
    parts[-1].data.transform(Matrix.Translation(at(-2.45 * k, -0.78 * k)) @ Matrix.Rotation(ang, 4, "X"))
    parts.append(cyl(0.32 * k, 0.12, (0, 0, 0), "garage", segs=10))
    parts[-1].data.transform(Matrix.Translation(at(-2.45 * k, -0.78 * k, 0.02)) @ Matrix.Rotation(ang, 4, "X"))
    return parts


def build_garage():
    G = GARAGE
    hw, hd = G["w"] / 2, G["d"] / 2
    front = -hd                     # front face (y)
    back_of_bay = front + G["bayDepth"]
    mid = G["w"] - 2 * G["pillar"] - 2 * G["bayW"]   # middle pillar width
    parts = []
    # Main block behind the bays, and the roof slab with an overhang.
    parts.append(box((G["w"], G["d"] - G["bayDepth"], G["h"]), (0, (back_of_bay + hd) / 2, 0), "wall", 0.12))
    parts += gable_roof(G["w"] + 0.6, G["d"] + 0.9, G["h"], G["roofRise"])
    # Pillars between and beside the bays (cream), the fascia lintel above (garage orange) with a cream stripe.
    xs = [-hw + G["pillar"] / 2, 0.0, hw - G["pillar"] / 2]
    ws = [G["pillar"], mid, G["pillar"]]
    for x, w in zip(xs, ws):
        parts.append(box((w, G["bayDepth"], G["bayH"]), (x, front + G["bayDepth"] / 2, 0), "wall", 0.1))
    parts.append(box((G["w"], G["bayDepth"], G["h"] - G["bayH"]), (0, front + G["bayDepth"] / 2, G["bayH"]), "garage", 0.12))
    parts.append(box((G["w"] + 0.05, 0.1, 0.18), (0, front - 0.02, G["bayH"] + 0.35), "cream", 0.03))
    # Bay interiors: dark back wall, concrete floor, a yellow lift in the left bay, tyres and a red toolbox right.
    bx = [-hw + G["pillar"] + G["bayW"] / 2, hw - G["pillar"] - G["bayW"] / 2]
    for x in bx:
        parts.append(box((G["bayW"], 0.08, G["bayH"]), (x, back_of_bay - 0.05, 0), "dark", 0.0))
        parts.append(box((G["bayW"], G["bayDepth"], 0.04), (x, front + G["bayDepth"] / 2, 0), "concrete", 0.0))
        parts.append(box((G["bayW"] - 0.2, 0.08, 0.6), (x, back_of_bay - 0.12, 1.4), "trimMid", 0.02))  # tool board
        for k in (-1, 0, 1):
            parts.append(box((0.35, 0.1, 0.35), (x + k * 0.9, back_of_bay - 0.18, 1.52), "garage" if k else "pad", 0.03))
    lx = bx[0]
    for s in (-1, 1):
        parts.append(box((0.32, 0.32, 2.6), (lx + s * 1.9, front + 1.4, 0), "pad", 0.06))
        parts.append(box((1.3, 0.22, 0.14), (lx + s * 1.35, front + 1.4, 1.1), "pad", 0.04))
    rx = bx[1]
    for k in range(3):
        parts.append(cyl(0.42, 0.26, (rx + 1.9, back_of_bay - 0.6, 0.02 + k * 0.27), "tyre", segs=10, bevel=0.04))
        parts.append(cyl(0.2, 0.28, (rx + 1.9, back_of_bay - 0.6, 0.01 + k * 0.27), "hub", segs=8))
    parts.append(box((1.2, 0.6, 0.9), (rx - 1.8, back_of_bay - 0.45, 0), "red", 0.06))
    parts.append(box((1.24, 0.64, 0.08), (rx - 1.8, back_of_bay - 0.45, 0.9), "trim", 0.02))
    # Side windows (visible from the 55 degree camera on the east and west walls).
    for s in (-1, 1):
        for y in (back_of_bay + 0.9, back_of_bay + 2.6):
            parts.append(box((0.08, 1.2, 1.1), (s * (hw + 0.02), y, 1.6), "glass", 0.02))
    # The landmark read from the game camera: a big cream wrench laid on the roof slope that faces it.
    parts += wrench_on_slope(G["d"] + 0.9, G["h"], G["roofRise"])
    parts.append(box((0.8, 0.8, 1.2), (-5.6, 2.2, G["h"] + 0.4), "wallShade", 0.08))  # chimney, back slope
    parts.append(box((1.0, 1.0, 0.12), (-5.6, 2.2, G["h"] + 1.6), "trim", 0.04))
    body = node("Garage_Body", parts)

    # Roller doors (both bays): ribbed panels, origin at the top of the opening, so the game rolls them up by
    # scaling about it (closed before O3, open after; DESIGN §7 tiers).
    top = G["bayH"]
    door = []
    for x in bx:
        door.append(box((G["bayW"] - 0.1, 0.14, G["bayH"] - 0.02), (x, front + 0.12, 0.02), "door", 0.03))
        for k in range(6):
            door.append(box((G["bayW"] - 0.2, 0.06, 0.08), (x, front + 0.03, 0.35 + k * 0.52), "doorRib", 0.0))
        door.append(box((0.9, 0.05, 0.14), (x, front + 0.02, 0.6), "trim", 0.02))  # handle
    door_ob = node("Garage_Door", door, origin=(0, 0, top))
    return [body, door_ob]


# --------------------------------------------------------------------------------------------------------------
# B2 Characters: one chunky rig shared by the driver, every passenger and the scarf owner. Separate nodes so the
# game animates them (walk swing, wave, hop-in): torso, head, one arm (used twice, pivot at the shoulder), one leg
# (used twice, pivot at the hip), and accessories that ride on the torso. Pure white (KEY) is the tint key: the
# game colours it per instance (shirt on the torso and sleeves, hair on the head, trousers on the legs, beanie),
# so variants are palette swaps plus an accessory, all instanced. Pivots: heroArt.ts `character`.
# --------------------------------------------------------------------------------------------------------------
CHAR = {"hipX": 0.15, "hipZ": 0.5, "shoulderX": 0.4, "shoulderZ": 1.08, "neckZ": 1.14}


def build_characters():
    K = KEY
    out = []
    # Torso: a rounded shirt block, a dark belt, a skin neck. The waist overlaps the legs' tops.
    t = [box((0.66, 0.42, 0.66), (0, 0, 0.46), K, 0.14),
         box((0.68, 0.44, 0.09), (0, 0, 0.46), "trim", 0.04),
         cyl(0.12, 0.1, (0, 0, 1.1), "skin", segs=8)]
    out.append(node("Char_Torso", t))
    # Head: big and square (toy proportions, reads from the 55 degree camera), hair cap and back in KEY.
    nz = CHAR["neckZ"]
    h = [box((0.58, 0.52, 0.54), (0, 0, nz + 0.04), "skin", 0.15),
         box((0.62, 0.56, 0.18), (0, 0.02, nz + 0.46), K, 0.08),
         box((0.62, 0.22, 0.36), (0, 0.18, nz + 0.16), K, 0.08),
         box((0.08, 0.04, 0.11), (-0.13, -0.26, nz + 0.3), "dark", 0.0),
         box((0.08, 0.04, 0.11), (0.13, -0.26, nz + 0.3), "dark", 0.0),
         box((0.1, 0.03, 0.05), (-0.2, -0.26, nz + 0.17), "#F2A0A0", 0.0),
         box((0.1, 0.03, 0.05), (0.2, -0.26, nz + 0.17), "#F2A0A0", 0.0),
         box((0.08, 0.08, 0.1), (0, -0.28, nz + 0.2), "#E8B898", 0.02)]
    out.append(node("Char_Head", h))
    # Arm (right side, pivot at the shoulder): sleeve in KEY, a skin hand.
    sx, sz = CHAR["shoulderX"], CHAR["shoulderZ"]
    a = [box((0.2, 0.22, 0.46), (sx, 0, sz - 0.42), K, 0.07),
         ball(0.11, (sx, 0, sz - 0.5), "skin", rings=4, segs=6)]
    out.append(node("Char_Arm", a))
    # Leg (right side, pivot at the hip): trousers in KEY, a dark shoe poking forward.
    hx_, hz = CHAR["hipX"], CHAR["hipZ"]
    l = [box((0.24, 0.26, hz - 0.06), (hx_, 0, 0.08), K, 0.06),
         box((0.26, 0.36, 0.12), (hx_, -0.05, 0), "dark", 0.04)]
    out.append(node("Char_Leg", l))

    # Accessories (on the torso's frame; the head doesn't turn on its own).
    top = nz + 0.55
    out.append(node("Acc_TopHat", [cyl(0.38, 0.05, (0, 0, top), "dark", segs=12),
                                   cyl(0.25, 0.42, (0, 0, top + 0.04), "dark", segs=10),
                                   cyl(0.26, 0.08, (0, 0, top + 0.08), "red", segs=10)]))
    # Driver's cab cap: yellow crown, dark visor, a checker band (black / cream).
    cap = [box((0.64, 0.58, 0.17), (0, 0.01, top - 0.04), "#FFC83A", 0.07),
           box((0.5, 0.28, 0.05), (0, -0.38, top - 0.03), "trim", 0.02)]
    for i in range(6):
        cap.append(box((0.1, 0.02, 0.07), (-0.25 + i * 0.1, -0.29, top + 0.01), "dark" if i % 2 else "cream", 0.0))
    out.append(node("Acc_Cap", cap))
    # Grandma: a grey bun and round glasses.
    out.append(node("Acc_Bun", [ball(0.17, (0, 0.12, top + 0.1), "#D9D6CF", rings=4, segs=8),
                                box((0.16, 0.03, 0.14), (-0.13, -0.28, nz + 0.3), "#C9A227", 0.03),
                                box((0.16, 0.03, 0.14), (0.13, -0.28, nz + 0.3), "#C9A227", 0.03),
                                box((0.1, 0.03, 0.03), (0, -0.28, nz + 0.32), "#C9A227", 0.0),
                                box((0.5, 0.06, 0.24), (0, -0.2, 0.86), "#F7E7C6", 0.05)]))  # shawl
    # Groom: white shirt front, black bow tie, a red buttonhole flower.
    out.append(node("Acc_Bowtie", [box((0.22, 0.04, 0.42), (0, -0.21, 0.66), "cream", 0.03),
                                   box((0.12, 0.05, 0.1), (-0.07, -0.24, 1.0), "dark", 0.02),
                                   box((0.12, 0.05, 0.1), (0.07, -0.24, 1.0), "dark", 0.02),
                                   ball(0.06, (0.2, -0.23, 0.95), "red", rings=3, segs=6)]))
    # Thrill seeker: dark shades and a hair quiff (KEY: takes the hair colour).
    out.append(node("Acc_Shades", [box((0.5, 0.05, 0.12), (0, -0.28, nz + 0.27), "dark", 0.03),
                                   box((0.3, 0.3, 0.16), (0, -0.1, top + 0.02), K, 0.08)]))
    # Photographer: a camera on a strap across the chest.
    out.append(node("Acc_Camera", [box((0.32, 0.16, 0.2), (0, -0.27, 0.72), "dark", 0.04),
                                   cyl(0.07, 0.08, (0.04, -0.38, 0.82), "glass", segs=8, axis="Y"),
                                   box((0.08, 0.05, 0.06), (-0.09, -0.27, 0.92), "red", 0.0),
                                   box((0.06, 0.44, 0.06), (0.3, 0, 0.98), "trim", 0.0, rot=(0, 0, 0))]))
    # Friends / regulars: a beanie (KEY: its own colour) with a pompom.
    out.append(node("Acc_Beanie", [box((0.64, 0.58, 0.22), (0, 0.01, top - 0.08), K, 0.1),
                                   ball(0.09, (0, 0.01, top + 0.16), "cream", rings=3, segs=6)]))
    # Scarf owner: the returned scarf, wrapped twice with a hanging end.
    out.append(node("Acc_Scarf", [box((0.56, 0.5, 0.14), (0, 0, 1.0), "#E8483B", 0.06),
                                  box((0.14, 0.06, 0.34), (0.14, -0.26, 0.7), "#E8483B", 0.03)]))
    return out


# --------------------------------------------------------------------------------------------------------------
# B3 Landmarks. Storefront: a striped awning (KEY stripes: the game tints them per shop) hung on a facade; the
# errand props stand on the sidewalk beside the stop (<= 300 tris, ~2 m tall so they read from the camera).
# Static landmarks: bakery bread sign, park fountain and bench, harbour pier, boat, crates, lamp, bollard.
# Origins at the base centre; front (-Y) faces the road / the water (game +z before the game turns them).
# --------------------------------------------------------------------------------------------------------------
def post(h, color="trim", r=0.06):
    return cyl(r, h, (0, 0, 0), color, segs=6)


def on_post(parts, h=1.1, color="trim"):
    """A prop on a short post with a round foot, so it reads as a sign, not litter."""
    return [cyl(0.32, 0.08, (0, 0, 0), "trimMid", segs=10), post(h, color)] + parts


def build_landmarks():
    out = []
    # Awning: 3.2 m wide, projecting 1.2 m from the wall at 2.5-2.9 m, scalloped front, a cream sign board above.
    aw = []
    n = 8
    w = 3.2
    for i in range(n):
        x = -w / 2 + w / n * (i + 0.5)
        col = KEY if i % 2 == 0 else "cream"
        aw.append(box((w / n, 1.25, 0.08), (x, -0.62, 2.62), col, 0.0, rot=(-0.32, 0, 0)))
        aw.append(box((w / n, 0.06, 0.26), (x, -1.22, 2.18), col, 0.0))
    aw.append(box((w + 0.1, 0.12, 0.1), (0, -0.02, 2.92), "trim", 0.03))
    aw.append(box((2.4, 0.14, 0.62), (0, -0.04, 3.05), "cream", 0.06))
    aw.append(box((2.5, 0.1, 0.72), (0, 0.02, 3.0), "trim", 0.04))
    out.append(node("Shop_Awning", aw))

    gold, blue = "#F2C94C", "#4AA3DF"
    # Jeweller: a giant gold ring with a blue gem.
    ring = []
    for k in range(10):
        a = k / 10 * math.tau
        ring.append(box((0.22, 0.16, 0.28), (math.cos(a) * 0.42, 0, 1.75 + math.sin(a) * 0.42 - 0.14), gold, 0.0, rot=(0, -a, 0)))
    ring.append(cone(0.2, 0.0, 0.24, (0, 0, 2.2), blue, segs=6))
    ring.append(cone(0.2, 0.12, 0.1, (0, 0, 2.12), blue, segs=6))
    out.append(node("Prop_Ring", on_post(ring, 1.3)))
    # Florist: a bucket stand with three bunches.
    fl = [box((1.1, 0.5, 0.5), (0, 0, 0), "wood", 0.05)]
    for i, (x, c) in enumerate([(-0.32, "red"), (0.0, "#FFD166"), (0.32, "#E86A92")]):
        fl.append(cyl(0.16, 0.34, (x, 0, 0.5), "#4AA3DF", segs=8))
        fl.append(cyl(0.03, 0.4, (x, 0, 0.8), "#3FB59A", segs=4))
        fl.append(ball(0.2, (x, 0, 1.3), c, rings=3, segs=6))
        fl.append(ball(0.14, (x + 0.12, -0.08, 1.18), c, rings=3, segs=6))
    out.append(node("Prop_Flowers", fl))
    # Gift shop: three stacked boxes with ribbons.
    gf = []
    for (sz, z, c, rz) in [(0.8, 0, "#E86A92", 0.0), (0.62, 0.8, "#4AA3DF", 0.4), (0.46, 1.42, "#FFD166", -0.3)]:
        gf.append(box((sz, sz, sz * (1 if z == 0 else 0.78)), (0, 0, z), c, 0.04, rot=(0, 0, rz)))
        h = sz * (1 if z == 0 else 0.78)
        gf.append(box((sz + 0.02, 0.1, h + 0.02), (0, 0, z - 0.01), "cream", 0.0, rot=(0, 0, rz)))
        gf.append(box((0.1, sz + 0.02, h + 0.02), (0, 0, z - 0.01), "cream", 0.0, rot=(0, 0, rz)))
    gf.append(ball(0.12, (-0.08, 0, 1.82), "cream", rings=3, segs=6))
    gf.append(ball(0.12, (0.08, 0, 1.82), "cream", rings=3, segs=6))
    out.append(node("Prop_Gift", gf))
    # Balloons: a bunch of five on strings, tied to a weight.
    bl = [box((0.3, 0.3, 0.2), (0, 0, 0), "trim", 0.04)]
    for (x, y, z, c) in [(0, 0, 2.3, "red"), (-0.36, 0.1, 2.05, "#4AA3DF"), (0.36, -0.05, 2.1, "#FFD166"), (-0.15, -0.2, 2.6, "#E86A92"), (0.2, 0.15, 2.65, "#3FB59A")]:
        bl.append(ball(0.28, (x, y, z), c, rings=4, segs=8, scale=(1, 1, 1.2)))
        bl.append(box((0.02, 0.02, z - 0.45), (x * 0.5, y * 0.5, 0.2), "cream", 0.0))
    out.append(node("Prop_Balloons", bl))
    # Photo spot: a big camera on a tripod.
    cm = [box((0.06, 0.06, 1.35), (x, y, 0), "trim", 0.0, rot=(rx, ry, 0)) for (x, y, rx, ry) in
          [(0.25, 0.15, 0.2, 0.3), (-0.25, 0.15, 0.2, -0.3), (0, -0.3, -0.3, 0)]]
    cm += [box((0.9, 0.5, 0.6), (0, 0, 1.25), "dark", 0.08),
           cyl(0.24, 0.3, (0, -0.35, 1.55), "trimMid", segs=10, axis="Y"),
           cyl(0.16, 0.32, (0, -0.37, 1.55), blue, segs=10, axis="Y"),
           box((0.26, 0.2, 0.14), (-0.22, 0, 1.85), "dark", 0.03),
           box((0.14, 0.1, 0.08), (0.28, -0.2, 1.85), "red", 0.02)]
    out.append(node("Prop_Camera", cm))
    # Skate shop: a mini quarter pipe with a board on its lip.
    sk = [prism_x(1.3, [(0.5, 0.0), (-0.5, 0.0), (0.5, 0.9)], (0, 0, 0), "#4AA3DF"),
          box((1.34, 0.12, 0.1), (0, 0.5, 0.9), "trim", 0.02),
          box((0.24, 0.9, 0.06), (0, -0.05, 0.52), "#FF5FA2", 0.03, rot=(0.73, 0, 0))]
    for y in (-0.3, 0.25):
        for x in (-0.08, 0.08):
            sk.append(cyl(0.05, 0.04, (x, y * 0.9 - 0.05, 0.52 + y * 0.8 - 0.04), "cream", segs=6, axis="X"))
    out.append(node("Prop_Skate", sk))
    # Ice cream: a giant cone sign (two scoops, a cherry).
    ic = [cone(0.08, 0.34, 1.0, (0, 0, 0.9), "#E0A96D", segs=8),
          ball(0.36, (0, 0, 2.05), "#FFD6E5", rings=4, segs=8),
          ball(0.3, (0, 0, 2.45), "#F7E7C6", rings=4, segs=8),
          ball(0.08, (0.05, 0, 2.78), "red", rings=3, segs=6)]
    out.append(node("Prop_IceCream", on_post(ic, 0.9)))
    # Lens shop: a telescope (a very long lens) on a post.
    ts_ = [cyl(0.12, 1.1, (0, 0, 0), "trimMid", segs=8),
           box((0.3, 0.3, 0.22), (0, 0, 1.1), "trim", 0.04),
           cyl(0.14, 0.9, (0, -0.05, 1.42), "#4AA3DF", segs=8, axis="Y", rot=(0.25, 0, 0)),
           cyl(0.19, 0.12, (0, -0.48, 1.53), "trimMid", segs=8, axis="Y", rot=(0.25, 0, 0)),
           cyl(0.32, 0.06, (0, 0, 0), "trimMid", segs=10)]
    out.append(node("Prop_Telescope", ts_))
    # Candles: a big birthday candle on a cake.
    cd = [cyl(0.55, 0.45, (0, 0, 0), "#FFD6E5", segs=12),
          cyl(0.57, 0.1, (0, 0, 0.42), "#E8577E", segs=12),
          cyl(0.14, 1.1, (0, 0, 0.5), "#4AA3DF", segs=8),
          cone(0.12, 0.0, 0.32, (0, 0, 1.62), "#FFB347", segs=6),
          cone(0.06, 0.0, 0.18, (0, 0, 1.64), "#FFE066", segs=6)]
    out.append(node("Prop_Candle", cd))
    # Pizza: a big slice sign (crust, cheese, pepperoni) on a post.
    pz = []
    sl = bmesh.new()
    vs = [sl.verts.new(v) for v in [(-0.55, 0, 2.2), (0.55, 0, 2.2), (0, 0, 1.15), (-0.55, 0.12, 2.2), (0.55, 0.12, 2.2), (0, 0.12, 1.15)]]
    sl.faces.new((vs[0], vs[2], vs[1]))
    sl.faces.new((vs[3], vs[4], vs[5]))
    for i in range(3):
        j = (i + 1) % 3
        sl.faces.new((vs[i], vs[j], vs[3 + j], vs[3 + i]))
    bmesh.ops.recalc_face_normals(sl, faces=sl.faces)
    pz.append(_finish(sl, "#FFD166"))
    pz.append(box((1.2, 0.2, 0.18), (0, 0.06, 2.16), "#E0A96D", 0.06))
    for (x, z) in [(-0.2, 1.95), (0.18, 1.9), (0.0, 1.55)]:
        pz.append(cyl(0.09, 0.04, (x, -0.02, z), "red", segs=8, axis="Y"))
    out.append(node("Prop_Pizza", on_post(pz, 1.2)))
    # Bakery: a giant loaf sign on a post.
    br = [ball(0.5, (0, 0, 1.75), "#E0A96D", rings=4, segs=8, scale=(1.3, 0.7, 0.6))]
    for x in (-0.3, 0.0, 0.3):
        br.append(box((0.08, 0.5, 0.06), (x, -0.02, 2.02), "#F7E7C6", 0.0, rot=(0, 0.5, 0)))
    out.append(node("Prop_Bread", on_post(br, 1.4)))

    # Park: a two-tier fountain and a bench.
    fo = [cyl(1.6, 0.45, (0, 0, 0), "concrete", segs=12, bevel=0.06),
          cyl(1.4, 0.06, (0, 0, 0.36), "water", segs=12),
          cyl(0.22, 1.1, (0, 0, 0.4), "concrete", segs=8),
          cyl(0.7, 0.16, (0, 0, 1.2), "concrete", segs=10, bevel=0.04),
          cyl(0.58, 0.05, (0, 0, 1.33), "water", segs=10),
          cone(0.16, 0.04, 0.5, (0, 0, 1.36), "water", segs=6)]
    out.append(node("Park_Fountain", fo))
    be = [box((1.6, 0.5, 0.1), (0, 0, 0.42), "wood", 0.03), box((1.6, 0.1, 0.45), (0, 0.24, 0.55), "wood", 0.03)]
    for x in (-0.65, 0.65):
        be.append(box((0.1, 0.5, 0.42), (x, 0, 0), "trim", 0.02))
    out.append(node("Park_Bench", be))

    # Harbour: a pier (extends to -Y, into the water), a moored boat, crates, a lamp, a bollard.
    L = 9.0
    pi = [box((3.0, L, 0.18), (0, -L / 2, 0.22), "wood", 0.03)]
    for k in range(1, 9):
        pi.append(box((3.02, 0.05, 0.02), (0, -k * L / 9, 0.4), "woodDark", 0.0))
    for y in (-1.5, -L / 2, -L + 0.3):
        for x in (-1.4, 1.4):
            pi.append(cyl(0.14, 1.4, (x, y, -1.0), "woodDark", segs=6))
    pi.append(box((0.1, L, 0.5), (1.45, -L / 2, 0.4), "rope", 0.0))
    out.append(node("Harbour_Pier", pi))
    bo = [box((2.0, 5.0, 0.9), (0, 0, -0.3), KEY, 0.25),
          box((2.1, 5.1, 0.14), (0, 0, 0.55), "cream", 0.05),
          box((1.8, 4.7, 0.05), (0, 0, 0.5), "wood", 0.0),
          box((1.3, 1.4, 1.0), (0, 0.6, 0.55), "cream", 0.1),
          box((1.4, 1.5, 0.12), (0, 0.6, 1.55), "red", 0.04),
          box((1.32, 0.05, 0.4), (0, -0.11, 1.0), "glass", 0.0),
          cyl(0.05, 1.6, (0, -1.6, 0.55), "trim", segs=6),
          box((0.04, 0.8, 0.5), (0, -1.6, 1.4), "#FFD166", 0.0)]  # pennant
    out.append(node("Harbour_Boat", bo))
    cr = [box((0.8, 0.8, 0.7), (0, 0, 0), "wood", 0.04), box((0.8, 0.8, 0.7), (0.85, 0.1, 0), "#B88A6E", 0.04, rot=(0, 0, 0.2)),
          box((0.7, 0.7, 0.6), (0.4, 0.05, 0.7), "woodDark", 0.04, rot=(0, 0, -0.15)),
          cyl(0.32, 0.8, (-0.8, 0.2, 0), "#4AA3DF", segs=8), cyl(0.34, 0.06, (-0.8, 0.2, 0.25), "trim", segs=8)]
    out.append(node("Harbour_Crates", cr))
    lp = [cyl(0.2, 0.25, (0, 0, 0), "trim", segs=8), cyl(0.07, 3.4, (0, 0, 0.2), "trim", segs=6),
          box((0.34, 0.34, 0.44), (0, 0, 3.55), "#FFE9A8", 0.05), box((0.5, 0.5, 0.1), (0, 0, 4.0), "trim", 0.04),
          box((0.4, 0.4, 0.06), (0, 0, 3.52), "trim", 0.02)]
    out.append(node("Harbour_Lamp", lp))
    bd = [cyl(0.2, 0.5, (0, 0, 0), "trim", segs=8), cyl(0.27, 0.08, (0, 0, 0.5), "trim", segs=8)]
    out.append(node("Harbour_Bollard", bd))
    return out


# --------------------------------------------------------------------------------------------------------------
# B4 Traffic cars: three shapes sized to the traffic collision (1.9 m wide, 3.6-4.3 m long; radius 1.15 in
# config/traffic.ts), body in KEY (the game tints it pastel per car) so the yellow cab stays the hero. Same
# chunky bevelled language as the cab, but no roof sign, no checker band, different silhouettes.
# --------------------------------------------------------------------------------------------------------------
def wheels(xs, ys, r=0.36, w=0.26):
    out = []
    for x in xs:
        for y in ys:
            out.append(cyl(r, w, (x, y, r), "tyre", segs=10, axis="X", bevel=0.04))
            out.append(cyl(r * 0.5, w + 0.02, (x, y, r), "hub", segs=8, axis="X"))
    return out


def lights(y_front, y_back, z, half_w=0.62):
    out = []
    for s in (-1, 1):
        out.append(box((0.32, 0.06, 0.16), (s * half_w, y_front - 0.02, z), "#FFF1B8", 0.03))
        out.append(box((0.3, 0.06, 0.14), (s * half_w, y_back + 0.02, z), "red", 0.03))
    return out


def build_cars():
    out = []
    W = 1.9
    # Hatchback: short and round, a big rear window, 3.6 m.
    L = 3.6
    h = [box((W, L, 0.62), (0, 0, 0.32), KEY, 0.22),
         box((W - 0.2, 2.1, 0.5), (0, 0.25, 0.9), "glass", 0.18),
         box((W - 0.3, 1.6, 0.14), (0, 0.4, 1.38), KEY, 0.07),
         box((0.12, 2.0, 0.42), (-(W - 0.2) / 2 + 0.02, 0.25, 0.92), KEY, 0.0),
         box((0.12, 2.0, 0.42), ((W - 0.2) / 2 - 0.02, 0.25, 0.92), KEY, 0.0),
         box((W + 0.04, 0.2, 0.22), (0, -L / 2 + 0.06, 0.3), "trimMid", 0.06),
         box((W + 0.04, 0.2, 0.22), (0, L / 2 - 0.06, 0.3), "trimMid", 0.06)]
    h += wheels((-0.86, 0.86), (-1.1, 1.15)) + lights(-L / 2, L / 2, 0.72)
    out.append(node("Car_Hatch", h))
    # Sedan: long bonnet and boot, a low cabin in the middle, 4.1 m.
    L = 4.1
    se = [box((W, L, 0.55), (0, 0, 0.32), KEY, 0.2),
          box((W - 0.24, 2.1, 0.46), (0, 0.15, 0.85), "glass", 0.18),
          box((W - 0.34, 1.3, 0.14), (0, 0.2, 1.27), KEY, 0.07),
          box((0.12, 1.9, 0.38), (-(W - 0.24) / 2 + 0.02, 0.15, 0.87), KEY, 0.0),
          box((0.12, 1.9, 0.38), ((W - 0.24) / 2 - 0.02, 0.15, 0.87), KEY, 0.0),
          box((W + 0.04, 0.2, 0.22), (0, -L / 2 + 0.06, 0.3), "trimMid", 0.06),
          box((W + 0.04, 0.2, 0.22), (0, L / 2 - 0.06, 0.3), "trimMid", 0.06)]
    se += wheels((-0.86, 0.86), (-1.3, 1.3)) + lights(-L / 2, L / 2, 0.68)
    out.append(node("Car_Sedan", se))
    # Van: a tall box with a short nose, side stripe, roof rack, 4.3 m.
    L = 4.3
    va = [box((W, L - 0.7, 1.6), (0, 0.35, 0.3), KEY, 0.2),
          box((W, 0.9, 0.75), (0, -L / 2 + 0.45, 0.3), KEY, 0.2),
          box((W - 0.1, 0.5, 0.6), (0, -L / 2 + 0.95, 1.05), "glass", 0.08, rot=(0.35, 0, 0)),
          box((W + 0.02, 2.6, 0.16), (0, 0.5, 1.0), "cream", 0.02),
          box((0.08, 2.0, 0.08), (-0.6, 0.7, 1.92), "trim", 0.0),
          box((0.08, 2.0, 0.08), (0.6, 0.7, 1.92), "trim", 0.0),
          box((1.3, 0.08, 0.06), (0, 0.0, 1.94), "trim", 0.0),
          box((1.3, 0.08, 0.06), (0, 1.4, 1.94), "trim", 0.0),
          box((W + 0.04, 0.2, 0.22), (0, -L / 2 + 0.06, 0.3), "trimMid", 0.06),
          box((W + 0.04, 0.2, 0.22), (0, L / 2 - 0.06, 0.3), "trimMid", 0.06)]
    for s in (-1, 1):
        va.append(box((0.04, 0.7, 0.45), (s * (W / 2 + 0.01), -L / 2 + 1.25, 1.2), "glass", 0.02))
    va += wheels((-0.86, 0.86), (-1.35, 1.4)) + lights(-L / 2, L / 2, 0.7)
    out.append(node("Car_Van", va))
    return out


GROUPS = [build_garage, build_characters, build_landmarks, build_cars]


def run():
    bpy.ops.wm.read_homefile(use_empty=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for b in list(coll):
            coll.remove(b)
    report = []
    built = []
    for g in GROUPS:
        built += g()
    for ob in built:
        me = ob.data
        ext = [max(v.co[i] for v in me.vertices) - min(v.co[i] for v in me.vertices) for i in range(3)]
        report.append(f"{ob.name}: {len(me.polygons)} tris, {ext[0]:.2f} x {ext[1]:.2f} x {ext[2]:.2f} m")
    # Same sun as the other art files (ART.md).
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3
    sun.rotation_euler = Vector((-0.45, -0.35, 1.0)).to_track_quat("Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(sun)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(REPO, "art", "hero.blend"))
    bpy.ops.object.select_all(action="DESELECT")
    for ob in built:
        ob.select_set(True)
    win = bpy.context.window_manager.windows[0]
    with bpy.context.temp_override(window=win, screen=win.screen, view_layer=bpy.context.view_layer,
                                   active_object=built[0], selected_objects=built):
        bpy.ops.export_scene.gltf(
            filepath=os.path.join(REPO, "art", "hero.raw.glb"),
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_vertex_color="ACTIVE",
            export_materials="EXPORT",
            export_normals=True,
            export_texcoords=False,
        )
    print("\n".join(report))


run()
