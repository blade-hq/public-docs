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

const FONT_BODY = { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: 'Microsoft YaHei', cs: 'Microsoft YaHei' };
const FONT_MONO = { ascii: 'Consolas', hAnsi: 'Consolas', eastAsia: 'Microsoft YaHei', cs: 'Consolas' };

const C = {
  ink: '2C2A26',
  inkSoft: '46433D',
  muted: '6F6B63',
  accent: '8C5A38',
  accentDark: '5C3A24',
  paper: 'F6F4EF',
  paper2: 'EFECE4',
  zebra: 'FAF9F6',
  border: 'D4CEC2',
  borderStrong: 'B9B1A2',
  codeBg: 'F5F3EE',
  videoBg: 'F7F3EC',
};

const MERMAID_VARS = {
  '--bg': '#FFFFFF', '--fg': '#2C2A26', '--muted': '#6F6B63', '--line': '#7A756C',
  '--accent': '#8C5A38', '--surface': '#F6F4EF', '--border': '#C9C3B6',
  '--_text': '#2C2A26', '--_text-sec': '#5C5850', '--_text-muted': '#6F6B63',
  '--_text-faint': '#9A948A', '--_line': '#7A756C', '--_arrow': '#8C5A38',
  '--_node-fill': '#F6F4EF', '--_node-stroke': '#C9C3B6', '--_group-fill': '#FFFFFF',
  '--_group-hdr': '#EFECE4', '--_inner-stroke': '#DCD6C9', '--_key-badge': '#EFECE4',
};

const MAX_IMG_W = 560;
const MAX_IMG_H = 620;
const CONTENT_W = 9026; // A4 (11906) - 2 * 1440 margins
const INCLUDED_CHANGELOG_SLUGS = ['changelog/v2612-1-0', 'changelog/v2612-0-0'];
const OMIT_JIAN_PRECEDING_RE = /(?:详见|参见|[见按从读看→、在和与到对把将向比及或跟为于即如])$/;

// ---------- Text & Path Utilities ----------

const decodeText = (str) =>
  !str
    ? ''
    : str
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));

const normalizeSpace = (str) => decodeText(str).replace(/[\t\r\n]+/g, ' ').replace(/ {2,}/g, ' ');
const normalizeManualProse = (str) => str.replace(/这一页|本页/g, '本章');
const stripLeadingSectionNumber = (text) => text.replace(/^\d{1,2}(?:\.\d{1,2})*\.?\s+/, '').trim();
const htmlPathForSlug = (slug) => join(DIST, slug, 'index.html');

function cleanHeadingText(el) {
  const clone = parseHtml(el.outerHTML);
  for (const a of clone.querySelectorAll('.sl-anchor-link, .sr-only')) a.remove();
  return normalizeSpace(clone.text).trim();
}

function flattenMermaidSvg(svg) {
  let out = svg.replace(/@import\s+url\([^)]+\);?/g, '').replace(/background:\s*var\(--bg\)/g, 'background:#FFFFFF');
  for (let i = 0; i < 3; i += 1) {
    out = out.replace(/var\((--[a-zA-Z0-9_-]+)(?:,\s*[^)]+)?\)/g, (_, name) => MERMAID_VARS[name] || '#2C2A26');
  }
  return out;
}

// ---------- Shared DOCX Layout Helpers ----------

const fillOf = (fill) => (fill ? { type: ShadingType.CLEAR, color: 'auto', fill } : undefined);
const lineBorder = (size = 4, color = C.border) => ({ style: BorderStyle.SINGLE, size, color });
const cellBorders = ({ top = 4, bottom = 4, left = 4, right = 4, topColor = C.border, bottomColor = C.border, leftColor = C.border, rightColor = C.border } = {}) => ({
  top: lineBorder(top, topColor),
  bottom: lineBorder(bottom, bottomColor),
  left: lineBorder(left, leftColor),
  right: lineBorder(right, rightColor),
});

function run(text, style = {}) {
  return new TextRun({
    text,
    font: style.code ? FONT_MONO : FONT_BODY,
    size: style.size ?? (style.code ? 18 : 20),
    bold: !!style.bold,
    italics: !!style.italics,
    strike: !!style.strike,
    color: style.color ?? (style.code ? C.accentDark : C.ink),
    shading: style.code ? fillOf(C.codeBg) : undefined,
    underline: style.underline ? {} : undefined,
  });
}

const spacer = (size = 45) => new Paragraph({ spacing: { before: size, after: size }, children: [] });
const extLink = (link, text, style = {}) =>
  new ExternalHyperlink({ link, children: [run(text, { color: C.accent, underline: true, ...style })] });
const intLink = (anchor, text, style = {}) =>
  new InternalHyperlink({ anchor, children: [run(text, { color: C.accent, underline: true, ...style })] });

/** Unified styled callout / code / video / chapter-lead-in box */
function makeStyledBox({ title = '', titleStyle = {}, children = [], fill = C.paper, accentSize = 18, cantSplit = false, padding = { top: 105, bottom: 105, left: 165, right: 165 } }) {
  const body = [];
  if (title) {
    body.push(
      new Paragraph({
        spacing: { before: 15, after: 65 },
        keepNext: children.length > 0,
        children: [run(title, { bold: true, size: 20, color: C.accent, ...titleStyle })],
      }),
    );
  }
  body.push(...children);
  return new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    rows: [
      new TableRow({
        cantSplit,
        children: [
          new TableCell({
            width: { size: CONTENT_W, type: WidthType.DXA },
            shading: fillOf(fill),
            margins: padding,
            borders: cellBorders({ left: accentSize, leftColor: C.accent }),
            children: body.length ? body : [new Paragraph({ children: [] })],
          }),
        ],
      }),
    ],
  });
}

/** Unified grid table for Cover metadata, Preface role routing, and Markdown tables */
function makeGridTable({ headers = null, rows, colWidths, zebra = true, accentLeftCol = false }) {
  const tableRows = [];
  if (headers) {
    tableRows.push(
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: headers.map((cellChildren, cIdx) =>
          new TableCell({
            width: { size: colWidths[cIdx], type: WidthType.DXA },
            shading: fillOf(C.paper2),
            margins: { top: 80, bottom: 80, left: 110, right: 110 },
            borders: cellBorders({ top: 6, topColor: C.borderStrong, bottom: 8, bottomColor: C.borderStrong }),
            children: [
              new Paragraph({
                spacing: { before: 15, after: 15, line: 240 },
                children: Array.isArray(cellChildren) ? cellChildren : [run(cellChildren, { bold: true, size: 18 })],
              }),
            ],
          }),
        ),
      }),
    );
  }

  rows.forEach((cells, rIdx) => {
    tableRows.push(
      new TableRow({
        cantSplit: true,
        children: cells.map((cellContent, cIdx) => {
          const isLeftAccent = accentLeftCol && cIdx === 0;
          const fill = isLeftAccent ? C.paper2 : accentLeftCol ? C.paper : zebra && rIdx % 2 === 1 ? C.zebra : undefined;
          const runs = Array.isArray(cellContent) ? cellContent : [run(cellContent, { size: 18, bold: isLeftAccent })];
          return new TableCell({
            width: { size: colWidths[cIdx], type: WidthType.DXA },
            shading: fillOf(fill),
            margins: { top: 80, bottom: 80, left: isLeftAccent ? 150 : 110, right: 110 },
            borders: cellBorders({
              top: accentLeftCol && rIdx === 0 ? 6 : 4,
              left: isLeftAccent ? 18 : 4,
              leftColor: isLeftAccent ? C.accent : C.border,
            }),
            children: [
              new Paragraph({
                spacing: { before: 15, after: 15, line: 250 },
                children: runs.length ? runs : [run('', { size: 18 })],
              }),
            ],
          });
        }),
      }),
    );
  });

  return new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, rows: tableRows });
}

