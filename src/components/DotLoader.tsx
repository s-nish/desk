/** Working: a 3×3 grid of dots with a wave across it. CSS only, so many can run at once.
 *  Takes the text color; what's working is said by the text beside it. */
export function DotLoader({ size = 12 }: { size?: number }) {
  return (
    <span className="dot-loader" style={{ width: size, height: size }} aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => <i key={i} style={{ animationDelay: `${((i % 3) + Math.floor(i / 3)) * 130 - 1300}ms` }} />)}
    </span>
  );
}
