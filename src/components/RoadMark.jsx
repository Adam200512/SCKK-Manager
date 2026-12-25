// A logó útsávjai kinagyítva, sík színekkel (bejelentkező képernyő)
export default function RoadMark({ className = '' }) {
  return (
    <svg viewBox="0 0 640 760" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
      <rect width="640" height="760" fill="#d8131b" />
      <path d="M-20 470C120 300 350 176 660 150V206C380 236 170 356 -20 590Z" fill="#a90d14" />
      <path d="M-20 520C150 330 370 220 660 190V262C430 300 200 470 70 780H-20Z" fill="#f3f3f1" />
      <path d="M100 780C220 500 420 320 660 278V352C500 396 350 560 290 780Z" fill="#d8131b" />
      <path d="M290 780C350 560 500 396 660 352V420C540 470 440 610 410 780Z" fill="#f3f3f1" />
      <path d="M410 780C440 610 540 470 660 420V780Z" fill="#2f3234" />
    </svg>
  );
}
