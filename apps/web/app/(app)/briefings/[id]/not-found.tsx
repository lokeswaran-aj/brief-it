import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function BriefingNotFound() {
  return (
    <div className="flex flex-col items-start py-12">
      <p className="text-[12.5px] font-medium tracking-wider text-muted-foreground uppercase">
        404
      </p>
      <h1 className="mt-2 font-serif text-[34px] leading-tight text-foreground">
        Briefing not found
      </h1>
      <p className="mt-2 max-w-[420px] text-[14.5px] leading-relaxed text-muted-foreground">
        This briefing doesn&apos;t exist or isn&apos;t available under your
        account.
      </p>
      <Link
        href="/dashboard"
        className={cn(
          buttonVariants({ variant: "default" }),
          "mt-6 h-10 rounded-lg bg-primary px-5 text-[14px] font-medium text-primary-foreground hover:bg-primary-hover",
        )}
      >
        Back to Today
      </Link>
    </div>
  );
}
