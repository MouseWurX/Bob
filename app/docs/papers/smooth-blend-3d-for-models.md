# Let the Shapes Melt

### Smooth Blending of Signed Distance Shapes as a 3D Modelling Target for Language Models

**MouseWurX** · Draft, 6 December 2026 · Pilot study, four objects

> **Status: draft for review.** Every number below comes from the run files in [smooth-blend-3d/](smooth-blend-3d/) (scripts, object lists and measurements). Section 5, the same test written by a local model (Qwen 4 35B), is a placeholder: that run is waiting for a free graphics card. Where a claim is untested it says "unproven in our lab, as we have yet to test".

---

## Abstract

When a language model builds a 3D object in code, it usually writes ordinary mesh code: place primitives, move them, join them, cut with booleans. Organic objects built this way tend to look assembled rather than grown: parts poke into each other, joints show seams, and a part that misses its neighbour by a few millimetres floats in the air. We ask whether a different target is easier for a model to hit: a short list of signed distance shapes (balls, rods, boxes) joined with a *smooth union*, which melts neighbouring parts together with a fillet of a chosen width, then turned into a mesh by marching cubes.

We built four objects (a machined L-bracket, a tree, a dog and a human head) twice each, from the same plan and the same numbers: once as a smooth-blend list for an 81-line kit, once as plain Blender Python. All eight scripts were written by one frontier model (Claude Opus 5.5); none by a local model. Smooth blending won clearly on the three organic objects: one clean skin, no seams, and shorter scripts (20 to 28 lines against 24 to 47). On the bracket both versions measured exact (60 × 40 × 50 mm, 6.00 mm holes, a 20 × 6 mm slot, 4 mm walls), but the blend needed one fix, because a 3 mm blend pushed the outer edges out by 0.75 mm, and its mesh was about 240 times heavier. The catches are that step order matters (a cut carves everything listed before it), that blends erase details smaller than the blend width, and that the meshes are heavy. The project owner judged smooth blending better in every way on the organic objects. Whether a local model writes these lists as well is unproven in our lab, as we have yet to test (Section 5).

---

## 1. Introduction

