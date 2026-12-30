/** 章(見出し 1)を囲む縁(#spec-chapter-frame)。渡されたら表示するだけで、本文には触れない。 */
import { readFileSync } from 'node:fs'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { KuroEditor } from '../src/editor.js'

const mount = () => document.body.appendChild(document.createElement('div'))
const FRAME = {
  number: 1, name: 'x', slice: 40, width: 24, colors: { light: '#112233', dark: '#ddeeff' },
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><g transform="scale(1)"><path stroke="currentColor" d="M0 0"/></g></svg>',
}
const HTML = '<h1>第一章</h1><p>本文</p>'
const image = (ed) => ed.root.style.getPropertyValue('--kuro-chapter-frame-image')
const on = (ed) => ed.root.classList.contains('kuro-chapter-frame')

describe('章の縁', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('渡されなければ通常の表示のまま', () => {
    const ed = new KuroEditor(mount(), { initialContent: HTML })
    expect(on(ed)).toBe(false)
    expect(image(ed)).toBe('')
  })

  it('渡された縁を、明暗の色で画像にして置く', () => {
    const ed = new KuroEditor(mount(), { initialContent: HTML, chapterFrame: FRAME, canvasDark: false })
    expect(on(ed)).toBe(true)
    expect(ed.wysiwyg.classList.contains('kuro-content')).toBe(true)
    expect(decodeURIComponent(image(ed))).toContain('stroke="#112233"')
    // url("…") の中で括弧と引用符が切れ目にならない
    expect(image(ed).slice('url("'.length, -2)).not.toMatch(/['"()]/)
    expect(ed.root.style.getPropertyValue('--kuro-chapter-frame-slice')).toBe('40')
    expect(ed.root.style.getPropertyValue('--kuro-chapter-frame-width')).toBe('24px')
    ed.setCanvasDark(true)
    expect(decodeURIComponent(image(ed))).toContain('stroke="#ddeeff"')
  })

  it('替えても外しても、本文・未保存の印・履歴は変わらない', async () => {
    const onDirty = vi.fn()
    const ed = new KuroEditor(mount(), { initialContent: HTML, blockIds: true, onDirty })
    const before = ed.getContent()
    ed.setChapterFrame(FRAME)
    await new Promise((r) => setTimeout(r, 20))
    expect(on(ed)).toBe(true)
    expect(ed.getContent()).toBe(before)
    expect(ed.getContent()).not.toContain('chapter-frame')
    ed.setChapterFrame(null)
    await new Promise((r) => setTimeout(r, 20))
    expect(on(ed)).toBe(false)
    expect(image(ed)).toBe('')
    expect(onDirty).not.toHaveBeenCalled()
  })

  it('形の違う縁は渡されなかったのと同じ', () => {
    for (const bad of [{}, { ...FRAME, svg: '<img src=x>' }, { ...FRAME, svg: `<svg>${'a'.repeat(70000)}</svg>` }, { ...FRAME, slice: '40;x' },
      { ...FRAME, width: 0 }, { ...FRAME, colors: { light: 'red;x', dark: '#fff' } }, { ...FRAME, colors: undefined }]) {
      expect(on(new KuroEditor(mount(), { chapterFrame: bad }))).toBe(false)
    }
  })

  it('効くのは本文の直下の見出し 1 だけ', () => {
    const css = readFileSync('src/content.css', 'utf8')
    expect(css.match(/^\.kuro-chapter-frame .*$/gm)).toEqual(['.kuro-chapter-frame .kuro-content > h1 {'])
  })
})
