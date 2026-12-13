# Real-Blender check of the smooth-blend kit (src/blender-blend.py), run by hand with Blender's own Python:
#   blender -b -P test/blender-blend-real-check.py      (or: python -I test/blender-blend-real-check.py with the bpy package)
# It runs Bob's code the way a Blender MCP add-on does (exec in a fresh namespace), wrapped the way
# src/blender-blend.js wraps it, and checks sizes, closed skins, outward faces, colours and where bob_save puts files.
import json, os, sys, tempfile
import bpy, bmesh

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = open(os.path.join(HERE, "..", "src", "blender-blend.py"), encoding="utf-8").read().replace("\r\n", "\n")
OUT = tempfile.mkdtemp(prefix="bob-blend-real-")
passed = failed = 0


def check(name, ok, extra=""):
    global passed, failed
    passed += bool(ok); failed += not ok
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or not extra else " -> " + str(extra)))


def run(code):
    wrapped = "BOB_3D_DIR = %s\n%s\n__bob_code = %s\nexec(compile(__bob_code, '<your code>', 'exec'), globals())\n" % (json.dumps(OUT), KIT, json.dumps(code))
    ns = {"bpy": bpy}
    exec(wrapped, ns)
    return ns


def volume(ob):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    v = bm.calc_volume(signed=True); open_edges = sum(1 for e in bm.edges if not e.is_manifold); bm.free()
    return v, open_edges


bpy.ops.wm.read_factory_settings(use_empty=True)
run('blend.build("Ball", [dict(op="add", shape=blend.sphere((0, 0, 0), 1))], bounds=((-1, -1, -1), (1, 1, 1)))')
v, o = volume(bpy.data.objects["Ball"])
check("a ball of radius 1 has the right volume (within 1%%), a closed skin and outward faces: %.3f" % v, abs(v - 4.18879) < 0.042 and o == 0, (v, o))
run('blend.build("Brick", [dict(op="add", shape=blend.box((0, 0, 0), (2, 1, 0.5)))], bounds=((-1, -0.5, -0.25), (1, 0.5, 0.25)))')
ob = bpy.data.objects["Brick"]; v, o = volume(ob); d = ob.dimensions
check("a 2 x 1 x 0.5 box comes out that size (within 1%%): %.3f x %.3f x %.3f" % tuple(d), all(abs(a - b) < 0.01 * b + 1e-3 for a, b in zip(d, (2, 1, 0.5))) and abs(v - 1) < 0.01 and o == 0, (tuple(d), v))
run('blend.build("Holed", [dict(op="add", shape=blend.box((0, 0, 0), (2, 2, 0.5))), dict(op="cut", shape=blend.cylinder((0, 0, -1), (0, 0, 1), 0.4))], bounds=((-1, -1, -0.25), (1, 1, 0.25)))')
v, o = volume(bpy.data.objects["Holed"])
check("cut makes a hole: %.3f" % v, abs(v - (2.0 - 3.14159 * 0.16 * 0.5)) < 0.03 and o == 0, v)
ns = run('''dog = blend.build("Dog", [
  dict(op="add", shape=blend.ellipsoid((0, 0, 0.6), (0.5, 0.25, 0.25)), colour=(0.6, 0.4, 0.2)),
  dict(op="add", shape=blend.sphere((0.55, 0, 0.85), 0.18), blend=0.08, colour=(0.6, 0.4, 0.2)),
  dict(op="add", shape=blend.capsule((0.3, 0.12, 0.5), (0.3, 0.12, 0), 0.07), blend=0.05, colour=(0.5, 0.3, 0.1)),
  dict(op="add", shape=blend.capsule((-0.3, 0.12, 0.5), (-0.3, 0.12, 0), 0.07), blend=0.05, colour=(0.5, 0.3, 0.1)),
  dict(op="paint", shape=blend.sphere((0.72, 0, 0.88), 0.04), colour=(0, 0, 0)),
], bounds=((-0.7, -0.4, -0.1), (0.8, 0.4, 1.1)), mirror_x=False)
p = bob_save("dog")''')
dog = bpy.data.objects["Dog"]; v, o = volume(dog)
check("a dog is one closed piece, marked smooth blend", o == 0 and v > 0 and dog.get("bob_way") == "smooth blend", (v, o))
cols = dog.data.color_attributes["Colour"].data
check("it has its colours, nose painted black", any(c.color[0] < 0.05 for c in cols) and any(abs(c.color[0] - 0.6) < 0.01 for c in cols))
check("bob_save put it in smooth-blend", ns["p"] == os.path.join(OUT, "smooth-blend", "dog.glb") and os.path.getsize(ns["p"]) > 1000, ns["p"])
ns2 = run('p = bob_save("dog")')
check("a second save never writes over the first", ns2["p"] != ns["p"] and os.path.exists(ns2["p"]) and ns2["p"].startswith(os.path.join(OUT, "smooth-blend", "dog-")), ns2["p"])
bpy.ops.wm.read_factory_settings(use_empty=True)
ns3 = run('bpy.ops.mesh.primitive_cube_add(size=1)\np = bob_save("my cube!")')
check("a plain bpy mesh goes to mesh, name made safe", ns3["p"] == os.path.join(OUT, "mesh", "my-cube.glb") and os.path.exists(ns3["p"]), ns3["p"])
bpy.ops.wm.read_factory_settings(use_empty=True)
ns4 = run('bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 1))\nfor x in (-1, 1):\n    for y in (-1, 1):\n        bpy.ops.mesh.primitive_cylinder_add(radius=0.05, depth=1, location=(x * 0.4, y * 0.4, 0.5))\np = bob_save("table")')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=ns4["p"])
check("a mesh made of several parts saves every part (top and four legs), not only the last one", len([o for o in bpy.context.scene.objects if o.type == "MESH"]) == 5, [o.name for o in bpy.context.scene.objects])
try:
    run('blend.build("X", [dict(op="add", shape=blend.sphere((5, 5, 5), 0.1))], bounds=((-1, -1, -1), (1, 1, 1)))')
    check("a shape outside the box says so plainly", False)
except ValueError as e:
    check("a shape outside the box says so plainly", "no shape crosses" in str(e), e)
try:
    run('x = 1\nblend.build("Y", [dict(op="grow", shape=blend.sphere((0, 0, 0), 1))], bounds=((-1, -1, -1), (1, 1, 1)))')
    check("a wrong op is named", False)
except ValueError as e:
    check("a wrong op is named", "op must be" in str(e), e)
except Exception as e:
    check("a wrong op is named", False, e)
import traceback
try:
    run('a = 1\nb = 2\nraise RuntimeError("line three")')
except RuntimeError:
    tb = traceback.format_exc()
    check("errors point at his own code's line", 'File "<your code>", line 3' in tb, tb[-300:])
import shutil; shutil.rmtree(OUT, ignore_errors=True)
print("\n%d passed, %d failed" % (passed, failed))
sys.exit(1 if failed else 0)
