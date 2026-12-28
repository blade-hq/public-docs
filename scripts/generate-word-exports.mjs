import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, posix, relative, resolve } from 'node:path';
import { parse as parseHtml } from 'node-html-parser';
import { renderMermaid } from 'beautiful-mermaid';
import sharp from 'sharp';
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');
const DIST = join(ROOT, 'dist');
const PUBLIC_DIR = join(ROOT, 'public');
const EXPORT_ROOT = join(DIST, 'exports', 'word');

const SITE_URL = (process.env.SITE_URL || 'https://blade-hq.github.io').replace(/\/$/, '');
const RAW_BASE = process.env.BASE_PATH || '/public-docs';
const BASE_PREFIX = RAW_BASE === '/' ? '/' : `/${RAW_BASE.replace(/^\/+|\/+$/g, '')}/`;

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
  muted: '6F6B63',
  accent: '8C5A38',
  paper: 'F6F4EF',
  paper2: 'EFECE4',
  border: 'D4CEC2',
  codeBg: 'F5F3EE',
  videoBg: 'F7F3EC',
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

const MAX_IMG_WIDTH_PX = 576; // ~6 inches on A4 with 1-inch margins
const MAX_IMG_HEIGHT_PX = 660;
const CONTENT_WIDTH_DXA = 9026; // A4 (11906) - 2 * 1440 margins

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

function walkHtmlFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['exports', 'pagefind', '_astro', 'images', 'downloads'].includes(entry.name)) continue;
      results.push(...walkHtmlFiles(full));
    } else if (entry.name === 'index.html') {
      results.push(full);
    }
  }
  return results;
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

