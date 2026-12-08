import { Skeleton } from './prefab-controls';

export function CodeEditorSkeleton() {
  return <div role="status" aria-label="Loading editor" aria-busy="true" data-widget-loading>
    <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--openui-space-s)', padding: 'var(--openui-space-xs)', minWidth: 0 }}>
      {['65%', '85%', '50%', '75%'].map((width, index) => <div key={index} style={{ display: 'flex', gap: 'var(--openui-space-s)', paddingInlineStart: index % 2 ? 'var(--openui-space-m)' : 0 }}>
        <Skeleton width="1em" height="0.8em" /><div style={{ width }}><Skeleton height="0.8em" /></div>
      </div>)}
    </div>
  </div>;
}


export function FileExplorerSkeleton() {
  return <div role="status" aria-label="Loading files" aria-busy="true" data-widget-loading>
    <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--openui-space-s)', padding: 'var(--openui-space-xs)', minWidth: 0 }}>
      {['75%', '60%', '80%', '55%'].map((width, index) => <div key={index} style={{ display: 'flex', gap: 'var(--openui-space-xs)', paddingInlineStart: index % 2 ? 'var(--openui-space-m)' : 0 }}>
        <Skeleton width="1em" height="1em" /><div style={{ width }}><Skeleton height="0.8em" /></div>
      </div>)}
    </div>
  </div>;
}
