"use client";

import { useMemo, useState } from "react";
import { approveMappedTemplateAction } from "@/app/actions";

type Suggestion = {
  columnIndex: number;
  columnLetter: string;
  headerText: string;
  kind: string;
  sourceKey: string | null;
  ambiguous: boolean;
};

const KINDS = ["VERIFIED_PROFILE", "EVENT_METADATA", "GENERATED", "STUDENT_INPUT", "CONSTANT", "BLANK"];

export function TemplateMapper(props: {
  institutionId: string;
  versionId: string;
  slug: string;
  sheetName: string;
  headerRow: number;
  dataStartRow: number;
  suggestions: Suggestion[];
}) {
  const [columns, setColumns] = useState(
    props.suggestions.map((item) => ({
      ...item,
      displayLabel: item.headerText,
      required: item.kind === "STUDENT_INPUT",
    })),
  );
  const unresolved = useMemo(() => columns.some((column) => column.ambiguous && column.kind === "BLANK"), [columns]);

  return (
    <form className="card" action={approveMappedTemplateAction}>
      <input type="hidden" name="institutionId" value={props.institutionId} />
      <input type="hidden" name="versionId" value={props.versionId} />
      <input type="hidden" name="slug" value={props.slug} />
      <label className="field">Sheet<input name="sheetName" defaultValue={props.sheetName} /></label>
      <label className="field">Header row<input name="headerRow" type="number" defaultValue={props.headerRow} /></label>
      <label className="field">First data row<input name="dataStartRow" type="number" defaultValue={props.dataStartRow} /></label>
      <input type="hidden" name="columns" value={JSON.stringify(columns)} />
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Column</th>
              <th>Original header</th>
              <th>Display label</th>
              <th>Kind</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {columns.map((column, index) => (
              <tr key={column.columnLetter}>
                <td>{column.columnLetter}</td>
                <td>{column.headerText}</td>
                <td>
                  <input
                    className="field-control"
                    value={column.displayLabel}
                    onChange={(event) => {
                      const next = [...columns];
                      next[index] = { ...column, displayLabel: event.target.value };
                      setColumns(next);
                    }}
                  />
                </td>
                <td>
                  <select
                    value={column.kind}
                    onChange={(event) => {
                      const next = [...columns];
                      next[index] = { ...column, kind: event.target.value, ambiguous: false };
                      setColumns(next);
                    }}
                  >
                    {KINDS.map((kind) => (
                      <option key={kind}>{kind}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    value={column.sourceKey ?? ""}
                    onChange={(event) => {
                      const next = [...columns];
                      next[index] = { ...column, sourceKey: event.target.value || null };
                      setColumns(next);
                    }}
                  />
                  {column.ambiguous ? <p className="muted">Resolve this column before approval.</p> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn btn-primary" type="submit" disabled={unresolved}>
        Approve mapping and edit form
      </button>
    </form>
  );
}
