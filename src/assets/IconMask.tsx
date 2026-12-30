import { SVGProps } from 'react';

interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

export default function IconMask({ size = 18, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
      <path d="M4 4c5 2 11 2 16 0v7c0 5-3.5 9-8 9s-8-4-8-9z" strokeLinejoin="round" />
      <path d="M8 10h2M14 10h2M9 14.5c1.8 1.5 4.2 1.5 6 0" strokeLinecap="round" />
    </svg>
  );
}
