"use client";

import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Sparkles,
  Tag,
  UserPlus,
} from "lucide-react";
import type {
  CheckoutSession,
  DemoStateSnapshot,
  OfferCatalogItem,
} from "@/types/checkout-crm";
import {
  formatCurrencyCents,
  formatShortDateTimePtBr,
  getBillingTypeLabel,
  getSessionStatusBadge,
} from "@/lib/formatters";

export interface UiFeedback {
  tone: "success" | "warning" | "error" | "info";
  title: string;
  detail: string;
}

interface PreCheckoutFlowProps {
  offers: OfferCatalogItem[];
  sessions: CheckoutSession[];
  activeSession: CheckoutSession | null;
  onSelectSession: (session: CheckoutSession) => void;
  onStateUpdated: (
    nextState: DemoStateSnapshot,
    feedback?: UiFeedback,
    selectSessionCode?: string,
  ) => void;
}

const UTM_PRESETS = {
  meta_ads: {
    label: "meta_ads",
    utm_source: "meta_ads",
    utm_medium: "paid_social",
    utm_campaign: "captura-pre-checkout-q4",
    utm_content: "video-reels-02",
  },
  google_ads: {
    label: "google_ads",
    utm_source: "google_ads",
    utm_medium: "cpc",
    utm_campaign: "search-crm-webhook",
    utm_content: "anuncio-responsivo",
  },
  org_whatsapp: {
    label: "org_whatsapp",
    utm_source: "org_whatsapp",
    utm_medium: "community",
    utm_campaign: "disparo-lista-vip",
    utm_content: "link-direto",
  },
} as const;

const SAMPLE_LEADS = [
  {
    full_name: "Fernanda Oliveira",
    email: "fernanda.oliveira@nexusops.com.br",
    whatsapp: "(11) 98765-4321",
    offer_slug: "setup-crm-webhook-api",
    ...UTM_PRESETS.google_ads,
  },
  {
    full_name: "Bruno Carvalho",
    email: "bruno.carvalho@metricaslab.io",
    whatsapp: "(21) 99412-7780",
    offer_slug: "funil-automacao-pro",
    ...UTM_PRESETS.meta_ads,
  },
  {
    full_name: "Juliana Martins",
    email: "juliana.martins@escalacrm.com.br",
    whatsapp: "(31) 99208-5519",
    offer_slug: "mentoria-implementacao-1-1",
    ...UTM_PRESETS.org_whatsapp,
  },
];

