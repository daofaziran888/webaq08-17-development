import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/publication-workflow', name: 'publication-workflow', component: () => import('@/views/PublicationWorkflow.vue') },
    { path: '/archive-handover', name: 'archive-handover', component: () => import('@/views/ArchiveHandoverView.vue') },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
