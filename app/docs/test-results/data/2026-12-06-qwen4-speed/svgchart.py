"""Tiny chart writer for the papers: plain SVG, Python standard library only.

Same look as the dissertation's figures (light surface, grey grid, thin bars, labels in text ink).
Output is byte-for-byte the same for the same input, so a rerun shows no diff unless the data changed.
"""
import math

W = 760
SURFACE = '#fcfcfb'
INK = '#0b0b0b'
INK2 = '#52514e'
GRID = '#e4e3df'
# Categorical slots, fixed order (never cycled): blue, orange, aqua.
SERIES = ['#257de0', '#f47230', '#00b894']
NEUTRAL = '#a3a29e'
BAND = '#f1efe9'
FONT = "Helvetica, Arial, sans-serif"


def esc(s):
    return str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace("'", '&#39;')


def text_w(s, size):
    return len(str(s)) * size * 0.56


class Svg:
    def __init__(self):
        self.parts = []

    def add(self, s):
        self.parts.append(s)

    def text(self, x, y, s, size=13, fill=INK, anchor='start', weight=None, italic=False):
        w = f" font-weight='{weight}'" if weight else ''
        i = " font-style='italic'" if italic else ''
        self.add(f"<text x='{x:.1f}' y='{y:.1f}' font-size='{size}' fill='{fill}' text-anchor='{anchor}'{w}{i}>{esc(s)}</text>")

    def line(self, x1, y1, x2, y2, stroke=GRID, width=1, dash=None):
        d = f" stroke-dasharray='{dash}'" if dash else ''
        self.add(f"<line x1='{x1:.1f}' y1='{y1:.1f}' x2='{x2:.1f}' y2='{y2:.1f}' stroke='{stroke}' stroke-width='{width}'{d}/>")

    def rect(self, x, y, w, h, fill, rx=3):
        self.add(f"<rect x='{x:.1f}' y='{y:.1f}' width='{max(w, 0):.1f}' height='{h:.1f}' rx='{rx}' fill='{fill}'/>")

    def circle(self, x, y, r, fill):
        self.add(f"<circle cx='{x:.1f}' cy='{y:.1f}' r='{r}' fill='{fill}' stroke='{SURFACE}' stroke-width='2'/>")

    def done(self, h, title):
        head = (f"<svg xmlns='http://www.w3.org/2000/svg' width='{W}' height='{h:.0f}' viewBox='0 0 {W} {h:.0f}' "
                f"font-family='{FONT}' role='img' aria-label='{esc(title)}'>\n<rect width='{W}' height='{h:.0f}' fill='{SURFACE}'/>")
        return head + '\n' + '\n'.join(self.parts) + '\n</svg>\n'


def wrap(s, size, width):
    words, lines, cur = str(s).split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if text_w(t, size) > width and cur:
            lines.append(cur)
            cur = w
        else:
            cur = t
    if cur:
        lines.append(cur)
    return lines


def header(svg, title, subtitle, legend=None):
    y = 34
    for ln in wrap(title, 19, W - 48):
        svg.text(24, y, ln, 19, INK, weight='600')
        y += 24
    y += 0
    for ln in wrap(subtitle or '', 14, W - 48):
        svg.text(24, y, ln, 14, INK2)
        y += 19
    if legend:
        y += 6
        x = 24
        for i, name in enumerate(legend):
            svg.rect(x, y - 10, 12, 12, SERIES[i], rx=2)
            svg.text(x + 18, y, name, 13, INK)
            x += 18 + text_w(name, 13) + 26
        y += 12
    return y + 14


def footer(svg, y, note):
    y += 8
    for ln in wrap(note or '', 12, W - 48):
        svg.text(24, y, ln, 12, INK2)
        y += 17
    return y + 8


def nice_ticks(lo, hi, n=5):
    span = hi - lo
    step = 10 ** math.floor(math.log10(span / n))
    for m in (1, 2, 2.5, 5, 10):
        if span / (step * m) <= n:
            step *= m
            break
    t, out = math.floor(lo / step) * step, []
    while t <= hi + step * 1e-9:
        out.append(round(t, 10))
        t += step
    return out


