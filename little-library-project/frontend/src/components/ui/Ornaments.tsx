import type { SVGProps } from 'react';

type SvgProps = SVGProps<SVGSVGElement>;

/** Brass roundel with an open book: the library's mark. */
export function Crest(props: SvgProps) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false" {...props}>
      <defs>
        <linearGradient id="crest-brass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f2e2b3" />
          <stop offset="0.5" stopColor="#cfae5e" />
          <stop offset="1" stopColor="#8f6f2b" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="22.5" fill="#1b110a" stroke="url(#crest-brass)" strokeWidth="2" />
      <circle cx="24" cy="24" r="18.5" fill="none" stroke="url(#crest-brass)" strokeWidth="0.75" />
      <path
        d="M24 17c-3-2.2-7-2.8-11-2.2v15.4c4-.6 8 0 11 2.2 3-2.2 7-2.8 11-2.2V14.8c-4-.6-8 0-11 2.2z"
        fill="none"
        stroke="url(#crest-brass)"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M24 17v15.4" stroke="url(#crest-brass)" strokeWidth="1.4" />
      <path
        d="M16 19.5c2-.2 4 .2 5.5 1M16 23c2-.2 4 .2 5.5 1M32 19.5c-2-.2-4 .2-5.5 1M32 23c-2-.2-4 .2-5.5 1"
        stroke="url(#crest-brass)"
        strokeWidth="0.9"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

/** A printer's flourish used on covers, the bookcase crown and dialogs. */
export function Fleuron(props: SvgProps) {
  return (
    <svg viewBox="0 0 120 24" aria-hidden="true" focusable="false" {...props}>
      <path d="M60 4l7 8-7 8-7-8z" fill="currentColor" />
      <path d="M48 12H14M72 12h34" stroke="currentColor" strokeWidth="1" />
      <path
        d="M14 12c-4 0-6-3-4-5 1.6-1.6 4.5-.6 4 2M106 12c4 0 6-3 4-5-1.6-1.6-4.5-.6-4 2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
      />
      <circle cx="42" cy="12" r="1.6" fill="currentColor" />
      <circle cx="78" cy="12" r="1.6" fill="currentColor" />
    </svg>
  );
}

/** A desk service bell. */
export function BellIcon(props: SvgProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...props}>
      <path d="M5 17.5a7 7 0 0 1 14 0z" fill="currentColor" />
      <rect x="3" y="18" width="18" height="2.4" rx="1.2" fill="currentColor" />
      <rect x="10.9" y="7" width="2.2" height="3.8" rx="1" fill="currentColor" />
      <rect x="9.6" y="5.2" width="4.8" height="2" rx="1" fill="currentColor" />
    </svg>
  );
}

export function PlusIcon(props: SvgProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...props}>
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** A green-shaded banker's lamp for the reading shelf. */
export function DeskLamp(props: SvgProps) {
  return (
    <svg viewBox="0 0 140 150" aria-hidden="true" focusable="false" {...props}>
      <defs>
        <linearGradient id="lamp-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3f8f67" />
          <stop offset="0.55" stopColor="#1f5a3e" />
          <stop offset="1" stopColor="#113524" />
        </linearGradient>
        <linearGradient id="lamp-brass" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#7a5c1f" />
          <stop offset="0.45" stopColor="#e9cf8a" />
          <stop offset="1" stopColor="#8f6f2b" />
        </linearGradient>
        <radialGradient id="lamp-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffd58a" stopOpacity="0.55" />
          <stop offset="0.55" stopColor="#ffd58a" stopOpacity="0.2" />
          <stop offset="1" stopColor="#ffd58a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="70" cy="92" rx="70" ry="56" fill="url(#lamp-glow)" />
      <path d="M66 61h8v62h-8z" fill="url(#lamp-brass)" />
      <path d="M40 133c0-7 13-11 30-11s30 4 30 11v5H40z" fill="url(#lamp-brass)" />
      <rect x="34" y="137" width="72" height="6" rx="3" fill="#5a4217" />
      <path
        d="M18 52c0-17 14-28 30-28h44c16 0 30 11 30 28v6H18z"
        fill="url(#lamp-shade)"
        stroke="#0c2418"
        strokeWidth="1"
      />
      <path d="M30 35c6-5 14-7 22-7" stroke="rgba(255,255,255,0.45)" strokeWidth="3" strokeLinecap="round" fill="none" />
      <rect x="14" y="56" width="112" height="5" rx="2.5" fill="url(#lamp-brass)" />
      <path d="M100 61v22" stroke="#cfae5e" strokeWidth="1" />
      <circle cx="100" cy="85" r="2.4" fill="#e9cf8a" />
    </svg>
  );
}
