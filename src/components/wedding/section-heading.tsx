import { cn } from "@/lib/utils";

export const sectionWidth = "mx-auto w-full max-w-[1136px] px-6 md:px-8 lg:px-12";

export function SectionHeading({
  id,
  eyebrow,
  title,
  className,
}: {
  id: string;
  eyebrow: string;
  title: string;
  className: string;
}) {
  return (
    <header className={cn("flex flex-col gap-1 lg:gap-1.5", className)}>
      <p className="font-label text-xs leading-4 font-medium tracking-[0.16em] text-faded uppercase lg:text-[13px]">
        {eyebrow}
      </p>
      <h2
        id={id}
        className="font-title text-[44px] leading-[1.04] tracking-[-0.04em] text-balance text-ink lg:text-[60px]"
      >
        {title}
      </h2>
    </header>
  );
}
