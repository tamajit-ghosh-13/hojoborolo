"""
Rigs all 3 Style A Haunted Carnival characters in lane_wars_characters.blend with
a 17-bone biomechanical armature, real knee/elbow bending skin weights, and 5
realistic skeletal animation actions (Run, Jump, Slide, Dash, Idle).

Outputs:
  - blender/lane_wars_characters_rigged.blend
  - blender/exports/{red_acrobat,blue_jester,green_masquerade}.glb (with embedded animations!)
  - blender/renders/rig_run_stride.png
  - blender/renders/rig_jump.png
  - blender/renders/rig_slide.png
"""

import math
import os
import shutil
import bpy
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
IN_BLEND = os.path.join(SCRIPT_DIR, "lane_wars_characters.blend")
OUT_BLEND = os.path.join(SCRIPT_DIR, "lane_wars_characters_rigged.blend")
EXPORT_DIR = os.path.join(SCRIPT_DIR, "exports")
RENDER_DIR = os.path.join(SCRIPT_DIR, "renders")
PHONE_MODELS = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "apps", "phone", "public", "models"))
PROJ_MODELS = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "apps", "projector", "public", "models"))

os.makedirs(EXPORT_DIR, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# Armature Construction (aligned world-axis bone rolls for predictable XYZ Eulers!)
# ---------------------------------------------------------------------------

def create_character_armature(team, x_offset, col):
    arm_data = bpy.data.armatures.new(f"{team}_RigData")
    arm_obj = bpy.data.objects.new(f"{team}_Rig", arm_data)
    col.objects.link(arm_obj)
    arm_obj.location = Vector((x_offset, 0.0, 0.0))

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None, connect=False, roll_vec=(0, -1, 0)):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.align_roll(Vector(roll_vec))
        if parent is not None:
            b.parent = parent
            b.use_connect = connect
        return b

    # Spine chain (upward +Z)
    hips = add_bone("Hips", (0, 0.0, 1.00), (0, 0.0, 1.18))
    spine = add_bone("Spine", (0, 0.0, 1.18), (0, 0.0, 1.50), hips, True)
    neck = add_bone("Neck", (0, 0.0, 1.50), (0, 0.0, 1.74), spine, True)
    head = add_bone("Head", (0, 0.0, 1.74), (0, 0.0, 2.30), neck, True)

    # Flowing cape / scarf secondary bone (attached to upper spine, angled backward)
    add_bone("Cape", (0, 0.22, 1.50), (0, 0.44, 0.72), spine, False)

    # Left (-X viewer's left) & Right (+X viewer's right) arms
    for side, s in (("L", -1.0), ("R", 1.0)):
        ua = add_bone(f"UpperArm_{side}", (s * 0.31, 0.01, 1.50), (s * 0.54, 0.05, 1.24), spine, False)
        fa = add_bone(f"Forearm_{side}", (s * 0.54, 0.05, 1.24), (s * 0.68, -0.07, 1.00), ua, True)
        add_bone(f"Hand_{side}", (s * 0.68, -0.07, 1.00), (s * 0.74, -0.14, 0.84), fa, True)

    # Left & Right legs
    for side, s in (("L", -1.0), ("R", 1.0)):
        th = add_bone(f"Thigh_{side}", (s * 0.17, 0.02, 1.02), (s * 0.35, -0.10, 0.72), hips, False)
        sh = add_bone(f"Shin_{side}", (s * 0.35, -0.10, 0.72), (s * 0.38, 0.02, 0.44), th, True)
        add_bone(f"Foot_{side}", (s * 0.38, 0.02, 0.44), (s * 0.40, -0.16, 0.04), sh, True)

    bpy.ops.object.mode_set(mode='OBJECT')
    return arm_obj


