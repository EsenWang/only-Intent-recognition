import { cloneElement, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function IntentHelp({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focused = useRef(false), overButton = useRef(false), overPopup = useRef(false);
  const [position, setPosition] = useState({ left: 0, top: 0, ready: false });
  const cancel = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  const show = () => { cancel(); setOpen(true); };
  const hide = () => { cancel(); timer.current = setTimeout(() => { if (!focused.current && !overButton.current && !overPopup.current) setOpen(false); }, 140); };
  useEffect(() => () => cancel(), []);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); overPopup.current = false; cancel(); setOpen(false); } };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const b = button.current?.getBoundingClientRect(), p = popup.current?.getBoundingClientRect();
      if (!b || !p) return;
      const left = Math.max(12, Math.min(b.left - 12, window.innerWidth - p.width - 12));
      let top = b.top - p.height - 9;
      if (top < 12) top = b.bottom + 9;
      if (top + p.height > window.innerHeight - 12) top = Math.max(12, window.innerHeight - p.height - 12);
      setPosition({ left, top, ready: true });
    };
    update(); window.addEventListener('resize', update); window.addEventListener('scroll', update, true);
    return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
  }, [open, text]);
  return <><button ref={button} type="button" className="intent-help-button" aria-label={`了解${label}`} aria-describedby={open ? id : undefined}
    onMouseEnter={() => { overButton.current = true; show(); }} onMouseLeave={() => { overButton.current = false; hide(); }}
    onFocus={() => { focused.current = true; show(); }} onBlur={() => { focused.current = false; hide(); }}
    onClick={event => { event.preventDefault(); event.stopPropagation(); cancel(); setOpen(value => !value); }}>?</button>
    {open && createPortal(<div ref={popup} id={id} role="tooltip" className="intent-help-popup" style={{ left: position.left, top: position.top, visibility: position.ready ? 'visible' : 'hidden' }}
      onMouseEnter={() => { overPopup.current = true; show(); }} onMouseLeave={() => { overPopup.current = false; hide(); }}><strong>{label}</strong><p>{text}</p></div>, button.current?.closest('dialog') ?? document.body)}</>;
}

export function IntentField({ label, optional = false, help, children }: { label: string; optional?: boolean; help: string; children: ReactNode }) {
  const id = useId();
  const control = isValidElement(children) ? cloneElement(children as ReactElement<{ id?: string; 'aria-label'?: string }>, { id, 'aria-label': optional ? `${label} 选填` : label }) : children;
  return <div className="intent-editor-field"><div className="intent-field-label"><label htmlFor={id}>{label}{optional && <small>选填</small>}</label><IntentHelp label={label} text={help}/></div>{control}</div>;
}

export function IntentToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <button type="button" className={`intent-editor-toggle ${checked ? 'on' : ''}`} role="switch" aria-label={label} aria-checked={checked} onClick={() => onChange(!checked)}><span/></button>;
}

export function IntentFieldHeading({ label, optional = false, help }: { label: string; optional?: boolean; help: string }) {
  return <span className="intent-field-heading"><span>{label}</span>{optional && <small>选填</small>}<IntentHelp label={label} text={help}/></span>;
}
