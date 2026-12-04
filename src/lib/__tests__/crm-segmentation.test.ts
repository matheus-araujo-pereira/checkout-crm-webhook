import { describe, expect, it } from "vitest";
import {
  calculateDashboardMetrics,
  computeCrmSegment,
  computeCrmTags,
  VIP_ORDERS_THRESHOLD,
  VIP_SPENT_THRESHOLD_CENTS,
} from "@/lib/crm-segmentation";
import { createSeedState } from "@/lib/seed-data";

describe("crm-segmentation", () => {
  describe("computeCrmSegment", () => {
    it("classifica como Lead Pré-Checkout quando não há compra nem abandono", () => {
      expect(
        computeCrmSegment({
          ordersCount: 0,
          totalSpentCents: 0,
          lastRelevantEvent: "pre_checkout",
        }),
      ).toBe("Lead Pré-Checkout");
    });

    it("classifica como Carrinho Abandonado quando há abandono ou pagamento recusado sem compra aprovada", () => {
      expect(
        computeCrmSegment({
          ordersCount: 0,
          totalSpentCents: 0,
          lastRelevantEvent: "checkout.abandoned",
        }),
      ).toBe("Carrinho Abandonado");

      expect(
        computeCrmSegment({
          ordersCount: 0,
          totalSpentCents: 0,
          lastRelevantEvent: "payment.refused",
        }),
      ).toBe("Carrinho Abandonado");

      expect(
        computeCrmSegment({
          ordersCount: 0,
          totalSpentCents: 0,
          hasAbandonedOrRefusedSession: true,
        }),
      ).toBe("Carrinho Abandonado");
    });

    it("classifica como Cliente Ativo com 1 pedido aprovado abaixo do limite VIP", () => {
      expect(
        computeCrmSegment({
          ordersCount: 1,
          totalSpentCents: 149700,
          lastRelevantEvent: "payment.approved",
        }),
      ).toBe("Cliente Ativo");
    });

    it("classifica como VIP quando total gasto >= R$ 2.500,00 ou pedidos >= 2", () => {
      expect(
        computeCrmSegment({
          ordersCount: 1,
          totalSpentCents: VIP_SPENT_THRESHOLD_CENTS,
          lastRelevantEvent: "payment.approved",
        }),
      ).toBe("VIP");

      expect(
        computeCrmSegment({
          ordersCount: VIP_ORDERS_THRESHOLD,
          totalSpentCents: 99400,
          lastRelevantEvent: "payment.approved",
        }),
      ).toBe("VIP");
    });

    it("classifica como Reembolsado quando último evento de pagamento foi reembolso sem nova compra ativa posterior", () => {
      expect(
        computeCrmSegment({
          ordersCount: 0,
          totalSpentCents: 0,
          lastRelevantEvent: "payment.refunded",
          hasActivePurchaseAfterRefund: false,
        }),
      ).toBe("Reembolsado");
    });

    it("retorna para Cliente Ativo/VIP quando há nova compra aprovada após reembolso", () => {
      expect(
        computeCrmSegment({
          ordersCount: 1,
          totalSpentCents: 299700,
          lastRelevantEvent: "payment.approved",
          hasActivePurchaseAfterRefund: true,
        }),
      ).toBe("VIP");
    });
  });

  describe("computeCrmTags", () => {
    it("gera tags corretas por segmento e preserva utm_source normalizada", () => {
      const preTags = computeCrmTags({
        segment: "Lead Pré-Checkout",
        utmSource: "Meta Ads",
      });
      expect(preTags).toEqual(["pré-checkout", "utm:meta-ads"]);

      const abandonedTags = computeCrmTags({
        segment: "Carrinho Abandonado",
        existingTags: preTags,
        lastRelevantEvent: "payment.refused",
      });
      expect(abandonedTags).toContain("abandono-carrinho");
      expect(abandonedTags).toContain("pagamento-recusado");
      expect(abandonedTags).toContain("utm:meta-ads");
      expect(abandonedTags).not.toContain("pré-checkout");

      const vipTags = computeCrmTags({
        segment: "VIP",
        existingTags: abandonedTags,
        totalSpentCents: 299700,
      });
      expect(vipTags).toEqual(
        expect.arrayContaining([
          "comprador",
          "ativo",
          "vip",
          "high-ticket",
          "utm:meta-ads",
        ]),
      );
      expect(vipTags).not.toContain("abandono-carrinho");
      expect(vipTags).not.toContain("pagamento-recusado");

      const refundTags = computeCrmTags({
        segment: "Reembolsado",
        existingTags: vipTags,
      });
      expect(refundTags).toContain("reembolso");
      expect(refundTags).toContain("utm:meta-ads");
      expect(refundTags).not.toContain("ativo");
      expect(refundTags).not.toContain("vip");
    });
  });

  describe("calculateDashboardMetrics", () => {
    it("calcula métricas coerentes a partir do estado inicial da vitrine", () => {
      const seed = createSeedState();
      const metrics = calculateDashboardMetrics(seed);

      expect(metrics.total_sessions).toBe(7);
      expect(metrics.paid_count).toBe(3);
      expect(metrics.pre_checkout_count).toBe(1);
      expect(metrics.abandoned_count).toBe(1);
      expect(metrics.refused_count).toBe(1);
      expect(metrics.refunded_count).toBe(1);
      expect(metrics.net_revenue_cents).toBe(499100);
      expect(metrics.gross_revenue_cents).toBe(548800);
      expect(metrics.conversion_rate_percent).toBe(42.9);
      expect(metrics.total_crm_contacts).toBe(6);
      expect(metrics.synced_contacts_count).toBe(6);
      expect(metrics.duplicates_blocked).toBe(1);
      expect(metrics.invalid_signatures_blocked).toBe(1);
      expect(metrics.segment_breakdown).toEqual({
        "Lead Pré-Checkout": 1,
        "Carrinho Abandonado": 2,
        "Cliente Ativo": 1,
        Reembolsado: 1,
        VIP: 1,
      });
    });
  });
});
