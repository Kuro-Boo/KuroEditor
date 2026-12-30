/**
 * KuroEditor
 * Vanilla JS WYSIWYG editor — Tailwind CSS, single-file embed target.
 * The canonical version lives in the VERSION constant below (synced by
 * build-scripts/bump.js from the root VERSION file).
 *
 * Repo: https://github.com/Kuro-Boo/KuroEditor
 */

// IME 変換中のキー入力の判定（管理画面など、エディタの外と共通の唯一実装）。
import { isImeComposing } from './ime.js'
import { applyChapterFrame, isChapterFrame } from './chapter-frame.js'
// DOM 非依存の共有ブロック純関数（Worker / 同期サーバーと共通の唯一実装）。
import {
  isValidBid,
  stripInternalIds,
  stripBlockIds,
  splitTopLevelBlocks,
  parseBlocks,
  normalizeBlockIds,
  mergeBlocks,
  mergeBlock,
  resolveConflictsAsDuplicates,
  reconcileOrder,
  diffBlocks,
  applyBlockOps,
  defaultBidFactory,
} from './blocks.js'
import {
  defaultResolver,
  renderSpecialLinks,
  _escapeHtml,
  _urlCardInner,
  _urlCardErrorInner,
  buildBrokenMedia,
  URL_CARD_ICON,
  _buildIframeFigure,
  parseMediaParams,
  buildMediaAttr,
  resolveEmbedUrl,
  isMapEmbed,
  normalizeMediaKinds,
  VIDEO_EXT_RE,
  AUDIO_EXT_RE,
  isSafeUrl,
  setLinksLang,
  parseButtonSlug,
  BUTTON_PREFIX,
} from './kuro-links.js'
// 保存/取込み HTML の正規化（editor の paste・host の API・メンテナンス掃除で共通）。
import { normalizeContentHtml, inspectContentHtml, sanitizeContentHtml, conformContentHtml, cssColor } from './normalize.js'
// RecipeCard（レシピの構造化ブロック）。DOM 非依存の純関数だけを持つ（recipe.js）。
import {
  RECIPE_BLOCK,
  RECIPE_CARD_SEL,
  RECIPE_LAYOUT_DEFAULT,
  RECIPE_LIMITS,
  RECIPE_VERSION,
  RECIPE_ALIGNS,
  RECIPE_WIDTHS,
  buildRecipeCardHtml,
  recipeCardLabel,
  decodeRecipe,
  emptyRecipe,
  normalizeRecipe,
  normalizeRecipeLayout,
  recipeLayoutStyle,
  renderRecipePreview,
  validateRecipe,
} from './recipe.js'
// JobCard(求人の構造化ブロック)・ContactForm(問い合わせフォームの形)。純関数は job.js・contact.js。
import {
  JOB_CARD_SEL,
  JOB_LIMITS,
  JOB_VERSION,
  SALARY_CURRENCIES,
  buildJobCardHtml,
  decodeJob,
  emptyJob,
  employmentTypes,
  jobCardLabel,
  jobLang,
  salaryUnits,
  normalizeJob,
  renderJobPreview,
  stampOpenedAt,
  validateJob,
} from './job.js'
import {
  CONTACT_CARD_SEL,
  CONTACT_DEFAULTS,
  contactDefaults,
  contactText,
  fieldKindLabel,
  CONTACT_LIMITS,
  CONTACT_VERSION,
  FIELD_KINDS,
  RECIPIENT_NAME_RE,
  buildContactCardHtml,
  decodeContactForm,
  emptyContactForm,
  normalizeContactForm,
  renderContactPreview,
  validateContactForm,
} from './contact.js'

// 後方互換: 従来 editor.js から import していた名前をそのまま再 export する。
export {
  normalizeContentHtml,
  inspectContentHtml,
  sanitizeContentHtml,
  isValidBid,
  stripInternalIds,
  stripBlockIds,
  splitTopLevelBlocks,
  parseBlocks,
  normalizeBlockIds,
  mergeBlocks,
  mergeBlock,
  resolveConflictsAsDuplicates,
  reconcileOrder,
  diffBlocks,
  applyBlockOps,
  defaultBidFactory,
  // kuro-links.js へ移動した [[...]] レンダラの公開 API（従来どおり editor.js からも import 可）
  defaultResolver,
  renderSpecialLinks,
  parseMediaParams,
  resolveEmbedUrl,
  isMapEmbed,
  normalizeMediaKinds,
}
export { mediaKindFromSlug, isSafeUrl } from './kuro-links.js'
// RecipeCard の純関数（ホスト/サーバーが同じ実装で検証・生成できるよう公開する）
export {
  RECIPE_BLOCK,
  RECIPE_CARD_SEL,
  RECIPE_LIMITS,
  RECIPE_VERSION,
  RECIPE_ALIGNS,
  RECIPE_WIDTHS,
  RECIPE_LAYOUT_DEFAULT,
  buildRecipeCardHtml,
  decodeRecipe,
  encodeRecipe,
  emptyRecipe,
  formatMinutes,
  normalizeRecipe,
  normalizeRecipeLayout,
  recipeLayoutStyle,
  renderRecipePreview,
  totalMinutes,
  validateRecipe,
} from './recipe.js'
// エディタ UI の言語(辞書)。仕様 #spec-i18n
import { t as tr, lz, setUiLocale, getUiLocale, loadLocale, normalizeUiLang, isRtlLang, UI_LANGS } from './i18n.js'
export { tr as kuroT, getUiLocale, loadLocale, normalizeUiLang, isRtlLang, UI_LANGS }
// JobCard・ContactForm の純関数(ホストのサーバー側検証・公開ページ生成が同じ実装を使う)
export * from './job.js'
export * from './contact.js'

// ═══════════════════════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════════

export const VERSION = '2.53.0'

/** 変更の通知（onBlockChange）と、保留中のリモート更新を確定する無操作時間 (ms) */
const HIST_DEBOUNCE_MS = 400
/**
 * Undo 履歴: 打鍵を 1 手に畳む単位（v2.43.0〜。仕様書「Undo / Redo」の「1 手の単位」）。
 * 時間だけで切らない —— 速く打ち続けると長い文が丸ごと 1 手になり、考えながら打つと細かく切れる。
 * 時間（この無操作）に加えて、改行・入力と削除の切り替わり・カーソルの移動・操作（_historyStep）で切る。
 */
const HIST_IDLE_MS = 1000
const HIST_LIMIT = 200
/** Undo でキャレットを戻す先の「行」。キャレットはこの要素の番号 + 中の文字数で持つ */
const CARET_LINE_SELECTOR = 'td, th, li, p, h1, h2, h3, h4, h5, h6, pre, blockquote, div'

/** Special link regex patterns — processed in this order: card > wiki > hyper */
export const LINK_RE = {
  card:  /\[\[\[([^\]]+)\]\]\]/g,
  wiki:  /\[\[([^\]|]+)\|([^\]]+)\]\]/g,
  hyper: /\[\[([^\]]+)\]\]/g,
}

/** Grouped preset colours — 5 categories × 9 colours (3 cols × 3 rows each) */
const COLOR_GROUPS = [
  { name: lz('colorgroups.name'), colors: [
    '#ffffff', '#e5e7eb', '#d1d5db',
    '#9ca3af', '#6b7280', '#4b5563',
    '#374151', '#1f2937', '#111827',
  ]},
  { name: lz('colorgroups.name2'), colors: [
    '#fecdd3', '#fca5a5', '#f87171',
    '#ef4444', '#dc2626', '#b91c1c',
    '#fb7185', '#f43f5e', '#e11d48',
  ]},
  { name: lz('colorgroups.name3'), colors: [
    '#bae6fd', '#93c5fd', '#60a5fa',
    '#3b82f6', '#2563eb', '#1d4ed8',
    '#38bdf8', '#0ea5e9', '#0284c7',
  ]},
  { name: lz('colorgroups.name4'), colors: [
    '#bbf7d0', '#86efac', '#4ade80',
    '#22c55e', '#16a34a', '#15803d',
    '#a3e635', '#5eead4', '#14b8a6',
  ]},
  { name: lz('colorgroups.name5'), colors: [
    '#fed7aa', '#fb923c', '#f97316',
    '#fde68a', '#fbbf24', '#eab308',
    '#e9d5ff', '#c084fc', '#a855f7',
  ]},
]
/**
 * 浮遊メニューを「つまみ」でドラッグ移動できるようにする。
 *
 * どのメニューも本文の上に浮くので、編集したい場所に重なることがある。逃げ道が
 * 無いと HTML タブへ行くしかないので、共通の小さなグリップ（⠿）を左端に置く。
 *
 * ⚠ **つかんでも文字の選択を解除しないこと**。popm は「選択がある間だけ出る」ので、
 *   掴んだ瞬間に選択が外れると popm ごと消えて移動できない。他のメニューでも、
 *   選択が消えるとボタンが効かなくなる。そのために:
 *     ① mousedown を preventDefault する（contenteditable の選択を潰すのはこれ。
 *        pointerdown を潰しても互換 mouse イベントは飛んでくるので両方要る）
 *     ② グリップは user-select: none（掴んだ指でメニュー内の文字を選ばせない）
 *     ③ フォーカスも移さない（focus が移ると selectionchange で popm が畳まれる）
 * ⚠ pointer 系で書く（mousedown だけでは指で掴めない）。
 *
 * @param {HTMLElement} el      動かす対象のメニュー本体（position: fixed）
 * @param {HTMLElement} handle  つまみ
 * @param {() => void} [onDrag] 実際に動かしたときに呼ぶ（自動配置を止める用）
 */
export function bindFloaterDrag(el, handle, onDrag) {
  let st = null
  handle.style.touchAction = 'none'
  handle.style.userSelect = 'none'
  handle.style.webkitUserSelect = 'none'

  // ① これが「選択を消さない」の本体。ボタン類が mousedown を潰しているのと同じ理由。
  handle.addEventListener('mousedown', (e) => e.preventDefault())

  const onMove = (e) => {
    if (!st) return
    e.preventDefault()
    const w = el.offsetWidth
    const h = el.offsetHeight
    const left = Math.max(4, Math.min(e.clientX - st.dx, window.innerWidth - w - 4))
    const top  = Math.max(4, Math.min(e.clientY - st.dy, window.innerHeight - h - 4))
    el.style.left = `${Math.round(left)}px`
    el.style.top  = `${Math.round(top)}px`
    onDrag?.()
  }
  const onUp = () => {
    st = null
    handle.classList.remove('kuro-drag-grip--active')
    document.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerup', onUp)
    document.removeEventListener('pointercancel', onUp)
  }
  handle.addEventListener('pointerdown', (e) => {
    const r = el.getBoundingClientRect()
    st = { dx: e.clientX - r.left, dy: e.clientY - r.top }
    handle.classList.add('kuro-drag-grip--active')
    e.preventDefault()
    document.addEventListener('pointermove', onMove, { passive: false })
    document.addEventListener('pointerup', onUp)
    document.addEventListener('pointercancel', onUp)
  })
  return handle
}

/**
 * 浮遊メニューの「目印」アイコン（つまみの隣）。
 *
 * どのメニューも【上部ツールバーと同じアイコン】を出す。文字ラベル（旧「TBL設定」等）
 * より、①同じ絵なのでどのメニューか一目で分かる ②幅を食わない（popm はボタンで
 * ぎっしり）③どのメニューも同じ形（つまみ＋アイコン）に揃う、の 3 点が理由。
 * ⚠ 「言語に依存しない」は理由にならない — ホバー説明（title）は結局この言語で書く。
 *   そもそもエディタ UI の文言は日本語固定で、i18n の層を持たない。
 * @param {string} svg    ICON.* の markup（絵文字でも可）
 * @param {string} title  ホバー説明（何のメニューか＋移動できること）
 */
export function makeMenuIcon(svg, title) {
  return createElement('span', {
    className: 'kuro-menu-icon',
    html: svg,
    attrs: { title, 'aria-label': title },
  })
}

/**
 * つまみ（⠿）を作る。見た目は CSS（.kuro-drag-grip）。
 * @param {string} [title]      ホバー説明（何のメニューか＋移動できること）
 * @param {string} [extraClass] 追加クラス（popm は目印アイコンを置かない分 --wide）
 */
export function makeDragGrip(title = tr('makeDragGrip.default'), extraClass = '') {
  return createElement('span', {
    className: 'kuro-drag-grip' + (extraClass ? ` ${extraClass}` : ''),
    html: '<svg width="6" height="16" viewBox="0 0 6 16" fill="currentColor" aria-hidden="true">' +
      '<circle cx="1.5" cy="3" r="1.2"/><circle cx="4.5" cy="3" r="1.2"/>' +
      '<circle cx="1.5" cy="8" r="1.2"/><circle cx="4.5" cy="8" r="1.2"/>' +
      '<circle cx="1.5" cy="13" r="1.2"/><circle cx="4.5" cy="13" r="1.2"/></svg>',
    attrs: { title, 'aria-hidden': 'true' },
  })
}

/** 番号リストの「開始」で選べる上限。ドラム（select）に並べる数。 */
const OL_START_MAX = 20

/** カスタムカラーの置き場 — プリセットと同じ 3×3 ブロックを 4 つ（= 36 色）。
 *  ⚠ 3 つだと右側が大きく空いて「途中で切れた」ように見える。ブロック単位で
 *  折り返すので、幅の狭い端末では自動的に行が増える。 */
const CUSTOM_COLOR_BLOCKS = 4
const CUSTOM_COLOR_MAX = CUSTOM_COLOR_BLOCKS * 9

/** Font size presets (% of base).  100% = standard = highlighted as baseline. */
const FONT_SIZE_OPTIONS = [
  { label: '75%',  value: '75%'  },
  { label: '85%',  value: '85%'  },
  { label: '100%', value: '100%', base: true },
  { label: '120%', value: '120%' },
  { label: '150%', value: '150%' },
  { label: '175%', value: '175%' },
  { label: '200%', value: '200%' },
]

/**
 * Font family presets — CSS generic families only (no font-name list, no web
 * font loading). In Japanese typography `sans-serif` ≈ ゴシック and `serif` ≈ 明朝;
 * the browser/OS resolves them to its default gothic / mincho face, so the exact
 * typeface is system-dependent (documented as such on the KuroCMS side). Using the
 * bare generics keeps authored HTML simple and reliably overrides any inherited
 * site web font back to plain gothic / mincho.
 * Mono-space stays exclusive to code blocks (already styled in <pre><code>).
 */
const FONT_FAMILY_OPTIONS = [
  {
    label: lz('fontfamilyoptions.label'),
    value: 'sans-serif',
    base:  true,
  },
  {
    label: lz('fontfamilyoptions.label2'),
    value: 'serif',
  },
]

/**
 * Ruby (ふりがな) size presets — applied as a CSS class on the <ruby> element.
 *
 * ⚠ サイズは <rt> の font-size をインラインで書かずクラスで持つ。ルビは
 *   「親文字に対する比率」で決まるので、親文字のサイズを後から変えたときに
 *   インラインの px / % が取り残されると比率が崩れる（content.css 側で em
 *   指定にしておけば常に追従する）。
 * base:true = ブラウザ既定と同じ 0.5em（クラスを付けない＝素の <ruby>）。
 */
const RUBY_SIZE_OPTIONS = [
  { label: lz('rubysizeoptions.label'),   value: 'kuro-ruby--sm', title: lz('rubysizeoptions.title') },
  { label: lz('rubysizeoptions.label2'), value: '',              title: lz('rubysizeoptions.title2'), base: true },
  { label: lz('rubysizeoptions.label3'),   value: 'kuro-ruby--lg', title: lz('rubysizeoptions.title3') },
]

// ── ルビの形を読む小道具（DOM だけを見る。エディタの状態は持たない）──────────

/** node が居る <ruby>（無ければ null）。 */
function rubyOf(node) {
  const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node
  return el?.closest?.('ruby') ?? null
}

/** node が <rt> / <rp> の中（または自身）か。 */
function inRubyText(node) {
  const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node
  return !!el?.closest?.('rt, rp')
}

/** ルビの【親文字】のテキストノード（<rt>・<rp> の中を除く）。並びは文書順。 */
function rubyBaseTextNodes(ruby) {
  const out = []
  const walk = document.createTreeWalker(ruby, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!inRubyText(n)) out.push(n)
  }
  return out
}

/** ルビの親文字の文字列。 */
function rubyBaseText(ruby) {
  return rubyBaseTextNodes(ruby).map((t) => t.data).join('')
}

/** 文字列の末尾 / 先頭の 1 文字ぶん（絵文字の合成・サロゲートを割らない）の長さ。 */
function graphemeLen(s, fromEnd) {
  if (!s) return 0
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const segs = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s))
    return (fromEnd ? segs[segs.length - 1] : segs[0]).segment.length
  }
  const cps = Array.from(s)
  return (fromEnd ? cps[cps.length - 1] : cps[0]).length
}

/**
 * 選択が【直す対象として】指しているルビ（PopupMenu._rubyAtSelection の中身）。
 * ① 両端が同じルビの中 ② ちょうど 1 つのルビを覆い、外の文字を含まない、のときだけ返す。
 * @param {Range} range
 * @param {Element|null} root  この中のルビだけを対象にする
 */
function rubyTargetOfRange(range, root) {
  try {
    const inRoot = (r) => r && (!root || root.contains(r))
    const rs = rubyOf(range.startContainer)
    const re = rubyOf(range.endContainer)
    if (rs && rs === re && inRoot(rs)) return rs

    const scope = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement
    const hits = Array.from(scope?.querySelectorAll?.('ruby') ?? [])
      .filter((r) => inRoot(r) && range.intersectsNode(r))
    // 端の片方だけがルビの中にあるときも、交差の一覧に入る（scope の子孫なので）
    for (const r of [rs, re]) if (inRoot(r) && !hits.includes(r)) hits.push(r)
    if (hits.length !== 1) return null
    // ルビの外の文字を含むか: 選択の写しからルビを除いて残りを見る。
    // 端がルビの中にあっても、cloneContents はそのルビを（部分的に）複製して
    // 写しに入れるので、ここで一緒に除かれる。
    const frag = range.cloneContents()
    for (const r of frag.querySelectorAll('ruby')) r.remove()
    return frag.textContent.trim() === '' ? hits[0] : null
  } catch {
    return null
  }
}

/** Line-height presets.  1.6 = editor default (leading-relaxed). */
const LINE_HEIGHT_OPTIONS = [
  { label: lz('lineheightoptions.label'),    value: '1.2' },
  { label: lz('lineheightoptions.label2'),    value: '1.4' },
  { label: lz('lineheightoptions.label3'),    value: '1.6', base: true },
  { label: lz('lineheightoptions.label4'),    value: '1.8' },
  { label: lz('lineheightoptions.label5'),     value: '2.0' },
  { label: lz('lineheightoptions.label6'),   value: '2.5' },
]

/**
 * Ordered-list style presets — applied as CSS class on <ol>.
 * The CSS @counter-style rules in editor.css define the custom counters.
 * base:true marks the default (decimal) style.
 */
const OL_STYLE_OPTIONS = [
  //          ボタンの見た目        適用するクラス            ホバーの説明（title）
  { label: '1.',   value: 'kuro-list-decimal',     title: lz('olstyleoptions.title')           },
  { label: '①',   value: 'kuro-list-circled',     title: lz('olstyleoptions.title2')           },
  { label: '(1)', value: 'kuro-list-paren-num',   title: lz('olstyleoptions.title3')      },
  { label: 'A.',   value: 'kuro-list-alpha',       title: lz('olstyleoptions.title4')         },
  { label: '(A)', value: 'kuro-list-paren-alpha', title: lz('olstyleoptions.title5')   },
  { label: 'ア',  value: 'kuro-list-kata',        title: lz('olstyleoptions.title6')         },
  { label: '(ア)',value: 'kuro-list-paren-kata',  title: lz('olstyleoptions.title7')   },
]

/**
 * チェックリスト — 「記号リストのマーカーの一種」として実装する。
 *
 * なぜ UL のバリアントなのか:
 *   Enter で次項目 / Tab でネスト / 「解除」で段落へ戻す、が既存の UL 機構
 *   （_insertList / _toggleListOff / _applyULStyle）にそのまま乗る。項目の本文は
 *   ただのテキストなので、太字・リンク・[[…]] 記法も普通に使える。クラス名を
 *   `kuro-ul-` 接頭辞に揃えてあるので、_applyULStyle のマーカー総入れ替えと
 *   _updateULStyleLabel の点灯判定にも追加コード無しで乗る。
 *
 * ⚠ <input type="checkbox"> は使わない。checked は【プロパティであって属性では
 *   ない】ため innerHTML に出ず、getContent() した瞬間にチェック状態が全部消える。
 *   状態は <li data-checked="1"> という【属性】で持つ ＝ innerHTML で往復する。
 *   ついでに dirty 検知の MutationObserver が attributes: true で見ている
 *   （_observeDirty）ので、チェックのトグルが保存ボタン点灯と undo 履歴に自動で
 *   載る（専用の配線が要らない）。
 *
 * ⚠ 箱は CSS で描く（content.css の ul.kuro-ul-check）。☐/☑ の文字は環境により
 *   絵文字として別サイズで描かれ、チェックすると行がガタつく。これは 🗑 を使わない
 *   のと同じ理由（フォント差でずれる）。
 */
const CHECKLIST_CLASS = 'kuro-ul-check'
/** チェック済みを表す <li> の属性。値は '1' 固定（属性の有無で判定しない）。 */
const CHECKED_ATTR = 'data-checked'

/**
 * 「記号なしリスト」— 「解除」の 1 段目（v2.25.0〜）。
 *
 * 「解除」は 2 段階:
 *   1 回目 … マーカーだけ消す（このクラス）。<li> のままなので**位置も入れ子も保たれる**
 *   2 回目 … リストから抜けて段落 <p> に戻す（_toggleListOff）
 *
 * なぜ 1 段目が要るか: 入れ子にした子項目で「解除」を押したとき、いきなり <p> に
 * すると階層から飛び出して行が左端まで戻ってしまう。「マークだけ要らない」ときに
 * 位置まで動かされるのは編集として乱暴なので、まず見た目だけ落とす。
 * OL でもカウンタは進み続けるので、後でマーカーを戻せば正しい番号が復活する。
 *
 * ⚠ クラス名は各リストのマーカー接頭辞（kuro-ul- / kuro-list-）に合わせてある。
 *   マーカーを選び直したときの総入れ替えで自動的に外れる。
 */
const UL_NONE_CLASS = 'kuro-ul-none'
const OL_NONE_CLASS = 'kuro-list-none'

/**
 * 「解除」ボタンのホバー説明。同じボタンが 2 段階で違う動きをするので、
 * 今押すと何が起きるかを出す（ボタンの見た目だけでは段階が分からないため）。
 * @param {string} kind  '記号' | '番号'
 */
const removeBtnTitle = (kind, inList, markerless) =>
  !inList     ? tr('removeBtnTitle.text', { kind })
  : markerless ? tr('removeBtnTitle.text2')
  :              tr('removeBtnTitle.text3', { kind })

/**
 * Unordered-list style presets — applied as CSS class on <ul>.
 * Standard CSS keywords (disc/circle/square) + string-literal list-style-type values.
 * base:true marks the default (disc) style.
 */
const UL_STYLE_OPTIONS = [
  //         ボタンの見た目          適用するクラス              ホバーの説明（title）
  { label: '●',  value: 'kuro-ul-disc',       title: lz('ulstyleoptions.title')         },   // CSS disc
  { label: '○',  value: 'kuro-ul-circle',     title: lz('ulstyleoptions.title2')         },   // CSS circle
  { label: '■',  value: 'kuro-ul-square',     title: lz('ulstyleoptions.title3')       },   // CSS square
  { label: '-',  value: 'kuro-ul-dash',       title: lz('ulstyleoptions.title4')   },   // half-width -
  { label: '#',  value: 'kuro-ul-hash',       title: lz('ulstyleoptions.title5')   },   // half-width #
  { label: '*',  value: 'kuro-ul-asterisk',   title: lz('ulstyleoptions.title6') },   // half-width *
  { label: '>',  value: 'kuro-ul-arrow',      title: lz('ulstyleoptions.title7')   },   // half-width >
  { label: '◎',  value: 'kuro-ul-bullseye',   title: lz('ulstyleoptions.title8')       },   // full-width ◎
  { label: '★',  value: 'kuro-ul-star',       title: lz('ulstyleoptions.title9')         },   // full-width ★
  { label: '☆',  value: 'kuro-ul-star-open',  title: lz('ulstyleoptions.title10')         },   // full-width ☆
  { label: '▶',  value: 'kuro-ul-tri',        title: lz('ulstyleoptions.title11')       },   // full-width ▶
  { label: '▷',  value: 'kuro-ul-tri-open',   title: lz('ulstyleoptions.title12')       },   // full-width ▷
  { label: '☑︎', value: CHECKLIST_CLASS,      title: lz('ulstyleoptions.title13') },
]

// ─── SVG icon helpers ─────────────────────────────────────────────────────────
const _icn = (body) =>
  `<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">${body}</svg>`
const _bar = (x, y, w, h = 1.8) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="0.9"/>`

/** Inline SVG icons used in the popup menu and toolbar buttons */
const ICON = {
  alignLeft:    _icn(_bar(0,0,14)+_bar(0,4,9)+_bar(0,8,14)+_bar(0,12,6)),
  alignCenter:  _icn(_bar(0,0,14)+_bar(2.5,4,9)+_bar(0,8,14)+_bar(4,12,6)),
  alignRight:   _icn(_bar(0,0,14)+_bar(5,4,9)+_bar(0,8,14)+_bar(8,12,6)),
  alignJustify: _icn(_bar(0,0,14)+_bar(0,4,14)+_bar(0,8,14)+_bar(0,12,14)),
  listUl: _icn(
    `<circle cx="1.5" cy="1.5" r="1.4"/>`+_bar(4,0.5,10)+
    `<circle cx="1.5" cy="7"   r="1.4"/>`+_bar(4,6,10)+
    `<circle cx="1.5" cy="12.5" r="1.4"/>`+_bar(4,11.5,10)
  ),
  listOl: _icn(
    `<text x="0" y="4"  font-size="4.5" font-family="monospace">1.</text>`+_bar(5,0.5,9)+
    `<text x="0" y="9"  font-size="4.5" font-family="monospace">2.</text>`+_bar(5,5.5,9)+
    `<text x="0" y="14" font-size="4.5" font-family="monospace">3.</text>`+_bar(5,10.5,9)
  ),
  // ── toolbar action icons ──────────────────────────────────────────────────
  table: _icn(
    `<rect x="0.5" y="0.5" width="13" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/>` +
    `<line x1="0.5" y1="5"  x2="13.5" y2="5"  stroke="currentColor" stroke-width="1"/>` +
    `<line x1="0.5" y1="9"  x2="13.5" y2="9"  stroke="currentColor" stroke-width="1"/>` +
    `<line x1="5"   y1="5"  x2="5"    y2="13.5" stroke="currentColor" stroke-width="1"/>`
  ),
  code: `<svg width="16" height="14" viewBox="0 0 16 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5,1 1,7 5,13"/><polyline points="11,1 15,7 11,13"/></svg>`,
  hr:   _icn(`<rect x="0" y="6" width="14" height="2" rx="1"/>`),
  roundbox: _icn(
    `<rect x="0.5" y="1" width="13" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="1.4"/>` +
    _bar(2.5, 4, 9) + _bar(2.5, 7, 6) + _bar(2.5, 10, 7.5)
  ),
  // Pot (鍋) — RecipeCard button (recipeUi オプションで表示)
  pot: `<svg width="16" height="14" viewBox="0 0 16 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<path d="M2.6 5.5h10.8v3.2a3 3 0 0 1-3 3H5.6a3 3 0 0 1-3-3z"/>` +   // 胴
    `<path d="M1 5.5h14"/>` +                                            // 縁
    `<path d="M2.6 6.6H1.2a.9.9 0 0 1 0-1.8h1.4M13.4 6.6h1.4a.9.9 0 0 0 0-1.8h-1.4"/>` + // 取っ手
    `<path d="M6 3.2c0-.9.9-.9.9-1.8M9.1 3.2c0-.9.9-.9.9-1.8"/>` +       // 湯気
  `</svg>`,
  // 求人(鞄) — JobCard button (jobUi オプションで表示)
  job: `<svg width="16" height="14" viewBox="0 0 16 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<rect x="1" y="4" width="14" height="9" rx="1.5"/>` +
    `<path d="M5.5 4V2.6a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V4"/>` +
    `<path d="M1 8h14M7 8v1.4h2V8"/>` +
  `</svg>`,
  // フォーム(欄と送る) — ContactForm button (contactUi オプションで表示)
  form: `<svg width="16" height="14" viewBox="0 0 16 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<rect x="1" y="1.5" width="14" height="3" rx="0.8"/>` +
    `<rect x="1" y="6" width="14" height="3" rx="0.8"/>` +
    `<path d="M9.5 11.2h5.5M12.5 9.8l1.6 1.4-1.6 1.4"/>` +
  `</svg>`,
  // Undo: 矢印が左に折れ曲がってカーブ
  undo: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5,4 2,4 2,1"/><path d="M2 4 a5 5 0 0 1 5 -1 h2 a4 4 0 0 1 0 8 h-3"/></svg>`,
  // Redo: undo の左右対称
  redo: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9,4 12,4 12,1"/><path d="M12 4 a5 5 0 0 0 -5 -1 h-2 a4 4 0 0 0 0 8 h3"/></svg>`,
  // Keyboard key (kbd) — 枠 + 3 つのキー + 中央の空白キー。
  //
  // ⚠ **描き込まない。** 14px では線と塗りが多いほど潰れて「四角い塊」になる。
  //   旧版は枠いっぱいの空白キーと端に寄った点で、実機では中身が読めなかった
  //   （2026-09-05 の指摘）。**中央に寄せ、余白を残す**ほうがキーボードに見える。
  // ⚠ 枠は外さない。点と線だけにすると、下線付きのメニューに見える（描いて比べた）。
  kbd: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.1" aria-hidden="true">` +
    `<rect x="1" y="3.5" width="12" height="7" rx="1.5"/>` +
    `<rect x="3.2" y="5.6" width="1.6" height="1.6" rx="0.4" fill="currentColor" stroke="none"/>` +
    `<rect x="6.2" y="5.6" width="1.6" height="1.6" rx="0.4" fill="currentColor" stroke="none"/>` +
    `<rect x="9.2" y="5.6" width="1.6" height="1.6" rx="0.4" fill="currentColor" stroke="none"/>` +
    `<rect x="4.2" y="8.4" width="5.6" height="1" rx="0.5" fill="currentColor" stroke="none"/>` +
  `</svg>`,
  // Ruby (ふりがな) — 大きい親文字の上に小さい読みが乗る形そのもの。
  // ⚠ 記号の抽象画（線・点）にしない。「上に小さい字が乗る」形が機能そのものなので、
  //   実例をそのまま描いたほうが一目で分かる（Word の「ルビ」ボタンと同じ考え方）。
  // ⚠ 具体的な文字（「字」に「じ」等）で描かない。小さい方が 5px 前後になり、
  //   画数のある字は潰れて【何が乗っているのか読めない】。A なら形が単純で、
  //   小さくても「大の上に小」の関係だけが残る。
  // 親文字は textLength で横いっぱいに伸ばす（16px の枠で「大 / 小」の差を出すには、
  // 縦だけでなく横幅も効かせないと差が付かない）。
  // ⚠ 上下の間隔をケチらない。A の頂点は尖っているので、近づけると小さい A が
  //   そこへ吸い付いて「Å」に見える（実測。隣が文字色の A なので尚更紛らわしい）。
  ruby: `<svg width="16" height="14" viewBox="0 0 16 14" fill="currentColor" aria-hidden="true">` +
    `<text x="8" y="4" font-size="4.4" text-anchor="middle" font-family="sans-serif" font-weight="700" textLength="4.6" lengthAdjust="spacingAndGlyphs">A</text>` +
    `<text x="8" y="14" font-size="9.5" text-anchor="middle" font-family="sans-serif" font-weight="700" textLength="14" lengthAdjust="spacingAndGlyphs">A</text>` +
  `</svg>`,
  // Eye — Preview tab
  eye: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<path d="M1 8 c2,-4 5,-5 7,-5 s5,1 7,5 c-2,4 -5,5 -7,5 s-5,-1 -7,-5z"/>` +
    `<circle cx="8" cy="8" r="2"/>` +
  `</svg>`,
  // HTML source — document frame containing </>  (distinct from raw <> code icon)
  source: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<rect x="1.5" y="2" width="13" height="12" rx="1.5"/>` +
    `<polyline points="6,6.5 4.2,9 6,11.5"/>` +
    `<polyline points="10,6.5 11.8,9 10,11.5"/>` +
    `<line x1="8.6" y1="5.5" x2="7.4" y2="12.5" opacity="0.7"/>` +
  `</svg>`,
  // 弾けて消える（文字装飾をすべて外す）— 長短の光の筋＋飛び散る粒。
  // ⚠ 筋を均等にすると読み込み中のくるくるに見える。長さを揃えず、粒を散らす
  clearFormat: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true">` +
    `<path d="M7 1v2.6M7 10.6V13M1 7h2.6M10.6 7H13"/>` +
    `<path d="M3.2 3.2l1.1 1.1M9.7 9.7l1.1 1.1M10.8 3.2 9.7 4.3M4.3 9.7l-1.1 1.1" stroke-width="1.1"/>` +
    `<circle cx="12" cy="1.8" r=".6" fill="currentColor" stroke="none"/>` +
    `<circle cx="1.8" cy="12.2" r=".6" fill="currentColor" stroke="none"/>` +
    `<circle cx="12.3" cy="11.6" r=".5" fill="currentColor" stroke="none"/>` +
  `</svg>`,
  // Blockquote — left vertical bar + three horizontal text lines
  quote: _icn(
    `<rect x="0" y="0" width="2" height="14" rx="1"/>` +
    _bar(4, 2,  9) +
    _bar(4, 6,  7) +
    _bar(4, 10, 9)
  ),
  // Callout — speech-bubble-like square with a small mark inside
  callout: _icn(
    `<rect x="0.5" y="0.5" width="13" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.3"/>` +
    `<circle cx="3.5" cy="6" r="1"/>` +
    `<rect x="6" y="5.3" width="6" height="1.4" rx="0.7"/>`
  ),
  // ── clipboard icons (clipControl option) ─────────────────────────────────
  // Copy — front sheet + back sheet outline
  copy: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<rect x="4.5" y="4.5" width="9" height="9" rx="1.5"/>` +
    `<path d="M9.5 1.5 H3 A1.5 1.5 0 0 0 1.5 3 V9.5"/>` +
  `</svg>`,
  // Cut — scissors: two ring handles + crossing blades
  cut: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true">` +
    `<circle cx="3" cy="11" r="2"/>` +
    `<circle cx="11" cy="11" r="2"/>` +
    `<line x1="12" y1="1.5" x2="4.6" y2="9.4"/>` +
    `<line x1="2" y1="1.5" x2="9.4" y2="9.4"/>` +
  `</svg>`,
  // Paste — clipboard: board + top clip + content lines
  paste: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<rect x="2.5" y="2.5" width="9" height="11" rx="1.5"/>` +
    `<rect x="4.8" y="0.8" width="4.4" height="3" rx="0.8"/>` +
    `<line x1="4.8" y1="7.2" x2="9.2" y2="7.2"/>` +
    `<line x1="4.8" y1="10" x2="7.8" y2="10"/>` +
  `</svg>`,
  // Link — 鎖の 2 リング（ツールバーのリンク挿入ボタン）
  link: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">` +
    `<path d="M6.5 9.5 a2.6 2.6 0 0 1 0-3.7l2.1-2.1 a2.6 2.6 0 0 1 3.7 3.7l-1 1"/>` +
    `<path d="M9.5 6.5 a2.6 2.6 0 0 1 0 3.7l-2.1 2.1 a2.6 2.6 0 0 1-3.7-3.7l1-1"/>` +
  `</svg>`,
  // Border — 四角の中に破線 1 本（罫線ボタン / 罫線ポップアップの目印。共有する）
  border: `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">` +
    `<rect x="2" y="2" width="12" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/>` +
    `<line x1="8" y1="2" x2="8" y2="14" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-dasharray="2 2"/>` +
  `</svg>`,
  // Help — 円の中の「？」（タブバー上段、目次ボタンの左。操作ガイドを別タブで開く）
  help: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<circle cx="8" cy="8" r="6.6"/>` +
    `<path d="M6.1 6.1 a1.95 1.95 0 0 1 3.8 .6 c0 1.3-1.9 1.6-1.9 2.9"/>` +
    `<line x1="8" y1="11.7" x2="8" y2="11.8"/>` +
  `</svg>`,
  // Pencil — 編集タブ (閲覧タブ = eye と対になる)
  pencil: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<path d="M11.2 1.8 a1.7 1.7 0 0 1 2.4 2.4 L5 12.8 l-3.2 .9 .9 -3.2 z"/>` +
    `<line x1="10.2" y1="2.8" x2="12.6" y2="5.2"/>` +
  `</svg>`,
  // Trash — lid + can + two slats (リンク削除ボタン)
  trash: `<svg width="12" height="13" viewBox="0 0 11 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<polyline points="0.5,2.5 10.5,2.5"/>` +
    `<path d="M3.5,2.5v-1h4v1"/>` +
    `<path d="M1.5,2.5l.7,8h6.6l.7-8"/>` +
    `<line x1="4" y1="5" x2="4" y2="8.5"/>` +
    `<line x1="7" y1="5" x2="7" y2="8.5"/>` +
  `</svg>`,
}

/** Basic emoji set — face → gesture → symbol → nature → tech → music */
const EMOJI_LIST = [
  '😀','😃','😄','😁','😅','😂','🤣','😊','😇','🙂',
  '😉','😌','😍','🥰','😘','😗','😚','😙','😋','😛',
  '😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🤨','😐',
  '😑','😶','😏','😒','🙄','😬','🤥','😔','😪','😴',
  '😷','🤒','🤕','🤢','🤮','🥵','🥶','😵','😱','😤',
  '😡','🤬','😠','👿','💀','💩','🤡','👹','👺','😈',
  '👍','👎','👏','🙌','🤝','🤜','🤛','✊','👊','🤚',
  '✋','🖐','👋','🤙','💪','☝️','👆','👇','👉','👈',
  '❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔',
  '💯','⭐','🌟','✨','💫','🔥','💧','🌊','🌈','❄️',
  '💻','📱','⌨️','🖥️','🖨️','🖱️','💾','💿','📀','🔋',
  '📷','📸','📹','🎥','📡','☎️','📞','🔍','🔎','💡',
  '🎵','🎶','🎤','🎧','🎸','🎹','🎺','🎻','🥁','🎷',
  '🌸','🌺','🌻','🌹','🍀','🌿','🌱','🌲','🌴','🍁',
  '☀️','🌙','🌤️','☁️','🌧️','⛈️','🌩️','🌨️','🌪️','🌫️',
  '🍕','🍔','🍟','🌮','🍜','🍣','🍱','🍰','🎂','☕',
]

/**
 * Emoji shortcodes (`:smile:` → 😄) — GitHub / Slack 風の入力支援。
 * 入力中に `:word:` を検知すると自動で絵文字に置換される。
 * 必要に応じて自由に追加・編集可能。
 */
/**
 * popm の addButton() に渡されるコマンド名 → ホバー時に表示する日本語ツールチップ。
 * `addButton(label, command, handler)` のとき第 4 引数で個別指定しなくても、
 * ここに登録されていれば自動で title / aria-label に流れる。
 */
const POPM_TITLES = {
  clearFormat:         lz('popmtitles.clearFormat'),
  bold:                lz('popmtitles.bold'),
  italic:              lz('popmtitles.italic'),
  underline:           lz('popmtitles.underline'),
  strikeThrough:       lz('popmtitles.strikeThrough'),
  h1:                  lz('popmtitles.h1'),
  h2:                  lz('popmtitles.h2'),
  h3:                  lz('popmtitles.h3'),
  h4:                  lz('popmtitles.h4'),
  blockquote:          lz('popmtitles.blockquote'),
  kbd:                 lz('popmtitles.kbd'),
  justifyLeft:         lz('popmtitles.justifyLeft'),
  justifyCenter:       lz('popmtitles.justifyCenter'),
  justifyRight:        lz('popmtitles.justifyRight'),
  justifyFull:         lz('popmtitles.justifyFull'),
  insertUnorderedList: lz('popmtitles.insertUnorderedList'),
  insertOrderedList:   lz('popmtitles.insertOrderedList'),
  clipCopy:            lz('popmtitles.clipCopy'),
  clipCut:             lz('popmtitles.clipCut'),
  clipPaste:           lz('popmtitles.clipPaste'),
}

const EMOJI_SHORTCODES = {
  ':smile:': '😊', ':laugh:': '😂', ':wink:': '😉', ':heart_eyes:': '😍',
  ':kiss:': '😘', ':thinking:': '🤔', ':cool:': '😎', ':sob:': '😭',
  ':angry:': '😠', ':rage:': '😡', ':confused:': '😕', ':eyes:': '👀',
  ':sleepy:': '😴', ':sick:': '🤒', ':sweat:': '😅', ':party:': '🥳',
  ':heart:': '❤️', ':broken_heart:': '💔', ':sparkles:': '✨', ':fire:': '🔥',
  ':star:': '⭐', ':100:': '💯', ':+1:': '👍', ':-1:': '👎',
  ':ok:': '👌', ':clap:': '👏', ':muscle:': '💪', ':pray:': '🙏',
  ':rocket:': '🚀', ':tada:': '🎉', ':warning:': '⚠️', ':white_check_mark:': '✅',
  ':check:': '✅', ':x:': '❌', ':no:': '🚫', ':bulb:': '💡',
  ':bug:': '🐛', ':wrench:': '🔧', ':hammer:': '🔨', ':lock:': '🔒',
  ':unlock:': '🔓', ':key:': '🔑', ':computer:': '💻', ':phone:': '📱',
  ':bell:': '🔔', ':mute:': '🔕', ':mag:': '🔍', ':link:': '🔗',
  ':paperclip:': '📎', ':books:': '📚', ':book:': '📖', ':memo:': '📝',
  ':calendar:': '📅', ':clock:': '🕐', ':sun:': '☀️', ':moon:': '🌙',
  ':rain:': '🌧️', ':snow:': '❄️', ':rainbow:': '🌈', ':cherry_blossom:': '🌸',
  ':rose:': '🌹', ':rabbit:': '🐰', ':cat:': '🐱', ':dog:': '🐶',
  ':bear:': '🐻', ':panda:': '🐼', ':coffee:': '☕', ':beer:': '🍺',
  ':cake:': '🍰', ':sushi:': '🍣', ':pizza:': '🍕', ':apple:': '🍎',
}

// ═══════════════════════════════════════════════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Create an element with optional className, innerHTML, and attributes.
 * @param {string} tag
 * @param {{ className?: string, html?: string, attrs?: Record<string,string> }} [opts]
 * @returns {HTMLElement}
 */
export function createElement(tag, opts = {}) {
  const el = document.createElement(tag)
  if (opts.className) el.className = opts.className
  if (opts.html !== undefined) el.innerHTML = opts.html
  if (opts.attrs) {
    for (const [k, v] of Object.entries(opts.attrs)) el.setAttribute(k, v)
  }
  return el
}

/**
 * Execute a document formatting command on the current selection.
 * @param {string} command
 * @param {string|null} [value]
 */
export function execFormat(command, value = null) {
  document.execCommand(command, false, value)
}

/**
 * Check whether a formatting command is currently active for the selection.
 * @param {string} command
 * @returns {boolean}
 */
export function queryFormat(command) {
  return document.queryCommandState(command)
}

/** @returns {Selection|null} */
export function getSelection() {
  return window.getSelection ? window.getSelection() : null
}

/** @returns {boolean} true when a non-collapsed, non-empty selection exists */
export function hasSelection() {
  const sel = getSelection()
  return !!(sel && !sel.isCollapsed && sel.toString().length > 0)
}

/** @returns {DOMRect|null} */
export function getSelectionRect() {
  const sel = getSelection()
  if (!sel || sel.rangeCount === 0) return null
  return sel.getRangeAt(0).getBoundingClientRect()
}

// IME 変換中のキー入力か —— 判定は ime.js(管理画面など、エディタの外の入力欄も同じものを使う)
export { isImeComposing }
export { applyChapterFrame, isChapterFrame }

/** Simple debounce helper */
function debounce(fn, ms) {
  let t
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms) }
}

/**
 * Fixed ポップアップが使ってよい viewport 下端の Y 座標を返す。
 * 画面下部に浮いている mmenu（モーダルメニュー）があるときはその上端 - GAP を
 * 下限とし、ポップアップが mmenu に重なってボタンが押せなくなるのを防ぐ。
 * mmenu が非表示（modalMenu:false で DOM 外）やホストスロット組込み
 * （--slotted、fixed でない）のときは通常の viewport 下端を返す。
 * @param {HTMLElement|null|undefined} mmenuEl - KuroEditor#mmenu
 * @param {number} [margin=4] - viewport 下端との余白
 * @returns {number}
 */
export function popupBottomLimit(mmenuEl, margin = 4) {
  const vpBottom = window.innerHeight - margin
  if (mmenuEl?.isConnected) {
    const r = mmenuEl.getBoundingClientRect()
    if (r.height > 0) {
      // A floating (body-fixed) mmenu is always a bottom overlay. A slotted
      // mmenu lives in the host's own layout, so it is only an obstacle when
      // the host anchored its bar to the viewport BOTTOM (e.g. KuroCMS's fixed
      // .articleBottomBar). A top-slotted toolbar sits high up and must NOT
      // clamp popups. Decide by where the bar actually is: its vertical centre
      // below the viewport midpoint ⇒ it is a bottom bar to dodge.
      const floating = !mmenuEl.classList.contains('kuro-mmenu--slotted')
      const atBottom = floating || (r.top + r.bottom) / 2 > window.innerHeight / 2
      if (atBottom) return Math.min(vpBottom, r.top - 6)
    }
  }
  return vpBottom
}

/**
 * OS のテキスト選択ツールバーが「選択範囲の上」に占有する帯の高さ(px)。
 *
 * Android の floating toolbar(コピー/貼り付け/翻訳…)も、iOS の編集メニュー
 * (コピー/調べる/…)も、**選択のすぐ上**に描画される。選択の上に出す
 * ポップアップ(popm)は、その分さらに上へ逃がさないと重なって押せない。
 *
 * ⚠ **iOS を 0 にしない**(2026-09-02 に実機で修正)。かつては「iOS の編集
 *   メニューは選択の下に出る」として 0 にしていたが、iOS 16 で編集メニューが
 *   吹き出し型になってから**選択の上**に出るのが既定で、装飾ポップアップと
 *   正面から重なっていた。下に出るのは上に入りきらないときだけである。
 *
 * 高さは Android 48dp / iOS 44pt のツールバー + 吹き出しの尖りとマージンの
 * 実測近似。デスクトップは OS のメニューが出ないので 0 のまま。
 * @param {string} [ua=navigator.userAgent]
 * @returns {number}
 */
export function nativeSelectionBarClearance(ua = navigator.userAgent) {
  if (/Android/i.test(ua)) return 64
  // iPadOS 13+ の Safari は Macintosh を名乗るので、タッチの有無も見る。
  const iOS = /iPhone|iPad|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
  return iOS ? 58 : 0
}

// ═══════════════════════════════════════════════════════════════════════════════
// LINK PROCESSING
// ═══════════════════════════════════════════════════════════════════════════════



/** Image-size presets shown in the ImageMenu toolbar. */
const IMAGE_SIZE_OPTIONS = ['25%', '33%', '50%', '60%', '75%', '100%']









/**
 * Convert rendered kuro link elements back to [[...]] raw syntax (for source mode).
 * Operates on an HTML string via a temporary DOM node.
 * @param {string} html
 * @returns {string}
 */
export function unrenderSpecialLinks(html) {
  const div = document.createElement('div')
  div.innerHTML = html
  // Attributes are URI-encoded to avoid bracket conflicts — decode when restoring.
  // ⚠ 戻すトークンは【HTML の綴り】（renderSpecialLinks が HTML の文字から取った）。
  //   文字として入れると `&amp;` がもう一度逃がされ、保存のたびに
  //   `&amp;amp;amp;…` と増えていた（v2.44.0 で修正）。HTML として入れる。
  const asHtml = (raw) => {
    const t = document.createElement('template')
    t.innerHTML = raw
    return t.content
  }
  div.querySelectorAll('[data-kuro-card]').forEach(el =>
    el.replaceWith(asHtml(decodeURIComponent(el.getAttribute('data-kuro-card')))))
  div.querySelectorAll('[data-kuro-wiki]').forEach(el =>
    el.replaceWith(asHtml(decodeURIComponent(el.getAttribute('data-kuro-wiki')))))
  div.querySelectorAll('[data-kuro-link]').forEach(el =>
    el.replaceWith(asHtml(decodeURIComponent(el.getAttribute('data-kuro-link')))))
  // Media elements (img / video) inserted via mid or direct URL
  div.querySelectorAll('[data-kuro-media]').forEach(el =>
    el.replaceWith(asHtml(`[[${decodeURIComponent(el.getAttribute('data-kuro-media'))}]]`)))
  return div.innerHTML
}

/**
 * Read the editable parts of a rendered link for the LinkEditPopup.
 * For kuro links the url is the RAW slug from the [[...]] notation (what the
 * user typed), not the resolved href.
 * @param {HTMLAnchorElement} a
 * @returns {{ text: string, url: string, button?: boolean }}
 */
export function readLinkParts(a) {
  const wiki = a.getAttribute('data-kuro-wiki')
  if (wiki) {
    // ボタン [[button:行き先|表示]] / [[button:行き先]]。url は頭を外した行き先、button: true
    const b = decodeURIComponent(wiki).match(/^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/)
    const target = b ? parseButtonSlug(b[1]) : null
    if (b && target !== null) return { text: b[2] || target, url: target, button: true }
    // Label may be empty — [[slug|]] is the URL card form, read as text: ''
    const m = decodeURIComponent(wiki).match(/^\[\[([^\]|]+)\|([^\]]*)\]\]$/)
    if (m) return { text: m[2], url: m[1] }
  }
  const link = a.getAttribute('data-kuro-link')
  if (link) {
    const m = decodeURIComponent(link).match(/^\[\[([^\]]+)\]\]$/)
    if (m) return { text: a.textContent, url: m[1] }
  }
  return { text: a.textContent, url: a.getAttribute('href') ?? '' }
}

/**
 * Write text + url back into a rendered link, keeping the data-kuro-* notation
 * attributes consistent so source mode still round-trips.
 * kuro links: text === url → [[url]] hyper form, otherwise [[url|text]] wiki form,
 * empty text → [[url|]] URL card form (the element is restyled in place so a
 * LinkEditPopup that holds this <a> keeps working across the conversion).
 * Plain <a> (no data-kuro-*) stays plain — href is set verbatim, text required.
 * @param {HTMLAnchorElement} a
 * @param {string} text
 * @param {string} url
 * @param {(slug: string) => string} [resolver]
 * @param {boolean} [button] ボタン [[button:url|text]] にする(既定は今の形を保つ)
 * @returns {boolean} true when applied (false = rejected, link untouched)
 */
export function writeLinkParts(a, text, url, resolver = defaultResolver, button = a.classList.contains('kuro-button')) {
  if (!url) return false
  // javascript: などの押すと動く URL は書き込まない(2026-10-11・kuro-links の isSafeUrl)。
  if (!isSafeUrl(url) || !isSafeUrl(resolver(url))) return false
  const isKuro = a.hasAttribute('data-kuro-wiki') || a.hasAttribute('data-kuro-link')
  if (!isKuro) {
    if (!text) return false
    a.setAttribute('href', url)
    if (a.textContent !== text) a.textContent = text
    return true
  }
  // Notation guard: "]"/"|" in the slug or "]" in the label would break [[...]]
  if (/[\]|]/.test(url) || text.includes(']')) return false
  if (button) {
    // ボタン(#spec-button)。表示テキストが空・行き先と同じなら [[button:行き先]]。URL カードにはしない
    if (a.classList.contains('kuro-url-card')) {
      a.classList.remove('kuro-url-card', 'kuro-url-card--rich', 'kuro-url-card--error')
      a.removeAttribute('contenteditable')
      a.removeAttribute('data-meta-state')
      a.textContent = ''
    }
    const label = text || url
    a.setAttribute('data-kuro-wiki', encodeURIComponent(label === url ? `[[${BUTTON_PREFIX}${url}]]` : `[[${BUTTON_PREFIX}${url}|${label}]]`))
    a.removeAttribute('data-kuro-link')
    a.classList.add('kuro-button')
    a.setAttribute('href', resolver(url))
    if (url.startsWith('http')) {
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener')
    } else {
      a.removeAttribute('target')
      a.removeAttribute('rel')
    }
    if (a.textContent !== label) a.textContent = label
    return true
  }
  a.classList.remove('kuro-button')
  if (!text) {
    // 表題を空にする = [[url|]] → URL カード化（Dropbox Paper 方式）
    a.setAttribute('data-kuro-wiki', encodeURIComponent(`[[${url}|]]`))
    a.removeAttribute('data-kuro-link')
    a.setAttribute('href', resolver(url))
    a.classList.add('kuro-url-card')
    // 見た目の状態は【前の URL に対する取得結果】なので、URL を書き換えたら
    // 必ず両方落とす。--error を残すと「読込みエラー」の淡色 (opacity .6) が
    // 貼り付いたままになり、正しい URL に直して豪華表示に戻っても暗いカードが
    // 残る（実際に発生）。data-meta-state も消して再取得の対象へ戻す。
    a.classList.remove('kuro-url-card--rich', 'kuro-url-card--error')
    a.removeAttribute('data-meta-state')  // 再度メタ取得の対象にする（往復時）
    a.setAttribute('contenteditable', 'false')
    if (url.startsWith('http')) {
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener')
    } else {
      a.removeAttribute('target')
      a.removeAttribute('rel')
    }
    a.innerHTML = _urlCardInner(url, a.getAttribute('href'))
    return true
  }
  // カードに表題が入った → カードの内部 DOM を捨てて通常のテキストリンクへ戻す
  if (a.classList.contains('kuro-url-card')) {
    a.classList.remove('kuro-url-card', 'kuro-url-card--rich', 'kuro-url-card--error')
    a.removeAttribute('contenteditable')
    a.removeAttribute('data-meta-state')
    a.textContent = ''
  }
  if (text === url) {
    a.setAttribute('data-kuro-link', encodeURIComponent(`[[${url}]]`))
    a.removeAttribute('data-kuro-wiki')
  } else {
    a.setAttribute('data-kuro-wiki', encodeURIComponent(`[[${url}|${text}]]`))
    a.removeAttribute('data-kuro-link')
  }
  a.setAttribute('href', resolver(url))
  // Only touch children when the text really changed — keeps inline markup
  // inside the link intact while the user is editing just the URL.
  if (a.textContent !== text) a.textContent = text
  return true
}

/**
 * Normalize plain pasted `<a href>` anchors into kuro link notation, in place.
 * The rendered element gets the data-kuro-* attribute, so the save path
 * (unrenderSpecialLinks) stores it as a `[[...]]` token — the same split as
 * writeLinkParts: text === url → `[[url]]` hyper form, otherwise
 * `[[url|text]]` wiki form.
 *
 * Anchors stay PLAIN (untouched) when the notation cannot represent them:
 *   - non-http(s) href (mailto:, tel:, #fragment, relative paths)
 *   - element children inside the link (bold/img — labels are plain text only)
 *   - empty text (likely markup remnants; not turned into URL cards)
 *   - `]` or `|` in the url, or `]` in the text (would break `[[...]]`)
 *   - already-kuro anchors (data-kuro-wiki / data-kuro-link / data-kuro-card)
 * Converted anchors are stripped down to href + notation attribute — class /
 * style / target / rel from the source page are paste noise for a kuro link
 * (the canvas restyles it, and unrender discards the element anyway).
 *
 * @param {HTMLElement} root - container holding the pasted fragment
 * @param {(slug: string) => string} [resolver]
 */
export function normalizePastedLinks(root, resolver = defaultResolver) {
  for (const a of root.querySelectorAll('a[href]')) {
    if (
      a.hasAttribute('data-kuro-wiki') ||
      a.hasAttribute('data-kuro-link') ||
      a.hasAttribute('data-kuro-card')
    ) continue
    const url = a.getAttribute('href') ?? ''
    if (!/^https?:\/\//i.test(url)) continue
    if (a.children.length > 0) continue
    const text = (a.textContent ?? '').trim()
    if (!text) continue
    if (/[\]|]/.test(url) || text.includes(']')) continue
    if (text === url) {
      a.setAttribute('data-kuro-link', encodeURIComponent(`[[${url}]]`))
    } else {
      a.setAttribute('data-kuro-wiki', encodeURIComponent(`[[${url}|${text}]]`))
    }
    const keep = new Set(['href', 'data-kuro-wiki', 'data-kuro-link'])
    for (const attr of [...a.attributes]) {
      if (!keep.has(attr.name)) a.removeAttribute(attr.name)
    }
    if (a.textContent !== text) a.textContent = text
    a.setAttribute('href', resolver(url))
  }
}

/**
 * Find the editable <a> a collapsed caret is "on": inside it, or immediately
 * before / after it. Card links and media open-links are excluded.
 * @param {Range} range - caret range (must be collapsed)
 * @param {HTMLElement} root - containment boundary (the wysiwyg)
 * @returns {HTMLAnchorElement|null}
 */
export function linkAtCaret(range, root) {
  if (!range.collapsed) return null
  const node   = range.startContainer
  const offset = range.startOffset
  if (!root.contains(node)) return null

  const editable = (a) => a
    && !a.classList.contains('kuro-card-link')
    && !a.classList.contains('kuro-media-open-link')
    ? a : null
  const asLink = (n) =>
    (n?.nodeType === Node.ELEMENT_NODE && n.tagName === 'A') ? editable(n) : null

  // キャレットがリンクの【左端 / 右端】にあるときだけリンクとみなす（内部は対象外）。
  //
  // ここでいう「端」は【見た目の位置】であって DOM 上の隣接ではない。
  // ブラウザはリンクのすぐ右をクリックすると、キャレットを <a> の外ではなく
  // 【内側テキストの末尾】に置く（左も同様に内側の先頭）。DOM の隣接だけを見ると
  // 「リンクの右にキャレットがあるのにポップアップが出ない」ことになる。
  const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node
  const inside = el?.closest?.('a')
  if (inside && root.contains(inside)) {
    const edge = edgeOfNode(inside, node, offset)
    if (!edge) return null                       // リンク文字列の途中 → 出さない
    if (edge === 'start') {
      // リンクが 2 つ隣接していて、その境目にキャレットがある場合、ブラウザは
      // 「後ろのリンクの内側先頭」に置くことがある。ユーザーから見れば
      // キャレットの【前】にあるリンクが対象なので、そちらを優先する。
      const before = asLink(inside.previousSibling)
      if (before) return before
    }
    return editable(inside)
  }

  // <a> の外側にキャレットがある場合は、DOM 上で直前 / 直後のノードを見る
  let prev = null
  let next = null
  if (node.nodeType === Node.TEXT_NODE) {
    if (offset === 0) prev = node.previousSibling
    if (offset === node.textContent.length) next = node.nextSibling
  } else {
    prev = node.childNodes[offset - 1] ?? null
    next = node.childNodes[offset] ?? null
  }
  return asLink(prev) ?? asLink(next)
}

/**
 * キャレット (node, offset) が要素の内容の【先頭 / 末尾】どちらの端にあるか。
 * 中身が入れ子（<a><b>text</b></a> など）でも効くよう、テキスト量で判定する。
 * @param {HTMLElement} el
 * @param {Node} node
 * @param {number} offset
 * @returns {'start'|'end'|null} 途中なら null
 */
export function edgeOfNode(el, node, offset) {
  try {
    const head = document.createRange()
    head.selectNodeContents(el)
    head.setEnd(node, offset)
    if (head.toString().length === 0) return 'start'       // 先頭（＝見た目の左端）

    const tail = document.createRange()
    tail.selectNodeContents(el)
    tail.setStart(node, offset)
    if (tail.toString().length === 0) return 'end'         // 末尾（＝見た目の右端）
    return null
  } catch {
    return null
  }
}

// stripBlockIds / stripInternalIds / isValidBid / splitTopLevelBlocks /
// mergeBlocks / parseBlocks / normalizeBlockIds / resolveConflictsAsDuplicates /
// reconcileOrder は DOM 非依存の共有モジュール ./blocks.js に集約し、editor.js
// 冒頭で import → 末尾で再 export する（後方互換）。エディタ内部も同じ実装を使う。

/**
 * Format raw HTML for human-readable display in the source editor (DOM-based,
 * editor-only). Block-level elements go on their own lines with two-space
 * indent; <pre> content is never reformatted. Output is display-only.
 * @param {string} html
 * @returns {string}
 */
export function prettifyHTML(html) {
  const div = document.createElement('div')
  div.innerHTML = html
  const lines = []
  _fmtChildren(div, 0, lines)
  return lines.join('\n').trim()
}

/** Block-level HTML elements — children are indented on their own lines. */
const _BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'dd', 'details', 'dialog',
  'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure',
  'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hgroup', 'hr', 'li', 'main', 'nav', 'ol',
  'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'tr', 'ul',
])

function _fmtChildren(parent, depth, lines) {
  for (const node of parent.childNodes) _fmtNode(node, depth, lines)
}

function _fmtNode(node, depth, lines) {
  const pad = '  '.repeat(depth)

  // Text node — skip whitespace-only, output meaningful content as-is
  if (node.nodeType === Node.TEXT_NODE) {
    const t = node.textContent.trim()
    if (t) lines.push(pad + t)
    return
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return

  const tag      = node.tagName.toLowerCase()
  const isBlock  = _BLOCK_TAGS.has(tag)
  const attrStr  = Array.from(node.attributes).map(a => `${a.name}="${a.value}"`).join(' ')
  const open     = attrStr ? `<${tag} ${attrStr}>` : `<${tag}>`
  const close    = `</${tag}>`

  // Void elements (no closing tag)
  if (tag === 'br' || tag === 'hr' || tag === 'img' || tag === 'input') {
    lines.push(pad + open)
    return
  }

  // <pre>: preserve inner content verbatim (code blocks, indentation matters)
  if (tag === 'pre') {
    lines.push(pad + open + node.innerHTML + close)
    return
  }

  // Check if any direct child is block-level
  const hasBlockChild = [...node.childNodes].some(
    c => c.nodeType === Node.ELEMENT_NODE && _BLOCK_TAGS.has(c.tagName.toLowerCase())
  )

  if (isBlock && hasBlockChild) {
    // Block container: open, indented children, close on their own lines
    lines.push(pad + open)
    _fmtChildren(node, depth + 1, lines)
    lines.push(pad + close)
  } else if (isBlock) {
    // Block leaf (p, h1–h6, li, td, …): inline content on one line
    const inner = node.innerHTML.trim()
    lines.push(pad + (inner ? `${open}${inner}${close}` : `${open}${close}`))
  } else {
    // Inline element (a, strong, em, span, …): inline
    lines.push(pad + `${open}${node.innerHTML.trim()}${close}`)
  }
}




/**
 * Apply size/align styles + classes to a <figure.kuro-media-wrap> element.
 * @param {HTMLElement} figure
 * @param {string|null} size
 * @param {string|null} align
 */
function applyMediaLayout(figure, size, align) {
  // Width — 100% or null = reset (let max-w-full on inner img govern)
  figure.style.width = (size && size !== '100%') ? size : ''
  // Alignment classes
  figure.classList.remove('kuro-media-wrap--left', 'kuro-media-wrap--right', 'kuro-media-wrap--center')
  if (align) figure.classList.add(`kuro-media-wrap--${align}`)
}

// ═══════════════════════════════════════════════════════════════════════════════
// TABLE HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Generate an HTML table string with contenteditable cells.
 * @param {number} [rows=2]
 * @param {number} [cols=2]
 * @returns {string}
 */
export function createTableHtml(rows = 2, cols = 2) {
  // ヘッダー行 (<th> / <thead>) の概念は廃止。全セル <td> で統一する。
  // <th> 固有の background-color が inline スタイルの解除をマスクする問題と、
  // <thead>/<tbody> の境界が縦方向の rowspan を妨げる問題を同時に解消する。
  const tdRow   = Array.from({ length: cols }, () => '<td contenteditable="true"><br></td>').join('')
  const allRows = Array.from({ length: rows }, () => `<tr>${tdRow}</tr>`).join('')
  return `<table class="kuro-table"><tbody>${allRows}</tbody></table>`
}

/**
 * Pick a readable text color (dark or white) for the given background color.
 *
 * セル背景色はインライン style として本文 HTML に焼き込まれるが、文字色を
 * テーマ任せにすると「ダークな編集画面では読める／ライトな公開ページでは
 * 背景と同化して読めない」という WYSIWYG 破綻が起きる（kuro.boo 本番で実際に
 * 発生）。背景を焼き込むときは、必ずコントラストの付く文字色をペアで焼き込む。
 *
 * @param {string} cssColor #rgb / #rrggbb / rgb() / rgba()
 * @returns {string} '#111827' | '#ffffff' | ''（解析不能・ほぼ透明 = 文字色は継承のまま）
 */
export function contrastTextColor(cssColor) {
  const c = String(cssColor || '').trim()
  let r, g, b, a = 1
  let m = c.match(/^#([0-9a-f]{3})$/i)
  if (m) {
    r = parseInt(m[1][0] + m[1][0], 16)
    g = parseInt(m[1][1] + m[1][1], 16)
    b = parseInt(m[1][2] + m[1][2], 16)
  } else if ((m = c.match(/^#([0-9a-f]{6})$/i))) {
    r = parseInt(m[1].slice(0, 2), 16)
    g = parseInt(m[1].slice(2, 4), 16)
    b = parseInt(m[1].slice(4, 6), 16)
  } else if ((m = c.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i))) {
    r = Number(m[1]); g = Number(m[2]); b = Number(m[3])
    if (m[4] !== undefined) a = Number(m[4])
  } else {
    return ''
  }
  if (!(r <= 255 && g <= 255 && b <= 255)) return ''
  if (a < 0.5) return ''  // ほぼ透明な背景 → 下地が支配的なので文字色は継承のまま
  // YIQ 輝度 (0-255)。128 を境に暗背景=白文字 / 明背景=濃色文字。
  const yiq = (r * 299 + g * 587 + b * 114) / 1000
  return yiq >= 128 ? '#111827' : '#ffffff'
}

/**
 * Walk up the DOM from `node` to find the nearest td/th ancestor.
 * @param {Node} node
 * @returns {HTMLTableCellElement|null}
 */
export function findCell(node) {
  let el = node instanceof Element ? node : node.parentElement
  while (el) {
    if (el.tagName === 'TD' || el.tagName === 'TH') return el
    el = el.parentElement
  }
  return null
}

/** 文字の装飾として外せるタグ（装飾を消すボタン）。リンク・ルビは文字の内容なので入れない。 */
const INLINE_FORMAT_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'INS', 'S', 'STRIKE', 'DEL', 'FONT',
  'KBD', 'CODE', 'MARK', 'SMALL', 'BIG', 'SUB', 'SUP', 'TT', 'SAMP', 'VAR'])

/**
 * 装飾を消すボタンで外す要素か。<span> は style だけを持つもの（色・大きさ・書体）に限る —
 * クラスや data-* を持つ <span> はエディタの部品や機能の記法かもしれない。
 * <pre> の中の <code> はコードブロックの本体なので外さない。
 */
export function isInlineFormatEl(el) {
  if (el.tagName === 'SPAN') return [...el.attributes].every((a) => a.name === 'style')
  if (el.tagName === 'CODE' && el.closest('pre')) return false
  return INLINE_FORMAT_TAGS.has(el.tagName)
}

/**
 * セルの colspan / rowspan。**正の整数でなければ 1**（v2.43.1〜）。
 *
 * 外から貼った表には `colspan="undefined"` のような壊れた値が付いてくる
 * （Google の AI の回答のコピーで実際に来た）。parseInt は NaN を返し、論理グリッドが
 * 1 列も作れず、列幅のドラッグも結合も効かない表になった。ブラウザの描画も
 * 正の整数でない値は 1 として扱うので、それに揃える。
 * @param {Element|null|undefined} cell
 * @param {'colspan'|'rowspan'} name
 */
export function cellSpan(cell, name) {
  const n = Number(cell?.getAttribute?.(name))
  return Number.isInteger(n) && n >= 1 ? n : 1
}

/**
 * Build a logical row/column map of a <table>, resolving rowspan/colspan.
 *
 * A cell's DOM position (`cellIndex`, `nextElementSibling`) only matches its
 * *visual* column when no earlier column in that row is covered by a
 * rowspan from an earlier row — once any rowspan exists anywhere to the
 * left, every row after it has fewer physical <td> than visual columns, so
 * `cellIndex`/`row.cells[n]` silently point at the wrong cell. This walks
 * the table once and returns the grid needed to reason in *logical*
 * (row, col) coordinates instead.
 *
 * @param {HTMLTableElement} table
 * @returns {{
 *   rows: HTMLTableRowElement[],
 *   grid: (HTMLTableCellElement|undefined)[][],  // grid[row][col] — same
 *     cell repeated across every slot its rowspan/colspan covers
 *   pos: Map<HTMLTableCellElement, {row: number, col: number}>  // each
 *     cell's own top-left logical position
 * }}
 */
export function buildTableGrid(table) {
  const rows = Array.from(table.querySelectorAll('tr'))
  const grid = rows.map(() => [])
  const pos  = new Map()
  for (let r = 0; r < rows.length; r++) {
    let c = 0
    for (const cell of Array.from(rows[r].cells)) {
      while (grid[r][c]) c++   // skip slots already covered by a rowspan from above
      const rs = cellSpan(cell, 'rowspan')
      const cs = cellSpan(cell, 'colspan')
      pos.set(cell, { row: r, col: c })
      for (let dr = 0; dr < rs; dr++) {
        for (let dc = 0; dc < cs; dc++) {
          if (grid[r + dr]) grid[r + dr][c + dc] = cell
        }
      }
      c += cs
    }
  }
  return { rows, grid, pos }
}

// ═══════════════════════════════════════════════════════════════════════════════
// COLOR PICKER — shared color-selection UI used everywhere a color is chosen
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Reusable color picker.
 *
 * Behaviour callbacks are passed via constructor options.
 *
 * Lifecycle (each interaction):
 *   1. native picker mousedown OR swatch mousedown
 *      → e.preventDefault()
 *      → onBeforePick()      ← caller does focus / range bookkeeping
 *   2. swatch click resolves a color OR native picker's `input` event fires
 *      → onBeforePick() (again, in case `input` runs after focus drift)
 *      → onPick(color)
 *
 * Clear (×) swatch:
 *   → onBeforePick()
 *   → onClear()
 *
 * @example
 *   const picker = new ColorPicker({
 *     onBeforePick: () => popm.restoreRange(),
 *     onPick:       (c) => editor._applyColor(c),
 *     onClear:      () => editor._clearColor(),
 *   })
 *   container.appendChild(picker.el)
 */
export class ColorPicker {
  /**
   * @param {{
   *   allowClear?:   boolean,
   *   showCustom?:   boolean,
   *   onBeforePick?: () => void,
   *   onPick:        (color: string) => void,
   *   onClear?:      () => void,
   * }} opts
   */
  constructor(opts) {
    this.opts = opts
    this.el   = createElement('div', { className: 'kuro-color-picker' })
    this._customRow = null
    this._addInput  = null
    this._build()
  }

  _build() {
    const { allowClear = true, showCustom = true } = this.opts

    // ── Header: [× 色削除] ──────────────── [＋ カラー追加] ──────────────
    const header = createElement('div', { className: 'kuro-color-picker__header' })

    if (allowClear) {
      const clearBtn = createElement('button', {
        className: 'kuro-color-swatch',
        html: '×',
        attrs: {
          type: 'button', title: tr('colorPicker.title'), 'aria-label': tr('colorPicker.title'),
          style: 'background:repeating-conic-gradient(#555 0% 25%,#333 0% 50%) 0/8px 8px;font-size:13px;line-height:1.25rem;color:#ef4444;font-weight:700',
        },
      })
      clearBtn.addEventListener('mousedown', (e) => {
        e.preventDefault(); this.opts.onBeforePick?.(); this.opts.onClear?.()
      })
      header.appendChild(clearBtn)
    }

    if (showCustom) {
      this._addInput = createElement('input', {
        className: 'kuro-color-add-input',
        attrs: { type: 'color', value: '#ffffff', 'aria-hidden': 'true', tabindex: '-1' },
      })
      this._addInput.addEventListener('mousedown', () => this.opts.onBeforePick?.())
      this._addInput.addEventListener('input', (e) => {
        const color = e.target.value
        this.opts.onBeforePick?.()
        const saved = ColorPicker._loadCustomColors()
        if (!saved.includes(color)) {
          ColorPicker._saveCustomColors([color, ...saved].slice(0, CUSTOM_COLOR_MAX))
          this._rebuildCustomRow()
        }
        this.opts.onPick(color)
      })
      const addBtn = createElement('button', {
        className: 'kuro-color-add-btn',
        html: tr('colorPicker.html'),
        attrs: { type: 'button', title: tr('colorPicker.title2') },
      })
      addBtn.addEventListener('mousedown', (e) => { e.preventDefault(); this.opts.onBeforePick?.() })
      addBtn.addEventListener('click', () => this._addInput.click())
      header.appendChild(addBtn)
      this.el.appendChild(this._addInput)
    }
    this.el.appendChild(header)

    // ── Groups: 5 × (3 cols × 3 rows), flex-wrap for narrow viewports ─────
    const groupsRow = createElement('div', { className: 'kuro-color-picker__groups' })
    for (const group of COLOR_GROUPS) {
      const groupEl = createElement('div', {
        className: 'kuro-color-group',
        attrs: { title: group.name },
      })
      for (const color of group.colors) groupEl.appendChild(this._makeSwatch(color))
      groupsRow.appendChild(groupEl)
    }
    this.el.appendChild(groupsRow)

    // ── Custom row: 20 slots (filled or empty-bordered) ───────────────────
    if (showCustom) {
      this._customRow = createElement('div', { className: 'kuro-color-picker__custom' })
      this.el.appendChild(this._customRow)
      this._rebuildCustomRow()
    }
  }

  _rebuildCustomRow() {
    if (!this._customRow) return
    const saved = ColorPicker._loadCustomColors()
    this._customRow.innerHTML = ''
    // CUSTOM_BLOCKS 個 × 9 スロット。プリセットと同じ 3×3 のブロック単位で並べ、
    // 幅が足りなければブロック単位で折り返す（スマホでは行数が増える）。
    for (let b = 0; b < CUSTOM_COLOR_BLOCKS; b++) {
      const group = createElement('div', { className: 'kuro-color-group' })
      for (let s = 0; s < 9; s++) {
        const idx = b * 9 + s
        group.appendChild(
          idx < saved.length
            ? this._makeSwatch(saved[idx])
            : createElement('div', { className: 'kuro-color-slot--empty', attrs: { 'aria-hidden': 'true' } })
        )
      }
      this._customRow.appendChild(group)
    }
  }

  _makeSwatch(color) {
    const sw = createElement('button', {
      className: 'kuro-color-swatch',
      attrs: { type: 'button', style: `background-color:${color}`, title: color, 'aria-label': color },
    })
    sw.addEventListener('mousedown', (e) => {
      e.preventDefault(); this.opts.onBeforePick?.(); this.opts.onPick(color)
    })
    return sw
  }

  static _loadCustomColors() {
    try {
      const s = localStorage.getItem('kuro-custom-colors')
      return s ? JSON.parse(s).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, CUSTOM_COLOR_MAX) : []
    } catch { return [] }
  }

  static _saveCustomColors(colors) {
    try { localStorage.setItem('kuro-custom-colors', JSON.stringify(colors)) } catch {}
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// POPUP MENU (popm) — shown above/below selection
// ═══════════════════════════════════════════════════════════════════════════════

export class PopupMenu {
  /**
   * @param {HTMLElement} container     - element to append this popup into
   * @param {HTMLElement} [constraintEl] - element whose bounds constrain horizontal position
   */
  constructor(container, constraintEl = null) {
    this.container      = container
    this.constraintEl   = constraintEl   // edit pane — keeps popm inside its horizontal bounds
    this._editor        = null   // set by KuroEditor — mmenu 回避の位置決めに使う
    this._commands      = []
    this._clearColorFn  = null   // set by KuroEditor via setClearColorFn()
    this._applyColorFn  = null   // set by KuroEditor via setApplyColorFn()
    this._activeRange   = null   // range saved at show() time; all sub-panel ops use this
    this._activeULNode  = null   // <ul> element under cursor (set by _updateULStyleLabel)
    this._activeOLNode  = null   // <ol> element under cursor (set by _updateListStyleLabel)

    // Root element (position: fixed in CSS)
    this.el = createElement('div', {
      className: 'kuro-popm',
      attrs: { role: 'toolbar', 'aria-label': tr('popupMenu.ariaLabel') },
    })

    // Main button row
    this._mainRow = createElement('div', { className: 'kuro-popm__main' })
    // つまみ（左端）— 選択の上に重なったときに、選択を消さずどけられるように。
    // ⚠ popm だけは「目印アイコン」を置かない（他の浮遊メニューとは揃わない）。
    //   popm の目印は文字装飾なので必然的に「A」になるが、この列には文字色（A＋赤い
    //   下線）・ルビ（大小の A）と A のボタンが並ぶため、押せない目印の A が
    //   【もう一つの機能ボタン】に見える。統一感より誤解を招かないことを優先する。
    //   その分つまみを広くして（--wide）、取っ手として掴める大きさを保つ。
    this._mainRow.appendChild(bindFloaterDrag(
      this.el, makeDragGrip(tr('popupMenu.makeDragGrip'), 'kuro-drag-grip--wide'),
      () => { this._dragged = true }))
    this.el.appendChild(this._mainRow)

    // Colour picker sub-panel (shown inline beneath buttons)
    this._colorPanel = createElement('div', { className: 'kuro-popm__colors' })
    this._buildColorPanel()
    this.el.appendChild(this._colorPanel)

    container.appendChild(this.el)
  }

  // ── Shared sub-panel button binding ──────────────────────────────────────

  /**
   * Bind the unified action handler to a sub-panel button element.
   *
   * Every "action" button inside a sub-panel (colour swatch, size option,
   * line-height option) goes through this single method so the behaviour is
   * identical and maintained in one place:
   *
   *   1. e.preventDefault()   — keep focus in the wysiwyg contenteditable
   *   2. restoreRange()        — re-apply the selection captured at show() time;
   *                              guards against focus drift to the picker element
   *   3. handler()             — apply the formatting + hide the sub-panel
   *   4. rAF(_updateActiveStates()) — refresh ALL indicators after the DOM settles
   *                              (includes bold/italic state, align icons, size %)
   *
   * Using this helper guarantees that new sub-panel buttons added in the future
   * automatically get the same lifecycle without per-button wiring.
   *
   * @param {HTMLElement} el
   * @param {function} handler
   * @returns {HTMLElement} el  (for fluent chaining if needed)
   */
  _bindSubBtn(el, handler) {
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this.restoreRange()
      handler()
      requestAnimationFrame(() => this._updateActiveStates())
    })
    return el
  }

  // ── Color panel ──────────────────────────────────────────────────────────

  /** Register a function that clears text colour from the current selection. */
  setClearColorFn(fn)  { this._clearColorFn = fn }

  /** Register a function that applies a colour to the current selection. */
  setApplyColorFn(fn)  { this._applyColorFn = fn }

  /**
   * Re-apply the range that was saved when the popup was shown.
   * Called before every colour/size operation to guard against focus loss.
   *
   * Order matters: focus() → removeAllRanges() → addRange().
   * In Safari, removeAllRanges() on a contenteditable fires a blur event.
   * Calling focus() first (and again after if needed) keeps the element active
   * so the restored selection is shown as a visible highlight.
   */
  restoreRange() {
    if (!this._activeRange) return
    const r   = this._activeRange
    const sel = window.getSelection()
    if (!sel) return
    try {
      // setBaseAndExtent is atomic — it never creates an intermediate "empty
      // selection" state, so it avoids the Chrome / Safari issue where the
      // brief gap between removeAllRanges() and addRange() resets internal
      // selection bookkeeping and makes the subsequent highlight invisible.
      sel.setBaseAndExtent(r.startContainer, r.startOffset, r.endContainer, r.endOffset)
    } catch {
      // Fallback for very old browsers that lack setBaseAndExtent
      this.constraintEl?.focus({ preventScroll: true })
      try { sel.removeAllRanges(); sel.addRange(r) } catch (_) {}
    }
  }

  _buildColorPanel() {
    // For native picker, save range on mousedown (before focus drift), then
    // restore it on each invocation so the selection is still active.
    const picker = new ColorPicker({
      onBeforePick: () => {
        // mousedown on a swatch or the native picker — snapshot the live range
        const sel = window.getSelection()
        if (sel?.rangeCount && !sel.isCollapsed) {
          this._activeRange = sel.getRangeAt(0).cloneRange()
        }
        this.restoreRange()
      },
      onPick: (color) => {
        this._applyColorFn?.(color)
        this._hideColors()
        requestAnimationFrame(() => this._updateActiveStates())
      },
      onClear: () => {
        this._clearColorFn?.()
        this._hideColors()
        requestAnimationFrame(() => this._updateActiveStates())
      },
    })
    this._colorPanel.appendChild(picker.el)
  }

  _showColors() { this._colorPanel.classList.add('kuro-popm__colors--visible'); this._reflow() }
  _hideColors() { this._colorPanel.classList.remove('kuro-popm__colors--visible'); this._reflow() }

  /**
   * 追加枠の開け閉めで背が変わったぶん、置き直す（v2.39.3）。
   *
   * ⚠ 開け閉めは class を足すだけで、`top` は**出したときの背のまま**だった。
   *   上に出していた popm は、伸びたぶんだけ下へ食み出す —— 選択の上に空けた
   *   帯を自分で埋めてしまい、**OS のコピペメニューと必ず重なる**（実機）。
   *
   * 選択はもう手元に無いことがある（読みの欄へ焦点が移っている）ので、
   * 控えてある `_activeRange` を使う。
   */
  _reflow() {
    if (!this.el.classList.contains('kuro-popm--visible')) return
    if (this._dragged) return   // つまみで動かした後は動かさない
    const sel = window.getSelection()
    const live = sel?.rangeCount ? sel.getRangeAt(0) : null
    const range = live && !live.collapsed ? live : this._activeRange
    if (!range) return
    const rect = range.getBoundingClientRect?.()
    if (!rect || (rect.width === 0 && rect.height === 0)) return
    this._placeAt(rect)
  }
  _toggleColors() {
    this._colorPanel.classList.contains('kuro-popm__colors--visible')
      ? this._hideColors() : this._showColors()
  }

  // ── Builder API ───────────────────────────────────────────────────────────

  /**
   * Add a toggle button that executes a formatting command.
   * @param {string} label - innerHTML of button
   * @param {string} command - used for aria-label + active-state detection
   * @param {function} handler
   * @returns {this}
   */
  addButton(label, command, handler, title = null) {
    const tip = title ?? POPM_TITLES[command] ?? command
    const btn = createElement('button', {
      className: 'kuro-popm__btn',
      html: label,
      attrs: { type: 'button', title: tip, 'aria-label': tip, 'data-command': command },
    })
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      handler(command, btn)
      // Re-evaluate all active states after the browser processes the format change
      requestAnimationFrame(() => this._updateActiveStates())
    })
    this._mainRow.appendChild(btn)
    this._commands.push({ command, btn })
    return this
  }

  /** Add a visual separator. @returns {this} */
  addDivider() {
    this._mainRow.appendChild(createElement('span', { className: 'kuro-popm__divider' }))
    return this
  }

  /** Add the text-colour button (toggles colour sub-panel). @returns {this} */
  addColorButton() {
    const btn = createElement('button', {
      className: 'kuro-popm__btn kuro-popm__btn--color',
      html: '<span class="kuro-color-indicator">A</span>',
      attrs: { type: 'button', 'aria-label': tr('popupMenu.ariaLabel2'), title: tr('popupMenu.ariaLabel2') },
    })
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._hideSizes()       // close other sub-panels
      this._hideLineHeights()
      this._hideListStyles()
      this._hideULStyles()
      this._hideCalloutPanel()
      this._hideFontFamily()
      this._hideRubyPanel()
      this._toggleColors()
    })
    this._mainRow.appendChild(btn)
    return this
  }

  /**
   * Add a font-size button that opens an inline size-picker panel.
   * Replaces the native <select> to avoid OS/browser styling inconsistencies.
   * Initial value is 100% (visually marked as baseline).
   * @param {function(string):void} applyFn
   * @returns {this}
   */
  addFontSizeButton(applyFn) {
    // ── Toggle button ─────────────────────────────────────────────────────
    // Shows the current selection's font size (e.g. "150%"), defaulting to "100%".
    // Updated by _updateSizeLabel() which is called from _updateActiveStates().
    this._sizeIndicatorEl = createElement('span', { className: 'kuro-size-indicator', html: '100%' })
    const btn = createElement('button', {
      className: 'kuro-popm__btn kuro-popm__btn--size',
      attrs: { type: 'button', 'aria-label': tr('popupMenu.ariaLabel3'), title: tr('popupMenu.ariaLabel3') },
    })
    btn.appendChild(this._sizeIndicatorEl)
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._hideColors()       // close other sub-panels
      this._hideLineHeights()
      this._hideListStyles()
      this._hideULStyles()
      this._hideCalloutPanel()
      this._hideFontFamily()
      this._hideRubyPanel()
      this._toggleSizes()
    })
    this._mainRow.appendChild(btn)

    // ── Size picker panel ─────────────────────────────────────────────────
    this._sizePanel = createElement('div', { className: 'kuro-popm__sizes' })
    this._sizeBtns  = []   // keep refs so _updateSizeLabel can toggle active state

    for (const { label, value, base } of FONT_SIZE_OPTIONS) {
      const sb = createElement('button', {
        className: 'kuro-size-btn' + (base ? ' kuro-size-btn--base' : ''),
        html: label,
        attrs: { type: 'button', title: label, 'data-size': value },
      })
      this._bindSubBtn(sb, () => { applyFn(value); this._hideSizes() })
      this._sizeBtns.push({ el: sb, value })
      this._sizePanel.appendChild(sb)
    }

    this.el.appendChild(this._sizePanel)
    return this
  }

  /**
   * Detect the font-size of the current selection and update the size indicator
   * button label + active state of size-picker buttons.
   *
   * Detection order (handles two distinct cursor positions):
   *
   *   A) Caret INSIDE a sized span (normal navigation):
   *      startContainer is a text node; its parentElement has style.fontSize.
   *      → standard upward walk finds it.
   *
   *   B) RIGHT AFTER surroundContents(span):
   *      surroundContents() repositions the Range so that startContainer becomes
   *      the PARENT of the new span, and startOffset is the span's sibling index.
   *      Walking upward from the parent never reaches the span, so (A) misses it.
   *      → check childNodes[startOffset] first.
   */
  _updateSizeLabel() {
    if (!this._sizeIndicatorEl) return
    let label = '100%'
    try {
      const sel = window.getSelection()
      if (sel?.rangeCount) {
        const range = sel.getRangeAt(0)
        let node = range.startContainer

        // ── Case B: range is at the parent level, span is a child ────────────
        if (node.nodeType === Node.ELEMENT_NODE) {
          const atCursor = node.childNodes[range.startOffset]
          if (atCursor?.style?.fontSize) {
            label = atCursor.style.fontSize
          } else {
            // Also try the node just before the cursor (for collapsed caret after span)
            const before = node.childNodes[range.startOffset - 1]
            if (before?.style?.fontSize) label = before.style.fontSize
          }
        }

        // ── Case A: walk up from the text node's parent ───────────────────────
        if (label === '100%') {
          if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
          const stop = this.constraintEl ?? document.documentElement
          while (node) {
            if (node.style?.fontSize) { label = node.style.fontSize; break }
            if (node === stop) break
            node = node.parentElement
          }
        }
      }
    } catch {}

    this._sizeIndicatorEl.textContent = label

    // Highlight the matching size-picker button (one-of-N active state)
    for (const { el, value } of (this._sizeBtns ?? [])) {
      el.classList.toggle('kuro-size-btn--active', value === label)
    }
  }

  _showSizes()   { this._sizePanel?.classList.add('kuro-popm__sizes--visible'); this._reflow() }
  _hideSizes()   { this._sizePanel?.classList.remove('kuro-popm__sizes--visible'); this._reflow() }
  _toggleSizes() {
    this._sizePanel?.classList.contains('kuro-popm__sizes--visible')
      ? this._hideSizes() : this._showSizes()
  }

  /**
   * Add a line-height button that opens an inline picker panel.
   * Applies to the block element(s) containing the selection.
   * @param {function(string):void} applyFn
   * @returns {this}
   */
  addLineHeightButton(applyFn) {
    // ── Toggle button ─────────────────────────────────────────────────────
    const btn = createElement('button', {
      className: 'kuro-popm__btn kuro-popm__btn--lh',
      // Three horizontal lines with increasing spacing = line-height icon
      html: `<svg width="13" height="13" viewBox="0 0 13 13" fill="currentColor" aria-hidden="true">
        <rect x="0" y="0"   width="13" height="1.6" rx="0.8"/>
        <rect x="0" y="4.2" width="13" height="1.6" rx="0.8"/>
        <rect x="0" y="9.4" width="13" height="1.6" rx="0.8"/>
        <rect x="0" y="3"   width="1.6" height="9" rx="0.8" opacity="0.5"/>
        <polygon points="0.8,3 0,4.2 1.6,4.2" fill="currentColor"/>
        <polygon points="0.8,9.4 0,8.2 1.6,8.2" fill="currentColor"/>
      </svg>`,
      attrs: { type: 'button', 'aria-label': tr('popupMenu.ariaLabel4'), title: tr('popupMenu.title') },
    })
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._hideColors()       // close other sub-panels
      this._hideSizes()
      this._hideListStyles()
      this._hideULStyles()
      this._hideCalloutPanel()
      this._hideFontFamily()
      this._hideRubyPanel()
      this._toggleLineHeights()
    })
    this._mainRow.appendChild(btn)

    // ── Line-height picker panel ───────────────────────────────────────────
    this._lhPanel = createElement('div', { className: 'kuro-popm__sizes' })  // reuse sizes style

    for (const { label, value, base } of LINE_HEIGHT_OPTIONS) {
      const lb = createElement('button', {
        className: 'kuro-size-btn' + (base ? ' kuro-size-btn--base' : ''),
        html: label,
        attrs: { type: 'button', title: tr('popupMenu.title2', { value }), 'data-lh': value },
      })
      this._bindSubBtn(lb, () => { applyFn(value); this._hideLineHeights() })
      this._lhPanel.appendChild(lb)
    }

    this.el.appendChild(this._lhPanel)
    return this
  }

  _showLineHeights()   { this._lhPanel?.classList.add('kuro-popm__sizes--visible'); this._reflow() }
  _hideLineHeights()   { this._lhPanel?.classList.remove('kuro-popm__sizes--visible'); this._reflow() }
  _toggleLineHeights() {
    this._lhPanel?.classList.contains('kuro-popm__sizes--visible')
      ? this._hideLineHeights() : this._showLineHeights()
  }

  /**
   * Font family button — opens a small picker (default "ゴシック" vs "明朝").
   * Same active-state lifecycle as font-size and line-height.
   *
   * @param {function(string):void} applyFn  receives the font-family CSS value
   * @returns {this}
   */
  addFontFamilyButton(applyFn) {
    // ── Toggle button ─────────────────────────────────────────────────────
    // Italic serif "F" — visually evokes "font/typography".
    const btn = createElement('button', {
      className: 'kuro-popm__btn kuro-popm__btn--font',
      html: '<span class="kuro-font-indicator">F</span>',
      attrs: { type: 'button', 'aria-label': tr('popupMenu.ariaLabel5'), title: tr('popupMenu.ariaLabel5') },
    })
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._hideColors()
      this._hideSizes()
      this._hideLineHeights()
      this._hideListStyles()
      this._hideULStyles()
      this._hideCalloutPanel()
      this._hideRubyPanel()
      this._toggleFontFamily()
    })
    this._mainRow.appendChild(btn)

    // ── Main panel: [ゴシック] [明朝] [Web-Fonts] ─────────────────────────
    this._fontFamilyPanel   = createElement('div', { className: 'kuro-popm__sizes' })
    this._fontFamilyBtns    = []
    this._fontFamilyApplyFn = applyFn
    this._selectedWebFont   = null

    // ── Secondary panel: scrollable web-fonts list (popm の右に出る) ──────
    this._webFontListPanel  = createElement('div', { className: 'kuro-popm__web-fonts' })

    this._renderFontFamilyMain()

    this.el.appendChild(this._fontFamilyPanel)
    this.el.appendChild(this._webFontListPanel)
    return this
  }

  /**
   * Render the 3-button main panel: ゴシック / 明朝 / Web-Fonts.
   * The Web-Fonts button is disabled when no web font is detected on the page.
   */
  _renderFontFamilyMain() {
    if (!this._fontFamilyPanel || !this._fontFamilyApplyFn) return
    this._fontFamilyPanel.innerHTML = ''
    this._fontFamilyBtns = []

    // ① Static categories (each rendered in its own font for preview)
    for (const { label, value, base } of FONT_FAMILY_OPTIONS) {
      const fb = createElement('button', {
        className: 'kuro-size-btn' + (base ? ' kuro-size-btn--base' : ''),
        html: label,
        attrs: { type: 'button', title: label, 'data-font': value },
      })
      fb.style.fontFamily = value
      this._bindSubBtn(fb, () => {
        this._selectedWebFont = null
        this._updateWebFontsBtnLabel()
        this._fontFamilyApplyFn(value)
        this._hideWebFontList()
        this._hideFontFamily()
      })
      this._fontFamilyBtns.push({ el: fb, value })
      this._fontFamilyPanel.appendChild(fb)
    }

    // ② Web-Fonts button
    const webFonts = this._detectLoadedWebFonts()
    this._webFontsBtn = createElement('button', {
      className: 'kuro-size-btn kuro-size-btn--webfonts',
      html: this._webFontsLabel(),
      attrs: { type: 'button' },
    })
    if (webFonts.length === 0) {
      this._webFontsBtn.disabled = true
      this._webFontsBtn.title    = tr('popupMenu.text')
      this._webFontsBtn.classList.add('kuro-size-btn--disabled')
    } else {
      this._webFontsBtn.title = tr('popupMenu.text2', { length: webFonts.length })
      this._webFontsBtn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        this._toggleWebFontList()
      })
    }
    this._fontFamilyPanel.appendChild(this._webFontsBtn)

    // ③ Build the scrollable web-fonts list
    this._renderWebFontList(webFonts)
  }

  _webFontsLabel() {
    return this._selectedWebFont
      ? `Web-Fonts: ${this._selectedWebFont}`
      : 'Web-Fonts'
  }
  _updateWebFontsBtnLabel() {
    if (this._webFontsBtn) this._webFontsBtn.innerHTML = this._webFontsLabel()
  }

  /** Build the scrollable web-fonts list (each entry rendered in its own font). */
  _renderWebFontList(webFonts) {
    if (!this._webFontListPanel) return
    this._webFontListPanel.innerHTML = ''
    for (const { label, value } of webFonts) {
      const fb = createElement('button', {
        className: 'kuro-web-font-btn',
        html: label,
        attrs: { type: 'button', title: label },
      })
      fb.style.fontFamily = value   // ← each row renders in its own font
      // Web フォントが unloaded のままだとプレビューに反映されない。
      // .load() で先読みすると、 解決後に再描画されてフォント自体で表示される。
      if (typeof document.fonts?.load === 'function') {
        document.fonts.load(`1rem "${label}"`).catch(() => {})
      }
      this._bindSubBtn(fb, () => {
        this._selectedWebFont = label
        this._updateWebFontsBtnLabel()
        this._fontFamilyApplyFn(value)
        this._hideWebFontList()
        this._hideFontFamily()
      })
      this._webFontListPanel.appendChild(fb)
    }
  }

  _showWebFontList() {
    if (!this._webFontListPanel || !this._webFontsBtn) return
    // Web-Fonts ボタンの直右に隙間なしで貼り付ける (popm 自体が position:fixed)。
    const r = this._webFontsBtn.getBoundingClientRect()
    this._webFontListPanel.style.left = `${Math.round(r.right + 2)}px`
    this._webFontListPanel.style.top  = `${Math.round(r.top)}px`
    this._webFontListPanel.classList.add('kuro-popm__web-fonts--visible')
  }
  _hideWebFontList()   { this._webFontListPanel?.classList.remove('kuro-popm__web-fonts--visible') }
  _toggleWebFontList() {
    this._webFontListPanel?.classList.contains('kuro-popm__web-fonts--visible')
      ? this._hideWebFontList() : this._showWebFontList()
  }

  /**
   * Scan `document.fonts` for currently-loaded web fonts and return them as
   * {label, value} entries. Family names that are already referenced by the
   * built-in FONT_FAMILY_OPTIONS (Hiragino etc.) are skipped to avoid
   * duplication, since those are system fonts, not "custom" web fonts.
   */
  _detectLoadedWebFonts() {
    const out  = []
    const seen = new Set()

    // Family names already used inside the static OS-font categories
    const blacklist = new Set()
    for (const { value } of FONT_FAMILY_OPTIONS) {
      for (const part of value.split(',')) {
        blacklist.add(part.trim().replace(/^["']|["']$/g, ''))
      }
    }

    if (typeof document.fonts?.[Symbol.iterator] === 'function') {
      for (const ff of document.fonts) {
        // 'loaded' に加えて 'unloaded' も含める。
        // Google Fonts (display=swap) はページで実際に使われるまで unloaded のまま。
        // 候補リストには出した上で、 ボタンに対して .load() を呼んで即プリロード
        // することでプレビューもライブで表示される。
        if (ff.status === 'error') continue
        const family = ff.family
        if (!family || blacklist.has(family) || seen.has(family)) continue
        seen.add(family)
        out.push({ label: family, value: `"${family}", sans-serif` })
      }
    }
    return out
  }

  _showFontFamily()   {
    // Web fonts can be loaded after the editor was created — re-detect on open.
    this._renderFontFamilyMain()
    this._fontFamilyPanel?.classList.add('kuro-popm__sizes--visible')
    // _renderFontFamilyMain() rebuilds every button fresh (no active class), so
    // re-apply the active highlight for the current selection — otherwise the
    // panel always shows the default (ゴシック ring) even when a web font / 明朝
    // is actually in effect.
    this._updateFontFamilyLabel()
    this._reflow()
  }
  _hideFontFamily()   {
    this._fontFamilyPanel?.classList.remove('kuro-popm__sizes--visible')
    this._hideWebFontList()
    this._reflow()
  }
  _toggleFontFamily() {
    this._fontFamilyPanel?.classList.contains('kuro-popm__sizes--visible')
      ? this._hideFontFamily() : this._showFontFamily()
  }

  /**
   * Highlight the font-family picker button matching the selection's effective
   * font. Uses the same caret-position detection as _updateSizeLabel().
   */
  _updateFontFamilyLabel() {
    if (!this._fontFamilyBtns) return
    const baseValue = FONT_FAMILY_OPTIONS.find(o => o.base)?.value ?? ''
    // Start with NO detected font. ゴシック (base) is applied by *clearing* spans,
    // so a selection with no inline font-family is indistinguishable from text
    // merely inheriting the host/site font (e.g. a web font). In that case we must
    // not light up ゴシック as "active" — it keeps only its permanent baseline
    // ring. Only an explicit inline font-family (明朝 / a web font) highlights.
    let label = ''
    try {
      const sel = window.getSelection()
      if (sel?.rangeCount) {
        const range = sel.getRangeAt(0)
        let node = range.startContainer

        // ── Case B: range is at the parent level, span is a child ─────────
        if (node.nodeType === Node.ELEMENT_NODE) {
          const atCursor = node.childNodes[range.startOffset]
          if (atCursor?.style?.fontFamily) {
            label = atCursor.style.fontFamily
          } else {
            const before = node.childNodes[range.startOffset - 1]
            if (before?.style?.fontFamily) label = before.style.fontFamily
          }
        }

        // ── Case A: walk up from the text node's parent ───────────────────
        if (!label) {
          if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
          const stop = this.constraintEl ?? document.documentElement
          while (node) {
            if (node.style?.fontFamily) { label = node.style.fontFamily; break }
            if (node === stop) break
            node = node.parentElement
          }
        }
      }
    } catch {}

    // Highlight the matching picker button.
    // Compare with both the literal CSS string AND a "normalized" form, since
    // browsers may strip quotes / spaces when echoing back style.fontFamily.
    const normalize = (s) => (s || '').replace(/['"\s]/g, '').toLowerCase()
    const labelN = normalize(label)

    // ① Static options (ゴシック / 明朝) — exact normalized match.
    let staticMatched = false
    for (const { el, value } of this._fontFamilyBtns) {
      const on = normalize(value) === labelN
      if (on) staticMatched = true
      el.classList.toggle('kuro-size-btn--active', on)
    }

    // ② Web fonts — when the effective font is neither static option (and not
    //    the bare default), a web font is active. The ゴシック button keeps its
    //    permanent baseline ring (--base), but the *active* highlight must move
    //    onto the Web-Fonts button so ゴシック no longer looks "selected".
    const webActive = !staticMatched && !!labelN && labelN !== normalize(baseValue)
    this._webFontsBtn?.classList.toggle('kuro-size-btn--active', webActive)
    // Mark the matching row in the scrollable list (if currently rendered).
    for (const fb of this._webFontListPanel?.children ?? []) {
      fb.classList.toggle('kuro-web-font-btn--active',
        webActive && normalize(fb.style.fontFamily) === labelN)
    }
  }

  /**
   * Callout (admonition) button that opens an inline type-picker panel.
   * Types: tip / warn / danger / note  (icon + Japanese label per row).
   * Clicking a type wraps the current block in a callout, or changes its type
   * if already inside one.  Toggling the same type again is handled by the editor.
   *
   * @param {function('tip'|'warn'|'danger'|'note'):void} applyFn
   * @returns {this}
   */
  addCalloutButton(applyFn) {
    // Toggle button
    this._calloutBtn = createElement('button', {
      className: 'kuro-popm__btn',
      html: ICON.callout,
      attrs: { type: 'button', 'aria-label': tr('popupMenu.ariaLabel6'), title: tr('popupMenu.ariaLabel6') },
    })
    this._calloutBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._hideColors()
      this._hideSizes()
      this._hideLineHeights()
      this._hideListStyles()
      this._hideULStyles()
      this._hideFontFamily()
      this._hideRubyPanel()
      this._toggleCalloutPanel()
    })
    this._mainRow.appendChild(this._calloutBtn)

    // Picker panel
    this._calloutPanel = createElement('div', { className: 'kuro-popm__sizes' })
    this._calloutBtns  = []   // refs for _updateCalloutActive sync
    const types = [
      { type: 'tip',    icon: '💡', label: tr('popupMenu.label') },
      { type: 'warn',   icon: '⚠️', label: tr('popupMenu.label2')   },
      { type: 'danger', icon: '❗', label: tr('popupMenu.label3')   },
      { type: 'note',   icon: '📌', label: tr('popupMenu.label4')   },
    ]
    for (const { type, icon, label } of types) {
      const tb = createElement('button', {
        className: 'kuro-size-btn',
        html: `${icon} ${label}`,
        attrs: { type: 'button', title: label, 'data-callout': type },
      })
      this._bindSubBtn(tb, () => { applyFn(type); this._hideCalloutPanel() })
      this._calloutBtns.push({ el: tb, type })
      this._calloutPanel.appendChild(tb)
    }
    this.el.appendChild(this._calloutPanel)
    return this
  }

  /**
   * Highlight the matching callout sub-panel button + the main toggle button
   * when the caret is inside a .kuro-callout block.
   */
  _updateCalloutActive() {
    if (!this._calloutBtns) return
    let activeType = null

    const findCallout = (startNode) => {
      let node = startNode
      if (!node) return null
      if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
      const stop = this.constraintEl ?? document.documentElement
      while (node && node !== stop) {
        if (node.classList?.contains('kuro-callout')) return node
        node = node.parentElement
      }
      return null
    }

    try {
      const sel = window.getSelection()
      let callout = null
      if (sel?.rangeCount) callout = findCallout(sel.getRangeAt(0).startContainer)
      if (!callout && this._activeRange) callout = findCallout(this._activeRange.startContainer)
      if (callout) {
        activeType = [...callout.classList]
          .map(c => c.match(/^kuro-callout--(\w+)$/)?.[1])
          .find(Boolean) ?? null
      }
    } catch {}

    for (const { el, type } of this._calloutBtns) {
      el.classList.toggle('kuro-size-btn--active', type === activeType)
    }
    this._calloutBtn?.classList.toggle('kuro-popm__btn--active', activeType !== null)
  }

  _showCalloutPanel()   { this._calloutPanel?.classList.add('kuro-popm__sizes--visible'); this._reflow() }
  _hideCalloutPanel()   { this._calloutPanel?.classList.remove('kuro-popm__sizes--visible'); this._reflow() }
  _toggleCalloutPanel() {
    this._calloutPanel?.classList.contains('kuro-popm__sizes--visible')
      ? this._hideCalloutPanel() : this._showCalloutPanel()
  }

  /**
   * Ruby (ふりがな) button — opens a sub-panel with a reading input and the
   * three size presets (小 / 標準 / 大).
   *
   * ⚠ 読みは【入力欄】が要るので、他のサブパネル（ボタンだけ）とは作法が違う:
   *   ① 入力欄では mousedown を潰さない（潰すと文字を打てない。OL の開始番号と同じ）。
   *      popm は「フォーカスが自分の中にある間は閉じない」ので入力中も出たままになる。
   *   ② 打っている最中は値を書き戻さない（_updateRubyState が横から上書きしない）。
   *   ③ 適用は【サイズボタン】と Enter。ボタンは _bindSubBtn 経由なので、押した
   *      瞬間に本文の選択が復元される（入力欄にフォーカスが移っていても効く）。
   *
   * @param {function(string, string):void} applyFn  (読み, サイズクラス) を受け取る
   * @param {function():void} clearFn                選択範囲のルビを解除する
   * @returns {this}
   */
  addRubyButton(applyFn, clearFn) {
    this._rubyApplyFn = applyFn
    this._rubySize    = ''   // 現在選ばれているサイズ（'' = 標準）

    // ── Toggle button ─────────────────────────────────────────────────────
    this._rubyBtn = createElement('button', {
      className: 'kuro-popm__btn kuro-popm__btn--ruby',
      html: ICON.ruby,
      attrs: { type: 'button', 'aria-label': tr('popupMenu.ariaLabel7'), title: tr('popupMenu.title3') },
    })
    this._rubyBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._hideColors()
      this._hideSizes()
      this._hideLineHeights()
      this._hideListStyles()
      this._hideULStyles()
      this._hideCalloutPanel()
      this._hideFontFamily()
      this._toggleRubyPanel()
    })
    this._mainRow.appendChild(this._rubyBtn)

    // ── Panel: [ルビ ____] [小][標準][大] [解除] ───────────────────────────
    this._rubyPanel = createElement('div', { className: 'kuro-popm__sizes' })

    const field = createElement('label', { className: 'kuro-ruby-field' })
    field.appendChild(createElement('span', { html: tr('popupMenu.ariaLabel7') }))
    this._rubyInput = createElement('input', {
      className: 'kuro-ruby-field__input',
      attrs: {
        type: 'text',
        placeholder: tr('popupMenu.placeholder'),
        title: tr('popupMenu.title4'),
        'aria-label': tr('popupMenu.ariaLabel8'),
      },
    })
    this._rubyInput.addEventListener('keydown', (e) => {
      // ⚠ IME の変換確定 Enter は「文字の確定」であってキー操作ではない（素通しする）
      if (e.key !== 'Enter' || isImeComposing(e)) return
      e.preventDefault()
      this.restoreRange()
      this._rubyApplyFn?.(this._rubyInput.value, this._rubySize)
      requestAnimationFrame(() => this._updateActiveStates())
    })
    field.appendChild(this._rubyInput)
    this._rubyPanel.appendChild(field)

    // ── Size presets — 押した時点の読みで即適用（プレビューではない） ───────
    this._rubySizeBtns = []
    for (const { label, value, title, base } of RUBY_SIZE_OPTIONS) {
      const sb = createElement('button', {
        className: 'kuro-size-btn' + (base ? ' kuro-size-btn--base' : ''),
        html: label,
        attrs: { type: 'button', title, 'data-ruby-size': value || 'base' },
      })
      this._bindSubBtn(sb, () => {
        this._rubySize = value
        // ⚠ 読みが空のまま押されたときに黙って何もしない、をしない（押しても無反応は
        //   不具合に見える）。振る読みがまだ無いので、入力欄へ戻して促す。
        if (!this._rubyInput.value.trim() && !this._rubyAtSelection()) {
          this._rubyInput.focus({ preventScroll: true })
          return
        }
        applyFn(this._rubyInput.value, value)
      })
      this._rubySizeBtns.push({ el: sb, value })
      this._rubyPanel.appendChild(sb)
    }

    // ── 解除 — ルビを外して親文字だけに戻す ────────────────────────────────
    // ⚠ 「削除」ではなく「解除」（消えるのは飾りだけで本文は残る。リンクと同じ規約）。
    // ⚠ ルビが無くても隠さない（同じメニューは常に同じ場所に同じボタン）。
    this._rubyRemoveBtn = createElement('button', {
      className: 'kuro-size-btn',
      html: tr('popupMenu.html'),
      attrs: { type: 'button', title: tr('popupMenu.title5') },
    })
    this._bindSubBtn(this._rubyRemoveBtn, () => {
      clearFn()
      this._rubyInput.value = ''
    })
    this._rubyPanel.appendChild(this._rubyRemoveBtn)

    this.el.appendChild(this._rubyPanel)
    return this
  }

  /**
   * Sync the ruby panel with the selection: prefill the reading of the ruby
   * under the caret, highlight its size, and light the main button.
   *
   * ⚠ 入力中（フォーカスが入力欄にある）は値を書き戻さない — 打っている読みを
   *   横から書き換えてしまう。
   */
  _updateRubyState() {
    if (!this._rubySizeBtns) return
    const ruby = this._rubyAtSelection()

    if (this._rubyInput && document.activeElement !== this._rubyInput) {
      this._rubyInput.value = ruby ? (ruby.querySelector('rt')?.textContent ?? '') : ''
    }
    if (ruby) {
      this._rubySize = RUBY_SIZE_OPTIONS
        .find(o => o.value && ruby.classList.contains(o.value))?.value ?? ''
    }
    for (const { el, value } of this._rubySizeBtns) {
      el.classList.toggle('kuro-size-btn--active', !!ruby && value === this._rubySize)
    }
    this._rubyBtn?.classList.toggle('kuro-popm__btn--active', !!ruby)
  }

  /**
   * 選択が【直す対象として】指しているルビ、無ければ null。
   *
   * 対象になるのは次の 2 つだけ:
   *   ① 選択の両端が同じ 1 つのルビの中にある（親文字の中のキャレット・一部の選択）
   *   ② 選択がちょうど 1 つのルビを覆い、ルビの外の文字を含まない
   *      （単語をまるごと選ぶと端がルビの外＝親要素の子インデックスに来るため、
   *       祖先をたどるだけでは拾えない）
   * ⚠ 「選択に交差するルビ」で拾わない — 「の漢」「字後ろ」「段落全部」のように
   *   ルビの外まで選んで読みを入れたのに、そのルビの読みだけが黙って書き換わり、
   *   選んだ残りの文字にはルビが付かなかった（2026-11-27）。ルビの外を含む選択は
   *   「選択全体に新しいルビを振る」（中の既存ルビは親文字だけ残す）。
   */
  _rubyAtSelection() {
    const root = this.constraintEl
    const sel  = window.getSelection()
    const live = sel?.rangeCount ? sel.getRangeAt(0) : null
    // ⚠ 読みの入力欄にフォーカスがある間、getSelection() は本文ではなく入力欄側を
    //   指す。popm の中にフォーカスがあるときは show() で控えた選択を正とする。
    const range = this.el.contains(document.activeElement)
      ? (this._activeRange ?? live)
      : (live ?? this._activeRange)
    if (!range) return null
    return rubyTargetOfRange(range, root)
  }

  _showRubyPanel() {
    this._rubyPanel?.classList.add('kuro-popm__sizes--visible')
    this._updateRubyState()
    // 背が変わったので置き直す（読みの欄が OS のメニューに隠れないように）
    this._reflow()
    // 読みをすぐ打てるように（選択は _activeRange に控えてあるので消えない）
    this._rubyInput?.focus({ preventScroll: true })
  }
  _hideRubyPanel()   { this._rubyPanel?.classList.remove('kuro-popm__sizes--visible'); this._reflow() }
  _toggleRubyPanel() {
    this._rubyPanel?.classList.contains('kuro-popm__sizes--visible')
      ? this._hideRubyPanel() : this._showRubyPanel()
  }

  /**
   * Create the OL style picker sub-panel — NO visible toggle button is added to
   * the main row.  The sub-panel is toggled open/closed by the OL icon button
   * (whose handler calls _toggleListStyles).
   *
   * Sub-panel layout:
   *   「解除」 — removes the nearest <ol> (equivalent to the old toggle-off action)
   *   7 style options: 1.  ①  (1)  A.  (A)  ア  (ア)
   *
   * @param {function(string):void} applyFn  — receives 'kuro-list-remove' or a CSS class name
   * @returns {this}
   */
  initOLStylePanel(applyFn) {
    this._listStylePanel = createElement('div', { className: 'kuro-popm__sizes' })
    this._listStyleBtns  = []   // refs for _updateListStyleLabel active-state sync

    // ── Marker color button — toggles embedded color picker section ───────
    this._olMarkerColorBtn = createElement('button', {
      className: 'kuro-size-btn kuro-marker-color-btn',
      html: '●',
      attrs: { type: 'button', title: tr('popupMenu.title6'), 'aria-label': tr('popupMenu.ariaLabel9') },
    })
    this._olMarkerColorBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._olMarkerColorSection?.classList.toggle('kuro-marker-color-section--visible')
    })
    this._listStylePanel.appendChild(this._olMarkerColorBtn)

    // ── "解除" button — remove the OL ────────────────────────────────────
    this._olRemoveBtn = createElement('button', {
      className: 'kuro-size-btn',
      html: tr('popupMenu.html'),
      attrs: { type: 'button', title: tr('popupMenu.title7'), 'data-ol-style': 'kuro-list-remove' },
    })
    this._bindSubBtn(this._olRemoveBtn, () => { applyFn('kuro-list-remove'); this._hideListStyles() })
    this._listStylePanel.appendChild(this._olRemoveBtn)

    // ── 開始番号 — 途中から番号を続ける / 好きな番号から始める ─────────────
    // 説明の段落を挟んでリストを分けると、後ろのリストは必ず 1 から始まる。
    // 続きにしたい（3 から等）ときはここで開始番号を指定する。
    // ⚠ 実体は <ol start="N">。保存 HTML にも公開ページにも効く【標準の属性】
    //   なので、独自記法も CSS も足さずにこれだけで完結する。1 は属性を外す。
    // ⚠ この要素だけは mousedown を潰さない（潰すと数字を打てない）。popm は
    //   「フォーカスが自分の中にある間は閉じない」ので、入力中も出たままになる。
    // ⚠ 数値入力（type=number の上下ボタン）にしない。スマホでは矢印が出ず、
    //   キーボードを出して打つしかない＝実質使えない。<select> なら iOS/Android で
    //   ネイティブのドラム（ホイール）が開き、指だけで選べる。
    this._olStartWrap = createElement('label', { className: 'kuro-ol-start' })
    this._olStartWrap.appendChild(createElement('span', { html: tr('popupMenu.html2') }))
    this._olStartSelect = createElement('select', {
      className: 'kuro-ol-start__select',
      attrs: {
        title: tr('popupMenu.title8'),
        'aria-label': tr('popupMenu.ariaLabel10'),
      },
    })
    for (let n = 1; n <= OL_START_MAX; n++) {
      const opt = document.createElement('option')
      opt.value = String(n); opt.textContent = String(n)
      this._olStartSelect.appendChild(opt)
    }
    this._olStartSelect.addEventListener('change', () => this._applyOLStart())
    this._olStartWrap.appendChild(this._olStartSelect)
    this._listStylePanel.appendChild(this._olStartWrap)

    // ── Style option buttons ───────────────────────────────────────────────
    // NOTE: Selecting a style does NOT close the panel so the marker-color ●
    // button (which appears after a list is created) remains accessible in the
    // same panel opening.  The panel closes via the UL icon toggle, 解除, or
    // when another toolbar section opens (colors, sizes, etc.).
    // ⚠ title は記号の【説明】であること（UL 側と同じ約束）。ボタンに見えている
    //   「(ア)」を title でもう一度「(ア)」と言ってもホバーする意味がない。
    for (const { label, value, title } of OL_STYLE_OPTIONS) {
      const sb = createElement('button', {
        className: 'kuro-size-btn',
        html: label,
        attrs: { type: 'button', title: title ?? label, 'data-ol-style': value },
      })
      this._bindSubBtn(sb, () => applyFn(value))
      this._listStyleBtns.push({ el: sb, value })
      this._listStylePanel.appendChild(sb)
    }

    // ── Marker color section (full-width row embedded in the panel) ───────
    this._olMarkerColorSection = createElement('div', { className: 'kuro-marker-color-section' })
    const olPicker = new ColorPicker({
      onPick: (color) => {
        this._activeOLNode?.style.setProperty('--kuro-marker-color', color)
        this._olMarkerColorBtn.style.color = color
        this._olMarkerColorSection.classList.remove('kuro-marker-color-section--visible')
      },
      onClear: () => {
        this._activeOLNode?.style.removeProperty('--kuro-marker-color')
        this._olMarkerColorBtn.style.color = ''
        this._olMarkerColorSection.classList.remove('kuro-marker-color-section--visible')
      },
    })
    this._olMarkerColorSection.appendChild(olPicker.el)
    this._listStylePanel.appendChild(this._olMarkerColorSection)

    this.el.appendChild(this._listStylePanel)
    return this
  }

  /**
   * Highlight the style-picker button that matches the <ol> under the caret.
   * Called from _updateActiveStates() on every selection change.
   * No indicator text (no separate button) — just updates active class on picker buttons.
   */
  /**
   * 入力された開始番号を、いまカーソルがある <ol> に反映する。
   * 1（既定）のときは属性を外す — 意味の無い start="1" を本文に残さない。
   */
  _applyOLStart() {
    const ol = this._activeOLNode
    if (!ol || !this._olStartSelect) return
    const n = parseInt(this._olStartSelect.value, 10)
    if (!Number.isFinite(n) || n <= 1) ol.removeAttribute('start')
    else ol.setAttribute('start', String(n))
  }

  _updateListStyleLabel() {
    if (!this._listStyleBtns) return
    let activeValue = 'kuro-list-decimal'   // default: no explicit class = decimal
    let olNode = null

    // Helper: walk up from a node to find the nearest <ol> ancestor
    const findOL = (startNode) => {
      let node = startNode
      if (!node) return null
      if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
      const stop = this.constraintEl ?? document.documentElement
      while (node && node !== stop) {
        if (node.tagName === 'OL') return node
        node = node.parentElement
      }
      return null
    }

    try {
      const sel = window.getSelection()
      // Primary: walk from the live selection
      if (sel?.rangeCount) olNode = findOL(sel.getRangeAt(0).startContainer)
      // Fallback: use the saved range from when the popup was shown / last moved
      // (handles browsers where getSelection() returns unexpected state after DOM ops)
      if (!olNode && this._activeRange) olNode = findOL(this._activeRange.startContainer)
    } catch {}

    if (olNode) {
      for (const opt of OL_STYLE_OPTIONS) {
        if (olNode.classList.contains(opt.value)) { activeValue = opt.value; break }
      }
    }

    this._activeOLNode = olNode   // store for direct marker-color access

    const inOL = olNode !== null
    // 「解除」1 段目を済ませた状態（記号なし）。どの記号ボタンも点かない
    const markerless = inOL && olNode.classList.contains(OL_NONE_CLASS)
    // Style buttons: active only when inside an OL and class matches
    for (const { el, value } of this._listStyleBtns) {
      el.classList.toggle('kuro-size-btn--active', inOL && !markerless && value === activeValue)
    }
    // "解除" is active when the cursor is NOT inside any OL, or already markerless
    this._olRemoveBtn?.classList.toggle('kuro-size-btn--active', !inOL || markerless)
    // 同じボタンが 2 段階で違う動きをするので、title で今どちらかを示す
    if (this._olRemoveBtn) this._olRemoveBtn.title = removeBtnTitle(tr('popupMenu.removeBtnTitle'), inOL, markerless)

    // 開始番号: リストの中にいるときだけ出す（リストが無ければ指定する先が無い）。
    // ⚠ 入力中は値を書き戻さない（打っている数字を横から書き換えてしまう）。
    if (this._olStartWrap) {
      this._olStartWrap.style.display = inOL ? '' : 'none'
      if (inOL && document.activeElement !== this._olStartSelect) {
        const raw = parseInt(olNode.getAttribute('start') || '1', 10)
        const n = Number.isFinite(raw) && raw > 0 ? raw : 1
        // ⚠ 一覧に無い値（HTML で 25 等を直接書いた本文）でも、選択肢を足して
        //   拾えるようにする。黙って 20 に丸めると、開いただけで本文が変わる。
        if (n > OL_START_MAX && !this._olStartSelect.querySelector(`option[value="${n}"]`)) {
          const opt = document.createElement('option')
          opt.value = String(n); opt.textContent = String(n)
          this._olStartSelect.appendChild(opt)
        }
        this._olStartSelect.value = String(n)
      }
    }

    // Marker color button: only visible when inside an OL (no list = nothing to color)
    if (this._olMarkerColorBtn) {
      this._olMarkerColorBtn.style.display = inOL ? '' : 'none'
      if (!inOL) {
        // Collapse the color section if panel is re-opened outside a list
        this._olMarkerColorSection?.classList.remove('kuro-marker-color-section--visible')
      } else {
        const markerColor = olNode.style.getPropertyValue('--kuro-marker-color') || ''
        this._olMarkerColorBtn.style.color = markerColor || ''
      }
    }
  }

  _showListStyles()   { this._listStylePanel?.classList.add('kuro-popm__sizes--visible'); this._reflow() }
  _hideListStyles()   {
    this._listStylePanel?.classList.remove('kuro-popm__sizes--visible')
    this._olMarkerColorSection?.classList.remove('kuro-marker-color-section--visible')
    this._reflow()
  }
  _toggleListStyles() {
    this._listStylePanel?.classList.contains('kuro-popm__sizes--visible')
      ? this._hideListStyles() : this._showListStyles()
  }

  /**
   * Create the UL style picker sub-panel — same pattern as initOLStylePanel.
   * No visible toggle button in the main row; toggled by the UL icon button.
   *
   * Sub-panel: 「解除」 + 12 symbol styles (disc/circle/square + half/full-width)
   *
   * @param {function(string):void} applyFn  — 'kuro-ul-remove' or a CSS class name
   * @returns {this}
   */
  initULStylePanel(applyFn) {
    this._ulStylePanel = createElement('div', { className: 'kuro-popm__sizes' })
    this._ulStyleBtns  = []

    // ── Marker color button — toggles embedded color picker section ───────
    this._ulMarkerColorBtn = createElement('button', {
      className: 'kuro-size-btn kuro-marker-color-btn',
      html: '●',
      attrs: { type: 'button', title: tr('popupMenu.title6'), 'aria-label': tr('popupMenu.ariaLabel9') },
    })
    this._ulMarkerColorBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._ulMarkerColorSection?.classList.toggle('kuro-marker-color-section--visible')
    })
    this._ulStylePanel.appendChild(this._ulMarkerColorBtn)

    // ── "解除" button ──────────────────────────────────────────────────────
    this._ulRemoveBtn = createElement('button', {
      className: 'kuro-size-btn',
      html: tr('popupMenu.html'),
      attrs: { type: 'button', title: tr('popupMenu.title9'), 'data-ul-style': 'kuro-ul-remove' },
    })
    this._bindSubBtn(this._ulRemoveBtn, () => { applyFn('kuro-ul-remove'); this._hideULStyles() })
    this._ulStylePanel.appendChild(this._ulRemoveBtn)

    // ── Symbol option buttons ──────────────────────────────────────────────
    // NOTE: Selecting a style does NOT close the panel — same rationale as OL.
    // ⚠ title は記号の【説明】であること（記号そのものを入れない）。ボタンの中に
    //   既に見えている「★」を title でもう一度「★」と言っても何の情報も足さない。
    //   何になるボタンなのか（記号リストなのか、チェックボックスなのか）を出す。
    for (const { label, value, title } of UL_STYLE_OPTIONS) {
      const sb = createElement('button', {
        className: 'kuro-size-btn',
        html: label,
        attrs: { type: 'button', title: title ?? label, 'data-ul-style': value },
      })
      this._bindSubBtn(sb, () => applyFn(value))
      this._ulStyleBtns.push({ el: sb, value })
      this._ulStylePanel.appendChild(sb)
    }

    // ── Marker color section ──────────────────────────────────────────────
    this._ulMarkerColorSection = createElement('div', { className: 'kuro-marker-color-section' })
    const ulPicker = new ColorPicker({
      onPick: (color) => {
        this._activeULNode?.style.setProperty('--kuro-marker-color', color)
        this._ulMarkerColorBtn.style.color = color
        this._ulMarkerColorSection.classList.remove('kuro-marker-color-section--visible')
      },
      onClear: () => {
        this._activeULNode?.style.removeProperty('--kuro-marker-color')
        this._ulMarkerColorBtn.style.color = ''
        this._ulMarkerColorSection.classList.remove('kuro-marker-color-section--visible')
      },
    })
    this._ulMarkerColorSection.appendChild(ulPicker.el)
    this._ulStylePanel.appendChild(this._ulMarkerColorSection)

    this.el.appendChild(this._ulStylePanel)
    return this
  }

  /**
   * Highlight the UL style-picker button matching the <ul> under the caret.
   * Called from _updateActiveStates() on every selection change.
   */
  _updateULStyleLabel() {
    if (!this._ulStyleBtns) return
    let activeValue = 'kuro-ul-disc'   // default: no class = disc
    let ulNode = null

    // Helper: walk up from a node to find the nearest <ul> ancestor
    const findUL = (startNode) => {
      let node = startNode
      if (!node) return null
      if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
      const stop = this.constraintEl ?? document.documentElement
      while (node && node !== stop) {
        if (node.tagName === 'UL') return node
        node = node.parentElement
      }
      return null
    }

    try {
      const sel = window.getSelection()
      // Primary: walk from the live selection
      if (sel?.rangeCount) ulNode = findUL(sel.getRangeAt(0).startContainer)
      // Fallback: use the saved range from when the popup was shown / last moved
      if (!ulNode && this._activeRange) ulNode = findUL(this._activeRange.startContainer)
    } catch {}

    if (ulNode) {
      for (const opt of UL_STYLE_OPTIONS) {
        if (ulNode.classList.contains(opt.value)) { activeValue = opt.value; break }
      }
    }

    this._activeULNode = ulNode   // store for direct marker-color access

    const inUL = ulNode !== null
    // 「解除」1 段目を済ませた状態（記号なし）。どの記号ボタンも点かない
    const markerless = inUL && ulNode.classList.contains(UL_NONE_CLASS)
    // Style buttons: active only when inside a UL and class matches
    for (const { el, value } of this._ulStyleBtns) {
      el.classList.toggle('kuro-size-btn--active', inUL && !markerless && value === activeValue)
    }
    // "解除" is active when the cursor is NOT inside any UL, or already markerless
    this._ulRemoveBtn?.classList.toggle('kuro-size-btn--active', !inUL || markerless)
    // 同じボタンが 2 段階で違う動きをするので、title で今どちらかを示す
    if (this._ulRemoveBtn) this._ulRemoveBtn.title = removeBtnTitle(tr('popupMenu.removeBtnTitle2'), inUL, markerless)

    // Marker color button: only visible when inside a UL (no list = nothing to color)
    if (this._ulMarkerColorBtn) {
      this._ulMarkerColorBtn.style.display = inUL ? '' : 'none'
      if (!inUL) {
        // Collapse the color section if panel is re-opened outside a list
        this._ulMarkerColorSection?.classList.remove('kuro-marker-color-section--visible')
      } else {
        const markerColor = ulNode.style.getPropertyValue('--kuro-marker-color') || ''
        this._ulMarkerColorBtn.style.color = markerColor || ''
      }
    }
  }

  _showULStyles()   { this._ulStylePanel?.classList.add('kuro-popm__sizes--visible'); this._reflow() }
  _hideULStyles()   {
    this._ulStylePanel?.classList.remove('kuro-popm__sizes--visible')
    this._ulMarkerColorSection?.classList.remove('kuro-marker-color-section--visible')
    this._reflow()
  }
  _toggleULStyles() {
    this._ulStylePanel?.classList.contains('kuro-popm__sizes--visible')
      ? this._hideULStyles() : this._showULStyles()
  }

  // ── Show / hide ───────────────────────────────────────────────────────────

  /** Position using fixed coords and show. */
  show() {
    const rect = getSelectionRect()
    if (!rect || rect.width === 0) return

    // Snapshot the current selection so sub-panels can restore it even if
    // focus drifts to a picker element or the sub-panel itself.
    const _sel = window.getSelection()
    if (_sel?.rangeCount) this._activeRange = _sel.getRangeAt(0).cloneRange()

    // つまみで動かした後は、その位置に留める（選択のたびに戻ってきたら
    // どけた意味がない）。閉じれば自動配置に戻る。
    if (this._dragged) { this.el.classList.add('kuro-popm--visible'); return }

    this._placeAt(rect)
  }

  /**
   * 実測の矩形を基準に置く。`show()` と `_reflow()` の共通部分。
   *
   * **切り出したのは、追加枠で背が変わったときに同じ計算を通すため**（v2.39.3）。
   * 別々に書くと、片方だけが OS のメニューを避ける、が起きる。
   */
  _placeAt(rect) {
    // ── Width constraint ───────────────────────────────────────────────────
    // popm を pane (constraintEl) の幅に合わせて max-width 制約をかける。
    // 中身ボタン群は既に flex-wrap なので、 全ボタンが横並びに入りきらない
    // 場合は 2 行 (以上) に自動で折り返される。 viewport にも保険のクランプ。
    const VMARGIN = 4    // viewport margin
    const INSET   = 20   // pane の左右 10px ずつインセットと揃える
    let maxW = window.innerWidth - VMARGIN * 2
    if (this.constraintEl) {
      const paneW = this.constraintEl.getBoundingClientRect().width
      maxW = Math.min(maxW, Math.max(200, paneW - INSET))
    }
    this.el.style.maxWidth = `${maxW}px`

    // Measure popup size (invisible pass so layout is up-to-date)
    this.el.classList.add('kuro-popm--measuring')
    const popW = this.el.offsetWidth  || 420
    const popH = this.el.offsetHeight || 44
    this.el.classList.remove('kuro-popm--measuring')

    // ── Vertical: half-char (~10px) above the selection top ────────────────
    // Gap of 18px gives a comfortable ~1.5 line clearance above the caret line.
    // Android では OS のテキスト選択ツールバー(コピー/貼り付け…)も「選択のすぐ上」に
    // 浮くため、その帯ぶんさらに上へ逃がす(nativeSelectionBarClearance)。
    const GAP = 18
    const BAR = nativeSelectionBarClearance()
    let top = rect.top - popH - GAP - BAR
    // 上に入らないときは下へ回す。**下でも帯ぶん空ける**（v2.39.3）——
    // 上に入らないということは OS のメニューも下へ回っているということで、
    // ここを 0 のままにすると、逃がした先で正面から重なる。
    if (top < 4) top = rect.bottom + 6 + BAR
    // mmenu（下部バー）に食い込まないよう下限をクランプ
    const bLimit = popupBottomLimit(this._editor?.mmenu)
    if (top + popH > bLimit) top = Math.max(4, bLimit - popH)

    // ── Horizontal: fixed to the left edge of the constraint (pane) ────────
    // The popm does NOT follow the caret horizontally — it stays at the pane
    // left edge so it never drifts or jumps around.
    let left
    if (this.constraintEl) {
      const paneRect = this.constraintEl.getBoundingClientRect()
      left = paneRect.left + 10           // flush to pane left + small inset
      // Clamp so the right edge never exceeds the pane
      if (left + popW > paneRect.right - 10) {
        left = paneRect.right - popW - 10
      }
    } else {
      // Fallback if no constraint (e.g., unit tests)
      left = Math.max(8, rect.left + rect.width / 2 - popW / 2)
      if (left + popW > window.innerWidth - 8) left = window.innerWidth - popW - 8
    }
    // Final viewport clamp — popm が画面右に飛び出ないよう保険。
    // pane が viewport より右にはみ出すような特殊配置でも popm 自体は必ず内側に。
    const VPM = 4   // viewport margin
    if (left + popW > window.innerWidth - VPM) left = window.innerWidth - popW - VPM
    if (left < VPM) left = VPM

    this.el.style.top  = `${top}px`
    this.el.style.left = `${left}px`
    this.el.classList.add('kuro-popm--visible')
    this._updateActiveStates()

    // popm は幅制約で 2 行以上に折り返すことがあり、再配置のたびに高さが変わり得る。
    // 位置が確定した「後」に、テーブルメニューへ実測 rect ベースの再配置を促す
    // (テーブルメニューは表示時に 1 回避けるだけだと、その後の popm の行数変化に
    // 追従できず重なる)。テーブルメニューは popm を動かさないので循環しない。
    this._editor?.tableManager?.reposition()
  }

  /** Hide popup and all sub-panels. */
  hide() {
    this._dragged = false   // 次に出すときは自動配置から
    this.el.classList.remove('kuro-popm--visible')
    this._hideColors()
    this._hideSizes()
    this._hideLineHeights()
    this._hideListStyles()
    this._hideULStyles()
    this._hideCalloutPanel()
    this._hideFontFamily()
    this._hideRubyPanel()
  }

  _updateActiveStates() {
    // ── Block tag (for H1–H5) ─────────────────────────────────────────────
    let blockTag = ''
    try { blockTag = document.queryCommandValue('formatBlock').toLowerCase() } catch {}

    // ── Text alignment (from inline style, not queryCommandState) ─────────
    // queryCommandState('justifyFull') is unreliable across browsers.
    // Instead we walk up the DOM from the caret and read node.style.textAlign.
    let alignCmd = 'justifyLeft'   // default: assume left
    try {
      const sel = window.getSelection()
      if (sel?.rangeCount) {
        let node = sel.getRangeAt(0).startContainer
        if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
        const stop = this.constraintEl ?? document.documentElement
        // Include `stop` itself in the walk — _applyAlign may have set the style
        // directly on the wysiwyg container as a last-resort fallback.
        while (node) {
          const ta = node.style?.textAlign
          if (ta === 'center')  { alignCmd = 'justifyCenter'; break }
          if (ta === 'right')   { alignCmd = 'justifyRight';  break }
          if (ta === 'justify') { alignCmd = 'justifyFull';   break }
          if (ta === 'left')    { alignCmd = 'justifyLeft';   break }
          if (node === stop) break
          node = node.parentElement
        }
      }
    } catch {}

    // ── Apply to buttons ──────────────────────────────────────────────────
    const ALIGN_CMDS = new Set(['justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull'])
    const HDG_TAGS   = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'blockquote'])

    for (const { command, btn } of this._commands) {
      let active = false
      try {
        if (HDG_TAGS.has(command)) {
          active = blockTag === command
        } else if (ALIGN_CMDS.has(command)) {
          active = command === alignCmd
        } else {
          // Bold, italic, underline, strikethrough, lists — use queryCommandState
          active = queryFormat(command)
        }
      } catch {}
      btn.classList.toggle('kuro-popm__btn--active', active)
    }

    // Update the font-size indicator label to reflect the current selection
    this._updateSizeLabel()
    // Update the font-family picker active state for the current selection
    this._updateFontFamilyLabel()
    // Update the OL style indicator (which class is on the nearest <ol>)
    this._updateListStyleLabel()
    // Update the UL style indicator (which class is on the nearest <ul>)
    this._updateULStyleLabel()
    // Update the callout button + sub-panel active state
    this._updateCalloutActive()
    // Update the ruby button + sub-panel (reading / size) for the current selection
    this._updateRubyState()
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// ROUNDBOX MENU  (floating kmenu — appears when cursor is inside .kuro-roundbox)
// ═══════════════════════════════════════════════════════════════════════════════

export class RoundboxMenu {
  /** @param {KuroEditor} editor */
  constructor(editor) {
    this._editor = editor
    this.wysiwyg = editor.wysiwyg
    this._box    = null
    this._build()
  }

  _build() {
    this.el = createElement('div', {
      className: 'kuro-roundbox-menu',
      attrs: { role: 'toolbar', 'aria-label': tr('roundboxMenu.ariaLabel') },
    })
    this.el.style.display = 'none'

    this.el.appendChild(bindFloaterDrag(
      this.el, makeMenuIcon(ICON.roundbox, tr('roundboxMenu.makeMenuIcon')),
      () => { this._dragged = true }))
    this.el.insertBefore(
      bindFloaterDrag(this.el, makeDragGrip(), () => { this._dragged = true }), this.el.firstChild)

    // Width select
    this._widthSel = createElement('select', {
      className: 'kuro-roundbox-menu__select',
      attrs: { title: tr('roundboxMenu.title') },
    })
    for (const w of ['30%','40%','50%','60%','70%','80%','90%','100%']) {
      const opt = document.createElement('option')
      opt.value = w; opt.textContent = w
      this._widthSel.appendChild(opt)
    }
    this._widthSel.addEventListener('mousedown', e => e.stopPropagation())
    this._widthSel.addEventListener('change', () => {
      if (!this._box) return
      this._box.dataset.width = this._widthSel.value
      this._applyLayout(this._box)
      this._position()
      this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
    })
    this.el.appendChild(this._widthSel)

    // Align buttons — use same icons as popm align buttons
    this._alignBtns = []
    const alignWrap = createElement('div', { className: 'kuro-roundbox-menu__aligns' })
    for (const [align, icon, title] of [
      ['left',   ICON.alignLeft,   tr('roundboxMenu.text')],
      ['center', ICON.alignCenter, tr('roundboxMenu.text2')],
      ['right',  ICON.alignRight,  tr('roundboxMenu.text3')],
    ]) {
      const btn = createElement('button', {
        html: icon,
        attrs: { type: 'button', title, 'data-align': align },
      })
      btn.addEventListener('mousedown', e => e.stopPropagation())
      btn.addEventListener('click', (e) => {
        e.preventDefault()
        if (!this._box) return
        this._box.dataset.align = align
        this._applyLayout(this._box)
        this._alignBtns.forEach(b => b.classList.toggle('active', b.dataset.align === align))
        this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
      })
      alignWrap.appendChild(btn)
      this._alignBtns.push(btn)
    }
    this.el.appendChild(alignWrap)

    // Delete button — removes the box, promotes its children to parent
    const delBtn = createElement('button', {
      className: 'kuro-roundbox-menu__del kuro-del-btn',
      html: `${ICON.trash}<span>${tr('roundboxMenu.text4')}</span>`,   // 表現はエディタ共通（kuro-del-btn 参照）
      attrs: { type: 'button', title: tr('roundboxMenu.title2') },
    })
    delBtn.addEventListener('mousedown', e => e.stopPropagation())
    delBtn.addEventListener('click', (e) => {
      e.preventDefault()
      if (!this._box) return
      const box = this._box
      this.deactivate()
      const frag = document.createDocumentFragment()
      while (box.firstChild) frag.appendChild(box.firstChild)
      box.replaceWith(frag)
      this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
    })
    this.el.appendChild(delBtn)

    document.body.appendChild(this.el)
  }

  _applyLayout(box) {
    const width = box.dataset.width || '100%'
    const align = box.dataset.align || 'center'
    box.style.width = width
    if (align === 'left') {
      box.style.float   = 'left'
      box.style.display = ''
      box.style.margin  = '0 1em 1em 0'
    } else if (align === 'right') {
      box.style.float   = 'right'
      box.style.display = ''
      box.style.margin  = '0 0 1em 1em'
    } else {
      box.style.float   = ''
      box.style.display = 'block'
      box.style.margin  = '0 auto'
    }
  }

  activate(box) {
    this._box = box
    this._widthSel.value = box.dataset.width || '100%'
    const align = box.dataset.align || 'center'
    this._alignBtns.forEach(b => b.classList.toggle('active', b.dataset.align === align))
    this.el.style.display = 'flex'
    this._editor._setRoundboxBtnActive(true)
    this._position()
  }

  deactivate() {
    this._dragged = false   // 次に出すときは自動配置から
    this._box = null
    this.el.style.display = 'none'
    this._editor._setRoundboxBtnActive(false)
  }

  get isActive() { return !!this._box }

  _position() {
    if (!this._box) return
    if (this._dragged) return   // 手で動かした後は自動配置しない
    const boxRect = this._box.getBoundingClientRect()
    const menuH   = this.el.offsetHeight || 32
    const menuW   = this.el.offsetWidth  || 240
    const GAP     = 6
    const VPM     = 4

    // Two safe candidates — always OUTSIDE the box to never cover typed text
    const topAbove = boxRect.top    - menuH - GAP
    const topBelow = boxRect.bottom + GAP

    // Prefer above; fall back to below when there's no room
    let top = topAbove >= VPM ? topAbove : topBelow

    // Helper: does a given top position overlap with a rect?
    const overlaps = (t, r) => r && t < r.bottom + GAP && t + menuH > r.top - GAP

    // Avoid the active caret — flip to the other side of the box
    const sel = window.getSelection()
    if (sel?.rangeCount) {
      const cr = sel.getRangeAt(0).getBoundingClientRect()
      if ((cr.width || cr.height) && overlaps(top, cr)) {
        top = (top === topAbove) ? topBelow : topAbove
      }
    }

    // Avoid popm — flip to the other side of the box
    const popmEl = this._editor?.popm?.el
    if (popmEl?.classList.contains('kuro-popm--visible')) {
      const pr = popmEl.getBoundingClientRect()
      if (overlaps(top, pr)) {
        top = (top === topAbove) ? topBelow : topAbove
      }
    }

    // Avoid TableManager toolbar — RoundboxMenu has priority, so TableManager moves;
    // but also shift roundboxMenu if table menu is already placed above the box
    const tblEl = this._editor?.tableManager?.el
    if (tblEl?.classList.contains('kuro-table-menu--visible')) {
      const tblRect = tblEl.getBoundingClientRect()
      if (overlaps(top, tblRect)) {
        top = (top === topAbove) ? topBelow : topAbove
      }
    }

    // Avoid mmenu (bottom bar) — push up if needed, but stay outside the box.
    // popupBottomLimit は mmenu 非表示 (modalMenu:false) / slotted を自動で除外する
    const bLimit = popupBottomLimit(this._editor?.mmenu, VPM)
    if (top + menuH > bLimit) {
      top = topAbove >= VPM ? topAbove : bLimit - menuH
    }

    // Final viewport clamp
    top = Math.max(VPM, top)

    // Horizontal: flush to box left, clamp to viewport
    let left = boxRect.left
    if (left + menuW > window.innerWidth - 8) left = window.innerWidth - menuW - 8
    left = Math.max(VPM, left)

    // .kuro-roundbox-menu は position:fixed（viewport 基準）。top/left は
    // getBoundingClientRect 由来の viewport 座標をそのまま入れる。
    // （以前 window.scrollY を加算しており、スクロール時にメニューが画面外へ
    //   飛んで「表示されない」バグになっていた）
    this.el.style.top  = top + 'px'
    this.el.style.left = left + 'px'
  }

  destroy() { this.el.remove() }
}

// ═══════════════════════════════════════════════════════════════════════════════
// TABLE MANAGER — floating toolbar when cursor is inside a table
// ═══════════════════════════════════════════════════════════════════════════════

export class TableManager {
  /** @param {KuroEditor} editor */
  constructor(editor) {
    this.editor      = editor
    this.activeTable = null

    this.el = createElement('div', {
      className: 'kuro-table-menu',
      attrs: { role: 'toolbar', 'aria-label': tr('tableManager.ariaLabel') },
    })
    this._build()
    document.body.appendChild(this.el)

    // Track scroll of the window OR any inner scrollable ancestor (capture —
    // scroll doesn't bubble) so the floating toolbar doesn't drift away from
    // the table underneath it. Called directly (no rAF hop) — the toolbar's
    // own re-measure is cheap and this keeps it glued to the caret/table
    // instead of trailing a frame behind during fast/momentum scroll.
    this._onScroll = () => { if (this.activeTable) this._place() }
  }

  _build() {
    // ── Main button row ──────────────────────────────────────────────────
    this._mainRow = createElement('div', { className: 'kuro-table-menu__main' })

    // ⚠ ラベルは【つかんで動かす取っ手】も兼ねる。表の上に重なって編集の邪魔に
    //   なることがあるが、ボタンはどれも押した瞬間に効いてしまうので、
    //   「押しても何も起きない場所」＝ラベルを取っ手にする。
    this._mainRow.appendChild(
      bindFloaterDrag(this.el, makeDragGrip(), () => { this._dragged = true }))
    // ⚠ 文字ラベル（旧「TBL設定」）ではなく【上部ツールバーと同じアイコン】。
    //   どのメニューも同じ絵で「これは何の設定か」が分かるほうが統一感がある。
    this._dragHandle = makeMenuIcon(ICON.table, tr('tableManager.makeMenuIcon'))
    this._mainRow.appendChild(this._dragHandle)
    bindFloaterDrag(this.el, this._dragHandle, () => { this._dragged = true })
    this._mainRow.appendChild(createElement('span', { className: 'kuro-table-menu__divider' }))

    // Background color button (colored square icon + label)
    this._colorBtn = createElement('button', {
      className: 'kuro-table-menu__btn kuro-table-menu__btn--color',
      html:
        `<svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">` +
          `<rect x="0.5" y="0.5" width="12" height="12" rx="2" fill="#ef4444"/>` +
        `</svg>` +
        `<span class="kuro-table-menu__btn-label">${tr('tableManager.text')}</span>`,
      attrs: { type: 'button', title: tr('tableManager.title') },
    })
    this._colorBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._toggleColorPanel()
    })
    this._mainRow.appendChild(this._colorBtn)

    this._mainRow.appendChild(createElement('span', { className: 'kuro-table-menu__divider' }))

    // Merge buttons (disabled when there's no valid same-width/height
    // neighbor to merge with — see _updateMergeSplitBtns)
    this._mergeDownBtn = createElement('button', {
      className: 'kuro-table-menu__btn',
      html: tr('tableManager.html'),
      attrs: { type: 'button' },
    })
    this._mergeDownBtn.addEventListener('mousedown', (e) => { e.preventDefault(); this._mergeDown(); this._updateMergeSplitBtns() })
    this._mainRow.appendChild(this._mergeDownBtn)

    this._mergeRightBtn = createElement('button', {
      className: 'kuro-table-menu__btn',
      html: tr('tableManager.html2'),
      attrs: { type: 'button' },
    })
    this._mergeRightBtn.addEventListener('mousedown', (e) => { e.preventDefault(); this._mergeRight(); this._updateMergeSplitBtns() })
    this._mainRow.appendChild(this._mergeRightBtn)

    this._mainRow.appendChild(createElement('span', { className: 'kuro-table-menu__divider' }))

    // Split buttons (disabled when cell is not merged)
    this._splitDownBtn = createElement('button', {
      className: 'kuro-table-menu__btn',
      html: tr('tableManager.html3'),
      attrs: { type: 'button', disabled: '' },
    })
    this._splitDownBtn.addEventListener('mousedown', (e) => { e.preventDefault(); this._splitDown(); this._updateMergeSplitBtns() })
    this._mainRow.appendChild(this._splitDownBtn)

    this._splitRightBtn = createElement('button', {
      className: 'kuro-table-menu__btn',
      html: tr('tableManager.html4'),
      attrs: { type: 'button', disabled: '' },
    })
    this._splitRightBtn.addEventListener('mousedown', (e) => { e.preventDefault(); this._splitRight(); this._updateMergeSplitBtns() })
    this._mainRow.appendChild(this._splitRightBtn)

    this._mainRow.appendChild(createElement('span', { className: 'kuro-table-menu__divider' }))

    // Vertical align buttons
    const SVG_TOP    = `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><rect x="0.75" y="0.75" width="12.5" height="12.5" rx="1.5"/><line x1="3" y1="3.75" x2="11" y2="3.75"/><line x1="3" y1="6.25" x2="11" y2="6.25"/></svg>`
    const SVG_MIDDLE = `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><rect x="0.75" y="0.75" width="12.5" height="12.5" rx="1.5"/><line x1="3" y1="5.75" x2="11" y2="5.75"/><line x1="3" y1="8.25" x2="11" y2="8.25"/></svg>`
    const SVG_BOTTOM = `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><rect x="0.75" y="0.75" width="12.5" height="12.5" rx="1.5"/><line x1="3" y1="7.75" x2="11" y2="7.75"/><line x1="3" y1="10.25" x2="11" y2="10.25"/></svg>`
    const valignDefs = [
      { value: 'top',    title: tr('tableManager.title2'),   icon: SVG_TOP    },
      { value: 'middle', title: tr('tableManager.title3'), icon: SVG_MIDDLE },
      { value: 'bottom', title: tr('tableManager.title4'),   icon: SVG_BOTTOM },
    ]
    this._valignBtns = []
    for (const def of valignDefs) {
      const btn = createElement('button', {
        className: 'kuro-table-menu__btn kuro-table-menu__btn--valign',
        html: def.icon,
        attrs: { type: 'button', title: def.title },
      })
      btn._valignValue = def.value
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        const cell = this._cell()
        if (!cell) return
        cell.style.verticalAlign = def.value
        this._updateValignBtns()
      })
      this._valignBtns.push(btn)
      this._mainRow.appendChild(btn)
    }

    this._mainRow.appendChild(createElement('span', { className: 'kuro-table-menu__divider' }))

    // 行・列のボタン（＋ −・つかむ手・罫線）をマウスを乗せたときだけ出す。
    // マウスの無い端末では効かないので出さない。
    if (TableInserter.canHover()) {
      this._hoverBtn = createElement('button', {
        className: 'kuro-table-menu__btn kuro-table-menu__btn--valign',
        html: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 3l6.5 17 2.3-7 7-2.3z"/><path d="M14 14l6 6"/></svg>`,
        attrs: { type: 'button', title: tr('tableManager.title5') },
      })
      this._hoverBtn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        this.editor._setTableHoverButtons(!this.editor.tableInserter?.hoverMode)
      })
      this._mainRow.appendChild(this._hoverBtn)
      this._mainRow.appendChild(createElement('span', { className: 'kuro-table-menu__divider' }))
    }

    // Delete table button
    const delTableBtn = createElement('button', {
      className: 'kuro-table-menu__btn kuro-table-menu__btn--valign kuro-table-menu__btn--deltbl',
      html: `<svg width="11" height="12" viewBox="0 0 11 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="0.5,2.5 10.5,2.5"/><path d="M3.5,2.5v-1h4v1"/><path d="M1.5,2.5l.7,8h6.6l.7-8"/><line x1="4" y1="5" x2="4" y2="8.5"/><line x1="7" y1="5" x2="7" y2="8.5"/></svg>`,
      attrs: { type: 'button', title: tr('tableManager.title6') },
    })
    delTableBtn.addEventListener('mousedown', (e) => { e.preventDefault(); this._deleteTable() })
    this._mainRow.appendChild(delTableBtn)

    this.el.appendChild(this._mainRow)

    // ── Color panel ──────────────────────────────────────────────────────
    this._colorPanel = createElement('div', { className: 'kuro-table-menu__colors' })
    this._buildColorPanel()
    this.el.appendChild(this._colorPanel)
  }

  _buildColorPanel() {
    const picker = new ColorPicker({
      onPick: (color) => {
        const cell = this._cell()
        if (cell) {
          cell.style.backgroundColor = color
          // 背景を焼き込むときは読める文字色もペアで焼き込む（公開ページの
          // テーマが編集画面と違っても文字が背景に同化しないように）。
          const fg = contrastTextColor(color)
          if (fg) cell.style.color = fg
          else cell.style.removeProperty('color')
        }
        this._hideColorPanel()
      },
      onClear: () => {
        const cell = this._cell()
        if (cell) {
          cell.style.removeProperty('background-color')
          cell.style.removeProperty('color')
        }
        this._hideColorPanel()
      },
    })
    this._colorPanel.appendChild(picker.el)
  }

  _showColorPanel() { this._colorPanel.classList.add('kuro-table-menu__colors--visible') }
  _hideColorPanel() { this._colorPanel.classList.remove('kuro-table-menu__colors--visible') }
  _toggleColorPanel() {
    this._colorPanel.classList.contains('kuro-table-menu__colors--visible')
      ? this._hideColorPanel() : this._showColorPanel()
  }

  /**
   * Enable/disable merge/split buttons for the focused cell.
   * Split just needs colspan/rowspan > 1. Merge needs an actual same-width
   * (for ↓結合) or same-height (for 結合→) neighbor at the target logical
   * position — otherwise the merge would produce a non-rectangular cell and
   * corrupt the grid, so disable rather than let it no-op or corrupt.
   */
  _updateMergeSplitBtns() {
    const cell    = this._cell()
    const colspan = cellSpan(cell, 'colspan')
    const rowspan = cellSpan(cell, 'rowspan')
    this._splitRightBtn.disabled = colspan <= 1
    this._splitDownBtn.disabled  = rowspan <= 1

    const table = cell?.closest('table')
    if (!cell || !table) {
      this._mergeDownBtn.disabled  = true
      this._mergeRightBtn.disabled = true
      return
    }
    const { grid, pos } = buildTableGrid(table)
    const p = pos.get(cell)
    if (!p) {
      this._mergeDownBtn.disabled  = true
      this._mergeRightBtn.disabled = true
      return
    }
    const below = grid[p.row + rowspan]?.[p.col]
    this._mergeDownBtn.disabled = !(
      below && pos.get(below)?.col === p.col &&
      cellSpan(below, 'colspan') === colspan
    )
    const right = grid[p.row]?.[p.col + colspan]
    this._mergeRightBtn.disabled = !(
      right && pos.get(right)?.row === p.row &&
      cellSpan(right, 'rowspan') === rowspan
    )
  }

  /** ホバー表示のボタンの点灯を、いまの設定に合わせる。 */
  _syncHoverBtn(on) {
    if (!this._hoverBtn) return
    this._hoverBtn.classList.toggle('kuro-table-menu__btn--active', !!on)
    this._hoverBtn.setAttribute('aria-pressed', on ? 'true' : 'false')
    this._hoverBtn.title = on
      ? tr('tableManager.text2')
      : tr('tableManager.text3')
  }

  /** Highlight the active vertical-align button for the focused cell. */
  _updateValignBtns() {
    const cell    = this._cell()
    const current = cell?.style.verticalAlign || 'middle'
    for (const btn of this._valignBtns) {
      btn.classList.toggle('kuro-table-menu__btn--active', btn._valignValue === current)
    }
  }

  /** Show toolbar anchored above (or below) the cursor position. */
  activate(table) {
    const wasActive = this.activeTable !== null
    // 別の表へ移ったら自動配置に戻す（前の表でどけた位置を引きずらない）
    if (this.activeTable !== table) this._resetDragged()
    this.activeTable = table
    requestAnimationFrame(() => {
      this._place()
      this.el.classList.add('kuro-table-menu--visible')
      this._updateMergeSplitBtns()
      this._updateValignBtns()
    })
    if (!wasActive) document.addEventListener('scroll', this._onScroll, { capture: true, passive: true })
  }

  /**
   * popm(選択ポップアップ)の再配置・折返しに追従して置き直す。
   * popm は幅制約で 2 行以上になることがあり高さが動的に変わるため、
   * 表示時に 1 回避けるだけでは足りない。_place は毎回 **実測の** 自身の高さと
   * popm の getBoundingClientRect で避けるので、行数が何行に増えても重ならない。
   */
  reposition() {
    if (!this.activeTable) return
    requestAnimationFrame(() => {
      if (this.activeTable) this._place()
    })
  }

  /** 実測 rect ベースの位置決め本体(何度呼び直しても安全)。 */
  _place() {
    // activeTable が差し替え後の DOM から detach されている(例: ホストが setContent()
    // で別ノートを読み込んだのに畳み忘れた古い参照)と、以降の getBoundingClientRect() は
    // 全て 0 を返し、位置計算が画面左上に集まってしまう。ここで確実に畳む。
    if (!this.activeTable?.isConnected) { this.deactivate(); return }
    // 手で動かしたあとは自動配置しない（せっかくどけたのにスクロールで戻ってきたら
    // 意味がない）。別の表へ移る / 畳むときに _resetDragged() で自動へ戻す。
    if (this._dragged) return
    {
      const menuH = this.el.offsetHeight || 36
      const menuW = this.el.offsetWidth  || 200
      const GAP   = 6
      const sel   = window.getSelection()

      const caretRect = sel?.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null
      const cell = sel?.rangeCount ? findCell(sel.getRangeAt(0).startContainer) : null
      const refRect = (caretRect && caretRect.height > 0)
        ? caretRect
        : (cell?.getBoundingClientRect() ?? this.activeTable.getBoundingClientRect())

      // 1行分の高さは caret 矩形から取り、取れない場合は 20px とみなす。
      const lineH = (caretRect && caretRect.height > 0) ? caretRect.height : 20
      // 選択の「下」に置くときの余白。Android は選択ハンドル(雫型)が選択の下に
      // ぶら下がって OS が描くため、その分(約 28px)も空けてボタンが隠れないようにする。
      const belowClear = 6 + (nativeSelectionBarClearance() ? 28 : 0)

      // ── 初期位置 = **表の上端から約2行ぶん上**(2026-09-02 指示) ──────────
      // 基準をカーソル行にすると、表の中でセルを移るたびにメニューが上下して
      // 落ち着かない。表を基準にすれば、同じ表を触っている間は動かない。
      const tableRect = this.activeTable.getBoundingClientRect()
      let top = tableRect.top - menuH - lineH * 2
      // 画面の上に出てしまうときは**一番上に貼り付ける**。下へ回すと、表の
      // すぐ下 = いま打っているセルの近くに割り込んで本文を隠す(長い表ほど
      // 表の上端は画面外にあるので、下へ回す条件は普通に起きる)。
      if (top < 4) top = 4

      const overlaps = (t, r) => r && t < r.bottom + GAP && t + menuH > r.top - GAP

      // Avoid popm (text-selection popup) — prefer above it, else below the
      // caret AND the popm (popm may itself be flipped below the selection).
      const popmEl   = this.editor.popm?.el
      const popmRect = popmEl?.classList.contains('kuro-popm--visible')
        ? popmEl.getBoundingClientRect() : null
      if (popmRect && overlaps(top, popmRect)) {
        const above = popmRect.top - menuH - GAP
        top = above >= 4
          ? above
          : Math.max(refRect.bottom + belowClear, popmRect.bottom + GAP)
      }

      // Avoid roundboxMenu — position below it if overlapping
      const rbMenu = this.editor.roundboxMenu
      if (rbMenu?.isActive) {
        const rbRect = rbMenu.el.getBoundingClientRect()
        if (overlaps(top, rbRect)) {
          top = rbRect.bottom + GAP
        }
      }

      // Re-check popm after the roundbox shift — popm avoidance has the final
      // say (roundboxMenu repositions itself around the table menu afterwards).
      if (popmRect && overlaps(top, popmRect)) {
        top = popmRect.bottom + GAP
      }

      // Avoid mmenu (bottom bar) — mmenu のボタンが最優先なので最後にクランプ
      const limit = popupBottomLimit(this.editor?.mmenu)
      if (top + menuH > limit) top = Math.max(4, limit - menuH)

      const left = Math.max(4, Math.min(refRect.left, window.innerWidth - menuW - 4))

      this.el.style.top  = `${top}px`
      this.el.style.left = `${left}px`
    }
  }

  /** 自動配置に戻す（別の表へ移ったとき・畳んだとき） */
  _resetDragged() { this._dragged = false }

  deactivate() {
    // ⚠ activeTable の有無で早期 return しないこと。ホストがノートを切り替えた
    //   （setContent）直後などに「表は消えたのにメニューだけ残る」報告があった —
    //   何らかの理由で activeTable が先に null になっていると、畳む処理ごと
    //   飛ばされてしまう。表示を消すのは常に実行し、後始末だけ条件付きにする。
    this.el.classList.remove('kuro-table-menu--visible')
    this._hideColorPanel()
    this._resetDragged()
    if (!this.activeTable) return
    this.activeTable = null
    document.removeEventListener('scroll', this._onScroll, { capture: true })
  }

  // ── Selection helpers ────────────────────────────────────────────────────

  _cell() {
    const sel = window.getSelection()
    return sel?.rangeCount ? findCell(sel.getRangeAt(0).startContainer) : null
  }

  // ── Merge operations ─────────────────────────────────────────────────────
  //
  // Both use buildTableGrid() to reason in logical (row, col) coordinates
  // instead of DOM position (cellIndex / nextElementSibling / row.cells[n]).
  // Once ANY rowspan exists in the table, a later row's physical <td> list
  // skips whatever columns are covered from above — so a purely DOM-based
  // lookup silently grabs the wrong cell (or the wrong row's cell) and
  // corrupts the grid instead of merging the intended neighbor. Only merge
  // when the neighbor is a real rectangular match (same start + same
  // opposite-axis span); otherwise no-op rather than produce a jagged cell.

  _mergeRight() {
    const cell  = this._cell()
    const table = cell?.closest('table')
    if (!cell || !table) return
    const { grid, pos } = buildTableGrid(table)
    const p = pos.get(cell)
    if (!p) return
    const colspan = cellSpan(cell, 'colspan')
    const rowspan = cellSpan(cell, 'rowspan')

    const target = grid[p.row]?.[p.col + colspan]
    if (!target) return
    const tPos = pos.get(target)
    if (!tPos || tPos.row !== p.row || cellSpan(target, 'rowspan') !== rowspan) return

    const targetColspan = cellSpan(target, 'colspan')
    cell.setAttribute('colspan', String(colspan + targetColspan))
    appendCellContent(cell, target)
    target.remove()
  }

  _mergeDown() {
    const cell  = this._cell()
    const table = cell?.closest('table')
    if (!cell || !table) return
    const { rows, grid, pos } = buildTableGrid(table)
    const p = pos.get(cell)
    if (!p) return
    const colspan = cellSpan(cell, 'colspan')
    const rowspan = cellSpan(cell, 'rowspan')

    const target = grid[p.row + rowspan]?.[p.col]
    if (!target) return
    const tPos = pos.get(target)
    if (!tPos || tPos.col !== p.col || cellSpan(target, 'colspan') !== colspan) return

    const targetRowspan = cellSpan(target, 'rowspan')
    cell.setAttribute('rowspan', String(rowspan + targetRowspan))
    appendCellContent(cell, target)
    target.remove()
    // 行が空になったら消す（rowspan も合わせて縮める）
    dropEmptyTableRows(table)
  }

  /**
   * Split colspan apart. Purely within the cell's own row (insertAdjacentElement
   * after the cell), so — unlike _splitDown — DOM order already matches logical
   * order here regardless of rowspans elsewhere: no grid needed. Preserves the
   * cell's own rowspan on the new cells so a cell merged in both directions
   * doesn't lose its row-height when only its column-merge is undone.
   */
  _splitRight() {
    const cell    = this._cell()
    const colspan = cellSpan(cell, 'colspan')
    if (!cell || colspan <= 1) return
    const rowspan = cellSpan(cell, 'rowspan')
    cell.removeAttribute('colspan')
    for (let i = 1; i < colspan; i++) {
      const c = document.createElement(cell.tagName)
      c.setAttribute('contenteditable', 'true')
      c.innerHTML = '<br>'
      if (rowspan > 1) c.setAttribute('rowspan', String(rowspan))
      cell.insertAdjacentElement('afterend', c)
    }
  }

  /**
   * Split rowspan apart. Uses buildTableGrid() (computed BEFORE touching the
   * DOM, so it still reflects the cell's full original span) to find, in each
   * row being split off, the correct physical insertion point — row.cells[n]
   * would use the wrong index whenever some other rowspan in the table
   * shifts that row's physical cell count. Preserves the cell's own colspan
   * on the new cells for the same reason _splitRight preserves rowspan.
   */
  _splitDown() {
    const cell  = this._cell()
    const table = cell?.closest('table')
    if (!cell || !table) return
    const { rows, grid, pos } = buildTableGrid(table)
    const p = pos.get(cell)
    const rowspan = cellSpan(cell, 'rowspan')
    if (!p || rowspan <= 1) return
    const colspan = cellSpan(cell, 'colspan')

    cell.removeAttribute('rowspan')
    for (let dr = 1; dr < rowspan; dr++) {
      const row = rows[p.row + dr]
      if (!row) break
      // ⚠ 挿す手前は【この行から始まる】セルだけ。上の行から rowspan で垂れている
      //   セルはこの行の子ではないので、それを基準に insertBefore すると例外になり、
      //   rowspan だけ外れて行のセルが足りない表が残っていた。
      let ref = null
      for (let c = p.col + 1; c < grid[p.row + dr].length; c++) {
        const candidate = grid[p.row + dr][c]
        if (candidate && candidate !== cell && candidate.parentElement === row) { ref = candidate; break }
      }
      const newCell = document.createElement(cell.tagName)   // 見出しのセルは見出しのまま
      newCell.setAttribute('contenteditable', 'true')
      newCell.innerHTML = '<br>'
      if (colspan > 1) newCell.setAttribute('colspan', String(colspan))
      ref ? row.insertBefore(newCell, ref) : row.appendChild(newCell)
    }
  }

  _deleteTable() {
    const table = this.activeTable
    if (!table || !table.isConnected) return
    const wysiwyg = this.editor.wysiwyg
    const p = document.createElement('p')
    p.innerHTML = '<br>'
    table.before(p)
    table.remove()
    this.deactivate()
    this.editor.tableInserter.deactivate()
    wysiwyg.focus()
    window.getSelection().setBaseAndExtent(p, 0, p, 0)
    wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
  }

  destroy() { this.el.remove() }
}

// ═══════════════════════════════════════════════════════════════════════════════
// TABLE INSERTER — "+" button appears only on the border the mouse hovers over
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * セルが 1 つも無くなった行を消し、その行に掛かっていた rowspan を 1 ずつ縮める。
 * ⚠ 空の行を消すだけにしない。上から垂れていたセルの rowspan が表の外まで
 *   伸びたままになり、次に行を足すと新しい行がそのセルに覆われて表が崩れる。
 */
export function dropEmptyTableRows(table) {
  for (;;) {
    const { rows, grid } = buildTableGrid(table)
    const r = rows.findIndex((tr) => tr.cells.length === 0)
    if (r < 0) return
    const seen = new Set()
    for (const cell of grid[r] ?? []) {
      if (!cell || seen.has(cell)) continue
      seen.add(cell)
      const next = cellSpan(cell, 'rowspan') - 1
      if (next <= 1) cell.removeAttribute('rowspan')
      else           cell.setAttribute('rowspan', String(next))
    }
    rows[r].remove()
  }
}

/** 結合でセルの中身をつなぐ。空のセル（<br> だけ）は足さない・置き換える。 */
function appendCellContent(cell, from) {
  const empty = (el) => el.textContent.trim() === '' &&
    !el.querySelector('img, video, audio, iframe, table, hr, [contenteditable="false"]')
  if (empty(from)) return
  if (empty(cell)) { cell.innerHTML = from.innerHTML; return }
  cell.innerHTML += from.innerHTML
}

/** ホバー表示で、表から離れてから表のボタンを消すまで（ms）。 */
const TABLE_BTN_SLEEP_MS = 2000
/** ホバー表示で「表に近い」とみなす、表の外側の幅（px）。ボタンの並ぶ帯を含む。 */
const TABLE_BTN_REACH = 48
/** ホバー表示の入り切りを覚えておく場所（端末ごと）。 */
const TABLE_HOVER_KEY = 'kuro-editor-table-hover-buttons'

export class TableInserter {
  /**
   * @param {HTMLElement} wysiwyg
   * @param {{ onRowBorderClick?: (target,btn)=>void, onColBorderClick?: (target,btn)=>void }} [callbacks]
   */
  constructor(wysiwyg, callbacks = {}) {
    this.wysiwyg        = wysiwyg
    this.activeTable    = null
    this._currentCell   = null   // cell under cursor — drives delete button positions
    this._pendingRowIdx = null
    this._pendingColIdx = null
    this._onRowBorderClick = callbacks.onRowBorderClick
    this._onColBorderClick = callbacks.onColBorderClick
    this._editor = null   // KuroEditor が設定（mmenu を避ける位置決めに使う）
    // ホバー表示（マウスのある環境だけ）: 表に近づいたときだけボタンを出し、
    // 離れて TABLE_BTN_SLEEP_MS で消す。⚠ 消すのは見た目と押せることだけで、
    // 位置の計算は続ける（戻った瞬間に正しい場所に出す）。
    this._hoverMode  = false
    this._sleepTimer = null
    this._reorderMode  = null   // 並び替えモード中の <table>（長押しで入る）
    this._reorderStart = null
    this._reorderMoved = false
    this._pressTimer   = null

    // Container: transparent wrapper for _onDocMousedown hit-test
    this.container = createElement('div', {
      className: 'kuro-table-inserter',
      attrs: { 'aria-hidden': 'true' },
    })

    // Insert buttons — appear when mouse hovers near a border
    this.rowBtn = this._makeInsertBtn(tr('tableInserter.makeInsertBtn'), () => {
      if (this._pendingRowIdx !== null) this._insertRow(this._pendingRowIdx)
    })
    this.colBtn = this._makeInsertBtn(tr('tableInserter.makeInsertBtn2'), () => {
      if (this._pendingColIdx !== null) this._insertCol(this._pendingColIdx)
    })

    // Delete buttons — appear at the cursor's row / column
    this.rowDelBtn = this._makeDelBtn(tr('tableInserter.makeDelBtn'), () => this._deleteRow())
    this.colDelBtn = this._makeDelBtn(tr('tableInserter.makeDelBtn2'), () => this._deleteCol())

    // Move (drag-to-reorder) handles — hand icon. Row handle sits beside the
    // row-delete button (right edge, drag vertically); column handle mirrors
    // the column-delete button to the table's top edge (drag horizontally).
    this._rowDrag = null
    this._colDrag = null
    this.rowMoveBtn = this._makeMoveBtn(tr('tableInserter.makeMoveBtn'), 'row', (e) => this._startRowDrag(e))
    this.colMoveBtn = this._makeMoveBtn(tr('tableInserter.makeMoveBtn2'), 'col', (e) => this._startColDrag(e))

    // Border buttons — right (row border) / bottom (col border)
    // Clicking these opens the LinePopupMenu via the provided callbacks.
    this.rowBorderBtn = this._makeBorderBtn(tr('tableInserter.makeBorderBtn'), () => {
      if (this._pendingRowBorderIdx !== null && this._onRowBorderClick) {
        this._onRowBorderClick(
          { table: this.activeTable, axis: 'row', idx: this._pendingRowBorderIdx },
          this.rowBorderBtn,
        )
      }
    })
    this.colBorderBtn = this._makeBorderBtn(tr('tableInserter.makeBorderBtn2'), () => {
      if (this._pendingColBorderIdx !== null && this._onColBorderClick) {
        this._onColBorderClick(
          { table: this.activeTable, axis: 'col', idx: this._pendingColBorderIdx },
          this.colBorderBtn,
        )
      }
    })

    this.container.appendChild(this.rowBtn)
    this.container.appendChild(this.colBtn)
    this.container.appendChild(this.rowDelBtn)
    this.container.appendChild(this.colDelBtn)
    this.container.appendChild(this.rowBorderBtn)
    this.container.appendChild(this.colBorderBtn)
    this.container.appendChild(this.rowMoveBtn)
    this.container.appendChild(this.colMoveBtn)
    document.body.appendChild(this.container)

    this._onMouseMove = (e) => this._handleMouseMove(e)
    this._bindRowSwipe()

    // Scroll of window OR any inner container (capture — scroll doesn't bubble):
    // buttons live in a viewport-fixed layer, so they must be re-anchored to the
    // table's live rect or they get left behind. Called directly (no rAF hop) —
    // deferring to the next frame is exactly what made the buttons visibly trail
    // a frame behind during fast/momentum scroll; _syncScroll's own work (a
    // handful of getBoundingClientRect reads + style writes) is cheap enough to
    // just do inline as each scroll event arrives.
    this._onScroll = () => this._syncScroll()
  }

  /** マウスを乗せられる環境か（タッチだけの端末ではホバー表示を使わない）。 */
  static canHover() {
    try { return !!window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches } catch { return false }
  }

  /** ホバー表示の入り切り。入れても、マウスを乗せられない環境では効かない。 */
  setHoverMode(on) {
    this._hoverMode = !!on
    if (this._hoverMode && TableInserter.canHover()) {
      this._wake()
      this._scheduleSleep()
    } else {
      clearTimeout(this._sleepTimer); this._sleepTimer = null
      this.container.classList.remove('kuro-table-inserter--asleep')
    }
  }

  get hoverMode() { return this._hoverMode }

  _wake() {
    clearTimeout(this._sleepTimer); this._sleepTimer = null
    this.container.classList.remove('kuro-table-inserter--asleep')
  }

  _scheduleSleep() {
    if (this._sleepTimer || this.container.classList.contains('kuro-table-inserter--asleep')) return
    this._sleepTimer = setTimeout(() => {
      this._sleepTimer = null
      // 並べ替えのドラッグ中は消さない（掴んでいる手が消える）
      if (this._rowDrag || this._colDrag) { this._scheduleSleep(); return }
      this.container.classList.add('kuro-table-inserter--asleep')
    }, TABLE_BTN_SLEEP_MS)
  }

  activate(table) {
    const wasActive = this.activeTable !== null
    this.activeTable = table
    if (this._hoverMode && TableInserter.canHover() && !wasActive) {
      // キーボードで表に入ったときも一度は見せる（そこから 2 秒で消える）
      this._wake()
      this._scheduleSleep()
    }
    // 別の表へ移ったら並び替えモードは終わり（同じ表なら維持）
    if (this._reorderMode && this._reorderMode !== table) this._exitReorderMode()
    if (!wasActive) {
      document.addEventListener('mousemove', this._onMouseMove)
      document.addEventListener('scroll', this._onScroll, { capture: true, passive: true })
    }
  }

  /** Called every time the cursor moves within the table. */
  updateCursor(cell) {
    this._currentCell = cell
    this._updateDelBtns()
  }

  deactivate() {
    clearTimeout(this._sleepTimer); this._sleepTimer = null
    this.container.classList.remove('kuro-table-inserter--asleep')
    if (!this.activeTable) return
    this.activeTable  = null
    this._currentCell = null
    document.removeEventListener('mousemove', this._onMouseMove)
    document.removeEventListener('scroll', this._onScroll, { capture: true })
    this._hide()
  }

  /** Re-anchor all visible buttons to the table's current rect after a scroll. */
  _syncScroll() {
    const table = this.activeTable
    // detach された古いテーブルを指したまま(例: ホストが setContent() で別ノートを
    // 読み込んだのに畳み忘れた)だと、放置ではボタンが最後の位置に固まって残る。
    // 確実に畳んでおく。
    if (!table?.isConnected) { this.deactivate(); return }
    const tableRect = table.getBoundingClientRect()
    const rows  = Array.from(table.querySelectorAll('tr'))
    const colX  = this._logicalColBorders(tableRect)
    const BTN = 9
    const BBT = 12
    const GAP = 5

    // Same border geometry as _handleMouseMove; `!= null` also skips the
    // undefined-until-first-hover border indices.
    const rowBorderY = (i) => i === 0 ? tableRect.top
      : i >= rows.length ? tableRect.bottom
      : rows[i].getBoundingClientRect().top
    const colBorderX = (i) => colX[Math.min(i, colX.length - 1)] ?? tableRect.right

    if (this._pendingRowIdx != null && rows.length) {
      this.rowBtn.style.left = `${Math.round(tableRect.left - BTN * 2 - GAP)}px`
      this.rowBtn.style.top  = `${Math.round(rowBorderY(this._pendingRowIdx) - BTN)}px`
    }
    if (this._pendingRowBorderIdx != null && rows.length) {
      this.rowBorderBtn.style.left = `${Math.round(tableRect.right + GAP)}px`
      this.rowBorderBtn.style.top  = `${Math.round(rowBorderY(this._pendingRowBorderIdx) - BBT)}px`
    }
    if (this._pendingColIdx != null && colX.length) {
      this.colBtn.style.left = `${Math.round(colBorderX(this._pendingColIdx) - BTN)}px`
      this.colBtn.style.top  = `${Math.round(tableRect.top - BTN * 2 - GAP)}px`
    }
    if (this._pendingColBorderIdx != null && colX.length) {
      this.colBorderBtn.style.left = `${Math.round(colBorderX(this._pendingColBorderIdx) - BBT)}px`
      this.colBorderBtn.style.top  = `${Math.round(tableRect.bottom + GAP)}px`
    }
    this._updateDelBtns()
  }

  _makeInsertBtn(title, onClick) {
    // 「+」を SVG で描画。フォント依存の縦ズレを排除してピクセル単位で中心に揃える。
    const icon = `<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">` +
      `<rect x="0" y="4" width="10" height="2" rx="1" fill="currentColor"/>` +
      `<rect x="4" y="0" width="2" height="10" rx="1" fill="currentColor"/>` +
    `</svg>`
    const btn = createElement('button', {
      className: 'kuro-table-insert-btn',
      html: icon,
      attrs: { type: 'button', title },
    })
    btn.style.display = 'none'
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); onClick() })
    return btn
  }

  _makeDelBtn(title, onClick) {
    // 「−」を SVG で描画。文字「−」はフォントごとに baseline が違って中心ズレが起きやすい。
    const icon = `<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">` +
      `<rect x="1" y="4" width="8" height="2" rx="1" fill="currentColor"/>` +
    `</svg>`
    const btn = createElement('button', {
      className: 'kuro-table-delete-btn',
      html: icon,
      attrs: { type: 'button', title },
    })
    btn.style.display = 'none'
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); onClick() })
    return btn
  }

  /** Build a drag-to-reorder handle (hand icon). `axis` drives the CSS cursor/modifier class. */
  _makeMoveBtn(title, axis, onMouseDown) {
    const icon =
      `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
        `stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
        `<path d="M18 12.5V8a1.5 1.5 0 0 0-3 0v3.5"/>` +
        `<path d="M15 11V6a1.5 1.5 0 0 0-3 0v5.5"/>` +
        `<path d="M12 11.5V7a1.5 1.5 0 0 0-3 0v7.5"/>` +
        `<path d="M9 14.5l-1.8-2.1a1.4 1.4 0 0 0-2.1 1.9L8 18.3c1.2 1.7 3 2.7 5.6 2.7 4 0 6.4-2.6 6.4-6.5v-3"/>` +
      `</svg>`
    const btn = createElement('button', {
      className: `kuro-table-move-btn kuro-table-move-btn--${axis}`,
      html: icon,
      attrs: { type: 'button', title },
    })
    btn.style.display = 'none'
    // ⚠ mousedown ではなく pointerdown。タッチでは mousedown/mousemove が
    //   「指を離したあと」にしか合成されないので、mouse 系だけだと
    //   【スマホでつかんでも動かない】。pointer 系はマウスも指も同じ経路で来る。
    btn.addEventListener('pointerdown', onMouseDown)
    // 指の縦ドラッグをページスクロールに持っていかれないように
    btn.style.touchAction = 'none'
    return btn
  }

  /**
   * Build a border button. Clicking opens the LinePopupMenu via callback.
   * Icon = square with a single inner dashed line (matches the supplied design).
   */
  _makeBorderBtn(title, onClick) {
    const icon = ICON.border
    const btn = createElement('button', {
      className: 'kuro-table-border-btn',
      html: icon,
      attrs: { type: 'button', title },
    })
    btn.style.display = 'none'
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); onClick() })
    return btn
  }

  /** Position delete / move buttons based on the cursor's current row / column. */
  _updateDelBtns() {
    if (!this.activeTable || !this._currentCell) {
      this.rowDelBtn.style.display  = 'none'
      this.colDelBtn.style.display  = 'none'
      this.rowMoveBtn.style.display = 'none'
      this.colMoveBtn.style.display = 'none'
      return
    }
    // activeTable / _currentCell が detach された旧 DOM を指していると、
    // getBoundingClientRect() は全て 0 を返し、ボタンが画面左上に集まって見える
    // (ホストが setContent() で別ノートを読み込んだのに畳み忘れた場合など)。
    if (!this.activeTable.isConnected || !this._currentCell.isConnected) {
      this.deactivate()
      return
    }
    const table     = this.activeTable
    const tableRect = table.getBoundingClientRect()
    const rowRect   = this._currentCell.closest('tr')?.getBoundingClientRect()
    const cellRect  = this._currentCell.getBoundingClientRect()
    const BTN  = 9
    const GAP  = 5
    const MGAP = 6   // gap between a delete button and its stacked move handle

    // ⚠ 表の外に置けるとは限らない。編集領域が画面いっぱいになるスマホでは、
    //   表の右端＝画面の右端なので「右の外」に置くと【画面外で押せない】。
    //   外に出せないぶんだけ内側（罫線の上）へ寄せる — 罫線に重なってでも
    //   押せることを優先する（押せないボタンは無いのと同じ）。
    const SIZE = BTN * 2
    const clampX = (x) => Math.max(4, Math.min(x, window.innerWidth - SIZE - 4))
    const clampY = (y) =>
      Math.max(4, Math.min(y, popupBottomLimit(this._editor?.mmenu) - SIZE))

    if (rowRect) {
      this.rowDelBtn.style.display = 'flex'
      this.rowDelBtn.style.left = `${Math.round(clampX(tableRect.right + GAP))}px`
      this.rowDelBtn.style.top  = `${Math.round(clampY(rowRect.top + rowRect.height / 2 - BTN))}px`
    }

    this.colDelBtn.style.display = 'flex'
    this.colDelBtn.style.left = `${Math.round(clampX(cellRect.left + cellRect.width / 2 - BTN))}px`
    this.colDelBtn.style.top  = `${Math.round(clampY(tableRect.bottom + GAP))}px`

    // Move handles are hidden when there's nothing to reorder against, or
    // when the table has merged cells — a whole-row/column move can't
    // safely account for rowspan/colspan without corrupting the grid.
    const rowCount  = table.querySelectorAll('tr').length
    const colCount  = table.querySelector('tr')?.cells.length ?? 0
    const hasMerged = !!table.querySelector('[rowspan],[colspan]')

    if (rowRect && rowCount > 1 && !hasMerged && !this._colDrag) {
      this.rowMoveBtn.style.display = 'flex'
      this.rowMoveBtn.style.left = `${Math.round(clampX(tableRect.right + GAP))}px`
      this.rowMoveBtn.style.top  = `${Math.round(clampY(rowRect.top + rowRect.height / 2 - BTN - (BTN * 2 + MGAP)))}px`
    } else {
      this.rowMoveBtn.style.display = 'none'
    }

    if (colCount > 1 && !hasMerged && !this._rowDrag) {
      this.colMoveBtn.style.display = 'flex'
      this.colMoveBtn.style.left = `${Math.round(clampX(cellRect.left + cellRect.width / 2 - BTN))}px`
      this.colMoveBtn.style.top  = `${Math.round(clampY(tableRect.top - GAP - BTN * 2))}px`
    } else {
      this.colMoveBtn.style.display = 'none'
    }
  }

  /**
   * 行を削除する。rowspan を考慮:
   *  ① 上の行から rowspan で削除対象を覆っているセル → rowspan を 1 減らす
   *  ② 削除対象の行に rowspan>1 のセルがある → rowspan-1 で次の行に複製
   *  ③ 行を remove
   */
  _deleteRow(target = null) {
    const row   = target ?? this._currentCell?.closest('tr')
    const table = row?.closest('table') ?? this.activeTable
    if (!row || !table) return
    if (table.querySelectorAll('tr').length <= 1) { this._deleteTable(); return }

    const allRows = Array.from(table.querySelectorAll('tr'))
    const rowIdx  = allRows.indexOf(row)
    // 論理列は①で rowspan を減らす前に取る（減らした後だと下の行の列がずれる）
    const { pos } = buildTableGrid(table)

    // ① 上の行から張り出している rowspan を 1 減らす
    for (let i = 0; i < rowIdx; i++) {
      for (const cell of Array.from(allRows[i].cells)) {
        const rs = cellSpan(cell, 'rowspan')
        if (i + rs > rowIdx) {
          const next = rs - 1
          if (next <= 1) cell.removeAttribute('rowspan')
          else           cell.setAttribute('rowspan', String(next))
        }
      }
    }

    // ② 削除対象の行に rowspan>1 のセルがあれば、次の行に「実体を引き継ぐ」
    const nextRow = allRows[rowIdx + 1]
    if (nextRow) {
      // 位置は論理列で決める（cellIndex は左に rowspan があるとずれる）
      for (const cell of Array.from(row.cells)) {
        const rs = cellSpan(cell, 'rowspan')
        if (rs > 1) {
          const clone = cell.cloneNode(true)
          const next  = rs - 1
          if (next <= 1) clone.removeAttribute('rowspan')
          else           clone.setAttribute('rowspan', String(next))
          const col    = pos.get(cell)?.col ?? 0
          const target = Array.from(nextRow.cells)
            .find((c) => (pos.get(c)?.col ?? -1) > col)
          if (target) nextRow.insertBefore(clone, target)
          else        nextRow.appendChild(clone)
        }
      }
    }

    row.remove()
    this._currentCell = null
    this._updateDelBtns()
  }

  /**
   * 列を削除する。論理グリッド（buildTableGrid）の列 colIdx に掛かるセルを
   * 1 つずつ処理する:
   *  ① colspan>1 のセル → colspan を 1 減らす（起点でも、左から覆っていても）
   *  ② それ以外 → remove（rowspan のセルも 1 回だけ。下の行は触らない）
   * ⚠ cellIndex や行ごとの物理セルの数え上げで列を決めない。上の行から
   *   rowspan で垂れているセルは下の行の cells に居ないので、その行では
   *   1 つ右のセル（＝別の列）を消してしまい、表が崩れる。
   */
  _deleteCol() {
    const cell  = this._currentCell
    const table = this.activeTable
    if (!cell || !table) return
    const { grid, pos } = buildTableGrid(table)
    const colIdx = pos.get(cell)?.col
    if (colIdx == null) return
    const nCols = Math.max(0, ...grid.map((r) => r.length))
    if (nCols <= 1) return

    const done = new Set()
    for (const row of grid) {
      const c = row[colIdx]
      if (!c || done.has(c)) continue
      done.add(c)
      const cs = cellSpan(c, 'colspan')
      if (cs > 1) {
        const next = cs - 1
        if (next <= 1) c.removeAttribute('colspan')
        else           c.setAttribute('colspan', String(next))
      } else {
        c.remove()
      }
    }
    // 上の行の rowspan に覆われた行は、その列のセルが消えると空になる（空の <tr> を残さない）
    dropEmptyTableRows(table)
    // 列を消したら <col> も 1 本消す（挿入と対称。放置すると幅の合計が
    // 100% を割り、table-layout:fixed の表が右に痩せる）
    this._colgroupDelete(table, colIdx)
    this._currentCell = null
    this._updateDelBtns()
  }

  // ── Row / column reordering (drag via the hand-icon move handles) ─────────
  //
  // Pattern mirrors _bindCodeBlockDrag(): a thin indicator shows the drop
  // position live as the mouse moves (cheap DOM reads, no per-frame layout
  // animation), the actual DOM move happens once on mouseup, and the target
  // row/column gets a bold inset outline (not border, so cell box size never
  // shifts) as "grabbed" feedback. Disabled whenever the table has merged
  // cells (rowspan/colspan) — moving a whole <tr> or column slice can't
  // safely account for spans without corrupting the grid.

  /** 閲覧モードでは列幅ドラッグ等と同じく無効化する。 */
  get _dragEnabled() { return this.wysiwyg.getAttribute('contenteditable') === 'true' }

  _startRowDrag(e, targetRow = null) {
    if ((e.button ?? 0) !== 0 || !this._dragEnabled) return
    const row   = targetRow ?? this._currentCell?.closest('tr')
    const table = row?.closest('table') ?? this.activeTable
    if (!table || !row) return
    const rows = Array.from(table.querySelectorAll('tr'))
    if (rows.length <= 1) return
    e.preventDefault?.()
    e.stopPropagation?.()

    this._rowDrag = true
    row.classList.add('kuro-table-row--grabbed')
    document.body.classList.add('kuro-row-dragging')
    this._updateDelBtns()   // hide the column move handle while a row drag is in progress

    const indicator = createElement('div', { className: 'kuro-table-row-indicator' })
    let dropTarget = null   // { el: <tr>, before: boolean }

    const getDropTarget = (clientY) => {
      for (const r of rows) {
        if (r === row) continue
        const rect = r.getBoundingClientRect()
        if (clientY <= rect.top + rect.height / 2) return { el: r, before: true }
      }
      const others = rows.filter(r => r !== row)
      const last = others[others.length - 1]
      return last ? { el: last, before: false } : null
    }

    const onMove = (ev) => {
      dropTarget = getDropTarget(ev.clientY)
      if (!dropTarget) { indicator.remove(); return }
      const r = dropTarget.el.getBoundingClientRect()
      const t = table.getBoundingClientRect()
      indicator.style.left  = `${Math.round(t.left)}px`
      indicator.style.width = `${Math.round(t.width)}px`
      indicator.style.top   = `${Math.round(dropTarget.before ? r.top : r.bottom) - 1}px`
      if (!indicator.isConnected) document.body.appendChild(indicator)
    }

    const onUp = () => {
      row.classList.remove('kuro-table-row--grabbed')
      document.body.classList.remove('kuro-row-dragging')
      indicator.remove()
      if (dropTarget) {
        dropTarget.before ? dropTarget.el.before(row) : dropTarget.el.after(row)
      }
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
      document.removeEventListener('pointercancel', onUp)
      this._rowDrag = false
      this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
      this._updateDelBtns()
    }

    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', onUp)
    document.addEventListener('pointercancel', onUp)
  }

  _startColDrag(e) {
    if (e.button !== 0 || !this._dragEnabled) return
    const table = this.activeTable
    const cell  = this._currentCell
    if (!table || !cell) return
    const colIdx = cell.cellIndex
    if (colIdx < 0) return
    const firstRow = table.querySelector('tr')
    const colCount = firstRow?.cells.length ?? 0
    if (colCount <= 1) return
    e.preventDefault()
    e.stopPropagation()

    this._colDrag = true
    const colCells = Array.from(table.querySelectorAll('tr')).map(r => r.cells[colIdx]).filter(Boolean)
    colCells.forEach(c => c.classList.add('kuro-table-col--grabbed'))
    document.body.classList.add('kuro-col-dragging')
    this._updateDelBtns()   // hide the row move handle while a column drag is in progress

    const indicator = createElement('div', { className: 'kuro-table-col-indicator' })
    let dropIdx = null   // insert-before index, computed against the pre-move column order

    const getDropIndex = (clientX) => {
      const cells = Array.from(firstRow.cells)
      for (let i = 0; i < cells.length; i++) {
        if (i === colIdx) continue
        const r = cells[i].getBoundingClientRect()
        if (clientX <= r.left + r.width / 2) return i
      }
      return cells.length
    }

    const onMove = (ev) => {
      dropIdx = getDropIndex(ev.clientX)
      const cells = Array.from(firstRow.cells)
      const t = table.getBoundingClientRect()
      const x = dropIdx >= cells.length
        ? cells[cells.length - 1].getBoundingClientRect().right
        : cells[dropIdx].getBoundingClientRect().left
      indicator.style.left   = `${Math.round(x) - 1}px`
      indicator.style.top    = `${Math.round(t.top)}px`
      indicator.style.height = `${Math.round(t.height)}px`
      if (!indicator.isConnected) document.body.appendChild(indicator)
    }

    const onUp = () => {
      colCells.forEach(c => c.classList.remove('kuro-table-col--grabbed'))
      document.body.classList.remove('kuro-col-dragging')
      indicator.remove()
      if (dropIdx !== null && dropIdx !== colIdx && dropIdx !== colIdx + 1) {
        this._moveColumn(table, colIdx, dropIdx)
      }
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
      document.removeEventListener('pointercancel', onUp)
      this._colDrag = false
      this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
      this._updateDelBtns()
    }

    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', onUp)
    document.addEventListener('pointercancel', onUp)
  }

  /**
   * Move column `fromIdx` to sit before the cell that was originally at
   * `toIdx` (both indices refer to the pre-move column order). Reorders
   * every row's cell and, if present, the matching <colgroup><col> so
   * per-column widths keep following their column.
   */
  _moveColumn(table, fromIdx, toIdx) {
    for (const row of table.querySelectorAll('tr')) {
      const cells = Array.from(row.cells)
      const cell  = cells[fromIdx]
      if (!cell) continue
      const ref = cells[toIdx]
      cell.remove()
      if (ref && ref !== cell) row.insertBefore(cell, ref)
      else row.appendChild(cell)
    }
    const cg   = table.querySelector('colgroup')
    const colN = table.querySelector('tr')?.cells.length ?? 0
    if (cg && cg.children.length === colN) {
      const cols = Array.from(cg.children)
      const col  = cols[fromIdx]
      const ref  = cols[toIdx]
      if (col) {
        col.remove()
        if (ref && ref !== col) cg.insertBefore(col, ref)
        else cg.appendChild(col)
      }
    }
  }

  /**
   * 論理の列の境目の x 座標（0 = 左端 … nCols = 右端）。どの行でもその列から始まる
   * セルが無い境目（全行で横に結合されている所）は null（挿す場所として出さない）。
   */
  _logicalColBorders(tableRect) {
    const { grid, pos } = buildTableGrid(this.activeTable)
    const nCols = Math.max(0, ...grid.map((r) => r.length))
    const xs = new Array(nCols + 1).fill(null)
    xs[0] = tableRect.left
    xs[nCols] = tableRect.right
    for (const [cell, p] of pos) {
      if (p.col > 0 && p.col < nCols && xs[p.col] == null) {
        xs[p.col] = cell.getBoundingClientRect().left
      }
    }
    return xs
  }

  _handleMouseMove(e) {
    if (!this.activeTable) return

    const tableRect = this.activeTable.getBoundingClientRect()
    const mx  = e.clientX
    const my  = e.clientY

    if (this._hoverMode && TableInserter.canHover()) {
      // 表とボタンの並ぶ帯（表の外側 TABLE_BTN_REACH px）の中なら出す
      const R = TABLE_BTN_REACH
      const near = mx >= tableRect.left - R && mx <= tableRect.right + R &&
                   my >= tableRect.top - R  && my <= tableRect.bottom + R
      if (near) this._wake()
      else this._scheduleSleep()
    }
    const BTN = 9    // half of + button (18px)
    const BBT = 12   // half of border-cycle button (24px)
    const GAP = 5
    const THR = 10

    const rows = Array.from(this.activeTable.querySelectorAll('tr'))
    if (!rows.length) return

    // ── Row border detection (left zone: + button area + table width) ─────
    // The + button sits to the LEFT of the table edge; the border-cycle
    // button mirrors it to the RIGHT of the table edge so the same horizontal
    // mouse zone shows both.
    const inRowZone = mx >= tableRect.left - BTN * 2 - GAP
                   && mx <= tableRect.right + BBT * 2 + GAP
                   && my >= tableRect.top  - BTN
                   && my <= tableRect.bottom + BTN

    if (inRowZone) {
      let found = false
      for (let i = 0; i <= rows.length; i++) {
        const borderY = i === 0 ? tableRect.top
          : i === rows.length  ? tableRect.bottom
          : rows[i].getBoundingClientRect().top
        if (Math.abs(my - borderY) <= THR) {
          this._pendingRowIdx = i
          this.rowBtn.style.display = 'flex'
          this.rowBtn.style.left = `${Math.round(tableRect.left - BTN * 2 - GAP)}px`
          this.rowBtn.style.top  = `${Math.round(borderY - BTN)}px`

          // Border button on the right side of the SAME row border
          this._pendingRowBorderIdx = i
          this.rowBorderBtn.style.display = 'flex'
          this.rowBorderBtn.style.left = `${Math.round(tableRect.right + GAP)}px`
          this.rowBorderBtn.style.top  = `${Math.round(borderY - BBT)}px`
          found = true
          break
        }
      }
      if (!found) {
        this.rowBtn.style.display = 'none'; this._pendingRowIdx = null
        this.rowBorderBtn.style.display = 'none'; this._pendingRowBorderIdx = null
      }
    } else {
      this.rowBtn.style.display = 'none'
      this._pendingRowIdx = null
      this.rowBorderBtn.style.display = 'none'
      this._pendingRowBorderIdx = null
    }

    // ── Column border detection (top zone: + button area + table height) ──
    // ⚠ 境目は【論理の列】で数える。1 行目の cells で数えると、1 行目に横の結合が
    //   あるとき番号が論理の列とずれ、_insertCol が別の場所（結合セルの中）に挿す。
    const colX = this._logicalColBorders(tableRect)
    const inColZone = mx >= tableRect.left  - BTN
                   && mx <= tableRect.right + BTN
                   && my >= tableRect.top   - BTN * 2 - GAP
                   && my <= tableRect.bottom + BBT * 2 + GAP

    if (inColZone) {
      let found = false
      for (let i = 0; i < colX.length; i++) {
        const borderX = colX[i]
        if (borderX == null) continue
        if (Math.abs(mx - borderX) <= THR) {
          this._pendingColIdx = i
          this.colBtn.style.display = 'flex'
          this.colBtn.style.left = `${Math.round(borderX - BTN)}px`
          this.colBtn.style.top  = `${Math.round(tableRect.top - BTN * 2 - GAP)}px`

          // Border button below the SAME column border
          this._pendingColBorderIdx = i
          this.colBorderBtn.style.display = 'flex'
          this.colBorderBtn.style.left = `${Math.round(borderX - BBT)}px`
          this.colBorderBtn.style.top  = `${Math.round(tableRect.bottom + GAP)}px`
          found = true
          break
        }
      }
      if (!found) {
        this.colBtn.style.display = 'none'; this._pendingColIdx = null
        this.colBorderBtn.style.display = 'none'; this._pendingColBorderIdx = null
      }
    } else {
      this.colBtn.style.display = 'none'
      this._pendingColIdx = null
      this.colBorderBtn.style.display = 'none'
      this._pendingColBorderIdx = null
    }
  }

  _hide() {
    this.rowBtn.style.display       = 'none'
    this.colBtn.style.display       = 'none'
    this.rowDelBtn.style.display    = 'none'
    this.colDelBtn.style.display    = 'none'
    this.rowBorderBtn.style.display = 'none'
    this.colBorderBtn.style.display = 'none'
    this.rowMoveBtn.style.display   = 'none'
    this.colMoveBtn.style.display   = 'none'
    this._pendingRowIdx = null
    this._pendingColIdx = null
    this._pendingRowBorderIdx = null
    this._pendingColBorderIdx = null
  }

  // ── Row / column insertion ────────────────────────────────────────────────
  //
  // ⚠ 行・列の挿入は【論理グリッド】(buildTableGrid) で考えること。
  //   row.cells[i] は i 列目のセルではない — 手前の colspan や上の行から
  //   垂れてくる rowspan があると、物理セル数は論理列数より少なくなる。
  //   セル番号のまま挿すと行ごとにセル数が食い違い、表が崩れる。
  // ⚠ 列の増減は <colgroup> と必ずセットで行うこと。列幅をドラッグすると
  //   TableResizer が colgroup を作り table-layout:fixed が効くので、<col> を
  //   足さずに列だけ足すと新しい列の幅が 0 になって表が壊れる（これが
  //   「縦の列を追加すると表が壊れる」の実体）。

  /** 新規セル（ヘッダー行の概念は廃止済みなので常に <td>）。 */
  _newCell() {
    const cell = document.createElement('td')
    cell.setAttribute('contenteditable', 'true')
    cell.innerHTML = '<br>'
    return cell
  }

  _insertRow(index) {
    const table = this.activeTable
    if (!table) return
    const { rows, grid } = buildTableGrid(table)
    if (!rows.length) return
    const nCols = Math.max(0, ...grid.map((r) => r.length))   // 1 行目が短い表もある
    const at    = Math.max(0, Math.min(index, rows.length))

    const newRow = document.createElement('tr')
    const grown  = new Set()
    for (let c = 0; c < nCols; c++) {
      // 境界をまたぐ rowspan セルは分割せず 1 行ぶん伸ばす
      // （ユーザーが結合したセルを勝手に割らない）
      if (at > 0 && at < rows.length && grid[at - 1][c] && grid[at - 1][c] === grid[at][c]) {
        const spanned = grid[at - 1][c]
        if (!grown.has(spanned)) {
          grown.add(spanned)
          spanned.setAttribute('rowspan',
            String(cellSpan(spanned, 'rowspan') + 1))
        }
        continue   // この列は伸ばしたセルが覆うので新しいセルは要らない
      }
      newRow.appendChild(this._newCell())
    }

    if (at >= rows.length) rows[rows.length - 1].insertAdjacentElement('afterend', newRow)
    else                   rows[at].insertAdjacentElement('beforebegin', newRow)
  }

  _insertCol(index) {
    const table = this.activeTable
    if (!table) return
    const { rows, grid, pos } = buildTableGrid(table)
    if (!rows.length) return
    const nCols = Math.max(0, ...grid.map((r) => r.length))
    const at    = Math.max(0, Math.min(index, nCols))

    const grown = new Set()
    for (let r = 0; r < rows.length; r++) {
      // 境界をまたぐ colspan セルは分割せず 1 列ぶん広げる
      if (at > 0 && at < nCols && grid[r][at - 1] && grid[r][at - 1] === grid[r][at]) {
        const spanned = grid[r][at - 1]
        if (!grown.has(spanned)) {
          grown.add(spanned)
          spanned.setAttribute('colspan',
            String(cellSpan(spanned, 'colspan') + 1))
        }
        continue
      }
      // 挿入位置は「論理列 at 以降で最初に この行から始まる セル」の前。
      // rowspan で上から垂れているセルは物理セル列に居ないので、
      // cells[at] ではなく論理位置 (pos) で探す
      const ref = Array.from(rows[r].cells).find((c) => (pos.get(c)?.col ?? -1) >= at)
      const cell = this._newCell()
      if (ref) rows[r].insertBefore(cell, ref)
      else     rows[r].appendChild(cell)
    }

    this._colgroupInsert(table, at, nCols)
  }

  /**
   * colgroup があるテーブルに列を 1 本足す。既存列は比率を保ったまま
   * 新しい列のぶんだけ縮め、合計が 100% のままになるようにする。
   * colgroup が無いテーブル（列幅を一度も触っていない）は何もしない。
   */
  _colgroupInsert(table, at, nCols) {
    const cg = table.querySelector('colgroup')
    if (!cg || !cg.children.length) return
    const cols  = Array.from(cg.children)
    const share = 100 / (nCols + 1)
    const scale = (100 - share) / 100
    for (const c of cols) {
      const w = parseFloat(c.style.width) || (100 / cols.length)
      c.style.width = `${(w * scale).toFixed(4)}%`
    }
    const col = document.createElement('col')
    col.style.width = `${share.toFixed(4)}%`
    cg.insertBefore(col, cols[at] ?? null)
  }

  /**
   * 列を 1 本消したときの colgroup 側の後始末。消えた列の幅を残りへ
   * 比例配分し直す（放置すると合計が 100% を割り、fixed レイアウトの
   * 表が右に痩せる）。
   */
  _colgroupDelete(table, at) {
    const cg = table.querySelector('colgroup')
    if (!cg || cg.children.length <= 1) return
    const col = cg.children[at]
    if (!col) return
    const gone = parseFloat(col.style.width) || 0
    col.remove()
    const rest = 100 - gone
    if (rest <= 0) return
    for (const c of Array.from(cg.children)) {
      const w = parseFloat(c.style.width) || 0
      c.style.width = `${(w / rest * 100).toFixed(4)}%`
    }
  }

  // ── スワイプで行を削除（指の環境だけ）───────────────────────────────────
  //
  // 基本は「−」ボタン。これは【追加の近道】で、18px の丸を指で正確に狙うのが
  // 辛い環境のための逃げ道。
  // ⚠ pointerType === 'touch' のときだけ動かす。マウスの横ドラッグは本文の範囲
  //   選択なので、奪うと文字が選べなくなる。
  // ⚠ 横スクロールする表では乗っ取らない（表を横に送るジェスチャと衝突する）。
  // ⚠ 縦の動きが勝っていたらページスクロールに譲る。方向が決まるまで
  //   preventDefault しない（判定前に潰すとスクロールが効かなくなる）。
  // ⚠ 閲覧モードでは動かさない（contenteditable が切れていることで判定する）。
  _bindRowSwipe() {
    const MIN = 12          // ここまで動いたら「横に振っている」と見なす
    let st = null           // { row, x0, y0, w, engaged, pointerId }

    const reset = (row, animate) => {
      if (!row) return
      row.style.transition = animate
        ? 'transform .18s ease, opacity .18s ease, background-color .18s ease' : ''
      row.style.transform  = ''
      row.style.opacity    = ''
      row.style.backgroundColor = ''
      row.classList.remove('kuro-table-row--will-delete')
      if (animate) setTimeout(() => { row.style.cssText = '' }, 200)
    }

    this._onSwipeStart = (e) => {
      if (e.pointerType !== 'touch' || !this.wysiwyg.isContentEditable) return
      const row = e.target.closest?.('tr')
      if (!row || !this.wysiwyg.contains(row)) return
      const table = row.closest('table')

      // 並び替えモード中は、どの行でもそのままつかんで動かせる（ハンドル不要）。
      // ⚠ モードに入った時点で table を touch-action:none にしてある。ここで
      //   初めてブラウザから縦の動きを奪える — ジェスチャの許可はタッチ開始時に
      //   確定するので、ドラッグが始まってから none にしても間に合わない。
      if (this._reorderMode && this._reorderMode === table) {
        this._reorderMoved = false
        this._reorderStart = { x: e.clientX, y: e.clientY }
        this._startRowDrag(e, row)
        return
      }
      // 横スクロールできる表＝横ジェスチャは「表を送る」ためのもの
      const scroller = table?.parentElement
      if (scroller && scroller.scrollWidth > scroller.clientWidth + 1) return
      if (table && table.querySelectorAll('tr').length <= 1) return   // 最後の 1 行は消さない
      st = { row, x0: e.clientX, y0: e.clientY, w: row.getBoundingClientRect().width,
             engaged: false, pointerId: e.pointerId }

      // 長押し（動かさずに 500ms）→ 並び替えモード。指で小さなハンドルを狙えない
      // 端末のための入口で、ハンドルは今までどおり残る。
      clearTimeout(this._pressTimer)
      this._pressTimer = setTimeout(() => {
        if (!st || st.engaged) return          // 横に振っていたら（＝削除）入らない
        st = null                               // スワイプ判定は捨てる
        this._enterReorderMode(table)
      }, 500)
    }

    this._onSwipeMove = (e) => {
      if (this._reorderMode && this._reorderStart) {
        // モード中のドラッグ量を覚えておく（指を離したとき「タップ」か判断する）
        if (Math.abs(e.clientX - this._reorderStart.x) > 8 ||
            Math.abs(e.clientY - this._reorderStart.y) > 8) this._reorderMoved = true
      }
      if (!st || e.pointerId !== st.pointerId) return
      const dx = e.clientX - st.x0
      const dy = e.clientY - st.y0
      // 動いた時点で長押しは無効（スクロールかスワイプの意図）
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(this._pressTimer)
      if (!st.engaged) {
        if (Math.abs(dy) > Math.abs(dx)) { st = null; return }   // 縦 = スクロール
        if (Math.abs(dx) < MIN) return
        st.engaged = true
        st.row.style.transition = ''
      }
      e.preventDefault()                       // 以降はキャレット移動もスクロールもさせない
      const shift = Math.min(0, dx)            // 左方向だけ
      // 進み具合を【色】で見せる。どこまで振れば消えるのかが分からないと、
      // 手前で離して「消えない」/ 行き過ぎて「消えた」の両方が起きる。
      const ratio = Math.min(1, Math.abs(shift) / this._swipeThreshold(st.w))
      st.row.style.transform = `translateX(${shift}px)`
      st.row.style.opacity   = String(1 - 0.25 * ratio)
      st.row.style.backgroundColor = `rgba(239, 68, 68, ${(0.06 + 0.44 * ratio).toFixed(3)})`
      // しきい値を越えた＝離せば消える。枠を出して「もう消える」と分かるようにする
      st.row.classList.toggle('kuro-table-row--will-delete', ratio >= 1)
    }

    this._onSwipeEnd = (e) => {
      clearTimeout(this._pressTimer)
      // モード中に「動かさず離した」＝ただのタップ → モードを抜ける。
      // 抜け道を分かりやすく 1 つに保つ（タップすれば元の編集に戻る）。
      if (this._reorderMode && this._reorderStart && !this._reorderMoved) {
        this._reorderStart = null
        this._exitReorderMode()
        return
      }
      this._reorderStart = null
      if (!st || (e.pointerId !== undefined && e.pointerId !== st.pointerId)) return
      const { row } = st
      const done = st.engaged &&
        Math.abs(Math.min(0, e.clientX - st.x0)) >= this._swipeThreshold(st.w)
      st = null
      if (!done) { reset(row, true); return }
      // 消す前に画面外まで送る（消えたことが分かる）。戻したいときは Undo。
      row.style.transition = 'transform .15s ease, opacity .15s ease'
      row.style.transform  = `translateX(-${Math.round(row.getBoundingClientRect().width)}px)`
      row.style.opacity    = '0'
      setTimeout(() => {
        row.style.cssText = ''       // 消えなかったとき（Undo 後）に備えて必ず戻す
        this._deleteRow(row)
      }, 150)
    }

    // ⚠ モードの出口は【選択状態に頼らない】。選択が一瞬外れただけで解除されると
    //   「長押ししたのに掴めない」になる。表の外を触ったかどうかで判断する。
    this._onDocPointerDown = (e) => {
      if (this._reorderMode && !this._reorderMode.contains(e.target)) this._exitReorderMode()
    }
    document.addEventListener('pointerdown', this._onDocPointerDown, true)

    this.wysiwyg.addEventListener('pointerdown', this._onSwipeStart)
    this.wysiwyg.addEventListener('pointermove', this._onSwipeMove, { passive: false })
    this.wysiwyg.addEventListener('pointerup', this._onSwipeEnd)
    this.wysiwyg.addEventListener('pointercancel', () => { if (st) { reset(st.row, true); st = null } })
  }

  /**
   * スワイプ削除のしきい値（px）。行幅の 50%・最低 120px。
   * 一般的な実装（Android の ItemTouchHelper / Compose の SwipeToDismiss が 0.5、
   * Flutter の Dismissible が 0.4）に合わせた重さで、うっかり触れた程度では消えない。
   * ⚠ 軽くすると「意図せず本文が消える」— 消えるより残るほうが安全。
   */
  _swipeThreshold(rowWidth) { return Math.max(120, rowWidth * 0.5) }

  /**
   * 並び替えモードに入る（長押しの結果）。
   * ⚠ table を touch-action:none にするのがこのモードの本体。ブラウザは
   *   タッチ開始時に「このジェスチャで何を許すか」を確定するので、ドラッグが
   *   始まってから奪おうとしても遅い。先にモードへ入れてから掴んでもらう。
   */
  _enterReorderMode(table) {
    if (!table || this._reorderMode === table) return
    this._exitReorderMode()
    this._reorderMode = table
    table.classList.add('kuro-table--reorder')
    table.style.touchAction = 'none'
  }

  _exitReorderMode() {
    const t = this._reorderMode
    if (!t) return
    this._reorderMode = null
    t.classList.remove('kuro-table--reorder')
    t.style.removeProperty('touch-action')
    if (!t.getAttribute('style')) t.removeAttribute('style')
  }

  destroy() {
    clearTimeout(this._pressTimer)
    clearTimeout(this._sleepTimer)
    this._exitReorderMode()
    document.removeEventListener('pointerdown', this._onDocPointerDown, true)
    document.removeEventListener('mousemove', this._onMouseMove)
    this.wysiwyg.removeEventListener('pointerdown', this._onSwipeStart)
    this.wysiwyg.removeEventListener('pointermove', this._onSwipeMove)
    this.wysiwyg.removeEventListener('pointerup', this._onSwipeEnd)
    this.container.remove()
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// LINE POPUP MENU — opened from a row/col border-cycle button
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Floating popup for setting border line styles.
 *
 * Layout:
 *   ── top row ──   3 scope icons:
 *     [outer]   [inner]   [single]
 *
 *   ── bottom rows ── 4 style choices (icon + label):
 *     ┄ 点線    │ 細線    ┃ 普通線   ▌太線
 *
 * Opening rules:
 *   - Anchored near the rect of the border-cycle button that opened it.
 *   - Closes on outside click, on selection change, or when opened again.
 */
export class LinePopupMenu {
  /** @param {KuroEditor|null} [editor] - mmenu 回避の位置決めに使う（省略可） */
  constructor(editor = null) {
    this._editor = editor
    this._target = null         // { table, axis: 'row'|'col', idx } passed from caller
    this._scope  = 'single'
    this._lastBorder = null     // last picked border style (e.g. '2px solid')
    this._currentColor = null   // last picked color (null = use neutral.500 default)

    this.el = createElement('div', {
      className: 'kuro-line-popm',
      attrs: { role: 'dialog', 'aria-label': tr('linePopupMenu.ariaLabel') },
    })
    this._build()
    document.body.appendChild(this.el)
  }

  _build() {
    // ── Scope row ─────────────────────────────────────────────────────────
    const scopeRow = createElement('div', { className: 'kuro-line-popm__row kuro-line-popm__scope-row' })
    scopeRow.appendChild(bindFloaterDrag(this.el, makeDragGrip(), () => { this._dragged = true }))
    scopeRow.appendChild(bindFloaterDrag(
      this.el, makeMenuIcon(ICON.border, tr('linePopupMenu.makeMenuIcon')), () => { this._dragged = true }))

    const scopes = [
      { value: 'outer',  title: tr('linePopupMenu.title'), icon: `<svg width="18" height="18" viewBox="0 0 18 18"><rect x="2" y="2" width="14" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>` },
      { value: 'inner',  title: tr('linePopupMenu.title2'), icon: `<svg width="18" height="18" viewBox="0 0 18 18"><rect x="2" y="2" width="14" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1" opacity="0.35"/><line x1="9" y1="2" x2="9" y2="16" stroke="currentColor" stroke-width="2"/><line x1="2" y1="9" x2="16" y2="9" stroke="currentColor" stroke-width="2"/></svg>` },
      { value: 'single', title: tr('linePopupMenu.title3'), icon: `<svg width="18" height="18" viewBox="0 0 18 18"><rect x="2" y="2" width="14" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1" opacity="0.35"/><line x1="9" y1="2" x2="9" y2="16" stroke="currentColor" stroke-width="2"/></svg>` },
    ]
    this._scopeBtns = {}
    for (const { value, title, icon } of scopes) {
      const btn = createElement('button', {
        className: 'kuro-line-popm__scope-btn',
        html: icon,
        attrs: { type: 'button', title, 'data-scope': value },
      })
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        this._scope = value
        this._updateScopeActive()
      })
      this._scopeBtns[value] = btn
      scopeRow.appendChild(btn)
    }
    this.el.appendChild(scopeRow)

    // ── Color row (shared ColorPicker) ───────────────────────────────────
    // Picking a color re-applies the last-chosen style with the new color
    // (so user can change just the color without re-clicking a style).
    this._colorPicker = new ColorPicker({
      onPick: (color) => {
        this._currentColor = color
        if (this._lastBorder) this._applyStyle(this._lastBorder)
      },
      onClear: () => {
        this._currentColor = null
        if (this._lastBorder) this._applyStyle(this._lastBorder)
      },
    })
    this._colorPicker.el.classList.add('kuro-line-popm__colors')
    this.el.appendChild(this._colorPicker.el)

    // ── Style rows ────────────────────────────────────────────────────────
    const styleList = createElement('div', { className: 'kuro-line-popm__styles' })
    const styles = [
      { key: 'dotted', label: tr('linePopupMenu.label'),   border: '1px dotted',  preview: '<svg width="40" height="6"><line x1="0" y1="3" x2="40" y2="3" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2 2"/></svg>' },
      { key: 'thin',   label: tr('linePopupMenu.label2'),   border: '1px solid',   preview: '<svg width="40" height="6"><line x1="0" y1="3" x2="40" y2="3" stroke="currentColor" stroke-width="1"/></svg>' },
      { key: 'normal', label: tr('linePopupMenu.label3'), border: '2px solid',   preview: '<svg width="40" height="6"><line x1="0" y1="3" x2="40" y2="3" stroke="currentColor" stroke-width="2"/></svg>' },
      { key: 'bold',   label: tr('linePopupMenu.label4'),   border: '3px solid',   preview: '<svg width="40" height="6"><line x1="0" y1="3" x2="40" y2="3" stroke="currentColor" stroke-width="3.5"/></svg>' },
    ]
    for (const { key, label, border, preview } of styles) {
      const btn = createElement('button', {
        className: 'kuro-line-popm__style-btn',
        html: `<span class="kuro-line-popm__preview">${preview}</span><span class="kuro-line-popm__label">${label}</span>`,
        attrs: { type: 'button', title: label, 'data-style': key },
      })
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        this._lastBorder = border
        this._applyStyle(border)
      })
      styleList.appendChild(btn)
    }
    this.el.appendChild(styleList)
  }

  _updateScopeActive() {
    for (const [value, btn] of Object.entries(this._scopeBtns)) {
      btn.classList.toggle('kuro-line-popm__scope-btn--active', value === this._scope)
    }
  }

  /** Apply the chosen border style to the current scope (using the current color). */
  _applyStyle(borderBase) {
    const t = this._target
    if (!t) return
    // Compose: "<width> <style>" + " <color>" if a color has been picked
    const border = this._currentColor ? `${borderBase} ${this._currentColor}` : borderBase

    const { table, axis, idx } = t
    // ⚠ 罫線の位置は【論理グリッド】で決める。row.cells[i] は i 列目ではなく、
    //   上の行の rowspan に覆われた行では cells[colCount-1] が右端のセルでもない
    //   （結合のある表で、右端・境目の線が引かれない／隣の列に引かれていた）。
    //   境目をまたいで結合したセルには、その境目の線を引かない。
    const { grid, pos } = buildTableGrid(table)
    const nRows = grid.length
    const nCols = Math.max(0, ...grid.map((r) => r.length))
    for (const [cell, p] of pos) {
      const top    = p.row
      const bottom = p.row + cellSpan(cell, 'rowspan')
      const left   = p.col
      const right  = p.col + cellSpan(cell, 'colspan')
      if (this._scope === 'outer') {
        if (top === 0)         cell.style.borderTop    = border
        if (bottom >= nRows)   cell.style.borderBottom = border
        if (left === 0)        cell.style.borderLeft   = border
        if (right >= nCols)    cell.style.borderRight  = border
      } else if (this._scope === 'inner') {
        if (top > 0)           cell.style.borderTop    = border
        if (bottom < nRows)    cell.style.borderBottom = border
        if (left > 0)          cell.style.borderLeft   = border
        if (right < nCols)     cell.style.borderRight  = border
      } else if (axis === 'row') {
        // single: only the border at `idx` on the given axis
        if (top === idx)                                  cell.style.borderTop    = border
        if (bottom === idx || (idx >= nRows && bottom >= nRows)) cell.style.borderBottom = border
      } else {
        if (left === idx)                                 cell.style.borderLeft   = border
        if (right === idx || (idx >= nCols && right >= nCols))  cell.style.borderRight  = border
      }
    }
  }

  /**
   * Open the popup near the given anchor element.
   * @param {{ table, axis: 'row'|'col', idx: number }} target
   * @param {HTMLElement} anchorEl - the border-cycle button that triggered this
   */
  open(target, anchorEl) {
    this._target = target
    // Fresh state every time the popup opens
    this._scope        = 'single'
    this._lastBorder   = null
    this._currentColor = null
    this._updateScopeActive()

    this.el.classList.add('kuro-line-popm--visible')

    // Measure & position
    // 手で動かした後は位置を触らない（どけた場所に留める）
    if (this._dragged) return
    requestAnimationFrame(() => {
      const aRect = anchorEl.getBoundingClientRect()
      const popW  = this.el.offsetWidth  || 220
      const popH  = this.el.offsetHeight || 140
      const GAP   = 6
      const M     = 4  // viewport margin
      // 下限は mmenu（下部バー）の上端まで — 重なるとボタンが押せない
      const limit = popupBottomLimit(this._editor?.mmenu, M)

      let top, left
      if (target.axis === 'row') {
        // 行ボタン: 通常は右に表示。 右がはみ出るなら左に。
        top  = Math.max(M, Math.min(aRect.top + aRect.height / 2 - popH / 2, limit - popH))
        left = aRect.right + GAP
        if (left + popW > window.innerWidth - M) left = aRect.left - popW - GAP
      } else {
        // 列ボタン: 通常はアンカー中央に揃えて下に表示。
        //   水平: 中央 → 右端はみ出し → 左寄せ → 左端はみ出し
        //   垂直: 下 → はみ出すなら上
        left = aRect.left + aRect.width / 2 - popW / 2
        if (left + popW > window.innerWidth - M) left = window.innerWidth - popW - M
        if (left < M) left = M
        top  = aRect.bottom + GAP
        if (top + popH > limit) top = aRect.top - popH - GAP
      }

      // 最終クランプ: どの軸でも viewport 内 (mmenu の上) に収める
      left = Math.max(M, Math.min(left, window.innerWidth - popW - M))
      top  = Math.max(M, Math.min(top,  limit - popH))

      this.el.style.top  = `${top}px`
      this.el.style.left = `${left}px`
    })
  }

  close() {
    this._dragged = false   // 次に開くときは自動配置から
    this.el.classList.remove('kuro-line-popm--visible')
    this._target = null
  }

  get isVisible() {
    return this.el.classList.contains('kuro-line-popm--visible')
  }

  destroy() { this.el.remove() }
}

// ═══════════════════════════════════════════════════════════════════════════════
// TABLE RESIZER — drag vertical borders to resize column widths (% based)
// ═══════════════════════════════════════════════════════════════════════════════

export class TableResizer {
  /** @param {HTMLElement} wysiwyg */
  constructor(wysiwyg) {
    this.wysiwyg   = wysiwyg
    this._resizing = false
    this._colIdx   = -1
    this._startX   = 0
    this._table    = null
    this._widths   = []
    this._THR      = 6   // px proximity to vertical border to activate resize cursor

    this._onMove = (e) => this._handleMove(e)
    this._onDown = (e) => this._handleDown(e)
    this._onDrag = (e) => this._handleDrag(e)
    this._onUp   = ()  => this._handleUp()

    wysiwyg.addEventListener('mousemove', this._onMove)
    wysiwyg.addEventListener('mousedown', this._onDown)
  }

  // ── Border detection ─────────────────────────────────────────────────────

  /**
   * Scan all tables in the wysiwyg — ANY <table>, not just .kuro-table.
   * Returns { table, colIdx } when the mouse is within THR px of a vertical
   * column border, or null when no border is nearby.
   *
   * ⚠ Class-scoping this to '.kuro-table' broke resize on real content: old
   * saved notes hold tables pasted before paste-normalization existed, so
   * they carry no class — yet content.css styles bare tables identically
   * ('.kuro-content table') and every OTHER table tool (merge, delete,
   * row/col move — all via closest('table')) works on them. The user sees a
   * perfectly normal table where only resize is dead. Match the rest of the
   * tooling and accept any table.
   *
   * Column positions come from buildTableGrid(), NOT from the first row's
   * physical cells — a colspan cell in row 1 covers one or more boundaries,
   * making them undetectable from that row alone (the drag "stops working"
   * as soon as the user merges header cells). For each logical boundary we
   * take the right edge of any cell that actually ends there, whatever row
   * it lives in; only a boundary spanned by EVERY row (no visible edge at
   * all) stays undraggable, which is also the visually correct behavior.
   */
  _findBorder(mx, my) {
    for (const table of this.wysiwyg.querySelectorAll('table')) {
      const tRect = table.getBoundingClientRect()
      if (my < tRect.top || my > tRect.bottom) continue
      if (mx < tRect.left - this._THR || mx > tRect.right + this._THR) continue

      const { grid, pos } = buildTableGrid(table)
      const colCount = grid[0]?.length ?? 0

      // borderX[i] = x of the boundary between logical col i and i+1
      const borderX = new Map()
      for (const [cell, p] of pos) {
        const cs  = cellSpan(cell, 'colspan')
        const end = p.col + cs - 1   // last logical column this cell covers
        if (!borderX.has(end)) borderX.set(end, cell.getBoundingClientRect().right)
      }

      for (let i = 0; i < colCount - 1; i++) {
        const x = borderX.get(i)
        if (x !== undefined && Math.abs(mx - x) <= this._THR) {
          return { table, colIdx: i }
        }
      }
    }
    return null
  }

  // ── Mouse handlers ───────────────────────────────────────────────────────

  /** 閲覧モード (contenteditable=false) では列幅ドラッグも編集なので効かせない。 */
  get _enabled() { return this.wysiwyg.getAttribute('contenteditable') === 'true' }

  _handleMove(e) {
    if (this._resizing) return
    this.wysiwyg.style.cursor =
      (this._enabled && this._findBorder(e.clientX, e.clientY)) ? 'col-resize' : ''
  }

  _handleDown(e) {
    if (!this._enabled) return
    const hit = this._findBorder(e.clientX, e.clientY)
    if (!hit) return
    e.preventDefault()
    this.onStart?.()   // 履歴の区切り（打ちかけを確定。離したときに onEnd で 1 手にする）

    this._resizing = true
    this._table    = hit.table
    this._colIdx   = hit.colIdx
    this._startX   = e.clientX
    // 順序が重要: 先に【現在の描画幅】を実測して colgroup を作り(=fixed 化しても
    // 幅が変わらない初期値を確定)、その後で kuro-table クラスを付与する。
    this._widths   = this._initColWidths()

    // 正規クラスへ収斂: kuro-table が無いと table-layout:fixed が効かず、
    // auto レイアウトでは colgroup の % 幅が確実に反映されない(ドラッグしても
    // 内容幅に引っ張られて戻る)。見た目は .kuro-content table と同一ルール
    // なので付与しても変化しない。列幅リサイズはユーザーの明示的な編集なので、
    // ここでのクラス付与が dirty / undo 履歴に載るのも正しい挙動。
    hit.table.classList.add('kuro-table')

    document.addEventListener('mousemove', this._onDrag)
    document.addEventListener('mouseup',   this._onUp)
    document.body.classList.add('kuro-col-resizing')
  }

  _handleDrag(e) {
    if (!this._resizing) return
    const tableW = this._table.getBoundingClientRect().width
    if (!tableW) return

    const delta = (e.clientX - this._startX) / tableW * 100
    const MIN   = 5   // minimum column width %

    let a = this._widths[this._colIdx]     + delta
    let b = this._widths[this._colIdx + 1] - delta
    const total = this._widths[this._colIdx] + this._widths[this._colIdx + 1]

    if (a < MIN) { a = MIN; b = total - MIN }
    if (b < MIN) { b = MIN; a = total - MIN }

    const cols = this._table.querySelector('colgroup')?.children
    if (!cols) return
    cols[this._colIdx].style.width     = `${a.toFixed(2)}%`
    cols[this._colIdx + 1].style.width = `${b.toFixed(2)}%`
  }

  _handleUp() {
    if (!this._resizing) return
    this._resizing = false
    document.removeEventListener('mousemove', this._onDrag)
    document.removeEventListener('mouseup',   this._onUp)
    document.body.classList.remove('kuro-col-resizing')
    this.wysiwyg.style.cursor = ''
    this.onEnd?.()
  }

  // ── colgroup management ──────────────────────────────────────────────────

  /**
   * Ensure the table has a <colgroup> with one <col> per LOGICAL column.
   * If it doesn't exist yet, build one from the columns' CURRENT rendered
   * widths (equal split only as a fallback) — so a table whose columns were
   * laid out by content (auto layout / no colgroup yet) keeps its exact
   * shape at grab-start instead of visibly snapping to an equal split the
   * moment table-layout:fixed kicks in.
   * Returns the current widths as an array of numbers (%).
   *
   * The column count comes from buildTableGrid(), not firstRow.cells.length —
   * a colspan cell in row 1 makes the physical cell count smaller than the
   * logical column count, which would build a colgroup that misaligns every
   * <col> after the merged one.
   */
  _initColWidths() {
    const { grid, pos } = buildTableGrid(this._table)
    const n = grid[0]?.length ?? 0
    if (!n) return []

    let cg = this._table.querySelector('colgroup')
    if (!cg || cg.children.length !== n) {
      cg?.remove()
      const widths = this._measureColWidths(n, pos)
      cg = document.createElement('colgroup')
      for (let i = 0; i < n; i++) {
        const col = document.createElement('col')
        col.style.width = `${(widths ? widths[i] : 100 / n).toFixed(4)}%`
        cg.appendChild(col)
      }
      this._table.insertBefore(cg, this._table.firstChild)
    }

    return Array.from(cg.children).map(col => parseFloat(col.style.width) || (100 / n))
  }

  /**
   * Measure the rendered width (%) of each of the n logical columns from
   * cell rects: boundary x = right edge of any cell ending at that logical
   * column. Returns null when a boundary is spanned in every row (no
   * measurable edge) — caller falls back to an equal split.
   */
  _measureColWidths(n, pos) {
    const tRect = this._table.getBoundingClientRect()
    if (!tRect.width) return null
    const edges = new Array(n + 1).fill(null)
    edges[0] = tRect.left
    edges[n] = tRect.right
    for (const [cell, p] of pos) {
      const cs  = cellSpan(cell, 'colspan')
      const end = p.col + cs
      if (end < n && edges[end] === null) edges[end] = cell.getBoundingClientRect().right
    }
    if (edges.some((x) => x === null)) return null
    const widths = []
    for (let i = 0; i < n; i++) widths.push((edges[i + 1] - edges[i]) / tRect.width * 100)
    return widths
  }

  destroy() {
    this.wysiwyg.removeEventListener('mousemove', this._onMove)
    this.wysiwyg.removeEventListener('mousedown', this._onDown)
    document.removeEventListener('mousemove', this._onDrag)
    document.removeEventListener('mouseup',   this._onUp)
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// TABLE OF CONTENTS — auto-generated from heading elements
// ═══════════════════════════════════════════════════════════════════════════════

export class TableOfContents {
  /**
   * @param {HTMLElement} panelEl  - the nav element that receives ToC HTML
   * @param {HTMLElement} contentEl - the WYSIWYG contenteditable div
   */
  constructor(panelEl, contentEl) {
    this.panelEl   = panelEl
    this.contentEl = contentEl
    this._update   = debounce(() => this._doUpdate(), 250)

    // 折りたたみ状態 (見出しの並び順の Set)
    this._collapsed = new Set()
    // 行 → 見出し要素。目次から本文へ飛ぶのに id を使わないので参照で持つ
    this._targets = []

    this._observer = new MutationObserver(this._update)
    this._observer.observe(contentEl, { childList: true, subtree: true, characterData: true })

    this._doUpdate()
  }

  _doUpdate() {
    const headings = Array.from(this.contentEl.querySelectorAll('h1,h2,h3,h4,h5'))
    // Auto show/hide based on headings, but respect user's explicit hide (kuro-toc--user-hidden)
    if (!this.panelEl.classList.contains('kuro-toc--user-hidden')) {
      this.panelEl.classList.toggle('kuro-toc--hidden', headings.length === 0)
    }
    if (headings.length === 0) return

    // ⚠ 見出しに id を書き込まない（v2.37.0〜）。
    //
    // かつてはここで `id="kuro-h-<連番>"` を本文 DOM へ振っていた。目次は
    // 【本文を映すビュー】であって本文の内容ではないのに、その副作用が
    // getContent() に乗って保存 HTML と公開ページまで流れていた。連番なので
    // 見出しを 1 つ足すだけで以降が全部ずれ、共有できるアンカーにもならず、
    // data-bid を持たないブロックでは mergeBlocks の鍵（= ブロックの HTML）
    // にまで揺れが混ざる。公開ページ用の安定した見出し id は、テキストから
    // 引ける publish 時の仕事（ホスト側。KuroCMS は src/headings.ts）。
    //
    // 目次から本文へ飛ぶのは要素参照で足りる（href は要らない）。行の同一性は
    // 並び順で持つ — 旧実装の `kuro-h-<連番>` も結局は並び順だったので、
    // 折りたたみ状態の持ち方は変わらない。
    const items = headings.map((h, i) => ({
      el: h,
      key: String(i),
      level: parseInt(h.tagName[1], 10),
    }))
    this._targets = headings
    for (let i = 0; i < items.length; i++) {
      const next = items[i + 1]
      items[i].hasChildren = !!(next && next.level > items[i].level)
    }

    let html = '<p class="kuro-toc__title">' + tr('tableOfContents.text') + '</p>'
    for (const it of items) {
      const indent = (it.level - 1) * 10
      const collapsed = this._collapsed.has(it.key)
      const toggle = it.hasChildren
        ? `<button class="kuro-toc__toggle ${collapsed ? 'kuro-toc__toggle--collapsed' : ''}" data-toc-key="${it.key}" aria-label="${collapsed ? tr('tableOfContents.text2') : tr('tableOfContents.text3')}">▾</button>`
        : `<span class="kuro-toc__toggle-spacer"></span>`
      // ⚠ 見出しテキストはユーザー入力。'<' を含む見出しで目次が壊れないよう必ず
      //   エスケープする（本文の HTML をそのまま流し込む場所ではない）。
      const label = _escapeHtml(it.el.textContent || tr('tableOfContents.text4'))
      html +=
        `<div class="kuro-toc__row" data-toc-key="${it.key}" data-toc-level="${it.level}" style="padding-left:${indent + 4}px">` +
          toggle +
          `<button type="button" class="kuro-toc__item kuro-toc__item--h${it.level}" data-toc-key="${it.key}">${label}</button>` +
        `</div>`
    }

    this.panelEl.innerHTML = html
    this._applyCollapse()

    // スクロール (見出しクリック)。飛び先は id ではなく【要素そのもの】。
    this.panelEl.querySelectorAll('.kuro-toc__item').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault()
        const target = this._targets[Number(btn.dataset.tocKey)]
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    })

    // 折りたたみトグル
    this.panelEl.querySelectorAll('.kuro-toc__toggle').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        const key = btn.dataset.tocKey
        if (this._collapsed.has(key)) this._collapsed.delete(key)
        else                          this._collapsed.add(key)
        this._doUpdate()
      })
    })
  }

  /**
   * Hide rows that are below a collapsed parent.
   * 線形に走査して、 collapsed の見出しの level より深い行を hidden に。
   * 次に同レベル以下の行が出たら hidden を解除。
   */
  _applyCollapse() {
    const rows = Array.from(this.panelEl.querySelectorAll('.kuro-toc__row'))
    let hideBelow = null    // この level より深いものを hide
    for (const row of rows) {
      const level = parseInt(row.dataset.tocLevel, 10)
      const key   = row.dataset.tocKey

      if (hideBelow !== null && level > hideBelow) {
        row.classList.add('kuro-toc__row--hidden')
      } else {
        row.classList.remove('kuro-toc__row--hidden')
        hideBelow = null
      }
      if (this._collapsed.has(key)) {
        hideBelow = hideBelow === null ? level : Math.min(hideBelow, level)
      }
    }
  }

  destroy() {
    this._observer.disconnect()
    this._targets = []
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// EMOJI PANEL
// ═══════════════════════════════════════════════════════════════════════════════

export class EmojiPanel {
  /**
   * @param {function(string): void} onSelect - called with the chosen emoji
   */
  constructor(onSelect) {
    this.onSelect = onSelect
    this.el = createElement('div', {
      className: 'kuro-emoji-panel',
      attrs: { role: 'dialog', 'aria-label': tr('emojiPanel.ariaLabel') },
    })
    this._build()
    document.body.appendChild(this.el)
  }

  _build() {
    const grid = createElement('div', { className: 'kuro-emoji-grid' })
    for (const emoji of EMOJI_LIST) {
      const btn = createElement('button', {
        className: 'kuro-emoji-btn',
        html: emoji,
        attrs: { type: 'button', title: emoji, 'aria-label': emoji },
      })
      btn.addEventListener('click', () => { this.onSelect(emoji); this.hide() })
      grid.appendChild(btn)
    }
    this.el.appendChild(grid)
  }

  /**
   * Show panel anchored below `anchorEl` — flipped above when it would run off
   * the bottom of the viewport (the anchor may be an mmenu button that floats
   * at the very bottom of the screen; below-anchor would be entirely off-screen).
   */
  show(anchorEl) {
    const rect = anchorEl.getBoundingClientRect()
    // Element is always laid out (hidden via opacity) → offsetHeight is live
    const h = this.el.offsetHeight || 288
    let top = rect.bottom + 8
    if (top + h > window.innerHeight - 4) top = Math.max(4, rect.top - h - 8)
    const w = this.el.offsetWidth || 320
    const left = Math.max(4, Math.min(rect.left, window.innerWidth - w - 4))
    this.el.style.top  = `${top}px`
    this.el.style.left = `${left}px`
    this.el.classList.add('kuro-emoji-panel--visible')
  }

  hide() { this.el.classList.remove('kuro-emoji-panel--visible') }

  toggle(anchorEl) {
    this.el.classList.contains('kuro-emoji-panel--visible')
      ? this.hide() : this.show(anchorEl)
  }

  destroy() { this.el.remove() }
}

// ═══════════════════════════════════════════════════════════════════════════════
// HR COLOR PANEL — 水平線は色を選んでから引く
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * 水平線ボタンで開く色の選び場。選んだ瞬間に線を引く（選ばずに閉じれば何も入らない）。
 *
 * 「標準」はテーマの線の色（`--kuro-hr`）。色を焼き込まないので、公開ページの
 * テーマが変わっても線はそのテーマの色で出る。色を選んだときだけ
 * `border-top-color` を書く — 文字色と同じく、書き手が選んだ色はそのまま残る。
 */
export class HrColorPanel {
  /** @param {function(string|null): void} onPick  色（標準なら null） */
  constructor(onPick) {
    this.onPick = onPick
    this.el = createElement('div', {
      className: 'kuro-emoji-panel kuro-hr-panel',
      attrs: { role: 'dialog', 'aria-label': tr('hrColorPanel.ariaLabel') },
    })
    const head = createElement('div', { className: 'kuro-hr-panel__head' })
    head.appendChild(createElement('span', { className: 'kuro-hr-panel__title', html: tr('hrColorPanel.ariaLabel') }))
    const base = createElement('button', {
      className: 'kuro-hr-panel__base',
      html: tr('hrColorPanel.html'),
      attrs: { type: 'button', title: tr('hrColorPanel.title') },
    })
    base.addEventListener('mousedown', (e) => { e.preventDefault(); this.hide(); this.onPick(null) })
    head.appendChild(base)
    this.el.appendChild(head)
    this.picker = new ColorPicker({
      allowClear: false,
      onPick: (color) => { this.hide(); this.onPick(color) },
    })
    this.el.appendChild(this.picker.el)
    document.body.appendChild(this.el)
  }

  /** EmojiPanel と同じ置き方（下に入らなければ上へ返す）。 */
  show(anchorEl) {
    const rect = anchorEl.getBoundingClientRect()
    const h = this.el.offsetHeight || 320
    let top = rect.bottom + 8
    if (top + h > window.innerHeight - 4) top = Math.max(4, rect.top - h - 8)
    const w = this.el.offsetWidth || 320
    const left = Math.max(4, Math.min(rect.left, window.innerWidth - w - 4))
    this.el.style.top  = `${top}px`
    this.el.style.left = `${left}px`
    this.el.classList.add('kuro-emoji-panel--visible')
  }

  hide() { this.el.classList.remove('kuro-emoji-panel--visible') }

  get visible() { return this.el.classList.contains('kuro-emoji-panel--visible') }

  toggle(anchorEl) { this.visible ? this.hide() : this.show(anchorEl) }

  destroy() { this.el.remove() }
}

// ═══════════════════════════════════════════════════════════════════════════════
// LINK EDIT POPUP — shown when the caret sits on / next to a link
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Floating popup with two stacked fields (表示テキスト / URL) for editing the
 * link the caret is on or adjacent to. Every keystroke is applied to the <a>
 * immediately (auto-save, no save button); the popup closes when the caret
 * moves away (driven by KuroEditor._updateLinkEditContext on selectionchange).
 */
export class LinkEditPopup {
  /** @param {KuroEditor} editor */
  constructor(editor) {
    this.editor = editor
    this.activeLink = null
    // ツールバーの 🔗 から開いた「新規リンク」状態で保持するキャレット位置。
    // URL が入るまで <a> を作らないので、この間 activeLink は null のまま。
    this._pendingRange = null
    // 「ツールバーから作りかけのリンク」セッション中か（下記 _apply のカード判定用）
    this._isNew        = false
    // 削除直後に隣のリンクで自動再オープンしないための抑止期限 (epoch ms)
    this._reopenBlockedUntil = 0
    this.el = createElement('div', {
      className: 'kuro-link-edit',
      attrs: { role: 'dialog', 'aria-label': tr('linkEditPopup.ariaLabel') },
    })
    this._textInput = this._makeField(tr('linkEditPopup.makeField'))
    this._textRow   = this._textInput.closest('.kuro-link-edit__row')
    // 入力中は欄を消さない (_syncCardUi) ので、抜けた時点で実態に合わせ直す
    this._textInput.addEventListener('blur', () => {
      const a = this.activeLink
      if (a?.isConnected) this._syncCardUi(a.classList.contains('kuro-url-card'))
    })
    this._urlInput  = this._makeField('URL')
    // カード表示を明示するチェックボックス。ON = 表題なし [[URL|]] 記法へ、
    // OFF = 通常のテキストリンクへ切り替える(内部的には writeLinkParts に委譲)。
    // チェックボックス自体が挙動を説明しているので、補足の説明文は置かない。
    // 同じ行の右端に 🗑 (リンク削除) を並べる。
    this._cardToggle = this._makeCardToggle()
    // ボタンの切り替えはホストが選んだときだけ(buttonUi)。[[button:…]] の描画・保存は常に効く
    this._buttonToggle = editor.options?.buttonUi ? this._makeButtonToggle() : null
    this._jumpBtn   = this._makeJumpButton()
    document.body.appendChild(this.el)
  }

  /**
   * 🗑 — リンクを削除する。リンクだけを消した結果その行 (li / p / 見出し)
   * が空になるなら行ごと畳む（出典リストのような「1 行 1 リンク」で空行が残らない）。
   * 文中のリンクを消したときは周囲のテキストを保ったままリンクだけが消える。
   */
  _makeDeleteButton() {
    const btn = createElement('button', {
      className: 'kuro-link-edit__delete',
      html: ICON.trash,
      attrs: { type: 'button', title: tr('linkEditPopup.title'), 'aria-label': tr('linkEditPopup.title') },
    })
    // mousedown を潰さないと caret が動いて selectionchange → close() が先に走る
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); this._deleteLink() })
    return btn
  }

  _deleteLink() {
    const a = this.activeLink
    // まだ本文に差し込んでいない新規リンク → 何も消さずにキャンセル
    if (!a && this._pendingRange) { this.close(); return }
    if (!a?.isConnected) return
    const wysiwyg = this.editor.wysiwyg
    if (!wysiwyg.contains(a)) return

    // 行ごと畳んでよいブロック。td/th は「セルごと消す」わけにいかないので対象外
    const block = a.closest('li, p, h1, h2, h3, h4, h5, h6, blockquote')
    // リンクが消えた後に caret を置く位置。空テキストノードは HTML には出ない
    const marker = document.createTextNode('')
    a.before(marker)
    a.remove()

    let caret = marker
    const collapsible = block
      && wysiwyg.contains(block)
      && !block.textContent.trim()
      && !block.querySelector('img, iframe, video, audio, table')
    if (collapsible) {
      const list = block.tagName === 'LI' ? block.parentElement : null
      caret = block.nextElementSibling ?? block.previousElementSibling ?? null
      block.remove()
      // 最後の <li> を消してリストが空になったらリスト自体も片付ける
      if (list && wysiwyg.contains(list) && !list.querySelector('li')) {
        caret = list.nextElementSibling ?? list.previousElementSibling ?? caret
        list.remove()
      }
    }
    // 中身が全部消えたら入力できる空段落を 1 つ残す
    if (!wysiwyg.firstChild) {
      const p = createElement('p', { html: '<br>' })
      wysiwyg.appendChild(p)
      caret = p
    }

    this.close()
    // キャレットを置くと selectionchange → 隣のリンクで自動オープン、が走るので
    // その一瞬だけ止める（時限式にして「戻し忘れ」で開かなくなる事故を防ぐ）
    this._reopenBlockedUntil = Date.now() + 300
    wysiwyg.focus()
    if (caret?.isConnected) window.getSelection()?.setBaseAndExtent(caret, 0, caret, 0)
    wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
  }

  /**
   * リンク先を新規タブで開く。activeLink.href は writeLinkParts() が
   * urlResolver 適用済みで書き込んでいるため、ここで改めて解決する必要はない
   * （kuro-media-open-link と同じ「href を直接使う」パターン）。
   */
  _makeJumpButton() {
    const btn = createElement('button', {
      className: 'kuro-link-edit__jump-btn',
      html: tr('linkEditPopup.html'),
      attrs: { type: 'button', title: tr('linkEditPopup.title2') },
    })
    btn.addEventListener('click', () => {
      const href = this.activeLink?.href
      if (!href) return
      window.open(href, '_blank', 'noopener')
    })
    this.el.appendChild(btn)
    return btn
  }

  _makeField(label) {
    const row = createElement('label', { className: 'kuro-link-edit__row' })
    row.appendChild(createElement('span', { className: 'kuro-link-edit__label', html: label }))
    const input = createElement('input', {
      className: 'kuro-link-edit__input',
      attrs: { type: 'text', placeholder: label, spellcheck: 'false' },
    })
    input.addEventListener('input', () => this._apply())
    input.addEventListener('keydown', (e) => {
      // IME 変換確定の Enter でポップアップを閉じない（漢字を確定しただけ）
      if (isImeComposing(e)) return
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault()
        this.close()
      }
    })
    row.appendChild(input)
    this.el.appendChild(row)
    return input
  }

  /**
   * カード表示を明示する ☐ チェックボックス。ON→表示テキストを空にしてカード化、
   * OFF→URL を表示テキストにしたテキストリンクへ戻す(どちらも _apply → writeLinkParts)。
   */
  _makeCardToggle() {
    // 1 行に [☐ カード表示（表題なし）] …… [🗑]。<label> の中に 🗑 を入れると
    // クリックがチェックの切り替えになってしまうので、行は <div> にして
    // チェック側だけを <label> で包む。
    const row   = createElement('div', { className: 'kuro-link-edit__card-row' })
    const label = createElement('label', { className: 'kuro-link-edit__card-toggle' })
    const cb = createElement('input', { attrs: { type: 'checkbox' } })
    label.appendChild(cb)
    label.appendChild(createElement('span', { html: tr('linkEditPopup.html2') }))
    row.appendChild(label)
    this._delBtn = this._makeDeleteButton()
    row.appendChild(this._delBtn)
    cb.addEventListener('change', () => {
      const a = this.activeLink
      // 新規リンク (pending) でもカード指定はできる。URL が入った時点でカードになる
      if (!a?.isConnected && !this._pendingRange) return
      if (cb.checked) {
        if (this._buttonToggle) this._buttonToggle.checked = false  // カードとボタンは同時に選べない
        this._textInput.value = ''                       // 空 → [[URL|]] カード
        // A card IS kuro [[url|]] notation. A plain <a href> (from paste / AI /
        // older content, e.g. a 出典 list link) carries no data-kuro-* attr, so
        // writeLinkParts would take its non-kuro branch and refuse empty text —
        // the box would tick but no card appears. Promote the anchor here so the
        // empty-text card path runs.
        if (a?.isConnected
            && !a.hasAttribute('data-kuro-wiki')
            && !a.hasAttribute('data-kuro-link')) {
          a.setAttribute('data-kuro-wiki', '')
        }
      } else if (!this._textInput.value.trim()) {
        this._textInput.value = this._urlInput.value.trim()  // カード解除 → 既定表示 = URL
      }
      this._syncCardUi(cb.checked)
      this._apply()
      if (!cb.checked) this._textInput.focus()
      // 表示テキスト行の出し入れで高さが変わる → mmenu を避けたまま位置を取り直す
      // (_apply が新規リンクを作った場合は activeLink が入れ替わっている)
      if (this.activeLink?.isConnected) this._position(this.activeLink)
    })
    this.el.appendChild(row)
    return cb
  }

  /**
   * ボタンにする ☐ チェックボックス(#spec-button)。ON → [[button:URL|表示]]、OFF → 通常のリンクへ。
   * カード表示とは同時に選べない(ボタンは表示テキストを持つ行の中の部品)。
   */
  _makeButtonToggle() {
    const row   = createElement('div', { className: 'kuro-link-edit__card-row' })
    const label = createElement('label', { className: 'kuro-link-edit__card-toggle' })
    const cb = createElement('input', { attrs: { type: 'checkbox' } })
    label.appendChild(cb)
    label.appendChild(createElement('span', { html: tr('linkEditPopup.button') }))
    row.appendChild(label)
    cb.addEventListener('change', () => {
      const a = this.activeLink
      if (!a?.isConnected && !this._pendingRange) return
      if (cb.checked) {
        if (this._cardToggle?.checked) this._cardToggle.checked = false
        if (!this._textInput.value.trim()) this._textInput.value = this._urlInput.value.trim()
        if (a?.isConnected && !a.hasAttribute('data-kuro-wiki') && !a.hasAttribute('data-kuro-link')) {
          a.setAttribute('data-kuro-wiki', '')   // 素の <a> も記法のリンクへ上げる(カードと同じ)
        }
      }
      this._syncCardUi(false)
      this._apply()
      if (this.activeLink?.isConnected) this._position(this.activeLink)
    })
    this.el.appendChild(row)
    return cb
  }

  /**
   * URL カードかどうかに UI を合わせる。カード表示中は表示テキストが記法上
   * 「空」でなければならないので、入力欄ごと隠して編集できないようにする
   * （出したままだと打ててしまい、1 文字入力した時点で黙ってテキストリンクに
   *   戻る＝チェックが入ったままなのにカードでない、という食い違いが起きる）。
   */
  /**
   * リンクとして書く代わりに、その位置へ地図を埋め込む。
   * 新規なら作りかけの位置へ、既存リンクの編集ならその <a> を置き換える。
   */
  _insertMapInstead(url) {
    const ed = this.editor
    const range = document.createRange()
    if (this.activeLink?.isConnected) range.selectNode(this.activeLink)  // 置き換え
    else if (this._pendingRange)      range.setStart(this._pendingRange.startContainer,
                                                    this._pendingRange.startOffset)
    else return
    if (!this.activeLink?.isConnected) range.collapse(true)
    ed._savedRange = range          // _insertMediaURL はここへ挿す
    this._pendingRange = null
    this.close()
    ed._insertMediaURL(url)
  }

  _syncCardUi(isCard) {
    if (this._cardToggle) this._cardToggle.checked = isCard
    // 表示テキストを打っている最中に空にした場合（それもカード化する）は、
    // 打鍵中に欄が消えてフォーカスが飛ぶのを避けて出したままにし、blur で畳む
    const typing = document.activeElement === this._textInput
    if (this._textRow)   this._textRow.hidden    = isCard && !typing
    if (this._textInput) this._textInput.disabled = isCard && !typing
  }

  get isVisible() { return this.el.classList.contains('kuro-link-edit--visible') }

  /** 削除直後の自動再オープン抑止中か (KuroEditor._updateLinkEditContext が参照)。 */
  get isReopenBlocked() { return Date.now() < this._reopenBlockedUntil }

  /** Open for (or re-sync to) the given <a>. Never steals focus. */
  open(a) {
    const changedTarget = this.activeLink !== a
    this.activeLink = a
    this._pendingRange = null
    this._isNew        = false
    // Don't clobber fields while the user is typing in them
    if (changedTarget || !this.el.contains(document.activeElement)) {
      const { text, url, button } = readLinkParts(a)
      this._textInput.value = text
      this._urlInput.value  = url
      if (this._buttonToggle) this._buttonToggle.checked = !!button
      this._syncCardUi(a.classList.contains('kuro-url-card'))
    }
    if (changedTarget || !this.isVisible) this._position(a)
    this.el.classList.add('kuro-link-edit--visible')
  }

  /**
   * ツールバーの 🔗 から開く「新規リンク」。キャレット位置（選択範囲）だけを覚え、
   * <a> はまだ作らない。URL が入った時点で初めて生成して差し込む (_apply)。
   * こうしないと、URL を入れずに閉じたときに空の <a> がゴミとして残ってしまう。
   * 選択範囲があればその文字列を表示テキストの初期値にする。
   * @param {Range} range
   */
  openNew(range) {
    this.activeLink    = null
    this._pendingRange = range.cloneRange()
    this._isNew        = true
    this._textInput.value = range.toString().trim()
    this._urlInput.value  = ''
    if (this._buttonToggle) this._buttonToggle.checked = false
    this._syncCardUi(false)
    this._positionAtRect(this._caretRect(range))
    this.el.classList.add('kuro-link-edit--visible')
    this._urlInput.focus()   // まず URL を入れてもらう（無いとリンクが成立しない）
  }

  close() {
    this.activeLink    = null
    this._pendingRange = null
    this._isNew        = false
    this.el.classList.remove('kuro-link-edit--visible')
  }

  /**
   * キャレットのすぐ下（入らなければキャレットに重ならないよう、すぐ上）に出す。
   * 基準はリンク要素ではなく【キャレット】。リンクは長いことがあり（URL カードは
   * 1 行まるごと）、要素基準だとキャレットからかなり離れた位置に浮いて見づらい。
   */
  _position(a) { this._positionAtRect(this._anchorRect(a)) }

  /** 位置決めの基準矩形: キャレット → （取れなければ）リンク要素 → 本文。 */
  _anchorRect(a = null) {
    const sel = window.getSelection()
    if (sel?.rangeCount) {
      const r = sel.getRangeAt(0)
      if (this.editor.wysiwyg.contains(r.startContainer)) {
        const rect = this._rectForRange(r)
        if (rect) return rect
      }
    }
    if (a?.isConnected) return a.getBoundingClientRect()
    return this.editor.wysiwyg.getBoundingClientRect()
  }

  /** openNew 用: キャレット矩形（取れなければ本文の矩形）。 */
  _caretRect(range) {
    return this._rectForRange(range) ?? this.editor.wysiwyg.getBoundingClientRect()
  }

  /**
   * range（キャレット）の画面上の矩形。取れなければ null。
   *
   * テキストノード内のキャレットはブラウザがそのまま矩形を返すが、
   * 【要素の境界】(startContainer が要素) にあるキャレットは矩形が 0 になる。
   *   - 「本文に一度も触れていない」→ 末尾に作るレンジ（selectNodeContents + collapse）
   *   - リンクが行末にあり、直後にテキストノードが無い場合
   * この 0 をそのまま使うと画面左上（あるいはフォールバックの本文全体）へ飛ぶので、
   * 境界の【直前ノードの最終行の右端】＝キャレットが実際に立つ位置を計算して返す。
   */
  _rectForRange(range) {
    const rect = range.getBoundingClientRect?.()
    if (rect?.height) return rect

    const node = range.startContainer
    if (node?.nodeType !== Node.ELEMENT_NODE) return null

    // ノード（テキスト / 要素どちらも）の行ごとの矩形リスト
    const rectsOf = (n) => {
      if (!n?.parentNode) return null
      const r = document.createRange()
      r.selectNode(n)
      const list = r.getClientRects?.()
      return list?.length ? list : null
    }

    const prev = rectsOf(node.childNodes[range.startOffset - 1])
    if (prev) {
      const last = prev[prev.length - 1]           // 折り返していれば最後の行
      return { top: last.top, bottom: last.bottom, left: last.right, right: last.right, width: 0, height: last.height }
    }
    const next = rectsOf(node.childNodes[range.startOffset])
    if (next) {
      const first = next[0]
      return { top: first.top, bottom: first.bottom, left: first.left, right: first.left, width: 0, height: first.height }
    }
    // 中身が空のブロック（空段落など）→ その要素自身の左上
    const own = node.getBoundingClientRect?.()
    if (own?.height) {
      return { top: own.top, bottom: own.bottom, left: own.left, right: own.left, width: 0, height: own.height }
    }
    return null
  }

  _positionAtRect(rect) {
    // Element is always laid out (hidden via opacity) → offsetWidth is live
    const w = this.el.offsetWidth  || 280
    const h = this.el.offsetHeight || 90
    const GAP = 6   // キャレット（行）に重ならない程度の隙間
    // mmenu（下部バー）に食い込むと決定系ボタンが押せなくなるので、
    // 下限は viewport ではなく mmenu 上端を基準にする
    const limit = popupBottomLimit(this.editor?.mmenu)
    let top = rect.bottom + GAP           // キャレットのちょっと下
    if (top + h > limit) top = rect.top - h - GAP   // 入らなければちょっと上（重ねない）
    top = Math.max(4, Math.min(top, limit - h))
    const left = Math.max(4, Math.min(rect.left, window.innerWidth - w - 4))
    this.el.style.top  = `${top}px`
    this.el.style.left = `${left}px`
  }

  /** Auto-save: push current field values into the link on every keystroke. */
  _apply() {
    const text = this._textInput.value.trim()
    const url  = this._urlInput.value.trim()

    // ── Google マップは【リンクではなく地図】として置く ──────────────────
    // 地図の URL は表題を付ける必要も、URL の一部を書き換える用途も無い。
    // リンク欄に貼られても埋め込みへ寄せたほうが「思ったとおり」になる。
    // ⚠ 表示テキストが付いているときは触らない — 「地図はこちら」のような
    //   テキストリンクを壊さない（名前を付けた＝リンクにしたい、という意思表示）。
    if (url && isMapEmbed(resolveEmbedUrl(url) || '') && (!text || text === url)) {
      this._insertMapInstead(url)
      return
    }

    let a = this.activeLink
    const fresh = !a
    if (fresh) {
      // 新規リンク: URL が入るまで本文には何も差し込まない
      if (!this._pendingRange || !url) return
      // data-kuro-wiki を付けておくと writeLinkParts が kuro リンクとして
      // 正しい記法（[[url]] / [[url|text]] / [[url|]]）を書き込んでくれる
      a = createElement('a', { attrs: { 'data-kuro-wiki': '' } })
    } else if (!a.isConnected) {
      return
    }

    // 「表示テキストが空 = カード」は【既存リンクを編集しているとき】の仕様。
    // ツールバーから作りかけのリンクにこれを適用すると、URL を打ち始めた瞬間
    // （まだ題名を打っていないだけなのに）カード化し、カード中は隠れる仕様の
    // 表示テキスト欄が消えて題名を入力できなくなる。新規セッション中は
    // 空欄なら URL 自体を表示テキストとして扱い、カード化はチェックボックスで明示させる。
    const asButton = !!this._buttonToggle?.checked
    const effText = (asButton || (this._isNew && !this._cardToggle?.checked)) && !text ? url : text

    const ok = writeLinkParts(a, effText, url, this.editor.options.urlResolver, asButton)
    if (!ok) return   // 記法を壊す入力 → 本文には触らない（新規なら差し込まない）

    if (fresh) {
      const range = this._pendingRange
      range.deleteContents()          // 選択していた文字はリンクに置き換わる
      range.insertNode(a)
      this._pendingRange = null
      this.activeLink    = a
    }

    // Notify the editor (ToC / auto-save) exactly like normal typing would
    this.editor.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
    const isCard = a.classList.contains('kuro-url-card')
    this._syncCardUi(isCard) // 表示テキストの手入力で空↔非空になった時もチェックを追従
    // 表示テキストを空にして URL カード化した場合は豪華表示を後追い取得。
    // writeLinkParts が同じ <a> を作り替える (data-meta-state は付かない) ので
    // _enhanceUrlCards が新しいカードとして処理する。
    if (isCard) {
      // A card just created at the top level is a loose inline atom — box it now
      // so the caret can navigate it immediately (setContent does this on load).
      if (a.parentElement === this.editor.wysiwyg) {
        this.editor._wrapAtomicBlocks(this.editor.wysiwyg)
        this.activeLink = a
      }
      this.editor._enhanceUrlCards()
    }
    if (fresh) this._position(a)   // 実体ができたので、その <a> に位置を合わせ直す
  }

  destroy() { this.el.remove() }
}

// ═══════════════════════════════════════════════════════════════════════════════
// LINK OPEN DIALOG — 閲覧モードでリンクを踏んだときの確認ダイアログ
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * 閲覧モード ('view') 専用。リンククリックを遷移させず「新しいタブで開くか」を
 * 確認する。編集モードのリンク編集ポップアップと役割が対になっていて、
 * 閲覧中は編集 UI が一切出ない代わりにこれだけが出る。
 */
export class LinkOpenDialog {
  constructor() {
    this._href = null
    this.el = createElement('div', {
      className: 'kuro-link-open',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('linkOpenDialog.ariaLabel') },
    })
    this._box = createElement('div', { className: 'kuro-link-open__box' })
    this._box.appendChild(createElement('div', {
      className: 'kuro-link-open__msg',
      html: tr('linkOpenDialog.html'),
    }))
    this._url = createElement('div', { className: 'kuro-link-open__url' })
    this._box.appendChild(this._url)

    const footer = createElement('div', { className: 'kuro-link-open__footer' })
    this._cancelBtn = createElement('button', {
      className: 'kuro-link-open__btn',
      html: tr('linkOpenDialog.html2'),
      attrs: { type: 'button' },
    })
    this._openBtn = createElement('button', {
      className: 'kuro-link-open__btn kuro-link-open__btn--primary',
      html: tr('linkOpenDialog.html3'),
      attrs: { type: 'button' },
    })
    this._cancelBtn.addEventListener('click', () => this.hide())
    this._openBtn.addEventListener('click', () => {
      const href = this._href
      this.hide()
      if (href) window.open(href, '_blank', 'noopener')
    })
    footer.appendChild(this._cancelBtn)
    footer.appendChild(this._openBtn)
    this._box.appendChild(footer)
    this.el.appendChild(this._box)

    // 背景クリック（ボックス外）で閉じる
    this.el.addEventListener('mousedown', (e) => {
      if (!this._box.contains(e.target)) this.hide()
    })
    this._onKeydown = (e) => {
      if (!this.isVisible || isImeComposing(e)) return
      if (e.key === 'Escape') { e.preventDefault(); this.hide() }
      else if (e.key === 'Enter') { e.preventDefault(); this._openBtn.click() }
    }
    document.addEventListener('keydown', this._onKeydown)
    document.body.appendChild(this.el)
  }

  get isVisible() { return this.el.classList.contains('kuro-link-open--visible') }

  /**
   * @param {string} href - 解決済みの遷移先 (a.href)
   */
  open(href) {
    if (!href) return
    this._href = href
    this._url.textContent = href
    this.el.classList.add('kuro-link-open--visible')
    this._openBtn.focus()
  }

  hide() {
    this._href = null
    this.el.classList.remove('kuro-link-open--visible')
  }

  destroy() {
    document.removeEventListener('keydown', this._onKeydown)
    this.el.remove()
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// RECIPE DIALOG — RecipeCard の唯一の編集手段（仕様 §4「専用モーダルだけで行う」）
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * レシピ（人数・時間・材料・手順）を入力するモーダル。
 *
 * ⚠ RecipeCard は `contenteditable="false"` の原子的ブロックで、**本文側では一切
 *   編集できない**。表のセルを直接書き換えられると `data-recipe`（正本）と
 *   プレビューが食い違うため、入口をこのモーダル 1 本に絞っている。
 * ⚠ 保存時は必ず normalizeRecipe → validateRecipe を通す。エラーがある間は
 *   閉じない（仕様 §10「モーダル内にエラー表示し保存しない」）。
 */
export class RecipeDialog {
  /**
   * @param {{
   *   onSave: (recipe: object, layout: {width:string, align:string}) => void,
   *   onDelete: () => void,
   * }} handlers
   */
  constructor({ onSave, onDelete }) {
    this.onSave = onSave
    this.onDelete = onDelete
    this._layout = { ...RECIPE_LAYOUT_DEFAULT }
    this.el = createElement('div', {
      className: 'kuro-recipe-dialog',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('recipeDialog.ariaLabel') },
    })
    this._box = createElement('div', { className: 'kuro-recipe-dialog__box' })

    // タイトル行: 左に見出し、右にカードの設定（表示サイズ / 寄せ / 削除）
    const head = createElement('div', { className: 'kuro-recipe-dialog__head' })
    head.appendChild(createElement('div', {
      className: 'kuro-recipe-dialog__title', html: tr('recipeDialog.html'),
    }))
    const tools = createElement('div', { className: 'kuro-recipe-dialog__tools' })

    // 表示サイズ。⚠ レシピの内容ではない（Schema.org へは出さない）ので
    // data-recipe には混ぜず、data-width/data-align + インライン style で持つ
    this._sizeSelect = createElement('select', {
      className: 'kuro-recipe-dialog__size',
      attrs: { title: tr('recipeDialog.title'), 'aria-label': tr('recipeDialog.title') },
    })
    for (const w of RECIPE_WIDTHS) {
      const opt = document.createElement('option')
      opt.value = w; opt.textContent = w
      this._sizeSelect.appendChild(opt)
    }
    tools.appendChild(this._sizeSelect)

    // 寄せ。左右は画像・角丸ボックスと同じ float で本文が回り込む
    this._alignBtns = []
    for (const [align, icon, title] of [
      ['left',   ICON.alignLeft,   tr('recipeDialog.text')],
      ['center', ICON.alignCenter, tr('recipeDialog.text2')],
      ['right',  ICON.alignRight,  tr('recipeDialog.text3')],
    ]) {
      const btn = createElement('button', {
        className: 'kuro-recipe-dialog__tool',
        html: icon,
        attrs: { type: 'button', title, 'aria-label': title, 'data-align': align },
      })
      btn.addEventListener('click', () => this._setAlign(align))
      tools.appendChild(btn)
      this._alignBtns.push(btn)
    }

    // 削除（既存カードの編集中だけ出す）。確認は挟まない（Undo で戻せる）
    this._deleteBtn = createElement('button', {
      className: 'kuro-recipe-dialog__tool kuro-recipe-dialog__tool--danger kuro-del-btn',
      html: `${ICON.trash}<span>${tr('recipeDialog.text4')}</span>`,
      attrs: { type: 'button', title: tr('recipeDialog.title2'), 'aria-label': tr('recipeDialog.title2') },
    })
    this._deleteBtn.addEventListener('click', () => { this.onDelete(); this.hide() })
    tools.appendChild(this._deleteBtn)

    head.appendChild(tools)
    this._box.appendChild(head)
    this._box.appendChild(createElement('p', {
      className: 'kuro-recipe-dialog__note',
      // 仕様 §4 の warn: 料理名・説明・完成画像・公開日は記事側の入力を使う
      html: tr('recipeDialog.html2'),
    }))

    // ── 人数・時間 ──────────────────────────────────────────────────────
    const basics = createElement('div', { className: 'kuro-recipe-dialog__row' })
    this._yieldInput = this._field(basics, tr('recipeDialog.field'), { placeholder: tr('recipeDialog.placeholder') })
    this._prepInput  = this._field(basics, tr('recipeDialog.field2'), { type: 'number', min: '0', max: String(RECIPE_LIMITS.timeMax) })
    this._cookInput  = this._field(basics, tr('recipeDialog.field3'),   { type: 'number', min: '0', max: String(RECIPE_LIMITS.timeMax) })
    this._box.appendChild(basics)

    // ── 材料 / 手順（可変行）────────────────────────────────────────────
    this._ingList = this._listSection(tr('recipeDialog.listSection'), tr('recipeDialog.listSection2'), () => this._addIngredient())
    this._insList = this._listSection(tr('recipeDialog.listSection3'), tr('recipeDialog.listSection4'), () => this._addInstruction())

    // ── エラー表示 + フッター ───────────────────────────────────────────
    this._errors = createElement('ul', { className: 'kuro-recipe-dialog__errors' })
    this._errors.hidden = true
    this._box.appendChild(this._errors)

    const footer = createElement('div', { className: 'kuro-recipe-dialog__footer' })
    this._cancelBtn = createElement('button', {
      className: 'kuro-recipe-dialog__btn', html: tr('recipeDialog.html3'), attrs: { type: 'button' },
    })
    this._saveBtn = createElement('button', {
      className: 'kuro-recipe-dialog__btn kuro-recipe-dialog__btn--primary',
      html: tr('recipeDialog.html4'), attrs: { type: 'button' },
    })
    this._cancelBtn.addEventListener('click', () => this.hide())
    this._saveBtn.addEventListener('click', () => this._submit())
    footer.appendChild(this._cancelBtn)
    footer.appendChild(this._saveBtn)
    this._box.appendChild(footer)
    this.el.appendChild(this._box)

    // 背景クリックで閉じる（入力中の取りこぼしを避けるためボックス内は無視）
    this.el.addEventListener('mousedown', (e) => {
      if (!this._box.contains(e.target)) this.hide()
    })
    this._onKeydown = (e) => {
      // IME 変換確定の Enter で閉じない（漢字を確定しただけ）
      if (!this.isVisible || isImeComposing(e)) return
      if (e.key === 'Escape') { e.preventDefault(); this.hide() }
    }
    document.addEventListener('keydown', this._onKeydown)
    document.body.appendChild(this.el)
  }

  /** ラベル付きの 1 行入力を作って親へ足す。 */
  _field(parent, label, attrs = {}) {
    const wrap = createElement('label', { className: 'kuro-recipe-dialog__field' })
    wrap.appendChild(createElement('span', { className: 'kuro-recipe-dialog__label', html: label }))
    const input = createElement('input', {
      className: 'kuro-recipe-dialog__input',
      attrs: { type: 'text', spellcheck: 'false', ...attrs },
    })
    wrap.appendChild(input)
    parent.appendChild(wrap)
    return input
  }

  /** 「材料」「手順」の見出し + 行コンテナ + 追加ボタンを作る。 */
  _listSection(title, addLabel, onAdd) {
    const sec = createElement('div', { className: 'kuro-recipe-dialog__section' })
    sec.appendChild(createElement('h4', { className: 'kuro-recipe-dialog__h', html: title }))
    const list = createElement('div', { className: 'kuro-recipe-dialog__list' })
    sec.appendChild(list)
    const add = createElement('button', {
      className: 'kuro-recipe-dialog__add', html: tr('recipeDialog.html5', { addLabel }), attrs: { type: 'button' },
    })
    add.addEventListener('click', onAdd)
    sec.appendChild(add)
    this._box.appendChild(sec)
    return list
  }

  /** 行の削除ボタン。最後の 1 行でも消せる（保存時の検証が空を弾く）。 */
  _rowDelete(row) {
    const btn = createElement('button', {
      className: 'kuro-recipe-dialog__row-del', html: ICON.trash,
      attrs: { type: 'button', title: tr('recipeDialog.title3'), 'aria-label': tr('recipeDialog.title3') },
    })
    btn.addEventListener('click', () => row.remove())
    return btn
  }

  _addIngredient(name = '', amount = '') {
    const row = createElement('div', { className: 'kuro-recipe-dialog__item' })
    const n = createElement('input', {
      className: 'kuro-recipe-dialog__input',
      attrs: { type: 'text', placeholder: tr('recipeDialog.placeholder2'), 'aria-label': tr('recipeDialog.placeholder2'), spellcheck: 'false' },
    })
    const a = createElement('input', {
      className: 'kuro-recipe-dialog__input kuro-recipe-dialog__input--amount',
      attrs: { type: 'text', placeholder: tr('recipeDialog.placeholder3'), 'aria-label': tr('recipeDialog.placeholder3'), spellcheck: 'false' },
    })
    n.value = name; a.value = amount
    row.appendChild(n); row.appendChild(a); row.appendChild(this._rowDelete(row))
    this._ingList.appendChild(row)
    return row
  }

  _addInstruction(text = '') {
    const row = createElement('div', { className: 'kuro-recipe-dialog__item' })
    const t = createElement('input', {
      className: 'kuro-recipe-dialog__input',
      attrs: { type: 'text', placeholder: tr('recipeDialog.listSection3'), 'aria-label': tr('recipeDialog.listSection3'), spellcheck: 'false' },
    })
    t.value = text
    row.appendChild(t); row.appendChild(this._rowDelete(row))
    this._insList.appendChild(row)
    return row
  }

  _setAlign(align) {
    this._layout = normalizeRecipeLayout({ ...this._layout, align })
    for (const b of this._alignBtns) {
      b.classList.toggle('active', b.dataset.align === this._layout.align)
    }
  }

  get isVisible() { return this.el.classList.contains('kuro-recipe-dialog--visible') }

  /** フォームの現在値をレシピ形（未正規化）で読む。 */
  _read() {
    const rows = (list) => [...list.querySelectorAll('.kuro-recipe-dialog__item')]
    return {
      version: RECIPE_VERSION,
      yield: this._yieldInput.value,
      prepTimeMinutes: this._prepInput.value,
      cookTimeMinutes: this._cookInput.value,
      ingredients: rows(this._ingList).map((r) => {
        const [n, a] = r.querySelectorAll('input')
        return { name: n?.value ?? '', amount: a?.value ?? '' }
      }),
      instructions: rows(this._insList).map((r) => ({ text: r.querySelector('input')?.value ?? '' })),
    }
  }

  _showErrors(list) {
    this._errors.textContent = ''
    for (const msg of list) {
      const li = createElement('li')
      li.textContent = msg      // 文言はテキストとして入れる（HTML として解釈させない）
      this._errors.appendChild(li)
    }
    this._errors.hidden = list.length === 0
  }

  _submit() {
    const recipe = normalizeRecipe(this._read())
    const errors = validateRecipe(recipe, (key, vars) => tr(`recipeErr.${key}`, vars))
    this._showErrors(errors)
    if (errors.length) return          // 閉じない（入力を失わせない）
    this.onSave(recipe, normalizeRecipeLayout({
      ...this._layout, width: this._sizeSelect.value,
    }))
    this.hide()
  }

  /**
   * @param {object|null} recipe 既存カードの内容（null = 新規）
   * @param {{layout?: object}} [opts]
   */
  open(recipe = null, { layout = null } = {}) {
    this._layout = normalizeRecipeLayout(layout ?? RECIPE_LAYOUT_DEFAULT)
    this._sizeSelect.value = this._layout.width
    this._setAlign(this._layout.align)
    const r = normalizeRecipe(recipe ?? emptyRecipe())
    this._yieldInput.value = r.yield
    this._prepInput.value = r.prepTimeMinutes === undefined ? '' : String(r.prepTimeMinutes)
    this._cookInput.value = r.cookTimeMinutes === undefined ? '' : String(r.cookTimeMinutes)
    this._ingList.textContent = ''
    this._insList.textContent = ''
    // 空でも 1 行は出す（「どこに書くのか」が分かるように）
    for (const i of r.ingredients.length ? r.ingredients : [{ name: '', amount: '' }]) {
      this._addIngredient(i.name, i.amount ?? '')
    }
    for (const s of r.instructions.length ? r.instructions : [{ text: '' }]) {
      this._addInstruction(s.text)
    }
    this._showErrors([])
    this.el.classList.add('kuro-recipe-dialog--visible')
    this._yieldInput.focus()
  }

  hide() { this.el.classList.remove('kuro-recipe-dialog--visible') }

  destroy() {
    document.removeEventListener('keydown', this._onKeydown)
    this.el.remove()
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// JOB DIALOG — JobCard の唯一の編集手段(仕様 editor-editor-spec-job)
// ═══════════════════════════════════════════════════════════════════════════════

/** 書き手の端末の今日(YYYY-MM-DD)。募集を始めた日の既定。 */
function localIsoDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * 求人カードの入力画面の文(仕様 #spec-i18n の方針どおり、日本語なら日本語・それ以外は英語)。
 * エディタ全体の文言はまだ日本語だけで、ここは求人カードの分だけ先に 2 言語にした(2026-11-24 利用者
 * 「エディタの求人カードも英語に対応してください」)。
 */
const JOB_UI = {
    dialog: lz('job.dialog'), title: lz('job.title'), del: lz('job.del'), delTitle: lz('job.delTitle'),
    note: lz('job.note'),
    open: lz('job.open'), openedAt: lz('job.openedAt'), types: lz('job.types'),
    salary: lz('job.salary'), unit: lz('job.unit'), min: lz('job.min'), max: lz('job.max'), currency: lz('job.currency'),
    salaryNote: lz('job.salaryNote'),
    location: lz('job.location'), postal: lz('job.postal'), postalPh: '277-0825', region: lz('job.region'), regionPh: lz('job.regionPh'),
    locality: lz('job.locality'), localityPh: lz('job.localityPh'), street: lz('job.street'), country: lz('job.country'),
    more: lz('job.more'), hours: lz('job.hours'), requirements: lz('job.requirements'),
    benefits: lz('job.benefits'), openings: lz('job.openings'), openingsPh: lz('job.openingsPh'),
    contact: lz('job.contact'), validThrough: lz('job.validThrough'),
    cancel: lz('job.cancel'), save: lz('job.save'),
    btn: lz('job.btn'), btnShort: lz('job.title'),
    btnLocked: lz('job.btnLocked'),
}

/**
 * 求人(募集中の入切・雇用形態・給与・勤務地・勤務時間・応募資格・期限)を入力するモーダル。
 * 見た目はレシピのモーダルと共通(kuro-recipe-dialog の部品を使う)。
 * ⚠ 保存時は必ず normalizeJob → validateJob を通す。誤りの間は閉じない。
 */
export class JobDialog {
  /** @param {{onSave: Function, onDelete: Function, lang?: string}} opt lang = 書き手の画面の言語 */
  constructor({ onSave, onDelete, lang }) {
    this.onSave = onSave
    this.onDelete = onDelete
    this._before = null
    this.lang = jobLang(lang)
    const U = JOB_UI
    this.el = createElement('div', {
      className: 'kuro-recipe-dialog kuro-job-dialog',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': U.dialog, lang: this.lang },
    })
    this._box = createElement('div', { className: 'kuro-recipe-dialog__box' })
    const head = createElement('div', { className: 'kuro-recipe-dialog__head' })
    head.appendChild(createElement('div', { className: 'kuro-recipe-dialog__title', html: U.title }))
    const tools = createElement('div', { className: 'kuro-recipe-dialog__tools' })
    this._deleteBtn = createElement('button', {
      className: 'kuro-recipe-dialog__tool kuro-recipe-dialog__tool--danger kuro-del-btn',
      html: `${ICON.trash}<span>${U.del}</span>`,
      attrs: { type: 'button', title: U.delTitle, 'aria-label': U.delTitle },
    })
    this._deleteBtn.addEventListener('click', () => { this.onDelete(); this.hide() })
    tools.appendChild(this._deleteBtn)
    head.appendChild(tools)
    this._box.appendChild(head)
    this._box.appendChild(createElement('p', {
      className: 'kuro-recipe-dialog__note',
      html: U.note,
    }))

    // ── 募集中の入切 + 募集を始めた日 ───────────────────────────────────
    const state = createElement('div', { className: 'kuro-recipe-dialog__row' })
    const openWrap = createElement('label', { className: 'kuro-recipe-dialog__field kuro-job-dialog__open' })
    this._openInput = createElement('input', { attrs: { type: 'checkbox', class: 'toggle' } })
    openWrap.appendChild(this._openInput)
    openWrap.appendChild(createElement('span', { className: 'kuro-recipe-dialog__label', html: U.open }))
    state.appendChild(openWrap)
    this._openedInput = this._field(state, U.openedAt, { type: 'date' })
    this._box.appendChild(state)

    // ── 雇用形態 ────────────────────────────────────────────────────────
    const typesSec = this._section(U.types)
    this._typeInputs = []
    const typesRow = createElement('div', { className: 'kuro-job-dialog__types' })
    for (const [key, label] of employmentTypes(this.lang)) {
      const l = createElement('label', { className: 'kuro-job-dialog__type' })
      const cb = createElement('input', { attrs: { type: 'checkbox', value: key } })
      l.appendChild(cb)
      l.appendChild(document.createTextNode(label))
      typesRow.appendChild(l)
      this._typeInputs.push(cb)
    }
    typesSec.appendChild(typesRow)

    // ── 給与 ────────────────────────────────────────────────────────────
    const salSec = this._section(U.salary)
    const salRow = createElement('div', { className: 'kuro-recipe-dialog__row' })
    this._unitSelect = this._select(salRow, U.unit, salaryUnits(this.lang))
    this._minInput = this._field(salRow, U.min, { type: 'number', min: '0', inputmode: 'numeric' })
    this._maxInput = this._field(salRow, U.max, { type: 'number', min: '0', inputmode: 'numeric' })
    this._currencySelect = this._select(salRow, U.currency, SALARY_CURRENCIES.map((c) => [c, c]))
    salSec.appendChild(salRow)
    this._salaryNoteInput = this._area(salSec, U.salaryNote, JOB_LIMITS.noteMax)

    // ── 勤務地 ──────────────────────────────────────────────────────────
    const locSec = this._section(U.location)
    const locRow1 = createElement('div', { className: 'kuro-recipe-dialog__row' })
    this._postalInput = this._field(locRow1, U.postal, { placeholder: U.postalPh })
    this._regionInput = this._field(locRow1, U.region, { placeholder: U.regionPh })
    this._localityInput = this._field(locRow1, U.locality, { placeholder: U.localityPh })
    locSec.appendChild(locRow1)
    const locRow2 = createElement('div', { className: 'kuro-recipe-dialog__row' })
    this._streetInput = this._field(locRow2, U.street, {})
    this._countryInput = this._field(locRow2, U.country, { maxlength: '2', placeholder: 'JP' })
    locSec.appendChild(locRow2)

    // ── 勤務時間・応募資格・待遇・募集人数・問い合わせ・期限 ──────────────────
    const moreSec = this._section(U.more)
    this._hoursInput = this._area(moreSec, U.hours, JOB_LIMITS.hoursMax)
    this._reqInput = this._area(moreSec, U.requirements, JOB_LIMITS.requirementsMax)
    this._benefitsInput = this._area(moreSec, U.benefits, JOB_LIMITS.benefitsMax)
    const openRow = createElement('div', { className: 'kuro-recipe-dialog__row' })
    this._openingsInput = this._field(openRow, U.openings, { placeholder: U.openingsPh, maxlength: String(JOB_LIMITS.openingsMax) })
    moreSec.appendChild(openRow)
    this._contactInput = this._area(moreSec, U.contact, JOB_LIMITS.contactMax)
    const vtRow = createElement('div', { className: 'kuro-recipe-dialog__row' })
    this._validInput = this._field(vtRow, U.validThrough, { type: 'date' })
    moreSec.appendChild(vtRow)

    this._errors = createElement('ul', { className: 'kuro-recipe-dialog__errors' })
    this._errors.hidden = true
    this._box.appendChild(this._errors)
    const footer = createElement('div', { className: 'kuro-recipe-dialog__footer' })
    const cancel = createElement('button', { className: 'kuro-recipe-dialog__btn', html: U.cancel, attrs: { type: 'button' } })
    const save = createElement('button', { className: 'kuro-recipe-dialog__btn kuro-recipe-dialog__btn--primary', html: U.save, attrs: { type: 'button' } })
    cancel.addEventListener('click', () => this.hide())
    save.addEventListener('click', () => this._submit())
    footer.appendChild(cancel)
    footer.appendChild(save)
    this._box.appendChild(footer)
    this.el.appendChild(this._box)
    this.el.addEventListener('mousedown', (e) => { if (!this._box.contains(e.target)) this.hide() })
    this._onKeydown = (e) => {
      if (!this.isVisible || isImeComposing(e)) return
      if (e.key === 'Escape') { e.preventDefault(); this.hide() }
    }
    document.addEventListener('keydown', this._onKeydown)
    document.body.appendChild(this.el)
  }

  _section(title) {
    const sec = createElement('div', { className: 'kuro-recipe-dialog__section' })
    sec.appendChild(createElement('h4', { className: 'kuro-recipe-dialog__h', html: title }))
    this._box.appendChild(sec)
    return sec
  }

  _field(parent, label, attrs = {}) {
    const wrap = createElement('label', { className: 'kuro-recipe-dialog__field' })
    wrap.appendChild(createElement('span', { className: 'kuro-recipe-dialog__label', html: label }))
    const input = createElement('input', { className: 'kuro-recipe-dialog__input', attrs: { type: 'text', spellcheck: 'false', ...attrs } })
    wrap.appendChild(input)
    parent.appendChild(wrap)
    return input
  }

  _select(parent, label, pairs) {
    const wrap = createElement('label', { className: 'kuro-recipe-dialog__field' })
    wrap.appendChild(createElement('span', { className: 'kuro-recipe-dialog__label', html: label }))
    const sel = createElement('select', { className: 'kuro-recipe-dialog__input' })
    for (const [v, t] of pairs) {
      const o = document.createElement('option')
      o.value = v; o.textContent = t
      sel.appendChild(o)
    }
    wrap.appendChild(sel)
    parent.appendChild(wrap)
    return sel
  }

  _area(parent, label, max) {
    const wrap = createElement('label', { className: 'kuro-recipe-dialog__field kuro-recipe-dialog__field--wide' })
    wrap.appendChild(createElement('span', { className: 'kuro-recipe-dialog__label', html: label }))
    const ta = createElement('textarea', { className: 'kuro-recipe-dialog__input', attrs: { rows: '3', maxlength: String(max) } })
    wrap.appendChild(ta)
    parent.appendChild(wrap)
    return ta
  }

  get isVisible() { return this.el.classList.contains('kuro-recipe-dialog--visible') }

  _read() {
    return {
      version: JOB_VERSION,
      open: this._openInput.checked,
      openedAt: this._openedInput.value,
      employmentType: this._typeInputs.filter((c) => c.checked).map((c) => c.value),
      salary: { currency: this._currencySelect.value, unit: this._unitSelect.value, min: this._minInput.value, max: this._maxInput.value },
      salaryNote: this._salaryNoteInput.value,
      location: {
        country: this._countryInput.value, postalCode: this._postalInput.value,
        region: this._regionInput.value, locality: this._localityInput.value, street: this._streetInput.value,
      },
      hours: this._hoursInput.value,
      requirements: this._reqInput.value,
      benefits: this._benefitsInput.value,
      openings: this._openingsInput.value,
      contact: this._contactInput.value,
      validThrough: this._validInput.value,
    }
  }

  _showErrors(list) {
    this._errors.textContent = ''
    for (const msg of list) {
      const li = createElement('li')
      li.textContent = msg
      this._errors.appendChild(li)
    }
    this._errors.hidden = list.length === 0
  }

  _submit() {
    const job = stampOpenedAt(this._before, normalizeJob(this._read()), localIsoDate())
    const errors = validateJob(job, (key, n) => tr(`jobErr.${key}`, { n }))
    this._showErrors(errors)
    if (errors.length) return
    this.onSave(job)
    this.hide()
  }

  /** @param {object|null} job 既存カードの内容(null = 新規) */
  open(job = null) {
    this._before = job ? normalizeJob(job) : null
    const j = normalizeJob(job ?? emptyJob())
    this._openInput.checked = j.open
    this._openedInput.value = j.openedAt ?? ''
    for (const cb of this._typeInputs) cb.checked = j.employmentType.includes(cb.value)
    this._unitSelect.value = j.salary?.unit ?? 'HOUR'
    this._currencySelect.value = j.salary?.currency ?? 'JPY'
    this._minInput.value = j.salary?.min ?? ''
    this._maxInput.value = j.salary?.max ?? ''
    this._salaryNoteInput.value = j.salaryNote ?? ''
    this._countryInput.value = j.location.country
    this._postalInput.value = j.location.postalCode ?? ''
    this._regionInput.value = j.location.region
    this._localityInput.value = j.location.locality
    this._streetInput.value = j.location.street ?? ''
    this._hoursInput.value = j.hours ?? ''
    this._reqInput.value = j.requirements ?? ''
    this._benefitsInput.value = j.benefits ?? ''
    this._openingsInput.value = j.openings ?? ''
    this._contactInput.value = j.contact ?? ''
    this._validInput.value = j.validThrough ?? ''
    this._showErrors([])
    this.el.classList.add('kuro-recipe-dialog--visible')
    this._openInput.focus()
  }

  hide() { this.el.classList.remove('kuro-recipe-dialog--visible') }

  destroy() {
    document.removeEventListener('keydown', this._onKeydown)
    this.el.remove()
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// CONTACT DIALOG — ContactForm の唯一の編集手段(仕様 editor-editor-spec-contact)
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * 問い合わせフォームの形(件名・案内・項目・ボタンの文・送信後の文)を入力するモーダル。
 * ⚠ 送り先の欄は作らない(ホストの設定で決める)。
 */
export class ContactDialog {
  /**
   * @param {{ onSave, onDelete, recipients?: { name: string, label: string }[], contentLang?: () => string|null }} opts
   *   recipients はホストが登録した送り先の候補(名前と表示名だけ。アドレスは受け取らない)。
   *   contentLang は本文の言語を返す関数(新しいフォームの既定の件名・項目名・ボタンの文の言葉)。
   */
  constructor({ onSave, onDelete, recipients = [], contentLang = () => null }) {
    this.onSave = onSave
    this.onDelete = onDelete
    this._contentLang = contentLang
    this._recipients = (Array.isArray(recipients) ? recipients : []).filter((r) => r && RECIPIENT_NAME_RE.test(r.name))
    this.el = createElement('div', {
      className: 'kuro-recipe-dialog kuro-contact-dialog',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('contactDialog.ariaLabel') },
    })
    this._box = createElement('div', { className: 'kuro-recipe-dialog__box' })
    const head = createElement('div', { className: 'kuro-recipe-dialog__head' })
    head.appendChild(createElement('div', { className: 'kuro-recipe-dialog__title', html: tr('contactDialog.html') }))
    const tools = createElement('div', { className: 'kuro-recipe-dialog__tools' })
    this._deleteBtn = createElement('button', {
      className: 'kuro-recipe-dialog__tool kuro-recipe-dialog__tool--danger kuro-del-btn',
      html: `${ICON.trash}<span>${tr('contactDialog.text')}</span>`,
      attrs: { type: 'button', title: tr('contactDialog.title'), 'aria-label': tr('contactDialog.title') },
    })
    this._deleteBtn.addEventListener('click', () => { this.onDelete(); this.hide() })
    tools.appendChild(this._deleteBtn)
    head.appendChild(tools)
    this._box.appendChild(head)
    this._box.appendChild(createElement('p', {
      className: 'kuro-recipe-dialog__note',
      html: tr('contactDialog.html2'),
    }))
    const toSec = createElement('div', { className: 'kuro-recipe-dialog__section' })
    toSec.appendChild(createElement('h4', { className: 'kuro-recipe-dialog__h', html: tr('contactDialog.html3', { toMax: CONTACT_LIMITS.toMax }) }))
    this._toList = createElement('div', { className: 'kuro-contact-dialog__to' })
    toSec.appendChild(this._toList)
    this._box.appendChild(toSec)
    const top = createElement('div', { className: 'kuro-recipe-dialog__row' })
    this._subjectInput = JobDialog.prototype._field.call(this, top, tr('contactDialog.call'), { maxlength: String(CONTACT_LIMITS.subjectMax) })
    this._box.appendChild(top)
    const noteSec = createElement('div', { className: 'kuro-recipe-dialog__section' })
    this._noteInput = JobDialog.prototype._area.call(this, noteSec, tr('contactDialog.call2'), CONTACT_LIMITS.noteMax)
    this._box.appendChild(noteSec)

    const sec = createElement('div', { className: 'kuro-recipe-dialog__section' })
    sec.appendChild(createElement('h4', { className: 'kuro-recipe-dialog__h', html: tr('contactDialog.html4') }))
    this._list = createElement('div', { className: 'kuro-recipe-dialog__list' })
    sec.appendChild(this._list)
    const add = createElement('button', { className: 'kuro-recipe-dialog__add', html: tr('contactDialog.html5'), attrs: { type: 'button' } })
    add.addEventListener('click', () => this._addField({ kind: 'text', label: '', required: false }))
    sec.appendChild(add)
    this._box.appendChild(sec)

    const tail = createElement('div', { className: 'kuro-recipe-dialog__row' })
    this._submitInput = JobDialog.prototype._field.call(this, tail, tr('contactDialog.call3'), { placeholder: CONTACT_DEFAULTS.submitLabel, maxlength: String(CONTACT_LIMITS.submitMax) })
    this._doneInput = JobDialog.prototype._field.call(this, tail, tr('contactDialog.call4'), { placeholder: CONTACT_DEFAULTS.doneMessage, maxlength: String(CONTACT_LIMITS.doneMax) })
    this._box.appendChild(tail)

    this._errors = createElement('ul', { className: 'kuro-recipe-dialog__errors' })
    this._errors.hidden = true
    this._box.appendChild(this._errors)
    const footer = createElement('div', { className: 'kuro-recipe-dialog__footer' })
    const cancel = createElement('button', { className: 'kuro-recipe-dialog__btn', html: tr('contactDialog.html6'), attrs: { type: 'button' } })
    const save = createElement('button', { className: 'kuro-recipe-dialog__btn kuro-recipe-dialog__btn--primary', html: tr('contactDialog.html7'), attrs: { type: 'button' } })
    cancel.addEventListener('click', () => this.hide())
    save.addEventListener('click', () => this._submit())
    footer.appendChild(cancel)
    footer.appendChild(save)
    this._box.appendChild(footer)
    this.el.appendChild(this._box)
    this.el.addEventListener('mousedown', (e) => { if (!this._box.contains(e.target)) this.hide() })
    this._onKeydown = (e) => {
      if (!this.isVisible || isImeComposing(e)) return
      if (e.key === 'Escape') { e.preventDefault(); this.hide() }
    }
    document.addEventListener('keydown', this._onKeydown)
    document.body.appendChild(this.el)
  }

  _addField(f) {
    const row = createElement('div', { className: 'kuro-recipe-dialog__item kuro-contact-dialog__item' })
    const kind = createElement('select', { className: 'kuro-recipe-dialog__input kuro-contact-dialog__kind', attrs: { 'aria-label': tr('contactDialog.ariaLabel2') } })
    // 種類の名前は画面の言語。既定の項目名(FIELD_KINDS の名前)は本文に入るので別に持つ
    for (const [k] of FIELD_KINDS) {
      const o = document.createElement('option')
      o.value = k; o.textContent = tr(`contactKind.${k}`)
      kind.appendChild(o)
    }
    kind.value = f.kind
    const label = createElement('input', { className: 'kuro-recipe-dialog__input', attrs: { type: 'text', placeholder: tr('contactDialog.placeholder'), 'aria-label': tr('contactDialog.placeholder'), maxlength: String(CONTACT_LIMITS.labelMax) } })
    label.value = f.label ?? ''
    const reqWrap = createElement('label', { className: 'kuro-contact-dialog__req' })
    const req = createElement('input', { attrs: { type: 'checkbox' } })
    req.checked = f.required === true
    reqWrap.appendChild(req)
    reqWrap.appendChild(document.createTextNode(tr('contactDialog.createTextNode')))
    const opts = createElement('textarea', { className: 'kuro-recipe-dialog__input kuro-contact-dialog__options', attrs: { rows: '3', placeholder: tr('contactDialog.placeholder2'), 'aria-label': tr('contactDialog.ariaLabel3') } })
    opts.value = (f.options ?? []).join('\n')
    const syncKind = () => {
      opts.hidden = kind.value !== 'select'
      // 名前が空なら種類の既定の名前を入れる(書き手が名前を打つ手間を省く)
      if (!label.value.trim()) label.value = fieldKindLabel(kind.value, this._contentLang())
    }
    kind.addEventListener('change', syncKind)
    syncKind()
    const del = createElement('button', { className: 'kuro-recipe-dialog__row-del', html: ICON.trash, attrs: { type: 'button', title: tr('contactDialog.title2'), 'aria-label': tr('contactDialog.title2') } })
    del.addEventListener('click', () => row.remove())
    row.append(kind, label, reqWrap, del, opts)
    this._list.appendChild(row)
  }

  /** 送り先の選択欄。登録に無い名前が保存されていれば、黙って落とさずに印を付けて残す。 */
  _renderTo(selected) {
    this._toList.textContent = ''
    const known = new Set(this._recipients.map((r) => r.name))
    const rows = [
      ...this._recipients.map((r) => ({ name: r.name, label: r.label || r.name, missing: false })),
      ...selected.filter((n) => !known.has(n)).map((n) => ({ name: n, label: tr('contactDialog.label', { n }), missing: true })),
    ]
    if (!rows.length) {
      this._toList.appendChild(createElement('p', {
        className: 'kuro-recipe-dialog__note',
        html: tr('contactDialog.html8'),
      }))
      return
    }
    for (const r of rows) {
      const wrap = createElement('label', { className: 'kuro-contact-dialog__req' })
      const cb = createElement('input', { attrs: { type: 'checkbox', value: r.name } })
      cb.checked = selected.includes(r.name)
      wrap.appendChild(cb)
      wrap.appendChild(document.createTextNode(r.label))
      if (r.missing) wrap.classList.add('kuro-contact-dialog__to--missing')
      this._toList.appendChild(wrap)
    }
  }

  get isVisible() { return this.el.classList.contains('kuro-recipe-dialog--visible') }

  _read() {
    return {
      version: CONTACT_VERSION,
      to: [...this._toList.querySelectorAll('input[type="checkbox"]')].filter((i) => i.checked).map((i) => i.value),
      subject: this._subjectInput.value,
      note: this._noteInput.value,
      submitLabel: this._submitInput.value,
      doneMessage: this._doneInput.value,
      fields: [...this._list.querySelectorAll('.kuro-contact-dialog__item')].map((row) => ({
        kind: row.querySelector('.kuro-contact-dialog__kind').value,
        label: row.querySelector('input[type="text"]').value,
        required: row.querySelector('input[type="checkbox"]').checked,
        options: row.querySelector('.kuro-contact-dialog__options').value.split(/\r?\n/),
      })),
    }
  }

  _showErrors(list) { JobDialog.prototype._showErrors.call(this, list) }

  _submit() {
    const form = normalizeContactForm(this._read())
    const errors = validateContactForm(form, (key, vars) => tr(`contactErr.${key}`, vars))
    this._showErrors(errors)
    if (errors.length) return
    this.onSave(form)
    this.hide()
  }

  open(form = null) {
    const lang = this._contentLang()
    const c = normalizeContactForm(form ?? emptyContactForm(lang))
    // 空のときに公開ページで使う文(本文の言語)を見本として出す
    const d = contactDefaults(lang)
    this._submitInput.placeholder = d.submitLabel
    this._doneInput.placeholder = d.doneMessage
    this._subjectInput.value = c.subject
    this._noteInput.value = c.note ?? ''
    this._submitInput.value = c.submitLabel ?? ''
    this._doneInput.value = c.doneMessage ?? ''
    this._renderTo(c.to ?? [])
    this._list.textContent = ''
    for (const f of c.fields) this._addField(f)
    this._showErrors([])
    this.el.classList.add('kuro-recipe-dialog--visible')
    this._subjectInput.focus()
  }

  hide() { this.el.classList.remove('kuro-recipe-dialog--visible') }

  destroy() {
    document.removeEventListener('keydown', this._onKeydown)
    this.el.remove()
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// MEDIA DIALOG — custom popup for image / video insertion
// ═══════════════════════════════════════════════════════════════════════════════

export class MediaDialog {
  /**
   * @param {{
   *   onURL:         (url: string) => void,
   *   onFile:        (file: File)  => void,
   *   hasFileUpload: boolean,
   *   accept?:       string,       // <input type="file"> の accept(options.mediaAccept)
   *   editor?:       KuroEditor,   // mmenu 回避の位置決めに使う（省略可）
   * }} opts
   */
  constructor({
    onURL,
    onFile,
    hasFileUpload = false,
    accept = 'image/*,video/*,audio/*',
    editor = null,
  }) {
    this.onURL         = onURL
    this.onFile        = onFile
    this.hasFileUpload = hasFileUpload
    this.accept        = accept
    this._editor       = editor
    this.el = createElement('div', {
      className: 'kuro-media-dialog',
      attrs: { role: 'dialog', 'aria-label': tr('mediaDialog.ariaLabel') },
    })
    this._urlInput  = null
    this._fileInput = null
    this._fileLabel = null
    this._build()
    document.body.appendChild(this.el)
  }

  _build() {
    // ── URL text field ──────────────────────────────────────────────────────
    this._urlInput = createElement('input', {
      className: 'kuro-media-dialog__url',
      attrs: {
        type: 'text',
        placeholder: tr('mediaDialog.placeholder'),
        autocomplete: 'off',
        spellcheck: 'false',
      },
    })

    // ── Footer row ──────────────────────────────────────────────────────────
    const footer = createElement('div', { className: 'kuro-media-dialog__footer' })

    // File select label (wraps hidden <input type="file">)
    this._fileLabel = createElement('label', {
      className: 'kuro-media-dialog__file-btn',
      html: tr('mediaDialog.html'),
    })
    this._fileInput = createElement('input', {
      attrs: { type: 'file', accept: this.accept },
    })
    this._fileInput.style.cssText = 'position:absolute;opacity:0;pointer-events:none;'
    this._fileLabel.appendChild(this._fileInput)

    // Show/hide file button depending on whether onMediaUpload is provided
    if (!this.hasFileUpload) this._fileLabel.style.display = 'none'

    // URL link button (right side)
    const linkBtn = createElement('button', {
      className: 'kuro-media-dialog__link-btn',
      html: tr('mediaDialog.html2'),
      attrs: { type: 'button' },
    })

    footer.appendChild(this._fileLabel)
    footer.appendChild(linkBtn)
    this.el.appendChild(this._urlInput)
    this.el.appendChild(footer)

    // ── Events ──────────────────────────────────────────────────────────────
    this._fileInput.addEventListener('change', () => {
      const file = this._fileInput.files?.[0]
      if (!file) return
      this.onFile?.(file)   // KuroEditor handles upload + placeholder
      this.hide()
      this._fileInput.value = ''
    })

    linkBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      const url = this._urlInput.value.trim()
      if (!url) return
      this.onURL?.(url)
      this.hide()
      this._urlInput.value = ''
    })

    this._urlInput.addEventListener('keydown', (e) => {
      if (isImeComposing(e)) return   // IME 変換確定の Enter で送信しない
      if (e.key === 'Enter') {
        e.preventDefault()
        const url = this._urlInput.value.trim()
        if (!url) return
        this.onURL?.(url)
        this.hide()
        this._urlInput.value = ''
      } else if (e.key === 'Escape') {
        this.hide()
      }
    })
  }

  /**
   * Show dialog positioned near the saved selection range.
   *
   * @param {Range|null}    savedRange   - last caret range (from wysiwyg blur)
   * @param {HTMLElement|null} constraintEl - editor pane for horizontal clamping
   */
  show(savedRange, constraintEl = null) {
    const GAP  = 18
    const popW = 320
    const popH = 90   // approx: input(~38) + gap(8) + footer(~34) + 2×py(10)

    // Get rect from the saved range
    let rect = null
    try { rect = savedRange?.getBoundingClientRect?.() } catch {}
    const hasRect = rect && rect.width > 0

    // ── Vertical ─────────────────────────────────────────────────────────────
    let top
    if (hasRect) {
      top = rect.top - popH - GAP
      if (top < 4) top = rect.bottom + 6
    } else {
      top = Math.max(4, (window.innerHeight - popH) / 2)
    }
    // mmenu（下部バー）に食い込むと決定系ボタンが押せなくなるのでクランプ
    const limit = popupBottomLimit(this._editor?.mmenu)
    if (top + popH > limit) top = Math.max(4, limit - popH)

    // ── Horizontal ───────────────────────────────────────────────────────────
    let left
    if (constraintEl) {
      const paneRect = constraintEl.getBoundingClientRect()
      left = paneRect.left + 10
      if (left + popW > paneRect.right - 10) left = paneRect.right - popW - 10
    } else if (hasRect) {
      left = Math.max(8, rect.left + rect.width / 2 - popW / 2)
      if (left + popW > window.innerWidth - 8) left = window.innerWidth - popW - 8
    } else {
      left = Math.max(8, (window.innerWidth - popW) / 2)
    }

    this.el.style.top  = `${top}px`
    this.el.style.left = `${left}px`
    this.el.classList.add('kuro-media-dialog--visible')
    // Focus URL field so user can type immediately
    requestAnimationFrame(() => this._urlInput.focus())
  }

  hide() {
    this.el.classList.remove('kuro-media-dialog--visible')
  }

  get isVisible() {
    return this.el.classList.contains('kuro-media-dialog--visible')
  }

  destroy() { this.el.remove() }
}

// ═══════════════════════════════════════════════════════════════════════════════
// IMAGE MENU (ipopm) — floating toolbar shown when clicking a media element
// ═══════════════════════════════════════════════════════════════════════════════

export class ImageMenu {
  /** @param {KuroEditor} editor */
  constructor(editor) {
    this.editor   = editor
    this.activeEl = null   // the <figure.kuro-media-wrap> currently being edited

    this.el = createElement('div', {
      className: 'kuro-image-menu',
      attrs: { role: 'toolbar', 'aria-label': tr('imageMenu.ariaLabel') },
    })
    this._sizeBtns  = {}   // size  → button element
    this._alignBtns = {}   // align → button element
    this._sizeRow   = null
    this._build()
    document.body.appendChild(this.el)
  }

  _build() {
    // ── Size row ────────────────────────────────────────────────────────────
    this._sizeRow = createElement('div', { className: 'kuro-image-menu__row' })
    this._sizeRow.appendChild(bindFloaterDrag(this.el, makeDragGrip(), () => { this._dragged = true }))
    this._sizeRow.appendChild(bindFloaterDrag(
      this.el, makeMenuIcon('🖼', tr('imageMenu.makeMenuIcon')), () => { this._dragged = true }))
    for (const size of IMAGE_SIZE_OPTIONS) {
      const btn = createElement('button', {
        className: 'kuro-image-menu__btn',
        html: size,
        attrs: { type: 'button', title: tr('imageMenu.title', { size }), 'data-img-size': size },
      })
      btn.addEventListener('mousedown', (e) => { e.preventDefault(); this._applySize(size) })
      this._sizeBtns[size] = btn
      this._sizeRow.appendChild(btn)
    }
    this.el.appendChild(this._sizeRow)

    // ── Align row ───────────────────────────────────────────────────────────
    const alignRow = createElement('div', { className: 'kuro-image-menu__row' })
    const aligns = [
      { label: tr('imageMenu.label'),   value: 'left',   title: tr('imageMenu.title2') },
      { label: tr('imageMenu.label2'), value: 'center', title: tr('imageMenu.title3') },
      { label: tr('imageMenu.label3'),   value: 'right',  title: tr('imageMenu.title4') },
    ]
    for (const { label, value, title } of aligns) {
      const btn = createElement('button', {
        className: 'kuro-image-menu__btn',
        html: label,
        attrs: { type: 'button', title, 'data-img-align': value },
      })
      btn.addEventListener('mousedown', (e) => { e.preventDefault(); this._applyAlign(value) })
      this._alignBtns[value] = btn
      alignRow.appendChild(btn)
    }
    this.el.appendChild(alignRow)

    // ── Divider + delete + link ─────────────────────────────────────────────
    this.el.appendChild(createElement('div', { className: 'kuro-image-menu__sep' }))

    const bottomRow = createElement('div', { className: 'kuro-image-menu__row' })

    // Delete button
    const delBtn = createElement('button', {
      className: 'kuro-image-menu__btn kuro-image-menu__btn--delete kuro-del-btn',
      html: `${ICON.trash}<span>${tr('imageMenu.text')}</span>`,
      attrs: { type: 'button', title: tr('imageMenu.title5') },
    })
    delBtn.addEventListener('mousedown', (e) => { e.preventDefault(); this._deleteMedia() })
    bottomRow.appendChild(delBtn)

    // Link toggle button (not shown for iframes)
    this._linkToggleBtn = createElement('button', {
      className: 'kuro-image-menu__btn kuro-image-menu__btn--link',
      html: tr('imageMenu.html'),
      attrs: { type: 'button', title: tr('imageMenu.title6') },
    })
    this._linkToggleBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._toggleLinkPanel()
    })
    bottomRow.appendChild(this._linkToggleBtn)
    this.el.appendChild(bottomRow)

    // ── Link input sub-panel ────────────────────────────────────────────────
    this._linkPanel = createElement('div', { className: 'kuro-image-menu__link-panel' })

    this._linkInput = createElement('input', {
      className: 'kuro-image-menu__link-input',
      attrs: {
        type: 'text',
        placeholder: 'https://example.com',
        autocomplete: 'off',
        spellcheck: 'false',
      },
    })

    const linkSetBtn = createElement('button', {
      className: 'kuro-image-menu__btn',
      html: tr('imageMenu.html2'),
      attrs: { type: 'button' },
    })
    linkSetBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._applyLink(this._linkInput.value.trim())
      this._hideLinkPanel()
    })

    // ⚠ ここは「リンクを外す」であって画像の削除ではない。同じ『削除』にすると
    //    ブロック削除と紛らわしいので語を変える（赤にもしない）
    const linkClearBtn = createElement('button', {
      className: 'kuro-image-menu__btn',
      html: tr('imageMenu.html3'),
      attrs: { type: 'button', title: tr('imageMenu.title7') },
    })
    linkClearBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this._applyLink('')
      this._hideLinkPanel()
    })

    this._linkInput.addEventListener('keydown', (e) => {
      if (isImeComposing(e)) return   // IME 変換確定の Enter で確定しない
      if (e.key === 'Enter') { this._applyLink(this._linkInput.value.trim()); this._hideLinkPanel() }
      else if (e.key === 'Escape') { this._hideLinkPanel() }
    })

    const linkInputRow = createElement('div', { className: 'kuro-image-menu__row kuro-image-menu__link-input-row' })
    linkInputRow.appendChild(this._linkInput)
    linkInputRow.appendChild(linkSetBtn)
    linkInputRow.appendChild(linkClearBtn)
    this._linkPanel.appendChild(linkInputRow)
    this.el.appendChild(this._linkPanel)
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /** Decode the raw slug and params from data-kuro-media. */
  _decodeAttr() {
    const raw = decodeURIComponent(this.activeEl?.getAttribute('data-kuro-media') || '')
    const pipe = raw.indexOf('|')
    if (pipe === -1) return { slug: raw, size: null, align: null, link: null }
    const { size, align, link } = parseMediaParams(raw.slice(pipe + 1))
    return { slug: raw.slice(0, pipe), size, align, link }
  }

  /** Re-encode and write the data-kuro-media attribute after a change. */
  _writeAttr(slug, size, align, link = null) {
    if (!this.activeEl) return
    this.activeEl.setAttribute('data-kuro-media', buildMediaAttr(slug, size, align, link))
  }

  _applySize(size) {
    if (!this.activeEl) return
    const { slug, align, link } = this._decodeAttr()
    const newSize = (size === '100%') ? null : size
    this._writeAttr(slug, newSize, align, link)
    this.activeEl.style.width = newSize ?? ''
    this._updateActiveStates()
  }

  _applyAlign(align) {
    if (!this.activeEl) return
    const { slug, size, link } = this._decodeAttr()
    this._writeAttr(slug, size, align, link)
    applyMediaLayout(this.activeEl, size, align)
    this._updateActiveStates()
  }

  /** Set or clear the click-through link on the active media figure. */
  _applyLink(url) {
    if (!this.activeEl) return
    const { slug, size, align } = this._decodeAttr()
    const linkUrl = url || null

    this._writeAttr(slug, size, align, linkUrl)

    // Update / add / remove the visible link button inside the figure
    this.activeEl.querySelector('.kuro-media-open-link')?.remove()
    if (linkUrl) {
      this.activeEl.setAttribute('data-kuro-href', linkUrl)
      const a = createElement('a', {
        className: 'kuro-media-open-link',
        html: tr('imageMenu.html4'),
        attrs: { href: linkUrl, target: '_blank', rel: 'noopener', contenteditable: 'false' },
      })
      this.activeEl.appendChild(a)
    } else {
      this.activeEl.removeAttribute('data-kuro-href')
    }
    this._updateActiveStates()
  }

  _deleteMedia() {
    if (!this.activeEl) return
    const parent = this.activeEl.parentNode
    const next   = this.activeEl.nextSibling
    this.activeEl.remove()
    // Ensure there's a paragraph to type in after deletion
    if (!next || (next.nodeType === Node.TEXT_NODE && next.textContent === '')) {
      const p = document.createElement('p')
      p.innerHTML = '<br>'
      parent.appendChild(p)
    }
    this.deactivate()
  }

  _updateActiveStates() {
    if (!this.activeEl) return
    const { size, align, link } = this._decodeAttr()
    for (const [s, btn] of Object.entries(this._sizeBtns)) {
      // 100% is "active" when size is null or '100%'
      const active = s === '100%' ? (!size || size === '100%') : s === size
      btn.classList.toggle('kuro-image-menu__btn--active', active)
    }
    for (const [a, btn] of Object.entries(this._alignBtns)) {
      btn.classList.toggle('kuro-image-menu__btn--active', a === align)
    }
    // Link button: highlighted when a link is currently set
    this._linkToggleBtn?.classList.toggle('kuro-image-menu__btn--active', !!link)
  }

  _toggleLinkPanel() {
    const visible = this._linkPanel?.classList.contains('kuro-image-menu__link-panel--visible')
    if (visible) { this._hideLinkPanel() } else { this._showLinkPanel() }
  }

  _showLinkPanel() {
    const { link } = this._decodeAttr()
    if (this._linkInput) this._linkInput.value = link ?? ''
    this._linkPanel?.classList.add('kuro-image-menu__link-panel--visible')
    requestAnimationFrame(() => this._linkInput?.focus())
  }

  _hideLinkPanel() {
    this._linkPanel?.classList.remove('kuro-image-menu__link-panel--visible')
  }

  // ── Show / hide ───────────────────────────────────────────────────────────

  /**
   * Show the toolbar anchored above `figureEl`.
   * @param {HTMLElement} figureEl — a <figure class="kuro-media-wrap"> element
   */
  activate(figureEl) {
    // Deactivate previous target if switching figures
    if (this.activeEl && this.activeEl !== figureEl) {
      this.activeEl.classList.remove('kuro-media-wrap--selected')
    }
    this.activeEl = figureEl
    figureEl.classList.add('kuro-media-wrap--selected')

    // All media types share the same menu content (size / align / link / delete)
    // Only iframes hide the link button — they are already in-place embeds
    const isIframe = figureEl.classList.contains('kuro-media-wrap--iframe')
    if (this._sizeRow) this._sizeRow.style.display = ''
    if (this._linkToggleBtn) {
      this._linkToggleBtn.style.display = isIframe ? 'none' : ''
    }
    this._hideLinkPanel()

    // 手で動かした後は位置を触らない
    if (this._dragged) { this.el.classList.add('kuro-image-menu--visible'); return }
    requestAnimationFrame(() => {
      const rect  = figureEl.getBoundingClientRect()
      const menuH = this.el.offsetHeight || 72
      const menuW = this.el.offsetWidth  || 320
      let top     = Math.max(4, rect.top - menuH - 6)
      // 図が画面下部にあるとき、mmenu（下部バー）に食い込むとボタンが
      // 押せなくなる — 下限は viewport ではなく mmenu の上端でクランプ
      const limit = popupBottomLimit(this.editor?.mmenu)
      if (top + menuH > limit) top = Math.max(4, limit - menuH)
      // Left-align with the figure, clamped to viewport
      const left  = Math.min(Math.max(4, rect.left), window.innerWidth - menuW - 4)
      this.el.style.top  = `${top}px`
      this.el.style.left = `${left}px`
      this.el.classList.add('kuro-image-menu--visible')
      this._updateActiveStates()
    })
  }

  deactivate() {
    this._dragged = false   // 次に出すときは自動配置から
    if (this.activeEl) {
      this.activeEl.classList.remove('kuro-media-wrap--selected')
    }
    this.activeEl = null
    this.el.classList.remove('kuro-image-menu--visible')
  }

  get isVisible() {
    return this.el.classList.contains('kuro-image-menu--visible')
  }

  destroy() { this.el.remove() }
}

// ═══════════════════════════════════════════════════════════════════════════════
// 「行」と「枠」— Tab / Shift+Tab の対象を決める語彙
// ═══════════════════════════════════════════════════════════════════════════════
//
// Tab は【行】に効く。行 = 文章がそのまま乗っている末端のブロック（段落・見出し・
// リスト項目・セル）。リスト項目だけは字下げではなく入れ子の出し入れ（_shiftListNesting）。
//
// ⚠ 【枠】は対象にしない。引用・コールアウト・角丸ボックス・figure・表・原子ブロックは
//   「中身を包む器」であって行ではない。位置や幅は枠自身の設定（BOX 設定の幅・寄せ）で
//   決めるものなので、Tab で動かす余地は無い。しかも枠は自前の内側余白を CSS で持って
//   いる（コールアウト = padding-left:3rem のアイコン列、角丸ボックス = padding:1rem、
//   引用 = padding:.5rem 1rem）ので、インラインの padding-left を足すとそれを【上書きして
//   潰し】、アイコンに文字が重なる。字下げは枠の中の行に効かせるのが正しい。

/** 「行」になり得るタグ。裸の <div>（正規化前の段落）は isLineBlock() で拾う。 */
const LINE_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TD', 'TH'])

/** 「枠」= 行を包む器。字下げ対象にしないもの。 */
const FRAME_SELECTOR =
  'blockquote, figure, table, ul, ol, pre, .kuro-callout, .kuro-roundbox, ' +
  '.kuro-code-wrap, [data-kuro-block], [data-kuro-media]'

/** その要素は「行」か（枠は false）。 */
export function isLineBlock(el) {
  if (!el || el.nodeType !== Node.ELEMENT_NODE) return false
  if (el.matches?.(FRAME_SELECTOR)) return false
  return LINE_TAGS.has(el.tagName) || el.tagName === 'DIV'
}

/**
 * 行が <li> の中身そのものなら、その項目自身を返す。
 * 貼り付け由来の <li><p>…</p></li> を「段落の字下げ」ではなく「項目の入れ子」として
 * 扱うため。⚠ 途中に枠（表など）を挟んだら別物なので打ち切る。
 */
function ownerListItem(el, root) {
  let p = el.parentElement
  while (p && p !== root) {
    if (p.tagName === 'LI') return p
    if (p.matches?.(FRAME_SELECTOR)) return null
    p = p.parentElement
  }
  return null
}

// ═══════════════════════════════════════════════════════════════════════════════
// KURO EDITOR — main class
// ═══════════════════════════════════════════════════════════════════════════════

export class KuroEditor {
  /**
   * @param {HTMLElement} mountEl
   * @param {{
   *   initialContent?: string,
   *   onSave?: (html: string) => void,
   *   onDirty?: () => void,        // 未保存の変更が生じた瞬間に発火（false→true 遷移のみ）。
   *                                // input イベントを出さない装飾系 DOM 操作（文字色・セル背景色・
   *                                // テーブル操作）も MutationObserver 経由で漏れなく通知する。
   *                                // ホストの保存 UI はこれを購読すること（input 監視では取りこぼす）。
   *   urlResolver?: (slug: string) => string,
   *   onMediaUpload?: (file: File) => Promise<string>,
   *                                // 画像/動画/音声のアップロード処理。mid を返すと [[mid]] で
   *                                // 挿入される。未指定ならファイル選択ボタンは非表示。
   *   autoSaveInterval?: number,   // 自動保存の間隔 (ms)。既定 30000。
   *   modalToolbar?: HTMLElement,  // host element to mount the modal menu bar into (slot mode)
   *   modalMenu?: boolean,         // false でモーダルメニュー(mmenu)を表示しない（既定 true）。
   *                                // 要素自体は生成されるので this.mmenu 参照は従来どおり有効。
   *   toolbarUi?: boolean,         // false で上の帯を畳んだ状態で始める(既定 true)。setToolbar(true) で出す。
   *                                // 文字を選んだ時のポップアップは、この設定によらず出る。
   *   tools?: string[] | null,     // 上の帯を「道具だけ」にし、出す道具と並びを選ぶ(既定 null = すべて)。
   *                                // 'undo' 'redo' 'checklist' 'emoji' 'table' 'media' 'code' 'hr' 'roundbox'
   *                                // 'link'。渡すと、編集・閲覧・HTML の切り替え、保存、目次、文字数は出さない。
   *                                // 'checklist' は、ここで名指ししたときだけ出る。
   *   minHeight?: string | null,   // 本文の欄の最小の高さ(CSS の長さ)。既定 null = 16rem。
   *   placeholder?: string | null, // 空の時に出す文。既定 null = エディタの決まった文。
   *   viewCheck?: boolean,         // true で、閲覧モードのままチェックリストの箱を押せる(既定 false)。
   *                                // 押すと編集と同じく onDirty が呼ばれる。保存と権限はホストが受け持つ。
   *   saveUi?: boolean,            // false で保存 UI（自動保存チェック＋保存ボタン。タブバー・
   *                                // mmenu 両方）を非表示にし、内蔵の自動保存タイマーも無効化
   *                                // （既定 true）。ホスト側が保存を完全に管理する場合に使う。
   *   canvasDark?: boolean | null, // 編集キャンバスの初期ダークモードをホストが指定。
   *                                // true/false 指定時は localStorage の保存値より優先され、
   *                                // 以後トグルしても localStorage へ書き込まない（他エディタの
   *                                // 設定を汚さない）。null/省略で従来どおり localStorage 復元
   *                                // （既定ライト）。
   *   canvasDarkUi?: boolean,      // true でタブバーに「ダーク」トグルチェックを表示（既定
   *                                // false = 非表示）。非表示でも setCanvasDark() や
   *                                // canvasDark オプションによる切替は従来どおり有効。
   *   versionUi?: boolean,         // false でタブバー左上のバージョンバッジ (vX.Y.Z) を
   *                                // 非表示（既定 true = 表示）。ホスト UI に組み込む際、
   *                                // 内部バージョンをユーザーに見せたくない画面向け。
   *   helpUi?: boolean,            // false でタブバー上段（目次ボタンの左）の「？」ヘルプ
   *                                // ボタンを非表示（既定 true = 表示）。
   *   helpUrl?: string|null,       // ヘルプボタンが別タブで開くガイドの URL。既定は公式の
   *                                // 操作マニュアル。ホストが独自マニュアルを持つなら差し替え、
   *                                // null を渡せばボタン自体を出さない（helpUi:false と同じ）。
   *   blockIds?: boolean,          // opt-in: maintain a stable data-bid on each top-level block
   *   canvasColors?: {             // 通常モードのキャンバス配色をホストの実サイト色に合わせる。
   *     bg?: string,               // 各値は CSS color。省略・空はスタイルシート既定
   *     text?: string,             // （白地/slate-900）のまま。ダーク表示中は適用されない
   *     caret?: string,            // （--kuro-canvas-* のインライン変数として反映）。
   *     placeholder?: string,
   *     cellFocusBg?: string,
   *     dragOverBg?: string,
   *   } | null,
   *   canvasDarkColors?: {         // ダークモードのキャンバス配色。shape は canvasColors と
   *     bg?: string,               // 同じ。ダーク表示中のみ適用され、省略・空のキーは
   *     text?: string,             // スタイルシートのダーク既定（#171717/#f5f5f5 等）のまま。
   *     caret?: string,            // 通常モード中は適用されない。
   *     placeholder?: string,
   *     cellFocusBg?: string,
   *     dragOverBg?: string,
   *   } | null,
   *   chapterFrame?: {             // 章(見出し 1)を囲む縁(既定 null = 囲まない・#spec-chapter-frame)。
   *     svg: string,               // ホストが縁デザイン辞書(frames.entamy.com)から取って渡す。エディタは
   *     slice: number,             // 渡された縁で表示するだけで、選ばない・取りに行かない・保存しない
   *     width: number,             // (本文の HTML は変わらない)。後から setChapterFrame() で替える。
   *     colors: { light: string, dark: string },
   *   } | null,
   *   recipeUi?: boolean,          // ツールバー（タブバー下段 / mmenu）の 🔗 リンクの右に
   *                                // 「鍋」ボタンを出し、RecipeCard（レシピの構造化ブロック）を
   *                                // 挿入・編集できるようにする（既定 true = 表示）。
   *                                // レシピを扱わないホスト（メモアプリ等）は false を渡して
   *                                // ボタンごと消す。本文に置ける RecipeCard は 1 個で、
   *                                // 2 度目の押下は既存カードの編集になる。
   *   buttonUi?: boolean,          // リンク編集に「ボタンにする」を出す(既定 false・#spec-button)。
   *                                // [[button:…]] の描画と保存はこの設定によらず常に効く。
   *   jobUi?: boolean,             // 鍋の右に「求人」ボタンを出し、JobCard(求人の構造化ブロック)を
   *                                // 挿入・編集できるようにする(既定 false)。本文に置けるのは 1 個。
   *   uiLang?: string,             // 書き手の画面の言語(既定はブラウザの言語)。いまは求人カードの
   *                                // 入力画面だけが従う(日本語なら日本語・それ以外は英語・#spec-i18n)。
   *   contentLang?: string,        // 本文の言語(既定 null = 日本語)。求人カードの表示(公開ページにも
   *                                // 出る)の見出し・雇用形態・給与の書き方が従う。setContentLang() で変える。
   *   contactUi?: boolean,         // 「フォーム」ボタンを出し、ContactForm(問い合わせフォームの形)を
   *                                // 挿入・編集できるようにする(既定 false)。アドレスはホストが持つ。
   *   contactRecipients?: { name: string, label: string }[],
   *                                // フォームの送り先の候補(ホストが登録した名前と表示名。既定 [])。
   *                                // フォームには選んだ名前だけを保存する(アドレスは渡さない)。
   *   clipControl?: boolean,       // true で文字選択ポップアップにコピー/切り取り/貼り付けの
   *                                // 3 ボタンを表示（既定 false = 非表示）。WebView 埋め込み等、
   *                                // ホストがクリップボードを仲介する環境向け。
   *   onClipCopy?: ({text, html}) => void,
   *                                // コピーボタンのタップ時に選択内容とともに呼ばれる。
   *                                // 未指定時は navigator.clipboard.writeText にフォールバック。
   *   onClipCut?: ({text, html}) => void,
   *                                // 切り取りボタンのタップ時に選択内容とともに呼ばれる。
   *                                // 呼び出し後、エディタ側で選択範囲を削除する。
   *                                // 未指定時は navigator.clipboard.writeText にフォールバック。
   *   onClipPaste?: () => (string | Promise<string> | void),
   *                                // 貼り付けボタンのタップ時に呼ばれる。string（または
   *                                // string を resolve する Promise）を返すと選択位置に
   *                                // プレーンテキストとして挿入。何も返さなければ挿入は
   *                                // ホスト側に委ねる。未指定時は
   *                                // navigator.clipboard.readText にフォールバック。
   *   onFetchUrlMeta?: (slug: string) =>
   *       Promise<{ title?: string, description?: string, favicon?: string, image?: string }
   *               | { error: 'target' } | null>,
   *                                // URL カード [[slug|]] の「豪華表示」用メタ取得（任意）。
   *                                // カードはまず URL 由来の簡易表示で即描画され（画面は
   *                                // ブロックしない）、この async が解決したらそのカードだけ
   *                                // タイトル/説明/favicon/サムネイルで差し替える 2 段階方式。
   *                                // ブラウザは CORS で外部ページの <title> を読めないため、
   *                                // ホストがサーバー側 fetch や unfurl サービスで解決して返す。
   *                                // 返り値は取得できたキーだけでよく、null/未指定なら簡易表示
   *                                // のまま。対象ページが 404/到達不可と【確定】したときは
   *                                // { error: 'target' } を返すと「読込みエラー」枠に差し替わる
   *                                // （公開ページと同一表示）。自サービス側の一時障害は null を
   *                                // 返して簡易表示のままにする（誤って恒久エラーを出さない）。
   *                                // 取得結果は保存されない（getContent は常に [[slug|]] に
   *                                // 戻す）ため、セッション内キャッシュのみ。
   * }} [options]
   */
  constructor(mountEl, options = {}) {
    this.mountEl = mountEl
    this.options = {
      initialContent: '',
      onSave: null,
      onDirty: null,
      onBlockChange: null,   // (batch) => void — W2: block 単位の変更を OpBatch で通知（blockIds 必須）
      onBlockDiverged: null, // (bid, {base,local,remote}) => void — W3: 確定マージで分岐が起きた
      urlResolver: defaultResolver,
      modalToolbar: null,
      modalMenu: true,
      toolbarUi: true,
      tools: null,
      minHeight: null,
      placeholder: null,
      viewCheck: false,
      saveUi: true,
      canvasDark: null,
      canvasDarkUi: false,
      versionUi: true,
      // 文字数カウンターの居場所。'auto'（既定）= 2 段目の右端に置き、狭くて
      // 3 行目に落ちるときだけ 1 段目へ逃がす。'top' = 幅によらず**常に 1 段目**。
      // ホストが 2 段目の右端を自分の用途で使いたいとき（KuroNote はそこに
      // キーボードの開閉ボタンを置く）に、席を空けるための指定。
      charCountSlot: 'auto',
      helpUi: true,
      // 公式の操作マニュアル（書く人向け）。ホストが独自マニュアルを持つなら差し替える
      helpUrl: 'https://kuro.boo/kuroeditor/guide/',
      recipeUi: true,
      buttonUi: false,
      jobUi: false,
      uiLang: (typeof navigator !== 'undefined' && navigator.language) || 'ja',
      contentLang: null,
      contactUi: false,
      contactRecipients: [],
      blockIds: false,
      canvasColors: null,
      canvasDarkColors: null,
      chapterFrame: null,
      clipControl: false,
      onClipCopy: null,
      onClipCut: null,
      onClipPaste: null,
      onFetchUrlMeta: null,
      // メディアダイアログ「ファイル選択」の accept。ホストが受け付ける種別に合わせて
      // 絞れる(例: 'image/*')。iOS WKWebView は accept に写真ライブラリが提供できない
      // 種別(audio 等)が混ざると Files ピッカーだけに落ちるため、画像しか受け付けない
      // ホストは 'image/*' に絞ることで「フォトライブラリ / 写真を撮る」のシートが出る。
      mediaAccept: 'image/*,video/*,audio/*',
      // ホストが表示に対応するメディア種別（'image' | 'video' | 'audio'）。
      // null = 全対応（既定）。画像しか扱えないホスト（KuroNote）は ['image'] を渡す。
      // 非対応種別の [[…]] トークンは再生要素でなく中立プレースホルダで描画し、
      // トークン自体は保持したままクリックで削除できる（renderSpecialLinks 参照）。
      mediaKinds: null,
      // アップロード失敗の印に出す文（v2.40.0〜）。(file, err) => string。
      // 未指定なら「アップロード失敗: ファイル名」。エディタは言語を持たないので、
      // 画面の言語で出したいホスト（KuroCMS の英語の画面など）がここで渡す。
      uploadErrorText: null,
      ...options,
    }
    // 画面の言語(#spec-i18n)。部品を作る前に決める。辞書が読まれていない言語は en
    this.uiLang = setUiLocale(this.options.uiLang)
    // 読込みエラー・埋め込みの説明などリンクの部品の文も、編集画面では画面の言語で出す
    setLinksLang(this.uiLang)
    // 対応メディア種別を Set 化（null = 全対応）。renderSpecialLinks に渡す。
    this._supportedKinds = normalizeMediaKinds(this.options.mediaKinds)
    this._mode          = 'wysiwyg'
    this._tocEnabled              = true   // user's ToC on/off preference (shown by default; auto-hidden when no headings)
    this._savedRange              = null   // last known caret range (for emoji insert)
    this._imageMenuJustDeactivated = false // deactivated by mousedown; skip re-activate on click
    this._autoSaveTimer = null
    this._urlMetaCache    = new Map()   // slug → resolved meta|null (session-only; never persisted)
    this._urlMetaInflight = new Map()   // slug → in-flight Promise (dedupes concurrent fetches)

    // このエディタが body に置く浮遊部品(メニュー・モーダル)を見分けるため、作る前の body の子を控える
    const bodyBefore = new Set(document.body.children)
    this._build()
    this._floaterEls = [...document.body.children].filter((el) => !bodyBefore.has(el))
    this._applyDirection()
    this._pinExecCommandDefaults()
    this._bindEvents()
    // Honour the restored auto-save preference (the checkbox 'change' event does
    // not fire for the initial programmatic checked state set in _build()).
    if (this.tabAutoSaveCheck?.checked) this._startAutoSave()
    this.setContent(this.options.initialContent)
    if (this.options.blockIds) this._initBlockIds()
    this._initDirtyTracking()
    this._initHistory()
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // BUILD
  // ═══════════════════════════════════════════════════════════════════════════

  _build() {
    // Log the version on every editor instantiation so the developer can
    // confirm the deployed bundle matches the source — useful when caching
    // could hide a freshly-built update.
    console.info(`%cKuroEditor v${VERSION}`, 'color:#818cf8;font-weight:bold;')

    this.root = createElement('div', {
      className: 'kuro-editor',
      attrs: { 'data-kuro-editor': VERSION },
    })

    // キャンバス配色モード。既定は「通常」（= content.css のニュートラル既定
    // ＝公開ページと同じ変数値）。ダークは .kuro-editor--canvas-dark を付与。
    // ホストが options.canvasDark を指定した場合はそちらが localStorage より優先。
    const initialCanvasDark = this.options.canvasDark ?? this._readCanvasDarkPref()
    if (initialCanvasDark) this.root.classList.add('kuro-editor--canvas-dark')
    if (!this.options.toolbarUi) this.root.classList.add('kuro-editor--no-toolbar')
    if (this.options.viewCheck) this.root.classList.add('kuro-editor--view-check')
    if (this.options.minHeight) this.root.style.setProperty('--kuro-canvas-min-height', this.options.minHeight)
    // ホスト指定のキャンバス配色（canvasColors / canvasDarkColors のうち
    // 現在モード側）をインライン変数で反映
    this._applyCanvasColors()
    this._applyChapterFrame()

    this._buildMMenu()
    this._buildTabs()
    this._buildBody()   // pane + ToC
    this._buildPopm()
    this._buildMediaDialog()
    this._buildImageMenu()

    // Apply initial ToC visibility (hidden by default)
    this.tocPanelEl.classList.add('kuro-toc--user-hidden')

    this.mountEl.replaceWith(this.root)
  }

  // ── Modal Menu (mmenu) ────────────────────────────────────────────────────

  _buildMMenu() {
    // mmenu is a fixed floating toolbar at the bottom of the viewport (not inside editor)
    this.mmenu        = createElement('div', { className: 'kuro-mmenu' })
    this.mmenuActions = createElement('div', { className: 'kuro-mmenu__actions' })

    // ── Undo / Redo (mmenu の先頭) ────────────────────────────────────
    this._mmenuUndoBtn = createElement('button', {
      className: 'kuro-mmenu__btn',
      html: ICON.undo,
      attrs: { type: 'button', 'data-mmenu': 'undo', title: tr('kuroEditor.title') },
    })
    this._mmenuUndoBtn.addEventListener('click', () => this._undo())
    this.mmenuActions.appendChild(this._mmenuUndoBtn)

    this._mmenuRedoBtn = createElement('button', {
      className: 'kuro-mmenu__btn',
      html: ICON.redo,
      attrs: { type: 'button', 'data-mmenu': 'redo', title: tr('kuroEditor.title2') },
    })
    this._mmenuRedoBtn.addEventListener('click', () => this._redo())
    this.mmenuActions.appendChild(this._mmenuRedoBtn)

    // ── 既存アクション ────────────────────────────────────────────────
    const defs = [
      { label: '😊',          id: 'emoji', title: tr('kuroEditor.title3') },
      { label: ICON.table,    id: 'table', title: tr('kuroEditor.title4') },
      { label: '🖼',          id: 'media', title: tr('kuroEditor.title5') },
      { label: ICON.code,     id: 'code',  title: tr('kuroEditor.title6') },
      { label: ICON.hr,       id: 'hr',       title: tr('kuroEditor.title7') },
      { label: ICON.roundbox, id: 'roundbox', title: tr('kuroEditor.title8') },
      { label: ICON.link,     id: 'link',     title: tr('kuroEditor.title9') },
      // recipeUi: true のときだけ 🔗 の右に鍋を足す（タブバー下段と同じ並び）
      ...(this.options.recipeUi
        ? [{ label: ICON.pot, id: 'recipe', title: tr('kuroEditor.title10') }] : []),
      ...(this.options.jobUi
        ? [{ label: ICON.job, id: 'job', title: JOB_UI.btnShort }] : []),
      ...(this.options.contactUi
        ? [{ label: ICON.form, id: 'contact', title: tr('kuroEditor.title11') }] : []),
    ]

    this._mmenuBtns = {}
    for (const { label, id, title } of defs) {
      const btn = createElement('button', {
        className: 'kuro-mmenu__btn',
        html: label,
        attrs: { type: 'button', 'data-mmenu': id, title },
      })
      this.mmenuActions.appendChild(btn)
      this._mmenuBtns[id] = btn
    }

    this.saveBtn = createElement('button', {
      className: 'kuro-mmenu__save',
      html: tr('kuroEditor.html'),
      attrs: { type: 'button' },
    })

    // Divider between action buttons and save button
    const divider = createElement('div', { className: 'kuro-mmenu__divider' })

    this.mmenu.appendChild(this.mmenuActions)
    // saveUi: false → 保存ボタン（と手前の仕切り）を載せない。
    // 要素は生成済みのままにして this.saveBtn 参照の互換性を保つ。
    if (this.options.saveUi) {
      this.mmenu.appendChild(divider)
      this.mmenu.appendChild(this.saveBtn)
    }

    // modalMenu: false → mmenu を DOM に載せない（要素は生成済み、参照互換）。
    // When modalToolbar is provided, mount mmenu into the host slot (inline flow).
    // Otherwise mount fixed to the viewport bottom (default standalone mode).
    const mmenuTarget = this.options.modalToolbar
    if (!this.options.modalMenu) {
      /* not mounted */
    } else if (mmenuTarget) {
      this.mmenu.classList.add('kuro-mmenu--slotted')
      mmenuTarget.appendChild(this.mmenu)
    } else {
      document.body.appendChild(this.mmenu)
    }
  }

  // ── Tab bar ───────────────────────────────────────────────────────────────

  _buildTabs() {
    this.tabBar = createElement('div', { className: 'kuro-tabs' })

    // Version badge — top-left, for build verification (which bundle is live).
    // Updated by `npm run bup` (build-scripts/bump.js) after every fix.
    // versionUi: false で非表示にできる（既定 true = 表示。要素は生成済み）。
    const versionBadge = createElement('span', {
      className: 'kuro-tabs__version',
      html: `v${VERSION}`,
      attrs: { title: `KuroEditor v${VERSION}`, 'aria-label': tr('kuroEditor.ariaLabel', { VERSION }) },
    })

    // 3 タブ: ✏️ 編集 / 👁 閲覧(編集不可) / </> HTML
    this.tabWysiwyg = createElement('button', {
      className: 'kuro-tab kuro-tab--active',
      html: ICON.pencil,
      attrs: { type: 'button', 'data-tab': 'wysiwyg', title: tr('kuroEditor.title12'), 'aria-label': tr('kuroEditor.title12') },
    })
    this.tabView = createElement('button', {
      className: 'kuro-tab',
      html: ICON.eye,
      attrs: { type: 'button', 'data-tab': 'view', title: tr('kuroEditor.title13'), 'aria-label': tr('kuroEditor.title13') },
    })
    this.tabSource = createElement('button', {
      className: 'kuro-tab',
      html: ICON.source,
      attrs: { type: 'button', 'data-tab': 'source', title: tr('kuroEditor.title14'), 'aria-label': tr('kuroEditor.title14') },
    })

    // ── Inline action buttons — mirrors mmenu so host's modalToolbar is optional ──
    const tabActions = createElement('div', { className: 'kuro-tabs__actions' })

    // Undo / Redo (mmenu と同じ)
    this._tabUndoBtn = createElement('button', {
      className: 'kuro-tabs__action',
      html: ICON.undo,
      attrs: { type: 'button', title: tr('kuroEditor.title') },
    })
    this._tabUndoBtn.addEventListener('click', () => this._undo())
    const only = Array.isArray(this.options.tools) ? this.options.tools : null
    if (!only) tabActions.appendChild(this._tabUndoBtn)

    this._tabRedoBtn = createElement('button', {
      className: 'kuro-tabs__action',
      html: ICON.redo,
      attrs: { type: 'button', title: tr('kuroEditor.title2') },
    })
    this._tabRedoBtn.addEventListener('click', () => this._redo())
    if (!only) tabActions.appendChild(this._tabRedoBtn)

    const tabActionDefs = [
      { label: '😊',       id: 'emoji', title: tr('kuroEditor.title3') },
      { label: ICON.table, id: 'table', title: tr('kuroEditor.title4') },
      { label: '🖼',        id: 'media', title: tr('kuroEditor.title5') },
      { label: ICON.code,  id: 'code',  title: tr('kuroEditor.title6') },
      { label: ICON.hr,       id: 'hr',       title: tr('kuroEditor.title7') },
      { label: ICON.roundbox, id: 'roundbox', title: tr('kuroEditor.title8') },
      { label: ICON.link,     id: 'link',     title: tr('kuroEditor.title15') },
      // recipeUi: true のときだけ 🔗 の右に鍋を足す。レシピ記事を扱うホスト専用の
      // ボタンなので、既定では要素ごと作らない（disabled ではなく非表示）。
      ...(this.options.recipeUi
        ? [{ label: ICON.pot, id: 'recipe', title: tr('kuroEditor.title16') }] : []),
      ...(this.options.jobUi
        ? [{ label: ICON.job, id: 'job', title: JOB_UI.btn }] : []),
      ...(this.options.contactUi
        ? [{ label: ICON.form, id: 'contact', title: KuroEditor.CONTACT_BTN_TITLE }] : []),
      ...(only ? [{ label: '☑︎', id: 'checklist', title: tr('ulstyleoptions.title13') }] : []),
    ]
    this._tabActionBtns = {}
    // tools を渡されたら、名指しされた道具だけを、その並びで出す(知らない名前は読み飛ばす)
    const builtin = { undo: this._tabUndoBtn, redo: this._tabRedoBtn }
    const picked = only ? only.map((id) => builtin[id] ?? tabActionDefs.find((d) => d.id === id)).filter(Boolean) : tabActionDefs
    for (const def of picked) {
      if (def instanceof HTMLElement) { tabActions.appendChild(def); continue }
      const { label, id, title } = def
      const btn = createElement('button', {
        className: 'kuro-tabs__action',
        html: label,
        attrs: { type: 'button', title, 'aria-label': title, 'data-action': id },
      })
      tabActions.appendChild(btn)
      this._tabActionBtns[id] = btn
    }

    // Autosave checkbox (synced with mmenu's checkbox)
    const tabAutoId = `kuro-tab-autosave-${Math.random().toString(36).slice(2, 7)}`
    this.tabAutoSaveCheck = createElement('input', {
      className: 'kuro-mmenu__autosave-check',
      attrs: { type: 'checkbox', id: tabAutoId, 'aria-label': tr('kuroEditor.ariaLabel2') },
    })
    // Restore the persisted preference; defaults to ON when never set before.
    this.tabAutoSaveCheck.checked = this._readAutoSavePref()
    const tabAutoLabel = createElement('label', {
      className: 'kuro-mmenu__autosave-label',
      html: tr('kuroEditor.ariaLabel2'),
      attrs: { for: tabAutoId },
    })
    const tabAutoWrap = createElement('div', { className: 'kuro-tabs__autosave' })
    tabAutoWrap.appendChild(this.tabAutoSaveCheck)
    tabAutoWrap.appendChild(tabAutoLabel)

    // Canvas theme checkbox — 通常(サイト相当) ⇔ ダーク。既定は通常。
    const tabThemeId = `kuro-tab-canvas-dark-${Math.random().toString(36).slice(2, 7)}`
    this.tabCanvasDarkCheck = createElement('input', {
      className: 'kuro-mmenu__autosave-check',
      attrs: { type: 'checkbox', id: tabThemeId, 'aria-label': tr('kuroEditor.ariaLabel3') },
    })
    // _build() で決定済みの初期状態（options.canvasDark 優先）を反映する
    this.tabCanvasDarkCheck.checked = this.isCanvasDark()
    this.tabCanvasDarkCheck.addEventListener('change', () => {
      this.setCanvasDark(this.tabCanvasDarkCheck.checked)
    })
    const tabThemeLabel = createElement('label', {
      className: 'kuro-mmenu__autosave-label',
      html: tr('kuroEditor.html2'),
      attrs: { for: tabThemeId, title: tr('kuroEditor.title17') },
    })
    const tabThemeWrap = createElement('div', { className: 'kuro-tabs__autosave kuro-tabs__canvas-theme' })
    tabThemeWrap.appendChild(this.tabCanvasDarkCheck)
    tabThemeWrap.appendChild(tabThemeLabel)

    // Save button
    this.tabSaveBtn = createElement('button', {
      className: 'kuro-tabs__save',
      html: tr('kuroEditor.html'),
      attrs: { type: 'button' },
    })

    // ── Help button（操作ガイドを別タブで開く）───────────────────────────
    // 目次ボタンの左。⚠ 編集アクションではないので閲覧モードでも disabled に
    // しない（読んでいる最中こそ操作を確かめたくなる）。だから .kuro-tabs__action
    // ではなく専用クラスにしてある（あちらは閲覧モードで一括 disabled になる）。
    this.tabHelpBtn = createElement('button', {
      className: 'kuro-tabs__help-btn',
      html: ICON.help,
      attrs: {
        type: 'button',
        title: tr('kuroEditor.title18'),
        'aria-label': tr('kuroEditor.ariaLabel4'),
      },
    })
    this.tabHelpBtn.addEventListener('click', () => {
      const url = this.options.helpUrl
      if (url) window.open(url, '_blank', 'noopener')
    })

    // ── ToC toggle button ─────────────────────────────────────────────────
    const tocSep = createElement('div', { className: 'kuro-tabs__sep' })
    this.tabTocBtn = createElement('button', {
      className: 'kuro-tabs__toc-btn kuro-tabs__toc-btn--active',
      html: `<svg width="16" height="12" viewBox="0 0 16 12" fill="currentColor" aria-hidden="true">
        <rect x="0" y="0" width="10" height="12" rx="1.5" opacity="0.4"/>
        <rect x="11.5" y="0" width="4.5" height="12" rx="1.5"/>
      </svg>`,
      attrs: { type: 'button', title: tr('kuroEditor.title19'), 'aria-label': tr('kuroEditor.ariaLabel5') },
    })

    // ── 2 段構造 ──────────────────────────────────────────────────────────
    //   row1 (上): バージョン + タブ ┃ 自動保存 + 保存 + ToC
    //   row2 (下): アクション (Undo/Redo/絵文字/テーブル/メディア/コード/HR)
    //
    // スマホでも上段は常に 1 行 (justify-between)、 下段は flex-wrap で
    // 必要に応じて折返し。 結果として「最悪 3 行 → 2 段 + α」になる。
    const row1Left  = createElement('div', { className: 'kuro-tabs__group kuro-tabs__group--left' })
    const row1Right = createElement('div', { className: 'kuro-tabs__group kuro-tabs__group--right' })

    // versionUi: false → バージョンバッジを載せない（他の *Ui オプションと同じ流儀）
    if (this.options.versionUi) row1Left.appendChild(versionBadge)
    row1Left.appendChild(this.tabWysiwyg)
    row1Left.appendChild(this.tabView)
    row1Left.appendChild(this.tabSource)

    // canvasDarkUi: true のときだけ「ダーク」トグルを載せる（既定は非表示）。
    // 要素は生成済みなので this.tabCanvasDarkCheck 参照と setCanvasDark() の
    // チェック同期は表示に関係なく動く。
    if (this.options.canvasDarkUi) row1Right.appendChild(tabThemeWrap)
    // saveUi: false → 自動保存チェックと保存ボタンを載せない（要素は生成済み、
    // this.tabAutoSaveCheck / this.tabSaveBtn 参照の互換性は保つ）
    if (this.options.saveUi) {
      row1Right.appendChild(tabAutoWrap)
      row1Right.appendChild(this.tabSaveBtn)
    }
    row1Right.appendChild(tocSep)
    // helpUi: false → ヘルプボタンを載せない（helpUrl を null にしても同じく出ない）
    if (this.options.helpUi && this.options.helpUrl) row1Right.appendChild(this.tabHelpBtn)
    row1Right.appendChild(this.tabTocBtn)

    // 幅が足りないとき文字カウンターを逃がす先（仕切りの手前＝ヘルプ・目次の左）
    // — _syncCharCountSlot()
    this._row1Right   = row1Right
    this._charCountUp = tocSep

    const row1 = createElement('div', { className: 'kuro-tabs__row kuro-tabs__row--top' })
    row1.appendChild(row1Left)
    row1.appendChild(row1Right)

    const row2 = createElement('div', { className: 'kuro-tabs__row kuro-tabs__row--bottom' })
    row2.appendChild(tabActions)

    // ── 文字数カウンター(オドメーター) ────────────────────────────────
    // ラベル文言を持たない数字だけの表示。特定言語の単語を出さないため、
    // 桁が回る動きで「数えている」ことを伝える(ツールバー内の「文字数 n」
    // 表示は v2.15 で廃止 → v2.18 でオドメーター演出ごと本文上のフロート
    // 表示にしたが、本文が縦に長い/横に長いテーブル等だと本文の実際の下端が
    // 画面外に出て mmenu 際まで押し出され、可視中の本文に重なって読みにくく
    // なる欠陥があったため撤回。ツールバー2段目の右端 = 常に本文と重ならない
    // 予約領域に置き、位置追従の JS(resize/ResizeObserver)は不要になった。
    // 数字列は RTL ロケールのページに埋め込まれても並びが崩れないよう dir=ltr。
    this.charCount = createElement('div', {
      className: 'kuro-charcount',
      attrs: {
        dir: 'ltr',
        title: tr('kuroEditor.title20'),
        'aria-label': tr('kuroEditor.title20'),
      },
    })
    this._charCountValue = null   // 前回描画した値(同値スキップ用)
    this._charCountShape = null   // 桁構成 '#,###' — 変わったら列を作り直す
    const row2Right = createElement('div', { className: 'kuro-tabs__group kuro-tabs__group--right' })
    // charCountSlot:'top' のときは最初から 1 段目へ。2 段目に置いてから移すと、
    // 初回描画で一瞬 2 段目に見える(ちらつく)。
    if (this.options.charCountSlot === 'top') {
      row1Right.insertBefore(this.charCount, this._charCountUp)
      this.charCount.classList.add('kuro-charcount--in-top')
    } else {
      row2Right.appendChild(this.charCount)
    }
    row2.appendChild(row2Right)

    if (only) row2Right.remove()   // 道具だけの帯には文字数を出さない
    else this.tabBar.appendChild(row1)
    this.tabBar.appendChild(row2)
    this.root.appendChild(this.tabBar)

    // スマホ幅ではアクション群が折り返し、カウンターが単独で 3 行目に落ちる。
    // その場合だけ 1 行目（目次ボタンの左）へ逃がす。_bindEvents() の
    // ResizeObserver が幅の変化ごとに再判定する。
    this._tabActions = tabActions
    this._row2Right  = row2Right
  }

  /**
   * 文字カウンターの居場所を幅に応じて決める。
   *   2 段目の右端（既定） / 1 段目の目次ボタンの左（狭くて 3 行目に落ちるとき）
   *
   * 閾値の px を決め打ちせず「2 段目に置いてみて、実際に折り返したか」で判定する。
   * エディタは任意の幅に埋め込まれ、ホストのオプション（saveUi / versionUi /
   * canvasDarkUi / clipControl）でボタンの数も変わるので、幅のマジックナンバーは
   * どれも外れる。offsetTop の読み取りはレイアウトを起こすが、判定と移動は同じ
   * タスク内で完結するので描画には出ない（ちらつかない）。
   */
  _syncCharCountSlot() {
    if (!this.charCount || !this._row2Right?.isConnected) return
    // 'top' は幅に関係なく 1 段目に据え置く。**ここで戻さない** ——
    // 戻すと、2 段目の右端を使うホスト(KuroNote のキーボード開閉ボタン)と
    // 場所を取り合って、幅が変わるたびに入れ替わる。
    if (this.options.charCountSlot === 'top') return
    // display:none（ソースモード）では offsetTop が測れない。表示に戻るときに再度呼ぶ
    if (this.charCount.classList.contains('kuro-charcount--hidden')) return

    // 判定は必ず「2 段目に置いた状態」で行う（1 段目にある間は折り返しを観測できない）
    if (this.charCount.parentElement !== this._row2Right) {
      this._row2Right.appendChild(this.charCount)
      this.charCount.classList.remove('kuro-charcount--in-top')
    }
    // レイアウト前・非表示（display:none のホスト / happy-dom）では測れないので何もしない
    const actionsH = this._tabActions.offsetHeight
    if (!actionsH) return
    // 「折り返した」= カウンターの上端がアクション群の下端より下にある。
    // 同じ行にいる間は縦中央揃えのぶん offsetTop が数 px ずれるので、
    // 単純な > 比較では同一行を折り返しと誤判定する
    const wrapped = this.charCount.offsetTop >= this._tabActions.offsetTop + actionsH
    if (wrapped) {
      this._row1Right.insertBefore(this.charCount, this._charCountUp)
      this.charCount.classList.add('kuro-charcount--in-top')
    }
  }

  // ── Body = pane (edit) + ToC panel ───────────────────────────────────────

  _buildBody() {
    this.body = createElement('div', { className: 'kuro-body' })

    // --- Edit pane ---
    this.pane = createElement('div', { className: 'kuro-pane' })

    this.wysiwyg = createElement('div', {
      className: 'kuro-pane__wysiwyg kuro-content',
      attrs: {
        contenteditable: 'true',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': tr('kuroEditor.ariaLabel6'),
        spellcheck: 'false',
        'data-placeholder': this.options.placeholder ?? tr('kuroEditor.dataPlaceholder'),
      },
    })

    this.sourceArea = createElement('textarea', {
      className: 'kuro-pane__source',
      attrs: { spellcheck: 'false', 'aria-label': tr('kuroEditor.ariaLabel7') },
    })

    this.pane.appendChild(this.wysiwyg)
    this.pane.appendChild(this.sourceArea)

    // --- ToC panel ---
    this.tocPanelEl = createElement('nav', { className: 'kuro-toc' })

    // --- Resizer between pane and ToC ---
    // ドラッグで目次の幅を変更できる。幅はインスタンス内で保持され、
    // 目次を一度閉じて再表示しても同じ幅で復元される。
    this.tocResizer = createElement('div', {
      className: 'kuro-toc-resizer',
      attrs: { 'aria-hidden': 'true', title: tr('kuroEditor.title21') },
    })
    this._tocWidth = null   // px — set on first drag

    this.body.appendChild(this.pane)
    this.body.appendChild(this.tocResizer)
    this.body.appendChild(this.tocPanelEl)
    this.root.appendChild(this.body)

    this._bindTocResizer()

    // --- Sub-managers ---
    this.toc = new TableOfContents(this.tocPanelEl, this.wysiwyg)

    this.linePopupMenu = new LinePopupMenu(this)
    this.linkEditPopup = new LinkEditPopup(this)
    this.linkOpenDialog = new LinkOpenDialog()   // 閲覧モードのリンク確認
    this.roundboxMenu  = new RoundboxMenu(this)
    // RecipeCard の編集モーダル。recipeUi が off なら作らない（DOM を汚さない）
    this.recipeDialog = this.options.recipeUi
      ? new RecipeDialog({
          onSave: (recipe, layout) => this._applyRecipe(recipe, layout),
          onDelete: () => this._deleteRecipeCard(),
        })
      : null
    // JobCard・ContactForm の編集モーダル。オプションが off なら作らない
    this.jobDialog = this.options.jobUi
      ? new JobDialog({ lang: this.options.uiLang, onSave: (job) => this._applyAtomicCard('job', job), onDelete: () => this._deleteAtomicCard('job') })
      : null
    this.contactDialog = this.options.contactUi
      ? new ContactDialog({ onSave: (form) => this._applyAtomicCard('contact', form), onDelete: () => this._deleteAtomicCard('contact'), recipients: this.options.contactRecipients, contentLang: () => this.options.contentLang })
      : null
    this.tableManager  = new TableManager(this)
    this.tableInserter = new TableInserter(this.wysiwyg, {
      onRowBorderClick: (target, btn) => this._openLinePopup(target, btn),
      onColBorderClick: (target, btn) => this._openLinePopup(target, btn),
    })
    this._setTableHoverButtons(this._readTableHoverButtons(), { save: false })
    this.tableResizer  = new TableResizer(this.wysiwyg)
    // 掴んでから離すまでで 1 手。掴んだ瞬間の colgroup 作りを別の手にしない（_historyStep は使わない）。
    this.tableResizer.onStart = () => this._commitSnapshot()
    this.tableResizer.onEnd   = () => this._commitSnapshot()

    this.emojiPanel = new EmojiPanel((emoji) => {
      this.wysiwyg.focus()
      if (this._savedRange) {
        const sel = window.getSelection()
        sel.removeAllRanges()
        sel.addRange(this._savedRange)
      }
      execFormat('insertText', emoji)
    })
    this.hrPanel = new HrColorPanel((color) => this._insertHR(color))
  }

  // ── Popup menu (popm) ─────────────────────────────────────────────────────

  _buildPopm() {
    // Pass wysiwyg as constraint: popm stays within its horizontal bounds
    this.popm = new PopupMenu(this.root, this.wysiwyg)
    this.popm._editor = this
    this.tableInserter._editor = this   // ボタンを mmenu の上に置かないため
    // Provide colour handlers (DOM-based, no execCommand selection side-effects)
    this.popm.setClearColorFn(() => this._clearColor())
    this.popm.setApplyColorFn((color) => this._applyColor(color))
    this.popm
      .addButton(ICON.clearFormat, 'clearFormat', () => this._clearInlineFormat())
      .addDivider()
      .addButton('<b>B</b>',  'bold',          () => this._format('bold'))
      .addButton('<i>I</i>',  'italic',        () => this._format('italic'))
      .addButton('<u>U</u>',  'underline',     () => this._format('underline'))
      .addButton('<s>S</s>',  'strikeThrough', () => this._format('strikeThrough'))
      .addDivider()
      .addButton('H1', 'h1', () => this._formatBlock('h1'))
      .addButton('H2', 'h2', () => this._formatBlock('h2'))
      .addButton('H3', 'h3', () => this._formatBlock('h3'))
      .addButton('H4', 'h4', () => this._formatBlock('h4'))
      .addButton(ICON.quote, 'blockquote', () => this._formatBlock('blockquote'))
      .addCalloutButton((type) => this._applyCallout(type))
      .addButton(ICON.kbd, 'kbd', () => this._toggleKbd())
      .addRubyButton(
        (text, size) => this._applyRuby(text, size),
        () => this._clearRuby(),
      )
      .addDivider()
      .addColorButton()
      .addFontSizeButton((size) => this._applyFontSize(size))
      .addFontFamilyButton((family) => this._applyFontFamily(family))
      .addLineHeightButton((lh) => this._applyLineHeight(lh))
      .addDivider()
      .addButton(ICON.alignLeft,    'justifyLeft',   () => this._format('justifyLeft'))
      .addButton(ICON.alignCenter,  'justifyCenter', () => this._format('justifyCenter'))
      .addButton(ICON.alignRight,   'justifyRight',  () => this._format('justifyRight'))
      .addButton(ICON.alignJustify, 'justifyFull',   () => this._format('justifyFull'))
      .addDivider()
      // UL button opens the symbol style picker (解除 + 12 symbols)
      .addButton(ICON.listUl, 'insertUnorderedList', () => {
        this.popm._hideColors()
        this.popm._hideSizes()
        this.popm._hideLineHeights()
        this.popm._hideListStyles()
        this.popm._hideCalloutPanel()
        this.popm._hideFontFamily()
        this.popm._hideRubyPanel()
        this.popm._toggleULStyles()
      })
      .initULStylePanel(
        (style) => this._applyULStyle(style),
      )
      // OL button opens the number style picker (解除 + 7 styles)
      .addButton(ICON.listOl, 'insertOrderedList', () => {
        this.popm._hideColors()
        this.popm._hideSizes()
        this.popm._hideLineHeights()
        this.popm._hideULStyles()
        this.popm._hideCalloutPanel()
        this.popm._hideFontFamily()
        this.popm._hideRubyPanel()
        this.popm._toggleListStyles()
      })
      .initOLStylePanel(
        (style) => this._applyListStyle(style),
      )

    // clipControl: true → コピー / 切り取り / 貼り付けのクリップボード操作
    // ボタンを末尾に追加（既定 false = 非表示）。ホストが onClipCopy /
    // onClipCut / onClipPaste を渡せばそちらへ委譲、無ければ
    // navigator.clipboard へフォールバック。
    if (this.options.clipControl) {
      this.popm
        .addDivider()
        .addButton(ICON.copy,  'clipCopy',  () => this._clipCopy())
        .addButton(ICON.cut,   'clipCut',   () => this._clipCut())
        .addButton(ICON.paste, 'clipPaste', () => this._clipPaste())
    }
  }

  // ── Clipboard buttons (clipControl option) ───────────────────────────────

  /**
   * 現在の選択範囲を { text, html, range } で返す（選択なしは null）。
   * clipCopy / clipCut がホストへ渡すペイロードの元。
   */
  _selectionPayload() {
    const sel = window.getSelection()
    if (!sel?.rangeCount || sel.isCollapsed) return null
    const range = sel.getRangeAt(0)
    const div = document.createElement('div')
    div.appendChild(range.cloneContents())
    return { text: sel.toString(), html: div.innerHTML, range }
  }

  /** コピーボタン: 選択内容をホストへ通知（無ければ Clipboard API へ）。 */
  _clipCopy() {
    const payload = this._selectionPayload()
    if (!payload) return
    if (this.options.onClipCopy) {
      this.options.onClipCopy({ text: payload.text, html: payload.html })
      return
    }
    try { navigator.clipboard?.writeText(payload.text) } catch {}
  }

  /** 切り取りボタン: コピーと同じ通知の後、選択範囲をエディタから削除。 */
  _clipCut() {
    const payload = this._selectionPayload()
    if (!payload) return
    if (this.options.onClipCut) {
      this.options.onClipCut({ text: payload.text, html: payload.html })
    } else {
      try { navigator.clipboard?.writeText(payload.text) } catch {}
    }
    payload.range.deleteContents()
    const sel = window.getSelection()
    try {
      sel.setBaseAndExtent(
        payload.range.startContainer, payload.range.startOffset,
        payload.range.startContainer, payload.range.startOffset,
      )
    } catch {}
    this.popm.hide()
    this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
  }

  /**
   * 貼り付けボタン: onClipPaste が string（or Promise<string>）を返せば
   * 選択位置にプレーンテキストとして挿入。何も返さなければ挿入はホストに
   * 委ねる。コールバック未指定時は navigator.clipboard.readText を試す。
   */
  async _clipPaste() {
    // async 完了時に focus / selection が動いていても戻せるよう先に保存
    const sel   = window.getSelection()
    const saved = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null
    let text
    if (this.options.onClipPaste) {
      text = await this.options.onClipPaste()
      if (typeof text !== 'string' || text === '') return  // ホスト側で処理済み
    } else {
      try { text = await navigator.clipboard.readText() } catch { return }
      if (!text) return
    }
    this.wysiwyg.focus()
    if (saved) {
      try {
        sel.setBaseAndExtent(
          saved.startContainer, saved.startOffset,
          saved.endContainer, saved.endOffset,
        )
      } catch {}
    }
    execFormat('insertText', text)
  }

  // ── URL card enhancement (onFetchUrlMeta) ─────────────────────────────────
  //
  // 2 段階表示: renderSpecialLinks が URL 由来の簡易カードを同期描画した後、
  // ここでホストの onFetchUrlMeta を非同期に呼び、解決したカードだけを
  // タイトル/説明/favicon/サムネイル付きに差し替える。取得は待たない
  // (画面をブロックしない)。取得結果は保存されない — getContent は常に
  // [[slug|]] に戻すため、メタは表示専用でセッション内キャッシュのみ。

  /** slug → メタ取得（キャッシュ + in-flight 重複排除）。失敗時は null を記憶。 */
  _fetchUrlMeta(slug) {
    if (this._urlMetaCache.has(slug)) return Promise.resolve(this._urlMetaCache.get(slug))
    if (this._urlMetaInflight.has(slug)) return this._urlMetaInflight.get(slug)
    const p = (async () => {
      try {
        const meta = await this.options.onFetchUrlMeta(slug)
        const val = (meta && typeof meta === 'object') ? meta : null
        this._urlMetaCache.set(slug, val)
        return val
      } catch {
        this._urlMetaCache.set(slug, null)   // 失敗も記憶して再取得しない
        return null
      } finally {
        this._urlMetaInflight.delete(slug)
      }
    })()
    this._urlMetaInflight.set(slug, p)
    return p
  }

  /**
   * root 内の未処理 URL カードにメタ取得をスケジュールする。同期部分は
   * querySelectorAll + コールバック起動のみで、ネットワークは待たない。
   * data-meta-state は要素マーカー（getContent 時に unrender が丸ごと捨てるので
   * 保存には残らない）。
   */
  _enhanceUrlCards(root = this.wysiwyg) {
    if (typeof this.options.onFetchUrlMeta !== 'function') return
    for (const card of root.querySelectorAll('.kuro-url-card')) {
      if (card.dataset.metaState) continue   // pending / done 済みは触らない
      const raw = card.getAttribute('data-kuro-wiki')
      const m   = raw && decodeURIComponent(raw).match(/^\[\[([^\]|]+)\|\]\]$/)
      if (!m) continue
      const slug = m[1]
      const url  = card.getAttribute('href') || slug
      card.dataset.metaState = 'pending'
      this._fetchUrlMeta(slug).then((meta) => {
        // カードが消えた / テキストリンクに戻った場合は破棄
        if (!card.isConnected || !card.classList.contains('kuro-url-card')) return
        card.dataset.metaState = 'done'
        // onFetchUrlMeta が {error:'target'} を返す＝対象が 404/到達不可と確定 →
        // 「読込みエラー」枠（公開ページと同一表示）。null（未指定/一時障害）は簡易のまま。
        if (meta && meta.error === 'target') this._applyUrlCardError(card, slug, url)
        else if (meta) this._applyUrlCardMeta(card, slug, url, meta)
      })
    }
  }

  /** 取得済みメタでカードを豪華表示に差し替える（dirty 検知は止める＝編集ではない）。 */
  _applyUrlCardMeta(card, slug, url, meta) {
    this._suspendDirty(() => {
      card.innerHTML = _urlCardInner(slug, url, meta)
      card.classList.add('kuro-url-card--rich')
    })
  }

  /** 対象が読込み不可と確定したカードを「読込みエラー」枠へ差し替える（公開ページと同一）。 */
  _applyUrlCardError(card, slug, url) {
    this._suspendDirty(() => {
      card.innerHTML = _urlCardErrorInner(slug, url)
      card.classList.add('kuro-url-card--error')
    })
  }

  /**
   * URL カードの画像（サムネイル / favicon）が読めなかったときの後始末。
   * 画像はどちらも「無くてもカードとして成立する」装飾なので、ブラウザ標準の
   * 壊れ画像アイコンを晒さずに畳む — サムネは要素ごと削除、favicon は既定の
   * 🌐 アイコンへ戻す。メディア (`[[…]]`) の壊れ表示（buildBrokenMedia）と違い
   * 「そこに何かあったはず」と知らせる必要が無い（本体はリンクとして生きている）。
   *
   * ⚠ og:image は外部サイトが自由に差し替える他人の資産で、ホストの
   *   onFetchUrlMeta 経由でしか来ない。落ちるのは日常なので、落ちても
   *   「サムネなしカード」という決まった見た目に倒す（mediaKinds 非対応記法を
   *   カードへ倒すのと同じ方針）。
   * ⚠ dirty 検知は止めること。画像の読込み失敗はユーザーの編集ではないので、
   *   ここで DOM を触って「未保存」を点灯させてはいけない（保存 UI の誤警告）。
   *
   * @param {EventTarget} target error イベントの発生元
   * @returns {boolean} URL カードの画像として処理したか
   */
  _degradeUrlCardImage(target) {
    const cls = target?.classList
    if (!cls) return false
    const isThumb = cls.contains('kuro-url-card__thumb')
    const isFav   = cls.contains('kuro-url-card__favicon')
    if (!isThumb && !isFav) return false
    if (!this.wysiwyg.contains(target)) return false
    this._suspendDirty(() => {
      const iconWrap = isFav ? target.closest('.kuro-url-card__icon') : null
      if (iconWrap) iconWrap.innerHTML = URL_CARD_ICON
      else          target.remove()
    })
    return true
  }

  // ── Image Menu (ipopm) ────────────────────────────────────────────────────

  _buildImageMenu() {
    this.imageMenu = new ImageMenu(this)
  }

  // ── Media Dialog ──────────────────────────────────────────────────────────

  _buildMediaDialog() {
    this.mediaDialog = new MediaDialog({
      hasFileUpload: !!this.options.onMediaUpload,
      accept: this.options.mediaAccept,
      onURL:  (url)  => this._insertMediaURL(url),
      onFile: (file) => this._insertMediaFile(file),
      editor: this,
    })
  }

  /**
   * 覚えておいたキャレット位置に HTML を挿し、【挿入したものの直後】にキャレットを
   * 置き直す。
   *
   * ⚠ 挿入後にキャレットを置き直さないと、どこにも居ない状態になり、次に打った
   *   文字が思わぬ場所へ入る／画面が本文の先頭まで戻る（報告のあった症状）。
   * ⚠ 控えた位置が使えない（本文を一度も触っていない・差し替えでノードが消えた）
   *   ときは【本文の末尾】へ。先頭に挿すと、書きかけの記事の頭に画像が入り、
   *   表示も先頭へ飛ぶ。書き手が挿したいのはたいてい今いる場所か末尾。
   */
  _restoreAndInsert(html) {
    const sel = window.getSelection()
    this.wysiwyg.focus()

    let restored = false
    const r = this._savedRange
    if (r && this.wysiwyg.contains(r.startContainer) && r.startContainer.isConnected) {
      try { sel.removeAllRanges(); sel.addRange(r); restored = true } catch { /* noop */ }
    }
    if (!restored) {
      // ⚠ 末尾は「本文（div）の子の末尾」ではなく【最後のブロックの中】に置くこと。
      //   要素そのものの境界にキャレットがあると execCommand('insertHTML') が
      //   何も挿さない（実測: <div>の子末尾に置くと空段落だけができて図が消える）。
      try {
        const end = document.createRange()
        const last = this.wysiwyg.lastElementChild
        if (last) end.selectNodeContents(last)
        else      end.selectNodeContents(this.wysiwyg)
        end.collapse(false)
        sel.removeAllRanges()
        sel.addRange(end)
      } catch { /* noop */ }
    }

    // 挿入した塊の末尾に置く空段落へ目印を付け、そこへキャレットを戻す。
    // execCommand の後始末はブラウザ差が大きいので、自前で決める。
    const TAIL = '<p><br></p>'
    const MARK = 'kuro-caret-after-insert'
    const marked = html.endsWith(TAIL)
      ? html.slice(0, -TAIL.length) + `<p id="${MARK}"><br></p>`
      : html
    execFormat('insertHTML', marked)

    const tail = this.wysiwyg.querySelector(`#${MARK}`)
    if (tail) {
      tail.removeAttribute('id')
      try { sel.setBaseAndExtent(tail, 0, tail, 0) } catch { /* noop */ }
      // 挿入したものが画面の外なら見える位置へ（画面が飛んだと感じさせない）
      tail.scrollIntoView?.({ block: 'nearest' })
    }
    if (sel?.rangeCount) this._savedRange = sel.getRangeAt(0).cloneRange()
  }

  /** Insert media from a URL typed directly in the dialog. */
  _insertMediaURL(input) {
    // The URL field also accepts a HOST media reference — a bare slug/mid or its
    // [[…]] token form (this is what the KuroCMS "copy MID" button yields). Strip
    // the token wrapper and resolve the slug to a loadable URL via the host
    // resolver so the inserted <img>/<video> actually loads. Display-only: the
    // SLUG/token is what we store in data-kuro-media, so getContent() serializes
    // back to [[slug]] and the saved data is NEVER rewritten to the resolved URL.
    // A full http(s) URL (and the standalone identity resolver) passes through
    // unchanged, preserving prior behavior.
    let slug = (input ?? '').trim()
    const tok = slug.match(/^\[\[(.+?)\]\]$/)
    if (tok) slug = tok[1].trim()
    const url = this.options.urlResolver?.(slug) ?? slug
    const enc = buildMediaAttr(slug)
    let html

    // ① iframe-embeddable service (YouTube, Vimeo, …)
    const embedUrl = resolveEmbedUrl(url)
    if (embedUrl) {
      html = _buildIframeFigure(embedUrl, enc, null, null) + '<p><br></p>'
    } else if (VIDEO_EXT_RE.test(url)) {
      html = `<figure class="kuro-media-wrap kuro-media-wrap--video" data-kuro-media="${enc}"><video src="${url}" controls class="kuro-media kuro-media--video"></video></figure><p><br></p>`
    } else if (AUDIO_EXT_RE.test(url)) {
      html = `<figure class="kuro-media-wrap kuro-media-wrap--audio" data-kuro-media="${enc}"><audio src="${url}" controls class="kuro-media kuro-media--audio"></audio></figure><p><br></p>`
    } else {
      html = `<figure class="kuro-media-wrap" data-kuro-media="${enc}"><img src="${url}" alt="" class="kuro-media"></figure><p><br></p>`
    }
    this._restoreAndInsert(html)
  }

  /**
   * Insert a placeholder, call onMediaUpload, then swap with the real media.
   * Falls back to a blob URL preview if onMediaUpload is absent (shouldn't
   * happen because the file button is hidden, but guards defensively).
   *
   * @param {File} file
   */
  async _insertMediaFile(file) {
    if (!this.options.onMediaUpload) return

    // ① Insert a loading placeholder so the user sees immediate feedback
    const uid = `kuro-ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    this._restoreAndInsert(
      `<figure class="kuro-media-wrap kuro-media-placeholder" id="${uid}" contenteditable="false">` +
      `<span class="kuro-media-placeholder__spinner"></span>` +
      `<span class="kuro-media-placeholder__label">${_escapeHtml(file.name)}</span>` +
      `</figure><p><br></p>`,
    )

    // ② Call host's upload callback
    try {
      const mid        = await this.options.onMediaUpload(file)
      const displayUrl = this.options.urlResolver?.(mid) ?? mid

      const ph = this.wysiwyg.querySelector(`#${uid}`)
      if (!ph) return

      const enc = buildMediaAttr(mid)
      ph.removeAttribute('id')
      ph.removeAttribute('contenteditable')
      ph.classList.remove('kuro-media-placeholder')
      ph.setAttribute('data-kuro-media', enc)

      const isVideo = VIDEO_EXT_RE.test(displayUrl) || file.type.startsWith('video/')
      const isAudio = !isVideo && (AUDIO_EXT_RE.test(displayUrl) || file.type.startsWith('audio/'))

      if (isVideo) {
        ph.classList.add('kuro-media-wrap--video')
        ph.innerHTML = `<video src="${displayUrl}" controls class="kuro-media kuro-media--video"></video>`
      } else if (isAudio) {
        ph.classList.add('kuro-media-wrap--audio')
        ph.innerHTML = `<audio src="${displayUrl}" controls class="kuro-media kuro-media--audio"></audio>`
      } else {
        ph.innerHTML = `<img src="${displayUrl}" alt="" class="kuro-media">`
      }
    } catch (err) {
      // ③ On failure, replace placeholder with an error indicator
      const ph = this.wysiwyg.querySelector(`#${uid}`)
      if (ph) {
        ph.className = 'kuro-media-wrap kuro-media-error'
        ph.innerHTML =
          `<span class="kuro-media-error__icon">❌</span>` +
          `<span class="kuro-media-error__msg"></span>`
        // ⚠ 文は textContent で入れる。ファイル名は利用者が付けた任意の文字列で、
        //   innerHTML に混ぜるとタグとして動く（v2.39 まではそうなっていた）。
        let text = ''
        try { text = this.options.uploadErrorText?.(file, err) ?? '' } catch { text = '' }
        ph.querySelector('.kuro-media-error__msg').textContent =
          text || tr('kuroEditor.text', { name: file.name })
      }
      console.error('[KuroEditor] onMediaUpload error:', err)
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // EVENT BINDING
  // ═══════════════════════════════════════════════════════════════════════════

  _bindEvents() {
    // Tab switching
    this.tabWysiwyg.addEventListener('click', () => this._setMode('wysiwyg'))
    this.tabView.addEventListener('click',    () => this._setMode('view'))
    this.tabSource.addEventListener('click',  () => this._setMode('source'))

    // Save (manual) — mmenu + tab bar
    this.saveBtn.addEventListener('click', () => {
      this.options.onSave?.(this.getContent())
      this._clearDirty()
    })
    this.tabSaveBtn.addEventListener('click', () => {
      this.options.onSave?.(this.getContent())
      this._clearDirty()
    })

    // ソースモードの編集は wysiwyg の MutationObserver では拾えない
    this.sourceArea.addEventListener('input', () => { this._markDirty(); this._scheduleBlockEmit() })

    // Auto-save toggle — tab bar is the single source of truth. The choice is
    // persisted (localStorage) so it survives reloads / re-mounts.
    this.tabAutoSaveCheck.addEventListener('change', () => {
      this._writeAutoSavePref(this.tabAutoSaveCheck.checked)
      this.tabAutoSaveCheck.checked ? this._startAutoSave() : this._stopAutoSave()
    })

    // Modal menu (mmenu buttons)
    for (const [id, btn] of Object.entries(this._mmenuBtns)) {
      btn.addEventListener('click', () => this._handleMMenu(id))
    }

    // Tab bar inline action buttons — same handlers, pass button as emoji anchor
    for (const [id, btn] of Object.entries(this._tabActionBtns)) {
      btn.addEventListener('click', () => this._handleMMenu(id, btn))
    }

    // ToC toggle button
    this.tabTocBtn.addEventListener('click', () => this._toggleToc())

    // Selection → popup menu
    this.wysiwyg.addEventListener('mouseup', () => this._onSelectionChange())
    this.wysiwyg.addEventListener('keyup',   () => this._onSelectionChange())

    // Media figure — two-click selection
    // mousedown: if the figure is already selected, deactivate BEFORE the click
    //   reaches the native media controls (native click may not propagate).
    this.wysiwyg.addEventListener('mousedown', (e) => {
      if (this._mode !== 'wysiwyg') return   // 閲覧モードではメディアメニューを出さない
      const figure = e.target.closest('.kuro-media-wrap[data-kuro-media]')
      if (figure && this.wysiwyg.contains(figure) && this.imageMenu.activeEl === figure) {
        this.imageMenu.deactivate()
        this._imageMenuJustDeactivated = true
      } else {
        this._imageMenuJustDeactivated = false
      }
    })

    // click: activate ImageMenu on first click; skip if mousedown already deactivated
    this.wysiwyg.addEventListener('click', (e) => {
      if (this._mode !== 'wysiwyg') return   // 閲覧モードではメディアメニューを出さない
      // Let the "↗ open link" button navigate naturally — don't open ImageMenu
      if (e.target.closest('.kuro-media-open-link')) return

      const figure = e.target.closest('.kuro-media-wrap[data-kuro-media]')
      if (figure && this.wysiwyg.contains(figure)) {
        if (this._imageMenuJustDeactivated) {
          // mousedown already deactivated; native media will handle this click
          this._imageMenuJustDeactivated = false
        } else {
          this.imageMenu.activate(figure)
          this.popm.hide()
        }
      } else if (!this.imageMenu.el.contains(e.target)) {
        this.imageMenu.deactivate()
      }
    })

    // selectionchange fires after the selection has actually changed — more reliable
    // than mouseup for detecting collapse (e.g. click inside table cell to deselect).
    this._onDocSelChange = () => {
      // 打っていた場所からカーソルが離れたら、打ちかけを 1 手として確定する（Undo の単位）。
      this._historyCaretBoundary()
      // キャレットが読みの中・読みの後ろに入ったら、ルビの直後へ出す
      this._guardRubyCaret()
      // 枠と枠の間の見えない着地点に入ったら、本物の空行にして見せる
      if (this._mode === 'wysiwyg') this._promoteHiddenCaretSlotAtSelection()
      // ⚠ 本文の中にキャレットがある間は、その位置を【常に】控える。blur のときだけ
      //   覚えていると、本文を一度も触っていない状態でツールバーから挿入したとき
      //   「最後に居た場所」が無く、挿入が本文の先頭に飛ぶ（＝画面も先頭へ戻る）。
      try {
        const s = window.getSelection()
        if (s?.rangeCount && this.wysiwyg.contains(s.getRangeAt(0).startContainer)) {
          this._savedRange = s.getRangeAt(0).cloneRange()
        }
      } catch { /* noop */ }
      // W3: キャレットが保留 block を離れたら確定マージする
      if (this._heldOps && this._heldOps.size) this._releaseHeldBlocks('caret')
      if (this._mode === 'wysiwyg' && this.popm.el.classList.contains('kuro-popm--visible')) {
        const sel = window.getSelection()
        if (!sel?.rangeCount || sel.isCollapsed || sel.toString().length === 0) {
          // Selection collapsed: hide popm unless focus is inside it (e.g. color input)
          if (!this.popm.el.contains(document.activeElement)) this.popm.hide()
        } else {
          this.popm._updateActiveStates()
          this.popm._activeRange = sel.getRangeAt(0).cloneRange()
        }
      }
      // Close line popup whenever the selection (caret) moves
      if (this.linePopupMenu.isVisible) this.linePopupMenu.close()
      // Show the roundbox menu when the caret enters a box. selectionchange is the
      // only signal that fires for toolbar-insert, keyboard navigation and
      // programmatic selection (none of which produce a mouseup/keyup inside the
      // box). Only ACTIVATE here — never deactivate on selectionchange, otherwise
      // using the menu's own controls (which move focus/selection out of the box)
      // would dismiss it. Deactivation stays on mouseup / keyup / click-outside.
      if (this._mode === 'wysiwyg' && !this.roundboxMenu.isActive) {
        const box = this._roundboxAtCaret()
        if (box) this.roundboxMenu.activate(box)
      }
      // Reposition roundboxMenu when popm appears/moves (avoid overlap)
      if (this.roundboxMenu.isActive) this.roundboxMenu._position()
      // Link edit popup — caret on / next to a link shows it, moving away closes it
      this._updateLinkEditContext()
    }
    document.addEventListener('selectionchange', this._onDocSelChange)

    // Cursor position → table context (document-level so it fires even when
    // mouseup lands on a floating menu element rather than the wysiwyg itself).
    // Skip when mouseup is ON the table menu — those buttons manage their own
    // state and re-running _updateTableContext would race with delete actions.
    this._onDocMouseup = (e) => {
      if (this._mode === 'wysiwyg' &&
          !this.tableManager.el.contains(e.target) &&
          !this.tableInserter.container.contains(e.target)) {
        this._updateTableContext()
      }
      if (this._mode === 'wysiwyg' && !this.roundboxMenu.el.contains(e.target)) {
        this._updateRoundboxContext()
      }
    }
    document.addEventListener('mouseup', this._onDocMouseup)
    this.wysiwyg.addEventListener('keyup', () => {
      this._updateTableContext()
      this._updateRoundboxContext()
    })

    // RecipeCard の操作（仕様 §4）。カードは contenteditable="false" なので
    // 本文の編集経路とは競合しない。
    //   クリック  … 編集モーダルを開く（カードは中を直接いじれないので、
    //                「選んだら直せる」が唯一の自然な導線になる）
    //   🗑       … カードごと削除（undo で戻せるので確認は挟まない）
    // ダブルクリックでも同じモーダルが開く（1 回目の click で既に開いている）。
    this.wysiwyg.addEventListener('click', (e) => {
      if (this._mode !== 'wysiwyg' || !this.recipeDialog) return
      const card = e.target?.closest?.(RECIPE_CARD_SEL)
      if (!card || !this.wysiwyg.contains(card)) return
      e.preventDefault()
      this._openRecipeCard(card)
    })
    // JobCard・ContactForm もクリックでモーダルを開く(レシピと同じ導線)
    this.wysiwyg.addEventListener('click', (e) => {
      if (this._mode !== 'wysiwyg') return
      for (const kind of ['job', 'contact']) {
        const spec = this._atomicSpec(kind)
        if (!spec.dialog) continue
        const card = e.target?.closest?.(spec.sel)
        if (!card || !this.wysiwyg.contains(card)) continue
        e.preventDefault()
        this._editingAtomic = { kind, card }
        spec.dialog.open(spec.decode(card.getAttribute(spec.attr)))
        return
      }
    })

    // タブバーの幅が変わるたびに文字カウンターの居場所を測り直す。
    // viewport ではなくタブバー自身を見る（エディタはホストの任意幅の中に
    // 埋め込まれ、ToC パネルの開閉やペイン幅の変化でも折り返しは変わる）。
    // ResizeObserver 内での DOM 変更はループを招きうるので rAF に逃がす。
    if (typeof ResizeObserver !== 'undefined') {
      let pending = false
      this._tabBarRO = new ResizeObserver(() => {
        if (pending) return
        pending = true
        requestAnimationFrame(() => { pending = false; this._syncCharCountSlot() })
      })
      this._tabBarRO.observe(this.tabBar)
    }
    this._syncCharCountSlot()

    // IME 変換中はその block を凍結し、リモート更新を保留する（W3・§4.5.2）。
    // 変換確定後だけ文書変更として扱う（未確定 preedit は個人辞書の漏洩になるため送らない）。
    this.wysiwyg.addEventListener('compositionstart', () => {
      this._composingBid = this._caretBid()
    })
    this.wysiwyg.addEventListener('compositionend', () => {
      this._composingBid = null
      this._releaseHeldBlocks('compositionend')
    })
    // キャレット離脱時の確定マージは既存の _onDocSelChange に相乗り（下で登録）。

    // OS のメニュー・スマホの取り消し／やり直しを拾う（2026-10-03）。
    //
    // Ctrl/⌘+Z と Y だけを見ていたので、**鍵盤を持たない経路**からの取り消しが
    // 素通りしていた — iOS の3本指スワイプ・編集メニュー、Android の操作、
    // macOS の「編集 ▸ 取り消す」はキーを伴わず `beforeinput` の
    // `historyUndo` / `historyRedo` として来る。素通りすると、ブラウザ自身が
    // contenteditable を巻き戻し、**こちらの履歴と中身が食い違う**
    // （以後の Undo が別物を指す）。だから必ず止めて、こちらの手で戻す。
    // 変換中はカーソルの移動を区切りにしない（変換の候補を選ぶあいだも選択は動く）。
    this.wysiwyg.addEventListener('compositionstart', () => { this._composing = true })
    // クリック・タップでカーソルを置き直すのも区切り（矢印キーと同じ理由で、selectionchange を待たない）。
    this.wysiwyg.addEventListener('pointerdown', () => {
      if (this._histTimer != null && !this._composing) this._commitSnapshot()
    })
    this.wysiwyg.addEventListener('compositionend', () => { this._composing = false; this._wrapLooseLine(); this._noteHistoryCaret() })
    this.wysiwyg.addEventListener('beforeinput', (e) => {
      // Editing-only caret slots become real paragraphs only when the user
      // starts entering content into one.
      if (e.inputType?.startsWith('insert')) this._promoteCaretSlotAtSelection()
      // 履歴の区切り: 貼り付け・ドロップ・切り取り・書式は【1 手】、打鍵は畳む（_historyStep）。
      if (/^(insertFromPaste|insertFromDrop|insertFromYank|insertReplacementText|deleteByCut|deleteByDrag|format)/.test(e.inputType ?? '')) {
        this._historyStep()
      } else if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') {
        this._histSeal = false   // 打鍵は操作ではない（ボタンが本文を変えなかったときの区切りを解く）
        this._historyTypingBoundary(e)   // 改行・入力⇄削除で切る
      }
      // ルビの端の Backspace / Delete は読みではなく親文字を消す
      if (this._handleRubyBeforeInput(e)) return
      if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return
      // コードブロック (<textarea>) は自分の履歴を持つ（keydown と同じ扱い）。
      if (e.target.closest?.('.kuro-code-wrap')) return
      e.preventDefault()
      if (e.inputType === 'historyUndo') this._undo()
      else this._redo()
    })

    // Content change → ToC + auto-list + special-link detection
    this.wysiwyg.addEventListener('input', (e) => {
      // コードブロック textarea の入力はここへは届かない（_wireCodeBlock が
      // stopPropagation する）。textarea の dirty 検知 + undo 履歴は
      // _wireCodeBlock 内の専用 input リスナーが直接駆動する。
      // ルビの形を直す（親文字が空・読みが空・読みの後ろに入った字）。変換中は触らない。
      if (!e.isComposing) this._wrapLooseLine()
      if (!e.isComposing) this._repairRubies()
      this._markDirty()
      this._scheduleSnapshot()
      this._noteHistoryCaret()
      this.toc._update()
      this._detectAutoList(e)
      this._detectSpecialLink(e)
      this._detectEmojiShortcode(e)
      this._resetSplitCheckItems(e)   // Enter で生まれた空項目のチェックを落とす
      this._ensureCaretSlots()
      this._updateCharCount()
      this._syncRecipeBtn()   // 貼付・削除・undo/redo でカードの有無が変わる
      this._syncJobBtn()
      if (this.imageMenu.isVisible) this.imageMenu.deactivate()
      // Code blocks are <textarea>-based now; their own input listener handles
      // gutter sync. Nothing to do at the wysiwyg level.
    })

    // チェックリストの箱をタップ → チェックのトグル。
    //  ⚠ pointerdown で拾って preventDefault する。click まで待つとブラウザが
    //    先にキャレットを箱の位置へ動かしてしまい、「チェックしただけなのに
    //    カーソルが飛ぶ」ことになる。
    //  ⚠ 箱は ::before（疑似要素）なのでイベントの target になれない。<li> 自身で
    //    受けて、押された座標がマーカー領域かを _checklistMarkerHit で判定する。
    //    箱の外＝文字の上を押したときは何もしない（＝普通にキャレットが立つ）ので
    //    本文の編集を邪魔しない。
    //  閲覧モードではトグルしない（チェックは本文の変更 ＝ 編集不可の原則どおり。
    //  「読者がチェックできる Todo」は保存が絡むのでホスト側の責務）。
    //  ホストが viewCheck: true で引き受けたときだけ、閲覧モードでもトグルする。
    this.wysiwyg.addEventListener('pointerdown', (e) => {
      if (this._mode === 'view' && this.options.viewCheck) {
        const li = this._checklistItemAt(e.target)
        if (li && this._checklistMarkerHit(li, e)) { e.preventDefault(); this._toggleCheckItem(li) }
        return
      }
      if (this._mode !== 'wysiwyg') return
      // ルビの読みを押したら、親文字を選んで読み欄を開く（読みは本文の上では直さない）
      if (this._onRubyTextPointerDown(e)) return
      const tappedSlot = e.target.closest?.('[data-kuro-caret-slot]')
      if (tappedSlot?.parentElement === this.wysiwyg) {
        e.preventDefault()
        this._placeCaretIn(this._promoteCaretSlot(tappedSlot))
        return
      }
      // A tap on canvas whitespace creates a paragraph only where no line can be
      // made otherwise, or below the content (see _insertParagraphAtBlankPoint).
      // This is also the reliable escape hatch below terminal atomic/frame blocks
      // on Android contenteditable. 右クリックでは作らない。
      if (e.target === this.wysiwyg && !(e.button > 0) && this._insertParagraphAtBlankPoint(e.clientY)) {
        e.preventDefault()
        return
      }
      const li = this._checklistItemAt(e.target)
      if (!li || !this._checklistMarkerHit(li, e)) return
      e.preventDefault()
      this._toggleCheckItem(li)
    })

    // リンククリックの扱いはモードで分かれる。
    //  - 閲覧 ('view'): どのリンクも遷移させず、「新しいタブで開くか」を確認する
    //    （閲覧中に踏み外して記事から飛ばされるのを防ぐ）
    //  - 編集 ('wysiwyg'): 遷移させず、【キャレットをリンクの直後へ移してから】
    //    リンク編集ポップアップを開く。ポップアップはキャレット基準で位置決めする
    //    ので、こうすると必ずリンクの末尾（＝クリックした要素のすぐそば）に出る。
    //    リンク内部にキャレットが入った状態ではポップアップを出さない仕様
    //    （linkAtCaret は直前 / 直後のみ）ため、この移動が必要。
    //    URL カード ([[URL|]]) は contenteditable=false なので、そのままだと
    //    ブラウザのリンク遷移になってしまう点でも preventDefault が要る。
    //    （遷移はポップアップの「ジャンプ」ボタンで可能）
    // 公開ページでは JS が介在しないため通常のリンクとして遷移する。
    this.wysiwyg.addEventListener('click', (e) => {
      const a = e.target.closest?.('a')
      if (!a || !this.wysiwyg.contains(a)) return
      if (this._mode === 'view') {
        e.preventDefault()
        this.linkOpenDialog.open(a.href)
        return
      }
      if (this._mode !== 'wysiwyg') return
      // 編集対象外のリンクは従来どおり（カード型 [[[slug]]] とメディアのリンク
      // ボタンは、そのままブラウザに遷移させる）
      if (a.classList.contains('kuro-card-link') ||
          a.classList.contains('kuro-media-open-link')) return
      e.preventDefault()
      this._caretAfter(a)
      this.linkEditPopup.open(a)
    })

    // Remember caret before losing focus (for emoji insert after panel opens)
    this.wysiwyg.addEventListener('blur', () => {
      const sel = window.getSelection()
      if (sel?.rangeCount) this._savedRange = sel.getRangeAt(0).cloneRange()
    })

    // Hide floaters when clicking outside.
    // Store as instance property so destroy() can removeEventListener with the same ref.
    this._onDocMousedown = (e) => {
      const inEditor   = this.root.contains(e.target)
      const inPopm     = this.popm.el.contains(e.target)
      const inEmoji    = this.emojiPanel.el.contains(e.target)
      const inHr       = this.hrPanel.el.contains(e.target)
      const inTable    = this.tableManager.el.contains(e.target) ||
                         this.tableInserter.container.contains(e.target)
      const inMedia    = this.mediaDialog.el.contains(e.target)
      const inImage    = this.imageMenu.el.contains(e.target)
      const inLine     = this.linePopupMenu.el.contains(e.target)
      const inRoundbox = this.roundboxMenu.el.contains(e.target)
      const inLinkEdit = this.linkEditPopup.el.contains(e.target)
      if (!inEditor && !inPopm && !inEmoji) this.popm.hide()
      if (!inEditor && !inPopm && !inEmoji) this.emojiPanel.hide()
      if (!inHr) this.hrPanel.hide()
      if (!inEditor && !inTable) this.tableManager.deactivate()
      if (!inMedia) this.mediaDialog.hide()
      if (!inImage && !inEditor) this.imageMenu.deactivate()
      if (!inLine && !inTable) this.linePopupMenu.close()
      if (!inEditor && !inRoundbox) this.roundboxMenu.deactivate()
      if (!inEditor && !inLinkEdit) this.linkEditPopup.close()
    }
    document.addEventListener('mousedown', this._onDocMousedown)

    // ── Tap / click feedback ──────────────────────────────────────────────
    // Briefly flood the pressed button so touch users see exactly which control
    // they hit (the finger hides it); also sharpens mouse feedback. Delegated to
    // ANY <button> in this editor's chrome or its body-level floats — every
    // KuroEditor control is a <button> and carries a kuro- class, so the
    // [class*="kuro-"] guard skips host-page buttons. pointerdown covers
    // touch / mouse / pen. The flash CSS (.kuro-tap-flash) lives in editor.css.
    this._onDocPointerdown = (e) => {
      const btn = e.target?.closest?.('button')
      if (!btn || btn.disabled || !btn.closest('[class*="kuro-"]')) return
      // エディタのボタンは操作 = 履歴の区切り（打った直後に押しても別の 1 手）。
      this._historyStep()
      btn.classList.remove('kuro-tap-flash')
      void btn.offsetWidth   // reflow so a rapid re-tap restarts the animation
      btn.classList.add('kuro-tap-flash')
      btn.addEventListener('animationend', (ev) => {
        if (ev.animationName === 'kuro-tap-flash') btn.classList.remove('kuro-tap-flash')
      }, { once: true })
    }
    document.addEventListener('pointerdown', this._onDocPointerdown, true)

    // Keyboard shortcuts
    this.wysiwyg.addEventListener('keydown', (e) => this._onKeydown(e))

    // ── Broken URL media (img / video / audio load failure) ──────────────
    // error events don't bubble → must use capture phase.
    // Replace the broken element with a visible, clickable placeholder so the
    // user can select it and delete (or fix the URL) via the ImageMenu.
    this.wysiwyg.addEventListener('error', (e) => {
      const target = e.target
      if (this._degradeUrlCardImage(target)) return
      if (!target.classList?.contains('kuro-media')) return
      const figure = target.closest('.kuro-media-wrap[data-kuro-media]')
      if (!figure || !this.wysiwyg.contains(figure)) return
      const src = target.getAttribute('src') || ''
      // 公開ページの error リスナと同一マークアップ（buildBrokenMedia＝単一の正）。
      // src は buildBrokenMedia 内で _escapeHtml 済み（XSS-safe）。
      figure.innerHTML = buildBrokenMedia(src)
    }, true)

    // ── Drag-and-drop media files ─────────────────────────────────────────
    // Without these handlers the browser opens the dropped file in a new tab.
    this.wysiwyg.addEventListener('dragover', (e) => {
      if (this._mode !== 'wysiwyg') return   // 閲覧モードは受け付けない
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      this.wysiwyg.classList.add('kuro-drag-over')
    })

    this.wysiwyg.addEventListener('dragleave', (e) => {
      // Only remove the indicator when the pointer truly leaves the pane
      if (!this.wysiwyg.contains(e.relatedTarget)) {
        this.wysiwyg.classList.remove('kuro-drag-over')
      }
    })

    this.wysiwyg.addEventListener('drop', (e) => {
      // 閲覧モード: 既定動作 (ブラウザがファイルを開く) だけ止めて、挿入はしない
      if (this._mode !== 'wysiwyg') { e.preventDefault(); return }
      e.preventDefault()
      this._historyStep()
      this.wysiwyg.classList.remove('kuro-drag-over')

      const files = [...(e.dataTransfer.files ?? [])]
        .filter(f => f.type.startsWith('image/') || f.type.startsWith('video/') || f.type.startsWith('audio/'))
      if (!files.length) return

      // Move caret to the exact drop position before inserting
      this._setCaretFromPoint(e.clientX, e.clientY)

      for (const file of files) {
        if (this.options.onMediaUpload) {
          this._insertMediaFile(file)
        } else {
          // Fallback when no upload callback: show via blob URL (dev/demo only)
          this._insertMediaURL(URL.createObjectURL(file))
        }
      }
    })

    // ── Paste image from clipboard (Ctrl+V) ───────────────────────────────
    this.wysiwyg.addEventListener('paste', (e) => {
      // 閲覧モード: contenteditable=false でもここは呼ばれる。画像ペーストは
      // 自前で挿入しているので明示的に止める（テキストはブラウザが弾く）
      if (this._mode !== 'wysiwyg') { e.preventDefault(); return }
      // 貼り付けは 1 手（直前の打鍵とも、直後の打鍵とも混ぜない）。自前で挿す経路は
      // beforeinput を通らないので、ここで区切る。
      this._historyStep()
      // ① 画像ペースト
      const items = [...(e.clipboardData?.items ?? [])]
        .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
      if (items.length) {
        e.preventDefault()
        for (const item of items) {
          const file = item.getAsFile()
          if (!file) continue
          if (this.options.onMediaUpload) this._insertMediaFile(file)
          else                            this._insertMediaURL(URL.createObjectURL(file))
        }
        return
      }

      // ①.5 [[…]] トークン単体のペースト（media 画面の「MID をコピー」→本文貼り付け）
      //      は、本文タイプ時（_detectSpecialLink）と同じ表示展開を通す。データは
      //      [[…]] トークンのまま（renderSpecialLinks が data-kuro-* にトークンを保存し、
      //      getContent で [[…]] に戻る＝非改変）。単体トークンだけを対象にし、通常の
      //      複数行テキスト貼り付けには一切干渉しない。
      const plainTok = (e.clipboardData?.getData('text/plain') ?? '').trim()
      if (/^\[\[.+\]\]$/.test(plainTok)) {
        const rendered = renderSpecialLinks(plainTok, this.options.urlResolver, this._supportedKinds)
        if (rendered !== plainTok) {
          e.preventDefault()
          execFormat('insertHTML', rendered)
          return
        }
      }

      // ② リッチテキスト (HTML) — 色などテーマに反するインラインスタイルを除去して貼付。
      //   外部 (特に暗いテーマのページ) からのコピーは color/background が焼き込まれ、
      //   そのままだと公開ページ (明背景) で白文字→読めない、になる。除去して文書の
      //   テーマ色を継承させる。
      //
      //   ⚠ text/html がある場合は text/plain の CSV / TSV 判定より先に
      //   扱う。KuroEditor 内の複数行コピーは両方を持ち、plain 側にタブや
      //   半角カンマが含まれると、本文や callout の構造を捨てて表にしてしまう。
      const html = e.clipboardData?.getData('text/html') ?? ''
      if (html) {
        e.preventDefault()
        this._pasteSanitizedHTML(html)
        return
      }

      // ③ 純テキストペースト — CSV / TSV ならテーブルに変換
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (text && this._looksLikeTabularData(text)) {
        e.preventDefault()
        this._pasteTabularData(text)
        return
      }
      // それ以外 (純テキスト) は通常のテキストペーストを通す
    })

    // ── コピー — クリップボードに【正規形】を書く ─────────────────────────
    // Chrome の既定の直列化は本文を壊す。計算済みスタイルをインラインで焼き込み
    // (font-size: 15px; font-weight: 400 の出所)、選択が見出しの内側から始まると
    // 全体をその見出しで包む (<h1> が記事全体を飲み込む)。ブラウザ側に止める
    // 設定は無いので、こちらで中身を差し替える。
    //
    // Range.cloneContents() は部分選択された祖先を【兄弟として】複製するので、
    // 文脈要素の入れ子がそもそも生まれない。あとは保存と同じ直列化を通すだけで
    // 「保存される HTML」と「コピーされる HTML」が一致する。
    //
    // ⚠ cut は扱わない。preventDefault すると削除まで止まるので、範囲を自分で
    //   消す必要があり、Undo 履歴とキャレット復元まで巻き込む。エディタ内で
    //   切って貼る経路は貼り付け側の掃除で同じ結果になる。
    this.wysiwyg.addEventListener('copy', (e) => {
      // コードブロックの <textarea> からのコピーは素通し (中身はコードそのもの)
      const tag = e.target?.tagName
      if (tag === 'TEXTAREA' || tag === 'INPUT') return
      const sel = window.getSelection?.()
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return
      const range = sel.getRangeAt(0)
      if (!this.wysiwyg.contains(range.commonAncestorContainer)) return
      let html
      try {
        html = this._canonicalSelectionHtml(range)
      } catch {
        return   // 直列化できない選択はブラウザ既定に任せる (壊すよりまし)
      }
      if (!html) return
      e.clipboardData?.setData('text/html', html)
      e.clipboardData?.setData('text/plain', sel.toString())
      e.preventDefault()
    })
  }

  /**
   * 選択範囲を、保存されるのと同じ正規形の HTML にする。
   * @param {Range} range
   * @returns {string}
   */
  _canonicalSelectionHtml(range) {
    const box = document.createElement('div')
    box.appendChild(range.cloneContents())
    // ブロック ID は文書ごとのもの。貼り付け側でも落とすが、コピー時点で外して
    // おけば他アプリへ出ていく HTML にも編集用の内部属性が混ざらない。
    return stripInternalIds(this._serializeForExport(box))
  }

  /**
   * DOM の断片 (文書全体でも選択範囲でも) を、保存される形の HTML にする。
   * getContent とコピーで共有する —— 別実装にすると
   * 「保存した本文」と「コピーした本文」がずれる。
   * @param {Element} root  破壊してよい【複製】。生の DOM を渡さないこと
   * @returns {string}
   */
  _serializeForExport(root) {
    this._serializeCodeBlocksToHtml(root)
    // RecipeCard の内側を正本(data-recipe)から作り直す = 編集用 chrome を保存しない
    this._serializeRecipeCards(root)
    this._serializeAtomicCards(root)
    this._stripCaretSlots(root)
    // Strip the presentational atomic-block wrappers so the stored form is the
    // same token-based shape as before this feature (no migration, no drift).
    this._unwrapAtomicBlocks(root)
    return normalizeContentHtml(unrenderSpecialLinks(root.innerHTML))
  }

  /**
   * Paste rich HTML in the editor's own form (本文の形 — the same conform the
   * API and save use; see {@link _sanitizePastedHTML}).
   * @param {string} html  clipboard `text/html`
   */
  _pasteSanitizedHTML(html) {
    const clean = this._sanitizePastedHTML(html)
    if (!clean) return
    // A block fragment pasted at the edge of a line must stay a sibling block.
    // execCommand('insertHTML') interprets it in the current editing context:
    // at the end of an <li>, Chrome turns a copied <h3> + <ul> into styled
    // inline text + a nested list and leaves an orphan <br>.  Besides changing
    // the meaning, that is exactly the shape that later makes OL/UL operations
    // and caret restoration fail.  Here we still have both pieces of intent —
    // "this clipboard fragment contains blocks" and "the caret is at a line
    // edge" — so insert the nodes as siblings before the browser can rewrite
    // them.  The API cannot safely repair this later because a nested list is
    // valid HTML and may be intentional.
    if (this._insertBlockPasteAtLineEdge(clean)) return
    execFormat('insertHTML', clean)
  }

  /**
   * Insert a block-rich paste beside the current line when the caret is at its
   * start/end. Returns true when handled. Mid-line paste keeps the browser path.
   */
  _insertBlockPasteAtLineEdge(html) {
    const sel = window.getSelection()
    if (!sel?.rangeCount || !sel.isCollapsed) return false
    const range = sel.getRangeAt(0)
    if (!this.wysiwyg.contains(range.startContainer)) return false

    const box = document.createElement('div')
    box.innerHTML = html
    const BLOCK = 'p,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,pre,table,figure,hr,.kuro-callout,.kuro-roundbox,[data-kuro-block]'
    if (![...box.children].some((el) => el.matches(BLOCK))) return false

    const line = this._nearestLine(range.startContainer)
    if (!line || line === this.wysiwyg) return false
    const empty = !line.textContent?.trim() && !line.querySelector('img,video,audio,iframe,table,figure')
    const atStart = empty || this._caretAtBlockEdge(line, range, 'start')
    const atEnd   = empty || this._caretAtBlockEdge(line, range, 'end')
    if (!atStart && !atEnd) return this._insertBlocksMidLine(line, range, box)

    const nodes = [...box.childNodes]
    const lastMeaningful = [...nodes].reverse().find((n) =>
      n.nodeType === Node.ELEMENT_NODE || n.textContent?.trim())
    if (!lastMeaningful) return false

    if (line.tagName === 'LI') {
      this._insertBlocksBesideListItem(line, nodes, empty ? 'replace' : atEnd ? 'after' : 'before')
    } else {
      if (empty) {
        line.before(...nodes)
        line.remove()
      } else if (atEnd) {
        line.after(...nodes)
      } else {
        line.before(...nodes)
      }
    }

    try { sel.setBaseAndExtent(lastMeaningful.parentNode, [...lastMeaningful.parentNode.childNodes].indexOf(lastMeaningful) + 1,
                               lastMeaningful.parentNode, [...lastMeaningful.parentNode.childNodes].indexOf(lastMeaningful) + 1) } catch {}
    return true
  }

  /**
   * 行の途中にブロック（表など）を貼る: 行をキャレットで 2 つに割り、間に入れる。
   *
   * ブラウザ（insertHTML）に任せると、割れた後ろの行の頭の空白が &nbsp; になって残る
   * （"hello world" の hello の後ろに貼ると、後ろは "&nbsp;world"）。行の頭と末尾の
   * 空白は見えないので、割った境目の空白はここで落とす。
   * 段落・見出しだけ（リスト項目は _insertBlocksBesideListItem、セルの中はブラウザ任せ）。
   */
  _insertBlocksMidLine(line, range, box) {
    if (!/^(P|H[1-6])$/.test(line.tagName) || line.closest('td,th,li')) return false
    // 段落・見出しだけの断片は、これまでどおりブラウザに任せる（最初の段落が今の行に溶け込む）
    if ([...box.children].every((el) => /^(P|H[1-6])$/.test(el.tagName))) return false
    const sel = window.getSelection()
    const r = range.cloneRange()
    r.setEnd(line, line.childNodes.length)
    const tail = line.cloneNode(false)
    tail.removeAttribute('data-bid')
    tail.removeAttribute('data-cbid')
    tail.appendChild(r.extractContents())
    const trimEdge = (el, end) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      const texts = []
      for (let t = w.nextNode(); t; t = w.nextNode()) texts.push(t)
      const t = end ? texts[texts.length - 1] : texts[0]
      if (t) t.data = end ? t.data.replace(/[ \u00a0]+$/, '') : t.data.replace(/^[ \u00a0]+/, '')
      if (!el.textContent && !el.querySelector('img,br,video,audio,iframe')) el.innerHTML = '<br>'
    }
    trimEdge(line, true)
    trimEdge(tail, false)
    const nodes = [...box.childNodes]
    line.after(...nodes, tail)
    const last = nodes[nodes.length - 1]
    try {
      const idx = [...last.parentNode.childNodes].indexOf(last) + 1
      sel.setBaseAndExtent(last.parentNode, idx, last.parentNode, idx)
    } catch {}
    return true
  }

  /** Split a list around one item and insert block nodes between the halves. */
  _insertBlocksBesideListItem(li, nodes, where) {
    const list = li.parentElement
    const parent = list?.parentNode
    if (!list || !parent || !['UL', 'OL'].includes(list.tagName)) return

    const tailFirst = where === 'before' ? li : li.nextElementSibling
    let tail = null
    if (tailFirst) {
      tail = list.cloneNode(false)
      tail.removeAttribute('data-bid')
      tail.removeAttribute('data-cbid')
      if (list.tagName === 'OL') this._setSplitOLStart(tail, list, tailFirst)
      for (let n = tailFirst; n;) {
        const next = n.nextElementSibling
        tail.appendChild(n)
        n = next
      }
    }
    if (where === 'replace') li.remove()

    const anchor = document.createComment('paste')
    if (list.children.length) list.after(anchor)
    else { list.before(anchor); list.remove() }
    anchor.replaceWith(...nodes)
    const last = nodes[nodes.length - 1]
    if (tail) last.after(tail)
  }

  /**
   * Pure sanitize step of {@link _pasteSanitizedHTML} — clipboard markup in,
   * cleaned markup out, no selection/DOM side effects (kept separate so the
   * rules are directly testable).
   *
   * **形と値は normalize.js の conform だけが決める**（API・保存・読み込みと同じ 1 つの
   * 実装。2026-10-17 の決定）。貼り付けだけの決まりは持たない — 経路ごとに結果が違うと、
   * 後で「なぜこの本文だけこうなるのか」が分からなくなる。貼り付けを良くしたいときは
   * conform を直す。ここに残すのは【挿す】ための扱いだけ:
   *   - クリップボードの StartFragment〜EndFragment だけを読む（<head> などを拾わない）
   *   - data-bid / data-cbid を外す（貼った写しは新しいブロック。元と同じ id にしない）
   *   - 行の中の文字だけの断片は段落で包まない（包むと貼っただけで行が割れる）
   *   - [[…]] を描く（本文に挿すのは描いた形）
   * @param {string} html  clipboard `text/html`
   * @returns {string} cleaned markup
   */
  _sanitizePastedHTML(html) {
    const frag = html.match(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/)
    const markup = frag ? frag[1] : html
    let out = normalizeContentHtml(markup).replace(/\sdata-c?bid="[^"]*"/g, '')
    // 段落 1 つ分（属性なし）の断片は、行の中へ入る。外のアプリやページの 1 行の
    // コピーは <p>・<div> に包まれて来ることが多く（VS Code・メモ・段落ごとの選択）、
    // 段落のまま挿すと行が割れて「前後に改行が入る」。段落 2 つ以上・見出し・寄せや
    // 行間を持つ段落はブロックのまま。
    const m = /^<p>([\s\S]*)<\/p>$/.exec(out)
    if (m && !/<(p|h[1-6]|ul|ol|li|table|blockquote|pre|figure|hr|div)[\s>]/.test(m[1])) out = m[1]
    return renderSpecialLinks(out, this.options.urlResolver, this._supportedKinds)
  }

  /**
   * 「CSV / TSV っぽいテキスト」かどうかを判定する。
   * 条件: 2 行以上 + 全行が同じ区切り数 (tab か comma) を持つ。
   */
  _looksLikeTabularData(text) {
    const lines = text.split(/\r?\n/).filter(l => l.length > 0)
    if (lines.length < 2) return false

    const hasTab   = lines[0].includes('\t')
    const hasComma = lines[0].includes(',')
    if (!hasTab && !hasComma) return false
    const sep = hasTab ? '\t' : ','

    const firstCount = lines[0].split(sep).length
    if (firstCount < 2) return false

    // 通常の複数行本文に偶然カンマ / タブが 1 つあっても表にしない。
    // 各行の列数が完全に一致するときだけ表とみなす。
    return lines.every(l => l.split(sep).length === firstCount)
  }

  /** CSV / TSV テキストをテーブルに変換して挿入。 */
  _pasteTabularData(text) {
    const lines = text.split(/\r?\n/).filter(l => l.length > 0)
    const useTab = lines[0].includes('\t')
    const rows = lines.map(line => useTab ? line.split('\t') : line.split(','))

    // セル内容を HTML エスケープ
    const escape = (s) => s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')

    const html =
      `<table class="kuro-table"><tbody>` +
        rows.map(row =>
          `<tr>` + row.map(cell => {
            const txt = escape(cell.trim())
            return `<td contenteditable="true">${txt || '<br>'}</td>`
          }).join('') + `</tr>`
        ).join('') +
      `</tbody></table><p><br></p>`

    this.wysiwyg.focus()
    execFormat('insertHTML', html)
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // EVENT HANDLERS
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Move the caret (and _savedRange) to the point (x, y) in viewport coords.
   * Used after a file drop so the media is inserted exactly where the user dropped it.
   */
  _setCaretFromPoint(x, y) {
    let range = null
    if (document.caretRangeFromPoint) {
      // Chrome / Safari
      range = document.caretRangeFromPoint(x, y)
    } else if (document.caretPositionFromPoint) {
      // Firefox
      const pos = document.caretPositionFromPoint(x, y)
      if (pos) {
        range = document.createRange()
        range.setStart(pos.offsetNode, pos.offset)
        range.collapse(true)
      }
    }
    if (!range) return
    this.wysiwyg.focus()
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)
    this._savedRange = range.cloneRange()
  }

  _onSelectionChange() {
    // 閲覧モードでは選択できても書式ポップアップは出さない（コピーの邪魔をしない）
    if (this._mode !== 'wysiwyg') { this.popm.hide(); return }
    // ⚠ **自分の入力欄に焦点があるあいだは畳まない**（v2.39.3）。
    //
    // ルビの読みや色の欄へ焦点が移ると、本文の選択は browser 側で解かれる
    // ——「選択が無い＝畳む」で判定すると、**打ち始めた瞬間に欄ごと消える**。
    // 文字も入らないので、利用者からは「入力できない」としか見えない。
    //
    // ⚠ ここは `_onDocSelChange` と**別の入り口**である。あちらには同じ番が
    //   あったが、こちらは mouseup / keyup 起点で素通しだった。KuroNote は
    //   タッチ選択で mouseup が出ないため `selectionchange` からこちらを直に
    //   呼んでおり、**アプリでだけ再現していた**（2026-09-05 実機）。
    if (this.popm.el.contains(document.activeElement)) return
    hasSelection() ? this.popm.show() : this.popm.hide()
  }

  _updateTableContext() {
    const sel = window.getSelection()
    if (!sel?.rangeCount) {
      this.tableManager.deactivate()
      this.tableInserter.deactivate()
      return
    }
    const cell  = findCell(sel.getRangeAt(0).startContainer)
    const table = cell?.closest('table')
    if (table) {
      this.tableManager.activate(table)
      this.tableInserter.activate(table)
      this.tableInserter.updateCursor(cell)
    } else {
      this.tableManager.deactivate()
      this.tableInserter.deactivate()
    }
  }

  /**
   * Show the LinkEditPopup while the (collapsed) caret is inside or immediately
   * before / after a link; close it as soon as the caret moves elsewhere.
   * Runs on every selectionchange.
   */
  _updateLinkEditContext() {
    if (this._mode !== 'wysiwyg') return
    // Typing in the popup fields moves focus out of the wysiwyg — keep it open
    if (this.linkEditPopup.el.contains(document.activeElement)) return
    // 🗑 でリンクを消した直後は、キャレットが隣の行の先頭 = 別のリンクの真横に
    // 着地する（出典リストなど）。そのまま開くと「同じ位置にポップアップが出た
    // まま中身だけ次のリンクに入れ替わる」ことになり、🗑 の連打で意図しない
    // リンクまで消してしまう。削除直後の一瞬だけ自動オープンを止める。
    if (this.linkEditPopup.isReopenBlocked) { this.linkEditPopup.close(); return }
    const sel = window.getSelection()
    const a = sel?.rangeCount && sel.isCollapsed
      ? linkAtCaret(sel.getRangeAt(0), this.wysiwyg)
      : null
    if (a) this.linkEditPopup.open(a)
    else   this.linkEditPopup.close()
  }

  /** Auto-detect "1. " / "- " / "* " / "[] " list starters at line beginning. */
  _detectAutoList(e) {
    if (e.inputType && !e.inputType.startsWith('insert')) return
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    const node  = range.startContainer
    if (node.nodeType !== Node.TEXT_NODE) return

    // IMPORTANT: input events bubble from nested contenteditable elements such as
    // <code contenteditable="true"> inside code blocks.  Running execCommand inside
    // a .kuro-code block creates an invalid <ul> inside an inline <code> element;
    // the browser then "fixes" the nesting by placing the second <li> as a direct
    // child of <code>, which makes it inherit the green-300 text color.  Guard here.
    if (node.parentElement?.closest('.kuro-code-wrap, .kuro-code')) return

    const text   = node.textContent
    const offset = range.startOffset
    // Get text from start of current text node to caret
    const before = text.slice(0, offset)
    const lineText = before.split('\n').pop()

    const olMatch = lineText.match(/^(\d+)\.\s$/)
    if (olMatch) {
      // Capture the typed number so the OL starts at the right counter value.
      // e.g. "2. " → <ol start="2"> so the first visible item shows "2."
      const startNum = parseInt(olMatch[1], 10)
      this._replaceLinePrefix(node, lineText, offset, () => this._insertList('OL', startNum))
      return
    }
    // "[] " / "[ ] " / "[x] " → チェックリスト。
    // 「- [ ] 」を丸ごと待ち受けはしない: "- " の時点で下の分岐が箇条書きへ
    // 変えてしまうので、続きの "[ ] " は【項目の中で】打たれる。項目の中でも
    // 段落でも同じように効かせるのが _startChecklist の役目。
    const ckMatch = lineText.match(/^\[([ xX]?)\]\s$/)
    if (ckMatch) {
      const checked = /[xX]/.test(ckMatch[1])
      this._replaceLinePrefix(node, lineText, offset, () => this._startChecklist(checked))
      return
    }
    if (/^[-*]\s$/.test(lineText)) {
      this._replaceLinePrefix(node, lineText, offset, () => this._insertList('UL'))
    }
  }

  /**
   * Detect a completed [[...]] / [[...|...]] / [[[...]]] pattern ending at the
   * cursor and expand it into rendered HTML immediately.
   *
   * Triggered on every ']' keystroke.  The [[[...]]] triple-bracket (card link)
   * is guarded against premature expansion: if the matched [[...]] is immediately
   * preceded by '[', we wait for the next ']' to complete the triple pattern.
   */
  _detectSpecialLink(e) {
    // Only react to a literal ']' insertion in WYSIWYG mode
    if (this._mode !== 'wysiwyg' || e.data !== ']') return

    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    const node  = range.startContainer
    if (node.nodeType !== Node.TEXT_NODE) return
    if (node.parentElement?.closest('.kuro-code-wrap, .kuro-code')) return

    const text   = node.textContent
    const offset = range.startOffset
    const before = text.slice(0, offset)

    // Match any complete [[...]] / [[...|...]] / [[[...]]] ending exactly at cursor.
    // The wiki label allows empty so [[URL|]] (URL card) expands too.
    const RE_END = /(?:\[\[\[([^\]]+)\]\]\]|\[\[([^\]|]+)\|([^\]]*)\]\]|\[\[([^\]]+)\]\])$/
    const m = RE_END.exec(before)
    if (!m) return

    const fullMatch  = m[0]
    const matchStart = offset - fullMatch.length

    // Defer [[...]] that is immediately preceded by '[' — it may be [[[...]]] in progress
    if (matchStart > 0 && text[matchStart - 1] === '[') return

    // Render via the same function used in setContent / mode switch
    const rendered = renderSpecialLinks(fullMatch, this.options.urlResolver, this._supportedKinds)
    if (rendered === fullMatch) return   // pattern produced no change

    // Replace the [[...]] text range with rendered HTML
    const replaceRange = document.createRange()
    replaceRange.setStart(node, matchStart)
    replaceRange.setEnd(node, offset)
    replaceRange.deleteContents()

    const tmp = document.createElement('div')
    tmp.innerHTML = rendered
    const frag = document.createDocumentFragment()
    while (tmp.firstChild) frag.appendChild(tmp.firstChild)
    // Sentinel span: lets us position the cursor cleanly after inserted content
    const sentinel = document.createElement('span')
    frag.appendChild(sentinel)
    replaceRange.insertNode(frag)

    const newRange = document.createRange()
    newRange.setStartAfter(sentinel)
    newRange.collapse(true)
    sel.removeAllRanges()
    sel.addRange(newRange)
    sentinel.remove()

    // 入力で URL カード [[slug|]] が展開されたら豪華表示を後追い取得
    if (rendered.includes('kuro-url-card')) this._enhanceUrlCards()
  }

  /**
   * Detect a `:shortcode:` pattern ending at the caret and replace it with
   * the corresponding emoji. Triggered on every ':' input.
   */
  _detectEmojiShortcode(e) {
    if (this._mode !== 'wysiwyg' || e.data !== ':') return

    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    const node  = range.startContainer
    if (node.nodeType !== Node.TEXT_NODE) return
    if (node.parentElement?.closest('.kuro-code-wrap, .kuro-code')) return

    const text   = node.textContent
    const offset = range.startOffset
    const before = text.slice(0, offset)
    // 末尾が :word: で終わるパターン
    const m = before.match(/:([a-z0-9_+-]+):$/i)
    if (!m) return

    const shortcode = m[0]
    const emoji = EMOJI_SHORTCODES[shortcode.toLowerCase()]
    if (!emoji) return

    // 置換
    const start = offset - shortcode.length
    const r = document.createRange()
    r.setStart(node, start)
    r.setEnd(node, offset)
    r.deleteContents()

    const tn = document.createTextNode(emoji)
    r.insertNode(tn)

    const nr = document.createRange()
    nr.setStartAfter(tn)
    nr.collapse(true)
    sel.removeAllRanges()
    sel.addRange(nr)
  }

  _replaceLinePrefix(textNode, prefix, caretOffset, insertCmd) {
    // Remove the prefix characters immediately BEFORE the caret. We must not key
    // off textNode.textContent.length: the same text node can hold text after
    // the caret on the line (e.g. typing "1. " in front of existing text), and
    // deleting the node tail would eat that trailing text instead of the prefix.
    const prefixLen = prefix.length
    const sel = window.getSelection()
    const range = document.createRange()
    range.setStart(textNode, caretOffset - prefixLen)
    range.setEnd(textNode, caretOffset)
    range.deleteContents()
    sel.removeAllRanges()
    sel.addRange(range)
    insertCmd()
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CHECKLIST — 記号リストのマーカー ☑（CHECKLIST_CLASS / CHECKED_ATTR 参照）
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * 与えられたノードを含む「チェックリストの項目」を返す。無ければ null。
   *
   * ⚠ 最も近い <li> の【直接の親】が checklist であることを見る。チェックリストの
   *   項目の中に普通の箇条書きを入れ子にしたとき、内側のマーカー位置を押しても
   *   外側の項目がトグルされない（closest('.kuro-ul-check') だと誤爆する）。
   */
  _checklistItemAt(node) {
    const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node
    const li = el?.closest?.('li')
    if (!li || !this.wysiwyg.contains(li)) return null
    return li.parentElement?.classList.contains(CHECKLIST_CLASS) ? li : null
  }

  /**
   * ポインタ座標がその項目の「箱」の領域かどうか。
   *
   * 箱は <li> の行頭側パディングの中に描かれる（content.css）ので、判定は
   * 「行頭側パディングの幅の内側」×「1 行目の高さの内側」。2 行目以降の行頭を
   * 押してもトグルしない（そこに箱は描かれていないため）。
   */
  _checklistMarkerHit(li, e) {
    const rect = li.getBoundingClientRect()
    if (!rect.width && !rect.height) return false   // 非表示 / 計測不能
    const cs   = getComputedStyle(li)
    const pad  = parseFloat(cs.paddingInlineStart || cs.paddingLeft) || 0
    if (!pad) return false
    // 行頭は書字方向で左右が入れ替わる（padding-inline-start と同じ側で測る）
    const x = cs.direction === 'rtl' ? rect.right - e.clientX : e.clientX - rect.left
    const y = e.clientY - rect.top
    const firstLine = parseFloat(cs.lineHeight) || rect.height
    return x >= 0 && x < pad && y >= 0 && y < Math.max(firstLine, pad)
  }

  /**
   * 1 項目のチェックを反転する。
   * dirty 点灯・undo 履歴・onBlockChange への通知は属性変化として
   * _dirtyObserver が拾うので、ここでは何も呼ばなくてよい。
   */
  _toggleCheckItem(li) {
    if (li.getAttribute(CHECKED_ATTR) === '1') li.removeAttribute(CHECKED_ATTR)
    else li.setAttribute(CHECKED_ATTR, '1')
  }

  /** 道具の「チェックリスト」。最後に居た行(無ければ末尾の新しい行)をチェックリストにする。 */
  _insertChecklist() {
    this.wysiwyg.focus()
    const sel = window.getSelection()
    const range = document.createRange()
    const last = this._savedRange
    if (last && last.startContainer !== this.wysiwyg && this.wysiwyg.contains(last.startContainer)) {
      range.setStart(last.startContainer, last.startOffset)
      range.setEnd(last.endContainer, last.endOffset)
    } else {
      const p = document.createElement('p')
      p.appendChild(document.createElement('br'))
      this.wysiwyg.appendChild(p)
      range.setStart(p, 0)
      range.collapse(true)
    }
    sel.removeAllRanges()
    sel.addRange(range)
    // 1 行なら打って作る時([] + スペース)と同じ道、何行か選んでいれば記号の付け替えと同じ道
    if (range.collapsed) this._startChecklist(false)
    else this._applyULStyle(CHECKLIST_CLASS)
  }

  /**
   * Enter で生まれた【空の】項目からチェックを外す。
   *
   * ⚠ ブラウザは Enter で <li> を属性ごと複製する。チェック済みの項目の末尾で
   *   Enter を押すと、次の項目が最初からチェック済みで生まれてしまう。
   * ⚠ 「キャレットのある項目のチェックを外す」では駄目。項目の【先頭】で Enter を
   *   押したときブラウザは空の項目を手前に挿し、キャレットは元の項目に残るので、
   *   本文のある項目のチェックが外れてしまう。空かどうかで判定すれば、末尾
   *   Enter（新しい空項目が後ろ）も先頭 Enter（空項目が前）も正しく処理でき、
   *   本文を持つ項目のチェックには絶対に触れない。
   */
  _resetSplitCheckItems(e) {
    if (this._mode !== 'wysiwyg') return
    if (!e.inputType?.startsWith('insertParagraph')) return   // Shift+Enter は対象外
    const li = this._checklistItemAt(window.getSelection()?.anchorNode)
    const ul = li?.parentElement
    if (!ul) return
    // 直下の <li> だけを見る（入れ子の箇条書きの項目には触らない）
    for (const item of ul.children) {
      if (item.tagName !== 'LI' || !item.hasAttribute(CHECKED_ATTR)) continue
      if (this._isBlankItem(item)) item.removeAttribute(CHECKED_ATTR)
    }
  }

  /**
   * 「Enter で生まれたばかりの空項目」か。
   * ⚠ textContent だけで見ない。画像やメディアだけを置いた項目は文字が無くても
   *   中身があるので、そこのチェックを外してはいけない（改行の巻き添えになる）。
   */
  _isBlankItem(li) {
    if (li.textContent.trim() !== '') return false
    return !Array.from(li.children).some((c) => c.tagName !== 'BR')
  }

  /**
   * 行頭の "[] " / "[ ] " / "[x] " をチェックリストに変える（_detectAutoList から）。
   * 既に箇条書きの中ならその <ul> をチェックリストへ変え、そうでなければ
   * <ul> を作ってから変える。
   * @param {boolean} checked  "[x]" で始めたときは最初からチェック済みにする
   */
  _startChecklist(checked) {
    const sel = window.getSelection()
    const inList = () => {
      let n = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null
      if (n?.nodeType === Node.TEXT_NODE) n = n.parentElement
      const li = n?.closest?.('li')
      return li && this.wysiwyg.contains(li) ? li : null
    }
    // 箇条書きの外なら先に <ul> を作る（キャレットは最初の <li> の末尾に置かれる）
    if (!inList()) this._insertList('UL')
    const li = inList()
    const ul = li?.parentElement
    if (!ul || ul.tagName !== 'UL') return
    // マーカー系クラスは排他（_applyULStyle と同じ扱い）
    Array.from(ul.classList).filter(c => c.startsWith('kuro-ul-')).forEach(c => ul.classList.remove(c))
    ul.classList.add(CHECKLIST_CLASS)
    if (checked) li.setAttribute(CHECKED_ATTR, '1')
  }

  _onKeydown(e) {
    // 閲覧モード: contenteditable=false でも Ctrl+B などのショートカットは
    // ここまで届く（そのまま通すと DOM 直操作の書式適用が走ってしまう）
    if (this._mode === 'view') return
    // IME 変換中のキーは IME のもの。日本語入力の Enter (変換確定) で
    // 引用/コールアウトの抜け出しや Tab のインデント処理を走らせない。
    if (isImeComposing(e)) return
    // 親文字の途中の改行は、ルビの手前か直後へ寄せる（ルビを割らない）
    if (e.key === 'Enter') this._moveCaretOutOfRubyForBreak()
    // ⚠ selectionchange は遅れて届き、次の打鍵の後になることがあるので、打鍵の前にも見る
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) this._guardRubyCaret()
    // カーソルを動かすキーは Undo の区切り（selectionchange は遅れて届き、次の打鍵の後になることがある）。
    if (/^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(e.key) && this._histTimer != null) this._commitSnapshot()
    // Native contenteditable navigation can remain trapped in the last table
    // cell / callout line on Android. Move into the explicit landing paragraph.
    if (e.key === 'ArrowDown' && this._handleCaretBarrierExit(e)) return
    // Dismiss image menu on any meaningful key — before input fires
    // (catches Delete / Backspace / Enter / printable chars; ignores pure modifiers)
    if (this.imageMenu.isVisible && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const meaningful = e.key.length === 1 ||
        e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter'
      if (meaningful) this.imageMenu.deactivate()
    }

    // ── Alt+T → ToC パネル切り替え ────────────────────────────────────────
    if (e.altKey && e.code === 'KeyT') {
      e.preventDefault()
      this._toggleToc()
      return
    }

    // ── Ctrl / Cmd shortcuts ───────────────────────────────────────────────
    if (e.ctrlKey || e.metaKey) {
      switch (e.key.toLowerCase()) {
        case 'b': e.preventDefault(); this._historyStep(); this._format('bold');      return
        case 'i': e.preventDefault(); this._historyStep(); this._format('italic');    return
        case 'u': e.preventDefault(); this._historyStep(); this._format('underline'); return
        case 'z':
        case 'y':
          // コードブロック (<textarea>) の中は、その textarea 自身の履歴に任せる。
          // 本文全体を巻き戻すとコード編集がまとめて飛んでしまい直感に反する。
          if (e.target.closest?.('.kuro-code-wrap')) return
          e.preventDefault()
          ;(e.key.toLowerCase() === 'y' || e.shiftKey) ? this._redo() : this._undo()
          return
      }
    }

    // Code-block handling is no longer needed here — code is now a real
    // <textarea> inside a non-editable wrapper, so Enter/Tab work natively.

    // ── Tab → 字下げ / Shift+Tab → 戻す ───────────────────────────────────
    // Tab は【行】に効く（_linesInSelection）。段落・見出し・セルは padding-left で
    // 1 段（2em）、リスト項目は入れ子の出し入れ。
    // ⚠ 項目の中にいるのに padding へ落とさないこと。字下げは <li> の位置をずらす
    //   だけで階層にならず、チェックリストでは箱だけ取り残される（箱は
    //   position:absolute で padding の影響を受けない）。
    // ⚠ 枠（引用・コールアウト・角丸ボックス・表・原子ブロック）は行ではないので
    //   動かさない。位置と幅は枠自身の設定の担当で、padding を足すと枠が CSS で
    //   確保している内側余白（コールアウトのアイコン列など）を潰す。
    if (e.key === 'Tab') {
      e.preventDefault()
      this._historyStep()
      const dir   = e.shiftKey ? -1 : 1
      const lines = this._linesInSelection()
      const items = lines.filter((el) => el.tagName === 'LI')
      const rest  = lines.filter((el) => el.tagName !== 'LI')
      // 混在選択（段落 + リスト項目）は行ごとに振り分けて【両方】処理する
      if (items.length) {
        // 入れ子にできる項目が 1 つでもあれば、それは【構造の変更】として扱う。
        // 1 つも動かせなかったとき（＝リストの先頭で押した）だけ、リストごと
        // 字下げする — 先頭行でも「押した分だけ右へ」が効くように。
        if (!this._shiftListNesting(items, dir)) this._shiftListIndent(items, dir)
      }
      if (rest.length)  this._shiftBlockIndent(dir, rest)
      return
    }

    // ── Enter at empty line of blockquote / callout → exit the wrapper ────
    // If the caret is in an empty paragraph inside a <blockquote> or a
    // .kuro-callout block, pressing Enter unwraps that line out of the wrapper.
    if (e.key === 'Enter' && !e.shiftKey) {
      const sel = window.getSelection()
      if (sel?.rangeCount && sel.isCollapsed) {
        const range = sel.getRangeAt(0)
        const block = this._nearestBlock(range.startContainer)
        // Match either kind of containing wrapper
        const wrapper = block?.closest?.('blockquote, .kuro-callout')
        if (wrapper) {
          // Determine the actual "line container": the paragraph if any, else wrapper itself
          const lineEl = (block.tagName === 'P' || block.tagName === 'DIV') ? block : wrapper
          const isEmpty = !lineEl.textContent || lineEl.textContent.trim() === ''
          if (isEmpty) {
            e.preventDefault()
            const p = document.createElement('p')
            p.innerHTML = '<br>'
            wrapper.insertAdjacentElement('afterend', p)
            if (lineEl !== wrapper) lineEl.remove()
            if (!wrapper.textContent.trim() && wrapper.children.length === 0) wrapper.remove()
            const r = document.createRange()
            r.setStart(p, 0)
            r.collapse(true)
            sel.removeAllRanges()
            sel.addRange(r)
            return
          }
        }
      }
    }

    // ── Backspace at start of line → outdent if indented ──────────────────
    if (e.key === 'Backspace') {
      const sel = window.getSelection()
      if (sel?.rangeCount) {
        const range = sel.getRangeAt(0)
        if (range.collapsed) {
          // Tab と同じ土俵（行のみ）。枠やリスト項目の padding は触らない
          const line = this._nearestLine(range.startContainer)
          if (!line || !this._caretAtBlockEdge(line, range, 'start')) return
          // リストごとの字下げ（Tab で先頭の項目を押したときに付くもの）は、
          // 段落と同じく【行頭 Backspace で 1 段戻せる】。
          // 字下げを戻す余地が無ければ、行頭 Backspace はその項目だけを
          // 段落へ戻す。前後の項目は別リストに分けて保ち、巻き込まない。
          if (line?.tagName === 'LI' && !line.previousElementSibling) {
            const list = line.parentElement
            if ((parseFloat(list?.style.getPropertyValue('margin-inline-start')) || 0) > 0) {
              e.preventDefault()
              this._shiftListIndent([line], -1)
              return
            }
          }
          if (line?.tagName === 'LI') {
            e.preventDefault()
            this._unlistItem(line)
            return
          }
          if (line && line.tagName !== 'LI') {
            const cur = parseFloat(line.style.getPropertyValue('padding-inline-start')) || 0
            if (cur > 0) {
              e.preventDefault()
              this._shiftBlockIndent(-1, [line])
              return
            }
          }
        }
      }
    }

    // ── Backspace / Delete: 見出しが絡むブロック結合を DOM 直接操作で行う ──
    // ブラウザ標準の結合は「見た目を保つ」ために inline style を注入するため、
    // <h2>text</h2> が <p><strong style="font-size:1.5rem">text</strong></p>
    // に化ける。見出しが結合のどちらか側にあるときだけ横取りする。
    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (this._handleHeadingMerge(e)) return
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODE SWITCHING
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * モードは 3 つ:
   *   'wysiwyg' — 編集 (✏️)。従来どおり
   *   'view'    — 閲覧 (👁)。contenteditable を切り、編集用ポップアップも
   *               ツールバーのアクションも出さない。リンクは遷移させず
   *               「新しいタブで開くか」を LinkOpenDialog で確認する
   *   'source'  — HTML (</>)
   * @param {'wysiwyg'|'view'|'source'} mode
   */
  _setMode(mode) {
    if (this._mode === mode) return
    const from = this._mode

    if (mode === 'source') {
      // WYSIWYG → Source: serialize code-block textareas, then reverse-render
      const clone = this.wysiwyg.cloneNode(true)
      this._serializeCodeBlocksToHtml(clone)
      this._serializeRecipeCards(clone)   // HTML タブにも編集用ボタンを見せない
      this._serializeAtomicCards(clone)
      this._stripCaretSlots(clone)        // 編集専用の着地点は HTML タブへ出さない
      this.sourceArea.value = prettifyHTML(unrenderSpecialLinks(clone.innerHTML))
      this.pane.classList.add('kuro-pane--source')
      this.tocPanelEl.classList.add('kuro-toc--hidden')
      this.charCount.classList.add('kuro-charcount--hidden')
    } else {
      // Source から戻るときだけ sourceArea を本文へ流し込む。
      // wysiwyg ⇔ view は同じ DOM を見ているので再レンダリングしてはいけない
      // （生きている本文を古い sourceArea の内容で上書きしてしまう）
      if (from === 'source') {
        // (書き換え・コードブロック再配線は編集ではないので dirty 検知は止める。
        //  ソースモードで実際に編集していれば sourceArea の input で dirty 済み)
        this._suspendDirty(() => {
          // HTML タブで打たれたものも setContent と同じくエディタの形へ写す
          this.wysiwyg.innerHTML = renderSpecialLinks(normalizeContentHtml(this.sourceArea.value), this.options.urlResolver, this._supportedKinds)
          this._wrapAtomicBlocks(this.wysiwyg)
          this._ensureCaretSlots()
          this._initAllCodeBlocks()
        })
        this._enhanceUrlCards()  // 簡易カード描画後に豪華表示を後追い取得
        this._syncRecipeBtn()
        this._syncJobBtn()
        this.pane.classList.remove('kuro-pane--source')
        this.charCount.classList.remove('kuro-charcount--hidden')
        this._syncCharCountSlot()   // 非表示中は測れないので、戻したここで再判定
      }
      this.tocPanelEl.classList.remove('kuro-toc--hidden')
      this.toc._doUpdate()
    }

    this._mode = mode
    this._applyViewMode(mode === 'view')
    for (const [tab, el] of [['wysiwyg', this.tabWysiwyg], ['view', this.tabView], ['source', this.tabSource]]) {
      el.classList.toggle('kuro-tab--active', tab === mode)
    }
    // ソース編集の結果は WYSIWYG に戻った時点で 1 手として履歴に積む
    // （_suspendDirty 中の書き換えは MutationObserver に映らないため明示的に）
    if (from === 'source' && mode !== 'source') this._commitSnapshot()

    this.popm.hide()
    this.tableManager.deactivate()
    this.imageMenu.deactivate()
    this.roundboxMenu.deactivate()
    this.linkEditPopup.close()
    this.linkOpenDialog.hide()
    this.recipeDialog?.hide()   // 閲覧 / ソースへ移るときは編集モーダルも畳む
    this.jobDialog?.hide()
    this.contactDialog?.hide()
  }

  /**
   * 閲覧モードの ON/OFF を DOM に反映する。
   * contenteditable を落とすだけでは不十分な穴を 2 つ塞ぐ:
   *   ① コードブロックは <textarea> なので親の contenteditable=false では止まらない
   *      → readOnly にする
   *   ② ツールバー/mmenu の挿入系ボタンは DOM を直接触るので、押せると
   *      閲覧中なのに本文が変わってしまう → disabled にする
   * （ポップアップ類は各ハンドラが _mode === 'wysiwyg' を見ているので出ない）
   */
  /**
   * ③ 表のセルは保存の形でも contenteditable="true" を持つ(normalize.js)。親を false にしても
   *    セルだけ打てる島になる(2026-12-04 利用者「目標タブの表示で…テーブルに限ってできてしまう」)
   *    → 閲覧中は false にする。保存の形は normalize が true に戻すので、閲覧中に getContent しても変わらない。
   */
  _applyViewCells(on) {
    for (const c of this.wysiwyg.querySelectorAll('td[contenteditable], th[contenteditable]')) c.setAttribute('contenteditable', on ? 'false' : 'true')
  }

  _applyViewMode(on) {
    this.wysiwyg.setAttribute('contenteditable', on ? 'false' : 'true')
    this.root.classList.toggle('kuro-editor--view', on)
    this.pane.classList.toggle('kuro-pane--view', on)

    for (const ta of this.wysiwyg.querySelectorAll('.kuro-code__area')) ta.readOnly = on
    this._applyViewCells(on)

    const chrome = [
      this._tabUndoBtn, this._tabRedoBtn, this._mmenuUndoBtn, this._mmenuRedoBtn,
      ...Object.values(this._tabActionBtns ?? {}),
      ...Object.values(this._mmenuBtns ?? {}),
    ]
    for (const btn of chrome) if (btn) btn.disabled = on
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // FORMATTING
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Wrap or unwrap the current selection with <kbd> (keyboard-key style).
   * If the caret is already inside a <kbd>, the element is unwrapped instead.
   */
  _toggleKbd() {
    this.wysiwyg.focus()
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)

    // 既に <kbd> 内なら unwrap
    let node = range.startContainer
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
    const existing = node?.closest?.('kbd')
    if (existing) {
      const parent = existing.parentNode
      while (existing.firstChild) parent.insertBefore(existing.firstChild, existing)
      existing.remove()
      return
    }

    if (range.collapsed) return
    this._wrapSelectionInline(() => document.createElement('kbd'))
    if (sel.rangeCount) this.popm._activeRange = sel.getRangeAt(0).cloneRange()
  }

  // ── ルビ（ふりがな）─────────────────────────────────────────────────────
  //
  // 保存形式は【標準の <ruby>】: `<ruby class="kuro-ruby--lg">漢字<rt>かんじ</rt></ruby>`。
  // ⚠ 独自記法（[[ruby:…]] のようなもの）を作らない — トークン解析・正規化・
  //   ホスト共有モジュール・保存形式すべてに手が要るのに、得られるのは同じ <ruby>
  //   （地図を専用記法にしなかったのと同じ理由）。ブラウザが素で描き、公開ページ・
  //   読み上げ・持ち出しでもそのまま意味を持つ。
  // ⚠ <rp>（ルビ非対応ブラウザ用の括弧）は入れない。contenteditable では中身が
  //   ただの文字として編集でき、消し損ねた括弧が本文に残る。対応していない
  //   ブラウザは実質もう無い。

  /**
   * 現在の選択範囲（本文の中にあるもの）。
   * ⚠ 読みの入力欄にフォーカスがあると getSelection() は本文を指さないので、
   *   その場合は popm が控えている選択を使う。
   * @returns {Range|null}
   */
  _rubyRange() {
    const sel  = window.getSelection()
    const live = sel?.rangeCount ? sel.getRangeAt(0) : null
    if (live && this.wysiwyg.contains(live.commonAncestorContainer)) return live
    return this.popm?._activeRange ?? null
  }

  /**
   * 選択文字にルビを振る。既にルビが乗っている選択なら、作り直さずその <ruby> の
   * 読みと大きさを差し替える（同じ親文字に二重のルビを作らない）。
   * 読みが空のまま適用されたときは「ルビを外す」意味に倒す。
   *
   * @param {string} text        読み（ふりがな）
   * @param {string} sizeClass   RUBY_SIZE_OPTIONS の value（'' = 標準）
   */
  _applyRuby(text, sizeClass) {
    const reading = (text ?? '').trim()

    const existing = this.popm._rubyAtSelection()
    if (existing) {
      if (!reading) { this._unwrapRuby(existing); return }
      this._setRubyText(existing, reading)
      this._setRubySize(existing, sizeClass)
      this._selectRubyBase(existing)
      return
    }

    if (!reading) return
    const range = this._rubyRange()
    if (!range || range.collapsed) return

    // ⚠ 行をまたぐ選択にはルビを振らない。<ruby> の中に段落や見出しは置けないので、
    //   囲んだ瞬間に不正な HTML になる（＝保存・マージ・公開ページで壊れる）。
    const startLine = this._nearestLine(range.startContainer)
    if (!startLine || startLine !== this._nearestLine(range.endContainer)) return

    // 選択の端が既存のルビの中にあれば、そのルビを丸ごと含めるまで広げる。
    // ⚠ 広げずに切り出すと、ルビが「選択の外の半分（読み無し）」と「中の半分（元の
    //   読みつき）」に割れ、元の読みが半分の親文字に乗ったまま残る。
    const rs = rubyOf(range.startContainer)
    const re = rubyOf(range.endContainer)
    if (rs && this.wysiwyg.contains(rs)) range.setStartBefore(rs)
    if (re && this.wysiwyg.contains(re)) range.setEndAfter(re)

    const ruby = document.createElement('ruby')
    if (sizeClass) ruby.className = sizeClass
    try {
      range.surroundContents(ruby)
    } catch {
      ruby.appendChild(range.extractContents())
      range.insertNode(ruby)
    }
    // 選択の中に既存のルビが含まれていたら、その読みは捨てて親文字だけ残す
    // （<ruby> の入れ子は読み上げも表示も破綻する）
    this._flattenNestedRuby(ruby)

    const rt = document.createElement('rt')
    rt.textContent = reading
    ruby.appendChild(rt)
    this._selectRubyBase(ruby)
  }

  /** 選択範囲にかかっているルビをすべて外す（親文字はそのまま残す）。 */
  _clearRuby() {
    const range = this._rubyRange()
    if (!range) return
    const rubies = Array.from(this.wysiwyg.querySelectorAll('ruby')).filter((r) => {
      try { return range.intersectsNode(r) } catch { return false }
    })
    for (const r of rubies) this._unwrapRuby(r)
  }

  /** <ruby> の読み（<rt>）を差し替える。無ければ作る。 */
  _setRubyText(ruby, text) {
    let rt = ruby.querySelector('rt')
    if (!rt) { rt = document.createElement('rt'); ruby.appendChild(rt) }
    rt.textContent = text
  }

  /** <ruby> の大きさクラスを差し替える（'' = 標準＝クラスを持たない）。 */
  _setRubySize(ruby, sizeClass) {
    for (const { value } of RUBY_SIZE_OPTIONS) {
      if (value) ruby.classList.remove(value)
    }
    if (sizeClass) ruby.classList.add(sizeClass)
    if (ruby.classList.length === 0) ruby.removeAttribute('class')
  }

  /**
   * ルビを外して親文字だけに戻す。
   * insertBefore で「生きているノードのまま」動かすので、Range の端点はブラウザが
   * 自動で追随する（_clearFontSize と同じ作法）。
   */
  _unwrapRuby(ruby) {
    for (const el of ruby.querySelectorAll('rt, rp')) el.remove()
    const parent = ruby.parentNode
    if (!parent) return
    while (ruby.firstChild) parent.insertBefore(ruby.firstChild, ruby)
    ruby.remove()
  }

  /** 入れ子になった <ruby> を親文字だけにして畳む（root 自身は残す）。 */
  _flattenNestedRuby(root) {
    for (const nested of Array.from(root.querySelectorAll('ruby'))) {
      this._unwrapRuby(nested)
    }
  }

  /**
   * ルビの【親文字】を選択し直す。
   * ⚠ 適用後にキャレットを畳まない — popm は選択がある間しか出ないので、畳むと
   *   ポップアップごと消えて「読みを打ち直す」「大きさを変える」が続けられない。
   */
  _selectRubyBase(ruby) {
    const sel = window.getSelection()
    if (!sel) return
    const rt  = ruby.querySelector('rt')
    const end = rt
      ? Array.prototype.indexOf.call(ruby.childNodes, rt)
      : ruby.childNodes.length
    try {
      sel.setBaseAndExtent(ruby, 0, ruby, end)
      if (sel.rangeCount) this.popm._activeRange = sel.getRangeAt(0).cloneRange()
    } catch { /* 選択が作れない環境では諦める（本文の内容は正しい） */ }
  }

  // ── ルビの付いた文字を本文の上で直すときの守り ────────────────────────────
  //
  // 読み（<rt>）は本文の上では直さない（popm の読み欄で直す）。編集画面では
  // editor-core.css が <rt> を編集できない島にしているが、それだけでは次が残る
  // （2026-11-27 Chromium で実測）ので、ここで受ける:
  //   ・Backspace / Delete がルビの端に当たると、読みが丸ごと消えて親文字だけの
  //     <ruby> が残る → 親文字を 1 字ずつ消す（_handleRubyBeforeInput）
  //   ・→ で親文字の末尾を越えると、キャレットが <ruby> の中の読みの後ろに入り、
  //     打った字がルビの中に入る / 読みをクリックすると行頭へ飛ぶ
  //     → ルビの直後へ出す・読みのクリックは親文字を選んで読み欄を開く（_guardRubyCaret）
  //   ・親文字の途中の Enter でルビが割れ、前半は読みを失い後半は全部の読みを持つ
  //     → 改行はルビの手前か直後で入れる（_moveCaretOutOfRubyForBreak）
  //   ・親文字を消し切ると読みだけが宙に浮く・読みが消えて空の <ruby> が残る
  //     → 入力のたびに形を直す（_repairRubies）

  /** (node, offset) を親文字の端・読みの中から、ルビの外の点へ写す（写せなければそのまま）。 */
  _pointOutOfRuby(node, offset, dir) {
    const r = rubyOf(node)
    if (!r || !this.wysiwyg.contains(r)) return { node, offset }
    const parent = r.parentNode
    const idx    = Array.prototype.indexOf.call(parent.childNodes, r)
    const after  = { node: parent, offset: idx + 1 }
    const before = { node: parent, offset: idx }
    if (inRubyText(node)) return after
    const rt = r.querySelector('rt')
    const rtIdx = rt ? Array.prototype.indexOf.call(r.childNodes, rt) : r.childNodes.length
    if (node === r) {
      if (offset > rtIdx) return after
      if (offset === 0 && dir === 'backward') return before
      if (offset >= rtIdx && dir === 'forward') return after
      return { node, offset }
    }
    const texts = rubyBaseTextNodes(r).filter((t) => t.data.length)
    if (dir === 'backward' && node === texts[0] && offset === 0) return before
    if (dir === 'forward' && node === texts[texts.length - 1] && offset === node.data.length) return after
    return { node, offset }
  }

  /** 点のすぐ前（dir='backward'）/ すぐ後ろ（'forward'）に隣り合うルビ。間に文字があれば null。 */
  _rubyAdjacent(node, offset, dir) {
    const INLINE = /^(STRONG|B|EM|I|U|S|SPAN|A|CODE|KBD|MARK|SUB|SUP|SMALL|FONT)$/
    const isEmptyText = (n) => n?.nodeType === Node.TEXT_NODE && n.data.length === 0
    const back = dir === 'backward'
    let cur
    if (node.nodeType === Node.TEXT_NODE) {
      if (back ? offset > 0 : offset < node.data.length) return null
      cur = node
    } else {
      const child = node.childNodes[back ? offset - 1 : offset]
      if (child) {
        let c = child
        while (isEmptyText(c)) c = back ? c.previousSibling : c.nextSibling
        return c?.nodeName === 'RUBY' ? c : null
      }
      cur = node
    }
    // 兄弟が無ければ、行内の装飾の外へ出てたどる（<strong>後ろ</strong> の先頭など）
    while (cur && cur !== this.wysiwyg) {
      let sib = back ? cur.previousSibling : cur.nextSibling
      while (isEmptyText(sib)) sib = back ? sib.previousSibling : sib.nextSibling
      if (sib) return sib.nodeName === 'RUBY' ? sib : null
      const p = cur.parentElement
      if (!p || !INLINE.test(p.nodeName)) return null
      cur = p
    }
    return null
  }

  /** キャレットをルビのすぐ後ろ（after=true）/ すぐ手前に置く。 */
  _caretBesideRuby(ruby, after) {
    const sel = window.getSelection()
    if (!sel) return
    const parent = ruby.parentNode
    const idx    = Array.prototype.indexOf.call(parent.childNodes, ruby)
    const sib    = after ? ruby.nextSibling : ruby.previousSibling
    try {
      if (sib?.nodeType === Node.TEXT_NODE) {
        const o = after ? 0 : sib.data.length
        sel.setBaseAndExtent(sib, o, sib, o)
      } else {
        const o = after ? idx + 1 : idx
        sel.setBaseAndExtent(parent, o, parent, o)
      }
    } catch { /* noop */ }
  }

  /** ルビを取り除き、その場所にキャレットを置く（親文字が空になったとき）。 */
  _removeEmptyRuby(ruby, placeCaret) {
    const parent = ruby.parentNode
    if (!parent) return
    const prev = ruby.previousSibling
    const idx  = Array.prototype.indexOf.call(parent.childNodes, ruby)
    ruby.remove()
    if (!placeCaret) return
    const sel = window.getSelection()
    try {
      if (prev?.nodeType === Node.TEXT_NODE) sel.setBaseAndExtent(prev, prev.data.length, prev, prev.data.length)
      else sel.setBaseAndExtent(parent, idx, parent, idx)
    } catch { /* noop */ }
  }

  /** 親文字を末尾（fromEnd）または先頭から 1 字消す。消し切ったらルビごと消す。 */
  _deleteRubyBaseChar(ruby, fromEnd) {
    const texts = rubyBaseTextNodes(ruby).filter((t) => t.data.length)
    const t = fromEnd ? texts[texts.length - 1] : texts[0]
    if (t) {
      const n = graphemeLen(t.data, fromEnd)
      if (fromEnd) t.deleteData(t.data.length - n, n)
      else t.deleteData(0, n)
    }
    if (!rubyBaseText(ruby).trim()) { this._removeEmptyRuby(ruby, true); return }
    // キャレットは消す前と同じ側（Backspace＝ルビの直後・Delete＝ルビの手前）
    this._caretBesideRuby(ruby, fromEnd)
  }

  /**
   * Backspace / Delete がルビの端に当たったら、読みではなく親文字を 1 字消す。
   * @returns {boolean} 自分で処理した（既定の編集を止めた）
   */
  _handleRubyBeforeInput(e) {
    if (this._mode !== 'wysiwyg' || e.isComposing) return false
    const type = e.inputType
    const sel = window.getSelection()
    if (!sel?.rangeCount || !sel.isCollapsed) return false
    const { startContainer, startOffset } = sel.getRangeAt(0)
    if (!this.wysiwyg.contains(startContainer)) return false
    // 親文字の先頭で打った字はルビの手前へ（ルビの外の文字の後ろで打ったときと同じ）。
    // ⚠ ルビが 2 つ並ぶと、間の点はブラウザが後ろのルビの親文字の先頭として扱い、
    //   間に打った字が後ろの単語の親文字になる（Chromium で実測）。
    if (type === 'insertText' && e.data) {
      let r = null
      const inside = rubyOf(startContainer)
      if (inside && this.wysiwyg.contains(inside) && !inRubyText(startContainer)) {
        const pt = this._pointOutOfRuby(startContainer, startOffset, 'backward')
        if (pt.node !== startContainer || pt.offset !== startOffset) r = inside
      } else if (!inside && startContainer.nodeType === Node.ELEMENT_NODE) {
        // 要素の境目（ルビとルビの間・行頭のルビの手前）: 受けるテキストノードが無い
        r = this._rubyAdjacent(startContainer, startOffset, 'forward')
      }
      if (!r) return false
      e.preventDefault()
      let t = r.previousSibling
      if (t?.nodeType !== Node.TEXT_NODE) {
        t = document.createTextNode('')
        r.parentNode.insertBefore(t, r)
      }
      t.appendData(e.data)
      sel.setBaseAndExtent(t, t.data.length, t, t.data.length)
      this._afterManualInput(type)
      return true
    }
    if (type !== 'deleteContentBackward' && type !== 'deleteContentForward') return false
    const dir = type === 'deleteContentBackward' ? 'backward' : 'forward'
    const pt  = this._pointOutOfRuby(startContainer, startOffset, dir)
    const ruby = this._rubyAdjacent(pt.node, pt.offset, dir)
    if (ruby) {
      e.preventDefault()
      this._deleteRubyBaseChar(ruby, dir === 'backward')
      this._afterManualInput(type)
      return true
    }
    // 親文字の末尾で Delete: 次の 1 字は読みではなくルビの後ろの文字
    const moved = pt.node !== startContainer || pt.offset !== startOffset
    if (dir === 'forward' && moved) {
      const r = rubyOf(startContainer)
      const next = r?.nextSibling
      if (next?.nodeType === Node.TEXT_NODE && next.data.length) {
        e.preventDefault()
        next.deleteData(0, graphemeLen(next.data, false))
        this._afterManualInput(type)
        return true
      }
      // 行末のルビ: キャレットをルビの外へ出してからブラウザに任せる（次の行と繋ぐ）
      this._caretBesideRuby(r, true)
    }
    return false
  }

  /** 既定の編集を止めて自分で本文を変えたあと、input と同じ後処理を通す。 */
  _afterManualInput(inputType) {
    this.wysiwyg.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }))
  }

  /**
   * キャレットが読みの中・読みの後ろ（<ruby> の中で <rt> より後ろ）に入ったら、
   * ルビの直後へ出す。読みは本文の上では直さない。
   */
  _guardRubyCaret() {
    if (this._mode !== 'wysiwyg' || this._composing) return
    const sel = window.getSelection()
    if (!sel?.rangeCount || !sel.isCollapsed) return
    const { startContainer: n, startOffset: o } = sel.getRangeAt(0)
    const r = rubyOf(n)
    if (!r || !this.wysiwyg.contains(r)) return
    const rt = r.querySelector('rt')
    const rtIdx = rt ? Array.prototype.indexOf.call(r.childNodes, rt) : -1
    if (inRubyText(n) || (n === r && rt && o > rtIdx)) {
      this._caretBesideRuby(r, true)
    } else if (n === r && rt && o === rtIdx) {
      // 親文字と読みの境目（要素の子インデックス）: 親文字の末尾の文字の中へ
      const texts = rubyBaseTextNodes(r).filter((t) => t.data.length)
      const last = texts[texts.length - 1]
      if (last) sel.setBaseAndExtent(last, last.data.length, last, last.data.length)
    }
  }

  /**
   * 読みをクリック / タップしたら、そのルビの親文字を選んで読み欄を開く。
   * ⚠ ブラウザに任せると、編集できない島（読み）の上の点がキャレットにならず、
   *   行頭に飛んで打った字がそこへ入る（Chromium で実測）。
   * @returns {boolean} 処理した
   */
  _onRubyTextPointerDown(e) {
    if (this._mode !== 'wysiwyg') return false
    const rt = e.target?.closest?.('rt')
    const ruby = rt?.closest?.('ruby')
    if (!ruby || !this.wysiwyg.contains(ruby)) return false
    e.preventDefault()
    this.wysiwyg.focus({ preventScroll: true })
    this._selectRubyBase(ruby)
    this.popm.show()
    this.popm._showRubyPanel()
    return true
  }

  /**
   * 親文字の途中で改行するときは、改行をルビの手前（親文字の先頭にいるとき）か
   * 直後（それ以外）へ寄せる。ルビは単語ごとの読みなので、途中で割ると前半は
   * 読みを失い、後半は単語全部の読みを持ったまま残る。
   */
  _moveCaretOutOfRubyForBreak() {
    const sel = window.getSelection()
    if (!sel?.rangeCount || !sel.isCollapsed) return
    const { startContainer: n, startOffset: o } = sel.getRangeAt(0)
    const r = rubyOf(n)
    if (!r || !this.wysiwyg.contains(r)) return
    const head = document.createRange()
    head.setStart(r, 0)
    try { head.setEnd(n, o) } catch { return }
    const frag = head.cloneContents()
    for (const x of frag.querySelectorAll('rt, rp')) x.remove()
    const atStart = !inRubyText(n) && frag.textContent.length === 0
    this._caretBesideRuby(r, !atStart)
  }

  /**
   * キャレットのある行のルビの形を直す（入力のたび）。
   *   ・親文字が空 → ルビごと消す（読みだけが宙に浮くのを残さない）
   *   ・読みが空・無い → ルビを外して親文字だけにする
   *   ・<ruby> の中で読みより後ろに入った中身 → ルビの直後へ出す
   * ⚠ 本文全体ではなくキャレットの行だけを見る。共同編集では他の行は他の人の
   *   編集で、ここで直すと触っていない行の変更が送られる。
   * キャレットは「テキストノード＋位置」で控えて戻す（ノードを動かすと Range の
   * 端点は親へ畳まれる）。
   */
  _repairRubies() {
    if (this._mode !== 'wysiwyg') return
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const anchor = sel.getRangeAt(0).startContainer
    if (!this.wysiwyg.contains(anchor) || anchor === this.wysiwyg) return
    let block = anchor
    while (block.parentNode && block.parentNode !== this.wysiwyg) block = block.parentNode
    // Enter の直後はキャレットが新しい行にあるので、手前の行も見る
    const rubies = []
    for (const b of [block.previousSibling, block]) {
      if (!b || b.nodeType !== Node.ELEMENT_NODE) continue
      if (b.nodeName === 'RUBY') rubies.push(b)
      else rubies.push(...b.querySelectorAll('ruby'))
    }
    if (!rubies.length) return

    const caret = sel.isCollapsed ? { node: sel.anchorNode, offset: sel.anchorOffset } : null
    let changed = false
    let caretFallback = null
    for (const r of rubies) {
      if (!r.isConnected) continue
      if (!rubyBaseText(r).trim() && !r.querySelector('img')) {
        const holdsCaret = caret && r.contains(caret.node)
        const parent = r.parentNode
        const prev = r.previousSibling
        const idx = Array.prototype.indexOf.call(parent.childNodes, r)
        r.remove()
        if (holdsCaret) caretFallback = prev?.nodeType === Node.TEXT_NODE
          ? { node: prev, offset: prev.data.length } : { node: parent, offset: idx }
        changed = true
        continue
      }
      const rts = Array.from(r.querySelectorAll('rt'))
      if (!rts.some((x) => x.textContent.trim())) {
        for (const x of r.querySelectorAll('rt, rp')) x.remove()
        const parent = r.parentNode
        while (r.firstChild) parent.insertBefore(r.firstChild, r)
        r.remove()
        changed = true
        continue
      }
      // 行末のルビの後ろの <br>: 行末にルビ（編集できない島を含む）があると、ブラウザは
      // 改行のたびに置き場の <br> を足す。見た目に効かず保存に残るだけなので外す。
      // （Shift+Enter の改行は <br> が 2 つ続くので、最後の 1 つでない限り残る）
      const br = r.nextSibling
      if (br?.nodeName === 'BR' && br === br.parentNode.lastChild && br.parentNode !== this.wysiwyg) {
        br.remove()
        changed = true
      }
      const lastRt = rts[rts.length - 1]
      if (lastRt.parentNode === r) {
        let ref = r.nextSibling
        for (let n = lastRt.nextSibling; n; ) {
          const next = n.nextSibling
          if (n.nodeName !== 'RP' && !(n.nodeType === Node.TEXT_NODE && n.data === '')) {
            r.parentNode.insertBefore(n, ref)
            changed = true
          }
          n = next
        }
      }
    }
    if (!changed) return
    const target = caret && caret.node.isConnected && this.wysiwyg.contains(caret.node) ? caret : caretFallback
    if (!target) return
    try {
      const max = target.node.nodeType === Node.TEXT_NODE ? target.node.data.length : target.node.childNodes.length
      const o = Math.min(target.offset, max)
      sel.setBaseAndExtent(target.node, o, target.node, o)
    } catch { /* noop */ }
  }

  _format(command) {
    // Alignment commands use a custom DOM approach because execCommand('justifyFull')
    // is unreliable across browsers and doesn't apply to <p> elements consistently.
    // NOTE: do NOT call wysiwyg.focus() before _applyAlign — it may clear the selection.
    const ALIGN_MAP = {
      justifyLeft:   'left',
      justifyCenter: 'center',
      justifyRight:  'right',
      justifyFull:   'justify',
    }

    // List commands: execCommand toggles ON fine, but toggle-OFF leaves browser
    // garbage (<div>, orphaned <br>, empty <p>, etc.).  Use custom DOM unwrap
    // for the toggle-off path — same principle as _formatBlock toggle-off.
    const LIST_TAG = {
      insertUnorderedList: 'UL',
      insertOrderedList:   'OL',
    }

    if (ALIGN_MAP[command]) {
      // Capture the range NOW — before any focus/blur can clear it.
      const sel = window.getSelection()
      const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null
      this._applyAlign(ALIGN_MAP[command], range)
    } else if (LIST_TAG[command] && queryFormat(command)) {
      // Currently inside a list of this type → custom DOM toggle-off
      this._toggleListOff(LIST_TAG[command])
    } else if (LIST_TAG[command]) {
      // Not in a list → custom DOM toggle-on (no execCommand, no <font> garbage)
      this._insertList(LIST_TAG[command])
    } else {
      this.wysiwyg.focus()
      execFormat(command)
    }
  }

  /**
   * Toggle off a list (UL or OL) without leaving browser garbage.
   *
   * execCommand('insertUnorderedList') when the list is already active tells the
   * browser to "un-list" the selection, but different browsers produce different
   * remnants: Chrome leaves <div> elements and orphaned <br> tags; Safari may
   * leave empty block wrappers.
   *
   * Strategy (mirrors _formatBlock toggle-off):
   *   1. Find every <ul>/<ol> inside the wysiwyg that intersects the selection.
   *   2. For each list, convert every direct <li> child to a <p> by moving its
   *      children with insertBefore (keeps nodes in the live document so Range
   *      endpoints remain valid — no DocumentFragment detachment).
   *   3. Remove the now-empty list element.
   *   4. Restore the selection atomically with setBaseAndExtent.
   *
   * Nested lists: inner <ul>/<ol> found inside an <li> are moved into the new
   * <p> as-is.  This preserves the nested structure rather than silently
   * flattening it — the user can remove nesting separately if needed.
   *
   * @param {'UL'|'OL'} listTag
   */
  _toggleListOff(listTag) {
    this.wysiwyg.focus()
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range      = sel.getRangeAt(0)
    const savedRange = range.cloneRange()

    // 対象は【選択がかかっている項目のリスト】だけ（祖先のリストは巻き込まない）
    const lists = this._listsInSelection(listTag)

    for (const listEl of lists) {
      const parent = listEl.parentNode
      // Convert each direct <li> to a <p>, moving children via insertBefore
      // so text nodes are never detached from the live document.
      for (const li of Array.from(listEl.children)) {
        if (li.tagName !== 'LI') continue
        const p = document.createElement('p')
        // ⚠ 子リストを <p> の中へ入れないこと。<p> の中に <ul> は置けず、
        //   <p>親<p>子</p></p> のような壊れた HTML になる。子リストは段落の
        //   【次】に出して階層を保つ。
        const subLists = []
        while (li.firstChild) {
          const child = li.firstChild
          if (child.nodeType === Node.ELEMENT_NODE &&
              (child.tagName === 'UL' || child.tagName === 'OL')) {
            subLists.push(child)
            li.removeChild(child)
          } else {
            p.appendChild(child)
          }
        }
        parent.insertBefore(p, listEl)
        for (const sub of subLists) parent.insertBefore(sub, listEl)
      }
      listEl.remove()
    }

    // Restore selection — setBaseAndExtent is atomic (no empty-selection gap)
    try {
      sel.setBaseAndExtent(
        savedRange.startContainer, savedRange.startOffset,
        savedRange.endContainer,   savedRange.endOffset,
      )
    } catch {
      this.wysiwyg.focus({ preventScroll: true })
      try { sel.removeAllRanges(); sel.addRange(savedRange) } catch (_) {}
    }
  }

  /** Change only a list's container tag; keep its live LI/text nodes and Range endpoints. */
  _convertListType(list, tag) {
    if (!list || list.tagName === tag) return list
    const replacement = document.createElement(tag)
    for (const attr of [...list.attributes]) {
      if (attr.name === 'start' || attr.name === 'reversed') continue
      replacement.setAttribute(attr.name, attr.value)
    }
    // Marker classes belong to one list type. Keeping the old prefix makes the
    // new type depend on whichever CSS rule happens to win.
    for (const c of [...replacement.classList]) {
      if (c.startsWith('kuro-ul-') || c.startsWith('kuro-list-')) replacement.classList.remove(c)
    }
    if (!replacement.className) replacement.removeAttribute('class')
    while (list.firstChild) replacement.appendChild(list.firstChild)
    list.replaceWith(replacement)
    return replacement
  }

  /** Preserve visible numbering when an OL is split before `firstLi`. */
  _setSplitOLStart(tail, source, firstLi) {
    if (source.tagName !== 'OL' || tail.tagName !== 'OL') return
    let n = parseInt(source.getAttribute('start') || '1', 10)
    if (!Number.isFinite(n)) n = 1
    for (const li of [...source.children]) {
      const explicit = parseInt(li.getAttribute('value') || '', 10)
      if (Number.isFinite(explicit)) n = explicit
      if (li === firstLi) break
      n += 1
    }
    if (n === 1) tail.removeAttribute('start')
    else tail.setAttribute('start', String(n))
    tail.removeAttribute('data-bid')
    tail.removeAttribute('data-cbid')
  }

  /** Turn one LI into a paragraph, splitting the surrounding list if needed. */
  _unlistItem(li) {
    const list = li?.parentElement
    const parent = list?.parentNode
    if (!list || !parent || !['UL', 'OL'].includes(list.tagName)) return false

    const following = li.nextElementSibling
    let tail = null
    if (following) {
      tail = list.cloneNode(false)
      tail.removeAttribute('data-bid')
      tail.removeAttribute('data-cbid')
      if (list.tagName === 'OL') this._setSplitOLStart(tail, list, following)
      for (let n = following; n;) {
        const next = n.nextElementSibling
        tail.appendChild(n)
        n = next
      }
    }

    const p = document.createElement('p')
    const subLists = []
    while (li.firstChild) {
      const child = li.firstChild
      if (child.nodeType === Node.ELEMENT_NODE && ['UL', 'OL'].includes(child.tagName)) {
        subLists.push(child)
        li.removeChild(child)
      } else {
        p.appendChild(child)
      }
    }
    if (!p.childNodes.length) p.innerHTML = '<br>'

    list.after(p)
    let anchor = p
    for (const sub of subLists) { anchor.after(sub); anchor = sub }
    if (tail) anchor.after(tail)
    li.remove()
    if (!list.children.length) list.remove()

    const firstText = p.firstChild?.nodeType === Node.TEXT_NODE
      ? p.firstChild
      : p.querySelector('*')?.firstChild
    const sel = window.getSelection()
    try {
      if (firstText?.nodeType === Node.TEXT_NODE) sel.setBaseAndExtent(firstText, 0, firstText, 0)
      else sel.setBaseAndExtent(p, 0, p, 0)
    } catch {}
    return true
  }

  /**
   * Insert a list (UL or OL) using pure DOM manipulation — no execCommand.
   *
   * Algorithm:
   *   1. Find the direct wysiwyg child (top-level block) that contains the
   *      range START, and the one that contains the range END.
   *   2. Walk siblings from startBlock → endBlock, collecting every block
   *      element.  This is more reliable than range.intersectsNode() which
   *      can miss intermediate paragraphs in some browsers.
   *   3. Convert each collected block to an <li> by moving its children.
   *   4. Wrap all <li> in a new <ul>/<ol> at the original position via a
   *      comment-node marker (survives removal of adjacent elements).
   *   5. Place the caret inside the first <li>.
   *
   * @param {'UL'|'OL'} listTag
   */
  _insertList(listTag, startNum = 1) {
    this.wysiwyg.focus()
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)

    // ── リスト化する対象は【選択がかかっている行】────────────────────────
    // ⚠ 「本文直下のブロック」まで遡ってはいけない。コールアウトや角丸ボックスの
    //   中の段落を選ぶと、遡った先は【枠そのもの】なので、枠ごと 1 個の項目に
    //   なってしまう（＝中の文章ではなくブロック全体がリストになる不具合）。
    //   Tab の字下げと同じ語彙（_linesInSelection）で「行」を拾い、その行が
    //   居る場所（枠の中なら枠の中）にリストを組む。
    let targets = this._linesInSelection().filter((el) => el.tagName !== 'LI')

    // セルは行ではなく器。セルの【中身】をリストにする（<tr> の直下に <ul> は置けない）
    targets = targets.flatMap((el) => {
      if (el.tagName !== 'TD' && el.tagName !== 'TH') return [el]
      const p = document.createElement('p')
      while (el.firstChild) p.appendChild(el.firstChild)
      el.appendChild(p)
      return [p]
    })

    // 連続していない行（別の枠にまたがる選択など）は、まとまりごとに分けて扱えないので
    // 先頭のまとまりだけを対象にする。混ぜて 1 つのリストにすると枠をまたいで壊れる。
    if (targets.length > 1) {
      const head = [targets[0]]
      for (let i = 1; i < targets.length; i++) {
        if (targets[i].parentElement === head[0].parentElement &&
            head[head.length - 1].nextElementSibling === targets[i]) head.push(targets[i])
        else break
      }
      targets = head
    }

    // An LI is deliberately excluded above: changing UL ↔ OL must convert
    // its list container, not gather the whole editor into a fallback paragraph.
    // With no line target there is therefore nothing safe to create here.
    if (targets.length === 0) return false

    // ── Build the list in place ───────────────────────────────────────────────
    // A comment-node marker gives us a stable insertion point that survives
    // removal of the surrounding elements.
    const marker = document.createComment('')
    targets[0].before(marker)

    const list = document.createElement(listTag)
    // For OL: set the start attribute so the first item shows the expected number.
    // startNum defaults to 1 (normal case); auto-detect passes the typed digit so
    // "2. text" → <ol start="2"> → displays "2." as the first visible marker.
    if (listTag === 'OL' && startNum !== 1) list.setAttribute('start', String(startNum))
    for (const target of targets) {
      const li = document.createElement('li')
      while (target.firstChild) li.appendChild(target.firstChild)
      list.appendChild(li)
      target.remove()
    }
    marker.replaceWith(list)

    // ── Place caret at the end of the first <li> ──────────────────────────────
    const firstLi = list.querySelector('li')
    if (firstLi) {
      try {
        const r = document.createRange()
        r.selectNodeContents(firstLi)
        r.collapse(false)
        sel.removeAllRanges()
        sel.addRange(r)
      } catch {}
    }
    return true
  }

  /**
   * Apply text-align to all block-level elements that intersect the current selection.
   * Falls back to the nearest block ancestor when no blocks are in the selection range.
   * @param {string} cssValue - 'left' | 'center' | 'right' | 'justify'
   */
  _applyAlign(cssValue, range = null) {
    if (!range) {
      const sel = window.getSelection()
      if (!sel?.rangeCount) return
      range = sel.getRangeAt(0)
    }
    // ⚠ 対象は【選択がかかっている行】。intersectsNode で拾うと選択は祖先とも
    //   交差するので、コールアウトの中の段落を選んだだけで枠にも text-align が
    //   書かれ、枠の中の【他の行まで】寄ってしまう（Tab の字下げと同じ罠）。
    const blocks = this._linesInSelection(range)

    if (blocks.length === 0) {
      const line = this._nearestLine(range.startContainer)
      if (line) blocks.push(line)
      // Last resort: apply to the wysiwyg container itself
      if (blocks.length === 0) blocks.push(this.wysiwyg)
    }

    for (const b of blocks) {
      b.style.textAlign = cssValue
      // CJK 均等割り requires two extra properties:
      //   text-justify: inter-character  — spread spacing between every character
      //   text-align-last: justify       — also justify the last (or only) line
      // Without text-align-last, a single-line paragraph shows NO visual change
      // because text-align:justify only affects interior lines, not the final line.
      if (cssValue === 'justify') {
        b.style.textJustify   = 'inter-character'
        b.style.textAlignLast = 'justify'
      } else {
        b.style.textJustify   = ''
        b.style.textAlignLast = ''
      }
    }
  }

  /**
   * Apply or toggle a block-level heading (h1–h5).
   *
   * Toggle-off is plain DOM work rather than formatBlock('p'), which creates
   * new block elements around partial selections (spurious <p> tags). Each
   * heading in the selection becomes a <p> holding the very same children
   * (inside a list item / cell, where the container is the line, it is just
   * unwrapped).
   */
  _formatBlock(tag) {
    this.wysiwyg.focus()
    const HDG = new Set(['h1','h2','h3','h4','h5'])

    let current = ''
    try { current = document.queryCommandValue('formatBlock').toLowerCase() } catch {}

    if (current === tag) {
      // ── Toggle off ────────────────────────────────────────────────────────
      // ⚠ 選択がかかっている見出し【すべて】を戻す（先頭の 1 つだけにしない）。
      //   中身だけ残して外すと、並んだ見出しの文字が 1 行に繋がる（「一行目二行目」）
      //   ので、行の器（本文・枠の中）では段落に置き換える。項目・セルの中の見出しは
      //   その器が行なので、外すだけにする。
      const sel = window.getSelection()
      const savedRange = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null
      const T = tag.toUpperCase()
      const heads = []
      for (const line of this._linesInSelection()) {
        // 見出しは行そのもの、引用は行を包む枠なので、行から上へ辿って拾う
        const el = line.tagName === T ? line : line.parentElement?.closest?.(tag)
        if (el && this.wysiwyg.contains(el) && !heads.includes(el)) heads.push(el)
      }
      if (heads.length === 0) {
        const el = this._findBlockEl(tag)
        if (el) heads.push(el)
      }
      for (const el of heads) {
        // Use insertBefore (not DocumentFragment) so text nodes stay in the live
        // document at all times — DocumentFragment detaches them momentarily and
        // Safari invalidates any Range that references detached nodes.
        const parent = el.parentNode
        const holdsBlocks = [...el.children].some((c) =>
          isLineBlock(c) || c.matches?.(FRAME_SELECTOR))
        if (holdsBlocks || /^(LI|TD|TH)$/.test(parent.tagName)) {
          while (el.firstChild) parent.insertBefore(el.firstChild, el)
          el.remove()
        } else {
          const p = document.createElement('p')
          for (const a of el.attributes) p.setAttribute(a.name, a.value)
          parent.insertBefore(p, el)
          while (el.firstChild) p.appendChild(el.firstChild)
          el.remove()
        }
      }

      // Restore the original selection via setBaseAndExtent (atomic, no
      // empty-selection gap that can reset Chrome/Safari internal state).
      if (savedRange && heads.length) {
        try {
          sel.setBaseAndExtent(
            savedRange.startContainer, savedRange.startOffset,
            savedRange.endContainer,   savedRange.endOffset
          )
        } catch {
          this.wysiwyg.focus({ preventScroll: true })
          try { sel.removeAllRanges(); sel.addRange(savedRange) } catch (_) {}
        }
      }

    } else {
      // ── Apply heading ──────────────────────────────────────────────────────
      execFormat('formatBlock', tag)
    }
  }

  /**
   * Apply / change / toggle a callout (admonition) block.
   *
   *   - 選択の行がすべてコールアウトの中 → 同じ種類なら外す（toggle off）・違えば種類を替える
   *     （選択がかかっているコールアウト【すべて】に効かせる）
   *   - そうでなければ → 選択の行を【まとめて 1 つ】のコールアウトで囲む
   *
   * ⚠ キャレット 1 点（選択の先頭）だけで決めない。popm は範囲選択中に出るので、
   *   複数行を選んで押したのに先頭の 1 行しか囲まれない、という壊れ方をする。
   *
   * @param {'tip'|'warn'|'danger'|'note'} type
   */
  _applyCallout(type) {
    this.wysiwyg.focus()
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    const savedRange = range.cloneRange()
    const restore = () => {
      try {
        sel.setBaseAndExtent(savedRange.startContainer, savedRange.startOffset,
                             savedRange.endContainer,   savedRange.endOffset)
      } catch (_) {}
    }
    const typeOf = (c) => [...c.classList]
      .map(k => k.match(/^kuro-callout--(\w+)$/)?.[1])
      .find(Boolean)

    let lines = this._linesInSelection(range)
    if (lines.length === 0) {
      // 行が拾えない（枠の直下の文字など）— 選択の先頭から辿る
      let n = range.startContainer
      if (n.nodeType === Node.TEXT_NODE) n = n.parentElement
      const c = n?.closest?.('.kuro-callout')
      if (c && this.wysiwyg.contains(c)) lines = [c.firstElementChild ?? c]
    }
    const calloutOf = (el) => {
      const c = el.closest?.('.kuro-callout')
      return c && c !== el && this.wysiwyg.contains(c) ? c : (el.classList?.contains('kuro-callout') ? el : null)
    }

    // ── すべての行がコールアウトの中 → 種類替え / 外す ────────────────────
    // 枠と枠の間にエディタが置く足場の空行（data-kuro-caret-slot）は本文ではないので数えない
    const real = lines.filter((l) => !l.hasAttribute?.('data-kuro-caret-slot'))
    if (real.length) lines = real
    const owners = lines.map(calloutOf)
    if (lines.length && owners.every(Boolean)) {
      const callouts = owners.filter((c, i) => owners.indexOf(c) === i)
      if (callouts.every((c) => typeOf(c) === type)) {
        for (const c of callouts) {
          const parent = c.parentNode
          while (c.firstChild) parent.insertBefore(c.firstChild, c)
          c.remove()
        }
      } else {
        for (const c of callouts) {
          const cur = typeOf(c)
          if (cur) c.classList.remove(`kuro-callout--${cur}`)
          c.classList.add(`kuro-callout--${type}`)
        }
      }
      restore()
      return
    }

    // ── 囲む対象は【選択の行】────────────────────────────────────────────
    // ⚠ 本文直下のブロックまで遡ってはいけない。角丸ボックスの中の段落で押すと
    //   遡った先はボックスそのもので、【ボックス全体】がコールアウトに入る。
    //   行の居る場所（枠の中なら枠の中）で囲むのが正しい。
    const units = []
    for (let block of lines) {
      // リスト項目は【リストごと】囲む（項目 1 つだけ囲むとリストが分断される）。
      // 入れ子の子項目なら、枠に当たるまでの一番外のリストまで上がる。
      if (block.tagName === 'LI') {
        let list = block.parentElement
        while (list?.parentElement?.tagName === 'LI' &&
               /^(UL|OL)$/.test(list.parentElement.parentElement?.tagName ?? '')) {
          list = list.parentElement.parentElement
        }
        block = list
      }
      if (!block || block === this.wysiwyg) continue
      if (!units.includes(block)) units.push(block)
    }
    if (units.length === 0) return

    // セルは器なので、セルの中身を段落にまとめてから囲む（セルが 1 つのときだけ。
    // 複数のセルにまたがるなら表ごと囲む — 下の共通の親の処理で表に上がる）
    if (units.length === 1 && /^T[DH]$/.test(units[0].tagName)) {
      const cell = units[0]
      const p = document.createElement('p')
      while (cell.firstChild) p.appendChild(cell.firstChild)
      cell.appendChild(p)
      units[0] = p
    }

    // 共通の親（行を置ける器）を求め、その直下で最初から最後までを囲む
    const canHold = (el) => el === this.wysiwyg ||
      (el.matches?.('div, blockquote, li, td, th') && !el.matches('[data-kuro-block], [data-kuro-media]'))
    let parent = units[0].parentElement
    while (parent && !units.every((u) => parent.contains(u) && u !== parent)) parent = parent.parentElement
    while (parent && parent !== this.wysiwyg && !canHold(parent)) parent = parent.parentElement
    if (!parent || !this.wysiwyg.contains(parent) && parent !== this.wysiwyg) return
    const childOf = (u) => { let x = u; while (x && x.parentElement !== parent) x = x.parentElement; return x }
    const tops = units.map(childOf).filter(Boolean)
    if (tops.length === 0) return
    const first = tops[0]
    const last = tops[tops.length - 1]

    const wrap = document.createElement('div')
    wrap.className = `kuro-callout kuro-callout--${type}`
    first.before(wrap)
    let x = first
    while (x) {
      const next = x === last ? null : x.nextSibling
      wrap.appendChild(x)
      x = next
    }
    // 囲んだ中の既存のコールアウトは外して 1 つにまとめる（入れ子にしない）
    for (const inner of [...wrap.children]) {
      if (!inner.classList.contains('kuro-callout')) continue
      while (inner.firstChild) wrap.insertBefore(inner.firstChild, inner)
      inner.remove()
    }

    if (!savedRange.collapsed && wrap.contains(savedRange.startContainer) &&
        wrap.contains(savedRange.endContainer)) {
      restore()
      return
    }
    // Restore caret inside the moved block
    try {
      const r = document.createRange()
      r.setStart(units[0].isConnected ? units[0] : wrap, 0)
      r.collapse(true)
      sel.removeAllRanges()
      sel.addRange(r)
    } catch (_) {}
  }

  /** Walk up the DOM from the caret to find an element with the given tag name. */
  _findBlockEl(tag) {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return null
    let node = sel.getRangeAt(0).startContainer
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
    while (node && node !== this.wysiwyg) {
      if (node.tagName === tag.toUpperCase()) return node
      node = node.parentElement
    }
    return null
  }

  /** Return the nearest block-level ancestor of `node` (or node itself). */
  _nearestBlock(node) {
    const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5',
                             'LI', 'TD', 'TH', 'BLOCKQUOTE', 'PRE'])
    let el = node instanceof Element ? node : node.parentElement
    while (el && el !== this.wysiwyg) {
      if (BLOCKS.has(el.tagName)) return el
      el = el.parentElement
    }
    return this.wysiwyg
  }

  /**
   * Backspace at block start / Delete at block end when a heading is on
   * either side of the would-be merge.
   *
   * Left to the browser, the merge injects style-preserving garbage
   * (<strong style="font-size:…">, <span style="font-weight:…">) so the
   * heading tag is lost. We redo the merge with plain DOM moves instead:
   * the upper block survives, the lower block's children move into it, and
   * empty lines are simply removed without any merge at all.
   *
   * Top-level <p> / <h1>–<h6> only — lists, tables, callouts, code blocks
   * keep their native behaviour.
   *
   * @param {KeyboardEvent} e
   * @returns {boolean} true when handled (preventDefault was called)
   */
  _handleHeadingMerge(e) {
    const HEADINGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6'])
    const SIMPLE   = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'])
    // A block this handler may take a merge over: a plain paragraph/heading, OR
    // one of our atomic-block wrappers (<div data-kuro-block> around a URL card /
    // blank line). Arbitrary <div>s (callout / code / roundbox) are excluded so
    // their native editing is untouched.
    const mergeable = (el) =>
      !!el &&
      (SIMPLE.has(el.tagName) ||
        (el.tagName === 'DIV' && el.hasAttribute('data-kuro-block')))

    const sel = window.getSelection()
    if (!sel?.rangeCount || !sel.isCollapsed) return false
    const range = sel.getRangeAt(0)
    const block = this._nearestBlock(range.startContainer)
    if (!block || block === this.wysiwyg) return false
    if (block.parentElement !== this.wysiwyg || !mergeable(block)) return false

    const edge = e.key === 'Backspace' ? 'start' : 'end'
    if (!this._caretAtBlockEdge(block, range, edge)) return false

    const other = edge === 'start' ? block.previousElementSibling : block.nextElementSibling
    if (!mergeable(other)) return false
    // Take over the merge in two cases:
    //  (a) a heading is on either side — the native merge injects style garbage
    //      and loses the heading tag; and
    //  (b) a blank line sits next to a block holding an ATOMIC element
    //      (a URL card <a contenteditable=false>, or media img/video/iframe/…).
    //      The native "delete the blank line" merge eats that atomic element —
    //      the reported "deleting the gap between two URL cards deletes a card".
    //      One side is empty here, so the empty-block branches below just remove
    //      the blank line and never run the destructive child-move merge.
    const headingInvolved =
      HEADINGS.has(block.tagName) || HEADINGS.has(other.tagName)
    const atomicBlankMerge =
      (this._isEmptyBlock(block) || this._isEmptyBlock(other)) &&
      (this._hasAtomicChild(block) || this._hasAtomicChild(other))
    if (!headingInvolved && !atomicBlankMerge) return false

    // 結合方向は常に「下のブロックが上へ合流」
    const upper = edge === 'start' ? other : block
    const lower = edge === 'start' ? block : other

    e.preventDefault()

    if (this._isEmptyBlock(upper)) {
      // 空行を消すだけ — 結合は起こさず、下のブロックのタグを守る
      upper.remove()
      sel.setBaseAndExtent(lower, 0, lower, 0)
    } else if (this._isEmptyBlock(lower)) {
      lower.remove()
      const idx = upper.lastChild?.nodeName === 'BR'
        ? upper.childNodes.length - 1
        : upper.childNodes.length
      sel.setBaseAndExtent(upper, idx, upper, idx)
    } else {
      if (upper.lastChild?.nodeName === 'BR') upper.lastChild.remove()
      const junction = upper.childNodes.length
      while (lower.firstChild) upper.appendChild(lower.firstChild)
      lower.remove()
      sel.setBaseAndExtent(upper, junction, upper, junction)
    }

    // preventDefault したので input イベントは発火しない → 手動更新
    this.toc._update()
    this._updateCharCount()
    return true
  }

  /**
   * キャレットがブロックの視覚的な先頭 / 末尾にあるか。
   * 間に <br> しか無ければ端とみなす(placeholder <br> 対策)。
   */
  _caretAtBlockEdge(block, range, edge) {
    const probe = document.createRange()
    probe.selectNodeContents(block)
    try {
      if (edge === 'start') probe.setEnd(range.startContainer, range.startOffset)
      else                  probe.setStart(range.endContainer, range.endOffset)
    } catch {
      return false
    }
    if (probe.toString() !== '') return false
    const frag = probe.cloneContents()
    return !frag.querySelector('img, video, audio, iframe, table, hr, textarea')
  }

  /** テキストも埋め込み要素も無いブロックか(<br> のみは空とみなす)。 */
  _isEmptyBlock(el) {
    if (el.textContent.trim() !== '') return false
    return !el.querySelector('img, video, audio, iframe, table, hr, textarea')
  }

  /**
   * ブロックが「原子的（それ自体で 1 単位）」な要素を含むか。URL カード
   * (<a contenteditable="false">) やメディア (img/video/…) は、隣接する空行を
   * ブラウザ既定の結合で消すと巻き込まれて消える。それを DOM 直接操作の安全な
   * 結合へ横取りする判定に使う。
   */
  _hasAtomicChild(el) {
    return !!el.querySelector(
      '[contenteditable="false"], img, video, audio, iframe, table, hr',
    )
  }

  /**
   * キャレットの居る「行」（枠は返さない）。枠に先に当たったら null。
   * ⚠ 枠に当たった時点で打ち切ること。祖先を辿り続けると、コールアウトの中の
   *   テキストで押した Tab が【枠の外のセルや段落】に効いてしまう。
   */
  _nearestLine(node) {
    let el = node instanceof Element ? node : node?.parentElement
    while (el && el !== this.wysiwyg) {
      if (isLineBlock(el)) return ownerListItem(el, this.wysiwyg) ?? el
      if (el.matches?.(FRAME_SELECTOR)) return null
      el = el.parentElement
    }
    return null
  }

  /**
   * 選択がかかっている「行」を文書順で。Tab / Shift+Tab の対象そのもの。
   *
   * ⚠ 対象は【選択がかかっている行すべて】。キャレット 1 点で書くと「3 行選んで
   *   押したのに 1 行しか変わらない」壊れ方をする。
   * ⚠ `range.intersectsNode(el)` だけで拾ってはいけない。選択は【祖先とも交差する】
   *   ので、コールアウトの中の段落を選んだだけで枠まで、入れ子の子項目を選んだだけで
   *   親項目まで対象になる。判定は「その要素【自身の行】＝子ブロック以外の中身が
   *   選択に触れているか」で行い、そのうえで祖先も選ばれている要素は落とす
   *   （親を動かせば中身は一緒に動くので、両方処理すると二重に動く）。
   */
  _linesInSelection(explicitRange = null) {
    const sel = window.getSelection()
    const range = explicitRange ?? (sel?.rangeCount ? sel.getRangeAt(0) : null)
    if (!range) return []
    const hit = (node) => { try { return range.intersectsNode(node) } catch { return false } }
    const ownLineSelected = (el) => {
      for (const c of el.childNodes) {
        if (c.nodeType === Node.ELEMENT_NODE &&
            (isLineBlock(c) || c.matches?.(FRAME_SELECTOR))) continue
        if (hit(c)) return true
      }
      return false
    }

    const all = []
    const walker = document.createTreeWalker(this.wysiwyg, NodeFilter.SHOW_ELEMENT, null)
    let n = walker.nextNode()
    while (n) {
      if (isLineBlock(n) && hit(n) && ownLineSelected(n)) {
        all.push(ownerListItem(n, this.wysiwyg) ?? n)
      }
      n = walker.nextNode()
    }

    if (all.length === 0) {
      // 空行など、交差判定が空振りする位置。キャレットの行だけを対象にする
      const line = this._nearestLine(range.startContainer)
      if (line) all.push(line)
    }

    return all.filter((el, i) =>
      all.indexOf(el) === i && !all.some((o) => o !== el && o.contains(el)))
  }

  /**
   * 枠に付いてしまった字下げ（インライン padding-left）を読込み時に落とす。
   *
   * v2.24.0 以前の Tab は枠にも padding-left を足していた。枠は自前の内側余白を
   * CSS で持っているのでこれは【上書きして潰す】不具合（コールアウトなら
   * padding-left:3rem のアイコン列が 2em に縮んで文字がアイコンに重なる）。
   * いま Tab は枠を対象にしないので、残っていると UI から二度と外せない。
   * 枠のインライン padding-left は正当な出どころが無いので、読み込んだ時点で掃除する。
   * ⚠ 呼ぶのは _suspendDirty の中（過去の不具合の後始末であって編集ではないので、
   *   開いただけで保存ボタンを点けない）。
   */
  _dropStaleFrameIndent(root) {
    for (const el of root.querySelectorAll(FRAME_SELECTOR)) {
      el.style.removeProperty('padding-left')
      el.style.removeProperty('padding-inline-start')
      if (!el.getAttribute('style')) el.removeAttribute('style')
    }
  }

  /**
   * 選択中の【行】の字下げを 1 段（2em の padding-inline-start）動かす。最小 0。
   * 行頭側の余白なので、右から左の本文では右に付く（#spec-i18n・v2.49.5〜）。
   *
   * ⚠ 枠（引用・コールアウト・角丸ボックス…）とリスト項目は対象外。枠は行では
   *   ないので `_linesInSelection()` が最初から返さず、リスト項目は字下げでなく
   *   入れ子（`_shiftListNesting`）が担当する。
   *
   * @param {number} dir  +1 = indent, -1 = outdent
   * @param {HTMLElement[]} [lines]  対象行（省略時は現在の選択から求める）
   */
  _shiftBlockIndent(dir, lines = null) {
    const sel = window.getSelection()
    const savedRange = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null
    const STEP = 2  // em per indent level

    const targets = (lines ?? this._linesInSelection()).filter((el) => el.tagName !== 'LI')

    for (const b of targets) {
      const cur  = parseFloat(b.style.getPropertyValue('padding-inline-start')) || 0
      const next = Math.max(0, cur + dir * STEP)
      if (next > 0) b.style.setProperty('padding-inline-start', `${next}em`)
      else b.style.removeProperty('padding-inline-start')
      if (!b.getAttribute('style')) b.removeAttribute('style')
    }

    // Restore caret / selection
    if (savedRange) {
      try { sel.removeAllRanges(); sel.addRange(savedRange) } catch (_) {}
    }
  }

  /**
   * Apply a font-size (e.g. '150%') to the current selection.
   *
   * Always clears pre-existing font-size spans in the selection first
   * (via _clearFontSize), so repeated size changes never nest spans:
   *   <span 150%><span 120%>text</span></span>  ← old bad behaviour
   *   <span 120%>text</span>                    ← correct
   *
   * When size is '100%' (the base), clearing is sufficient — no new span
   * is added, which genuinely restores the inherited font size.
   *
   * @param {string} size - CSS font-size value, e.g. '150%'
   */
  _applyFontSize(size) {
    // Step 1: strip any existing font-size spans from the selection.
    // insertBefore keeps nodes live so Range endpoints auto-update.
    this._clearFontSize()

    // Step 2: 100% = "restore default" → clearing alone is enough.
    if (size === '100%') return

    // Step 3: wrap the (now clean) selection in a new sized span.
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    if (range.collapsed) return

    this._wrapSelectionInline(() => {
      const span = document.createElement('span')
      span.style.fontSize = size
      return span
    })
    if (sel.rangeCount) this.popm._activeRange = sel.getRangeAt(0).cloneRange()
  }

  /**
   * 選択範囲を文字の装飾の要素（色・大きさ・書体の <span>、<kbd>）で包み、包んだ範囲を選び直す。
   *
   * ⚠ 行をまたぐ選択を 1 つの要素で包まない。`extractContents()` は途中の段落ごと
   *   抜き出すので、`<span><p>…</p><p>…</p></span>` という不正 HTML になり、
   *   選択の両端には空の段落（同じ id・data-bid の写し）が残る。行ごとに、
   *   その行【自身の】中身（子リストなどの入れ子のブロックは除く）だけを包む。
   *
   * @param {() => HTMLElement} make  包む要素を 1 つ作る（行ごとに呼ぶ）
   * @returns {HTMLElement[]} 包んだ要素（文書順）
   */
  _wrapSelectionInline(make) {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return []
    const range = sel.getRangeAt(0)
    if (range.collapsed) return []

    const wrapOne = (r) => {
      const el = make()
      try {
        r.surroundContents(el)
      } catch {
        el.appendChild(r.extractContents())
        r.insertNode(el)
      }
      return el
    }

    // 行は【文字が直に乗っている要素】そのもの（`_linesInSelection` と違い、
    // <li><p>…</p></li> の <p> を項目に読み替えず、入れ子の子項目も落とさない）
    const hit = (n) => { try { return range.intersectsNode(n) } catch { return false } }
    const isInner = (c) => c.nodeType === Node.ELEMENT_NODE &&
      (isLineBlock(c) || c.matches?.(FRAME_SELECTOR))
    const lines = []
    const walker = document.createTreeWalker(this.wysiwyg, NodeFilter.SHOW_ELEMENT, null)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!isLineBlock(n) || !hit(n)) continue
      if ([...n.childNodes].some((c) => !isInner(c) && hit(c))) lines.push(n)
    }
    let wrapped
    if (lines.length <= 1) {
      wrapped = [wrapOne(range)]
    } else {
      const parts = []
      for (const line of lines) {
        const r = document.createRange()
        r.selectNodeContents(line)
        // 行自身の中身の終わり＝最初の子ブロック（子リスト・枠）の手前
        const inner = [...line.childNodes].find(isInner)
        if (inner) r.setEndBefore(inner)
        if (r.compareBoundaryPoints(Range.START_TO_START, range) < 0) {
          r.setStart(range.startContainer, range.startOffset)
        }
        if (r.compareBoundaryPoints(Range.END_TO_END, range) > 0) {
          r.setEnd(range.endContainer, range.endOffset)
        }
        if (r.collapsed || r.toString() === '') continue
        parts.push(r)
      }
      // 後ろの行から包む（手前を包んでも後ろの Range の端点は動かないが、念のため）
      wrapped = parts.reverse().map(wrapOne).reverse()
    }
    if (wrapped.length === 0) return []

    const first = wrapped[0], last = wrapped[wrapped.length - 1]
    try {
      sel.setBaseAndExtent(first, 0, last, last.childNodes.length)
    } catch {
      try {
        const nr = document.createRange()
        nr.setStart(first, 0)
        nr.setEnd(last, last.childNodes.length)
        sel.removeAllRanges()
        sel.addRange(nr)
      } catch (_) {}
    }
    return wrapped
  }

  /**
   * Remove font-size from every span inside the selection that carries one.
   * Mirrors _clearColor exactly — unwrap the span if it has no other
   * style/class left, using insertBefore so nodes stay in the live document
   * and Range endpoints auto-update without an explicit restore.
   */
  _clearFontSize() {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)

    const spans = Array.from(this.wysiwyg.querySelectorAll('span[style]'))
    for (const span of spans) {
      if (!span.style.fontSize) continue
      if (!range.intersectsNode(span)) continue

      span.style.removeProperty('font-size')

      const hasStyle = span.style.cssText.trim() !== ''
      const hasClass = span.className !== ''
      const hasExtra = Array.from(span.attributes).some(a => a.name !== 'style' && a.name !== 'class')
      if (!hasStyle && !hasClass && !hasExtra) {
        const parent = span.parentNode
        while (span.firstChild) parent.insertBefore(span.firstChild, span)
        span.remove()
      }
    }
  }

  /**
   * Apply a font-family (CSS value, e.g. "'Hiragino Mincho ProN', serif") to
   * the current selection: clear any existing font-family spans first, then wrap
   * in a new span carrying the chosen stack.
   *
   * NOTE: ゴシック (the `base` option) is applied EXPLICITLY too — it is NOT a
   * "clear only" no-op. The host may apply its own inherited font to the editor
   * content (e.g. KuroCMS sets a site-wide web font on .kuro-content), so merely
   * clearing would leave the text in that inherited font instead of gothic.
   * Wrapping an explicit span makes ゴシック actually override the inherited font,
   * matching 明朝 / web-font behaviour and keeping the picker consistent.
   */
  _applyFontFamily(family) {
    this._clearFontFamily()

    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    if (range.collapsed) return

    this._wrapSelectionInline(() => {
      const span = document.createElement('span')
      span.style.fontFamily = family
      return span
    })
    if (sel.rangeCount) this.popm._activeRange = sel.getRangeAt(0).cloneRange()
  }

  /** Remove font-family from every span inside the selection that carries one. */
  _clearFontFamily() {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)

    const spans = Array.from(this.wysiwyg.querySelectorAll('span[style]'))
    for (const span of spans) {
      if (!span.style.fontFamily) continue
      if (!range.intersectsNode(span)) continue

      span.style.removeProperty('font-family')

      const hasStyle = span.style.cssText.trim() !== ''
      const hasClass = span.className !== ''
      const hasExtra = Array.from(span.attributes).some(a => a.name !== 'style' && a.name !== 'class')
      if (!hasStyle && !hasClass && !hasExtra) {
        const parent = span.parentNode
        while (span.firstChild) parent.insertBefore(span.firstChild, span)
        span.remove()
      }
    }
  }

  /**
   * Apply line-height to every block element that intersects the current selection.
   * Block-level only — no span wrapping needed.
   * @param {string} value - unitless ratio, e.g. '1.6'
   */
  _applyLineHeight(value) {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range  = sel.getRangeAt(0)
    // ⚠ align と同じ理由で【行】だけを対象にする（枠に line-height を書くと
    //   枠の中の他の行まで行間が変わる）。
    const blocks = this._linesInSelection(range)

    if (blocks.length === 0) {
      const line = this._nearestLine(range.startContainer)
      if (line) blocks.push(line)
      if (blocks.length === 0) blocks.push(this.wysiwyg)
    }

    for (const b of blocks) b.style.lineHeight = value
  }

  /**
   * Apply an ordered-list marker style to the nearest <ol> containing the caret.
   * Called from the OL style picker sub-panel via _bindSubBtn, which has ALREADY
   * called restoreRange() before invoking this handler — so we must NOT call
   * wysiwyg.focus() here or the restored selection will be lost again.
   *
   * value = 'kuro-list-remove'  → remove the OL (equivalent to old toggle-off)
   * value = any OL_STYLE_OPTIONS class  → set that style; insert OL first if needed
   *
   * @param {string} value
   */
  _applyListStyle(value) {
    // ── "解除" は 2 段階（UL_NONE_CLASS のコメント参照）────────────────────────
    if (value === 'kuro-list-remove') {
      this._removeListStyle('OL', 'kuro-list-', OL_NONE_CLASS)
      return
    }

    const sel = window.getSelection()
    if (!sel?.rangeCount) return

    // ── Save the selection NOW — before any DOM mutation ──────────────────────
    // _insertList (called below when not in an OL) collapses the caret to the
    // end of the first <li>.  Saving here lets us restore the original selection
    // after all mutations, regardless of which path is taken.
    //
    // Key insight: _insertList moves text nodes from <p> → <li> via appendChild/
    // insertBefore, which keeps them in the live document at all times.  A Range
    // that references those text nodes stays valid after the move — only the
    // parent changes, not the node identity.  So setBaseAndExtent at the end
    // reliably re-selects the same characters even after reparenting.
    const savedRange = sel.getRangeAt(0).cloneRange()

    // ── 選択がリストの項目だけなら、かかっているリスト【すべて】に効かせる ──
    if (this._styleListsInSelection('OL', 'kuro-list-', value)) {
      // 段落を項目にすると <p> は外れる（文字のノードは移るだけ）— 外れた端点は丸める
      const host = sel.anchorNode?.parentElement?.closest?.('ul, ol') ??
        savedRange.startContainer.parentElement?.closest?.('ul, ol')
      this._restoreListRange(sel, savedRange, host)
      return
    }

    // ── Walk up from the saved position to the nearest <ol> ──────────────────
    let node = savedRange.startContainer
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
    let ol = null
    let ul = null
    while (node && node !== this.wysiwyg) {
      if (node.tagName === 'OL') { ol = node; break }
      if (!ul && node.tagName === 'UL') ul = node
      node = node.parentElement
    }

    // ── Not in an OL → insert one, then locate it via the saved position ──────
    if (!ol) {
      if (ul) ol = this._convertListType(ul, 'OL')
      else this._insertList('OL')
      // _insertList collapsed the caret; walk up from the saved text node
      // (now inside <li>) to find the freshly created <ol>.
      if (!ol) {
        let n = savedRange.startContainer
        if (n.nodeType === Node.TEXT_NODE) n = n.parentElement
        while (n && n !== this.wysiwyg) {
          if (n.tagName === 'OL') { ol = n; break }
          n = n.parentElement
        }
      }
      if (!ol) return
    }

    // ── Swap the style class ──────────────────────────────────────────────────
    const PREFIX = 'kuro-list-'
    Array.from(ol.classList)
      .filter(c => c.startsWith(PREFIX))
      .forEach(c => ol.classList.remove(c))
    ol.classList.add(value)

    // ── Restore the original selection ────────────────────────────────────────
    // Works for both paths: class-only change (text nodes unmoved, trivially valid)
    // and insert-then-style (text nodes reparented to <li>, same node objects).
    //
    // Guard: _insertList removes <p>/<h*> elements (target.remove()), but TEXT
    // nodes are moved (li.appendChild), so they stay connected.  If the saved
    // endpoint was the block element itself (not a text child), it may now be
    // detached.  In that case, fall back to end-of-start or first-li content.
    this._restoreListRange(sel, savedRange, ol)
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // LIST — 選択範囲を対象にした共通処理
  //
  // ⚠ リスト操作の入口は popm（範囲選択中しか出ない）なので、対象は「キャレットの
  //   1 行」ではなく【選択がかかっている行すべて】。1 点だけ見て処理を書くと、
  //   3 行選んで押したのに 1 行しか変わらない、という壊れ方をする。
  // ═══════════════════════════════════════════════════════════════════════════

  /** 選択範囲に交差する <ul> / <ol> をすべて（文書順で）。 */
  _listsInSelection(tag) {
    // ⚠ intersectsNode で <ul>/<ol> を拾ってはいけない。入れ子の子項目を選ぶと
    //   【祖先のリストにも交差する】ので、子項目で「解除」しただけで親リストまで
    //   マーカーが消える／段落に戻る（実測: 子を解除したら 3 項目とも段落化した）。
    //   選択がかかっている【項目】から、その項目が属するリストだけを取る。
    const out = []
    for (const li of this._listItemsInSelection()) {
      const list = li.parentElement
      if (list?.tagName === tag && !out.includes(list)) out.push(list)
    }
    if (out.length) return out

    // 折りたたみキャレット等で項目が拾えなければ、上へ辿って最も近い 1 つ
    const sel = window.getSelection()
    if (!sel?.rangeCount) return []
    let x = sel.getRangeAt(0).startContainer
    if (x.nodeType === Node.TEXT_NODE) x = x.parentElement
    while (x && x !== this.wysiwyg) {
      if (x.tagName === tag) return [x]
      x = x.parentElement
    }
    return []
  }

  /**
   * 選択範囲に含まれる <li> を（文書順で）。
   * 拾い方の規約は `_linesInSelection()` と同じ（＝そこから <li> だけ抜く）。
   * 段落・見出しと同じ土俵で選ぶので、リストと段落が混ざった選択でも取りこぼさない。
   */
  _listItemsInSelection() {
    return this._linesInSelection().filter((el) => el.tagName === 'LI')
  }

  /**
   * Tab / Shift+Tab で選択中の項目の入れ子を 1 段深く / 浅くする。
   *
   * @param {HTMLElement[]} items  _listItemsInSelection() の結果
   * @param {1|-1} dir  1 = ネスト, -1 = アウトデント
   */
  _shiftListNesting(items, dir) {
    const sel = window.getSelection()
    // ⚠ Range を clone して持ち回ってはいけない。項目を動かす（= 一度 remove して
    //   insert する）と、【DOM 側が Range の端点を勝手に付け替える】— 端点が消えた
    //   subtree の中にあった場合、仕様どおり「元の親の、その位置」へ畳まれる。
    //   つまり復元しようとしている Range 自身が <ul> を指す形に化けていて、
    //   キャレットが項目の外へ飛ぶ（続けて Tab を押しても何も起きない・打った文字が
    //   リストの外に入る）。端点は【ノード参照とオフセットの値】で先に控える。
    //   テキストノード自体は移動しても生き続けるので、値で持てば正しく戻せる。
    const r0 = sel?.rangeCount ? sel.getRangeAt(0) : null
    const saved = r0 && {
      sn: r0.startContainer, so: r0.startOffset,
      en: r0.endContainer,   eo: r0.endOffset,
    }

    // ⚠ アウトデントは【逆順】に処理する。手前から出すと、まだ中に残っている
    //   後続の項目を「出した項目の下」へぶら下げ直すことになり、同じ項目を
    //   二度動かして順序が入れ替わる。後ろから出せば各項目は 1 回で済む。
    const order = dir > 0 ? items : [...items].reverse()
    let moved = 0
    for (const li of order) {
      if (dir > 0 ? this._nestListItem(li) : this._outdentListItem(li)) moved++
    }

    // 項目ごと動かしただけなのでテキストノードは生きている = 値で控えた端点で戻せる。
    // 戻せなければ動かした項目の先頭へ（キャレットを本文の外に置き去りにしない）。
    if (saved && sel) {
      try {
        if (saved.sn.isConnected && saved.en.isConnected) {
          sel.setBaseAndExtent(saved.sn, saved.so, saved.en, saved.eo)
        } else {
          const li = order[order.length - 1]
          if (li?.isConnected) sel.setBaseAndExtent(li, 0, li, 0)
        }
      } catch (_) {}
    }
    return moved
  }

  /**
   * リストそのものを 1 段（2em）字下げする / 戻す。
   *
   * 入れ子にできない項目（＝すぐ上に項目が無い＝リストの先頭）で Tab を押したとき
   * の逃げ道。「押したのに何も起きない」を無くし、先頭行では他の行と同じように
   * 【何度でも押して位置を調整できる】ようにする（リスト全体が動くので、項目の
   * 相対関係＝入れ子の構造は一切変わらない）。
   *
   * ⚠ 行頭側の padding ではなく margin（margin-inline-start）を動かす。リストの行頭側の padding は
   *   【マーカーの居場所】（content.css で 1.5rem）なので、そこを上書きすると
   *   記号や番号がずれる・0 にすると枠外へ消える。外側の余白は margin の担当。
   *
   * @param {HTMLElement[]} items  対象の <li>（属するリストを 1 つずつ動かす）
   * @param {1|-1} dir
   */
  _shiftListIndent(items, dir) {
    const STEP = 2  // em
    const lists = []
    for (const li of items) {
      const list = li.parentElement
      if (list && (list.tagName === 'UL' || list.tagName === 'OL') && !lists.includes(list)) {
        lists.push(list)
      }
    }
    for (const list of lists) {
      const cur  = parseFloat(list.style.getPropertyValue('margin-inline-start')) || 0
      const next = Math.max(0, cur + dir * STEP)
      if (next > 0) list.style.setProperty('margin-inline-start', `${next}em`)
      else list.style.removeProperty('margin-inline-start')
      // 空の style="" を本文に残さない（保存 HTML が無意味に汚れる）
      if (!list.getAttribute('style')) list.removeAttribute('style')
    }
  }

  /**
   * 親の次に並ぶマーカーを返す。
   *
   * 順番の正本はポップアップ自身が描画に使う *_STYLE_OPTIONS。ここへ別の配列を
   * 書くと、メニューを並べ替えたとき自動ネストだけ古い順番に取り残される。
   * クラスが無いリストは先頭の既定マーカーとみなし、その次から始める。
   * 「マーカーなし」は解除操作で明示された状態なので、子でも勝手に復活させない。
   */
  _nextNestedListStyle(sourceList) {
    const ordered = sourceList.tagName === 'OL' ? OL_STYLE_OPTIONS : UL_STYLE_OPTIONS
    const noneClass = sourceList.tagName === 'OL' ? OL_NONE_CLASS : UL_NONE_CLASS
    if (sourceList.classList.contains(noneClass)) return noneClass

    const current = ordered.findIndex(({ value }) => sourceList.classList.contains(value))
    const next = current < 0 ? 1 % ordered.length : (current + 1) % ordered.length
    return ordered[next]?.value ?? ordered[0]?.value ?? ''
  }

  /** 親と同じ種類・次のマーカーの子リストを <li> の末尾に用意して返す。 */
  _subListFor(parentLi, sourceList) {
    let sub = parentLi.lastElementChild
    if (sub && sub.tagName === sourceList.tagName) return sub
    sub = document.createElement(sourceList.tagName)
    const style = this._nextNestedListStyle(sourceList)
    if (style) sub.classList.add(style)
    parentLi.appendChild(sub)
    return sub
  }

  /**
   * 1 項目を 1 段深くする（前の項目の子リストへ移す）。
   * ⚠ 先頭の項目は入れ子にできない（親になる項目が無い）。何もしないのが正解で、
   *   ここで無理に親を作ると「1 行だけのリストが入れ子になる」意味のない構造になる。
   */
  _nestListItem(li) {
    const list = li.parentElement
    const prev = li.previousElementSibling
    if (!list || !prev || prev.tagName !== 'LI') return false
    this._subListFor(prev, list).appendChild(li)
    // 旧仕様（padding-left による字下げ）の名残があれば、階層に置き換わるので落とす
    li.style.removeProperty('padding-left')
    li.style.removeProperty('padding-inline-start')
    if (!li.getAttribute('style')) li.removeAttribute('style')
    return true
  }

  /**
   * 1 項目を 1 段浅くする（親項目の直後へ出す）。
   * ⚠ 最上位の項目では何もしない（リストから抜けるのは「解除」2 回の仕事）。
   */
  _outdentListItem(li) {
    const list = li.parentElement
    const parentLi = list?.parentElement
    if (!parentLi || parentLi.tagName !== 'LI') return false

    // 後続の兄弟は自分にぶら下げて、見た目の順序を保つ
    const following = []
    for (let n = li.nextElementSibling; n; n = n.nextElementSibling) following.push(n)

    parentLi.after(li)
    if (following.length) {
      const sub = this._subListFor(li, list)
      for (const f of following) sub.appendChild(f)
    }
    if (list.children.length === 0) list.remove()
    return true
  }

  /**
   * 「解除」— 2 段階（UL_NONE_CLASS のコメントが正本）。
   *   選択中のリストに 1 つでもマーカーが残っていれば → 全部マーカーなしにする
   *   全部マーカーなしなら                          → リストから抜けて段落に戻す
   *
   * ⚠ 「1 つでも残っていれば 1 段目」にすること。マーカー有りと無しが混ざった選択で
   *   段落へ飛ばすと、まだマークを見ている行まで巻き添えで階層から出てしまう。
   *   押すたびに必ず一方向へ進むので、2 回押せば必ず段落に戻る。
   */
  _removeListStyle(tag, prefix, noneClass) {
    const lists = this._listsInSelection(tag)
    const hasMarker = lists.some((l) => !l.classList.contains(noneClass))
    if (lists.length === 0 || !hasMarker) {
      this._toggleListOff(tag)   // 2 段目（選択の保存・復元は内部で行う）
      return
    }
    const sel = window.getSelection()
    const savedRange = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null
    for (const list of lists) {
      Array.from(list.classList)
        .filter((c) => c.startsWith(prefix))
        .forEach((c) => list.classList.remove(c))
      list.classList.add(noneClass)
    }
    // クラスの付け外しだけなのでノードは動かない = 元の選択がそのまま有効
    if (savedRange) {
      try {
        sel.setBaseAndExtent(savedRange.startContainer, savedRange.startOffset,
                             savedRange.endContainer,   savedRange.endOffset)
      } catch (_) {}
    }
  }

  /**
   * Apply an unordered-list bullet symbol to the nearest <ul> containing the caret.
   * Exact mirror of _applyListStyle — no wysiwyg.focus() (selection already restored
   * by _bindSubBtn before this handler is called).
   *
   * value = 'kuro-ul-remove'        → remove the UL
   * value = any UL_STYLE_OPTIONS class → set symbol; insert UL first if needed
   *
   * @param {string} value
   */
  _applyULStyle(value) {
    // ── "解除" は 2 段階（UL_NONE_CLASS のコメント参照）────────────────────────
    if (value === 'kuro-ul-remove') {
      this._removeListStyle('UL', 'kuro-ul-', UL_NONE_CLASS)
      return
    }

    const sel = window.getSelection()
    if (!sel?.rangeCount) return

    // ── Save the selection NOW — before any DOM mutation ──────────────────────
    // Same rationale as _applyListStyle: _insertList moves text nodes via
    // insertBefore (no detach), so the saved Range stays valid after reparenting.
    const savedRange = sel.getRangeAt(0).cloneRange()

    // ── 選択がリストの項目だけなら、かかっているリスト【すべて】に効かせる ──
    if (this._styleListsInSelection('UL', 'kuro-ul-', value)) {
      // 段落を項目にすると <p> は外れる（文字のノードは移るだけ）— 外れた端点は丸める
      const host = sel.anchorNode?.parentElement?.closest?.('ul, ol') ??
        savedRange.startContainer.parentElement?.closest?.('ul, ol')
      this._restoreListRange(sel, savedRange, host)
      return
    }

    // ── Walk up from the saved position to the nearest <ul> ──────────────────
    let node = savedRange.startContainer
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
    let ul = null
    let ol = null
    while (node && node !== this.wysiwyg) {
      if (node.tagName === 'UL') { ul = node; break }
      if (!ol && node.tagName === 'OL') ol = node
      node = node.parentElement
    }

    // ── Not in a UL → insert one, then locate it via the saved position ───────
    if (!ul) {
      if (ol) ul = this._convertListType(ol, 'UL')
      else this._insertList('UL')
      // _insertList collapsed the caret; walk up from saved text node (now in <li>).
      if (!ul) {
        let n = savedRange.startContainer
        if (n.nodeType === Node.TEXT_NODE) n = n.parentElement
        while (n && n !== this.wysiwyg) {
          if (n.tagName === 'UL') { ul = n; break }
          n = n.parentElement
        }
      }
      if (!ul) return
    }

    // ── Swap the style class (remove all kuro-ul-* then add the chosen one) ──
    const PREFIX = 'kuro-ul-'
    Array.from(ul.classList)
      .filter(c => c.startsWith(PREFIX))
      .forEach(c => ul.classList.remove(c))
    ul.classList.add(value)

    // ── Restore the original selection ────────────────────────────────────────
    this._restoreListRange(sel, savedRange, ul)
  }

  /**
   * 選択がリストの項目だけでできているとき、項目が属するリストすべてのマーカーを
   * `value` に揃える（違う種類のリストは種類も替える）。処理したら true。
   *
   * ⚠ 選択の先頭から辿った 1 つのリストだけにしない。離れた 2 つのリストを選んで
   *   押すと、先頭のリストしか変わらない。
   * 段落が混ざった選択は、段落もリストにして 1 つにまとめる（`_mergeIntoList`）。
   */
  _styleListsInSelection(tag, prefix, value) {
    const lines = this._linesInSelection()
      .filter((l) => !l.hasAttribute?.('data-kuro-caret-slot'))
    const items = lines.filter((el) => el.tagName === 'LI')
    if (items.length === 0) return false
    if (items.length !== lines.length) return this._mergeIntoList(lines, tag, prefix, value)
    const lists = []
    for (const li of items) {
      const list = li.parentElement
      if (list && /^(UL|OL)$/.test(list.tagName) && !lists.includes(list)) lists.push(list)
    }
    if (lists.length < 2) return false   // 1 つなら従来の道（同じ結果）
    for (let list of lists) {
      if (list.tagName !== tag) list = this._convertListType(list, tag)
      Array.from(list.classList)
        .filter((c) => c.startsWith(prefix))
        .forEach((c) => list.classList.remove(c))
      list.classList.add(value)
    }
    return true
  }

  /**
   * リストと段落が混ざった選択を、1 つのリストにまとめる。段落・見出しは項目になり、
   * 既存のリストの項目は（入れ子ごと）そのまま移る。マーカーは `value`。
   *
   * まとめるのは【同じ器の中で隣り合う】ものだけ。間に表・コールアウトなどの枠が
   * あれば、そこで別のリストに分ける（枠を項目の中へ入れて形を変えない）。
   */
  _mergeIntoList(lines, tag, prefix, value) {
    // 行 → 器の直下の単位（項目は一番外のリスト）
    const units = []
    for (let u of lines) {
      if (u.tagName === 'LI') {
        let list = u.parentElement
        while (list?.parentElement?.tagName === 'LI' &&
               /^(UL|OL)$/.test(list.parentElement.parentElement?.tagName ?? '')) {
          list = list.parentElement.parentElement
        }
        u = list
      }
      if (u && u !== this.wysiwyg && !units.includes(u)) units.push(u)
    }
    // 器が違うもの（枠の中の行と外の行）は、先頭の行の器に揃うものだけを扱う
    const parent = units[0]?.parentElement
    if (!parent) return false
    const tops = units.filter((u) => u.parentElement === parent)
    if (tops.length === 0) return false
    const isList = (el) => /^(UL|OL)$/.test(el.tagName)
    const isText = (el) => isLineBlock(el) && !/^(LI|TD|TH)$/.test(el.tagName)

    // 先頭から末尾までの兄弟を、枠で区切った「まとまり」に分ける
    const runs = [[]]
    for (let x = tops[0]; x; x = x === tops[tops.length - 1] ? null : x.nextElementSibling) {
      if (x.hasAttribute?.('data-kuro-caret-slot')) continue
      if (isList(x) || isText(x)) runs[runs.length - 1].push(x)
      else if (runs[runs.length - 1].length) runs.push([])
    }

    let made = 0
    for (const run of runs) {
      if (run.length === 0) continue
      const base = run.find(isList)
      const list = document.createElement(tag)
      if (base) {
        for (const a of [...base.attributes]) {
          if (base.tagName !== tag && (a.name === 'start' || a.name === 'reversed')) continue
          list.setAttribute(a.name, a.value)
        }
      }
      for (const c of [...list.classList]) {
        if (c.startsWith('kuro-ul-') || c.startsWith('kuro-list-')) list.classList.remove(c)
      }
      list.classList.add(value)
      run[0].before(list)
      for (const x of run) {
        if (isList(x)) {
          while (x.firstChild) list.appendChild(x.firstChild)
        } else {
          const li = document.createElement('li')
          while (x.firstChild) li.appendChild(x.firstChild)
          list.appendChild(li)
        }
        x.remove()
      }
      made++
    }
    return made > 0
  }

  /**
   * Robustly restore the selection after _insertList has reparented DOM nodes.
   *
   * Text nodes are MOVED (li.appendChild) so they remain connected — their
   * Range endpoints stay valid even after reparenting.  But when a Range
   * endpoint was the block ELEMENT itself (e.g. the <p> at offset 0),
   * _insertList's target.remove() detaches it.  setBaseAndExtent() throws on
   * detached nodes and the catch silently loses the selection.
   *
   * Strategy:
   *   1. If endContainer is detached → shrink end to (startContainer, text.length)
   *   2. If startContainer is detached → collapse to start of first list item
   *   3. Otherwise → normal setBaseAndExtent
   *
   * @param {Selection} sel
   * @param {Range}     savedRange  — cloned BEFORE _insertList was called
   * @param {HTMLElement} list      — the <ul> or <ol> that was just created/updated
   */
  _restoreListRange(sel, savedRange, list) {
    let sc = savedRange.startContainer, so = savedRange.startOffset
    let ec = savedRange.endContainer,   eo = savedRange.endOffset

    // isConnected is the cleanest modern check (vs. document.contains which can
    // throw cross-document).  Fall back to wysiwyg.contains() for older engines.
    const connected = (n) => {
      try { return n.isConnected ?? this.wysiwyg.contains(n) } catch { return false }
    }

    if (!connected(ec)) {
      // endContainer was a block element that _insertList removed.
      // Shrink the selection end to the tail of startContainer if possible.
      ec = sc
      eo = sc.nodeType === Node.TEXT_NODE ? sc.length : so
    }
    if (!connected(sc)) {
      // startContainer also detached — last resort: select start of first <li>.
      const firstText = list?.querySelector('li')?.firstChild
      if (firstText) {
        try { sel.setBaseAndExtent(firstText, 0, firstText, 0) } catch (_) {}
      }
      return
    }
    try { sel.setBaseAndExtent(sc, so, ec, eo) } catch (_) {}
  }

  /**
   * Apply a text colour to the current selection using DOM manipulation — NOT
   * execCommand('foreColor'), which has two problems:
   *   1. It collapses the selection to the end of the coloured text.
   *   2. It stores colour as rgb() which makes equality checks fragile.
   *
   * Strategy:
   *   a) Try range.surroundContents() — works when selection stays within one block.
   *   b) If that throws (cross-element selection), extract the fragment, wrap it,
   *      then reinsert — coarser but handles multi-element ranges.
   *   c) After wrapping, re-select the span contents so the user still sees the
   *      selection highlight and can chain more formatting actions.
   *
   * @param {string} color - CSS colour value, e.g. '#ef4444'
   */
  _applyColor(color) {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)
    if (range.collapsed) return

    this._wrapSelectionInline(() => {
      const span = document.createElement('span')
      span.style.color = color
      return span
    })
    // Keep _activeRange in sync for further sub-panel actions
    if (sel.rangeCount) this.popm._activeRange = sel.getRangeAt(0).cloneRange()
  }

  /**
   * Remove text colour from the current selection by unwrapping colour spans
   * rather than replacing with a new colour.  Mirrors the heading-toggle-off
   * approach: remove only what was added, leave everything else intact.
   */
/**
   * 選択した文字の装飾をすべて外す（v2.45.0〜。popm の左端の「弾けて消える」ボタン）。
   *
   * 外から貼った文字を「文字だけ」にして装飾をやり直すためのもの。外すのは
   * 文字の装飾（{@link INLINE_FORMAT_TAGS}・style だけの <span>）。**リンクとルビは
   * 残す**（行き先・読みは文字の内容であって装飾ではない）。段落・見出し・寄せなどの
   * 行の形も触らない（行のメニューで直す）。
   *
   * ⚠ 選択の境目で装飾の要素を【割ってから】外す。選択の外の文字の装飾まで消すと、
   *   「この語だけ太字を外したい」で行全体の太字が消える（既存の色の解除はそうなる）。
   *   境目には目印を置き、割った後の選択はそこから組み直す（割ると Range がずれる）。
   */
  _clearInlineFormat() {
    const sel = window.getSelection()
    if (!sel?.rangeCount || sel.isCollapsed) return
    const range = sel.getRangeAt(0)
    if (!this.wysiwyg.contains(range.commonAncestorContainer)) return
    const mark = () => { const m = document.createElement('span'); m.setAttribute('data-kuro-clear-mark', ''); return m }
    const ms = mark(), me = mark()
    const endR = range.cloneRange(); endR.collapse(false); endR.insertNode(me)
    const startR = range.cloneRange(); startR.collapse(true); startR.insertNode(ms)
    const isFormat = (el) => el?.nodeType === 1 && el !== this.wysiwyg && isInlineFormatEl(el) &&
      !el.closest('[contenteditable="false"]')
    const emptyFormat = (el) => isFormat(el) && !el.textContent && !el.querySelector('img,br,video,audio,iframe')
    // 目印を、それを包む装飾の要素の外へ出す（要素は目印の所で 2 つに割る）
    const lift = (m) => {
      let top = null
      for (let p = m.parentElement; p && isFormat(p); p = p.parentElement) top = p
      if (!top) return
      const r = document.createRange()
      r.setStartAfter(m); r.setEnd(top, top.childNodes.length)
      const right = top.cloneNode(false)
      right.removeAttribute('id')
      right.append(r.extractContents())
      top.after(right)
      top.after(m)
      for (const el of [top, right]) if (emptyFormat(el)) el.remove()
    }
    lift(me); lift(ms)
    // 目印の間の装飾をほどく
    const inner = document.createRange()
    inner.setStartAfter(ms); inner.setEndBefore(me)
    const targets = [...this.wysiwyg.querySelectorAll('*')].filter((el) => isFormat(el) && inner.intersectsNode(el))
    for (const el of targets) {
      if (!el.isConnected) continue
      el.replaceWith(...el.childNodes)
    }
    // 選択を目印の所に組み直して、目印を消す
    const at = (m) => { const i = [...m.parentNode.childNodes].indexOf(m); const p = m.parentNode; m.remove(); return [p, i] }
    const [sp, si] = at(ms)
    const [ep, ei] = at(me)
    try { sel.setBaseAndExtent(sp, si, ep, ei) } catch (_) {}
  }

  _clearColor() {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    const range = sel.getRangeAt(0)

    // Collect spans inside wysiwyg that carry a color style AND overlap selection
    const spans = Array.from(this.wysiwyg.querySelectorAll('span[style]'))
    for (const span of spans) {
      if (!span.style.color) continue
      if (!range.intersectsNode(span)) continue

      span.style.removeProperty('color')

      // Unwrap the span if it now has no meaningful style/class/attribute left.
      // IMPORTANT: move children with insertBefore (not DocumentFragment).
      // Going through a DocumentFragment detaches text nodes from the main
      // document momentarily, which invalidates Range endpoints in Safari —
      // the selection collapses.  insertBefore keeps every node in the live
      // document at all times, so Range refs stay valid.
      const hasStyle = span.style.cssText.trim() !== ''
      const hasClass = span.className !== ''
      const hasExtra = Array.from(span.attributes).some(a => a.name !== 'style' && a.name !== 'class')
      if (!hasStyle && !hasClass && !hasExtra) {
        // insertBefore keeps text nodes in the live document at all times.
        // The browser's Range objects automatically track node moves via
        // insertBefore, so the current selection follows the text node from
        // inside the span to its new position in the parent — no explicit
        // restore needed (and avoiding removeAllRanges prevents focus glitches).
        const parent = span.parentNode
        while (span.firstChild) parent.insertBefore(span.firstChild, span)
        span.remove()
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MODAL MENU ACTIONS
  // ═══════════════════════════════════════════════════════════════════════════

  _toggleToc() {
    this._tocEnabled = !this._tocEnabled
    this.tabTocBtn.classList.toggle('kuro-tabs__toc-btn--active', this._tocEnabled)
    if (this._tocEnabled) {
      this.tocPanelEl.classList.remove('kuro-toc--user-hidden')
      // Restore the user-chosen width (if any) from the previous session
      if (this._tocWidth !== null) this.tocPanelEl.style.width = `${this._tocWidth}px`
      this.toc._doUpdate()   // re-evaluate heading-based visibility
    } else {
      this.tocPanelEl.classList.add('kuro-toc--user-hidden')
    }
  }

  /**
   * Hook up drag-resize on the small handle between the edit pane and the ToC.
   * The chosen width is held on the editor instance (this._tocWidth) so the
   * value survives toggling the ToC closed/open within the same session.
   */
  _bindTocResizer() {
    const MIN = 140   // px
    const MAX = 600   // px

    this.tocResizer.addEventListener('mousedown', (e) => {
      // Only react to the primary mouse button
      if (e.button !== 0) return
      e.preventDefault()

      const startX     = e.clientX
      const startWidth = this.tocPanelEl.getBoundingClientRect().width

      const onMove = (ev) => {
        // Dragging left widens the ToC; dragging right shrinks it
        const delta = startX - ev.clientX
        const w = Math.max(MIN, Math.min(MAX, startWidth + delta))
        this.tocPanelEl.style.width = `${w}px`
        this._tocWidth = w
      }
      const onUp = () => {
        document.removeEventListener('mousemove', onMove)
        document.removeEventListener('mouseup',   onUp)
        document.body.classList.remove('kuro-toc-resizing')
      }
      document.addEventListener('mousemove', onMove)
      document.addEventListener('mouseup',   onUp)
      document.body.classList.add('kuro-toc-resizing')
    })
  }

  _handleMMenu(id, anchorEl = null) {
    // 閲覧 / ソースモードでは本文への挿入系を一切走らせない
    // (ボタンは disabled にしてあるが、API 経由の呼び出しもここで止める)
    if (this._mode !== 'wysiwyg') return
    switch (id) {
      case 'emoji':
        this._saveRange()
        this.emojiPanel.toggle(anchorEl ?? this._mmenuBtns.emoji)
        break
      case 'table':    this._insertTable();     break
      case 'code':     this._insertCodeBlock(); break
      case 'hr':
        // 色を選んでから引く（選ばずに閉じれば何も入らない）
        this._saveRange()
        this.hrPanel.toggle(anchorEl ?? this._mmenuBtns.hr)
        break
      case 'link':     this._insertLink();      break
      case 'media':    this._promptMedia();     break
      case 'roundbox': this._insertRoundbox();  break
      case 'checklist': this._insertChecklist(); break
      case 'recipe':   this._openRecipeDialog(); break
      case 'job':      this._openAtomicDialog('job'); break
      case 'contact':  this._openAtomicDialog('contact'); break
    }
  }

  _saveRange() {
    const sel = window.getSelection()
    if (sel?.rangeCount) this._savedRange = sel.getRangeAt(0).cloneRange()
  }

  /**
   * キャレットを要素の直後（＝親の中でその要素の次の位置）へ置く。
   * リンクをクリックしたときに使う: リンク内部にキャレットがあると
   * ポップアップを出さない仕様なので、必ず「右隣」に立たせる。
   * （removeAllRanges + addRange は使わない — プロジェクト方針）
   */
  _caretAfter(el) {
    const parent = el.parentNode
    if (!parent) return
    const sel = window.getSelection()
    if (!sel) return
    this.wysiwyg.focus()
    // 直後がテキストノードならその先頭に置く。要素の境界（親, index）に置くと
    // ブラウザが返すキャレット矩形が 0 になり、ポップアップの位置決めが
    // キャレット基準にならないため（＝リンク要素基準に落ちて遠くに出る）。
    const next = el.nextSibling
    if (next?.nodeType === Node.TEXT_NODE) {
      sel.setBaseAndExtent(next, 0, next, 0)
    } else {
      const idx = Array.prototype.indexOf.call(parent.childNodes, el) + 1
      sel.setBaseAndExtent(parent, idx, parent, idx)
    }
    this._saveRange()
  }

  _insertTable() {
    this.wysiwyg.focus()
    execFormat('insertHTML', createTableHtml(3, 3) + '<p><br></p>')
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CODE BLOCK (textarea-based — simple and reliable)
  // ═══════════════════════════════════════════════════════════════════════════
  //
  // DOM:
  //   <div class="kuro-code-wrap" contenteditable="false">
  //     <div class="kuro-code__gutter">1</div>
  //     <textarea class="kuro-code__area"></textarea>
  //   </div>
  //
  // The <textarea> handles all editing natively — Enter inserts "\n",
  // Tab is intercepted to insert "\t" instead of jumping focus, gutter is
  // synced on every input.  Save form is <pre><code>…</code></pre>.

  _insertCodeBlock() {
    this.wysiwyg.focus()
    execFormat('insertHTML', this._buildCodeBlockHtml('') + '<p><br></p>')
    requestAnimationFrame(() => {
      const wraps = this.wysiwyg.querySelectorAll('.kuro-code-wrap')
      const wrap  = wraps[wraps.length - 1]
      if (!wrap) return
      this._wireCodeBlock(wrap)
      wrap.querySelector('.kuro-code__area')?.focus()
    })
  }

  /** Build initial HTML for a (possibly pre-filled) code block. */
  _buildCodeBlockHtml(content) {
    const escaped = (content || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
    return (
      `<div class="kuro-code-wrap" contenteditable="false">` +
        `<div class="kuro-code__gutter" aria-hidden="true">1</div>` +
        `<textarea class="kuro-code__area" spellcheck="false" cols="1" rows="1" wrap="off">${escaped}</textarea>` +
        `<button class="kuro-code__del" type="button" title="${tr('kuroEditor.text2')}" aria-label="${tr('kuroEditor.text2')}"><svg width="11" height="12" viewBox="0 0 11 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="0.5,2.5 10.5,2.5"/><path d="M3.5,2.5v-1h4v1"/><path d="M1.5,2.5l.7,8h6.6l.7-8"/><line x1="4" y1="5" x2="4" y2="8.5"/><line x1="7" y1="5" x2="7" y2="8.5"/></svg></button>` +
        `<button class="kuro-code__copy" type="button" title="${tr('kuroEditor.text3')}" aria-label="${tr('kuroEditor.text3')}">📋</button>` +
      `</div>`
    )
  }

  /** Attach input / Tab / autosize handlers to a code-block textarea. */
  _wireCodeBlock(wrap) {
    const ta = wrap.querySelector('.kuro-code__area')
    if (!ta || ta._kuroWired) return
    ta._kuroWired = true
    // 閲覧モード中に setContent 等で張り直された場合も編集できないようにする
    // （<textarea> は親の contenteditable=false では止まらない）
    ta.readOnly = this._mode === 'view'

    const sync = () => {
      ta.style.height = '0'
      ta.style.height = ta.scrollHeight + 'px'
      const gutter = wrap.querySelector('.kuro-code__gutter')
      if (gutter) {
        const n = Math.max(1, ta.value.split('\n').length)
        gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n')
      }
    }

    // ── Stop all keyboard / input / mouse events from bubbling to wysiwyg ──
    // The outer .kuro-code-wrap is contenteditable="false" but events still
    // propagate.  Without stopPropagation, wysiwyg-level Tab handler would
    // run and add padding-left to the wrap on every Tab press.
    const stop = (e) => e.stopPropagation()
    ;['input', 'keydown', 'keyup', 'keypress', 'paste', 'cut', 'copy',
      'mousedown', 'mouseup', 'click'].forEach(evt => {
      ta.addEventListener(evt, stop)
    })

    // ── Dirty 検知 + undo 履歴はここで直接駆動する ─────────────────────────
    // textarea の value 変更は DOM 変異ではないので MutationObserver に映らず、
    // input イベントも上の stopPropagation で wysiwyg のハンドラへ届かない。
    // （sync() の style.height 書き換えが偶然 observer に拾われて動いていたが、
    //   仕組みとして頼れないためここで明示する。wiring 時の sync() 直呼びは
    //   input イベントを経由しないので、読込直後に dirty になることはない）
    ta.addEventListener('input', () => {
      this._markDirty()
      this._scheduleSnapshot()
      this._scheduleBlockEmit()   // W2: コードブロック編集も getContent() 経由で diff に載る
    })

    // ── Delete button ──────────────────────────────────────────────────────
    const delBtn = wrap.querySelector('.kuro-code__del')
    if (delBtn) {
      delBtn.addEventListener('mousedown', (e) => e.stopPropagation())
      delBtn.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        const p = document.createElement('p')
        p.innerHTML = '<br>'
        wrap.replaceWith(p)
        const sel = window.getSelection()
        sel.setBaseAndExtent(p, 0, p, 0)
        this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }

    // ── Copy button ────────────────────────────────────────────────────────
    const copyBtn = wrap.querySelector('.kuro-code__copy')
    if (copyBtn) {
      copyBtn.addEventListener('mousedown', (e) => e.stopPropagation())
      copyBtn.addEventListener('click', async (e) => {
        e.preventDefault()
        e.stopPropagation()
        const txt = ta.value
        let ok = false
        try {
          await navigator.clipboard.writeText(txt)
          ok = true
        } catch {
          // フォールバック: 古いブラウザ / 非 HTTPS 環境
          try { ta.select(); ok = document.execCommand('copy'); ta.selectionEnd = ta.selectionStart } catch {}
        }
        const original = copyBtn.textContent
        copyBtn.textContent = ok ? '✓' : '✗'
        copyBtn.classList.add('kuro-code__copy--flash')
        setTimeout(() => {
          copyBtn.textContent = original
          copyBtn.classList.remove('kuro-code__copy--flash')
        }, 1500)
      })
    }

    ta.addEventListener('input', sync)

    ta.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return
      e.preventDefault()
      const start = ta.selectionStart
      const end   = ta.selectionEnd
      if (e.shiftKey) {
        const lineStart = ta.value.lastIndexOf('\n', start - 1) + 1
        let remove = 0
        if (ta.value[lineStart] === '\t') remove = 1
        else if (ta.value.slice(lineStart, lineStart + 2) === '  ') remove = 2
        else if (ta.value[lineStart] === ' ') remove = 1
        if (remove > 0) {
          ta.value = ta.value.slice(0, lineStart) + ta.value.slice(lineStart + remove)
          ta.selectionStart = ta.selectionEnd = Math.max(lineStart, start - remove)
          sync()
        }
      } else {
        ta.value = ta.value.slice(0, start) + '\t' + ta.value.slice(end)
        ta.selectionStart = ta.selectionEnd = start + 1
        sync()
      }
    })

    sync()   // initial autosize + gutter
    this._bindCodeBlockDrag(wrap)
  }

  _bindCodeBlockDrag(wrap) {
    const gutter = wrap.querySelector('.kuro-code__gutter')
    if (!gutter || gutter._kuroDragWired) return
    gutter._kuroDragWired = true

    const wysiwyg = this.wysiwyg

    gutter.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()

      const indicator = document.createElement('div')
      indicator.className = 'kuro-code-drop-indicator'
      wrap.classList.add('kuro-code-wrap--dragging')

      let dropTarget = null

      const getDropTarget = (clientY) => {
        const siblings = Array.from(wysiwyg.children).filter(c =>
          c !== wrap && c !== indicator && !c.hasAttribute('data-kuro-caret-slot'))
        for (const el of siblings) {
          const rect = el.getBoundingClientRect()
          if (clientY <= rect.top + rect.height / 2) return { el, before: true }
          if (clientY <= rect.bottom)                 return { el, before: false }
        }
        const last = siblings[siblings.length - 1]
        return last ? { el: last, before: false } : null
      }

      const onMouseMove = (e) => {
        dropTarget = getDropTarget(e.clientY)
        if (!dropTarget) { indicator.remove(); return }
        dropTarget.before ? dropTarget.el.before(indicator) : dropTarget.el.after(indicator)
      }

      const onMouseUp = () => {
        wrap.classList.remove('kuro-code-wrap--dragging')
        indicator.remove()
        if (dropTarget) {
          dropTarget.before ? dropTarget.el.before(wrap) : dropTarget.el.after(wrap)
        }
        document.removeEventListener('mousemove', onMouseMove)
        document.removeEventListener('mouseup',   onMouseUp)
        wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
      }

      document.addEventListener('mousemove', onMouseMove)
      document.addEventListener('mouseup',   onMouseUp)
    })
  }

  /**
   * Convert any legacy <pre.kuro-code><code> back to the new wrap, then wire
   * every wrap (including freshly-loaded HTML).
   */
  _initAllCodeBlocks() {
    // ① Migrate legacy pre+code to the wrap structure
    for (const pre of this.wysiwyg.querySelectorAll('pre.kuro-code')) {
      if (pre.closest('.kuro-code-wrap')) continue
      const code = pre.querySelector('code')
      const tmp = document.createElement('div')
      tmp.innerHTML = this._buildCodeBlockHtml(code ? code.textContent : '')
      const wrap = tmp.firstChild
      // Carry block identity onto the wrap so the save→load→save round-trip keeps
      // the same data-bid (the mirror of the serialize side; F0-1).
      const bid = pre.getAttribute('data-bid')
      if (bid) wrap.setAttribute('data-bid', bid)
      pre.replaceWith(wrap)
    }
    // ② Wire all wraps
    for (const wrap of this.wysiwyg.querySelectorAll('.kuro-code-wrap')) {
      this._wireCodeBlock(wrap)
    }
  }

  /**
   * Replace each <textarea>-based wrap in `root` with a serialisable
   * <pre><code>…</code></pre> capturing the live textarea value (which
   * is not present in innerHTML for cloned trees).
   */
  _serializeCodeBlocksToHtml(root) {
    const live  = Array.from(this.wysiwyg.querySelectorAll('.kuro-code-wrap'))
    const clone = Array.from(root.querySelectorAll('.kuro-code-wrap'))
    clone.forEach((wrap, i) => {
      // 対応する生の要素は【data-bid で引く】。getContent は文書全体の複製なので
      // 添字でも合うが、コピーは選択範囲だけの複製なので添字がずれる —— 2つ目の
      // コードブロックだけを選んでコピーすると1つ目の中身が入る、という形で
      // 「別のコードが貼られる」。id で引けば選択範囲でも正しい。
      const bid = wrap.getAttribute('data-bid')
      const src = (bid && live.find((w) => w.getAttribute('data-bid') === bid)) || live[i]
      const value = src?.querySelector('.kuro-code__area')?.value ?? ''
      const pre  = document.createElement('pre')
      pre.className = 'kuro-code'
      // Preserve block identity across serialize: without this the code block
      // gets a fresh data-bid on every save/reload, so a per-block 3-way merge
      // sees it as delete+insert and can spuriously duplicate it (F0-1).
      if (bid) pre.setAttribute('data-bid', bid)
      // 行番号は【公開ページでも出す】（WYSIWYG は絶対 — 編集画面に gutter が
      // あって公開ページに無い、は許さない）。公開側は <pre><code> の素の
      // テキストなので、行番号を出す手掛かりを保存時に焼き込む。
      // ⚠ 行番号を <span> 等の【要素】にしないこと。編集画面には 📋 コピーボタンが
      //   あるので手で選択されないが、【公開ページには無い】ので読者は本文と同じく
      //   マウスで選択してコピーする。要素にすると番号まで付いてきて、貼り付けた
      //   コードが動かなくなる。data-gutter を content.css が ::before に出す形なら
      //   疑似要素なので選択・コピーの対象にならない。
      const lines = Math.max(1, value.split('\n').length)
      pre.setAttribute('data-gutter',
        Array.from({ length: lines }, (_, n) => n + 1).join('\n'))
      const code = document.createElement('code')
      code.textContent = value
      pre.appendChild(code)
      wrap.replaceWith(pre)
    })
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // UNDO / REDO  (自前のスナップショット履歴)
  // ═══════════════════════════════════════════════════════════════════════════
  //
  // ブラウザ内蔵の履歴 (execCommand('undo')) は「ブラウザ自身が行った編集」
  // しか覚えていない。このエディタはテーブル挿入・リンク削除・書式適用などを
  // DOM 直接操作で行う (execCommand 禁止方針) ため、それらは内蔵履歴に一切
  // 載らず、undo しても消えない / 関係ない過去のタイピングが巻き戻る、という
  // 挙動になっていた。そこで本文のスナップショット (getContent() 相当の記法
  // 文字列) を自前でスタックし、undo/redo はその復元として実装する。
  //
  // スナップショットの起点は _initDirtyTracking() の MutationObserver と
  // input イベントの 2 系統 = dirty 検知と同じ経路なので、
  // 「本文が変わったのに履歴に載らない操作」は原理的に存在しない。
  // 連続タイピングは HIST_DEBOUNCE_MS の無操作でひとまとめに畳む。

  _initHistory() {
    this._hist        = [{ html: this.getContent(), caret: null }]
    this._histIdx     = 0
    this._histTimer   = null
    this._histBusy    = false   // 復元中: 自分の書き換えを履歴に載せない
  }

  /** setContent など「新しい文書に差し替え」たときは履歴も作り直す。 */
  _resetHistory() {
    if (!this._hist) return     // 構築中 (初回 setContent) — _initHistory がこの後走る
    clearTimeout(this._histTimer)
    this._histTimer = null
    this._histSeal = false
    this._histSealPending = false
    this._hist    = [{ html: this.getContent(), caret: null }]
    this._histIdx = 0
  }

  _scheduleSnapshot() {
    if (this._histBusy || !this._hist) return
    // 操作の直後の確定を待っているあいだは延ばさない（_historyStep）。
    if (this._histSealPending) return
    clearTimeout(this._histTimer)
    this._histTimer = setTimeout(() => this._commitSnapshot(), HIST_IDLE_MS)
  }

  /**
   * 打鍵の区切り（beforeinput から。本文が変わる【前】に呼ぶので、確定するのは変わる前の形）。
   *   改行（Enter / Shift+Enter）  その前で切る。改行は次の行の打鍵と同じ手に入る
   *   入力 ⇄ 削除 の切り替わり     打っていて Backspace に変えた所・その逆で切る
   * ⚠ 日本語の変換中は切らない（変換の途中の読みが 1 手ずつ積まれる）。
   */
  _historyTypingBoundary(e) {
    if (this._histBusy || !this._hist || e.isComposing) return
    const t = e.inputType ?? ''
    const kind = /^insert(Paragraph|LineBreak)$/.test(t) ? 'newline'
      : t.startsWith('delete') ? 'delete'
      : t.startsWith('insert') ? 'insert' : null
    if (!kind) return
    const pending = this._histTimer != null
    if (pending && (kind === 'newline' || (this._histKind && kind !== this._histKind))) this._commitSnapshot()
    // 改行の後の打鍵は、その改行と同じ手（改行だけの 1 手を作らない）
    this._histKind = kind === 'newline' ? 'insert' : kind
  }

  /**
   * カーソルの移動で切る（selectionchange から）。打鍵で動いた分は区切りにしない ——
   * input のたびに控えた「打った後の位置」と違うときだけ、打ちかけを確定する。
   */
  _historyCaretBoundary() {
    if (this._histBusy || !this._hist || this._histTimer == null || this._composing) return
    const sel = window.getSelection?.()
    if (!sel?.rangeCount) return
    const r = sel.getRangeAt(0)
    if (!this.wysiwyg.contains(r.startContainer)) return
    const at = this._histCaretAt
    if (at && at.node === r.startContainer && at.offset === r.startOffset && r.collapsed) return
    this._commitSnapshot()
  }

  /** 打った後のカーソルの位置を控える（input から）。 */
  _noteHistoryCaret() {
    const sel = window.getSelection?.()
    if (!sel?.rangeCount) { this._histCaretAt = null; return }
    const r = sel.getRangeAt(0)
    this._histCaretAt = { node: r.startContainer, offset: r.startOffset }
  }

  /**
   * 【操作の区切り】。貼り付け・ドロップ・切り取り・ボタン・書式のショートカット・
   * Tab の前に呼ぶ（v2.42.0〜。列幅のドラッグは掴む・離すで確定する別の形。`tests/undo-redo-regressions.test.js`）。
   *
   * 履歴は 400ms の無操作で 1 手に畳むので、区切りが無いと【打った直後の操作】が
   * 打った文字と同じ手に入る —— 「文字を打ってすぐ表を貼る → ⌘Z で文字まで消える」
   * 「表を貼ってすぐ打つ → ⌘Z で表ごと消える（貼る前の 1 手が無い）」。
   * ①打ちかけを今すぐ 1 手として確定し、②次に本文が変わったら（＝この操作の結果）
   * 待たずに 1 手として確定する。②は打鍵（beforeinput の入力系）で解く —— ボタンを
   * 押しても本文が変わらなかったとき、次の打鍵の 1 文字目だけが 1 手になるのを防ぐ。
   */
  _historyStep() {
    if (this._histBusy || !this._hist) return
    this._commitSnapshot()
    this._histSeal = true
  }

  /** 本文が変わったときの履歴の入口（MutationObserver から）。 */
  _onContentChangedForHistory() {
    if (!this._histSeal) { this._scheduleSnapshot(); return }
    // 区切りの後の最初の変化 = 操作の結果。同じ task の変化をまとめるため 0ms 後に確定する。
    this._histSeal = false
    this._histSealPending = true
    clearTimeout(this._histTimer)
    this._histTimer = setTimeout(() => this._commitSnapshot(), 0)
  }

  /** 保留中の変更を確定して 1 エントリ積む（変化が無ければ何もしない）。 */
  _commitSnapshot() {
    if (this._histBusy || !this._hist) return
    clearTimeout(this._histTimer)
    this._histTimer = null
    this._histSealPending = false
    this._histKind = null
    // ソースモード中の getContent() は sourceArea の生テキスト。ソース編集は
    // WYSIWYG に戻った時点で 1 手として積む (_setMode) ので、ここでは触らない
    if (this._mode === 'source') return
    const html = this.getContent()
    if (html === this._hist[this._histIdx]?.html) return
    this._hist.length = this._histIdx + 1        // redo 分を捨てる
    this._hist.push({ html, caret: this._caretOffset() })
    if (this._hist.length > HIST_LIMIT) this._hist.shift()
    this._histIdx = this._hist.length - 1
  }

  _undo() {
    if (this._mode !== 'wysiwyg') return
    this._commitSnapshot()      // 打ちかけのタイピングを 1 手として確定
    if (this._histIdx <= 0) return
    // 起点のエントリはキャレットを持たない（setContent 直後）。そこへ戻るときは
    // 【取り消した手の位置】に置く — 末尾へ飛ばすと、続けて打った文字が表の外へ出る
    const undone = this._hist[this._histIdx]
    const target = this._hist[--this._histIdx]
    this._restoreSnapshot({ html: target.html, caret: target.caret ?? undone.caret })
  }

  _redo() {
    if (this._mode !== 'wysiwyg') return
    // 打ちかけのタイピングを 1 手として確定する（_undo と同じ）。
    // ⚠ これが無いと、Undo の直後に打った字が消える — 400ms の畳み込みの
    //   内側で Redo を押すと、まだ積まれていない入力の上に古い redo 先が
    //   被さり、履歴にも無いので Undo でも戻せない（打った字の消失）。
    //   確定すれば redo 先は捨てられる（_commitSnapshot が未来を切る）ので、
    //   「Undo のあとに打ったら、やり直しは効かない」という普通の形になる。
    this._commitSnapshot()
    if (this._histIdx >= this._hist.length - 1) return
    this._restoreSnapshot(this._hist[++this._histIdx])
  }

  _restoreSnapshot({ html, caret }) {
    this._histBusy = true
    try {
      this._suspendDirty(() => {
        this.wysiwyg.innerHTML = renderSpecialLinks(html, this.options.urlResolver, this._supportedKinds)
        // setContent と**同じ順**で組み直す。囲い（data-kuro-block）は
        // URL カードや裸の <br> をキャレットで通り抜けるための足場で、
        // ここを飛ばすと Undo / Redo の後だけカードの前後で矢印・
        // Backspace が効かなくなる（id 付けより先に置く＝囲いは id を持たない）。
        this._wrapAtomicBlocks(this.wysiwyg)
        this._ensureCaretSlots()
        this._dropStaleFrameIndent(this.wysiwyg)
        this._initAllCodeBlocks()
        if (this.options.blockIds) this._refreshBlockIds()
      })
      // 開きっぱなしのポップアップは復元後の DOM を指していないので畳む
      this.popm.hide()
      this.tableManager.deactivate()
      this.tableInserter.deactivate()
      this.imageMenu.deactivate()
      this.roundboxMenu.deactivate()
      this.linkEditPopup.close()

      this.wysiwyg.focus()
      this._restoreCaretOffset(caret)
      this._enhanceUrlCards()
      this.toc._doUpdate()
      this._updateCharCount()
      this._syncRecipeBtn()   // 履歴の復元でカードの有無が変わる
      this._syncJobBtn()
    } finally {
      this._histBusy = false
    }
    // undo/redo の結果は「保存されていない状態」— 保存ボタンは押せるままにする
    this._markDirty()
  }

  /**
   * キャレット位置を「ブロック ID ＋ブロック内の行（セル・段落・項目…）
   * ＋その中の文字数」で表す。blockIds が無いときだけ文書全体の行番号へ戻る。
   * AI / API 由来の本文は、保存用の正規化で先行ブロックの <div> が <p> に
   * なったり外枠が外れたりする。文書先頭からの行番号だと、Undo で DOM を
   * 作り直した瞬間に番号がずれ、別の段落または本文末尾へ飛ぶ。安定 ID から
   * 対象ブロックを引けば、それより前の HTML 構造が変わっても影響を受けない。
   * ⚠ 本文先頭からの文字数だけで持たないこと。セルの境目では「左のセルの末尾」と
   *   「右のセルの先頭」が同じ数になり、空のセルは文字が無いので数では指せない —
   *   undo のたびにキャレットが隣のセルや表の外へ飛ぶ（打った文字がそこへ入る）。
   * @returns {{ bid: string|null, line: number, docLine: number, offset: number } | null}
   *   bid ありの line=-1 はブロック自身、bid なしの line=-1 は本文直下
   */
  _caretOffset() {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return null
    const r = sel.getRangeAt(0)
    if (!this.wysiwyg.contains(r.startContainer)) return null
    const start = r.startContainer instanceof Element ? r.startContainer : r.startContainer.parentElement
    const found = start?.closest(CARET_LINE_SELECTOR)
    const lineEl = found && found !== this.wysiwyg && this.wysiwyg.contains(found) ? found : this.wysiwyg
    let blockEl = start
    while (blockEl && blockEl.parentElement !== this.wysiwyg) blockEl = blockEl.parentElement
    if (!blockEl || blockEl === this.wysiwyg) blockEl = null
    const bid = blockEl?.getAttribute?.('data-bid') || null
    const pre = document.createRange()
    pre.selectNodeContents(lineEl)
    try { pre.setEnd(r.startContainer, r.startOffset) } catch { return null }
    const scope = bid ? blockEl : this.wysiwyg
    const lineEls = scope.querySelectorAll(CARET_LINE_SELECTOR)
    const line = lineEl === scope
      ? -1
      : Array.prototype.indexOf.call(lineEls, lineEl)
    const docLine = lineEl === this.wysiwyg
      ? -1
      : Array.prototype.indexOf.call(this.wysiwyg.querySelectorAll(CARET_LINE_SELECTOR), lineEl)
    // 行番号が使えなくなったときの戻り道（scope の先頭からの文字数）。
    // ⚠ こちらを主にはしない — セルの境目では「左の末尾」と「右の先頭」が
    //   同じ数になり、空のセルは数で指せない。行数 lines が変わったときだけ、
    //   番号より文字数の方が当たる（下の _restoreCaretOffset を参照）。
    const scopePre = document.createRange()
    scopePre.selectNodeContents(scope)
    let scopeOffset = null
    try {
      scopePre.setEnd(r.startContainer, r.startOffset)
      scopeOffset = scopePre.toString().length
    } catch { /* 取れなければ行番号だけで戻す */ }
    return {
      bid, line, docLine,
      offset: pre.toString().length,
      scopeOffset,
      lines: lineEls.length,
    }
  }

  _restoreCaretOffset(caret) {
    const sel = window.getSelection()
    if (!sel) return
    const toEnd = () => {
      // 位置不明: 末尾に置く（何も選択していない状態を作らない）
      const last = this.wysiwyg.lastChild
      if (last) sel.setBaseAndExtent(last, 0, last, 0)
    }
    if (caret == null) return toEnd()
    // CMS (blockIds:true) では安定 ID を優先。履歴中にブロックが無く
    // なった場合だけ、従来の文書全体の行番号へフォールバックする。
    const blockEl = caret.bid ? this._blockElByBid(caret.bid) : null
    const scope = blockEl || this.wysiwyg
    const line = blockEl ? caret.line : (caret.docLine ?? caret.line)
    const lineEls = scope.querySelectorAll(CARET_LINE_SELECTOR)
    // ブロックは見つかっても、**中の形が変わっている**ことがある。
    // 保存の正規化で内側の <div> が外れる／段落が <p> に変わると、
    // ブロック内の行番号が別の行を指すか、どの行も指さなくなる
    // （文字位置 4 が 0 へ飛ぶ・利用者の報告で確認・2026-10-03）。
    // 行の数が控えた時と違えば、番号は当てにならない。
    // そのときだけ「ブロックの先頭からの文字数」で置く。
    const shapeChanged = caret.lines != null && lineEls.length !== caret.lines
    const target = shapeChanged || line < 0 ? scope : lineEls[line]
    const want = shapeChanged
      ? (caret.scopeOffset ?? caret.offset)
      : caret.offset
    const lineEl = target
    if (!lineEl) return toEnd()
    const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT)
    let acc = 0
    let node = null
    let last = null
    while ((node = walker.nextNode())) {
      const len = node.textContent.length
      if (acc + len >= want) {
        const at = want - acc
        sel.setBaseAndExtent(node, at, node, at)
        return
      }
      acc += len
      last = node
    }
    // 数が行の文字より多い → 行の末尾。文字の無い行（空のセル・空行）→ 行の先頭
    if (last) sel.setBaseAndExtent(last, last.length, last, last.length)
    else      sel.setBaseAndExtent(lineEl, 0, lineEl, 0)
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CHARACTER COUNT
  // ═══════════════════════════════════════════════════════════════════════════
  //
  // 「字」表示は textContent ベース。スペース・改行・全角半角を区別せず
  // 単純に code unit 数 (Array.from で書記素も 1 字としてカウント)。

  _updateCharCount() {
    // Array.from で書記素クラスタを 1 文字として扱う（絵文字なども 1 字）
    const text = (this.wysiwyg.textContent || '').replace(/\s+/g, ' ').trim()
    const n = Array.from(text).length
    this._renderCharCount(n)
  }

  /**
   * 文字数をオドメーター(桁ごとの数字リール)として描画する。
   * 桁構成(桁数と区切り位置)が前回と同じなら各リールの transform を
   * 差し替えるだけ。構成が変わったら列を作り直し、新しい列は 0 に置いて
   * 1 フレーム後に目標の数字へ回す — ノートを開いた直後は全桁がこの経路を
   * 通るので、0 から現在値まで巻き上がる「カウントアップ」として見える。
   */
  _renderCharCount(n) {
    if (!this.charCount || n === this._charCountValue) return
    this._charCountValue = n
    const str = n.toLocaleString('en-US')   // 3 桁区切り(1,234)
    const digits = Array.from(str).filter((c) => c >= '0' && c <= '9')
    const shape = str.replace(/[0-9]/g, '#')

    if (shape === this._charCountShape) {
      const reels = this.charCount.querySelectorAll('.kuro-charcount__reel')
      reels.forEach((reel, i) => {
        reel.style.transform = `translateY(${-Number(digits[i])}em)`
      })
      return
    }

    this._charCountShape = shape
    this.charCount.textContent = ''
    const reels = []
    for (const ch of str) {
      if (ch >= '0' && ch <= '9') {
        const reel = createElement('span', {
          className: 'kuro-charcount__reel',
          html: '<span>0</span><span>1</span><span>2</span><span>3</span><span>4</span>' +
                '<span>5</span><span>6</span><span>7</span><span>8</span><span>9</span>',
        })
        const col = createElement('span', { className: 'kuro-charcount__col' })
        col.appendChild(reel)
        this.charCount.appendChild(col)
        reels.push([reel, Number(ch)])
      } else {
        this.charCount.appendChild(
          createElement('span', { className: 'kuro-charcount__sep', html: ch }),
        )
      }
    }
    // 桁が増減すると幅が変わる = 2 段目に収まるかどうかも変わるので測り直す。
    // ⚠ リールを回す前に済ませること。判定はカウンターを一度 2 段目へ挿し直して
    //    行う（下の _syncCharCountSlot 参照）ので、回した後にやると再挿入で
    //    transition の起点が消え、桁上がりのアニメーションが飛ぶ
    this._syncCharCountSlot()
    // 0 の位置で一度レイアウトを確定させてから目標へ回す
    // (生成と同じフレームで transform を入れると transition が走らない)
    void this.charCount.offsetWidth
    for (const [reel, d] of reels) reel.style.transform = `translateY(${-d}em)`
  }

  /**
   * 水平線を引く。色は水平線ボタンの色の選び場（HrColorPanel）で選ぶ。
   * @param {string|null} [color]  null = テーマの線の色（色を書かない）
   */
  _insertHR(color = null) {
    this.wysiwyg.focus()
    if (this._savedRange) {
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(this._savedRange)
    }
    const c = color ? cssColor(color) : null
    execFormat('insertHTML', `<hr class="kuro-hr"${c ? ` style="border-top-color: ${c}"` : ''}><p><br></p>`)
  }

  /**
   * ツールバーの 🔗 — カーソル位置に新しいリンクを作る。
   * ここでは <a> をまだ挿入せず、リンク編集ポップアップを「新規」状態で開くだけ。
   * URL が入った時点で初めて本文へ差し込むので、入力せずに閉じても何も残らない。
   * 範囲選択していれば、その文字列が表示テキストの初期値になる。
   */
  _insertLink() {
    // ツールバーのボタンを押した時点で wysiwyg は blur 済み。
    // blur 時に保存した range（_savedRange）を使ってキャレット位置を復元する。
    const sel = window.getSelection()
    const live = sel?.rangeCount ? sel.getRangeAt(0) : null
    let range = (live && this.wysiwyg.contains(live.startContainer))
      ? live.cloneRange()
      : this._savedRange?.cloneRange() ?? null

    if (!range || !this.wysiwyg.contains(range.startContainer)) {
      // 一度も本文に触っていない → 末尾に置く
      const last = this.wysiwyg.lastChild
      if (!last) return
      range = document.createRange()
      range.selectNodeContents(last)
      range.collapse(false)
    }
    this.linkEditPopup.openNew(range)
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // JOB CARD・CONTACT FORM — 求人カード(jobUi)・問い合わせフォーム(contactUi)
  // ═══════════════════════════════════════════════════════════════════════════
  //
  // どちらもレシピカードと同じ原子的ブロック(contenteditable="false"・正本は data 属性・
  // 編集はモーダルだけ・プレビューは保存のたびに正本から作り直す)。違いは数の上限だけ:
  // 求人は 1 本文に 1 個(1 記事 = 1 求人)、フォームは CONTACT_LIMITS.perBody 個まで。

  /**
   * 画面の言語の辞書を読む(ja・en は本体にある)。url は dist/locales/kuro-editor.<lang>.js の置き場所。
   * ホストはエディタを作る前に await する。#spec-i18n
   * @returns {Promise<string>} 使える言語(読めなければ 'en')
   */
  static loadLocale(lang, url) { return loadLocale(lang, url) }

  static get JOB_BTN_TITLE() { return String(JOB_UI.btn) }
  static get JOB_BTN_LOCKED_TITLE() { return String(JOB_UI.btnLocked) }

  /**
   * 本文の言語を変える(ホストが言語のタブを切り替えたとき)。本文の求人カードの表示を作り直す。
   * ⚠ カードの表示は本文の言語で作る(公開ページにも出る)。書き手の画面の言語(uiLang)ではない。
   */
  /**
   * 書字方向(#spec-i18n の ③)。画面(ボタン・メニュー・モーダル)は uiLang、本文は contentLang で決める。
   * 右から左の言語(ar)のときだけ dir を付け、ほかは付けない(ホストの頁の向きを継ぐ。今までどおり)。
   * ただし画面が右から左で本文がそうでないときは、本文に ltr を明示する。HTML タブは常に左から右。
   */
  _applyDirection() {
    const uiRtl = isRtlLang(this.uiLang)
    const contentRtl = isRtlLang(this.options.contentLang)
    const set = (el, dir) => { if (!el) return; if (dir) el.setAttribute('dir', dir); else el.removeAttribute('dir') }
    set(this.root, uiRtl ? 'rtl' : null)
    for (const el of this._floaterEls ?? []) set(el, uiRtl ? 'rtl' : null)
    this._suspendDirty(() => set(this.wysiwyg, contentRtl ? 'rtl' : uiRtl ? 'ltr' : null))
    set(this.sourceArea, uiRtl || contentRtl ? 'ltr' : null)
  }

  setContentLang(lang) {
    this.options.contentLang = lang ?? null
    this._applyDirection()
    const l = this.options.contentLang
    this._suspendDirty(() => {
      // カードの内側を正本から作り直す(保存のときと同じ処理)。aria-label も本文の言語へ
      this._serializeRecipeCards(this.wysiwyg)
      this._serializeAtomicCards(this.wysiwyg)
      for (const c of this.wysiwyg.querySelectorAll(JOB_CARD_SEL)) c.setAttribute('aria-label', jobCardLabel(l))
      for (const c of this.wysiwyg.querySelectorAll(RECIPE_CARD_SEL)) c.setAttribute('aria-label', recipeCardLabel(l))
      for (const c of this.wysiwyg.querySelectorAll(CONTACT_CARD_SEL)) c.setAttribute('aria-label', contactText(l).card)
    })
  }
  static get CONTACT_BTN_TITLE() { return tr('kuroEditor.title11') }

  _atomicSpec(kind) {
    return kind === 'job'
      ? { dialog: this.jobDialog, sel: JOB_CARD_SEL, attr: 'data-job', decode: decodeJob, build: (j) => buildJobCardHtml(j, { lang: this.options.contentLang }) }
      : { dialog: this.contactDialog, sel: CONTACT_CARD_SEL, attr: 'data-contact', decode: decodeContactForm, build: (c) => buildContactCardHtml(c, { lang: this.options.contentLang }) }
  }

  /** 求人ボタンは挿入専用。本文にカードがあれば淡くして押せなくする(レシピと同じ・disabled は使わない)。 */
  _syncJobBtn() {
    if (!this.options.jobUi) return
    const locked = !!this.wysiwyg.querySelector(JOB_CARD_SEL)
    const U = JOB_UI
    const title = locked ? U.btnLocked : U.btn
    for (const btn of [this._tabActionBtns?.job, this._mmenuBtns?.job]) {
      if (!btn) continue
      btn.classList.toggle('kuro-btn-locked', locked)
      btn.setAttribute('aria-disabled', locked ? 'true' : 'false')
      btn.setAttribute('title', title)
    }
  }

  /** 保存・HTML タブ用の複製で、カードの内側を正本から作り直す。復号できないカードは触らない。 */
  _serializeAtomicCards(root) {
    for (const card of root.querySelectorAll(JOB_CARD_SEL)) {
      const data = decodeJob(card.getAttribute('data-job'))
      if (data) card.innerHTML = renderJobPreview(normalizeJob(data), { lang: this.options.contentLang })
    }
    for (const card of root.querySelectorAll(CONTACT_CARD_SEL)) {
      const data = decodeContactForm(card.getAttribute('data-contact'))
      if (data) card.innerHTML = renderContactPreview(normalizeContactForm(data), { lang: this.options.contentLang })
    }
  }

  /** ボタンの入口(新しく置く)。上限に達していれば開かない(理由は tooltip・フォームは数で止める)。 */
  _openAtomicDialog(kind) {
    const spec = this._atomicSpec(kind)
    if (!spec.dialog) return
    const count = this.wysiwyg.querySelectorAll(spec.sel).length
    if (kind === 'job' && count >= 1) return
    if (kind === 'contact' && count >= CONTACT_LIMITS.perBody) return
    this._saveRange()
    this._editingAtomic = null
    spec.dialog.open(null)
  }

  _deleteAtomicCard(kind) {
    const card = this._editingAtomic?.kind === kind ? this._editingAtomic.card : null
    this._editingAtomic = null
    if (!card?.isConnected) return
    card.remove()
    this._syncJobBtn()
    this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
  }

  /** モーダルの保存。編集中のカードは差し替え(data-bid を引き継ぐ)、無ければキャレットの行の後ろへ。 */
  _applyAtomicCard(kind, data) {
    const spec = this._atomicSpec(kind)
    const holder = document.createElement('div')
    holder.innerHTML = spec.build(data)
    const card = holder.firstElementChild
    if (!card) return
    const current = this._editingAtomic?.kind === kind ? this._editingAtomic.card : null
    if (current?.isConnected) {
      const bid = current.getAttribute('data-bid')
      if (bid) card.setAttribute('data-bid', bid)
      current.replaceWith(card)
    } else {
      this._insertRecipeCardAtCaret(card)
    }
    this._editingAtomic = null
    this._syncJobBtn()
    this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // RECIPE CARD — レシピの構造化ブロック（recipeUi オプション）
  // ═══════════════════════════════════════════════════════════════════════════
  //
  // DOM（仕様 §4・保存形式そのもの。プレビューは data-recipe から毎回再生成）:
  //   <div data-kuro-block="recipe-card" data-recipe-version="1"
  //        data-recipe="<encodeURIComponent した JSON>" contenteditable="false">
  //     … 材料・手順のプレビュー …
  //   </div>
  //
  // ⚠ 本文に置ける RecipeCard は【1 個】（仕様 §7: recipe タイプはちょうど 1 個、
  //   他タイプは 0 個）。鍋ボタンは既存カードがあれば「編集」になり、増やせない。
  // ⚠ 編集の入口はモーダルだけ。本文側は contenteditable="false" で、選択・移動・
  //   複製・削除という通常のブロック操作だけができる。

  /** 本文にある RecipeCard（無ければ null）。 */
  _recipeCard() {
    return this.wysiwyg.querySelector(RECIPE_CARD_SEL)
  }

  /** 鍋ボタンのラベル（状態で変わるのは tooltip だけ。位置も見た目の大きさも動かさない）。 */
  static get RECIPE_BTN_TITLE() { return tr('kuroEditor.title16') }
  static get RECIPE_BTN_LOCKED_TITLE() {
    // 押せない理由を必ず書く。黙って無反応にしない（何が起きたか分からなくなる）
    return tr('kuroEditor.text4')
  }

  /**
   * 鍋ボタンは【挿入専用】。既にカードが 1 枚あるときはグレーアウトして押せなくする
   * （仕様: 1 記事 = 1 レシピ。JSON-LD の name/画像/公開日を記事から取る設計なので、
   *  2 枚目には固有の識別子が無く、同名 Recipe が並ぶ壊れた構造化データになる）。
   * ⚠ `disabled` は使わない — CSS の `pointer-events:none`（閲覧モードの流儀）だと
   *   tooltip すら出ず、「押せないのに理由が分からない」状態になるため。
   *   見た目だけ淡くして `aria-disabled` を立て、クリックは _handleMMenu で無視する。
   */
  _syncRecipeBtn() {
    if (!this.options.recipeUi) return
    const locked = !!this._recipeCard()
    const title = locked
      ? KuroEditor.RECIPE_BTN_LOCKED_TITLE : KuroEditor.RECIPE_BTN_TITLE
    for (const btn of [this._tabActionBtns?.recipe, this._mmenuBtns?.recipe]) {
      if (!btn) continue
      btn.classList.toggle('kuro-btn-locked', locked)
      btn.setAttribute('aria-disabled', locked ? 'true' : 'false')
      btn.setAttribute('title', title)
    }
  }

  /**
   * ⚠ カードの上に編集用ボタンを置かないこと（WYSIWYG）。
   *
   * 一度は右上へサイズ / 寄せ / 🗑 を並べたが、**編集画面は公開ページと同じに
   * 見えていなければならない**という原則に反するので撤去した。カードの操作は
   * すべて編集モーダル側に置く（サイズ・寄せ・削除）。カードに対する唯一の
   * 直接操作はクリック＝モーダルを開くこと。
   */

  /**
   * 保存/ソース表示用のクローンで、各カードの内側を **data-recipe から作り直す**。
   * これで (1) 編集用 chrome が落ち、(2) プレビューが常に正本と一致する。
   * 復号できないカードは触らない（壊れたものを更に壊さない）。
   */
  _serializeRecipeCards(root) {
    for (const card of root.querySelectorAll(RECIPE_CARD_SEL)) {
      const data = decodeRecipe(card.getAttribute('data-recipe'))
      if (!data) continue
      card.innerHTML = renderRecipePreview(normalizeRecipe(data), { lang: this.options.contentLang })
    }
  }

  /**
   * 鍋ボタン / ダブルクリックの入口。既存カードがあればその内容で、無ければ
   * 空のフォームで開く。挿入位置を決めるためキャレットは保存しておく。
   */
  _openRecipeDialog() {
    if (!this.recipeDialog) return          // recipeUi: false
    // 既に 1 枚あるなら鍋ボタンは無効（理由は tooltip）。編集はカードのクリックから
    if (this._recipeCard()) return
    this._saveRange()
    this._editingRecipeCard = null
    this.recipeDialog.open(null)
  }

  /** 既存カードをモーダルで開く（内容 + 表示レイアウト + 削除ボタン付き）。 */
  _openRecipeCard(card) {
    if (!this.recipeDialog) return
    this._editingRecipeCard = card
    this.recipeDialog.open(decodeRecipe(card.getAttribute('data-recipe')), {
      layout: { width: card.dataset.width, align: card.dataset.align },
    })
  }

  /**
   * モーダルの「削除」。カードごと消す（Undo で戻せるので確認は挟まない）。
   * 新規作成中（まだカードが無い）なら消すものが無いので、モーダルが閉じるだけ
   * ＝「やめる」になる。状態でボタンを出し分けない（同じ場所に同じボタン）。
   */
  _deleteRecipeCard() {
    const card = this._editingRecipeCard ?? this._recipeCard()
    this._editingRecipeCard = null
    if (!card?.isConnected) return
    card.remove()
    this._syncRecipeBtn()
    this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
  }

  /**
   * モーダルの保存。既存カードは中身ごと差し替え、無ければキャレット位置へ挿入する。
   * ⚠ innerHTML ではなく【要素ごと】組み立てて差し替える。属性 (data-recipe /
   *   contenteditable) を必ず正しい形で持たせるため、生成は buildRecipeCardHtml
   *   の 1 箇所に集約する。
   */
  _applyRecipe(recipe, layout = RECIPE_LAYOUT_DEFAULT) {
    const current = this._editingRecipeCard
    const html = buildRecipeCardHtml(recipe, normalizeRecipeLayout(layout), { lang: this.options.contentLang })
    const holder = document.createElement('div')
    holder.innerHTML = html
    const card = holder.firstElementChild
    if (!card) return

    if (current?.isConnected) {
      // 既存カードの更新。data-bid は同一ブロックの同一性なので引き継ぐ
      const bid = current.getAttribute('data-bid')
      if (bid) card.setAttribute('data-bid', bid)
      current.replaceWith(card)
    } else {
      this._insertRecipeCardAtCaret(card)
    }
    this._editingRecipeCard = null
    this._syncRecipeBtn()
    // 挿入も更新も「ユーザーの編集」なので dirty / undo 履歴へ載せる
    this.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
  }

  /**
   * キャレット位置（保存済みレンジ）のトップレベルブロックの直後へ入れる。
   * RecipeCard はブロックなので、段落の途中に埋まらないよう必ず本文直下に置く。
   */
  _insertRecipeCardAtCaret(card) {
    const range = this._savedRange
    let anchor = null
    if (range && this.wysiwyg.contains(range.startContainer)) {
      let node = range.startContainer
      if (node.nodeType === Node.TEXT_NODE) node = node.parentElement
      while (node && node.parentElement !== this.wysiwyg) node = node.parentElement
      anchor = node
    }
    if (anchor) anchor.insertAdjacentElement('afterend', card)
    else this.wysiwyg.appendChild(card)

    // カードの直後に空段落が無いと、末尾に入れたとき本文の続きを書けなくなる
    const next = card.nextElementSibling
    if (!next) {
      const p = document.createElement('p')
      p.appendChild(document.createElement('br'))
      card.insertAdjacentElement('afterend', p)
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ROUNDED BOX
  // ═══════════════════════════════════════════════════════════════════════════
  //
  // DOM:
  //   <div class="kuro-roundbox" data-align="center" data-width="100%"
  //        style="width:100%;display:block;margin:0 auto">
  //     <p>...</p>
  //   </div>
  //
  // 普通のブロック div。wysiwyg 内で普通に編集可能。
  // カーソルが中にある間だけ RoundboxMenu（kmenu）が浮かぶ。
  // float で左右 align → 周囲テキストが回り込む。ネスト可能。

  _insertRoundbox() {
    this.wysiwyg.focus()
    // 選んでいた文字は**箱の中へ入れる**（v2.39.3）。
    //
    // `insertHTML` は選択範囲を置き換えるので、選んだまま押すと**本文が消えて
    // いた**。囲みたくて選んでいるのだから、消すのは常に間違いである。
    //
    // ⚠ `data-bid` は落とす。写したまま入れると**同じ id のブロックが2つ**でき、
    //   共同編集・多端末同期の突き合わせが壊れる（id は入れ直しで振られる）。
    const moved = this._selectionForBox()
    execFormat('insertHTML',
      '<div class="kuro-roundbox" data-align="center" data-width="100%"' +
      ' style="width:100%;display:block;margin:0 auto">' + (moved || '<p><br></p>') + '</div>' +
      '<p><br></p>'
    )
    // Drop the caret INSIDE the new box so its settings menu (kmenu) appears right
    // away. After insertHTML the caret usually sits in the trailing <p>, whose
    // previous sibling is the new box.
    const sel = window.getSelection()
    if (!sel?.rangeCount) return
    // ⚠ 「本文直下まで遡る」で探さないこと。コールアウト等の枠の中に入れたときは
    //   遡った先が枠になり、新しいボックスを見失う（＝設定メニューが出ない）。
    let n = sel.getRangeAt(0).startContainer
    if (n.nodeType === Node.TEXT_NODE) n = n.parentElement
    const box = n?.closest?.('.kuro-roundbox')
      ?? (n?.previousElementSibling?.classList?.contains('kuro-roundbox')
        ? n.previousElementSibling
        : n?.parentElement?.previousElementSibling?.classList?.contains('kuro-roundbox')
          ? n.parentElement.previousElementSibling : null)
    if (box) {
      const r = document.createRange()
      if (moved) {
        // 入れた文字の**後ろ**に置く。先頭に置くと、続きを打つと頭に入る。
        r.selectNodeContents(box)
        r.collapse(false)
      } else {
        const p = box.querySelector('p') || box
        r.setStart(p, 0)
        r.collapse(true)
      }
      sel.removeAllRanges()
      sel.addRange(r)
      this._updateRoundboxContext()
    }
  }

  /**
   * いま選んでいる範囲を、箱の中に入れられる HTML にして返す。
   * 選んでいなければ null。
   *
   * ブロックで始まっていなければ段落で包む —— 生のインラインを直に入れると、
   * 箱の中に「行」が無い状態になり、後から中で改行できない。
   */
  _selectionForBox() {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return null
    const range = sel.getRangeAt(0)
    if (range.collapsed) return null
    // 本文の外の選択には触らない（別の入力欄を掴んでいることがある）。
    if (!this.wysiwyg.contains(range.commonAncestorContainer)) return null
    const holder = document.createElement('div')
    holder.appendChild(range.cloneContents())
    for (const el of holder.querySelectorAll('[data-bid],[data-cbid]')) {
      el.removeAttribute('data-bid')
      el.removeAttribute('data-cbid')
    }
    const html = holder.innerHTML.trim()
    if (!html) return null
    return /^<(p|h[1-6]|ul|ol|blockquote|pre|div|table|figure)\b/i.test(html)
      ? html
      : `<p>${html}</p>`
  }

  // Returns the nearest .kuro-roundbox ancestor of the current caret, or null.
  _roundboxAtCaret() {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return null
    let node = sel.getRangeAt(0).startContainer
    while (node && node !== this.wysiwyg) {
      if (node.nodeType === 1 && node.classList?.contains('kuro-roundbox')) return node
      node = node.parentNode
    }
    return null
  }

  // Full update (activate OR deactivate) — used from mouseup / keyup where it is
  // safe to dismiss the menu when the caret has left the box.
  _updateRoundboxContext() {
    const box = this._roundboxAtCaret()
    if (box) this.roundboxMenu.activate(box)
    else this.roundboxMenu.deactivate()
  }

  // 角丸ボックスの挿入ボタン（mmenu / タブバー）を「今この中にいる」表示にする。
  // popm のコールアウトボタンと同じ考え方だが、点灯条件は RoundboxMenu の
  // activate/deactivate に相乗りさせる（＝ BOX設定ポップアップが出ている間だけ光る）。
  // キャレット位置から独自に判定すると、BOX設定の select / 寄せボタンを触って
  // 選択がボックスの外へ出た瞬間に「メニューは出ているのにボタンは暗い」とズレる。
  _setRoundboxBtnActive(on) {
    this._mmenuBtns?.roundbox?.classList.toggle('kuro-mmenu__btn--active', on)
    this._tabActionBtns?.roundbox?.classList.toggle('kuro-tabs__action--active', on)
  }

  _promptMedia() {
    // Show custom media dialog near the current caret position.
    // _savedRange is updated on wysiwyg blur (which fires when clicking mmenu).
    this.mediaDialog.show(this._savedRange, this.wysiwyg)
  }

  /** Open the line-style popup near a row/col border button; close any open popm first. */
  _openLinePopup(target, anchorBtn) {
    this.popm.hide()
    this.tableManager._hideColorPanel?.()
    this.linePopupMenu.open(target, anchorBtn)
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PUBLIC API
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Set editor content. [[...]] syntax in the supplied HTML is rendered.
   * @param {string} html
   */
  setContent(html) {
    // 保存済みの本文は古い版・API・他の道具が書いたものかもしれない。入れる前に
    // エディタの形へ写す（normalize.js の conform。R0 の守りも含む）。壊れた colspan・
    // コメント・知らない包み…を、開いた時点で直す（2026-10-17「本文の形」）。
    const rendered = renderSpecialLinks(normalizeContentHtml(html ?? ''), this.options.urlResolver, this._supportedKinds)
    this._suspendDirty(() => {
      this.wysiwyg.innerHTML = rendered
      // Box top-level inline cards / bare <br>s so the caret can navigate them.
      // Done before block-id tagging so the wrappers (which never get an id) are
      // in place and the real blocks inside keep their ids.
      this._wrapAtomicBlocks(this.wysiwyg)
      this._ensureCaretSlots()
      this._dropStaleFrameIndent(this.wysiwyg)
      if (this._mode === 'source') this.sourceArea.value = html ?? ''
      if (this._mode === 'view') this._applyViewCells(true)
      this.toc._doUpdate()
      this._initAllCodeBlocks()
      this._updateCharCount()
      if (this.options.blockIds) this._refreshBlockIds()
    })
    // 差し替え前の DOM を指していたフローター類を畳む（_restoreSnapshot と同じ理由:
    // ホストがノート切替などで同じエディタインスタンスに setContent() を呼ぶと、
    // それまで開いていたテーブルツールバー等は detach された旧テーブルを指したまま
    // 居座り、次の再配置（スクロール等）で rect が全 0 → 左上に集まって見える)
    this.popm.hide()
    this.tableManager.deactivate()
    this.tableInserter.deactivate()
    this.imageMenu.deactivate()
    this.roundboxMenu.deactivate()
    this.linkEditPopup.close()
    this.linePopupMenu.close()   // 罫線ポップアップ（差し替え前の表を指したまま残る）
    this.emojiPanel.hide()
    this.hrPanel.hide()
    this.mediaDialog?.hide?.()
    this._clearDirty()  // プログラムからの差し替えは「未保存の変更」ではない
    this._resetHistory()     // 新しい文書 — それ以前の手には undo で戻さない
    this._resyncBlockShadow() // W2: 新しい文書を shadow の基準に（load は onBlockChange を出さない）
    this._enhanceUrlCards()  // URL カードの豪華表示を後追いで取得（非ブロッキング）
    this._syncRecipeBtn()
  }

  /**
   * Get current content as an HTML string with [[...]] syntax restored.
   * @returns {string}
   */
  getContent() {
    if (this._mode === 'source') return this.sourceArea.value
    // Clone the live tree, then serialize code-block textareas to <pre><code>.
    // Canonicalize on the way OUT — this is the single point where editor DOM
    // becomes stored HTML, so it is where the spelling is pinned (<b> and
    // bold-only spans → <strong>, div paragraphs → <p>). contenteditable is
    // free to build whatever the browser prefers in the live tree; what gets
    // SAVED is the same shape the API writes. The transform is idempotent and
    // renders identically, so this never shows up as a visible edit.
    return this._serializeForExport(this.wysiwyg.cloneNode(true))
  }

  /**
   * Build/publish snapshot: getContent() minus editing-only metadata
   * (the data-bid block ids maintained by the `blockIds` option).
   * Use THIS when generating static/published HTML. Keep getContent() for
   * persistence — the stored copy needs the ids for block-level merge.
   * @returns {string}
   */
  getBuildImage() {
    return stripInternalIds(this.getContent())   // data-bid と data-cbid の両方を除去
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // BLOCK API (W1) — block 単位の読み書き。外部同期 Adapter がこれを介して
  // 文書を扱う。すべて DOM 直接操作 (execCommand 禁止) で、owned-transaction
  // (dirty observer を止めて自分で mutate → origin=local のときだけ dirty)。
  // ApplyOptions:
  //   origin: "local"(=ユーザー編集相当・dirty にする) | "remote" | "program" |
  //           "history"  （remote/program/history は dirty にしない）
  //   preserveSelection: 変更後にキャレットを可能なら復元する
  // ※ onBlockChange イベント発火 (emitEvents) と OpBatch は W2/W3 で追加。
  // ═══════════════════════════════════════════════════════════════════════════

  /** All top-level blocks as { bid, type, html } (stored form; blockIds off → bid null). */
  getBlocks() {
    return parseBlocks(this.getContent()).map((b) => ({
      bid: b.bid,
      type: this._blockType(b.html),
      html: b.html,
    }))
  }

  /** One block by id, or null. */
  getBlock(bid) {
    if (!isValidBid(bid)) return null
    return this.getBlocks().find((b) => b.bid === bid) ?? null
  }

  /** Replace a block's content, preserving its bid. Returns false if bid not found. */
  updateBlock(bid, html, opts = {}) {
    const cur = this._blockElByBid(bid)
    if (!cur) return false
    const el = this._renderBlock(html)
    if (!el) return false
    if (this.options.blockIds) el.setAttribute('data-bid', bid)   // keep identity
    this._applyBlockMutation(() => cur.replaceWith(el), opts)
    return true
  }

  /**
   * Insert a new block. Position via opts.beforeBid / opts.afterBid; neither → append.
   * @param {{bid?:string, html:string}} block
   */
  insertBlock(block, opts = {}) {
    const el = this._renderBlock(block?.html ?? '')
    if (!el) return false
    if (this.options.blockIds && isValidBid(block?.bid)) el.setAttribute('data-bid', block.bid)
    const ref = this._anchorRef(opts)
    this._applyBlockMutation(() => this.wysiwyg.insertBefore(el, ref), opts)
    return true
  }

  /** Remove a block by id. Returns false if not found. */
  deleteBlock(bid, opts = {}) {
    const el = this._blockElByBid(bid)
    if (!el) return false
    this._applyBlockMutation(() => el.remove(), opts)
    return true
  }

  /** Move a block to a new position (opts.beforeBid / opts.afterBid). */
  moveBlock(bid, opts = {}) {
    const el = this._blockElByBid(bid)
    if (!el) return false
    const ref = this._anchorRef(opts, el)
    this._applyBlockMutation(() => this.wysiwyg.insertBefore(el, ref), opts)
    return true
  }

  /** Ensure every top-level block has a unique, valid data-bid (blockIds only). */
  ensureBlockIds() {
    if (this.options.blockIds) this._refreshBlockIds()
  }

  /**
   * Apply a batch of remote ops to the document (W3 受信側). Each op is applied
   * through the same block-API DOM path (origin defaults to "remote"), so it is
   * NOT echoed back via onBlockChange and does NOT mark dirty; the shadow is
   * advanced to match. update op targeting an IME-composing or caret-parked
   * block is HELD and version-merged when the block is released (§4.5).
   *
   * @param {{ ops: Array<object>, origin?: string }} batch
   */
  applyOps(batch, opts = {}) {
    const ops = batch?.ops ?? []
    if (ops.length === 0) return
    // 受信側の適用 origin は常に "remote" 系（呼び出し側の opts でのみ上書き可）。
    // ⚠ batch.origin は使わない — それは【送信側にとっての】分類（W2 の emit は
    // origin:"local"）であり、受け手がそれを信じると「相手のローカル編集」を
    // 自分のローカル編集として dirty 点灯＋再 emit（エコー）してしまう。
    // クライアント申告値を信頼しない原則（§11.5.1）の editor 版。
    const origin = opts.origin === 'local' ? 'remote' : (opts.origin ?? 'remote')
    for (const op of ops) {
      if (op.op === 'update' && this._isBlockHeld(op.bid)) {
        this._holdRemoteUpdate(op)          // IME 変換中 / キャレット載車 → 確定時マージへ
        continue
      }
      this._applyOneOp(op, origin)
    }
  }

  /** Apply a single remote op immediately (no hold). */
  _applyOneOp(op, origin) {
    const opts = { origin }
    if (op.op === 'update') this.updateBlock(op.bid, op.html, opts)
    else if (op.op === 'insert') this.insertBlock({ bid: op.bid, html: op.html }, this._anchorOpts(op, opts))
    else if (op.op === 'delete') this.deleteBlock(op.bid, opts)
    else if (op.op === 'move') this.moveBlock(op.bid, this._anchorOpts(op, opts))
  }

  /** Convert an op's afterBid (null = front) into insert/move anchor options. */
  _anchorOpts(op, base) {
    if (op.afterBid == null) {
      const first = this.wysiwyg.firstElementChild
      const firstBid = first?.getAttribute('data-bid')
      return firstBid ? { ...base, beforeBid: firstBid } : { ...base }  // no blocks → append == front
    }
    return { ...base, afterBid: op.afterBid }
  }

  /** A block is "held" when it is being composed (IME) or holds the local caret. */
  _isBlockHeld(bid) {
    if (!isValidBid(bid)) return false
    if (this._composingBid === bid) return true
    return this._caretBid() === bid
  }

  /** bid of the top-level block containing the collapsed local caret, or null. */
  _caretBid() {
    const sel = typeof window !== 'undefined' ? window.getSelection?.() : null
    if (!sel || !sel.rangeCount) return null
    let node = sel.getRangeAt(0).startContainer
    while (node && node !== this.wysiwyg) {
      if (node.parentElement === this.wysiwyg && node.getAttribute) {
        return node.getAttribute('data-bid')
      }
      node = node.parentElement
    }
    return null
  }

  /** Queue a remote update for a held block; release + merge later. */
  _holdRemoteUpdate(op) {
    this._heldOps = this._heldOps || new Map()
    this._heldOps.set(op.bid, op)           // last remote wins as the merge input
    clearTimeout(this._holdTimer)
    this._holdTimer = setTimeout(() => this._releaseHeldBlocks('idle'), HIST_DEBOUNCE_MS)
  }

  /**
   * Release held remote updates whose block is no longer composing / caret-parked,
   * version-merging local vs remote against the shadow base. `reason` is for logs.
   */
  _releaseHeldBlocks(_reason) {
    if (!this._heldOps || this._heldOps.size === 0) return
    for (const [bid, op] of [...this._heldOps]) {
      if (this._composingBid === bid) continue           // まだ変換中 → 保留継続
      // 'caret'(selectionchange) 由来のときだけ「まだキャレットが載っている block」は
      // 保留継続。'compositionend'(変換確定) と 'idle'(400ms 無操作) はキャレット位置に
      // 関わらず確定マージする（§4.5.3/§4.5.4 の 3 トリガ）。
      if (_reason === 'caret' && this._caretBid() === bid) continue
      this._heldOps.delete(bid)
      const base = this._blockShadow?.get(bid) ?? null
      const localBlk = this.getBlock(bid)
      const local = localBlk ? localBlk.html : null
      if (local == null) { this._applyOneOp(op, 'remote'); continue }  // block 消えている → 素直に適用
      const { html, conflict } = mergeBlock(base ?? local, local, op.html)
      this.updateBlock(bid, html, { origin: 'remote' })
      if (conflict) this._notifyBlockConflict(bid, conflict)
    }
  }

  /** Placeholder for §4.8 通知 (W5 で notify() 実装時に接続)。今は onBlockChange で分岐を知らせる。 */
  _notifyBlockConflict(bid, conflict) {
    if (typeof this.options.onBlockDiverged === 'function') {
      this.options.onBlockDiverged(bid, conflict)
    }
  }

  // ── block API internals ──────────────────────────────────────────────────

  /** First tag name of a stored block html (lowercased), or 'text'. */
  _blockType(html) {
    const m = String(html).match(/^\s*<([a-zA-Z][a-zA-Z0-9-]*)/)
    return m ? m[1].toLowerCase() : 'text'
  }

  /** Top-level block element carrying data-bid=bid, or null. */
  _blockElByBid(bid) {
    if (!isValidBid(bid)) return null
    for (const el of this.wysiwyg.children) {
      if (el.getAttribute('data-bid') === bid) return el
    }
    return null
  }

  /** Render a stored-form block html (with [[...]] tokens) into a DOM element. */
  _renderBlock(storedHtml) {
    const tmp = document.createElement('div')
    // updateBlock / applyOps（他の端末・AI からの書き込み）も外から来る HTML。
    // ⚠ ここは R0 の守りだけ。形への写しはブロックを 2 つ以上に割ることがあり、
    //   firstElementChild だけ取ると残りの文字が消える。形は保存（getContent）で揃う。
    tmp.innerHTML = renderSpecialLinks(sanitizeContentHtml(storedHtml ?? ''), this.options.urlResolver, this._supportedKinds)
    return tmp.firstElementChild
  }

  /** Resolve the insertBefore reference node from beforeBid/afterBid (null = append). */
  _anchorRef({ beforeBid, afterBid } = {}, moving = null) {
    if (beforeBid) {
      const b = this._blockElByBid(beforeBid)
      if (b && b !== moving) return b
    }
    if (afterBid) {
      const a = this._blockElByBid(afterBid)
      if (a && a !== moving) return a.nextSibling
    }
    return null
  }

  /**
   * Run a DOM-mutating block op as an owned transaction: suspend the dirty
   * observer (so our own mutation is not mis-read as a user edit — the
   * MutationObserver is microtask-delivered, so a flag would not suffice),
   * refresh derived state, then mark dirty ONLY when origin is "local".
   */
  _applyBlockMutation(mutate, { origin = 'program', preserveSelection = false } = {}) {
    // 非 local の適用は shadow を現在 DOM へ再同期する（下）。その前に、未送信の
    // ローカル差分（400ms debounce 待ちの emit）を先に発火して送り出す。これを
    // しないと再同期が pending 差分を丸ごと飲み込み、ローカル編集が無音で
    // 未送信のまま消える（OT クライアントの「サーバー op 適用前に送信バッファを
    // 掃く」規律と同じ）。
    if (origin !== 'local') this._emitBlockChanges('local')
    const sel = typeof window !== 'undefined' ? window.getSelection?.() : null
    let saved = null
    if (preserveSelection && sel && sel.rangeCount) {
      const r = sel.getRangeAt(0)
      saved = { sc: r.startContainer, so: r.startOffset, ec: r.endContainer, eo: r.endOffset }
    }
    this._suspendDirty(() => {
      mutate()
      this._ensureCaretSlots()
      this.toc._doUpdate()
      this._initAllCodeBlocks()
      this._updateCharCount()
      if (this.options.blockIds) this._refreshBlockIds()
    })
    if (saved && saved.sc.isConnected && saved.ec.isConnected) {
      try { sel.setBaseAndExtent(saved.sc, saved.so, saved.ec, saved.eo) } catch { /* selection gone */ }
    }
    if (origin === 'local') {
      this._markDirty()
      this._scheduleBlockEmit()          // ユーザー編集相当 → onBlockChange に載せる
    } else {
      this._resyncBlockShadow()          // remote/program/history はプログラム由来 → 通知せず shadow だけ更新
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // BLOCK IDS (opt-in via the `blockIds` option)
  //
  // Maintains a stable `data-bid` (UUID) on each top-level block of the wysiwyg
  // so an external sync layer can do per-block 3-way merge.
  // A MutationObserver converges every block-creation path (Enter split, paste,
  // drag) into "a block node was added" → it gets an id. characterData is not
  // observed, so ids stay stable while typing inside a block.
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Pin the two contenteditable defaults that decide what execCommand emits.
   * Both are per-document and browser-dependent; leaving them unset is why the
   * saved corpus ended up with <div> paragraphs, <div><br></div> blank lines and
   * bold written three different ways.
   *
   *   defaultParagraphSeparator — Chrome defaults to "div", so every Enter made
   *     a <div> while the API wrote <p>. Pinned to "p".
   *   styleWithCSS — when true, execCommand('bold') emits
   *     <span style="font-weight:…"> instead of a tag. Pinned to false so
   *     emphasis stays a real element; getContent() then spells it <strong>.
   *
   * Wrapped in try/catch: both are no-ops in non-browser test environments.
   */
  _pinExecCommandDefaults() {
    try { document.execCommand('defaultParagraphSeparator', false, 'p') } catch { /* jsdom */ }
    try { document.execCommand('styleWithCSS', false, false) } catch { /* jsdom */ }
  }

  /** Generate a block id. Uses crypto.randomUUID when available. */
  _uuid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
    return 'b-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
  }

  /** Start maintaining block ids (called from the constructor when enabled). */
  _initBlockIds() {
    this._ensureBlockIds()
    this._blockIdObserver = new MutationObserver((records) => {
      for (const r of records) {
        const topLevel = r.target === this.wysiwyg
        for (const n of r.addedNodes) {
          if (n.nodeType !== Node.ELEMENT_NODE) continue
          // Top level → a real block: give it an id (minting one if missing).
          // Deeper → content landing INSIDE a block: never mint (that would tag
          // every span/b), but DO re-issue an id that is already taken, so a
          // nested paste cannot leave two blocks sharing one bid.
          if (topLevel) this._tagBlock(n, true)
          else this._dedupeNestedBids(n)
        }
      }
    })
    // subtree is required: paste/drag frequently inserts INSIDE an existing
    // block, and a childList-only observation never sees those nodes — that is
    // how duplicated data-bid used to survive. characterData stays unobserved
    // so ids remain stable while typing.
    this._blockIdObserver.observe(this.wysiwyg, { childList: true, subtree: true })
  }

  /**
   * 段落に包まれずに本文の直下へ入った、いま打っている行を段落にする（blockIds のときだけ）。
   *
   * 空の本文へキーボードで入って（題の欄から Tab など）打つと、1 行目は <p> ではなく裸の文字になる。
   * 裸の文字には data-bid が付かないので、開いた端末ごとに別の ID が振られ、同時に直した 1 行目が
   * 「別の段落」として 2 つに増えていた（2026-12-29）。
   * 変換の途中では触らない（文字を動かすと変換が切れる）。隣が行内の要素・文字なら 1 行の途中なので触らない。
   */
  _wrapLooseLine() {
    if (!this.options.blockIds || this._composing) return
    const sel = window.getSelection()
    const text = sel?.rangeCount ? sel.anchorNode : null
    if (text?.nodeType !== Node.TEXT_NODE || text.parentNode !== this.wysiwyg || !text.data.trim()) return
    const isBlock = (n) => !n || (n.nodeType === Node.ELEMENT_NODE &&
      /^(P|DIV|H[1-6]|UL|OL|TABLE|FIGURE|BLOCKQUOTE|PRE|HR|SECTION|DETAILS)$/.test(n.tagName))
    const next = text.nextSibling
    const trailingBr = next?.nodeName === 'BR' && isBlock(next.nextSibling) ? next : null   // Chrome が行末に置く支え
    if (!isBlock(text.previousSibling) || !(trailingBr || isBlock(next))) return
    const offset = sel.anchorOffset
    const p = document.createElement('p')
    text.before(p)
    p.appendChild(text)
    trailingBr?.remove()
    this._tagBlock(p, true)
    sel.collapse(text, Math.min(offset, text.length))
  }

  /** Ensure every top-level block carries a unique data-bid. */
  _ensureBlockIds() {
    for (const el of this.wysiwyg.children) this._tagBlock(el)
    // Content loaded from storage can already contain nested, duplicated ids
    // (written before the paste fix); converge them on load too.
    this._dedupeNestedBids(this.wysiwyg)
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ATOMIC-BLOCK WRAPPING
  // ───────────────────────────────────────────────────────────────────────────
  // A URL card / media-fallback card renders as an INLINE <a contenteditable=
  // "false">. When such a card sits at the top level (a "出典" list, cards on
  // their own lines) the browser has no editable position beside it: the caret
  // can't land to its right, arrow keys skip it, and Backspace on an adjacent
  // blank line eats the card. The published page never has this problem (no
  // caret), so the STORED form stays token-based and untouched — the fix lives
  // only in the live editor DOM: each top-level inline card and each bare
  // top-level <br> is wrapped in a margin-less <div data-kuro-block> so it
  // becomes a real block box. getContent() strips the wrappers again, so save /
  // publish / normalize are all unchanged (see _unwrapAtomicBlocks).
  // Media (<figure>), callouts, code and roundboxes are already block elements
  // and are left alone; the card chip [[[…]]] is intentionally inline.
  // ═══════════════════════════════════════════════════════════════════════════

  /** Selector for the inline cards that must be boxed at the top level. */
  static get ATOMIC_CARD_SEL() { return 'a.kuro-url-card, a.kuro-media-fallback-card' }

  /** Top-level blocks whose boundary is not a reliable native caret position. */
  static get CARET_BARRIER_SEL() {
    return [
      'hr', 'table', 'figure', 'blockquote', 'pre',
      '.kuro-callout', '.kuro-roundbox', '.kuro-code-wrap',
      '[contenteditable="false"]',
    ].join(',')
  }

  _isCaretBarrier(el) {
    return !!el?.matches?.(KuroEditor.CARET_BARRIER_SEL) &&
      !el.hasAttribute('data-kuro-caret-slot')
  }

  _isEmptyCaretSlot(el) {
    if (!el?.hasAttribute?.('data-kuro-caret-slot')) return false
    if (el.textContent.trim() !== '') return false
    return !el.querySelector('img, video, audio, iframe, table, hr, textarea')
  }

  _newCaretSlot() {
    const p = document.createElement('p')
    p.setAttribute('data-kuro-caret-slot', '')
    p.appendChild(document.createElement('br'))
    return p
  }

  /**
   * Keep an editable landing point after a terminal caret barrier and between
   * adjacent barriers. Slots are live-editor UI and are stripped on export.
   */
  _ensureCaretSlots() {
    const root = this.wysiwyg
    if (!root) return
    const sel = typeof window !== 'undefined' ? window.getSelection?.() : null

    // Remove obsolete empty slots. Never delete the active one out from under
    // the IME/caret; promote it to an authored paragraph instead.
    for (const slot of [...root.children].filter((el) => el.hasAttribute('data-kuro-caret-slot'))) {
      const prev = slot.previousElementSibling
      const next = slot.nextElementSibling
      const required = this._isCaretBarrier(prev) && (!next || this._isCaretBarrier(next))
      if (required || !this._isEmptyCaretSlot(slot)) continue
      const active = !!sel?.rangeCount && slot.contains(sel.anchorNode)
      if (active) this._promoteCaretSlot(slot)
      else slot.remove()
    }

    for (const block of [...root.children]) {
      if (!this._isCaretBarrier(block)) continue
      const next = block.nextElementSibling
      if (!next || this._isCaretBarrier(next)) block.after(this._newCaretSlot())
    }
  }

  /** Remove unused editing-only slots from a detached export clone. */
  _stripCaretSlots(root) {
    for (const slot of [...root.querySelectorAll('[data-kuro-caret-slot]')]) {
      if (this._isEmptyCaretSlot(slot)) slot.remove()
      else slot.removeAttribute('data-kuro-caret-slot')
    }
  }

  _promoteCaretSlot(slot) {
    if (!slot?.hasAttribute?.('data-kuro-caret-slot')) return slot
    slot.removeAttribute('data-kuro-caret-slot')
    if (this.options.blockIds) this._tagBlock(slot, true)
    return slot
  }

  /** 枠と枠の間の着地点（場所を取らず見えない。editor-core.css）。 */
  _isHiddenCaretSlot(el) {
    return !!el?.hasAttribute?.('data-kuro-caret-slot') &&
      el.parentElement === this.wysiwyg && !!el.nextElementSibling
  }

  /**
   * キャレットが見えない着地点に入ったら、本物の段落にして見せる。
   * 見えないままだとキャレットも打った字の行き先も分からない。
   * 昇格した空行は普通の段落なので Backspace で消せ、消せば見えない着地点に戻る。
   */
  _promoteHiddenCaretSlotAtSelection() {
    const sel = window.getSelection()
    if (!sel?.rangeCount || !sel.isCollapsed) return null
    let el = sel.anchorNode
    if (el?.nodeType === Node.TEXT_NODE) el = el.parentElement
    const slot = el?.closest?.('[data-kuro-caret-slot]')
    return this._isHiddenCaretSlot(slot) ? this._promoteCaretSlot(slot) : null
  }

  _promoteCaretSlotAtSelection() {
    const sel = window.getSelection()
    if (!sel?.rangeCount) return null
    let el = sel.anchorNode
    if (el?.nodeType === Node.TEXT_NODE) el = el.parentElement
    const slot = el?.closest?.('[data-kuro-caret-slot]')
    return slot && this.wysiwyg.contains(slot) ? this._promoteCaretSlot(slot) : null
  }

  _placeCaretIn(el) {
    if (!el) return false
    this.wysiwyg.focus()
    const sel = window.getSelection()
    try {
      sel.setBaseAndExtent(el, 0, el, 0)
      this._savedRange = sel.getRangeAt(0).cloneRange()
      el.scrollIntoView?.({ block: 'nearest' })
      return true
    } catch {
      return false
    }
  }

  /** ArrowDown at the textual end of a frame moves to its following paragraph. */
  _handleCaretBarrierExit(e) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false
    const sel = window.getSelection()
    if (!sel?.rangeCount || !sel.isCollapsed) return false
    const range = sel.getRangeAt(0)
    let block = range.startContainer
    if (block.nodeType === Node.TEXT_NODE) block = block.parentElement
    while (block && block.parentElement !== this.wysiwyg) block = block.parentElement
    if (!this._isCaretBarrier(block) || !this._caretAtBlockEdge(block, range, 'end')) return false
    this._ensureCaretSlots()
    const landing = block.nextElementSibling
    if (!landing || this._isCaretBarrier(landing)) return false
    e.preventDefault()
    return this._placeCaretIn(
      this._isHiddenCaretSlot(landing) ? this._promoteCaretSlot(landing) : landing)
  }

  /** 段落・見出し・リストの先頭か末尾へキャレットを置く（リストは最初か最後の項目）。 */
  _placeCaretAtLineEdge(el, edge) {
    const items = el.matches('ul, ol') ? el.querySelectorAll('li') : []
    const line = (edge === 'end' ? items[items.length - 1] : items[0]) ?? el
    if (!this._placeCaretIn(line)) return false
    if (edge === 'end') {
      const sel = window.getSelection()
      sel.selectAllChildren(line)
      sel.collapseToEnd()
      this._savedRange = sel.getRangeAt(0).cloneRange()
    }
    return true
  }

  /** 文字も画像も無い段落・空行か（末尾を押したとき、もう 1 行足さずにここへ入る）。 */
  _isBlankLine(el) {
    if (!el?.matches?.('p, div[data-kuro-block=""]')) return false
    return el.textContent.trim() === '' && [...el.children].every((c) => c.tagName === 'BR')
  }

  /**
   * 本文の余白を押したとき、そこに段落が要るなら作ってキャレットを置く。
   *
   * 作るのは【そこに行を作るほかの方法が無い所】と【本文の末尾より下】だけ（2026-12-28 利用者
   * 「カーソルを移動させるだけで、改行が増えます」「末尾だけは足してください」）。
   *   - 枠（表・コールアウト・画像・URL カードなど）と枠の間・先頭の枠の上 … 作る（隣に Enter を押せる行が無い）
   *   - 末尾より下 … 作る。末尾がもう空行なら、足さずにそこへ入る（押すたびに増えない）
   *   - それ以外（隣に普通の行がある隙間）… 作らない。隣の行へ入る
   * @returns {boolean} こちらでキャレットを置いたか（false ならブラウザに任せる）
   */
  _insertParagraphAtBlankPoint(clientY) {
    const blocks = [...this.wysiwyg.children].filter((el) => !el.hasAttribute('data-kuro-caret-slot'))
    const rects = blocks.map((el) => el.getBoundingClientRect())
    const last = blocks.length - 1
    let ref = null   // この前に入れる（null は末尾）
    if (blocks.length && clientY <= rects[last].bottom) {
      const i = clientY < rects[0].top ? 0
        : rects.findIndex((r, n) => n > 0 && clientY >= rects[n - 1].bottom && clientY <= r.top)
      if (i < 0) return false
      const next = blocks[i], prev = blocks[i - 1]
      // URL カードの包みも、横で Enter を押しても行を作れない（字がカードの段落に混ざる）ので枠と同じ
      const isLine = (el) => !this._isCaretBarrier(el) &&
        !(el.getAttribute('data-kuro-block') === '' && el.querySelector(KuroEditor.ATOMIC_CARD_SEL))
      const nextLine = isLine(next), prevLine = !!prev && isLine(prev)
      if (nextLine && (prevLine || !prev)) return false
      // 片側だけが枠の隙間は、ブラウザに任せると本文の直下（どの行でもない所）に入り、打った字が
      // 行の外へ落ちる。行の側の端へ置く。
      if (prevLine) return this._placeCaretAtLineEdge(prev, 'end')
      if (nextLine) return this._placeCaretAtLineEdge(next, 'start')
      ref = next
    } else if (this._isBlankLine(blocks[last])) {
      return this._placeCaretIn(blocks[last])
    }

    // Reuse a slot already occupying the chosen gap/tail; the explicit tap
    // turns it into authored content even before text is entered.
    const before = ref ? ref.previousElementSibling : this.wysiwyg.lastElementChild
    if (before?.hasAttribute('data-kuro-caret-slot')) {
      return this._placeCaretIn(this._promoteCaretSlot(before))
    }

    const p = document.createElement('p')
    p.appendChild(document.createElement('br'))
    this.wysiwyg.insertBefore(p, ref)
    if (this.options.blockIds) this._tagBlock(p, true)
    return this._placeCaretIn(p)
  }

  /** Wrap top-level inline cards and bare <br>s in <div data-kuro-block>. */
  _wrapAtomicBlocks(root) {
    const sel = KuroEditor.ATOMIC_CARD_SEL
    let node = root.firstChild
    while (node) {
      const next = node.nextSibling
      if (
        node.nodeType === Node.ELEMENT_NODE &&
        !node.hasAttribute('data-kuro-block') &&
        (node.tagName === 'BR' || node.matches?.(sel))
      ) {
        const box = document.createElement('div')
        box.setAttribute('data-kuro-block', '')
        root.insertBefore(box, node)
        box.appendChild(node)
      }
      node = next
    }
  }

  /**
   * Remove the presentational wrappers from a DETACHED clone (getContent path),
   * restoring the exact top-level shape the storage/normalize layers expect.
   * A wrapper never carries a data-bid (see _tagBlock), so nothing is lost.
   */
  _unwrapAtomicBlocks(root) {
    // ⚠ セレクタは【値が空の data-kuro-block】に限ること。`data-kuro-block` は
    //   ブロック種別を名乗る属性でもあり（RecipeCard = "recipe-card"）、
    //   `div[data-kuro-block]` で拾うと RecipeCard を「包み」と誤認して
    //   剥がしてしまう＝保存のたびにレシピが消える。包みは値を持たない。
    for (const box of [...root.querySelectorAll('div[data-kuro-block=""]')]) {
      box.replaceWith(...box.childNodes)
    }
  }

  /**
   * Re-issue any data-bid on/under `node` that is malformed or already used by
   * another element. Only touches elements that ALREADY carry an id — nested
   * nodes are never given one.
   * @param {Element} node
   */
  _dedupeNestedBids(node) {
    const carriers = []
    if (node.nodeType === Node.ELEMENT_NODE && node.hasAttribute('data-bid')) carriers.push(node)
    if (node.querySelectorAll) carriers.push(...node.querySelectorAll('[data-bid]'))
    if (!carriers.length) return
    const all = [...this.wysiwyg.querySelectorAll('[data-bid]')]
    for (const el of carriers) {
      const id = el.getAttribute('data-bid')
      if (!isValidBid(id)) { el.setAttribute('data-bid', this._uuid()); continue }
      // Re-read the attribute on every pass so ids re-issued in this same loop
      // are accounted for.
      if (all.filter((e) => e.getAttribute('data-bid') === id).length > 1) {
        el.setAttribute('data-bid', this._uuid())
      }
    }
  }

  /** 表のボタンのホバー表示の設定（端末ごと。既定は入＝近づいたときだけ出す）。 */
  _readTableHoverButtons() {
    try { return window.localStorage.getItem(TABLE_HOVER_KEY) !== '0' } catch { return true }
  }

  /** 表のボタンのホバー表示を入り切りする（表のメニューのボタンから）。 */
  _setTableHoverButtons(on, { save = true } = {}) {
    this.tableInserter.setHoverMode(on)
    this.tableManager._syncHoverBtn(on)
    if (save) {
      try { window.localStorage.setItem(TABLE_HOVER_KEY, on ? '1' : '0') } catch {}
    }
  }

  /**
   * Assign an id to a block, or re-issue on a duplicate.
   * @param {Element} el
   * @param {boolean} isNew - true when `el` is a just-added node (observer path):
   *   the newly added/pasted/cloned block is the duplicate that gets a fresh id,
   *   so the pre-existing block keeps its id regardless of document position.
   */
  _tagBlock(el, isNew = false) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return
    if (el.hasAttribute('data-kuro-caret-slot')) return
    // Atomic-block wrappers (<div data-kuro-block="">) are presentational: they
    // only exist in the live DOM to give a top-level card / blank line a block box
    // so the caret can sit around it, and getContent() strips them. They must never
    // get a data-bid (they are not persisted, and the block inside keeps its own).
    // ⚠ 判定は【値が空】であること。`data-kuro-block` はブロック種別を名乗る属性
    //   でもあり（RecipeCard = "recipe-card"）、そちらは保存される実体のブロック
    //   なので **id を付けなければならない**（付けないとブロック単位マージの対象
    //   から外れ、同期のたびに丸ごと差し替えになる）。
    if (el.getAttribute('data-kuro-block') === '') return
    const id = el.getAttribute('data-bid')
    // Missing OR malformed id → mint a fresh, safe one. External / pasted / MCP
    // content can carry a data-bid with quotes or brackets that would break a
    // selector and the sync wire format; canonicalize at this trusted tagging
    // boundary rather than trusting the incoming string (F0-5).
    if (!isValidBid(id)) { el.setAttribute('data-bid', this._uuid()); return }
    // No string interpolation into a selector: enumerate tagged blocks and
    // compare the attribute in JS (id is validated, but this also avoids the
    // O(selector-parse) cost and any future non-UUID id class).
    const same = [...this.wysiwyg.querySelectorAll('[data-bid]')]
      .filter((e) => e.getAttribute('data-bid') === id)
    if (same.length <= 1) return
    if (isNew) {
      // Paste/split: the just-added node is the duplicate → re-issue it.
      el.setAttribute('data-bid', this._uuid())
    } else {
      // Bulk/load: keep the first occurrence, re-issue the rest.
      for (let i = 1; i < same.length; i++) same[i].setAttribute('data-bid', this._uuid())
    }
  }

  /** Re-tag after a bulk content replace (setContent), avoiding observer churn. */
  _refreshBlockIds() {
    this._blockIdObserver?.disconnect()
    this._ensureBlockIds()
    this._blockIdObserver?.observe(this.wysiwyg, { childList: true })
  }

  /**
   * Switch edit mode.
   * @param {'wysiwyg'|'view'|'source'} mode
   */
  setMode(mode)  { this._setMode(mode) }

  /** 上の帯を出す・畳む(toolbarUi)。 */
  setToolbar(on) { this.root.classList.toggle('kuro-editor--no-toolbar', !on) }

  /** @returns {boolean} 上の帯が出ているか。 */
  isToolbarVisible() { return !this.root.classList.contains('kuro-editor--no-toolbar') }

  /** @returns {'wysiwyg'|'view'|'source'} */
  getMode()      { return this._mode }

  /** Read the persisted auto-save preference. Defaults to ON (true) when unset. */
  _readAutoSavePref() {
    try {
      return window.localStorage.getItem('kuro-editor-autosave') !== '0'
    } catch {
      return true  // private mode / storage disabled → keep the default
    }
  }

  /** Persist the auto-save preference ('1' = on, '0' = off). */
  _writeAutoSavePref(on) {
    try {
      window.localStorage.setItem('kuro-editor-autosave', on ? '1' : '0')
    } catch {
      /* storage unavailable — preference simply won't survive reloads */
    }
  }

  /** Read the persisted canvas-theme preference. Defaults to 通常 (false) when unset. */
  _readCanvasDarkPref() {
    try {
      return window.localStorage.getItem('kuro-editor-canvas-dark') === '1'
    } catch {
      return false  // private mode / storage disabled → keep the default (通常)
    }
  }

  /** Persist the canvas-theme preference ('1' = dark, '0' = 通常). */
  _writeCanvasDarkPref(on) {
    // options.canvasDark 指定時はホスト管理モード: localStorage に書き込まず、
    // 素の（未指定の）エディタが使う共有設定を汚さない。
    if (this.options.canvasDark != null) return
    try {
      window.localStorage.setItem('kuro-editor-canvas-dark', on ? '1' : '0')
    } catch {
      /* storage unavailable — preference simply won't survive reloads */
    }
  }

  /**
   * Switch the editing-canvas color mode.
   * @param {boolean} dark true = ダーク / false = 通常（公開ページ相当）
   */
  setCanvasDark(dark) {
    this.root.classList.toggle('kuro-editor--canvas-dark', !!dark)
    if (this.tabCanvasDarkCheck) this.tabCanvasDarkCheck.checked = !!dark
    this._writeCanvasDarkPref(!!dark)
    this._applyCanvasColors()
    this._applyChapterFrame()
  }

  /** @returns {boolean} whether the editing canvas is in dark mode. */
  isCanvasDark() { return this.root.classList.contains('kuro-editor--canvas-dark') }

  /**
   * 章(見出し 1)を囲む縁を替える。形は options.chapterFrame と同じ。null で通常の表示に戻す。
   * 見た目だけで、本文・未保存の印・元に戻す履歴には触れない。
   */
  setChapterFrame(frame) {
    this.options.chapterFrame = frame || null
    this._applyChapterFrame()
  }

  _applyChapterFrame() {
    applyChapterFrame(this.root, this.options.chapterFrame, this.isCanvasDark())
  }

  /**
   * Set the 通常モード canvas palette (the host site's real colors) at runtime.
   * Same shape as options.canvasColors; pass null/{} to return to defaults.
   */
  setCanvasColors(colors) {
    this.options.canvasColors = colors || null
    this._applyCanvasColors()
  }

  /**
   * Set the ダークモード canvas palette at runtime.
   * Same shape as options.canvasDarkColors; pass null/{} to return to defaults.
   */
  setCanvasDarkColors(colors) {
    this.options.canvasDarkColors = colors || null
    this._applyCanvasColors()
  }

  /**
   * Reflect the host canvas palette for the CURRENT mode (canvasColors in 通常,
   * canvasDarkColors in ダーク) as inline CSS variables on the editor root.
   * Only one set may be inlined at a time: an inline custom property would beat
   * the `.kuro-editor--canvas-dark` class values too (inline style wins on the
   * same element regardless of selector specificity), so on every mode switch
   * the other set's overrides are REMOVED and unset keys fall back to the
   * stylesheet palette of the active mode.
   */
  _applyCanvasColors() {
    const VARS = {
      bg: '--kuro-canvas-bg',
      text: '--kuro-canvas-text',
      caret: '--kuro-canvas-caret',
      placeholder: '--kuro-canvas-placeholder',
      cellFocusBg: '--kuro-canvas-cellfocus-bg',
      dragOverBg: '--kuro-canvas-dragover-bg',
    }
    const dark = this.isCanvasDark()
    const colors = (dark ? this.options.canvasDarkColors : this.options.canvasColors) || {}
    for (const [key, cssVar] of Object.entries(VARS)) {
      const value = colors[key]
      if (typeof value === 'string' && value) {
        this.root.style.setProperty(cssVar, value)
      } else {
        this.root.style.removeProperty(cssVar)
      }
    }
  }

  /** Start periodic auto-save (default interval 30 s, overridable via options). */
  _startAutoSave() {
    // saveUi: false = ホストが保存を管理する。チェックボックスも非表示で
    // ユーザーが止められないため、内蔵タイマーは一切起動しない。
    if (!this.options.saveUi) return
    this._stopAutoSave()  // clear any existing timer
    const ms = this.options.autoSaveInterval ?? 30_000
    this._autoSaveTimer = setInterval(() => {
      if (!this._dirty) return  // 変更が無ければ保存の必要なし
      this.options.onSave?.(this.getContent())
      this._clearDirty()
    }, ms)
  }

  _stopAutoSave() {
    if (this._autoSaveTimer) {
      clearInterval(this._autoSaveTimer)
      this._autoSaveTimer = null
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // DIRTY TRACKING (保存ボタンの活性制御)
  //
  // 未保存の変更が無い間は保存ボタンを disabled(暗色)にする。
  // 変更検知は 2 系統:
  //   - MutationObserver … ポップアップ経由の書式適用・テーブル操作など
  //     input イベントを発火しない DOM 直接操作も漏らさず拾う
  //   - input イベント   … コードブロック <textarea> の value 変更(DOM に
  //     映らない)と、ソースモードの sourceArea 編集
  // ToC の見出し id 付与・blockIds の data-bid・選択ハイライト等の
  // 「編集ではない自動変異」は _isContentMutation でフィルタする。
  // 誤判定は「押せるのに変更なし」側に倒す(押せないのが一番困るため)。
  // ═══════════════════════════════════════════════════════════════════════════

  _initDirtyTracking() {
    this._dirty = false
    this._updateSaveButtons()
    // 同じ MutationObserver が dirty 検知と undo 履歴の両方を駆動する。
    // ポップアップ経由の書式適用・テーブル操作・リンク削除など input を
    // 発火しない DOM 直接操作も、ここを通れば必ず履歴に載る。
    this._dirtyObserver = new MutationObserver((records) => {
      if (!records.some((r) => this._isContentMutation(r))) return
      this._ensureCaretSlots()
      this._markDirty()         // 既に dirty なら no-op
      this._onContentChangedForHistory()
      this._scheduleBlockEmit() // W2: block 変更を onBlockChange へ（設定時のみ）
    })
    this._observeDirty()
  }

  _observeDirty() {
    this._dirtyObserver?.observe(this.wysiwyg, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeOldValue: true,
    })
  }

  /** setContent やモード切替など「編集ではない書き換え」を検知させずに実行する。 */
  _suspendDirty(fn) {
    if (!this._dirtyObserver) { fn(); return }
    this._dirtyObserver.disconnect()
    try { fn() } finally { this._observeDirty() }
  }

  /** 編集由来の変異か。自動付与される属性・UI ハイライトの class は除外。 */
  _isContentMutation(r) {
    if (r.type === 'childList') {
      const changed = [...r.addedNodes, ...r.removedNodes]
      if (changed.length && changed.every((n) =>
        n.nodeType === Node.ELEMENT_NODE && n.hasAttribute?.('data-kuro-caret-slot'))) return false
      return true
    }
    if (r.type !== 'attributes') return true
    if (r.target === this.wysiwyg) return false  // kuro-drag-over 等ルート自身の属性
    const a = r.attributeName
    if (a === 'id' || a === 'data-bid') return false  // ToC / blockIds の自動付与
    if (a === 'class') {
      // 選択ハイライト等の UI クラスだけの付け外しは編集ではない
      const UI = /\bkuro-media-wrap--selected\b|\bkuro-code-wrap--dragging\b/g
      const norm = (v) => (v || '').replace(UI, '').split(/\s+/).filter(Boolean).sort().join(' ')
      return norm(r.oldValue) !== norm(r.target.getAttribute('class'))
    }
    return true
  }

  _markDirty() {
    if (this._dirty) return
    this._dirty = true
    this._updateSaveButtons()
    // ホスト（KuroCMS 等）に「未保存の変更あり」を通知。装飾のみの編集は
    // input イベントを発火しないため、ホストが独自に input を監視するだけ
    // では取りこぼす — この通知が唯一の完全なシグナル。
    this.options.onDirty?.()
  }

  _clearDirty() {
    // 配信待ちの(保存前の編集由来)レコードを破棄してから消灯する
    this._dirtyObserver?.takeRecords()
    this._dirty = false
    this._updateSaveButtons()
  }

  _updateSaveButtons() {
    const clean = !this._dirty
    for (const btn of [this.saveBtn, this.tabSaveBtn]) {
      if (!btn) continue
      btn.disabled = clean
      btn.title = clean ? tr('kuroEditor.text5') : ''
    }
  }

  /** 未保存の変更があるか(slotted モードでホスト側の保存 UI からも使える)。 */
  isDirty() { return !!this._dirty }

  // ═══════════════════════════════════════════════════════════════════════════
  // BLOCK EVENTS (W2) — onBlockChange。dirty 検知と同じ MutationObserver + input
  // 経路にぶら下がる「事後リコンサイラ」: shadow(bid→html) と現在の getBlocks() を
  // diffBlocks で突き合わせ、update/insert/delete/move を 1 つの OpBatch にまとめて
  // 通知する。⚠ onBlockChange 未指定なら一切走らない（現行挙動と完全同一）。
  // dirty/undo のコードパス・タイミングは変えない（この層は分配後の追加購読者）。
  // ═══════════════════════════════════════════════════════════════════════════

  /** true when block-event emission is active (host opted in AND blockIds on). */
  _blockEventsOn() {
    return typeof this.options.onBlockChange === 'function' && this.options.blockIds
  }

  /**
   * Reset the shadow baseline to the current document (no emit). Cancels a
   * pending emit. Maintained whenever blockIds is on — it is the merge base for
   * W3 (applyOps confirm-time merge), not only the W2 diff base — so it must not
   * depend on onBlockChange being set. Advances on setContent and remote apply
   * (= the "last synced" value); a LOCAL edit does NOT advance it (that is the
   * uncommitted local change the merge compares against).
   */
  _resyncBlockShadow() {
    if (!this.options.blockIds) return
    clearTimeout(this._blockEmitTimer)
    this._blockEmitTimer = null
    this._blockShadow = new Map(
      this.getBlocks().filter((b) => b.bid != null).map((b) => [b.bid, b.html]),
    )
  }

  /** Debounced (400ms, same as history) trigger for the post-hoc block differ. */
  _scheduleBlockEmit() {
    if (!this._blockEventsOn() || this._suppressBlockEvents) return
    clearTimeout(this._blockEmitTimer)
    this._blockEmitTimer = setTimeout(() => this._emitBlockChanges('local'), HIST_DEBOUNCE_MS)
  }

  /** Diff shadow vs current, emit one OpBatch, advance the shadow. */
  _emitBlockChanges(origin = 'local') {
    if (!this._blockEventsOn()) return
    clearTimeout(this._blockEmitTimer)
    this._blockEmitTimer = null
    if (!this._blockShadow) { this._resyncBlockShadow(); return }
    const before = [...this._blockShadow].map(([bid, html]) => ({ bid, html }))
    const after = this.getBlocks().filter((b) => b.bid != null)
    const ops = diffBlocks(before, after)
    if (ops.length === 0) return
    this._blockShadow = new Map(after.map((b) => [b.bid, b.html]))
    this.options.onBlockChange({ opId: this._uuid(), origin, ops })
  }

  /**
   * ホストが自前の保存 UI で本文を保存し終えたときに呼ぶ。エディタの
   * 未保存状態を消灯し、次の編集で onDirty が再発火するようにする。
   * （これを呼ばないと、ホスト側保存後の装飾のみの編集が「既に dirty」で
   * 通知されず、ホストの dirty 管理と食い違って保存が落ちる。）
   */
  clearDirty() { this._clearDirty() }

  /** Remove the editor and restore the original mount element. */
  destroy() {
    this._stopAutoSave()
    this._dirtyObserver?.disconnect()
    this._tabBarRO?.disconnect()
    clearTimeout(this._histTimer)
    clearTimeout(this._blockEmitTimer)
    clearTimeout(this._holdTimer)

    // Remove document-level listeners registered in _bindEvents()
    document.removeEventListener('selectionchange', this._onDocSelChange)
    document.removeEventListener('mousedown',       this._onDocMousedown)
    document.removeEventListener('mouseup',         this._onDocMouseup)
    document.removeEventListener('pointerdown',     this._onDocPointerdown, true)

    this.toc.destroy()
    this.roundboxMenu.destroy()
    this.recipeDialog?.destroy()
    this.jobDialog?.destroy()
    this.contactDialog?.destroy()
    this.tableManager.destroy()
    this.tableInserter.destroy()
    this.tableResizer.destroy()
    this.linePopupMenu.destroy()
    this.linkEditPopup.destroy()
    this.linkOpenDialog.destroy()
    this.emojiPanel.destroy()
    this.hrPanel.destroy()
    this.mediaDialog.destroy()
    this.imageMenu.destroy()
    this.mmenu.remove()   // fixed to body (or modalToolbar) — remove separately
    this.root.replaceWith(this.mountEl)
  }
}
