import React, { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { api } from "@/lib/api";

export default function ProtectedRoute({ children }) {
  const location = useLocation();
  const [authState, setAuthState] = useState(null); // null=checking, false, true

  useEffect(() => {
    let mounted = true;

    async function run() {
      try {
        const res = await api.get("/auth/me");
        if (!mounted) return;
        setAuthState({ ok: true, me: res.data });
      } catch (e) {
        if (!mounted) return;
        setAuthState({ ok: false });
      }
    }

    run();
    return () => {
      mounted = false;
    };
  }, [location.pathname]);

  if (authState === null) {
    return (
      <div
        className="page-loading"
        data-testid="auth-loading-state"
        aria-busy="true"
      >
        <div className="page-loading-card" data-testid="auth-loading-card">
          <div className="page-loading-title" data-testid="auth-loading-title">
            Checking your workspace…
          </div>
          <div className="page-loading-sub" data-testid="auth-loading-subtitle">
            Securely verifying your session.
          </div>
        </div>
      </div>
    );
  }

  if (!authState.ok) {
    return (
      <Navigate
        to="/"
        replace
        state={{ from: location.pathname }}
      />
    );
  }

  return <>{children}</>;
}
