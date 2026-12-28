import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import starlightLinksValidator from 'starlight-links-validator';
import rewritePublicAssets from './src/plugins/rewrite-public-assets.mjs';

const site = process.env.SITE_URL || 'https://blade-hq.github.io';
const base = process.env.BASE_PATH || '/public-docs';

export default defineConfig({
  site,
  base,
  redirects: {
    '/docs/overview': `${base.replace(/\/$/, '')}/ops/architecture/`,
    '/docs/overview/': `${base.replace(/\/$/, '')}/ops/architecture/`,
  },
  markdown: {
    rehypePlugins: [[rewritePublicAssets, { base }]],
  },
  integrations: [
    mermaid({ enableLog: false }),
    starlight({
      title: 'Blade Agent 文档',
      description: 'Blade Agent 的使用、开发、接入、部署文档，以及版本更新和工程文章。',
      locales: {
        root: { label: '简体中文', lang: 'zh-CN' },
      },
      customCss: ['./src/styles/custom.css'],
      components: {
        Header: './src/components/Header.astro',
        SiteTitle: './src/components/SiteTitle.astro',
        Sidebar: './src/components/Sidebar.astro',
      },
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/blade-hq/public-docs' },
      ],
      lastUpdated: true,
      pagination: true,
      head: [
        { tag: 'link', attrs: { rel: 'preconnect', href: 'https://fonts.googleapis.com' } },
        { tag: 'link', attrs: { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: true } },
        { tag: 'link', attrs: { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;600&family=Noto+Serif+SC:wght@500;600;700&display=swap' } },
        { tag: 'link', attrs: { rel: 'alternate', type: 'application/rss+xml', title: 'Blade Agent Blog', href: `${base.replace(/\/$/, '')}/blog/rss.xml` } },
        { tag: 'link', attrs: { rel: 'alternate', type: 'application/rss+xml', title: 'Blade Agent 更新日志', href: `${base.replace(/\/$/, '')}/changelog/rss.xml` } },
      ],
      plugins: [
        starlightLinksValidator({
          errorOnRelativeLinks: false,
          exclude: [
            '/public-docs/downloads/**',
            '/downloads/**',
            // PR #10（小程序/插件/连接器）合并后移除以下三项
            '**/guide/miniapps/',
            '**/guide/plugins/',
            '**/guide/connectors/',
          ],
        }),
      ],
      sidebar: [
        {
          label: '开始使用',
          items: [
            { label: '产品白皮书', slug: 'whitepaper' },
            { label: '快速开始', slug: 'guide/getting-started' },
            { label: 'Blade OS 桌面', slug: 'guide/blade-os' },
          ],
        },
        {
          label: '使用手册',
          items: [
            {
              label: '智能助手',
              collapsed: false,
              items: [
                { label: '选择场景与角色', slug: 'guide/solutions-and-roles' },
                { label: '对话与交互', slug: 'guide/chat' },
                { label: '会话管理', slug: 'guide/sessions' },
                { label: '记忆功能', slug: 'guide/memory' },
                { label: '定时任务', slug: 'guide/scheduled-tasks' },
                { label: '小程序', slug: 'guide/miniapps' },
                { label: '连接器', slug: 'guide/connectors' },
                { label: '智能体插件', slug: 'guide/plugins' },
                { label: '浏览器插件', slug: 'guide/browser-extension' },
              ],
            },
            { label: '云电脑', slug: 'guide/cloud-computer' },
            { label: '软件工厂', slug: 'guide/factory' },
            { label: '技能编辑器', slug: 'guide/skill-editor' },
          ],
        },
        {
          label: '智能体开发',
          items: [
            { label: '智能体开发核心概念', slug: 'agent-dev/concepts' },
            {
              label: '小程序开发',
              items: [
                { label: '小程序开发概览', slug: 'agent-dev/miniapps' },
                { label: '开发第一个小程序', slug: 'agent-dev/miniapps/quickstart' },
                { label: '目录、清单与页面入口', slug: 'agent-dev/miniapps/structure' },
                { label: '页面运行与 SDK', slug: 'agent-dev/miniapps/runtime' },
                { label: '模型调用与数据记录', slug: 'agent-dev/miniapps/records' },
                { label: '智能体对话与事件', slug: 'agent-dev/miniapps/agent' },
                { label: '权限与外部服务', slug: 'agent-dev/miniapps/permissions' },
                { label: '任务评测', slug: 'agent-dev/miniapps/evaluation' },
                { label: '发布、更新与排错', slug: 'agent-dev/miniapps/publish' },
              ],
            },
            {
              label: '连接器开发',
              items: [
                { label: '创建个人连接器', slug: 'agent-dev/connector/create' },
                { label: '连接验证与业务操作', slug: 'agent-dev/connector/operations' },
              ],
            },
            {
              label: '插件开发',
              items: [
                { label: '插件开发概览', slug: 'agent-dev/plugin/overview' },
                { label: '开发第一个插件', slug: 'agent-dev/plugin/quickstart' },
                { label: '插件目录与清单', slug: 'agent-dev/plugin/structure' },
                { label: '为插件编写 Skill', slug: 'agent-dev/plugin/skills' },
                { label: '接入 MCP 工具', slug: 'agent-dev/plugin/mcp' },
                { label: '用户配置与账号认证', slug: 'agent-dev/plugin/configuration' },
                { label: '使用 MCP Apps 提供交互界面', slug: 'agent-dev/plugin/apps' },
                { label: '发布、安装与版本更新', slug: 'agent-dev/plugin/publish' },
              ],
            },
            {
              label: '解决方案开发',
              items: [
                { label: '目录结构与 manifest', slug: 'agent-dev/solution/structure' },
                { label: '业务角色配置', slug: 'agent-dev/solution/bizrole' },
                { label: '解决方案应用', slug: 'agent-dev/solution/app' },
                { label: '校验工具', slug: 'agent-dev/solution/validation' },
              ],
            },
            {
              label: '技能开发',
              items: [
                { label: 'SKILL.md 编写规范', slug: 'agent-dev/skill/skill-md' },
                { label: '技能注册中心', slug: 'agent-dev/skill/registry' },
                { label: '发布与版本管理', slug: 'agent-dev/skill/publish' },
                { label: '内置系统工具', slug: 'agent-dev/skill/tools' },
              ],
            },
            { label: '技能与解决方案调试', slug: 'agent-dev/debugging' },
          ],
        },
        {
          label: '应用接入',
          items: [
            { label: '接入核心概念', slug: 'integration/concepts' },
            { label: '端到端接入示例', slug: 'integration/end-to-end-example' },
            {
              label: '前端 SDK',
              items: [
                { label: 'React', slug: 'integration/frontend/react' },
                { label: 'Vue', slug: 'integration/frontend/vue' },
                { label: '聊天 UI 与自渲染', slug: 'integration/frontend/chat-ui' },
                { label: '宿主页面联动', slug: 'integration/frontend/host-integration' },
              ],
            },
            {
              label: '后端接入',
              items: [
                { label: 'Node.js', slug: 'integration/backend/nodejs' },
                { label: 'Python', slug: 'integration/backend/python' },
                { label: '鉴权与 Token', slug: 'integration/backend/auth' },
                { label: '文件上传', slug: 'integration/backend/file-upload' },
              ],
            },
            {
              label: '智能体能力',
              items: [
                { label: '工作模式', slug: 'integration/capabilities/work-modes' },
                { label: '指定解决方案与角色', slug: 'integration/capabilities/solution-role' },
                { label: '会话技能上传', slug: 'integration/capabilities/session-skill' },
                { label: '外部服务接入', slug: 'integration/capabilities/external-services' },
              ],
            },
            { label: 'SDK 接入排障', slug: 'integration/debugging' },
          ],
        },
        {
          label: 'API 参考',
          items: [
            { label: '概览', slug: 'api/overview' },
            { label: 'REST 接口', slug: 'api/rest' },
            { label: 'WebSocket 接口', slug: 'api/websocket' },
            { label: '核心类型', slug: 'api/types' },
            { label: '会话生命周期', slug: 'api/session-lifecycle' },
            { label: 'Chat 流程', slug: 'api/chat-flow' },
          ],
        },
        {
          label: '部署与运维',
          items: [
            { label: '架构与边界', slug: 'ops/architecture' },
            { label: 'Docker 部署', slug: 'ops/docker' },
            { label: 'Blade OAuth', slug: 'ops/oauth' },
            { label: 'LLM Gateway 配置', slug: 'ops/llm-gateway' },
            { label: '使用盒子内的大模型', slug: 'ops/use-llm' },
            { label: '沙箱镜像定制', slug: 'ops/sandbox' },
            { label: '环境变量参考', slug: 'ops/env' },
            { label: '版本与兼容性', slug: 'ops/version-compatibility' },
            { label: '监控与观测', slug: 'ops/monitoring' },
            { label: '安全与数据边界', slug: 'ops/security' },
          ],
        },
      ],
    }),
  ],
  vite: {
    server: { strictPort: true },
  },
});
