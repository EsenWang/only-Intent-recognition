import type { RecognitionSettings } from './recognition';
import { IntentField, IntentFieldHeading } from './IntentEditorControls';

export function RecognitionSettingsFields({ settings, onChange }: { settings: RecognitionSettings; onChange: <K extends keyof RecognitionSettings>(key: K, value: RecognitionSettings[K]) => void }) {
  return <div className="recognition-settings-reference">
    <section className="recognition-settings-card">
      <div className="recognition-settings-card-title"><h2>判断标准</h2></div>
      <div className="recognition-settings-columns recognition-fixed-settings">
        <div className="recognition-sourced-value"><div><IntentFieldHeading label="识别模型" help="显示当前识别服务使用的方式。业务范围、判断政策和各类标准可以在本页调整。"/><small>来源：当前识别服务</small></div><strong>{settings.method === 'jev' ? `模型识别 · ${settings.mode === 'tiered' ? `分级 ${settings.tiers ?? 2} 层` : '直判'}` : '关键词演示'}</strong></div>
        <div className="recognition-sourced-value"><div><IntentFieldHeading label="判断目标" help="从所有启用类别中选出本次一个主意图。各类别标准在编辑意图中维护。"/><small>来源：当前任务范围</small></div><strong>每次选择一个主意图</strong></div>
      </div>
      <IntentField label="当前职位主要负责什么" help="写清此职位负责的服务域和责任范围，内容用于模型解释问题。个案事实在会话背景填写。"><textarea required maxLength={20000} rows={3} value={settings.scope} onChange={event => onChange('scope', event.target.value)}/></IntentField>
      <IntentField label="当前职位不覆盖什么" optional help="补充该职位明确不支持的业务范围。不要把某位用户的临时情况写成全局限制。"><textarea maxLength={20000} rows={2} value={settings.scopeLimit} onChange={event => onChange('scopeLimit', event.target.value)}/></IntentField>
      <IntentField label="判断政策" help="维护所有启用意图共同采用的分类原则。"><textarea required maxLength={80000} rows={10} value={settings.policy} onChange={event => onChange('policy', event.target.value)}/></IntentField>
    </section>
    <section className="recognition-settings-card">
      <div className="recognition-settings-card-title"><h2>新会话历史</h2></div>
      <div className="recognition-settings-columns">
        <IntentField label="新会话默认历史" help="新建会话默认使用全部历史、最近N条或无历史。这里只设默认值，不改已有会话。"><select value={settings.historyMode} onChange={event => onChange('historyMode', event.target.value as RecognitionSettings['historyMode'])}><option value="all">全部当前会话</option><option value="recent">最近 N 条消息</option><option value="none">无历史</option></select></IntentField>
        {(settings.historyMode === 'recent' || !Number.isInteger(settings.recentN) || settings.recentN < 1 || settings.recentN > 500) && <IntentField label="默认最近消息数" help="新会话选最近N条时默认取多少条完整历史消息。当前问题另行提供，不占此条数。"><input type="number" min={1} max={500} value={settings.recentN} onChange={event => onChange('recentN', Number(event.target.value))}/></IntentField>}
      </div>
      <p className="recognition-settings-muted">只作为新会话的默认值，已有会话保持自己的历史选择。</p>
    </section>
  </div>;
}
