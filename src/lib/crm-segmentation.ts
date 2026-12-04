import type {
  CrmSegment,
  DashboardMetrics,
  DemoStoreState,
  SegmentBreakdown,
  WebhookEventType,
} from "@/types/checkout-crm";

/** Limite de gasto acumulado em centavos para qualificação automática como VIP (R$ 2.500,00). */
export const VIP_SPENT_THRESHOLD_CENTS = 250_000;

/** Quantidade mínima de compras aprovadas para qualificação automática como VIP. */
export const VIP_ORDERS_THRESHOLD = 2;

export type RelevantLifecycleEvent = "pre_checkout" | WebhookEventType;

export interface SegmentEvaluationInput {
  ordersCount: number;
  totalSpentCents: number;
  lastRelevantEvent?: RelevantLifecycleEvent | null;
  hasAbandonedOrRefusedSession?: boolean;
  hasActivePurchaseAfterRefund?: boolean;
}

/**
 * Calcula o segmento oficial do contato no CRM com base nas regras de negócio:
 * - `Reembolsado`: último evento relevante de pagamento foi reembolso e não há
 *   nova compra ativa posterior.
 * - `VIP`: `total_spent_cents >= 250000` (R$ 2.500,00+) ou `orders_count >= 2`
 *   com pagamento aprovado.
 * - `Cliente Ativo`: possui ao menos 1 compra aprovada (`orders_count >= 1`)
 *   e não está apenas reembolsado.
 * - `Carrinho Abandonado`: sessão em `abandoned` ou `refused` sem compra aprovada.
 * - `Lead Pré-Checkout`: capturado no pré-checkout sem compra aprovada nem abandono.
 */
export function computeCrmSegment(input: SegmentEvaluationInput): CrmSegment {
  const ordersCount = Math.max(0, input.ordersCount);
  const totalSpentCents = Math.max(0, input.totalSpentCents);

  if (
    input.lastRelevantEvent === "payment.refunded" &&
    !input.hasActivePurchaseAfterRefund
  ) {
    return "Reembolsado";
  }

  if (
    ordersCount >= 1 &&
    (totalSpentCents >= VIP_SPENT_THRESHOLD_CENTS ||
      ordersCount >= VIP_ORDERS_THRESHOLD)
  ) {
    return "VIP";
  }

  if (ordersCount >= 1) {
    return "Cliente Ativo";
  }

  if (
    input.lastRelevantEvent === "checkout.abandoned" ||
    input.lastRelevantEvent === "payment.refused" ||
    input.hasAbandonedOrRefusedSession
  ) {
    return "Carrinho Abandonado";
  }

  return "Lead Pré-Checkout";
}

export interface TagEvaluationInput {
  segment: CrmSegment;
  existingTags?: string[];
  utmSource?: string | null;
  totalSpentCents?: number;
  lastRelevantEvent?: RelevantLifecycleEvent | null;
}

const MUTUALLY_EXCLUSIVE_LIFECYCLE_TAGS = new Set([
  "pré-checkout",
  "abandono-carrinho",
  "pagamento-recusado",
  "comprador",
  "ativo",
  "vip",
  "high-ticket",
  "reembolso",
]);

function normalizeUtmTag(utmSource?: string | null): string | null {
  if (!utmSource) return null;
  const cleaned = utmSource
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned ? `utm:${cleaned}` : null;
}

/**
 * Recalcula as tags automáticas do contato preservando tags de campanha/origem
 * (`utm:*`) e mantendo consistência com o segmento atual.
 */
