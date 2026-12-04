import { NextResponse } from "next/server";
import type { HealthCheckResponse } from "@/types/checkout-crm";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse<HealthCheckResponse>> {
  const payload: HealthCheckResponse = {
    status: "ok",
    service: "checkout-crm-webhook",
    mode: process.env.APP_MODE || "demo_vitrine",
    timestamp: new Date().toISOString(),
    features: {
      preCheckoutCapture: true,
      idempotentWebhook: true,
      hmacVerification: true,
      crmSegmentation: true,
    },
  };

  return NextResponse.json(payload, { status: 200 });
}
