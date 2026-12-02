import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import type { Hotspot } from '../types';

export const LEVEL_COLOR: Record<Hotspot['level'], string> = { critical: '#b03a2e', high: '#c2691b', medium: '#9a7b12', low: '#6b7c79' };
export const FOLDER_COLORS = ['#b7791f', '#1f7a6d', '#35557a', '#b03a2e', '#6b4a7a', '#6b7f2a', '#8a5a44'];

export function Level({ level }: { level: Hotspot['level'] }) {
  return <span className={`level ${level}`}>{level}</span>;
}

/** A small "?" button that opens a short plain-language explanation. Text only, so it never traps focus. */
export function Tip({ term, children }: { term: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const width = Math.min(280, window.innerWidth - 16);
    setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 8)) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    const outside = (e: MouseEvent) => { if (!btn.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', key);
    document.addEventListener('mousedown', outside);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('mousedown', outside); window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open]);

  return (
    <>
      <button ref={btn} type="button" className="tipbtn" aria-label={`What does ${term} mean?`} aria-expanded={open} aria-describedby={open ? id : undefined} onClick={() => setOpen((o) => !o)}>?</button>
      {open && pos && createPortal(<span id={id} role="note" className="tippop" style={{ top: pos.top, left: pos.left }}>{children}</span>, document.body)}
    </>
  );
}

/** One line under a heading saying what the section is for, with a link to the matching guide section. */
export function Hint({ children, guide }: { children: ReactNode; guide?: string }) {
  return (
    <p className="hintline">
      <span className="i" aria-hidden="true">i</span>
      <span>{children}{guide && <> <Link to={`/guide#${guide}`}>Read the guide</Link></>}</span>
    </p>
  );
}

export function Stat({ label, value, note, tip }: { label: string; value: ReactNode; note?: string; tip?: ReactNode }) {
  return <div className="stat"><dt>{label}{tip && <Tip term={label}>{tip}</Tip>}</dt><dd>{value}{note && <small>{note}</small>}</dd></div>;
}

export function NeedsHistory({ what, missing }: { what: string; missing: string[] }) {
  return (
    <div className="note warn" role="note">
      <b>{what} needs commit history.</b>
      <p>This report was built from a ZIP, which carries no history. Connect the repository by URL or GitHub account to see it.</p>
      {missing.length > 0 && <details><summary>Everything missing from ZIP reports</summary><ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul></details>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children && <p>{children}</p>}</div>;
}

export function Path({ p, max = 56 }: { p: string; max?: number }) {
  const i = p.lastIndexOf('/');
  const dir = i >= 0 ? p.slice(0, i + 1) : '';
  const file = i >= 0 ? p.slice(i + 1) : p;
  const shownDir = dir.length > max - file.length ? `…${dir.slice(dir.length - Math.max(4, max - file.length - 1))}` : dir;
  return <span className="path mono" title={p}><span className="dir">{shownDir}</span><span className="file">{file}</span></span>;
}