// ---------- Book Structure Planner (from astro.config.mjs) ----------

function readSidebarSlugsFromConfig() {
  const src = readFileSync(join(ROOT, 'astro.config.mjs'), 'utf8');
  const body = src.slice(Math.max(0, src.indexOf('sidebar:')));
  const slugs = [];
  for (const m of body.matchAll(/slug:\s*['"]([^'"]+)['"]/g)) {
    if (!slugs.includes(m[1])) slugs.push(m[1]);
  }
  return slugs;
}

function buildBookPlan() {
  const sidebarSlugs = readSidebarSlugsFromConfig().filter((s) => existsSync(htmlPathForSlug(s)));
  const workbenchSlugs = new Set(['guide/cloud-computer', 'guide/factory', 'guide/skill-editor']);

  const part1Slugs = sidebarSlugs.filter((s) => s.startsWith('guide/') && !workbenchSlugs.has(s));
  const part2Slugs = sidebarSlugs.filter((s) => workbenchSlugs.has(s));
  const part3Slugs = sidebarSlugs.filter((s) => s.startsWith('ops/'));
  const part4Slugs = [
    ...sidebarSlugs.filter((s) => s.startsWith('agent-dev/')),
    ...sidebarSlugs.filter((s) => s.startsWith('integration/')),
    ...sidebarSlugs.filter((s) => s.startsWith('api/')),
  ];
  const part5Slugs = [
    ...sidebarSlugs.filter((s) => s === 'whitepaper'),
    ...INCLUDED_CHANGELOG_SLUGS.filter((s) => existsSync(htmlPathForSlug(s))),
  ];

  const assigned = new Set([...part1Slugs, ...part2Slugs, ...part3Slugs, ...part4Slugs, ...part5Slugs]);
  for (const s of sidebarSlugs) {
    if (!assigned.has(s)) part4Slugs.push(s);
  }

  const rawParts = [
    { num: 1, title: '快速上手与日常使用', summary: '面向业务人员与日常使用者，覆盖首次登录、Blade OS 桌面、场景与角色选择、对话交互、会话管理、记忆功能、定时任务、小程序、连接器、智能体插件与浏览器插件。', slugs: part1Slugs },
    { num: 2, title: '进阶能力与工作台', summary: '介绍云电脑、软件工厂与可视化技能编辑器等进阶工作台能力，帮助团队沉淀可复用的应用与工作流。', slugs: part2Slugs },
    { num: 3, title: '运维与部署指南', summary: '面向私有化部署与运维团队，完整说明系统架构边界、Docker 部署、Blade OAuth、大模型接入、沙箱镜像、环境变量、监控观测与安全合规。', slugs: part3Slugs },
    { num: 4, title: '开发者与系统集成', summary: '覆盖智能体开发（小程序、连接器、插件、解决方案、技能与调试）、前后端应用接入 SDK（React / Vue / Node.js / Python）以及 REST 与 WebSocket 接口参考。', slugs: part4Slugs },
    { num: 5, title: '平台白皮书与版本更新日志', summary: '提供 Blade Agent 平台整体架构白皮书，并收录 2612 系列正式版本（v2612.1.0、v2612.0.0）的完整升级与变更说明。', slugs: part5Slugs },
  ].filter((p) => p.slugs.length > 0);

  let chapterSeq = 0;
  const parts = [];
  const chapterBySlug = new Map();

  for (const part of rawParts) {
    const chapters = [];
    for (const slug of part.slugs) {
      const htmlFilePath = htmlPathForSlug(slug);
      const root = parseHtml(readFileSync(htmlFilePath, 'utf8'));
      const contentEl = root.querySelector('.sl-markdown-content');
      if (!contentEl) continue;

      chapterSeq += 1;
      const h1El = root.querySelector('h1#_top') || root.querySelector('main h1') || root.querySelector('h1');
      let title = (h1El ? cleanHeadingText(h1El) : '') || decodeText(root.querySelector('title')?.text || slug).replace(/\s*\|.*$/, '').trim();
      if (slug.startsWith('changelog/') && !title.includes('更新日志')) title = `${title} 更新日志`;

      const metaDesc = decodeText(root.querySelector('meta[name="description"]')?.getAttribute('content') || '').trim();
      const deckText = normalizeSpace(contentEl.querySelector('.article-deck')?.text || '').trim();
      const firstParaText = normalizeSpace(contentEl.querySelector('p')?.text || '').trim();
      const leadIn = normalizeManualProse(metaDesc || deckText || firstParaText);

      const ch = {
        num: chapterSeq, slug, pageRoute: `${slug}/`, htmlFilePath, title, leadIn,
        bookmarkId: `chapter_${chapterSeq}`, partNum: part.num, partTitle: part.title, contentEl,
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

// ---------- Asset, Image, Mermaid & Link Resolvers ----------

function resolveDistAsset(rawSrc, htmlFilePath) {
  if (!rawSrc || /^https?:\/\//i.test(rawSrc) || rawSrc.startsWith('data:')) return null;
  const cleanSrc = decodeURIComponent(rawSrc.split('#')[0].split('?')[0]);
  let relFromDist;
  if (cleanSrc.startsWith('/')) {
    relFromDist = BASE_PREFIX !== '/' && cleanSrc.startsWith(BASE_PREFIX) ? cleanSrc.slice(BASE_PREFIX.length) : cleanSrc.replace(/^\/+/, '');
  } else {
    const pageRelDir = relative(DIST, dirname(htmlFilePath)).replace(/\\/g, '/');
    relFromDist = posix.normalize(posix.join(pageRelDir || '.', cleanSrc)).replace(/^\/+/, '');
  }
  for (const baseDir of [DIST, PUBLIC_DIR]) {
    const candidate = join(baseDir, relFromDist);
    if (existsSync(candidate) && statSync(candidate).isFile()) return { absPath: candidate, relPath: relFromDist };
  }
  return null;
}

function resolveTargetChapter(rawHref, currentSlug, chapterBySlug) {
  if (!rawHref || rawHref.startsWith('#') || /^https?:\/\//i.test(rawHref) || rawHref.startsWith('mailto:')) return null;
  const cleanHref = decodeURIComponent(rawHref.split('#')[0].split('?')[0]).trim();
  if (!cleanHref) return null;

  const norm = (p) => p.replace(/^\/+/, '').replace(/\/index\.html$/, '').replace(/\.(mdx?|html)$/, '').replace(/\/+$/, '');
  const candidates = cleanHref.startsWith('/')
    ? [norm(BASE_PREFIX !== '/' && cleanHref.startsWith(BASE_PREFIX) ? cleanHref.slice(BASE_PREFIX.length) : cleanHref)]
    : [
        norm(posix.normalize(posix.join('/', `${currentSlug}/`, cleanHref))),
        norm(posix.normalize(posix.join(posix.dirname(`/${currentSlug}`), cleanHref))),
      ];

  for (const slug of candidates) {
    if (chapterBySlug.has(slug)) return chapterBySlug.get(slug);
  }
  return null;
}

function resolveOnlineUrl(href, pageRoute) {
  if (!href) return '';
  if (/^https?:\/\//i.test(href) || href.startsWith('mailto:')) return href;
  if (href.startsWith('#')) return `${MANUAL_ONLINE_URL}/${pageRoute}${href}`;
  if (href.startsWith('/')) {
    const pathPart = BASE_PREFIX !== '/' && href.startsWith(BASE_PREFIX) ? `/${href.slice(BASE_PREFIX.length)}` : href;
    return `${MANUAL_ONLINE_URL}${pathPart}`;
  }
  return `${MANUAL_ONLINE_URL}${posix.normalize(posix.join('/', pageRoute, href))}`;
}

function fitDimensions(origW = 800, origH = 450, minW = 24, minH = 24) {
  let w = origW;
  let h = origH;
  if (w > MAX_IMG_W) { h = Math.round((h * MAX_IMG_W) / w); w = MAX_IMG_W; }
  if (h > MAX_IMG_H) { w = Math.round((w * MAX_IMG_H) / h); h = MAX_IMG_H; }
  return { width: Math.max(minW, w), height: Math.max(minH, h) };
}

async function loadImageForDocx(absPath) {
  const ext = extname(absPath).toLowerCase();
  const raw = readFileSync(absPath);
  const type = ext === '.jpg' || ext === '.jpeg' ? 'jpg' : 'png';
  const data = ext === '.jpg' || ext === '.jpeg' || ext === '.png'
    ? raw
    : await sharp(raw, ext === '.svg' ? { density: 192 } : undefined).flatten({ background: '#FFFFFF' }).png().toBuffer();
  const meta = await sharp(data).metadata();
  return { data, type, ...fitDimensions(meta.width, meta.height) };
}

async function renderMermaidPng(code) {
  const rawSvg = await renderMermaid(code.trim(), {
    bg: '#FFFFFF',
    fg: '#2C2A26',
    font: 'Noto Sans SC, Noto Sans CJK SC, PingFang SC, Microsoft YaHei, Hiragino Sans GB, sans-serif',
  });
  const data = await sharp(Buffer.from(flattenMermaidSvg(rawSvg)), { density: 192 }).flatten({ background: '#FFFFFF' }).png().toBuffer();
  const meta = await sharp(data).metadata();
  return { data, type: 'png', ...fitDimensions(meta.width || 900, meta.height || 400, 60, 40) };
}

// ---------- Inline & Block HTML -> DOCX Conversion ----------

function getPreviousTextSnippet(node) {
  const siblings = node.parentNode?.childNodes;
  if (!siblings) return '';
  const idx = siblings.indexOf(node);
  let buf = '';
  for (let i = idx - 1; i >= 0 && buf.length < 14; i -= 1) {
    buf = normalizeSpace(siblings[i].text || siblings[i].rawText || '') + buf;
  }
  return buf.trimEnd();
}

function collectInlineChildren(node, ctx, style = {}) {
  const out = [];
  if (!node) return out;
  if (node.nodeType === 3) {
    const text = normalizeManualProse(normalizeSpace(node.rawText));
    if (text) out.push(run(text, style));
    return out;
  }
  if (node.nodeType !== 1) return out;

  const tag = node.tagName.toLowerCase();
  const cls = node.getAttribute('class') || '';
  if (['script', 'style', 'link', 'svg', 'button', 'input'].includes(tag) || cls.includes('sl-anchor-link') || cls.includes('sr-only')) return out;
  if (tag === 'br') return [new TextRun({ text: '', break: 1 })];
  if (tag === 'code' || tag === 'kbd') {
    const raw = decodeText(node.text);
    return raw ? [run(raw, { ...style, code: true })] : out;
  }

  const nextStyle =
    tag === 'strong' || tag === 'b' ? { ...style, bold: true }
    : tag === 'em' || tag === 'i' ? { ...style, italics: true }
    : tag === 'del' || tag === 's' ? { ...style, strike: true }
    : style;

  if (tag === 'a') {
    const href = node.getAttribute('href');
    const linkText = normalizeManualProse(normalizeSpace(node.text).trim());
    if (!linkText) return out;

    const target = resolveTargetChapter(href, ctx.slug, ctx.book.chapterBySlug);
    if (target) {
      ctx.book.internalLinkCount += 1;
      const prevText = getPreviousTextSnippet(node);
      const omitJian = OMIT_JIAN_PRECEDING_RE.test(prevText);
      const sameTitle = linkText === target.title || linkText.includes(target.title);
      let display;
      if (sameTitle) {
        display = omitJian ? `第 ${target.num} 章《${target.title}》` : `见第 ${target.num} 章《${target.title}》`;
      } else {
        display = `${linkText}（见第 ${target.num} 章《${target.title}》）`;
      }
      if (ctx.book.sampleInternalLinks.length < 12) {
        ctx.book.sampleInternalLinks.push({ from: `第 ${ctx.chapterNum} 章《${ctx.chapterTitle}》`, to: `第 ${target.num} 章《${target.title}》`, rendered: display });
      }
      return [intLink(target.bookmarkId, display, style)];
    }

    if (href && href.startsWith('#')) return [run(linkText, { ...style, color: C.inkSoft })];

    const url = resolveOnlineUrl(href, ctx.pageRoute);
    if (url && /^https?:\/\//i.test(url)) {
      const items = [extLink(url, linkText, style)];
      if (!linkText.includes('http://') && !linkText.includes('https://')) {
        items.push(run(`（${url}）`, { ...style, size: Math.max(16, (style.size ?? 20) - 2), color: C.muted }));
      }
      return items;
    }
    return [run(linkText, { ...style, color: C.accent })];
  }

  for (const c of node.childNodes) out.push(...collectInlineChildren(c, ctx, nextStyle));
  return out;
}

function makeCodeBlock(lines, label = '') {
  const codeRuns = lines.map((line, i) => new TextRun({ text: line, font: FONT_MONO, size: 17, color: C.ink, break: i > 0 ? 1 : 0 }));
  return makeStyledBox({
    title: label,
    titleStyle: { font: FONT_MONO, size: 16, color: C.muted },
    fill: C.codeBg,
    accentSize: 16,
    padding: { top: 95, bottom: 95, left: 155, right: 155 },
    children: [new Paragraph({ spacing: { before: 15, after: 15, line: 255 }, children: codeRuns.length ? codeRuns : [run(' ', { code: true })] })],
  });
}

function makeFigureBlocks(img, captionText) {
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 125, after: 55 },
      children: [new ImageRun({ data: img.data, type: img.type, transformation: { width: img.width, height: img.height } })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 145 },
      children: [run(captionText, { size: 18, color: C.muted })],
    }),
  ];
}

async function makeImageBlocks(imgEl, ctx) {
  const src = imgEl.getAttribute('src');
  const alt = normalizeManualProse(decodeText(imgEl.getAttribute('alt') || '').trim());
  const asset = resolveDistAsset(src, ctx.htmlFilePath);
  if (!asset) {
    return [new Paragraph({ spacing: { before: 80, after: 100 }, children: [run(`[图片：${alt || src || '未找到'}]`, { italics: true, color: C.muted })] })];
  }
  try {
    const img = await loadImageForDocx(asset.absPath);
    ctx.figNum += 1;
    ctx.book.imageCount += 1;
    return makeFigureBlocks(img, `图 ${ctx.chapterNum}-${ctx.figNum}  ${alt || ctx.lastHeading || `${ctx.chapterTitle}示意图`}`);
  } catch (err) {
    console.warn(`[word-export] 图片处理失败 (${asset.relPath}):`, err.message);
    return [];
  }
}

function makeVideoBlocks(videoEl, ctx) {
  const rawSrc = videoEl.getAttribute('src') || videoEl.querySelector('source')?.getAttribute('src') || '';
  const asset = resolveDistAsset(rawSrc, ctx.htmlFilePath);
  let entry = ctx.book.videos.find((v) => v.src === asset?.relPath);
  if (!entry) {
    let fileName = asset ? basename(asset.relPath) : basename(rawSrc || 'video.mp4');
    if (asset && ctx.book.videos.some((v) => v.name === fileName && v.src !== asset.relPath)) {
      fileName = `${basename(dirname(asset.relPath))}-${fileName}`;
    }
    entry = {
      src: asset ? asset.relPath : rawSrc,
      name: fileName,
      size: asset ? statSync(asset.absPath).size : 0,
      chapter: ctx.chapterNum,
      chapterTitle: ctx.chapterTitle,
    };
    if (asset) ctx.book.videos.push(entry);
  }

  const sizeLabel = entry.size ? `（约 ${(entry.size / 1024 / 1024).toFixed(1)} MB）` : '';
  const onlineUrl = `${MANUAL_ONLINE_URL}/${ctx.pageRoute}`;
  const titleAttr = decodeText(videoEl.getAttribute('title') || videoEl.getAttribute('aria-label') || '').trim();

  return [
    makeStyledBox({
      title: `【配套操作录屏】 ${titleAttr || ctx.chapterTitle}`,
      fill: C.videoBg,
      cantSplit: true,
      children: [
        new Paragraph({ spacing: { before: 15, after: 50 }, children: [run('视频文件：', { bold: true, size: 19 }), run(`videos/${entry.name}`, { code: true, size: 18 }), run(sizeLabel, { size: 18, color: C.muted })] }),
        new Paragraph({ spacing: { before: 15, after: 50 }, children: [run('在线观看：', { bold: true, size: 19 }), extLink(onlineUrl, onlineUrl, { size: 18 })] }),
        new Paragraph({ spacing: { before: 10, after: 10 }, children: [run('提示：下载「Word + 演示视频（.zip）」解压后，可在同级 videos/ 目录离线双击播放。', { size: 18, color: C.muted })] }),
      ],
    }),
    spacer(45),
  ];
}

function inferTableCaption(tableEl, rowsData, ctx) {
  const capText = normalizeSpace(tableEl.querySelector('caption')?.text || '').trim();
  if (capText) return normalizeManualProse(capText);

  const siblings = tableEl.parentNode?.childNodes;
  if (siblings) {
    for (let i = siblings.indexOf(tableEl) - 1; i >= 0; i -= 1) {
      const sib = siblings[i];
      if (sib.nodeType === 3 && !sib.rawText.trim()) continue;
      if (sib.nodeType === 1 && sib.tagName.toLowerCase() === 'p') {
        const strong = sib.querySelector('strong, b');
        const fullTxt = normalizeSpace(sib.text).trim();
        if (strong && normalizeSpace(strong.text).trim() === fullTxt && fullTxt.length <= 48) {
          return normalizeManualProse(stripLeadingSectionNumber(fullTxt) || fullTxt);
        }
      }
      break;
    }
  }
  if (ctx.lastHeading) {
    const h = ctx.lastHeading;
    return /(表|览|清单|说明|参考|对比|汇总|列表|矩阵|参数|端口|配置|字段|事件|状态|目录)[）)]?$/.test(h) || h.includes('对照表') ? h : `${h}说明`;
  }
  const headers = (rowsData[0] || []).map((c) => normalizeSpace(c.text).trim()).filter(Boolean).slice(0, 3);
  return headers.length ? `${headers.join(' / ')}一览` : `${ctx.chapterTitle}数据表`;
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

  // Compute proportional column widths strictly summing to CONTENT_W
  const colWeights = new Array(maxCols).fill(4);
  for (const cells of rowsData) {
    cells.forEach((cell, idx) => {
      const len = Math.min(46, Math.max(4, normalizeSpace(cell.text).trim().length));
      if (len > colWeights[idx]) colWeights[idx] = len;
    });
  }
  const totalWeight = colWeights.reduce((s, w) => s + w, 0) || maxCols;
  const minW = Math.min(Math.round(CONTENT_W / maxCols), Math.round(CONTENT_W * 0.12));
  let colWidths = colWeights.map((w) => Math.max(minW, Math.round((CONTENT_W * w) / totalWeight)));
  const scale = CONTENT_W / colWidths.reduce((s, w) => s + w, 0);
  colWidths = colWidths.map((w) => Math.max(600, Math.round(w * scale)));
  colWidths[colWidths.length - 1] += CONTENT_W - colWidths.reduce((s, w) => s + w, 0);

  const hasHeader = rowsData[0]?.length > 0 && rowsData[0].every((c) => c.tagName.toLowerCase() === 'th');
  const padRow = (cells, bold) => {
    const out = cells.map((cell) => collectInlineChildren(cell, ctx, { bold, size: 18 }));
    while (out.length < maxCols) out.push([]);
    return out;
  };

  const headers = hasHeader ? padRow(rowsData[0], true) : null;
  const bodyRows = (hasHeader ? rowsData.slice(1) : rowsData).filter((r) => r.length > 0).map((r) => padRow(r, false));
  if (!headers && !bodyRows.length) return [];

  ctx.tableNum += 1;
  ctx.book.tableCount += 1;
  return [
    new Paragraph({
      keepNext: true,
      spacing: { before: 125, after: 55 },
      children: [run(`表 ${ctx.chapterNum}-${ctx.tableNum}  ${inferTableCaption(tableEl, rowsData, ctx)}`, { size: 18, bold: true, color: C.inkSoft })],
    }),
    makeGridTable({ headers, rows: bodyRows, colWidths, zebra: true }),
    spacer(45),
  ];
}

async function convertList(listEl, ctx, ordered, level = 0, instance = 0) {
  const blocks = [];
  const listInstance = ordered ? (level === 0 ? ++ctx.book.olInstance : instance) : 0;
  const items = listEl.childNodes.filter((n) => n.nodeType === 1 && n.tagName.toLowerCase() === 'li');

  for (const li of items) {
    const inlineRuns = [];
    const nested = [];
    for (const child of li.childNodes) {
      if (child.nodeType === 1) {
        const cTag = child.tagName.toLowerCase();
        if (cTag === 'ul') { nested.push(...(await convertList(child, ctx, false, Math.min(level + 1, 2), 0))); continue; }
        if (cTag === 'ol') { nested.push(...(await convertList(child, ctx, true, Math.min(level + 1, 2), listInstance))); continue; }
        if (cTag === 'p') {
          if (inlineRuns.length) inlineRuns.push(new TextRun({ text: '', break: 1 }));
          inlineRuns.push(...collectInlineChildren(child, ctx));
          continue;
        }
        if (['pre', 'div', 'table', 'img', 'video', 'blockquote'].includes(cTag)) {
          nested.push(...(await convertNode(child, ctx)));
          continue;
        }
      }
      inlineRuns.push(...collectInlineChildren(child, ctx));
    }
    if (inlineRuns.length) {
      blocks.push(
        new Paragraph({
          numbering: ordered ? { reference: 'blade-ordered', level, instance: listInstance } : { reference: 'blade-bullet', level },
          spacing: { before: 35, after: 55, line: 290 },
          children: inlineRuns,
        }),
      );
    }
    blocks.push(...nested);
  }
  return blocks;
}

async function convertNode(node, ctx) {
  if (!node || node.nodeType !== 1) return [];
  const tag = node.tagName.toLowerCase();
  const cls = node.getAttribute('class') || '';

  if (['script', 'style', 'link', 'template', 'nav', 'form'].includes(tag)) return [];
  if (cls.includes('release-controls') || cls.includes('blog-toolbar') || cls.includes('print:hidden')) return [];

  if (cls.includes('release-heading')) {
    const parts = node.childNodes.map((c) => normalizeSpace(c.text || c.rawText || '').trim()).filter(Boolean);
    return parts.length ? [new Paragraph({ spacing: { before: 20, after: 95 }, children: [run(`版本信息：${parts.join('  ·  ')}`, { size: 18, color: C.muted })] })] : [];
  }
  if (cls.includes('article-deck')) {
    const text = normalizeManualProse(normalizeSpace(node.text).trim());
    if (!text || text === ctx.leadIn) return [];
  }
  if (cls.includes('sl-heading-wrapper')) {
    const h = node.querySelector('h1, h2, h3, h4, h5, h6');
    return h ? convertNode(h, ctx) : [];
  }

  // Headings: H2 -> X.1 (HEADING_3), H3 -> X.1.1 (HEADING_4), H4 -> X.1.1.1 (HEADING_5)
  if (/^h[1-6]$/.test(tag)) {
    const levelNum = Number(tag.slice(1));
    const rawText = cleanHeadingText(node);
    if (!rawText) return [];
    const cleanText = normalizeManualProse(stripLeadingSectionNumber(rawText) || rawText);
    ctx.lastHeading = cleanText;

    let numbered = cleanText;
    let heading = HeadingLevel.HEADING_6;
    let size = 19;
    let before = 140;

    if (levelNum <= 2) {
      ctx.h2 += 1; ctx.h3 = 0; ctx.h4 = 0;
      numbered = `${ctx.chapterNum}.${ctx.h2}  ${cleanText}`;
      heading = HeadingLevel.HEADING_3; size = 25; before = 240;
    } else if (levelNum === 3) {
      if (!ctx.h2) ctx.h2 = 1;
      ctx.h3 += 1; ctx.h4 = 0;
      numbered = `${ctx.chapterNum}.${ctx.h2}.${ctx.h3}  ${cleanText}`;
      heading = HeadingLevel.HEADING_4; size = 22; before = 195;
    } else if (levelNum === 4) {
      if (!ctx.h2) ctx.h2 = 1;
      if (!ctx.h3) ctx.h3 = 1;
      ctx.h4 += 1;
      numbered = `${ctx.chapterNum}.${ctx.h2}.${ctx.h3}.${ctx.h4}  ${cleanText}`;
      heading = HeadingLevel.HEADING_5; size = 20; before = 155;
    }
    return [new Paragraph({ heading, keepNext: true, spacing: { before, after: 90 }, children: [run(numbered, { size, bold: true, color: levelNum <= 2 ? C.ink : C.inkSoft })] })];
  }

  // Mermaid diagram
  if (tag === 'pre' && cls.includes('mermaid')) {
    const source = decodeText(node.text).trim();
    if (!source) return [];
    try {
      const img = await renderMermaidPng(source);
      ctx.figNum += 1;
      ctx.book.mermaidCount += 1;
      return makeFigureBlocks(img, `图 ${ctx.chapterNum}-${ctx.figNum}  ${ctx.lastHeading ? `${ctx.lastHeading}示意图` : `${ctx.chapterTitle}流程图`}`);
    } catch (err) {
      console.warn(`[word-export] Mermaid 渲染失败 (${ctx.slug}):`, err.message);
      return [makeCodeBlock(source.split('\n'), 'Mermaid 流程图源码'), spacer(40)];
    }
  }

  // Code blocks
  if (tag === 'div' && cls.includes('expressive-code')) {
    const title = decodeText(node.querySelector('figcaption .title')?.text || '').trim();
    const preEl = node.querySelector('pre');
    const lang = (preEl?.getAttribute('data-language') || '').toLowerCase();
    const label = title || (lang && !['plaintext', 'text', 'txt'].includes(lang) ? lang : '');
    const preDom = preEl ? parseHtml(preEl.rawText) : null;
    const ecLines = preDom ? preDom.querySelectorAll('.ec-line .code') : [];
    const lines = ecLines.length ? ecLines.map((el) => decodeText(el.text).replace(/\n$/, '')) : decodeText(preDom?.text || preEl?.text || '').split('\n');
    return [makeCodeBlock(lines, label), spacer(45)];
  }
  if (tag === 'pre') return [makeCodeBlock(decodeText(node.text).replace(/\n$/, '').split('\n')), spacer(45)];

  // Callouts, Blockquotes, Details
  if ((tag === 'aside' || tag === 'div') && cls.includes('starlight-aside')) {
    const title = decodeText(node.querySelector('.starlight-aside__title')?.text || '').trim() || '提示';
    const contentEl = node.querySelector('.starlight-aside__content');
    const body = [];
    for (const c of contentEl?.childNodes || []) if (c.nodeType === 1) body.push(...(await convertNode(c, ctx)));
    return [makeStyledBox({ title, children: body }), spacer(45)];
  }
  if (tag === 'blockquote') {
    const body = [];
    for (const c of node.childNodes) if (c.nodeType === 1) body.push(...(await convertNode(c, ctx)));
    if (!body.length) {
      const txt = normalizeManualProse(normalizeSpace(node.text).trim());
      if (txt) body.push(new Paragraph({ children: [run(txt, { italics: true, color: C.muted })] }));
    }
    return [makeStyledBox({ children: body }), spacer(45)];
  }
  if (tag === 'details') {
    const title = decodeText(node.querySelector('summary')?.text || '').trim() || '展开详情';
    const body = [];
    for (const c of node.childNodes) if (c.nodeType === 1 && c.tagName.toLowerCase() !== 'summary') body.push(...(await convertNode(c, ctx)));
    return [makeStyledBox({ title, children: body }), spacer(45)];
  }

  if (tag === 'video') return makeVideoBlocks(node, ctx);
  if (tag === 'img') return makeImageBlocks(node, ctx);
  if (tag === 'ul') return convertList(node, ctx, false, 0);
  if (tag === 'ol') return convertList(node, ctx, true, 0);
  if (tag === 'table') return makeHtmlTable(node, ctx);
  if (tag === 'hr') return [new Paragraph({ spacing: { before: 105, after: 105 }, border: { bottom: lineBorder(6) }, children: [] })];

  if (tag === 'p') {
    if (node.querySelectorAll('img, video').length) {
      const blocks = [];
      let textBuf = [];
      const flush = () => {
        if (textBuf.length) {
          blocks.push(new Paragraph({ spacing: { before: 60, after: 95, line: 300 }, children: textBuf }));
          textBuf = [];
        }
      };
      for (const child of node.childNodes) {
        if (child.nodeType === 1 && ['img', 'video'].includes(child.tagName.toLowerCase())) {
          flush();
          blocks.push(...(await convertNode(child, ctx)));
        } else {
          textBuf.push(...collectInlineChildren(child, ctx));
        }
      }
      flush();
      return blocks;
    }
    const runs = collectInlineChildren(node, ctx);
    return runs.length ? [new Paragraph({ spacing: { before: 55, after: 100, line: 305 }, children: runs })] : [];
  }

  if (['div', 'section', 'article', 'figure', 'main'].includes(tag)) {
    const blocks = [];
    for (const child of node.childNodes) {
      if (child.nodeType === 1) blocks.push(...(await convertNode(child, ctx)));
      else if (child.nodeType === 3) {
        const txt = normalizeManualProse(normalizeSpace(child.rawText).trim());
        if (txt) blocks.push(new Paragraph({ spacing: { before: 50, after: 90, line: 295 }, children: [run(txt)] }));
      }
    }
    return blocks;
  }
  return [];
}

// ---------- Front Matter, Parts & Chapters ----------

function buildCoverPage(plan) {
  const metaTable = makeGridTable({
    colWidths: [2200, CONTENT_W - 2200],
    accentLeftCol: true,
    zebra: false,
    rows: [
      ['适用版本', MANUAL_VERSION],
      ['文档日期', MANUAL_DATE],
      ['手册规模', `共 ${plan.parts.length} 篇 · ${plan.totalChapters} 章`],
      ['在线文档', [extLink(MANUAL_ONLINE_URL, MANUAL_ONLINE_URL, { size: 19 })]],
      ['离线阅读提示', '正文已完整内嵌截图、表格与架构流程图；配套操作录屏请结合「Word + 演示视频（.zip）」包中的 videos/ 目录观看'],
    ],
  });

  return [
    new Paragraph({ spacing: { before: 420, after: 700 }, border: { bottom: lineBorder(24, C.accent) }, children: [] }),
    new Paragraph({ spacing: { before: 120, after: 180 }, children: [run('BLADE AGENT  ·  OFFICIAL DOCUMENTATION', { code: true, size: 18, bold: true, color: C.accent })] }),
    new Paragraph({ spacing: { before: 60, after: 190, line: 420 }, children: [run(MANUAL_TITLE, { size: 56, bold: true })] }),
    new Paragraph({ spacing: { before: 0, after: 340 }, children: [run(MANUAL_SUBTITLE, { size: 28, color: C.muted })] }),
    new Paragraph({
      spacing: { before: 0, after: 900, line: 340 },
      children: [run('本手册由 Blade Agent 官方文档站点整本编排导出，系统涵盖产品快速上手、日常对话与进阶工作台、私有化部署运维、智能体开发、前后端 SDK 集成、REST/WebSocket 接口参考、平台白皮书以及 2612 系列正式版本更新日志。', { size: 21, color: C.inkSoft })],
    }),
    metaTable,
    new Paragraph({ spacing: { before: 880, after: 0 }, children: [run('智刃边端 · 领铄智能', { size: 19, color: C.muted })] }),
    new Paragraph({ children: [new PageBreak()] }),
  ];
}

function buildPreface(plan) {
  const [part1, part2, part3, part4, part5] = [1, 2, 3, 4, 5].map((n) => plan.parts.find((p) => p.num === n));
  const agentDevChs = (part4?.chapters || []).filter((c) => c.slug.startsWith('agent-dev/'));
  const integrationApiChs = (part4?.chapters || []).filter((c) => c.slug.startsWith('integration/') || c.slug.startsWith('api/'));
  const skillEditorCh = plan.chapterBySlug.get('guide/skill-editor');
  const whitepaperCh = plan.chapterBySlug.get('whitepaper');
  const changelogChs = (part5?.chapters || []).filter((c) => c.slug.startsWith('changelog/'));
  const rangeStr = (list) => (!list?.length ? '' : list.length === 1 ? `第 ${list[0].num} 章` : `第 ${list[0].num}–${list[list.length - 1].num} 章`);
  const nl = () => new TextRun({ text: '', break: 1 });

  const routingTable = makeGridTable({
    headers: ['读者角色', '建议阅读篇目与章节', '核心关注内容'],
    colWidths: [1920, 3260, CONTENT_W - 5180],
    rows: [
      [
        [run('普通用户 / 业务人员', { bold: true, size: 18 })],
        [...(part1 ? [intLink(part1.bookmarkId, `第 1 篇（第 ${part1.startChapter}–${part1.endChapter} 章）`, { size: 18 })] : []), ...(part2 ? [nl(), intLink(part2.bookmarkId, `第 2 篇（第 ${part2.startChapter}–${part2.endChapter} 章）`, { size: 18 })] : [])],
        [run('完成账号登录与首次对话，掌握解决方案与角色选择、文件上传与规划执行、会话/记忆/定时任务，以及云电脑、软件工厂与技能编辑器。', { size: 18, color: C.inkSoft })],
      ],
      [
        [run('技能与方案开发者', { bold: true, size: 18 })],
        [...(agentDevChs.length ? [intLink(agentDevChs[0].bookmarkId, `第 4 篇 · 智能体开发（${rangeStr(agentDevChs)}）`, { size: 18 })] : []), ...(skillEditorCh ? [nl(), intLink(skillEditorCh.bookmarkId, `第 2 篇 · 第 ${skillEditorCh.num} 章（技能编辑器）`, { size: 18 })] : [])],
        [run('理解插件、解决方案与 Skill 的核心概念，编写 SKILL.md、接入 MCP 工具与 MCP Apps、配置业务角色，并完成本地调试与发布。', { size: 18, color: C.inkSoft })],
      ],
      [
        [run('应用与系统集成开发者', { bold: true, size: 18 })],
        [...(integrationApiChs.length ? [intLink(integrationApiChs[0].bookmarkId, `第 4 篇 · 应用接入（${rangeStr(integrationApiChs)}）`, { size: 18 })] : []), ...(whitepaperCh ? [nl(), intLink(whitepaperCh.bookmarkId, `第 5 篇 · 第 ${whitepaperCh.num} 章（产品白皮书）`, { size: 18 })] : [])],
        [run('使用 React / Vue 前端 SDK、Node.js / Python 后端接入方案或直接调用 REST / WebSocket 接口，将 Blade Agent 嵌入自有业务系统。', { size: 18, color: C.inkSoft })],
      ],
      [
        [run('运维与部署人员', { bold: true, size: 18 })],
        [...(part3 ? [intLink(part3.bookmarkId, `第 3 篇（第 ${part3.startChapter}–${part3.endChapter} 章）`, { size: 18 })] : []), ...(changelogChs.length ? [nl(), intLink(changelogChs[0].bookmarkId, `第 5 篇 · 更新日志（${rangeStr(changelogChs)}）`, { size: 18 })] : [])],
        [run('理清系统架构与端口边界，完成 Docker 私有化部署、Blade OAuth 与大模型网关配置、沙箱镜像定制、监控观测与版本升级。', { size: 18, color: C.inkSoft })],
      ],
    ],
  });

  const tips = makeStyledBox({
    title: '阅读约定与配套视频说明',
    cantSplit: true,
    children: [
      new Paragraph({ spacing: { before: 15, after: 45, line: 275 }, children: [run('• 操作录屏：', { bold: true, size: 18 }), run('正文中标注的「videos/*.mp4」均打包在「Word + 演示视频（.zip）」压缩包的 videos/ 目录中，解压后可直接离线播放。', { size: 18, color: C.inkSoft })] }),
      new Paragraph({ spacing: { before: 15, after: 15, line: 275 }, children: [run('• 历史版本日志：', { bold: true, size: 18 }), run('本手册仅收录 2612 系列正式版（v2612.1.0、v2612.0.0）更新日志；更早的 v2608 / v2610 历史版本请查阅：', { size: 18, color: C.inkSoft }), extLink(`${MANUAL_ONLINE_URL}/changelog/`, `${MANUAL_ONLINE_URL}/changelog/`, { size: 18 })] }),
    ],
  });

  return [
    new Paragraph({ spacing: { before: 60, after: 160 }, border: { bottom: lineBorder(12, C.accent) }, keepNext: true, children: [run('前言：谁该读哪几篇', { size: 32, bold: true })] }),
    new Paragraph({
      spacing: { before: 80, after: 115, line: 315 },
      children: [run('Blade Agent 是一套可私有化部署的企业级 AI 智能体运行时，在沙箱内执行命令、操控浏览器、调用已注册技能，并通过 REST 与 Socket.IO 向业务系统开放会话与工具能力。本手册按「篇 — 章 — 节」三层结构编排，正文站内链接均已转为可点击的跨章节跳转，图表按所在章节依次编号（图 X-1、表 X-1）。', { size: 20 })],
    }),
    new Paragraph({ spacing: { before: 20, after: 170, line: 315 }, children: [run('请按自己的角色在下表中定位对应篇目（点击表内链接即可跳转）：', { size: 20, color: C.inkSoft })] }),
    routingTable,
    spacer(75),
    tips,
    new Paragraph({ children: [new PageBreak()] }),
  ];
}

function buildTocSection() {
  // docx v9 TableOfContents automatically pre-populates clickable <w:hyperlink> entries for Heading 1-2
  // inside the TOC field result, AND refreshes exact page numbers when Word opens (updateFields: true).
  return [
    new Paragraph({ spacing: { before: 60, after: 110 }, border: { bottom: lineBorder(12, C.accent) }, keepNext: true, children: [run('目录', { size: 32, bold: true })] }),
    new Paragraph({ spacing: { before: 15, after: 110 }, children: [run('打开时选「是」更新页码。', { size: 18, color: C.muted })] }),
    new TableOfContents('目录', { hyperlink: true, headingStyleRange: '1-2' }),
  ];
}

function buildPartOpener(part) {
  return [
    new Paragraph({ pageBreakBefore: true, spacing: { before: 120, after: 80 }, keepNext: true, children: [run(`PART 0${part.num}`, { code: true, size: 19, bold: true, color: C.accent })] }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      keepNext: true,
      spacing: { before: 20, after: 150 },
      border: { bottom: lineBorder(16, C.accent) },
      children: [new Bookmark({ id: part.bookmarkId, children: [run(`第 ${part.num} 篇  ${part.title}`, { size: 38, bold: true })] })],
    }),
    new Paragraph({ spacing: { before: 60, after: 220, line: 320 }, keepNext: true, children: [run(`${part.summary}（第 ${part.startChapter}–${part.endChapter} 章）`, { size: 20, color: C.inkSoft })] }),
  ];
}

async function buildChapterBlocks(ch, bookState, isFirstInPart = false) {
  const ctx = {
    slug: ch.slug, pageRoute: ch.pageRoute, htmlFilePath: ch.htmlFilePath,
    chapterNum: ch.num, chapterTitle: ch.title, leadIn: ch.leadIn,
    h2: 0, h3: 0, h4: 0, figNum: 0, tableNum: 0, lastHeading: '', book: bookState,
  };
  const onlineUrl = `${MANUAL_ONLINE_URL}/${ch.pageRoute}`;
  const leadParagraphs = [
    ...(ch.leadIn ? [new Paragraph({ spacing: { before: 10, after: 45, line: 280 }, children: [run(ch.leadIn, { size: 19, color: C.inkSoft })] })] : []),
    new Paragraph({
      spacing: { before: 10, after: 10 },
      children: [run(`所属篇目：第 ${ch.partNum} 篇 ${ch.partTitle}  ·  在线版本：`, { size: 17, color: C.muted }), extLink(onlineUrl, onlineUrl, { size: 17 })],
    }),
  ];

  const blocks = [
    new Paragraph({
      ...(isFirstInPart ? {} : { pageBreakBefore: true }),
      heading: HeadingLevel.HEADING_2,
      keepNext: true,
      spacing: { before: isFirstInPart ? 140 : 80, after: 110 },
      border: { bottom: lineBorder(10, C.borderStrong) },
      children: [new Bookmark({ id: ch.bookmarkId, children: [run(`第 ${ch.num} 章  ${ch.title}`, { size: 32, bold: true })] })],
    }),
    makeStyledBox({ children: leadParagraphs, cantSplit: true }),
    spacer(45),
  ];

  for (const child of ch.contentEl.childNodes) {
    if (child.nodeType === 1) blocks.push(...(await convertNode(child, ctx)));
  }
  return blocks;
}

// ---------- Main Assembly ----------

async function main() {
  const t0 = Date.now();
  if (!existsSync(DIST)) throw new Error(`构建输出目录不存在：${DIST}`);

  const legacyPerPageDir = join(EXPORT_DIR, 'word');
  if (existsSync(legacyPerPageDir)) rmSync(legacyPerPageDir, { recursive: true, force: true });
  mkdirSync(EXPORT_DIR, { recursive: true });

  const plan = buildBookPlan();
  const bookState = {
    chapterBySlug: plan.chapterBySlug,
    imageCount: 0, mermaidCount: 0, tableCount: 0, internalLinkCount: 0,
    sampleInternalLinks: [], olInstance: 0, videos: [],
  };

  const docChildren = [...buildCoverPage(plan), ...buildPreface(plan), ...buildTocSection()];
  for (const part of plan.parts) {
    docChildren.push(...buildPartOpener(part));
    for (let i = 0; i < part.chapters.length; i += 1) {
      docChildren.push(...(await buildChapterBlocks(part.chapters[i], bookState, i === 0)));
    }
    if (part.num === 5) {
      const url = `${MANUAL_ONLINE_URL}/changelog/`;
      docChildren.push(
        spacer(110),
        makeStyledBox({
          title: '更早版本更新日志（v2608.x / v2610.x）',
          cantSplit: true,
          children: [
            new Paragraph({
              spacing: { before: 15, after: 15, line: 290 },
              children: [run('为保持整本手册聚焦当前主线版本，v2608.x 与 v2610.x 历史版本的变更记录未收入正文。如需查阅早期版本历史与升级链路，请访问在线更新日志：', { size: 19, color: C.inkSoft }), extLink(url, url, { size: 19 })],
            }),
          ],
        }),
      );
    }
  }

  const listLevel = (level, format, text, left, hanging) => ({
    level, format, text, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left, hanging } } },
  });

  const doc = new Document({
    creator: 'Blade Agent 文档',
    title: `${MANUAL_TITLE} (${MANUAL_VERSION})`,
    subject: MANUAL_SUBTITLE,
    description: `${MANUAL_TITLE} · ${MANUAL_VERSION} · ${MANUAL_DATE}`,
    features: { updateFields: true },
    styles: {
      default: {
        document: { run: { font: FONT_BODY, size: 20, color: C.ink }, paragraph: { spacing: { line: 305 } } },
        heading1: { run: { font: FONT_BODY, size: 40, bold: true, color: C.ink }, paragraph: { spacing: { before: 120, after: 180 }, keepNext: true } },
        heading2: { run: { font: FONT_BODY, size: 32, bold: true, color: C.ink }, paragraph: { spacing: { before: 100, after: 120 }, keepNext: true } },
        heading3: { run: { font: FONT_BODY, size: 25, bold: true, color: C.ink }, paragraph: { spacing: { before: 240, after: 95 }, keepNext: true } },
        heading4: { run: { font: FONT_BODY, size: 22, bold: true, color: C.inkSoft }, paragraph: { spacing: { before: 190, after: 80 }, keepNext: true } },
        heading5: { run: { font: FONT_BODY, size: 20, bold: true, color: C.inkSoft }, paragraph: { spacing: { before: 150, after: 70 }, keepNext: true } },
      },
    },
    numbering: {
      config: [
        {
          reference: 'blade-bullet',
          levels: [
            listLevel(0, LevelFormat.BULLET, '•', 400, 200),
            listLevel(1, LevelFormat.BULLET, '◦', 780, 200),
            listLevel(2, LevelFormat.BULLET, '▪', 1160, 200),
          ],
        },
        {
          reference: 'blade-ordered',
          levels: [
            listLevel(0, LevelFormat.DECIMAL, '%1.', 400, 220),
            listLevel(1, LevelFormat.LOWER_ALPHA, '%2)', 780, 220),
            listLevel(2, LevelFormat.LOWER_ROMAN, '%3.', 1160, 220),
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          titlePage: true,
          page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
        },
        headers: {
          first: new Header({ children: [] }),
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: { bottom: lineBorder(4) },
                spacing: { after: 80 },
                children: [run(`${MANUAL_TITLE}  ·  ${MANUAL_VERSION}`, { size: 16, color: C.muted })],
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
                border: { top: lineBorder(4) },
                spacing: { before: 80 },
                children: [
                  run('第 ', { size: 17, color: C.muted }),
                  new TextRun({ children: [PageNumber.CURRENT], font: FONT_BODY, size: 17, color: C.muted }),
                  run(' 页 / 共 ', { size: 17, color: C.muted }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT_BODY, size: 17, color: C.muted }),
                  run(' 页', { size: 17, color: C.muted }),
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
  writeFileSync(join(DIST, DOCX_REL_PATH), buffer);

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
}

main().catch((err) => {
  console.error('[word-export] 生成失败:', err);
  process.exit(1);
});
