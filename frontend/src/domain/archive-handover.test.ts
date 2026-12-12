import { describe, it, expect, beforeEach } from 'vitest'

import { saveRows } from '@/data/local-store'
import { listEntries } from '@/api/local-service'
import {
  attemptShiftArchive,
  attemptsFor,
  checkShiftEligibility,
  confirmShiftArchive,
  createShift,
  detailRequestCount,
  distributionStatus,
  fetchShiftDetail,
  findShiftByCode,
  releaseShiftDetail,
  resetArchiveHandover,
  shiftRoster,
} from './archive-handover'

function seedDistributions(rows: Array<{ id: number; code: string; status: string }>) {
  saveRows('distribution', rows.map((row) => ({
    id: row.id,
    status: row.status,
    pending: row.status !== '已核准',
    abnormal: false,
    公报编号: row.code,
    接收单位: `单位-${row.id}`,
    分发日期: '2026-11-01',
    分发标识: `DST-${row.id}`,
    经手编辑: '分发员',
    登记日期: '2026-11-01',
    备注: '',
  })))
}

function makeShift(code: string, name: string, tried = 1) {
  const result = createShift({
    班次名称: name,
    交班档案员: '交班员甲',
    接手档案员: '接手员乙',
    交班日期: '2026-11-10',
    公报编号: code,
    档案编号: `DOC-${code}`,
    档案位置: `档案库-${code}`,
    尝试收档份数: String(tried),
    备注: '',
  })
  if (!result.ok || !result.shiftId) throw new Error(result.message)
  return result.shiftId
}

function archiveRowsFor(code: string) {
  return listEntries('archive', { 公报编号: code }).items
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  const text = line.startsWith('"') ? line : `"${line}`
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          current += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        current += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      cells.push(current)
      current = ''
    } else {
      current += char
    }
  }
  cells.push(current)
  return cells
}

function parseRoster(shiftId: number): string[][] {
  const roster = shiftRoster(shiftId)
  if (!roster) throw new Error('roster missing')
  const body = roster.content.charCodeAt(0) === 0xfeff ? roster.content.slice(1) : roster.content
  return body
    .split('\n')
    .map(parseCsvLine)
}

beforeEach(() => {
  resetArchiveHandover()
  saveRows('archive', [])
  saveRows('distribution', [])
})

