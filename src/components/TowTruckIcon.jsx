// Autómentő ikon lucide-stílusban (a lucide-react-ben nincs ilyen ikon)
export default function TowTruckIcon({ size = 24, strokeWidth = 2, className = '', ...props }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <path d="M2 17h2" />
      <path d="M8 17h8" />
      <path d="M20 17h1v-5l-3-4h-4v9" />
      <path d="M14 12h7" />
      <path d="M2 17v-4h12" />
      <path d="M12 13 5 4" />
      <path d="M5 4v4" />
      <path d="M5 8v1a1.5 1.5 0 0 1-3 0" />
      <circle cx="6" cy="17" r="2" />
      <circle cx="18" cy="17" r="2" />
    </svg>
  );
}
