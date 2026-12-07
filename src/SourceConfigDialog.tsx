import { flushServerStorage } from './server-storage';
import { useState } from 'react';
import { CreationDialog } from './CreationDialogs';
import type { Source } from './demoStore';

const databaseTypes = [
  { value: 'MySQL', label: 'mysql', port: '3306' },
  { value: 'PostgreSQL', label: 'postgresql', port: '5432' },
  { value: 'SQL Server', label: 'sqlserver', port: '1433' },
];

export function SourceConfigDialog({ source, onClose, onSave }: { source?: Source; onClose: () => void; onSave: (values: Record<string, string>) => void }) {
  const [draft, setDraft] = useState({ name: source?.name ?? '', type: source?.type ?? 'MySQL', host: source?.host ?? '', port: source?.port ?? '3306', database: source?.database ?? '', jdbc: source?.jdbc ?? '', username: source?.username ?? '', description: source?.description ?? '' });
  // Password is only a form value in this Demo; it is not included in the saved configuration.
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  function change(key: keyof typeof draft, value: string) { setDraft(previous => ({ ...previous, [key]: value })); setError(''); }
  return <CreationDialog title={source ? '编辑数据源' : '添加数据源'} className="source-config-dialog" onClose={onClose}>
    <form onSubmit={async event => {
      event.preventDefault();
      try {
        const values = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()]));
        if (!values.name || !values.host || !values.database || !values.username) throw new Error('请填写必填项');
        if (!values.jdbc) values.jdbc = values.type === 'SQL Server'
          ? `jdbc:sqlserver://${values.host}:${values.port};databaseName=${values.database}`
          : `jdbc:${values.type === 'PostgreSQL' ? 'postgresql' : 'mysql'}://${values.host}:${values.port}/${values.database}`;
        onSave(values);
        await flushServerStorage();
        onClose();
      } catch (error) { setError(error instanceof Error ? error.message : '请检查填写内容'); }
    }}>
      <div className="creation-fields source-config-fields">
        <div className="source-field-row"><label>数据源名称 <span className="required-mark">*</span><input aria-label="数据源名称" required maxLength={300} placeholder="请输入名称" value={draft.name} onChange={event => change('name', event.target.value)}/></label>
          <label>数据库类型 <span className="required-mark">*</span><select aria-label="数据库类型" required value={draft.type} onChange={event => {
            const type = event.target.value;
            setDraft(previous => ({ ...previous, type, port: databaseTypes.some(t => t.port === previous.port) ? databaseTypes.find(t => t.value === type)!.port : previous.port }));
            setError('');
          }}>{!databaseTypes.some(t => t.value === draft.type) && <option value={draft.type}>{draft.type}</option>}{databaseTypes.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label></div>
        <div className="source-field-row source-host-row"><label>主机地址 <span className="required-mark">*</span><input aria-label="主机地址" required maxLength={300} placeholder="localhost 或 IP 地址" value={draft.host} onChange={event => change('host', event.target.value)}/></label>
          <label>端口号 <span className="required-mark">*</span><input aria-label="端口号" type="number" required min={1} max={65535} value={draft.port} onChange={event => change('port', event.target.value)}/></label></div>
        <label>数据库名 <span className="required-mark">*</span><input aria-label="数据库名" required maxLength={300} placeholder="Database Name" value={draft.database} onChange={event => change('database', event.target.value)}/></label>
        <label>JDBC 连接地址 (可选)<input aria-label="JDBC 连接地址（可选）" maxLength={2000} placeholder="若不填则自动生成" value={draft.jdbc} onChange={event => change('jdbc', event.target.value)}/></label>
        <div className="source-field-row"><label>用户名 <span className="required-mark">*</span><input aria-label="用户名" required maxLength={300} placeholder="Username" autoComplete="off" value={draft.username} onChange={event => change('username', event.target.value)}/></label>
          <label>密码 {!source && <span className="required-mark">*</span>}<input aria-label="密码" type="password" required={!source} placeholder="Password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)}/></label></div>
        <label>描述信息<textarea aria-label="描述信息" rows={3} maxLength={4000} placeholder="可选描述" value={draft.description} onChange={event => change('description', event.target.value)}/></label>
        {error && <p role="alert" className="error-text">{error}</p>}
      </div>
      <div className="creation-dialog-footer"><button type="button" className="secondary-button" onClick={onClose}>取消</button><button className="primary-button" type="submit">保存</button></div>
    </form>
  </CreationDialog>;
}
