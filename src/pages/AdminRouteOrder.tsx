import { useState, useEffect } from "react";
import { supabase } from "../db/supabase";

export default function AdminRouteOrder() {
  const [shops, setShops] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [dragId, setDragId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [useOverrides, setUseOverrides] = useState(false);

  const today = new Date().toISOString().split("T")[0];

  useEffect(() => { loadData(); }, []);

  async function loadData() {
    setIsLoading(true);
    try {
      const [shopsResult, overridesResult] = await Promise.all([
        supabase.from("shops").select("*").eq("is_active", true).order("route_order"),
        supabase.from("route_overrides").select("*").eq("session_date", today).order("override_order"),
      ]);

      setShops(shopsResult.data || []);
      
      const overrideMap: Record<string, number> = {};
      if (overridesResult.data && overridesResult.data.length > 0) {
        setUseOverrides(true);
        overridesResult.data.forEach((o: any) => {
          overrideMap[o.shop_id] = o.override_order;
        });
      } else {
        shopsResult.data?.forEach((s: any, i: number) => {
          overrideMap[s.id] = s.route_order || i + 1;
        });
      }
      setOverrides(overrideMap);
    } catch (err) {
      console.error("Failed to load:", err);
    } finally {
      setIsLoading(false);
    }
  }

  function getSortedShops() {
    return [...shops].sort((a, b) => {
      const aOrder = overrides[a.id] ?? a.route_order ?? 999;
      const bOrder = overrides[b.id] ?? b.route_order ?? 999;
      return aOrder - bOrder;
    });
  }

  function handleDragStart(e: React.DragEvent, shopId: string) {
    setDragId(shopId);
    e.dataTransfer.effectAllowed = "move";
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }

  function handleDrop(e: React.DragEvent, targetShopId: string) {
    e.preventDefault();
    if (!dragId || dragId === targetShopId) return;

    const sorted = getSortedShops();
    const shopIds = sorted.map(s => s.id);
    const fromIdx = shopIds.indexOf(dragId);
    const toIdx = shopIds.indexOf(targetShopId);
    
    if (fromIdx === -1 || toIdx === -1) return;

    // Reorder
    shopIds.splice(fromIdx, 1);
    shopIds.splice(toIdx, 0, dragId);

    const newOverrides: Record<string, number> = {};
    shopIds.forEach((id, idx) => {
      newOverrides[id] = idx + 1;
    });
    setOverrides(newOverrides);
    setUseOverrides(true);
    setDragId(null);
  }

  async function handleSaveOverrides() {
    setSaving(true);
    setMessage("");
    try {
      // Delete existing overrides for today
      await supabase.from("route_overrides").delete().eq("session_date", today);

      // Insert new overrides
      if (useOverrides) {
        const entries = Object.entries(overrides).map(([shopId, order]) => ({
          session_date: today,
          shop_id: shopId,
          override_order: order,
        }));
        if (entries.length > 0) {
          const { error } = await supabase.from("route_overrides").insert(entries);
          if (error) throw error;
        }
      }
      setMessage("Route order saved for today!");
    } catch (err: any) {
      setMessage("Error: " + err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleResetToDefault() {
    setSaving(true);
    try {
      await supabase.from("route_overrides").delete().eq("session_date", today);
      const defaultOverrides: Record<string, number> = {};
      shops.forEach((s, i) => { defaultOverrides[s.id] = s.route_order || i + 1; });
      setOverrides(defaultOverrides);
      setUseOverrides(false);
      setMessage("Reset to default route order.");
    } catch (err: any) {
      setMessage("Error: " + err.message);
    } finally {
      setSaving(false);
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-gray-500">Loading...</p>
      </div>
    );
  }

  const sortedShops = getSortedShops();

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b px-6 py-4 shadow-sm">
        <h1 className="text-2xl font-bold text-gray-900">Today's Route Order</h1>
        <p className="text-sm text-gray-500 mt-1">
          {new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}
          {" — "}
          Drag to reorder for today only
        </p>
      </div>

      <div className="px-6 py-4 max-w-3xl mx-auto space-y-4">
        {message && (
          <div className={`p-3 rounded-lg text-sm font-medium ${
            message.startsWith("Error") ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"
          }`}>
            {message}
          </div>
        )}

        <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b bg-gray-50 flex items-center justify-between">
            <span className="font-semibold text-gray-700">
              {shops.length} shops {useOverrides ? "(custom order today)" : "(default order)"}
            </span>
            <div className="flex gap-2">
              <button
                onClick={handleResetToDefault}
                disabled={saving || !useOverrides}
                className="px-3 py-1.5 text-xs rounded-lg border text-gray-600 hover:bg-gray-100 disabled:opacity-50"
              >
                Reset
              </button>
              <button
                onClick={handleSaveOverrides}
                disabled={saving}
                className="px-4 py-1.5 text-xs rounded-lg bg-black text-white hover:bg-gray-800 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Order"}
              </button>
            </div>
          </div>

          <div className="divide-y">
            {sortedShops.map((shop, idx) => (
              <div
                key={shop.id}
                draggable
                onDragStart={(e) => handleDragStart(e, shop.id)}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, shop.id)}
                className={`flex items-center gap-4 px-4 py-3 hover:bg-gray-50 cursor-grab active:cursor-grabbing transition-colors ${
                  dragId === shop.id ? "opacity-50 bg-blue-50" : ""
                }`}
              >
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm font-bold flex-shrink-0">
                    {idx + 1}
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 truncate">{shop.name}</p>
                    <p className="text-xs text-gray-500 truncate">{shop.address || "No address"}</p>
                  </div>
                </div>
                <div className="text-xs text-gray-400">
                  Default: #{shop.route_order || "—"}
                </div>
                <button
                  onClick={() => {
                    // Move up
                    if (idx === 0) return;
                    const entries = Object.entries(overrides).sort(([, a], [, b]) => a - b);
                    const currentId = shop.id;
                    const prevId = sortedShops[idx - 1].id;
                    const currentOrder = overrides[currentId] || shop.route_order || idx + 1;
                    const prevOrder = overrides[prevId] || sortedShops[idx - 1].route_order || idx;
                    const newOverrides = { ...overrides };
                    newOverrides[currentId] = prevOrder;
                    newOverrides[prevId] = currentOrder;
                    setOverrides(newOverrides);
                    setUseOverrides(true);
                  }}
                  className="p-1 text-gray-400 hover:text-gray-700"
                  title="Move up"
                >
                  ↑
                </button>
                <button
                  onClick={() => {
                    // Move down
                    if (idx >= sortedShops.length - 1) return;
                    const currentId = shop.id;
                    const nextId = sortedShops[idx + 1].id;
                    const currentOrder = overrides[currentId] || shop.route_order || idx + 1;
                    const nextOrder = overrides[nextId] || sortedShops[idx + 1].route_order || idx + 2;
                    const newOverrides = { ...overrides };
                    newOverrides[currentId] = nextOrder;
                    newOverrides[nextId] = currentOrder;
                    setOverrides(newOverrides);
                    setUseOverrides(true);
                  }}
                  className="p-1 text-gray-400 hover:text-gray-700"
                  title="Move down"
                >
                  ↓
                </button>
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-gray-400 text-center">
          💡 Drag & drop or use ↑↓ buttons to reorder. Changes apply only for today.
        </p>
      </div>
    </div>
  );
}
