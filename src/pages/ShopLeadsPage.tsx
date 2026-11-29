import { useState, useEffect } from "react";
import { supabase } from "../db/supabase";

type LeadStatus = "pending" | "approved" | "rejected";

interface ShopLead {
  id: string;
  name: string;
  owner_name: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  status: LeadStatus;
  driver_id: string;
  reviewed_at: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export default function ShopLeadsPage() {
  const [leads, setLeads] = useState<ShopLead[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("pending");
  const [message, setMessage] = useState("");

  async function loadLeads() {
    setIsLoading(true);
    setMessage("");
    const { data, error } = await supabase
      .from("shop_leads")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) setMessage("Error loading leads: " + error.message);
    else setLeads((data as ShopLead[]) || []);
    setIsLoading(false);
  }

  useEffect(() => { loadLeads(); }, []);

  const shortId = (id: string) => (id ? id.slice(0, 8) + "..." : "");

  const approveLead = async (lead: ShopLead) => {
    if (!window.confirm(`Approve "${lead.name}"? This will create a new shop.`)) return;
    setBusyId(lead.id);
    setMessage("");
    try {
      const { error } = await supabase.rpc("approve_shop_lead", { p_lead_id: lead.id });
      if (error) throw error;
      setMessage(`Approved "${lead.name}" and created the shop.`);
      await loadLeads();
    } catch (err: any) {
      setMessage("Error: " + (err?.message || err));
    } finally {
      setBusyId(null);
    }
  };

  const rejectLead = async (lead: ShopLead) => {
    const reason = window.prompt(`Reject "${lead.name}"? Enter an optional reason.`);
    if (reason === null) return;
    setBusyId(lead.id);
    setMessage("");
    try {
      const { error } = await supabase.rpc("reject_shop_lead", {
        p_lead_id: lead.id,
        p_reason: reason || "",
      });
      if (error) throw error;
      setMessage(`Rejected "${lead.name}".`);
      await loadLeads();
    } catch (err: any) {
      setMessage("Error: " + (err?.message || err));
    } finally {
      setBusyId(null);
    }
  };

  const filtered = leads.filter((l) => filter === "all" || l.status === filter);

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Shop Leads</h1>
          <p className="text-sm text-gray-500 mt-1">Driver-submitted leads awaiting approval.</p>
        </div>
        <div className="flex gap-2">
          {(["pending", "all", "approved", "rejected"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 text-sm rounded-lg border font-medium capitalize ${
                filter === f
                  ? "bg-gray-900 text-white border-gray-900"
                  : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {message && (
        <div className={`p-3 rounded-lg text-sm mb-4 font-medium ${
          message.startsWith("Error") ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"
        }`}>
          {message}
        </div>
      )}

      {isLoading ? (
        <div className="bg-white rounded-xl border p-8 text-center text-gray-500 text-sm">Loading...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-xl border p-8 text-center text-gray-500 text-sm">
          No {filter} shop leads.{ " " }
          {filter === "pending" ? " When a driver submits a lead, it appears here." : "" }
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((lead) => (
            <div key={lead.id} className="bg-white rounded-xl border p-5 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-gray-900 text-lg">{lead.name}</p>
                {lead.owner_name && <p className="text-sm text-gray-500">{lead.owner_name}</p>}
              </div>
              <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                lead.status === "approved"
                  ? "bg-green-100 text-green-700"
                  : lead.status === "rejected"
                    ? "bg-red-100 text-red-700"
                    : "bg-amber-100 text-amber-700"
              }`}>
                {lead.status}
              </span>
            </div>
            {(lead.phone || lead.address) && (
              <div className="text-sm text-gray-600 space-y-0.5">
                {lead.phone && <p>Phone: {lead.phone}</p>}
                {lead.address && <p>Address: {lead.address}</p>}
              </div>
            )}
            {lead.notes && <p className="text-sm text-gray-500">{lead.notes}</p>}
            {lead.rejection_reason && lead.status === "rejected" && (
              <p className="text-sm text-rose-600 bg-rose-50 rounded-lg px-3 py-2">
                Reason: {lead.rejection_reason}
              </p>
            )}
            <div className="mt-auto flex items-center justify-between gap-2 pt-3 border-t">
              <p className="text-xs text-gray-400">
                Driver {shortId(lead.driver_id)} {"\u2022"} {new Date(lead.created_at).toLocaleDateString()}
              </p>
              <div className="flex gap-2">
                {lead.status === "pending" && (
                  <>
                    <button
                      onClick={() => rejectLead(lead)}
                      disabled={busyId === lead.id}
                      className="px-3 py-1.5 text-sm rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >Reject</button>
                    <button
                      onClick={() => approveLead(lead)}
                      disabled={busyId === lead.id}
                      className="px-3 py-1.5 text-sm rounded-lg bg-black text-white hover:bg-gray-800 disabled:opacity-50"
                    >Approve</button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      )}
    </div>
  );
}
