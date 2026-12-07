import { flushServerStorage } from './server-storage';
import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { CreationDialog } from './CreationDialogs';
import type { Model } from './demoStore';

const providers = [
  { value: 'deepseek', label: 'DeepSeek', endpoint: 'https://api.deepseek.com' },
  { value: 'qwen', label: 'Qwen', endpoint: 'https://dashscope.aliyuncs.com/compatible-mode' },
  { value: 'openai', label: 'OpenAI', endpoint: 'https://api.openai.com' },
  { value: 'siliconflow', label: 'Siliconflow', endpoint: 'https://api.siliconflow.cn' },
  { value: 'custom', label: 'Custom Provider', endpoint: '' },
];

export function ModelConfigDialog({ model, kind, onClose, onSave }: {
  model?: Model;
  kind: 'chat' | 'embedding';
  onClose: () => void;
  onSave: (model: Model) => void;
}) {
  const [draft, setDraft] = useState<Model>({
    ...model,
    id: model?.id ?? crypto.randomUUID(),
    name: model?.name ?? '',
    provider: model?.provider.toLowerCase() ?? 'deepseek',
    endpoint: model?.endpoint ?? providers[0].endpoint,
    temperature: model?.temperature ?? 0,
    maxTokens: model?.maxTokens ?? 8000,
    kind,
    isDefault: model?.isDefault ?? false,
    protocol: model?.protocol ?? 'CHAT_COMPLETIONS',
    thinkingEnabled: model?.thinkingEnabled ?? false,
    reasoningEffort: model?.reasoningEffort ?? 'high',
    completionsPath: model?.completionsPath ?? '',
    embeddingsPath: model?.embeddingsPath ?? '',
  });
  // The Demo renders the credential field without storing credentials or calling services.
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState('');
  function change<K extends keyof Model>(key: K, value: Model[K]) {
    setDraft(previous => ({ ...previous, [key]: value }));
    setError('');
  }
  const responses = draft.protocol === 'RESPONSES';
  return <CreationDialog title={model ? '编辑模型配置' : '新增模型配置'} className="model-config-dialog" onClose={onClose}>
    <form onSubmit={async event => {
      event.preventDefault();
      try {
        onSave({ ...draft, name: draft.name.trim(), endpoint: draft.endpoint.trim(), completionsPath: draft.completionsPath?.trim(), embeddingsPath: draft.embeddingsPath?.trim() });
        await flushServerStorage();
        onClose();
      } catch (error) { setError(error instanceof Error ? error.message : '请检查填写内容'); }
    }}>
      <div className="creation-fields model-config-fields">
        <label>模型供应商<select aria-label="模型供应商" required value={draft.provider} onChange={event => {
          const provider = event.target.value;
          setDraft(previous => ({ ...previous, provider, endpoint: providers.find(p => p.value === provider)?.endpoint ?? '' }));
          setError('');
        }}>{!providers.some(p => p.value === draft.provider) && <option value={draft.provider}>{draft.provider}</option>}{providers.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
        <label>模型名称<input aria-label="模型名称" required maxLength={300} placeholder="例如: gpt-4o 或 deepseek-chat" value={draft.name} onChange={event => change('name', event.target.value)}/></label>
        <label htmlFor="model-api-key">API 密钥 (API Key)<div className="model-api-key"><input id="model-api-key" aria-label="API 密钥 (API Key)" type={showKey ? 'text' : 'password'} autoComplete="off" placeholder="sk-..." value={apiKey} onChange={event => setApiKey(event.target.value)}/><button type="button" aria-label={showKey ? '隐藏 API 密钥' : '显示 API 密钥'} aria-pressed={showKey} onClick={() => setShowKey(value => !value)}>{showKey ? <EyeOff size={20}/> : <Eye size={20}/>}</button></div></label>
        <label>接口地址 (Base URL)<input aria-label="接口地址 (Base URL)" required placeholder="https://api.example.com/v1" value={draft.endpoint} onChange={event => change('endpoint', event.target.value)}/></label>
        {kind === 'chat' && <>
          <label>接口协议<select aria-label="接口协议" value={draft.protocol} onChange={event => change('protocol', event.target.value)}><option value="CHAT_COMPLETIONS">Chat Completions</option><option value="RESPONSES">Responses API</option></select></label>
          <div className="model-thinking-row"><div><span>默认启用深度思考</span><p>需模型服务支持 reasoning_effort 参数</p></div><button type="button" className={`toggle ${draft.thinkingEnabled ? 'on' : ''}`} role="switch" aria-label="默认启用深度思考" aria-checked={draft.thinkingEnabled} onClick={() => change('thinkingEnabled', !draft.thinkingEnabled)}><span/></button></div>
          {draft.thinkingEnabled && <div className="model-thinking-effort"><span>默认思考强度</span><div role="group" aria-label="默认思考强度">{[{ value: 'high', label: '高' }, { value: 'max', label: '最高' }].map(option => <button key={option.value} type="button" aria-pressed={draft.reasoningEffort === option.value} onClick={() => change('reasoningEffort', option.value)}>{option.label}</button>)}</div></div>}
          <label>{responses ? 'Responses 路径' : 'Completions 路径'}<input aria-label={responses ? 'Responses 路径' : 'Completions 路径'} placeholder={responses ? '默认 /v1/responses' : '默认 /v1/chat/completions'} value={draft.completionsPath} onChange={event => change('completionsPath', event.target.value)}/></label>
        </>}
        {kind === 'embedding' && <label>Embeddings 路径<input aria-label="Embeddings 路径" placeholder="默认 /v1/embeddings" value={draft.embeddingsPath} onChange={event => change('embeddingsPath', event.target.value)}/></label>}
        <div className="model-parameter-row"><label>温度系数: {draft.temperature}<input aria-label="温度系数" type="range" min={0} max={2} step={0.1} value={draft.temperature} onChange={event => change('temperature', Number(event.target.value))}/></label><label>最大 Token 数<input aria-label="最大 Token 数" type="number" min={100} max={1000000} required value={draft.maxTokens} onChange={event => change('maxTokens', Number(event.target.value))}/></label></div>
        {error && <p role="alert" className="error-text">{error}</p>}
      </div>
      <div className="creation-dialog-footer"><button type="button" className="secondary-button" onClick={onClose}>取消</button><button type="submit" className="primary-button">确认保存</button></div>
    </form>
  </CreationDialog>;
}
