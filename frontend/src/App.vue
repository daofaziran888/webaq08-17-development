<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">公报编辑管理台</h1>
      <nav class="nav-list">
        <RouterLink v-for="item in navItems" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">编辑政务公报，管理栏目编排、审签流程与发布登记，保存后可追溯发布历史。</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
const navItems = [{ label: "运营概览", path: "/" }, { label: "刊发办理", path: "/publication-workflow" }, { label: "公报文稿", path: "/article" }, { label: "栏目划分", path: "/column" }, { label: "审签记录", path: "/approval" }, { label: "校对记录", path: "/proofing" }, { label: "发布登记", path: "/publish" }, { label: "归档管理", path: "/archive" }, { label: "归档交班", path: "/archive-handover" }, { label: "撤回更正", path: "/retract" }, { label: "附件清单", path: "/annex" }, { label: "引用登记", path: "/reference" }, { label: "分发记录", path: "/distribution" }, { label: "格式审查", path: "/format" }, { label: "索引目录", path: "/index" }, { label: "编务通知", path: "/notice" }, { label: "刊期排期", path: "/schedule" }, { label: "印鉴使用", path: "/seal" }, { label: "编务交接", path: "/handover" }, { label: "编务月报", path: "/monthly" }, { label: "质量检查", path: "/audit" }]
</script>
