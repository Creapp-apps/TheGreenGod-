import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /** Texto a la derecha del checkbox. */
  label?: React.ReactNode;
  labelClassName?: string;
};

// Checkbox con la estética del panel. Sigue siendo un <input type="checkbox"> real:
// funciona con react-hook-form (register), <form> nativos y defaultChecked.
export const Checkbox = forwardRef<HTMLInputElement, Props>(function Checkbox(
  { className, label, labelClassName, ...props },
  ref,
) {
  const box = (
    <input
      ref={ref}
      type="checkbox"
      className={cn(
        "size-[18px] shrink-0 cursor-pointer appearance-none rounded-[5px] border border-neutral-300 bg-white bg-center bg-no-repeat outline-none transition-[background-color,border-color,box-shadow]",
        "hover:border-neutral-400 focus-visible:ring-3 focus-visible:ring-neutral-900/15",
        "checked:border-neutral-900 checked:bg-neutral-900 checked:bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 16%22 fill=%22none%22 stroke=%22white%22 stroke-width=%222.4%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22><path d=%22M3.5 8.5l3 3 6-6.5%22/></svg>')] checked:bg-[length:12px]",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
  if (!label) return box;
  return (
    <label className={cn("flex cursor-pointer items-center gap-2 text-sm", labelClassName)}>
      {box}
      {label}
    </label>
  );
});
