import { describe, expect, it } from "vitest";
import { createSeedState } from "@/lib/seed-data";
import {
  computeWebhookSignature,
  DEFAULT_WEBHOOK_SECRET,
  processCheckoutWebhook,
  verifyWebhookSignature,
} from "@/lib/webhook-engine";

describe("webhook-engine", () => {
  describe("HMAC-SHA256 signature helpers", () => {
    it("gera e valida assinatura HMAC-SHA256 com e sem prefixo sha256=", () => {
      const rawBody = JSON.stringify({
        event_id: "evt_hmac_001",
        event_type: "payment.approved",
      });
      const signature = computeWebhookSignature(
        rawBody,
        DEFAULT_WEBHOOK_SECRET,
      );

      expect(signature.startsWith("sha256=")).toBe(true);
      expect(
        verifyWebhookSignature(rawBody, signature, DEFAULT_WEBHOOK_SECRET),
      ).toBe(true);
      expect(
        verifyWebhookSignature(
          rawBody,
          signature.replace("sha256=", ""),
          DEFAULT_WEBHOOK_SECRET,
        ),
      ).toBe(true);
    });

    it("rejeita assinatura adulterada, ausente ou com secret divergente", () => {
      const rawBody = JSON.stringify({ event_id: "evt_hmac_002" });
      const validSig = computeWebhookSignature(rawBody, DEFAULT_WEBHOOK_SECRET);

      expect(verifyWebhookSignature(rawBody, "", DEFAULT_WEBHOOK_SECRET)).toBe(
        false,
      );
      expect(
        verifyWebhookSignature(rawBody, "sha256=invalida", DEFAULT_WEBHOOK_SECRET),
      ).toBe(false);
      expect(
        verifyWebhookSignature(`${rawBody} `, validSig, DEFAULT_WEBHOOK_SECRET),
      ).toBe(false);
      expect(
        verifyWebhookSignature(rawBody, validSig, "whsec_outro_segredo"),
      ).toBe(false);
    });
  });

  describe("processCheckoutWebhook", () => {
    it("bloqueia webhook com assinatura inválida retornando HTTP 401 e sem alterar sessão ou CRM", async () => {
      const store = createSeedState();
      const beforeRevenue = store.contacts.reduce(
        (sum, c) => sum + c.total_spent_cents,
        0,
      );

      const payload = {
        event_id: "evt_invalid_sig_001",
        event_type: "payment.approved" as const,
        session_code: "CHK-2026-107",
        amount_cents: 450000,
      };
      const rawBody = JSON.stringify(payload);

      const result = await processCheckoutWebhook(store, {
        payload,
        rawBody,
        signatureHeader:
          "sha256=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      });

      expect(result.ok).toBe(false);
      expect(result.http_status).toBe(401);
      expect(result.signature_valid).toBe(false);
      expect(result.processing_status).toBe("invalid_signature");
      expect(store.webhookEvents[0]?.processing_status).toBe(
        "invalid_signature",
      );

      const session = store.sessions.find(
        (s) => s.session_code === "CHK-2026-107",
      );
      expect(session?.status).toBe("pre_checkout");

      const afterRevenue = store.contacts.reduce(
        (sum, c) => sum + c.total_spent_cents,
        0,
      );
      expect(afterRevenue).toBe(beforeRevenue);
    });

    it("processa payment.approved e bloqueia reenvio duplicado por idempotência sem somar novamente", async () => {
      const store = createSeedState();
      const payload = {
        event_id: "evt_idemp_approval_107",
        event_type: "payment.approved" as const,
        session_code: "CHK-2026-107",
        amount_cents: 450000,
        payment_method: "pix" as const,
      };
      const rawBody = JSON.stringify(payload);
      const signature = computeWebhookSignature(rawBody);

      const first = await processCheckoutWebhook(store, {
        payload,
        rawBody,
        signatureHeader: signature,
      });

      expect(first.ok).toBe(true);
      expect(first.http_status).toBe(201);
      expect(first.processing_status).toBe("processed");
      expect(first.idempotent_replay).toBe(false);
      expect(first.session?.status).toBe("paid");
      expect(first.contact?.segment).toBe("VIP");
      expect(first.contact?.total_spent_cents).toBe(450000);
      expect(first.contact?.orders_count).toBe(1);

      const second = await processCheckoutWebhook(store, {
        payload,
        rawBody,
        signatureHeader: signature,
      });

      expect(second.ok).toBe(true);
      expect(second.http_status).toBe(200);
      expect(second.processing_status).toBe("duplicate_ignored");
      expect(second.idempotent_replay).toBe(true);
      expect(second.idempotent_duplicate).toBe(true);
      expect(second.contact?.total_spent_cents).toBe(450000);
      expect(second.contact?.orders_count).toBe(1);
    });

    it("processa checkout.abandoned, payment.refused e payment.refunded atualizando sessão e segmento CRM", async () => {
      const store = createSeedState();

      // 1. checkout.abandoned na sessão pré-checkout CHK-2026-107
      const abandonPayload = {
        event_id: "evt_abandon_107",
        event_type: "checkout.abandoned" as const,
        session_code: "CHK-2026-107",
      };
      const abandonRaw = JSON.stringify(abandonPayload);
      const abandonResult = await processCheckoutWebhook(store, {
        payload: abandonPayload,
        rawBody: abandonRaw,
        signatureHeader: computeWebhookSignature(abandonRaw),
      });

      expect(abandonResult.processing_status).toBe("processed");
      expect(abandonResult.session?.status).toBe("abandoned");
      expect(abandonResult.contact?.segment).toBe("Carrinho Abandonado");

      // 2. payment.refused para novo lead via e-mail direto
      const refusedPayload = {
        event_id: "evt_refused_direct_001",
        event_type: "payment.refused" as const,
        email: "novo.lead@empresa.com.br",
        full_name: "Carlos Eduardo",
        offer_slug: "funil-automacao-pro",
        amount_cents: 149700,
        failure_reason: "Cartão expirado",
      };
      const refusedRaw = JSON.stringify(refusedPayload);
      const refusedResult = await processCheckoutWebhook(store, {
        payload: refusedPayload,
        rawBody: refusedRaw,
        signatureHeader: computeWebhookSignature(refusedRaw),
      });

      expect(refusedResult.processing_status).toBe("processed");
      expect(refusedResult.contact?.segment).toBe("Carrinho Abandonado");
      expect(refusedResult.contact?.tags).toContain("pagamento-recusado");

      // 3. payment.refunded para Lucas Ferreira (CHK-2026-103)
      const refundPayload = {
        event_id: "evt_refund_103",
        event_type: "payment.refunded" as const,
        session_code: "CHK-2026-103",
        amount_cents: 149700,
        refund_reason: "Cancelamento solicitado pelo cliente",
      };
      const refundRaw = JSON.stringify(refundPayload);
      const refundResult = await processCheckoutWebhook(store, {
        payload: refundPayload,
        rawBody: refundRaw,
        signatureHeader: computeWebhookSignature(refundRaw),
      });

      expect(refundResult.processing_status).toBe("processed");
      expect(refundResult.session?.status).toBe("refunded");
      expect(refundResult.contact?.segment).toBe("Reembolsado");
      expect(refundResult.contact?.total_spent_cents).toBe(0);
      expect(refundResult.contact?.orders_count).toBe(0);
    });
  });
});
