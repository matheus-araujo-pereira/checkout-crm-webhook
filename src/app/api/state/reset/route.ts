import { NextResponse } from "next/server";
import { resetDemoStore } from "@/lib/demo-store";

export const dynamic = "force-dynamic";

export async function POST() {
  const snapshot = resetDemoStore();
  return NextResponse.json(snapshot, { status: 200 });
}
