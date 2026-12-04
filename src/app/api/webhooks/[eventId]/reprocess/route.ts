import { NextResponse } from "next/server";
import { reprocessWebhookEvent, StoreError } from "@/lib/demo-store";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ eventId: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const { eventId } = await context.params;
  const decodedEventId = decodeURIComponent(eventId);

  try {
    const reprocessed = await reprocessWebhookEvent(decodedEventId);
    return NextResponse.json(
      {
        ok: reprocessed.result.ok,
        ...reprocessed,
      },
      { status: reprocessed.result.http_status },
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
        error: "Erro interno ao reprocessar evento de webhook.",
      },
      { status: 500 },
    );
  }
}