def classify_rigid_bone(obj_name, team):
    """Maps each named mesh part cleanly to its rigid bone (or 'BLEND_ARM'/'BLEND_LEG')."""
    n = obj_name.lower()
    if "arm_left" in n:
        return "BLEND_ARM_L"
    if "arm_right" in n:
        return "BLEND_ARM_R"
    if "leg_left" in n:
        return "BLEND_LEG_L"
    if "leg_right" in n:
        return "BLEND_LEG_R"
    if "bootsole" in n:
        return "Foot_L" if "left" in n else "Foot_R"
    if "boot" in n and "left" in n:
        return "BLEND_BOOT_L"
    if "boot" in n and "right" in n:
        return "BLEND_BOOT_R"
    if "hand_left" in n or "cuff_left" in n or "bracer_left" in n:
        return "Hand_L" if "hand" in n else "Forearm_L"
    if "hand_right" in n or "cuff_right" in n or "bracer_right" in n:
        return "Hand_R" if "hand" in n else "Forearm_R"
    if any(k in n for k in ("hood", "crown", "skull", "eyesocket", "eyeglow", "eyecyan", "eyecutout",
                            "face", "visor", "mask", "jesterhorn", "hornbell", "feather")):
        return "Head"
    if "neck" in n:
        return "Neck"
    if any(k in n for k in ("cape", "goldscarf")):
        return "Cape"
    if team == "red" and "emblem_back" in n:
        return "Cape"
    if any(k in n for k in ("belt", "buckle", "skirt", "goldsash")):
        return "Hips"
    return "Spine"


def bind_character_meshes(team, col, root_obj, arm_obj):
    """
    Reparents every mesh cleanly to the armature with an Armature modifier,
    keeping crisp flat-shaded facets on rigid parts and smooth 2-bone hinge bends
    strictly at elbows and knees!
    """
    meshes = [o for o in col.objects if o.type == 'MESH']
    arm_origin = arm_obj.location.copy()

    # Record world matrices first so nothing shifts visually when reparenting
    world_mats = {o: o.matrix_world.copy() for o in meshes}

    for o in meshes:
        # Remove old Empty root parenting cleanly & parent to armature with transform preserved
        o.parent = arm_obj
        o.matrix_world = world_mats[o]

        # Clear existing vertex groups & add Armature modifier
        o.vertex_groups.clear()
        for mod in list(o.modifiers):
            if mod.type == 'ARMATURE':
                o.modifiers.remove(mod)
        mod = o.modifiers.new(name="Armature", type='ARMATURE')
        mod.object = arm_obj

        role = classify_rigid_bone(o.name, team)
        v_indices = [v.index for v in o.data.vertices]

        if role == "BLEND_ARM_L" or role == "BLEND_ARM_R":
            side = "L" if role.endswith("L") else "R"
            vg_u = o.vertex_groups.new(name=f"UpperArm_{side}")
            vg_f = o.vertex_groups.new(name=f"Forearm_{side}")
            elbow_z = 1.24
            band = 0.09
            for v in o.data.vertices:
                wz = (o.matrix_world @ v.co).z
                t = max(0.0, min(1.0, (elbow_z + band - wz) / (2.0 * band)))
                if t < 0.99:
                    vg_u.add([v.index], 1.0 - t, 'REPLACE')
                if t > 0.01:
                    vg_f.add([v.index], t, 'REPLACE')
        elif role == "BLEND_LEG_L" or role == "BLEND_LEG_R":
            side = "L" if role.endswith("L") else "R"
            vg_t = o.vertex_groups.new(name=f"Thigh_{side}")
            vg_s = o.vertex_groups.new(name=f"Shin_{side}")
            knee_z = 0.72
            band = 0.09
            for v in o.data.vertices:
                wz = (o.matrix_world @ v.co).z
                t = max(0.0, min(1.0, (knee_z + band - wz) / (2.0 * band)))
                if t < 0.99:
                    vg_t.add([v.index], 1.0 - t, 'REPLACE')
                if t > 0.01:
                    vg_s.add([v.index], t, 'REPLACE')
        elif role == "BLEND_BOOT_L" or role == "BLEND_BOOT_R":
            side = "L" if role.endswith("L") else "R"
            vg_s = o.vertex_groups.new(name=f"Shin_{side}")
            vg_f = o.vertex_groups.new(name=f"Foot_{side}")
            ankle_z = 0.21
            band = 0.06
            for v in o.data.vertices:
                wz = (o.matrix_world @ v.co).z
                t = max(0.0, min(1.0, (ankle_z + band - wz) / (2.0 * band)))
                if t < 0.99:
                    vg_s.add([v.index], 1.0 - t, 'REPLACE')
                if t > 0.01:
                    vg_f.add([v.index], t, 'REPLACE')
        else:
            vg = o.vertex_groups.new(name=role)
            vg.add(v_indices, 1.0, 'REPLACE')

    # Clean up unused old static root Empty & boot Empties
    for o in list(col.objects):
        if o.type == 'EMPTY' and o != arm_obj:
            bpy.data.objects.remove(o, do_unlink=True)
    arm_obj.location = arm_origin


