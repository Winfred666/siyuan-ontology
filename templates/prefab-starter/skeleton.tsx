import { Skeleton } from './prefab-controls';
import './scm-workspace.css';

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
