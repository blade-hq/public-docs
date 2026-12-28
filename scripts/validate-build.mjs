import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';

const DIST = process.env.WORD_EXPORT_DIST_DIR ? resolve(process.env.WORD_EXPORT_DIST_DIR) : 'dist';
const index = readFileSync(join(DIST, 'index.html'), 'utf8');
const pagefind = JSON.parse(readFileSync(join(DIST, 'pagefind/pagefind-entry.json'), 'utf8'));
const errors = [];

if (!/<html[^>]+lang="zh-CN"/.test(index)) errors.push('dist/index.html 的 lang 不是 zh-CN');
if (!Object.keys(pagefind.languages || {}).some((lang) => lang.startsWith('zh'))) errors.push('Pagefind 没有生成中文索引');
if (!readFileSync(join(DIST, 'blog/rss.xml'), 'utf8').includes('<rss')) errors.push('Blog RSS 未生成');
if (!readFileSync(join(DIST, 'changelog/rss.xml'), 'utf8').includes('<rss')) errors.push('Changelog RSS 未生成');

if (existsSync(join(DIST, 'exports/word'))) {
  errors.push('检测到旧版逐页导出目录 dist/exports/word/，请彻底移除以免双体系并存');
}

const manifestPath = join(DIST, 'exports/manual-manifest.json');
if (!existsSync(manifestPath)) {
  errors.push('整本手册导出清单 dist/exports/manual-manifest.json 未生成');
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const docxPath = join(DIST, manifest.docx || '');

  if (!manifest.docx || !existsSync(docxPath)) {
    errors.push(`整本手册 Word 文件缺失：${docxPath}`);
  } else {
    const buf = readFileSync(docxPath);
    if (buf.length < 50_000 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
      errors.push(`整本手册文件不是有效 OOXML (.docx) 或体积异常：${docxPath} (${buf.length} bytes)`);
    } else {
      try {
        const files = unzipSync(new Uint8Array(buf));
        const docXmlBytes = files['word/document.xml'];
        const settingsXmlBytes = files['word/settings.xml'];
        if (!docXmlBytes) {
          errors.push('整本手册 .docx 缺少 word/document.xml');
        } else {
          const docXml = strFromU8(docXmlBytes);
          const plainText = docXml.replace(/<[^>]+>/g, '');

          if (!docXml.includes('Blade Agent 产品使用与运维手册')) errors.push('缺少封面标题');
          if (!docXml.includes('TOC ') || !docXml.includes('w:anchor="_Toc')) errors.push('缺少预填充可点击目录（TOC）');
          if (!docXml.includes('w:anchor="chapter_')) errors.push('缺少章节书签内部跳转（InternalHyperlink）');
          if (!docXml.includes('见第 ')) errors.push('缺少「见第 X 章」站内链接改写');
          if (!docXml.includes('图 ') || !docXml.includes('表 ')) errors.push('缺少按章编号的图题/表题');
          if (plainText.includes('章节快速索引') || plainText.includes('本篇包含章节')) {
            errors.push('整本手册仍包含已删除的冗余索引（章节快速索引 / 本篇包含章节）');
          }
          if (/第\s*\d+\s*章\s+v2608\.|第\s*\d+\s*章\s+v2610\./.test(plainText)) {
            errors.push('整本手册不应把 v2608 / v2610 早期版本更新日志嵌入为独立章节');
          }
          const awkwardLinks = plainText.match(/(?:在|和|与|到|对|把|从|将|向|按|比|及|或|跟|为|于|即|如)见第/g);
          if (awkwardLinks?.length) {
            errors.push(`整本手册存在生硬跨章措辞（如「在见第」「和见第」）：${awkwardLinks.length} 处`);
          }
          const webWords = plainText.match(/这一页|本页/g);
          if (webWords?.length) {
            errors.push(`整本手册正文仍残留网页措辞（这一页/本页）：${webWords.length} 处`);
          }
        }
        if (!settingsXmlBytes || !strFromU8(settingsXmlBytes).includes('updateFields')) {
          errors.push('word/settings.xml 未启用 updateFields 自动更新目录页码');
        }
      } catch (err) {
        errors.push(`解析整本手册 OOXML 失败：${err.message}`);
      }
    }
  }

  if ((manifest.parts || 0) < 5) errors.push(`整本手册篇数异常偏少：${manifest.parts}`);
  if ((manifest.chapters || 0) < 55) errors.push(`整本手册章节数异常偏少：${manifest.chapters}`);
  if ((manifest.mermaids || 0) < 5) errors.push(`整本手册嵌入的 Mermaid 流程图数量异常偏少：${manifest.mermaids}`);
  if ((manifest.images || 0) < 15) errors.push(`整本手册嵌入的截图数量异常偏少：${manifest.images}`);
  if ((manifest.internalLinks || 0) < 30) errors.push(`整本手册站内跨章链接数量异常偏少：${manifest.internalLinks}`);

  for (const video of manifest.videos || []) {
    const videoPath = join(DIST, video.src);
    if (!existsSync(videoPath)) errors.push(`整本手册清单引用的视频不存在：${videoPath}`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('构建产物校验通过（含整本手册 Word 导出、语法/措辞校验与离线视频清单）');
