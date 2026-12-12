// 归档交班：交班档案员把「尝试收档」的明细交班给接手档案员。
// 与普通业务模块不同，交班数据单独持久化（shifts / attempts / 明细放行闸门 / 请求计数），
// 不进 generic module store；真正收档时才在归档台账（archive）落一条实际记录。
import { createEntry, runAction } from '@/api/local-service'
import { listRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'

export const ARCHIVE_HANDOVER_MODULE = 'archive-handover'

const SHIFT_KEY = 'gazette-edit-desk:archive-handover:shifts'
const ATTEMPT_KEY = 'gazette-edit-desk:archive-handover:attempts'
const GATE_KEY = 'gazette-edit-desk:archive-handover:detail-gate'
const REQUEST_KEY = 'gazette-edit-desk:archive-handover:request-log'
const DETAIL_CACHE_KEY = 'gazette-edit-desk:archive-handover:detail-cache'

// node 测试环境没有 localStorage，用模块内内存兜底。
const memory: Record<string, unknown> = {}

function readKv<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) {
    return (memory[key] as T) ?? fallback
  }
  const raw = window.localStorage.getItem(key)
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeKv(key: string, value: unknown): void {
  memory[key] = value
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(key, JSON.stringify(value))
  }
}

function removeKv(key: string): void {
  delete memory[key]
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(key)
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export type ShiftStatus = '已发布' | '收档中' | '已办结'
export type AttemptResultKind = '拒办' | '收档'

export interface ArchiveShift {
  id: number
  班次名称: string
  交班档案员: string
  接手档案员: string
  交班日期: string
  公报编号: string
  档案编号: string
  档案位置: string
  尝试收档份数: number
  班次状态: ShiftStatus
  明细状态: '暂缓' | '已放行'
  备注: string
}

export interface ArchiveHandoverAttempt {
  id: number
  交班班次: number
  轮次: number
  公报编号: string
  档案编号: string
  办理结果: AttemptResultKind
  已办结分发份数: number
  实际收档份数: number
  归档台账编号: number | null
  说明: string
  办理时间: string
}

export interface DistributionSnapshot {
  completed: EntryRow[]
  pending: EntryRow[]
  completedCount: number
  pendingCount: number
}

export interface ShiftEligibility {
  shiftId: number
  公报编号: string
  eligible: boolean
  filed: boolean
  filedCopies: number
  completedCount: number
  pendingCount: number
  message: string
}

export interface ShiftDetailResponse {
  held: boolean
  shift: ArchiveShift | null
  message: string
  /** 放行时刻冻结的交班明细（迟到明细），放行前为空。 */
  snapshotAttempts: ArchiveHandoverAttempt[]
  /** 数据层里最新的办理结果，用于和迟到快照对照。 */
  liveAttempts: ArchiveHandoverAttempt[]
  eligibility: ShiftEligibility[]
}

const SHIFT_REQUIRED = ['班次名称', '交班档案员', '接手档案员', '交班日期', '公报编号', '档案编号', '档案位置']

function readShifts(): ArchiveShift[] {
  return readKv<ArchiveShift[]>(SHIFT_KEY, [])
}

function writeShifts(rows: ArchiveShift[]): void {
  writeKv(SHIFT_KEY, rows)
}

function readAttemptMap(): Record<string, ArchiveHandoverAttempt[]> {
  return readKv<Record<string, ArchiveHandoverAttempt[]>>(ATTEMPT_KEY, {})
}

function writeAttemptMap(map: Record<string, ArchiveHandoverAttempt[]>): void {
  writeKv(ATTEMPT_KEY, map)
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function nowText(): string {
  return new Date().toISOString()
}

// ====== 班次登记与发布 ======

export function listShifts(): ArchiveShift[] {
  return readShifts()
}

export function getShift(shiftId: number): ArchiveShift | null {
  return readShifts().find((shift) => shift.id === shiftId) ?? null
}

export function createShift(values: Record<string, string>): ActionResult & { shiftId?: number } {
  const missing = SHIFT_REQUIRED.filter((field) => !values[field]?.trim())
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = readShifts()
  const id = Math.max(0, ...rows.map((row) => row.id)) + 1
  const attempted = Number(values['尝试收档份数'])
  const shift: ArchiveShift = {
    id,
    班次名称: values['班次名称'].trim(),
    交班档案员: values['交班档案员'].trim(),
    接手档案员: values['接手档案员'].trim(),
    交班日期: values['交班日期'].trim(),
    公报编号: values['公报编号'].trim(),
    档案编号: values['档案编号'].trim(),
    档案位置: values['档案位置'].trim(),
    尝试收档份数: Number.isFinite(attempted) && attempted > 0 ? attempted : 0,
    班次状态: '已发布',
    明细状态: '暂缓',
    备注: values['备注']?.trim() ?? '',
  }
  writeShifts([...rows, shift])
  return { ok: true, message: `归档交班班次「${shift.班次名称}」已登记并发布`, shiftId: id }
}

export function publishShift(shiftId: number): ActionResult {
  const rows = readShifts()
  const index = rows.findIndex((shift) => shift.id === shiftId)
  if (index < 0) return { ok: false, message: `没有找到编号为 ${shiftId} 的交班班次` }
  if (rows[index].班次状态 !== '已发布') {
    return { ok: true, message: `班次「${rows[index].班次名称}」已发布` }
  }
  rows[index] = { ...rows[index], 班次状态: '收档中' }
  writeShifts(rows)
  return { ok: true, message: `班次「${rows[index].班次名称}」已发布，接手档案员可继续收档` }
}

// ====== 分发状态（实时核验，不依赖迟到的班次快照） ======

export function distributionStatus(code: string): DistributionSnapshot {
  const distributions = listRows('distribution').filter(
    (row) => String(row['公报编号'] ?? '') === code && row.status !== '已撤回',
  )
  const completed = distributions.filter((row) => row.status === '已核准' && !row.abnormal)
  const pending = distributions.filter((row) => row.status !== '已核准' || row.abnormal)
  return {
    completed,
    pending,
    completedCount: completed.length,
    pendingCount: pending.length,
  }
}

export function attemptsFor(shiftId: number): ArchiveHandoverAttempt[] {
  return readAttemptMap()[String(shiftId)] ?? []
}

function nextAttemptId(): number {
  const all = Object.values(readAttemptMap()).flat()
  return Math.max(0, ...all.map((row) => row.id)) + 1
}

function appendAttempt(
  shift: ArchiveShift,
  kind: AttemptResultKind,
  completedCount: number,
  filedCopies: number,
  archiveId: number | null,
  note: string,
): ArchiveHandoverAttempt {
  const map = readAttemptMap()
  const list = map[String(shift.id)] ?? []
  const attempt: ArchiveHandoverAttempt = {
    id: nextAttemptId(),
    交班班次: shift.id,
    轮次: list.length + 1,
    公报编号: shift.公报编号,
    档案编号: shift.档案编号,
    办理结果: kind,
    已办结分发份数: completedCount,
    实际收档份数: filedCopies,
    归档台账编号: archiveId,
    说明: note,
    办理时间: nowText(),
  }
  map[String(shift.id)] = [...list, attempt]
  writeAttemptMap(map)
  return attempt
}

function successReceipt(shiftId: number): ArchiveHandoverAttempt | null {
  return attemptsFor(shiftId).find((row) => row.办理结果 === '收档') ?? null
}

/** 接手人当前能否续办：实时读分发台账，且该班还没有成功收档。 */
export function checkShiftEligibility(shiftId: number): ShiftEligibility {
  const shift = getShift(shiftId)
  if (!shift) {
    return {
      shiftId,
      公报编号: '',
      eligible: false,
      filed: false,
      filedCopies: 0,
      completedCount: 0,
      pendingCount: 0,
      message: '没有找到这班归档交班',
    }
  }
  const dist = distributionStatus(shift.公报编号)
  const receipt = successReceipt(shiftId)
  const filed = Boolean(receipt)
  const filedCopies = receipt?.实际收档份数 ?? 0
  const eligible = !filed && dist.completedCount > 0
  let message: string
  if (filed) {
    message = `${shift.公报编号} 已实际收档 ${filedCopies} 份，无需重复收档`
  } else if (dist.completedCount === 0) {
    message = `${shift.公报编号} 还没有办结的分发，暂不具备收档资格`
  } else if (dist.pendingCount > 0) {
    message = `${shift.公报编号} 已有 ${dist.completedCount} 笔办结分发，可续办收档；另有 ${dist.pendingCount} 笔待办分发`
  } else {
    message = `${shift.公报编号} 已有 ${dist.completedCount} 笔办结分发，当前可续办收档`
  }
  return {
    shiftId,
    公报编号: shift.公报编号,
    eligible,
    filed,
    filedCopies,
    completedCount: dist.completedCount,
    pendingCount: dist.pendingCount,
    message,
  }
}

// ====== 尝试收档 / 续办确认 ======

function fileIntoArchive(shift: ArchiveShift, round: number, completedCount: number): ArchiveHandoverAttempt {
  // 真正收档：在普通归档台账落一条已核准记录，保存份数即本轮实收份数。
  const created = createEntry('archive', {
    归档日期: today(),
    保存份数: '1',
    档案位置: shift.档案位置,
    档案标识: `公报-${shift.公报编号}`,
    公报编号: shift.公报编号,
    备注: `归档交班#${shift.id} 第${round}轮确认收档`,
  })
  let archiveId: number | null = null
  if (created.ok) {
    const latest = listRows('archive').reduce<EntryRow | null>(
      (max, row) => (max === null || Number(row.id) > Number(max.id) ? row : max),
      null,
    )
    if (latest) {
      archiveId = Number(latest.id)
      runAction('archive', archiveId, '登记归档')
    }
  }
  const receipt = appendAttempt(
    shift,
    '收档',
    completedCount,
    1,
    archiveId,
    `确认收档 1 份，确认时已有 ${completedCount} 笔办结分发`,
  )
  const rows = readShifts()
  const index = rows.findIndex((item) => item.id === shift.id)
  if (index >= 0) {
    rows[index] = { ...rows[index], 班次状态: '已办结' }
    writeShifts(rows)
  }
  return receipt
}

/** 交班时的尝试收档：分发未办结则拒办并留痕；已具备资格则直接实际收档。 */
export function attemptShiftArchive(shiftId: number): ActionResult & { receipt?: ArchiveHandoverAttempt } {
  const shift = getShift(shiftId)
  if (!shift) return { ok: false, message: `没有找到编号为 ${shiftId} 的交班班次` }
  const existing = successReceipt(shiftId)
  if (existing) {
    return {
      ok: false,
      message: `${shift.公报编号} 已收档，实收 ${existing.实际收档份数} 份，不能重复收档`,
      receipt: existing,
    }
  }
  const dist = distributionStatus(shift.公报编号)
  const round = attemptsFor(shiftId).length + 1
  if (dist.completedCount === 0) {
    const receipt = appendAttempt(
      shift,
      '拒办',
      0,
      0,
      null,
      `还没有办结的分发（待办 ${dist.pendingCount} 笔），收档被拒`,
    )
    return { ok: false, message: `${shift.公报编号} 还没有办结的分发，暂不能收档`, receipt }
  }
  const receipt = fileIntoArchive(shift, round, dist.completedCount)
  return {
    ok: true,
    message: `${shift.公报编号} 实际收档 ${receipt.实际收档份数} 份，确认时已办分发 ${dist.completedCount} 笔`,
    receipt,
  }
}

/**
 * 接手人人工确认续办。资格按当前分发台账实时核验，
 * 迟到班次明细里的旧拒办记录不会拦住本次续办；同一班只允许成功收档一次。
 */
export function confirmShiftArchive(shiftId: number): ActionResult & { receipt?: ArchiveHandoverAttempt } {
  const shift = getShift(shiftId)
  if (!shift) return { ok: false, message: `没有找到编号为 ${shiftId} 的交班班次` }
  const existing = successReceipt(shiftId)
  if (existing) {
    return {
      ok: false,
      message: `${shift.公报编号} 已收档，实收 ${existing.实际收档份数} 份，不能重复收档`,
      receipt: existing,
    }
  }
  const eligibility = checkShiftEligibility(shiftId)
  if (!eligibility.eligible) {
    return { ok: false, message: eligibility.message }
  }
  const round = attemptsFor(shiftId).length + 1
  const receipt = fileIntoArchive(shift, round, eligibility.completedCount)
  return {
    ok: true,
    message: `${shift.公报编号} 续办收档成功，实收 ${receipt.实际收档份数} 份`,
    receipt,
  }
}

// ====== 迟到明细：放行闸门 + 按需请求 ======

interface DetailGate {
  released: boolean
  releasedAt: string | null
}

function readGateMap(): Record<string, DetailGate> {
  return readKv<Record<string, DetailGate>>(GATE_KEY, {})
}

function writeGateMap(map: Record<string, DetailGate>): void {
  writeKv(GATE_KEY, map)
}

/** 分发侧准备好后才放行完整班次明细；放行瞬间冻结当时的办理结果作为迟到快照。 */
export function releaseShiftDetail(shiftId: number): ActionResult {
  const shift = getShift(shiftId)
  if (!shift) return { ok: false, message: `没有找到编号为 ${shiftId} 的交班班次` }
  const gates = readGateMap()
  gates[String(shiftId)] = { released: true, releasedAt: nowText() }
  writeGateMap(gates)
  const rows = readShifts()
  const index = rows.findIndex((item) => item.id === shiftId)
  if (index >= 0 && rows[index].明细状态 !== '已放行') {
    rows[index] = { ...rows[index], 明细状态: '已放行' }
    writeShifts(rows)
  }
  return { ok: true, message: `班次「${shift.班次名称}」完整明细已放行` }
}

export function isDetailReleased(shiftId: number): boolean {
  return readGateMap()[String(shiftId)]?.released ?? false
}

function readRequestLog(): Record<string, number> {
  return readKv<Record<string, number>>(REQUEST_KEY, {})
}

function logDetailRequest(shiftId: number): void {
  const log = readRequestLog()
  log[String(shiftId)] = (log[String(shiftId)] ?? 0) + 1
  writeKv(REQUEST_KEY, log)
}

/** 完整班次明细的实际请求次数（命中缓存不算请求），供界面与测试核验懒加载。 */
export function detailRequestCount(shiftId: number): number {
  return readRequestLog()[String(shiftId)] ?? 0
}

interface CachedShiftDetail {
  held: boolean
  shift: ArchiveShift
  message: string
  /** 放行瞬间冻结的办理结果，之后不再变化（迟到明细）。 */
  snapshotAttempts: ArchiveHandoverAttempt[]
}

function readDetailCache(): Record<string, CachedShiftDetail> {
  return readKv<Record<string, CachedShiftDetail>>(DETAIL_CACHE_KEY, {})
}

function writeDetailCache(map: Record<string, CachedShiftDetail>): void {
  writeKv(DETAIL_CACHE_KEY, map)
}

export function findShiftByCode(code: string): ArchiveShift | null {
  const target = code.trim()
  if (!target) return null
  return (
    readShifts().find((shift) => shift.公报编号 === target || shift.档案编号 === target) ?? null
  )
}

/**
 * 取完整班次明细。
 * - 闸门未放行：登记一次请求，但只回「暂缓」，不返回明细内容，且不缓存（放行后可再次请求）；
 * - 放行后首次请求：冻结当时的办理结果作为快照并缓存，之后展开走缓存、不再请求；
 * - 资格信息始终按当前分发台账实时计算，避免迟到快照挡住续办。
 */
export function fetchShiftDetail(shiftId: number): ShiftDetailResponse {
  const shift = getShift(shiftId)
  if (!shift) {
    return {
      held: true,
      shift: null,
      message: `没有找到编号为 ${shiftId} 的交班班次`,
      snapshotAttempts: [],
      liveAttempts: [],
      eligibility: [],
    }
  }
  const cache = readDetailCache()
  const cached = cache[String(shiftId)]
  if (cached) {
    return {
      ...cached,
      // 快照冻结，但班次头部状态与实时资格保持最新。
      shift: getShift(shiftId) ?? cached.shift,
      liveAttempts: attemptsFor(shiftId),
      eligibility: [checkShiftEligibility(shiftId)],
    }
  }

  logDetailRequest(shiftId)
  if (!isDetailReleased(shiftId)) {
    // 暂缓期间不返回任何班次明细内容（含办理留痕），只回暂缓提示。
    return {
      held: true,
      shift,
      message: '完整班次明细暂缓响应，请在分发侧就绪后再查看',
      snapshotAttempts: [],
      liveAttempts: [],
      eligibility: [],
    }
  }

  const snapshotAttempts = clone(attemptsFor(shiftId))
  const base: CachedShiftDetail = {
    held: false,
    shift,
    message: '完整班次明细已返回（迟到明细按放行时刻冻结）',
    snapshotAttempts,
  }
  cache[String(shiftId)] = base
  writeDetailCache(cache)
  return {
    ...base,
    liveAttempts: attemptsFor(shiftId),
    eligibility: [checkShiftEligibility(shiftId)],
  }
}

// ====== 分发台账辅助动作 ======

export function registerDistribution(values: Record<string, string>): ActionResult {
  return createEntry('distribution', values)
}

export function completeDistribution(distributionId: number): ActionResult {
  return runAction('distribution', distributionId, '登记分发')
}

// ====== 按班导出办理清单 ======

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return `"${text.replace(/"/g, '""')}"`
}

export function shiftRoster(shiftId: number): { filename: string; content: string } | null {
  const shift = getShift(shiftId)
  if (!shift) return null
  const header = [
    '记录类型', '交班班次', '班次名称', '公报编号', '档案编号', '尝试收档份数',
    '轮次', '办理结果', '确认时已办结分发份数', '实际收档份数', '当前收档状态', '说明', '办理时间',
  ]
  const lines = [header.map(csvCell).join(',')]
  for (const attempt of attemptsFor(shiftId)) {
    lines.push([
      '办理记录',
      shift.id,
      shift.班次名称,
      attempt.公报编号,
      attempt.档案编号,
      shift.尝试收档份数,
      attempt.轮次,
      attempt.办理结果,
      attempt.已办结分发份数,
      attempt.实际收档份数,
      attempt.办理结果 === '收档' ? '已收档' : '未收档',
      attempt.说明,
      attempt.办理时间,
    ].map(csvCell).join(','))
  }
  const eligibility = checkShiftEligibility(shiftId)
  lines.push([
    '当前状态',
    shift.id,
    shift.班次名称,
    shift.公报编号,
    shift.档案编号,
    shift.尝试收档份数,
    '',
    eligibility.filed ? '已收档' : '未收档',
    eligibility.completedCount,
    eligibility.filedCopies,
    eligibility.filed ? `已收档${eligibility.filedCopies}份` : '未收档',
    eligibility.message,
    '',
  ].map(csvCell).join(','))
  return {
    filename: `archive-handover-shift-${shiftId}.csv`,
    content: `\uFEFF${lines.join('\n')}`,
  }
}

export function resetArchiveHandover(): void {
  for (const key of [SHIFT_KEY, ATTEMPT_KEY, GATE_KEY, REQUEST_KEY, DETAIL_CACHE_KEY]) {
    removeKv(key)
  }
}
