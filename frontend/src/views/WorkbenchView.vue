<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <!-- Cross-module interaction panel -->
    <details class="cross-module-panel" open>
      <summary class="cm-header">跨模块数据流 · 安全审计 {{ crossState.length > 0 ? `(${crossState.length}项)` : '' }}</summary>
      <div class="cm-body">
        <div v-for="item in crossState" :key="item.key" class="cm-item" :class="item.severity">
          <span class="cm-label">{{ item.label }}</span>
          <span class="cm-value">{{ item.value }}</span>
          <span v-if="item.action" class="cm-action">
            <button class="link" type="button" @click="runCrossAction(item)">{{ item.action }}</button>
          </span>
        </div>
        <div v-if="!crossState.length" class="cm-empty">当前模块暂无跨模块数据流提示</div>
      </div>
    </details>

    <!-- 归档交班接续面板：仅归档管理显示；只读普通台账数据与交班结果，不请求完整班次明细 -->
    <section v-if="meta.key === 'archive'" class="handover-panel" data-testid="archive-handover-panel">
      <h3>归档交班接续</h3>
      <form class="filter-bar" @submit.prevent="lookupHandover">
        <label class="filter-item">
          <span>档案编号 / 公报编号</span>
          <input v-model="handoverCode" data-testid="handover-code" placeholder="交班带入，无需重新查找档案编号" />
        </label>
        <button class="btn" type="submit" data-testid="handover-lookup">核验交班资格</button>
        <RouterLink class="btn ghost" to="/archive-handover">打开归档交班</RouterLink>
      </form>
      <p v-if="handoverMessage" class="workflow-message" role="status" data-testid="handover-ledger-message">{{ handoverMessage }}</p>
      <table v-if="handoverShift" class="data-table">
        <thead>
          <tr>
            <th>班次</th><th>公报编号</th><th>档案编号</th><th>明细状态</th><th>当前资格</th><th>办理留痕</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr :data-testid="`ledger-handover-row-${handoverShift.id}`">
            <td>{{ handoverShift.班次名称 }}</td>
            <td>{{ handoverShift.公报编号 }}</td>
            <td>{{ handoverShift.档案编号 }}</td>
            <td>{{ handoverShift.明细状态 }}</td>
            <td :data-testid="`ledger-eligibility-${handoverShift.id}`">{{ handoverEligibility?.message ?? '未核验' }}</td>
            <td>
              <ul class="attempt-list">
                <li v-for="attempt in handoverAttempts" :key="attempt.id" :data-testid="`ledger-attempt-${attempt.id}`">
                  第{{ attempt.轮次 }}轮 · {{ attempt.办理结果 }} · 实收{{ attempt.实际收档份数 }}份
                  （确认时已办结分发{{ attempt.已办结分发份数 }}笔）
                </li>
                <li v-if="!handoverAttempts.length">尚无办理记录</li>
              </ul>
            </td>
            <td>
              <button
                class="btn primary"
                type="button"
                data-testid="ledger-confirm-handover"
                :disabled="!handoverEligibility?.eligible"
                @click="confirmFromLedger"
              >
                人工确认续办
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="crossMessage" class="cross-info">{{ crossMessage }}</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import {
  canPublishAfterApproval,
  checkProofingBeforeApproval,
  triggerArchiveAfterPublish,
  checkReferencedRetractions,
  updatePublishAfterRetract,
  verifyApprovalChain,
  getCrossModuleDashboard,
  syncArchiveCopiesFromDistribution,
  monthlyStatistics,
} from '@/domain/cross-module'
import {
  attemptsFor,
  checkShiftEligibility,
  confirmShiftArchive,
  findShiftByCode,
  type ArchiveShift,
  type ShiftEligibility,
} from '@/domain/archive-handover'

const route = useRoute()

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const crossMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])

interface CrossItem { key: string; label: string; value: string; severity: 'info' | 'warn' | 'error'; action?: string; actionArgs?: Record<string, unknown> }

