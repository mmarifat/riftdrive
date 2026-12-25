/** Light along the shoulder line of a painted door. It lies still, so a slow head unit draws it once. */
export function Backdrop() {
  return (
    <svg className="backdrop" viewBox="0 0 1000 600" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sheen" x1="0.35" y1="0" x2="0.55" y2="1">
          <stop offset="0.1" stopColor="var(--sheen)" />
          <stop offset="0.75" stopColor="var(--sheen)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="reflection" x1="0.6" y1="0" x2="0.45" y2="1">
          <stop offset="0" stopColor="var(--reflection)" />
          <stop offset="1" stopColor="var(--reflection)" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id="crease">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.6" stopColor="#fff" stopOpacity="0.32" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.08" />
        </linearGradient>
      </defs>
      <path d="M-20 392C240 330 560 372 1020 118V620H-20Z" fill="url(#sheen)" />
      <path d="M-20 392C240 330 560 372 1020 118" fill="none" stroke="url(#crease)" strokeWidth="1.5" />
      <path d="M-20 612C300 590 640 560 1020 400V620H-20Z" fill="url(#reflection)" />
      <path d="M-20 612C300 590 640 560 1020 400" fill="none" stroke="url(#crease)" strokeWidth="1" />
    </svg>
  );
}
