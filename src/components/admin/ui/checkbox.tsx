import { forwardRef, type InputHTMLAttributes } from "react";
import { Check } from "lucide-react";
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
    <span className="relative inline-flex shrink-0">
      <input
        ref={ref}
        type="checkbox"
        className={cn(
          "peer size-[18px] cursor-pointer appearance-none rounded-[5px] border border-neutral-300 bg-white outline-none transition-[background-color,border-color,box-shadow]",
          "hover:border-neutral-400 focus-visible:ring-3 focus-visible:ring-neutral-900/15",
          "checked:border-neutral-900 checked:bg-neutral-900",
          "disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      />
      <Check
        aria-hidden="true"
        strokeWidth={3}
        className="pointer-events-none absolute inset-0 m-auto size-3 scale-50 text-white opacity-0 transition duration-150 peer-checked:scale-100 peer-checked:opacity-100"
      />
    </span>
  );
  if (!label) return box;
  return (
    <label className={cn("flex cursor-pointer items-center gap-2 text-sm", labelClassName)}>
      {box}
      {label}
    </label>
  );
});
