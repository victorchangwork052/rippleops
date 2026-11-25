/** The RippleOps mark (same drawing as app/icon.svg, the browser-tab icon). */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="-560 -590 1190 1190" className={className} aria-hidden>
      <g fill="none" strokeLinecap="round" strokeWidth={58}>
        <circle r={291} stroke="#8b88e8" />
        <g stroke="#4744d4">
          <path d="M-149.6 -460.3A484 484 0 0 1 117.1 -469.6" />
          <path d="M323.9 -359.7A484 484 0 0 1 448.8 -181.3" />
          <path d="M479.3 67.4A484 484 0 0 1 401.3 270.7" />
          <path d="M256.5 410.5A484 484 0 0 1 -84.1 476.7" />
          <path d="M-342.2 342.2A484 484 0 0 1 -311.1 -370.8" />
        </g>
      </g>
      <g fill="#4744d4">
        <circle r={137} />
        <circle cx={199.2} cy={-441.1} r={103} />
        <circle cx={480} cy={-62.3} r={104} />
        <circle cx={-222} cy={430.1} r={103} />
      </g>
      <g fill="#00d4c8">
        <circle cx={342.2} cy={342.2} r={63} />
        <circle cx={-235.4} cy={-422.9} r={62} />
      </g>
    </svg>
  );
}
