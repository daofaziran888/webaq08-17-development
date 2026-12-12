import { describe, it, expect, beforeEach } from 'vitest'

import { saveRows } from '@/data/local-store'
import {
  attemptShiftArchive,
  createShift,
  resetArchiveHandover,
  attemptsFor,
} from './archive-handover'
import { lookupPublication, runPublicationOperation } from './publication-workflow'
import { listEntries } from '@/api/local-service'

function seedPublish(code: string) {
  saveRows('publish', [{
    id: 1, status: '已核准', pending: false, abnormal: false,
    公报编号: code, 发布日期: '2026-11-05', 发布渠道: '官网', 发布标识: 'PUB-1',
    经手编辑: '发布员', 登记日期: '2026-11-05', 备注: '',
  }])
}

function seedDistribution(code: string, status: string) {
  saveRows('distribution', [{
    id: 1, status, pending: status !== '已核准', abnormal: false,
    公报编号: code, 接收单位: '单位', 分发日期: '2026-11-06', 分发标识: 'DST-1',
    经手编辑: '分发员', 登记日期: '2026-11-06', 备注: '',
  }])
}

beforeEach(() => {
  resetArchiveHandover()
  saveRows('archive', [])
  saveRows('publish', [])
  saveRows('distribution', [])
})

describe('刊发办理与归档交班衔接', () => {
  it('无归档登记时也能从刊发页发起交班尝试，分发未办结被拒并留痕', () => {
    const code = 'GB-WF'
    seedPublish(code)
    seedDistribution(code, '拟稿')
    const shiftId = createShift({
      班次名称: '刊发衔接班', 交班档案员: '甲', 接手档案员: '乙', 交班日期: '2026-11-10',
      公报编号: code, 档案编号: 'DOC', 档案位置: '库', 尝试收档份数: '1', 备注: '',
    }).shiftId!

    const state = lookupPublication(code)
    expect(state.handoverShift?.id).toBe(shiftId)
    expect(state.archive).toHaveLength(0)

    // 刊发页逐件确认归档：还没有普通归档登记，id 传 0 仍走交班尝试
    const rejected = runPublicationOperation(code, 'confirm-archive', 0)
    expect(rejected.ok).toBe(false)
    expect(rejected.message).toContain('还没有办结的分发')
    expect(attemptsFor(shiftId)[0].办理结果).toBe('拒办')
    expect(listEntries('archive', { 公报编号: code }).items).toHaveLength(0)
  })

  it('分发办结后从刊发页确认可实际收档，且不会重复收档', () => {
    const code = 'GB-WF2'
    seedPublish(code)
    seedDistribution(code, '已核准')
    const shiftId = createShift({
      班次名称: '刊发衔接班2', 交班档案员: '甲', 接手档案员: '乙', 交班日期: '2026-11-10',
      公报编号: code, 档案编号: 'DOC2', 档案位置: '库', 尝试收档份数: '1', 备注: '',
    }).shiftId!

    const ok = runPublicationOperation(code, 'confirm-archive', 0)
    expect(ok.ok).toBe(true)
    expect(attemptsFor(shiftId)[0].办理结果).toBe('收档')
    const archiveRows = listEntries('archive', { 公报编号: code }).items
    expect(archiveRows).toHaveLength(1)
    expect(archiveRows[0].status).toBe('已核准')

    const repeat = runPublicationOperation(code, 'confirm-archive', 0)
    expect(repeat.ok).toBe(false)
    expect(repeat.message).toContain('不能重复收档')
    expect(listEntries('archive', { 公报编号: code }).items).toHaveLength(1)
  })

  it('直接尝试收档与刊发页确认共用同一套交班留痕', () => {
    const code = 'GB-WF3'
    seedPublish(code)
    seedDistribution(code, '拟稿')
    const shiftId = createShift({
      班次名称: '共用留痕班', 交班档案员: '甲', 接手档案员: '乙', 交班日期: '2026-11-10',
      公报编号: code, 档案编号: 'DOC3', 档案位置: '库', 尝试收档份数: '1', 备注: '',
    }).shiftId!

    attemptShiftArchive(shiftId)
    expect(attemptsFor(shiftId).map((row) => row.办理结果)).toEqual(['拒办'])
  })
})
