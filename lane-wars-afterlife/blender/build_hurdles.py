"""
Builds all 9 Style A "Low-Poly Haunted Carnival" Road Hurdles & Ghost Legion Hazards
in Blender 5.2 LTS:
  Core Road Hurdles:
    - jump_barrier.glb
    - slide_archway.glb
    - gold_coins.glb
  Ghost Legion Hazards:
    - yellow_tram.glb
    - dhaka_barricade.glb
    - spectral_pothole.glb
    - banana_peel.glb
    - jhumka_totem.glb
    - fake_coin.glb

Saves:
  - blender/lane_wars_hurdles.blend
  - blender/exports/<asset>.glb
  - blender/renders/hurdles_core.png
  - blender/renders/hazards_ghost.png
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
EXPORT_DIR = os.path.join(SCRIPT_DIR, "exports")
RENDER_DIR = os.path.join(SCRIPT_DIR, "renders")
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
BLEND_PATH = os.path.join(SCRIPT_DIR, "lane_wars_hurdles.blend")
for d in (EXPORT_DIR, RENDER_DIR, TEX_DIR):
    os.makedirs(d, exist_ok=True)


# ---------------------------------------------------------------------------
# Color & Procedural Image Texture helpers (packed cleanly for .blend & .glb!)
# ---------------------------------------------------------------------------

def hex_rgba(hex_str, a=1.0):
    h = hex_str.lstrip("#")
    r, g, b = int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0
    def s2l(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (s2l(r), s2l(g), s2l(b), a)


def make_stripe_image(name, w, h, rgb_a, rgb_b, stripe_px=48, slope=0.8):
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    pixels = [0.0] * (w * h * 4)
    for y in range(h):
        for x in range(w):
            band = int((x + y * slope) // stripe_px) % 2
            col = rgb_a if band == 0 else rgb_b
            i = (y * w + x) * 4
            pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3] = col[0], col[1], col[2], 1.0
    img.pixels.foreach_set(pixels)
    path = os.path.join(TEX_DIR, f"{name}.png")
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    img.pack()
    return img


def make_vortex_image(name, size=256):
    img = bpy.data.images.new(name=name, width=size, height=size, alpha=False)
    pixels = [0.0] * (size * size * 4)
    cx = size * 0.5
    for y in range(size):
        for x in range(size):
            dx, dy = (x - cx) / cx, (y - cx) / cx
            r = math.sqrt(dx * dx + dy * dy)
            ang = math.atan2(dy, dx)
            swirl = 0.5 + 0.5 * math.sin(ang * 4.0 + r * 14.0)
            core = max(0.0, 1.0 - r * 1.4)
            edge = max(0.0, 1.0 - max(0.0, r - 0.65) / 0.35)
            # Blend electric cyan center -> violet swirl arms -> dark abyss edge
            rr = min(1.0, (0.28 + 0.52 * swirl * (1.0 - r * 0.5) + 0.35 * core) * edge)
            gg = min(1.0, (0.14 + 0.42 * core + 0.45 * swirl * max(0.0, 0.7 - r)) * edge)
            bb = min(1.0, (0.45 + 0.55 * swirl * 0.8 + 0.55 * core) * edge)
            i = (y * size + x) * 4
            pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3] = rr, gg, bb, 1.0
    img.pixels.foreach_set(pixels)
    path = os.path.join(TEX_DIR, f"{name}.png")
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    img.pack()
    return img


def make_mat(name, rgba, roughness=0.72, metallic=0.0, emission_rgba=None, emission_strength=0.0, alpha=1.0):
    mat = bpy.data.materials.new(name=name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Alpha"].default_value = alpha
    if emission_rgba is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = emission_rgba
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def make_tex_mat(name, image, roughness=0.48, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if emission_strength > 0:
        links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_palette():
    purple_gold_img = make_stripe_image("stripe_purple_gold", 256, 128, (0.49, 0.14, 0.78), (0.95, 0.76, 0.25), 38, 1.0)
    dhaka_img = make_stripe_image("stripe_dhaka", 256, 64, (0.86, 0.16, 0.14), (0.96, 0.94, 0.90), 34, 1.0)
    vortex_img = make_vortex_image("pothole_vortex", 256)

    return {
        "wood": make_mat("Wood_Carved", hex_rgba("#603929"), roughness=0.84),
        "wood_dark": make_mat("Wood_Dark", hex_rgba("#3E2319"), roughness=0.88),
        "wood_plank": make_mat("Wood_Plank", hex_rgba("#6E4431"), roughness=0.82),
        "iron": make_mat("Wrought_Iron", hex_rgba("#2B2638"), roughness=0.42, metallic=0.78),
        "steel": make_mat("Steel_Rail", hex_rgba("#8D99AE"), roughness=0.32, metallic=0.88),
        "brass": make_mat("Antique_Brass", hex_rgba("#D6A03E"), roughness=0.32, metallic=0.84),
        "rope": make_mat("Hemp_Rope", hex_rgba("#A37B4E"), roughness=0.90),
        "gold_coin": make_mat("Gold_Coin", hex_rgba("#F7BE2C"), roughness=0.24, metallic=0.88,
                              emission_rgba=hex_rgba("#F59E0B"), emission_strength=0.35),
        "fake_coin": make_mat("Fake_Coin", hex_rgba("#B56BFF"), roughness=0.26, metallic=0.80,
                              emission_rgba=hex_rgba("#9333EA"), emission_strength=1.4),
        "cyan_glow": make_mat("Cyan_Glow", hex_rgba("#C8FCFF"), roughness=0.18,
                              emission_rgba=hex_rgba("#36E2FF"), emission_strength=6.5),
        "amber_glow": make_mat("Amber_Glow", hex_rgba("#FFF3C4"), roughness=0.18,
                               emission_rgba=hex_rgba("#FF9F33"), emission_strength=7.0),
        "magenta_cloth": make_mat("Dhaka_Magenta", hex_rgba("#D946EF"), roughness=0.72,
                                  emission_rgba=hex_rgba("#A21CAF"), emission_strength=0.45),
        "violet_glow": make_mat("Violet_Glow", hex_rgba("#DFB8FF"), roughness=0.25,
                                emission_rgba=hex_rgba("#A855F7"), emission_strength=4.5, alpha=0.72),
        "ghost_wisp": make_mat("Ghost_Wisp", hex_rgba("#B8FCFF"), roughness=0.2,
                               emission_rgba=hex_rgba("#4BE7FF"), emission_strength=3.6, alpha=0.68),
        "tram_yellow": make_mat("Tram_Yellow", hex_rgba("#EAB308"), roughness=0.46, metallic=0.14),
        "tram_cream": make_mat("Tram_Cream", hex_rgba("#F5E8C7"), roughness=0.58),
        "tram_window": make_mat("Tram_Window", hex_rgba("#1A374C"), roughness=0.18, metallic=0.25,
                                emission_rgba=hex_rgba("#48CAE4"), emission_strength=0.85),
        "banana_yellow": make_mat("Banana_Yellow", hex_rgba("#FAD02C"), roughness=0.34),
        "banana_tip": make_mat("Banana_Tip", hex_rgba("#5C3D24"), roughness=0.80),
        "purple_gold_bar": make_tex_mat("PurpleGold_Stripe", purple_gold_img, roughness=0.40, emission_strength=0.25),
        "dhaka_stripe": make_tex_mat("Dhaka_Stripe", dhaka_img, roughness=0.62, emission_strength=0.05),
        "vortex": make_tex_mat("Spectral_Vortex", vortex_img, roughness=0.22, emission_strength=2.8),
        "pedestal": make_mat("Pedestal_Dark", hex_rgba("#1C152B"), roughness=0.38, metallic=0.45),
        "pedestal_gold": make_mat("Pedestal_Gold", hex_rgba("#C9973A"), roughness=0.32, metallic=0.82),
    }


# ---------------------------------------------------------------------------
# Mesh helpers
# ---------------------------------------------------------------------------

def get_col(name):
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def finish_obj(name, bm, mat, col, smooth=False, parent=None, uv_box=False):
    if uv_box and len(bm.faces) > 0:
        uv_layer = bm.loops.layers.uv.verify()
        for f in bm.faces:
            n = f.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for loop in f.loops:
                co = loop.vert.co
                if az >= ax and az >= ay:
                    loop[uv_layer].uv = (co.x * 0.45 + 0.5, co.y * 0.45 + 0.5)
                elif ay >= ax:
                    loop[uv_layer].uv = (co.x * 0.45 + 0.5, co.z * 0.45 + 0.5)
                else:
                    loop[uv_layer].uv = (co.y * 0.45 + 0.5, co.z * 0.45 + 0.5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = smooth
    obj = bpy.data.objects.new(name, mesh)
    if mat:
        obj.data.materials.append(mat)
    col.objects.link(obj)
    if parent:
        obj.parent = parent
    return obj


def loft_rings(bm, rings, cap_start=True, cap_end=True):
    vr = [[bm.verts.new(Vector(p)) for p in ring] for ring in rings]
    n = len(vr[0])
    for r in range(len(vr) - 1):
        for i in range(n):
            ni = (i + 1) % n
            bm.faces.new((vr[r][i], vr[r][ni], vr[r + 1][ni], vr[r + 1][i]))
    if cap_start:
        bm.faces.new(list(reversed(vr[0])))
    if cap_end:
        bm.faces.new(vr[-1])
    return vr


def oval_ring(center, rx, ry, segs=10, rot_euler=(0, 0, 0)):
    rot = Euler(rot_euler, 'XYZ').to_matrix()
    c = Vector(center)
    return [c + rot @ Vector((math.cos(2 * math.pi * i / segs) * rx, math.sin(2 * math.pi * i / segs) * ry, 0))
            for i in range(segs)]


def add_box(bm, center, size, rot_euler=(0, 0, 0)):
    res = bmesh.ops.create_cube(bm, size=1.0)
    m = (Matrix.Translation(Vector(center))
         @ Euler(rot_euler, 'XYZ').to_matrix().to_4x4()
         @ Matrix.Diagonal((size[0], size[1], size[2], 1.0)))
    bmesh.ops.transform(bm, matrix=m, verts=res["verts"])
    return res["verts"]


def add_tube(bm, pts, radii, segs=8, cap_start=True, cap_end=True):
    rings = []
    for idx, p in enumerate(pts):
        p = Vector(p)
        t = (Vector(pts[min(len(pts) - 1, idx + 1)]) - Vector(pts[max(0, idx - 1)])).normalized()
        ref = Vector((0, 1, 0)) if abs(t.y) < 0.85 else Vector((1, 0, 0))
        u = t.cross(ref).normalized()
        v = t.cross(u).normalized()
        r = radii[idx]
        rings.append([p + u * (math.cos(2 * math.pi * s / segs) * r) + v * (math.sin(2 * math.pi * s / segs) * r)
                      for s in range(segs)])
    return loft_rings(bm, rings, cap_start=cap_start, cap_end=cap_end)


def add_solid_grid(bm, grid, thickness=0.04, offset_dir=None):
    rows, cols = len(grid), len(grid[0])
    front = [[bm.verts.new(Vector(p)) for p in row] for row in grid]
    back = []
    for r in range(rows):
        b_row = []
        for c in range(cols):
            p = Vector(grid[r][c])
            if offset_dir is not None:
                n = Vector(offset_dir).normalized()
            else:
                pr = Vector(grid[min(rows - 1, r + 1)][c]) - Vector(grid[max(0, r - 1)][c])
                pc = Vector(grid[r][min(cols - 1, c + 1)]) - Vector(grid[r][max(0, c - 1)])
                n = pr.cross(pc)
                n = n.normalized() if n.length > 1e-6 else Vector((0, 1, 0))
            b_row.append(bm.verts.new(p - n * thickness))
        back.append(b_row)
    for r in range(rows - 1):
        for c in range(cols - 1):
            bm.faces.new((front[r][c], front[r][c + 1], front[r + 1][c + 1], front[r + 1][c]))
            bm.faces.new((back[r][c], back[r + 1][c], back[r + 1][c + 1], back[r][c + 1]))
    for c in range(cols - 1):
        bm.faces.new((front[0][c], back[0][c], back[0][c + 1], front[0][c + 1]))
        bm.faces.new((front[rows - 1][c], front[rows - 1][c + 1], back[rows - 1][c + 1], back[rows - 1][c]))
    for r in range(rows - 1):
        bm.faces.new((front[r][0], front[r + 1][0], back[r + 1][0], back[r][0]))
        bm.faces.new((front[r][cols - 1], back[r][cols - 1], back[r + 1][cols - 1], front[r + 1][cols - 1]))


def add_icosphere(bm, center, rx, ry, rz, subdiv=1):
    res = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    m = Matrix.Translation(Vector(center)) @ Matrix.Diagonal((rx, ry, rz, 1.0))
    bmesh.ops.transform(bm, matrix=m, verts=res["verts"])


def add_chevron_pair(name, direction, center, scale, mat, col, parent):
    """Builds crisp floating glowing double chevron (^^ or vv)."""
    bm = bmesh.new()
    sign = 1.0 if direction == "up" else -1.0
    for dz in (-0.22 * scale, 0.14 * scale):
        cx, cy, cz = center[0], center[1], center[2] + dz
        pts = [
            (cx - 0.36 * scale, cy, cz - sign * 0.22 * scale),
            (cx, cy, cz + sign * 0.16 * scale),
            (cx + 0.36 * scale, cy, cz - sign * 0.22 * scale),
        ]
        add_tube(bm, pts, [0.055 * scale] * 3, segs=6)
    return finish_obj(name, bm, mat, col, smooth=False, parent=parent)


def build_star_coin(name, loc, mat, col, parent, radius=0.42):
    """Beveled coin with true 3D raised 5-pointed star emblem on both faces!"""
    bm = bmesh.new()
    segs = 20
    # Outer beveled rim
    rings = [
        oval_ring((0, -0.08, 0), radius * 0.90, radius * 0.90, segs, (math.pi / 2, 0, 0)),
        oval_ring((0, -0.095, 0), radius, radius, segs, (math.pi / 2, 0, 0)),
        oval_ring((0, 0.095, 0), radius, radius, segs, (math.pi / 2, 0, 0)),
        oval_ring((0, 0.08, 0), radius * 0.90, radius * 0.90, segs, (math.pi / 2, 0, 0)),
    ]
    loft_rings(bm, rings)

    # Raised 5-point star on BOTH front (-Y) and back (+Y)
    for hy in (-1.0, 1.0):
        c_v = bm.verts.new((0, hy * 0.128, 0))
        star_v = []
        for i in range(10):
            a = math.pi / 2 + i * math.pi / 5
            r = radius * (0.64 if i % 2 == 0 else 0.28)
            star_v.append(bm.verts.new((math.cos(a) * r, hy * 0.105, math.sin(a) * r)))
        for i in range(10):
            ni = (i + 1) % 10
            if hy < 0:
                bm.faces.new((c_v, star_v[i], star_v[ni]))
            else:
                bm.faces.new((c_v, star_v[ni], star_v[i]))
    obj = finish_obj(name, bm, mat, col, smooth=False, parent=parent)
    obj.location = Vector(loc)
    return obj


def build_wood_deck(name, x, y, col, pal):
    bm = bmesh.new()
    for i in range(-3, 4):
        add_box(bm, (x, y + i * 0.28, 0.04), (1.75 + (i % 2) * 0.14, 0.24, 0.08))
    return finish_obj(name, bm, pal["wood_plank"], col, smooth=False)


# ---------------------------------------------------------------------------
# CORE ROAD HURDLES (Row 1)
# ---------------------------------------------------------------------------

def build_jump_barrier(pal, loc):
    col = get_col("Hurdle_JumpBarrier")
    root = bpy.data.objects.new("JumpBarrier_Root", None)
    col.objects.link(root)
    root.location = Vector(loc)

    bm_w = bmesh.new()
    bm_b = bmesh.new()
    for sx in (-1.15, 1.15):
        # Foot sled + gusset braces + stout vertical post
        add_box(bm_w, (sx, 0, 0.09), (0.30, 0.96, 0.18))
        add_box(bm_w, (sx, 0, 0.85), (0.28, 0.28, 1.45))
        # Diagonal wood braces front & back
        add_box(bm_w, (sx, -0.26, 0.34), (0.18, 0.14, 0.56), (0.58, 0, 0))
        add_box(bm_w, (sx, 0.26, 0.34), (0.18, 0.14, 0.56), (-0.58, 0, 0))

        # Brass corner caps, foot plates & rivets!
        add_box(bm_b, (sx, 0, 1.40), (0.34, 0.34, 0.34))
        add_box(bm_b, (sx, 0, 0.18), (0.33, 0.34, 0.12))
        add_icosphere(bm_b, (sx - 0.18 if sx < 0 else sx + 0.18, 0, 0.84), 0.16, 0.18, 0.18, 1)
        for ry in (-0.175, 0.175):
            add_icosphere(bm_b, (sx, ry, 1.48), 0.032, 0.032, 0.032, 1)
            add_icosphere(bm_b, (sx, ry, 1.32), 0.032, 0.032, 0.032, 1)

    # Thick carved top beam
    add_box(bm_w, (0, 0, 1.40), (2.78, 0.24, 0.30))
    finish_obj("JumpBarrier_Wood", bm_w, pal["wood"], col, smooth=False, parent=root)
    finish_obj("JumpBarrier_Brass", bm_b, pal["brass"], col, smooth=False, parent=root)

    # Purple & Gold diagonally striped horizontal cylinder crossbar
    bm_bar = bmesh.new()
    loft_rings(bm_bar, [
        oval_ring((-1.15, 0, 0.84), 0.165, 0.165, 16, (0, math.pi / 2, 0)),
        oval_ring((1.15, 0, 0.84), 0.165, 0.165, 16, (0, math.pi / 2, 0)),
    ])
    bar = finish_obj("JumpBarrier_StripeBar", bm_bar, pal["purple_gold_bar"], col, smooth=True, parent=root, uv_box=True)
    # Assign proper cylindrical UV wrapping so diagonal stripes spiral cleanly!
    uv_layer = bar.data.uv_layers.active.data
    for poly in bar.data.polygons:
        for li in poly.loop_indices:
            v = bar.data.vertices[bar.data.loops[li].vertex_index].co
            ang = math.atan2(v.z - 0.84, v.y) / (2.0 * math.pi) + 0.5
            uv_layer[li].uv = (v.x * 0.65, ang * 1.4)

    add_chevron_pair("JumpBarrier_Chevrons", "up", (0, -0.26, 0.42), 0.72, pal["cyan_glow"], col, root)
    return col, root


def build_slide_archway(pal, loc):
    col = get_col("Hurdle_SlideArchway")
    root = bpy.data.objects.new("SlideArchway_Root", None)
    col.objects.link(root)
    root.location = Vector(loc)

    bm_w = bmesh.new()
    bm_i = bmesh.new()
    bm_g = bmesh.new()

    for sx in (-1.38, 1.38):
        # Heavy stone/iron plinth + tall carved pillar + top capital
        add_box(bm_i, (sx, 0, 0.36), (0.58, 0.58, 0.72))
        add_box(bm_w, (sx, 0, 1.78), (0.44, 0.44, 2.38))
        add_box(bm_i, (sx, 0, 2.98), (0.62, 0.62, 0.22))
        # Spire finial atop each pillar
        loft_rings(bm_i, [
            oval_ring((sx, 0, 3.09), 0.16, 0.16, 6),
            oval_ring((sx, 0, 3.55), 0.015, 0.015, 6),
        ])

        # Mini wrought-iron side fence wings
        for fx in (sx + math.copysign(0.38, sx), sx + math.copysign(0.62, sx)):
            add_box(bm_i, (fx, 0, 0.46), (0.055, 0.055, 0.92))
            loft_rings(bm_i, [oval_ring((fx, 0, 0.92), 0.05, 0.05, 4), oval_ring((fx, 0, 1.08), 0.01, 0.01, 4)])
        add_box(bm_i, (sx + math.copysign(0.42, sx), 0, 0.76), (0.62, 0.06, 0.06))

        # Hanging glowing amber lantern on curved wrought-iron bracket!
        arm_pts = [
            (sx - math.copysign(0.22, sx), 0, 2.55),
            (sx - math.copysign(0.48, sx), 0, 2.66),
            (sx - math.copysign(0.56, sx), 0, 2.42),
        ]
        add_tube(bm_i, arm_pts, [0.042, 0.036, 0.03], segs=6)
        lx = sx - math.copysign(0.56, sx)
        loft_rings(bm_i, [oval_ring((lx, 0, 2.38), 0.16, 0.16, 6), oval_ring((lx, 0, 2.48), 0.04, 0.04, 6)])
        loft_rings(bm_g, [oval_ring((lx, 0, 2.02), 0.10, 0.10, 6), oval_ring((lx, 0, 2.34), 0.145, 0.145, 6)])
        loft_rings(bm_i, [oval_ring((lx, 0, 1.94), 0.04, 0.04, 6), oval_ring((lx, 0, 2.03), 0.12, 0.12, 6)])

    # Curved wooden arch bridge across top
    arch_pts = []
    for i in range(11):
        t = i / 10.0
        a = math.pi * (1.0 - t)
        arch_pts.append((math.cos(a) * 1.38, 0, 2.38 + math.sin(a) * 0.85))
    add_tube(bm_w, arch_pts, [0.22] * len(arch_pts), segs=6)

    # Ornate wrought-iron gothic crest spire atop arch center
    loft_rings(bm_i, [oval_ring((0, 0, 3.30), 0.14, 0.14, 6), oval_ring((0, 0, 4.02), 0.015, 0.015, 6)])
    for side in (-1, 1):
        scroll = [(side * 0.12, 0, 3.45), (side * 0.45, 0, 3.62), (side * 0.78, 0, 3.35), (side * 1.12, 0, 3.16)]
        add_tube(bm_i, scroll, [0.036] * 4, segs=5)
        loft_rings(bm_i, [oval_ring((side * 0.45, 0, 3.55), 0.08, 0.08, 4), oval_ring((side * 0.45, 0, 3.85), 0.01, 0.01, 4)])

    finish_obj("SlideArchway_Wood", bm_w, pal["wood"], col, smooth=False, parent=root)
    finish_obj("SlideArchway_Iron", bm_i, pal["iron"], col, smooth=False, parent=root)
    finish_obj("SlideArchway_Lanterns", bm_g, pal["amber_glow"], col, smooth=False, parent=root)

    # Glowing neon cyan slide-under crossbar at head height
    bm_bar = bmesh.new()
    add_box(bm_bar, (0, 0, 1.92), (2.42, 0.14, 0.18))
    finish_obj("SlideArchway_CyanBar", bm_bar, pal["cyan_glow"], col, smooth=False, parent=root)

    add_chevron_pair("SlideArchway_Chevrons", "down", (0, -0.18, 1.38), 0.78, pal["cyan_glow"], col, root)
    return col, root


def build_coin_arc(name, pal, loc, mat_coin):
    col = get_col(name)
    root = bpy.data.objects.new(f"{name}_Root", None)
    col.objects.link(root)
    root.location = Vector(loc)
    specs = [(-0.88, 0.0, 0.72), (0.0, 0.0, 1.10), (0.88, 0.0, 0.72)]
    for i, pos in enumerate(specs):
        c = build_star_coin(f"{name}_Coin_{i}", pos, mat_coin, col, root, radius=0.38)
        c.rotation_euler = (0, 0, 0.12 if i == 0 else -0.12 if i == 2 else 0.0)
    return col, root


# ---------------------------------------------------------------------------
# GHOST LEGION HAZARDS (Row 2)
# ---------------------------------------------------------------------------

def build_yellow_tram(pal, loc):
    col = get_col("Hazard_YellowTram")
    root = bpy.data.objects.new("YellowTram_Root", None)
    col.objects.link(root)
    root.location = Vector(loc)

    bm_y = bmesh.new()
    bm_c = bmesh.new()
    bm_i = bmesh.new()
    bm_w = bmesh.new()
    bm_g = bmesh.new()
    bm_m = bmesh.new()

    # Bogie chassis & 4 steel wheels
    add_box(bm_i, (0, 0, 0.34), (1.76, 3.65, 0.28))
    for sx in (-0.82, 0.82):
        for sy in (-1.15, 1.15):
            loft_rings(bm_i, [
                oval_ring((sx - 0.08, sy, 0.22), 0.22, 0.22, 12, (0, math.pi / 2, 0)),
                oval_ring((sx + 0.08, sy, 0.22), 0.22, 0.22, 12, (0, math.pi / 2, 0)),
            ])
    # Rounded front cowcatcher bumper
    add_box(bm_i, (0, -1.94, 0.28), (1.68, 0.24, 0.18))

    # Yellow lower body + cream window upper body + curved roof
    add_box(bm_y, (0, 0, 0.88), (1.88, 3.92, 0.86))
    add_box(bm_c, (0, 0, 1.72), (1.84, 3.84, 0.82))
    add_box(bm_i, (0, 0, 2.22), (1.76, 3.74, 0.22))
    add_box(bm_c, (0, 0, 2.40), (1.35, 3.12, 0.18))

    # Side glowing tram windows (5 per side!)
    for side in (-1, 1):
        for wy in (-1.28, -0.64, 0.0, 0.64, 1.28):
            add_box(bm_w, (side * 0.925, wy, 1.72), (0.04, 0.44, 0.56))
    # Front triple arched windscreens (-Y facing camera!)
    for wx in (-0.54, 0.0, 0.54):
        add_box(bm_w, (wx, -1.93, 1.72), (0.42, 0.05, 0.58))
    # Front glowing central vintage headlight!
    loft_rings(bm_g, [
        oval_ring((0, -1.97, 0.92), 0.20, 0.20, 12, (math.pi / 2, 0, 0)),
        oval_ring((0, -2.06, 0.92), 0.18, 0.18, 12, (math.pi / 2, 0, 0)),
    ])

    # Diamond pantograph lattice on roof!
    for sx in (-0.36, 0.36):
        add_tube(bm_i, [(sx, -0.35, 2.48), (sx, 0.08, 3.05), (sx, -0.35, 3.55)], [0.032] * 3, segs=5)
        add_tube(bm_i, [(sx, 0.35, 2.48), (sx, -0.08, 3.05), (sx, 0.35, 3.55)], [0.032] * 3, segs=5)
    add_box(bm_i, (0, 0.0, 3.56), (1.28, 0.09, 0.06))

    # Spectral swirling teal mist ribbons around wheels
    for side in (-1, 1):
        pts = [(side * 1.15, -1.6 + i * 0.8, 0.22 + (i % 2) * 0.18) for i in range(5)]
        add_tube(bm_m, pts, [0.12, 0.18, 0.14, 0.18, 0.08], segs=6)

    finish_obj("Tram_YellowBody", bm_y, pal["tram_yellow"], col, smooth=False, parent=root)
    finish_obj("Tram_CreamUpper", bm_c, pal["tram_cream"], col, smooth=False, parent=root)
    finish_obj("Tram_IronFrame", bm_i, pal["iron"], col, smooth=False, parent=root)
    finish_obj("Tram_Windows", bm_w, pal["tram_window"], col, smooth=False, parent=root)
    finish_obj("Tram_Headlight", bm_g, pal["amber_glow"], col, smooth=True, parent=root)
    finish_obj("Tram_SpectralMist", bm_m, pal["ghost_wisp"], col, smooth=True, parent=root)
    return col, root


def build_dhaka_barricade(pal, loc):
    col = get_col("Hazard_DhakaBarricade")
    root = bpy.data.objects.new("DhakaBarricade_Root", None)
    col.objects.link(root)
    root.location = Vector(loc)

    bm_w = bmesh.new()
    bm_r = bmesh.new()
    for sx in (-1.08, 1.08):
        add_box(bm_w, (sx, -0.22, 0.78), (0.18, 0.18, 1.65), (-0.26, 0, 0))
        add_box(bm_w, (sx, 0.22, 0.78), (0.18, 0.18, 1.65), (0.26, 0, 0))
        # Rope lashing rings at top cross joint
        add_tube(bm_r, oval_ring((sx, 0, 1.28), 0.19, 0.22, 10), [0.045] * 10, segs=5)
    finish_obj("Dhaka_Legs", bm_w, pal["wood"], col, smooth=False, parent=root)
    finish_obj("Dhaka_Rope", bm_r, pal["rope"], col, smooth=False, parent=root)

    # Red-and-white diagonally striped festival planks
    bm_pl = bmesh.new()
    add_box(bm_pl, (0, -0.24, 0.56), (2.78, 0.12, 0.28))
    add_box(bm_pl, (0, -0.14, 1.22), (2.78, 0.12, 0.28))
    finish_obj("Dhaka_StripePlanks", bm_pl, pal["dhaka_stripe"], col, smooth=False, parent=root, uv_box=True)

    # Draped magenta-cyan festive bunting cloth swagged across upper plank
    grid = []
    for r in range(4):
        v = r / 3.0
        row = []
        for c in range(7):
            u = (c / 6.0) * 2.0 - 1.0
            sag = (1.0 - u * u) * 0.44 * v
            row.append((u * 0.88, -0.28 - v * 0.04, 1.32 - sag - v * 0.12))
        grid.append(row)
    bm_cl = bmesh.new()
    add_solid_grid(bm_cl, grid, thickness=0.032)
    finish_obj("Dhaka_Bunting", bm_cl, pal["magenta_cloth"], col, smooth=False, parent=root)

    # Scalloped cyan hanging tassels along the bunting bottom hem + iron caps on mini lanterns!
    bm_gl = bmesh.new()
    bm_cap = bmesh.new()
    for c in range(1, 6):
        p = grid[-1][c]
        loft_rings(bm_gl, [
            oval_ring((p[0], p[1] - 0.01, p[2] - 0.02), 0.036, 0.036, 6),
            oval_ring((p[0], p[1] - 0.01, p[2] - 0.15), 0.012, 0.012, 6),
        ])
    for lx, lz in [(-0.98, 0.96), (0.98, 0.96)]:
        add_icosphere(bm_gl, (lx, -0.34, lz), 0.09, 0.09, 0.13, 1)
        add_box(bm_cap, (lx, -0.34, lz + 0.13), (0.14, 0.14, 0.04))
        add_box(bm_cap, (lx, -0.34, lz - 0.13), (0.12, 0.12, 0.04))
    finish_obj("Dhaka_MiniLanterns", bm_gl, pal["cyan_glow"], col, smooth=False, parent=root)
    finish_obj("Dhaka_LanternCaps", bm_cap, pal["iron"], col, smooth=False, parent=root)
    return col, root


def build_spectral_pothole(pal, loc):
    col = get_col("Hazard_SpectralPothole")
    root = bpy.data.objects.new("SpectralPothole_Root", None)
    col.objects.link(root)
    root.location = Vector(loc)

    # Broken wooden boardwalk ring
    bm_w = bmesh.new()
    segs = 10
    for i in range(segs):
        a = 2 * math.pi * i / segs
        r = 1.15 + (i % 2) * 0.10
        add_box(bm_w, (math.cos(a) * r, math.sin(a) * r, 0.07), (0.68, 0.44, 0.14), (0, 0, a + math.pi / 2))
    finish_obj("Pothole_PlankRing", bm_w, pal["wood_plank"], col, smooth=False, parent=root)

    # Swirling vortex disc with planar UV mapping
    bm_v = bmesh.new()
    v_ring = [bm_v.verts.new((math.cos(2 * math.pi * i / 20) * 1.04, math.sin(2 * math.pi * i / 20) * 1.04, 0.06))
              for i in range(20)]
    f = bm_v.faces.new(v_ring)
    uv_l = bm_v.loops.layers.uv.verify()
    for lp in f.loops:
        co = lp.vert.co
        lp[uv_l].uv = (co.x / 2.1 + 0.5, co.y / 2.1 + 0.5)
    finish_obj("Pothole_Vortex", bm_v, pal["vortex"], col, smooth=True, parent=root)

    # 3 cute rounded translucent cyan mini-ghost wisps with wavy tails & eyes!
    bm_gw = bmesh.new()
    bm_ge = bmesh.new()
    for gx, gy, gz, sc in [(-0.46, 0.06, 0.56, 0.22), (0.42, -0.14, 0.82, 0.19), (0.02, 0.24, 0.40, 0.16)]:
        loft_rings(bm_gw, [
            oval_ring((gx, gy, gz - sc * 1.15), sc * 0.16, sc * 0.16, 10),
            oval_ring((gx, gy, gz - sc * 0.45), sc * 0.78, sc * 0.72, 10),
            oval_ring((gx, gy, gz + sc * 0.25), sc * 0.86, sc * 0.82, 10),
            oval_ring((gx, gy, gz + sc * 0.78), sc * 0.48, sc * 0.45, 10),
        ])
        for ex in (-sc * 0.28, sc * 0.28):
            add_icosphere(bm_ge, (gx + ex, gy - sc * 0.72, gz + sc * 0.22), sc * 0.13, sc * 0.08, sc * 0.16, 1)
    finish_obj("Pothole_GhostWisps", bm_gw, pal["ghost_wisp"], col, smooth=True, parent=root)
    finish_obj("Pothole_WispEyes", bm_ge, pal["iron"], col, smooth=True, parent=root)
    return col, root


def build_banana_peel(pal, loc):
    col = get_col("Hazard_BananaPeel")
    root = bpy.data.objects.new("BananaPeel_Root", None)
    col.objects.link(root)
    root.location = Vector(loc)

    bm_y = bmesh.new()
    bm_t = bmesh.new()
    # Upright fluted banana stem
    add_tube(bm_y, [(0, 0, 0.62), (0.04, 0, 0.92), (0.08, 0, 1.05)], [0.16, 0.10, 0.06], segs=7)
    add_box(bm_t, (0.09, 0, 1.08), (0.09, 0.09, 0.08))

    # 3 gracefully curling wide banana peel petals!
    for i in range(3):
        a = i * (2.0 * math.pi / 3.0) + math.pi / 6
        dx, dy = math.cos(a), math.sin(a)
        sx, sy = -dy, dx
        grid = []
        for r in range(6):
            v = r / 5.0
            dist = 0.09 + v * 0.72
            z = 0.64 * ((1.0 - v) ** 1.35) + math.sin(v * math.pi) * 0.12 + 0.08
            w = 0.18 + math.sin(v * math.pi) * 0.14 - (v ** 2) * 0.08
            grid.append([
                (dx * dist - sx * w, dy * dist - sy * w, z),
                (dx * dist, dy * dist, z + 0.04),
                (dx * dist + sx * w, dy * dist + sy * w, z),
            ])
        add_solid_grid(bm_y, grid, thickness=0.042, offset_dir=(0, 0, 1))
        add_icosphere(bm_t, (dx * 0.84, dy * 0.84, 0.10), 0.065, 0.065, 0.055, 1)

    finish_obj("Banana_Peel", bm_y, pal["banana_yellow"], col, smooth=True, parent=root)
    finish_obj("Banana_Tips", bm_t, pal["banana_tip"], col, smooth=False, parent=root)

    # Glowing violet spectral aura ring encircling the peel
    bm_a = bmesh.new()
    loft_rings(bm_a, [
        oval_ring((0, 0, 0.10), 0.88, 0.88, 24),
        oval_ring((0, 0, 0.12), 1.06, 1.06, 24),
    ], cap_start=False, cap_end=False)
    finish_obj("Banana_SpectralAura", bm_a, pal["violet_glow"], col, smooth=True, parent=root)
    return col, root


def build_jhumka_totem(pal, loc):
    col = get_col("Hazard_JhumkaTotem")
    root = bpy.data.objects.new("JhumkaTotem_Root", None)
    col.objects.link(root)
    root.location = Vector(loc)

    bm_b = bmesh.new()
    bm_c = bmesh.new()

    # Contoured ornate brass carnival mask with sculpted nose, cheeks, ears & filigree!
    loft_rings(bm_b, [
        oval_ring((0, -0.02, 0.92), 0.32, 0.20, 12),
        oval_ring((0, -0.06, 1.24), 0.56, 0.30, 12),
        oval_ring((0, -0.08, 1.66), 0.62, 0.32, 12),
        oval_ring((0, -0.04, 2.02), 0.44, 0.24, 12),
    ])
    # Sculpted nose bridge & cheek ridges
    loft_rings(bm_b, [
        oval_ring((0, -0.34, 1.66), 0.06, 0.06, 6),
        oval_ring((0, -0.42, 1.36), 0.095, 0.075, 6),
        oval_ring((0, -0.34, 1.28), 0.05, 0.05, 6),
    ])
    # Glowing cyan filigree grin + chin collar
    add_tube(bm_c, [(-0.22, -0.30, 1.15), (0.0, -0.34, 1.10), (0.22, -0.30, 1.15)], [0.024, 0.030, 0.024], segs=5)

    # Sweeping crescent brass horns with collar rings!
    for side in (-1, 1):
        horn = [
            (side * 0.32, -0.02, 1.96),
            (side * 0.60, -0.02, 2.28),
            (side * 0.56, -0.06, 2.66),
            (side * 0.36, -0.08, 2.88),
        ]
        add_tube(bm_b, horn, [0.16, 0.13, 0.085, 0.032], segs=7)
        # Horn collar ring
        add_tube(bm_c, oval_ring((side * 0.42, -0.02, 2.08), 0.16, 0.16, 10, (0, side * 0.6, 0)), [0.025] * 10, segs=5)
        # Stylized ear flanges
        add_box(bm_b, (side * 0.64, -0.04, 1.56), (0.14, 0.10, 0.28), (0, side * 0.25, 0))
        # Cyan filigree cheek swirls & glowing almond eyes!
        add_icosphere(bm_c, (side * 0.24, -0.35, 1.58), 0.14, 0.055, 0.085, 1)
        add_tube(bm_c, [
            (side * 0.09, -0.34, 1.76),
            (side * 0.28, -0.33, 1.82),
            (side * 0.46, -0.25, 1.70),
        ], [0.028] * 3, segs=5)
        # Ornate tiered jhumka bell pendant!
        add_tube(bm_b, [(side * 0.66, -0.02, 1.44), (side * 0.66, -0.02, 1.18)], [0.025, 0.025], segs=5)
        loft_rings(bm_b, [
            oval_ring((side * 0.66, -0.02, 1.22), 0.10, 0.10, 8),
            oval_ring((side * 0.66, -0.02, 1.12), 0.18, 0.18, 8),
        ])
        loft_rings(bm_c, [
            oval_ring((side * 0.66, -0.02, 1.11), 0.12, 0.12, 8),
            oval_ring((side * 0.66, -0.02, 0.90), 0.21, 0.21, 8),
        ])

    # Center chin jhumka pendant + forehead gem crest
    add_tube(bm_b, [(0, -0.04, 0.90), (0, -0.04, 0.64)], [0.028, 0.028], segs=5)
    loft_rings(bm_b, [oval_ring((0, -0.04, 0.68), 0.11, 0.11, 8), oval_ring((0, -0.04, 0.56), 0.20, 0.20, 8)])
    loft_rings(bm_c, [oval_ring((0, -0.04, 0.55), 0.13, 0.13, 8), oval_ring((0, -0.04, 0.34), 0.22, 0.22, 8)])
    add_icosphere(bm_c, (0, -0.32, 1.98), 0.12, 0.075, 0.16, 1)

    finish_obj("Jhumka_BrassMask", bm_b, pal["brass"], col, smooth=False, parent=root)
    finish_obj("Jhumka_CyanAccents", bm_c, pal["cyan_glow"], col, smooth=True, parent=root)
    return col, root


# ---------------------------------------------------------------------------
# Studio Showcase Setup, GLB Export & Rendering
# ---------------------------------------------------------------------------

def setup_studio(pal):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 900
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Punchy'

    world = bpy.data.worlds.new("HurdleStudio")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = hex_rgba("#160E26")
    bg.inputs["Strength"].default_value = 0.88

    col_st = get_col("Studio")
    bm_fl = bmesh.new()
    v1 = bm_fl.verts.new((-28, -28, 0.0))
    v2 = bm_fl.verts.new((28, -28, 0.0))
    v3 = bm_fl.verts.new((28, 28, 0.0))
    v4 = bm_fl.verts.new((-28, 28, 0.0))
    bm_fl.faces.new((v1, v2, v3, v4))
    finish_obj("Studio_Floor", bm_fl, pal["pedestal"], col_st, smooth=False)

    lights = [
        ("KeyLight", (-6.0, -9.0, 9.0), (1.05, 0.0, -0.55), 1100, (1.0, 0.94, 0.86), 6.0),
        ("FillLight", (8.0, -7.0, 6.0), (1.15, 0.0, 0.72), 560, (0.80, 0.88, 1.0), 7.0),
        ("RimLight", (0.0, 8.0, 7.5), (1.15, 0.0, math.pi), 840, (0.88, 0.82, 1.0), 10.0),
    ]
    for name, loc, rot, energy, color, size in lights:
        ld = bpy.data.lights.new(name, type='AREA')
        ld.energy, ld.color, ld.size = energy, color, size
        lo = bpy.data.objects.new(name, ld)
        lo.location, lo.rotation_euler = Vector(loc), rot
        col_st.objects.link(lo)

    cd = bpy.data.cameras.new("MainCam")
    cd.lens = 40
    co = bpy.data.objects.new("MainCam", cd)
    col_st.objects.link(co)
    scene.camera = co
    return co, col_st


def aim(cam, loc, target):
    cam.location = Vector(loc)
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()


def export_glb(root, col, filename):
    bpy.ops.object.select_all(action='DESELECT')
    saved = root.location.copy()
    root.location = Vector((0, 0, 0))
    for obj in col.objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(EXPORT_DIR, filename),
        export_format='GLB',
        use_selection=True,
        export_yup=True,
    )
    root.location = saved
    bpy.ops.object.select_all(action='DESELECT')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    pal = create_palette()
    cam, col_st = setup_studio(pal)

    # Row 1 (Y = 0): Core Road Hurdles
    jb_c, jb_r = build_jump_barrier(pal, (-4.1, 0.0, 0.0))
    sa_c, sa_r = build_slide_archway(pal, (0.0, 0.0, 0.0))
    gc_c, gc_r = build_coin_arc("Hurdle_GoldCoins", pal, (4.1, 0.0, 0.0), pal["gold_coin"])
    deck_coins = build_wood_deck("Deck_Coins", 4.1, 0.0, col_st, pal)

    # Row 2 (Y = 6.2): Ghost Legion Hazards (neatly spaced lineup!)
    tr_c, tr_r = build_yellow_tram(pal, (-5.8, 6.2, 0.0))
    dh_c, dh_r = build_dhaka_barricade(pal, (-2.3, 6.2, 0.0))
    ph_c, ph_r = build_spectral_pothole(pal, (0.8, 6.2, 0.0))
    bn_c, bn_r = build_banana_peel(pal, (3.4, 6.2, 0.0))
    deck_banana = build_wood_deck("Deck_Banana", 3.4, 6.2, col_st, pal)
    jh_c, jh_r = build_jhumka_totem(pal, (5.9, 6.2, 0.0))
    fc_c, fc_r = build_coin_arc("Hazard_FakeCoins", pal, (8.6, 6.2, 0.0), pal["fake_coin"])

    # Export all 9 clean GLBs at world origin (straight-forward, zero showcase rotation!)
    exports = [
        (jb_r, jb_c, "jump_barrier.glb"),
        (sa_r, sa_c, "slide_archway.glb"),
        (gc_r, gc_c, "gold_coins.glb"),
        (tr_r, tr_c, "yellow_tram.glb"),
        (dh_r, dh_c, "dhaka_barricade.glb"),
        (ph_r, ph_c, "spectral_pothole.glb"),
        (bn_r, bn_c, "banana_peel.glb"),
        (jh_r, jh_c, "jhumka_totem.glb"),
        (fc_r, fc_c, "fake_coin.glb"),
    ]
    for root, col, fname in exports:
        export_glb(root, col, fname)

    # Angle tram nicely for showcase & viewport inspection after exporting straight GLB
    tr_r.rotation_euler = (0, 0, math.radians(-26))

    scene = bpy.context.scene
    # Render 1: Core Road Hurdles (hide Row 2 completely so background stays clean!)
    row2_cols = (tr_c, dh_c, ph_c, bn_c, jh_c, fc_c)
    for col in row2_cols:
        for o in col.objects:
            o.hide_render = True
    deck_banana.hide_render = True
    cam.data.lens = 38
    aim(cam, (0.0, -12.6, 3.15), (0.0, 0.0, 1.55))
    scene.render.filepath = os.path.join(RENDER_DIR, "hurdles_core.png")
    bpy.ops.render.render(write_still=True)

    # Render 2: ALL 6 Ghost Legion Hazards in one crisp wide lineup!
    for col in row2_cols:
        for o in col.objects:
            o.hide_render = False
    deck_banana.hide_render = False
    for col in (jb_c, sa_c, gc_c):
        for o in col.objects:
            o.hide_render = True
    deck_coins.hide_render = True
    cam.data.lens = 34
    aim(cam, (1.4, -10.4, 4.0), (1.35, 6.2, 1.25))
    scene.render.filepath = os.path.join(RENDER_DIR, "hazards_ghost.png")
    bpy.ops.render.render(write_still=True)

    for col in (jb_c, sa_c, gc_c):
        for o in col.objects:
            o.hide_render = False
    deck_coins.hide_render = False

    # Re-aim camera to frame BOTH rows neatly when opening in Blender!
    cam.data.lens = 36
    aim(cam, (1.3, -15.2, 6.8), (1.2, 3.1, 1.3))
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print("DONE:", BLEND_PATH)


if __name__ == "__main__":
    main()