def fmt_num(v):
    if v == 0:
        return '0'
    if abs(v) >= 1000:
        return f'{v:,.0f}'
    if abs(v) >= 100 or float(v).is_integer():
        return f'{v:.0f}'
    if abs(v) >= 1:
        return f'{v:.2f}'.rstrip('0').rstrip('.')
    return f'{v:.3g}'


class Scale:
    def __init__(self, lo, hi, a, b, log=False):
        self.lo, self.hi, self.a, self.b, self.log = lo, hi, a, b, log

    def __call__(self, v):
        if self.log:
            v = max(v, self.lo)
            f = (math.log10(v) - math.log10(self.lo)) / (math.log10(self.hi) - math.log10(self.lo))
        else:
            f = (v - self.lo) / (self.hi - self.lo)
        return self.a + f * (self.b - self.a)


def log_ticks(lo, hi):
    out, e = [], math.floor(math.log10(lo))
    while 10 ** e <= hi * 1.0001:
        for m in (1, 2, 5):
            v = m * 10 ** e
            if lo * 0.9999 <= v <= hi * 1.0001:
                out.append(v)
        e += 1
    return out


def hbar(title, subtitle, rows, series=None, panels=None, note=None, value_fmt=None, bar_h=16,
         label_w=None, highlight=None, legend=None):
    """Horizontal bars.

    rows: [(label, [v1, v2, ...])] with one value per series (None = not run); an optional third item is
    the colour slot for that row when each panel shows one value (then pass legend=[names by slot]).
    panels: [{'title', 'col', 'max', 'log', 'ticks', 'unit', 'min'}]; default one panel on column 0..n-1 grouped.
    highlight: set of row labels drawn in bold.
    """
    series = series or ['']
    nser = len(series)
    svg = Svg()
    y = header(svg, title, subtitle, legend=legend or (series if nser > 1 else None))
    lw = label_w or min(300, max(text_w(r[0], 13) for r in rows) + 16)
    x0 = 24 + lw
    if panels is None:
        allv = [v for r in rows for v in r[1] if v is not None]
        panels = [{'title': None, 'cols': list(range(nser)), 'max': max(allv)}]
    gap = 34
    pw = (W - 24 - x0 - gap * (len(panels) - 1)) / len(panels)
    group_h = bar_h * len(panels[0]['cols']) + 2 * (len(panels[0]['cols']) - 1)
    row_h = group_h + 14
    top = y + (20 if any(p.get('title') for p in panels) else 0)
    bottom = top + row_h * len(rows)
    for pi, p in enumerate(panels):
        px = x0 + pi * (pw + gap)
        vfmt = p.get('fmt') or value_fmt or fmt_num
        right_pad = p.get('label_room', 74)
        if p.get('log'):
            sc = Scale(p['min'], p['max'], px, px + pw - right_pad, log=True)
            ticks = p.get('ticks') or log_ticks(p['min'], p['max'])
        else:
            ticks = p.get('ticks') or nice_ticks(0, p['max'])
            sc = Scale(0, ticks[-1], px, px + pw - right_pad)
        if p.get('title'):
            svg.text(px, y + 6, p['title'], 13, INK, weight='600')
        for t in ticks:
            svg.line(sc(t), top - 4, sc(t), bottom, GRID)
            svg.text(sc(t), bottom + 18, p.get('tick_fmt', fmt_num)(t) + p.get('unit', ''), 12, INK2, 'middle')
        for ri, row in enumerate(rows):
            label, vals = row[0], row[1]
            ry = top + ri * row_h + 7
            if pi == 0:
                svg.text(x0 - 12, ry + group_h / 2 + 5, label, 13, INK, 'end',
                         weight='600' if highlight and label in highlight else None)
            for k, c in enumerate(p['cols']):
                v = vals[c]
                by = ry + k * (bar_h + 2)
                if len(p['cols']) > 1:
                    color = SERIES[k]
                else:
                    color = (NEUTRAL if row[2] is None else SERIES[row[2]]) if len(row) > 2 else p.get('color', SERIES[0])
                if v is None:
                    svg.text(px + 4, by + bar_h - 4, 'not run', 12, INK2, italic=True)
                    continue
                base = sc(p['min']) if p.get('log') else sc(0)
                svg.rect(base, by, max(sc(v) - base, 2), bar_h, color)
                svg.text(max(sc(v), base + 2) + 6, by + bar_h - 4, vfmt(v), 12, INK2)
    y = bottom + 30
    if any(p.get('axis') for p in panels):
        for pi, p in enumerate(panels):
            if p.get('axis'):
                px = x0 + pi * (pw + gap)
                svg.text(px + (pw - p.get('label_room', 74)) / 2, y, p['axis'], 12, INK2, 'middle')
        y += 10
    y = footer(svg, y, note)
    return svg.done(y, title)


