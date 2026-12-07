import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
const { parseBarChart, parseLineChart, SolutionReport } = await server.ssrLoadModule('/src/SolutionReport.tsx');
await server.close();

const option = { title: { text: '缺陷数量' }, xAxis: { type: 'category', data: ['前划', '杂质', '缺失'] }, yAxis: { type: 'value' }, series: [{ name: '明细', type: 'bar', data: [671, 3397, null] }] };
const report = chart => renderToStaticMarkup(createElement(SolutionReport, { answer: `报告正文\n\n\`\`\`echarts\n${JSON.stringify(chart)}\n\`\`\`\n\n| 项目 | 数量 |\n| --- | ---: |\n| 前划 | 671 |` }));

test('native report renders actual bar values and accessible tables without treating null as zero', () => {
  assert.deepEqual(parseBarChart(JSON.stringify(option)).series[0].values, [671, 3397, null]);
  const html = report(option);
  assert.match(html, /<svg/);
  assert.equal((html.match(/<rect /g) ?? []).length, 2);
  assert.match(html, /前划 · 明细：671/);
  assert.match(html, /杂质 · 明细：3397/);
  assert.match(html, /空值/);
  assert.equal((html.match(/<table>/g) ?? []).length, 2);
  assert.doesNotMatch(html, /```echarts/);
});

test('invalid or unsupported charts keep source text and never execute markup', () => {
  assert.equal(parseBarChart('not json'), null);
  for (const data of [[1], [1, 2, '3'], [1, 2, {}]]) {
    assert.equal(parseBarChart(JSON.stringify({ ...option, series: [{ type: 'bar', data }] })), null);
  }
  const unsupported = { ...option, series: [{ type: 'pie', data: [1, 2, 3] }] };
  assert.match(report(unsupported), /```echarts/);
  const html = renderToStaticMarkup(createElement(SolutionReport, { answer: '<script>alert(1)</script>\n<iframe src="x"></iframe>' }));
  assert.doesNotMatch(html, /<script|<iframe/);
  assert.match(html, /&lt;script&gt;/);
});

test('negative and all-zero bar values produce finite SVG geometry', () => {
  for (const data of [[0, 0, 0], [-3, 2, null], [-3, -2, -1]]) {
    const html = report({ ...option, series: [{ type: 'bar', data }] });
    assert.doesNotMatch(html, /NaN|Infinity/);
    assert.match(html, /<svg/);
  }
});

test('small charts fit their container and large charts keep every category with a scroll hint', () => {
  const compact = report(option);
  assert.match(compact, /report-chart-viewport is-compact/);
  assert.doesNotMatch(compact, /width="620"|report-chart-hint/);
  assert.match(compact, />3,397<\/text>/);
  const labels = Array.from({ length: 45 }, (_, index) => `缺陷${index + 1}`);
  const large = report({ ...option, xAxis: { type: 'category', data: labels }, series: [{ type: 'bar', data: labels.map((_, index) => index + 1) }] });
  assert.match(large, /共 45 项，左右滚动查看全部分类/);
  assert.equal((large.match(/<rect /g) ?? []).length, 45);
  assert.match(large, /缺陷45/);
});

const dateRangeOption = {
  title: { text: '批次检验日期范围', left: 'center' },
  tooltip: { trigger: 'axis' },
  xAxis: { type: 'category', data: ['批次4'] },
  yAxis: { type: 'value', name: '日期', min: '2026-05-25', max: '2026-06-30' },
  series: [
    { name: '开始日期', type: 'line', data: ['2026-06-01'], symbolSize: 10, label: { show: true, position: 'bottom' } },
    { name: '结束日期', type: 'line', data: ['2026-06-22'], symbolSize: 10, label: { show: true, position: 'top' } },
  ],
};

test('日期折线图渲染为原生 SVG 而不是代码块', () => {
  const parsed = parseLineChart(JSON.stringify(dateRangeOption));
  assert.equal(parsed.time, true);
  assert.equal(parsed.series.length, 2);
  assert.equal(parsed.series[0].values.length, 1);
  assert.equal(new Date(parsed.series[0].values[0]).toISOString().slice(0, 10), '2026-06-01');
  assert.equal(new Date(parsed.series[1].values[0]).toISOString().slice(0, 10), '2026-06-22');
  const html = report(dateRangeOption);
  assert.match(html, /<svg/);
  assert.doesNotMatch(html, /```echarts/);
  assert.match(html, /2026-06-01/);
  assert.match(html, /2026-06-22/);
  assert.match(html, /批次检验日期范围/);
});

test('折线图拒绝不支持的形状', () => {
  assert.equal(parseLineChart('not json'), null);
  assert.equal(parseLineChart(JSON.stringify({ ...dateRangeOption, series: [{ type: 'line', data: ['not-a-date'] }] })), null);
  assert.equal(parseLineChart(JSON.stringify({ ...dateRangeOption, series: [{ type: 'line', data: [] }] })), null);
});

test('报告文本渲染标题、加粗、列表、引用与行内代码', () => {
  const html = renderToStaticMarkup(createElement(SolutionReport, { answer: '## 批次日期范围\n\n下图展示**起止日期**跨度。\n\n- 开始 `2026-06-01`\n- 结束 2026-06-22\n\n> 仅包含已入库批次。' }));
  assert.match(html, /<h3>批次日期范围<\/h3>/);
  assert.match(html, /<strong>起止日期<\/strong>/);
  assert.match(html, /<ul><li>开始 <code>2026-06-01<\/code><\/li>/);
  assert.match(html, /<blockquote>仅包含已入库批次。<\/blockquote>/);
  assert.doesNotMatch(html, /## 批次日期范围/);
});
