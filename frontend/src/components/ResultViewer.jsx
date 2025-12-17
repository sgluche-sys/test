import React, { useMemo, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";

import Papa from "papaparse";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  LineChart,
  Line,
} from "recharts";

function downloadCsv(filename, csvText) {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function ResultViewer({ columns, rows, truncated }) {
  const [chartType, setChartType] = useState("bar");
  const [xCol, setXCol] = useState(columns?.[0] || "");
  const [yCol, setYCol] = useState(columns?.[1] || columns?.[0] || "");

  const data = useMemo(() => {
    const items = [];
    const colIndex = Object.fromEntries(columns.map((c, i) => [c, i]));
    for (const r of rows) {
      const obj = {};
      for (const c of columns) obj[c] = r[colIndex[c]];
      items.push(obj);
    }
    return items;
  }, [columns, rows]);

  const numericColumns = useMemo(() => {
    const colIndex = Object.fromEntries(columns.map((c, i) => [c, i]));
    const candidates = [];
    for (const c of columns) {
      const sample = rows.find((r) => r[colIndex[c]] !== null && r[colIndex[c]] !== undefined);
      const val = sample ? sample[colIndex[c]] : null;
      if (typeof val === "number") candidates.push(c);
    }
    return candidates.length ? candidates : columns;
  }, [columns, rows]);

  const onExport = () => {
    const csv = Papa.unparse(data);
    downloadCsv("sql-simplify-results.csv", csv);
  };

  const safeX = xCol || columns?.[0] || "";
  const safeY = yCol || numericColumns?.[0] || columns?.[0] || "";

  return (
    <div className="results" data-testid="result-viewer">
      <div className="results-top" data-testid="results-top">
        <div className="results-meta" data-testid="results-meta">
          <div className="results-count" data-testid="results-count">
            Rows: {rows.length}
          </div>
          {truncated ? (
            <div className="results-truncated" data-testid="results-truncated">
              Showing first 100 rows.
            </div>
          ) : null}
        </div>

        <Button
          data-testid="results-export-csv-button"
          className="btn-secondary"
          variant="secondary"
          onClick={onExport}
          disabled={!rows.length}
        >
          Export CSV
        </Button>
      </div>

      <Tabs defaultValue="table" className="results-tabs" data-testid="results-tabs">
        <TabsList className="results-tabs-list" data-testid="results-tabs-list">
          <TabsTrigger value="table" data-testid="results-table-tab">
            Table
          </TabsTrigger>
          <TabsTrigger value="chart" data-testid="results-chart-tab">
            Chart
          </TabsTrigger>
        </TabsList>

        <TabsContent value="table" data-testid="results-table-panel">
          <div className="table-wrap" data-testid="results-table-wrap">
            <Table data-testid="results-table">
              <TableHeader data-testid="results-table-header">
                <TableRow data-testid="results-table-header-row">
                  {columns.map((c) => (
                    <TableHead key={c} data-testid={`results-table-head-${c}`}>
                      {c}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody data-testid="results-table-body">
                {rows.map((r, idx) => (
                  <TableRow key={idx} data-testid={`results-table-row-${idx}`}>
                    {columns.map((c, j) => (
                      <TableCell key={`${idx}-${c}-${j}`} data-testid={`results-table-cell-${idx}-${c}`}>
                        {r[j] === null || r[j] === undefined ? "" : String(r[j])}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="chart" data-testid="results-chart-panel">
          <div className="chart-controls" data-testid="chart-controls">
            <div className="chart-control" data-testid="chart-type-control">
              <div className="chart-label" data-testid="chart-type-label">
                Type
              </div>
              <Select value={chartType} onValueChange={setChartType}>
                <SelectTrigger data-testid="chart-type-select">
                  <SelectValue data-testid="chart-type-select-value" placeholder="Choose" />
                </SelectTrigger>
                <SelectContent data-testid="chart-type-select-content">
                  <SelectItem value="bar" data-testid="chart-type-bar">
                    Bar
                  </SelectItem>
                  <SelectItem value="line" data-testid="chart-type-line">
                    Line
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="chart-control" data-testid="chart-x-control">
              <div className="chart-label" data-testid="chart-x-label">
                X
              </div>
              <Select value={safeX} onValueChange={setXCol}>
                <SelectTrigger data-testid="chart-x-select">
                  <SelectValue data-testid="chart-x-select-value" placeholder="Column" />
                </SelectTrigger>
                <SelectContent data-testid="chart-x-select-content">
                  {columns.map((c) => (
                    <SelectItem key={c} value={c} data-testid={`chart-x-option-${c}`}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="chart-control" data-testid="chart-y-control">
              <div className="chart-label" data-testid="chart-y-label">
                Y
              </div>
              <Select value={safeY} onValueChange={setYCol}>
                <SelectTrigger data-testid="chart-y-select">
                  <SelectValue data-testid="chart-y-select-value" placeholder="Column" />
                </SelectTrigger>
                <SelectContent data-testid="chart-y-select-content">
                  {numericColumns.map((c) => (
                    <SelectItem key={c} value={c} data-testid={`chart-y-option-${c}`}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="chart-wrap" data-testid="chart-wrap">
            {!rows.length ? (
              <div className="empty" data-testid="chart-empty">
                Run a query to see a chart.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={320}>
                {chartType === "bar" ? (
                  <BarChart data={data}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey={safeX} />
                    <YAxis />
                    <Tooltip />
                    <Bar dataKey={safeY} fill="#7c3aed" radius={[8, 8, 0, 0]} />
                  </BarChart>
                ) : (
                  <LineChart data={data}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey={safeX} />
                    <YAxis />
                    <Tooltip />
                    <Line type="monotone" dataKey={safeY} stroke="#7c3aed" strokeWidth={3} dot={false} />
                  </LineChart>
                )}
              </ResponsiveContainer>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
