import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { key } from '@pulse/core';
import { Icon } from '../icons';
import { useStudio } from '../data/studio';
import { initials } from './planning';

interface Hit {
  g: 'People' | 'Clients' | 'Projects';
  to: string;
  title: string;
  sub: string;
  color?: string;
  av?: string;
}

/**
 * Global search (prototype searchIndex / bindSearch): people (name, department, skill, level, software,
 * employee ID), clients (name, code) and projects (name, client, producer). It searches only what the server
 * already sent this user in GET /api/state, so results never go beyond the user's data access. `/` focuses it.
 */
export function GlobalSearch() {
  const { data } = useStudio();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const inp = useRef<HTMLInputElement>(null);

  const items = useMemo<Hit[]>(() => {
    const k = key(q);
    if (!k || !data) return [];
    const toks = k.split(' ');
    const hit = (s: string) => {
      const x = key(s);
      return toks.every((t) => x.includes(t));
    };
    const out: Hit[] = [];
    const cl = new Map(data.clients.map((c) => [c.id, c]));
    for (const r of data.resources)
      if (hit([r.name, r.dept, r.primary, r.level, r.software.join(' '), r.empId, ...r.secondary].join(' ')))
        out.push({
          g: 'People',
          to: `/resources/${r.id}`,
          title: r.name,
          sub: `${r.level} · ${r.primary}${r.status === 'Inactive' ? ' · left' : ''}`,
          av: initials(r.name),
        });
    for (const c of data.clients)
      if (hit(c.name + ' ' + (c.code || '')))
        out.push({
          g: 'Clients',
          to: `/clients/${c.id}`,
          title: c.name,
          sub: c.archived ? 'archived' : '',
          color: c.color,
        });
    for (const p of data.projects) {
      const c = cl.get(p.clientId);
      if (hit(p.name + ' ' + (c?.name ?? '') + ' ' + (p.producer || '')))
        out.push({
          g: 'Projects',
          to: `/projects/${p.id}`,
          title: p.name,
          sub: c?.name ?? '',
          color: c?.color,
        });
    }
    return out.slice(0, 40);
  }, [q, data]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement;
      if (
        e.key === '/' &&
        !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) &&
        !document.querySelector('.modal,.drawer')
      ) {
        e.preventDefault();
        inp.current?.focus();
      }
    };
    document.addEventListener('click', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const go = (h: Hit) => {
    setQ('');
    setOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
    nav(h.to);
  };
  const cur = Math.min(sel, Math.max(0, items.length - 1));
  let g = '';
  return (
    <div className={`search ${open && q.trim() ? 'open' : ''}`} ref={box} role="search">
      <span aria-hidden="true">
        <Icon name="search" />
      </span>
      <input
        ref={inp}
        placeholder="Search people, clients, projects…"
        aria-label="Global search"
        value={q}
        disabled={!data}
        onChange={(e) => {
          setQ(e.target.value);
          setSel(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            setSel(Math.min(items.length - 1, cur + 1));
            e.preventDefault();
          } else if (e.key === 'ArrowUp') {
            setSel(Math.max(0, cur - 1));
            e.preventDefault();
          } else if (e.key === 'Enter' && items[cur]) go(items[cur]);
          else if (e.key === 'Escape') {
            setQ('');
            setOpen(false);
          }
        }}
      />
      <div className="res" role="listbox" aria-label="Search results">
        {items.length ? (
          items.map((it, i) => {
            const head = it.g !== g ? <div className="sres-h">{(g = it.g)}</div> : null;
            return (
              <div key={it.to}>
                {head}
                <a
                  className={`sres ${i === cur ? 'on' : ''}`}
                  role="option"
                  aria-selected={i === cur}
                  href={it.to}
                  onClick={(e) => {
                    e.preventDefault();
                    go(it);
                  }}
                >
                  {it.av ? (
                    <span className="avatar" style={{ width: 24, height: 24, fontSize: 10 }}>
                      {it.av}
                    </span>
                  ) : (
                    <span className="sw" style={{ background: it.color ?? '#999', borderRadius: '50%' }} />
                  )}
                  <span>
                    <b>{it.title}</b> <span className="muted small">{it.sub}</span>
                  </span>
                </a>
              </div>
            );
          })
        ) : (
          <div className="empty small">No matches for “{q}”.</div>
        )}
      </div>
    </div>
  );
}
