"""
Builds the 3 Style A "Low-Poly Haunted Carnival" character models in Blender 5.2 LTS:
  - Red Lane (Circle):   Crimson Acrobat
  - Blue Lane (Square):  Cobalt Jester
  - Green Lane (Triangle): Emerald Masquerade

Saves:
  - blender/lane_wars_characters.blend (showcase pedestals + 3-point studio lighting)
  - blender/exports/red_acrobat.glb
  - blender/exports/blue_jester.glb
  - blender/exports/green_masquerade.glb
Renders multi-angle verification previews to blender/renders/.
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
EXPORT_DIR = os.path.join(SCRIPT_DIR, "exports")
RENDER_DIR = os.path.join(SCRIPT_DIR, "renders")
BLEND_PATH = os.path.join(SCRIPT_DIR, "lane_wars_characters.blend")
os.makedirs(EXPORT_DIR, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# Material helpers
# ---------------------------------------------------------------------------

def make_mat(name, rgba, roughness=0.72, metallic=0.0, emission_rgba=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission_rgba is not None and emission_strength > 0:
            bsdf.inputs["Emission Color"].default_value = emission_rgba
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def hex_rgba(hex_str, a=1.0):
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    # sRGB to linear approximation for rich accurate Blender colors
    def s2l(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (s2l(r), s2l(g), s2l(b), a)


def create_palette():
    return {
        # Red Crimson Acrobat
        "red_main": make_mat("Red_Cloth", hex_rgba("#C82636"), roughness=0.74),
        "red_dark": make_mat("Red_Dark", hex_rgba("#7C1422"), roughness=0.78),
        "red_cape": make_mat("Red_Cape", hex_rgba("#9E1B2B"), roughness=0.76),
        "red_glow": make_mat("Red_Glow", hex_rgba("#FFF2F2"), roughness=0.2,
                             emission_rgba=hex_rgba("#FF485A"), emission_strength=6.5),
        "bone": make_mat("Skull_Bone", hex_rgba("#ECE2D0"), roughness=0.58),
        "bone_dark": make_mat("Skull_Socket", hex_rgba("#1C1018"), roughness=0.9),
        "eye_gold": make_mat("Eye_Gold", hex_rgba("#FFF3B0"), roughness=0.2,
                             emission_rgba=hex_rgba("#FFBD3B"), emission_strength=8.0),

        # Blue Cobalt Jester
        "blue_main": make_mat("Blue_Cloth", hex_rgba("#2B6CE0"), roughness=0.72),
        "blue_dark": make_mat("Blue_Dark", hex_rgba("#183E8F"), roughness=0.78),
        "blue_visor": make_mat("Blue_Visor", hex_rgba("#131B38"), roughness=0.35, metallic=0.35),
        "blue_glow": make_mat("Blue_Glow", hex_rgba("#E8F8FF"), roughness=0.2,
                              emission_rgba=hex_rgba("#38B6FF"), emission_strength=6.5),
        "eye_cyan": make_mat("Eye_Cyan", hex_rgba("#D8FCFF"), roughness=0.15,
                             emission_rgba=hex_rgba("#4AE8FF"), emission_strength=9.0),

        # Green Emerald Masquerade
        "green_main": make_mat("Green_Cloth", hex_rgba("#1F9D64"), roughness=0.73),
        "green_dark": make_mat("Green_Dark", hex_rgba("#125B3C"), roughness=0.78),
        "green_mask": make_mat("Green_MaskInset", hex_rgba("#176F49"), roughness=0.45, metallic=0.2),
        "green_glow": make_mat("Green_Glow", hex_rgba("#E6FFF1"), roughness=0.2,
                               emission_rgba=hex_rgba("#2EE88A"), emission_strength=6.5),

        # Shared materials
        "gold": make_mat("Antique_Gold", hex_rgba("#E0AF42"), roughness=0.30, metallic=0.84),
        "gold_dark": make_mat("Antique_Gold_Dark", hex_rgba("#9E7121"), roughness=0.38, metallic=0.78),
        "skin": make_mat("Skin", hex_rgba("#E7B48E"), roughness=0.64),
        "lip": make_mat("Mouth_Shadow", hex_rgba("#9A5B47"), roughness=0.72),
        "hair_brow": make_mat("Brow_Dark", hex_rgba("#4B2F23"), roughness=0.82),
        "leather": make_mat("Leather", hex_rgba("#5A3422"), roughness=0.68),
        "leather_dark": make_mat("Leather_Dark", hex_rgba("#2E1D17"), roughness=0.76),
        "navy_boot": make_mat("Navy_Boot", hex_rgba("#212D52"), roughness=0.62),
        "pedestal": make_mat("Pedestal_Dark", hex_rgba("#1C152B"), roughness=0.38, metallic=0.45),
        "pedestal_rim": make_mat("Pedestal_Rim", hex_rgba("#382D4F"), roughness=0.28, metallic=0.72),
    }


# ---------------------------------------------------------------------------
# Mesh / Collection helpers
# ---------------------------------------------------------------------------

def get_or_create_collection(name, parent=None):
    col = bpy.data.collections.new(name)
    if parent is None:
        bpy.context.scene.collection.children.link(col)
    else:
        parent.children.link(col)
    return col


def new_mesh_obj(name, bm, mat, col, smooth=False, parent=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    obj = bpy.data.objects.new(name, mesh)
    if mat is not None:
        obj.data.materials.append(mat)
    col.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def loft_rings(bm, rings, cap_start=True, cap_end=True, closed=True):
    """Connects a list of equal-length Vector rings into a clean quad mesh."""
    vert_rings = [[bm.verts.new(Vector(p)) for p in ring] for ring in rings]
    n = len(vert_rings[0])
    for r_idx in range(len(vert_rings) - 1):
        r0 = vert_rings[r_idx]
        r1 = vert_rings[r_idx + 1]
        count = n if closed else n - 1
        for i in range(count):
            ni = (i + 1) % n
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    if cap_start and len(vert_rings[0]) >= 3:
        bm.faces.new(list(reversed(vert_rings[0])))
    if cap_end and len(vert_rings[-1]) >= 3:
        bm.faces.new(vert_rings[-1])
    return vert_rings


def oval_ring(center, rx, ry, segs=8, rot_euler=(0, 0, 0), phase=0.0):
    rot = Euler(rot_euler, 'XYZ').to_matrix()
    c = Vector(center)
    pts = []
    for i in range(segs):
        a = (2.0 * math.pi * i) / segs + phase
        local = Vector((math.cos(a) * rx, math.sin(a) * ry, 0.0))
        pts.append(c + rot @ local)
    return pts


def add_solid_grid(bm, grid, thickness=0.03, offset_dir=None):
    """Turns a rows x cols surface grid of Vectors into a closed thick cloth mesh."""
    rows = len(grid)
    cols = len(grid[0])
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
                if n.length < 1e-6:
                    n = Vector((0, 1, 0))
                n.normalize()
            b_row.append(bm.verts.new(p - n * thickness))
        back.append(b_row)

    for r in range(rows - 1):
        for c in range(cols - 1):
            bm.faces.new((front[r][c], front[r][c + 1], front[r + 1][c + 1], front[r + 1][c]))
            bm.faces.new((back[r][c], back[r + 1][c], back[r + 1][c + 1], back[r][c + 1]))

    # Close perimeter borders cleanly
    for c in range(cols - 1):
        bm.faces.new((front[0][c], back[0][c], back[0][c + 1], front[0][c + 1]))
        bm.faces.new((front[rows - 1][c], front[rows - 1][c + 1], back[rows - 1][c + 1], back[rows - 1][c]))
    for r in range(rows - 1):
        bm.faces.new((front[r][0], front[r + 1][0], back[r + 1][0], back[r][0]))
        bm.faces.new((front[r][cols - 1], back[r][cols - 1], back[r + 1][cols - 1], front[r + 1][cols - 1]))


def add_icosphere_at(bm, center, rx, ry, rz, subdivisions=1):
    res = bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=1.0)
    verts = res["verts"]
    mat = Matrix.Translation(Vector(center)) @ Matrix.Diagonal((rx, ry, rz, 1.0))
    bmesh.ops.transform(bm, matrix=mat, verts=verts)
    return verts


def add_tube_along_path(bm, pts, radii, segs=7, cap_start=True, cap_end=True):
    rings = []
    for idx, p in enumerate(pts):
        p = Vector(p)
        if idx == 0:
            t = (Vector(pts[1]) - p).normalized()
        elif idx == len(pts) - 1:
            t = (p - Vector(pts[-2])).normalized()
        else:
            t = (Vector(pts[idx + 1]) - Vector(pts[idx - 1])).normalized()
        ref = Vector((0, 1, 0)) if abs(t.y) < 0.85 else Vector((1, 0, 0))
        u = t.cross(ref).normalized()
        v = t.cross(u).normalized()
        r = radii[idx]
        ring = []
        for s in range(segs):
            a = (2.0 * math.pi * s) / segs
            rx, ry = (r[0], r[1]) if isinstance(r, tuple) else (r, r)
            ring.append(p + u * (math.cos(a) * rx) + v * (math.sin(a) * ry))
        rings.append(ring)
    return loft_rings(bm, rings, cap_start=cap_start, cap_end=cap_end)


def build_box(bm, center, size, rot_euler=(0, 0, 0)):
    res = bmesh.ops.create_cube(bm, size=1.0)
    verts = res["verts"]
    m = (
        Matrix.Translation(Vector(center))
        @ Euler(rot_euler, 'XYZ').to_matrix().to_4x4()
        @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    )
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    return verts


def build_bell(name, loc, radius, mat_gold, mat_dark, col, parent):
    bm = bmesh.new()
    # Slotted brass bell silhouette
    rings = [
        oval_ring((0, 0, radius * 0.95), radius * 0.28, radius * 0.28, 8),
        oval_ring((0, 0, radius * 0.65), radius * 0.82, radius * 0.82, 8),
        oval_ring((0, 0, 0.0), radius * 1.05, radius * 1.05, 8),
        oval_ring((0, 0, -radius * 0.55), radius * 0.92, radius * 0.92, 8),
        oval_ring((0, 0, -radius * 0.82), radius * 0.55, radius * 0.55, 8),
    ]
    loft_rings(bm, rings, cap_start=True, cap_end=True)
    # Hanging top loop
    add_icosphere_at(bm, (0, 0, radius * 1.15), radius * 0.24, radius * 0.24, radius * 0.28, 1)
    bell = new_mesh_obj(name, bm, mat_gold, col, smooth=True, parent=parent)
    bell.location = Vector(loc)

    bm_s = bmesh.new()
    add_icosphere_at(bm_s, (0, 0, -radius * 0.82), radius * 0.34, radius * 0.34, radius * 0.22, 1)
    new_mesh_obj(f"{name}_Clapper", bm_s, mat_dark, col, smooth=False, parent=bell)
    return bell


def build_emblem(team, center, mat_glow, col, parent, back=False):
    bm = bmesh.new()
    rot_y = math.pi if back else 0.0
    if team == "red":
        # Glowing crisp ring ○
        segs = 18
        r_in, r_out, depth = 0.072, 0.105, 0.022
        pts_f_in, pts_f_out, pts_b_in, pts_b_out = [], [], [], []
        for i in range(segs):
            a = (2.0 * math.pi * i) / segs
            pts_f_in.append(bm.verts.new((math.cos(a) * r_in, -depth, math.sin(a) * r_in)))
            pts_f_out.append(bm.verts.new((math.cos(a) * r_out, -depth, math.sin(a) * r_out)))
            pts_b_in.append(bm.verts.new((math.cos(a) * r_in, depth, math.sin(a) * r_in)))
            pts_b_out.append(bm.verts.new((math.cos(a) * r_out, depth, math.sin(a) * r_out)))
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((pts_f_in[i], pts_f_out[i], pts_f_out[ni], pts_f_in[ni]))
            bm.faces.new((pts_b_in[i], pts_b_in[ni], pts_b_out[ni], pts_b_out[i]))
            bm.faces.new((pts_f_out[i], pts_b_out[i], pts_b_out[ni], pts_f_out[ni]))
            bm.faces.new((pts_f_in[i], pts_f_in[ni], pts_b_in[ni], pts_b_in[i]))
    elif team == "blue":
        # Glowing hollow square □
        outer, inner, d = 0.10, 0.068, 0.022
        corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        fi = [bm.verts.new((cx * inner, -d, cz * inner)) for cx, cz in corners]
        fo = [bm.verts.new((cx * outer, -d, cz * outer)) for cx, cz in corners]
        bi = [bm.verts.new((cx * inner, d, cz * inner)) for cx, cz in corners]
        bo = [bm.verts.new((cx * outer, d, cz * outer)) for cx, cz in corners]
        for i in range(4):
            ni = (i + 1) % 4
            bm.faces.new((fi[i], fo[i], fo[ni], fi[ni]))
            bm.faces.new((bi[i], bi[ni], bo[ni], bo[i]))
            bm.faces.new((fo[i], bo[i], bo[ni], fo[ni]))
            bm.faces.new((fi[i], fi[ni], bi[ni], bi[i]))
    else:
        # Glowing hollow triangle △
        r_out, r_in, d = 0.125, 0.080, 0.022
        angles = [math.pi / 2, math.pi / 2 + 2 * math.pi / 3, math.pi / 2 + 4 * math.pi / 3]
        fi = [bm.verts.new((math.cos(a) * r_in, -d, math.sin(a) * r_in - 0.015)) for a in angles]
        fo = [bm.verts.new((math.cos(a) * r_out, -d, math.sin(a) * r_out - 0.015)) for a in angles]
        bi = [bm.verts.new((math.cos(a) * r_in, d, math.sin(a) * r_in - 0.015)) for a in angles]
        bo = [bm.verts.new((math.cos(a) * r_out, d, math.sin(a) * r_out - 0.015)) for a in angles]
        for i in range(3):
            ni = (i + 1) % 3
            bm.faces.new((fi[i], fo[i], fo[ni], fi[ni]))
            bm.faces.new((bi[i], bi[ni], bo[ni], bo[i]))
            bm.faces.new((fo[i], bo[i], bo[ni], fo[ni]))
            bm.faces.new((fi[i], fi[ni], bi[ni], bi[i]))

    obj = new_mesh_obj(f"{team}_Emblem_{'Back' if back else 'Front'}", bm, mat_glow, col, smooth=False, parent=parent)
    obj.location = Vector(center)
    obj.rotation_euler = (0, 0, rot_y)
    return obj


# ---------------------------------------------------------------------------
# Shared Anatomy Builders (Heroic wide stance matching concept sheet!)
# ---------------------------------------------------------------------------

def build_hand(name, side, wrist_pos, mat_skin, col, parent, glove_mat=None):
    """Sculpted stylized low-poly 5-fingered hand oriented slightly forward & inward."""
    s = -1.0 if side == "left" else 1.0  # -X = viewer's left, +X = viewer's right
    bm_palm = bmesh.new()
    # Palm block slightly flattened & flared toward knuckles
    rings = [
        oval_ring((0, 0, 0.0), 0.048, 0.032, 6),
        oval_ring((s * 0.018, -0.015, -0.055), 0.068, 0.034, 6),
        oval_ring((s * 0.025, -0.022, -0.095), 0.072, 0.030, 6),
    ]
    loft_rings(bm_palm, rings)
    hand_root = new_mesh_obj(name, bm_palm, glove_mat or mat_skin, col, smooth=False, parent=parent)
    hand_root.location = Vector(wrist_pos)

    bm_fingers = bmesh.new()
    # 4 fanned fingers
    finger_specs = [
        (-0.048, 0.095, -0.015, 0.018),
        (-0.015, 0.112, -0.008, 0.019),
        (0.020, 0.105, 0.005, 0.018),
        (0.050, 0.086, 0.018, 0.015),
    ]
    for fx, flen, fy, frad in finger_specs:
        base = Vector((s * (0.025 + fx * 0.55), -0.022 + fy, -0.09))
        mid = base + Vector((s * (fx * 0.15 - 0.01), -0.025, -flen * 0.52))
        tip = mid + Vector((s * (-0.018), -0.032, -flen * 0.48))
        add_tube_along_path(bm_fingers, [base, mid, tip], [frad, frad * 0.88, frad * 0.6], segs=5)
    # Thumb jutting forward-inward
    t0 = Vector((-s * 0.042, -0.028, -0.048))
    t1 = t0 + Vector((-s * 0.042, -0.038, -0.042))
    t2 = t1 + Vector((-s * 0.022, -0.022, -0.036))
    add_tube_along_path(bm_fingers, [t0, t1, t2], [0.021, 0.018, 0.013], segs=5)

    new_mesh_obj(f"{name}_Fingers", bm_fingers, mat_skin, col, smooth=False, parent=hand_root)
    return hand_root


def build_shared_body(team, pal, col, root):
    """Builds the heroic low-poly torso, arms, bent-knee legs, belt & buckle."""
    main = pal[f"{team}_main"]
    dark = pal[f"{team}_dark"]
    gold = pal["gold"]
    skin = pal["skin"]
    leather = pal["leather"]
    leather_dark = pal["leather_dark"]

    # Torso: athletic faceted tapered tunic
    bm_t = bmesh.new()
    rings = [
        oval_ring((0, 0.0, 1.00), 0.255, 0.185, 8, phase=math.pi / 8),
        oval_ring((0, 0.0, 1.14), 0.240, 0.175, 8, phase=math.pi / 8),
        oval_ring((0, -0.01, 1.34), 0.285, 0.200, 8, phase=math.pi / 8),
        oval_ring((0, 0.0, 1.54), 0.345, 0.215, 8, phase=math.pi / 8),
        oval_ring((0, 0.01, 1.63), 0.195, 0.155, 8, phase=math.pi / 8),
    ]
    loft_rings(bm_t, rings)
    new_mesh_obj(f"{team}_Torso", bm_t, main, col, smooth=False, parent=root)

    # Neck
    bm_n = bmesh.new()
    loft_rings(bm_n, [
        oval_ring((0, 0.01, 1.60), 0.115, 0.105, 7),
        oval_ring((0, 0.0, 1.79), 0.108, 0.102, 7),
    ])
    new_mesh_obj(f"{team}_Neck", bm_n, skin, col, smooth=False, parent=root)

    # Belt + rectangular gold buckle
    if team != "blue":
        bm_b = bmesh.new()
        loft_rings(bm_b, [
            oval_ring((0, 0.0, 1.055), 0.268, 0.198, 8, phase=math.pi / 8),
            oval_ring((0, 0.0, 1.155), 0.256, 0.188, 8, phase=math.pi / 8),
        ])
        new_mesh_obj(f"{team}_Belt", bm_b, leather, col, smooth=False, parent=root)
        bm_bk = bmesh.new()
        build_box(bm_bk, (0, -0.195, 1.105), (0.14, 0.055, 0.12))
        new_mesh_obj(f"{team}_Buckle", bm_bk, gold, col, smooth=False, parent=root)
        bm_bki = bmesh.new()
        build_box(bm_bki, (0, -0.214, 1.105), (0.075, 0.025, 0.068))
        new_mesh_obj(f"{team}_BuckleInner", bm_bki, leather_dark, col, smooth=False, parent=root)

    # Both Arms (slightly curved athletic pose)
    for side in ("left", "right"):
        s = -1.0 if side == "left" else 1.0
        sh = Vector((s * 0.31, 0.01, 1.50))
        el = Vector((s * 0.54, 0.05, 1.24))
        wr = Vector((s * 0.68, -0.07, 1.00))
        bm_a = bmesh.new()
        add_tube_along_path(
            bm_a,
            [sh, sh.lerp(el, 0.45), el, el.lerp(wr, 0.55), wr],
            [0.135, 0.118, 0.106, 0.095, 0.078],
            segs=7,
        )
        new_mesh_obj(f"{team}_Arm_{side}", bm_a, main, col, smooth=False, parent=root)

        # Wrist cuff / bracer
        bm_c = bmesh.new()
        c_dir = (wr - el).normalized()
        c0 = wr - c_dir * 0.11
        c1 = wr + c_dir * 0.02
        if team == "green":
            # Tall brown leather wrist bracer
            c0 = wr - c_dir * 0.16
            add_tube_along_path(bm_c, [c0, c1], [0.098, 0.088], segs=7)
            new_mesh_obj(f"{team}_Bracer_{side}", bm_c, leather, col, smooth=False, parent=root)
        else:
            cuff_mat = gold if team == "red" else dark
            add_tube_along_path(bm_c, [c0, c1], [0.098, 0.092], segs=7)
            new_mesh_obj(f"{team}_Cuff_{side}", bm_c, cuff_mat, col, smooth=False, parent=root)

        # Fingerless glove for green, bare hands for red & blue
        glove_mat = leather if team == "green" else None
        build_hand(f"{team}_Hand_{side}", side, wr, skin, col, root, glove_mat=glove_mat)

    # Both Legs (bent-knee wide heroic stance!)
    for side in ("left", "right"):
        s = -1.0 if side == "left" else 1.0
        hip = Vector((s * 0.17, 0.02, 1.02))
        knee = Vector((s * 0.35, -0.10, 0.72))
        ankle = Vector((s * 0.38, 0.02, 0.44))
        bm_l = bmesh.new()
        add_tube_along_path(
            bm_l,
            [hip, hip.lerp(knee, 0.5), knee, knee.lerp(ankle, 0.5), ankle],
            [0.145, 0.132, 0.122, 0.106, 0.094],
            segs=7,
        )
        new_mesh_obj(f"{team}_Leg_{side}", bm_l, main if team != "red" else dark, col, smooth=False, parent=root)

        # Stylized Cuffed Boots (resting precisely at Z = 0.0!)
        build_boot(team, side, s, pal, col, root)


def build_boot(team, side, s, pal, col, root):
    gold = pal["gold"]
    leather = pal["leather"]
    sole_mat = pal["leather_dark"]
    if team == "red":
        upper_mat, cuff_mat, trim_mat = gold, gold, leather
    elif team == "blue":
        upper_mat, cuff_mat, trim_mat = pal["navy_boot"], pal["navy_boot"], gold
    else:
        upper_mat, cuff_mat, trim_mat = leather, leather, gold

    foot_x = s * 0.39
    foot_y = 0.01
    yaw = -s * 0.28  # toes angled outward

    boot_root = bpy.data.objects.new(f"{team}_BootRoot_{side}", None)
    col.objects.link(boot_root)
    boot_root.parent = root
    boot_root.location = Vector((foot_x, foot_y, 0.0))
    boot_root.rotation_euler = (0, 0, yaw)

    # Thick dark sole flat at Z = 0
    bm_sole = bmesh.new()
    rings = [
        oval_ring((0, -0.055, 0.0), 0.115, 0.205, 8, phase=math.pi / 8),
        oval_ring((0, -0.055, 0.065), 0.118, 0.208, 8, phase=math.pi / 8),
    ]
    loft_rings(bm_sole, rings)
    new_mesh_obj(f"{team}_BootSole_{side}", bm_sole, sole_mat, col, smooth=False, parent=boot_root)

    # Boot vamp / toe box + ankle shaft
    bm_up = bmesh.new()
    shaft_rings = [
        oval_ring((0, -0.055, 0.055), 0.110, 0.195, 8, phase=math.pi / 8),
        oval_ring((0, -0.040, 0.140), 0.106, 0.165, 8, phase=math.pi / 8),
        oval_ring((0, 0.005, 0.240), 0.104, 0.118, 8, phase=math.pi / 8),
        oval_ring((0, 0.012, 0.415), 0.116, 0.125, 8, phase=math.pi / 8),
    ]
    loft_rings(bm_up, shaft_rings)
    new_mesh_obj(f"{team}_BootUpper_{side}", bm_up, upper_mat, col, smooth=False, parent=boot_root)

    # Flared top boot cuff
    bm_cf = bmesh.new()
    loft_rings(bm_cf, [
        oval_ring((0, 0.012, 0.365), 0.126, 0.136, 8, phase=math.pi / 8),
        oval_ring((0, 0.010, 0.485), 0.142, 0.148, 8, phase=math.pi / 8),
    ])
    new_mesh_obj(f"{team}_BootCuff_{side}", bm_cf, cuff_mat, col, smooth=False, parent=boot_root)

    # Gold/leather trim band & vamp strap
    bm_tr = bmesh.new()
    loft_rings(bm_tr, [
        oval_ring((0, 0.012, 0.470), 0.148, 0.154, 8, phase=math.pi / 8),
        oval_ring((0, 0.010, 0.505), 0.146, 0.152, 8, phase=math.pi / 8),
    ])
    # Toe cap accent
    build_box(bm_tr, (0, -0.19, 0.095), (0.14, 0.11, 0.075))
    new_mesh_obj(f"{team}_BootTrim_{side}", bm_tr, trim_mat, col, smooth=False, parent=boot_root)


def build_stylized_lower_face(name, pal, col, parent):
    """Warm boyish stylized lower face + chin + subtle smile (for Blue Jester & Green Masquerade)."""
    bm = bmesh.new()
    # Clean low-poly head base with slightly tapered jawline
    rings = [
        oval_ring((0, -0.02, 1.75), 0.115, 0.135, 10),   # chin
        oval_ring((0, -0.03, 1.85), 0.195, 0.215, 10),   # jaw/smile
        oval_ring((0, -0.02, 1.98), 0.228, 0.238, 10),   # cheeks/nose
        oval_ring((0, 0.01, 2.11), 0.225, 0.235, 10),    # forehead
        oval_ring((0, 0.02, 2.22), 0.160, 0.175, 10),    # crown
    ]
    loft_rings(bm, rings)
    # Subtle stylized nose pyramid
    v_top = bm.verts.new((0, -0.255, 1.99))
    v_bot = bm.verts.new((0, -0.278, 1.91))
    v_l = bm.verts.new((-0.038, -0.238, 1.90))
    v_r = bm.verts.new((0.038, -0.238, 1.90))
    bm.faces.new((v_top, v_l, v_bot))
    bm.faces.new((v_top, v_bot, v_r))
    bm.faces.new((v_l, v_r, v_bot))
    new_mesh_obj(name, bm, pal["skin"], col, smooth=True, parent=parent)

    # Warm smirk arc
    bm_m = bmesh.new()
    pts = [
        (-0.072, -0.212, 1.848),
        (-0.022, -0.236, 1.832),
        (0.032, -0.234, 1.835),
        (0.078, -0.208, 1.856),
    ]
    add_tube_along_path(bm_m, pts, [0.008, 0.011, 0.011, 0.007], segs=4)
    new_mesh_obj(f"{name}_Smile", bm_m, pal["lip"], col, smooth=False, parent=parent)


# ---------------------------------------------------------------------------
# CHARACTER 1: RED LANE — Crimson Acrobat
# ---------------------------------------------------------------------------

def build_red_acrobat(pal, x_offset):
    col = get_or_create_collection("Red_CrimsonAcrobat")
    root = bpy.data.objects.new("Red_Acrobat_Root", None)
    col.objects.link(root)
    root.location = Vector((x_offset, 0, 0))

    build_shared_body("red", pal, col, root)

    # Flared split-hem crimson skirt trimmed in gleaming gold
    for half in ("front", "back"):
        hy = -1.0 if half == "front" else 1.0
        grid = []
        for r, (z, rad) in enumerate([(1.09, 0.24), (0.95, 0.31), (0.81, 0.39)]):
            row = []
            for c in range(5):
                t = (c / 4.0) * 2.0 - 1.0  # -1..1
                ang = t * 1.15
                dip = (1.0 - abs(t)) * 0.085  # diamond-pointed center front/back!
                row.append((math.sin(ang) * rad, hy * math.cos(ang) * rad * 0.80, z - dip * (r / 2.0)))
            grid.append(row)
        bm_sk = bmesh.new()
        add_solid_grid(bm_sk, grid, thickness=0.032)
        new_mesh_obj(f"Red_Skirt_{half}", bm_sk, pal["red_main"], col, smooth=False, parent=root)

        # Gold edge trim tracing the bottom hem
        bm_gt = bmesh.new()
        hem_pts = [Vector(p) + Vector((0, hy * 0.018, -0.01)) for p in grid[-1]]
        add_tube_along_path(bm_gt, hem_pts, [0.024] * len(hem_pts), segs=5)
        new_mesh_obj(f"Red_SkirtTrim_{half}", bm_gt, pal["gold"], col, smooth=False, parent=root)

    # Dark cavity recessed cleanly BEHIND the skull mask so it never clips through!
    bm_cav = bmesh.new()
    loft_rings(bm_cav, [
        oval_ring((0, 0.08, 1.72), 0.19, 0.16, 8),
        oval_ring((0, 0.09, 2.00), 0.22, 0.17, 8),
        oval_ring((0, 0.08, 2.24), 0.19, 0.16, 8),
    ])
    new_mesh_obj("Red_HoodInterior", bm_cav, pal["bone_dark"], col, smooth=False, parent=root)

    # Sculpted Crimson Hood (closed smoothly over top forehead, open front framing skull mask!)
    bm_hd = bmesh.new()
    hood_grid = []
    levels = [
        (1.74, 0.245, 0.255, 0.05),
        (1.94, 0.305, 0.305, -0.01),
        (2.14, 0.315, 0.315, -0.02),
        (2.29, 0.245, 0.265, -0.01),
    ]
    for z, rx, ry, y_off in levels:
        row = []
        for c in range(9):
            t = c / 8.0
            ang = math.radians(-118 + t * 236)
            x = math.sin(ang) * rx
            y = math.cos(ang) * ry + y_off
            if c == 0 or c == 8:
                y -= 0.03
            row.append((x, y, z))
        hood_grid.append(row)
    add_solid_grid(bm_hd, hood_grid, thickness=0.055)
    # Smoothly domed hood crown closing cleanly down to front brow
    dome_mid = [(p[0] * 0.62, p[1] * 0.68 - 0.01, 2.36) for p in hood_grid[-1]]
    dome_top = [(p[0] * 0.15, -0.04, 2.40) for p in hood_grid[-1]]
    add_solid_grid(bm_hd, [hood_grid[-1], dome_mid, dome_top], thickness=0.048)
    new_mesh_obj("Red_Hood", bm_hd, pal["red_main"], col, smooth=False, parent=root)

    # 5-Point Spiky Crimson Crown ringing the top of the hood
    bm_cr = bmesh.new()
    spike_specs = [
        (0.0, -0.14, 2.28, 0.38, 0.11, -0.22),      # tall center front spike
        (-0.18, -0.05, 2.27, 0.31, 0.095, -0.14),   # front-left spike
        (0.18, -0.05, 2.27, 0.31, 0.095, -0.14),    # front-right spike
        (-0.22, 0.12, 2.26, 0.25, 0.09, 0.14),      # rear-left spike
        (0.22, 0.12, 2.26, 0.25, 0.09, 0.14),       # rear-right spike
    ]
    for sx, sy, sz, sh, sr, tilt_x in spike_specs:
        tilt_y = sx * 1.4
        base = Vector((sx, sy, sz))
        rot = Euler((tilt_x, tilt_y, 0), 'XYZ').to_matrix()
        ring = [base + rot @ Vector((math.cos(a) * sr, math.sin(a) * sr, 0))
                for a in [i * math.pi / 2 for i in range(4)]]
        tip = base + rot @ Vector((0, 0, sh))
        v_ring = [bm_cr.verts.new(p) for p in ring]
        v_tip = bm_cr.verts.new(tip)
        for i in range(4):
            bm_cr.faces.new((v_ring[i], v_ring[(i + 1) % 4], v_tip))
        bm_cr.faces.new(list(reversed(v_ring)))
    new_mesh_obj("Red_Crown", bm_cr, pal["red_main"], col, smooth=False, parent=root)

    # Ivory Low-Poly Skull Mask (cleanly proud of hood cavity, symmetric & crisp!)
    bm_skl = bmesh.new()
    rings = [
        oval_ring((0, -0.145, 1.79), 0.125, 0.125, 8),   # upper jaw/teeth base
        oval_ring((0, -0.155, 1.88), 0.172, 0.150, 8),   # cheekbones
        oval_ring((0, -0.135, 2.02), 0.215, 0.178, 10),  # brow / sockets level
        oval_ring((0, -0.105, 2.15), 0.200, 0.165, 10),  # forehead
        oval_ring((0, -0.075, 2.23), 0.135, 0.115, 8),   # skull top
    ]
    loft_rings(bm_skl, rings)
    new_mesh_obj("Red_SkullMask", bm_skl, pal["bone"], col, smooth=False, parent=root)

    # Recessed dark eye sockets + glowing warm golden eyes
    for side in (-1, 1):
        bm_sock = bmesh.new()
        add_icosphere_at(bm_sock, (side * 0.092, -0.285, 2.01), 0.068, 0.036, 0.062, 1)
        new_mesh_obj(f"Red_EyeSocket_{side}", bm_sock, pal["bone_dark"], col, smooth=False, parent=root)

        bm_eye = bmesh.new()
        add_icosphere_at(bm_eye, (side * 0.092, -0.320, 2.01), 0.029, 0.022, 0.029, 1)
        new_mesh_obj(f"Red_EyeGlow_{side}", bm_eye, pal["eye_gold"], col, smooth=True, parent=root)

    # Nasal cavity triangle
    bm_nose = bmesh.new()
    v1 = bm_nose.verts.new((0, -0.312, 1.975))
    v2 = bm_nose.verts.new((-0.030, -0.298, 1.908))
    v3 = bm_nose.verts.new((0.030, -0.298, 1.908))
    bm_nose.faces.new((v1, v2, v3))
    new_mesh_obj("Red_SkullNose", bm_nose, pal["bone_dark"], col, smooth=False, parent=root)

    # Dark jaw shadow + sculpted tooth ridges
    bm_teeth = bmesh.new()
    for tx in (-0.066, -0.022, 0.022, 0.066):
        build_box(bm_teeth, (tx, -0.258, 1.815), (0.034, 0.044, 0.072))
    new_mesh_obj("Red_SkullTeeth", bm_teeth, pal["bone"], col, smooth=False, parent=root)

    # Dramatic Flowing Crimson Cape with gold shoulder mantle, clasp & wave folds!
    bm_mantle = bmesh.new()
    loft_rings(bm_mantle, [
        oval_ring((0, 0.02, 1.50), 0.38, 0.25, 10, phase=math.pi / 10),
        oval_ring((0, 0.02, 1.62), 0.25, 0.20, 10, phase=math.pi / 10),
    ])
    new_mesh_obj("Red_Mantle", bm_mantle, pal["red_cape"], col, smooth=False, parent=root)

    # Gold shoulder collar trim & circular front clasp
    bm_mtrim = bmesh.new()
    loft_rings(bm_mtrim, [
        oval_ring((0, 0.02, 1.485), 0.395, 0.265, 10, phase=math.pi / 10),
        oval_ring((0, 0.02, 1.525), 0.388, 0.258, 10, phase=math.pi / 10),
    ])
    add_icosphere_at(bm_mtrim, (0, -0.23, 1.535), 0.068, 0.038, 0.068, 1)
    new_mesh_obj("Red_MantleGold", bm_mtrim, pal["gold"], col, smooth=False, parent=root)

    # Sweeping asymmetric cape flowing cleanly beneath mantle rim!
    cape_grid = []
    rows, cols = 6, 7
    for r in range(rows):
        v = r / (rows - 1)
        row = []
        width = 0.34 + v * 0.44
        drift_x = -v * 0.28
        y_back = 0.25 + v * 0.40 + (v ** 1.5) * 0.12
        z = 1.49 - v * 1.02
        for c in range(cols):
            u = (c / (cols - 1)) * 2.0 - 1.0
            fold = math.sin(u * math.pi * 2.0) * 0.065 * v
            curve_y = -(1.0 - u * u) * 0.05 + fold
            row.append((u * width + drift_x, y_back + curve_y, z + abs(u) * 0.05 * v))
        cape_grid.append(row)
    bm_cape = bmesh.new()
    add_solid_grid(bm_cape, cape_grid, thickness=0.040)
    new_mesh_obj("Red_Cape", bm_cape, pal["red_cape"], col, smooth=False, parent=root)

    # Thick gold hem tracing left edge, bottom hem, and right edge of cape
    bm_chem = bmesh.new()
    left_edge = [Vector(cape_grid[r][0]) + Vector((-0.015, 0.02, 0)) for r in range(rows)]
    bottom_edge = [Vector(cape_grid[-1][c]) + Vector((0, 0.02, -0.015)) for c in range(cols)]
    right_edge = [Vector(cape_grid[r][-1]) + Vector((0.015, 0.02, 0)) for r in range(rows - 1, -1, -1)]
    add_tube_along_path(bm_chem, left_edge, [0.026] * len(left_edge), segs=5)
    add_tube_along_path(bm_chem, bottom_edge, [0.032] * len(bottom_edge), segs=5)
    add_tube_along_path(bm_chem, right_edge, [0.026] * len(right_edge), segs=5)
    new_mesh_obj("Red_CapeGoldHem", bm_chem, pal["gold"], col, smooth=False, parent=root)

    # Glowing Circle emblems (chest + back cape outer face)
    build_emblem("red", (0, -0.215, 1.33), pal["red_glow"], col, root, back=False)
    build_emblem("red", (-0.09, 0.425, 1.21), pal["red_glow"], col, root, back=True)

    return col, root


# ---------------------------------------------------------------------------
# CHARACTER 2: BLUE LANE — Cobalt Jester
# ---------------------------------------------------------------------------

def build_blue_jester(pal, x_offset):
    col = get_or_create_collection("Blue_CobaltJester")
    root = bpy.data.objects.new("Blue_Jester_Root", None)
    col.objects.link(root)
    root.location = Vector((x_offset, 0, 0))

    build_shared_body("blue", pal, col, root)

    # Smiling lower face under dark visor
    build_stylized_lower_face("Blue_Face", pal, col, root)

    # Dark navy sleek domino visor mask sweeping around eyes
    bm_vis = bmesh.new()
    vis_grid = []
    for r, (z, rz_scale) in enumerate([(1.96, 1.0), (2.035, 1.15), (2.11, 0.95)]):
        row = []
        for c in range(7):
            t = (c / 6.0) * 2.0 - 1.0
            ang = t * 0.96
            brow_dip = -0.028 if (r == 0 and abs(t) < 0.16) else 0.0
            row.append((math.sin(ang) * 0.242, -math.cos(ang) * 0.248 - 0.015, z + brow_dip + abs(t) * 0.022 * rz_scale))
        vis_grid.append(row)
    add_solid_grid(bm_vis, vis_grid, thickness=0.032)
    new_mesh_obj("Blue_Visor", bm_vis, pal["blue_visor"], col, smooth=False, parent=root)

    # Large bright glowing cyan almond eyes cleanly proud of the visor face!
    for side in (-1, 1):
        bm_e = bmesh.new()
        pts = [
            (side * 0.044, -0.302, 2.012),
            (side * 0.100, -0.296, 2.044),
            (side * 0.162, -0.264, 2.038),
            (side * 0.102, -0.292, 1.992),
        ]
        f_verts = [bm_e.verts.new(p) for p in pts]
        b_verts = [bm_e.verts.new((p[0], p[1] + 0.032, p[2])) for p in pts]
        bm_e.faces.new(f_verts if side > 0 else list(reversed(f_verts)))
        bm_e.faces.new(list(reversed(b_verts)) if side > 0 else b_verts)
        for i in range(4):
            ni = (i + 1) % 4
            bm_e.faces.new((f_verts[i], f_verts[ni], b_verts[ni], b_verts[i]))
        new_mesh_obj(f"Blue_EyeCyan_{side}", bm_e, pal["eye_cyan"], col, smooth=False, parent=root)

    # Cobalt Jester Hood Dome closing cleanly over forehead!
    bm_hd = bmesh.new()
    hood_grid = []
    for z, rx, ry, y_off in [
        (1.74, 0.245, 0.255, 0.05),
        (1.94, 0.285, 0.295, 0.01),
        (2.14, 0.305, 0.305, -0.01),
        (2.28, 0.245, 0.265, -0.01),
    ]:
        row = []
        for c in range(9):
            t = c / 8.0
            ang = math.radians(-115 + t * 230)
            row.append((math.sin(ang) * rx, math.cos(ang) * ry + y_off, z))
        hood_grid.append(row)
    add_solid_grid(bm_hd, hood_grid, thickness=0.052)
    dome_mid = [(p[0] * 0.62, p[1] * 0.68 - 0.01, 2.36) for p in hood_grid[-1]]
    dome_top = [(p[0] * 0.15, -0.04, 2.40) for p in hood_grid[-1]]
    add_solid_grid(bm_hd, [hood_grid[-1], dome_mid, dome_top], thickness=0.046)
    new_mesh_obj("Blue_Hood", bm_hd, pal["blue_main"], col, smooth=False, parent=root)

    # Twin Arching Curved Jester Horns tipped with Brass Bells!
    for side in (-1, 1):
        bm_horn = bmesh.new()
        path = [
            (side * 0.14, 0.01, 2.26),
            (side * 0.34, 0.03, 2.40),
            (side * 0.56, 0.06, 2.34),
            (side * 0.68, 0.08, 2.12),
            (side * 0.72, 0.06, 1.94),
        ]
        radii = [0.165, 0.142, 0.105, 0.065, 0.028]
        add_tube_along_path(bm_horn, path, radii, segs=7)
        new_mesh_obj(f"Blue_JesterHorn_{side}", bm_horn, pal["blue_main"], col, smooth=False, parent=root)
        build_bell(f"Blue_HornBell_{side}", (side * 0.72, 0.06, 1.86), 0.082, pal["gold"], pal["gold_dark"], col, root)

    # Serrated 6-Point Jester Collar rotated so NO bell covers the glowing □ chest/back emblem!
    bm_col = bmesh.new()
    segs = 12
    phase = math.pi / 6.0  # offsets points off front/back center to flank chest emblem!
    inner_ring = []
    outer_ring = []
    for i in range(segs):
        a = (2.0 * math.pi * i) / segs + phase
        inner_ring.append(bm_col.verts.new((math.sin(a) * 0.20, -math.cos(a) * 0.18, 1.66)))
        is_tip = (i % 2 == 0)
        r_out = 0.50 if is_tip else 0.30
        z_out = 1.44 if is_tip else 1.56
        outer_ring.append(bm_col.verts.new((math.sin(a) * r_out, -math.cos(a) * r_out * 0.68, z_out)))
    for i in range(segs):
        ni = (i + 1) % segs
        bm_col.faces.new((inner_ring[i], inner_ring[ni], outer_ring[ni], outer_ring[i]))
    bmesh.ops.solidify(bm_col, geom=bm_col.faces[:], thickness=0.032)
    new_mesh_obj("Blue_JesterCollar", bm_col, pal["blue_main"], col, smooth=False, parent=root)

    # Tiny brass bells dangling symmetrically from collar points framing the chest/back emblems!
    for i in range(0, segs, 2):
        a = (2.0 * math.pi * i) / segs + phase
        bx = math.sin(a) * 0.51
        by = -math.cos(a) * 0.34
        build_bell(f"Blue_CollarBell_{i}", (bx, by, 1.40), 0.044, pal["gold"], pal["gold_dark"], col, root)

    # Zigzag Jester Tunic Skirt Hem
    bm_sk = bmesh.new()
    sk_segs = 12
    top_r = [bm_sk.verts.new((math.sin(2 * math.pi * i / sk_segs) * 0.25, -math.cos(2 * math.pi * i / sk_segs) * 0.185, 1.12)) for i in range(sk_segs)]
    bot_r = []
    for i in range(sk_segs):
        a = 2 * math.pi * i / sk_segs
        is_tip = (i % 2 == 0)
        bot_r.append(bm_sk.verts.new((math.sin(a) * (0.40 if is_tip else 0.31), -math.cos(a) * (0.30 if is_tip else 0.22), 0.78 if is_tip else 0.94)))
    for i in range(sk_segs):
        ni = (i + 1) % sk_segs
        bm_sk.faces.new((top_r[i], top_r[ni], bot_r[ni], bot_r[i]))
    bmesh.ops.solidify(bm_sk, geom=bm_sk.faces[:], thickness=0.032)
    new_mesh_obj("Blue_SkirtZigzag", bm_sk, pal["blue_main"], col, smooth=False, parent=root)

    # Layered Flowing Gold Waist Sash + Hip Knot + Twin Ribbon Tails!
    bm_sash = bmesh.new()
    loft_rings(bm_sash, [
        oval_ring((0, 0.0, 1.045), 0.275, 0.205, 8, phase=math.pi / 8),
        oval_ring((0, 0.0, 1.148), 0.262, 0.195, 8, phase=math.pi / 8),
    ])
    # Knot on viewer's right hip (+X)
    add_icosphere_at(bm_sash, (0.21, -0.17, 1.06), 0.055, 0.048, 0.052, 1)
    # Two fluttering gold ribbon tails
    for offset, drift, length in [(0.0, 0.18, 0.42), (0.04, 0.32, 0.34)]:
        grid = []
        for r in range(5):
            v = r / 4.0
            cx = 0.21 + v * drift + offset
            cy = -0.18 + v * 0.06
            cz = 1.05 - v * length
            w = 0.052 + v * 0.025
            grid.append([(cx - w * 0.5, cy, cz), (cx + w * 0.5, cy + 0.02, cz)])
        add_solid_grid(bm_sash, grid, thickness=0.022)
    new_mesh_obj("Blue_GoldSash", bm_sash, pal["gold"], col, smooth=False, parent=root)

    # Glowing Square emblems (chest + upper back)
    build_emblem("blue", (0, -0.215, 1.32), pal["blue_glow"], col, root, back=False)
    build_emblem("blue", (0, 0.220, 1.32), pal["blue_glow"], col, root, back=True)

    return col, root


# ---------------------------------------------------------------------------
# CHARACTER 3: GREEN LANE — Emerald Masquerade
# ---------------------------------------------------------------------------

def build_feather(bm, base_pos, dir_vec, up_vec, length, width):
    b = Vector(base_pos)
    d = Vector(dir_vec).normalized()
    u = Vector(up_vec).normalized()
    s = d.cross(u).normalized()
    grid = []
    for r in range(5):
        v = r / 4.0
        w = width * math.sin(v * math.pi * 0.92 + 0.18)
        curve = u * (math.sin(v * math.pi) * 0.03)
        c = b + d * (v * length) + curve
        grid.append([c - s * w * 0.5, c, c + s * w * 0.5])
    add_solid_grid(bm, grid, thickness=0.018, offset_dir=u)


def build_green_masquerade(pal, x_offset):
    col = get_or_create_collection("Green_EmeraldMasquerade")
    root = bpy.data.objects.new("Green_Masquerade_Root", None)
    col.objects.link(root)
    root.location = Vector((x_offset, 0, 0))

    build_shared_body("green", pal, col, root)

    # Warm smiling lower face
    build_stylized_lower_face("Green_Face", pal, col, root)

    # Emerald Hood closed smoothly over top forehead!
    bm_hd = bmesh.new()
    hood_grid = []
    for z, rx, ry, y_off in [
        (1.74, 0.245, 0.255, 0.05),
        (1.94, 0.290, 0.295, 0.01),
        (2.14, 0.302, 0.305, -0.01),
        (2.28, 0.245, 0.265, -0.01),
    ]:
        row = []
        for c in range(9):
            t = c / 8.0
            ang = math.radians(-118 + t * 236)
            row.append((math.sin(ang) * rx, math.cos(ang) * ry + y_off, z))
        hood_grid.append(row)
    add_solid_grid(bm_hd, hood_grid, thickness=0.052)
    dome_mid = [(p[0] * 0.62, p[1] * 0.68 - 0.01, 2.36) for p in hood_grid[-1]]
    dome_top = [(p[0] * 0.15, -0.04, 2.40) for p in hood_grid[-1]]
    add_solid_grid(bm_hd, [hood_grid[-1], dome_mid, dome_top], thickness=0.046)
    new_mesh_obj("Green_Hood", bm_hd, pal["green_main"], col, smooth=False, parent=root)

    # Symmetrical Fanned Clusters of 3 Feathered Leaf Plumes on both temples!
    bm_fe = bmesh.new()
    for side in (-1, 1):
        specs = [
            ((side * 0.19, -0.02, 2.22), (side * 0.38, 0.14, 0.90), 0.38, 0.105),
            ((side * 0.24, 0.03, 2.16), (side * 0.62, 0.20, 0.72), 0.34, 0.095),
            ((side * 0.26, 0.08, 2.09), (side * 0.78, 0.28, 0.50), 0.29, 0.085),
        ]
        for bp, dv, fl, fw in specs:
            build_feather(bm_fe, bp, dv, (0, 1, 0), fl, fw)
    new_mesh_obj("Green_HoodFeathers", bm_fe, pal["green_main"], col, smooth=False, parent=root)

    # Green Mask: sweeping butterfly/winged gold frame + emerald inset panels!
    bm_mgold = bmesh.new()
    bm_minset = bmesh.new()
    mask_grid = []
    for r, z in enumerate([1.955, 2.04, 2.135]):
        row = []
        for c in range(7):
            t = (c / 6.0) * 2.0 - 1.0
            wing_lift = (abs(t) ** 1.45) * (0.125 if r == 2 else 0.055)
            brow_peak = (1.0 - abs(t)) * (0.085 if r == 2 else -0.028 if r == 0 else 0.0)
            ang = t * 1.15
            row.append((math.sin(ang) * 0.278, -math.cos(ang) * 0.268 - 0.015, z + wing_lift + brow_peak))
        mask_grid.append(row)
    add_solid_grid(bm_mgold, mask_grid, thickness=0.036)
    # Inset emerald face panels shifted cleanly proud (-Y) of the gold mask base!
    inset_grid = [[(p[0] * 0.85, p[1] - 0.034, p[2] * 0.996 + 0.006) for p in mask_grid[r][1:-1]] for r in range(3)]
    add_solid_grid(bm_minset, inset_grid, thickness=0.015)
    # Raise a thin gold sculpted brow arch crest framing the masquerade mask center
    brow_pts = [
        (-0.22, -0.255, 2.18),
        (-0.10, -0.302, 2.155),
        (0.0, -0.312, 2.215),
        (0.10, -0.302, 2.155),
        (0.22, -0.255, 2.18),
    ]
    add_tube_along_path(bm_mgold, brow_pts, [0.016, 0.020, 0.024, 0.020, 0.016], segs=5)
    new_mesh_obj("Green_MaskGold", bm_mgold, pal["gold"], col, smooth=False, parent=root)
    new_mesh_obj("Green_MaskEmerald", bm_minset, pal["green_mask"], col, smooth=False, parent=root)

    # Dark almond eye cutouts + glowing golden eyes sitting cleanly proud on front face!
    for side in (-1, 1):
        bm_e = bmesh.new()
        add_icosphere_at(bm_e, (side * 0.098, -0.312, 2.018), 0.048, 0.022, 0.028, 1)
        new_mesh_obj(f"Green_EyeCutout_{side}", bm_e, pal["bone_dark"], col, smooth=False, parent=root)
        bm_eg = bmesh.new()
        add_icosphere_at(bm_eg, (side * 0.098, -0.332, 2.018), 0.018, 0.014, 0.016, 1)
        new_mesh_obj(f"Green_EyeGlow_{side}", bm_eg, pal["eye_gold"], col, smooth=True, parent=root)

    # Flared split emerald coat skirt
    for half in ("front", "back"):
        hy = -1.0 if half == "front" else 1.0
        grid = []
        for r, (z, rad) in enumerate([(1.09, 0.245), (0.94, 0.305), (0.82, 0.365)]):
            row = []
            for c in range(5):
                t = (c / 4.0) * 2.0 - 1.0
                ang = t * 1.15
                dip = (1.0 - abs(t)) * 0.045
                row.append((math.sin(ang) * rad, hy * math.cos(ang) * rad * 0.80, z - dip * (r / 2.0)))
            grid.append(row)
        bm_sk = bmesh.new()
        add_solid_grid(bm_sk, grid, thickness=0.032)
        new_mesh_obj(f"Green_Skirt_{half}", bm_sk, pal["green_main"], col, smooth=False, parent=root)

    # Thick Layered Wrapped Gold Scarf Cowl + Billowing Tail!
    bm_sc = bmesh.new()
    loft_rings(bm_sc, [
        oval_ring((0, 0.01, 1.50), 0.305, 0.235, 10),
        oval_ring((0, 0.01, 1.58), 0.335, 0.255, 10),
        oval_ring((0, 0.01, 1.66), 0.275, 0.220, 10),
        oval_ring((0, 0.01, 1.72), 0.215, 0.185, 10),
    ])
    # Billowing double-layer scarf tail sweeping back (+Y) and right (+X) with graceful upward curl!
    tail_grid = []
    for r in range(6):
        v = r / 5.0
        cx = 0.22 + v * 0.72
        cy = 0.16 + v * 0.36
        cz = 1.62 - v * 0.32 + math.sin(v * math.pi) * 0.14
        hw = 0.112 + v * 0.028 - (v ** 3) * 0.045
        tail_grid.append([
            (cx, cy - 0.02, cz - hw),
            (cx, cy + 0.05, cz),
            (cx, cy - 0.02, cz + hw),
        ])
    add_solid_grid(bm_sc, tail_grid, thickness=0.036)
    new_mesh_obj("Green_GoldScarf", bm_sc, pal["gold"], col, smooth=False, parent=root)

    # Glowing Triangle emblems (chest + upper back)
    build_emblem("green", (0, -0.215, 1.32), pal["green_glow"], col, root, back=False)
    build_emblem("green", (0, 0.220, 1.32), pal["green_glow"], col, root, back=True)

    return col, root


# ---------------------------------------------------------------------------
# Pedestals, Studio Lighting & Rendering
# ---------------------------------------------------------------------------

def build_pedestal(name, x_offset, mat_glow, pal, col):
    bm_base = bmesh.new()
    loft_rings(bm_base, [
        oval_ring((x_offset, 0, -0.18), 0.98, 0.98, 32),
        oval_ring((x_offset, 0, -0.02), 0.95, 0.95, 32),
        oval_ring((x_offset, 0, 0.0), 0.90, 0.90, 32),
    ])
    new_mesh_obj(name, bm_base, pal["pedestal"], col, smooth=True)

    for z_ring, r_ring in [(-0.008, 0.79), (-0.11, 0.975)]:
        bm_r = bmesh.new()
        segs = 32
        r_in = r_ring - 0.028 if z_ring > -0.05 else r_ring
        r_out = r_ring + 0.028 if z_ring > -0.05 else r_ring + 0.015
        h = 0.018 if z_ring > -0.05 else 0.032
        if z_ring > -0.05:
            loft_rings(bm_r, [
                oval_ring((x_offset, 0, z_ring), r_in, r_in, segs),
                oval_ring((x_offset, 0, z_ring + h), r_out, r_out, segs),
                oval_ring((x_offset, 0, z_ring), r_out, r_out, segs),
            ], cap_start=False, cap_end=False)
        else:
            loft_rings(bm_r, [
                oval_ring((x_offset, 0, z_ring), r_in, r_in, segs),
                oval_ring((x_offset, 0, z_ring + h), r_out, r_out, segs),
            ], cap_start=False, cap_end=False)
        new_mesh_obj(f"{name}_Glow_{z_ring:.2f}", bm_r, mat_glow, col, smooth=True)


def setup_studio(pal):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 900
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Punchy'

    # Deep moody purple-indigo world matching concept art
    world = bpy.data.worlds.new("CarnivalStudio")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_rgba("#160E26")
        bg.inputs["Strength"].default_value = 0.85

    col_studio = get_or_create_collection("Studio")

    # Studio backdrop floor
    bm_fl = bmesh.new()
    v1 = bm_fl.verts.new((-20, -20, -0.18))
    v2 = bm_fl.verts.new((20, -20, -0.18))
    v3 = bm_fl.verts.new((20, 20, -0.18))
    v4 = bm_fl.verts.new((-20, 20, -0.18))
    bm_fl.faces.new((v1, v2, v3, v4))
    new_mesh_obj("Studio_Floor", bm_fl, pal["pedestal"], col_studio, smooth=False)

    # 3-Point Soft Area Lighting (warmer & brighter so gold, emerald & crimson pop!)
    lights = [
        ("KeyLight", (-5.2, -6.5, 6.2), (1.05, 0.0, -0.68), 640, (1.0, 0.94, 0.86), 5.0),
        ("FillLight", (5.5, -4.8, 3.8), (1.18, 0.0, 0.85), 320, (0.80, 0.88, 1.0), 5.5),
        ("RimLight", (0.0, 5.5, 5.0), (1.15, 0.0, math.pi), 480, (0.90, 0.82, 1.0), 8.0),
    ]
    for lname, loc, rot, energy, color, size in lights:
        ldata = bpy.data.lights.new(lname, type='AREA')
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        lobj = bpy.data.objects.new(lname, ldata)
        lobj.location = Vector(loc)
        lobj.rotation_euler = rot
        col_studio.objects.link(lobj)

    # Camera helper
    cam_data = bpy.data.cameras.new("MainCam")
    cam_data.lens = 45
    cam_obj = bpy.data.objects.new("MainCam", cam_data)
    col_studio.objects.link(cam_obj)
    scene.camera = cam_obj
    return cam_obj, col_studio


def aim_camera(cam_obj, loc, target):
    cam_obj.location = Vector(loc)
    direction = Vector(target) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()


def export_character_glb(root_obj, col, filepath):
    bpy.ops.object.select_all(action='DESELECT')
    saved_loc = root_obj.location.copy()
    root_obj.location = Vector((0, 0, 0))
    for obj in col.objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=False,
    )
    root_obj.location = saved_loc
    bpy.ops.object.select_all(action='DESELECT')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    pal = create_palette()
    cam_obj, col_studio = setup_studio(pal)

    col_red, root_red = build_red_acrobat(pal, -2.55)
    col_blue, root_blue = build_blue_jester(pal, 0.0)
    col_green, root_green = build_green_masquerade(pal, 2.55)

    # Showcase pedestals in Studio collection so GLB exports stay pedestal-free!
    build_pedestal("Pedestal_Red", -2.55, pal["red_glow"], pal, col_studio)
    build_pedestal("Pedestal_Blue", 0.0, pal["blue_glow"], pal, col_studio)
    build_pedestal("Pedestal_Green", 2.55, pal["green_glow"], pal, col_studio)

    # Save master .blend
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)

    # Export clean individual GLBs (feet at y=0, no pedestals)
    export_character_glb(root_red, col_red, os.path.join(EXPORT_DIR, "red_acrobat.glb"))
    export_character_glb(root_blue, col_blue, os.path.join(EXPORT_DIR, "blue_jester.glb"))
    export_character_glb(root_green, col_green, os.path.join(EXPORT_DIR, "green_masquerade.glb"))

    # Render front hero shot + rear 3/4 shot (all 3 pedestals unclipped!)
    cam_obj.data.lens = 42
    scene = bpy.context.scene
    aim_camera(cam_obj, (0.0, -9.8, 2.25), (0.0, 0.0, 1.12))
    scene.render.filepath = os.path.join(RENDER_DIR, "hero_front.png")
    bpy.ops.render.render(write_still=True)

    aim_camera(cam_obj, (1.8, 9.6, 2.6), (0.0, 0.0, 1.15))
    scene.render.filepath = os.path.join(RENDER_DIR, "hero_rear.png")
    bpy.ops.render.render(write_still=True)

    # Re-aim camera to front hero shot and re-save so opening in Blender shows the front view!
    aim_camera(cam_obj, (0.0, -9.8, 2.25), (0.0, 0.0, 1.12))
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print("DONE:", BLEND_PATH)


if __name__ == "__main__":
    main()