# ---------------------------------------------------------------------------
# Realistic Biomechanical Pose & Action Library (Blender Z-up, front = -Y)
# Note: On bones aligned with roll_vec=(0, -1, 0):
#   - Check per-bone rotation using world-axis quaternion delta! Zero roll guesswork!
# ---------------------------------------------------------------------------

def set_pose_world_euler(arm_obj, bone_name, rx_deg=0.0, ry_deg=0.0, rz_deg=0.0, loc=(0.0, 0.0, 0.0)):
    pb = arm_obj.pose.bones.get(bone_name)
    if not pb:
        return
    pb.rotation_mode = 'XYZ'
    # Convert desired armature-space XYZ Euler into bone-local rotation matrix using bone.matrix_local!
    bone = arm_obj.data.bones[bone_name]
    rest_rot = bone.matrix_local.to_3x3()
    desired_world = Euler((math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)), 'XYZ').to_matrix()
    local_delta = rest_rot.inverted() @ desired_world @ rest_rot
    pb.rotation_euler = local_delta.to_euler('XYZ')
    if bone_name == "Hips":
        # Convert desired armature-space translation into Hips bone-local space!
        pb.location = rest_rot.inverted() @ Vector(loc)


def key_all(arm_obj, frame):
    for pb in arm_obj.pose.bones:
        pb.keyframe_insert(data_path="rotation_euler", frame=frame)
        if pb.name == "Hips":
            pb.keyframe_insert(data_path="location", frame=frame)


def reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)


def build_action(arm_obj, name, frame_count, pose_fn, sample_step=2):
    """Creates a clean Blender Action + NLA strip ready for glTF multi-action export."""
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    action = bpy.data.actions.new(name=f"{arm_obj.name}_{name}")
    arm_obj.animation_data.action = action
    # Ensure action uses clean name in glTF (Blender exports NLA track name or action name)
    for f in range(1, frame_count + 1, sample_step):
        t = (f - 1) / float(max(1, frame_count - 1))
        reset_pose(arm_obj)
        pose_fn(arm_obj, t)
        key_all(arm_obj, f)
    if (frame_count - 1) % sample_step != 0:
        reset_pose(arm_obj)
        pose_fn(arm_obj, 1.0)
        key_all(arm_obj, frame_count)

    # Push to NLA track named exactly `name` (Run, Jump, Slide, Dash, Idle)
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, action)
    strip.name = name
    strip.action_frame_start = 1
    strip.action_frame_end = frame_count
    # Clear active action so NLA tracks export cleanly without duplicate clip
    arm_obj.animation_data.action = None
    return action


