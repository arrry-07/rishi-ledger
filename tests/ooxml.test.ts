import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { extractFile, readDocx, readXlsx, unpackZip } from '../src/domain/import'

function sheet(xml: string, files: Record<string, Uint8Array> = {}) {
  return zipSync({ 'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData>' + xml + '</sheetData></worksheet>'), ...files })
}

describe('Office 本地解析', () => {
  it('富文本共享字符串、稀疏列、空格及自定义日期格式，不执行公式', () => {
    const file = sheet(
      '<row><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>金&#x989d;</t></is></c><c r="D1"/></row>' +
      '<row><c s="1"><v>45292.5</v></c><c r="C2"><f>1+1</f><v>2</v></c></row>', {
        'xl/sharedStrings.xml': strToU8('<sst><si><r><t>交易</t></r><r><t>时间</t></r></si></sst>'),
        'xl/styles.xml': strToU8('<styleSheet><numFmts><numFmt numFmtId="165" formatCode="yyyy/mm/dd hh:mm:ss"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="165"/></cellXfs></styleSheet>')
      })
    expect(readXlsx(file)).toEqual([[['交易时间', '', '金额', ''], ['2024-01-01 12:00:00', '', '2']]])
  })

  it('支持 1904 日期系统和多个工作表', () => {
    const file = sheet('<row><c s="0"><v>1</v></c></row>', {
      'xl/workbook.xml': strToU8('<workbook><workbookPr date1904="1"/></workbook>'),
      'xl/styles.xml': strToU8('<cellXfs><xf numFmtId="14"/></cellXfs>'),
      'xl/worksheets/sheet2.xml': strToU8('<row><c t="d"><v>2024-06-01T08:45:00Z</v></c></row>')
    })
    expect(readXlsx(file)).toEqual([[['1904-01-02 00:00:00']], [['2024-06-01 08:45:00']]])
  })

  it('Word 保留段落和表格单元的顺序', () => {
    const cell = (value: string) => '<w:tc><w:p><w:r><w:t>' + value + '</w:t></w:r></w:p></w:tc>'
    const xml = '<w:document><w:p><w:r><w:t>茶 &amp; 饭</w:t></w:r></w:p><w:tbl><w:tr>' + cell('支出') + cell('12.50') + '</w:tr></w:tbl></w:document>'
    expect(readDocx(zipSync({ 'word/document.xml': strToU8(xml) }))).toBe('茶 & 饭\n支出\t12.50')
  })

  it('拒绝实体、超大列、残缺 XML 和不存在的共享字符串', () => {
    expect(() => readXlsx(sheet('<!DOCTYPE data>'))).toThrow('实体')
    expect(() => readXlsx(sheet('<row><c r="XFE1"/></row>'))).toThrow('列')
    expect(() => readXlsx(sheet('<row>'))).toThrow('标签')
    expect(() => readXlsx(sheet('<row><c t="s"><v>5</v></c></row>'))).toThrow('共享字符串')
  })

  it('拒绝加密包、损坏包和 OLE2', async () => {
    const bytes = zipSync({ 'bill.txt': strToU8('123') })
    bytes[6] |= 1
    expect(() => unpackZip(bytes)).toThrow('加密')
    expect(() => unpackZip(bytes.slice(0, 13))).toThrow('损坏')
    const ole = Uint8Array.of(208, 207, 17, 224, 161, 177, 26, 225)
    await expect(extractFile({ name: 'test.xlsx', bytes: ole })).rejects.toThrow('加密')
  })

  it('实际解压超出目录声明不能静默截断', () => {
    const bytes = zipSync({ 'f.txt': strToU8('x'.repeat(50_000)) })
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    const central = view.getUint32(bytes.length - 6, true)
    view.setUint32(central + 24, 2, true)
    expect(() => unpackZip(bytes)).toThrow('实际解压长度')
  })

  it('全包共享解压上限，防止 ZIP 内多份工作簿绕过限制', () => {
    const bytes = zipSync({ a: new Uint8Array(512), b: new Uint8Array(512) })
    const budget = { bytes: 1500, entries: 10 }
    unpackZip(bytes, budget)
    expect(() => unpackZip(bytes, budget)).toThrow('上限')
    expect(() => unpackZip(bytes, { bytes: 2000, entries: 1 })).toThrow('上限')
  })

  it('普通 ZIP 自动展开多种文件，不递归解包普通 ZIP', async () => {
    const bytes = zipSync({ 'folder/a.md': strToU8('早餐'), 'b.json': strToU8('[]'), 'bad.exe': strToU8('x') })
    const data = await extractFile({ name: 'b.zip', bytes })
    expect(data.texts).toEqual(['早餐', '[]'])
    expect(data.warnings).toHaveLength(1)
    await expect(extractFile({ name: 'b.zip', bytes: zipSync({ 'nested.zip': bytes }) })).rejects.toThrow('多层')
  })
})
