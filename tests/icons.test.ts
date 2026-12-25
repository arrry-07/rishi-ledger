import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Duo, Icon, Tile, type IconName } from '../src/components/icons'
import { GROUPS, SECTIONS } from '../src/features/settings/sections'
import { accountLook, CATEGORY_LOOKS } from '../src/lib/categoryLook'
import { ROUTES } from '../src/app-context'

const draw = (name: IconName, small = false) => renderToStaticMarkup(createElement(Icon, { name, small }))
const shape = (name: IconName, small = false) => /<path d="([^"]+)"/.exec(draw(name, small))?.[1] ?? ''

describe('剪纸图标', () => {
  it('每个分类都有图标，画出来互不相同，三类收入共用一个', () => {
    const icons = [...new Set(Object.values(CATEGORY_LOOKS).map((item) => item.icon))]
    expect(icons).toHaveLength(10)
    expect(icons.every((name) => shape(name).length > 20)).toBe(true)
    expect(new Set(icons.map((name) => shape(name))).size).toBe(10)
  })
  it('设置十五项、六个导航和五种账户各有图标，画出来互不相同', () => {
    const kinds = (['wechat', 'alipay', 'bank', 'cash', 'other'] as const).map((kind) => accountLook(kind).icon)
    for (const icons of [SECTIONS.map((item) => item.icon), [...ROUTES] as IconName[], kinds]) {
      expect(icons.every((name) => shape(name).length > 20)).toBe(true)
      expect(new Set(icons.map((name) => shape(name))).size).toBe(icons.length)
    }
    expect(SECTIONS).toHaveLength(15)
    // 分类和设置放在一起也不撞
    const all = [...new Set([...Object.values(CATEGORY_LOOKS).map((item) => item.icon), ...SECTIONS.map((item) => item.icon)])]
    expect(new Set(all.map((name) => shape(name))).size).toBe(25)
  })
  it('剪影是实心镂空，不描边；小尺寸省掉细刻线，主形还在', () => {
    for (const name of [...Object.values(CATEGORY_LOOKS), ...SECTIONS].map((item) => item.icon)) {
      expect(draw(name), name).not.toMatch(/stroke|<rect|<circle|class="[^"]*\bln\b/)
      expect(shape(name).startsWith(shape(name, true)), name).toBe(true)
    }
    expect(shape('food', true).length).toBeLessThan(shape('food').length)
  })
  it('只有箭头、关闭、加号、搜索和收起侧栏还是线条', () => {
    for (const name of ['left', 'right', 'close', 'plus', 'search', 'rail'] as const) expect(draw(name), name).toContain('icon ln')
    for (const name of ['photo', 'mic', 'form', 'trash', 'star', 'staroff', 'write'] as const) expect(draw(name), name).not.toContain('icon ln')
  })
  it('设置按组只用三种颜色，重新开始用红色', () => {
    expect(GROUPS.map((group) => [...new Set(group.items.map((item) => item.color))])).toEqual([['var(--i-gold)'], ['var(--i-teal)'], ['var(--i-plum)'], ['var(--bad)']])
  })
  it('Duo 和 Tile 的参数没变', () => {
    expect(renderToStaticMarkup(createElement(Duo, { name: 'food', color: 'var(--c-food)' }))).toContain('--c:var(--c-food)')
    expect(renderToStaticMarkup(createElement(Tile, { name: 'food', color: 'var(--c-food)', className: 'x' }))).toMatch(/^<span class="tile x"><svg class="icon duo"/)
  })
})