def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def ground_lowest_foot(arm, min_z=0.0, air_lift=0.0):
    """Shifts Hips vertically so the lowest boot sole touches min_z + air_lift exactly."""
    bpy.context.view_layer.update()
    fl = arm.pose.bones.get("Foot_L")
    fr = arm.pose.bones.get("Foot_R")
    if not fl or not fr:
        return
    # Foot bone tail sits at the sole (z = 0.04 in rest pose -> subtract 0.04 for sole bottom)
    lowest = min(fl.tail.z, fr.tail.z) - 0.04
    delta_z = (min_z + air_lift) - lowest
    hip_bone = arm.data.bones["Hips"]
    rest_rot = hip_bone.matrix_local.to_3x3()
    hp = arm.pose.bones["Hips"]
    hp.location += rest_rot.inverted() @ Vector((0.0, 0.0, delta_z))


# World-space Euler sign convention (character faces -Y, +X right, +Z up):
#   Downward limb (-Z):  rx > 0 swings BACK (+Y); rx < 0 swings FORWARD (-Y)
#   Upward spine (+Z):   rx > 0 leans FORWARD (-Y); rx < 0 leans BACK (+Y)

def pose_run(arm, t):
    """Smooth C2-continuous athletic run cycle with true stance grounding & rear-camera clarity."""
    phase = t * 2.0 * math.pi
    s = math.sin(phase)
    c = math.cos(phase)

    # Flight lift peaks smoothly right between contacts (2x per stride, zero hard snaps!)
    flight = (c * c) * 0.085

    # Natural hip yaw + subtle lateral pelvic drop + gentle athletic forward lean
    set_pose_world_euler(arm, "Hips", rx_deg=4.0, ry_deg=s * 3.0, rz_deg=s * 6.5, loc=(0, 0, 0))
    set_pose_world_euler(arm, "Spine", rx_deg=8.0 + abs(s) * 2.0, ry_deg=-s * 2.5, rz_deg=-s * 8.0)
    set_pose_world_euler(arm, "Neck", rx_deg=-4.0)
    set_pose_world_euler(arm, "Head", rx_deg=-6.0, ry_deg=s * 1.5, rz_deg=s * 2.0)

    # Drape cape/scarf fluidly downward so legs & boots remain clearly visible from behind!
    lag = math.sin(phase - 0.9)
    set_pose_world_euler(arm, "Cape", rx_deg=11.0 + (0.5 + 0.5 * lag) * 9.0, rz_deg=-s * 7.0)

    # Continuous sinusoidal leg stride (ZERO step discontinuities!)
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        ps = math.sin(phase + (0.0 if sgn > 0 else math.pi))
        # Smooth recovery knee bend peaks cleanly right after toe-off, opens for heel strike
        knee_wave = 0.5 - 0.5 * math.sin(phase + (0.0 if sgn > 0 else math.pi) + 0.95)
        thigh_x = -ps * 28.0 + 3.0
        shin_x = 8.0 + knee_wave * 34.0
        foot_x = -12.0 * math.sin(phase + (0.0 if sgn > 0 else math.pi) - 0.35)
        set_pose_world_euler(arm, f"Thigh_{side}", rx_deg=thigh_x)
        set_pose_world_euler(arm, f"Shin_{side}", rx_deg=shin_x)
        set_pose_world_euler(arm, f"Foot_{side}", rx_deg=foot_x)

    # Relaxed counter-pumping arms with soft natural elbow bend (never tucked into chest!)
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        ps = math.sin(phase + (math.pi if sgn < 0 else 0.0))
        ua_x = -ps * 26.0 + 2.0
        fa_x = -24.0 - (0.5 + 0.5 * ps) * 18.0
        set_pose_world_euler(arm, f"UpperArm_{side}", rx_deg=ua_x, rz_deg=sgn * 5.0)
        set_pose_world_euler(arm, f"Forearm_{side}", rx_deg=fa_x)
        set_pose_world_euler(arm, f"Hand_{side}", rx_deg=-6.0)

    # Plant stance foot precisely on Z = 0.00m + smooth mid-stride flight lift!
    ground_lowest_foot(arm, min_z=0.0, air_lift=flight)


