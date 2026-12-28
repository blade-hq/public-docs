import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const index = readFileSync('dist/index.html', 'utf8');
const pagefind = JSON.parse(readFileSync('dist/pagefind/pagefind-entry.json', 'utf8'));
const errors = [];

if (!/<html[^>]+lang="zh-CN"/.test(index)) errors.push('dist/index.html 的 lang 不是 zh-CN');
if (!Object.keys(pagefind.languages || {}).some((lang) => lang.startsWith('zh'))) errors.push('Pagefind 没有生成中文索引');
if (!readFileSync('dist/blog/rss.xml', 'utf8').includes('<rss')) errors.push('Blog RSS 未生成');
if (!readFileSync('dist/changelog/rss.xml', 'utf8').includes('<rss')) errors.push('Changelog RSS 未生成');

// Validate build-time Word export manifest & artifacts
const manifestPath = 'dist/exports/word/manifest.json';
if (!existsSync(manifestPath)) {
  errors.push('Word 导出清单 dist/exports/word/manifest.json 未生成');
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const slugs = Object.keys(manifest);
  if (slugs.length < 50) errors.push(`Word 导出页数异常偏少：${slugs.length}`);

  for (const slug of ['index', 'guide/chat', 'ops/architecture', 'whitepaper']) {
    const entry = manifest[slug];
    if (!entry) {
      errors.push(`Word 导出清单缺少关键页面：${slug}`);
      continue;
    }
    const docxPath = join('dist', entry.docx);
    if (!existsSync(docxPath)) {
      errors.push(`Word 导出文件缺失：${docxPath}`);
      continue;
    }
    const buf = readFileSync(docxPath);
    if (buf.length < 2000 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
      errors.push(`Word 导出文件不是有效 OOXML (.docx)：${docxPath}`);
    }
    for (const video of entry.videos || []) {
      const videoPath = join('dist', video.src);
      if (!existsSync(videoPath)) {
        errors.push(`Word 清单引用的视频不存在 (${slug})：${videoPath}`);
      }
    }
  }

  if ((manifest['ops/architecture']?.mermaids || 0) < 1) {
    errors.push('ops/architecture 的 Mermaid 流程图未嵌入到 Word 导出');
  }
  if ((manifest['whitepaper']?.mermaids || 0) < 3) {
    errors.push('whitepaper 的 3 张 Mermaid 流程图未全部嵌入到 Word 导出');
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('构建产物校验通过（含全站 Word 导出产物）');