function resolveAbsoluteUrl(href, pageRoute) {
  if (!href) return '';
  if (/^https?:\/\//i.test(href) || href.startsWith('mailto:')) return href;
  if (href.startsWith('#')) return `${SITE_URL}${BASE_PREFIX}${pageRoute}${href}`;
  if (href.startsWith('/')) {
    if (BASE_PREFIX !== '/' && href.startsWith(BASE_PREFIX)) {
      return `${SITE_URL}${href}`;
    }
    return `${SITE_URL}${BASE_PREFIX}${href.replace(/^\/+/, '')}`;
  }
  const normalized = posix.normalize(posix.join('/', pageRoute, href));
  return `${SITE_URL}${BASE_PREFIX}${normalized.replace(/^\/+/, '')}`;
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
    // Convert WebP / GIF / SVG / AVIF to crisp PNG for universal Word/WPS compatibility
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
    size: style.size ?? (style.code ? 19 : 21),
    bold: !!style.bold,
    italics: !!style.italics,
    strike: !!style.strike,
    color: style.color ?? (style.code ? COLORS.accent : COLORS.ink),
    shading: style.code
      ? { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.codeBg }
      : undefined,
    underline: style.underline ? {} : undefined,
  });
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
    const url = resolveAbsoluteUrl(href, ctx.pageRoute);
    const linkText = normalizeInlineSpace(node.text).trim();
    if (!linkText) return out;
    if (url && /^https?:\/\//i.test(url)) {
      out.push(
        new ExternalHyperlink({
          link: url,
          children: [makeTextRun(linkText, { ...style, color: COLORS.accent, underline: true })],
        }),
      );
    } else {
      out.push(makeTextRun(linkText, { ...style, color: COLORS.accent }));
    }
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
        spacing: { before: 40, after: 60 },
        children: [
          new TextRun({
            text: label,
            font: FONT_MONO,
            size: 17,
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
        size: 18,
        color: COLORS.ink,
        break: idx > 0 ? 1 : 0,
      }),
    );
  });
  paragraphs.push(
    new Paragraph({
      spacing: { before: 40, after: 40, line: 276 },
      children: codeRuns.length ? codeRuns : [new TextRun({ text: ' ', font: FONT_MONO, size: 18 })],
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
            margins: { top: 120, bottom: 120, left: 180, right: 180 },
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

function makeCalloutBox(title, bodyParagraphs, fillColor = COLORS.paper) {
  const children = [];
  if (title) {
    children.push(
      new Paragraph({
        spacing: { before: 20, after: 80 },
        children: [
          new TextRun({
            text: title,
            font: FONT_BODY,
            size: 21,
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
        children: [
          new TableCell({
            width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: fillColor },
            margins: { top: 120, bottom: 120, left: 180, right: 180 },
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

function makeSpacer() {
  return new Paragraph({ spacing: { before: 60, after: 60 }, children: [] });
}

async function makeImageBlocks(imgEl, ctx) {
  const src = imgEl.getAttribute('src');
  const alt = decodeText(imgEl.getAttribute('alt') || '').trim();
  const asset = resolveDistAsset(src, ctx.htmlFilePath);
  if (!asset) {
    return [
      new Paragraph({
        spacing: { before: 100, after: 120 },
        children: [makeTextRun(`[图片：${alt || src || '未找到'}]`, { italics: true, color: COLORS.muted })],
      }),
    ];
  }

  try {
    const img = await loadImageForDocx(asset.absPath);
    ctx.imageCount += 1;
    const blocks = [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        keepNext: Boolean(alt),
        spacing: { before: 140, after: alt ? 60 : 140 },
        children: [
          new ImageRun({
            data: img.data,
            type: img.type,
            transformation: { width: img.width, height: img.height },
          }),
        ],
      }),
    ];
    if (alt) {
      blocks.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 160 },
          children: [makeTextRun(`图：${alt}`, { size: 18, color: COLORS.muted })],
        }),
      );
    }
    return blocks;
  } catch (err) {
    console.warn(`[word-export] 图片处理失败 (${asset.relPath}):`, err.message);
    return [];
  }
}

function makeVideoBlocks(videoEl, ctx) {
  const sourceEl = videoEl.querySelector('source');
  const rawSrc = videoEl.getAttribute('src') || sourceEl?.getAttribute('src') || '';
  const asset = resolveDistAsset(rawSrc, ctx.htmlFilePath);
  const fileName = asset ? basename(asset.relPath) : basename(rawSrc || 'video.mp4');
  const fileSize = asset ? statSync(asset.absPath).size : 0;

  if (asset && !ctx.videos.some((v) => v.src === asset.relPath)) {
    ctx.videos.push({
      src: asset.relPath,
      name: fileName,
      size: fileSize,
    });
  }

  const sizeLabel = fileSize ? `（约 ${(fileSize / 1024 / 1024).toFixed(1)} MB）` : '';
  const onlineUrl = `${SITE_URL}${BASE_PREFIX}${ctx.pageRoute}`;
  const titleAttr = decodeText(videoEl.getAttribute('title') || videoEl.getAttribute('aria-label') || '').trim();

  const body = [
    new Paragraph({
      spacing: { before: 20, after: 60 },
      children: [
        makeTextRun('视频文件：', { bold: true, size: 20 }),
        makeTextRun(`videos/${fileName}`, { code: true, size: 19 }),
        makeTextRun(sizeLabel, { size: 19, color: COLORS.muted }),
      ],
    }),
    new Paragraph({
      spacing: { before: 20, after: 40 },
      children: [
        makeTextRun(
          '说明：为兼容不同版本的 Word 与 WPS，演示录屏未内嵌到文档正文。若你选择了「Word 和视频（.zip）」，解压后即可在同级 videos/ 目录双击观看；也可前往在线文档播放：',
          { size: 19, color: COLORS.muted },
        ),
        new ExternalHyperlink({
          link: onlineUrl,
          children: [makeTextRun(onlineUrl, { size: 19, color: COLORS.accent, underline: true })],
        }),
      ],
    }),
  ];

  return [
    makeCalloutBox(`▶ 配套操作录屏${titleAttr ? `：${titleAttr}` : ''}`, body, COLORS.videoBg),
    makeSpacer(),
  ];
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

  // Compute proportional column widths based on cell text length (min 12%, max 55%)
  const colWeights = new Array(maxCols).fill(4);
  for (const cells of rowsData) {
    cells.forEach((cell, idx) => {
      const len = Math.min(48, Math.max(4, normalizeInlineSpace(cell.text).trim().length));
      if (len > colWeights[idx]) colWeights[idx] = len;
    });
  }
  const totalWeight = colWeights.reduce((s, w) => s + w, 0) || maxCols;
  const colWidths = colWeights.map((w) => Math.max(Math.round(CONTENT_WIDTH_DXA * 0.12), Math.round((CONTENT_WIDTH_DXA * w) / totalWeight)));
  const widthSum = colWidths.reduce((s, w) => s + w, 0);
  colWidths[colWidths.length - 1] += CONTENT_WIDTH_DXA - widthSum;

  const tableRows = [];

  for (let rIdx = 0; rIdx < rowsData.length; rIdx += 1) {
    const cells = rowsData[rIdx];
    if (!cells.length) continue;
    const isHeaderRow = cells.every((c) => c.tagName.toLowerCase() === 'th');

    const docxCells = cells.map((cell, cIdx) => {
      const runs = collectInlineChildren(cell, ctx, {
        bold: isHeaderRow,
        size: 18,
      });
      return new TableCell({
        width: { size: colWidths[cIdx], type: WidthType.DXA },
        shading: isHeaderRow
          ? { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.paper2 }
          : undefined,
        margins: { top: 80, bottom: 80, left: 110, right: 110 },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: COLORS.border },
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

    // Pad ragged rows if needed
    while (docxCells.length < maxCols) {
      const padIdx = docxCells.length;
      docxCells.push(
        new TableCell({
          width: { size: colWidths[padIdx], type: WidthType.DXA },
          margins: { top: 80, bottom: 80, left: 110, right: 110 },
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
  return [
    new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      rows: tableRows,
    }),
    makeSpacer(),
  ];
}

async function convertList(listEl, ctx, ordered, level = 0, instance = 0) {
  const blocks = [];
  const listInstance = ordered ? (level === 0 ? ++ctx.olInstance : instance) : 0;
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
          spacing: { before: 40, after: 60, line: 300 },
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

  // Starlight heading wrapper: <div class="sl-heading-wrapper"><h2>...</h2><a class="sl-anchor-link">...</a></div>
  if (cls.includes('sl-heading-wrapper')) {
    const h = node.querySelector('h1, h2, h3, h4, h5, h6');
    return h ? convertNode(h, ctx) : [];
  }

  // Headings
  if (/^h[1-6]$/.test(tag)) {
    const levelNum = Number(tag.slice(1));
    const text = cleanHeadingText(node);
    if (!text) return [];
    const headingMap = {
      1: HeadingLevel.TITLE,
      2: HeadingLevel.HEADING_1,
      3: HeadingLevel.HEADING_2,
      4: HeadingLevel.HEADING_3,
      5: HeadingLevel.HEADING_4,
      6: HeadingLevel.HEADING_5,
    };
    const sizeMap = { 1: 36, 2: 28, 3: 24, 4: 22, 5: 21, 6: 20 };
    return [
      new Paragraph({
        heading: headingMap[levelNum],
        keepNext: true,
        spacing: { before: levelNum <= 2 ? 280 : 200, after: 110 },
        children: [
          new TextRun({
            text,
            font: FONT_BODY,
            size: sizeMap[levelNum],
            bold: true,
            color: COLORS.ink,
          }),
        ],
      }),
    ];
  }

  // Mermaid diagram block
  if (tag === 'pre' && cls.includes('mermaid')) {
    const source = decodeText(node.text).trim();
    if (!source) return [];
    try {
      const img = await renderMermaidPng(source);
      ctx.mermaidCount += 1;
      return [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          spacing: { before: 140, after: 60 },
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
          spacing: { before: 0, after: 160 },
          children: [makeTextRun('图：流程图 / 架构图', { size: 18, color: COLORS.muted })],
        }),
      ];
    } catch (err) {
      console.warn(`[word-export] Mermaid 渲染失败 (${ctx.slug}):`, err.message);
      return [makeCodeBlock(source.split('\n'), 'Mermaid 流程图源码'), makeSpacer()];
    }
  }

  // Expressive Code block
  if (tag === 'div' && cls.includes('expressive-code')) {
    const titleEl = node.querySelector('figcaption .title');
    const preEl = node.querySelector('pre');
    const lang = preEl?.getAttribute('data-language') || '';
    const label = decodeText(titleEl?.text || '').trim() || (lang && lang !== 'plaintext' ? lang : '');
    const preDom = preEl ? parseHtml(preEl.rawText) : null;
    const ecLines = preDom ? preDom.querySelectorAll('.ec-line .code') : [];
    const lines = ecLines.length
      ? ecLines.map((el) => decodeText(el.text).replace(/\n$/, ''))
      : decodeText(preDom?.text || preEl?.text || '').split('\n');
    return [makeCodeBlock(lines, label), makeSpacer()];
  }

  // Plain <pre>
  if (tag === 'pre') {
    const lines = decodeText(node.text).replace(/\n$/, '').split('\n');
    return [makeCodeBlock(lines), makeSpacer()];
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
    return [makeCalloutBox(title, body, COLORS.paper), makeSpacer()];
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
    return [makeCalloutBox('', body, COLORS.paper), makeSpacer()];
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
          blocks.push(new Paragraph({ spacing: { before: 80, after: 110, line: 320 }, children: textBuf }));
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
        spacing: { before: 60, after: 120, line: 320 },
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
        spacing: { before: 120, after: 120 },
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
    return [makeCalloutBox(title, body, COLORS.paper), makeSpacer()];
  }

  // Generic container (div, section, article, figure, main)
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
              spacing: { before: 60, after: 100, line: 300 },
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

async function generatePageDocx(htmlFilePath) {
  const html = readFileSync(htmlFilePath, 'utf8');
  const root = parseHtml(html);
  const contentEl = root.querySelector('.sl-markdown-content');
  if (!contentEl) return null; // Redirect stubs or non-doc pages

  const relDir = relative(DIST, dirname(htmlFilePath)).replace(/\\/g, '/');
  const slug = relDir === '' || relDir === '.' ? 'index' : relDir;
  const pageRoute = slug === 'index' ? '' : `${slug}/`;

  const h1El = root.querySelector('h1#_top') || root.querySelector('main h1') || root.querySelector('h1');
  const title = (h1El ? cleanHeadingText(h1El) : '') || decodeText(root.querySelector('title')?.text || slug).replace(/\s*\|.*$/, '').trim();
  const description = decodeText(root.querySelector('meta[name="description"]')?.getAttribute('content') || '').trim();

  const ctx = {
    slug,
    pageRoute,
    htmlFilePath,
    imageCount: 0,
    mermaidCount: 0,
    olInstance: 0,
    videos: [],
  };

  const onlineUrl = `${SITE_URL}${BASE_PREFIX}${pageRoute}`;
  const children = [
    new Paragraph({
      spacing: { before: 0, after: 100 },
      children: [
        new TextRun({
          text: title,
          font: FONT_BODY,
          size: 40,
          bold: true,
          color: COLORS.ink,
        }),
      ],
    }),
  ];

  if (description) {
    children.push(
      new Paragraph({
        spacing: { before: 0, after: 120, line: 300 },
        children: [makeTextRun(description, { size: 20, color: COLORS.muted })],
      }),
    );
  }

  children.push(
    new Paragraph({
      spacing: { before: 0, after: 200 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: COLORS.border } },
      children: [
        makeTextRun('在线原文：', { size: 18, color: COLORS.muted }),
        new ExternalHyperlink({
          link: onlineUrl,
          children: [makeTextRun(onlineUrl, { size: 18, color: COLORS.accent, underline: true })],
        }),
      ],
    }),
  );

  for (const child of contentEl.childNodes) {
    if (child.nodeType === 1) {
      children.push(...(await convertNode(child, ctx)));
    }
  }

  const doc = new Document({
    creator: 'Blade Agent 文档',
    title,
    description,
    styles: {
      default: {
        document: {
          run: {
            font: FONT_BODY,
            size: 21,
            color: COLORS.ink,
          },
          paragraph: {
            spacing: { line: 320 },
          },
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
              style: { paragraph: { indent: { left: 420, hanging: 220 } } },
            },
            {
              level: 1,
              format: LevelFormat.BULLET,
              text: '◦',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 820, hanging: 220 } } },
            },
            {
              level: 2,
              format: LevelFormat.BULLET,
              text: '▪',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 1220, hanging: 220 } } },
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
              style: { paragraph: { indent: { left: 420, hanging: 240 } } },
            },
            {
              level: 1,
              format: LevelFormat.LOWER_ALPHA,
              text: '%2)',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 820, hanging: 240 } } },
            },
            {
              level: 2,
              format: LevelFormat.LOWER_ROMAN,
              text: '%3.',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 1220, hanging: 240 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  makeTextRun('Blade Agent 文档  ·  第 ', { size: 17, color: COLORS.muted }),
                  new TextRun({ children: [PageNumber.CURRENT], font: FONT_BODY, size: 17, color: COLORS.muted }),
                  makeTextRun(' 页 / 共 ', { size: 17, color: COLORS.muted }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT_BODY, size: 17, color: COLORS.muted }),
                  makeTextRun(' 页', { size: 17, color: COLORS.muted }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const outRel = `exports/word/${slug}.docx`;
  const outAbs = join(DIST, outRel);
  mkdirSync(dirname(outAbs), { recursive: true });
  writeFileSync(outAbs, buffer);

  return {
    slug,
    entry: {
      title,
      docx: outRel,
      docxSize: buffer.length,
      images: ctx.imageCount,
      mermaids: ctx.mermaidCount,
      videos: ctx.videos,
    },
  };
}

async function main() {
  const t0 = Date.now();
  mkdirSync(EXPORT_ROOT, { recursive: true });
  const htmlFiles = walkHtmlFiles(DIST).sort();
  const manifest = {};
  let totalImages = 0;
  let totalMermaids = 0;
  let totalVideos = 0;

  for (const file of htmlFiles) {
    const result = await generatePageDocx(file);
    if (!result) continue;
    manifest[result.slug] = result.entry;
    totalImages += result.entry.images;
    totalMermaids += result.entry.mermaids;
    totalVideos += result.entry.videos.length;
  }

  writeFileSync(join(EXPORT_ROOT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(
    `[word-export] 已生成 ${Object.keys(manifest).length} 份 Word 文档（嵌入图片 ${totalImages} 张，流程图 ${totalMermaids} 张，关联视频 ${totalVideos} 个），耗时 ${elapsed}s`,
  );
}

main().catch((err) => {
  console.error('[word-export] 生成失败:', err);
  process.exit(1);
});
