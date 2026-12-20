import { AppHeader, PublicHeader } from "@/components/shell";
import { resolvePublicEvent } from "@/domain/events";
import { auth } from "@/server/auth";
import { requireActor } from "@/server/access";
import { withScope } from "@/server/db";
import { submitAttendanceAction } from "@/app/actions";
import Link from "next/link";
import { AppError } from "@/server/errors";

export default async function AttendPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let resolved;
  try {
    resolved = await resolvePublicEvent(token);
  } catch (error) {
    return (
      <>
        <PublicHeader />
        <main id="main" className="page"><div className="card banner-error">{error instanceof AppError ? error.message : "This link is not available."}</div></main>
      </>
    );
  }
  const session = await auth();
  const { event, view, institutionId } = resolved;
  if (!session?.user) {
    return (
      <>
        <PublicHeader />
        <main id="main" className="page">
          <div className="card">
            <p className="page-kicker">Attendance claim</p>
            <h1>{event.title}</h1>
            <p>{event.society.name}</p>
            <p className="muted">Sign in to check eligibility. This page shows only minimal event information.</p>
            <Link className="btn btn-primary" href={`/sign-in?returnTo=/attend/${token}`}>Sign in to continue</Link>
          </div>
        </main>
      </>
    );
  }
  const actor = await requireActor();
  const eligibility = await withScope({ userId: actor.userId, institutionId }, async (tx) => {
    const student = await tx.studentProfile.findFirst({ where: { institutionId, userId: actor.userId } });
    if (!student) return { ok: false, message: "No verified student profile is bound to this account." };
    const membership = await tx.societyMembership.findFirst({ where: { societyId: event.societyId, studentProfileId: student.id } });
    if (!membership || membership.status !== "ACTIVE" || student.status !== "ACTIVE") {
      return { ok: false, message: "You are not an active member of this society." };
    }
    const existing = await tx.attendanceRecord.findFirst({ where: { eventId: event.id, studentProfileId: student.id }, include: { receipt: true } });
    return { ok: true, student, existing };
  });
  return (
    <>
      <AppHeader title="Attendance" links={[{ href: "/me", label: "Student portal" }]} />
      <main id="main" className="page">
        <div className="card">
          <p className="page-kicker">Attendance claim</p>
          <h1>{event.title}</h1>
          <p>{event.society.institution.name} · {event.society.name}</p>
          <p className="muted">Submitting records a claim of attendance. It does not prove physical presence.</p>
          {view !== "open" ? <div className="banner banner-error">This event is {view}. Submissions are not accepted.</div> : null}
          {!eligibility.ok ? <div className="banner banner-error">{eligibility.message}</div> : null}
          {eligibility.ok && eligibility.existing ? (
            <p>You already submitted. Receipt {eligibility.existing.receipt?.receiptCode}. Status {eligibility.existing.status}.</p>
          ) : null}
          {eligibility.ok && "student" in eligibility && eligibility.student && !eligibility.existing && view === "open" && event.formVersion ? (
            <form action={submitAttendanceAction}>
              <input type="hidden" name="token" value={token} />
              <input type="hidden" name="formVersionId" value={event.formVersion.id} />
              <input type="hidden" name="idempotencyKey" value={crypto.randomUUID()} />
              {event.formVersion.fields.map((field) => (
                <label className="field" key={field.id}>
                  {field.labelEn}
                  {field.readOnly ? (
                    <input name={field.stableKey} readOnly value={
                      field.stableKey === "registrationNumber" ? eligibility.student.registrationNumber :
                      field.stableKey === "fullName" ? eligibility.student.fullName :
                      field.stableKey === "department" ? eligibility.student.department : ""
                    } />
                  ) : field.fieldType === "SELECT" || field.fieldType === "RADIO" ? (
                    field.fieldType === "SELECT" ? (
                    <select name={field.stableKey} required={field.required} defaultValue="">
                      <option value="" disabled>Choose</option>
                      {(Array.isArray(field.choicesJson) ? field.choicesJson : []).map((choice) => (
                        <option key={String(choice)} value={String(choice)}>{String(choice)}</option>
                      ))}
                    </select>
                    ) : (
                      <span>
                        {(Array.isArray(field.choicesJson) ? field.choicesJson : []).map((choice) => (
                          <label key={String(choice)}><input type="radio" name={field.stableKey} value={String(choice)} required={field.required} /> {String(choice)}</label>
                        ))}
                      </span>
                    )
                  ) : field.fieldType === "MULTILINE" ? (
                    <textarea name={field.stableKey} required={field.required} />
                  ) : field.fieldType === "CHECKBOX" ? (
                    <input name={field.stableKey} type="checkbox" value="true" />
                  ) : (
                    <input
                      name={field.stableKey}
                      required={field.required}
                      type={field.fieldType === "EMAIL" ? "email" : field.fieldType === "NUMBER" ? "number" : field.fieldType === "DATE" ? "date" : "text"}
                    />
                  )}
                </label>
              ))}
              <button className="btn btn-primary" type="submit">Submit attendance claim</button>
            </form>
          ) : null}
        </div>
      </main>
    </>
  );
}
