import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force';
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE, type WheelEvent as RWE } from 'react';
import { num } from '../format';
import type { GraphNode, Report } from '../types';
import { FOLDER_COLORS, Hint, LEVEL_COLOR, Path, Tip } from './ui';

interface N extends SimulationNodeDatum, GraphNode { r: number; folder: string; score: number; level: 'critical' | 'high' | 'medium' | 'low' | null }
type L = SimulationLinkDatum<N> & { cycle: boolean };

const TESTY = /(^|\/)(tests?|__tests__|spec|e2e|fixtures?|examples?|docs?|benchmarks?)\/|\.(test|spec)\./i;
const folderOf = (p: string): string => (p.includes('/') ? p.split('/').slice(0, p.startsWith('packages/') || p.startsWith('apps/') ? 2 : 1).join('/') : '(root)');

export function DependencyGraph({ report, focus }: { report: Report; focus: string | null }) {
  const { graph, hotspots } = report;
  const [hideTests, setHideTests] = useState(true);
  const [limit, setLimit] = useState(250);
  const [colorBy, setColorBy] = useState<'risk' | 'folder'>(report.capabilities.history || hotspots.length ? 'risk' : 'folder');
  const [selected, setSelected] = useState<string | null>(focus);
  const [hover, setHover] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const view = useRef({ x: 0, y: 0, k: 1 });
  const [tick, setTick] = useState(0);
  const redraw = () => setTick((t) => t + 1);

  const score = useMemo(() => new Map(hotspots.map((h) => [h.path, h])), [hotspots]);
  const folders = useMemo(() => {
    const c = new Map<string, number>();
    for (const n of graph.nodes) c.set(folderOf(n.id), (c.get(folderOf(n.id)) ?? 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1]).slice(0, FOLDER_COLORS.length).map(([f]) => f);
  }, [graph.nodes]);

  // Choose which nodes to draw: the most important ones first, so a big repo still reads clearly.
  const { nodes, links } = useMemo(() => {
    const pool = graph.nodes.filter((n) => !hideTests || !TESTY.test(n.id) || n.id === focus);
    const importance = (n: GraphNode) => n.blastRadius + n.fanIn * 2 + (score.get(n.id)?.score ?? 0) / 8 + (n.inCycle ? 5 : 0);
    const keep = new Set(pool.sort((a, b) => importance(b) - importance(a)).slice(0, limit).map((n) => n.id));
    if (focus && graph.nodes.some((n) => n.id === focus)) keep.add(focus);
    const ns: N[] = graph.nodes.filter((n) => keep.has(n.id)).map((n) => {
      const h = score.get(n.id);
      return { ...n, r: 2.5 + Math.min(9, Math.sqrt(n.blastRadius + n.fanIn) * 1.05), folder: folderOf(n.id), score: h?.score ?? 0, level: h?.level ?? null };
    });
    const cyc = new Set(graph.cycles.flatMap((c) => c.flatMap((a, i) => c.slice(i + 1).map((b) => `${a}\0${b}`))));
    const ls: L[] = graph.edges.filter((e) => keep.has(e.from) && keep.has(e.to)).map((e) => ({ source: e.from, target: e.to, cycle: cyc.has(`${e.from}\0${e.to}`) || cyc.has(`${e.to}\0${e.from}`) }));
    return { nodes: ns, links: ls };
  }, [graph, hideTests, limit, score, focus]);

  const positions = useMemo(() => {
    const ns = nodes.map((n) => ({ ...n }));
    const ls = links.map((l) => ({ ...l }));
    const sim = forceSimulation<N>(ns)
      .force('link', forceLink<N, L>(ls).id((d) => d.id).distance(42).strength(0.4))
      .force('charge', forceManyBody<N>().strength(-110).distanceMax(320))
      .force('collide', forceCollide<N>().radius((d) => d.r + 1.5))
      .force('center', forceCenter(0, 0)).force('x', forceX(0).strength(0.04)).force('y', forceY(0).strength(0.04))
      .stop();
    for (let i = 0; i < Math.min(320, 80 + nodes.length); i++) sim.tick();
    return new Map(ns.map((n) => [n.id, n]));
  }, [nodes, links]);

  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);
  const importers = useMemo(() => { const m = new Map<string, string[]>(); for (const e of graph.edges) (m.get(e.to) ?? m.set(e.to, []).get(e.to)!).push(e.from); return m; }, [graph.edges]);
  const imports = useMemo(() => { const m = new Map<string, string[]>(); for (const e of graph.edges) (m.get(e.from) ?? m.set(e.from, []).get(e.from)!).push(e.to); return m; }, [graph.edges]);

  const colorOf = (n: N): string => {
    if (colorBy === 'risk') return n.level ? LEVEL_COLOR[n.level] : '#8c9a96';
    const i = folders.indexOf(n.folder);
    return i >= 0 ? FOLDER_COLORS[i]! : '#8c9a96';
  };

  // Fit the view whenever the node set changes.
  useEffect(() => {
    const el = wrap.current;
    if (!el || !positions.size) return;
    const xs = [...positions.values()].map((n) => n.x ?? 0), ys = [...positions.values()].map((n) => n.y ?? 0);
    const w = Math.max(...xs) - Math.min(...xs) + 80, h = Math.max(...ys) - Math.min(...ys) + 80;
    const k = Math.min(el.clientWidth / w, el.clientHeight / h, 2.2);
    view.current = { k, x: -((Math.max(...xs) + Math.min(...xs)) / 2) * k, y: -((Math.max(...ys) + Math.min(...ys)) / 2) * k };
    redraw();
  }, [positions]);

  useEffect(() => {
    const c = canvas.current, el = wrap.current;
    if (!c || !el) return;
    const dpr = window.devicePixelRatio || 1;
    const w = el.clientWidth, h = el.clientHeight;
    if (c.width !== w * dpr) { c.width = w * dpr; c.height = h * dpr; }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const { x, y, k } = view.current;
    g.save(); g.translate(w / 2 + x, h / 2 + y); g.scale(k, k);

    const sel = selected ? positions.get(selected) : undefined;
    const outs = new Set(sel ? imports.get(sel.id) ?? [] : []), ins = new Set(sel ? importers.get(sel.id) ?? [] : []);
    for (const l of links) {
      const a = positions.get(l.source as unknown as string), b = positions.get(l.target as unknown as string);
      if (!a || !b) continue;
      const touches = sel && (a.id === sel.id || b.id === sel.id);
      g.beginPath(); g.moveTo(a.x ?? 0, a.y ?? 0); g.lineTo(b.x ?? 0, b.y ?? 0);
      g.strokeStyle = touches ? (a.id === sel!.id ? '#1f7a6d' : '#b7791f') : l.cycle ? 'rgba(176,58,46,.75)' : sel ? 'rgba(23,34,44,.06)' : 'rgba(23,34,44,.16)';
      g.lineWidth = (touches ? 2 : l.cycle ? 1.4 : 0.8) / Math.sqrt(k);
      g.stroke();
    }
    for (const n of positions.values()) {
      const dim = sel && n.id !== sel.id && !outs.has(n.id) && !ins.has(n.id);
      g.beginPath(); g.arc(n.x ?? 0, n.y ?? 0, n.r, 0, Math.PI * 2);
      g.fillStyle = colorOf(n); g.globalAlpha = dim ? 0.18 : 0.9; g.fill(); g.globalAlpha = 1;
      if (n.inCycle) { g.lineWidth = 1.5 / Math.sqrt(k); g.strokeStyle = '#17222c'; g.stroke(); }
      if (n.id === selected || n.id === hover) { g.lineWidth = 2.5 / k; g.strokeStyle = '#17222c'; g.beginPath(); g.arc(n.x ?? 0, n.y ?? 0, n.r + 3, 0, Math.PI * 2); g.stroke(); }
    }
    g.font = `${12 / Math.sqrt(k)}px "Public Sans Variable", system-ui, sans-serif`;
    g.lineJoin = 'round'; g.lineWidth = 3.5 / Math.sqrt(k); g.strokeStyle = '#f5f7f1'; g.fillStyle = '#17222c';
    // Labels: the selection and hover always; neighbours only when few enough to read; otherwise the biggest nodes once zoomed in.
    const neighbours = outs.size + ins.size;
    for (const n of positions.values()) {
      const show = n.id === selected || n.id === hover || (sel && neighbours <= 10 && (outs.has(n.id) || ins.has(n.id))) || (!sel && k > 1.3 && n.r > 8);
      if (!show) continue;
      const label = n.id.split('/').pop()!;
      g.strokeText(label, (n.x ?? 0) + n.r + 3, (n.y ?? 0) + 4);
      g.fillText(label, (n.x ?? 0) + n.r + 3, (n.y ?? 0) + 4);
    }
    g.restore();
  }, [tick, positions, links, selected, hover, colorBy, folders, importers, imports]);

  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(redraw); ro.observe(el); return () => ro.disconnect(); }, []);

  const toWorld = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect(); const { x, y, k } = view.current;
    return { x: (e.clientX - r.left - r.width / 2 - x) / k, y: (e.clientY - r.top - r.height / 2 - y) / k };
  };
  const hit = (e: { clientX: number; clientY: number }): N | null => {
    const p = toWorld(e); let best: N | null = null, bd = Infinity;
    for (const n of positions.values()) { const d = Math.hypot((n.x ?? 0) - p.x, (n.y ?? 0) - p.y); if (d <= n.r + 3 && d < bd) { best = n; bd = d; } }
    return best;
  };
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const down = (e: RPE) => { (e.target as Element).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, moved: false }; };
  const move = (e: RPE) => {
    const d = drag.current;
    if (d) { const dx = e.clientX - d.x, dy = e.clientY - d.y; if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true; if (d.moved) { view.current.x += dx; view.current.y += dy; d.x = e.clientX; d.y = e.clientY; redraw(); } return; }
    const n = hit(e); if ((n?.id ?? null) !== hover) setHover(n?.id ?? null);
  };
  const up = (e: RPE) => { const d = drag.current; drag.current = null; if (d && !d.moved) setSelected(hit(e)?.id ?? null); };
  const wheel = (e: RWE) => {
    const k0 = view.current.k, k1 = Math.min(6, Math.max(0.15, k0 * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const r = canvas.current!.getBoundingClientRect(), cx = e.clientX - r.left - r.width / 2, cy = e.clientY - r.top - r.height / 2;
    view.current = { k: k1, x: cx - ((cx - view.current.x) / k0) * k1, y: cy - ((cy - view.current.y) / k0) * k1 };
    redraw();
  };
  const zoom = (f: number) => { view.current.k = Math.min(6, Math.max(0.15, view.current.k * f)); view.current.x *= f; view.current.y *= f; redraw(); };

  const sel = selected ? byId.get(selected) : undefined;
  const results = q.trim() ? graph.nodes.filter((n) => n.id.toLowerCase().includes(q.toLowerCase())).slice(0, 8) : [];
  const central = useMemo(() => [...graph.nodes].sort((a, b) => b.blastRadius - a.blastRadius || b.fanIn - a.fanIn).slice(0, 10), [graph.nodes]);
  const hiddenCount = graph.nodes.length - nodes.length;

  return (
    <div className="stack-lg">
      <section aria-labelledby="g-h">
        <h2 id="g-h">How files depend on each other</h2>
        <p className="lede small">Each dot is a file and each line is an import. Bigger dots have more files depending on them, so a change there reaches further. Outlined dots sit in a circular import. {graph.cycles.length > 0 ? `${graph.cycles.length} circular group${graph.cycles.length === 1 ? '' : 's'} found.` : 'No circular imports found.'}</p>
      </section>

      <Hint guide="dependencies">Click a dot to see what imports it and what it imports. The list on the right works with a keyboard.</Hint>

      <div className="graphlayout">
        <div className="graphmain">
          <div className="controls">
            <label>Colour by<select value={colorBy} onChange={(e) => setColorBy(e.target.value as 'risk' | 'folder')}><option value="risk">Risk level</option><option value="folder">Folder</option></select></label>
            <label>Files shown<select value={limit} onChange={(e) => setLimit(Number(e.target.value))}>{[100, 250, 500, 1000].map((n) => <option key={n} value={n}>Top {n}</option>)}</select></label>
            <label className="check"><input type="checkbox" checked={hideTests} onChange={(e) => setHideTests(e.target.checked)} /> Hide tests and examples</label>
          </div>
          <div className="canvaswrap" ref={wrap}>
            <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => setHover(null)} onWheel={wheel} role="img" aria-label={`Dependency graph of ${nodes.length} files. Use the file list beside it to explore with a keyboard.`} style={{ cursor: hover ? 'pointer' : drag.current ? 'grabbing' : 'grab', touchAction: 'none' }} />
            <div className="zoomctl"><button aria-label="Zoom in" onClick={() => zoom(1.25)}>+</button><button aria-label="Zoom out" onClick={() => zoom(0.8)}>−</button></div>
            {hover && <div className="tip mono">{hover}</div>}
          </div>
          <div className="legend row-legend">
            {colorBy === 'risk'
              ? (['critical', 'high', 'medium', 'low'] as const).map((l) => <span key={l}><i style={{ background: LEVEL_COLOR[l] }} />{l}</span>)
              : folders.map((f, i) => <span key={f}><i style={{ background: FOLDER_COLORS[i] }} />{f}</span>)}
            <span><i style={{ background: '#8c9a96' }} />{colorBy === 'risk' ? 'not ranked' : 'other'}</span>
            <span><i className="ring" />in a cycle</span>
            <span><i className="line cyc" />circular import</span>
          </div>
          <p className="hint small">{hiddenCount > 0 ? `Showing the ${nodes.length} most connected of ${num(graph.nodes.length)} files.` : `Showing all ${nodes.length} files.`} Scroll to zoom, drag to pan, click a dot to select it.</p>
        </div>

        <aside className="graphside" aria-label="File details and search">
          <label className="block">Find a file<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Part of a path" /></label>
          {results.length > 0 && <ul className="pick">{results.map((n) => <li key={n.id}><button onClick={() => { setSelected(n.id); setQ(''); if (!positions.has(n.id)) setLimit(1000); }}><Path p={n.id} max={34} /></button></li>)}</ul>}

          {sel ? (
            <div className="selbox" aria-live="polite">
              <h3><Path p={sel.id} max={40} /></h3>
              <dl className="mini">
                <div><dt>Imported by</dt><dd>{num(sel.fanIn)}</dd></div>
                <div><dt>Imports</dt><dd>{num(sel.fanOut)}</dd></div>
                <div><dt>Affected by a change<Tip term="affected by a change">Dependents including dependents of dependents: the realistic reach of an edit to this file.</Tip></dt><dd>{num(sel.blastRadius)}</dd></div>
                <div><dt>Complexity</dt><dd>{num(sel.complexity)}</dd></div>
                {score.get(sel.id) && <div><dt>Risk score</dt><dd>{score.get(sel.id)!.score}</dd></div>}
              </dl>
              {sel.inCycle && <p className="warnline">Part of a circular import.</p>}
              <h4>Imported by</h4>
              <ul className="pick">{(importers.get(sel.id) ?? []).slice(0, 8).map((p) => <li key={p}><button onClick={() => setSelected(p)}><Path p={p} max={34} /></button></li>)}{!(importers.get(sel.id)?.length) && <li className="hint">Nothing imports this file.</li>}</ul>
              <h4>Imports</h4>
              <ul className="pick">{(imports.get(sel.id) ?? []).slice(0, 8).map((p) => <li key={p}><button onClick={() => setSelected(p)}><Path p={p} max={34} /></button></li>)}{!(imports.get(sel.id)?.length) && <li className="hint">Imports no local files.</li>}</ul>
              <button className="link" onClick={() => setSelected(null)}>Clear selection</button>
            </div>
          ) : (
            <div>
              <h3>Most depended on</h3>
              <ol className="pick numbered">{central.map((n) => <li key={n.id}><button onClick={() => { setSelected(n.id); if (!positions.has(n.id)) setLimit(1000); }}><Path p={n.id} max={30} /><small>{num(n.blastRadius)} affected</small></button></li>)}</ol>
            </div>
          )}
        </aside>
      </div>

      {graph.cycles.length > 0 && (
        <section aria-labelledby="g-cyc">
          <h2 id="g-cyc">Circular imports</h2>
          <ul className="cycles">{graph.cycles.slice(0, 8).map((c, i) => (
            <li key={i}><b>{c.length} files that import each other</b><ul className="files">{c.slice(0, 8).map((f) => <li key={f}><Path p={f} max={60} /></li>)}{c.length > 8 && <li className="hint">and {c.length - 8} more</li>}</ul></li>
          ))}</ul>
        </section>
      )}

      <section aria-labelledby="g-ext">
        <h2 id="g-ext">Outside packages used most</h2>
        <ul className="pills">{graph.external.slice(0, 20).map((e) => <li key={e.name}><span className="mono">{e.name}</span> <small>{e.usedBy} files</small></li>)}</ul>
      </section>
    </div>
  );
}
