import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, getApiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";

function extractSessionId(hash) {
  if (!hash) return null;
  const idx = hash.indexOf("session_id=");
  if (idx === -1) return null;
  const part = hash.slice(idx + "session_id=".length);
  const sessionId = decodeURIComponent(part.split("&")[0]);
  return sessionId || null;
}

export default function AuthCallback() {
  const navigate = useNavigate();
  const processed = useRef(false);
  const [error, setError] = useState("");

  const sessionId = extractSessionId(window.location.hash);

  useEffect(() => {
    if (processed.current) return;
    processed.current = true;

    if (!sessionId) {
      return;
    }

    async function run() {
      try {
        await api.post("/auth/session", { session_id: sessionId });
        window.history.replaceState({}, document.title, "/dashboard");
        navigate("/dashboard", { replace: true });
      } catch (e) {
        setError(getApiErrorMessage(e));
      }
    }

    run();
  }, [navigate, sessionId]);

  if (!sessionId) {
    return (
      <div className="auth" data-testid="auth-callback-error-page">
        <div className="auth-shell" data-testid="auth-callback-shell">
          <div className="auth-brand" data-testid="auth-callback-brand">
            SQL Simplify
          </div>
          <div className="auth-error" data-testid="auth-callback-error">
            Missing session_id in callback URL.
          </div>
          <Button
            data-testid="auth-callback-back-button"
            className="btn-secondary"
            variant="secondary"
            onClick={() => navigate("/login")}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="auth" data-testid="auth-callback-error-page">
        <div className="auth-shell" data-testid="auth-callback-shell">
          <div className="auth-brand" data-testid="auth-callback-brand">
            SQL Simplify
          </div>
          <div className="auth-error" data-testid="auth-callback-error">
            {error}
          </div>
          <Button
            data-testid="auth-callback-back-button"
            className="btn-secondary"
            variant="secondary"
            onClick={() => navigate("/login")}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-loading" data-testid="auth-callback-loading">
      <div className="page-loading-card" data-testid="auth-callback-loading-card">
        <div className="page-loading-title" data-testid="auth-callback-title">
          Signing you in…
        </div>
        <div className="page-loading-sub" data-testid="auth-callback-subtitle">
          Finishing secure session setup.
        </div>
      </div>
    </div>
  );
}
