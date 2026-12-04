import { beforeEach, describe, expect, it } from "vitest";
import {
  createPreCheckoutSession,
  getDemoStateSnapshot,
  markSessionAbandoned,
  reprocessWebhookEvent,
  resetDemoStore,
  StoreError,
} from "@/lib/demo-store";

describe("demo-store", () => {
  beforeEach(() => {
    resetDemoStore();
  });

  it("cria sessão pré-checkout, contato CRM e evento de timeline com validação", () => {
    const created = createPreCheckoutSession({
      full_name: "Patrícia Souza",
      email: "patricia.souza@operacoes.com.br",
      whatsapp: "(11) 98888-1122",
      offer_slug: "funil-automacao-pro",
      utm_source: "meta_ads",
      utm_medium: "paid_social",
      utm_campaign: "funil-teste",
    });

    expect(created.session.session_code.startsWith("CHK-2026-")).toBe(true);
    expect(created.session.status).toBe("pre_checkout");
    expect(created.session.amount_cents).toBe(149700);
    expect(created.contact.segment).toBe("Lead Pré-Checkout");
    expect(created.contact.tags).toEqual(["pré-checkout", "utm:meta_ads"]);
    expect(created.timeline_event.event_type).toBe("pre_checkout.captured");

    expect(() =>
      createPreCheckoutSession({
        full_name: "A",
        email: "email-invalido",
        offer_slug: "funil-automacao-pro",
      }),
    ).toThrowError(StoreError);
  });

  it("marca sessão pré-checkout como abandonada e atualiza segmento CRM, preservando sessões já pagas", () => {
    const abandoned = markSessionAbandoned("CHK-2026-107");
    expect(abandoned.already_paid).toBe(false);
    expect(abandoned.session.status).toBe("abandoned");
    expect(abandoned.contact?.segment).toBe("Carrinho Abandonado");
    expect(abandoned.timeline_event?.event_type).toBe("checkout.abandoned");

    // Sessão já paga (CHK-2026-101) não deve sofrer downgrade
    const paidGuard = markSessionAbandoned("CHK-2026-101");
    expect(paidGuard.already_paid).toBe(true);
    expect(paidGuard.session.status).toBe("paid");
    expect(paidGuard.timeline_event).toBeNull();
  });

  it("reprocessa webhook já processado comprovando bloqueio idempotente sem duplicar receita", async () => {
    const before = getDemoStateSnapshot();
    const reprocessed = await reprocessWebhookEvent("evt_gw_2026_001");

    expect(reprocessed.result.processing_status).toBe("duplicate_ignored");
    expect(reprocessed.result.idempotent_replay).toBe(true);
    expect(reprocessed.state.metrics.net_revenue_cents).toBe(
      before.metrics.net_revenue_cents,
    );
    expect(reprocessed.state.metrics.duplicates_blocked).toBe(
      before.metrics.duplicates_blocked + 1,
    );
  });

  it("restaura completamente o estado inicial via resetDemoStore()", () => {
    createPreCheckoutSession({
      full_name: "Lead Temporário",
      email: "temp@vitrine.com.br",
      offer_slug: "plano-mensal-escala",
    });
    expect(getDemoStateSnapshot().sessions.length).toBe(8);

    const restored = resetDemoStore();
    expect(restored.sessions.length).toBe(7);
    expect(restored.contacts.length).toBe(6);
    expect(restored.metrics.net_revenue_cents).toBe(499100);
  });
});
