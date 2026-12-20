"use client";

import { useState } from "react";
import { importRosterAction } from "@/app/actions";

export function RosterImportForm({ institutionId, societyId }: { institutionId: string; societyId: string }) {
  const [preview, setPreview] = useState<Array<{ rowNumber: number; registrationNumber: string; errors: string[]; action: string }>>([]);
  const [message, setMessage] = useState("");

  return (
    <form
      className="card"
      style={{ marginTop: "1rem" }}
      action={async (formData) => {
        try {
          const rows = await importRosterAction(formData);
          setPreview(rows ?? []);
          setMessage(formData.get("commit") === "yes" ? "Import committed." : "Preview ready. Commit only after every row is valid.");
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "Import failed.");
        }
      }}
    >
      <h2>Bulk import</h2>
      <input type="hidden" name="institutionId" value={institutionId} />
      <input type="hidden" name="societyId" value={societyId} />
      <label className="field">CSV file<input name="file" type="file" accept=".csv,text/csv" required /></label>
      <label className="field">Mode
        <select name="mode" defaultValue="create">
          <option value="create">Create</option>
          <option value="update">Update</option>
        </select>
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn-secondary" name="commit" value="no" type="submit">Preview</button>
        <button className="btn btn-primary" name="commit" value="yes" type="submit">Commit valid import</button>
      </div>
      {message ? <p>{message}</p> : null}
      {preview.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Row</th><th>Registration</th><th>Action</th><th>Errors</th></tr></thead>
            <tbody>
              {preview.map((row) => (
                <tr key={row.rowNumber}>
                  <td>{row.rowNumber}</td>
                  <td>{row.registrationNumber}</td>
                  <td>{row.action}</td>
                  <td>{row.errors.join(" ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </form>
  );
}