describe('归档交班 · 场景一：迟到明细与拒办后续办', () => {
  it('甲有办结分发可实际收档并记下确认时已办份数；乙只有待办分发被拒并留痕', () => {
    const shiftA = makeShift('GB-A', '甲班')
    const shiftB = makeShift('GB-B', '乙班')
    seedDistributions([
      { id: 1, code: 'GB-A', status: '已核准' },
      { id: 2, code: 'GB-B', status: '拟稿' },
    ])

    const resultA = attemptShiftArchive(shiftA)
    expect(resultA.ok).toBe(true)
    expect(resultA.receipt?.办理结果).toBe('收档')
    expect(resultA.receipt?.实际收档份数).toBe(1)
    // 甲记下确认时已办分发的份数
    expect(resultA.receipt?.已办结分发份数).toBe(1)
    expect(archiveRowsFor('GB-A')).toHaveLength(1)
    expect(archiveRowsFor('GB-A')[0]['保存份数']).toBe('1')

    const resultB = attemptShiftArchive(shiftB)
    expect(resultB.ok).toBe(false)
    expect(resultB.message).toContain('还没有办结的分发')
    expect(resultB.receipt?.办理结果).toBe('拒办')
    expect(resultB.receipt?.实际收档份数).toBe(0)
    // 乙被拒，归档台账没有落实际收档记录
    expect(archiveRowsFor('GB-B')).toHaveLength(0)
    const attemptsB = attemptsFor(shiftB)
    expect(attemptsB).toHaveLength(1)
    expect(attemptsB[0].办理结果).toBe('拒办')
  })

  it('普通归档台账与单件确认都不请求完整班次明细，首次展开才请求；未放行只回暂缓', () => {
    const shiftB = makeShift('GB-B', '乙班')
    seedDistributions([{ id: 2, code: 'GB-B', status: '拟稿' }])
    attemptShiftArchive(shiftB)

    // 普通归档台账查询不触发明细请求
    listEntries('archive', { 档案位置: '档案库-GB-B' })
    listEntries('archive', {})
    expect(detailRequestCount(shiftB)).toBe(0)

    // 首次展开班次明细才发起请求，但闸门未放行，只回暂缓且无明细内容
    const first = fetchShiftDetail(shiftB)
    expect(first.held).toBe(true)
    expect(first.snapshotAttempts).toHaveLength(0)
    // 暂缓响应不泄露任何办理留痕与资格明细
    expect(first.liveAttempts).toHaveLength(0)
    expect(first.eligibility).toHaveLength(0)
    expect(first.message).toContain('暂缓')
    expect(detailRequestCount(shiftB)).toBe(1)

    // 未放行不缓存：再次展开仍会请求，依旧只回暂缓
    const second = fetchShiftDetail(shiftB)
    expect(second.held).toBe(true)
    expect(detailRequestCount(shiftB)).toBe(2)
  })

  it('乙原待办分发办结后才放行；迟到快照保留旧拒办，但当前资格显示可续办', () => {
    const shiftB = makeShift('GB-B', '乙班')
    seedDistributions([{ id: 2, code: 'GB-B', status: '拟稿' }])
    attemptShiftArchive(shiftB)
    expect(detailRequestCount(shiftB)).toBe(0)
    const held = fetchShiftDetail(shiftB)
    expect(held.held).toBe(true)

    // 乙被拒后把原待办分发办结，暂不重新收档
    seedDistributions([{ id: 2, code: 'GB-B', status: '已核准' }])
    // 放行前资格已可续办，但人工确认前乙未收档
    const beforeRelease = checkShiftEligibility(shiftB)
    expect(beforeRelease.eligible).toBe(true)
    expect(beforeRelease.filed).toBe(false)
    expect(archiveRowsFor('GB-B')).toHaveLength(0)

    // 此时才放行原班次明细
    const release = releaseShiftDetail(shiftB)
    expect(release.ok).toBe(true)

    // 放行后首次请求：快照冻结在放行时刻——只包含乙还没办完分发时的拒办
    const detail = fetchShiftDetail(shiftB)
    expect(detail.held).toBe(false)
    expect(detailRequestCount(shiftB)).toBe(2) // 暂缓 1 次 + 放行后首次 1 次
    expect(detail.snapshotAttempts).toHaveLength(1)
    expect(detail.snapshotAttempts[0].办理结果).toBe('拒办')

    // 明细里按当前分发状态核验资格，旧拒办不再拦住接手
    expect(detail.eligibility[0].eligible).toBe(true)
    expect(detail.eligibility[0].message).toContain('当前可续办')
  })

  it('两种入口都能在人工确认前看到乙当前可续办，确认后才实际收档', () => {
    const shiftB = makeShift('GB-B', '乙班')
    seedDistributions([{ id: 2, code: 'GB-B', status: '拟稿' }])
    attemptShiftArchive(shiftB)
    seedDistributions([{ id: 2, code: 'GB-B', status: '已核准' }])
    releaseShiftDetail(shiftB)
    const detail = fetchShiftDetail(shiftB)

    // 入口一：班次明细里核验当前资格
    expect(detail.eligibility[0].eligible).toBe(true)
    expect(archiveRowsFor('GB-B')).toHaveLength(0)

    // 入口二：从明细回到普通台账，带原交班和公报编号核验（不重新查找档案编号）
    const fromLedger = findShiftByCode('GB-B')
    expect(fromLedger?.id).toBe(shiftB)
    const ledgerEligibility = checkShiftEligibility(shiftB)
    expect(ledgerEligibility.eligible).toBe(true)
    expect(detailRequestCount(shiftB)).toBe(1) // 台账核验不请求明细（仅放行后首次明细请求）

    // 人工确认前乙仍未收档
    expect(archiveRowsFor('GB-B')).toHaveLength(0)
    const confirm = confirmShiftArchive(shiftB)
    expect(confirm.ok).toBe(true)
    expect(confirm.receipt?.实际收档份数).toBe(1)
    expect(archiveRowsFor('GB-B')).toHaveLength(1)
  })

  it('重开归档台账可查实收份数与拒办/收档结果；按班下载清单保留完整历史', () => {
    const shiftA = makeShift('GB-A', '甲班')
    const shiftB = makeShift('GB-B', '乙班')
    seedDistributions([
      { id: 1, code: 'GB-A', status: '已核准' },
      { id: 2, code: 'GB-B', status: '拟稿' },
    ])
    attemptShiftArchive(shiftA)
    attemptShiftArchive(shiftB)

    // 乙拒办后、续办前下载：历史拒办仍在，文件显示乙当前仍未收档
    const rosterBefore = parseRoster(shiftB)
    const recordBefore = rosterBefore.find((cols) => cols[0] === '办理记录')
    expect(recordBefore?.[7]).toBe('拒办')
    const statusBefore = rosterBefore.find((cols) => cols[0] === '当前状态')
    expect(statusBefore?.[10]).toBe('未收档')

    // 办结乙的分发并放行、续办
    seedDistributions([
      { id: 1, code: 'GB-A', status: '已核准' },
      { id: 2, code: 'GB-B', status: '已核准' },
    ])
    releaseShiftDetail(shiftB)
    fetchShiftDetail(shiftB)
    confirmShiftArchive(shiftB)

    // 重开归档台账：两份各自实收 1 份
    expect(archiveRowsFor('GB-A')[0]['保存份数']).toBe('1')
    expect(archiveRowsFor('GB-B')[0]['保存份数']).toBe('1')

    // 乙的交班留痕：最初拒办 + 最终收档都在
    const attemptsB = attemptsFor(shiftB)
    expect(attemptsB.map((row) => row.办理结果)).toEqual(['拒办', '收档'])

    // 按原班次下载：甲只有成功收档且记录确认时实际份数；乙含拒办与收档两行，当前已收档
    const rosterA = parseRoster(shiftA)
    const recordsA = rosterA.filter((cols) => cols[0] === '办理记录')
    expect(recordsA).toHaveLength(1)
    expect(recordsA[0][7]).toBe('收档')
    expect(recordsA[0][9]).toBe('1')

    const rosterB = parseRoster(shiftB)
    const recordsB = rosterB.filter((cols) => cols[0] === '办理记录')
    expect(recordsB.map((cols) => cols[7])).toEqual(['拒办', '收档'])
    const statusB = rosterB.find((cols) => cols[0] === '当前状态')
    expect(statusB?.[10]).toContain('已收档1份')
  })
})

