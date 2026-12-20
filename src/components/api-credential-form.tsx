"use client";

import { useState } from "react";
import { apiCredentialAction } from "@/app/actions";

export function ApiCredentialForm({ institutionId }: { institutionId: string }) {
  const [token, setToken] = useState<string | null>(null);
  return (
    <form
      className="card"
      action={async (formData) => {
        const result = await apiCredentialAction(formData);
        setToken(result.token);
      }}
    >
      <h2>Roster import credential</h2>
      <input type="hidden" name="institutionId" value={institutionId} />
      <label className="field">Name<input name="name" required /></label>
      <button className="btn btn-primary" type="submit">Create scoped credential</button>
      {token ? <p>Copy this token now. It is stored hashed and will not be shown again: {token}</p> : null}
    </form>
  );
}
