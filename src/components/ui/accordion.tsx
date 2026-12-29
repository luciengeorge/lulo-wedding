import { Accordion as AccordionPrimitive } from "@base-ui/react/accordion";

import { cn } from "@/lib/utils";

function Accordion({ className, ...props }: AccordionPrimitive.Root.Props) {
  return <AccordionPrimitive.Root data-slot="accordion" className={cn("flex w-full flex-col", className)} {...props} />;
}

function AccordionItem(props: AccordionPrimitive.Item.Props) {
  return <AccordionPrimitive.Item data-slot="accordion-item" {...props} />;
}

function AccordionTrigger({
  className,
  children,
  heading = "h3",
  ...props
}: AccordionPrimitive.Trigger.Props & { heading?: "h3" | "h4" }) {
  return (
    <AccordionPrimitive.Header render={heading === "h4" ? <h4 /> : <h3 />} className="flex">
      <AccordionPrimitive.Trigger
        data-slot="accordion-trigger"
        className={cn(
          "group/trigger flex min-h-12 flex-1 cursor-pointer scroll-mt-(--jump-h) items-center justify-between gap-3 text-left font-display text-bark hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink aria-expanded:text-ink",
          className,
        )}
        {...props}
      >
        {children}
        <span aria-hidden className="shrink-0 text-[22px] leading-none font-normal text-ink">
          <span className="group-aria-expanded/trigger:hidden">+</span>
          <span className="hidden group-aria-expanded/trigger:inline">−</span>
        </span>
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  );
}

function AccordionContent({
  className,
  children,
  ...props
}: Omit<AccordionPrimitive.Panel.Props, "className"> & { className?: string }) {
  return (
    <AccordionPrimitive.Panel
      data-slot="accordion-content"
      render={(props, state) => <div {...props} inert={!state.open && !state.hidden} />}
      className="h-(--accordion-panel-height) overflow-hidden data-ending-style:h-0 data-starting-style:h-0 motion-safe:transition-[height] motion-safe:duration-200 motion-safe:ease-out"
      {...props}
    >
      <div className={className}>{children}</div>
    </AccordionPrimitive.Panel>
  );
}

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent };
