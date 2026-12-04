import { NextResponse } from "next/server";
import { getDemoStateSnapshot } from "@/lib/demo-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const snapshot = getDemoStateSnapshot();
  return NextResponse.json(snapshot, { status: 200 });
}
