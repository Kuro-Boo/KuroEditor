/** ホストが見た目を選ぶ設定: toolbarUi・tools・minHeight・placeholder・viewCheck。 */
import { describe, it, expect, beforeEach } from 'vitest'
import { KuroEditor } from '../src/editor.js'

const mount = () => document.body.appendChild(document.createElement('div'))
const CHECKS = '<ul class="kuro-ul-check"><li>一</li><li data-checked="1">二</li></ul>'
const tick = () => new Promise((r) => setTimeout(r, 0))
function press(ed, n) {
  const li = ed.wysiwyg.querySelectorAll('li')[n]
  li.style.paddingLeft = '32px'
  li.style.lineHeight = '26px'
  li.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 26, right: 300, bottom: 26 })
  li.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 8, clientY: 8 }))
}

describe('ホストが見た目を選ぶ設定', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('既定では何も変わらない', () => {
    const ed = new KuroEditor(mount())
    expect(ed.isToolbarVisible()).toBe(true)
    expect(ed.tabBar.contains(ed.tabSource)).toBe(true)
    expect(ed.tabBar.contains(ed.charCount)).toBe(true)
    expect(ed.tabBar.querySelector('[data-action="checklist"]')).toBeNull()
    expect(ed.root.style.getPropertyValue('--kuro-canvas-min-height')).toBe('')
  })

  it('toolbarUi: false で畳んで始め、setToolbar で出し入れする', () => {
    const ed = new KuroEditor(mount(), { toolbarUi: false, minHeight: '4rem', placeholder: '本文' })
    expect(ed.isToolbarVisible()).toBe(false)
    ed.setToolbar(true)
    expect(ed.isToolbarVisible()).toBe(true)
    expect(ed.root.style.getPropertyValue('--kuro-canvas-min-height')).toBe('4rem')
    expect(ed.wysiwyg.dataset.placeholder).toBe('本文')
  })

  it('tools で名指しした道具だけを、その並びで出す', () => {
    const ed = new KuroEditor(mount(), { tools: ['checklist', 'table', 'nothing', 'undo'] })
    const shown = [...ed.tabBar.querySelectorAll('button')]
    expect(shown.map((b) => b.dataset.action ?? 'undo')).toEqual(['checklist', 'table', 'undo'])
    expect(ed.tabBar.contains(ed.charCount)).toBe(false)
    ed._syncCharCountSlot()
    ed.setMode('view')
    expect(shown.every((b) => b.disabled)).toBe(true)
    ed.destroy()
  })

  it('道具の「チェックリスト」で、空の本文にもチェックリストができる', () => {
    const ed = new KuroEditor(mount(), { tools: ['checklist'] })
    ed.tabBar.querySelector('[data-action="checklist"]').click()
    expect(ed.getContent()).toContain('kuro-ul-check')
  })

  it('viewCheck: 閲覧のまま箱を押せて、onDirty が呼ばれる。既定では押せない', async () => {
    let dirty = 0
    const ed = new KuroEditor(mount(), { initialContent: CHECKS, viewCheck: true, onDirty: () => { dirty++ } })
    ed.setMode('view')
    press(ed, 0)
    await tick()
    expect(ed.wysiwyg.querySelectorAll('li[data-checked="1"]').length).toBe(2)
    expect(dirty).toBe(1)
    const plain = new KuroEditor(mount(), { initialContent: CHECKS })
    plain.setMode('view')
    press(plain, 0)
    expect(plain.wysiwyg.querySelectorAll('li[data-checked="1"]').length).toBe(1)
  })
})
