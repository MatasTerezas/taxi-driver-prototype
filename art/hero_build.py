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


GROUPS = [build_garage]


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
