"use client";

import { useState } from "react";
import { beginMfaAction, confirmMfaAction } from "@/app/actions";

export function MfaEnroll() {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  return (
    <div className="card">
      <h2>Authenticator app</h2>
      <button className="btn btn-secondary" type="button" onClick={async () => setSetup(await beginMfaAction())}>
        Start enrollment
      </button>
      {setup ? (
        <>
          <p>Secret: {setup.secret}</p>
          <p className="muted">{setup.uri}</p>
          <form
            action={async (formData) => {
              setCodes(await confirmMfaAction(formData));
            }}
          >
            <label className="field">Code<input name="code" required /></label>
            <button className="btn btn-primary" type="submit">Confirm MFA</button>
          </form>
        </>
      ) : null}
      {codes ? (
        <div>
          <p>Store these recovery codes now. Each code works once.</p>
          <ul>{codes.map((code) => <li key={code}>{code}</li>)}</ul>
        </div>
      ) : null}
    </div>
  );
}
