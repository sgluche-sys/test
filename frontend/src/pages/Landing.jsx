import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";

function Feature({ title, desc, testid }) {
  return (
    <div className="feature" data-testid={testid}>
      <div className="feature-title" data-testid={`${testid}-title`}>
        {title}
      </div>
      <div className="feature-desc" data-testid={`${testid}-desc`}>
        {desc}
      </div>
    </div>
  );
}

export default function Landing() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let mounted = true;
    async function run() {
      try {
        await api.get("/auth/me");
        if (!mounted) return;
        navigate("/dashboard", { replace: true });
      } catch (e) {
        if (!mounted) return;
        setChecking(false);
      }
    }
    run();
    return () => {
      mounted = false;
    };
  }, [navigate]);

  if (checking) {
    return (
      <div className="landing" data-testid="landing-checking">
        <div className="landing-top" data-testid="landing-checking-top">
          Loading…
        </div>
      </div>
    );
  }

  return (
    <div className="landing" data-testid="landing-page">
      <div className="landing-hero" data-testid="landing-hero">
        <div className="landing-nav" data-testid="landing-nav">
          <div className="brand" data-testid="brand-title">
            SQL Simplify
          </div>
          <div className="nav-actions" data-testid="landing-nav-actions">
            <Button
              data-testid="landing-login-button"
              className="btn-ghost"
              variant="ghost"
              onClick={() => navigate("/login")}
            >
              Sign in
            </Button>
            <Button
              data-testid="landing-cta-button"
              className="btn-primary"
              onClick={() => navigate("/login")}
            >
              Start free trial
            </Button>
          </div>
        </div>

        <div className="hero-grid" data-testid="hero-grid">
          <div className="hero-copy" data-testid="hero-copy">
            <div className="hero-badges" data-testid="hero-badges">
              <Badge data-testid="hero-badge-1" variant="secondary">
                PostgreSQL
              </Badge>
              <Badge data-testid="hero-badge-2" variant="secondary">
                Read-only queries
              </Badge>
              <Badge data-testid="hero-badge-3" variant="secondary">
                7‑day trial
              </Badge>
            </div>

            <h1 className="hero-title" data-testid="hero-title">
              Ask questions in plain English.
              <br />
              Get clean SQL + charts.
            </h1>
            <p className="hero-subtitle" data-testid="hero-subtitle">
              Connect your database securely, generate safe SQL (SELECT-only), and
              visualize results instantly as tables, bars, or lines.
            </p>

            <div className="hero-actions" data-testid="hero-actions">
              <Button
                data-testid="hero-start-button"
                className="btn-primary"
                onClick={() => navigate("/login")}
              >
                Continue with Google
              </Button>
              <Button
                data-testid="hero-pricing-button"
                className="btn-secondary"
                variant="secondary"
                onClick={() => {
                  const el = document.getElementById("pricing");
                  if (el) el.scrollIntoView({ behavior: "smooth" });
                }}
              >
                See pricing
              </Button>
            </div>
          </div>

          <Card className="hero-card" data-testid="hero-card">
            <div className="hero-card-top" data-testid="hero-card-top">
              <div className="hero-card-kicker" data-testid="hero-card-kicker">
                Example
              </div>
              <div className="hero-card-title" data-testid="hero-card-title">
                “Revenue by month for 2025”
              </div>
            </div>
            <div className="hero-card-body" data-testid="hero-card-body">
              <div className="code-block" data-testid="hero-code-block">
                <div className="code-line" data-testid="hero-code-line-1">
                  SELECT date_trunc(&apos;month&apos;, paid_at) AS month,
                </div>
                <div className="code-line" data-testid="hero-code-line-2">
                  SUM(amount) AS revenue
                </div>
                <div className="code-line" data-testid="hero-code-line-3">
                  FROM invoices
                </div>
                <div className="code-line" data-testid="hero-code-line-4">
                  WHERE paid_at &gt;= &apos;2025-01-01&apos;
                </div>
                <div className="code-line" data-testid="hero-code-line-5">
                  GROUP BY 1 ORDER BY 1 LIMIT 100
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <div className="landing-section" data-testid="landing-features">
        <div className="section-title" data-testid="features-title">
          Built for quick answers, not query anxiety
        </div>
        <div className="features-grid" data-testid="features-grid">
          <Feature
            testid="feature-secure"
            title="Secure connection storage"
            desc="We encrypt your PostgreSQL connection string at rest. It never shows back in the UI."
          />
          <Feature
            testid="feature-readonly"
            title="SELECT-only safety"
            desc="AI is constrained to read-only queries. Your data stays safe from accidental writes."
          />
          <Feature
            testid="feature-visual"
            title="Tables + charts"
            desc="Switch between a data table, a bar chart, or a line graph—right after you run." 
          />
        </div>
      </div>

      <div className="landing-section" id="pricing" data-testid="landing-pricing">
        <div className="section-title" data-testid="pricing-title">
          Simple pricing
        </div>
        <div className="pricing-grid" data-testid="pricing-grid">
          <Card className="pricing-card" data-testid="pricing-card">
            <div className="pricing-top" data-testid="pricing-top">
              <div className="pricing-plan" data-testid="pricing-plan-name">
                SQL Simplify Pro
              </div>
              <div className="pricing-price" data-testid="pricing-price">
                $10<span className="pricing-unit" data-testid="pricing-unit">/month</span>
              </div>
              <div className="pricing-note" data-testid="pricing-note">
                Includes a 7‑day free trial.
              </div>
            </div>
            <div className="pricing-list" data-testid="pricing-list">
              <div className="pricing-item" data-testid="pricing-item-1">
                Unlimited queries during trial + Pro
              </div>
              <div className="pricing-item" data-testid="pricing-item-2">
                Table + bar + line charts
              </div>
              <div className="pricing-item" data-testid="pricing-item-3">
                CSV export
              </div>
              <div className="pricing-item" data-testid="pricing-item-4">
                Max 100 rows per query (safety cap)
              </div>
            </div>
            <Button
              data-testid="pricing-start-button"
              className="btn-primary w-full"
              onClick={() => navigate("/login")}
            >
              Start trial
            </Button>
          </Card>
        </div>
      </div>

      <div className="landing-footer" data-testid="landing-footer">
        <div className="footer-inner" data-testid="footer-inner">
          <div className="footer-brand" data-testid="footer-brand">
            SQL Simplify
          </div>
          <div className="footer-meta" data-testid="footer-meta">
            Secure workspace • Read-only SQL • PostgreSQL
          </div>
        </div>
      </div>
    </div>
  );
}
