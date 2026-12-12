<template>
  <section class="page">
    <header class="page-head">
      <div>
        <h2>刊发办理</h2>
        <p class="page-desc">按公报编号核对校对、审签、发布和归档登记。</p>
      </div>
    </header>
    <form class="filter-bar" @submit.prevent="search">
      <label class="filter-item">
        <span>公报编号</span>
        <input v-model="query" required />
      </label>
      <button class="btn" type="submit">查找公报</button>
    </form>
    <p class="workflow-message" role="status">{{ message }}</p>
    <template v-if="result">
      <h3>{{ result.code }}</h3>
      <div class="workflow-stages">
        <section class="workflow-stage" aria-label="校对记录">
          <h4>校对记录</h4>
          <p>{{ result.proofingResult.message }}</p>
          <ul v-if="result.proofing.length">
            <li v-for="row in result.proofing" :key="row.id">
              <strong>{{ row['校对人'] }}</strong> {{ row['校对意见'] }}（{{ row.status }}）
            </li>
          </ul>
          <RouterLink to="/proofing">打开校对记录</RouterLink>
        </section>
        <section class="workflow-stage" aria-label="审签记录">
          <h4>审签记录</h4>
          <p v-if="!result.approval.length">暂无该公报的审签记录</p>
          <ul v-else>
            <li v-for="row in result.approval" :key="row.id">
              <strong>{{ row['签发人'] }}</strong> {{ row['签发日期'] }}（{{ row.status }}）
              <button v-if="canOperate(row.status)" class="link" type="button" @click="execute('sign', row.id)">签发</button>
            </li>
          </ul>
          <RouterLink to="/approval">打开审签记录</RouterLink>
        </section>
        <section class="workflow-stage" aria-label="发布登记">
          <h4>发布登记</h4>
          <p>{{ result.approvalResult.reason }}</p>
          <p v-if="!result.publication.length">暂无该公报的发布登记</p>
          <ul v-else>
            <li v-for="row in result.publication" :key="row.id">
              <strong>{{ row['发布渠道'] }}</strong> {{ row['发布日期'] }}（{{ row.status }}）
              <button v-if="canOperate(row.status)" class="link" type="button" @click="execute('publish', row.id)">登记发布</button>
              <button v-if="row.status === '已核准' && !row.abnormal && !result.archive.length" class="link" type="button" @click="execute('create-archive', row.id)">创建归档登记</button>
            </li>
          </ul>
          <RouterLink to="/publish">打开发布登记</RouterLink>
        </section>
        <section class="workflow-stage" aria-label="归档管理">
          <h4>归档管理</h4>
          <p v-if="result.handoverShift" class="handover-tag" data-testid="workflow-handover-tag">
            归档交班班次：{{ result.handoverShift.班次名称 }}（尝试收档 {{ result.handoverShift.尝试收档份数 }} 份）
          </p>
          <p v-if="!result.archive.length && !result.handoverShift">暂无该公报的归档登记</p>
          <ul v-else>
            <li v-for="row in result.archive" :key="row.id">
              <strong>{{ row['档案位置'] }}</strong> {{ row['保存份数'] }} 份（{{ row.status }}）
              <button v-if="canOperate(row.status)" class="link" type="button" @click="execute('confirm-archive', row.id)">确认归档</button>
            </li>
          </ul>
          <button
            v-if="result.handoverShift && !result.archive.length"
            class="link"
            type="button"
            data-testid="workflow-handover-confirm"
            @click="execute('confirm-archive', 0)"
          >
            按归档交班尝试收档
          </button>
          <RouterLink to="/archive">打开归档管理</RouterLink>
          <RouterLink v-if="result.handoverShift" :to="`/archive-handover`">打开归档交班</RouterLink>
        </section>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { lookupPublication, runPublicationOperation, type WorkflowOperation } from '@/domain/publication-workflow'

const query = ref('')
const result = ref<ReturnType<typeof lookupPublication>>()
const message = ref('')

function search() {
  const code = query.value.trim()
  if (!code) return
  message.value = ''
  result.value = lookupPublication(code)
}

function canOperate(status: string) {
  return status === '拟稿' || status === '待审读'
}

function execute(operation: WorkflowOperation, rowId: number) {
  if (!result.value) return
  const code = result.value.code
  const outcome = runPublicationOperation(code, operation, rowId)
  result.value = lookupPublication(code)
  message.value = outcome.message
}
</script>

<style scoped>
.workflow-stages {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr));
  gap: 1rem;
}
.workflow-stage {
  min-width: 0;
  padding: 1rem;
  border: 1px solid #d7e0ea;
  border-radius: .5rem;
  overflow-wrap: anywhere;
}
.workflow-stage h4 {
  margin: 0 0 .75rem;
}
.workflow-stage li {
  margin-bottom: .5rem;
}
.workflow-message {
  min-height: 1.5em;
}
.handover-tag {
  margin: 0 0 .5rem;
  padding: .35rem .5rem;
  background: #e6ede7;
  border-radius: .35rem;
  font-size: 12px;
}
</style>