export function computeCrmTags(input: TagEvaluationInput): string[] {
  const preserved = (input.existingTags ?? []).filter(
    (tag) => !MUTUALLY_EXCLUSIVE_LIFECYCLE_TAGS.has(tag),
  );

  const lifecycleTags: string[] = [];

  switch (input.segment) {
    case "Lead Pré-Checkout":
      lifecycleTags.push("pré-checkout");
      break;
    case "Carrinho Abandonado":
      lifecycleTags.push("abandono-carrinho");
      if (input.lastRelevantEvent === "payment.refused") {
        lifecycleTags.push("pagamento-recusado");
      }
      break;
    case "Cliente Ativo":
      lifecycleTags.push("comprador", "ativo");
      break;
    case "VIP":
      lifecycleTags.push("comprador", "ativo", "vip");
      if ((input.totalSpentCents ?? 0) >= VIP_SPENT_THRESHOLD_CENTS) {
        lifecycleTags.push("high-ticket");
      }
      break;
    case "Reembolsado":
      lifecycleTags.push("reembolso");
      break;
  }

  const utmTag = normalizeUtmTag(input.utmSource);
  const merged = [...lifecycleTags, ...preserved, ...(utmTag ? [utmTag] : [])];

  return Array.from(new Set(merged));
}

/**
 * Consolida todas as métricas operacionais, financeiras, de idempotência
 * e de segmentação do dashboard a partir do estado atual.
 */
export function calculateDashboardMetrics(
  state: DemoStoreState,
): DashboardMetrics {
  const segmentBreakdown: SegmentBreakdown = {
    "Lead Pré-Checkout": 0,
    "Carrinho Abandonado": 0,
    "Cliente Ativo": 0,
    Reembolsado: 0,
    VIP: 0,
  };

  let syncedContactsCount = 0;
  let contactsNetRevenueCents = 0;

  for (const contact of state.contacts) {
    segmentBreakdown[contact.segment] += 1;
    if (contact.crm_sync_status === "synced") {
      syncedContactsCount += 1;
    }
    contactsNetRevenueCents += Math.max(0, contact.total_spent_cents);
  }

  let preCheckoutCount = 0;
  let abandonedCount = 0;
  let paidCount = 0;
  let refusedCount = 0;
  let refundedCount = 0;
  let refundedSessionsRevenueCents = 0;

  for (const session of state.sessions) {
    switch (session.status) {
      case "pre_checkout":
        preCheckoutCount += 1;
        break;
      case "abandoned":
        abandonedCount += 1;
        break;
      case "paid":
        paidCount += 1;
        break;
      case "refused":
        refusedCount += 1;
        break;
      case "refunded":
        refundedCount += 1;
        refundedSessionsRevenueCents += Math.max(0, session.amount_cents);
        break;
    }
  }

  let webhooksProcessed = 0;
  let duplicatesBlocked = 0;
  let invalidSignaturesBlocked = 0;

  for (const log of state.webhookEvents) {
    if (log.processing_status === "processed") {
      webhooksProcessed += 1;
    } else if (log.processing_status === "duplicate_ignored") {
      duplicatesBlocked += 1;
    } else if (log.processing_status === "invalid_signature") {
      invalidSignaturesBlocked += 1;
    }
  }

  const totalSessions = state.sessions.length;
  const conversionRatePercent =
    totalSessions > 0
      ? Number(((paidCount / totalSessions) * 100).toFixed(1))
      : 0;
  const abandonmentRatePercent =
    totalSessions > 0
      ? Number((((abandonedCount + refusedCount) / totalSessions) * 100).toFixed(1))
      : 0;

  const netRevenueCents = contactsNetRevenueCents;
  const grossRevenueCents = netRevenueCents + refundedSessionsRevenueCents;

  return {
    total_sessions: totalSessions,
    pre_checkout_count: preCheckoutCount,
    abandoned_count: abandonedCount,
    paid_count: paidCount,
    refused_count: refusedCount,
    refunded_count: refundedCount,
    gross_revenue_cents: grossRevenueCents,
    net_revenue_cents: netRevenueCents,
    conversion_rate_percent: conversionRatePercent,
    abandonment_rate_percent: abandonmentRatePercent,
    total_webhooks_received: state.webhookEvents.length,
    webhooks_processed: webhooksProcessed,
    duplicates_blocked: duplicatesBlocked,
    invalid_signatures_blocked: invalidSignaturesBlocked,
    total_crm_contacts: state.contacts.length,
    synced_contacts_count: syncedContactsCount,
    segment_breakdown: segmentBreakdown,
  };
}
