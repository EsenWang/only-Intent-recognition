import { useEffect, useRef, useState } from 'react';
import './solution-report.css';

const colors = ['#287d65', '#5079b2', '#bb8240', '#9265ad', '#ba5868'];
type BarChart = { title: string; labels: string[]; series: { name: string; values: (number | null)[] }[] };

export function parseBarChart(text: string): BarChart | null {
  try {
    const option = JSON.parse(text);
    if (option.xAxis?.type !== 'category' || option.yAxis?.type !== 'value' || !Array.isArray(option.xAxis.data) || !option.xAxis.data.length || !Array.isArray(option.series) || !option.series.length) return null;
    const labels = option.xAxis.data;
    if (!labels.every((label: unknown) => typeof label === 'string' || typeof label === 'number')) return null;
    const series = [];
    for (const item of option.series) {
      if (item.type !== 'bar' || item.stack || !Array.isArray(item.data) || item.data.length !== labels.length) return null;
      const values: (number | null)[] = [];
      for (const entry of item.data) {
        const value = entry !== null && typeof entry === 'object' ? entry.value : entry;
        if (value === null || value === '-') values.push(null);
        else if (typeof value === 'number' && Number.isFinite(value)) values.push(value);
        else return null;
      }
      series.push({ name: typeof item.name === 'string' ? item.name : `数值 ${series.length + 1}`, values });
    }
    return { title: typeof option.title?.text === 'string' ? option.title.text : '查询结果柱状图', labels: labels.map(String), series };
  } catch { return null; }
}

type LineChart = { title: string; labels: string[]; series: { name: string; values: (number | null)[] }[]; time: boolean; min?: number; max?: number };

export function parseLineChart(text: string): LineChart | null {
  try {
    const option = JSON.parse(text);
    if (option.xAxis?.type !== 'category' || !Array.isArray(option.xAxis.data) || !option.xAxis.data.length) return null;
    if (!Array.isArray(option.series) || !option.series.length) return null;
    const labels = option.xAxis.data;
    if (!labels.every((label: unknown) => typeof label === 'string' || typeof label === 'number')) return null;
    let time = false;
    const series = [];
    for (const item of option.series) {
      if (item.type !== 'line' || !Array.isArray(item.data) || item.data.length !== labels.length) return null;
      const values: (number | null)[] = [];
      for (const entry of item.data) {
        const raw = entry !== null && typeof entry === 'object' ? entry.value : entry;
        if (raw === null || raw === '-') { values.push(null); continue; }
        if (typeof raw === 'number' && Number.isFinite(raw)) { values.push(raw); continue; }
        if (typeof raw === 'string') {
          const ms = Date.parse(raw);
          if (!Number.isNaN(ms)) { time = true; values.push(ms); continue; }
        }
        return null;
      }
      series.push({ name: typeof item.name === 'string' ? item.name : `数值 ${series.length + 1}`, values });
    }
    const bound = (value: unknown) => {
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (typeof value === 'string') { const ms = Date.parse(value); if (!Number.isNaN(ms)) { time = true; return ms; } }
      return undefined;
    };
    const min = bound(option.yAxis?.min), max = bound(option.yAxis?.max);
    return {
      title: typeof option.title?.text === 'string' ? option.title.text : '查询结果折线图',
      labels: labels.map(String), series, time, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}),
    };
  } catch { return null; }
}

