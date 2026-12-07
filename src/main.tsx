import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { connectServerStorage } from './server-storage';
import { installBrowserCryptoFallback } from './ids';
import './styles.css';
import './conversations.css';
import './creation.css';
import './access.css';
import './test-workspace.css';

// http://域名 不是安全上下文，crypto.subtle / randomUUID 缺失会让会话写入直接报错。
installBrowserCryptoFallback();

/**
 * 渲染期异常必须落在页面上。之前 ids 补丁自调用抛 RangeError，React 卸载整棵树后只剩一片白，
 * 用户看不到任何线索，只能靠反复刷新碰运气。
 */
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[render-error]', error); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <div style={{ maxWidth: 720, margin: '16vh auto', padding: '0 24px', fontFamily: 'system-ui, sans-serif', color: '#1f2328', lineHeight: 1.7 }}>
      <h1 style={{ fontSize: 20, margin: '0 0 12px' }}>页面加载出错</h1>
      <p style={{ margin: '0 0 8px', color: '#4b5563' }}>这次异常没有写入任何会话数据，刷新后可以继续使用。</p>
      <pre style={{ background: '#f4f5f7', border: '1px solid #e3e5e8', borderRadius: 8, padding: 12, overflow: 'auto', fontSize: 12 }}>{error.name}: {error.message}</pre>
      <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
        <button onClick={() => location.reload()} style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #d0d4d9', background: '#fff', cursor: 'pointer' }}>重新加载</button>
        <button onClick={() => { try { Object.keys(localStorage).filter(key => key.startsWith('intent-studio-') && !/auth|account|preset|seed|applied/.test(key)).forEach(key => localStorage.removeItem(key)); } catch { /* 忽略 */ } location.reload(); }} style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #d0d4d9', background: '#fff', cursor: 'pointer' }}>清空本地缓存并重新加载</button>
      </div>
      <p style={{ marginTop: 12, fontSize: 12, color: '#6b7280' }}>会话正文存放在服务端 SQLite，清空本地缓存只会丢弃浏览器里的摘要副本。</p>
    </div>;
  }
}

const container = document.getElementById('root')!;
const root = createRoot(container);
const render = () => root.render(<React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>);

connectServerStorage().then(render).catch(error => {
  // 登录开启时首屏拿不到配置是正常的：先渲染登录页，登录成功后页面会重连。
  if ((error as { code?: string }).code === 'unauthorized') { render(); return; }
  container.textContent = error instanceof Error ? error.message : String(error);
});
