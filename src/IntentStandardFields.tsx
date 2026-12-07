import { useRef, type ReactNode, type RefObject } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import type { Role } from './data';
import type { RecognitionExample, RecognitionMessage, RecognitionStandard } from './recognition';
import { IntentField, IntentFieldHeading, IntentHelp, IntentToggle } from './IntentEditorControls';

const roles = { customer: '客户', assistant: '客服', human_agent: '人工客服', system: '系统' };

function HelpAction({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return <span className="intent-help-action">{children}<IntentHelp label={label} text={help}/></span>;
}

function FoldSection({ title, count, help, detailsRef, actions, children }: {
  title: string; count: number; help: string; detailsRef: RefObject<HTMLDetailsElement | null>; actions: ReactNode; children: ReactNode;
}) {
  return <section className="intent-fold"><details ref={detailsRef} onInvalidCapture={() => { if (detailsRef.current) detailsRef.current.open = true; }}>
    <summary aria-label={`展开或收起${title}`}><ChevronRight size={16} className="intent-fold-chevron"/><strong><IntentFieldHeading label={title} help={help}/></strong><span className="intent-fold-count">{count} 项</span></summary>
    <div className="intent-fold-body">{children}</div>
  </details><div className="intent-fold-actions">{actions}</div></section>;
}

function ExampleFields({ role, ownId, negative, value, onChange }: { role: Role; ownId: string; negative: boolean; value: RecognitionExample[]; onChange: (value: RecognitionExample[]) => void }) {
  const kind = negative ? '反例' : '正例';
  const details = useRef<HTMLDetailsElement>(null);
  const update = (index: number, patch: Partial<RecognitionExample>) => onChange(value.map((example, n) => n === index ? { ...example, ...patch } : example));
  return <FoldSection title={kind} count={value.length} help={negative ? '看起来相似、实际属于其他意图的问题。需要明确它应归入哪一类；开启“用于识别”时会作为对照标准。' : '属于本意图的典型用户问题。开启“用于识别”的例子会随标准提供给识别服务。'} detailsRef={details}
    actions={<HelpAction label={`添加${kind}`} help="增加一条分类示例。新增默认用于识别；需要填问题，反例还要选择其他意图。"><button type="button" className="secondary-button" onClick={() => { if (details.current) details.current.open = true; onChange([...value, { text_zh: '', background_zh: null, history_zh: [], criteria_example: true, ...(negative ? { expected_intent_id: '' } : {}) }]); }}><Plus size={14}/>添加{kind}</button></HelpAction>}>
    {value.map((example, n) => <div className="intent-example" key={n}>
      <div className="intent-row"><strong>{kind} {n + 1}</strong><HelpAction label={`移除${kind} ${n + 1}`} help="从当前表单移除这条示例及其背景和历史。"><button type="button" className="text-button" onClick={() => onChange(value.filter((_, k) => k !== n))}>移除示例 {n + 1}</button></HelpAction></div>
      <div className="intent-example-use"><IntentFieldHeading label={`${kind} ${n + 1} 用于识别`} help="开启时将本例的问题、可选背景和历史用于判断标准。关闭时仅保留备查；编辑内容不会自动打开开关。"/><IntentToggle label={`${kind} ${n + 1} 用于识别`} checked={example.criteria_example !== false} onChange={criteria_example => update(n, { criteria_example })}/></div>
      <IntentField label={`${kind} ${n + 1} 问题`} help="填写本例的当前用户问题。正例应属于本意图，反例应属于你选择的其他意图。"><textarea required rows={2} value={example.text_zh} onChange={event => update(n, { text_zh: event.target.value })}/></IntentField>
      <IntentField label={`${kind} ${n + 1} 背景`} optional help="补充理解这个问题所需的已知事实；问题或历史已交代清楚就留空。"><textarea rows={2} value={example.background_zh ?? ''} onChange={event => update(n, { background_zh: event.target.value || null })}/></IntentField>
      {negative && <IntentField label={`反例 ${n + 1} 应归入`} help="选择本例真正属于的其他意图。"><select required value={example.expected_intent_id ?? ''} onChange={event => update(n, { expected_intent_id: event.target.value })}><option value="">请选择其他意图</option>{role.candidates.filter(candidate => candidate.id !== ownId).map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select></IntentField>}
      {example.history_zh.map((message, k) => <div className="intent-example-history" key={k}>
        <div><IntentFieldHeading label={`${kind} ${n + 1} 历史 ${k + 1} 角色`} help="选择这条消息实际由谁说出。"/><select aria-label={`${kind} ${n + 1} 历史 ${k + 1} 角色`} value={message.role} onChange={event => update(n, { history_zh: example.history_zh.map((item, a) => a === k ? { ...item, role: event.target.value as RecognitionMessage['role'] } : item) })}>{Object.entries(roles).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div>
        <IntentField label={`${kind} ${n + 1} 历史 ${k + 1} 内容`} help="填写本例问题之前的一条必要消息，保留原文和顺序。"><textarea required rows={2} value={message.text} onChange={event => update(n, { history_zh: example.history_zh.map((item, a) => a === k ? { ...item, text: event.target.value } : item) })}/></IntentField>
        <HelpAction label={`移除${kind}历史 ${k + 1}`} help="移除此例中的一条历史消息，其余顺序保持。"><button type="button" className="text-button" onClick={() => update(n, { history_zh: example.history_zh.filter((_, a) => a !== k) })}>移除</button></HelpAction>
      </div>)}
      <HelpAction label="添加示例历史消息" help="增加一条发生在示例问题之前的消息，按顺序填写说话人和内容。"><button type="button" className="text-button" onClick={() => update(n, { history_zh: [...example.history_zh, { role: 'customer', text: '' }] })}>添加示例历史消息</button></HelpAction>
      {example.criteria_example === false && <p className="intent-muted">仅保留备查，不用于识别。</p>}
    </div>)}
  </FoldSection>;
}

export function StandardFields({ role, ownId, value, onChange, referenceLayout = false }: { role: Role; ownId: string; value: RecognitionStandard; onChange: (value: RecognitionStandard) => void; referenceLayout?: boolean }) {
  const details = useRef<HTMLDetailsElement>(null);
  // Display legacy neighbor references without changing their saved standard.
  const rows = value.confusable_intent_ids.map(intent_id => ({ intent_id, distinction: value.intent_contrasts?.find(row => row.intent_id === intent_id)?.distinction ?? '' }));
  const changeRows = (nextRows: typeof rows, includeContrasts = !!value.intent_contrasts) => onChange({ ...value, confusable_intent_ids: nextRows.map(row => row.intent_id), ...(includeContrasts ? { intent_contrasts: nextRows } : {}) });
  const update = (index: number, patch: Partial<typeof rows[number]>) => changeRows(rows.map((row, n) => n === index ? { ...row, ...patch } : row), !!value.intent_contrasts || patch.distinction !== undefined);
  return <div className="intent-standard">
    {([['include_when', '纳入条件'], ['exclude_when', '排除条件'], ['context_rules', referenceLayout ? '上下文取用' : '上下文规则']] as const).map(([key, title]) => <IntentField key={key} label={title} optional help={key === 'include_when' ? '定义不足以说明范围时，补哪些情况算这一类；没有额外条件可留空。' : key === 'exclude_when' ? '写容易混入、实际属于别类的情况。不要把未登录或缺编号当成意图排除条件。' : '写这一类特有的历史解释规则；只帮助理解已提供的资料。'}><textarea rows={3} maxLength={20000} value={value[key]} onChange={event => onChange({ ...value, [key]: event.target.value })}/></IntentField>)}
    <FoldSection title="临近意图区分" count={rows.length} help="选择容易混淆的其他意图，并填写具体区分。点击标题展开或收起，添加自动展开。" detailsRef={details}
      actions={<HelpAction label="添加临近意图" help="新增一项对照，选择一个其他意图，并填写具体区分。每个类别只添加一次。"><button type="button" className="secondary-button" onClick={() => { if (details.current) details.current.open = true; changeRows([...rows, { intent_id: '', distinction: '' }], true); }}><Plus size={14}/>添加临近意图</button></HelpAction>}>
      {!rows.length && <p className="intent-muted">尚未添加临近意图。</p>}
      {rows.map((row, n) => <div className="intent-example intent-contrast" key={n}>
        <div className="intent-row"><strong>临近意图 {n + 1}</strong><HelpAction label={`移除临近意图 ${n + 1}`} help="移除这项临近意图及其区分说明。"><button type="button" className="text-button" onClick={() => changeRows(rows.filter((_, k) => k !== n))}>移除临近意图 {n + 1}</button></HelpAction></div>
        <IntentField label={`临近意图 ${n + 1}`} help="选择与当前类容易混淆的另一个类别，不能选自己或重复选择。"><select required value={row.intent_id} onChange={event => update(n, { intent_id: event.target.value })}><option value="">请选择其他意图</option>{role.candidates.filter(candidate => candidate.id !== ownId && (candidate.id === row.intent_id || !rows.some((other, k) => k !== n && other.intent_id === candidate.id))).map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select></IntentField>
        <IntentField label={`具体区分 ${n + 1}`} help="写什么情况下选当前意图、什么情况下选对方意图。"><textarea required maxLength={20000} rows={3} value={row.distinction} placeholder="什么情况下选当前意图，什么情况下选对方意图？" onChange={event => update(n, { distinction: event.target.value })}/></IntentField>
      </div>)}
    </FoldSection>
    <ExampleFields role={role} ownId={ownId} negative={false} value={value.positive_examples} onChange={positive_examples => onChange({ ...value, positive_examples })}/>
    <ExampleFields role={role} ownId={ownId} negative value={value.negative_examples} onChange={negative_examples => onChange({ ...value, negative_examples })}/>
  </div>;
}