export function PreCheckoutFlow({
  offers,
  sessions,
  activeSession,
  onSelectSession,
  onStateUpdated,
}: PreCheckoutFlowProps) {
  const [selectedOfferSlug, setSelectedOfferSlug] = useState<string>(
    offers[0]?.slug ?? "funil-automacao-pro",
  );
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [utmSource, setUtmSource] = useState("meta_ads");
  const [utmMedium, setUtmMedium] = useState("paid_social");
  const [utmCampaign, setUtmCampaign] = useState("captura-pre-checkout-q4");
  const [utmContent, setUtmContent] = useState("video-reels-02");
  const [sampleIndex, setSampleIndex] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [actionLoading, setActionLoading] = useState<
    "approve" | "abandon" | null
  >(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const selectedOffer =
    offers.find((item) => item.slug === selectedOfferSlug) ?? offers[0];

  function applyUtmPreset(key: keyof typeof UTM_PRESETS) {
    const preset = UTM_PRESETS[key];
    setUtmSource(preset.utm_source);
    setUtmMedium(preset.utm_medium);
    setUtmCampaign(preset.utm_campaign);
    setUtmContent(preset.utm_content);
  }

  function fillExampleLead() {
    const sample = SAMPLE_LEADS[sampleIndex % SAMPLE_LEADS.length];
    setFullName(sample.full_name);
    setEmail(sample.email);
    setWhatsapp(sample.whatsapp);
    setSelectedOfferSlug(sample.offer_slug);
    setUtmSource(sample.utm_source);
    setUtmMedium(sample.utm_medium);
    setUtmCampaign(sample.utm_campaign);
    setUtmContent(sample.utm_content);
    setSampleIndex((prev) => prev + 1);
    setLocalError(null);
  }

  async function handlePreCheckoutSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/pre-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName,
          email,
          whatsapp,
          offer_slug: selectedOfferSlug,
          utm_source: utmSource,
          utm_medium: utmMedium,
          utm_campaign: utmCampaign,
          utm_content: utmContent,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.ok) {
        const message =
          data.error || "Não foi possível registrar a captura de pré-checkout.";
        setLocalError(message);
        onStateUpdated(
          data.state,
          {
            tone: "error",
            title: "Validação de Pré-Checkout",
            detail: message,
          },
        );
        return;
      }

      onSelectSession(data.session as CheckoutSession);
      onStateUpdated(
        data.state as DemoStateSnapshot,
        {
          tone: "success",
          title: `Sessão ${data.session.session_code} capturada no pré-checkout`,
          detail: `${data.contact.full_name} entrou no CRM como "${data.contact.segment}". Agora simule a aprovação ou abandono abaixo.`,
        },
        data.session.session_code,
      );
    } catch {
      setLocalError("Falha de rede ao enviar a captura pré-checkout.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickApprove() {
    if (!activeSession) return;
    setActionLoading("approve");

    const eventId = `evt_pay_${Date.now().toString(36)}_${Math.floor(Math.random() * 900 + 100)}`;

    try {
      const response = await fetch("/api/webhooks/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: eventId,
          event_type: "payment.approved",
          session_code: activeSession.session_code,
          email: activeSession.email,
          full_name: activeSession.full_name,
          whatsapp: activeSession.whatsapp,
          amount_cents: activeSession.amount_cents,
          offer_slug: activeSession.offer_slug,
          utm_source: activeSession.utm_source,
          payment_method: "pix",
          simulate_signature_mode: "valid",
        }),
      });

      const data = await response.json();
      if (data.state) {
        onStateUpdated(
          data.state as DemoStateSnapshot,
          {
            tone: response.ok ? "success" : "error",
            title: response.ok
              ? `Compra aprovada (${activeSession.session_code})`
              : "Falha ao aprovar compra",
            detail: data.message || "Webhook de aprovação enviado.",
          },
          activeSession.session_code,
        );
      }
    } finally {
      setActionLoading(null);
    }
  }

  async function handleQuickAbandon() {
    if (!activeSession) return;
    setActionLoading("abandon");

    try {
      const response = await fetch(
        `/api/sessions/${encodeURIComponent(activeSession.session_code)}/abandon`,
        { method: "POST" },
      );

      const data = await response.json();
      if (data.state) {
        onStateUpdated(
          data.state as DemoStateSnapshot,
          {
            tone: data.already_paid ? "info" : "warning",
            title: data.already_paid
              ? `Sessão ${activeSession.session_code} já paga`
              : `Abandono registrado (${activeSession.session_code})`,
            detail: data.message || "Status da sessão atualizado.",
          },
          activeSession.session_code,
        );
      }
    } finally {
      setActionLoading(null);
    }
  }

  const activeBadge = activeSession
    ? getSessionStatusBadge(activeSession.status)
    : null;

  return (
    <section
      aria-labelledby="pre-checkout-heading"
      className="flex flex-col rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 shadow-sm backdrop-blur-sm sm:p-6"
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
            <UserPlus className="h-3 w-3" aria-hidden="true" />
            <span>Etapa 1 — Captura Pré-Checkout</span>
          </div>
          <h2
            id="pre-checkout-heading"
            className="mt-2 text-lg font-semibold text-white"
          >
            Formulário de Captura &amp; Atribuição UTM
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Capture o lead antes do pagamento para gerar uma sessão rastreável e
            alimentar o CRM mesmo em caso de abandono.
          </p>
        </div>

        <button
          type="button"
          onClick={fillExampleLead}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/50 hover:bg-slate-800 hover:text-white"
        >
          <Sparkles className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
          Preencher Exemplo
        </button>
      </div>

      {/* Catálogo de Ofertas */}
      <fieldset className="mb-5">
        <legend className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Selecione a Oferta
        </legend>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {offers.map((offer) => {
            const isSelected = offer.slug === selectedOfferSlug;
            return (
              <button
                key={offer.slug}
                type="button"
                onClick={() => setSelectedOfferSlug(offer.slug)}
                aria-pressed={isSelected}
                className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition ${
                  isSelected
                    ? "border-emerald-500/70 bg-emerald-500/10 ring-1 ring-emerald-500/40"
                    : "border-slate-800 bg-slate-950/60 hover:border-slate-700 hover:bg-slate-900/90"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">
                    {offer.name}
                  </span>
                  {offer.badge && (
                    <span className="shrink-0 rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-200">
                      {offer.badge}
                    </span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-slate-400">
                  {offer.description}
                </p>
                <div className="mt-2.5 flex w-full items-baseline justify-between gap-2 border-t border-slate-800/80 pt-2">
                  <span className="text-sm font-semibold text-emerald-300 tabular-nums">
                    {formatCurrencyCents(offer.amount_cents)}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {getBillingTypeLabel(offer.billing_type)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Formulário de Captura */}
      <form onSubmit={handlePreCheckoutSubmit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor="precheckout-full-name"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Nome completo *
            </label>
            <input
              id="precheckout-full-name"
              name="full_name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ex.: Fernanda Oliveira"
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/80 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label
              htmlFor="precheckout-email"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              E-mail *
            </label>
            <input
              id="precheckout-email"
              name="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nome@empresa.com.br"
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/80 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label
              htmlFor="precheckout-whatsapp"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              WhatsApp
            </label>
            <input
              id="precheckout-whatsapp"
              name="whatsapp"
              type="tel"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="(11) 98765-4321"
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/80 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>
        </div>

        {/* Presets de UTM */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <Tag className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              Parâmetros UTM (Atribuição)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(Object.keys(UTM_PRESETS) as Array<keyof typeof UTM_PRESETS>).map(
                (presetKey) => (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => applyUtmPreset(presetKey)}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                      utmSource === presetKey
                        ? "border-sky-500/50 bg-sky-500/15 text-sky-200"
                        : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600 hover:text-white"
                    }`}
                  >
                    {UTM_PRESETS[presetKey].label}
                  </button>
                ),
              )}
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="precheckout-utm-source"
                className="mb-1 block text-[11px] text-slate-400"
              >
                utm_source
              </label>
              <input
                id="precheckout-utm-source"
                type="text"
                value={utmSource}
                onChange={(e) => setUtmSource(e.target.value)}
                className="w-full rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="precheckout-utm-medium"
                className="mb-1 block text-[11px] text-slate-400"
              >
                utm_medium
              </label>
              <input
                id="precheckout-utm-medium"
                type="text"
                value={utmMedium}
                onChange={(e) => setUtmMedium(e.target.value)}
                className="w-full rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="precheckout-utm-campaign"
                className="mb-1 block text-[11px] text-slate-400"
              >
                utm_campaign
              </label>
              <input
                id="precheckout-utm-campaign"
                type="text"
                value={utmCampaign}
                onChange={(e) => setUtmCampaign(e.target.value)}
                className="w-full rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="precheckout-utm-content"
                className="mb-1 block text-[11px] text-slate-400"
              >
                utm_content
              </label>
              <input
                id="precheckout-utm-content"
                type="text"
                value={utmContent}
                onChange={(e) => setUtmContent(e.target.value)}
                className="w-full rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {localError && (
          <p
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          >
            {localError}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Registrando pré-checkout...
            </>
          ) : (
            <>
              Capturar Pré-Checkout ({selectedOffer ? formatCurrencyCents(selectedOffer.amount_cents) : ""})
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      {/* Sessão Ativa e Ações Diretas */}
      {activeSession && activeBadge && (
        <div
          data-testid="active-session-panel"
          className="mt-5 rounded-xl border border-emerald-500/30 bg-slate-950/80 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Sessão Ativa Selecionada
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <code className="font-mono text-sm font-semibold text-emerald-300">
                  {activeSession.session_code}
                </code>
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${activeBadge.className}`}
                >
                  {activeBadge.label}
                </span>
              </div>
            </div>

            <span className="text-sm font-semibold text-white tabular-nums">
              {formatCurrencyCents(activeSession.amount_cents)}
            </span>
          </div>

          <div className="mt-2.5 grid gap-1 text-xs text-slate-300 sm:grid-cols-2">
            <p className="truncate">
              <span className="text-slate-500">Lead:</span>{" "}
              {activeSession.full_name}
            </p>
            <p className="truncate">
              <span className="text-slate-500">E-mail:</span>{" "}
              {activeSession.email}
            </p>
            <p className="truncate">
              <span className="text-slate-500">Oferta:</span>{" "}
              {activeSession.offer_name}
            </p>
            <p className="truncate">
              <span className="text-slate-500">Criada em:</span>{" "}
              {formatShortDateTimePtBr(activeSession.created_at)}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleQuickApprove}
              disabled={actionLoading !== null}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {actionLoading === "approve" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Simular Compra Aprovada
            </button>

            <button
              type="button"
              onClick={handleQuickAbandon}
              disabled={actionLoading !== null}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {actionLoading === "abandon" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Simular Abandono de Carrinho
            </button>
          </div>
        </div>
      )}

      {/* Sessões Recentes para Troca Rápida */}
      {sessions.length > 0 && (
        <div className="mt-4 border-t border-slate-800/80 pt-4">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Sessões Recentes ({sessions.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {sessions.slice(0, 6).map((sess) => {
              const isCurrent = activeSession?.session_code === sess.session_code;
              const badge = getSessionStatusBadge(sess.status);
              return (
                <button
                  key={sess.id}
                  type="button"
                  onClick={() => onSelectSession(sess)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition ${
                    isCurrent
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-100"
                      : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:text-white"
                  }`}
                >
                  <span className="font-mono">{sess.session_code}</span>
                  <span className={`rounded px-1 py-0.2 text-[10px] ${badge.className}`}>
                    {badge.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
