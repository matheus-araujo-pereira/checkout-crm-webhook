import { NextResponse } from "next/server";
import { createPreCheckoutSession, StoreError } from "@/lib/demo-store";
import type { PreCheckoutInput } from "@/types/checkout-crm";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: Partial<PreCheckoutInput>;

  try {
    body = (await request.json()) as Partial<PreCheckoutInput>;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: "Corpo JSON inválido na requisição de pré-checkout.",
      },
      { status: 400 },
    );
  }

  try {
    const created = createPreCheckoutSession(body);
    return NextResponse.json(
      {
        ok: true,
        ...created,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof StoreError) {
      return NextResponse.json(
        {
          ok: false,
          error: error.message,
        },
        { status: error.statusCode },
      );
    }

    return NextResponse.json(
      {
        ok: false,
        error: "Erro interno ao registrar sessão de pré-checkout.",
      },
      { status: 500 },
    );
  }
}