function NativeLineChart({ chart }: { chart: LineChart }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(360);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => {
      const width = Math.floor(entries[0].contentRect.width);
      if (width > 0) setContainerWidth(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const values = chart.series.flatMap(series => series.values).filter((value): value is number => value !== null);
  const low = chart.min ?? Math.min(...values);
  const high = chart.max ?? Math.max(...values);
  const span = high - low || 1;
  const left = 96, right = 30, top = 30, bottom = 46;
  const width = Math.max(containerWidth, chart.labels.length * 72 + left + right);
  const height = 320, plotWidth = width - left - right, plotHeight = height - top - bottom;
  const y = (value: number) => top + (high - value) / span * plotHeight;
  const x = (index: number) => chart.labels.length === 1 ? left + plotWidth / 2 : left + index * (plotWidth / (chart.labels.length - 1));
  const format = (value: number) => chart.time ? new Date(value).toISOString().slice(0, 10) : Number(value.toFixed(2)).toLocaleString();
  return <figure className="native-report-chart">
    <figcaption>{chart.title}</figcaption>
    <div className="report-legend">{chart.series.map((series, index) => <span key={index}><i style={{ background: colors[index % colors.length] }}/>{series.name}</span>)}</div>
    <div ref={viewport} className="report-scroll report-chart-viewport is-compact" tabIndex={0} role="region" aria-label={`${chart.title}，共 ${chart.labels.length} 项`}>
      <svg width={width} height={height} role="img" aria-label={`${chart.title}，${chart.labels.length} 项，详细数值见下方表格`}>
        <title>{chart.title}</title>
        {Array.from({ length: 5 }, (_, index) => {
          const value = low + span * index / 4;
          return <g key={index}><line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke="#e2e9e4"/><text x={left - 10} y={y(value) + 4} textAnchor="end" fontSize={11} fill="#586c62">{format(value)}</text></g>;
        })}
        {chart.series.map((series, seriesIndex) => {
          const points = series.values.map((value, index) => value === null ? null : `${x(index)},${y(value)}`).filter(Boolean).join(' ');
          return <g key={seriesIndex}>
            {series.values.length > 1 && <polyline points={points} fill="none" stroke={colors[seriesIndex % colors.length]} strokeWidth={2}/>}
            {series.values.map((value, index) => value === null ? null : <g key={index}>
              <circle cx={x(index)} cy={y(value)} r={5} fill={colors[seriesIndex % colors.length]}><title>{`${chart.labels[index]} · ${series.name}：${format(value)}`}</title></circle>
              <text x={x(index)} y={y(value) - 12} textAnchor="middle" fontSize={11} fill="#354b43">{format(value)}</text>
            </g>)}
          </g>;
        })}
        {chart.labels.map((label, index) => <text key={index} x={x(index)} y={height - 18} textAnchor="middle" fontSize={12} fill="#354b43">{label}</text>)}
      </svg>
    </div>
    <details className="report-chart-data"><summary>查看图表明细（{chart.labels.length} 项）</summary><div className="report-scroll" tabIndex={0} role="region" aria-label="图表明细"><table><caption>{chart.title} · 数值明细</caption><thead><tr><th scope="col">项目</th>{chart.series.map((series, index) => <th scope="col" key={index}>{series.name}</th>)}</tr></thead><tbody>{chart.labels.map((label, index) => <tr key={index}><th scope="row">{label}</th>{chart.series.map((series, seriesIndex) => <td key={seriesIndex}>{series.values[index] === null || series.values[index] === undefined ? '空值' : format(series.values[index]!)}</td>)}</tr>)}</tbody></table></div></details>
  </figure>;
}

function NativeBarChart({ chart }: { chart: BarChart }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(320);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => {
      const width = Math.floor(entries[0].contentRect.width);
      if (width > 0) setContainerWidth(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const compact = chart.labels.length <= 6;
  const values = chart.series.flatMap(series => series.values).filter((value): value is number => value !== null);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values) || (low === 0 ? 1 : 0);
  const range = high - low || 1;
  const groupWidth = Math.max(66, chart.series.length * 20 + 18);
  const width = compact ? containerWidth : Math.max(containerWidth, chart.labels.length * groupWidth + 90);
  const plotWidth = width - 90, plotHeight = 210;
  const maxLabelChars = Math.max(2, Math.min(6, Math.floor((plotWidth / chart.labels.length - 12) / 12)));
  const wrappedLabels = chart.labels.map(label => {
    const chars = Array.from(label);
    const lineLength = Math.max(1, Math.ceil(chars.length / Math.max(1, Math.ceil(chars.length / maxLabelChars))));
    return Array.from({ length: Math.ceil(chars.length / lineLength) }, (_, index) => chars.slice(index * lineLength, (index + 1) * lineLength).join(''));
  });
  const height = compact ? Math.max(305, 280 + Math.max(...wrappedLabels.map(lines => lines.length)) * 17) : 355;
  const y = (value: number) => 30 + (high - value) / range * plotHeight;
  const baseline = y(0), barWidth = Math.max(3, Math.min(compact ? 42 : 28, (plotWidth / chart.labels.length - 12) / chart.series.length));
  return <figure className="native-report-chart">
    <figcaption>{chart.title}</figcaption>
    <div className="report-legend">{chart.series.map((series, index) => <span key={index}><i style={{ background: colors[index % colors.length] }}/>{series.name}</span>)}</div>
    {!compact && <p className="report-chart-hint">共 {chart.labels.length} 项，左右滚动查看全部分类；下方可展开完整明细。</p>}
    <div ref={viewport} className={`report-scroll report-chart-viewport${compact ? ' is-compact' : ''}`} tabIndex={0} role="region" aria-label={`${chart.title}${compact ? '，全部分类' : '，可横向滚动'}`}>
      <svg width={width} height={height} role="img" aria-label={`${chart.title}，${chart.labels.length} 项，详细数值见下方表格`}>
        <title>{chart.title}</title>
        {Array.from({ length: 5 }, (_, index) => {
          const value = low + range * index / 4;
          return <g key={index}><line x1={65} x2={width - 25} y1={y(value)} y2={y(value)} stroke="#e2e9e4"/><text x={57} y={y(value) + 4} textAnchor="end" fontSize={11} fill="#586c62">{Number(value.toFixed(2)).toLocaleString()}</text></g>;
        })}
        <line x1={65} x2={width - 25} y1={baseline} y2={baseline} stroke="#82988b"/>
        {chart.labels.map((label, index) => {
          const center = 65 + (index + 0.5) * plotWidth / chart.labels.length;
          return <g key={index}>
            {chart.series.map((series, seriesIndex) => {
              const value = series.values[index];
              if (value === null) return null;
              const x = center + (seriesIndex - chart.series.length / 2) * barWidth;
              return <g key={seriesIndex}><rect x={x} y={Math.min(y(value), baseline)} width={barWidth - 2} height={Math.abs(y(value) - baseline)} fill={colors[seriesIndex % colors.length]}><title>{`${label} · ${series.name}：${value}`}</title></rect>{(value !== 0 || chart.series.length === 1) && <text x={x + (barWidth - 2) / 2} y={value < 0 ? y(value) + 15 : y(value) - 8} textAnchor="middle" fontSize={11} fill="#354b43">{value.toLocaleString()}</text>}</g>;
            })}
            {compact ? <text x={center} y={270} textAnchor="middle" fontSize={12} fill="#354b43">{wrappedLabels[index].map((line, lineIndex) => <tspan key={lineIndex} x={center} dy={lineIndex === 0 ? 0 : 17}>{line}</tspan>)}</text> : <text transform={`translate(${center},260) rotate(45)`} fontSize={11} fill="#354b43">{label}</text>}
          </g>;
        })}
      </svg>
    </div>
    <details className="report-chart-data"><summary>查看图表明细（{chart.labels.length} 项）</summary><div className="report-scroll" tabIndex={0} role="region" aria-label="图表明细"><table><caption>{chart.title} · 数值明细</caption><thead><tr><th scope="col">项目</th>{chart.series.map((series, index) => <th scope="col" key={index}>{series.name}</th>)}</tr></thead><tbody>{chart.labels.map((label, index) => <tr key={index}><th scope="row">{label}</th>{chart.series.map((series, seriesIndex) => <td key={seriesIndex}>{series.values[index] ?? '空值'}</td>)}</tr>)}</tbody></table></div></details>
  </figure>;
}

const inline = (text: string): React.ReactNode[] => text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((part, index) => {
  if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
  if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
  return part;
});

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
const isSeparator = (line: string | undefined) => !!line && /^\s*\|?\s*:?-{3,}/.test(line);
const isTableStart = (lines: string[], index: number) => lines[index]?.trim().startsWith('|') === true && isSeparator(lines[index + 1]);
const isBlockStart = (lines: string[], index: number) => {
  const line = lines[index] ?? '';
  if (!line.trim()) return true;
  if (isTableStart(lines, index)) return true;
  if (/^#{1,6}\s+/.test(line)) return true;
  if (/^\s*[-*+]\s+/.test(line)) return true;
  if (/^\s*\d+[.)]\s+/.test(line)) return true;
  if (/^\s*>\s?/.test(line)) return true;
  return /^\s*(---|\*\*\*)\s*$/.test(line);
};

function ReportText({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index++; continue; }

    if (isTableStart(lines, index)) {
      const headers = cells(line);
      const separator = cells(lines[index + 1]);
      if (separator.length === headers.length && separator.every(cell => /^:?-{3,}:?$/.test(cell))) {
        const rows: string[][] = [];
        let end = index + 2;
        while (end < lines.length && lines[end].trim().startsWith('|') && cells(lines[end]).length === headers.length) rows.push(cells(lines[end++]));
        blocks.push(<div className="report-scroll" key={`table-${index}`} tabIndex={0} role="region" aria-label="报告明细表"><table><thead><tr>{headers.map((cell, i) => <th scope="col" key={i}>{cell}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>);
        index = end;
        continue;
      }
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = Math.min(4, heading[1].length + 1);
      const Tag = (`h${level}`) as 'h2' | 'h3' | 'h4';
      blocks.push(<Tag key={`h-${index}`}>{inline(heading[2])}</Tag>);
      index++;
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index])) items.push(lines[index++].replace(/^\s*[-*+]\s+/, ''));
      blocks.push(<ul key={`ul-${index}`}>{items.map((item, i) => <li key={i}>{inline(item)}</li>)}</ul>);
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) items.push(lines[index++].replace(/^\s*\d+[.)]\s+/, ''));
      blocks.push(<ol key={`ol-${index}`}>{items.map((item, i) => <li key={i}>{inline(item)}</li>)}</ol>);
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) quoted.push(lines[index++].replace(/^\s*>\s?/, ''));
      blocks.push(<blockquote key={`quote-${index}`}>{inline(quoted.join(' '))}</blockquote>);
      continue;
    }

    if (/^\s*(---|\*\*\*)\s*$/.test(line)) { blocks.push(<hr key={`hr-${index}`} />); index++; continue; }

    const paragraph: string[] = [];
    while (index < lines.length && !isBlockStart(lines, index)) paragraph.push(lines[index++]);
    blocks.push(<p key={`p-${index}`}>{paragraph.map((text, i) => i === 0 ? <span key={i}>{inline(text)}</span> : <span key={i}><br />{inline(text)}</span>)}</p>);
  }
  return <>{blocks}</>;
}

export function SolutionReport({ answer }: { answer: string }) {
  const blocks = [];
  const fences = /```([^\n]*)\n([\s\S]*?)```/g;
  let start = 0;
  for (const match of answer.matchAll(fences)) {
    if (match.index! > start) blocks.push(<ReportText key={`text-${start}`} text={answer.slice(start, match.index)}/>);
    const isEcharts = match[1].trim() === 'echarts';
    const bar = isEcharts ? parseBarChart(match[2]) : null;
    const line = !bar && isEcharts ? parseLineChart(match[2]) : null;
    blocks.push(bar ? <NativeBarChart key={match.index} chart={bar}/> : line ? <NativeLineChart key={match.index} chart={line}/> : <pre className="report-code" key={match.index}>{match[0]}</pre>);
    start = match.index! + match[0].length;
  }
  if (start < answer.length) blocks.push(<ReportText key={`text-${start}`} text={answer.slice(start)}/>);
  return <div className="solution-report">{blocks}</div>;
}
