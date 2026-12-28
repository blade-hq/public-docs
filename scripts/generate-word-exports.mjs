import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, posix, relative, resolve } from 'node:path';
import { parse as parseHtml } from 'node-html-parser';
import { renderMermaid } from 'beautiful-mermaid';
import sharp from 'sharp';
import {
  AlignmentType,
  Bookmark,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  InternalHyperlink,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');
const DIST = process.env.WORD_EXPORT_DIST_DIR ? resolve(process.env.WORD_EXPORT_DIST_DIR) : join(ROOT, 'dist');
const PUBLIC_DIR = join(ROOT, 'public');
const EXPORT_DIR = join(DIST, 'exports');

const MANUAL_VERSION = process.env.MANUAL_VERSION || 'v2612.1';
const MANUAL_DATE = process.env.MANUAL_DATE || new Date().toISOString().slice(0, 10);
const MANUAL_TITLE = 'Blade Agent 产品使用与运维手册';
const MANUAL_SUBTITLE = '企业级 AI 智能体平台完整文档';
const MANUAL_ONLINE_URL = (process.env.MANUAL_ONLINE_URL || 'https://docs.bladeai.com.cn').replace(/\/$/, '');

const RAW_BASE = process.env.BASE_PATH || '/public-docs';
const BASE_PREFIX = RAW_BASE === '/' ? '/' : `/${RAW_BASE.replace(/^\/+|\/+$/g, '')}/`;

const DOCX_REL_PATH = `exports/blade-agent-manual-${MANUAL_VERSION}.docx`;
const DOCX_DOWNLOAD_NAME = `Blade-Agent-使用与运维手册-${MANUAL_VERSION}.docx`;
const ZIP_DOWNLOAD_NAME = `Blade-Agent-使用与运维手册-${MANUAL_VERSION}-含演示视频.zip`;
const MANIFEST_REL_PATH = 'exports/manual-manifest.json';

const FONT_BODY = {
  ascii: 'Calibri',
  hAnsi: 'Calibri',
  eastAsia: 'Microsoft YaHei',
  cs: 'Microsoft YaHei',
};

const FONT_MONO = {
  ascii: 'Consolas',
  hAnsi: 'Consolas',
  eastAsia: 'Microsoft YaHei',
  cs: 'Consolas',
};

const COLORS = {
  ink: '2C2A26',
  inkSoft: '46433D',
  muted: '6F6B63',
  accent: '8C5A38',
  accentDark: '5C3A24',
  paper: 'F6F4EF',
  paper2: 'EFECE4',
  border: 'D4CEC2',
  borderStrong: 'B9B1A2',
  codeBg: 'F5F3EE',
  videoBg: 'F7F3EC',
  white: 'FFFFFF',
};

const MERMAID_VARS = {
  '--bg': '#FFFFFF',
  '--fg': '#2C2A26',
  '--muted': '#6F6B63',
  '--line': '#7A756C',
  '--accent': '#8C5A38',
  '--surface': '#F6F4EF',
  '--border': '#C9C3B6',
  '--_text': '#2C2A26',
  '--_text-sec': '#5C5850',
  '--_text-muted': '#6F6B63',
  '--_text-faint': '#9A948A',
  '--_line': '#7A756C',
  '--_arrow': '#8C5A38',
  '--_node-fill': '#F6F4EF',
  '--_node-stroke': '#C9C3B6',
  '--_group-fill': '#FFFFFF',
  '--_group-hdr': '#EFECE4',
  '--_inner-stroke': '#DCD6C9',
  '--_key-badge': '#EFECE4',
};

const MAX_IMG_WIDTH_PX = 560; // ~5.8 inches on A4 with 1-inch margins
const MAX_IMG_HEIGHT_PX = 620;
const CONTENT_WIDTH_DXA = 9026; // A4 (11906) - 2 * 1440 margins

// Recent changelog slugs explicitly included in Part 5 (older v2608/v2610 are linked online, not embedded)
const INCLUDED_CHANGELOG_SLUGS = ['changelog/v2612-1-0', 'changelog/v2612-0-0'];

function flattenMermaidSvg(svg) {
  let out = svg
    .replace(/@import\s+url\([^)]+\);?/g, '')
    .replace(/background:\s*var\(--bg\)/g, 'background:#FFFFFF');
  for (let pass = 0; pass < 3; pass += 1) {
    out = out.replace(/var\((--[a-zA-Z0-9_-]+)(?:,\s*[^)]+)?\)/g, (_, name) => MERMAID_VARS[name] || '#2C2A26');
  }
  return out;
}

function decodeText(str) {
  if (!str) return '';
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function normalizeInlineSpace(str) {
  return decodeText(str).replace(/[\t\r\n]+/g, ' ').replace(/ {2,}/g, ' ');
}

function stripLeadingSectionNumber(text) {
  // Strip small manual numbers like "1 产品全景" or "1.1 三个产品", while preserving version numbers like "2612.1.1"
  return text.replace(/^\d{1,2}(?:\.\d{1,2})*\.?\s+/, '').trim();
}

/**
 * Extract ordered slugs from astro.config.mjs sidebar so the manual stays aligned
 * with the live site navigation without duplicating the page list by hand.
 */
function readSidebarSlugsFromConfig() {
  const cfgPath = join(ROOT, 'astro.config.mjs');
  const src = readFileSync(cfgPath, 'utf8');
  const sidebarIdx = src.indexOf('sidebar:');
  const body = sidebarIdx >= 0 ? src.slice(sidebarIdx) : src;
  const slugs = [];
  const re = /slug:\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(body)) !== null) {
    if (!slugs.includes(m[1])) slugs.push(m[1]);
  }
  return slugs;
}

function htmlPathForSlug(slug) {
  return join(DIST, slug, 'index.html');
}

function buildBookPlan() {
  const sidebarSlugs = readSidebarSlugsFromConfig().filter((s) => existsSync(htmlPathForSlug(s)));

  // Part 2 holds the workbench pages inside guide/*; Part 1 holds all remaining guide/* pages
  const workbenchSlugs = new Set(['guide/cloud-computer', 'guide/factory', 'guide/skill-editor']);

  const part1Slugs = sidebarSlugs.filter((s) => s.startsWith('guide/') && !workbenchSlugs.has(s));
  const part2Slugs = sidebarSlugs.filter((s) => workbenchSlugs.has(s));
  const part3Slugs = sidebarSlugs.filter((s) => s.startsWith('ops/'));
  const agentDevSlugs = sidebarSlugs.filter((s) => s.startsWith('agent-dev/'));
  const integrationSlugs = sidebarSlugs.filter((s) => s.startsWith('integration/'));
  const apiSlugs = sidebarSlugs.filter((s) => s.startsWith('api/'));
  const part4Slugs = [...agentDevSlugs, ...integrationSlugs, ...apiSlugs];
  const part5Slugs = [
    ...sidebarSlugs.filter((s) => s === 'whitepaper'),
    ...INCLUDED_CHANGELOG_SLUGS.filter((s) => existsSync(htmlPathForSlug(s))),
  ];

  // Catch any sidebar slug not yet categorized so nothing is silently dropped
  const assigned = new Set([...part1Slugs, ...part2Slugs, ...part3Slugs, ...part4Slugs, ...part5Slugs]);
  for (const s of sidebarSlugs) {
    if (!assigned.has(s)) {
      part4Slugs.push(s);
      assigned.add(s);
    }
  }

  const rawParts = [
    {
      num: 1,
      title: '快速上手与日常使用',
      summary: '面向业务人员与日常使用者，覆盖首次登录、Blade OS 桌面、角色选择、对话交互、会话管理、记忆功能、定时任务与浏览器插件。',
      slugs: part1Slugs,
    },
    {
      num: 2,
      title: '进阶能力与工作台',
      summary: '介绍云电脑、软件工厂与可视化技能编辑器等进阶工作台能力，帮助团队沉淀可复用的应用与工作流。',
      slugs: part2Slugs,
    },
    {
      num: 3,
      title: '运维与部署指南',
      summary: '面向私有化部署与运维团队，完整说明系统架构边界、Docker 部署、Blade OAuth、大模型接入、沙箱镜像、环境变量、监控观测与安全合规。',
      slugs: part3Slugs,
    },
    {
      num: 4,
      title: '开发者与系统集成',
      summary: '覆盖智能体开发（插件、解决方案、技能与调试）、前后端应用接入 SDK（React / Vue / Node.js / Python）以及 REST 与 WebSocket 接口参考。',
      slugs: part4Slugs,
    },
    {
      num: 5,
      title: '平台白皮书与版本更新日志',
      summary: '提供 Blade Agent 平台整体架构白皮书，并收录 2612 系列正式版本（v2612.1.0、v2612.0.0）的完整升级与变更说明。',
      slugs: part5Slugs,
    },
  ].filter((p) => p.slugs.length > 0);

  let chapterSeq = 0;
  const parts = [];
  const chapterBySlug = new Map();

  for (const part of rawParts) {
    const chapters = [];
    for (const slug of part.slugs) {
      const htmlFilePath = htmlPathForSlug(slug);
      const html = readFileSync(htmlFilePath, 'utf8');
      const root = parseHtml(html);
      const contentEl = root.querySelector('.sl-markdown-content');
      if (!contentEl) continue;

      chapterSeq += 1;
      const h1El = root.querySelector('h1#_top') || root.querySelector('main h1') || root.querySelector('h1');
      let title = (h1El ? cleanHeadingText(h1El) : '') || decodeText(root.querySelector('title')?.text || slug).replace(/\s*\|.*$/, '').trim();
      if (slug.startsWith('changelog/') && !title.includes('更新日志')) {
        title = `${title} 更新日志`;
      }

      const metaDesc = decodeText(root.querySelector('meta[name="description"]')?.getAttribute('content') || '').trim();
      const deckEl = contentEl.querySelector('.article-deck');
      const deckText = deckEl ? normalizeInlineSpace(deckEl.text).trim() : '';
      const firstPara = contentEl.querySelector('p');
      const firstParaText = firstPara ? normalizeInlineSpace(firstPara.text).trim() : '';
      const leadIn = metaDesc || deckText || firstParaText;

      const ch = {
        num: chapterSeq,
        slug,
        pageRoute: `${slug}/`,
        htmlFilePath,
        title,
        leadIn,
        bookmarkId: `chapter_${chapterSeq}`,
        partNum: part.num,
        partTitle: part.title,
        root,
        contentEl,
      };
      chapters.push(ch);
      chapterBySlug.set(slug, ch);
    }

    parts.push({
      ...part,
      bookmarkId: `part_${part.num}`,
      chapters,
      startChapter: chapters[0]?.num || 0,
      endChapter: chapters[chapters.length - 1]?.num || 0,
    });
  }

  return { parts, chapterBySlug, totalChapters: chapterSeq };
}

