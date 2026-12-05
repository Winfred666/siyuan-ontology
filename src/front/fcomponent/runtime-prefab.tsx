import { lazy, Suspense } from 'react';
import type { A2UIComponent, A2UIValue } from '../../contracts/a2ui';
import type { HostProps } from '../../contracts/host-capabilities';
import { bindingPath, evaluate } from './a2ui-model';
import { readFileExplorerLocation } from './file-explorer-model';
import { A2UIError } from './a2ui-error';
import { RuntimeHostProvider } from './runtime-host';
import { FileExplorerSkeleton } from './prefab-skeleton';
import { ScmSkeleton } from './scm-workspace/skeleton';
import { readCheckouts } from './runtime-prefab-model';
import './runtime-prefabs.scss';

const ScmWorkspace = lazy(() => import('./scm-workspace/scm-workspace'));
const FileExplorer = lazy(() => import('./file-explorer'));

export function RuntimePrefab({ component, model, data, scopePath, write, host, interactive }: HostProps & {
  component: A2UIComponent; model: A2UIValue; data: A2UIValue; scopePath: string;
  write: (path: string, value: A2UIValue) => void; interactive?: boolean;
}) {
  try {
    const value = (field: string, fallback: A2UIValue) => evaluate(component[field] === undefined ? fallback : component[field], model, data);
    const publish = (field: string) => {
      const binding = component[field];
      if (!binding || typeof binding !== 'object' || Array.isArray(binding) || !('@path' in binding)) return;
      const path = bindingPath(binding, scopePath);
      return (next: A2UIValue) => write(path, next);
    };
    const onSelectedFileChange = publish('selectedFile');
    const onLinesChange = publish('lines');
    const selection = { selectedFile: value('selectedFile', null), lines: value('lines', null) };
    const git = component.component === 'Git';
    const location = readFileExplorerLocation({ runtime: git ? value('runtime', '') : evaluate(component.runtime, model, data),
      cwd: git && component.checkouts !== undefined && component.cwd === undefined ? '' : evaluate(component.cwd, model, data),
      path: value('path', '.'), ...selection });
    return <RuntimeHostProvider host={host}>
      <div className="okf-runtime-prefab nodrag nopan nowheel" inert={!interactive}>
        <Suspense fallback={git ? <div className="scm-card"><ScmSkeleton /></div> : <FileExplorerSkeleton />}>
          {git ? <ScmWorkspace checkouts={readCheckouts(component.checkouts === undefined ? [location] : value('checkouts', []))}
            selectedFile={component.selectedFile === undefined ? undefined : location.selectedFile} lines={location.lines}
            onSelectedFileChange={onSelectedFileChange} onLinesChange={onLinesChange} />
            : <FileExplorer {...location} onSelectedFileChange={onSelectedFileChange} onLinesChange={onLinesChange} />}
        </Suspense>
      </div>
    </RuntimeHostProvider>;
  } catch (error) { return <A2UIError error={error} />; }
}
