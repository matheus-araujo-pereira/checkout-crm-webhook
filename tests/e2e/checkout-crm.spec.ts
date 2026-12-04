import { expect, test } from "@playwright/test";

test.describe("Checkout & CRM Webhook Flow (E2E)", () => {
  test.beforeEach(async ({ request }) => {
    const resetRes = await request.post("/api/state/reset");
    expect(resetRes.ok()).toBe(true);
  });

  test("renderiza painel completo com métricas, pré-checkout, simulador, CRM e auditoria", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "Checkout & CRM Webhook Flow" }),
    ).toBeVisible();
    await expect(page.getByTestId("metric-card-receita")).toContainText(
      "R$ 4.991,00",
    );
    await expect(page.getByTestId("metric-card-contatos")).toContainText("6");
    await expect(
      page.getByRole("heading", { name: /Formulário de Captura/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Disparo de Webhooks/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Contatos Sincronizados/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Trilha de Auditoria de Webhooks/i }),
    ).toBeVisible();
  });

  test("captura lead no pré-checkout com UTMs e simula abandono de carrinho", async ({
    page,
  }) => {
    await page.goto("/");

    await page.getByLabel("Nome completo *").fill("Amanda Ribeiro");
    await page.getByLabel("E-mail *").fill("amanda.ribeiro@funilpro.com.br");
    await page.getByLabel("WhatsApp").fill("(11) 98111-2233");
    await page.getByRole("button", { name: "google_ads" }).click();

    await page
      .getByRole("button", { name: /Capturar Pré-Checkout/i })
      .click();

    await expect(page.getByTestId("feedback-banner")).toContainText(
      "capturada no pré-checkout",
    );
    await expect(page.getByTestId("active-session-panel")).toContainText(
      "Amanda Ribeiro",
    );
    await expect(
      page.getByTestId("crm-contact-amanda.ribeiro@funilpro.com.br"),
    ).toContainText("Lead Pré-Checkout");

    // Simula abandono de carrinho para a sessão ativa
    await page
      .getByRole("button", { name: "Simular Abandono de Carrinho" })
      .click();

    await expect(page.getByTestId("feedback-banner")).toContainText(
      "Abandono registrado",
    );
    await expect(
      page.getByTestId("crm-contact-amanda.ribeiro@funilpro.com.br"),
    ).toContainText("Carrinho Abandonado");
  });

  test("processa webhook payment.approved novo e bloqueia reenvio duplicado por idempotência sem somar receita novamente", async ({
    page,
  }) => {
    await page.goto("/");

    const revenueCard = page.getByTestId("metric-card-receita");
    await expect(revenueCard).toContainText("R$ 4.991,00");

    // Configura disparo de payment.approved para a sessão pendente CHK-2026-107 (R$ 4.500,00)
    const uniqueEventId = "evt_e2e_idemp_107";
    await page.getByLabel("Chave de Idempotência (event_id) *").fill(uniqueEventId);
    await page
      .getByLabel("Tipo de Evento *")
      .selectOption("payment.approved");
    await page
      .getByLabel("Sessão (session_code opcional)")
      .selectOption("CHK-2026-107");

    // Primeiro disparo (novo event_id) -> HTTP 201 e soma R$ 4.500,00 (total R$ 9.491,00)
    await page.getByRole("button", { name: "Disparar Webhook" }).click();

    await expect(page.getByTestId("webhook-last-result")).toContainText(
      "HTTP 201",
    );
    await expect(page.getByTestId("webhook-last-result")).toContainText(
      "idempotent_replay: false",
    );
    await expect(revenueCard).toContainText("R$ 9.491,00");

    // Reenvio com o mesmo event_id -> bloqueado por idempotência e receita permanece R$ 9.491,00
    await page
      .getByRole("button", {
        name: "Reenviar Mesmo event_id (Teste Idempotência)",
      })
      .click();

    await expect(page.getByTestId("webhook-last-result")).toContainText(
      "Duplicata Bloqueada",
    );
    await expect(page.getByTestId("webhook-last-result")).toContainText(
      "idempotent_replay: true",
    );
    await expect(revenueCard).toContainText("R$ 9.491,00");
  });

  test("rejeita assinatura inválida (401) e restaura os dados iniciais da vitrine", async ({
    page,
  }) => {
    await page.goto("/");

    await page
      .getByLabel("Chave de Idempotência (event_id) *")
      .fill("evt_e2e_invalid_hmac");
    await page.getByRole("button", { name: /Inválida \(401\)/i }).click();
    await page.getByRole("button", { name: "Disparar Webhook" }).click();

    await expect(page.getByTestId("webhook-last-result")).toContainText(
      "HTTP 401",
    );
    await expect(page.getByTestId("webhook-last-result")).toContainText(
      "signature_valid: false",
    );
    await expect(page.getByTestId("feedback-banner")).toContainText(
      "Assinatura HMAC inválida",
    );

    // Reseta os dados da vitrine
    await page
      .getByRole("button", { name: "Resetar Dados da Vitrine" })
      .click();

    await expect(page.getByTestId("feedback-banner")).toContainText(
      "Dados da vitrine restaurados",
    );
    await expect(page.getByTestId("metric-card-receita")).toContainText(
      "R$ 4.991,00",
    );
  });
});