function resolveDistAsset(rawSrc, htmlFilePath) {
  if (!rawSrc || /^https?:\/\//i.test(rawSrc) || rawSrc.startsWith('data:')) return null;
  const cleanSrc = decodeURIComponent(rawSrc.split('#')[0].split('?')[0]);

  let relFromDist = null;
  if (cleanSrc.startsWith('/')) {
    if (BASE_PREFIX !== '/' && cleanSrc.startsWith(BASE_PREFIX)) {
      relFromDist = cleanSrc.slice(BASE_PREFIX.length);
    } else {
      relFromDist = cleanSrc.replace(/^\/+/, '');
    }
  } else {
    const pageRelDir = relative(DIST, dirname(htmlFilePath)).replace(/\\/g, '/');
    relFromDist = posix.normalize(posix.join(pageRelDir || '.', cleanSrc)).replace(/^\/+/, '');
  }

  const distCandidate = join(DIST, relFromDist);
  if (existsSync(distCandidate) && statSync(distCandidate).isFile()) {
    return { absPath: distCandidate, relPath: relFromDist };
  }
  const pubCandidate = join(PUBLIC_DIR, relFromDist);
  if (existsSync(pubCandidate) && statSync(pubCandidate).isFile()) {
    return { absPath: pubCandidate, relPath: relFromDist };
  }
  return null;
}

function resolveTargetChapter(rawHref, currentSlug, chapterBySlug) {
  if (!rawHref || rawHref.startsWith('#') || /^https?:\/\//i.test(rawHref) || rawHref.startsWith('mailto:')) {
    return null;
  }
  const cleanHref = decodeURIComponent(rawHref.split('#')[0].split('?')[0]).trim();
  if (!cleanHref) return null;

  const normalizeCandidate = (p) =>
    p
      .replace(/^\/+/, '')
      .replace(/\/index\.html$/, '')
      .replace(/\.(mdx?|html)$/, '')
      .replace(/\/+$/, '');

  const candidates = [];

  if (cleanHref.startsWith('/')) {
    let stripped = cleanHref;
    if (BASE_PREFIX !== '/' && stripped.startsWith(BASE_PREFIX)) {
      stripped = stripped.slice(BASE_PREFIX.length);
    }
    candidates.push(normalizeCandidate(stripped));
  } else {
    // 1) Relative to rendered directory route (e.g. /guide/chat/ + ../memory/ -> guide/memory)
    candidates.push(normalizeCandidate(posix.normalize(posix.join('/', `${currentSlug}/`, cleanHref))));
    // 2) Relative to source markdown directory (e.g. /api + ./chat-flow.md -> api/chat-flow)
    const parentDir = posix.dirname(`/${currentSlug}`);
    candidates.push(normalizeCandidate(posix.normalize(posix.join(parentDir, cleanHref))));
  }

  for (const slug of candidates) {
    if (chapterBySlug.has(slug)) {
      return chapterBySlug.get(slug);
    }
  }
  return null;
}

function resolveOnlineUrl(href, pageRoute) {
  if (!href) return '';
  if (/^https?:\/\//i.test(href) || href.startsWith('mailto:')) return href;
  if (href.startsWith('#')) return `${MANUAL_ONLINE_URL}/${pageRoute}${href}`;
  if (href.startsWith('/')) {
    let pathPart = href;
    if (BASE_PREFIX !== '/' && pathPart.startsWith(BASE_PREFIX)) {
      pathPart = `/${pathPart.slice(BASE_PREFIX.length)}`;
    }
    return `${MANUAL_ONLINE_URL}${pathPart}`;
  }
  const normalized = posix.normalize(posix.join('/', pageRoute, href));
  return `${MANUAL_ONLINE_URL}${normalized}`;
}

async function loadImageForDocx(absPath) {
  const ext = extname(absPath).toLowerCase();
  const raw = readFileSync(absPath);
  let data = raw;
  let type = 'png';

  if (ext === '.jpg' || ext === '.jpeg') {
    type = 'jpg';
  } else if (ext === '.png') {
    type = 'png';
  } else {
    data = await sharp(raw, ext === '.svg' ? { density: 192 } : undefined)
      .flatten({ background: '#FFFFFF' })
      .png()
      .toBuffer();
    type = 'png';
  }

  const meta = await sharp(data).metadata();
  const origW = meta.width || 800;
  const origH = meta.height || 450;

  let width = origW;
  let height = origH;
  if (width > MAX_IMG_WIDTH_PX) {
    const ratio = MAX_IMG_WIDTH_PX / width;
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }
  if (height > MAX_IMG_HEIGHT_PX) {
    const ratio = MAX_IMG_HEIGHT_PX / height;
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  return { data, type, width: Math.max(24, width), height: Math.max(24, height) };
}

async function renderMermaidPng(code) {
  const rawSvg = await renderMermaid(code.trim(), {
    bg: '#FFFFFF',
    fg: '#2C2A26',
    font: 'Noto Sans SC, Noto Sans CJK SC, PingFang SC, Microsoft YaHei, Hiragino Sans GB, sans-serif',
  });
  const cleanSvg = flattenMermaidSvg(rawSvg);
  const data = await sharp(Buffer.from(cleanSvg), { density: 192 })
    .flatten({ background: '#FFFFFF' })
    .png()
    .toBuffer();
  const meta = await sharp(data).metadata();
  const origW = meta.width || 900;
  const origH = meta.height || 400;
  let width = origW;
  let height = origH;
  if (width > MAX_IMG_WIDTH_PX) {
    const ratio = MAX_IMG_WIDTH_PX / width;
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }
  if (height > MAX_IMG_HEIGHT_PX) {
    const ratio = MAX_IMG_HEIGHT_PX / height;
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }
  return { data, type: 'png', width: Math.max(60, width), height: Math.max(40, height) };
}

function makeTextRun(text, style = {}) {
  return new TextRun({
    text,
    font: style.code ? FONT_MONO : FONT_BODY,
    size: style.size ?? (style.code ? 18 : 20),
    bold: !!style.bold,
    italics: !!style.italics,
    strike: !!style.strike,
    color: style.color ?? (style.code ? COLORS.accentDark : COLORS.ink),
    shading: style.code
      ? { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.codeBg }
      : undefined,
    underline: style.underline ? {} : undefined,
  });
}

function getPreviousTextSnippet(node) {
  const parent = node.parentNode;
  if (!parent || !parent.childNodes) return '';
  const idx = parent.childNodes.indexOf(node);
  if (idx <= 0) return '';
  let buf = '';
  for (let i = idx - 1; i >= 0 && buf.length < 12; i -= 1) {
    const sib = parent.childNodes[i];
    buf = normalizeInlineSpace(sib.text || sib.rawText || '') + buf;
  }
  return buf.trimEnd();
}

function collectInlineChildren(node, ctx, style = {}) {
  const out = [];
  if (!node) return out;

  if (node.nodeType === 3) {
    const text = normalizeInlineSpace(node.rawText);
    if (text) out.push(makeTextRun(text, style));
    return out;
  }
  if (node.nodeType !== 1) return out;

  const tag = node.tagName.toLowerCase();
  const cls = node.getAttribute('class') || '';
  if (['script', 'style', 'link', 'svg', 'button', 'input'].includes(tag)) return out;
  if (cls.includes('sl-anchor-link') || cls.includes('sr-only')) return out;

  if (tag === 'br') {
    out.push(new TextRun({ text: '', break: 1 }));
    return out;
  }
  if (tag === 'strong' || tag === 'b') {
    for (const c of node.childNodes) out.push(...collectInlineChildren(c, ctx, { ...style, bold: true }));
    return out;
  }
  if (tag === 'em' || tag === 'i') {
    for (const c of node.childNodes) out.push(...collectInlineChildren(c, ctx, { ...style, italics: true }));
    return out;
  }
  if (tag === 'del' || tag === 's') {
    for (const c of node.childNodes) out.push(...collectInlineChildren(c, ctx, { ...style, strike: true }));
    return out;
  }
  if (tag === 'code' || tag === 'kbd') {
    const raw = decodeText(node.text);
    if (raw) out.push(makeTextRun(raw, { ...style, code: true }));
    return out;
  }
  if (tag === 'a') {
    const href = node.getAttribute('href');
    const linkText = normalizeInlineSpace(node.text).trim();
    if (!linkText) return out;

    // 1) Internal cross-reference to another included chapter -> clickable InternalHyperlink
    const targetChapter = resolveTargetChapter(href, ctx.slug, ctx.book.chapterBySlug);
    if (targetChapter) {
      ctx.book.internalLinkCount += 1;
      const prevText = getPreviousTextSnippet(node);
      const sameTitle = linkText === targetChapter.title;
      let display;
      if (sameTitle) {
        if (/[见按从读看→、]$/.test(prevText) || /详见$|参见$/.test(prevText)) {
          display = `第 ${targetChapter.num} 章《${targetChapter.title}》`;
        } else {
          display = `见第 ${targetChapter.num} 章《${targetChapter.title}》`;
        }
      } else {
        display = `${linkText}（见第 ${targetChapter.num} 章《${targetChapter.title}》）`;
      }

      if (ctx.book.sampleInternalLinks.length < 12) {
        ctx.book.sampleInternalLinks.push({
          from: `第 ${ctx.chapterNum} 章《${ctx.chapterTitle}》`,
          to: `第 ${targetChapter.num} 章《${targetChapter.title}》`,
          rendered: display,
        });
      }

      out.push(
        new InternalHyperlink({
          anchor: targetChapter.bookmarkId,
          children: [makeTextRun(display, { ...style, color: COLORS.accent, underline: true })],
        }),
      );
      return out;
    }

    // 2) Same-page anchor (#...)
    if (href && href.startsWith('#')) {
      out.push(makeTextRun(linkText, { ...style, color: COLORS.inkSoft }));
      return out;
    }

    // 3) External URL or excluded page (downloads, legacy changelogs, etc.) -> visible full URL
    const url = resolveOnlineUrl(href, ctx.pageRoute);
    if (url && /^https?:\/\//i.test(url)) {
      const alreadyShowsUrl = linkText.includes('http://') || linkText.includes('https://');
      if (alreadyShowsUrl) {
        out.push(
          new ExternalHyperlink({
            link: url,
            children: [makeTextRun(linkText, { ...style, color: COLORS.accent, underline: true })],
          }),
        );
      } else {
        out.push(
          new ExternalHyperlink({
            link: url,
            children: [makeTextRun(linkText, { ...style, color: COLORS.accent, underline: true })],
          }),
        );
        out.push(makeTextRun(`（${url}）`, { ...style, size: Math.max(16, (style.size ?? 20) - 2), color: COLORS.muted }));
      }
      return out;
    }

    out.push(makeTextRun(linkText, { ...style, color: COLORS.accent }));
    return out;
  }

  for (const c of node.childNodes) {
    out.push(...collectInlineChildren(c, ctx, style));
  }
  return out;
}

function cleanHeadingText(headingEl) {
  const clone = parseHtml(headingEl.outerHTML);
  for (const a of clone.querySelectorAll('.sl-anchor-link, .sr-only')) a.remove();
  return normalizeInlineSpace(clone.text).trim();
}

function makeCodeBlock(lines, label = '') {
  const paragraphs = [];
  if (label) {
    paragraphs.push(
      new Paragraph({
        spacing: { before: 20, after: 50 },
        keepNext: true,
        children: [
          new TextRun({
            text: label,
            font: FONT_MONO,
            size: 16,
            bold: true,
            color: COLORS.muted,
          }),
        ],
      }),
    );
  }
  const codeRuns = [];
  lines.forEach((line, idx) => {
    codeRuns.push(
      new TextRun({
        text: line,
        font: FONT_MONO,
        size: 17,
        color: COLORS.ink,
        break: idx > 0 ? 1 : 0,
      }),
    );
  });
  paragraphs.push(
    new Paragraph({
      spacing: { before: 20, after: 20, line: 260 },
      children: codeRuns.length ? codeRuns : [new TextRun({ text: ' ', font: FONT_MONO, size: 17 })],
    }),
  );

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.codeBg },
            margins: { top: 100, bottom: 100, left: 160, right: 160 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              left: { style: BorderStyle.SINGLE, size: 16, color: COLORS.accent },
              right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
            },
            children: paragraphs,
          }),
        ],
      }),
    ],
  });
}

