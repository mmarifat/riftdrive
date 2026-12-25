import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** An SVG drawn at the exact size of the room it gets. */
export function Plot({ label, children }: { label: string; children: (width: number, height: number) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [[width, height], setSize] = useState([0, 0]);
  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => setSize([element.clientWidth, element.clientHeight]);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className="stats-plot">
      {width > 60 && height > 50 && (
        <svg width={width} height={height} role="img" aria-label={label}>
          {children(width, height)}
        </svg>
      )}
    </div>
  );
}
