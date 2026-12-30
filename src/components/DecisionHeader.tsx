interface DecisionHeaderProps {
  text: string;
}

export default function DecisionHeader({ text }: DecisionHeaderProps) {
  return (
    <div className="flex items-start gap-2 pt-2 sm:pt-4">
      <svg
        className="w-5 h-5 mt-1 flex-shrink-0 text-primary"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path d="M16 3h5v5M8 3H3v5M21 3l-7.5 7.5A5 5 0 0 0 12 14v7M3 3l7.5 7.5" />
      </svg>
      <h2 className="min-w-0 text-lg font-semibold text-foreground text-pretty break-words">
        {text}
      </h2>
    </div>
  );
}