function makeCalloutBox(title, bodyParagraphs, fillColor = COLORS.paper, cantSplit = false) {
  const children = [];
  if (title) {
    children.push(
      new Paragraph({
        spacing: { before: 15, after: 70 },
        keepNext: bodyParagraphs.length > 0,
        children: [
          new TextRun({
            text: title,
            font: FONT_BODY,
            size: 20,
            bold: true,
            color: COLORS.accent,
          }),
        ],
      }),
    );
  }
  children.push(...bodyParagraphs);

  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    rows: [
      new TableRow({
        cantSplit,
        children: [
          new TableCell({
            width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: fillColor },
            margins: { top: 110, bottom: 110, left: 170, right: 170 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              left: { style: BorderStyle.SINGLE, size: 18, color: COLORS.accent },
              right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
            },
            children: children.length ? children : [new Paragraph({ text: '' })],
          }),
        ],
      }),
    ],
  });
}

function makeSpacer(size = 50) {
  return new Paragraph({ spacing: { before: size, after: size }, children: [] });
}

async function makeImageBlocks(imgEl, ctx) {
  const src = imgEl.getAttribute('src');
  const alt = decodeText(imgEl.getAttribute('alt') || '').trim();
  const asset = resolveDistAsset(src, ctx.htmlFilePath);
  if (!asset) {
    return [
      new Paragraph({
        spacing: { before: 80, after: 100 },
        children: [makeTextRun(`[图片：${alt || src || '未找到'}]`, { italics: true, color: COLORS.muted })],
      }),
    ];
  }

  try {
    const img = await loadImageForDocx(asset.absPath);
    ctx.figNum += 1;
    ctx.book.imageCount += 1;
    const captionTitle = alt || ctx.lastHeading || `${ctx.chapterTitle}示意图`;
    return [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        keepNext: true,
        spacing: { before: 130, after: 55 },
        children: [
          new ImageRun({
            data: img.data,
            type: img.type,
            transformation: { width: img.width, height: img.height },
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 150 },
        children: [
          makeTextRun(`图 ${ctx.chapterNum}-${ctx.figNum}  ${captionTitle}`, {
            size: 18,
            color: COLORS.muted,
          }),
        ],
      }),
    ];
  } catch (err) {
    console.warn(`[word-export] 图片处理失败 (${asset.relPath}):`, err.message);
    return [];
  }
}

function registerVideo(asset, rawSrc, ctx) {
  const existing = ctx.book.videos.find((v) => v.src === asset?.relPath);
  if (existing) return existing;

  let fileName = asset ? basename(asset.relPath) : basename(rawSrc || 'video.mp4');
  // Disambiguate if a distinct file ever shares the same basename
  if (asset && ctx.book.videos.some((v) => v.name === fileName && v.src !== asset.relPath)) {
    const parentName = basename(dirname(asset.relPath));
    fileName = `${parentName}-${fileName}`;
  }
  const fileSize = asset ? statSync(asset.absPath).size : 0;
  const entry = {
    src: asset ? asset.relPath : rawSrc,
    name: fileName,
    size: fileSize,
    chapter: ctx.chapterNum,
    chapterTitle: ctx.chapterTitle,
  };
  if (asset) {
    ctx.book.videos.push(entry);
  }
  return entry;
}

