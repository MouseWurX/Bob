// Dec 9 2026 (npc, the owner's knowledge review): glyph names and the PDF base encodings, for fonts that say what each
// code draws by name (/Encoding with /Differences, e.g. TeX's Computer Modern re-encoded: 165 /infinity, 229
// /summation) and carry no ToUnicode map. Before, such codes were read as Latin-1 bytes: ∞ came out "¥", ∑ "å", and
// the fi/fl ligatures at codes 2 and 3 were lost ("boat16" for bfloat16, "Efcient"). Plain data, no packages.

const pairs = (s) => s.trim().split(/\s+/).map((x) => { const i = x.indexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; });
// A subset of the Adobe Glyph List plus TeX's own glyph names (enough for Latin text, Greek and maths).
const NAMES = `
space:  exclam:! quotedbl:" numbersign:# dollar:$ percent:% ampersand:& quotesingle:' quoteright:’ parenleft:( parenright:)
asterisk:* plus:+ comma:, hyphen:- period:. slash:/ zero:0 one:1 two:2 three:3 four:4 five:5 six:6 seven:7 eight:8 nine:9
colon:: semicolon:; less:< equal:= greater:> question:? at:@ bracketleft:[ backslash:\\ bracketright:] asciicircum:^
underscore:_ grave:\` quoteleft:‘ braceleft:{ bar:| braceright:} asciitilde:~ exclamdown:¡ cent:¢ sterling:£ currency:¤ yen:¥
brokenbar:¦ section:§ dieresis:¨ copyright:© ordfeminine:ª guillemotleft:« logicalnot:¬ registered:® macron:¯ degree:°
plusminus:± twosuperior:² threesuperior:³ acute:´ mu:µ paragraph:¶ periodcentered:· cedilla:¸ onesuperior:¹ ordmasculine:º
guillemotright:» onequarter:¼ onehalf:½ threequarters:¾ questiondown:¿ Agrave:À Aacute:Á Acircumflex:Â Atilde:Ã Adieresis:Ä
Aring:Å AE:Æ Ccedilla:Ç Egrave:È Eacute:É Ecircumflex:Ê Edieresis:Ë Igrave:Ì Iacute:Í Icircumflex:Î Idieresis:Ï Eth:Ð
Ntilde:Ñ Ograve:Ò Oacute:Ó Ocircumflex:Ô Otilde:Õ Odieresis:Ö multiply:× Oslash:Ø Ugrave:Ù Uacute:Ú Ucircumflex:Û
Udieresis:Ü Yacute:Ý Thorn:Þ germandbls:ß agrave:à aacute:á acircumflex:â atilde:ã adieresis:ä aring:å ae:æ ccedilla:ç
egrave:è eacute:é ecircumflex:ê edieresis:ë igrave:ì iacute:í icircumflex:î idieresis:ï eth:ð ntilde:ñ ograve:ò oacute:ó
ocircumflex:ô otilde:õ odieresis:ö divide:÷ oslash:ø ugrave:ù uacute:ú ucircumflex:û udieresis:ü yacute:ý thorn:þ ydieresis:ÿ
Euro:€ quotesinglbase:‚ florin:ƒ quotedblbase:„ ellipsis:… dagger:† daggerdbl:‡ circumflex:ˆ perthousand:‰ Scaron:Š
guilsinglleft:‹ OE:Œ Zcaron:Ž quotedblleft:“ quotedblright:” bullet:• endash:– emdash:— tilde:˜ trademark:™ scaron:š
guilsinglright:› oe:œ zcaron:ž Ydieresis:Ÿ fraction:⁄ fi:fi fl:fl ff:ff ffi:ffi ffl:ffl dotlessi:ı dotlessj:ȷ Lslash:Ł lslash:ł
breve:˘ caron:ˇ dotaccent:˙ hungarumlaut:˝ ogonek:˛ ring:˚ minute:′ second:″ nbspace:  sfthyphen:­
Alpha:Α Beta:Β Gamma:Γ Delta:Δ Epsilon:Ε Zeta:Ζ Eta:Η Theta:Θ Iota:Ι Kappa:Κ Lambda:Λ Mu:Μ Nu:Ν Xi:Ξ Omicron:Ο Pi:Π Rho:Ρ
Sigma:Σ Tau:Τ Upsilon:Υ Upsilon1:ϒ Phi:Φ Chi:Χ Psi:Ψ Omega:Ω alpha:α beta:β gamma:γ delta:δ epsilon:ϵ epsilon1:ε zeta:ζ
eta:η theta:θ theta1:ϑ iota:ι kappa:κ lambda:λ mu1:μ nu:ν xi:ξ omicron:ο pi:π pi1:ϖ rho:ρ rho1:ϱ sigma:σ sigma1:ς tau:τ
upsilon:υ phi:ϕ phi1:φ chi:χ psi:ψ omega:ω omega1:ϖ
minus:− asteriskmath:∗ diamondmath:⋄ minusplus:∓ circleplus:⊕ circleminus:⊖ circlemultiply:⊗ circledivide:⊘ circledot:⊙
circlecopyrt:◯ openbullet:∘ equivasymptotic:≍ equivalence:≡ reflexsubset:⊆ reflexsuperset:⊇ lessequal:≤ greaterequal:≥
precedesequal:⪯ followsequal:⪰ similar:∼ approxequal:≈ propersubset:⊂ propersuperset:⊃ lessmuch:≪ greatermuch:≫
precedes:≺ follows:≻ arrowleft:← arrowright:→ arrowup:↑ arrowdown:↓ arrowboth:↔ arrownortheast:↗ arrowsoutheast:↘
similarequal:≃ arrowdblleft:⇐ arrowdblright:⇒ arrowdblup:⇑ arrowdbldown:⇓ arrowdblboth:⇔ arrownorthwest:↖ arrowsouthwest:↙
proportional:∝ prime:′ infinity:∞ element:∈ owner:∋ triangle:△ triangleinv:▽ negationslash:̸ mapsto:↦ universal:∀
existential:∃ emptyset:∅ Rfractur:ℜ Ifractur:ℑ latticetop:⊤ perpendicular:⊥ aleph:ℵ union:∪ intersection:∩ unionmulti:⊎
logicaland:∧ logicalor:∨ turnstileleft:⊢ turnstileright:⊣ floorleft:⌊ floorright:⌋ ceilingleft:⌈ ceilingright:⌉
angbracketleft:⟨ angbracketright:⟩ bardbl:‖ arrowbothv:↕ arrowdblbothv:⇕ wreathproduct:≀ radical:√ coproduct:⨿ nabla:∇
integral:∫ unionsq:⊔ intersectionsq:⊓ subsetsqequal:⊑ supersetsqequal:⊒ club:♣ diamond:♦ heart:♥ spade:♠ partialdiff:∂
lscript:ℓ weierstrass:℘ flat:♭ natural:♮ sharp:♯ star:⋆ triangleright:▷ triangleleft:◁ notequal:≠ notelement:∉
congruent:≅ therefore:∴ angle:∠ dotmath:⋅ product:∏ summation:∑ lozenge:◊ arrowdblleftright:⇔ approxequalorimage:≒
summationdisplay:∑ summationtext:∑ productdisplay:∏ producttext:∏ integraldisplay:∫ integraltext:∫ coproductdisplay:∐
coproducttext:∐ uniondisplay:⋃ uniontext:⋃ intersectiondisplay:⋂ intersectiontext:⋂ logicalanddisplay:⋀ logicalandtext:⋀
logicalordisplay:⋁ logicalortext:⋁ contintegraldisplay:∮ contintegraltext:∮ circleplusdisplay:⨁ circleplustext:⨁
circlemultiplydisplay:⨂ circlemultiplytext:⨂ circledotdisplay:⨀ circledottext:⨀ unionmultidisplay:⨄ unionmultitext:⨄
unionsqdisplay:⨆ unionsqtext:⨆ radicalbig:√ radicalBig:√ radicalbigg:√ radicalBigg:√ radicalbt:√ radicalvertex:√
parenleftbig:( parenrightbig:) parenleftBig:( parenrightBig:) parenleftbigg:( parenrightbigg:) parenleftBigg:( parenrightBigg:)
bracketleftbig:[ bracketrightbig:] bracketleftBig:[ bracketrightBig:] bracketleftbigg:[ bracketrightbigg:] bracketleftBigg:[
bracketrightBigg:] braceleftbig:{ bracerightbig:} braceleftBig:{ bracerightBig:} braceleftbigg:{ bracerightbigg:}
braceleftBigg:{ bracerightBigg:} angbracketleftbig:⟨ angbracketrightbig:⟩ angbracketleftBig:⟨ angbracketrightBig:⟩
angbracketleftbigg:⟨ angbracketrightbigg:⟩ angbracketleftBigg:⟨ angbracketrightBigg:⟩ floorleftbig:⌊ floorrightbig:⌋
floorleftBig:⌊ floorrightBig:⌋ floorleftbigg:⌊ floorrightbigg:⌋ floorleftBigg:⌊ floorrightBigg:⌋ ceilingleftbig:⌈
ceilingrightbig:⌉ ceilingleftBig:⌈ ceilingrightBig:⌉ ceilingleftbigg:⌈ ceilingrightbigg:⌉ ceilingleftBigg:⌈
ceilingrightBigg:⌉ slashbig:/ slashBig:/ slashbigg:/ slashBigg:/ backslashbig:\\ backslashBig:\\ backslashbigg:\\
backslashBigg:\\ vextendsingle:| vextenddouble:‖ hatwide:^ hatwider:^ hatwidest:^ tildewide:~ tildewider:~ tildewidest:~
arrowvertex:| arrowdblvertex:‖ checkmark:✓ square:□ squaresolid:■ blacksquare:■ lozengesolid:⧫ harpoonleftup:↼
harpoonleftdown:↽ harpoonrightup:⇀ harpoonrightdown:⇁ dagger1:† visiblespace:␣ quotedblbase1:„ perthousandzero:‰
`;
export const GLYPHS = new Map(pairs(NAMES));
for (let c = 65; c <= 90; c++) { GLYPHS.set(String.fromCharCode(c), String.fromCharCode(c)); GLYPHS.set(String.fromCharCode(c + 32), String.fromCharCode(c + 32)); }

