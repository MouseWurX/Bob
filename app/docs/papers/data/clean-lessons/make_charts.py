"""Charts for "Clean Lessons Beat More Lessons". The numbers are the paper's own tables; each block names its source.
The raw files behind them stay on the home PC (they hold held-out test text), so they are typed in here.
Writes SVGs to app/docs/papers/figures/clean-lessons/. Run: python3 app/docs/papers/data/clean-lessons/make_charts.py"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import svgchart as c

OUT = os.path.join(HERE, '..', '..', 'figures', 'clean-lessons')


def write(name, svg):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='\n') as f:
        f.write(svg)


# Table 2: Opus verdicts on the 5,788 tool lessons (dissertation ch08, 8.6.1).
verdicts = [('Keep as written', 189), ('Fix (small change)', 1381), ('Repair (rewrite)', 4208), ('Discard', 10)]
total = sum(v for _, v in verdicts)
write('full-read-verdicts.svg', c.hbar(
    'A full read kept 3% of the tool lessons as written',
    f'Opus verdicts on all {total:,} tool lessons that were not held out. Scripts had removed 2.5% before this.',
    [(k, [v]) for k, v in verdicts],
    panels=[{'title': None, 'cols': [0], 'max': 5000, 'ticks': [0, 1000, 2000, 3000, 4000, 5000], 'label_room': 110}],
    value_fmt=lambda v: f'{v:,.0f}  ({v / total:.1%})',
    note='Source: dissertation ch08, 8.6.1 (Table 2 of the paper).'))

# Table 4b: turns where the model called ask_specialist and the reference did not (of 314).
handoffs = [('Full Qwen3.6 35B (teacher)', 4, None), ('Riker v1', 3, 0), ('Riker v2 (+717 coding lessons)', 12, 1),
            ('Riker, clean lessons', 12, 1), ('Bill v1', 5, 0), ('Bill v2 (+717 coding lessons)', 8, 1)]
write('unasked-handoffs.svg', c.hbar(
    'Cleaning the coding lessons did not remove the hand-off habit',
    'Turns where the model handed the job to a specialist although the reference turn did not, of 314 held-out turns.',
    [(k, [v], col) for k, v, col in handoffs], legend=['Bob\'s lessons only', 'With coding lessons (old or rewritten)'],
    label_w=230, panels=[{'title': None, 'cols': [0], 'max': 15, 'ticks': [0, 5, 10, 15], 'label_room': 30}],
    note='Grey: the teacher, no lessons. One run each (the clean Riker scored 14 and 12 in two later runs). Source: Table 4b; '
         'data/clean-lessons/README.md, section 3.'))

# data/clean-lessons/README.md, section 1: held-out items with a copy in the build's lesson folders (of 534).
leaks = [('Riker v1', 0), ('Riker v2', 14), ('Riker, clean lessons (28Bob)', 164)]
write('leak-exposure.svg', c.hbar(
    'Test items found in each build\'s lesson folders',
    'Held-out test items (of 534) with a copy in the lesson folders each build drew on.',
    [(k, [v], 1 if v else 0) for k, v in leaks], label_w=230,
    panels=[{'title': None, 'cols': [0], 'max': 180, 'ticks': [0, 50, 100, 150, 200], 'label_room': 40}],
    note='Every copy carries an id that the trainer\'s 5% hash split holds out, so these copies may never have reached '
         'training. Folders were scanned as they are today. Source: data/clean-lessons/README.md, section 1.'))

# Table 6b: the split by skill (manifest ids).
skills = [('Mail', 290, 659), ('Rust', 236, 495), ('Godot', 160, 314), ('Clean real jobs (mixed)', 155, 285),
          ('Blender', 49, 95), ('Office', 31, 97), ('Repository jobs', 20, 82), ('Code puzzles and fixes', 56, 43),
          ('Python', 20, 30), ('JavaScript', 7, 8), ('Java', 7, 6)]
write('lessons-by-skill.svg', c.hbar(
    'The clean set is heavy on mail and Rust, light on Python, JavaScript and Java',
    '3,145 lessons that passed the filter, by skill, split into the training third and the heal set.',
    [(k, [t, h]) for k, t, h in skills], series=['Train', 'Heal'], bar_h=13, label_w=200,
    panels=[{'title': None, 'cols': [0, 1], 'max': 700, 'ticks': [0, 200, 400, 600, 800], 'label_room': 30}],
    note='Source: Table 6b (lesson split manifest, read 6 December 2026).'))
print('wrote', os.path.normpath(OUT))
