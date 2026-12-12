<template>
  <section class="page" data-module="archive-handover">
    <header class="page-head">
      <div>
        <h2>归档交班</h2>
        <p class="page-desc">
          交班档案员登记尝试收档的班次明细，接手档案员从原交班明细继续收档；完整班次明细暂缓响应，首次展开才请求。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-shift-create" type="button" @click="openCreate">
          登记归档交班
        </button>
        <RouterLink class="btn" to="/archive">回到归档台账</RouterLink>
      </div>
    </header>

    <p class="workflow-message" role="status" data-testid="handover-message">{{ message }}</p>

    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>班次</th>
            <th>公报编号</th>
            <th>档案编号</th>
            <th>档案位置</th>
            <th>交班/接手档案员</th>
            <th>尝试收档份数</th>
            <th>班次状态</th>
            <th>明细状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="shift in shifts" :key="shift.id" :data-testid="`shift-row-${shift.id}`">
            <td>{{ shift.班次名称 }}</td>
            <td>{{ shift.公报编号 }}</td>
            <td>{{ shift.档案编号 }}</td>
            <td>{{ shift.档案位置 }}</td>
            <td>{{ shift.交班档案员 }} → {{ shift.接手档案员 }}</td>
            <td>{{ shift.尝试收档份数 }}</td>
            <td>{{ shift.班次状态 }}</td>
            <td :data-testid="`detail-state-${shift.id}`">{{ shift.明细状态 }}</td>
            <td class="row-actions">
              <button class="link" type="button" :data-testid="`attempt-${shift.id}`" @click="attempt(shift.id)">
                尝试收档
              </button>
              <button class="link" type="button" :data-testid="`release-${shift.id}`" @click="release(shift.id)">
                放行明细
              </button>
              <button class="link" type="button" :data-testid="`expand-${shift.id}`" @click="toggleDetail(shift.id)">
                {{ expandedShift === shift.id ? '收起班次明细' : '展开班次明细' }}
              </button>
              <button class="link" type="button" :data-testid="`download-${shift.id}`" @click="download(shift.id)">
                下载本班清单
              </button>
            </td>
          </tr>
          <tr v-if="!shifts.length">
            <td colspan="9" class="empty-state">暂无归档交班班次，先登记一班</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 完整班次明细：只有展开时才发起请求；闸门未放行只回暂缓，不返回明细 -->
    <div v-if="expandedShift !== null" class="shift-detail" data-testid="shift-detail-panel">
      <h3>班次明细（班次 #{{ expandedShift }}）</h3>
      <p v-if="detail?.held" class="warn-text" data-testid="detail-held">
        {{ detail.message }}。明细请求计数：{{ requestCount(expandedShift) }}
      </p>
      <template v-else-if="detail">
        <p class="page-desc">{{ detail.message }}；明细请求计数：{{ requestCount(expandedShift) }}（命中缓存不再请求）</p>
        <table class="data-table">
          <thead>
            <tr>
              <th>轮次</th>
              <th>来源</th>
              <th>办理结果</th>
              <th>确认时已办结分发份数</th>
              <th>实际收档份数</th>
              <th>说明</th>
              <th>办理时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in detail.snapshotAttempts" :key="`snap-${row.id}`" :data-testid="`snapshot-row-${row.id}`">
              <td>{{ row.轮次 }}</td>
              <td>放行快照</td>
              <td>{{ row.办理结果 }}</td>
              <td>{{ row.已办结分发份数 }}</td>
              <td>{{ row.实际收档份数 }}</td>
              <td>{{ row.说明 }}</td>
              <td>{{ row.办理时间 }}</td>
            </tr>
          </tbody>
        </table>

        <h4>当前资格（按分发台账实时核验）</h4>
        <ul>
          <li v-for="item in detail.eligibility" :key="item.shiftId" :data-testid="`eligibility-${item.shiftId}`">
            {{ item.message }}
            <span :class="item.eligible ? 'ok-text' : 'warn-text'">
              （{{ item.eligible ? '当前可续办' : '当前不可续办' }}，已收档：{{ item.filed ? `是（${item.filedCopies} 份）` : '否' }}）
            </span>
          </li>
        </ul>

        <h4>最新办理结果（实时）</h4>
        <table class="data-table">
          <thead>
            <tr>
              <th>轮次</th><th>办理结果</th><th>实际收档份数</th><th>说明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in detail.liveAttempts" :key="`live-${row.id}`" :data-testid="`live-row-${row.id}`">
              <td>{{ row.轮次 }}</td>
              <td>{{ row.办理结果 }}</td>
              <td>{{ row.实际收档份数 }}</td>
              <td>{{ row.说明 }}</td>
            </tr>
            <tr v-if="!detail.liveAttempts.length">
              <td colspan="4" class="empty-state">尚无办理记录</td>
            </tr>
          </tbody>
        </table>

        <div class="page-actions">
          <button
            class="btn primary"
            type="button"
            data-testid="confirm-continue"
            :disabled="!canConfirm"
            @click="confirm"
          >
            人工确认续办收档
          </button>
          <RouterLink
            class="btn"
            :to="{ path: '/archive', query: { shift: String(expandedShift), code: detailCode } }"
            data-testid="back-to-ledger"
          >
            带原交班回归档台账核验
          </RouterLink>
        </div>
      </template>
    </div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="shift-create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记归档交班</h3>
        <label v-for="field in formFields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`shift-create-${field}`" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-shift-create" type="submit">确认登记并发布</button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import {
  attemptShiftArchive,
  confirmShiftArchive,
  createShift,
  detailRequestCount,
  fetchShiftDetail,
  listShifts,
  releaseShiftDetail,
  shiftRoster,
  type ArchiveShift,
  type ShiftDetailResponse,
} from '@/domain/archive-handover'

