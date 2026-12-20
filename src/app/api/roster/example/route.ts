export async function GET() {
  const csv = "registrationNumber,fullName,verifiedEmail,department,status\n001682,Amina Khan,aaron.s@example.org,Computer Science,ACTIVE\n";
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": "attachment; filename=attendflow-roster-example.csv",
    },
  });
}
