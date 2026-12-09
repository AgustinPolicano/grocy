"use client";

import { useState, type FormEvent } from "react";
import { CookingPot, LoaderCircle } from "lucide-react";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");

    const formData = new FormData(event.currentTarget);
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: formData.get("username"),
        password: formData.get("password"),
      }),
    });
    const result = (await response.json()) as { error?: string };

    if (!response.ok) {
      setError(result.error ?? "No se pudo iniciar sesión.");
      setPending(false);
      return;
    }
    window.location.assign("/");
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-12">
      <section className="w-full max-w-sm rounded-3xl border border-line bg-surface p-7 shadow-[0_20px_60px_-40px_rgba(32,38,31,0.4)]">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-accent text-white">
          <CookingPot size={22} />
        </span>
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.16em] text-muted">
          Mi cocina
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-0.06em]">
          Qué bueno verte
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          Usá el mismo usuario y contraseña que en Grocy.
        </p>

        <form className="mt-7 space-y-4" onSubmit={submit}>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Usuario de Grocy</span>
            <input
              autoComplete="username"
              className="h-12 w-full rounded-xl border border-line bg-background px-3.5 text-sm outline-none transition focus:border-accent"
              name="username"
              required
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Contraseña de Grocy</span>
            <input
              autoComplete="current-password"
              className="h-12 w-full rounded-xl border border-line bg-background px-3.5 text-sm outline-none transition focus:border-accent"
              name="password"
              required
              type="password"
            />
          </label>
          {error && (
            <p
              className="rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-800"
              role="alert"
            >
              {error}
            </p>
          )}
          <button
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
            disabled={pending}
            type="submit"
          >
            {pending && <LoaderCircle className="animate-spin" size={17} />}
            {pending ? "Ingresando..." : "Entrar"}
          </button>
        </form>
      </section>
    </main>
  );
}