function makeVideoBlocks(videoEl, ctx) {
  const sourceEl = videoEl.querySelector('source');
  const rawSrc = videoEl.getAttribute('src') || sourceEl?.getAttribute('src') || '';
  const asset = resolveDistAsset(rawSrc, ctx.htmlFilePath);
  const videoEntry = registerVideo(asset, rawSrc, ctx);

  const sizeLabel = videoEntry.size ? `（约 ${(videoEntry.size / 1024 / 1024).toFixed(1)} MB）` : '';
  const onlineUrl = `${MANUAL_ONLINE_URL}/${ctx.pageRoute}`;
  const titleAttr = decodeText(videoEl.getAttribute('title') || videoEl.getAttribute('aria-label') || '').trim();

  const body = [
    new Paragraph({
      spacing: { before: 15, after: 55 },
      children: [
        makeTextRun('视频文件：', { bold: true, size: 19 }),
        makeTextRun(`videos/${videoEntry.name}`, { code: true, size: 18 }),
        makeTextRun(sizeLabel, { size: 18, color: COLORS.muted }),
      ],
    }),
    new Paragraph({
      spacing: { before: 15, after: 55 },
      children: [
        makeTextRun('在线观看：', { bold: true, size: 19 }),
        new ExternalHyperlink({
          link: onlineUrl,
          children: [makeTextRun(onlineUrl, { size: 18, color: COLORS.accent, underline: true })],
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 10, after: 15 },
      children: [
        makeTextRun(
          '提示：为保证 Microsoft Word 与 WPS 跨平台兼容，操作录屏未内嵌到文档正文。下载「Word + 演示视频（.zip）」后解压，在同级 videos/ 目录即可离线双击播放。',
          { size: 18, color: COLORS.muted },
        ),
      ],
    }),
  ];

  return [
    makeCalloutBox(`【配套操作录屏】${titleAttr ? ` ${titleAttr}` : ` ${ctx.chapterTitle}`}`, body, COLORS.videoBg, true),
    makeSpacer(45),
  ];
}

function inferTableCaption(tableEl, rowsData, ctx) {
  const capEl = tableEl.querySelector('caption');
  if (capEl) {
    const capText = normalizeInlineSpace(capEl.text).trim();
    if (capText) return capText;
  }
  // Check if the immediately preceding sibling element is a short bold label paragraph
  const parent = tableEl.parentNode;
  if (parent && parent.childNodes) {
    const idx = parent.childNodes.indexOf(tableEl);
    for (let i = idx - 1; i >= 0; i -= 1) {
      const sib = parent.childNodes[i];
      if (sib.nodeType === 3 && !sib.rawText.trim()) continue;
      if (sib.nodeType === 1 && sib.tagName.toLowerCase() === 'p') {
        const strong = sib.querySelector('strong, b');
        const fullTxt = normalizeInlineSpace(sib.text).trim();
        if (strong && normalizeInlineSpace(strong.text).trim() === fullTxt && fullTxt.length <= 48) {
          return stripLeadingSectionNumber(fullTxt) || fullTxt;
        }
      }
      break;
    }
  }
  if (ctx.lastHeading) {
    const h = ctx.lastHeading;
    if (/(表|览|清单|说明|参考|对比|汇总|列表|矩阵|参数|端口|配置|字段|事件|状态|目录)[）)]?$/.test(h) || h.includes('对照表')) {
      return h;
    }
    return `${h}说明`;
  }
  const firstRow = rowsData[0] || [];
  const headers = firstRow
    .map((c) => normalizeInlineSpace(c.text).trim())
    .filter(Boolean)
    .slice(0, 3);
  if (headers.length) return `${headers.join(' / ')}一览`;
  return `${ctx.chapterTitle}数据表`;
}

function makeHtmlTable(tableEl, ctx) {
  const rowEls = tableEl.querySelectorAll('tr');
  if (!rowEls.length) return [];

  let maxCols = 1;
  const rowsData = rowEls.map((tr) => {
    const cells = tr.childNodes.filter((n) => n.nodeType === 1 && ['th', 'td'].includes(n.tagName.toLowerCase()));
    if (cells.length > maxCols) maxCols = cells.length;
    return cells;
  });

  // Compute proportional column widths (min 11% per column, sum strictly equals CONTENT_WIDTH_DXA)
  const colWeights = new Array(maxCols).fill(4);
  for (const cells of rowsData) {
    cells.forEach((cell, idx) => {
      const len = Math.min(46, Math.max(4, normalizeInlineSpace(cell.text).trim().length));
      if (len > colWeights[idx]) colWeights[idx] = len;
    });
  }
  const totalWeight = colWeights.reduce((s, w) => s + w, 0) || maxCols;
  const minColWidth = Math.min(Math.round(CONTENT_WIDTH_DXA / maxCols), Math.round(CONTENT_WIDTH_DXA * 0.12));
  const colWidths = colWeights.map((w) => Math.max(minColWidth, Math.round((CONTENT_WIDTH_DXA * w) / totalWeight)));
  const widthSum = colWidths.reduce((s, w) => s + w, 0);
  if (widthSum !== CONTENT_WIDTH_DXA) {
    // Proportionally rescale to keep exact fit without overflow
    const scale = CONTENT_WIDTH_DXA / widthSum;
    for (let i = 0; i < colWidths.length; i += 1) {
      colWidths[i] = Math.max(600, Math.round(colWidths[i] * scale));
    }
    const afterSum = colWidths.reduce((s, w) => s + w, 0);
    colWidths[colWidths.length - 1] += CONTENT_WIDTH_DXA - afterSum;
  }

  const tableRows = [];
  for (let rIdx = 0; rIdx < rowsData.length; rIdx += 1) {
    const cells = rowsData[rIdx];
    if (!cells.length) continue;
    const isHeaderRow = rIdx === 0 && cells.every((c) => c.tagName.toLowerCase() === 'th');

    const docxCells = cells.map((cell, cIdx) => {
      const runs = collectInlineChildren(cell, ctx, {
        bold: isHeaderRow,
        size: 18,
      });
      return new TableCell({
        width: { size: colWidths[cIdx], type: WidthType.DXA },
        shading: isHeaderRow
          ? { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.paper2 }
          : rIdx % 2 === 0
            ? { type: ShadingType.CLEAR, color: 'auto', fill: 'FAF9F6' }
            : undefined,
        margins: { top: 75, bottom: 75, left: 105, right: 105 },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
          bottom: { style: BorderStyle.SINGLE, size: isHeaderRow ? 8 : 4, color: isHeaderRow ? COLORS.borderStrong : COLORS.border },
          left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
          right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
        },
        children: [
          new Paragraph({
            spacing: { before: 15, after: 15, line: 240 },
            children: runs.length ? runs : [makeTextRun('', { size: 18 })],
          }),
        ],
      });
    });

    while (docxCells.length < maxCols) {
      const padIdx = docxCells.length;
      docxCells.push(
        new TableCell({
          width: { size: colWidths[padIdx], type: WidthType.DXA },
          margins: { top: 75, bottom: 75, left: 105, right: 105 },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
            left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
            right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
          },
          children: [new Paragraph({ children: [] })],
        }),
      );
    }

    tableRows.push(
      new TableRow({
        tableHeader: isHeaderRow,
        cantSplit: true,
        children: docxCells,
      }),
    );
  }

  if (!tableRows.length) return [];

  ctx.tableNum += 1;
  ctx.book.tableCount += 1;
  const tableCaption = inferTableCaption(tableEl, rowsData, ctx);

  return [
    new Paragraph({
      keepNext: true,
      spacing: { before: 130, after: 55 },
      children: [
        makeTextRun(`表 ${ctx.chapterNum}-${ctx.tableNum}  ${tableCaption}`, {
          size: 18,
          bold: true,
          color: COLORS.inkSoft,
        }),
      ],
    }),
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      rows: tableRows,
    }),
    makeSpacer(50),
  ];
}

async function convertList(listEl, ctx, ordered, level = 0, instance = 0) {
  const blocks = [];
  const listInstance = ordered ? (level === 0 ? ++ctx.book.olInstance : instance) : 0;
  const items = listEl.childNodes.filter((n) => n.nodeType === 1 && n.tagName.toLowerCase() === 'li');

  for (const li of items) {
    const inlineRuns = [];
    const nestedBlocks = [];

    for (const child of li.childNodes) {
      if (child.nodeType === 1) {
        const cTag = child.tagName.toLowerCase();
        if (cTag === 'ul') {
          nestedBlocks.push(...(await convertList(child, ctx, false, Math.min(level + 1, 2), 0)));
          continue;
        }
        if (cTag === 'ol') {
          nestedBlocks.push(...(await convertList(child, ctx, true, Math.min(level + 1, 2), listInstance)));
          continue;
        }
        if (cTag === 'p') {
          if (inlineRuns.length) inlineRuns.push(new TextRun({ text: '', break: 1 }));
          inlineRuns.push(...collectInlineChildren(child, ctx));
          continue;
        }
        if (['pre', 'div', 'table', 'img', 'video', 'blockquote'].includes(cTag)) {
          nestedBlocks.push(...(await convertNode(child, ctx)));
          continue;
        }
      }
      inlineRuns.push(...collectInlineChildren(child, ctx));
    }

    if (inlineRuns.length) {
      blocks.push(
        new Paragraph({
          numbering: ordered
            ? { reference: 'blade-ordered', level, instance: listInstance }
            : { reference: 'blade-bullet', level },
          spacing: { before: 35, after: 55, line: 290 },
          children: inlineRuns,
        }),
      );
    }
    blocks.push(...nestedBlocks);
  }
  return blocks;
}

