# Let the Shapes Melt

### Smooth Blending of Signed Distance Shapes as a 3D Modelling Target for Language Models

**MouseWurX** · Draft, 6 December 2026 · Pilot study, four objects

> **Status: draft for review.** Every number below comes from the run files in [smooth-blend-3d/](smooth-blend-3d/) (scripts, object lists, measurements, memory and mesh-reduction checks). Section 5 repeats the test with a local model (Qwen 4 35B), one try each. Where a claim is untested it says "unproven in our lab, as we have yet to test".

---

## Abstract

When a language model builds a 3D object in code, it usually writes ordinary mesh code: place primitives, move them, join them, cut with booleans. Organic objects built this way tend to look assembled rather than grown: parts poke into each other, joints show seams, and a part that misses its neighbour by a few millimetres floats in the air. We ask whether a different target is easier for a model to hit: a short list of signed distance shapes (balls, rods, boxes) joined with a *smooth union*, which melts neighbouring parts together with a fillet of a chosen width, then turned into a mesh by marching cubes.

We built four objects (a machined L-bracket, a tree, a dog and a human head) twice each, from the same plan and the same numbers: once as a smooth-blend list for a kit of under 90 lines, once as plain Blender Python. These eight scripts were written by one frontier model (Claude Opus 5.5). Smooth blending won clearly on the three organic objects: one clean skin, no seams, and shorter scripts (20 to 28 lines against 24 to 47). On the bracket both versions measured exact (60 × 40 × 50 mm, 6.00 mm holes, a 20 × 6 mm slot, 4 mm walls), but the blend needed one fix, because a 3 mm blend pushed the outer edges out by 0.75 mm, and its mesh was about 240 times heavier. Building a blend object took up to 2 GB of memory beyond Blender itself, and a standard mesh-reduction step cut the meshes to 1 to 5% of their faces with errors under 0.3% of the object's size. The catches are that step order matters (a cut carves everything listed before it), that blends erase details smaller than the blend width, and that the meshes are heavy. The project owner judged smooth blending better in every way on the organic objects. We then had a local model, Qwen 4 35B, write all eight in one try each. All four of its blend lists ran, and one of its four mesh scripts crashed. Its blend scripts were 2 to 10 times shorter. Smooth blending won its dog and head clearly, both its brackets were exact, but its best tree was mesh code, because wide blends melted its blend canopy into one mass (Section 5).

---

## 1. Introduction

