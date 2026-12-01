import { useEffect, useRef, useState } from "react";
import { supabase } from "../db/supabase";

type OutstandingRow = {
  shop_id: string;
  shop_name: string;
  owner_name?: string | null;
  phone?: string | null;
  address?: string | null;
  is_active?: boolean;
  session_active?: boolean;
  route_order?: number;
  total_sold: number;
  total_returns: number;
  total_paid: number;
  total_settled: number;
  outstanding_amount: number;
  total_transactions: number;
  last_sale_at: string | null;
};

type TimelineEntry = {
  type: "sale" | "payment" | "settlement" | "return";
  date: string;
  amount: number;
  detail: string;
};

export default function OutstandingPage() {
  const [outstanding, setOutstanding] = useState<OutstandingRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [selectedShop, setSelectedShop] = useState<OutstandingRow | null>(null);
  const [shopHistory, setShopHistory] = useState<{ timeline: TimelineEntry[]; settlements: any[] } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "outstanding" | "settled">("all");
  const [settlementAmount, setSettlementAmount] = useState("");
  const [settlementNote, setSettlementNote] = useState("");
  const [settling, setSettling] = useState(false);
  const settlementRequestKey = useRef<string | null>(null);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData(): Promise<OutstandingRow[]> {
    setIsLoading(true);
    try {
      const { data: rows, error } = await supabase
        .from("outstanding_balances")
        .select("*")
        .order("shop_name");
      if (error) throw error;

      const normalizedRows = (rows || []).map((row: any) => ({
        ...row,
        total_sold: Number(row.total_sold || 0),
        total_returns: Number(row.total_returns || 0),
        total_paid: Number(row.total_paid || 0),
        total_settled: Number(row.total_settled || 0),
        outstanding_amount: Number(row.outstanding_amount || 0),
        total_transactions: Number(row.total_transactions || 0),
      })).sort((a, b) => b.outstanding_amount - a.outstanding_amount);
      setOutstanding(normalizedRows);
      setLastRefreshedAt(new Date().toISOString());
      return normalizedRows;
    } catch (err) {
      console.error("Failed to load outstanding:", err);
      return [];
    } finally {
      setIsLoading(false);
    }
  }
  async function loadShopHistory(shopId: string) {
    setHistoryLoading(true);
    try {
      const [
        { data: sales },
        { data: payments },
        { data: settlements },
        { data: returns },
      ] = await Promise.all([
        supabase
          .from("sales")
          .select("*, products(name, size_kg)")
          .eq("shop_id", shopId)
          .order("sold_at", { ascending: false })
          .limit(50),
        supabase
          .from("payments")
          .select("*")
          .eq("shop_id", shopId)
          .order("paid_at", { ascending: false }),
        supabase
          .from("outstanding_settlements")
          .select("*")
          .eq("shop_id", shopId)
          .order("settled_at", { ascending: false }),
        supabase
          .from("returns")
          .select("*, products(name)")
          .eq("shop_id", shopId)
          .order("returned_at", { ascending: false }),
      ]);

      const timeline: TimelineEntry[] = [
        ...(sales || []).map((s: any) => ({
          type: "sale" as const,
          date: s.sold_at,
          amount: Number(s.total_amount || 0),
          detail: `${s.quantity}x ${s.products?.name || "Product"}`,
        })),
        ...(payments || []).map((p: any) => ({
          type: "payment" as const,
          date: p.paid_at,
          amount: Number(p.amount || 0),
          detail: `${p.payment_type || "payment"}${p.notes ? ` - ${p.notes}` : ""}`,
        })),
        ...(settlements || []).map((st: any) => ({
          type: "settlement" as const,
          date: st.settled_at,
          amount: Number(st.settled_amount || 0),
          detail: `Settled by ${st.settled_by}${st.notes ? ` - ${st.notes}` : ""}`,
        })),
        ...(returns || []).map((r: any) => ({
          type: "return" as const,
          date: r.returned_at,
          amount: -Number((r.quantity || 0) * (r.unit_price || 0)),
          detail: `${r.quantity}x ${r.products?.name || "Product"} (${r.reason})`,
        })),
      ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

      setShopHistory({ timeline, settlements: settlements || [] });
    } catch (err) {
      console.error("Failed to load shop history:", err);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleSettle() {
    if (!selectedShop || !settlementAmount || parseFloat(settlementAmount) <= 0) return;

    setSettling(true);
    try {
      const amount = parseFloat(settlementAmount);

      const requestKey = settlementRequestKey.current || crypto.randomUUID();
      settlementRequestKey.current = requestKey;
      const { error } = await supabase.rpc("settle_outstanding_idempotent", {
        p_shop_id: selectedShop.shop_id,
        p_amount: amount,
        p_note: settlementNote.trim() || null,
        p_idempotency_key: requestKey,
      });
      if (error) throw error;

      settlementRequestKey.current = null;
      setSettlementAmount("");
      setSettlementNote("");
      const refreshedRows = await loadData();
      await loadShopHistory(selectedShop.shop_id);
      const refreshedShop = refreshedRows.find((row) => row.shop_id === selectedShop.shop_id);
      if (refreshedShop) {
        setSelectedShop(refreshedShop);
        setSettlementAmount(refreshedShop.outstanding_amount.toFixed(2));
      }
    } catch (err) {
      console.error("Settlement failed:", err);
    } finally {
      setSettling(false);
    }
  }

  function openShop(shop: OutstandingRow) {
    setSelectedShop(shop);
    setShopHistory(null);
    setSettlementAmount(Math.max(0, shop.outstanding_amount || 0).toFixed(2));
    loadShopHistory(shop.shop_id);
  }

  const filtered = outstanding.filter((s) => {
    const matchSearch =
      s.shop_name?.toLowerCase().includes(search.toLowerCase()) ||
      s.owner_name?.toLowerCase().includes(search.toLowerCase());
    const matchFilter =
      filter === "all" ? true : filter === "outstanding" ? s.outstanding_amount > 0 : s.outstanding_amount <= 0;
    return matchSearch && matchFilter;
  });

  const totalOutstanding = outstanding.reduce((sum, s) => sum + Math.max(0, s.outstanding_amount), 0);
  const totalShopsWithDebt = outstanding.filter((s) => s.outstanding_amount > 0).length;

  const typeConfig: Record<string, { label: string; bg: string; text: string; sign: string }> = {
    sale: { label: "Sale", bg: "bg-blue-100", text: "text-blue-700", sign: "+" },
    payment: { label: "Payment", bg: "bg-green-100", text: "text-green-700", sign: "-" },
    settlement: { label: "Settled", bg: "bg-purple-100", text: "text-purple-700", sign: "-" },
    return: { label: "Return", bg: "bg-orange-100", text: "text-orange-700", sign: "-" },
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <p className="text-slate-500">Loading...</p>
      </div>
    );
  }

  if (selectedShop) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div className="bg-white border-b px-6 py-4 shadow-sm sticky top-0 z-10">
          <button
            onClick={() => setSelectedShop(null)}
            className="text-slate-500 hover:text-slate-900 text-sm mb-2 flex items-center gap-1"
          >
            Back to all shops
          </button>
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">{selectedShop.shop_name}</h1>
              <div className="flex flex-wrap gap-3 mt-1 text-sm text-slate-500">
                {selectedShop.owner_name && <span>{selectedShop.owner_name}</span>}
                {selectedShop.phone && <span>{selectedShop.phone}</span>}
                {selectedShop.address && <span>{selectedShop.address}</span>}
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Current outstanding</p>
              <p className={`text-2xl font-bold ${selectedShop.outstanding_amount > 0 ? "text-rose-700" : "text-emerald-600"}`}>
                LKR {selectedShop.outstanding_amount.toFixed(2)}
              </p>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 max-w-5xl mx-auto space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {[
              { label: "Net Sold", value: `LKR ${selectedShop.total_sold.toFixed(2)}`, color: "text-slate-900" },
              { label: "Returns", value: `LKR ${(selectedShop.total_returns || 0).toFixed(2)}`, color: "text-orange-600" },
              { label: "Total Paid", value: `LKR ${selectedShop.total_paid.toFixed(2)}`, color: "text-slate-900" },
              {
                label: "Outstanding",
                value: `LKR ${selectedShop.outstanding_amount.toFixed(2)}`,
                color: selectedShop.outstanding_amount > 0 ? "text-rose-700" : "text-emerald-600",
              },
              {
                label: "Last Sale",
                value: selectedShop.last_sale_at ? new Date(selectedShop.last_sale_at).toLocaleDateString() : "Never",
                color: "text-slate-700",
              },
            ].map((card) => (
              <div key={card.label} className="bg-white rounded-xl border p-4 shadow-sm">
                <p className="text-xs text-slate-500 mb-1">{card.label}</p>
                <p className={`font-bold text-sm ${card.color}`}>{card.value}</p>
              </div>
            ))}
          </div>

          {selectedShop.outstanding_amount > 0 && (
            <div className="bg-white rounded-xl border p-4 shadow-sm">
              <h3 className="font-semibold text-slate-900 mb-3">Record Settlement</h3>
              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  type="number"
                  placeholder="Amount (LKR)"
                  className="w-full min-w-0 h-10 px-3 border rounded-lg text-sm"
                  value={settlementAmount}
                  onChange={(e) => setSettlementAmount(e.target.value)}
                />
                <input
                  type="text"
                  placeholder="Notes (optional)"
                  className="w-full min-w-0 h-10 px-3 border rounded-lg text-sm"
                  value={settlementNote}
                  onChange={(e) => setSettlementNote(e.target.value)}
                />
                <button
                  onClick={handleSettle}
                  disabled={settling || !settlementAmount}
                  className="h-10 rounded-lg bg-rose-600 px-4 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {settling ? "Saving..." : "Record Settlement"}
                </button>
                <button
                  onClick={() => setSettlementAmount(selectedShop.outstanding_amount.toFixed(2))}
                  className="h-10 rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Full amount
                </button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border overflow-hidden shadow-sm">
            <div className="px-4 py-3 border-b bg-slate-50">
              <h2 className="font-semibold text-slate-900">Full Transaction History</h2>
            </div>
            {historyLoading ? (
              <div className="p-8 text-center text-slate-500 text-sm">Loading history...</div>
            ) : !shopHistory?.timeline?.length ? (
              <div className="p-8 text-center text-slate-500 text-sm">No transactions yet</div>
            ) : (
              <div className="divide-y max-h-[60vh] overflow-y-auto">
                {shopHistory.timeline.map((entry, idx) => {
                  const cfg = typeConfig[entry.type];
                  return (
                    <div key={idx} className="px-4 py-3 flex items-center justify-between hover:bg-slate-50">
                      <div className="flex items-center gap-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${cfg.bg} ${cfg.text}`}>
                          {cfg.label}
                        </span>
                        <div>
                          <p className="text-sm text-slate-800">{entry.detail}</p>
                          <p className="text-xs text-slate-400">
                            {new Date(entry.date).toLocaleString("en-US", {
                              year: "numeric",
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <span
                          className={`font-semibold text-sm ${
                            entry.type === "sale" ? "text-rose-600" : entry.type === "return" ? "text-orange-600" : "text-emerald-600"
                          }`}
                        >
                          {cfg.sign} LKR {Math.abs(entry.amount || 0).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {shopHistory && shopHistory.settlements.length > 0 && (
            <div className="bg-white rounded-xl border overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b bg-slate-50">
                <h2 className="font-semibold text-slate-900">Settlement Records</h2>
              </div>
              <div className="divide-y">
                {shopHistory.settlements.map((s: any) => (
                  <div key={s.id} className="px-4 py-3 flex justify-between items-center">
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        Settled - LKR {Number(s.settled_amount || 0).toFixed(2)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {new Date(s.settled_at).toLocaleDateString("en-US", {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                        })}
                        {s.notes && ` - ${s.notes}`}
                      </p>
                    </div>
                    <span className="px-2 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-medium">
                      by {s.settled_by}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="bg-white border-b px-6 py-6 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900">Outstanding Balances</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="rounded-full bg-slate-900 px-2.5 py-1 font-semibold text-white">Cloud view</span>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                {lastRefreshedAt ? `Refreshed ${new Date(lastRefreshedAt).toLocaleString()}` : "Refreshes on load"}
              </span>
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-sm text-slate-500">
          <span>
            Total outstanding: <span className="font-semibold text-rose-600">LKR {totalOutstanding.toFixed(2)}</span>
          </span>
          <span>
            Shops with debt: <span className="font-semibold text-slate-900">{totalShopsWithDebt}</span>
          </span>
        </div>
      </div>

      <div className="px-6 py-6 max-w-6xl mx-auto space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="text"
            placeholder="Search shop or owner..."
            className="w-full min-w-0 h-12 rounded-3xl border border-slate-300 bg-white px-4 text-sm text-slate-700 shadow-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex gap-2 flex-wrap">
            {(["all", "outstanding", "settled"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`h-12 rounded-3xl px-5 text-sm font-semibold capitalize transition ${
                  filter === f ? "bg-slate-900 text-white" : "bg-white text-slate-700 border border-slate-300 hover:bg-slate-100"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {filtered.map((shop) => {
            const balance = Math.max(0, shop.outstanding_amount || 0);
            const isDebt = balance > 0;
            
            // Calculate outstanding age in days (since last sale)
            let outstandingAgeDays = 0;
            if (shop.last_sale_at && isDebt) {
              const diffMs = new Date().getTime() - new Date(shop.last_sale_at).getTime();
              outstandingAgeDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
            }
            
            const isOver7Days = outstandingAgeDays >= 7;
            const isOver30Days = outstandingAgeDays >= 30;
            
            return (
              <div
                key={shop.shop_id}
                className={`rounded-3xl border p-5 bg-white shadow-sm ${isOver30Days ? "border-red-400 bg-red-50" : isOver7Days ? "border-amber-300 bg-amber-50" : isDebt ? "border-rose-100" : "border-slate-200"}`}
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex items-center gap-3">
                      <span
                        className={`inline-flex h-10 min-w-[40px] items-center justify-center rounded-full text-sm font-semibold ${
                          isOver30Days ? "bg-red-600 text-white" : isOver7Days ? "bg-amber-500 text-white" : isDebt ? "bg-rose-100 text-rose-700" : "bg-slate-900 text-white"
                        }`}
                      >
                        {isOver30Days ? "🔴" : isOver7Days ? "🟡" : isDebt ? "!!" : "OK"}
                      </span>
                      <div className="min-w-0">
                        <p className="text-lg font-semibold text-slate-900 truncate">{shop.shop_name || "Unnamed shop"}</p>
                        <p className="mt-1 text-sm text-slate-500 truncate">
                          {shop.owner_name || "Owner unavailable"} - {shop.address || "Location unavailable"}
                        </p>
                      </div>
                      {/* Outstanding Age Badge */}
                      {isOver30Days && (
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-red-600 text-white text-xs font-bold whitespace-nowrap">
                          🔴 {outstandingAgeDays}+ days
                        </span>
                      )}
                      {isOver7Days && !isOver30Days && (
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-amber-500 text-white text-xs font-bold whitespace-nowrap">
                          🟡 {outstandingAgeDays} days
                        </span>
                      )}
                    </div>
                    <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-500">
                      <span>{shop.total_transactions || 0} transactions</span>
                      {shop.last_sale_at && (
                        <span className={isOver7Days ? "text-amber-700 font-semibold" : ""}>
                          Last sale: {new Date(shop.last_sale_at).toLocaleDateString()}
                        </span>
                      )}
                      {outstandingAgeDays > 0 && isDebt && (
                        <span className={`font-semibold ${isOver30Days ? "text-red-700" : isOver7Days ? "text-amber-700" : "text-slate-500"}`}>
                          Outstanding age: {outstandingAgeDays} day{outstandingAgeDays !== 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 items-start sm:items-end text-right">
                    <div>
                      <p className={`text-2xl font-bold ${isDebt ? "text-rose-700" : "text-slate-900"}`}>
                        LKR {balance.toFixed(2)}
                      </p>
                      <p className="text-xs text-slate-400">Sold: LKR {shop.total_sold.toFixed(2)}</p>
                    </div>
                    <button
                      onClick={() => openShop(shop)}
                      className={`rounded-3xl px-5 py-3 text-sm font-semibold text-white ${
                        isDebt ? "bg-rose-700 hover:bg-rose-800" : "bg-slate-900 hover:bg-slate-800"
                      }`}
                    >
                      {isOver7Days ? "⚠ Collect Now" : "Record Collection"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {filtered.length === 0 && (
            <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No shops found.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

