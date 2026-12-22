import { forwardRef } from "react";
import { cn } from "@/lib/utils";

const Input = forwardRef(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "flex h-10 w-full rounded-lg border border-[#26324b] bg-[#0e1526] px-3.5 py-2 text-sm text-slate-100 placeholder:text-[#64748b] transition-colors focus-visible:outline-none focus-visible:border-[#6366f1] focus-visible:ring-1 focus-visible:ring-[#6366f1] disabled:cursor-not-allowed disabled:opacity-50",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export { Input };