// The text a glyph name stands for, or null: listed names, uniXXXX (one or more), uXXXX..uXXXXXX, "name.suffix"
// (small caps, old-style figures) and "f_i" ligature names.
export function glyphText(name) {
  name = String(name || '');
  if (GLYPHS.has(name)) return GLYPHS.get(name);
  let m = /^uni((?:[0-9A-Fa-f]{4})+)$/.exec(name);
  if (m) return m[1].match(/.{4}/g).map((h) => String.fromCharCode(parseInt(h, 16))).join('');
  m = /^u([0-9A-Fa-f]{4,6})$/.exec(name);
  if (m) { const c = parseInt(m[1], 16); return c < 0x110000 ? String.fromCodePoint(c) : null; }
  if (name.includes('.') && name.indexOf('.') > 0) return glyphText(name.slice(0, name.indexOf('.')));
  if (name.includes('_')) { const parts = name.split('_').map(glyphText); return parts.every((p) => p != null) ? parts.join('') : null; }
  return null;
}

const row = (start, s) => [...s].map((c, i) => [start + i, c]);
const ascii = () => row(32, ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~');
const latin1Top = () => Array.from({ length: 96 }, (_, i) => [0xa0 + i, String.fromCharCode(0xa0 + i)]);
export const ENCODINGS = {
  WinAnsiEncoding: new Map([...ascii(), ...row(0x80, '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'), ...latin1Top()]),
  MacRomanEncoding: new Map([...ascii(), ...row(0x80, 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ')]),
  StandardEncoding: new Map([...ascii(), [0x27, '’'], [0x60, '‘'], ...row(0xa1, '¡¢£⁄¥ƒ§¤\'“«‹›ﬁﬂ'), ...row(0xb1, '–†‡·'), ...row(0xb6, '¶•‚„”»…‰'), [0xbf, '¿'], ...row(0xc1, '`´ˆ˜¯˘˙¨'), [0xca, '˚'], [0xcb, '¸'], ...row(0xcd, '˝˛ˇ'), [0xd0, '—'], [0xe1, 'Æ'], [0xe3, 'ª'], ...row(0xe8, 'ŁØŒº'), [0xf1, 'æ'], [0xf5, 'ı'], ...row(0xf8, 'łøœß')]),
  // Adobe's Symbol font (Word's and old PDF makers' maths and bullets): 165 is ∞, 229 is ∑.
  Symbol: new Map([...row(32, ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼'),
    ...row(0xa0, '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪'), ...row(0xf1, '〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭')])
};
// Word's bullets in the private-use area (a Symbol or Wingdings code + 0xF000) for fonts that aren't Symbol.
export const PUA_BULLETS = new Map([[0xf0b7, '•'], [0xf0a7, '▪'], [0xf0d8, '➢'], [0xf0fc, '✓'], [0xf076, '❖'], [0xf06e, '■'], [0xf0a8, '◦'], [0xf02d, '–'], [0xf0e0, '→'], [0xf0e8, '➔']]);
GLYPHS.set('space', ' ');
