import { AppHeader } from "@/components/shell";
import { requireActor } from "@/server/access";
import { withScope } from "@/server/db";
import { notFound } from "next/navigation";
import { formatInZone } from "@/server/time";

export default async function ReceiptPage({ params }: { params: Promise<{ attendanceId: string }> }) {
  const { attendanceId } = await params;
  const actor = await requireActor();
  const students = await withScope({ userId: actor.userId }, (tx) =>
    tx.studentProfile.findMany({ where: { userId: actor.userId } }),
  );
  let record = null;
  for (const student of students) {
    record = await withScope({ userId: actor.userId, institutionId: student.institutionId }, (tx) =>
      tx.attendanceRecord.findFirst({
        where: { id: attendanceId, studentProfileId: student.id },
        include: { receipt: true, event: true },
      }),
    );
    if (record) break;
  }
  if (!record) notFound();
  return (
    <>
      <AppHeader title="Receipt" links={[{ href: "/me", label: "Student portal" }]} />
      <main id="main" className="page">
        <div className="card">
          <p className="page-kicker">Digital claim</p>
          <h1>Submission receipt</h1>
          <p>Receipt {record.receipt?.receiptCode}</p>
          <p>{record.event.title}</p>
          <p>Status: {record.status}</p>
          <p>Submitted {formatInZone(record.submittedAt, record.event.timezone)}</p>
          <p className="muted">This receipt confirms a digital claim, not physical presence.</p>
        </div>
      </main>
    </>
  );
}
