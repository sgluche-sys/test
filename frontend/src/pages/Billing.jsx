import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AppHeader from "@/components/AppHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { api, getApiErrorMessage } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

function fmtDate(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export default function Billing() {
  const { toast } = useToast();
  const [me, setMe] = useState(null);
  const [sub, setSub] = useState(null);
  const [loading, setLoading] = useState(true);
  const [payLoading, setPayLoading] = useState(false);

  const [params] = useSearchParams();
  const sessionId = params.get("session_id") || "";

  const load = async () => {
    const meRes = await api.get("/auth/me");
    const subRes = await api.get("/billing/subscription");
    setMe(meRes.data);
    setSub(subRes.data);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusLabel = useMemo(() => {
    if (!sub) return "…";
    if (sub.status === "active") return "Active";
    if (sub.status === "trialing") return "Trialing";
    return "Inactive";
  }, [sub]);

  const startCheckout = async () => {
    setPayLoading(true);
    try {
      const res = await api.post("/billing/checkout", {
        origin_url: window.location.origin,
      });
      window.location.href = res.data.url;
    } catch (e) {
      toast({
        title: "Could not start checkout",
        description: getApiErrorMessage(e),
        variant: "destructive",
      });
      setPayLoading(false);
    }
  };

  // Poll after returning from Stripe
  useEffect(() => {
    if (!sessionId) return;

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 6;

    async function poll() {
      attempts += 1;
      try {
        const res = await api.get(`/billing/checkout/status/${sessionId}`);
        if (cancelled) return;

        const paid = res.data?.checkout?.payment_status === "paid";
        if (paid) {
          toast({ title: "Payment confirmed", description: "Pro is now active." });
          await load();
          return;
        }

        if (attempts >= maxAttempts) {
          toast({
            title: "Still processing",
            description: "If you paid, your access will update shortly.",
          });
          return;
        }

        setTimeout(poll, 2000);
      } catch (e) {
        if (cancelled) return;
        toast({
          title: "Could not confirm payment",
          description: getApiErrorMessage(e),
          variant: "destructive",
        });
      }
    }

    poll();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  if (loading) {
    return (
      <div className="page-loading" data-testid="billing-loading">
        <div className="page-loading-card" data-testid="billing-loading-card">
          <div className="page-loading-title" data-testid="billing-loading-title">
            Loading billing…
          </div>
        </div>
      </div>
    );
  }

  const trialEnds = me?.user?.trial_expires_at || me?.access?.trial_expires_at;

  return (
    <div className="app" data-testid="billing-page">
      <AppHeader me={me} />

      <div className="app-body" data-testid="billing-body">
        <div className="content" data-testid="billing-content">
          <div className="page-title" data-testid="billing-title">
            Billing
          </div>

          <div className="billing-grid" data-testid="billing-grid">
            <Card className="panel" data-testid="plan-card">
              <div className="panel-top" data-testid="plan-card-top">
                <div className="panel-title" data-testid="plan-title">
                  SQL Simplify Pro
                </div>
                <div className="plan-price" data-testid="plan-price">
                  $10 / month
                </div>
              </div>
              <div className="plan-meta" data-testid="plan-meta">
                <div className="meta-row" data-testid="plan-status-row">
                  <div className="meta-label" data-testid="plan-status-label">Status</div>
                  <div className="meta-value" data-testid="plan-status-value">{statusLabel}</div>
                </div>
                <div className="meta-row" data-testid="plan-period-row">
                  <div className="meta-label" data-testid="plan-period-label">Current period end</div>
                  <div className="meta-value" data-testid="plan-period-value">
                    {fmtDate(sub?.current_period_end)}
                  </div>
                </div>
                <div className="meta-row" data-testid="trial-ends-row">
                  <div className="meta-label" data-testid="trial-ends-label">Trial ends</div>
                  <div className="meta-value" data-testid="trial-ends-value">{fmtDate(trialEnds)}</div>
                </div>
              </div>

              <div className="plan-actions" data-testid="plan-actions">
                <Button
                  data-testid="upgrade-checkout-button"
                  className="btn-primary"
                  onClick={startCheckout}
                  disabled={payLoading}
                >
                  {payLoading ? "Redirecting…" : "Upgrade to Pro"}
                </Button>
                <div className="plan-hint" data-testid="plan-hint">
                  After payment, you’ll be redirected back here and we’ll verify your
                  status.
                </div>
              </div>
            </Card>

            <Card className="panel" data-testid="billing-help-card">
              <div className="panel-title" data-testid="billing-help-title">
                Notes
              </div>
              <div className="billing-help" data-testid="billing-help">
                <div className="billing-help-item" data-testid="billing-help-item-1">
                  This MVP grants Pro access after successful Stripe Checkout.
                </div>
                <div className="billing-help-item" data-testid="billing-help-item-2">
                  If you configured a recurring Stripe Price ID, Checkout will create a subscription.
                </div>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
