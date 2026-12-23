import { forwardRef } from "react";
import { cn } from "@/lib/utils";

const Input = forwardRef(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "flex h-10 w-full rounded-lg border border-white/[0.08] bg-[#0e1424] px-3 py-2 text-sm text-[#eef0f5] placeholder:text-[#7a8296] transition-[border-color,background-color] duration-150 focus-visible:outline-none focus-visible:border-[#6366f1] disabled:cursor-not-allowed disabled:opacity-50",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export { Input };