async function convertNode(node, ctx) {
  if (!node || node.nodeType !== 1) return [];
  const tag = node.tagName.toLowerCase();
  const cls = node.getAttribute('class') || '';

  if (['script', 'style', 'link', 'template', 'nav', 'form'].includes(tag)) return [];
  if (cls.includes('release-controls') || cls.includes('blog-toolbar') || cls.includes('print:hidden')) return [];

  // Compact release metadata strip on changelog pages
  if (cls.includes('release-heading')) {
    const parts = node.childNodes
      .map((c) => normalizeInlineSpace(c.text || c.rawText || '').trim())
      .filter(Boolean);
    if (!parts.length) return [];
    return [
      new Paragraph({
        spacing: { before: 20, after: 100 },
        children: [makeTextRun(`版本信息：${parts.join('  ·  ')}`, { size: 18, color: COLORS.muted })],
      }),
    ];
  }

  // Avoid repeating article-deck verbatim if it's already identical to the chapter lead-in
  if (cls.includes('article-deck')) {
    const text = normalizeInlineSpace(node.text).trim();
    if (!text || text === ctx.leadIn) return [];
  }

  // Starlight heading wrapper: <div class="sl-heading-wrapper"><h2>...</h2><a class="sl-anchor-link">...</a></div>
  if (cls.includes('sl-heading-wrapper')) {
    const h = node.querySelector('h1, h2, h3, h4, h5, h6');
    return h ? convertNode(h, ctx) : [];
  }

  // Inner headings: H2 -> X.1 (HEADING_3), H3 -> X.1.1 (HEADING_4), H4 -> X.1.1.1 (HEADING_5)
  if (/^h[1-6]$/.test(tag)) {
    const levelNum = Number(tag.slice(1));
    const rawText = cleanHeadingText(node);
    if (!rawText) return [];
    const cleanText = stripLeadingSectionNumber(rawText) || rawText;
    ctx.lastHeading = cleanText;

    let numberedText = cleanText;
    let headingLevel = HeadingLevel.HEADING_3;
    let fontSize = 25;
    let spaceBefore = 240;

    if (levelNum <= 2) {
      ctx.h2 += 1;
      ctx.h3 = 0;
      ctx.h4 = 0;
      numberedText = `${ctx.chapterNum}.${ctx.h2}  ${cleanText}`;
      headingLevel = HeadingLevel.HEADING_3;
      fontSize = 25;
      spaceBefore = 250;
    } else if (levelNum === 3) {
      if (ctx.h2 === 0) ctx.h2 = 1;
      ctx.h3 += 1;
      ctx.h4 = 0;
      numberedText = `${ctx.chapterNum}.${ctx.h2}.${ctx.h3}  ${cleanText}`;
      headingLevel = HeadingLevel.HEADING_4;
      fontSize = 22;
      spaceBefore = 200;
    } else if (levelNum === 4) {
      if (ctx.h2 === 0) ctx.h2 = 1;
      if (ctx.h3 === 0) ctx.h3 = 1;
      ctx.h4 += 1;
      numberedText = `${ctx.chapterNum}.${ctx.h2}.${ctx.h3}.${ctx.h4}  ${cleanText}`;
      headingLevel = HeadingLevel.HEADING_5;
      fontSize = 20;
      spaceBefore = 160;
    } else {
      headingLevel = HeadingLevel.HEADING_6;
      fontSize = 19;
      spaceBefore = 140;
    }

    return [
      new Paragraph({
        heading: headingLevel,
        keepNext: true,
        spacing: { before: spaceBefore, after: 95 },
        children: [
          new TextRun({
            text: numberedText,
            font: FONT_BODY,
            size: fontSize,
            bold: true,
            color: levelNum <= 2 ? COLORS.ink : COLORS.inkSoft,
          }),
        ],
      }),
    ];
  }

  // Mermaid diagram block (numbered as 图 X-k)
  if (tag === 'pre' && cls.includes('mermaid')) {
    const source = decodeText(node.text).trim();
    if (!source) return [];
    try {
      const img = await renderMermaidPng(source);
      ctx.figNum += 1;
      ctx.book.mermaidCount += 1;
      const diagramLabel = ctx.lastHeading ? `${ctx.lastHeading}示意图` : `${ctx.chapterTitle}流程图`;
      return [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          spacing: { before: 130, after: 55 },
          children: [
            new ImageRun({
              data: img.data,
              type: img.type,
              transformation: { width: img.width, height: img.height },
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 150 },
          children: [
            makeTextRun(`图 ${ctx.chapterNum}-${ctx.figNum}  ${diagramLabel}`, {
              size: 18,
              color: COLORS.muted,
            }),
          ],
        }),
      ];
    } catch (err) {
      console.warn(`[word-export] Mermaid 渲染失败 (${ctx.slug}):`, err.message);
      return [makeCodeBlock(source.split('\n'), 'Mermaid 流程图源码'), makeSpacer(40)];
    }
  }

  // Expressive Code block
  if (tag === 'div' && cls.includes('expressive-code')) {
    const titleEl = node.querySelector('figcaption .title');
    const preEl = node.querySelector('pre');
    const lang = (preEl?.getAttribute('data-language') || '').toLowerCase();
    const label = decodeText(titleEl?.text || '').trim() || (lang && !['plaintext', 'text', 'txt'].includes(lang) ? lang : '');
    const preDom = preEl ? parseHtml(preEl.rawText) : null;
    const ecLines = preDom ? preDom.querySelectorAll('.ec-line .code') : [];
    const lines = ecLines.length
      ? ecLines.map((el) => decodeText(el.text).replace(/\n$/, ''))
      : decodeText(preDom?.text || preEl?.text || '').split('\n');
    return [makeCodeBlock(lines, label), makeSpacer(45)];
  }

  // Plain <pre>
  if (tag === 'pre') {
    const lines = decodeText(node.text).replace(/\n$/, '').split('\n');
    return [makeCodeBlock(lines), makeSpacer(45)];
  }

  // Starlight Aside / Callout
  if ((tag === 'aside' || tag === 'div') && cls.includes('starlight-aside')) {
    const titleEl = node.querySelector('.starlight-aside__title');
    const contentEl = node.querySelector('.starlight-aside__content');
    const title = decodeText(titleEl?.text || '').trim() || '提示';
    const body = [];
    if (contentEl) {
      for (const c of contentEl.childNodes) {
        if (c.nodeType === 1) body.push(...(await convertNode(c, ctx)));
      }
    }
    return [makeCalloutBox(title, body, COLORS.paper), makeSpacer(45)];
  }

  // Blockquote
  if (tag === 'blockquote') {
    const body = [];
    for (const c of node.childNodes) {
      if (c.nodeType === 1) body.push(...(await convertNode(c, ctx)));
    }
    if (!body.length) {
      const txt = normalizeInlineSpace(node.text).trim();
      if (txt) body.push(new Paragraph({ children: [makeTextRun(txt, { italics: true, color: COLORS.muted })] }));
    }
    return [makeCalloutBox('', body, COLORS.paper), makeSpacer(45)];
  }

  // Video
  if (tag === 'video') {
    return makeVideoBlocks(node, ctx);
  }

  // Standalone image
  if (tag === 'img') {
    return makeImageBlocks(node, ctx);
  }

  // Paragraph (may contain embedded <img> or <video>)
  if (tag === 'p') {
    const directMedia = node.querySelectorAll('img, video');
    if (directMedia.length) {
      const blocks = [];
      let textBuf = [];
      const flushText = () => {
        if (textBuf.length) {
          blocks.push(new Paragraph({ spacing: { before: 65, after: 100, line: 300 }, children: textBuf }));
          textBuf = [];
        }
      };
      for (const child of node.childNodes) {
        if (child.nodeType === 1 && ['img', 'video'].includes(child.tagName.toLowerCase())) {
          flushText();
          blocks.push(...(await convertNode(child, ctx)));
        } else {
          textBuf.push(...collectInlineChildren(child, ctx));
        }
      }
      flushText();
      return blocks;
    }

    const runs = collectInlineChildren(node, ctx);
    if (!runs.length) return [];
    return [
      new Paragraph({
        spacing: { before: 55, after: 105, line: 305 },
        children: runs,
      }),
    ];
  }

  // Lists
  if (tag === 'ul') return convertList(node, ctx, false, 0);
  if (tag === 'ol') return convertList(node, ctx, true, 0);

  // Tables
  if (tag === 'table') return makeHtmlTable(node, ctx);

  // Horizontal rule
  if (tag === 'hr') {
    return [
      new Paragraph({
        spacing: { before: 110, after: 110 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: COLORS.border } },
        children: [],
      }),
    ];
  }

  // Details / Summary
  if (tag === 'details') {
    const summary = node.querySelector('summary');
    const title = decodeText(summary?.text || '').trim() || '展开详情';
    const body = [];
    for (const c of node.childNodes) {
      if (c.nodeType === 1 && c.tagName.toLowerCase() !== 'summary') {
        body.push(...(await convertNode(c, ctx)));
      }
    }
    return [makeCalloutBox(title, body, COLORS.paper), makeSpacer(45)];
  }

  // Generic container
  if (['div', 'section', 'article', 'figure', 'main'].includes(tag)) {
    const blocks = [];
    for (const child of node.childNodes) {
      if (child.nodeType === 1) {
        blocks.push(...(await convertNode(child, ctx)));
      } else if (child.nodeType === 3) {
        const txt = normalizeInlineSpace(child.rawText).trim();
        if (txt) {
          blocks.push(
            new Paragraph({
              spacing: { before: 50, after: 90, line: 295 },
              children: [makeTextRun(txt)],
            }),
          );
        }
      }
    }
    return blocks;
  }

  return [];
}

