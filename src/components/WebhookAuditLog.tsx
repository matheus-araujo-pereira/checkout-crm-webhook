"use client";

import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  FileJson2,
  Loader2,
  Repeat,
  ShieldCheck,
} from "lucide-react";
import type {
  DemoStateSnapshot,
  WebhookEventLog,
  WebhookProcessingStatus,
} from "@/types/checkout-crm";
import type { UiFeedback } from "@/components/PreCheckoutFlow";
import {
  formatDateTimePtBr,
  getWebhookStatusBadge,
} from "@/lib/formatters";

interface WebhookAuditLogProps {
  webhookEvents: WebhookEventLog[];
  onStateUpdated: (
    nextState: DemoStateSnapshot,
    feedback?: UiFeedback,
  ) => void;
}

type StatusFilter = "all" | WebhookProcessingStatus;

const FILTER_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "processed", label: "Processados" },
  { value: "duplicate_ignored", label: "Duplicatas Bloqueadas" },
  { value: "invalid_signature", label: "Assinatura Inválida" },
  { value: "session_not_found", label: "Sessão Não Encontrada" },
];

export function WebhookAuditLog({
  webhookEvents,
  onStateUpdated,
}: WebhookAuditLogProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expandedId, setExpandedId] = useState<string | null>(
    webhookEvents[0]?.id ?? null,
  );
  const [reprocessingId, setReprocessingId] = useState<string | null>(null);

  const filteredEvents = useMemo(() => {
    if (statusFilter === "all") return webhookEvents;
    return webhookEvents.filter(
      (item) => item.processing_status === statusFilter,
    );
  }, [statusFilter, webhookEvents]);

  async function handleReprocess(log: WebhookEventLog) {
    setReprocessingId(log.id);
    try {
      const response = await fetch(
        `/api/webhooks/${encodeURIComponent(log.event_id)}/reprocess`,
        { method: "POST" },
      );
      const data = await response.json();

      if (data.state) {
        const result = data.result;
        const isDuplicate =
          result?.idempotent_replay ||
          result?.processing_status === "duplicate_ignored";

        onStateUpdated(data.state as DemoStateSnapshot, {
          tone: isDuplicate ? "warning" : response.ok ? "success" : "error",
          title: isDuplicate
            ? `Reenvio bloqueado por idempotência (${log.event_id})`
            : response.ok
              ? `Evento reprocessado (${log.event_id})`
              : `Falha ao reprocessar (${log.event_id})`,
          detail:
            result?.message ||
            data.error ||
            "Reprocessamento concluído no motor de webhooks.",
        });
      }
    } finally {
      setReprocessingId(null);
    }
  }

  return (
    <section
      aria-labelledby="audit-log-heading"
      className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 shadow-sm backdrop-blur-sm sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-medium text-teal-300">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            <span>Auditoria &amp; Idempotência</span>
          </div>
          <h2
            id="audit-log-heading"
            className="mt-2 text-lg font-semibold text-white"
          >
            Trilha de Auditoria de Webhooks ({filteredEvents.length})
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Inspecione headers, payload bruto JSONB e reenvie qualquer{" "}
            <code className="font-mono text-xs text-slate-200">event_id</code>{" "}
            para comprovar o bloqueio de duplicatas.
          </p>
        </div>

        <div
          role="group"
          aria-label="Filtrar webhooks por status de processamento"
          className="flex flex-wrap gap-1.5"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(opt.value)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? "border-teal-500/50 bg-teal-500/15 text-teal-200"
                    : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {filteredEvents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/50 p-6 text-center text-sm text-slate-400">
          Nenhum webhook encontrado para o filtro selecionado.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredEvents.map((log) => {
            const badge = getWebhookStatusBadge(log.processing_status);
            const isExpanded = expandedId === log.id;
            const isReprocessing = reprocessingId === log.id;

            return (
              <article
                key={log.id}
                data-testid={`webhook-log-${log.event_id}`}
                className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/70 transition hover:border-slate-700"
              >
                <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="font-mono text-xs font-semibold text-white">
                        {log.event_id}
                      </code>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span className="rounded bg-slate-800/90 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                        {log.event_type}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                      <span>
                        Sessão:{" "}
                        <code className="font-mono text-slate-200">
                          {log.session_code || "direto"}
                        </code>
                      </span>
                      <span>
                        HMAC:{" "}
                        <strong
                          className={
                            log.signature_valid
                              ? "text-emerald-300"
                              : "text-rose-300"
                          }
                        >
                          {log.signature_valid ? "válida" : "inválida"}
                        </strong>
                      </span>
                      <span>{formatDateTimePtBr(log.created_at)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleReprocess(log)}
                      disabled={isReprocessing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isReprocessing ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Reenviar / Testar Idempotência
                    </button>

                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() =>
                        setExpandedId(isExpanded ? null : log.id)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:text-white"
                    >
                      <FileJson2 className="h-3.5 w-3.5" aria-hidden="true" />
                      JSON
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="grid gap-3 border-t border-slate-800/80 bg-slate-950 p-3.5 lg:grid-cols-2">
                    <div className="min-w-0">
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        headers_json
                      </p>
                      <pre className="max-h-56 overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/80 p-3 font-mono text-[11px] leading-relaxed text-sky-200">
                        {JSON.stringify(log.headers_json, null, 2)}
                      </pre>
                    </div>
                    <div className="min-w-0">
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        payload_json
                      </p>
                      <pre className="max-h-56 overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/80 p-3 font-mono text-[11px] leading-relaxed text-emerald-200">
                        {JSON.stringify(log.payload_json, null, 2)}
                      </pre>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
