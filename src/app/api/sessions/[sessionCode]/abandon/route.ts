import { NextResponse } from "next/server";
import { markSessionAbandoned, StoreError } from "@/lib/demo-store";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ sessionCode: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const { sessionCode } = await context.params;
  const decodedCode = decodeURIComponent(sessionCode);

  try {
    const result = markSessionAbandoned(decodedCode);
    return NextResponse.json(
      {
        ok: true,
        ...result,
      },
      { status: 200 },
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
        error: "Erro interno ao marcar sessão como abandonada.",
      },
      { status: 500 },
    );
  }
}
