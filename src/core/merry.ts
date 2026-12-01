// A Christmas character for every account, drawn from its public key: the same key always gives the same one, and nothing is loaded (plain shapes).
// Pure, like the Halloween creatures (`spooky.ts`): it returns a description of the shapes; `src/ui/merry-el.ts` turns it into page elements. Seven
// characters, each with its own faces, plus a winter sky behind and a bit of decoration, so many keys give different pictures.

import type { Part } from './spooky.js'

export interface Merry { character: Character; background: string; parts: Part[] }
export const CHARACTERS = ['santa', 'snowman', 'reindeer', 'elf', 'gingerbread', 'penguin', 'gift'] as const
export type Character = (typeof CHARACTERS)[number]

/** Bytes taken from the key (hex pairs); anything that is not hex still gives something steady. */
function bytesOf(key: string): number[] {
  const out: number[] = []
  for (let i = 0; i + 1 < key.length && out.length < 12; i += 2) { const n = parseInt(key.slice(i, i + 2), 16); out.push(Number.isNaN(n) ? key.charCodeAt(i) & 255 : n) }
  while (out.length < 12) out.push(out.length * 37 & 255)
  return out
}

const SKIES = ['#1f4d3a', '#8b1e2b', '#1f3a6b', '#4a2f63'] // pine green, Christmas red, winter blue, plum
const INK = '#1c1410', SNOW = '#f7f9fb', RED = '#d7263d', GOLD = '#f5c542', SKIN = ['#f6d2b8', '#e0ac85', '#a8714f'] as const

