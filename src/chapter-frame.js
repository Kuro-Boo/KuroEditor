/**
 * 章(見出し 1)を囲む縁の表示(#spec-chapter-frame)。
 *
 * 縁は SVG 1 枚で、CSS の border-image の 9 分割で描く: 四隅はそのまま、辺と真ん中だけが伸びるので、
 * 題の長さ・行数・縦書きのどれでも形が崩れない。描き方は content.css の `.kuro-chapter-frame`。
 * SVG は画像(data URL)としてだけ使う —— DOM に入れないので、中のスクリプトや外への参照は動かない。
 */
const MAX_SVG = 65536
const COLOR = /^#[0-9a-f]{3,8}$/i
const VARS = ['--kuro-chapter-frame-image', '--kuro-chapter-frame-slice', '--kuro-chapter-frame-width']
const inRange = (n, max) => typeof n === 'number' && n > 0 && n <= max

/** 使える縁か。形が違うものは「渡されなかった」と同じ(通常の表示)。 */
export function isChapterFrame(f) {
  return !!f && typeof f.svg === 'string' && f.svg.length <= MAX_SVG && /^<svg[\s>]/.test(f.svg)
    && inRange(f.slice, 1000) && inRange(f.width, 200)
    && COLOR.test(f.colors?.light ?? '') && COLOR.test(f.colors?.dark ?? '')
}

/**
 * el の中の .kuro-content の章に縁を付ける(無効・null なら外す)。
 * 公開ページなど、エディタの外でも使える。
 */
export function applyChapterFrame(el, frame, dark = false) {
  const on = isChapterFrame(frame)
  el.classList.toggle('kuro-chapter-frame', on)
  if (!on) {
    for (const v of VARS) el.style.removeProperty(v)
    return
  }
  const svg = frame.svg.replaceAll('currentColor', dark ? frame.colors.dark : frame.colors.light)
  const url = encodeURIComponent(svg).replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)
  el.style.setProperty(VARS[0], `url("data:image/svg+xml,${url}")`)
  el.style.setProperty(VARS[1], String(frame.slice))
  el.style.setProperty(VARS[2], `${frame.width}px`)
}