describe('归档交班 · 场景二：迟到明细下的并发续办与重复收档防护', () => {
  it('两个窗口都停在确认前，先确认者实收一份，后确认者被拦下且不重复收档', () => {
    const shiftB = makeShift('GB-B', '乙班-并发')
    seedDistributions([{ id: 1, code: 'GB-B', status: '拟稿' }])
    attemptShiftArchive(shiftB)
    seedDistributions([{ id: 1, code: 'GB-B', status: '已核准' }])
    releaseShiftDetail(shiftB)

    // 第一位档案员从刚返回的原明细接续乙
    const detailWindow1 = fetchShiftDetail(shiftB)
    expect(detailWindow1.eligibility[0].eligible).toBe(true)
    // 另一个窗口也打开同一班次对乙的续办，两边都停在人工确认前
    const detailWindow2 = fetchShiftDetail(shiftB)
    expect(detailWindow2.eligibility[0].eligible).toBe(true)
    expect(archiveRowsFor('GB-B')).toHaveLength(0)
    // 第二个窗口命中缓存，没有新增明细请求
    const requestsAfterTwoWindows = detailRequestCount(shiftB)

    // 第一位档案员先确认，乙实际收档一份
    const first = confirmShiftArchive(shiftB)
    expect(first.ok).toBe(true)
    expect(first.receipt?.实际收档份数).toBe(1)
    expect(archiveRowsFor('GB-B')).toHaveLength(1)

    // 仍打开的第二个窗口再点确认：被拦下，能认出乙已办结并查到首次收档的一份
    const second = confirmShiftArchive(shiftB)
    expect(second.ok).toBe(false)
    expect(second.message).toContain('已收档')
    const view = fetchShiftDetail(shiftB)
    expect(view.eligibility[0].filed).toBe(true)
    expect(view.eligibility[0].filedCopies).toBe(1)
    expect(detailRequestCount(shiftB)).toBe(requestsAfterTwoWindows)

    // 按班下载能查到这次成功收档
    const roster = parseRoster(shiftB)
    const successRow = roster.filter((cols) => cols[0] === '办理记录').find((cols) => cols[7] === '收档')
    expect(successRow?.[9]).toBe('1')
  })

  it('收档后新增并办结第二笔分发，归档与下载仍只保留一次成功收档、实收一份', () => {
    const shiftB = makeShift('GB-B', '乙班-增量分发')
    seedDistributions([{ id: 1, code: 'GB-B', status: '已核准' }])
    releaseShiftDetail(shiftB)
    fetchShiftDetail(shiftB)
    confirmShiftArchive(shiftB)
    expect(archiveRowsFor('GB-B')).toHaveLength(1)

    // 在分发台账给乙补办并办结一笔新的分发，此时已有两笔办结分发
    seedDistributions([
      { id: 1, code: 'GB-B', status: '已核准' },
      { id: 2, code: 'GB-B', status: '已核准' },
    ])
    expect(distributionStatus('GB-B').completedCount).toBe(2)

    // 回到仍打开的办理窗口再点确认：仍被拒绝
    const repeat = confirmShiftArchive(shiftB)
    expect(repeat.ok).toBe(false)
    expect(repeat.message).toContain('不能重复收档')

    // 重开分发台账仍是两笔办结分发
    expect(distributionStatus('GB-B').completed.length).toBe(2)
    // 重开归档台账：乙仍只有一次成功收档，实收仍为一份
    expect(archiveRowsFor('GB-B')).toHaveLength(1)
    expect(archiveRowsFor('GB-B')[0]['保存份数']).toBe('1')
    const attemptsB = attemptsFor(shiftB)
    expect(attemptsB.filter((row) => row.办理结果 === '收档')).toHaveLength(1)

    // 下载原班清单：仍只有一次成功收档，实收一份
    const roster = parseRoster(shiftB)
    const records = roster.filter((cols) => cols[0] === '办理记录')
    expect(records.filter((cols) => cols[7] === '收档')).toHaveLength(1)
    expect(records.filter((cols) => cols[7] === '收档')[0][9]).toBe('1')
  })
})
