"use client";

import { useState } from "react";
import Button from "@/app/components/ui/Button";
import { Card } from "@/app/components/ui/Card";
import { Alert } from "@/app/components/ui/Alert";
import { Input, Textarea } from "@/app/components/ui/Field";
import { SectionTitle } from "@/app/components/ui/kit";
import { calendarFetch } from "@/lib/showcase/calendarClient";
import { RequestDetails } from "@/app/components/showcase/calendar/RequestsPanel";
import { MAX_FIELD, MAX_NOTES, requestTitle, type ShowcaseRequest } from "@/lib/showcase/calendar";
import { today } from "@/lib/showcase/client";

/* ============================================================================
 * An Anchor rep asks for the truck, and sees what became of what they asked.
 * The keeper gets a push; the rep gets one back when it's approved or declined.
 * ==========================================================================*/

const LABEL = "mb-1 block text-[13px] font-medium text-[var(--anchor-gray)]";

const STATUS: Record<ShowcaseRequest["status"], string> = {
  pending: "Waiting for review",
  approved: "On the calendar",
  declined: "Declined",
};

export default function RequestForm({
  mine,
  onSent,
}: {
  mine: ShowcaseRequest[];
  onSent: (message: string) => void;
}) {
  const [event, setEvent] = useState("");
  const [company, setCompany] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [zip, setZip] = useState("");
  const [preferred, setPreferred] = useState("");
  const [alternate, setAlternate] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!event.trim() && !company.trim()) return setError("Say who or what the showcase is for.");
    if (!city.trim()) return setError("Add the city.");
    if (!preferred) return setError("Pick a preferred date.");
    setBusy(true);
    const res = await calendarFetch("/api/showcase-calendar/requests", {
      method: "POST",
      body: {
        event,
        company,
        city,
        state,
        zip,
        preferred_date: preferred,
        alternate_date: alternate,
        contact_name: contactName,
        contact_phone: contactPhone,
        notes,
      },
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setEvent("");
    setCompany("");
    setCity("");
    setState("");
    setZip("");
    setPreferred("");
    setAlternate("");
    setContactName("");
    setContactPhone("");
    setNotes("");
    onSent("Request sent. You'll get a notification when it's approved or declined.");
  }

  return (
    <div className="space-y-6">
      <Card className="p-4">
        <SectionTitle title="Request the showcase" hint="Ask for the mobile showcase truck at a customer, yard or event." />
        <form onSubmit={send} className="mt-4 space-y-4">
          <label className="block">
            <span className={LABEL}>Event or occasion</span>
            <Input value={event} maxLength={MAX_FIELD} placeholder="Customer appreciation day" onChange={(e) => setEvent(e.target.value)} />
          </label>
          <label className="block">
            <span className={LABEL}>Company or customer</span>
            <Input value={company} maxLength={MAX_FIELD} onChange={(e) => setCompany(e.target.value)} />
          </label>
          <div className="grid grid-cols-[1fr_5rem_6rem] gap-3">
            <label className="block">
              <span className={LABEL}>City *</span>
              <Input value={city} maxLength={MAX_FIELD} onChange={(e) => setCity(e.target.value)} />
            </label>
            <label className="block">
              <span className={LABEL}>State</span>
              <Input value={state} maxLength={MAX_FIELD} onChange={(e) => setState(e.target.value)} />
            </label>
            <label className="block">
              <span className={LABEL}>Zip</span>
              <Input value={zip} maxLength={20} inputMode="numeric" onChange={(e) => setZip(e.target.value)} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={LABEL}>Preferred date *</span>
              <Input type="date" value={preferred} min={today()} onChange={(e) => setPreferred(e.target.value)} />
            </label>
            <label className="block">
              <span className={LABEL}>Alternate date</span>
              <Input type="date" value={alternate} min={today()} onChange={(e) => setAlternate(e.target.value)} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={LABEL}>On-site contact</span>
              <Input value={contactName} maxLength={MAX_FIELD} placeholder="Defaults to you" onChange={(e) => setContactName(e.target.value)} />
            </label>
            <label className="block">
              <span className={LABEL}>Contact phone</span>
              <Input value={contactPhone} maxLength={MAX_FIELD} inputMode="tel" onChange={(e) => setContactPhone(e.target.value)} />
            </label>
          </div>
          <label className="block">
            <span className={LABEL}>Anything else we should know</span>
            <Textarea rows={3} value={notes} maxLength={MAX_NOTES} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {error && <Alert tone="error">{error}</Alert>}
          <Button type="submit" disabled={busy}>
            {busy ? "Sending…" : "Send request"}
          </Button>
        </form>
      </Card>

      {mine.length > 0 && (
        <section className="space-y-3">
          <SectionTitle title="Your requests" />
          {mine.map((r) => (
            <Card key={r.id} className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-[15px] font-semibold">{requestTitle(r)}</h3>
                <span
                  className={
                    r.status === "approved"
                      ? "shrink-0 text-[12px] font-semibold text-[var(--anchor-green)]"
                      : r.status === "declined"
                      ? "shrink-0 text-[12px] font-semibold text-red-700"
                      : "shrink-0 text-[12px] font-semibold text-[var(--anchor-gray)]"
                  }
                >
                  {STATUS[r.status]}
                </span>
              </div>
              <RequestDetails r={r} />
              {r.decision_note && <p className="text-[13px] text-[var(--anchor-gray)]">Note: {r.decision_note}</p>}
            </Card>
          ))}
        </section>
      )}
    </div>
  );
}
