interface SqlLabsLogoProps {
  className?: string;
}

export function SqlLabsLogo({ className = 'w-6 h-6 shrink-0' }: SqlLabsLogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <rect x="1" y="1" width="30" height="30" rx="7" fill="#1D4ED8" />
      <rect x="1.5" y="1.5" width="29" height="29" rx="6.5" stroke="#60A5FA" strokeOpacity="0.35" />
      <ellipse cx="14" cy="10.2" rx="7" ry="2.7" fill="#FFFFFF" />
      <path
        d="M7 10.2V15.6C7 17.09 10.13 18.3 14 18.3"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M21 10.2V13.6"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M7 15.6V21C7 22.49 10.13 23.7 14 23.7"
        stroke="#93C5FD"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M17.5 16L22 19.75L17.5 23.5"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M22.8 23.5H26"
        stroke="#7DD3FC"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