function buildCoverPage(plan) {
  const metaRows = [
    ['适用版本', MANUAL_VERSION],
    ['文档日期', MANUAL_DATE],
    ['手册规模', `共 ${plan.parts.length} 篇 · ${plan.totalChapters} 章`],
    ['在线文档', { url: MANUAL_ONLINE_URL, text: MANUAL_ONLINE_URL }],
    ['离线阅读提示', '正文已完整内嵌截图、表格与架构流程图；配套操作录屏请结合「Word + 演示视频（.zip）」包中的 videos/ 目录观看'],
  ];

  const metaTable = new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    rows: metaRows.map(([k, v], idx) =>
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 2200, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.paper2 },
            margins: { top: 100, bottom: 100, left: 160, right: 120 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: idx === 0 ? 6 : 4, color: COLORS.border },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              left: { style: BorderStyle.SINGLE, size: 18, color: COLORS.accent },
              right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
            },
            children: [
              new Paragraph({
                spacing: { before: 10, after: 10 },
                children: [makeTextRun(k, { bold: true, size: 19, color: COLORS.inkSoft })],
              }),
            ],
          }),
          new TableCell({
            width: { size: CONTENT_WIDTH_DXA - 2200, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.paper },
            margins: { top: 100, bottom: 100, left: 160, right: 160 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: idx === 0 ? 6 : 4, color: COLORS.border },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
            },
            children: [
              new Paragraph({
                spacing: { before: 10, after: 10, line: 260 },
                children:
                  typeof v === 'string'
                    ? [makeTextRun(v, { size: 19, color: COLORS.ink })]
                    : [
                        new ExternalHyperlink({
                          link: v.url,
                          children: [makeTextRun(v.text, { size: 19, color: COLORS.accent, underline: true })],
                        }),
                      ],
              }),
            ],
          }),
        ],
      }),
    ),
  });

  return [
    // Top warm terracotta bar
    new Paragraph({
      spacing: { before: 420, after: 720 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 24, color: COLORS.accent } },
      children: [],
    }),
    new Paragraph({
      spacing: { before: 120, after: 180 },
      children: [
        new TextRun({
          text: 'BLADE AGENT  ·  OFFICIAL DOCUMENTATION',
          font: FONT_MONO,
          size: 18,
          bold: true,
          color: COLORS.accent,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 60, after: 200, line: 420 },
      children: [
        new TextRun({
          text: MANUAL_TITLE,
          font: FONT_BODY,
          size: 56,
          bold: true,
          color: COLORS.ink,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 0, after: 360 },
      children: [
        new TextRun({
          text: MANUAL_SUBTITLE,
          font: FONT_BODY,
          size: 28,
          color: COLORS.muted,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 0, after: 960, line: 340 },
      children: [
        makeTextRun(
          '本手册由 Blade Agent 官方文档站点整本编排导出，系统涵盖产品快速上手、日常对话与进阶工作台、私有化部署运维、智能体开发、前后端 SDK 集成、REST/WebSocket 接口参考、平台白皮书以及 2612 系列正式版本更新日志。',
          { size: 21, color: COLORS.inkSoft },
        ),
      ],
    }),
    metaTable,
    new Paragraph({
      spacing: { before: 900, after: 0 },
      children: [
        makeTextRun('智刃边端 · 领铄智能', { size: 19, color: COLORS.muted }),
      ],
    }),
    new Paragraph({ children: [new PageBreak()] }),
  ];
}

function buildPreface(plan) {
  const part1 = plan.parts.find((p) => p.num === 1);
  const part2 = plan.parts.find((p) => p.num === 2);
  const part3 = plan.parts.find((p) => p.num === 3);
  const part4 = plan.parts.find((p) => p.num === 4);
  const part5 = plan.parts.find((p) => p.num === 5);

  const agentDevChs = (part4?.chapters || []).filter((c) => c.slug.startsWith('agent-dev/'));
  const integrationApiChs = (part4?.chapters || []).filter((c) => c.slug.startsWith('integration/') || c.slug.startsWith('api/'));
  const skillEditorCh = plan.chapterBySlug.get('guide/skill-editor');
  const whitepaperCh = plan.chapterBySlug.get('whitepaper');
  const changelogChs = (part5?.chapters || []).filter((c) => c.slug.startsWith('changelog/'));

  const rangeStr = (list) => {
    if (!list || !list.length) return '';
    return list.length === 1 ? `第 ${list[0].num} 章` : `第 ${list[0].num}–${list[list.length - 1].num} 章`;
  };

  const makeLink = (anchor, text) =>
    new InternalHyperlink({
      anchor,
      children: [makeTextRun(text, { size: 18, color: COLORS.accent, underline: true })],
    });

  const routingRows = [
    {
      role: '普通用户 / 业务人员',
      scopeRuns: [
        ...(part1 ? [makeLink(part1.bookmarkId, `第 1 篇（第 ${part1.startChapter}–${part1.endChapter} 章）`)] : []),
        ...(part2 ? [new TextRun({ text: '', break: 1 }), makeLink(part2.bookmarkId, `第 2 篇（第 ${part2.startChapter}–${part2.endChapter} 章）`)] : []),
      ],
      focus: '完成账号登录与首次对话，掌握解决方案与角色选择、文件上传与规划执行、会话/记忆/定时任务，以及云电脑、软件工厂与技能编辑器。',
    },
    {
      role: '技能与方案开发者',
      scopeRuns: [
        ...(agentDevChs.length
          ? [makeLink(agentDevChs[0].bookmarkId, `第 4 篇 · 智能体开发（${rangeStr(agentDevChs)}）`)]
          : []),
        ...(skillEditorCh
          ? [new TextRun({ text: '', break: 1 }), makeLink(skillEditorCh.bookmarkId, `第 2 篇 · 第 ${skillEditorCh.num} 章（技能编辑器）`)]
          : []),
      ],
      focus: '理解插件、解决方案与 Skill 的核心概念，编写 SKILL.md、接入 MCP 工具与 MCP Apps、配置业务角色，并完成本地调试与发布。',
    },
    {
      role: '应用与系统集成开发者',
      scopeRuns: [
        ...(integrationApiChs.length
          ? [makeLink(integrationApiChs[0].bookmarkId, `第 4 篇 · 应用接入与 API（${rangeStr(integrationApiChs)}）`)]
          : []),
        ...(whitepaperCh
          ? [new TextRun({ text: '', break: 1 }), makeLink(whitepaperCh.bookmarkId, `第 5 篇 · 第 ${whitepaperCh.num} 章（产品白皮书）`)]
          : []),
      ],
      focus: '使用 React / Vue 前端 SDK、Node.js / Python 后端接入方案或直接调用 REST / WebSocket 接口，将 Blade Agent 嵌入自有业务系统。',
    },
    {
      role: '运维与部署人员',
      scopeRuns: [
        ...(part3 ? [makeLink(part3.bookmarkId, `第 3 篇（第 ${part3.startChapter}–${part3.endChapter} 章）`)] : []),
        ...(changelogChs.length
          ? [new TextRun({ text: '', break: 1 }), makeLink(changelogChs[0].bookmarkId, `第 5 篇 · 版本更新日志（${rangeStr(changelogChs)}）`)]
          : []),
      ],
      focus: '理清系统架构与端口边界，完成 Docker 私有化部署、Blade OAuth 与大模型网关配置、沙箱镜像定制、监控观测与版本升级。',
    },
  ];

  const colW = [1920, 3240, CONTENT_WIDTH_DXA - 5160];
  const routingTable = new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: ['读者角色', '建议阅读篇目与章节', '核心关注内容'].map((h, i) =>
          new TableCell({
            width: { size: colW[i], type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.paper2 },
            margins: { top: 85, bottom: 85, left: 120, right: 120 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: COLORS.borderStrong },
              bottom: { style: BorderStyle.SINGLE, size: 8, color: COLORS.borderStrong },
              left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
            },
            children: [
              new Paragraph({
                spacing: { before: 15, after: 15 },
                children: [makeTextRun(h, { bold: true, size: 18, color: COLORS.ink })],
              }),
            ],
          }),
        ),
      }),
      ...routingRows.map((row, rIdx) =>
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: colW[0], type: WidthType.DXA },
              shading: rIdx % 2 === 1 ? { type: ShadingType.CLEAR, color: 'auto', fill: 'FAF9F6' } : undefined,
              margins: { top: 90, bottom: 90, left: 120, right: 120 },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
                left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
                right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              },
              children: [
                new Paragraph({
                  spacing: { before: 15, after: 15, line: 250 },
                  children: [makeTextRun(row.role, { bold: true, size: 18, color: COLORS.ink })],
                }),
              ],
            }),
            new TableCell({
              width: { size: colW[1], type: WidthType.DXA },
              shading: rIdx % 2 === 1 ? { type: ShadingType.CLEAR, color: 'auto', fill: 'FAF9F6' } : undefined,
              margins: { top: 90, bottom: 90, left: 120, right: 120 },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
                left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
                right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              },
              children: [
                new Paragraph({
                  spacing: { before: 15, after: 15, line: 260 },
                  children: row.scopeRuns,
                }),
              ],
            }),
            new TableCell({
              width: { size: colW[2], type: WidthType.DXA },
              shading: rIdx % 2 === 1 ? { type: ShadingType.CLEAR, color: 'auto', fill: 'FAF9F6' } : undefined,
              margins: { top: 90, bottom: 90, left: 120, right: 120 },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
                left: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
                right: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
              },
              children: [
                new Paragraph({
                  spacing: { before: 15, after: 15, line: 255 },
                  children: [makeTextRun(row.focus, { size: 18, color: COLORS.inkSoft })],
                }),
              ],
            }),
          ],
        }),
      ),
    ],
  });

  return [
    new Paragraph({
      spacing: { before: 60, after: 160 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: COLORS.accent } },
      keepNext: true,
      children: [
        new TextRun({
          text: '前言：谁该读哪几篇',
          font: FONT_BODY,
          size: 32,
          bold: true,
          color: COLORS.ink,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 80, after: 120, line: 315 },
      children: [
        makeTextRun(
          `Blade Agent 是一套可私有化部署的企业级 AI 智能体运行时，在沙箱内执行命令、操控浏览器、调用已注册技能，并通过 REST 与 Socket.IO 向业务系统开放会话与工具能力。本手册按「篇 — 章 — 节」三层结构编排，正文中的站内链接均已转换为可点击的跨章节跳转（如「见第 X 章」），图表均按所在章节依次编号（图 X-1、表 X-1）。`,
          { size: 20, color: COLORS.ink },
        ),
      ],
    }),
    new Paragraph({
      spacing: { before: 20, after: 180, line: 315 },
      children: [
        makeTextRun(
          '你不必从头通读全书——请按自己的角色在下表中直接定位对应篇目（点击表内篇目或章节链接即可跳转）：',
          { size: 20, color: COLORS.inkSoft },
        ),
      ],
    }),
    routingTable,
    makeSpacer(80),
    makeCalloutBox(
      '阅读约定与配套视频说明',
      [
        new Paragraph({
          spacing: { before: 15, after: 45, line: 280 },
          children: [
            makeTextRun('• 目录与页码：', { bold: true, size: 18 }),
            makeTextRun('下一页同时提供 Word 原生自动页码目录与即时可点击的章节快速索引。首次在 Microsoft Word / WPS 打开时允许「更新域」，即可自动显示准确页码。', { size: 18, color: COLORS.inkSoft }),
          ],
        }),
        new Paragraph({
          spacing: { before: 15, after: 45, line: 280 },
          children: [
            makeTextRun('• 操作录屏：', { bold: true, size: 18 }),
            makeTextRun('正文中标注的「videos/*.mp4」均打包在「Word + 演示视频（.zip）」压缩包的 videos/ 目录中，解压后可直接离线播放。', { size: 18, color: COLORS.inkSoft }),
          ],
        }),
        new Paragraph({
          spacing: { before: 15, after: 15, line: 280 },
          children: [
            makeTextRun('• 历史版本日志：', { bold: true, size: 18 }),
            makeTextRun('本手册仅收录 2612 系列正式版（v2612.1.0、v2612.0.0）更新日志；更早的 v2608 / v2610 历史版本请查阅在线更新日志：', { size: 18, color: COLORS.inkSoft }),
            new ExternalHyperlink({
              link: `${MANUAL_ONLINE_URL}/changelog/`,
              children: [makeTextRun(`${MANUAL_ONLINE_URL}/changelog/`, { size: 18, color: COLORS.accent, underline: true })],
            }),
          ],
        }),
      ],
      COLORS.paper,
      true,
    ),
    new Paragraph({ children: [new PageBreak()] }),
  ];
}

