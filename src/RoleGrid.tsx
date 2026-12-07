import { ArrowRight, ArrowUpRight, BriefcaseBusiness, Code2, FileText, Headphones, Network, ShoppingBag, Trash2, Users, Wallet } from 'lucide-react';
import type { Role } from './data';
import { CreateCard } from './CreationDialogs';

const iconMap = { headset: Headphones, recruiter: Users, sales: BriefcaseBusiness, commerce: ShoppingBag, technical: Code2, hr: Users, admin: FileText, finance: Wallet };

export function RoleIcon({ role, small = false }: { role: Role; small?: boolean }) {
  const Icon = iconMap[role.icon as keyof typeof iconMap];
  return <span className={`role-icon ${role.color} ${small ? 'small' : ''}`}><Icon size={small ? 19 : 25} strokeWidth={1.65} /></span>;
}

export function RoleGrid({ roles, templateLabel, qualityCompany, onSelect, onRemove, onCreate }: {
  roles: Role[];
  templateLabel: string;
  qualityCompany: boolean;
  onSelect: (role: Role) => void;
  onRemove: (roleId: string) => void;
  onCreate: () => void;
}) {
  return (
    <div className="role-grid">
      {roles.map(r => (
        <article className={`role-card ${r.id === 'support' ? 'featured' : ''}`} key={r.id}>
          <button className="role-card-open" aria-label={`查看${r.name}${templateLabel}`} onClick={() => onSelect(r)}>
            <div className="role-card-top"><RoleIcon role={r} /><span className="role-category">{r.category}</span></div>
            <div className="role-card-title"><h3>{r.name}</h3><ArrowUpRight size={19} /></div>
            <div>{r.description && <p className="quality-template-description">{r.description}</p>}</div>
            <div className="scenario-tags">{r.scenarios.map(s => <span key={s}>{s}</span>)}</div>
            <div className="role-card-footer"><span><Network size={14} />{r.candidates.length} 个意图选择</span><span>查看{templateLabel}<ArrowRight size={14} /></span></div>
          </button>
          <button className="role-delete" aria-label={`删除${r.name}职位意图`} title="删除职位意图" onClick={() => onRemove(r.id)}><Trash2 size={14} /></button>
        </article>
      ))}
      <CreateCard label={`创建${templateLabel}`} description={qualityCompany ? '添加质检主题及其查询意图' : '添加一个职位及其意图选择'} onClick={onCreate} />
    </div>
  );
}
