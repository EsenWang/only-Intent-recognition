import { useState, type ReactNode } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';
import { useDemo } from './DemoContext';

export function ConfigHeader({ title, subtitle, children }: { title: string; subtitle: string; children?: ReactNode }) {
  const { update } = useDemo();
  return <header className="config-heading"><div><h1>{title}</h1><p>{subtitle}</p></div><div className="config-actions"><button className="secondary-button" onClick={() => update(s => s, '已刷新本地演示配置')}><RefreshCw size={14}/>刷新</button>{children}</div></header>;
}
export function Empty({ text }: { text: string }) { return <div className="config-empty"><BookOpen size={30}/><h3>{text}</h3></div>; }
export function Status({ active, children }: { active?: boolean; children: ReactNode }) { return <span className={`config-status ${active ? 'active' : ''}`}>{children}</span>; }
export function SearchInput({ label, value, onChange }: { label: string; value: string; onChange: (s: string) => void }) { return <label className="search-box config-search"><Search size={16}/><input aria-label={label} placeholder={label} value={value} onChange={e => onChange(e.target.value)}/></label>; }
export function usePaged<T>(items: T[]) {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const maxPage = Math.max(0, Math.ceil(items.length / size) - 1);
  const current = Math.min(page, maxPage);
  const pagination = <div className="config-pagination"><label>每页条数<select aria-label="每页条数" value={size} onChange={e => { setSize(Number(e.target.value)); setPage(0); }}>{[10, 25, 50].map(n => <option key={n}>{n}</option>)}</select></label><span>{items.length ? current * size + 1 : 0}–{Math.min((current + 1) * size, items.length)} / {items.length}</span><button aria-label="上一页" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft size={17}/></button><button aria-label="下一页" disabled={current === maxPage} onClick={() => setPage(current + 1)}><ChevronRight size={17}/></button></div>;
  return { rows: items.slice(current * size, (current + 1) * size), pagination };
}

