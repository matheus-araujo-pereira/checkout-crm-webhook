"use client";

import { useCallback, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Info,
  Loader2,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import type {
  CheckoutSession,
  DemoStateSnapshot,
} from "@/types/checkout-crm";
import { MetricsBar } from "@/components/MetricsBar";
import {
  PreCheckoutFlow,
  type UiFeedback,
} from "@/components/PreCheckoutFlow";
import { WebhookSimulator } from "@/components/WebhookSimulator";
import { CrmPanel } from "@/components/CrmPanel";
import { WebhookAuditLog } from "@/components/WebhookAuditLog";

interface CheckoutCrmDashboardProps {
  initialState: DemoStateSnapshot;
}

export function CheckoutCrmDashboard({
  initialState,
}: CheckoutCrmDashboardProps) {
  const [state, setState] = useState<DemoStateSnapshot>(initialState);
  const [activeSessionCode, setActiveSessionCode] = useState<string | null>(
    initialState.sessions.find((s) => s.status === "pre_checkout")
      ?.session_code ??
      initialState.sessions[0]?.session_code ??
      null,
  );
  const [feedback, setFeedback] = useState<UiFeedback | null>(null);
  const [resetting, setResetting] = useState(false);

  const activeSession: CheckoutSession | null =
    state.sessions.find((s) => s.session_code === activeSessionCode) ??
    state.sessions[0] ??
    null;

  const syncWithApiState = useCallback(async () => {
    try {
      const response = await fetch("/api/state", { cache: "no-store" });
      if (!response.ok) return;
      const fresh = (await response.json()) as DemoStateSnapshot;
      setState(fresh);
    } catch {
      // Mantém o snapshot mais recente já recebido pela mutação
    }
  }, []);

  const handleStateUpdated = useCallback(
    (
      nextState: DemoStateSnapshot | undefined,
      nextFeedback?: UiFeedback,
      selectSessionCode?: string,
    ) => {
      if (nextState) {
        setState(nextState);
      }
      if (selectSessionCode) {
        setActiveSessionCode(selectSessionCode);
      }
      if (nextFeedback) {
        setFeedback(nextFeedback);
      }
      void syncWithApiState();
    },
    [syncWithApiState],
  );

  async function handleResetDemo() {
    setResetting(true);
    try {
      const response = await fetch("/api/state/reset", { method: "POST" });
      if (response.ok) {
        const fresh = (await response.json()) as DemoStateSnapshot;
        setState(fresh);
        const firstPending =
          fresh.sessions.find((s) => s.status === "pre_checkout") ??
          fresh.sessions[0] ??
          null;
        setActiveSessionCode(firstPending?.session_code ?? null);
        setFeedback({
          tone: "info",
          title: "Dados da vitrine restaurados",
          detail:
            "Sessões, webhooks, contatos CRM e linha do tempo voltaram ao estado inicial de demonstração.",
        });
      }
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#090d16] text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.12),_transparent_45%),radial-gradient(ellipse_at_bottom_right,_rgba(56,189,248,0.1),_transparent_40%)]"
      />

      <div className="relative z-10 mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {/* Cabeçalho */}
        <header className="flex flex-col gap-4 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 shadow-sm backdrop-blur-sm lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-0.5 text-xs font-medium text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Modo Vitrine Autossuficiente ({state.mode})
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
                <Database className="h-3 w-3 text-sky-400" aria-hidden="true" />
                PostgreSQL Schema Ready
              </span>
            </div>

            <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Checkout &amp; CRM Webhook Flow
            </h1>

            <p className="max-w-3xl text-sm leading-relaxed text-slate-300">
              Fluxo completo de captura pré-checkout com UTMs, ingestão
              idempotente de webhooks assinados com HMAC-SHA256 e segmentação
              automática de contatos no CRM.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href="/api/health"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 font-mono text-xs font-medium text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-200"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              /api/health
            </a>

            <button
              type="button"
              onClick={handleResetDemo}
              disabled={resetting}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-100 transition hover:border-amber-500/50 hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {resetting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              )}
              Resetar Dados da Vitrine
            </button>
          </div>
        </header>

        {/* Banner/Toast de Feedback Acessível */}
        <div aria-live="polite" className="min-h-0">
          {feedback && (
            <div
              role="status"
              data-testid="feedback-banner"
              className={`flex items-start justify-between gap-3 rounded-xl border p-4 shadow-sm ${
                feedback.tone === "success"
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-100"
                  : feedback.tone === "warning"
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-100"
                    : feedback.tone === "error"
                      ? "border-rose-500/40 bg-rose-500/15 text-rose-100"
                      : "border-sky-500/40 bg-sky-500/15 text-sky-100"
              }`}
            >
              <div className="flex items-start gap-2.5">
                {feedback.tone === "success" ? (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300"
                    aria-hidden="true"
                  />
                ) : feedback.tone === "warning" ? (
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"
                    aria-hidden="true"
                  />
                ) : feedback.tone === "error" ? (
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0 text-rose-300"
                    aria-hidden="true"
                  />
                ) : (
                  <Info
                    className="mt-0.5 h-4 w-4 shrink-0 text-sky-300"
                    aria-hidden="true"
                  />
                )}
                <div className="text-xs leading-relaxed sm:text-sm">
                  <p className="font-semibold">{feedback.title}</p>
                  <p className="mt-0.5 opacity-90">{feedback.detail}</p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Fechar notificação"
                onClick={() => setFeedback(null)}
                className="rounded-lg p-1 opacity-75 transition hover:bg-black/20 hover:opacity-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Barra de Métricas */}
        <MetricsBar metrics={state.metrics} />

        {/* Fluxo Pré-Checkout + Simulador de Webhook */}
        <div className="grid gap-6 lg:grid-cols-2">
          <PreCheckoutFlow
            offers={state.offers}
            sessions={state.sessions}
            activeSession={activeSession}
            onSelectSession={(sess) => setActiveSessionCode(sess.session_code)}
            onStateUpdated={handleStateUpdated}
          />

          <WebhookSimulator
            offers={state.offers}
            sessions={state.sessions}
            activeSession={activeSession}
            webhookSecretHint={state.webhookSecretHint}
            onStateUpdated={handleStateUpdated}
          />
        </div>

        {/* Painel CRM + Linha do Tempo */}
        <CrmPanel
          contacts={state.contacts}
          timelineEvents={state.timelineEvents}
          segmentBreakdown={state.metrics.segment_breakdown}
        />

        {/* Trilha de Auditoria de Webhooks */}
        <WebhookAuditLog
          webhookEvents={state.webhookEvents}
          onStateUpdated={handleStateUpdated}
        />

        {/* Rodapé */}
        <footer className="flex flex-col items-center justify-between gap-2 border-t border-slate-800/80 pt-4 text-xs text-slate-500 sm:flex-row">
          <p>
            Portfólio Matheus Araujo Pereira — Projeto 4 (
            <code className="font-mono text-slate-300">
              checkout-crm-webhook
            </code>
            )
          </p>
          <p>
            Schema de produção documentado em{" "}
            <code className="font-mono text-slate-300">
              supabase/schema.sql
            </code>
          </p>
        </footer>
      </div>
    </div>
  );
}
