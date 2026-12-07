import { createContext, useContext, useEffect, useState, useRef, type ReactNode } from 'react';
import { demoStorageKey, restoreDemoStore, type DemoStore } from './demoStore';
import './integration.css';
import { saveServerSetting } from './server-storage';
import { normalizeResourceReferences } from './demoStore';

const DemoContext = createContext<{ companyId: string; store: DemoStore; update: (transform: (store: DemoStore) => DemoStore, message?: string) => void } | null>(null);
export function DemoProvider({ companyId, children }: { companyId: string; children: ReactNode }) {
  const [store, setStore] = useState(() => { try { return restoreDemoStore(localStorage.getItem(demoStorageKey(companyId)), companyId); } catch { return restoreDemoStore(null, companyId); } });
  const current=useRef(store);
  const generation=useRef(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { void saveServerSetting(demoStorageKey(companyId),JSON.stringify(current.current)).catch(e=>setError(e.message)); }, [companyId]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 3500); return () => clearTimeout(timer); }, [notice]);
  return <DemoContext.Provider value={{ companyId, store, update: (transform, message = '配置已保存') => { const previous=current.current; const next=normalizeResourceReferences(transform(previous)); const id=++generation.current; current.current=next;setStore(next);setNotice('正在保存…');setError(''); void saveServerSetting(demoStorageKey(companyId),JSON.stringify(next)).then(()=>{if(id===generation.current)setNotice(message);}).catch(e=>{if(id===generation.current){current.current=previous;setStore(previous);setNotice('');setError(e.message);}}); } }}>{children}{(error || notice) && <div className={`integration-toast ${error ? 'error' : ''}`} role="status">{error || notice}</div>}</DemoContext.Provider>;
}
export function useDemo() { const value = useContext(DemoContext); if (!value) throw new Error('缺少工作台配置'); return value; }