function buildTocSection(plan) {
  const blocks = [
    new Paragraph({
      spacing: { before: 60, after: 120 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: COLORS.accent } },
      keepNext: true,
      children: [
        new TextRun({
          text: '目录',
          font: FONT_BODY,
          size: 32,
          bold: true,
          color: COLORS.ink,
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 20, after: 120, line: 260 },
      children: [
        makeTextRun(
          '在 Microsoft Word 或 WPS 中打开本文档时，点击「更新域」即可刷新自动页码；在任何阅读器中均可通过下方「章节快速索引」直接点击跳转到对应篇目与章节。',
          { size: 18, color: COLORS.muted },
        ),
      ],
    }),
    // Native Word TOC field (auto-updates page numbers on open with features.updateFields = true)
    new TableOfContents('目录', {
      hyperlink: true,
      headingStyleRange: '1-2',
    }),
    new Paragraph({
      spacing: { before: 240, after: 110 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: COLORS.borderStrong } },
      keepNext: true,
      children: [
        new TextRun({
          text: '章节快速索引（即时点击跳转）',
          font: FONT_BODY,
          size: 24,
          bold: true,
          color: COLORS.ink,
        }),
      ],
    }),
  ];

  // Compact clickable 2-column quick-jump index grouped by Part
  const halfW = Math.floor(CONTENT_WIDTH_DXA / 2);
  for (const part of plan.parts) {
    blocks.push(
      new Paragraph({
        spacing: { before: 130, after: 55 },
        keepNext: true,
        children: [
          new InternalHyperlink({
            anchor: part.bookmarkId,
            children: [
              makeTextRun(`第 ${part.num} 篇  ${part.title}`, {
                size: 20,
                bold: true,
                color: COLORS.accent,
              }),
            ],
          }),
          makeTextRun(`（第 ${part.startChapter}–${part.endChapter} 章）`, {
            size: 18,
            color: COLORS.muted,
          }),
        ],
      }),
    );

    const rows = [];
    for (let i = 0; i < part.chapters.length; i += 2) {
      const leftCh = part.chapters[i];
      const rightCh = part.chapters[i + 1];
      const makeCell = (ch, width) =>
        new TableCell({
          width: { size: width, type: WidthType.DXA },
          margins: { top: 45, bottom: 45, left: 90, right: 90 },
          borders: {
            top: { style: BorderStyle.NONE, size: 0, color: COLORS.white },
            bottom: { style: BorderStyle.SINGLE, size: 2, color: COLORS.paper2 },
            left: { style: BorderStyle.NONE, size: 0, color: COLORS.white },
            right: { style: BorderStyle.NONE, size: 0, color: COLORS.white },
          },
          children: ch
            ? [
                new Paragraph({
                  spacing: { before: 10, after: 10, line: 240 },
                  children: [
                    new InternalHyperlink({
                      anchor: ch.bookmarkId,
                      children: [
                        makeTextRun(`第 ${ch.num} 章  ${ch.title}`, {
                          size: 18,
                          color: COLORS.ink,
                        }),
                      ],
                    }),
                  ],
                }),
              ]
            : [new Paragraph({ children: [] })],
        });

      rows.push(
        new TableRow({
          cantSplit: true,
          children: [makeCell(leftCh, halfW), makeCell(rightCh, CONTENT_WIDTH_DXA - halfW)],
        }),
      );
    }

    blocks.push(
      new Table({
        width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
        rows,
      }),
    );
  }

  blocks.push(new Paragraph({ children: [new PageBreak()] }));
  return blocks;
}

