import React from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function Login() {
  const navigate = useNavigate();

  const startOAuth = () => {
    const redirectUrl = `${window.location.origin}/dashboard`;
    window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(
      redirectUrl,
    )}`;
  };

  return (
    <div className="auth" data-testid="login-page">
      <div className="auth-shell" data-testid="login-shell">
        <div className="auth-brand" data-testid="login-brand">
          SQL Simplify
        </div>
        <Card className="auth-card" data-testid="login-card">
          <div className="auth-title" data-testid="login-title">
            Sign in to your workspace
          </div>
          <div className="auth-subtitle" data-testid="login-subtitle">
            We use Google OAuth via Emergent. Your session is stored securely in a
            httpOnly cookie.
          </div>

          <div className="auth-actions" data-testid="login-actions">
            <Button
              data-testid="login-google-button"
              className="btn-primary"
              onClick={startOAuth}
            >
              Continue with Google
            </Button>
            <Button
              data-testid="login-back-button"
              variant="ghost"
              className="btn-ghost"
              onClick={() => navigate("/")}
            >
              Back
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