A model that can make 3D objects is useful in two quite different places. One is exact parts: a bracket for a 3D printer, where a hole that is 5.8 mm instead of 6 mm is a failure. The other is living and soft things: a tree for a game level, a pet, a face. Bob already covers the first with OpenSCAD recipes (Bob PR #115, the "3D parts" setting): plain code with measurements in millimetres, turned into an exact STL.

The second is harder for code. A model writing mesh code has to make every part *touch* exactly, at the right angle, and then hide the seam. It cannot see the result while it writes. So small placement errors stay in the model: a nose a centimetre in front of a snout, a leg stacked on a body like a tube on a ball.

Smooth blending changes what "close enough" means. Each shape is a signed distance function (negative inside, positive outside). A smooth union of two shapes, `smin(a, b, k)`, behaves like a normal union far from the join, and within a distance of about `k` it fills the gap with a smooth fillet. Two parts that nearly touch become one part. The model's job shrinks from "place and stitch" to "place roughly, and say how soft the join is".

We make four contributions.

1. **A side-by-side pilot** on four objects, one exact and three organic, with the same plan and numbers for both methods, measured and rendered (Sections 3 and 4).
2. **The catches, with their causes.** The 0.75 mm bulge follows exactly from the blend formula; the order trap and the lost nose follow from how cuts and blends are defined. Each has a simple rule a model can be told (Section 4.3).
3. **A first check with a local model.** Qwen 4 35B wrote the same eight objects in one try each (Section 5).
4. **A small target a model can write for.** The kit is 86 lines (six shapes, four step kinds, an optional mirror) and its whole contract fits in one system prompt (Appendix A).

## 2. Setting

**The smooth-blend kit** ([smooth-blend-3d/scripts/sdf.py](smooth-blend-3d/scripts/sdf.py), 86 lines, numpy and scikit-image; the first version was 81 lines and kept the whole grid in memory, see Section 5). A model writes a Python file that defines:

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

![Figure 2: script lines, faces and added memory for each object, smooth blend against mesh code](figures/smooth-blend-3d/blend-vs-mesh.svg)

**Bracket sizes.** Both final brackets measured 60.00 × 40.00 × 50.00 mm, both holes 6.00 mm, the slot 20.00 × 6.00 mm, wall and base 4.00 mm, and both are closed solids (results/bracket_measure.txt).

**Face counts.** The bracket's blend mesh is about 240 times heavier than its mesh-code version (367,984 against 1,529), and the tree's about 39 times. For the dog and head the counts are close, but only because the mesh-code fixes added a voxel remesh, which turns the mesh code into a grid mesh too.

**Reducing the blend meshes.** Blender's standard Decimate (collapse) step closes most of the weight gap ([decimate_check.py](smooth-blend-3d/scripts/decimate_check.py); error measured between the reduced and the full mesh at 20,000 points each way):

| Object | Faces before | Faces after | Largest error | Notes |
|---|---|---|---|---|
| Bracket (1%) | 367,984 | 3,679 | 0.000005 mm | Still measures 60 × 40 × 50, holes 6.00, slot 20 × 6, walls 4.00; but no longer a closed solid |
| Tree (5%) | 96,942 | 4,847 | 7 mm (0.16% of size) | |
| Dog (5%) | 63,064 | 3,152 | 3 mm (0.23%) | Stays a closed solid |
| Head (5%) | 70,540 | 3,526 | 0.7 mm (0.29%) | |

*Table 2. Mesh reduction. Source: smooth-blend-3d/results/decimate.txt.*

After reduction the bracket is about 2.4 times the mesh-code face count, not 240 times, with no measurable change in size. The catch is that reduction opened small holes in the bracket's surface at every ratio we tried (5%, 2% and 1%), so a part meant for a printer would need a repair step or a reducer that keeps the solid closed.

**The owner's verdict.** MouseWurX, looking at Figure 1: "the mesh code the dog is missing parts and the joints look terrible. the smooth blend is better in every way."

**Cost.** Nothing was rented. Blender is free, and the whole test ran on processor cores; mesh building took 2 to 16 seconds per blend object and under 1 second per mesh-code object.

**Memory.** We re-ran each build alone (no rendering) and recorded peak memory ([measure_memory.py](smooth-blend-3d/scripts/measure_memory.py)). Loading Blender takes about 450 MB on its own; Table 3 gives what each build added on top.

| Object | Grid points (blend) | Blend: added memory | Mesh code: added memory |
|---|---|---|---|
| Bracket | 11.0 million | 2,022 MB | 15 MB |
| Tree | 5.9 million | 1,419 MB | under 1 MB |
| Dog | 1.6 million | 413 MB | 42 MB |
| Head | 1.0 million | 328 MB | 46 MB |

*Table 3. Peak memory added by building each object. Source: smooth-blend-3d/results/memory.txt.*

Blend memory grows with the number of grid points, about 190 to 340 bytes each, because the kit keeps the whole grid and one distance per step in memory at once. A finer grid costs memory as the cube of the grid size. Mesh code stays small. None of this needs a graphics card.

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
3. **Heavy meshes.** Marching cubes makes an even grid of triangles over the whole surface, including flat faces. A standard reduce step fixes most of this (Table 2): 1 to 5% of the faces kept, errors under 0.3% of the object's size. On the bracket it opened the surface, so printed parts need a repair step after it.
4. **Resolution.** The grid step sets the finest detail. The bracket used 0.25 mm in a 66 × 46 × 56 mm box, about 11 million samples and 2 GB (Table 3); halving the step would need about 8 times as much.
5. **The box must hold the whole object.** Anything outside `BOUNDS` is cut off and leaves the mesh open there. The tree's trunk starts 0.2 m below the ground and the box stops at 0.1 m, and the head's neck runs below its box, so both meshes are open at the bottom. It does not show in the pictures, but it would matter for printing. The rule: **make the box a little larger than every shape, or close the object off with a flat cut inside the box.**

### 4.4 What a model should be given

The pilot suggests giving a model both targets and saying when to use each: smooth blend for living and soft things (plants, animals, people, terrain features), and plain mesh code or OpenSCAD for exact parts. This matches what Bob has today on one side (OpenSCAD parts, PR #115) and adds the other. It is a proposal only: nothing here is built into Bob.

## 5. A local model writes the lists

The same four objects, both methods, were then written by a local model: Qwen 4 35B A3B (unsloth UD-Q4_K_XL) on one 16 GB RTX 5070 Ti through Lamplight's llama-server, at about 95 tokens a second.

**Protocol** (fixed before the run): eight fresh chats, one per object and method, one try each and no fixes. Thinking was on, with Qwen 4's usual thinking settings (temperature 1.0, top_p 0.95, top_k 20). The blend chats got the kit's contract as the system prompt, the mesh chats a plain Blender 5 prompt (both in Appendix A), and both got the same object text, with the bracket's exact sizes. Each reply was built and rendered with the same [run.py](smooth-blend-3d/scripts/run.py) and the bracket measured with the same script. Qwen's scripts are kept as written in [scripts/objects/qwen4/](smooth-blend-3d/scripts/objects/qwen4/) (two had long comments trimmed); its code was not changed.

**A mistake in our first run.** The first run capped each reply at 16,000 tokens. Three replies (the mesh dog and both heads) hit that cap while still thinking and were cut off. That was our limit, not a failure of the model. We re-ran those three with no cap (the dog at a 32,000-token cap, which it did not reach; the heads with a 131,072-token context and no reply limit). Table 4 reports the reruns for those three.

![Written by Qwen 4, one try each: smooth blend (left) and plain mesh code (right)](smooth-blend-3d/compare-qwen4.jpg)

*Figure 3. Qwen 4's versions, front view. The other side is in [compare-qwen4-other-side.jpg](smooth-blend-3d/compare-qwen4-other-side.jpg).*

| Object | Method | Tokens | Seconds | Script lines | Faces | Outcome |
|---|---|---|---|---|---|---|
| Bracket | Smooth blend | 3,558 | 39 | 20 | 1,027,132 | Exact: 60 × 40 × 50, holes 6.00, slot 20 × 6, walls 4.00, closed solid |
| Bracket | Mesh code | 5,589 | 60 | 109 | 304 | Exact too, closed solid |
| Tree | Smooth blend | 6,441 | 69 | 37 | 723,322 | Canopy is one big blob; a wide mound hides the roots |
| Tree | Mesh code | 12,466 | 133 | 200 | 5,440 | Its best tree: leaves, twigs, roots |
| Dog | Smooth blend | 14,827 | 157 | 55 | 401,446 | Clearly a dog, smooth joints; ears and eyes hard to see |
| Dog | Mesh code (rerun) | 8,087 | 88 | 120 | none | Crashed in Blender: multiplies a 3 × 3 rotation by a 4 × 4 matrix when tilting the ears, so nothing was built |
| Head | Smooth blend (rerun) | 70,482 | 908 | 45 | 530,784 | A real face: nose, eyes, lips, ears; its best head |
| Head | Mesh code (rerun) | 97,374 | 1,335 | 434 | 31,498 | Runs, but big lips and no real nose or eyes |

*Table 4. Qwen 4, one try each. Tokens and seconds are for the whole reply, thinking included. Sources: smooth-blend-3d/results/qwen4/ (README.md, the per-object .txt files, bracket_measure.txt, dog_mesh_crash.txt).*

**Findings.**

1. **Blend lists always ran; mesh code did not.** Once the cap was lifted, all eight replies finished. All four blend lists built on the first try. Three of the four mesh scripts did; the mesh dog crashed on one wrong line of matrix maths and built nothing. A blend list has no matrices and no Blender calls, so there is less to get wrong.
2. **Blend scripts were much shorter.** 20 lines against 109 (bracket), 37 against 200 (tree), 55 against 120 (dog), 45 against 434 (head). They usually took fewer tokens too (bracket 3,558 against 5,589; tree 6,441 against 12,466; head 70,482 against 97,374), but not on the dog, where the crashing mesh reply was shorter (8,087 against 14,827).
3. **The bracket was exact both ways, and Qwen did not blend it.** Every step in its blend bracket had a blend of 0, and it built the slot from two cylinders and a box. So the 0.75 mm bulge of Section 4.2 never came up.
4. **Dog and head went to smooth blend.** The blend dog is plainly a dog with smooth joints, and the mesh dog built nothing. The blend head has a nose, eyes, lips and ears; the mesh head, after 97,374 tokens and 434 lines, has big lips and no real nose or eyes.
5. **The tree went the other way.** Qwen's mesh tree, with separate leaves, twigs and roots, was the better of its two trees and the most detailed tree in the study. Its blend tree shows catch 2 of Section 4.3 at a larger scale: ten large canopy shapes blended at 0.14 to 0.22 m melted into one mass, and a flat ellipsoid 2.1 m wide, blended into the trunk base, read as a stand rather than roots. Blending forgives gaps, but it also fills the gaps a model meant to keep.
6. **Heads take a lot of thinking.** Both heads needed far more than any other object (70,482 and 97,374 tokens, 15 and 22 minutes at about 75 tokens a second). A cap that suits the other objects cuts heads off.
7. **A kit limit, not a model error.** Following the prompt's rule (a grid step of about 1/400 of the largest size), the tree's grid had about 50 million points, and the kit ran out of memory at 15 GB. We changed the kit to work through the grid in slabs (now [86 lines](smooth-blend-3d/scripts/sdf.py)), which gives the same mesh in far less memory; Qwen's script was not changed. Table 3 was measured with the first kit; the slab kit's memory is not measured.

**Reading.** With a local model, smooth blending won the dog and the head clearly, tied the bracket on exact sizes, and lost the tree to mesh code. Every blend list ran, and the scripts were 2 to 10 times shorter. The one loss shows the risk: a model can over-blend and lose the gaps it meant to keep. The rules in Section 4.3 were not in the prompt; whether adding them (above all, keep blends smaller than the gaps between parts that should stay apart) lifts the blend tree is unproven in our lab, as we have yet to test.

## 6. Limitations

- **Two writers, few tries.** The main comparison (Sections 3 and 4) came from one frontier model, which also designed the kit and the protocol. The local model (Section 5) had one try per object, at one temperature; three of its replies were first cut off by our own token cap and re-run without it. Neither is a test of how models in general do.
- **Four objects, judged by eye.** Only the bracket has measured sizes. The organic objects were judged from two rendered views each, by the author and by MouseWurX. There is no blind rating and no numeric quality score.
- **Fixes were allowed.** Tries are reported in Table 1, but the final pictures are after fixes. One-try versions are kept as the `_v1` files; Figure 1 shows the final versions.
- **The mesh-code side used one style.** It placed scaled primitives and joined them. A skilled modeller's code (skin modifiers, sculpt-style remesh, metaballs) could close some of the gap; we did not try those.
- **Only part of a game-ready step.** The blend meshes were reduced and checked (Table 2), but not UV-unwrapped, and they carry vertex colours, not textures. Taking them into Unreal or a slicer is unproven in our lab, as we have yet to test.
- **Memory on one machine.** Table 3 comes from one cloud machine with 4 processor cores. On the project's own PC it is unproven in our lab, as we have yet to test, though memory use should not depend on the processor.

## 7. Related work

**Signed distance shapes and blending.** Ricci (1973) defined smooth unions of implicit shapes for computer graphics, and Blinn (1982) introduced blobby surfaces. Hart (1996) showed how to render signed distance fields directly by sphere tracing. The polynomial smooth minimum we use is the one popularised by Quilez for distance-field modelling. Marching cubes turns a sampled field into triangles (Lorensen and Cline, 1987).

**Models writing mesh and CAD code.** Most published work has models write one of two targets. The first is Blender Python, the same as our mesh-code side. 3D-GPT (Sun et al., 2023) has a model write calls into Infinigen's procedural generators. BlenderLLM (Du et al., 2024) fine-tunes a model on about 8,000 instruction-to-script pairs and reports it beating o1-Preview on its CADBench (700 instructions). ShapeCraft (Zhang et al., 2025) and LL3M (Lu et al., 2025) use teams of agents that plan, write Blender code, look at renders and fix it. The second target is parametric CAD: CAD-Coder (Guan et al., 2025) trains a model to write CadQuery with a geometric reward, and P3D-Bench (Yang et al., 2026) scores models writing OpenSCAD, CadQuery, Three.js or JSON programs. P3D-Bench's finding is close to ours from the other side: the strongest model got the *meaning* of an object right far more often than its *geometry* (about 0.8 against 0.35 on its judge scores). That gap is what smooth blending is meant to forgive.

**Other compact targets.** Proc3D (Raji et al., 2026) has a model write a short procedural graph, one high-level part per line, that compiles to Blender or Unity; it reports 89% of graphs compiling and edits about 400 times faster than regenerating. Text Encoded Extrusions (Christiansen et al., 2026) teaches a 1B model to write meshes as sequences of face extrusions. The Scene Language (Zhang et al., 2024) writes scenes as programs of named parts rendered by swappable back ends. These share our aim, a target where each line is one meaningful part, but none of them blends parts together.

**Models writing signed distance code.** We found no published paper that has a language model write signed distance shapes with smooth unions and compares the result with mesh code. In published 3D work, signed distance fields appear mostly as what *neural* generators learn, not as code a model writes (ShapeCraft's related work makes this point). The closest thing we found is vibe-sdf, an MIT-licensed open-source demo in which GPT-4 or Claude writes shapes in a small SDF language with smooth blending, ray-marched in the browser; it shows a gallery but reports no evaluation. So as far as our search goes, the side-by-side comparison in this paper is new; that is a claim about a short search (6 December 2026), not a full survey.

**Earlier project tests.** Bob's own OpenSCAD parts (PR #115) use code for exact parts. A related project test (6 December 2026, Unlimited-SVG) had a 3.3B picture-to-SVG model redraw front, side and top views of the same L-bracket. Most sizes came back within a millimetre, but one line was off by 13 mm and two others by about 2.5 mm, so a 3D bracket built only from its numbers was not exact ([results/unlimited-svg-bracket.txt](smooth-blend-3d/results/unlimited-svg-bracket.txt)).

## 8. Conclusion

For organic objects, a short list of signed distance shapes with smooth unions was a better target for a model than plain mesh code: one clean skin, no floating parts, shorter scripts, and forgiveness for placement errors of about the blend width. For exact parts the two tied on size, and the blend needed a trim step that follows directly from the blend formula. The catches (step order, melted details, heavy meshes, a box too small) each come with a one-line rule a model can be told, and a standard reduce step brings the meshes down to a few thousand faces with little loss. As far as a short search shows, no published work has compared the two targets this way. With a local model (Qwen 4 35B) the gain held for the dog and the head, every blend list ran, and the scripts were far shorter; but not for the tree, where too-wide blends melted the canopy into one mass. The next test is to put the rules from Section 4.3 into the prompt.

---

## Appendix A. The kit's contract, as a model sees it

This is the system prompt for the blend chats in the Qwen 4 run (Section 5). It is the whole contract.

> You build 3D objects for a smooth-blend kit (signed distance shapes merged with smooth blends, turned into a mesh). Reply with only one Python file, no explanation. The file starts with: from sdf import sphere, ellipsoid, box, capsule, cylinder, torus. It defines: STEP (grid spacing, in the object's units; about 1/400 of the object's largest size), BOUNDS = ((xmin,ymin,zmin),(xmax,ymax,zmax)) a little larger than the object, optional MIRROR_X = True (then build only the x>=0 half; it is mirrored to x<0), and STEPS = a list of dicts. Shapes: sphere(centre, r); ellipsoid(centre, (rx,ry,rz)); box(centre, (sx,sy,sz), round=0) full sizes, round rounds the edges; capsule(a, b, r, r2=None) a rod from point a to b, radius r at a and r2 at b; cylinder(a, b, r) flat-ended, exact; torus(centre, R, r, axis='z'). Each step: dict(op=..., shape=..., blend=k, colour=(r,g,b)). op 'add' joins the shape (blend k>0 melts it in smoothly with a fillet about k wide; 0 = sharp). op 'cut' carves the shape out of everything added BEFORE it in the list. op 'keep' keeps only what is inside the shape. op 'paint' changes the colour of the surface inside the shape without changing the shape. Colours are 0-1. Z is up, the front faces -y.

The mesh chats got this system prompt instead:

> You write Blender 5 Python (bpy) scripts. Reply with only one Python file, no explanation. The file defines make(), which builds the object in the current empty scene using ordinary mesh code (primitives, transforms, modifiers, booleans, bmesh, as you see fit), with materials coloured through the Principled BSDF Base Color. Do not add cameras, lights or a floor, do not render or save. Z is up, the front faces -y.

Both got the user message "Build this: " followed by the object text, for example for the bracket: "An L-bracket in millimetres. Base plate 60 wide (x) by 40 deep (y) by 4 thick, bottom at z=0. A back wall 4 thick rising to 50 tall, its back face flush with the back of the base (y=40). Two 6 mm round holes through the base at x=15 and x=45, 25 mm from the back face. A 20 x 6 mm slot with round ends through the wall, centred across (x=30) at height z=35. Sizes must be exact."

## Appendix B. Where each number comes from

| Claim | Source | Checked |
|---|---|---|
| Faces, sizes, build seconds, script lines (Table 1) | smooth-blend-3d/results/\<object\>_\<method\>.txt | yes |
| Bracket sizes, holes, slot, walls, closed solids | smooth-blend-3d/results/bracket_measure.txt | yes |
| Number of tries per version | kept files in smooth-blend-3d/scripts/objects/ (`_v1`, `_v2`) | yes |
| 0.75 mm bulge | first-try bracket, and `k/4` with `k = 3 mm` from the smin formula | yes |
| Kit size and contract | smooth-blend-3d/scripts/sdf.py (86 lines; 81 before the slab change) | yes |
| Ran on 4 processor cores, no card, nothing rented | test session notes | yes |
| Peak memory (Table 3) | smooth-blend-3d/results/memory.txt (re-run of the same builds) | yes |
| Mesh reduction (Table 2) | smooth-blend-3d/results/decimate.txt | yes |
| Open meshes at the box edge (tree, head) | full meshes checked for closed surfaces; BOUNDS and shapes in the object files | yes |
| Owner's verdict | the owner's own words in the test session | yes |
| Unlimited-SVG bracket sizes | smooth-blend-3d/results/unlimited-svg-bracket.txt | yes |
| Related-work figures (CADBench, P3D-Bench, Proc3D) | the papers' own abstracts and result tables, read 6 December 2026 | yes |
| Qwen 4 tokens, seconds, answers, outcomes, faces, script lines, bracket sizes (Table 4) | smooth-blend-3d/results/qwen4/ (README.md, \<object\>_\<method\>.txt, bracket_measure.txt) | yes |
| Every figure | Drawn by `app/docs/papers/smooth-blend-3d/scripts/make_charts.py` from the files named under each figure; rerun it to rebuild them | yes |

## References

- Blender Foundation. Blender, GPL. https://www.blender.org
- Blinn, J. F. (1982). A Generalization of Algebraic Surface Drawing. ACM Transactions on Graphics 1(3).
- Christiansen, T. V., et al. (2026). Learning to Build Shapes by Extrusion. arXiv:2601.22858.
- Du, Y., et al. (2024). BlenderLLM: Training Large Language Models for Computer-Aided Design with Self-improvement. arXiv:2412.14203.
- Guan, Y., et al. (2025). CAD-Coder: Text-to-CAD Generation with Chain-of-Thought and Geometric Reward. NeurIPS 2025. arXiv:2505.19713.
- Hart, J. C. (1996). Sphere Tracing: A Geometric Method for the Antialiased Ray Tracing of Implicit Surfaces. The Visual Computer 12(10).
- Lorensen, W. E., and Cline, H. E. (1987). Marching Cubes: A High Resolution 3D Surface Construction Algorithm. SIGGRAPH.
- Lu, S., Chen, G., et al. (2025). LL3M: Large Language 3D Modelers. arXiv:2508.08228.
- Quilez, I. Smooth minimum. https://iquilezles.org/articles/smin/
- Raji, F., et al. (2026). Proc3D: Procedural 3D Generation and Parametric Editing of 3D Shapes with Large Language Models. arXiv:2601.12234.
- Ricci, A. (1973). A Constructive Geometry for Computer Graphics. The Computer Journal 16(2).
- scikit-image (`measure.marching_cubes`), BSD licence. https://scikit-image.org
- Sun, C., et al. (2023). 3D-GPT: Procedural 3D Modeling with Large Language Models. arXiv:2310.12945.
- vibe-sdf (maajor), MIT licence. https://github.com/maajor/vibe-sdf
- Yang, Y., et al. (2026). P3D-Bench: Benchmarking MLLMs for Parametric 3D Generation and Structural Reasoning. arXiv:2606.11152.
- Zhang, S., et al. (2025). ShapeCraft: LLM Agents for Structured, Textured and Interactive 3D Modeling. arXiv:2510.17603.
- Zhang, Y., Li, Z., Zhou, M., Wu, S., and Wu, J. (2024). The Scene Language: Representing Scenes with Programs, Words, and Embeddings. arXiv:2410.16770.
