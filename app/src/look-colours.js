// Dec 2 2026: Bob's theme as plain values, for quick view (light/quick), which draws without CSS. The very same
// colours the page gets (public/themes.js fullColors), the theme's font, corner roundness and whether movement is
// off, so quick view and the page always match.
import { resolve, fullColors, FONTS } from '../public/themes.js';

export function lookFor(style = {}) {
  const t = resolve(style || {});
  const c = fullColors(t);
  const colors = Object.fromEntries(Object.entries(c).filter(([, v]) => /^#[0-9a-f]{6}$/i.test(v)));
  const font = FONTS[t.font] ? t.font : 'system';
  return {
    theme: t.id,
    colors,
    cube: /^#[0-9a-f]{6}$/i.test(t.cube || '') ? t.cube : c.accent,
    font, // system, plex, mono, serif or rounded (public/themes.js FONTS)
    radius: Number.isFinite(t.radius) ? t.radius : 8,
    still: (style?.motion || 'on') === 'off'
  };
}