A model that can make 3D objects is useful in two quite different places. One is exact parts: a bracket for a 3D printer, where a hole that is 5.8 mm instead of 6 mm is a failure. The other is living and soft things: a tree for a game level, a pet, a face. Bob already covers the first with OpenSCAD recipes (Bob PR #115, the "3D parts" setting): plain code with measurements in millimetres, turned into an exact STL.

The second is harder for code. A model writing mesh code has to make every part *touch* exactly, at the right angle, and then hide the seam. It cannot see the result while it writes. So small placement errors stay in the model: a nose a centimetre in front of a snout, a leg stacked on a body like a tube on a ball.

Smooth blending changes what "close enough" means. Each shape is a signed distance function (negative inside, positive outside). A smooth union of two shapes, `smin(a, b, k)`, behaves like a normal union far from the join, and within a distance of about `k` it fills the gap with a smooth fillet. Two parts that nearly touch become one part. The model's job shrinks from "place and stitch" to "place roughly, and say how soft the join is".

We make three contributions.

1. **A side-by-side pilot** on four objects, one exact and three organic, with the same plan and numbers for both methods, measured and rendered (Sections 3 and 4).
2. **The catches, with their causes.** The 0.75 mm bulge follows exactly from the blend formula; the order trap and the lost nose follow from how cuts and blends are defined. Each has a simple rule a model can be told (Section 4.3).
3. **A small target a model can write for.** The kit is 81 lines (six shapes, four step kinds, an optional mirror) and its whole contract fits in one system prompt (Appendix A).

## 2. Setting

**The smooth-blend kit** ([smooth-blend-3d/scripts/sdf.py](smooth-blend-3d/scripts/sdf.py), 81 lines, numpy and scikit-image). A model writes a Python file that defines:

- `STEP`, the grid spacing, and `BOUNDS`, a box a little larger than the object;
- optionally `MIRROR_X = True`, so it builds one half and the kit mirrors it;
- `STEPS`, a list of steps. Each step has an `op`, a `shape`, a `blend` width `k` and a `colour`.

There are six shapes: `sphere`, `ellipsoid`, `box` (with optional rounded edges), `capsule` (a rod, optionally tapered), `cylinder` (flat-ended and exact, for holes and pins) and `torus`. There are four steps:

| Step | What it does |
|---|---|
| `add` | Joins the shape. With `blend = k > 0` it melts in with a fillet about `k` wide; with 0 the join is sharp. |
| `cut` | Carves the shape out of everything added *before* it in the list. |
| `keep` | Keeps only what lies inside the shape (used to trim). |
| `paint` | Changes the surface colour inside the shape, without changing the shape. |

The blends are the polynomial smooth minimum and its mirror for cuts:

```
smin(a, b, k): h = clamp(0.5 + 0.5 (b - a) / k, 0, 1);  result = b (1 - h) + a h - k h (1 - h)
smax(a, b, k) = -smin(-a, -b, k)
```

The kit samples the final distance on a grid and runs marching cubes (Lorensen and Cline, 1987) to get a mesh, then colours each vertex from the nearest added shape, with paint steps on top.

**Plain mesh code.** Ordinary Blender Python (`bpy`): primitives, transforms, modifiers, booleans, with materials on the Principled BSDF.

**Protocol.** For each object, one plan with one set of numbers (sizes, positions, colours) was written first. Both versions were then written from that plan. Each version was built and rendered; when a render showed a fault, the author was allowed a fix, and every try is kept in [smooth-blend-3d/scripts/objects/](smooth-blend-3d/scripts/objects/) (`*_v1.py.txt`, `*_v2.py.txt`). All eight scripts were written by Claude Opus 5.5. No local model wrote any of them.

**Build and render.** Blender 5.3 as a Python module (`pip install bpy`), Cycles on the processor (48 samples, 640 × 640), on 4 ordinary processor cores in the cloud. No graphics card was used. [run.py](smooth-blend-3d/scripts/run.py) builds one version, counts faces, measures the size, exports an STL and renders two views.

**Measurement.** For the bracket, [measure_bracket.py](smooth-blend-3d/scripts/measure_bracket.py) loads each STL with trimesh and measures the outer size, both hole diameters (from a cut through the base), the slot (by rays from its centre), the wall and base thickness (by rays through them), and whether the solid is closed. The organic objects have no exact target, so they were judged by eye from two views each, by the author and by MouseWurX.

## 3. Results

![Same plan, same numbers, two ways to build: smooth blend (left) and plain mesh code (right), front view](smooth-blend-3d/compare.jpg)

*Figure 1. Front views. Left: smooth blend. Right: plain mesh code. The other side is in [compare-other-side.jpg](smooth-blend-3d/compare-other-side.jpg).*

| Object | Method | Tries | Script lines | Faces | Build (s) | Outcome |
|---|---|---|---|---|---|---|
| Bracket | Smooth blend | 2 | 12 | 367,984 | 14.6 | Exact after one fix; free 3 mm inside fillet |
| Bracket | Mesh code | 1 | 25 | 1,529 | 0.3 | Exact first try; no inside fillet |
| Tree | Smooth blend | 1 | 20 | 96,942 | 11.6 | Trunk, roots and branches melt together |
| Tree | Mesh code | 1 | 24 | 2,474 | < 0.1 | Parts poke into each other |
| Dog | Smooth blend | 1 | 23 | 63,064 | 3.2 | One smooth body |
| Dog | Mesh code | 2 | 38 | 60,390 | 0.3 | Seams at every joint, still there after a join and remesh fix; nose floats off the muzzle |
| Head | Smooth blend | 3 | 28 | 70,540 | 1.9 | Reads as one face; nose blended almost flat |
| Head | Mesh code | 2 | 47 | 69,180 | 0.7 | Readable, but looks stuck-on: chin, jaw and neck separate |

*Table 1. Script lines count non-blank, non-comment lines of the final version. Build time is the time to make the mesh, not to render. Sources: smooth-blend-3d/results/\*.txt.*

**Bracket sizes.** Both final brackets measured 60.00 × 40.00 × 50.00 mm, both holes 6.00 mm, the slot 20.00 × 6.00 mm, wall and base 4.00 mm, and both are closed solids (results/bracket_measure.txt).

**Face counts.** The bracket's blend mesh is about 240 times heavier than its mesh-code version (367,984 against 1,529), and the tree's about 39 times. For the dog and head the counts are close, but only because the mesh-code fixes added a voxel remesh, which turns the mesh code into a grid mesh too.

**The owner's verdict.** MouseWurX, looking at Figure 1: "the mesh code the dog is missing parts and the joints look terrible. the smooth blend is better in every way."

**Cost.** Nothing was rented. Blender is free, and the whole test ran on processor cores; mesh building took 2 to 16 seconds per blend object and under 1 second per mesh-code object. Peak memory was not measured; from the grid sizes we estimate 1 to 2 GB for the bracket, the largest grid.

## 4. Discussion

### 4.1 Why blending helps a model

The dog shows it best. Both dogs were built from the same sixteen parts (one side, mirrored) at the same positions. In the mesh-code dog the nose (a 22 mm ball at the tip of the muzzle) sits just off the end of the muzzle rod, so it floats. The legs are tapered rods ending on balls, so they read as stacked tubes. The first fix, joining the parts and adding a voxel remesh and smoothing, removed the overlaps inside but not the creases outside: a remesh keeps the shape, it does not add fillets.

The blended dog used the same numbers. Each part was added with a blend of 1 to 8 cm, so the nose, legs, neck and tail closed their gaps by themselves. The model did not have to get every part to touch exactly. That is the real gain: smooth union is forgiving of placement errors of about the blend width, and placement is exactly what a model writing blind gets wrong.

The scripts are also shorter (Table 1), because the stitching code (joins, remesh, smoothing, booleans for eye sockets) disappears. Each part is one line: what it is, where it is, how soft its join is, what colour. Every line in the head list carries a short comment naming the part, which is how a model would naturally write it.

### 4.2 Exact parts: a tie, with one trap

The bracket shows the limit. A blend is a fillet, and a fillet also rounds *outer* edges where two shapes share a face. The base and wall share the bracket's back face and its bottom edge. At such a coincident face the two distances are equal, so `h = 0.5` and `smin` subtracts `k h (1 - h) = k / 4`. With `k = 3 mm` that is exactly the 0.75 mm the first try bulged by. The fix is one line: a `keep` step that trims everything to the exact outer box. After it, the blend bracket measured as exact as the mesh one, and kept a free 3 mm fillet in the inside corner, which is good for strength.

So for exact parts the methods tie on accuracy, and mesh code (or OpenSCAD, which Bob already has) wins on simplicity and weight. A model should be told the rule: **blends are for joins, not for faces that must stay flat; trim exact parts to their outer box.**

### 4.3 The catches

1. **Step order.** A `cut` carves everything added *before* it, and nothing after it. The head broke twice on this. On the first try the hairline cut came at the end, so it also carved the face. On the second, the face was cut and then put back, which put back skin over the hair. The third try put the hair first, cut the hairline, then built the face on top. The rule a model needs: **order is build order; cut right after the parts it should cut, and add later parts after the cut.**
2. **Small details melt.** The nose tip has a radius of 12 mm and was added with a 6 mm blend into a nose bridge itself blended at 10 mm. A blend comparable to a feature's size absorbs it, so the nose came out almost flat. The rule: **keep each blend well under the size of the smallest feature it touches**, or add small features with a sharp or very small blend.
3. **Heavy meshes.** Marching cubes makes an even grid of triangles over the whole surface, including flat faces. For a game engine or printer slicer the mesh needs a reduce step (decimation) after building. We did not test one.
4. **Resolution.** The grid step sets the finest detail. The bracket used 0.25 mm in a 66 × 46 × 56 mm box, about 11 million samples; finer grids cost memory as the cube of the size.

### 4.4 What a model should be given

The pilot suggests giving a model both targets and saying when to use each: smooth blend for living and soft things (plants, animals, people, terrain features), and plain mesh code or OpenSCAD for exact parts. This matches what Bob has today on one side (OpenSCAD parts, PR #115) and adds the other. It is a proposal only: nothing here is built into Bob.

## 5. A local model writes the lists *(placeholder: run pending)*

> **Pending.** The same four objects, both methods, written by Qwen 4 35B A3B on the project's 16 GB card through Lamplight. This section is filled in when that run is done; until then the claim that a local model can write these lists is unproven in our lab, as we have yet to test.

**Planned protocol** (fixed before the run):

- Eight fresh chats, one per object and method, one try each, no fixes. Thinking allowed, Bob's normal sampling settings for Qwen 4, up to 16,000 tokens per reply.
- The blend chats get the kit's contract as the system prompt (Appendix A); the mesh chats get a plain Blender 5 prompt. Both get the same object text, with the bracket's exact sizes.
- Each reply is built and rendered with the same [run.py](smooth-blend-3d/scripts/run.py), the bracket measured with the same script, and the results compared with Table 1.

**To report:**

| Object | Method | Ran first time? | Tokens | Seconds | Outcome |
|---|---|---|---|---|---|
| Bracket | Smooth blend | | | | |
| Bracket | Mesh code | | | | |
| Tree | Smooth blend | | | | |
| Tree | Mesh code | | | | |
| Dog | Smooth blend | | | | |
| Dog | Mesh code | | | | |
| Head | Smooth blend | | | | |
| Head | Mesh code | | | | |

*Table 2. Qwen 4 results (to fill in).*

**What would change the conclusion.** If the local model's blend lists fail more often than its mesh code (for example by breaking step order), the gain in Section 4.1 may be a frontier-model gain only, and the system prompt would need the rules from Section 4.3.

## 6. Limitations

- **One writer, and it wrote both sides.** All eight scripts came from one frontier model, which also designed the kit and the protocol. The comparison is between two targets for that one writer, not a test of how models in general do.
- **Four objects, judged by eye.** Only the bracket has measured sizes. The organic objects were judged from two rendered views each, by the author and by MouseWurX. There is no blind rating and no numeric quality score.
- **Fixes were allowed.** Tries are reported in Table 1, but the final pictures are after fixes. One-try versions are kept as the `_v1` files; Figure 1 shows the final versions.
- **The mesh-code side used one style.** It placed scaled primitives and joined them. A skilled modeller's code (skin modifiers, sculpt-style remesh, metaballs) could close some of the gap; we did not try those.
- **No game-ready step.** The blend meshes were not decimated or UV-unwrapped, and they carry vertex colours, not textures. Taking them into Unreal or a slicer is untested.
- **Memory and speed were not measured** beyond mesh build time; the memory figure in Section 3 is an estimate.

## 7. Related work

**Signed distance shapes and blending.** Ricci (1973) defined smooth unions of implicit shapes for computer graphics, and Blinn (1982) introduced blobby surfaces. Hart (1996) showed how to render signed distance fields directly by sphere tracing. The polynomial smooth minimum we use is the one popularised by Quilez for distance-field modelling. Marching cubes turns a sampled field into triangles (Lorensen and Cline, 1987).

**Code as a 3D target for models.** Bob's own OpenSCAD parts (PR #115) use code for exact parts. A related project test (6 December 2026, Unlimited-SVG) had a 3.3B picture-to-SVG model redraw front, side and top views of the same L-bracket; most sizes came back within a millimetre, but some were off by up to 13 mm, so a 3D bracket built only from its numbers was not exact. Published work on models writing CAD or Blender code is not yet reviewed for this draft (see the gaps note in the pull request).

## 8. Conclusion

For organic objects, a short list of signed distance shapes with smooth unions was a better target for a model than plain mesh code: one clean skin, no floating parts, shorter scripts, and forgiveness for placement errors of about the blend width. For exact parts the two tied on size, and the blend needed a trim step that follows directly from the blend formula. The catches (step order, melted details, heavy meshes) each come with a one-line rule a model can be told. The open question is whether a local model gets the same gain; Section 5 will answer it.

---

## Appendix A. The kit's contract, as a model sees it

This is the system prompt prepared for the Qwen 4 run (Section 5). It is the whole contract.

> You build 3D objects for a smooth-blend kit (signed distance shapes merged with smooth blends, turned into a mesh). Reply with only one Python file, no explanation. The file starts with: from sdf import sphere, ellipsoid, box, capsule, cylinder, torus. It defines: STEP (grid spacing, in the object's units; about 1/400 of the object's largest size), BOUNDS = ((xmin,ymin,zmin),(xmax,ymax,zmax)) a little larger than the object, optional MIRROR_X = True (then build only the x>=0 half; it is mirrored to x<0), and STEPS = a list of dicts. Shapes: sphere(centre, r); ellipsoid(centre, (rx,ry,rz)); box(centre, (sx,sy,sz), round=0) full sizes, round rounds the edges; capsule(a, b, r, r2=None) a rod from point a to b, radius r at a and r2 at b; cylinder(a, b, r) flat-ended, exact; torus(centre, R, r, axis='z'). Each step: dict(op=..., shape=..., blend=k, colour=(r,g,b)). op 'add' joins the shape (blend k>0 melts it in smoothly with a fillet about k wide; 0 = sharp). op 'cut' carves the shape out of everything added BEFORE it in the list. op 'keep' keeps only what is inside the shape. op 'paint' changes the colour of the surface inside the shape without changing the shape. Colours are 0-1. Z is up, the front faces -y.

## Appendix B. Where each number comes from

| Claim | Source | Checked |
|---|---|---|
| Faces, sizes, build seconds, script lines (Table 1) | smooth-blend-3d/results/\<object\>_\<method\>.txt | yes |
| Bracket sizes, holes, slot, walls, closed solids | smooth-blend-3d/results/bracket_measure.txt | yes |
| Number of tries per version | kept files in smooth-blend-3d/scripts/objects/ (`_v1`, `_v2`) | yes |
| 0.75 mm bulge | first-try bracket, and `k/4` with `k = 3 mm` from the smin formula | yes |
| Kit size and contract | smooth-blend-3d/scripts/sdf.py (81 lines) | yes |
| Ran on 4 processor cores, no card, nothing rented | test session notes | yes |
| 1 to 2 GB peak memory | estimate from grid size | **not measured** |
| Owner's verdict | the owner's own words in the test session | yes |
| Unlimited-SVG bracket sizes | project test files, 6 December 2026 (not in this repository) | yes; raw files not published here |
| Qwen 4 results | Section 5 | **pending** |

## References

- Blinn, J. F. (1982). A Generalization of Algebraic Surface Drawing. ACM Transactions on Graphics 1(3).
- Blender Foundation. Blender, GPL. https://www.blender.org
- Hart, J. C. (1996). Sphere Tracing: A Geometric Method for the Antialiased Ray Tracing of Implicit Surfaces. The Visual Computer 12(10).
- Lorensen, W. E., and Cline, H. E. (1987). Marching Cubes: A High Resolution 3D Surface Construction Algorithm. SIGGRAPH.
- Quilez, I. Smooth minimum. https://iquilezles.org/articles/smin/
- Ricci, A. (1973). A Constructive Geometry for Computer Graphics. The Computer Journal 16(2).
- scikit-image (`measure.marching_cubes`), BSD licence. https://scikit-image.org
