import { useState, useEffect } from "react";
import { supabase } from "../db/supabase";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export default function ReportsPage() {
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly">("daily");
  const [reportData, setReportData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    generateReport();
  }, [period]);

  async function generateReport() {
    setIsLoading(true);
    try {
      setErrorMessage("");
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit",
      }).format(new Date());
      const shiftDate = (date: string, days: number) => {
        const shifted = new Date(`${date}T12:00:00+05:30`);
        shifted.setUTCDate(shifted.getUTCDate() + days);
        return new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit",
        }).format(shifted);
      };
      const startDate = period === "daily" ? today
        : period === "weekly" ? shiftDate(today, -6)
        : `${today.slice(0, 7)}-01`;
      const startAt = `${startDate}T00:00:00+05:30`;
      const endAt = `${shiftDate(today, 1)}T00:00:00+05:30`;

      const results = await Promise.all([
          supabase
            .from("sales")
            .select("*, shops(name), products(name, size_kg)")
            .gte("sold_at", startAt).lt("sold_at", endAt).is("voided_at", null),
          supabase
            .from("payments")
            .select("*, shops(name)")
            .gte("paid_at", startAt).lt("paid_at", endAt).is("voided_at", null),
          supabase
            .from("expenses")
            .select("*")
            .gte("spent_at", startAt).lt("spent_at", endAt).is("voided_at", null),
          supabase
            .from("returns")
            .select("*, shops(name), products(name)")
            .gte("returned_at", startAt).lt("returned_at", endAt).is("voided_at", null),
        ]);
      const failed = results.find(result => result.error);
      if (failed?.error) throw failed.error;
      const [salesResult, paymentsResult, expensesResult, returnsResult] = results;
      const sales = salesResult.data || [];
      const payments = paymentsResult.data || [];
      const expenses = expensesResult.data || [];
      const returns = returnsResult.data || [];

      const totalRevenue = sales.reduce((s: number, r: any) => s + (Number(r.total_amount) || 0), 0);
      const totalCollected = payments.reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0);
      const totalExpenses = expenses.reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0);
      const totalLosses = returns.reduce((s: number, r: any) => s + (Number(r.total_loss) || 0), 0);
      const netAfterExpenses = totalCollected - totalExpenses;

      setReportData({ sales, payments, expenses, returns, totalRevenue, totalCollected, totalExpenses, totalLosses, netAfterExpenses, startDate, endDate: today });
    } catch (err) {
      console.error("Failed to generate report:", err);
      setErrorMessage(err instanceof Error ? err.message : "Could not load report data. Please try again.");
      setReportData(null);
    } finally {
      setIsLoading(false);
    }
  }

  function downloadPDF() {
    if (!reportData) return;

    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text("Flour Distribution Report", 14, 22);
    doc.setFontSize(11);
    doc.text(`Period: ${period.toUpperCase()} (${reportData.startDate} to ${reportData.endDate}, Sri Lanka time) | Generated: ${new Date().toLocaleString()}`, 14, 30);

    autoTable(doc, {
      startY: 40,
      head: [["Metric", "Amount (LKR)"]],
      body: [
        ["Total Revenue", reportData.totalRevenue.toFixed(2)],
        ["Total Collected", reportData.totalCollected.toFixed(2)],
        ["Total Expenses", reportData.totalExpenses.toFixed(2)],
        ["Total Returns/Losses", reportData.totalLosses.toFixed(2)],
        ["Collected minus expenses (not verified bank deposit)", reportData.netAfterExpenses.toFixed(2)],
      ],
    });

    doc.save(`flour-report-${period}-${new Date().toISOString().split("T")[0]}.pdf`);
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b px-6 py-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold text-gray-900">Reports</h1>
          <button
            onClick={downloadPDF}
            disabled={!reportData}
            className="px-4 py-2 bg-black text-white rounded-lg text-sm font-semibold hover:bg-gray-800 disabled:opacity-50"
          >
            Download PDF
          </button>
        </div>
      </div>

      <div className="px-6 py-6 max-w-7xl mx-auto">
        <div className="flex gap-2 mb-6">
          {(["daily", "weekly", "monthly"] as const).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold capitalize border ${
                period === p
                  ? "bg-black text-white border-black"
                  : "bg-white border-gray-300 hover:border-gray-400"
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        {isLoading ? (
          <p className="text-gray-500">Loading...</p>
        ) : errorMessage ? (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">Report could not be generated: {errorMessage}</div>
        ) : reportData ? (
          <>
            <p className="mb-4 text-sm text-gray-500">Showing {reportData.startDate} through {reportData.endDate} (Sri Lanka time). Voided records are excluded. Returns/losses are shown separately and are not subtracted from sales revenue.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
              {[
                { label: "Sales revenue (billed)", value: reportData.totalRevenue, color: "text-blue-600", bg: "bg-blue-50" },
                { label: "Payments collected (all methods)", value: reportData.totalCollected, color: "text-green-600", bg: "bg-green-50" },
                { label: "Expenses", value: reportData.totalExpenses, color: "text-orange-600", bg: "bg-orange-50" },
                { label: "Returned goods loss value (separate)", value: reportData.totalLosses, color: "text-red-600", bg: "bg-red-50" },
                { label: "Collected minus expenses (not bank-confirmed)", value: reportData.netAfterExpenses, color: "text-purple-600", bg: "bg-purple-50" },
              ].map((item) => (
                <div key={item.label} className={`rounded-lg border p-6 ${item.bg}`}>
                  <p className="text-sm text-gray-600 mb-2">{item.label}</p>
                  <p className={`text-2xl font-bold ${item.color}`}>
                    LKR {item.value.toFixed(2)}
                  </p>
                </div>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