def pose_jump(arm, t):
    """Crisp anticipation crouch -> explosive vault arc -> tucked apex -> cushioned landing."""
    # Phase weights (all smooth!)
    crouch = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.14, 0.28, t))
    air = smoothstep(0.16, 0.42, t) * (1.0 - smoothstep(0.58, 0.88, t))
    land = smoothstep(0.78, 0.90, t) * (1.0 - smoothstep(0.90, 1.0, t))
    dip = -0.14 * crouch - 0.10 * land
    z = dip + math.sin(max(0.0, min(1.0, (t - 0.12) / 0.78)) * math.pi) * 1.18 if 0.12 <= t <= 0.90 else dip

    set_pose_world_euler(arm, "Hips", rx_deg=8.0 * air + 10.0 * crouch, rz_deg=4.0 * air, loc=(0, 0, z))
    set_pose_world_euler(arm, "Spine", rx_deg=12.0 * crouch + 8.0 * air + 10.0 * land)
    set_pose_world_euler(arm, "Head", rx_deg=-8.0 * air - 8.0 * crouch)
    set_pose_world_euler(arm, "Cape", rx_deg=10.0 + air * 22.0)

    # Front knee tucks cleanly while trailing leg sweeps back naturally
    set_pose_world_euler(arm, "Thigh_L", rx_deg=14.0 * (crouch + land) - 48.0 * air)
    set_pose_world_euler(arm, "Shin_L", rx_deg=26.0 * (crouch + land) + 64.0 * air)
    set_pose_world_euler(arm, "Foot_L", rx_deg=18.0 * air)

    set_pose_world_euler(arm, "Thigh_R", rx_deg=14.0 * (crouch + land) + 22.0 * air)
    set_pose_world_euler(arm, "Shin_R", rx_deg=26.0 * (crouch + land) + 46.0 * air)
    set_pose_world_euler(arm, "Foot_R", rx_deg=22.0 * air)

    # Arms swing forward & up cleanly during vault (never flailing straight out!)
    set_pose_world_euler(arm, "UpperArm_L", rx_deg=18.0 * crouch - 58.0 * air, ry_deg=10.0 * air)
    set_pose_world_euler(arm, "Forearm_L", rx_deg=-26.0 - 20.0 * air)
    set_pose_world_euler(arm, "UpperArm_R", rx_deg=18.0 * crouch - 40.0 * air, ry_deg=-12.0 * air)
    set_pose_world_euler(arm, "Forearm_R", rx_deg=-24.0 - 26.0 * air)


def pose_slide(arm, t):
    """Low grounded power-slide clearly readable from the behind-the-runner phone camera."""
    env = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.80, 1.0, t))
    # Subtle backward lean + athletic twist so torso stays upright enough NOT to fill the rear camera!
    set_pose_world_euler(arm, "Hips", rx_deg=-8.0 * env, rz_deg=-18.0 * env, loc=(0, 0, -0.22 * env))
    set_pose_world_euler(arm, "Spine", rx_deg=-18.0 * env, rz_deg=12.0 * env)
    set_pose_world_euler(arm, "Neck", rx_deg=10.0 * env)
    set_pose_world_euler(arm, "Head", rx_deg=12.0 * env)
    set_pose_world_euler(arm, "Cape", rx_deg=20.0 * env)

    # Right leg glides straight ahead, left knee tucks tightly under!
    set_pose_world_euler(arm, "Thigh_R", rx_deg=-52.0 * env)
    set_pose_world_euler(arm, "Shin_R", rx_deg=10.0 * env)
    set_pose_world_euler(arm, "Foot_R", rx_deg=16.0 * env)

    set_pose_world_euler(arm, "Thigh_L", rx_deg=-18.0 * env)
    set_pose_world_euler(arm, "Shin_L", rx_deg=68.0 * env)
    set_pose_world_euler(arm, "Foot_L", rx_deg=20.0 * env)

    # Arms braced smoothly out to the sides
    set_pose_world_euler(arm, "UpperArm_L", rx_deg=20.0 * env, ry_deg=16.0 * env)
    set_pose_world_euler(arm, "Forearm_L", rx_deg=-26.0 * env)
    set_pose_world_euler(arm, "UpperArm_R", rx_deg=-26.0 * env, ry_deg=-18.0 * env)
    set_pose_world_euler(arm, "Forearm_R", rx_deg=-24.0 * env)

    # Keep boots skimming cleanly above Z = 0.02m (zero boardwalk clipping!)
    if env > 0.05:
        ground_lowest_foot(arm, min_z=0.02, air_lift=0.0)