const crossState = computed<CrossItem[]>(() => {
  const items: CrossItem[] = []
  const key = meta.key

  if (key === 'approval') {
    for (const row of rows.value) {
      const code = String(row['文稿编号'] ?? '')
      if (code) {
        const pf = checkProofingBeforeApproval(code)
        items.push({
          key: `proofing-${code}`,
          label: `校对→审签 (${code})`,
          value: pf.message,
          severity: pf.canApprove ? 'info' : 'warn',
          action: !pf.canApprove && pf.failed.length > 0 ? '查看校对失败详情' : undefined,
        })
      }
    }
  }

  if (key === 'publish') {
    for (const row of rows.value) {
      const code = String(row['公报编号'] ?? '')
      if (code) {
        const ap = canPublishAfterApproval(code)
        items.push({
          key: `approval-${code}`,
          label: `审签→发布 (${code})`,
          value: ap.reason,
          severity: ap.allowed ? 'info' : 'warn',
        })
      }
    }
  }

  if (key === 'retract') {
    for (const row of rows.value) {
      if (row.status === '已核准') {
        const pid = Number(row.id)
        items.push({
          key: `retract-publish-${pid}`,
          label: `撤回→发布 (ID:${pid})`,
          value: '撤回完成后将更新发布登记状态',
          severity: 'warn',
          action: '执行关联发布更新',
          actionArgs: { fn: 'updatePublishAfterRetract', id: pid },
        })
      }
    }
    if (rows.value.length === 0) {
      for (const row of rows.value) {
        items.push({
          key: `ref-check`,
          label: '引用撤回检查',
          value: '检查被引用公报是否已撤回',
          severity: 'info',
        })
        break
      }
    }
  }

  if (key === 'archive') {
    for (const row of rows.value) {
      const code = String(row['档案标识'] ?? '') || String(row['备注'] ?? '')
      items.push({
        key: `dist-archive-${row.id}`,
        label: `分发→归档`,
        value: '分发完成后关联归档保存份数',
        severity: 'info',
        action: '同步分发份数',
        actionArgs: { fn: 'syncArchiveCopiesFromDistribution' },
      })
      break
    }
  }

  if (key === 'format') {
    items.push({
      key: 'format-approval-link',
      label: '格式审查→审签',
      value: '格式审查不合格则禁止签发',
      severity: 'info',
    })
  }

  if (key === 'schedule') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      items.push({
        key: `deadline-${row.id}`,
        label: `截稿日期`,
        value: `截稿日：${String(row['截稿日期'] ?? '-')}，检查文稿提交时限`,
        severity: 'info',
      })
      break
    }
  }

  if (key === 'handover') {
    items.push({
      key: 'handover-summary',
      label: '待处理汇总',
      value: '汇总所有待处理文稿、审签、校对与发布登记',
      severity: 'info',
    })
  }

  if (key === 'monthly') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      const month = String(row['统计月份'] ?? '')
      if (month) {
        const stats = monthlyStatistics(month)
        items.push({
          key: `stats-${month}`,
          label: `统计：${month}`,
          value: `刊发${stats.publishCount}篇，退稿率${stats.rejectRate}%`,
          severity: 'info',
        })
      }
      break
    }
  }

  if (key === 'audit') {
    items.push({
      key: 'audit-format-link',
      label: '质量检查→格式审查',
      value: '质量检查结论影响格式审查规则的严格程度',
      severity: 'info',
    })
  }

  // Security audit for article
  if (key === 'article') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      const code = String(row['公报编号'] ?? row['文稿标识'] ?? '')
      if (code) {
        const chain = verifyApprovalChain(code)
        items.push({
          key: `security-${code}`,
          label: `安全审核 (${code})`,
          value: chain.verified ? '审核链完整' : chain.missing.join('；'),
          severity: chain.verified ? 'info' : 'error',
        })
      }
    }
  }

  if (key === 'column') {
    items.push({
      key: 'column-article-link',
      label: '栏目→文稿',
      value: '栏目刊登类别决定文稿归类',
      severity: 'info',
    })
  }

  if (key === 'annex') {
    items.push({
      key: 'annex-format-link',
      label: '附件→格式审查',
      value: '附件形式决定格式审查的审查项目',
      severity: 'info',
    })
  }

  if (key === 'reference') {
    for (const row of rows.value.filter(r => r.status === '已核准')) {
      const code = String(row['引用文号'] ?? '')
      if (code) {
        const rr = checkReferencedRetractions(code)
        items.push({
          key: `ref-retract-${code}`,
          label: `引用→撤回 (${code})`,
          value: rr.message,
          severity: rr.needsCorrection ? 'error' : 'info',
        })
      }
    }
  }

  if (key === 'notice') {
    items.push({
      key: 'notice-flow-link',
      label: '通知→审签/校对',
      value: '编务通知下达后影响审签和校对流程',
      severity: 'info',
    })
  }

  return items
})

function runCrossAction(item: CrossItem) {
  crossMessage.value = ''
  try {
    const fn = String(item.actionArgs?.fn ?? '')
    if (fn === 'updatePublishAfterRetract') {
      const result = updatePublishAfterRetract(Number(item.actionArgs?.id))
      crossMessage.value = result.message
    } else if (fn === 'syncArchiveCopiesFromDistribution') {
      const result = syncArchiveCopiesFromDistribution()
      crossMessage.value = `同步了${result.updated}条分发份数`
    }
    void reload()
  } catch (error) {
    crossMessage.value = error instanceof Error ? error.message : '跨模块操作失败'
  }
}
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

// ====== 归档交班：从普通台账带交班上下文核验并确认，全程不请求完整班次明细 ======
const handoverCode = ref('')
const handoverShift = ref<ArchiveShift | null>(null)
const handoverEligibility = ref<ShiftEligibility | null>(null)
const handoverAttempts = ref<ReturnType<typeof attemptsFor>>([])
const handoverMessage = ref('')

function refreshHandoverContext(shift: ArchiveShift | null) {
  handoverShift.value = shift
  if (!shift) {
    handoverEligibility.value = null
    handoverAttempts.value = []
    return
  }
  // 只读取交班留痕与实时资格，不展开完整班次明细，明细请求计数保持不变。
  handoverEligibility.value = checkShiftEligibility(shift.id)
  handoverAttempts.value = attemptsFor(shift.id)
}

function lookupHandover() {
  handoverMessage.value = ''
  const code = handoverCode.value.trim()
  if (!code) {
    handoverMessage.value = '请输入交班带入的档案编号或公报编号'
    return
  }
  const shift = findShiftByCode(code)
  refreshHandoverContext(shift)
  handoverMessage.value = shift
    ? `已定位交班班次「${shift.班次名称}」，未请求完整班次明细`
    : '没有找到对应公报编号的归档交班'
}

function confirmFromLedger() {
  if (!handoverShift.value) return
  const result = confirmShiftArchive(handoverShift.value.id)
  handoverMessage.value = result.message
  if (result.ok) {
    refreshHandoverContext(handoverShift.value)
    void reload()
  }
}

watch(() => route.query, (query) => {
  if (meta.key !== 'archive') return
  const code = typeof query.code === 'string' ? query.code : ''
  if (code) {
    handoverCode.value = code
    refreshHandoverContext(findShiftByCode(code))
    handoverMessage.value = '已从归档交班带回原交班与待办公报，可直接核验确认'
  }
}, { immediate: true })

onMounted(reload)
</script>
