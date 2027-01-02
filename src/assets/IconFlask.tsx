import { SVGProps } from 'react';

interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

/** Demo: something to try out. */
export default function IconFlask({ size = 18, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M8.5 2.5h7M10 2.5v6.2L4.3 18a2.3 2.3 0 0 0 2 3.5h11.4a2.3 2.3 0 0 0 2-3.5L14 8.7V2.5" />
      <path d="M7.2 14.5h9.6" />
    </svg>
  );
}
