"use client";

import { useState } from "react";
import { publishFormAction, updateFormAction } from "@/app/actions";

type Field = {
  stableKey: string;
  labelEn: string;
  labelUr?: string;
  helpTextEn?: string;
  fieldType: string;
  required: boolean;
  readOnly: boolean;
  sortOrder: number;
  minLength?: number | null;
  maxLength?: number | null;
  choices?: string[];
  exportColumn: string;
};

export function FormEditor(props: {
  institutionId: string;
  slug: string;
  formVersionId: string;
  status: string;
  fields: Field[];
}) {
  const [fields, setFields] = useState(props.fields);
  return (
    <div className="grid grid-2">
      <form className="card" action={updateFormAction}>
        <input type="hidden" name="institutionId" value={props.institutionId} />
        <input type="hidden" name="slug" value={props.slug} />
        <input type="hidden" name="formVersionId" value={props.formVersionId} />
        <input type="hidden" name="fields" value={JSON.stringify(fields)} />
        {fields.map((field, index) => (
          <fieldset key={field.stableKey} className="panel">
            <legend>{field.stableKey} · export {field.exportColumn}</legend>
            <label className="field">English label
              <input value={field.labelEn} onChange={(event) => {
                const next = [...fields];
                next[index] = { ...field, labelEn: event.target.value };
                setFields(next);
              }} />
            </label>
            <label className="field">Urdu label
              <input value={field.labelUr ?? ""} onChange={(event) => {
                const next = [...fields];
                next[index] = { ...field, labelUr: event.target.value };
                setFields(next);
              }} />
            </label>
            <label className="field">Type
              <select value={field.fieldType} disabled={field.readOnly} onChange={(event) => {
                const next = [...fields];
                next[index] = { ...field, fieldType: event.target.value };
                setFields(next);
              }}>
                {["TEXT", "MULTILINE", "DATE", "NUMBER", "EMAIL", "SELECT", "RADIO", "CHECKBOX"].map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
            <label><input type="checkbox" checked={field.required} onChange={(event) => {
              const next = [...fields];
              next[index] = { ...field, required: event.target.checked };
              setFields(next);
            }} /> Required</label>
            <label className="field">Choices, comma separated
              <input value={(field.choices ?? []).join(", ")} onChange={(event) => {
                const next = [...fields];
                next[index] = { ...field, choices: event.target.value.split(",").map((item) => item.trim()).filter(Boolean) };
                setFields(next);
              }} />
            </label>
          </fieldset>
        ))}
        {props.status === "DRAFT" ? <button className="btn btn-primary" type="submit">Save draft</button> : <p>Published forms are frozen. Clone to edit.</p>}
      </form>
      <div>
        <section className="card phone-frame">
          <p className="page-kicker">Mobile preview</p>
          <h2>Attendance form</h2>
          {fields.map((field) => (
            <label className="field" key={field.stableKey}>
              {field.labelEn}{field.required ? " *" : ""}
              <input readOnly placeholder={field.fieldType.toLowerCase()} />
            </label>
          ))}
        </section>
        <section className="card" style={{ marginTop: "1rem" }}>
          <h2>Desktop preview</h2>
          {fields.map((field) => <p key={field.stableKey}>{field.labelEn} · {field.fieldType}</p>)}
        </section>
        {props.status === "DRAFT" ? (
          <form action={publishFormAction} style={{ marginTop: "1rem" }}>
            <input type="hidden" name="institutionId" value={props.institutionId} />
            <input type="hidden" name="slug" value={props.slug} />
            <input type="hidden" name="formVersionId" value={props.formVersionId} />
            <button className="btn btn-primary" type="submit">Publish form</button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