def pose_dash(arm, t):
    """High-speed forward sprint with aerodynamic lean & clean swept-back arms."""
    phase = t * 2.0 * math.pi
    s = math.sin(phase)
    c = math.cos(phase)
    flight = (c * c) * 0.11

    set_pose_world_euler(arm, "Hips", rx_deg=10.0, ry_deg=s * 3.5, rz_deg=s * 8.0, loc=(0, 0, 0))
    set_pose_world_euler(arm, "Spine", rx_deg=18.0, rz_deg=-s * 9.0)
    set_pose_world_euler(arm, "Neck", rx_deg=-8.0)
    set_pose_world_euler(arm, "Head", rx_deg=-12.0)
    set_pose_world_euler(arm, "Cape", rx_deg=28.0 + (0.5 + 0.5 * math.sin(phase - 0.6)) * 10.0)

    for side, sgn in (("L", 1.0), ("R", -1.0)):
        ps = math.sin(phase + (0.0 if sgn > 0 else math.pi))
        knee_wave = 0.5 - 0.5 * math.sin(phase + (0.0 if sgn > 0 else math.pi) + 0.9)
        thigh_x = -ps * 36.0 - 4.0
        shin_x = 10.0 + knee_wave * 40.0
        foot_x = -14.0 * ps
        set_pose_world_euler(arm, f"Thigh_{side}", rx_deg=thigh_x)
        set_pose_world_euler(arm, f"Shin_{side}", rx_deg=shin_x)
        set_pose_world_euler(arm, f"Foot_{side}", rx_deg=foot_x)

    set_pose_world_euler(arm, "UpperArm_L", rx_deg=42.0 + s * 6.0, ry_deg=8.0)
    set_pose_world_euler(arm, "Forearm_L", rx_deg=-16.0)
    set_pose_world_euler(arm, "UpperArm_R", rx_deg=42.0 - s * 6.0, ry_deg=-8.0)
    set_pose_world_euler(arm, "Forearm_R", rx_deg=-16.0)

    ground_lowest_foot(arm, min_z=0.0, air_lift=flight)


def pose_idle(arm, t):
    phase = t * 2.0 * math.pi
    b = math.sin(phase)
    set_pose_world_euler(arm, "Hips", rx_deg=2, loc=(0, 0, b * 0.025))
    set_pose_world_euler(arm, "Spine", rx_deg=3 + b * 2.0)
    set_pose_world_euler(arm, "Head", rx_deg=-2 - b * 1.5, rz_deg=math.sin(phase * 0.5) * 4.0)
    set_pose_world_euler(arm, "Cape", rx_deg=8 + abs(b) * 5)
    set_pose_world_euler(arm, "UpperArm_L", rx_deg=b * 4, ry_deg=4)
    set_pose_world_euler(arm, "Forearm_L", rx_deg=-16 - b * 3)
    set_pose_world_euler(arm, "UpperArm_R", rx_deg=-b * 4, ry_deg=-4)
    set_pose_world_euler(arm, "Forearm_R", rx_deg=-16 + b * 3)


def export_rigged_glb(arm_obj, col, filepath):
    bpy.ops.object.select_all(action='DESELECT')
    saved = arm_obj.location.copy()
    arm_obj.location = Vector((0.0, 0.0, 0.0))
    for o in col.objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_animations=True,
        export_animation_mode='NLA_TRACKS',
        export_nla_strips=True,
        export_optimize_animation_size=True,
    )
    arm_obj.location = saved
    bpy.ops.object.select_all(action='DESELECT')


