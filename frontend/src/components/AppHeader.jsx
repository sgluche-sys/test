import React from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { api } from "@/lib/api";

export default function AppHeader({ me }) {
  const navigate = useNavigate();

  const user = me?.user;

  const logout = async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      navigate("/", { replace: true });
    }
  };

  const initials = (user?.name || user?.email || "U")
    .split(" ")
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();

  return (
    <div className="app-header" data-testid="app-header">
      <div className="app-header-left" data-testid="app-header-left">
        <div className="app-brand" data-testid="app-header-brand" onClick={() => navigate("/dashboard")}
          role="button"
          tabIndex={0}
        >
          SQL Simplify
        </div>
        <div className="app-header-links" data-testid="app-header-links">
          <Button
            data-testid="nav-dashboard-button"
            variant="ghost"
            className="btn-ghost"
            onClick={() => navigate("/dashboard")}
          >
            Dashboard
          </Button>
          <Button
            data-testid="nav-billing-button"
            variant="ghost"
            className="btn-ghost"
            onClick={() => navigate("/billing")}
          >
            Billing
          </Button>
        </div>
      </div>

      <div className="app-header-right" data-testid="app-header-right">
        <div className="user-chip" data-testid="user-chip">
          <Avatar data-testid="user-avatar">
            <AvatarImage data-testid="user-avatar-image" src={user?.picture || ""} />
            <AvatarFallback data-testid="user-avatar-fallback">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="user-meta" data-testid="user-meta">
            <div className="user-name" data-testid="user-name">
              {user?.name || "Your workspace"}
            </div>
            <div className="user-email" data-testid="user-email">
              {user?.email}
            </div>
          </div>
        </div>

        <Button
          data-testid="logout-button"
          variant="secondary"
          className="btn-secondary"
          onClick={logout}
        >
          Log out
        </Button>
      </div>
    </div>
  );
}
