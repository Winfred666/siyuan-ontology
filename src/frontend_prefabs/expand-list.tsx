import { useId, type ReactElement, type ReactNode } from 'react';
import { lazy } from 'react';

const vendorURL0 = "https://esm.sh/lucide-react@1.87.0?external=react,react-dom&exports=ChevronDown,ChevronRight";

type ExpandListProps = {
  label: ReactNode;
  children: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  empty?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  wrapTrigger?: (trigger: ReactElement) => ReactNode;
};

async function loadExpandList() {
  const { ChevronDown, ChevronRight } = await import(vendorURL0) as typeof import('lucide-react');
  function ExpandList({ label, children, open, onOpenChange, empty = false, disabled = false,
    className = '', ariaLabel, wrapTrigger }: ExpandListProps) {
    const id = useId();
    const expanded = open && !empty;
    const trigger = <button type="button" className="workspace-row expand-list-trigger" aria-label={ariaLabel}
        aria-expanded={expanded} aria-controls={id} disabled={disabled || empty}
        onClick={() => { if (!disabled && !empty) onOpenChange(!expanded); }}>
        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{label}
    </button>;
    return <div className={`expand-list ${className}`}>
      {wrapTrigger ? wrapTrigger(trigger) : trigger}
      <div id={id} className="expand-list-content" hidden={!expanded}>{expanded && children}</div>
    </div>;
  }
  return { ExpandList };
}
export const ExpandList = lazy(async () => ({ default: (await loadExpandList()).ExpandList }));