export function merryOf(key: string): Merry {
  const b = bytesOf(key.toLowerCase())
  const character = CHARACTERS[b[2]! % CHARACTERS.length]!
  const sky = b[0]! % SKIES.length, look = b[3]! % 3, mouth = b[4]! % 3, hue = b[1]! % 40, extra = b[5]! % 3, decor = b[7]! % 4
  const background = SKIES[sky]!
  const parts: Part[] = []
  const add = (tag: Part['tag'], attrs: Record<string, string>) => parts.push({ tag, attrs })
  const stroke = (color: string, w = '2') => ({ fill: 'none', stroke: color, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
  const eyes = (y: number, l = 26, r = 38) => {
    if (look === 0) for (const cx of [l, r]) add('circle', { cx: String(cx), cy: String(y), r: '2.2', fill: INK })
    else if (look === 1) for (const cx of [l, r]) add('path', { d: `M${cx - 3} ${y + 1}Q${cx} ${y - 3} ${cx + 3} ${y + 1}`, ...stroke(INK, '2') }) // happy, closed
    else for (const cx of [l, r]) { add('circle', { cx: String(cx), cy: String(y), r: '3', fill: '#fff' }); add('circle', { cx: String(cx), cy: String(y + 0.5), r: '1.6', fill: INK }) }
  }
  const smile = (y: number, w = 6, color = INK) => {
    if (mouth === 0) add('path', { d: `M${32 - w} ${y}Q32 ${y + w} ${32 + w} ${y}`, ...stroke(color, '2') })
    else if (mouth === 1) add('path', { d: `M${32 - w} ${y}Q32 ${y + w + 2} ${32 + w} ${y}Z`, fill: color })
    else add('ellipse', { cx: '32', cy: String(y + 2), rx: '2.6', ry: '3.2', fill: color }) // "oh!"
  }

  // the sky: nothing, falling snow, a star, or a sprig of holly in the corner
  if (decor === 1) for (const [x, y, r] of [[10, 14, 1.6], [54, 10, 1.3], [48, 22, 1.1], [14, 28, 1.2], [56, 40, 1.4]] as const) add('circle', { cx: String(x), cy: String(y), r: String(r), fill: SNOW, opacity: '.85' })
  if (decor === 2) add('path', { d: 'M52 6L53.6 10.4L58 10.6L54.5 13.4L55.8 18L52 15.3L48.2 18L49.5 13.4L46 10.6L50.4 10.4Z', fill: GOLD })
  if (decor === 3) { for (const d of ['M6 14Q10 6 18 8Q14 12 16 16Q10 14 6 14Z', 'M8 20Q6 12 12 8Q12 14 16 16Q10 18 8 20Z']) add('path', { d, fill: '#2f9e5b', stroke: '#1d6b3c', 'stroke-width': '1' }); for (const [x, y] of [[15, 15], [18, 12]] as const) add('circle', { cx: String(x), cy: String(y), r: '2', fill: RED }) }

  if (character === 'santa') {
    const skin = SKIN[hue % 3]!
    add('circle', { cx: '32', cy: '36', r: '12', fill: skin })
    add('path', { d: 'M19 38Q20 58 32 58Q44 58 45 38Q40 44 32 44Q24 44 19 38Z', fill: SNOW, stroke: '#d6dde5', 'stroke-width': '1' }) // the beard
    add('path', { d: 'M18 28Q24 6 44 12L50 24L46 28Z', fill: RED }) // the hat, falling to one side
    add('rect', { x: '17', y: '24', width: '30', height: '7', rx: '3.5', fill: SNOW })
    add('circle', { cx: '50', cy: '25', r: '4', fill: SNOW })
    eyes(35)
    add('path', { d: 'M24 41Q28 38 32 41Q36 38 40 41', ...stroke(SNOW, '3') }) // moustache
    if (mouth !== 2) add('ellipse', { cx: '32', cy: '45', rx: '3', ry: '1.8', fill: '#b5303e' })
    if (extra !== 0) for (const cx of [22, 42]) add('circle', { cx: String(cx), cy: '39', r: '2.6', fill: '#ff8fa3', opacity: '.7' })
  } else if (character === 'snowman') {
    const scarf = [RED, '#2f9e5b', '#3b82f6'][look]!
    add('circle', { cx: '32', cy: '56', r: '15', fill: SNOW, stroke: '#cfd8e3', 'stroke-width': '1.2' })
    add('circle', { cx: '32', cy: '32', r: '12', fill: SNOW, stroke: '#cfd8e3', 'stroke-width': '1.2' })
    if (extra === 0) { add('rect', { x: '23', y: '10', width: '18', height: '12', rx: '1.5', fill: INK }); add('rect', { x: '18', y: '20', width: '28', height: '4', rx: '2', fill: INK }); add('rect', { x: '23', y: '17', width: '18', height: '3', fill: RED }) }
    else if (extra === 1) { add('path', { d: 'M20 24Q32 6 44 24Z', fill: scarf }); add('circle', { cx: '32', cy: '11', r: '3.4', fill: SNOW }) } // a knitted hat
    for (const cx of [27, 37]) add('circle', { cx: String(cx), cy: '30', r: '1.9', fill: INK })
    add('path', { d: 'M32 33L43 35.5L32 37Z', fill: '#f28c28' }) // the carrot
    if (mouth === 0) for (const [x, y] of [[26, 39], [29, 41], [32, 41.6], [35, 41], [38, 39]] as const) add('circle', { cx: String(x), cy: String(y), r: '1', fill: INK })
    else smile(39, 5)
    add('path', { d: 'M20 43Q32 49 44 43L44 47Q32 53 20 47Z', fill: scarf })
    add('rect', { x: '36', y: '46', width: '5', height: '10', rx: '1.5', fill: scarf })
  } else if (character === 'reindeer') {
    const fur = `hsl(${24 + hue / 4} 45% ${34 + look * 5}%)`, antler = '#c89b5e'
    for (const s of [-1, 1]) add('path', { d: `M${32 + s * 7} 22Q${32 + s * 12} 12 ${32 + s * 9} 4M${32 + s * 10} 13Q${32 + s * 17} 12 ${32 + s * 19} 6M${32 + s * 11} 17Q${32 + s * 18} 19 ${32 + s * 22} 14`, ...stroke(antler, '2.6') })
    for (const s of [-1, 1]) add('ellipse', { cx: String(32 + s * 13), cy: '28', rx: '6', ry: '3', fill: fur, transform: `rotate(${s * -25} ${32 + s * 13} 28)` })
    add('ellipse', { cx: '32', cy: '36', rx: '12', ry: '14', fill: fur })
    add('ellipse', { cx: '32', cy: '45', rx: '8', ry: '6.5', fill: `hsl(${28 + hue / 4} 40% 70%)` })
    eyes(33, 27, 37)
    add('circle', { cx: '32', cy: '42', r: extra === 0 ? '3' : '3.6', fill: extra === 0 ? INK : '#ff2d3f' }) // some are Rudolph
    if (extra !== 0) add('circle', { cx: '30.8', cy: '40.8', r: '1', fill: '#fff', opacity: '.8' })
    if (mouth !== 2) add('path', { d: 'M28.5 47Q32 50 35.5 47', ...stroke(INK, '1.6') })
  } else if (character === 'elf') {
    const skin = SKIN[hue % 3]!, hat = ['#2f9e5b', RED, '#1d6b3c'][look]!
    for (const s of [-1, 1]) add('path', { d: `M${32 + s * 11} 34L${32 + s * 21} 26L${32 + s * 12} 41Z`, fill: skin }) // pointy ears
    add('circle', { cx: '32', cy: '38', r: '12', fill: skin })
    add('path', { d: 'M19 31Q30 2 52 10Q40 14 45 31Z', fill: hat })
    add('rect', { x: '18', y: '27', width: '28', height: '6', rx: '3', fill: extra === 1 ? GOLD : SNOW })
    add('circle', { cx: '52', cy: '10', r: '3.2', fill: GOLD })
    eyes(38)
    smile(43)
    if (extra !== 0) for (const [x, y] of [[23, 42], [25, 44], [39, 42], [41, 44]] as const) add('circle', { cx: String(x), cy: String(y), r: '0.8', fill: '#b5774e' }) // freckles
  } else if (character === 'gingerbread') {
    const dough = `hsl(${24 + hue / 4} 55% ${40 + look * 4}%)`
    add('path', { d: 'M20 34H44Q52 34 52 39Q52 43 44 43H42L46 60H36L32 52L28 60H18L22 43H20Q12 43 12 39Q12 34 20 34Z', fill: dough })
    add('circle', { cx: '32', cy: '24', r: '10', fill: dough })
    for (const cx of [28, 36]) add('circle', { cx: String(cx), cy: '22', r: '1.8', fill: INK })
    if (mouth === 0) add('path', { d: 'M27 27Q32 31 37 27', ...stroke(SNOW, '1.8') })
    else if (mouth === 1) add('path', { d: 'M26 26Q32 33 38 26', ...stroke(SNOW, '2.2') })
    else add('circle', { cx: '32', cy: '28', r: '1.8', fill: SNOW })
    add('path', { d: 'M14 36Q16 38 14 40M50 36Q48 38 50 40M21 56Q23 54 25 56M39 56Q41 54 43 56', ...stroke(SNOW, '1.6') }) // icing on hands and feet
    for (const [y, c] of [[40, RED], [46, '#2f9e5b'], [52, extra === 2 ? GOLD : RED]] as const) add('circle', { cx: '32', cy: String(y), r: '2', fill: c })
  } else if (character === 'penguin') {
    add('ellipse', { cx: '32', cy: '42', rx: '17', ry: '20', fill: '#1d2533' })
    add('path', { d: 'M32 26Q44 26 44 40Q44 58 32 60Q20 58 20 40Q20 26 32 26Z', fill: SNOW })
    add('path', { d: 'M20 34Q32 22 44 34Q38 30 32 32Q26 30 20 34Z', fill: '#1d2533' })
    eyes(36, 27, 37)
    add('path', { d: 'M28.5 40H35.5L32 45Z', fill: '#f28c28' })
    if (extra !== 2) { add('path', { d: 'M16 28Q22 6 46 16L48 26Z', fill: RED }); add('rect', { x: '15', y: '24', width: '34', height: '6', rx: '3', fill: SNOW }); add('circle', { cx: '47', cy: '14', r: '3.4', fill: SNOW }) }
    else add('path', { d: 'M18 50Q32 56 46 50L46 54Q32 60 18 54Z', fill: '#2f9e5b' }) // a scarf instead
    if (mouth === 2) for (const cx of [23, 41]) add('circle', { cx: String(cx), cy: '42', r: '2.4', fill: '#ff8fa3', opacity: '.6' })
  } else {
    const paper = [RED, '#2f9e5b', '#3b82f6'][look]!, ribbon = extra === 1 ? SNOW : GOLD
    add('rect', { x: '14', y: '26', width: '36', height: '30', rx: '3', fill: paper })
    add('rect', { x: '12', y: '20', width: '40', height: '9', rx: '2.5', fill: paper, stroke: 'rgba(0,0,0,.18)', 'stroke-width': '1' })
    add('rect', { x: '29', y: '20', width: '6', height: '36', fill: ribbon })
    add('path', { d: 'M32 20Q20 8 18 16Q18 22 32 20ZM32 20Q44 8 46 16Q46 22 32 20Z', fill: ribbon })
    for (const cx of [23, 41]) { add('circle', { cx: String(cx), cy: '38', r: '3', fill: '#fff' }); add('circle', { cx: String(cx), cy: String(look === 2 ? 37.4 : 38.5), r: '1.6', fill: INK }) }
    if (mouth === 0) add('path', { d: 'M20 46Q23 50 26 46', ...stroke('#fff', '2') })
    else if (mouth === 1) add('path', { d: 'M38 46Q41 50 44 46', ...stroke('#fff', '2') })
    else add('ellipse', { cx: '23', cy: '48', rx: '2', ry: '2.4', fill: '#fff' })
  }
  return { character, background, parts }
}
