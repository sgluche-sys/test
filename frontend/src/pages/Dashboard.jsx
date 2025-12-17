import React, { useEffect, useMemo, useState } from "react";
import { api, getApiErrorMessage } from "@/lib/api";
import AppHeader from "@/components/AppHeader";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";

import { useToast } from "@/hooks/use-toast";
import ResultViewer from "@/components/ResultViewer";

function daysLeft(iso) {
  if (!iso) return null;
  const end = new Date(iso).getTime();
  const now = Date.now();
  const d = Math.ceil((end - now) / (1000 * 60 * 60 * 24));
  return d;
}

export default function Dashboard() {
  const { toast } = useToast();
  const [me, setMe] = useState(null);
  const [connections, setConnections] = useState([]);
  const [selectedConnection, setSelectedConnection] = useState("");

  const [newName, setNewName] = useState("");
  const [newConnString, setNewConnString] = useState("");
  const [newSchemaNotes, setNewSchemaNotes] = useState("");
  const [createOpen, setCreateOpen] = useState(false);

  const [prompt, setPrompt] = useState("");
  const [sql, setSql] = useState("");
  const [running, setRunning] = useState(false);
  const [generating, setGenerating] = useState(false);

  const [columns, setColumns] = useState([]);
  const [rows, setRows] = useState([]);
  const [truncated, setTruncated] = useState(false);

  const access = me?.access;
  const allowed = access?.allowed;

  const trialLeft = useMemo(() => {
    const iso = me?.user?.trial_expires_at || access?.trial_expires_at;
    return daysLeft(iso);
  }, [me, access]);

  const loadMe = async () => {
    const res = await api.get("/auth/me");
    setMe(res.data);
  };

  const loadConnections = async () => {
    const res = await api.get("/connections");
    setConnections(res.data);
    if (!selectedConnection && res.data?.length) {
      setSelectedConnection(res.data[0].connection_id);
    }
  };

  useEffect(() => {
    loadMe();
    loadConnections();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onCreateConnection = async () => {
    try {
      const res = await api.post("/connections", {
        name: newName,
        connection_string: newConnString,
        schema_notes: newSchemaNotes,
      });
      toast({
        title: "Connection saved",
        description: "Your connection string was encrypted and stored.",
      });
      setCreateOpen(false);
      setNewName("");
      setNewConnString("");
      setNewSchemaNotes("");
      await loadConnections();
      setSelectedConnection(res.data.connection_id);
    } catch (e) {
      toast({
        title: "Could not save connection",
        description: getApiErrorMessage(e),
        variant: "destructive",
      });
    }
  };

  const onTestConnection = async (id) => {
    try {
      await api.post(`/connections/${id}/test`);
      toast({ title: "Connection OK", description: "PostgreSQL responded to SELECT 1." });
    } catch (e) {
      toast({
        title: "Connection failed",
        description: getApiErrorMessage(e),
        variant: "destructive",
      });
    }
  };

  const onDeleteConnection = async (id) => {
    try {
      await api.delete(`/connections/${id}`);
      toast({ title: "Connection removed" });
      await loadConnections();
      if (selectedConnection === id) setSelectedConnection("");
    } catch (e) {
      toast({
        title: "Could not delete",
        description: getApiErrorMessage(e),
        variant: "destructive",
      });
    }
  };

  const onGenerateSql = async () => {
    if (!selectedConnection) {
      toast({ title: "Pick a connection", description: "Choose a database first." });
      return;
    }
    if (!prompt.trim()) {
      toast({ title: "Add a question", description: "Type what you want to know." });
      return;
    }
    setGenerating(true);
    try {
      const res = await api.post("/queries/generate", {
        connection_id: selectedConnection,
        prompt,
      });
      setSql(res.data.sql);
      toast({ title: "SQL generated", description: "Review it, then Run." });
    } catch (e) {
      toast({
        title: "Could not generate SQL",
        description: getApiErrorMessage(e),
        variant: "destructive",
      });
    } finally {
      setGenerating(false);
    }
  };

  const onRunSql = async () => {
    if (!selectedConnection) {
      toast({ title: "Pick a connection", description: "Choose a database first." });
      return;
    }
    if (!sql.trim()) {
      toast({ title: "No SQL", description: "Generate or paste a SELECT query." });
      return;
    }

    setRunning(true);
    try {
      const res = await api.post("/queries/run", {
        connection_id: selectedConnection,
        sql,
      });
      setColumns(res.data.columns);
      setRows(res.data.rows);
      setTruncated(res.data.truncated);
      toast({ title: "Query complete", description: "Results are ready." });
    } catch (e) {
      toast({
        title: "Query failed",
        description: getApiErrorMessage(e),
        variant: "destructive",
      });
    } finally {
      setRunning(false);
    }
  };

  const selectedConnObj = useMemo(() => {
    return connections.find((c) => c.connection_id === selectedConnection) || null;
  }, [connections, selectedConnection]);

  return (
    <div className="app" data-testid="dashboard-page">
      <AppHeader me={me} />

      <div className="app-body" data-testid="dashboard-body">
        <div className="content" data-testid="dashboard-content">
          <div className="grid" data-testid="dashboard-grid">
            <Card className="panel" data-testid="connections-panel">
              <div className="panel-top" data-testid="connections-panel-top">
                <div className="panel-title" data-testid="connections-title">
                  Connections
                </div>

                <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                  <DialogTrigger asChild>
                    <Button data-testid="add-connection-button" className="btn-primary">
                      Add
                    </Button>
                  </DialogTrigger>
                  <DialogContent data-testid="add-connection-dialog">
                    <DialogHeader>
                      <DialogTitle data-testid="add-connection-title">New PostgreSQL connection</DialogTitle>
                    </DialogHeader>
                    <div className="form" data-testid="add-connection-form">
                      <div className="field" data-testid="add-connection-name-field">
                        <div className="label" data-testid="add-connection-name-label">Name</div>
                        <Input
                          data-testid="add-connection-name-input"
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="e.g., Production"
                        />
                      </div>

                      <div className="field" data-testid="add-connection-string-field">
                        <div className="label" data-testid="add-connection-string-label">Connection string</div>
                        <Textarea
                          data-testid="add-connection-string-input"
                          value={newConnString}
                          onChange={(e) => setNewConnString(e.target.value)}
                          placeholder="postgres://user:password@host:5432/dbname"
                          className="mono"
                        />
                        <div className="hint" data-testid="add-connection-string-hint">
                          Stored encrypted. Never shown again.
                        </div>
                      </div>

                      <div className="field" data-testid="add-connection-schema-field">
                        <div className="label" data-testid="add-connection-schema-label">Schema notes (optional)</div>
                        <Textarea
                          data-testid="add-connection-schema-input"
                          value={newSchemaNotes}
                          onChange={(e) => setNewSchemaNotes(e.target.value)}
                          placeholder="Paste helpful notes: tables, column meanings, joins…"
                        />
                      </div>

                      <div className="actions" data-testid="add-connection-actions">
                        <Button
                          data-testid="add-connection-save-button"
                          className="btn-primary"
                          onClick={onCreateConnection}
                        >
                          Save connection
                        </Button>
                        <Button
                          data-testid="add-connection-cancel-button"
                          variant="secondary"
                          className="btn-secondary"
                          onClick={() => setCreateOpen(false)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              </div>

              <Separator data-testid="connections-separator" />

              <div className="connections" data-testid="connections-list">
                {connections.length === 0 ? (
                  <div className="empty" data-testid="connections-empty">
                    Add your first PostgreSQL connection.
                  </div>
                ) : (
                  connections.map((c) => (
                    <div
                      key={c.connection_id}
                      className={`conn ${selectedConnection === c.connection_id ? "active" : ""}`}
                      data-testid={`connection-item-${c.connection_id}`}
                      onClick={() => setSelectedConnection(c.connection_id)}
                      role="button"
                      tabIndex={0}
                    >
                      <div className="conn-main" data-testid={`connection-item-main-${c.connection_id}`}>
                        <div className="conn-name" data-testid={`connection-item-name-${c.connection_id}`}>
                          {c.name}
                        </div>
                        <div className="conn-sub" data-testid={`connection-item-sub-${c.connection_id}`}>
                          {c.schema_notes ? "Has schema notes" : "No schema notes"}
                        </div>
                      </div>
                      <div className="conn-actions" data-testid={`connection-item-actions-${c.connection_id}`}>
                        <Button
                          data-testid={`connection-test-button-${c.connection_id}`}
                          variant="secondary"
                          className="btn-secondary btn-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTestConnection(c.connection_id);
                          }}
                        >
                          Test
                        </Button>
                        <Button
                          data-testid={`connection-delete-button-${c.connection_id}`}
                          variant="ghost"
                          className="btn-ghost btn-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteConnection(c.connection_id);
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card className="panel" data-testid="query-panel">
              <div className="panel-top" data-testid="query-panel-top">
                <div className="panel-title" data-testid="query-title">
                  Query
                </div>
                <div className="access" data-testid="access-badge">
                  {allowed ? (
                    <div className="access-ok" data-testid="access-ok">
                      {access?.reason === "active" ? "Pro active" : "Trial active"}
                      {access?.reason === "trial" && trialLeft !== null ? (
                        <span className="access-sub" data-testid="trial-days-left">
                          {` • ${trialLeft} day(s) left`}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <div className="access-block" data-testid="access-blocked">
                      Trial ended — upgrade to run queries.
                    </div>
                  )}
                </div>
              </div>

              <div className="query-form" data-testid="query-form">
                <div className="field" data-testid="connection-select-field">
                  <div className="label" data-testid="connection-select-label">Connection</div>
                  <Select value={selectedConnection} onValueChange={setSelectedConnection}>
                    <SelectTrigger data-testid="connection-select">
                      <SelectValue data-testid="connection-select-value" placeholder="Choose a database" />
                    </SelectTrigger>
                    <SelectContent data-testid="connection-select-content">
                      {connections.map((c) => (
                        <SelectItem key={c.connection_id} value={c.connection_id} data-testid={`connection-select-option-${c.connection_id}`}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedConnObj ? (
                    <div className="hint" data-testid="connection-selected-hint">
                      {selectedConnObj.schema_notes
                        ? "Schema notes available (used for better SQL)."
                        : "No schema notes on this connection."}
                    </div>
                  ) : null}
                </div>

                <div className="field" data-testid="prompt-field">
                  <div className="label" data-testid="prompt-label">Ask in natural language</div>
                  <Textarea
                    data-testid="prompt-input"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="e.g., Top 10 customers by total spend in 2025"
                  />
                </div>

                <div className="actions" data-testid="query-actions">
                  <Button
                    data-testid="generate-sql-button"
                    className="btn-secondary"
                    variant="secondary"
                    onClick={onGenerateSql}
                    disabled={!allowed || generating}
                  >
                    {generating ? "Generating…" : "Generate SQL"}
                  </Button>
                  <Button
                    data-testid="run-sql-button"
                    className="btn-primary"
                    onClick={onRunSql}
                    disabled={!allowed || running}
                  >
                    {running ? "Running…" : "Run"}
                  </Button>
                </div>

                <div className="field" data-testid="sql-field">
                  <div className="label" data-testid="sql-label">SQL (read-only)</div>
                  <Textarea
                    data-testid="sql-input"
                    className="mono"
                    value={sql}
                    onChange={(e) => setSql(e.target.value)}
                    placeholder="Generated SQL will appear here…"
                  />
                  <div className="hint" data-testid="sql-hint">
                    Safety: only SELECT queries, max 100 rows.
                  </div>
                </div>

                <div className="results-area" data-testid="results-area">
                  {columns.length ? (
                    <ResultViewer columns={columns} rows={rows} truncated={truncated} />
                  ) : (
                    <div className="empty" data-testid="results-empty">
                      Run a query to see results.
                    </div>
                  )}
                </div>
              </div>
            </Card>
          </div>

          {!allowed ? (
            <Card className="upgrade" data-testid="upgrade-banner">
              <div className="upgrade-title" data-testid="upgrade-banner-title">
                Upgrade to Pro to keep running queries
              </div>
              <div className="upgrade-sub" data-testid="upgrade-banner-subtitle">
                Pro is $10/month. Your database connections remain saved.
              </div>
              <Button
                data-testid="upgrade-banner-button"
                className="btn-primary"
                onClick={() => (window.location.href = "/billing")}
              >
                Go to billing
              </Button>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
