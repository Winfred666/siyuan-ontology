import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { CommitEntry } from './workspace';

type Entry = CommitEntry & { parents: string[]; refs?: string; upstream?: boolean };

export function historyLanes(commits: Entry[]) {
  const indices = new Map(commits.map((entry, i) => [entry.hash, i]));
  const columns = new Map<string, number>();
  const ends = [commits.length];
  const trace = (entry: Entry | undefined, lane: number) => {
    let end = 0;
    while (entry && !columns.has(entry.hash)) {
      columns.set(entry.hash, lane);
      end = indices.get(entry.hash)!;
      entry = commits[indices.get(entry.parents[0])!];
    }
    return entry ? indices.get(entry.hash)! : end;
  };
  const main = commits.find(entry => /(?:^|, | -> )refs\/heads\/(main|master)(?:,|$)/.test(entry.refs || ''))
    ?? commits.find(entry => /refs\/remotes\/origin\/(HEAD|main|master)(?:,|$)/.test(entry.refs || '')) ?? commits.find(entry => /(?:^|, )HEAD(?: -> |,|$)/.test(entry.refs || '')) ?? commits[0];
  trace(main, 0);
  const current = commits.find(entry => /(?:^|, )HEAD(?: -> |,|$)/.test(entry.refs || ''));
  if (current && !columns.has(current.hash)) ends.push(trace(current, 1));
  const currentLane = current ? columns.get(current.hash)! : 0;
  const extension: Entry[] = [];
  let remote = commits.find(entry => entry.upstream);
  while (remote && remote.hash !== current?.hash && remote.parents.length === 1) {
    extension.push(remote);
    remote = commits[indices.get(remote.parents[0])!];
  }
  const upstream = new Set(current && remote?.hash === current.hash ? extension.map(entry => entry.hash) : []);
  upstream.forEach(hash => columns.set(hash, currentLane));
  commits.forEach((entry, i) => {
    if (columns.has(entry.hash)) return;
    let lane = ends.findIndex((end, lane) => lane > 0 && end < i);
    if (lane < 0) lane = ends.length;
    ends[lane] = trace(entry, lane);
  });
  return commits.map(entry => ({ column: columns.get(entry.hash)!, color: upstream.has(entry.hash) ? currentLane + 1 : columns.get(entry.hash)! }));
}

export function HistoryGraph({ commits, renderCommit }: { commits: Entry[]; renderCommit: (entry: Entry) => ReactNode }) {
  const palette = ['#a78bfa', '#2dd4bf', '#fbbf24', '#60a5fa', '#f472b6'];
  const root = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<number[]>([]);
  useLayoutEffect(() => {
    const rows = [...root.current!.querySelectorAll<HTMLElement>('.scm-history-row')] as HTMLElement[];
    const observer = new ResizeObserver(() => setHeights(rows.map(row => row.offsetHeight)));
    rows.forEach(row => observer.observe(row));
    return () => observer.disconnect();
  }, [commits]);
  const lanes = historyLanes(commits);
  const columns = lanes.map(lane => lane.column);
  const x = (lane: number) => 8 + lane * 12;
  const color = (lane: number) => palette[lane % palette.length];
  const offsets = [0];
  commits.forEach((_, i) => offsets.push(offsets[i] + (heights[i] || 22)));
  const indices = new Map(commits.map((entry, i) => [entry.hash, i]));
  const edges = commits.flatMap((entry, i) => entry.parents.map((parent, p) => ({
    from: i, to: indices.get(parent) ?? commits.length, secondary: p > 0,
  })));
  const width = (Math.max(0, ...columns) + 1) * 12 + 4;
  return <div ref={root} className="scm-history">
    <svg aria-hidden="true" className="scm-graph" width={width} height={offsets[offsets.length - 1]}>
      {edges.map(({ from, to, secondary }, i) => {
        const start = x(columns[from]), end = x(columns[to] ?? columns[from]);
        const y1 = offsets[from] + 11, y2 = offsets[to] + (to < commits.length ? 11 : 0);
        const bend = secondary ? y1 : Math.max(y1, y2 - 12);
        return <path key={i} d={`M${start},${y1} V${bend} C${start},${bend + 6} ${end},${bend + 6} ${end},${bend + 12} V${y2}`} stroke={color(secondary ? lanes[to]?.color ?? lanes[from].color : lanes[from].color)} />;
      })}
      {commits.map((entry, i) => <circle key={entry.hash} cx={x(columns[i])} cy={offsets[i] + 11} r={entry.parents.length > 1 ? 4 : 3} stroke={color(lanes[i].color)} fill={entry.parents.length > 1 ? 'var(--openui-foreground)' : color(lanes[i].color)} />)}
    </svg>
    {commits.map((entry, i) => {
      const active = edges.filter(edge => edge.from <= i && edge.to >= i).flatMap(edge => [columns[edge.from], columns[edge.to] ?? columns[edge.from]]);
      const padding = (Math.max(columns[i], ...active) + 1) * 12 + 4;
      return <div className="scm-history-row" key={entry.hash} style={{ paddingInlineStart: padding }}>{renderCommit(entry)}</div>;
    })}
  </div>;
}
