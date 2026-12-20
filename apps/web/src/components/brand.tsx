// MCPier's mark (the owner's redesign, TR-045): an MCP plug figure holding a terminal, with
// three client and three server connections. Drawn inline so it follows the theme: the accent,
// the ink and the prompt are theme tokens (attributes, not inline styles, for the CSP).
import { useId } from 'react';
import { cn } from '@/lib/utils';

function Half() {
  return (
    <>
      <path
        d="M46 82H34Q17 82 17 62"
        fill="none"
        stroke="var(--accent-base)"
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g transform="rotate(-28 23 49)">
        <rect x="7" y="39" width="33" height="29" rx="13" fill="var(--accent-base)" />
        <rect x="7" y="38" width="33" height="11" rx="4" fill="var(--accent-base)" />
        <path
          d="M16 41V26M31 41V26"
          fill="none"
          stroke="var(--accent-base)"
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <path
        d="M42 97H29L15 112M50 110H38L29 128M65 112L56 135"
        fill="none"
        stroke="var(--accent-base)"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="55" y="40" width="13" height="31" rx="6.5" fill="var(--logo-ink)" />
    </>
  );
}

/** The mark alone (decorative: the name sits beside it). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 160 160"
      aria-hidden="true"
      focusable="false"
      className={cn('size-9 shrink-0', className)}
    >
      <Half />
      <g transform="translate(160 0) scale(-1 1)">
        <Half />
      </g>
      <path
        d="M37 84C37 65 48 59 68 59H92C112 59 123 65 123 84C123 110 106 123 80 123C54 123 37 110 37 84Z"
        fill="var(--accent-base)"
      />
      <rect x="50" y="73" width="60" height="36" rx="17" fill="#181925" />
      <path
        d="M64 83L72 91 64 99M83 98H95"
        fill="none"
        stroke="var(--logo-prompt)"
        strokeWidth="4.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The isometric rack of servers and connected nodes on the sidebar's gateway card and the
 * sign-in page. Decorative.
 */
export function GatewayArt({ className }: { className?: string }) {
  // Ids unique per drawing: a copy in a hidden sidebar must not own the gradients another uses.
  const id = `ga${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg
      viewBox="0 0 200 98"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn('block w-full', className)}
    >
      <defs>
        <pattern id={`${id}-grid`} width="28" height="14" patternUnits="userSpaceOnUse">
          <path d="m0 0 28 14m0-14L0 14" stroke="#8f81fa" strokeOpacity=".16" strokeWidth=".65" />
        </pattern>
        <linearGradient id={`${id}-face`} x2="0.9" y2="1">
          <stop stopColor="#edeaff" />
          <stop offset="1" stopColor="#b8b2ff" />
        </linearGradient>
        <linearGradient id={`${id}-top`}>
          <stop stopColor="#fafaff" />
          <stop offset="1" stopColor="#e3e0ff" />
        </linearGradient>
        <g id={`${id}-rack`} stroke="#7768e8" strokeWidth=".95" strokeLinejoin="round">
          <path d="M69 35v9q0 2 3 4l24 12q4 2 8 0l24-12q3-2 3-4v-9" fill={`url(#${id}-face)`} />
          <path d="M100 52v9l29-14 2-3V35" fill="#9587ff" />
          <path
            d="M72 32 96 20q4-2 8 0l24 12q6 3 0 6l-24 12q-4 2-8 0L72 38q-6-3 0-6Z"
            fill={`url(#${id}-top)`}
          />
          <path d="m76 44 11 5.5" strokeLinecap="round" strokeWidth="2" stroke="#7161e9" />
          <path d="M118 48v3m4-5v3m4-5v3" stroke="#fff" strokeLinecap="round" />
          <circle cx="94" cy="53" r="1.6" stroke="white" fill="#16bb90" />
        </g>
        <g id={`${id}-node`}>
          <path d="m-7 0 7 4 7-4v4l-7 4-7-4Z" fill="#bab3ff" stroke="#8777f5" />
          <path d="m-7 0 7-4 7 4-7 4Z" fill="#f4f3ff" stroke="#8777f5" />
        </g>
      </defs>
      <path fill={`url(#${id}-grid)`} d="M0 0H200V98H0Z" />
      <path
        stroke="#8879fa"
        strokeDasharray="3 2"
        d="m-4 44 35-17 65 33 68-34 40 20M-4 62l37 18 68-35 64 34 45-23"
      />
      <path stroke="#9e94ff" d="m-6 20 71 36-32 16M205 15l-75 38 35 18M-4 93l34-17M170 74l35 18" />
      <use href={`#${id}-node`} x="32" y="25" />
      <use href={`#${id}-node`} x="165" y="24" />
      <use href={`#${id}-node`} x="34" y="72" />
      <use href={`#${id}-node`} x="165" y="71" />
      <path d="m62 64 38 21 38-21-38-21Z" fill="#9081ff" opacity=".2" />
      <use href={`#${id}-rack`} y="20" />
      <use href={`#${id}-rack`} y="7" />
      <use href={`#${id}-rack`} y="-6" />
      <path d="m90 29 10-5 10 5-10 5Z" fill="#897afa" />
      <path d="m90 33 10 5 10-5" stroke="#7868f4" strokeWidth="1.6" />
    </svg>
  );
}
