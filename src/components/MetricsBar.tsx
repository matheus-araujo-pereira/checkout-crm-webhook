"use client";

import {
  Activity,
  DollarSign,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Users,
} from "lucide-react";
import type { DashboardMetrics } from "@/types/checkout-crm";
import { formatCurrencyCents } from "@/lib/formatters";

interface MetricsBarProps {
  metrics: DashboardMetrics;
}

export function MetricsBar({ metrics }: MetricsBarProps) {
  const abandonedAndRefused = metrics.abandoned_count + metrics.refused_count;

  const cards = [
    {
      id: "receita",
      label: "Receita Aprovada",
      value: formatCurrencyCents(metrics.net_revenue_cents),
      helper: `Bruta ${formatCurrencyCents(metrics.gross_revenue_cents)} • ${metrics.paid_count} paga${metrics.paid_count === 1 ? "" : "s"}`,
      icon: DollarSign,
      accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    },
    {
      id: "contatos",
      label: "Contatos no CRM",
      value: String(metrics.total_crm_contacts),
      helper: `${metrics.segment_breakdown.VIP} VIP • ${metrics.synced_contacts_count} sincronizados`,
      icon: Users,
      accent: "text-sky-400 bg-sky-500/10 border-sky-500/20",
    },
    {
      id: "pre-checkout",
      label: "Pré-Checkout / Abandono",
      value: `${metrics.pre_checkout_count} / ${abandonedAndRefused}`,
      helper: `${metrics.total_sessions} sessões totais • ${metrics.abandonment_rate_percent}% abandono`,
      icon: ShoppingCart,
      accent: "text-amber-400 bg-amber-500/10 border-amber-500/20",
    },
    {
      id: "conversao",
      label: "Taxa de Conversão",
      value: `${metrics.conversion_rate_percent.toFixed(1).replace(".", ",")}%`,
      helper: `${metrics.paid_count} convertidas de ${metrics.total_sessions} sessões`,
      icon: TrendingUp,
      accent: "text-indigo-400 bg-indigo-500/10 border-indigo-500/20",
    },
    {
      id: "idempotencia",
      label: "Idempotência Ativa / Duplicatas",
      value: `${metrics.duplicates_blocked} bloqueada${metrics.duplicates_blocked === 1 ? "" : "s"}`,
      helper: `${metrics.webhooks_processed} processados • ${metrics.invalid_signatures_blocked} 401 HMAC`,
      icon: ShieldCheck,
      accent: "text-teal-400 bg-teal-500/10 border-teal-500/20",
    },
  ];

  return (
    <section aria-label="Indicadores principais do funil e webhooks">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-slate-400">
          <Activity className="h-3.5 w-3.5 text-emerald-400" />
          <span>Telemetria em Tempo Real</span>
        </div>
        <span className="text-xs text-slate-500">
          {metrics.total_webhooks_received} webhooks auditados
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <article
              key={card.id}
              data-testid={`metric-card-${card.id}`}
              className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 shadow-sm backdrop-blur-sm transition hover:border-slate-700/90"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-medium text-slate-400">
                  {card.label}
                </p>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${card.accent}`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </div>

              <div className="mt-3">
                <p className="text-xl font-semibold tracking-tight text-white tabular-nums">
                  {card.value}
                </p>
                <p className="mt-1 text-xs leading-snug text-slate-400">
                  {card.helper}
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