const route = useRoute()
const shifts = ref<ArchiveShift[]>([])
const message = ref('')
const showCreate = ref(false)
const formFields = [
  '班次名称', '交班档案员', '接手档案员', '交班日期',
  '公报编号', '档案编号', '档案位置', '尝试收档份数', '备注',
]
const createValues = ref<Record<string, string>>({})
const expandedShift = ref<number | null>(null)
const detail = ref<ShiftDetailResponse | null>(null)

const detailCode = computed(() => detail.value?.shift?.公报编号 ?? '')
const canConfirm = computed(() => Boolean(detail.value?.eligibility.some((item) => item.eligible)))

function refresh() {
  shifts.value = listShifts()
  if (expandedShift.value !== null) {
    detail.value = fetchShiftDetail(expandedShift.value)
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(formFields.map((field) => [field, '']))
  showCreate.value = true
}

function submitCreate() {
  const result = createShift(createValues.value)
  message.value = result.message
  if (result.ok) {
    showCreate.value = false
    refresh()
  }
}

function attempt(shiftId: number) {
  const result = attemptShiftArchive(shiftId)
  message.value = result.message
  refresh()
}

function release(shiftId: number) {
  const result = releaseShiftDetail(shiftId)
  message.value = result.message
  refresh()
}

function toggleDetail(shiftId: number) {
  if (expandedShift.value === shiftId) {
    expandedShift.value = null
    detail.value = null
    return
  }
  expandedShift.value = shiftId
  detail.value = fetchShiftDetail(shiftId)
}

function requestCount(shiftId: number): number {
  return detailRequestCount(shiftId)
}

function confirm() {
  if (expandedShift.value === null) return
  const result = confirmShiftArchive(expandedShift.value)
  message.value = result.message
  refresh()
}

function download(shiftId: number) {
  const roster = shiftRoster(shiftId)
  if (!roster) {
    message.value = '没有找到这班交班清单'
    return
  }
  const blob = new Blob([roster.content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = roster.filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
  message.value = `已下载班次 #${shiftId} 办理清单`
}

onMounted(() => {
  refresh()
  const queryShift = Number(route.query.shift)
  if (Number.isFinite(queryShift) && queryShift > 0 && listShifts().some((shift) => shift.id === queryShift)) {
    expandedShift.value = queryShift
    detail.value = fetchShiftDetail(queryShift)
  }
})
</script>

<style scoped>
.shift-detail {
  margin-top: 16px;
  padding: 14px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 8px;
}
.shift-detail h3,
.shift-detail h4 {
  margin: 10px 0 8px;
}
.warn-text {
  color: #b42318;
}
.ok-text {
  color: #175849;
}
.row-actions {
  flex-wrap: wrap;
}
</style>
