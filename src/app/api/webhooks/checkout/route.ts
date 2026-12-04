import { NextResponse } from "next/server";
import { getDemoStateSnapshot, getDemoStore } from "@/lib/demo-store";
import { processCheckoutWebhook } from "@/lib/webhook-engine";
import type { WebhookPayloadInput } from "@/types/checkout-crm";

export const dynamic = "force-dynamic";

const AUDITABLE_HEADERS = [
  "content-type",
  "x-webhook-signature",
  "x-webhook-provider",
  "x-retry-attempt",
  "user-agent",
] as const;

export async function POST(request: Request) {
  const rawBody = await request.text();

  let payload: Partial<WebhookPayloadInput>;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        {
          ok: false,
          error: "O payload do webhook deve ser um objeto JSON válido.",
        },
        { status: 400 },
      );
    }
    payload = parsed as Partial<WebhookPayloadInput>;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: "Corpo JSON malformado no webhook de checkout.",
      },
      { status: 400 },
    );
  }

  const headers: Record<string, string> = {};
  for (const headerName of AUDITABLE_HEADERS) {
    const value = request.headers.get(headerName);
    if (value) {
      headers[headerName] = value;
    }
  }

  const signatureHeader = request.headers.get("x-webhook-signature");
  const result = await processCheckoutWebhook(getDemoStore(), {
    payload,
    rawBody,
    headers,
    signatureHeader,
  });

  return NextResponse.json(
    {
      ...result,
      state: getDemoStateSnapshot(),
    },
    { status: result.http_status },
  );
}
