import type { ComponentPropsWithRef, ReactNode } from 'react';

type ButtonProps = ComponentPropsWithRef<'button'> & { variant?: 'secondary' | 'tertiary' };

export function Button({ className = '', variant = 'secondary', type = 'button', ...props }: ButtonProps) {
  return <button {...props} type={type} className={`ontology-button ontology-button-${variant} ${className}`} />;
}

export function IconButton({ icon, variant = 'tertiary', size = '2-extra-small', shape, className = '', ...props }:
  ButtonProps & { icon: ReactNode; shape?: 'circle'; size?: '2-extra-small' | 'small' | 'large' }) {
  return <Button {...props} variant={variant} className={`ontology-icon-button ontology-icon-button-${size} ${shape === 'circle' ? 'ontology-icon-button-circle' : ''} ${className}`}>
    <span className="ontology-icon-button-icon" aria-hidden="true">{icon}</span>
  </Button>;
}

export function Skeleton({ count = 1, width, height }: { count?: number; width?: string; height?: string }) {
  return <div className="ontology-skeleton-stack" aria-hidden="true">
    {Array.from({ length: count }, (_, index) => <div key={index} className="ontology-skeleton-bar" style={{ width, height }} />)}
  </div>;
}
