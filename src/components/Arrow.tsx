interface ArrowProps {
  className?: string;
}

/** An arrow that is equally thick at every length. */
export default function Arrow({ className = "w-4" }: ArrowProps) {
  return (
    <span
      aria-hidden="true"
      className={`${className} relative flex h-2.5 shrink-0 items-center text-foreground`}
    >
      <span className="h-0.5 w-full rounded-full bg-current" />
      <svg
        viewBox="0 0 10 10"
        className="absolute right-0 size-2.5 fill-none stroke-current stroke-2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 1 L9 5 L5 9" />
      </svg>
    </span>
  );
}
