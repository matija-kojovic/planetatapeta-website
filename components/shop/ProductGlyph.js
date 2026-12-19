// Line drawings standing in for products that have no photography yet
// (printed stickers). Drawn in the dimension-line language,
// so they read as technical sketches rather than decoration.

export function StickerSheetGlyph({ className = "" }) {
  const cells = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) cells.push([58 + col * 30, 58 + row * 30]);
  return (
    <svg viewBox="0 0 200 200" className={className} role="img" aria-label="Skica: tabak sa nalepnicama">
      <rect x="40" y="40" width="120" height="120" fill="#fffcf8" stroke="#26352e" strokeWidth="1.5" />
      {cells.map(([x, y], i) => (
        <rect key={i} x={x - 1} y={y - 1} width="24" height="24" rx="6" fill={i === 4 ? "#285448" : "none"} stroke="#26352e" strokeWidth="1.25" />
      ))}
      <path d="M57 176h24M57 171v10M81 171v10" stroke="#b38b59" strokeWidth="1" />
    </svg>
  );
}
