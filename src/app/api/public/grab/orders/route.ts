// PUBLIC (aisle token) — the open marketing orders a group-QR pickup can be
// matched to: "Which order are you fulfilling?" on /grab/<token>.

import { NextResponse } from "next/server";
import { clean } from "@/lib/inventory/server";
import { aisleTokenOk } from "@/lib/inventory/checkout";
import { listOpenOrders } from "@/lib/inventory/aisleOrders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const token = clean(new URL(req.url).searchParams.get("token"));
  if (!token || !(await aisleTokenOk(token))) {
    return NextResponse.json({ error: "This pickup link is invalid or disabled." }, { status: 404 });
  }
  try {
    return NextResponse.json({ orders: await listOpenOrders() });
  } catch {
    return NextResponse.json({ error: "Couldn't load open orders." }, { status: 500 });
  }
}
