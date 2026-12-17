import { NextRequest, NextResponse } from "next/server";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { OemNotSetUpError, loadOemDirectory } from "@/lib/oemContacts/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// /api/admin/oem-contacts — Admin → OEM Partner Contacts. Add, edit and delete
// OEM partner companies, their team (Carlisle: the pricing team), their
// territories and the people at each territory's rep firm. Admins only.
//
//   GET                                  everything, as the directory shows it
//   POST   { kind, parentId?, values }   add one; returns { id }
//   PATCH  { kind, id, values }          change the fields given
//   DELETE { kind, id }                  remove it (a company takes its team,
//                                        territories and people with it)
//
// kind: partner | team | territory | contact. Field names are the UI's
// (camelCase); FIELDS below is the whole list of what can be written.

async function requireAdmin() {
  const supabase = await supabaseRoute();
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth?.user) return { error: "Unauthorized", status: 401 as const };
  const { data: prof } = await supabaseAdmin.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  if (String((prof as { role?: string } | null)?.role || "") !== "admin") return { error: "Forbidden", status: 403 as const };
  return { user: auth.user };
}

type Kind = "partner" | "team" | "territory" | "contact";

const TABLE: Record<Kind, string> = {
  partner: "oem_partners",
  team: "oem_partner_team",
  territory: "oem_territories",
  contact: "oem_territory_contacts",
};

/** The column a new row's parent id goes in, for kinds that have a parent. */
const PARENT: Partial<Record<Kind, string>> = {
  team: "partner_id",
  territory: "partner_id",
  contact: "territory_id",
};

type FieldType = "text" | "required" | "states" | "country" | "uuid";

/** UI field -> [column, type]. The only fields that can be written. */
const FIELDS: Record<Kind, Record<string, [string, FieldType]>> = {
  partner: {
    name: ["name", "required"],
    teamLabel: ["team_label", "required"],
    territoryContactLabel: ["territory_contact_label", "required"],
    teamInbox: ["team_inbox", "text"],
    notes: ["notes", "text"],
  },
  team: {
    name: ["name", "required"],
    role: ["role", "text"],
    phone: ["phone", "text"],
    email: ["email", "text"],
  },
  territory: {
    label: ["label", "required"],
    country: ["country", "country"],
    states: ["states", "states"],
    repFirm: ["rep_firm", "text"],
    vacant: ["vacant", "text"],
    distributors: ["distributors", "text"],
    teamContactId: ["team_contact_id", "uuid"],
  },
  contact: {
    name: ["name", "required"],
    note: ["note", "text"],
    title: ["title", "text"],
    email: ["email", "text"],
    phone: ["phone", "text"],
  },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isKind(v: unknown): v is Kind {
  return typeof v === "string" && v in TABLE;
}

/** UI values -> a row of columns, or an error naming the field. */
function toRow(kind: Kind, values: unknown, creating: boolean): { row: Record<string, unknown> } | { error: string } {
  if (!values || typeof values !== "object") return { error: "Nothing to save." };
  const v = values as Record<string, unknown>;
  const row: Record<string, unknown> = {};
  for (const [field, [column, type]] of Object.entries(FIELDS[kind])) {
    if (!(field in v)) {
      if (creating && type === "required") return { error: `${field} is required.` };
      continue;
    }
    const raw = v[field];
    switch (type) {
      case "required": {
        const s = String(raw ?? "").trim();
        if (!s) return { error: `${field} can't be empty.` };
        row[column] = s.slice(0, 500);
        break;
      }
      case "text": {
        const s = String(raw ?? "").trim();
        row[column] = s ? s.slice(0, 2000) : null;
        break;
      }
      case "country":
        row[column] = raw === "CA" ? "CA" : "US";
        break;
      case "states": {
        const list = Array.isArray(raw) ? raw : String(raw ?? "").split(/[\s,;]+/);
        row[column] = Array.from(
          new Set(list.map((s) => String(s || "").trim().toUpperCase()).filter((s) => /^[A-Z]{2}$/.test(s)))
        );
        break;
      }
      case "uuid": {
        const s = String(raw ?? "").trim();
        if (s && !UUID_RE.test(s)) return { error: `${field} isn't valid.` };
        row[column] = s || null;
        break;
      }
    }
  }
  return { row };
}

function dbError(err: { code?: string; message: string }) {
  if (err.code === "42P01" || /does not exist|schema cache/i.test(err.message)) {
    return NextResponse.json({ error: "Run the OEM partner contacts migration first." }, { status: 503 });
  }
  console.error("[admin/oem-contacts]", err);
  return NextResponse.json({ error: err.message }, { status: 500 });
}

export async function GET() {
  const auth = await requireAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    return NextResponse.json({ oems: await loadOemDirectory() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof OemNotSetUpError) return NextResponse.json({ error: "not_set_up" }, { status: 503 });
    return dbError(err as Error);
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await req.json().catch(() => null);
  const kind = body?.kind;
  if (!isKind(kind)) return NextResponse.json({ error: "Unknown kind." }, { status: 400 });

  const parsed = toRow(kind, body.values, true);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const row = parsed.row;

  const parentCol = PARENT[kind];
  if (parentCol) {
    const parentId = String(body.parentId || "");
    if (!UUID_RE.test(parentId)) return NextResponse.json({ error: "Missing parent." }, { status: 400 });
    row[parentCol] = parentId;
  }

  // New rows go to the end of their list.
  let last = supabaseAdmin.from(TABLE[kind]).select("sort").order("sort", { ascending: false }).limit(1);
  if (parentCol) last = last.eq(parentCol, row[parentCol] as string);
  const { data: lastRow } = await last.maybeSingle();
  row.sort = Number((lastRow as { sort?: number } | null)?.sort ?? -1) + 1;

  const { data, error } = await supabaseAdmin.from(TABLE[kind]).insert(row).select("id").single();
  if (error) return dbError(error);
  return NextResponse.json({ id: (data as { id: string }).id });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await req.json().catch(() => null);
  const kind = body?.kind;
  const id = String(body?.id || "");
  if (!isKind(kind) || !UUID_RE.test(id)) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  const parsed = toRow(kind, body.values, false);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (Object.keys(parsed.row).length === 0) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });

  const { error } = await supabaseAdmin
    .from(TABLE[kind])
    .update({ ...parsed.row, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await req.json().catch(() => null);
  const kind = body?.kind;
  const id = String(body?.id || "");
  if (!isKind(kind) || !UUID_RE.test(id)) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  const { error } = await supabaseAdmin.from(TABLE[kind]).delete().eq("id", id);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}
