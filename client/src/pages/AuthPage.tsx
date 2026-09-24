import { ArrowRight } from "lucide-react";
import { Link } from "wouter";

export default function AuthPage() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-[#090909] text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(232,33,39,0.13),transparent_38%)]" />
      <div className="relative mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-[#e82127]/50 bg-[#e82127]/10 shadow-[0_0_32px_rgba(232,33,39,0.18)]">
            <div className="h-4 w-4 rounded-full bg-[#e82127] shadow-[0_0_16px_rgba(232,33,39,0.8)]" />
          </div>
          <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.35em] text-[#e82127]">
            Tesla Dashcam
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">Welcome back</h1>
          <p className="mt-3 text-sm text-white/50">
            Sign in to access your dashcam viewer.
          </p>
        </div>

        <section className="rounded-2xl border border-white/10 bg-white/[0.045] p-6 shadow-2xl backdrop-blur-sm sm:p-8">
          <Link
            href="/sign-in"
            className="flex h-11 w-full items-center justify-center gap-2 rounded-md border border-white/15 bg-white/[0.07] text-sm font-medium text-white transition hover:border-white/30 hover:bg-white/[0.12]"
          >
            Continue to sign in
            <ArrowRight className="h-4 w-4" />
          </Link>
        </section>

        <p className="mt-6 text-center text-xs text-white/30">
          Local dashcam processing. Your video files stay in your browser.
        </p>
      </div>
    </main>
  );
}