def xy(title, subtitle, series, xlabel, ylabel, x_range, y_range, xlog=False, ylog=False,
       xticks=None, yticks=None, xtick_fmt=None, ytick_fmt=None, band=None, note=None, height=340,
       hline=None):
    """Lines and points on one axis pair.

    series: [{'name', 'points': [(x, y, label_or_None)], 'line': bool, 'color': index}]
    band: (x0, x1, label) shaded region.
    """
    svg = Svg()
    names = [s['name'] for s in series]
    y = header(svg, title, subtitle, legend=names if len(names) > 1 else None)
    left, right = 24 + 62, W - 40
    top, bottom = y + 6, y + 6 + height
    sx = Scale(x_range[0], x_range[1], left, right, log=xlog)
    sy = Scale(y_range[0], y_range[1], bottom, top, log=ylog)
    xt = xticks or (log_ticks(*x_range) if xlog else nice_ticks(*x_range))
    yt = yticks or (log_ticks(*y_range) if ylog else nice_ticks(*y_range))
    if band:
        svg.rect(sx(band[0]), top, sx(band[1]) - sx(band[0]), bottom - top, BAND, rx=0)
        svg.text((sx(band[0]) + sx(band[1])) / 2, top + 16, band[2], 12, INK2, 'middle')
    for t in yt:
        svg.line(left, sy(t), right, sy(t), GRID)
        svg.text(left - 8, sy(t) + 4, (ytick_fmt or fmt_num)(t), 12, INK2, 'end')
    for t in xt:
        svg.line(sx(t), bottom, sx(t), bottom + 5, INK2)
        svg.text(sx(t), bottom + 20, (xtick_fmt or fmt_num)(t), 12, INK2, 'middle')
    svg.line(left, bottom, right, bottom, INK2)
    if hline:
        svg.line(left, sy(hline[0]), right, sy(hline[0]), INK2, 1, '4 3')
        svg.text(left + 6, sy(hline[0]) + 16, hline[1], 12, INK2)
    svg.text((left + right) / 2, bottom + 42, xlabel, 13, INK2, 'middle')
    svg.add(f"<text transform='translate(32,{(top + bottom) / 2:.1f}) rotate(-90)' font-size='13' fill='{INK2}' "
            f"text-anchor='middle'>{esc(ylabel)}</text>")
    for s in series:
        color = SERIES[s.get('color', series.index(s))]
        pts = s['points']
        if s.get('line') and len(pts) > 1:
            d = ' '.join(f"{'M' if i == 0 else 'L'}{sx(p[0]):.1f},{sy(p[1]):.1f}" for i, p in enumerate(pts))
            svg.add(f"<path d='{d}' fill='none' stroke='{color}' stroke-width='2'/>")
        for p in pts:
            svg.circle(sx(p[0]), sy(p[1]), 5, color)
        for p in pts:
            if len(p) > 2 and p[2]:
                dx, dy, anchor = (p[3] if len(p) > 3 else (8, -8, 'start'))
                svg.text(sx(p[0]) + dx, sy(p[1]) + dy, p[2], 12, INK, anchor)
    y = footer(svg, bottom + 56, note)
    return svg.done(y, title)