function buildPartOpener(part) {
  const chapterListParagraphs = part.chapters.map(
    (ch) =>
      new Paragraph({
        spacing: { before: 35, after: 35, line: 260 },
        children: [
          new InternalHyperlink({
            anchor: ch.bookmarkId,
            children: [
              makeTextRun(`第 ${ch.num} 章  ${ch.title}`, {
                size: 19,
                color: COLORS.accent,
                underline: true,
              }),
            ],
          }),
        ],
      }),
  );

  return [
    new Paragraph({
      pageBreakBefore: true,
      spacing: { before: 360, after: 120 },
      keepNext: true,
      children: [
        new TextRun({
          text: `PART 0${part.num}`,
          font: FONT_MONO,
          size: 20,
          bold: true,
          color: COLORS.accent,
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      keepNext: true,
      spacing: { before: 40, after: 200 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 16, color: COLORS.accent } },
      children: [
        new Bookmark({
          id: part.bookmarkId,
          children: [
            new TextRun({
              text: `第 ${part.num} 篇  ${part.title}`,
              font: FONT_BODY,
              size: 40,
              bold: true,
              color: COLORS.ink,
            }),
          ],
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 80, after: 260, line: 330 },
      children: [makeTextRun(part.summary, { size: 21, color: COLORS.inkSoft })],
    }),
    makeCalloutBox(`本篇包含章节（第 ${part.startChapter}–${part.endChapter} 章）`, chapterListParagraphs, COLORS.paper),
  ];
}

function buildHistoricalChangelogNote() {
  const url = `${MANUAL_ONLINE_URL}/changelog/`;
  return [
    makeSpacer(120),
    makeCalloutBox(
      '更早版本更新日志（v2608.x / v2610.x）',
      [
        new Paragraph({
          spacing: { before: 20, after: 20, line: 290 },
          children: [
            makeTextRun(
              '为保持整本手册聚焦当前主线版本，v2608.x 与 v2610.x 历史版本的变更记录未收入本手册正文。如需查阅早期版本历史、迁移背景或升级链路，请访问在线更新日志：',
              { size: 19, color: COLORS.inkSoft },
            ),
            new ExternalHyperlink({
              link: url,
              children: [makeTextRun(url, { size: 19, color: COLORS.accent, underline: true })],
            }),
          ],
        }),
      ],
      COLORS.paper,
      true,
    ),
  ];
}

async function buildChapterBlocks(ch, bookState) {
  const ctx = {
    slug: ch.slug,
    pageRoute: ch.pageRoute,
    htmlFilePath: ch.htmlFilePath,
    chapterNum: ch.num,
    chapterTitle: ch.title,
    leadIn: ch.leadIn,
    h2: 0,
    h3: 0,
    h4: 0,
    figNum: 0,
    tableNum: 0,
    lastHeading: '',
    book: bookState,
  };

  const onlineUrl = `${MANUAL_ONLINE_URL}/${ch.pageRoute}`;
  const blocks = [
    new Paragraph({
      pageBreakBefore: true,
      heading: HeadingLevel.HEADING_2,
      keepNext: true,
      spacing: { before: 80, after: 110 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 10, color: COLORS.borderStrong } },
      children: [
        new Bookmark({
          id: ch.bookmarkId,
          children: [
            new TextRun({
              text: `第 ${ch.num} 章  ${ch.title}`,
              font: FONT_BODY,
              size: 32,
              bold: true,
              color: COLORS.ink,
            }),
          ],
        }),
      ],
    }),
  ];

  // Meaningful 1-sentence chapter lead-in + online URL
  const leadParagraphs = [];
  if (ch.leadIn) {
    leadParagraphs.push(
      new Paragraph({
        spacing: { before: 10, after: 45, line: 280 },
        children: [makeTextRun(ch.leadIn, { size: 19, color: COLORS.inkSoft })],
      }),
    );
  }
  leadParagraphs.push(
    new Paragraph({
      spacing: { before: 10, after: 10 },
      children: [
        makeTextRun(`所属篇目：第 ${ch.partNum} 篇 ${ch.partTitle}  ·  在线版本：`, { size: 17, color: COLORS.muted }),
        new ExternalHyperlink({
          link: onlineUrl,
          children: [makeTextRun(onlineUrl, { size: 17, color: COLORS.accent, underline: true })],
        }),
      ],
    }),
  );

  blocks.push(makeCalloutBox('', leadParagraphs, COLORS.paper, true));
  blocks.push(makeSpacer(45));

  for (const child of ch.contentEl.childNodes) {
    if (child.nodeType === 1) {
      blocks.push(...(await convertNode(child, ctx)));
    }
  }

  return blocks;
}

async function main() {
  const t0 = Date.now();

  if (!existsSync(DIST)) {
    throw new Error(`构建输出目录不存在：${DIST}`);
  }

  // Remove any stale per-page Word exports directory so ONLY the whole-manual system exists
  const legacyPerPageDir = join(EXPORT_DIR, 'word');
  if (existsSync(legacyPerPageDir)) {
    rmSync(legacyPerPageDir, { recursive: true, force: true });
  }
  mkdirSync(EXPORT_DIR, { recursive: true });

  const plan = buildBookPlan();
  const bookState = {
    chapterBySlug: plan.chapterBySlug,
    imageCount: 0,
    mermaidCount: 0,
    tableCount: 0,
    internalLinkCount: 0,
    sampleInternalLinks: [],
    olInstance: 0,
    videos: [],
  };

  const docChildren = [
    ...buildCoverPage(plan),
    ...buildPreface(plan),
    ...buildTocSection(plan),
  ];

  for (const part of plan.parts) {
    docChildren.push(...buildPartOpener(part));
    for (const ch of part.chapters) {
      const chBlocks = await buildChapterBlocks(ch, bookState);
      docChildren.push(...chBlocks);
    }
    if (part.num === 5) {
      docChildren.push(...buildHistoricalChangelogNote());
    }
  }

  const doc = new Document({
    creator: 'Blade Agent 文档',
    title: `${MANUAL_TITLE} (${MANUAL_VERSION})`,
    subject: MANUAL_SUBTITLE,
    description: `${MANUAL_TITLE} · ${MANUAL_VERSION} · ${MANUAL_DATE}`,
    features: {
      updateFields: true,
    },
    styles: {
      default: {
        document: {
          run: {
            font: FONT_BODY,
            size: 20,
            color: COLORS.ink,
          },
          paragraph: {
            spacing: { line: 305 },
          },
        },
        heading1: {
          run: { font: FONT_BODY, size: 40, bold: true, color: COLORS.ink },
          paragraph: { spacing: { before: 120, after: 180 }, keepNext: true },
        },
        heading2: {
          run: { font: FONT_BODY, size: 32, bold: true, color: COLORS.ink },
          paragraph: { spacing: { before: 100, after: 120 }, keepNext: true },
        },
        heading3: {
          run: { font: FONT_BODY, size: 25, bold: true, color: COLORS.ink },
          paragraph: { spacing: { before: 240, after: 95 }, keepNext: true },
        },
        heading4: {
          run: { font: FONT_BODY, size: 22, bold: true, color: COLORS.inkSoft },
          paragraph: { spacing: { before: 190, after: 80 }, keepNext: true },
        },
        heading5: {
          run: { font: FONT_BODY, size: 20, bold: true, color: COLORS.inkSoft },
          paragraph: { spacing: { before: 150, after: 70 }, keepNext: true },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: 'blade-bullet',
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: '•',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 400, hanging: 200 } } },
            },
            {
              level: 1,
              format: LevelFormat.BULLET,
              text: '◦',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 780, hanging: 200 } } },
            },
            {
              level: 2,
              format: LevelFormat.BULLET,
              text: '▪',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 1160, hanging: 200 } } },
            },
          ],
        },
        {
          reference: 'blade-ordered',
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: '%1.',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 400, hanging: 220 } } },
            },
            {
              level: 1,
              format: LevelFormat.LOWER_ALPHA,
              text: '%2)',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 780, hanging: 220 } } },
            },
            {
              level: 2,
              format: LevelFormat.LOWER_ROMAN,
              text: '%3.',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 1160, hanging: 220 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            size: { width: 11906, height: 16838 }, // A4
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        headers: {
          first: new Header({ children: [] }),
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border } },
                spacing: { after: 80 },
                children: [
                  makeTextRun(`${MANUAL_TITLE}  ·  ${MANUAL_VERSION}`, {
                    size: 16,
                    color: COLORS.muted,
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          first: new Footer({ children: [] }),
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                border: { top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border } },
                spacing: { before: 80 },
                children: [
                  makeTextRun('第 ', { size: 17, color: COLORS.muted }),
                  new TextRun({ children: [PageNumber.CURRENT], font: FONT_BODY, size: 17, color: COLORS.muted }),
                  makeTextRun(' 页 / 共 ', { size: 17, color: COLORS.muted }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT_BODY, size: 17, color: COLORS.muted }),
                  makeTextRun(' 页', { size: 17, color: COLORS.muted }),
                ],
              }),
            ],
          }),
        },
        children: docChildren,
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const docxAbsPath = join(DIST, DOCX_REL_PATH);
  writeFileSync(docxAbsPath, buffer);

  const manifest = {
    version: MANUAL_VERSION,
    date: MANUAL_DATE,
    title: MANUAL_TITLE,
    docx: DOCX_REL_PATH,
    downloadName: DOCX_DOWNLOAD_NAME,
    zipDownloadName: ZIP_DOWNLOAD_NAME,
    docxSize: buffer.length,
    parts: plan.parts.length,
    chapters: plan.totalChapters,
    images: bookState.imageCount,
    mermaids: bookState.mermaidCount,
    tables: bookState.tableCount,
    internalLinks: bookState.internalLinkCount,
    videos: bookState.videos,
  };
  writeFileSync(join(DIST, MANIFEST_REL_PATH), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(
    `[word-export] 已生成整本手册 ${DOCX_REL_PATH}（${(buffer.length / 1024 / 1024).toFixed(2)} MB，${plan.parts.length} 篇 ${plan.totalChapters} 章，嵌入图片 ${bookState.imageCount} 张，流程图 ${bookState.mermaidCount} 张，表格 ${bookState.tableCount} 张，跨章跳转 ${bookState.internalLinkCount} 处，关联视频 ${bookState.videos.length} 个），耗时 ${elapsed}s`,
  );
  if (bookState.sampleInternalLinks.length) {
    console.log('[word-export] 跨章跳转示例：');
    for (const s of bookState.sampleInternalLinks.slice(0, 6)) {
      console.log(`  - ${s.from} -> ${s.to}：${s.rendered}`);
    }
  }
}

main().catch((err) => {
  console.error('[word-export] 生成失败:', err);
  process.exit(1);
});
