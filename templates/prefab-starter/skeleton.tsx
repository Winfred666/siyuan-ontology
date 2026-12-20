import './scm-workspace.css';

function Skeleton({ width, height }: { width?: string; height: string }) {
  return <div className="ontology-skeleton-bar" style={{ width, height }} />;
}

export function ScmSkeleton() {
  return <section className="scm-workspace" role="status" aria-label="Loading source control" aria-busy="true" data-widget-loading style={{ gridRow: 2 }}>
    <div className="scm-sidebar" aria-hidden="true">
      <div style={{ display: 'grid', gap: 'var(--openui-space-xs)', paddingInlineEnd: 'var(--openui-space-s)' }}>
        <Skeleton width="45%" height="0.8em" />
        <Skeleton height="var(--ontology-row-height)" />
        <div style={{ display: 'flex', gap: 'var(--openui-space-xs)' }}>
          {[0, 1, 2, 3].map(slot => <Skeleton key={slot} width="1em" height="1em" />)}
        </div>
      </div>
    </div>
    <div className="scm-diff" aria-hidden="true"><Skeleton width="50%" height="0.8em" /></div>
  </section>;
}

export function DiffSkeleton({ label }: { label: string }) {
  return <div role="status" aria-label={label} aria-busy="true" data-widget-loading>
    <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--openui-space-s)', padding: 'var(--openui-space-xs)', minWidth: 0 }}>
      {['65%', '85%', '50%', '75%'].map((width, index) => <div key={index} style={{ display: 'flex', gap: 'var(--openui-space-s)', paddingInlineStart: index % 2 ? 'var(--openui-space-m)' : 0 }}>
        <Skeleton width="1em" height="0.8em" /><div style={{ width }}><Skeleton height="0.8em" /></div>
      </div>)}
    </div>
  </div>;
}