def main():
    bpy.ops.wm.open_mainfile(filepath=IN_BLEND)
    scene = bpy.context.scene
    scene.render.fps = 24

    specs = [
        ("red", "Red_CrimsonAcrobat", "Red_Acrobat_Root", -2.55, "red_acrobat.glb"),
        ("blue", "Blue_CobaltJester", "Blue_Jester_Root", 0.0, "blue_jester.glb"),
        ("green", "Green_EmeraldMasquerade", "Green_Masquerade_Root", 2.55, "green_masquerade.glb"),
    ]

    rigs = []
    for team, col_name, root_name, x_off, glb_name in specs:
        col = bpy.data.collections[col_name]
        root_obj = bpy.data.objects.get(root_name)
        arm = create_character_armature(team, x_off, col)
        bind_character_meshes(team, col, root_obj, arm)

        # Build all 5 athletic biomechanical actions (every frame sampled for silky C2 motion!)
        build_action(arm, "Run", 24, pose_run, sample_step=1)
        build_action(arm, "Jump", 18, pose_jump, sample_step=1)
        build_action(arm, "Slide", 18, pose_slide, sample_step=1)
        build_action(arm, "Dash", 16, pose_dash, sample_step=1)
        build_action(arm, "Idle", 24, pose_idle, sample_step=2)

        out_glb = os.path.join(EXPORT_DIR, glb_name)
        export_rigged_glb(arm, col, out_glb)
        # Copy straight into phone & projector public/models
        shutil.copy2(out_glb, os.path.join(PHONE_MODELS, glb_name))
        shutil.copy2(out_glb, os.path.join(PROJ_MODELS, glb_name))
        rigs.append(arm)

    # Render 3-pose verification shots with NLA muted so each pose shows purely!
    for arm in rigs:
        for tr in arm.animation_data.nla_tracks:
            tr.mute = True
    cam = scene.camera
    cam.data.lens = 40

    def aim(loc, target):
        cam.location = Vector(loc)
        cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()

    def apply_preview_pose(fn, t):
        for arm in rigs:
            reset_pose(arm)
            fn(arm, t)
        bpy.context.view_layer.update()

    # 3/4 dynamic side-front angle shows bent knees, elbow pumps, and stance grounding clearly!
    aim((5.6, -7.8, 2.15), (0.0, 0.0, 1.15))
    apply_preview_pose(pose_run, 0.25)
    scene.render.filepath = os.path.join(RENDER_DIR, "rig_run_stride.png")
    bpy.ops.render.render(write_still=True)

    apply_preview_pose(pose_jump, 0.5)
    scene.render.filepath = os.path.join(RENDER_DIR, "rig_jump.png")
    bpy.ops.render.render(write_still=True)

    apply_preview_pose(pose_slide, 0.5)
    scene.render.filepath = os.path.join(RENDER_DIR, "rig_slide.png")
    bpy.ops.render.render(write_still=True)

    # Rear chase phone-camera view (matches apps/phone RunnerScene3D camera angle!)
    aim((0.0, 7.1, 4.05), (0.0, -3.0, 1.25))
    apply_preview_pose(pose_run, 0.25)
    scene.render.filepath = os.path.join(RENDER_DIR, "rig_phone_run.png")
    bpy.ops.render.render(write_still=True)

    apply_preview_pose(pose_slide, 0.5)
    scene.render.filepath = os.path.join(RENDER_DIR, "rig_phone_slide.png")
    bpy.ops.render.render(write_still=True)

    # Set active preview on Run track so pressing Spacebar in Blender plays the sprint!
    for arm in rigs:
        reset_pose(arm)
        for tr in arm.animation_data.nla_tracks:
            tr.mute = (tr.name != "Run")
    scene.frame_start = 1
    scene.frame_end = 16
    scene.frame_set(4)
    aim((0.0, -9.8, 2.25), (0.0, 0.0, 1.15))

    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print("DONE RIGGING:", OUT_BLEND)


if __name__ == "__main__":
    main()
