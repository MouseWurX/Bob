"""Charts added to the dissertation on 6 December 2026 (figures 5.6, 5.7, 6.1 and 6.2). The numbers are the
chapters' own tables, typed in here with the section each came from. The figures made before this script are
hand-drawn SVGs and are not rebuilt by it. Run: python3 app/docs/dissertation/figures/make_charts.py"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import svgchart as c


def write(name, svg):
    with open(os.path.join(HERE, name), 'w', encoding='utf-8', newline='\n') as f:
        f.write(svg)


# 5.10: FLYX race, Qwen3.8 27B UD-IQ3_XXS, home PC, writing with guessing ahead (MTP), 512 words.
race = [('Code', 127.2, 165.2, 218.1), ('Explain', 93.0, 93.4, 149.7), ('Summary', 110.0, 142.6, 174.2)]
write('flyx-race-27b.svg', c.hbar(
    'Porting FLYX\'s ideas closed part of the guessing-ahead gap on the dense 27B',
    'Qwen3.8 27B UD-IQ3_XXS on the home PC, writing speed with guessing ahead (MTP), tokens a second. '
    'Longer is faster.',
    [(k, [a, b, f]) for k, a, b, f in race], series=['Lamplight, 2 December', 'Lamplight, lanes 1 and 2 (3 December)',
                                                     'FLYX'], bar_h=13, label_w=80,
    panels=[{'title': None, 'cols': [0, 1, 2], 'max': 250, 'ticks': [0, 50, 100, 150, 200, 250], 'label_room': 40}],
    note='FLYX 0.2.3 on 2 December; the 3 December FLYX row (226 / 143 / 174) is about the same. Source: section 5.10.'))

# 5.11: Qwen 4 35B against Qwen3.6 35B, writing medians, UD-Q4_K_XL.
q = [('Bob\'s tricks', 76.8, 97.7, 49.6, 60.6), ('Lamplight, tricks off', 61.7, 79.7, 42.8, 51.4),
     ('Stock llama.cpp', 69.1, 84.1, 57.5, 64.6)]
write('qwen4-vs-qwen36.svg', c.hbar(
    'Qwen 4 35B wrote about a fifth slower than Qwen3.6 35B on the home PC',
    'Writing speed, tokens a second, median of runs, same settings for both brains (4 December). Longer is faster.',
    [(k, [a, b, cc, d]) for k, a, b, cc, d in q], series=['Qwen 4 35B', 'Qwen3.6 35B'], bar_h=13, label_w=150,
    panels=[{'title': '32K chat', 'cols': [0, 1], 'max': 100, 'ticks': [0, 50, 100], 'label_room': 34},
            {'title': '128K chat', 'cols': [2, 3], 'max': 100, 'ticks': [0, 50, 100], 'label_room': 34}],
    note='At 128K stock llama.cpp with --fit wrote faster than Bob\'s tricks for both brains. The expert copy cache '
         '(8,000 MiB) later took Qwen 4 to about 90 to 100 at 64K. Source: section 5.11.'))

# 6.4: Bill (Flash-Next 60% cut), KLD against its own Q8_0 by file size.
bill = [('IQ2_XXS', 50.30, 2.437, 0), ('IQ2_M', 53.56, 1.336, 0), ('MX2_S', 51.93, 1.016, 1),
        ('MX2_M', 54.08, 0.818, 1), ('MX3_S', 58.68, 0.593, 1)]
write('bill-mixed-bits.svg', c.xy(
    'Keeping the small mixers at more bits beat a bigger stock file',
    'Bill (Flash-Next cut to 60%). Mean KLD against its own Q8_0, wikitext-2, 24 chunks. Lower is closer.',
    [{'name': 'Stock llama.cpp types', 'points': [(s, k, n, (8, -8, 'start')) for n, s, k, g in bill if g == 0]},
     {'name': 'Mixed bits (mixers kept higher)', 'points': [(s, k, n, (8, -8, 'start')) for n, s, k, g in bill if g == 1],
      'line': True}],
    'File size (GB)', 'Mean KLD', (49, 60), (0, 2.6), xticks=[50, 52, 54, 56, 58, 60], yticks=[0, 0.5, 1, 1.5, 2, 2.5],
    height=260, note='MX2_S is smaller than IQ2_M and closer. The MX files are not published. Source: section 6.4.'))

# 6.11: KLD and writing speed on the home PC, Qwen3.5 4B Heretic files.
ik = [('WICK-2', 0.337, 279, 1, (8, -8, 'start')), ('HEAL-WICK-2', 0.323, 279, 1, (8, 16, 'start')),
      ('Stock IQ2_XXS', 0.559, 258, 0, (-8, -8, 'end')), ('Rule, K, size 2', 0.648, 274, 2, (-8, -10, 'end')),
      ('Rule, I, size 2', 0.647, 273, 2, (8, 16, 'start')), ('Rule, I, 3.5 bits', 0.115, 240, 2, (8, 4, 'start')),
      ('Rule, K, 3.5 bits', 0.124, 248, 2, (8, -8, 'start'))]
series = []
for slot, name in [(0, 'Stock llama.cpp'), (1, 'Trellis (WickTrim)'), (2, 'I/K format rule')]:
    series.append({'name': name, 'color': slot, 'points': [(k, w, n, off) for n, k, w, g, off in ik if g == slot]})
write('trellis-vs-format-rule.svg', c.xy(
    'At size 2, trellis files were both closer and faster than stock',
    'Qwen3.5 4B Heretic on the home PC: mean KLD on wikitext (left is closer) against writing speed (tg128, up is faster).',
    series, 'Mean KLD (lower is closer)', 'Writing, tokens a second', (0, 0.75), (230, 290),
    xticks=[0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], yticks=[230, 240, 250, 260, 270, 280, 290], height=260,
    note='The two 3.5-bit rule files are bigger than the rest, so they are closer but not comparable on size. '
         'Source: section 6.11.'))
print('wrote', HERE)
