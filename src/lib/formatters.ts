import type {
  CheckoutSessionStatus,
  CrmSegment,
  CrmSyncStatus,
  OfferBillingType,
  WebhookEventType,
  WebhookProcessingStatus,
} from "@/types/checkout-crm";

const brlFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const dateTimeFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const shortDateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** Formata valores em centavos para moeda BRL (ex.: `149700` -> `"R$ 1.497,00"`). */
export function formatCurrencyCents(amountCents: number): string {
  const safeValue = Number.isFinite(amountCents) ? amountCents : 0;
  return brlFormatter.format(safeValue / 100);
}

/** Formata uma ISO string para data e hora em `pt-BR`. */
export function formatDateTimePtBr(isoDate?: string | null): string {
  if (!isoDate) return "—";
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return "—";
  return dateTimeFormatter.format(parsed);
}

/** Formata uma ISO string de forma compacta (`dd/MM HH:mm`). */
export function formatShortDateTimePtBr(isoDate?: string | null): string {
  if (!isoDate) return "—";
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return "—";
  return shortDateFormatter.format(parsed);
}

export interface StatusBadgeStyle {
  label: string;
  className: string;
}

export function getSessionStatusBadge(
  status: CheckoutSessionStatus,
): StatusBadgeStyle {
  switch (status) {
    case "pre_checkout":
      return {
        label: "Pré-Checkout",
        className: "border-sky-500/30 bg-sky-500/15 text-sky-200",
      };
    case "abandoned":
      return {
        label: "Abandonado",
        className: "border-amber-500/30 bg-amber-500/15 text-amber-200",
      };
    case "paid":
      return {
        label: "Pago",
        className: "border-emerald-500/30 bg-emerald-500/15 text-emerald-200",
      };
    case "refused":
      return {
        label: "Recusado",
        className: "border-rose-500/30 bg-rose-500/15 text-rose-200",
      };
    case "refunded":
      return {
        label: "Reembolsado",
        className: "border-purple-500/30 bg-purple-500/15 text-purple-200",
      };
  }
}

export function getWebhookStatusBadge(
  status: WebhookProcessingStatus,
): StatusBadgeStyle {
  switch (status) {
    case "processed":
      return {
        label: "Processado",
        className: "border-emerald-500/30 bg-emerald-500/15 text-emerald-200",
      };
    case "duplicate_ignored":
      return {
        label: "Duplicata Bloqueada",
        className: "border-amber-500/30 bg-amber-500/15 text-amber-200",
      };
    case "invalid_signature":
      return {
        label: "Assinatura Inválida (401)",
        className: "border-rose-500/30 bg-rose-500/15 text-rose-200",
      };
    case "session_not_found":
      return {
        label: "Sessão Não Encontrada",
        className: "border-orange-500/30 bg-orange-500/15 text-orange-200",
      };
    case "error":
      return {
        label: "Erro de Validação",
        className: "border-red-500/30 bg-red-500/15 text-red-200",
      };
  }
}

export function getWebhookEventTypeLabel(eventType: WebhookEventType): string {
  switch (eventType) {
    case "checkout.abandoned":
      return "checkout.abandoned (Abandono)";
    case "payment.approved":
      return "payment.approved (Aprovado)";
    case "payment.refused":
      return "payment.refused (Recusado)";
    case "payment.refunded":
      return "payment.refunded (Reembolso)";
  }
}

export function getCrmSegmentBadge(segment: CrmSegment): StatusBadgeStyle {
  switch (segment) {
    case "VIP":
      return {
        label: "VIP",
        className: "border-amber-400/40 bg-amber-400/15 text-amber-200",
      };
    case "Cliente Ativo":
      return {
        label: "Cliente Ativo",
        className: "border-emerald-500/30 bg-emerald-500/15 text-emerald-200",
      };
    case "Carrinho Abandonado":
      return {
        label: "Carrinho Abandonado",
        className: "border-orange-500/30 bg-orange-500/15 text-orange-200",
      };
    case "Reembolsado":
      return {
        label: "Reembolsado",
        className: "border-purple-500/30 bg-purple-500/15 text-purple-200",
      };
    case "Lead Pré-Checkout":
      return {
        label: "Lead Pré-Checkout",
        className: "border-sky-500/30 bg-sky-500/15 text-sky-200",
      };
  }
}

export function getCrmSyncBadge(status: CrmSyncStatus): StatusBadgeStyle {
  switch (status) {
    case "synced":
      return {
        label: "Sincronizado",
        className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      };
    case "pending":
      return {
        label: "Pendente",
        className: "border-amber-500/30 bg-amber-500/10 text-amber-300",
      };
    case "failed":
      return {
        label: "Falha",
        className: "border-rose-500/30 bg-rose-500/10 text-rose-300",
      };
  }
}

export function getBillingTypeLabel(billingType: OfferBillingType): string {
  switch (billingType) {
    case "one_time":
      return "Pagamento único";
    case "recurring":
      return "Recorrência mensal";
    case "mentorship":
      return "Mentoria 1:1";
  }
}
