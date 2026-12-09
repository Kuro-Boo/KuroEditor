/**
 * Integration tests — KuroEditor class (DOM interaction via happy-dom)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { KuroEditor as RealKuroEditor, createTableHtml, linkAtCaret, buildTableGrid } from '../src/editor.js'

function makeMount() {
  const el = document.createElement('div')
  el.id = 'editor-mount'
  document.body.appendChild(el)
  return el
}

// 未destroyのeditorはdirty検知のsetTimeout(_histTimer, 400ms)を残したまま次の
// テスト/ファイル終了後まで生き延びることがあり、happy-domのteardown後に発火
// して `document is not defined` の未処理例外になる(テスト自体はpassしていても
// CI が落ちる、たまにしか起きないflaky挙動)。この最下層のクラス差し替えで
// `new KuroEditor(...)` を書いている全箇所(この共有 editor も、個別の it() 内で
// 作る ed も)を自動追跡し、テストごとに afterEach で確実に destroy() する。
const _createdEditors = []
class KuroEditor extends RealKuroEditor {
  constructor(...args) {
    super(...args)
    _createdEditors.push(this)
  }
}

describe('KuroEditor', () => {
  let mount
  let editor

  beforeEach(() => {
    document.body.innerHTML = ''
    vi.clearAllMocks()  // reset execCommand spy between tests
    mount  = makeMount()
    editor = new KuroEditor(mount, { initialContent: '<p>Hello</p>' })
  })

  // 一部のテストは本文中で document.body.innerHTML = '' して独立した ed を作るため、
  // その時点で root は既に親を失っている — destroy() 内の
  // clearTimeout/_dirtyObserver.disconnect() は先頭で済むので効果はあるが、末尾の
  // root.replaceWith() は親なしだと投げる。ここは後始末目的で結果を問わないので握り潰す。
  afterEach(() => {
    while (_createdEditors.length) {
      try { _createdEditors.pop().destroy() } catch {}
    }
  })

  // ── Construction ────────────────────────────────────────────────────────────

  it('replaces mount element with editor root', () => {
    expect(document.getElementById('editor-mount')).toBeNull()
    expect(document.querySelector('[data-kuro-editor]')).not.toBeNull()
  })

  it('has data-kuro-editor attribute with version', () => {
    const root = document.querySelector('[data-kuro-editor]')
    expect(root.getAttribute('data-kuro-editor')).toMatch(/^\d+\.\d+\.\d+$/)
  })

  // ── Content API ─────────────────────────────────────────────────────────────

  it('setContent / getContent round-trip', () => {
    editor.setContent('<p>World</p>')
    expect(editor.getContent()).toBe('<p>World</p>')
  })

  it('initialContent is rendered', () => {
    expect(editor.getContent()).toContain('Hello')
  })

  it('getContent returns empty string when cleared', () => {
    editor.setContent('')
    expect(editor.getContent()).toBe('')
  })

  // ── Mode switching ──────────────────────────────────────────────────────────

  it('default mode is wysiwyg', () => {
    expect(editor.getMode()).toBe('wysiwyg')
  })

  it('setMode("source") switches to source mode', () => {
    editor.setMode('source')
    expect(editor.getMode()).toBe('source')
  })

  it('setMode("wysiwyg") switches back', () => {
    editor.setMode('source')
    editor.setMode('wysiwyg')
    expect(editor.getMode()).toBe('wysiwyg')
  })

  it('source textarea content mirrors wysiwyg after switch', () => {
    editor.setContent('<p>Test content</p>')
    editor.setMode('source')
    expect(editor.sourceArea.value).toContain('Test content')
  })

  it('wysiwyg content updates when switching back from source', () => {
    editor.setMode('source')
    editor.sourceArea.value = '<p>Edited in source</p>'
    editor.setMode('wysiwyg')
    expect(editor.getContent()).toContain('Edited in source')
  })

  // ── getContent in source mode ──────────────────────────────────────────────

  it('getContent() returns source textarea value in source mode', () => {
    editor.setMode('source')
    editor.sourceArea.value = '<h1>Source mode</h1>'
    expect(editor.getContent()).toBe('<h1>Source mode</h1>')
  })

  // ── Save callback ───────────────────────────────────────────────────────────

  it('calls onSave with current content when save button clicked', () => {
    const onSave = vi.fn()
    const m2 = makeMount()
    const ed2 = new KuroEditor(m2, { initialContent: '<p>Save me</p>', onSave })
    // 変更が無いと保存ボタンは disabled なので、入力を模擬してから押す
    ed2.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
    ed2.saveBtn.click()
    expect(onSave).toHaveBeenCalledOnce()
    expect(onSave).toHaveBeenCalledWith(expect.stringContaining('Save me'))
  })

  it('does not throw if no onSave option provided', () => {
    expect(() => editor.saveBtn.click()).not.toThrow()
  })

  // ── Tab bar ─────────────────────────────────────────────────────────────────

  it('tab buttons exist', () => {
    expect(editor.tabWysiwyg).toBeDefined()
    expect(editor.tabSource).toBeDefined()
  })

  it('clicking source tab changes mode', () => {
    editor.tabSource.click()
    expect(editor.getMode()).toBe('source')
  })

  it('clicking wysiwyg tab changes mode back', () => {
    editor.tabSource.click()
    editor.tabWysiwyg.click()
    expect(editor.getMode()).toBe('wysiwyg')
  })

  // ── Modal menu ──────────────────────────────────────────────────────────────

  it('modal menu buttons are present', () => {
    const btns = document.querySelectorAll('[data-mmenu]')
    const ids  = Array.from(btns).map(b => b.getAttribute('data-mmenu'))
    expect(ids).toContain('emoji')
    expect(ids).toContain('table')
    expect(ids).toContain('media')
    expect(ids).toContain('code')
  })

  it('table button calls execCommand', () => {
    const tableBtn = document.querySelector('[data-mmenu="table"]')
    tableBtn.click()
    // Match '<table' (with or without class attribute)
    expect(document.execCommand).toHaveBeenCalledWith('insertHTML', false, expect.stringContaining('<table'))
  })

  it('code button calls execCommand with the code-block wrap', () => {
    const codeBtn = document.querySelector('[data-mmenu="code"]')
    codeBtn.click()
    // textarea-based code block uses .kuro-code-wrap
    expect(document.execCommand).toHaveBeenCalledWith('insertHTML', false, expect.stringContaining('kuro-code-wrap'))
  })

  // ── Popup menu ──────────────────────────────────────────────────────────────

  it('popup menu is attached to the editor root', () => {
    expect(editor.popm).toBeDefined()
    expect(editor.popm.el).toBeDefined()
    expect(editor.root.contains(editor.popm.el)).toBe(true)
  })

  // ── Destroy ─────────────────────────────────────────────────────────────────

  it('destroy() removes editor from DOM', () => {
    editor.destroy()
    expect(document.querySelector('[data-kuro-editor]')).toBeNull()
  })

  // ── Dirty tracking (保存ボタンの活性制御) ──────────────────────────────────

  describe('dirty tracking / save button state', () => {
    it('save buttons start disabled (no unsaved changes)', () => {
      expect(editor.saveBtn.disabled).toBe(true)
      expect(editor.tabSaveBtn.disabled).toBe(true)
      expect(editor.isDirty()).toBe(false)
    })

    it('input enables the save buttons', () => {
      editor.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
      expect(editor.saveBtn.disabled).toBe(false)
      expect(editor.tabSaveBtn.disabled).toBe(false)
      expect(editor.isDirty()).toBe(true)
    })

    it('DOM mutation without an input event also marks dirty (popup/table ops)', async () => {
      const p = editor.wysiwyg.querySelector('p')
      p.appendChild(document.createTextNode('!'))
      await new Promise((r) => setTimeout(r, 0))  // MutationObserver は非同期配信
      expect(editor.isDirty()).toBe(true)
      expect(editor.saveBtn.disabled).toBe(false)
    })

    it('clicking save disables the buttons again', () => {
      const onSave = vi.fn()
      editor.options.onSave = onSave
      editor.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
      editor.saveBtn.click()
      expect(onSave).toHaveBeenCalledOnce()
      expect(editor.saveBtn.disabled).toBe(true)
      expect(editor.isDirty()).toBe(false)
    })

    it('disabled save button does not fire onSave', () => {
      const onSave = vi.fn()
      editor.options.onSave = onSave
      editor.saveBtn.click()  // clean 状態 → disabled → click は無効
      expect(onSave).not.toHaveBeenCalled()
    })

    it('setContent resets dirty state', async () => {
      editor.wysiwyg.dispatchEvent(new Event('input', { bubbles: true }))
      expect(editor.isDirty()).toBe(true)
      editor.setContent('<p>Fresh</p>')
      await new Promise((r) => setTimeout(r, 0))
      expect(editor.isDirty()).toBe(false)
      expect(editor.saveBtn.disabled).toBe(true)
    })

    it('editing in source mode marks dirty', () => {
      editor.setMode('source')
      editor.sourceArea.value = '<p>edited</p>'
      editor.sourceArea.dispatchEvent(new Event('input', { bubbles: true }))
      expect(editor.isDirty()).toBe(true)
    })

    it('mode switching alone does not mark dirty', async () => {
      editor.setMode('source')
      editor.setMode('wysiwyg')
      await new Promise((r) => setTimeout(r, 0))
      expect(editor.isDirty()).toBe(false)
      expect(editor.saveBtn.disabled).toBe(true)
    })

    // コードブロックの <textarea> は stopPropagation で wysiwyg へ input を
    // 流さず、value 変更は MutationObserver にも映らない。dirty 検知は
    // _wireCodeBlock 内の専用リスナーが直接駆動する。
    it('code-block textarea input marks dirty (does not rely on bubbling)', () => {
      editor.setContent('<pre class="kuro-code"><code>x</code></pre>')
      const ta = editor.wysiwyg.querySelector('.kuro-code__area')
      expect(ta).not.toBeNull()
      expect(editor.isDirty()).toBe(false)

      // 念のため: textarea の input は wysiwyg までバブルしない（仕様）
      const leaked = vi.fn()
      editor.wysiwyg.addEventListener('input', leaked)
      ta.value = 'edited code'
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      expect(leaked).not.toHaveBeenCalled()

      expect(editor.isDirty()).toBe(true)
      expect(editor.saveBtn.disabled).toBe(false)
    })

    it('setContent (load) with a code block does not mark dirty', async () => {
      editor.setContent('<pre class="kuro-code"><code>loaded</code></pre>')
      await new Promise((r) => setTimeout(r, 0))
      expect(editor.isDirty()).toBe(false)
    })
  })

  // ── Heading-safe block merge (Backspace / Delete) ──────────────────────────
  // ブラウザ標準の結合は <h2> を <p><strong style="font-size:…"> に化けさせる
  // ため、見出しが絡む結合は _handleHeadingMerge が DOM 直接操作で行う。

  describe('heading-safe block merge', () => {
    function setCaret(node, offset) {
      const sel = window.getSelection()
      const r = document.createRange()
      r.setStart(node, offset)
      r.collapse(true)
      sel.removeAllRanges()
      sel.addRange(r)
    }

    function pressKey(key) {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      editor.wysiwyg.dispatchEvent(e)
      return e
    }

    it('Delete on the empty line before a heading keeps the <h2> intact', () => {
      editor.setContent('<p><br></p><h2>Title</h2>')
      const p = editor.wysiwyg.querySelector('p')
      setCaret(p, 0)
      const e = pressKey('Delete')
      expect(e.defaultPrevented).toBe(true)
      // ToC が id を付けるので tag/text だけ検証
      expect(editor.wysiwyg.innerHTML).toMatch(/^<h2[^>]*>Title<\/h2>$/)
    })

    it('Backspace at heading start removes the empty line above, heading survives', () => {
      editor.setContent('<p><br></p><h2>Title</h2>')
      const h2 = editor.wysiwyg.querySelector('h2')
      setCaret(h2.firstChild, 0)
      const e = pressKey('Backspace')
      expect(e.defaultPrevented).toBe(true)
      expect(editor.wysiwyg.innerHTML).toMatch(/^<h2[^>]*>Title<\/h2>$/)
    })

    it('Backspace at heading start merges into the previous paragraph without inline garbage', () => {
      editor.setContent('<p>Intro</p><h2>Title</h2>')
      const h2 = editor.wysiwyg.querySelector('h2')
      setCaret(h2.firstChild, 0)
      const e = pressKey('Backspace')
      expect(e.defaultPrevented).toBe(true)
      expect(editor.wysiwyg.innerHTML).not.toContain('<strong')
      expect(editor.wysiwyg.innerHTML).not.toContain('font-size')
      expect(editor.wysiwyg.textContent).toBe('IntroTitle')
      expect(editor.wysiwyg.querySelectorAll('p').length).toBe(1)
    })

    it('Delete at end of a paragraph pulls the heading text up without inline garbage', () => {
      editor.setContent('<p>Intro</p><h2>Title</h2>')
      const p = editor.wysiwyg.querySelector('p')
      setCaret(p.firstChild, p.firstChild.length)
      const e = pressKey('Delete')
      expect(e.defaultPrevented).toBe(true)
      expect(editor.wysiwyg.innerHTML).not.toContain('<strong')
      expect(editor.wysiwyg.innerHTML).not.toContain('font-size')
      expect(editor.wysiwyg.textContent).toBe('IntroTitle')
    })

    it('Backspace in an empty heading removes it, previous paragraph untouched', () => {
      editor.setContent('<p>Intro</p><h2><br></h2>')
      const h2 = editor.wysiwyg.querySelector('h2')
      setCaret(h2, 0)
      const e = pressKey('Backspace')
      expect(e.defaultPrevented).toBe(true)
      expect(editor.wysiwyg.innerHTML).toBe('<p>Intro</p>')
    })

    it('paragraph-to-paragraph merge is left to the browser', () => {
      editor.setContent('<p>one</p><p>two</p>')
      const p2 = editor.wysiwyg.querySelectorAll('p')[1]
      setCaret(p2.firstChild, 0)
      const e = pressKey('Backspace')
      expect(e.defaultPrevented).toBe(false)
    })

    // ── Blank line between atomic blocks (URL cards / media) ──────────────────
    // Deleting the gap must remove ONLY the blank line; the native merge used to
    // eat a contenteditable=false card.
    const CARD = (u) =>
      `<p><a class="kuro-url-card" contenteditable="false" href="${u}" data-kuro-wiki="">${u}</a></p>`

    it('Delete on the blank line between two URL cards keeps both cards', () => {
      editor.setContent(CARD('https://a.example') + '<p><br></p>' + CARD('https://b.example'))
      const blank = editor.wysiwyg.querySelectorAll('p')[1]
      setCaret(blank, 0)
      const e = pressKey('Delete')
      expect(e.defaultPrevented).toBe(true)
      expect(editor.wysiwyg.querySelectorAll('a.kuro-url-card').length).toBe(2)
      expect(editor.wysiwyg.querySelectorAll('p').length).toBe(2)  // blank removed
    })

    it('Backspace at the second card removes the blank line, both cards survive', () => {
      editor.setContent(CARD('https://a.example') + '<p><br></p>' + CARD('https://b.example'))
      const secondCardP = editor.wysiwyg.querySelectorAll('p')[2]
      setCaret(secondCardP, 0)
      const e = pressKey('Backspace')
      expect(e.defaultPrevented).toBe(true)
      expect(editor.wysiwyg.querySelectorAll('a.kuro-url-card').length).toBe(2)
      expect(editor.wysiwyg.querySelectorAll('p').length).toBe(2)
    })

    it('Delete at the end of a card block removes the following blank line, card survives', () => {
      editor.setContent(CARD('https://a.example') + '<p><br></p>' + CARD('https://b.example'))
      const firstCardP = editor.wysiwyg.querySelectorAll('p')[0]
      setCaret(firstCardP, firstCardP.childNodes.length)
      const e = pressKey('Delete')
      expect(e.defaultPrevented).toBe(true)
      expect(editor.wysiwyg.querySelectorAll('a.kuro-url-card').length).toBe(2)
    })
  })

  // ── ホスト設定オプション (modalMenu / saveUi / canvasDark) ─────────────────

  describe('host options', () => {
    it('default: mmenu is mounted to document.body', () => {
      expect(document.body.contains(editor.mmenu)).toBe(true)
    })

    it('modalMenu: false keeps mmenu out of the DOM but the reference alive', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { modalMenu: false })
      expect(ed.mmenu).toBeDefined()
      expect(document.body.contains(ed.mmenu)).toBe(false)
    })

    it('modalMenu: false wins over modalToolbar slot', () => {
      document.body.innerHTML = ''
      const slot = document.createElement('div')
      document.body.appendChild(slot)
      const ed = new KuroEditor(makeMount(), { modalMenu: false, modalToolbar: slot })
      expect(slot.contains(ed.mmenu)).toBe(false)
    })

    it('default: save UI (autosave check + save buttons) is visible', () => {
      expect(editor.root.contains(editor.tabSaveBtn)).toBe(true)
      expect(editor.root.contains(editor.tabAutoSaveCheck)).toBe(true)
      expect(editor.mmenu.contains(editor.saveBtn)).toBe(true)
    })

    it('saveUi: false hides save button + autosave check in tabs and mmenu', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { saveUi: false })
      expect(ed.root.contains(ed.tabSaveBtn)).toBe(false)
      expect(ed.root.contains(ed.tabAutoSaveCheck)).toBe(false)
      expect(ed.mmenu.contains(ed.saveBtn)).toBe(false)
    })

    it('saveUi: false disables the built-in auto-save timer', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { saveUi: false })
      expect(ed._autoSaveTimer).toBeNull()
      ed._startAutoSave()           // 明示的に呼ばれても起動しない
      expect(ed._autoSaveTimer).toBeNull()
    })

    it('default: canvas follows the persisted preference (light when unset)', () => {
      expect(editor.isCanvasDark()).toBe(false)
    })

    it('default: dark-mode toggle checkbox is hidden', () => {
      expect(editor.root.contains(editor.tabCanvasDarkCheck)).toBe(false)
    })

    it('canvasDarkUi: true shows the dark-mode toggle checkbox', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { canvasDarkUi: true })
      expect(ed.root.contains(ed.tabCanvasDarkCheck)).toBe(true)
    })

    it('default: version badge is shown in the tab bar', () => {
      expect(editor.root.querySelector('.kuro-tabs__version')).not.toBeNull()
    })

    it('versionUi: false hides the version badge', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { versionUi: false })
      expect(ed.root.querySelector('.kuro-tabs__version')).toBeNull()
    })

    it('toggle hidden → setCanvasDark still switches the canvas', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { canvasDark: false })
      ed.setCanvasDark(true)
      expect(ed.isCanvasDark()).toBe(true)
      expect(ed.tabCanvasDarkCheck.checked).toBe(true)  // 生成済み要素は同期される
    })

    it('canvasDark: true forces initial dark mode and syncs the checkbox', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { canvasDark: true })
      expect(ed.isCanvasDark()).toBe(true)
      expect(ed.tabCanvasDarkCheck.checked).toBe(true)
    })

    it('canvasDark: false overrides a persisted dark preference', () => {
      window.localStorage.setItem('kuro-editor-canvas-dark', '1')
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { canvasDark: false })
      expect(ed.isCanvasDark()).toBe(false)
      window.localStorage.removeItem('kuro-editor-canvas-dark')
    })

    it('canvasDark specified → toggling does not write localStorage', () => {
      window.localStorage.removeItem('kuro-editor-canvas-dark')
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { canvasDark: true })
      ed.setCanvasDark(false)
      expect(window.localStorage.getItem('kuro-editor-canvas-dark')).toBeNull()
    })

    it('canvasDark unspecified → toggling persists to localStorage (現状動作)', () => {
      editor.setCanvasDark(true)
      expect(window.localStorage.getItem('kuro-editor-canvas-dark')).toBe('1')
      editor.setCanvasDark(false)
      expect(window.localStorage.getItem('kuro-editor-canvas-dark')).toBe('0')
      window.localStorage.removeItem('kuro-editor-canvas-dark')
    })
  })

  // ── clipControl (ポップアップのコピー/切り取り/貼り付けボタン) ─────────────

  describe('clipControl', () => {
    const clipBtn = (ed, cmd) => ed.popm.el.querySelector(`[data-command="${cmd}"]`)

    /** wysiwyg 内の要素全体を選択する（selection をライブにした状態でボタン押下を再現） */
    function selectAll(ed, el) {
      const sel = window.getSelection()
      sel.setBaseAndExtent(el, 0, el, el.childNodes.length)
      return sel
    }

    function tap(btn) {
      btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    }

    it('default: clipboard buttons are not added to the popup', () => {
      expect(clipBtn(editor, 'clipCopy')).toBeNull()
      expect(clipBtn(editor, 'clipCut')).toBeNull()
      expect(clipBtn(editor, 'clipPaste')).toBeNull()
    })

    it('clipControl: true adds copy / cut / paste buttons', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { clipControl: true })
      expect(clipBtn(ed, 'clipCopy')).not.toBeNull()
      expect(clipBtn(ed, 'clipCut')).not.toBeNull()
      expect(clipBtn(ed, 'clipPaste')).not.toBeNull()
    })

    it('copy button calls onClipCopy with the selection text + html', () => {
      document.body.innerHTML = ''
      const onClipCopy = vi.fn()
      const ed = new KuroEditor(makeMount(), {
        clipControl: true, onClipCopy,
        initialContent: '<p>Hello <b>World</b></p>',
      })
      selectAll(ed, ed.wysiwyg.querySelector('p'))
      tap(clipBtn(ed, 'clipCopy'))
      expect(onClipCopy).toHaveBeenCalledTimes(1)
      const payload = onClipCopy.mock.calls[0][0]
      expect(payload.html).toContain('<strong>World</strong>')   // 読み込みで形へ写る
      expect(payload.text).toContain('Hello')
      // コピーは選択を消さない
      expect(ed.wysiwyg.textContent).toBe('Hello World')
    })

    it('cut button calls onClipCut and removes the selection from the editor', () => {
      document.body.innerHTML = ''
      const onClipCut = vi.fn()
      const ed = new KuroEditor(makeMount(), {
        clipControl: true, onClipCut,
        initialContent: '<p>Hello <b>World</b></p>',
      })
      selectAll(ed, ed.wysiwyg.querySelector('p'))
      tap(clipBtn(ed, 'clipCut'))
      expect(onClipCut).toHaveBeenCalledTimes(1)
      expect(onClipCut.mock.calls[0][0].html).toContain('<strong>World</strong>')
      expect(ed.wysiwyg.textContent).toBe('')
    })

    it('paste button inserts the string returned by onClipPaste', async () => {
      document.body.innerHTML = ''
      const onClipPaste = vi.fn(() => 'PASTED')
      const ed = new KuroEditor(makeMount(), {
        clipControl: true, onClipPaste,
        initialContent: '<p>Hello</p>',
      })
      selectAll(ed, ed.wysiwyg.querySelector('p'))
      tap(clipBtn(ed, 'clipPaste'))
      await Promise.resolve()  // _clipPaste は async — マイクロタスクを流す
      await Promise.resolve()
      expect(onClipPaste).toHaveBeenCalledTimes(1)
      expect(document.execCommand).toHaveBeenCalledWith('insertText', false, 'PASTED')
    })

    it('onClipPaste returning nothing → host handles insertion, editor inserts nothing', async () => {
      document.body.innerHTML = ''
      const onClipPaste = vi.fn(() => undefined)
      const ed = new KuroEditor(makeMount(), {
        clipControl: true, onClipPaste,
        initialContent: '<p>Hello</p>',
      })
      selectAll(ed, ed.wysiwyg.querySelector('p'))
      tap(clipBtn(ed, 'clipPaste'))
      await Promise.resolve()
      await Promise.resolve()
      expect(onClipPaste).toHaveBeenCalledTimes(1)
      expect(document.execCommand).not.toHaveBeenCalledWith('insertText', false, expect.anything())
    })

    it('selection collapsed → copy / cut do nothing', () => {
      document.body.innerHTML = ''
      const onClipCopy = vi.fn()
      const onClipCut  = vi.fn()
      const ed = new KuroEditor(makeMount(), {
        clipControl: true, onClipCopy, onClipCut,
        initialContent: '<p>Hello</p>',
      })
      const sel = window.getSelection()
      const p = ed.wysiwyg.querySelector('p')
      sel.setBaseAndExtent(p, 0, p, 0)  // collapsed
      tap(clipBtn(ed, 'clipCopy'))
      tap(clipBtn(ed, 'clipCut'))
      expect(onClipCopy).not.toHaveBeenCalled()
      expect(onClipCut).not.toHaveBeenCalled()
      expect(ed.wysiwyg.textContent).toBe('Hello')
    })
  })

  // ── URL カード ([[URL|]] — 表題なしを明示するとカード表示) ─────────────────

  describe('URL card', () => {
    it('setContent renders [[URL|]] as a card and getContent round-trips', () => {
      editor.setContent('<p>[[https://example.com/post|]]</p>')
      const card = editor.wysiwyg.querySelector('.kuro-url-card')
      expect(card).not.toBeNull()
      expect(card.getAttribute('contenteditable')).toBe('false')
      expect(card.querySelector('.kuro-url-card__title').textContent).toBe('example.com')
      expect(editor.getContent()).toBe('<p>[[https://example.com/post|]]</p>')
    })

    it('[[URL]] (パイプなし) は従来どおり青いテキストリンクのまま', () => {
      editor.setContent('<p>[[https://example.com/post]]</p>')
      expect(editor.wysiwyg.querySelector('.kuro-url-card')).toBeNull()
      const a = editor.wysiwyg.querySelector('a[data-kuro-link]')
      expect(a).not.toBeNull()
      expect(a.textContent).toBe('https://example.com/post')
    })

    it('link edit popup has the card toggle (説明文は置かず、チェックボックスで示す)', () => {
      const popup = editor.linkEditPopup.el
      expect(popup.querySelector('.kuro-link-edit__card-toggle')).not.toBeNull()
      expect(popup.querySelector('.kuro-link-edit__hint')).toBeNull()
    })

    it('clicking a card inside the editor opens the link edit popup instead of navigating', () => {
      editor.setContent('<p>[[https://example.com/post|]]</p>')
      const card = editor.wysiwyg.querySelector('.kuro-url-card')
      const e = new MouseEvent('click', { bubbles: true, cancelable: true })
      card.dispatchEvent(e)
      expect(e.defaultPrevented).toBe(true)
      expect(editor.linkEditPopup.isVisible).toBe(true)
      expect(editor.linkEditPopup.activeLink).toBe(card)
      // readLinkParts 経由でフィールドが同期される（表示テキストは空）
      expect(editor.linkEditPopup._textInput.value).toBe('')
      expect(editor.linkEditPopup._urlInput.value).toBe('https://example.com/post')
    })
  })

  // ── リンク編集ポップアップ: カード切替 UI と削除ボタン ───────────────────────

  describe('LinkEditPopup — card toggle / delete', () => {
    /** 本文の最初の <a> を掴んでポップアップを開く */
    const openOn = (html) => {
      editor.setContent(html)
      const a = editor.wysiwyg.querySelector('a')
      editor.linkEditPopup.open(a)
      return a
    }
    const popup = () => editor.linkEditPopup
    const check = (on) => {
      popup()._cardToggle.checked = on
      popup()._cardToggle.dispatchEvent(new Event('change', { bubbles: true }))
    }

    it('カード表示 ON → 表示テキスト欄を隠して編集不可にする', () => {
      openOn('<p>[[https://example.com/post|タイトル]]</p>')
      expect(popup()._textRow.hidden).toBe(false)
      expect(popup()._textInput.disabled).toBe(false)

      check(true)
      expect(popup()._textRow.hidden).toBe(true)
      expect(popup()._textInput.disabled).toBe(true)
      expect(editor.wysiwyg.querySelector('.kuro-url-card')).not.toBeNull()
      expect(editor.getContent()).toBe('<p>[[https://example.com/post|]]</p>')
    })

    it('カード表示 OFF → 表示テキスト欄が戻り、URL が既定の表示テキストになる', () => {
      openOn('<p>[[https://example.com/post|]]</p>')
      expect(popup()._textRow.hidden).toBe(true)   // 開いた時点でカード → 隠れている

      check(false)
      expect(popup()._textRow.hidden).toBe(false)
      expect(popup()._textInput.disabled).toBe(false)
      expect(editor.wysiwyg.querySelector('.kuro-url-card')).toBeNull()
      expect(editor.getContent()).toBe('<p>[[https://example.com/post]]</p>')
    })

    it('「読込みエラー」だったカードは URL を直すと淡色 (--error) が落ちる', () => {
      // 見た目の状態は【前の URL に対する取得結果】。URL を書き換えたら捨てないと、
      // .kuro-url-card--error の opacity .6 が貼り付いたまま「暗いカード」が残る。
      const a = openOn('<p>[[https://gone.example/|]]</p>')
      // onFetchUrlMeta が {error:'target'} を返した後の状態を再現
      a.classList.add('kuro-url-card--error')
      a.dataset.metaState = 'done'

      popup()._urlInput.value = 'https://example.com/post'
      popup()._urlInput.dispatchEvent(new Event('input', { bubbles: true }))

      const card = editor.wysiwyg.querySelector('.kuro-url-card')
      expect(card).not.toBeNull()
      expect(card.classList.contains('kuro-url-card--error')).toBe(false)
      expect(card.classList.contains('kuro-url-card--rich')).toBe(false)
      expect(card.dataset.metaState).toBeUndefined()   // 再取得の対象へ戻る
      expect(editor.getContent()).toBe('<p>[[https://example.com/post|]]</p>')
    })

    it('カード → テキストリンクへ戻すときも --error は残さない', () => {
      const a = openOn('<p>[[https://gone.example/|]]</p>')
      a.classList.add('kuro-url-card--error')

      check(false)   // カード表示 OFF
      const link = editor.wysiwyg.querySelector('a')
      expect(link.classList.contains('kuro-url-card--error')).toBe(false)
      expect(link.classList.contains('kuro-url-card')).toBe(false)
    })

    it('既存カードを開くと、チェック済み + 表示テキスト欄が隠れた状態で開く', () => {
      openOn('<p>[[https://example.com/post|]]</p>')
      expect(popup()._cardToggle.checked).toBe(true)
      expect(popup()._textRow.hidden).toBe(true)
      expect(popup()._textInput.disabled).toBe(true)
    })

    it('表示テキストを手で空にした場合もチェックと欄の状態が実態に追従する', () => {
      const a = openOn('<p>[[https://example.com/post|タイトル]]</p>')
      // 入力中はフォーカスが飛ばないよう欄は出したまま、チェックだけ追従する
      popup()._textInput.focus()
      popup()._textInput.value = ''
      popup()._textInput.dispatchEvent(new Event('input', { bubbles: true }))
      expect(popup()._cardToggle.checked).toBe(true)
      expect(popup()._textRow.hidden).toBe(false)

      // 欄から抜けたら畳む
      popup()._textInput.blur()
      expect(popup()._textRow.hidden).toBe(true)
      expect(popup()._textInput.disabled).toBe(true)
    })

    it('🗑 → リンクだけの行 (li) は行ごと消える', () => {
      openOn('<ol><li>[[https://example.com/1|出典 1]]</li><li>[[https://example.com/2|出典 2]]</li></ol>')
      popup()._delBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))

      const items = editor.wysiwyg.querySelectorAll('li')
      expect(items.length).toBe(1)
      expect(items[0].textContent).toBe('出典 2')
      expect(popup().isVisible).toBe(false)
    })

    it('🗑 → 文中のリンクは周囲のテキストを残してリンクだけ消える', () => {
      openOn('<p>前 [[https://example.com/post|リンク]] 後</p>')
      popup()._delBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))

      expect(editor.wysiwyg.querySelector('a')).toBeNull()
      expect(editor.wysiwyg.querySelector('p').textContent).toBe('前  後')
    })

    it('🗑 → 最後の li を消すとリスト自体も片付ける', () => {
      openOn('<ol><li>[[https://example.com/1|出典 1]]</li></ol>')
      popup()._delBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))

      expect(editor.wysiwyg.querySelector('ol')).toBeNull()
      expect(editor.wysiwyg.querySelector('li')).toBeNull()
    })

    it('IME 変換確定の Enter ではポップアップを閉じない', () => {
      openOn('<p>[[https://example.com/post|タイトル]]</p>')
      expect(popup().isVisible).toBe(true)

      // 日本語入力で漢字を確定した Enter（composition 中）
      popup()._textInput.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter', bubbles: true, cancelable: true, isComposing: true,
      }))
      expect(popup().isVisible).toBe(true)

      // 変換確定ではない素の Enter は従来どおり閉じる
      popup()._textInput.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter', bubbles: true, cancelable: true,
      }))
      expect(popup().isVisible).toBe(false)
    })

    it('IME 用の keyCode 229 の Enter でも閉じない（古い Safari / Android IME）', () => {
      openOn('<p>[[https://example.com/post|タイトル]]</p>')
      const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      Object.defineProperty(e, 'keyCode', { value: 229 })
      popup()._textInput.dispatchEvent(e)
      expect(popup().isVisible).toBe(true)
    })

    it('🗑 → カードも同じく削除でき、input イベントで保存が走る', () => {
      openOn('<p>[[https://example.com/post|]]</p>')
      const onInput = vi.fn()
      editor.wysiwyg.addEventListener('input', onInput)
      popup()._delBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))

      expect(editor.wysiwyg.querySelector('.kuro-url-card')).toBeNull()
      expect(onInput).toHaveBeenCalled()
    })
  })

  // ── リンクポップアップの出現条件と位置（v2.11.0） ──────────────────────────

  describe('link popup — 出現条件はリンクの直前 / 直後のみ', () => {
    const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    const caretAt = (node, offset) => {
      window.getSelection().setBaseAndExtent(node, offset, node, offset)
      document.dispatchEvent(new Event('selectionchange'))
    }

    it('リンク文字列の【途中】にキャレットがあるだけでは開かない', () => {
      editor.setContent('<p>前 [[https://example.com/xyz|リンクの文字]] 後</p>')
      const a = editor.wysiwyg.querySelector('a')
      caretAt(a.firstChild, 3)   // リンク文字列の途中
      expect(editor.linkEditPopup.isVisible).toBe(false)
    })

    // ブラウザはリンクのすぐ右（左）をクリックすると、キャレットを <a> の外ではなく
    // 【内側テキストの末尾（先頭）】に置く。DOM 上の隣接だけを見ていた v2.11.0/2.11.1 では
    // 「リンクの右にキャレットがあるのにポップアップが出ない」状態だった。
    it('リンク内側テキストの末尾（＝見た目はリンクの右）でも開く', () => {
      editor.setContent('<p>[[https://kuro.boo/|黒兎]]</p>')
      const a = editor.wysiwyg.querySelector('a')
      const t = a.firstChild
      caretAt(t, t.textContent.length)
      expect(editor.linkEditPopup.isVisible).toBe(true)
      expect(editor.linkEditPopup.activeLink).toBe(a)
    })

    it('リンクが 2 件並んでいて間にキャレット → 前のリンクを開く', () => {
      editor.setContent('<p>[[https://example.com/a|前のリンク]][[https://example.com/b|後のリンク]]</p>')
      const [first, second] = editor.wysiwyg.querySelectorAll('a')

      // ブラウザは境目のキャレットを「後ろのリンクの内側先頭」に置くことがある
      caretAt(second.firstChild, 0)
      expect(editor.linkEditPopup.isVisible).toBe(true)
      expect(editor.linkEditPopup.activeLink).toBe(first)
      expect(editor.linkEditPopup._urlInput.value).toBe('https://example.com/a')

      // 要素境界に立った場合も同じく前のリンク
      const p = first.parentNode
      caretAt(p, 1)
      expect(editor.linkEditPopup.activeLink).toBe(first)

      // 後ろのリンクの末尾なら後ろのリンク
      caretAt(second.firstChild, second.textContent.length)
      expect(editor.linkEditPopup.activeLink).toBe(second)
    })

    it('リンク内側テキストの先頭（＝見た目はリンクの左）でも開く', () => {
      editor.setContent('<p>[[https://kuro.boo/|黒兎]]</p>')
      const a = editor.wysiwyg.querySelector('a')
      caretAt(a.firstChild, 0)
      expect(editor.linkEditPopup.isVisible).toBe(true)
      expect(editor.linkEditPopup.activeLink).toBe(a)
    })

    it('リンクの直後にキャレットが来たら開く', () => {
      editor.setContent('<p>前 [[https://example.com/x|リンク]] 後</p>')
      const a = editor.wysiwyg.querySelector('a')
      caretAt(a.nextSibling, 0)  // リンクの直後（後続テキストの先頭）
      expect(editor.linkEditPopup.isVisible).toBe(true)
      expect(editor.linkEditPopup.activeLink).toBe(a)
    })

    it('リンクの直前にキャレットが来ても開く', () => {
      editor.setContent('<p>前 [[https://example.com/x|リンク]] 後</p>')
      const a = editor.wysiwyg.querySelector('a')
      const before = a.previousSibling
      caretAt(before, before.textContent.length)
      expect(editor.linkEditPopup.isVisible).toBe(true)
      expect(editor.linkEditPopup.activeLink).toBe(a)
    })

    it('リンクをクリックするとキャレットがリンクの直後へ移り、そこで開く', () => {
      editor.setContent('<p>前 [[https://example.com/x|リンク]] 後</p>')
      const a = editor.wysiwyg.querySelector('a')
      const e = new MouseEvent('click', { bubbles: true, cancelable: true })
      a.dispatchEvent(e)

      expect(e.defaultPrevented).toBe(true)   // 遷移させない
      expect(editor.linkEditPopup.isVisible).toBe(true)
      expect(editor.linkEditPopup.activeLink).toBe(a)

      // キャレットはリンクの「中」ではなく「直後」に立っている
      const r = window.getSelection().getRangeAt(0)
      expect(r.collapsed).toBe(true)
      expect(linkAtCaret(r, editor.wysiwyg)).toBe(a)   // 隣接だけが true になる関数
      expect(a.contains(r.startContainer)).toBe(false) // リンクの内部ではない
    })

    it('URL カードをクリックしてもキャレットはカードの直後へ移る', () => {
      editor.setContent('<p>[[https://example.com/post|]]</p>')
      const card = editor.wysiwyg.querySelector('.kuro-url-card')
      click(card)

      expect(editor.linkEditPopup.activeLink).toBe(card)
      const r = window.getSelection().getRangeAt(0)
      expect(linkAtCaret(r, editor.wysiwyg)).toBe(card)
      expect(card.contains(r.startContainer)).toBe(false)
    })

    it('カード型リンク [[[slug]]] は編集対象外（遷移させる）', () => {
      editor.setContent('<p>[[[my-page]]]</p>')
      const a = editor.wysiwyg.querySelector('a.kuro-card-link')
      const e = new MouseEvent('click', { bubbles: true, cancelable: true })
      a.dispatchEvent(e)

      expect(e.defaultPrevented).toBe(false)  // 従来どおりブラウザに任せる
      expect(editor.linkEditPopup.isVisible).toBe(false)
    })

    it('要素境界のキャレット（矩形 0）でも、直前ノードの行末を位置の基準にする', () => {
      // 「本文を一度も触らずにリンクボタンを押した」等では、キャレットが要素の
      // 境界に立つ。ブラウザはこの range に矩形 0 を返すため、素朴に使うと
      // ポップアップが本文の下（フォールバック位置）へ飛んでしまっていた。
      editor.setContent('<p>本文の末尾</p>')
      const p = editor.wysiwyg.querySelector('p')

      const origRect  = Range.prototype.getBoundingClientRect
      const origRects = Range.prototype.getClientRects
      Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 })
      Range.prototype.getClientRects = () => [{ top: 100, bottom: 120, left: 10, right: 60, width: 50, height: 20 }]
      try {
        const range = document.createRange()
        range.selectNodeContents(p)
        range.collapse(false)          // <p> の末尾 = 要素境界
        const rect = editor.linkEditPopup._rectForRange(range)
        // 直前ノード（テキスト）の最終行の【右端】がキャレット位置
        expect(rect.left).toBe(60)
        expect(rect.top).toBe(100)
        expect(rect.bottom).toBe(120)
      } finally {
        Range.prototype.getBoundingClientRect = origRect
        Range.prototype.getClientRects = origRects
      }
    })

    it('位置決めはリンク要素ではなくキャレット基準', () => {
      editor.setContent('<p>前 [[https://example.com/x|リンク]] 後</p>')
      const a = editor.wysiwyg.querySelector('a')
      // リンク要素は遠く（下 500px）、キャレットは近く（上 100px）という状況を作る。
      // getRangeAt() は毎回新しい Range を返すので prototype 側を差し替える
      a.getBoundingClientRect = () => ({ top: 500, bottom: 520, left: 500, right: 700, width: 200, height: 20 })
      const orig = Range.prototype.getBoundingClientRect
      Range.prototype.getBoundingClientRect = () =>
        ({ top: 100, bottom: 120, left: 40, right: 40, width: 0, height: 20 })
      try {
        const sel = window.getSelection()
        sel.setBaseAndExtent(a.nextSibling, 0, a.nextSibling, 0)
        editor.linkEditPopup.open(a)
      } finally {
        Range.prototype.getBoundingClientRect = orig
      }
      // キャレットのすぐ下（bottom + 6）に出る。リンク基準なら 526px になる
      expect(editor.linkEditPopup.el.style.top).toBe('126px')
      expect(editor.linkEditPopup.el.style.left).toBe('40px')
    })
  })

  // ── ツールバーのリンクボタン（新規リンク挿入） ─────────────────────────────

  describe('toolbar link button', () => {
    const popup = () => editor.linkEditPopup
    /** キャレット（またはテキスト選択）を本文に置く */
    const select = (start, end) => {
      const t = editor.wysiwyg.querySelector('p').firstChild
      window.getSelection().setBaseAndExtent(t, start, t, end)
    }
    const type = (input, value) => {
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }

    it('リンクボタンがツールバー（タブバー / mmenu 両方）にある', () => {
      expect(editor._tabActionBtns.link).toBeDefined()
      expect(editor._mmenuBtns.link).toBeDefined()
      expect(editor._tabActionBtns.link.getAttribute('title')).toContain('リンク')
    })

    it('押すとカーソル位置でリンクポップアップが開く（本文はまだ変わらない）', () => {
      editor.setContent('<p>ここに入れる</p>')
      select(3, 3)
      editor._tabActionBtns.link.click()

      expect(popup().isVisible).toBe(true)
      expect(popup().activeLink).toBeNull()          // <a> はまだ作らない
      expect(popup()._pendingRange).not.toBeNull()
      expect(editor.getContent()).toBe('<p>ここに入れる</p>')
    })

    it('URL を入れた時点でリンクが本文へ挿入される', () => {
      editor.setContent('<p>ここに入れる</p>')
      select(3, 3)
      editor._tabActionBtns.link.click()
      type(popup()._textInput, '公式サイト')
      type(popup()._urlInput, 'https://example.com/post')

      expect(editor.getContent()).toBe('<p>ここに[[https://example.com/post|公式サイト]]入れる</p>')
      expect(popup().activeLink).not.toBeNull()
      expect(popup()._pendingRange).toBeNull()
    })

    it('選択していた文字列が表示テキストの初期値になり、リンクに置き換わる', () => {
      editor.setContent('<p>前 選択語 後</p>')
      select(2, 5)   // 「選択語」
      editor._tabActionBtns.link.click()
      expect(popup()._textInput.value).toBe('選択語')

      type(popup()._urlInput, 'https://example.com/x')
      expect(editor.getContent()).toBe('<p>前 [[https://example.com/x|選択語]] 後</p>')
    })

    it('URL を入れずに閉じると本文には何も残らない', () => {
      editor.setContent('<p>そのまま</p>')
      select(2, 2)
      editor._tabActionBtns.link.click()
      type(popup()._textInput, 'テキストだけ入れた')
      popup().close()

      expect(editor.wysiwyg.querySelector('a')).toBeNull()
      expect(editor.getContent()).toBe('<p>そのまま</p>')
    })

    it('新規リンクで 🗑 はキャンセル（本文を触らずに閉じる）', () => {
      editor.setContent('<p>そのまま</p>')
      select(2, 2)
      editor._tabActionBtns.link.click()
      popup()._delBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))

      expect(popup().isVisible).toBe(false)
      expect(editor.getContent()).toBe('<p>そのまま</p>')
    })

    it('新規リンクは表示テキスト空でもカード化しない（URL を表示テキストにする）', () => {
      // 既存リンクの「表示テキストを空にする = カード化」を新規リンクに適用すると、
      // URL を打ち始めた瞬間にカード化し、カード中は隠れる仕様の表示テキスト欄が
      // 消えて題名を入力できなくなる。新規リンクではカードはチェックで明示させる。
      editor.setContent('<p>x</p>')
      select(1, 1)
      editor._tabActionBtns.link.click()
      type(popup()._urlInput, 'https://example.com/post')

      expect(editor.wysiwyg.querySelector('.kuro-url-card')).toBeNull()
      expect(editor.getContent()).toBe('<p>x[[https://example.com/post]]</p>')
      // 題名を入力できる状態が保たれている
      expect(popup()._textRow.hidden).toBe(false)
      expect(popup()._textInput.disabled).toBe(false)

      // 続けて題名を打てば通常のテキストリンクになる
      type(popup()._textInput, '記事')
      expect(editor.getContent()).toBe('<p>x[[https://example.com/post|記事]]</p>')
    })

    it('新規リンクでもカード表示チェックを入れれば URL カードで挿入される', () => {
      editor.setContent('<p>x</p>')
      select(1, 1)
      editor._tabActionBtns.link.click()
      popup()._cardToggle.checked = true
      popup()._cardToggle.dispatchEvent(new Event('change', { bubbles: true }))
      type(popup()._urlInput, 'https://example.com/post')

      expect(editor.wysiwyg.querySelector('.kuro-url-card')).not.toBeNull()
      expect(editor.getContent()).toBe('<p>x[[https://example.com/post|]]</p>')
    })

    it('記法を壊す URL は挿入されない（リンクを作らない）', () => {
      editor.setContent('<p>x</p>')
      select(1, 1)
      editor._tabActionBtns.link.click()
      type(popup()._textInput, 'ラベル')
      type(popup()._urlInput, 'https://example.com/a|b')

      expect(editor.wysiwyg.querySelector('a')).toBeNull()
      expect(editor.getContent()).toBe('<p>x</p>')
    })

    it('挿入したリンクは undo で消せる', () => {
      editor.setContent('<p>ここに入れる</p>')
      select(3, 3)
      editor._tabActionBtns.link.click()
      type(popup()._textInput, 'ラベル')
      type(popup()._urlInput, 'https://example.com/z')
      editor._commitSnapshot()
      expect(editor.getContent()).toContain('[[https://example.com/z|ラベル]]')

      editor._undo()
      expect(editor.getContent()).toBe('<p>ここに入れる</p>')
    })

    it('閲覧モードではリンクボタンが無効', () => {
      editor.setMode('view')
      expect(editor._tabActionBtns.link.disabled).toBe(true)
      editor._handleMMenu('link')
      expect(editor.linkEditPopup.isVisible).toBe(false)
    })
  })

  // ── Undo / Redo (自前スナップショット履歴) ─────────────────────────────────

  describe('undo / redo', () => {
    /** MutationObserver → デバウンス を待たずに履歴へ確定させる */
    const commit = () => editor._commitSnapshot()
    /**
     * DOM 直接操作をシミュレートする。テーブル・水平線などの実際の挿入は
     * execFormat('insertHTML') 経由で、テスト環境では execCommand が stub の
     * ため走らない。履歴が見ているのは「wysiwyg の DOM が変わったか」なので、
     * ここでは同じ土俵（DOM を直接いじる）に置き換えて検証する。
     */
    const domEdit = (html) => { editor.wysiwyg.insertAdjacentHTML('beforeend', html) }

    it('DOM 直接操作 (水平線の挿入) を undo で取り消せる', () => {
      editor.setContent('<p>元の本文</p>')
      domEdit('<hr class="kuro-hr">')
      commit()
      expect(editor.getContent()).toContain('<hr')

      editor._undo()
      expect(editor.getContent()).not.toContain('<hr')
      expect(editor.getContent()).toContain('元の本文')
    })

    it('undo した DOM 直接操作を redo でやり直せる', () => {
      editor.setContent('<p>元の本文</p>')
      domEdit('<hr class="kuro-hr">')
      commit()
      editor._undo()
      expect(editor.getContent()).not.toContain('<hr')

      editor._redo()
      expect(editor.getContent()).toContain('<hr')
    })

    it('🗑 のリンク削除も undo で戻る (ブラウザ内蔵履歴には載らない操作)', () => {
      editor.setContent('<ol><li>[[https://example.com/1|出典 1]]</li><li>[[https://example.com/2|出典 2]]</li></ol>')
      const a = editor.wysiwyg.querySelector('a')
      editor.linkEditPopup.open(a)
      editor.linkEditPopup._delBtn.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      commit()
      expect(editor.getContent()).not.toContain('出典 1')

      editor._undo()
      expect(editor.getContent()).toContain('出典 1')
      expect(editor.getContent()).toContain('出典 2')
    })

    it('テーブル挿入 → undo → テーブルが消え、直前の本文が残る', () => {
      editor.setContent('<p>base</p>')
      domEdit(createTableHtml(2, 2))
      commit()
      expect(editor.getContent()).toContain('<table')

      editor._undo()
      expect(editor.getContent()).not.toContain('<table')
      expect(editor.getContent()).toContain('base')
    })

    it('複数手を積んで 1 手ずつ戻れる', () => {
      editor.setContent('<p>0</p>')
      domEdit('<hr class="kuro-hr">');   commit()
      domEdit(createTableHtml(2, 2));    commit()

      editor._undo()   // テーブルだけ取り消し
      expect(editor.getContent()).not.toContain('<table')
      expect(editor.getContent()).toContain('<hr')

      editor._undo()   // 水平線も取り消し
      expect(editor.getContent()).not.toContain('<hr')
      expect(editor.getContent()).toContain('<p>0</p>')
    })

    it('undo 後に新しい編集をすると redo 分は捨てられる', () => {
      editor.setContent('<p>0</p>')
      domEdit('<hr class="kuro-hr">'); commit()
      editor._undo()
      expect(editor.getContent()).not.toContain('<hr')

      domEdit(createTableHtml(2, 2)); commit()
      editor._redo()   // 捨てられた <hr> は戻らない
      expect(editor.getContent()).toContain('<table')
      expect(editor.getContent()).not.toContain('<hr')
    })

    it('setContent は履歴をリセットする（前の文書へは戻さない）', () => {
      editor.setContent('<p>文書 A</p>')
      editor._insertHR(); commit()
      editor.setContent('<p>文書 B</p>')

      editor._undo()
      expect(editor.getContent()).toBe('<p>文書 B</p>')
    })

    it('最初の状態より前には戻らない / 最新より先には進まない', () => {
      editor.setContent('<p>only</p>')
      editor._undo(); editor._undo()
      expect(editor.getContent()).toBe('<p>only</p>')
      editor._redo(); editor._redo()
      expect(editor.getContent()).toBe('<p>only</p>')
    })

    it('undo すると未保存状態になる（保存ボタンが押せる）', () => {
      editor.setContent('<p>x</p>')
      domEdit('<hr class="kuro-hr">'); commit()
      editor._clearDirty()
      expect(editor.saveBtn.disabled).toBe(true)

      editor._undo()
      expect(editor.saveBtn.disabled).toBe(false)
    })

    it('コードブロック textarea の編集も履歴に載り undo で戻る', () => {
      editor.setContent('<p>base</p><pre class="kuro-code"><code>before</code></pre>')
      const ta = editor.wysiwyg.querySelector('.kuro-code__area')
      ta.value = 'after'
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      commit()
      expect(editor.getContent()).toContain('after')

      editor._undo()
      expect(editor.getContent()).toContain('before')
      expect(editor.getContent()).not.toContain('after')
    })

    // ── キャレットの戻り先（表のセル） ──────────────────────────────────────
    // ⚠ 本文先頭からの文字数だけで持つと、セルの境目は左のセルの末尾へ、空のセルは
    //   次の文字のある場所へ、起点（キャレット無し）は本文末尾へ飛んでいた。
    const TABLE3 = '<table class="kuro-table"><tbody><tr><td>AB</td><td>CD</td><td>EF</td></tr></tbody></table><p>after</p>'
    const cells = () => [...editor.wysiwyg.querySelectorAll('td')]
    const caretAt = (node, offset) => window.getSelection().setBaseAndExtent(node, offset, node, offset)
    const caretCell = () => {
      const n = window.getSelection().anchorNode
      return (n instanceof Element ? n : n?.parentElement)?.closest('td')
    }

    it('空にしたセルへ undo で戻ると、キャレットはそのセルに入る', () => {
      editor.setContent(TABLE3)
      const mid = cells()[1]
      mid.innerHTML = '<br>'; caretAt(mid, 0); commit()          // 真ん中のセルを空に
      mid.textContent = 'xy'; caretAt(mid.firstChild, 2); commit()

      editor._undo()
      expect(cells().map((c) => c.textContent)).toEqual(['AB', '', 'EF'])
      expect(caretCell()).toBe(cells()[1])
    })

    it('セルの先頭にあったキャレットは、左のセルの末尾ではなくそのセルへ戻る', () => {
      editor.setContent(TABLE3)
      cells()[1].firstChild.data = 'CDz'; caretAt(cells()[1].firstChild, 0); commit()
      cells()[1].firstChild.data = 'CDzz'; caretAt(cells()[1].firstChild, 4); commit()

      editor._undo()
      expect(caretCell()).toBe(cells()[1])
      expect(window.getSelection().anchorOffset).toBe(0)
    })

    it('起点まで undo しても表の外へ飛ばず、取り消した場所に残る', () => {
      editor.setContent(TABLE3)
      cells()[1].firstChild.data = 'CDz'; caretAt(cells()[1].firstChild, 3); commit()

      editor._undo()
      expect(cells()[1].textContent).toBe('CD')
      expect(caretCell()).toBe(cells()[1])
    })

    it('AI 由来 HTML の正規化で先行構造が変わっても undo のキャレットは編集ブロックに残る', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), {
        blockIds: true,
        // 先頭の bare div 外枠は getContent() で外れる。従来の文書全体の
        // 行番号は、生 DOM=4 番目 → 復元 DOM=3 番目となり本文末尾へ飛んだ。
        initialContent:
          '<div data-bid="lead"><p>one</p><p>two</p></div>' +
          '<p data-bid="target">abcdef</p>',
      })
      const target = ed.wysiwyg.querySelector('[data-bid="target"]')
      target.firstChild.data = 'abcdf' // e を削除した直後
      caretAt(target.firstChild, 4)
      ed._commitSnapshot()

      ed._undo()

      const restored = ed.wysiwyg.querySelector('[data-bid="target"]')
      expect(restored.textContent).toBe('abcdef')
      expect(restored.contains(window.getSelection().anchorNode)).toBe(true)
      expect(window.getSelection().anchorOffset).toBe(4)
    })

    it('閲覧モードでは undo / redo が効かない', () => {
      editor.setContent('<p>base</p>')
      domEdit('<hr class="kuro-hr">'); commit()
      editor.setMode('view')

      editor._undo()
      expect(editor.getContent()).toContain('<hr')
    })
  })

  // ── 閲覧モード (view) ───────────────────────────────────────────────────────

  describe('view mode (閲覧・編集不可)', () => {
    const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

    it('タブは 編集 / 閲覧 / HTML の 3 つ', () => {
      const tabs = [...editor.root.querySelectorAll('.kuro-tab')].map((t) => t.getAttribute('data-tab'))
      expect(tabs).toEqual(['wysiwyg', 'view', 'source'])
    })

    it('閲覧タブ → contenteditable を切り、編集アクションを無効化する', () => {
      click(editor.tabView)
      expect(editor.getMode()).toBe('view')
      expect(editor.wysiwyg.getAttribute('contenteditable')).toBe('false')
      expect(editor.tabView.classList.contains('kuro-tab--active')).toBe(true)
      expect(editor.tabWysiwyg.classList.contains('kuro-tab--active')).toBe(false)
      expect(editor._tabActionBtns.table.disabled).toBe(true)
      expect(editor._mmenuBtns.media.disabled).toBe(true)
      expect(editor._tabUndoBtn.disabled).toBe(true)

      click(editor.tabWysiwyg)
      expect(editor.wysiwyg.getAttribute('contenteditable')).toBe('true')
      expect(editor._tabActionBtns.table.disabled).toBe(false)
      expect(editor._mmenuBtns.media.disabled).toBe(false)
    })

    it('編集 ⇔ 閲覧 の往復で本文が失われない (sourceArea で上書きしない)', () => {
      editor.setContent('<p>生きている本文</p>')
      click(editor.tabView)
      expect(editor.wysiwyg.textContent).toContain('生きている本文')
      click(editor.tabWysiwyg)
      expect(editor.getContent()).toBe('<p>生きている本文</p>')
    })

    it('閲覧モードのリンククリック → 遷移せず確認ダイアログが出る（編集ポップアップは出ない）', () => {
      editor.setContent('<p>[[https://example.com/post|記事]]</p>')
      click(editor.tabView)

      const a = editor.wysiwyg.querySelector('a')
      const e = new MouseEvent('click', { bubbles: true, cancelable: true })
      a.dispatchEvent(e)

      expect(e.defaultPrevented).toBe(true)
      expect(editor.linkOpenDialog.isVisible).toBe(true)
      expect(editor.linkOpenDialog._url.textContent).toContain('https://example.com/post')
      expect(editor.linkEditPopup.isVisible).toBe(false)
    })

    it('URL カードでもダイアログの表示は URL 1 行だけ（カード内のテキストを連結しない）', () => {
      editor.setContent('<p>[[https://kuro.boo/|]]</p>')
      click(editor.tabView)
      click(editor.wysiwyg.querySelector('.kuro-url-card'))

      const box = editor.linkOpenDialog._box
      expect(editor.linkOpenDialog._url.textContent).toBe('https://kuro.boo/')
      // カードのタイトル / ↗ が混ざった行が残っていないこと
      expect(box.textContent).not.toContain('↗ https')
      expect(box.textContent).not.toContain('kuro.boohttps')
    })

    it('確認ダイアログ: 開く → window.open / キャンセル → 何もしない', () => {
      const open = vi.spyOn(window, 'open').mockImplementation(() => null)
      editor.setContent('<p>[[https://example.com/post|記事]]</p>')
      click(editor.tabView)

      click(editor.wysiwyg.querySelector('a'))
      click(editor.linkOpenDialog._cancelBtn)
      expect(open).not.toHaveBeenCalled()
      expect(editor.linkOpenDialog.isVisible).toBe(false)

      click(editor.wysiwyg.querySelector('a'))
      click(editor.linkOpenDialog._openBtn)
      expect(open).toHaveBeenCalledWith('https://example.com/post', '_blank', 'noopener')
      expect(editor.linkOpenDialog.isVisible).toBe(false)
      open.mockRestore()
    })

    it('閲覧モードの URL カードも編集ポップアップではなく確認ダイアログ', () => {
      editor.setContent('<p>[[https://example.com/post|]]</p>')
      click(editor.tabView)

      click(editor.wysiwyg.querySelector('.kuro-url-card'))
      expect(editor.linkOpenDialog.isVisible).toBe(true)
      expect(editor.linkEditPopup.isVisible).toBe(false)
    })

    it('閲覧モードでは選択しても書式ポップアップ (popm) が出ない', () => {
      editor.setContent('<p>選択されるテキスト</p>')
      click(editor.tabView)

      const p = editor.wysiwyg.querySelector('p')
      window.getSelection().setBaseAndExtent(p.firstChild, 0, p.firstChild, 5)
      editor.wysiwyg.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))

      expect(editor.popm.el.classList.contains('kuro-popm--visible')).toBe(false)
    })

    it('閲覧モードではコードブロックの textarea も編集不可 (readOnly)', () => {
      editor.setContent('<pre class="kuro-code"><code>const a = 1</code></pre>')
      const ta = editor.wysiwyg.querySelector('.kuro-code__area')
      expect(ta).not.toBeNull()
      expect(ta.readOnly).toBe(false)

      click(editor.tabView)
      expect(ta.readOnly).toBe(true)
      click(editor.tabWysiwyg)
      expect(ta.readOnly).toBe(false)
    })

    it('閲覧モード中に setContent されたコードブロックも readOnly で張られる', () => {
      click(editor.tabView)
      editor.setContent('<pre class="kuro-code"><code>const a = 1</code></pre>')
      expect(editor.wysiwyg.querySelector('.kuro-code__area').readOnly).toBe(true)
    })

    it('閲覧モードでは挿入 API (_handleMMenu) を呼んでも本文が変わらない', () => {
      editor.setContent('<p>Hello</p>')
      click(editor.tabView)
      editor._handleMMenu('table')
      editor._handleMMenu('hr')
      expect(editor.wysiwyg.querySelector('table')).toBeNull()
      expect(editor.wysiwyg.querySelector('hr')).toBeNull()
    })

    it('閲覧モードではメディアのドロップを受け付けない', () => {
      const onMediaUpload = vi.fn()
      const ed = new KuroEditor(makeMount(), { initialContent: '<p>Hi</p>', onMediaUpload })
      ed.setMode('view')

      const file = new File(['x'], 'a.png', { type: 'image/png' })
      const drop = new Event('drop', { bubbles: true, cancelable: true })
      drop.dataTransfer = { files: [file], types: ['Files'] }
      ed.wysiwyg.dispatchEvent(drop)

      expect(onMediaUpload).not.toHaveBeenCalled()
      expect(ed.wysiwyg.querySelector('figure')).toBeNull()
      expect(drop.defaultPrevented).toBe(true)   // ブラウザにファイルを開かせもしない
    })

    it('閲覧モードでは表のセルも打てない(保存の形は contenteditable="true" のまま)', () => {
      const html = '<table class="kuro-table"><tbody><tr><td contenteditable="true">a</td></tr></tbody></table>'
      const ed = new KuroEditor(makeMount(), { initialContent: html })
      ed.setMode('view')
      expect(ed.wysiwyg.querySelector('td').getAttribute('contenteditable')).toBe('false')
      expect(ed.getContent()).toContain('contenteditable="true"')
      ed.setContent(html)   // 閲覧中に差し替えても
      expect(ed.wysiwyg.querySelector('td').getAttribute('contenteditable')).toBe('false')
      ed.setMode('wysiwyg')
      expect(ed.wysiwyg.querySelector('td').getAttribute('contenteditable')).toBe('true')
    })

    it('閲覧モードでは画像ペーストも挿入しない', () => {
      const onMediaUpload = vi.fn()
      const ed = new KuroEditor(makeMount(), { initialContent: '<p>Hi</p>', onMediaUpload })
      ed.setMode('view')

      const file = new File(['x'], 'a.png', { type: 'image/png' })
      const paste = new Event('paste', { bubbles: true, cancelable: true })
      paste.clipboardData = { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }] }
      ed.wysiwyg.dispatchEvent(paste)

      expect(onMediaUpload).not.toHaveBeenCalled()
      expect(ed.wysiwyg.querySelector('figure')).toBeNull()
    })

    it('閲覧モードでは列幅ドラッグ (TableResizer) が始まらない', () => {
      click(editor.tabView)
      expect(editor.tableResizer._enabled).toBe(false)
      click(editor.tabWysiwyg)
      expect(editor.tableResizer._enabled).toBe(true)
    })
  })

  // ── URL カードの豪華表示 (onFetchUrlMeta / 2 段階表示) ───────────────────────

  describe('URL card enhancement (onFetchUrlMeta)', () => {
    const flush = () => new Promise((r) => setTimeout(r, 0))

    it('default: no onFetchUrlMeta → card stays as the simple hostname display', async () => {
      editor.setContent('<p>[[https://example.com/post|]]</p>')
      await flush()
      const card = editor.wysiwyg.querySelector('.kuro-url-card')
      expect(card.classList.contains('kuro-url-card--rich')).toBe(false)
      expect(card.querySelector('.kuro-url-card__favicon')).toBeNull()
      expect(card.querySelector('.kuro-url-card__title').textContent).toBe('example.com')
    })

    it('step 1 is synchronous (simple card) then step 2 upgrades in place', async () => {
      document.body.innerHTML = ''
      const onFetchUrlMeta = vi.fn(async () => ({
        title: '記事タイトル',
        description: '記事の説明文',
        favicon: 'https://example.com/favicon.ico',
        image: 'https://example.com/og.png',
      }))
      const ed = new KuroEditor(makeMount(), { onFetchUrlMeta })
      ed.setContent('<p>[[https://example.com/post|]]</p>')
      // 同期直後: 簡易表示（ホスト名）でありネットワークを待っていない
      const card = ed.wysiwyg.querySelector('.kuro-url-card')
      expect(card.classList.contains('kuro-url-card--rich')).toBe(false)
      expect(card.querySelector('.kuro-url-card__title').textContent).toBe('example.com')
      // 非同期解決後: 豪華表示に差し替わる
      await flush()
      expect(onFetchUrlMeta).toHaveBeenCalledWith('https://example.com/post')
      expect(card.classList.contains('kuro-url-card--rich')).toBe(true)
      expect(card.querySelector('.kuro-url-card__title').textContent).toBe('記事タイトル')
      expect(card.querySelector('.kuro-url-card__desc').textContent).toBe('記事の説明文')
      expect(card.querySelector('.kuro-url-card__favicon').getAttribute('src')).toBe('https://example.com/favicon.ico')
      expect(card.querySelector('.kuro-url-card__thumb').getAttribute('src')).toBe('https://example.com/og.png')
    })

    it('enhancement is presentational only — getContent still returns [[slug|]]', async () => {
      document.body.innerHTML = ''
      const onFetchUrlMeta = vi.fn(async () => ({ title: 'T', favicon: 'https://x/f.ico' }))
      const ed = new KuroEditor(makeMount(), { onFetchUrlMeta })
      ed.setContent('<p>[[https://example.com/post|]]</p>')
      await flush()
      expect(ed.wysiwyg.querySelector('.kuro-url-card--rich')).not.toBeNull()
      expect(ed.getContent()).toBe('<p>[[https://example.com/post|]]</p>')
    })

    it('enhancement does not mark the document dirty', async () => {
      document.body.innerHTML = ''
      const onDirty = vi.fn()
      const onFetchUrlMeta = vi.fn(async () => ({ title: 'T' }))
      const ed = new KuroEditor(makeMount(), { onFetchUrlMeta, onDirty })
      ed.setContent('<p>[[https://example.com/post|]]</p>')
      await flush()
      expect(ed.wysiwyg.querySelector('.kuro-url-card--rich')).not.toBeNull()
      expect(ed.isDirty()).toBe(false)
      expect(onDirty).not.toHaveBeenCalled()
    })

    it('caches per slug — the same URL is fetched only once across re-renders', async () => {
      document.body.innerHTML = ''
      const onFetchUrlMeta = vi.fn(async () => ({ title: 'T' }))
      const ed = new KuroEditor(makeMount(), { onFetchUrlMeta })
      ed.setContent('<p>[[https://example.com/post|]]</p>')
      await flush()
      ed.setContent('<p>[[https://example.com/post|]]</p>')  // 再描画
      await flush()
      expect(onFetchUrlMeta).toHaveBeenCalledTimes(1)
    })

    it('null / failed fetch keeps the simple card (no crash)', async () => {
      document.body.innerHTML = ''
      const onFetchUrlMeta = vi.fn(async () => { throw new Error('network') })
      const ed = new KuroEditor(makeMount(), { onFetchUrlMeta })
      ed.setContent('<p>[[https://example.com/post|]]</p>')
      await flush()
      const card = ed.wysiwyg.querySelector('.kuro-url-card')
      expect(card).not.toBeNull()
      expect(card.classList.contains('kuro-url-card--rich')).toBe(false)
      expect(card.querySelector('.kuro-url-card__title').textContent).toBe('example.com')
    })

    it('escapes untrusted fetched title/description (XSS-safe)', async () => {
      document.body.innerHTML = ''
      const onFetchUrlMeta = vi.fn(async () => ({ title: '<img src=x onerror=alert(1)>hi' }))
      const ed = new KuroEditor(makeMount(), { onFetchUrlMeta })
      ed.setContent('<p>[[https://example.com/post|]]</p>')
      await flush()
      const titleEl = ed.wysiwyg.querySelector('.kuro-url-card__title')
      // タグとして解釈されず、テキストとして入る
      expect(titleEl.querySelector('img')).toBeNull()
      expect(titleEl.textContent).toBe('<img src=x onerror=alert(1)>hi')
    })

    it('drops non-http(s) favicon/image URLs (only safe schemes rendered)', async () => {
      document.body.innerHTML = ''
      const onFetchUrlMeta = vi.fn(async () => ({
        title: 'T', favicon: 'javascript:alert(1)', image: 'ftp://x/y.png',
      }))
      const ed = new KuroEditor(makeMount(), { onFetchUrlMeta })
      ed.setContent('<p>[[https://example.com/post|]]</p>')
      await flush()
      const card = ed.wysiwyg.querySelector('.kuro-url-card')
      expect(card.querySelector('.kuro-url-card__favicon')).toBeNull()  // 不正 → 内蔵 SVG のまま
      expect(card.querySelector('.kuro-url-card__thumb')).toBeNull()
      expect(card.querySelector('.kuro-url-card__icon svg')).not.toBeNull()
    })

    // og:image / favicon は外部サイトの資産で、消える・落ちる・ブロックされるのが
    // 日常。ブラウザ標準の壊れ画像アイコンを晒さず、決まった見た目に倒す。
    describe('画像が読めなかったとき (error イベント)', () => {
      const richCard = async () => {
        document.body.innerHTML = ''
        const onFetchUrlMeta = vi.fn(async () => ({
          title: 'T', description: 'D',
          favicon: 'https://example.com/favicon.ico',
          image: 'https://example.com/og.png',
        }))
        const ed = new KuroEditor(makeMount(), { onFetchUrlMeta })
        ed.setContent('<p>[[https://example.com/post|]]</p>')
        await flush()
        return ed
      }

      it('サムネイルは要素ごと消える（カード本体は残る）', async () => {
        const ed = await richCard()
        const thumb = ed.wysiwyg.querySelector('.kuro-url-card__thumb')
        expect(thumb).not.toBeNull()
        thumb.dispatchEvent(new Event('error'))   // 読込み失敗（bubbles しない → capture で拾う）

        expect(ed.wysiwyg.querySelector('.kuro-url-card__thumb')).toBeNull()
        const card = ed.wysiwyg.querySelector('.kuro-url-card')
        expect(card).not.toBeNull()
        expect(card.querySelector('.kuro-url-card__title').textContent).toBe('T')
        expect(card.querySelector('.kuro-url-card__arrow')).not.toBeNull()
      })

      it('favicon は既定の内蔵アイコンへ戻る', async () => {
        const ed = await richCard()
        const fav = ed.wysiwyg.querySelector('.kuro-url-card__favicon')
        fav.dispatchEvent(new Event('error'))

        const icon = ed.wysiwyg.querySelector('.kuro-url-card__icon')
        expect(icon.querySelector('.kuro-url-card__favicon')).toBeNull()
        expect(icon.querySelector('svg')).not.toBeNull()
      })

      it('読込み失敗は編集ではない — 未保存にしない', async () => {
        const ed = await richCard()
        ed.wysiwyg.querySelector('.kuro-url-card__thumb').dispatchEvent(new Event('error'))
        ed.wysiwyg.querySelector('.kuro-url-card__favicon').dispatchEvent(new Event('error'))
        await flush()   // MutationObserver は非同期配信
        expect(ed.isDirty()).toBe(false)
        expect(ed.saveBtn.disabled).toBe(true)
      })

      it('保存フォーマットは変わらない（[[slug|]] のまま）', async () => {
        const ed = await richCard()
        ed.wysiwyg.querySelector('.kuro-url-card__thumb').dispatchEvent(new Event('error'))
        expect(ed.getContent()).toBe('<p>[[https://example.com/post|]]</p>')
      })

      it('メディア (`[[…]]`) の壊れ表示は従来どおり（カードの扱いに巻き込まれない）', async () => {
        document.body.innerHTML = ''
        const ed = new KuroEditor(makeMount())
        ed.setContent('<p>[[https://example.com/a.png]]</p>')
        await flush()
        const media = ed.wysiwyg.querySelector('.kuro-media')
        expect(media).not.toBeNull()
        media.dispatchEvent(new Event('error'))
        expect(ed.wysiwyg.querySelector('.kuro-media-broken')).not.toBeNull()
      })
    })
  })

  // ── テーブルの結合/分割 (rowspan/colspan を跨いだ論理列マッピング) ──────────────
  // 回帰対象: 既にどこかに rowspan/colspan があるテーブルで ↓結合 を押すと、
  // cellIndex ベースの実装は「隣の行の物理的に同じインデックスのセル」という
  // 無関係なセルを結合してしまい、テーブル全体がズレて壊れていた。

  describe('table merge/split (rowspan/colspan-aware)', () => {
    const putCaretIn = (cell) => {
      window.getSelection().setBaseAndExtent(cell, 0, cell, 0)
    }

    it('↓結合: 既に rowspan があると隣の行は無関係なセルを巻き込んでいた — 正しい行まで正しく結合する', () => {
      editor.wysiwyg.innerHTML =
        '<table class="kuro-table"><tbody>' +
          '<tr><td>1</td><td>Model A</td><td rowspan="2">Anthropic</td><td>クローズド</td><td>80%</td></tr>' +
          '<tr><td>2</td><td>Model B</td><td>クローズド</td><td>77%</td></tr>' +
        '</tbody></table>'
      const row0 = editor.wysiwyg.querySelectorAll('tr')[0]
      putCaretIn(row0.cells[3])   // row0's "クローズド" (physically index 3, logical col 3)
      editor.tableManager._mergeDown()

      const rows = editor.wysiwyg.querySelectorAll('tr')
      // row0's クローズド absorbs row1's own クローズド (same logical column) —
      // NOT row1's score cell, which the old cellIndex-based code would have hit.
      expect(Array.from(rows[0].cells).map(c => c.textContent)).toEqual(['1', 'Model A', 'Anthropic', 'クローズドクローズド', '80%'])
      expect(rows[0].cells[3].getAttribute('rowspan')).toBe('2')
      // row1 keeps its own untouched cells — no column got shifted or eaten.
      expect(Array.from(rows[1].cells).map(c => c.textContent)).toEqual(['2', 'Model B', '77%'])
    })

    it('↓結合: 結合先が無い(表の下端)場合は何もしない', () => {
      editor.wysiwyg.innerHTML =
        '<table class="kuro-table"><tbody><tr><td>A</td></tr></tbody></table>'
      const cell = editor.wysiwyg.querySelector('td')
      putCaretIn(cell)
      editor.tableManager._mergeDown()
      expect(cell.getAttribute('rowspan')).toBeNull()
      expect(cell.textContent).toBe('A')
    })

    it('結合→: 同じ行内の隣接セルを結合する', () => {
      editor.wysiwyg.innerHTML =
        '<table class="kuro-table"><tbody><tr><td>A</td><td>B</td><td>C</td></tr></tbody></table>'
      const cells = editor.wysiwyg.querySelectorAll('td')
      putCaretIn(cells[0])
      editor.tableManager._mergeRight()
      const row = editor.wysiwyg.querySelector('tr')
      expect(Array.from(row.cells).map(c => c.textContent)).toEqual(['AB', 'C'])
      expect(row.cells[0].getAttribute('colspan')).toBe('2')
    })

    it('↓結合 → ↓分割 は元のセル数に戻る（分割で挿入するセルは正しい論理列に入る）', () => {
      editor.wysiwyg.innerHTML =
        '<table class="kuro-table"><tbody>' +
          '<tr><td>A</td><td>B</td><td>C</td></tr>' +
          '<tr><td>D</td><td>E</td><td>F</td></tr>' +
        '</tbody></table>'
      const rows = editor.wysiwyg.querySelectorAll('tr')
      putCaretIn(rows[0].cells[1])   // "B"
      editor.tableManager._mergeDown()
      expect(rows[0].cells[1].textContent).toBe('BE')
      expect(Array.from(rows[1].cells).map(c => c.textContent)).toEqual(['D', 'F'])

      putCaretIn(rows[0].cells[1])
      editor.tableManager._splitDown()
      expect(rows[0].cells[1].getAttribute('rowspan')).toBeNull()
      expect(Array.from(rows[1].cells).map(c => c.textContent)).toEqual(['D', '', 'F'])
    })

    it('マージボタンは矩形にならない相手には無効化される（表の右下角セル）', () => {
      editor.wysiwyg.innerHTML =
        '<table class="kuro-table"><tbody>' +
          '<tr><td>A</td><td>B</td></tr>' +
          '<tr><td>C</td><td>D</td></tr>' +
        '</tbody></table>'
      const cells = editor.wysiwyg.querySelectorAll('td')
      putCaretIn(cells[3])   // "D" — bottom-right corner, nothing below/right
      editor.tableManager._updateMergeSplitBtns()
      expect(editor.tableManager._mergeDownBtn.disabled).toBe(true)
      expect(editor.tableManager._mergeRightBtn.disabled).toBe(true)
    })

    it('列幅リサイズの colgroup は 1 行目に colspan があっても論理列数で作られる', () => {
      // 回帰対象: _initColWidths が firstRow.cells.length を列数として使っていた
      // ため、1 行目に結合セルがあると <col> が論理列より少なく作られ、結合
      // セル以降の全列で幅指定がズレていた。
      editor.wysiwyg.innerHTML =
        '<table class="kuro-table"><tbody>' +
          '<tr><td colspan="2">Merged AB</td><td>C</td></tr>' +
          '<tr><td>D</td><td>E</td><td>F</td></tr>' +
        '</tbody></table>'
      const table = editor.wysiwyg.querySelector('table')
      editor.tableResizer._table = table
      const widths = editor.tableResizer._initColWidths()

      const cg = table.querySelector('colgroup')
      expect(cg).not.toBeNull()
      expect(cg.children.length).toBe(3)   // 論理列は 3(physical first row は 2 セル)
      expect(widths.length).toBe(3)
    })
  })

  describe('table — 行 / 列の挿入', () => {
    // 各行が論理グリッドで埋めているマス数。rowspan/colspan を解決した実像なので、
    // 全行で揃っていなければ（＝穴やはみ出しがあれば）その表は壊れている
    const gridCols = (table) =>
      buildTableGrid(table).grid.map((row) => row.filter(Boolean).length)

    const setTable = (html) => {
      editor.wysiwyg.innerHTML = html
      const table = editor.wysiwyg.querySelector('table')
      editor.tableInserter.activeTable = table
      return table
    }

    const text     = (table) => Array.from(table.querySelectorAll('tr'))
      .map((tr) => Array.from(tr.cells).map((c) => c.textContent))
    const colWidths = (table) => Array.from(table.querySelectorAll('col'))
      .map((c) => parseFloat(c.style.width))

    // 端の挿入・削除は「片側に隣接セルが無い」ぶん実装の分岐が違う
    // （挿入は ref セルが無くて appendChild へ落ちる / 削除は colgroup の
    //  先頭・末尾を触る）ので、中央とは別に押さえる。
    const grid3x3 = () => setTable(
      '<table class="kuro-table"><colgroup>' +
        '<col style="width:50%"><col style="width:30%"><col style="width:20%">' +
      '</colgroup><tbody>' +
        '<tr><td>A</td><td>B</td><td>C</td></tr>' +
        '<tr><td>D</td><td>E</td><td>F</td></tr>' +
        '<tr><td>G</td><td>H</td><td>I</td></tr>' +
      '</tbody></table>')

    it('列を足すと colgroup にも <col> が増える（幅の合計は 100% のまま）', () => {
      // 回帰対象: 列幅をドラッグすると colgroup + table-layout:fixed になる。
      // <col> を足さずに列だけ足すと新しい列の幅が 0 になり表が壊れていた。
      const table = setTable(
        '<table class="kuro-table"><colgroup>' +
          '<col style="width:50%"><col style="width:30%"><col style="width:20%">' +
        '</colgroup><tbody>' +
          '<tr><td>A</td><td>B</td><td>C</td></tr>' +
          '<tr><td>D</td><td>E</td><td>F</td></tr>' +
        '</tbody></table>')

      editor.tableInserter._insertCol(1)

      expect(gridCols(table)).toEqual([4, 4])
      const cols = Array.from(table.querySelectorAll('col'))
      expect(cols.length).toBe(4)
      const widths = cols.map((c) => parseFloat(c.style.width))
      expect(widths.every((w) => w > 0)).toBe(true)
      expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 3)
      // 既存列の比率は保たれる (50:30:20 → 相対比は不変)
      expect(widths[0] / widths[3]).toBeCloseTo(50 / 20, 3)
    })

    it('colgroup が無い表（列幅未調整）はそのまま列だけ増える', () => {
      const table = setTable(
        '<table class="kuro-table"><tbody>' +
          '<tr><td>A</td><td>B</td></tr>' +
          '<tr><td>C</td><td>D</td></tr>' +
        '</tbody></table>')
      editor.tableInserter._insertCol(2)   // 右端に追加
      expect(gridCols(table)).toEqual([3, 3])
      expect(table.querySelector('colgroup')).toBeNull()
      expect(Array.from(table.querySelectorAll('tr')[0].cells).map(c => c.textContent))
        .toEqual(['A', 'B', ''])
    })

    it('rowspan があっても各行の列数が揃う（cells[i] は i 列目ではない）', () => {
      // 回帰対象: row.cells[index] で挿していたため、rowspan で物理セルが
      // 少ない行だけ挿入位置がズレる / 挿さらないで表がガタガタになっていた。
      const table = setTable(
        '<table class="kuro-table"><tbody>' +
          '<tr><td rowspan="2">A</td><td>B</td><td>C</td></tr>' +
          '<tr><td>E</td><td>F</td></tr>' +
        '</tbody></table>')

      editor.tableInserter._insertCol(1)   // 結合セルの右隣に 1 列

      expect(gridCols(table)).toEqual([4, 4])
      const rows = table.querySelectorAll('tr')
      // 新しい空セルは A の直後 / E の手前＝同じ論理列に入る
      expect(Array.from(rows[0].cells).map(c => c.textContent)).toEqual(['A', '', 'B', 'C'])
      expect(Array.from(rows[1].cells).map(c => c.textContent)).toEqual(['', 'E', 'F'])
      expect(rows[0].cells[0].getAttribute('rowspan')).toBe('2')
    })

    it('境界をまたぐ colspan セルは分割せず 1 列ぶん広げる', () => {
      const table = setTable(
        '<table class="kuro-table"><tbody>' +
          '<tr><td colspan="2">AB</td><td>C</td></tr>' +
          '<tr><td>D</td><td>E</td><td>F</td></tr>' +
        '</tbody></table>')

      editor.tableInserter._insertCol(1)   // AB の内側の境界

      expect(gridCols(table)).toEqual([4, 4])
      const rows = table.querySelectorAll('tr')
      expect(rows[0].cells[0].getAttribute('colspan')).toBe('3')   // 割らずに広げた
      expect(rows[0].cells[0].textContent).toBe('AB')
      expect(Array.from(rows[1].cells).map(c => c.textContent)).toEqual(['D', '', 'E', 'F'])
    })

    it('行の挿入: 境界をまたぐ rowspan セルは分割せず 1 行ぶん伸ばす', () => {
      const table = setTable(
        '<table class="kuro-table"><tbody>' +
          '<tr><td rowspan="2">A</td><td>B</td></tr>' +
          '<tr><td>D</td></tr>' +
        '</tbody></table>')

      editor.tableInserter._insertRow(1)   // A がまたぐ境界

      const rows = table.querySelectorAll('tr')
      expect(rows.length).toBe(3)
      expect(rows[0].cells[0].getAttribute('rowspan')).toBe('3')
      // 新しい行は A に覆われる列を除いた 1 セルだけ
      expect(Array.from(rows[1].cells).map(c => c.textContent)).toEqual([''])
      expect(gridCols(table)).toEqual([2, 2, 2])   // どの行も rowspan 込みで 2 列ぶん埋まる
    })

    it('行の挿入: 末尾に足すと列数の揃った行が増える', () => {
      const table = setTable(
        '<table class="kuro-table"><tbody>' +
          '<tr><td>A</td><td>B</td><td>C</td></tr>' +
        '</tbody></table>')
      editor.tableInserter._insertRow(1)
      expect(gridCols(table)).toEqual([3, 3])
    })

    // ── 端（先頭 / 最後）の挿入 ────────────────────────────────────────────
    it('列の挿入: 先頭に足すと全行の左端に入り、<col> も先頭に増える', () => {
      const table = grid3x3()
      editor.tableInserter._insertCol(0)

      expect(gridCols(table)).toEqual([4, 4, 4])
      expect(text(table)).toEqual([
        ['', 'A', 'B', 'C'],
        ['', 'D', 'E', 'F'],
        ['', 'G', 'H', 'I'],
      ])
      const w = colWidths(table)
      expect(w.length).toBe(4)
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 3)
      expect(w[0]).toBeCloseTo(25, 3)                 // 新しい列は 1/(n+1)
      expect(w[1] / w[3]).toBeCloseTo(50 / 20, 3)     // 既存列の比率は不変
    })

    it('列の挿入: 末尾に足すと全行の右端に入り、<col> も末尾に増える', () => {
      const table = grid3x3()
      editor.tableInserter._insertCol(3)   // 列数 = 3 → 右端の境界

      expect(gridCols(table)).toEqual([4, 4, 4])
      expect(text(table)).toEqual([
        ['A', 'B', 'C', ''],
        ['D', 'E', 'F', ''],
        ['G', 'H', 'I', ''],
      ])
      const w = colWidths(table)
      expect(w.length).toBe(4)
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 3)
      expect(w[3]).toBeCloseTo(25, 3)                 // 新しい列は末尾
      expect(w[0] / w[2]).toBeCloseTo(50 / 20, 3)
    })

    it('行の挿入: 先頭 / 末尾に足すと空行がその位置に入る', () => {
      const table = grid3x3()
      editor.tableInserter._insertRow(0)
      expect(text(table)[0]).toEqual(['', '', ''])
      expect(text(table)[1]).toEqual(['A', 'B', 'C'])

      editor.tableInserter._insertRow(table.querySelectorAll('tr').length)
      const rows = text(table)
      expect(rows.length).toBe(5)
      expect(rows[3]).toEqual(['G', 'H', 'I'])
      expect(rows[4]).toEqual(['', '', ''])
      expect(gridCols(table)).toEqual([3, 3, 3, 3, 3])
      // 行の増減は <col> に関係しない
      expect(colWidths(table).length).toBe(3)
    })
  })

  describe('table — 行 / 列の削除（先頭 / 最後）', () => {
    const gridCols = (table) =>
      buildTableGrid(table).grid.map((row) => row.filter(Boolean).length)
    const text = (table) => Array.from(table.querySelectorAll('tr'))
      .map((tr) => Array.from(tr.cells).map((c) => c.textContent))
    const colWidths = (table) => Array.from(table.querySelectorAll('col'))
      .map((c) => parseFloat(c.style.width))

    // 削除はツールバーの「−」= カーソルのあるセルが対象
    const setTable = (html) => {
      editor.wysiwyg.innerHTML = html
      const table = editor.wysiwyg.querySelector('table')
      editor.tableInserter.activeTable = table
      return table
    }
    const grid3x3 = () => setTable(
      '<table class="kuro-table"><colgroup>' +
        '<col style="width:50%"><col style="width:30%"><col style="width:20%">' +
      '</colgroup><tbody>' +
        '<tr><td>A</td><td>B</td><td>C</td></tr>' +
        '<tr><td>D</td><td>E</td><td>F</td></tr>' +
        '<tr><td>G</td><td>H</td><td>I</td></tr>' +
      '</tbody></table>')
    const cursorAt = (table, r, c) => {
      editor.tableInserter._currentCell = table.querySelectorAll('tr')[r].cells[c]
    }

    it('列の削除: 先頭列を消すと <col> も 1 本減り、幅は残りへ配分される', () => {
      const table = grid3x3()
      cursorAt(table, 1, 0)
      editor.tableInserter._deleteCol()

      expect(gridCols(table)).toEqual([2, 2, 2])
      expect(text(table)).toEqual([['B', 'C'], ['E', 'F'], ['H', 'I']])
      const w = colWidths(table)
      expect(w.length).toBe(2)
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 3)
      expect(w[0] / w[1]).toBeCloseTo(30 / 20, 3)   // 残った列の比率は不変
    })

    it('列の削除: 最後の列を消しても表と <col> が揃ったまま', () => {
      const table = grid3x3()
      cursorAt(table, 0, 2)
      editor.tableInserter._deleteCol()

      expect(gridCols(table)).toEqual([2, 2, 2])
      expect(text(table)).toEqual([['A', 'B'], ['D', 'E'], ['G', 'H']])
      const w = colWidths(table)
      expect(w.length).toBe(2)
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 3)
      expect(w[0] / w[1]).toBeCloseTo(50 / 30, 3)
    })

    // 結合のある表: 上から rowspan で垂れている行では、その行の物理セルの
    // 並びと論理列がずれる。列を消すとき別の列のセルまで消えて表が崩れていた
    it('列の削除: 先頭列に rowspan があっても、下の行の別の列を消さない', () => {
      const table = setTable('<table><tbody>' +
        '<tr><td rowspan="2">A</td><td>B</td><td>C</td></tr>' +
        '<tr><td>E</td><td>F</td></tr>' +
        '<tr><td>G</td><td>H</td><td>I</td></tr></tbody></table>')
      cursorAt(table, 2, 0)
      editor.tableInserter._deleteCol()
      expect(text(table)).toEqual([['B', 'C'], ['E', 'F'], ['H', 'I']])
      expect(gridCols(table)).toEqual([2, 2, 2])
    })

    it('列の削除: 左に rowspan がある行で 2 列目を消しても列が揃う', () => {
      const table = setTable('<table><tbody>' +
        '<tr><td rowspan="2">A</td><td>B</td><td>C</td></tr>' +
        '<tr><td>E</td><td>F</td></tr>' +
        '<tr><td>G</td><td>H</td><td>I</td></tr></tbody></table>')
      cursorAt(table, 1, 0)          // E（論理列 1）
      editor.tableInserter._deleteCol()
      expect(text(table)).toEqual([['A', 'C'], ['F'], ['G', 'I']])
      expect(gridCols(table)).toEqual([2, 2, 2])
    })

    it('列の削除: colspan で覆われた列は colspan を 1 減らす', () => {
      const table = setTable('<table><tbody>' +
        '<tr><td colspan="2">AB</td><td>C</td></tr>' +
        '<tr><td>D</td><td>E</td><td>F</td></tr></tbody></table>')
      cursorAt(table, 1, 1)
      editor.tableInserter._deleteCol()
      expect(text(table)).toEqual([['AB', 'C'], ['D', 'F']])
      expect(table.rows[0].cells[0].hasAttribute('colspan')).toBe(false)
      expect(gridCols(table)).toEqual([2, 2])
    })

    it('行の削除: rowspan のセルは次の行の同じ論理列へ引き継ぐ', () => {
      const table = setTable('<table><tbody>' +
        '<tr><td rowspan="3">A</td><td>B</td><td>C</td></tr>' +
        '<tr><td rowspan="2">E</td><td>F</td></tr>' +
        '<tr><td>I</td></tr></tbody></table>')
      cursorAt(table, 1, 1)          // F の行（E は rowspan=2）
      editor.tableInserter._deleteRow()
      expect(text(table)).toEqual([['A', 'B', 'C'], ['E', 'I']])
      expect(gridCols(table)).toEqual([3, 3])
    })

    it('行の削除: 先頭行 / 最後の行を消すと残りはそのまま（<col> は不変）', () => {
      const table = grid3x3()
      cursorAt(table, 0, 1)
      editor.tableInserter._deleteRow()
      expect(text(table)).toEqual([['D', 'E', 'F'], ['G', 'H', 'I']])

      cursorAt(table, 1, 2)          // いまの最後の行
      editor.tableInserter._deleteRow()
      expect(text(table)).toEqual([['D', 'E', 'F']])
      expect(gridCols(table)).toEqual([3])
      expect(colWidths(table).length).toBe(3)
    })
  })

  // ── メディアダイアログの accept (mediaAccept) ────────────────────────────────

  describe('mediaAccept', () => {
    it('既定は image/video/audio(従来互換)', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { onMediaUpload: async () => '' })
      const input = ed.mediaDialog.el.querySelector('input[type="file"]')
      expect(input.getAttribute('accept')).toBe('image/*,video/*,audio/*')
    })

    it("mediaAccept: 'image/*' でファイル選択の accept が絞られる", () => {
      // 画像しか受け付けないホスト(KuroNote 等)向け。iOS WKWebView は accept に
      // audio 等が混ざると Files ピッカーだけになるため、絞ると写真ライブラリ/撮影が出る。
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), {
        onMediaUpload: async () => '',
        mediaAccept: 'image/*',
      })
      const input = ed.mediaDialog.el.querySelector('input[type="file"]')
      expect(input.getAttribute('accept')).toBe('image/*')
    })
  })

  // ── キャンバス配色 (canvasColors / canvasDarkColors) ────────────────────────

  describe('canvas colors', () => {
    it('canvasColors applies inline --kuro-canvas-* vars in light mode', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), {
        canvasDark: false,
        canvasColors: { bg: '#fafaf0', text: '#333333' },
      })
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('#fafaf0')
      expect(ed.root.style.getPropertyValue('--kuro-canvas-text')).toBe('#333333')
    })

    it('canvasDarkColors applies inline vars in dark mode; unset keys fall back', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), {
        canvasDark: true,
        canvasDarkColors: { bg: '#101418' },
      })
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('#101418')
      // text は未指定 → inline なし（スタイルシートのダーク既定にフォールバック）
      expect(ed.root.style.getPropertyValue('--kuro-canvas-text')).toBe('')
    })

    it('only the active mode\'s palette is inlined (canvasColors not leaked into dark)', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), {
        canvasDark: true,
        canvasColors: { bg: '#fafaf0' },
        canvasDarkColors: { bg: '#101418' },
      })
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('#101418')
    })

    it('toggling the mode swaps which palette is inlined', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), {
        canvasDark: false,
        canvasColors: { bg: '#fafaf0' },
        canvasDarkColors: { bg: '#101418' },
      })
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('#fafaf0')
      ed.setCanvasDark(true)
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('#101418')
      ed.setCanvasDark(false)
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('#fafaf0')
    })

    it('canvasDarkColors unset → dark mode keeps stylesheet defaults (初期値)', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), {
        canvasDark: true,
        canvasColors: { bg: '#fafaf0' },
      })
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('')
    })

    it('setCanvasDarkColors() updates at runtime and null restores defaults', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { canvasDark: true })
      ed.setCanvasDarkColors({ bg: '#101418', caret: '#facc15' })
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('#101418')
      expect(ed.root.style.getPropertyValue('--kuro-canvas-caret')).toBe('#facc15')
      ed.setCanvasDarkColors(null)
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('')
      expect(ed.root.style.getPropertyValue('--kuro-canvas-caret')).toBe('')
    })

    it('setCanvasColors() while dark does not inline anything until back in light', () => {
      document.body.innerHTML = ''
      const ed = new KuroEditor(makeMount(), { canvasDark: true })
      ed.setCanvasColors({ bg: '#fafaf0' })
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('')
      ed.setCanvasDark(false)
      expect(ed.root.style.getPropertyValue('--kuro-canvas-bg')).toBe('#fafaf0')
    })
  })

  // ── 文字数カウンター(オドメーター) ──────────────────────────────────────────

  describe('char counter (odometer)', () => {
    const reels = (ed) => [...ed.charCount.querySelectorAll('.kuro-charcount__reel')]
    const shownDigits = (ed) =>
      reels(ed).map((r) => {
        const m = /translateY\((-?\d+)em\)/.exec(r.style.transform)
        return m ? -Number(m[1]) : 0
      }).join('')

    it('counter lives in the tab bar\'s bottom row (right-aligned), digits only, dir=ltr', () => {
      expect(editor.charCount.closest('.kuro-tabs__row--bottom')).not.toBeNull()
      expect(editor.charCount.parentElement.classList.contains('kuro-tabs__group--right')).toBe(true)
      expect(editor.charCount.getAttribute('dir')).toBe('ltr')
      expect(editor.charCount.textContent).not.toContain('文字数')
    })

    it('setContent rolls reels to the character count', () => {
      editor.setContent('<p>abcde</p>')
      expect(shownDigits(editor)).toBe('5')
    })

    it('thousands use a separator column and one reel per digit', () => {
      editor.setContent(`<p>${'あ'.repeat(1234)}</p>`)
      expect(shownDigits(editor)).toBe('1234')
      expect(editor.charCount.querySelector('.kuro-charcount__sep').textContent).toBe(',')
    })

    it('same digit shape reuses columns (reels roll in place)', () => {
      editor.setContent('<p>abcde</p>')
      const before = reels(editor)
      editor.setContent('<p>abcdefgh</p>')   // 5 → 8: 1 桁のまま
      expect(reels(editor)).toEqual(before)
      expect(shownDigits(editor)).toBe('8')
    })

    // happy-dom はレイアウトを持たない（offsetTop/offsetHeight が常に 0）ので、
    // 折り返し判定に使う数値だけを差し替えて _syncCharCountSlot() の分岐を見る。
    const layout = (el, top, height) => {
      Object.defineProperty(el, 'offsetTop',    { value: top,    configurable: true })
      Object.defineProperty(el, 'offsetHeight', { value: height, configurable: true })
    }

    it('2 段目に収まる幅ならそのまま 2 段目の右端', () => {
      layout(editor._tabActions, 0, 32)
      layout(editor.charCount,   6, 20)      // アクション群と同じ行（縦中央揃えのズレ）
      editor._syncCharCountSlot()
      expect(editor.charCount.closest('.kuro-tabs__row--bottom')).not.toBeNull()
      expect(editor.charCount.classList.contains('kuro-charcount--in-top')).toBe(false)
    })

    it('狭くて 3 行目に落ちるときは 1 段目の目次ボタンの左へ逃がす', () => {
      layout(editor._tabActions, 0, 32)
      layout(editor.charCount,  32, 20)      // アクション群の下＝単独で 3 行目
      editor._syncCharCountSlot()
      expect(editor.charCount.closest('.kuro-tabs__row--top')).not.toBeNull()
      expect(editor.charCount.classList.contains('kuro-charcount--in-top')).toBe(true)
      // 目次ボタンより前（区切り線の直前）にいる
      const right = editor.charCount.parentElement
      const kids = [...right.children]
      expect(kids.indexOf(editor.charCount)).toBeLessThan(kids.indexOf(editor.tabTocBtn))

      // 幅が戻れば 2 段目へ帰る
      layout(editor.charCount, 6, 20)
      editor._syncCharCountSlot()
      expect(editor.charCount.closest('.kuro-tabs__row--bottom')).not.toBeNull()
      expect(editor.charCount.classList.contains('kuro-charcount--in-top')).toBe(false)
    })

    it('ソースモード（非表示）中は測れないので動かさない', () => {
      layout(editor._tabActions, 0, 32)
      layout(editor.charCount,  32, 20)      // 折り返している値でも…
      editor.setMode('source')
      editor._syncCharCountSlot()
      expect(editor.charCount.closest('.kuro-tabs__row--bottom')).not.toBeNull()
    })

    it('toolbar no longer shows a text char-count label', () => {
      expect(document.querySelector('.kuro-tabs__char-count')).toBeNull()
      expect(document.querySelector('.kuro-mmenu__char-count')).toBeNull()
    })

    // charCountSlot:'top' — 2 段目の右端をホストが使いたいときに席を空ける
    // (KuroNote はそこにキーボードの開閉ボタンを置く・2026-09-02)。
    describe("charCountSlot: 'top'", () => {
      let ed
      let mount2
      beforeEach(() => {
        mount2 = makeMount()
        ed = new KuroEditor(mount2, { charCountSlot: 'top' })
      })
      afterEach(() => { mount2.remove() })

      it('最初から 1 段目に居る(2 段目に出してから移さない=ちらつかない)', () => {
        expect(ed.charCount.closest('.kuro-tabs__row--top')).not.toBeNull()
        expect(ed.charCount.classList.contains('kuro-charcount--in-top')).toBe(true)
      })

      it('幅が広くても 2 段目へ戻さない(席を取り合わない)', () => {
        layout(ed._tabActions, 0, 32)
        layout(ed.charCount,   6, 20)   // 'auto' なら 2 段目へ帰る値
        ed._syncCharCountSlot()
        expect(ed.charCount.closest('.kuro-tabs__row--top')).not.toBeNull()
      })

      it('2 段目の右端は空いている(ホストが使える)', () => {
        expect([...ed._row2Right.children]).toHaveLength(0)
      })
    })
  })

  describe('角丸ボックス — 中にいる間は挿入ボタンが点灯', () => {
    const caretAt = (node, offset = 0) =>
      window.getSelection().setBaseAndExtent(node, offset, node, offset)
    const lit = (ed) => ({
      mmenu: ed._mmenuBtns.roundbox.classList.contains('kuro-mmenu__btn--active'),
      tabs:  ed._tabActionBtns.roundbox.classList.contains('kuro-tabs__action--active'),
    })

    beforeEach(() => {
      editor.setContent(
        '<div class="kuro-roundbox" data-width="60%" data-align="center"><p>in</p></div><p>out</p>',
      )
    })

    it('キャレットがボックス内なら点灯、外へ出れば消灯', () => {
      const [inP, outP] = editor.wysiwyg.querySelectorAll('p')

      caretAt(inP.firstChild)
      editor._updateRoundboxContext()
      expect(lit(editor)).toEqual({ mmenu: true, tabs: true })

      caretAt(outP.firstChild)
      editor._updateRoundboxContext()
      expect(lit(editor)).toEqual({ mmenu: false, tabs: false })
    })

    it('点灯は BOX設定メニューの表示と 1:1', () => {
      const inP = editor.wysiwyg.querySelector('.kuro-roundbox p')
      caretAt(inP.firstChild)
      editor._updateRoundboxContext()
      expect(editor.roundboxMenu.isActive).toBe(true)
      expect(lit(editor)).toEqual({ mmenu: true, tabs: true })

      // メニューを閉じる経路（モード切替・click outside 等）でも必ず消える
      editor.setMode('view')
      expect(editor.roundboxMenu.isActive).toBe(false)
      expect(lit(editor)).toEqual({ mmenu: false, tabs: false })
    })
  })
})
