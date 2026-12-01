"use client";

import {
  ArrowLeft,
  BookmarkPlus,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  Info,
  Mail,
  MapPin,
  MessageSquare,
  Paperclip,
  Pencil,
  Phone,
  Reply,
  Save,
  Send,
  Star,
  Trash2,
  X,
  FileText,
  Activity,
} from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState, useEffect, useMemo } from "react";
import { LEAD_INDUSTRY_MAX_LENGTH } from "@/lib/crm/industries";
import { useLead, useUpdateLead, useAddLeadNote, useAddLeadActivity, useCrmAssignees, useCrmLabels, useCrmPipelines, useLeadFields } from "@/hooks/use-crm";
import { useAuthStore } from "@/store/auth";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import {
  ApiLeadPriority,
  ApiLeadStatus,
  LeadApiItem,
  LeadNote,
  LeadActivity,
  LeadContact,
  UpdateLeadPayload,
  LeadCustomFields,
} from "@/lib/api/crm";
import ConfirmDeleteModal from "@/components/ui/confirm-delete-modal";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { EmailPanel } from "@/components/crm/email/email-panel";
import { isValidUrl, normalizeWebsite, parseProfileUrls } from "@/lib/crm/lead-fields";
import {
  formValuesFromLead,
  serializeCustomFields,
  validateCustomFieldValues,
  visibleLeadFieldsForDetail,
} from "@/lib/crm/custom-fields";
import { getLeadDetailDisplay } from "@/lib/crm/lead-details";
import { LEAD_BUDGET_CURRENCIES, fromDateTimeLocalValue, toDateTimeLocalValue } from "@/lib/crm/lead-budget";
import { useSavedLocations } from "@/hooks/use-saved-locations";
import { LeadContactHeroSlider, LeadContactsSlider, type LeadContactErrors } from "@/components/crm/lead-contacts";
import { LeadCustomFieldsEditor } from "@/components/crm/lead-custom-fields-editor";
import { LeadFieldDialog } from "@/components/crm/lead-field-dialog";
import { IndustryCombobox } from "@/components/crm/industry-combobox";

/* --- Mock Lead Data -------------------------------------- */

interface LeadDetail {
  id: string;
  name: string;
  phone: string;
  location: string;
  statusTag: string;
  status: string;
  statusColor: string;
  uploadedBy: string;
  lastInteraction: string;
  source: string;
  assignTo: string;
  assignColor: string;
  nextAction: string;
  priority: string;
  priorityColor: string;
  created: string;
  avatar: string;
  time: string;
}

const MOCK_LEAD: LeadDetail = {
  id: "lead-1",
  name: "Lane Wade",
  phone: "+44 7700 900000",
  location: "Shoreditch, London ...",
  statusTag: "Contacted",
  status: "Contacted",
  statusColor: "#E879A0",
  uploadedBy: "Collins Bill",
  lastInteraction: "Asked for Pricing",
  source: "Referral",
  assignTo: "Unassigned",
  assignColor: "#EF4444",
  nextAction: "Call Tomorrow",
  priority: "Medium",
  priorityColor: "#3B82F6",
  created: "Apr 23, 2026. 1:32pm",
  avatar: "/avatars/male-avatar.png",
  time: "2 days ago",
};


const PRIORITY_OPTIONS = [
  { label: "Low", color: "#6B7280" },
  { label: "Medium", color: "#3B82F6" },
  { label: "High", color: "#F59E0B" },
  { label: "Urgent", color: "#EF4444" },
];

const ASSIGN_OPTIONS = [
  { label: "Unassigned", color: "#EF4444" },
  { label: "Collins Bill", color: "#10B981" },
  { label: "Lane Wade", color: "#3B82F6" },
  { label: "Francis N.", color: "#8B5CF6" },
];



/* --- Notes Panel --------------------------------------- */

function NotesPanel({ leadId, notes = [], basePath = "/admin" }: { leadId: string | number; notes: LeadNote[]; basePath?: "/admin" | "/agent" }) {
  const [noteContent, setNoteContent] = useState("");
  const { mutate: addNote, isPending } = useAddLeadNote({
    onSuccess: () => {
      setNoteContent("");
      toast.success("Note added successfully");
    }
  }, basePath);

  const handleAddNote = () => {
    if (!noteContent.trim()) return;
    addNote({ leadId, payload: { note: noteContent } });
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-[24px] sm:rounded-[32px] p-6 sm:p-8 shadow-[0_-3px_9px_rgb(255_255_255_/_25%),0_6px_12px_rgb(0_0_0_/_45%)] border border-gray-100 min-h-[500px]">
      <div className="flex items-center gap-3 sm:gap-4 mb-6 pb-4 border-b border-gray-100">
        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-orange-50 flex items-center justify-center border border-orange-100 shadow-sm shrink-0">
          <FileText size={18} className="text-orange-600" />
        </div>
        <div>
          <h2 className="text-[16px] sm:text-[18px] font-semibold text-[#0B1215]">Notes</h2>
          <p className="text-[10px] sm:text-[11px] text-gray-400 font-normal">{notes.length} note{notes.length !== 1 ? 's' : ''}</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto pr-2 space-y-4 mb-4">
        {notes.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-gray-400">
            <FileText size={40} className="mb-3 opacity-20" />
            <p className="text-[14px] italic">No notes yet.</p>
          </div>
        ) : (
          notes.map((note) => (
            <div key={note.id} className="bg-gray-50 p-4 rounded-2xl border border-gray-100 shadow-[0_2px_8px_rgba(0,0,0,0.08)]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] font-semibold text-gray-700">{note.creator?.name || "System"}</span>
                <span className="text-[10px] text-gray-400">
                  {note.created_at ? new Date(note.created_at).toLocaleString() : ''}
                </span>
              </div>
              <p className="text-[13px] text-gray-600 whitespace-pre-wrap leading-relaxed">{note.note}</p>
            </div>
          ))
        )}
      </div>

      <div className="mt-auto border-t border-gray-100 pt-4">
        <textarea
          value={noteContent}
          onChange={(e) => setNoteContent(e.target.value)}
          placeholder="Type a new note..."
          className="w-full h-[100px] resize-none outline-none text-[13px] text-[#374151] placeholder:text-gray-300 bg-gray-50 border border-gray-200 rounded-xl p-3 mb-3 shadow-[0_2px_6px_rgba(0,0,0,0.06)]"
        />
        <button
          onClick={handleAddNote}
          disabled={!noteContent.trim() || isPending}
          className="w-full flex items-center justify-center gap-2 px-6 py-2.5 bg-[#0B1215] text-white rounded-[12px] text-[13px] font-semibold transition-all hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_4px_10px_rgba(11,18,21,0.25)] cursor-pointer"
        >
          {isPending ? "Saving..." : "Add Note"}
        </button>
      </div>
    </div>
  );
}

/* --- Activities Panel ---------------------------------- */

function ActivitiesPanel({ leadId, activities = [], basePath = "/admin" }: { leadId: string | number; activities: LeadActivity[]; basePath?: "/admin" | "/agent" }) {
  const [activityType, setActivityType] = useState("call");
  const [description, setDescription] = useState("");
  const { mutate: logActivity, isPending } = useAddLeadActivity({
    onSuccess: () => {
      setDescription("");
      toast.success("Activity logged");
    }
  }, basePath);

  const handleLogActivity = () => {
    if (!description.trim()) return;
    logActivity({
      leadId,
      payload: { type: activityType, description, happened_at: new Date().toISOString() }
    });
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-[24px] sm:rounded-[32px] p-6 sm:p-8 shadow-[0_-3px_9px_rgb(255_255_255_/_25%),0_6px_12px_rgb(0_0_0_/_45%)] border border-gray-100 min-h-[500px]">
      <div className="flex items-center gap-3 sm:gap-4 mb-6 pb-4 border-b border-gray-100">
        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-blue-50 flex items-center justify-center border border-blue-100 shadow-sm shrink-0">
          <Activity size={18} className="text-blue-600" />
        </div>
        <div>
          <h2 className="text-[16px] sm:text-[18px] font-semibold text-[#0B1215]">Activities</h2>
          <p className="text-[10px] sm:text-[11px] text-gray-400 font-normal">{activities.length} activit{activities.length !== 1 ? 'ies' : 'y'}</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto pr-2 space-y-4 mb-4 relative before:absolute before:inset-y-0 before:left-[19px] before:w-px before:bg-gray-200">
        {activities.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-gray-400 relative z-10 bg-white">
            <Activity size={40} className="mb-3 opacity-20" />
            <p className="text-[14px] italic">No activities yet.</p>
          </div>
        ) : (
          activities.map((act) => (
            <div key={act.id} className="relative z-10 flex gap-4">
              <div className="w-10 h-10 rounded-full bg-white border border-gray-200 flex items-center justify-center shrink-0 shadow-sm">
                <Activity size={16} className="text-gray-500" />
              </div>
              <div className="flex-1 bg-gray-50 p-4 rounded-2xl border border-gray-100 shadow-[0_2px_8px_rgba(0,0,0,0.08)]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[13px] font-semibold text-gray-700 capitalize">{act.type.replace('_', ' ')}</span>
                  <span className="text-[10px] text-gray-400">
                    {act.happened_at ? new Date(act.happened_at).toLocaleString() : ''}
                  </span>
                </div>
                <p className="text-[12px] text-gray-600 font-medium mb-1">By {act.creator?.name || "System"}</p>
                {act.description && <p className="text-[12px] text-gray-500">{act.description}</p>}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="mt-auto border-t border-gray-100 pt-4 space-y-3">
        <SearchableSelect
          value={activityType}
          onChange={setActivityType}
          options={[
            { value: "call", label: "Call" },
            { value: "meeting", label: "Meeting" },
            { value: "email", label: "Email Sent" },
            { value: "note", label: "Note Added" },
            { value: "status_change", label: "Status Change" },
            { value: "other", label: "Other" },
          ]}
          className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-[13px] text-gray-700 shadow-[0_2px_6px_rgba(0,0,0,0.06)]"
        />
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Activity description..."
          className="w-full outline-none text-[13px] text-[#374151] placeholder:text-gray-300 bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 shadow-[0_2px_6px_rgba(0,0,0,0.06)]"
        />
        <button
          onClick={handleLogActivity}
          disabled={!description.trim() || isPending}
          className="w-full flex items-center justify-center gap-2 px-6 py-2.5 bg-[#0B1215] text-white rounded-[12px] text-[13px] font-semibold transition-all hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_4px_10px_rgba(11,18,21,0.25)] cursor-pointer"
        >
          {isPending ? "Logging..." : "Log Activity"}
        </button>
      </div>
    </div>
  );
}

/* --- Lead Interaction Panel (Tabs) ----------------------- */

function LeadInteractionPanel({
  leadId,
  leadName,
  leadEmail,
  companyId,
  notes,
  activities,
  basePath = "/admin",
}: {
  leadId: string | number;
  leadName: string;
  leadEmail?: string | null;
  companyId?: number | string;
  notes: LeadNote[];
  activities: LeadActivity[];
  basePath?: "/admin" | "/agent";
}) {
  const [activeTab, setActiveTab] = useState<"emails" | "notes" | "activities">("emails");

  return (
    <div className="flex-1 flex flex-col h-full min-h-[500px]">
      <div className="flex items-center gap-2 mb-4 bg-white/10 border border-white/15 backdrop-blur-sm p-1 rounded-2xl w-fit shadow-[0_-2px_8px_rgb(255_255_255_/_15%),0_4px_10px_rgb(0_0_0_/_35%)]">
        <button
          onClick={() => setActiveTab("emails")}
          className={`px-5 py-2 rounded-[14px] text-[12px] font-semibold transition-all cursor-pointer ${activeTab === "emails" ? "bg-white text-[#0B1215] shadow-sm" : "text-white/70 hover:text-white"}`}
        >
          Emails
        </button>
        <button
          onClick={() => setActiveTab("notes")}
          className={`px-5 py-2 rounded-[14px] text-[12px] font-semibold transition-all cursor-pointer ${activeTab === "notes" ? "bg-white text-[#0B1215] shadow-sm" : "text-white/70 hover:text-white"}`}
        >
          Notes
        </button>
        <button
          onClick={() => setActiveTab("activities")}
          className={`px-5 py-2 rounded-[14px] text-[12px] font-semibold transition-all cursor-pointer ${activeTab === "activities" ? "bg-white text-[#0B1215] shadow-sm" : "text-white/70 hover:text-white"}`}
        >
          Activities
        </button>
      </div>

      <div className="flex-1 h-full min-h-0">
        {activeTab === "emails" && (
          <EmailPanel
            leadId={leadId}
            leadName={leadName}
            leadEmail={leadEmail}
            companyId={companyId}
            basePath={basePath}
          />
        )}
        {activeTab === "notes" && <NotesPanel leadId={leadId} notes={notes} basePath={basePath} />}
        {activeTab === "activities" && <ActivitiesPanel leadId={leadId} activities={activities} basePath={basePath} />}
      </div>
    </div>
  );
}

/* --- Dropdown Component ---------------------------------- */


function PillDropdown({
  value,
  color,
  options,
  onChange,
  disabled,
}: {
  value: string;
  color: string;
  options: { label: string; color: string }[];
  onChange: (label: string, color: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative inline-block">
      <button
        onClick={() => !disabled && setOpen((p) => !p)}
        disabled={disabled}
        className="flex items-center gap-1.5 px-3 py-1 rounded-full text-white text-[11px] font-medium transition-opacity hover:opacity-85 shadow-[0_2px_6px_rgba(0,0,0,0.18)]"
        style={{ backgroundColor: color }}
      >
        {value}
        {!disabled && <ChevronDown size={11} />}
      </button>
      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
          />
          <div className="absolute z-50 top-full mt-1 left-0 bg-white rounded-xl shadow-xl border border-gray-100 py-1.5 min-w-[150px]">
            {options.map((opt) => (
              <button
                key={opt.label}
                onClick={() => {
                  onChange(opt.label, opt.color);
                  setOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-gray-50 transition-colors text-left"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: opt.color }}
                />
                <span className="text-[12px] text-[#0B1215] font-normal">
                  {opt.label}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* --- Map Preview Component ------------------------------- */

function MapPreview({ name, location }: { name: string; location: string }) {
  return (
    <div className="relative w-full h-full bg-[#E8F0E8] rounded-[14px] overflow-hidden">
      {/* Fake map grid lines */}
      <div className="absolute inset-0 opacity-30">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={`h-${i}`}
            className="absolute w-full h-px bg-[#C5D5C5]"
            style={{ top: `${(i + 1) * 12}%` }}
          />
        ))}
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={`v-${i}`}
            className="absolute h-full w-px bg-[#C5D5C5]"
            style={{ left: `${(i + 1) * 16}%` }}
          />
        ))}
      </div>

      {/* Diagonal "streets" */}
      <div className="absolute inset-0">
        <div
          className="absolute bg-white/60 h-0.5"
          style={{
            width: "140%",
            top: "40%",
            left: "-20%",
            transform: "rotate(-25deg)",
          }}
        />
        <div
          className="absolute bg-white/60 h-0.5"
          style={{
            width: "140%",
            top: "55%",
            left: "-20%",
            transform: "rotate(15deg)",
          }}
        />
        {/* Street label */}
        <div
          className="absolute text-[8px] text-[#6B8A6B] font-medium"
          style={{
            top: "20%",
            right: "15%",
            transform: "rotate(-30deg)",
          }}
        >
          Dresta Street
        </div>
      </div>

      {/* Location marker pin */}
      <div className="absolute" style={{ top: "22%", left: "38%" }}>
        <div className="w-4 h-4 bg-red-500 rounded-full border-2 border-white shadow-md" />
      </div>

      {/* Avatar + name tooltip */}
      <div className="absolute bottom-3 left-3 flex items-center gap-2">
        <div className="w-8 h-8 rounded-full overflow-hidden border-2 border-white shadow-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/avatars/default-ghost.svg"
            alt={name}
            className="w-full h-full object-cover"
          />
        </div>
        <div className="bg-white/90 backdrop-blur-sm rounded-lg px-2 py-1 shadow-sm">
          <p className="text-[9px] font-semibold text-[#0B1215]">{name}</p>
          <p className="text-[7px] text-gray-500 font-normal">
            {location}
          </p>
        </div>
      </div>

      {/* Compass / location icon */}
      <div className="absolute bottom-3 right-3 w-7 h-7 bg-[#D8B4FE] rounded-full flex items-center justify-center shadow-sm">
        <MapPin size={14} className="text-white" />
      </div>
    </div>
  );
}


type EditLeadForm = {
  contacts: LeadContact[];
  companyName: string;
  companyEmail: string;
  website: string;
  industry: string;
  status: ApiLeadStatus;
  pipeline_id: string;
  source: string;
  priority: ApiLeadPriority;
  assigned_to_user_id: string;
  next_action: string;
  lastInteraction: string;
  /** `datetime-local` value. */
  lastInteractionAt: string;
  budgetAmount: string;
  budgetCurrency: string;
  /** Linked saved map location id, "" when not linked. */
  companyLocationId: string;
  customFields: LeadCustomFields;
};

const detailInputClass =
  "bg-white border border-gray-100 rounded-xl px-4 py-1.5 text-[#0B1215] text-[14px] font-medium w-full outline-none focus:border-blue-500 shadow-sm";

/* --- Page Component -------------------------------------- */

/**
 * Lead details for management (`/admin`) and agents (`/agent`).
 * Agents edit the same fields as managers except the assignee (reassigning
 * stays a manager action); the API enforces the same rule.
 */
export function LeadDetailsScreen({ basePath }: { basePath: "/admin" | "/agent" }) {
  const isAgent = basePath === "/agent";
  const router = useRouter();
  const params = useParams();
  const leadId = params.id as string;
  const { user } = useAuthStore();
  const companyId = user?.active_company?.id;

  // Real data fetching
  const { data: leadData, isLoading } = useLead(leadId, companyId, basePath);
  const { data: leadFields = [] } = useLeadFields(companyId, basePath);
  const [sessionFieldIds, setSessionFieldIds] = useState<number[]>([]);
  const visibleCustomFields = useMemo(
    () => visibleLeadFieldsForDetail(leadFields, leadData?.custom_fields, sessionFieldIds),
    [leadFields, leadData?.custom_fields, sessionFieldIds],
  );
  const { data: pipelines = [] } = useCrmPipelines(companyId, basePath);
  // The company's real stages (labels). Hard-coded names produced slugs that
  // didn't exist ("new_lead", "won"…), so status changes here failed with 422.
  const { data: stageLabels = [] } = useCrmLabels(companyId, basePath);
  const statusOptions = useMemo(
    () => stageLabels.map((label) => ({ label: label.name, color: label.color, value: label.slug })),
    [stageLabels]
  );
  const [showFieldDialog, setShowFieldDialog] = useState(false);
  const { mutate: updateLead, isPending: isUpdating } = useUpdateLead({
    onSuccess: () => {
      toast.success("Lead updated successfully");
      setIsEditing(false);
    }
  }, basePath);

  // Assignees list
  // Agents can't reassign, so they don't need the people list.
  const { data: usersData } = useCrmAssignees(isAgent ? undefined : companyId, basePath);
  const internalUsers = usersData || [];
  // Saved map pins a lead can be linked to.
  const { data: savedLocations = [] } = useSavedLocations({ company_id: companyId, per_page: 100 });
  const pipelineOptions = [
    { value: "", label: "Select Pipeline" },
    ...pipelines.map((pipeline) => ({ value: String(pipeline.id), label: pipeline.name })),
  ];

  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState<EditLeadForm>({
    contacts: [{ name: "", email: "", phone: "", location: "", sort_order: 0 }],
    companyName: "",
    companyEmail: "",
    website: "",
    industry: "",
    status: "new",
    pipeline_id: "",
    source: "",
    priority: "medium",
    assigned_to_user_id: "",
    next_action: "",
    lastInteraction: "",
    lastInteractionAt: "",
    budgetAmount: "",
    budgetCurrency: "GBP",
    companyLocationId: "",
    customFields: {},
  });
  const [activeContactIndex, setActiveContactIndex] = useState(0);
  const [contactErrors, setContactErrors] = useState<LeadContactErrors[]>([]);

  const buildEditForm = (lead: LeadApiItem): EditLeadForm => ({
    contacts: lead.contacts?.length
      ? lead.contacts.map((contact, index) => ({
          ...contact,
          // Older leads kept position/URLs only on the lead: seed contact 1 from it.
          position: contact.position ?? (index === 0 ? lead.position ?? "" : ""),
          profile_urls: contact.profile_urls?.length
            ? contact.profile_urls
            : index === 0 && lead.profile_urls?.length
              ? lead.profile_urls
              : [""],
          sort_order: index,
        }))
      : [{
          name: lead.name || "",
          email: lead.email || "",
          phone: lead.phone || "",
          location: lead.location || "",
          position: lead.position || "",
          profile_urls: lead.profile_urls?.length ? lead.profile_urls : [""],
          sort_order: 0,
        }],
    companyName: lead.company_name || "",
    companyEmail: lead.company_email || "",
    website: lead.website || "",
    industry: lead.industry || "",
    status: lead.status || "new",
    pipeline_id: lead.pipeline_id != null ? String(lead.pipeline_id) : "",
    source: lead.source || "",
    priority: lead.priority || "medium",
    assigned_to_user_id: lead.assigned_to_user_id ? String(lead.assigned_to_user_id) : "",
    next_action: lead.next_action || "",
    lastInteraction: lead.last_interaction || "",
    lastInteractionAt: toDateTimeLocalValue(lead.last_interaction_at),
    budgetAmount: lead.budget_amount != null ? String(lead.budget_amount) : "",
    budgetCurrency: lead.budget_currency || "GBP",
    companyLocationId: lead.company_location_id != null ? String(lead.company_location_id) : "",
    customFields: formValuesFromLead(leadFields, lead.custom_fields),
  });

  const startEditing = () => {
    if (!leadData) return;
    setEditForm(buildEditForm(leadData));
    setActiveContactIndex(0);
    setContactErrors([]);
    setIsEditing(true);
  };

  const updateField = <K extends keyof EditLeadForm>(field: K, value: EditLeadForm[K]) => {
    setEditForm((prev) => ({ ...prev, [field]: value }));
  };

  const updateContact = (index: number, contact: LeadContact) => {
    setEditForm((current) => ({
      ...current,
      contacts: current.contacts.map((item, itemIndex) => itemIndex === index ? contact : item),
    }));
    setContactErrors((current) => current.map((item, itemIndex) => itemIndex === index ? {} : item));
  };

  const addContact = () => {
    setEditForm((current) => ({
      ...current,
      contacts: [
        ...current.contacts,
        { name: "", email: "", phone: "", location: "", sort_order: current.contacts.length },
      ],
    }));
    setActiveContactIndex(editForm.contacts.length);
  };

  const removeContact = (index: number) => {
    setEditForm((current) => ({
      ...current,
      contacts: current.contacts
        .filter((_, itemIndex) => itemIndex !== index)
        .map((contact, sortOrder) => ({ ...contact, sort_order: sortOrder })),
    }));
    setContactErrors((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setActiveContactIndex((current) => Math.max(0, Math.min(current, editForm.contacts.length - 2)));
  };

  const handleSave = () => {
    const nextContactErrors = editForm.contacts.map<LeadContactErrors>((contact) => {
      const errors: LeadContactErrors = {};
      if (!contact.name.trim()) errors.name = "Name is required.";
      if (contact.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) {
        errors.email = "Enter a valid email address.";
      }
      return errors;
    });
    const firstContactError = nextContactErrors.findIndex((errors) => Object.keys(errors).length > 0);
    if (firstContactError >= 0) {
      setContactErrors(nextContactErrors);
      setActiveContactIndex(firstContactError);
      toast.error(`Check Contact ${firstContactError + 1}.`);
      return;
    }

    if (editForm.website.trim() && !isValidUrl(editForm.website)) {
      toast.error("Enter a valid website URL.");
      return;
    }
    const badUrlContact = editForm.contacts.findIndex((contact) =>
      parseProfileUrls(contact.profile_urls ?? []).some((url) => !isValidUrl(url)),
    );
    if (badUrlContact >= 0) {
      setActiveContactIndex(badUrlContact);
      toast.error(`Contact ${badUrlContact + 1} has an invalid profile URL.`);
      return;
    }
    if (editForm.companyEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editForm.companyEmail.trim())) {
      toast.error("Enter a valid company email address.");
      return;
    }
    const budgetText = editForm.budgetAmount.replace(/,/g, "").trim();
    const budgetAmount = budgetText ? Number(budgetText) : null;
    if (budgetAmount !== null && (Number.isNaN(budgetAmount) || budgetAmount < 0)) {
      toast.error("Enter a valid budget amount.");
      return;
    }
    const customErrors = validateCustomFieldValues(visibleCustomFields, editForm.customFields);
    if (Object.keys(customErrors).length > 0) {
      toast.error(Object.values(customErrors)[0]);
      return;
    }

    // Every contact keeps its own position and profile URLs: the backend replaces
    // all contact rows on save, so leaving them out used to wipe them.
    const contacts = editForm.contacts.map((contact, index) => {
      const profileUrls = parseProfileUrls(contact.profile_urls ?? []);
      return {
        name: contact.name.trim(),
        email: contact.email?.trim() || null,
        phone: contact.phone?.trim() || null,
        location: contact.location?.trim() || null,
        position: contact.position?.trim() || null,
        profile_urls: profileUrls.length > 0 ? profileUrls : null,
        sort_order: index,
      };
    });
    const primaryContact = contacts[0];
    if (!editForm.pipeline_id) {
      toast.error("Pipeline is required.");
      return;
    }
    const companyName = editForm.companyName.trim();

    const payload: UpdateLeadPayload = {
      company_id: companyId,
      // Same rule as the add/edit modal: a company lead is named after the company.
      name: companyName || primaryContact.name,
      email: primaryContact.email,
      phone: primaryContact.phone,
      location: primaryContact.location,
      contacts,
      company_name: companyName || null,
      company_email: editForm.companyEmail.trim() || null,
      website: editForm.website.trim() ? normalizeWebsite(editForm.website) : null,
      // The lead-level copies mirror the primary contact.
      position: primaryContact.position,
      profile_urls: primaryContact.profile_urls,
      industry: editForm.industry.trim() || null,
      status: editForm.status,
      pipeline_id: Number(editForm.pipeline_id),
      source: editForm.source.trim() || null,
      priority: editForm.priority,
      next_action: editForm.next_action.trim() || null,
      last_interaction: editForm.lastInteraction.trim() || null,
      last_interaction_at: fromDateTimeLocalValue(editForm.lastInteractionAt),
      budget_amount: budgetAmount,
      budget_currency: budgetAmount !== null ? editForm.budgetCurrency : null,
      company_location_id: editForm.companyLocationId ? Number(editForm.companyLocationId) : null,
      ...(isAgent
        ? {}
        : {
            assigned_to_user_id: editForm.assigned_to_user_id
              ? Number(editForm.assigned_to_user_id)
              : null,
          }),
      custom_fields: serializeCustomFields(visibleCustomFields, editForm.customFields),
    };
    updateLead({ leadId, payload });
  };

  if (isLoading) {
    return (
      <div className="app-workspace-bg min-h-screen p-4 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-white/20 border-t-white rounded-full animate-spin" />
      </div>
    );
  }

  if (!leadData) {
    return (
      <div className="app-workspace-bg min-h-screen p-4 flex flex-col items-center justify-center">
        <h2 className="text-xl font-bold text-white">Lead not found</h2>
        <button onClick={() => router.back()} className="mt-4 text-[#2ae9c9] hover:underline">Go back</button>
      </div>
    );
  }

  const assignOptions = [
    { label: "Unassigned", color: "#6B7280", value: "" },
    ...internalUsers.map(u => ({ label: u.name, color: "#3B82F6", value: String(u.id) }))
  ];

  const mapLocationOptions = [
    { value: "", label: "Not linked" },
    ...savedLocations.map((location) => ({
      value: String(location.id),
      label: location.address ? `${location.name} · ${location.address}` : location.name,
    })),
    // Keep the current link selectable even if it's beyond the first page of pins.
    ...(leadData.company_location_id != null
      && !savedLocations.some((location) => location.id === leadData.company_location_id)
      ? [{ value: String(leadData.company_location_id), label: `Linked location #${leadData.company_location_id}` }]
      : []),
  ];
  const budgetCurrencyOptions = LEAD_BUDGET_CURRENCIES.some((c) => c.code === editForm.budgetCurrency)
    ? LEAD_BUDGET_CURRENCIES
    : [...LEAD_BUDGET_CURRENCIES, { code: editForm.budgetCurrency, label: editForm.budgetCurrency }];

  const currentAssignee = internalUsers.find(u => u.id === leadData.assigned_to_user_id);
  const hasAssignee = Boolean(currentAssignee || leadData.assigned_to_user_id);
  const currentAssigneeLabel = currentAssignee ? currentAssignee.name : (hasAssignee ? getLeadDetailDisplay(leadData).assigneeName : "Unassigned");
  const leadDisplay = getLeadDetailDisplay(leadData);
  const leadContacts = leadData.contacts?.length
    ? leadData.contacts
    : [{
        name: leadData.name,
        email: leadData.email,
        phone: leadData.phone,
        location: leadData.location,
        position: leadData.position,
        profile_urls: leadData.profile_urls,
        sort_order: 0,
      }];

  return (
    <div className="app-workspace-bg min-h-screen p-4 md:p-6 lg:p-10">
      <div className="max-w-[1500px] mx-auto flex flex-col gap-8">
        {/* -- Header ---------------------------------------- */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.back()}
              className="flex items-center justify-center w-10 h-10 rounded-full bg-white shadow-[0_-3px_9px_rgb(255_255_255_/_25%),0_6px_12px_rgb(0_0_0_/_45%)] hover:opacity-90 transition-all shrink-0 cursor-pointer"
              id="lead-back-btn"
            >
              <ArrowLeft size={18} className="text-[#0B1215]" />
            </button>
            <h1 className="text-[20px] sm:text-[22px] font-semibold text-white tracking-tight truncate">
              Lead Details
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Add New Lead button commented out per request
            <button
              className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 border border-gray-200 bg-white rounded-[14px] text-[13px] font-semibold text-[#64748B] hover:border-gray-300 transition-all shadow-sm whitespace-nowrap"
              id="add-new-lead-btn"
            >
              <BookmarkPlus size={16} />
              <span className="hidden min-[480px]:inline">Add New Lead</span>
              <span className="min-[480px]:hidden">Add</span>
            </button>
            */}
            {isEditing ? (
              <button
                onClick={handleSave}
                disabled={isUpdating}
                className="se-primary flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-2.5 text-[13px] font-bold transition-all disabled:opacity-70 cursor-pointer"
                id="save-lead-btn"
              >
                {isUpdating ? <div className="w-4 h-4 border-2 border-[#022228]/30 border-t-[#022228] rounded-full animate-spin" /> : <Save size={16} />}
                {isUpdating ? "Saving..." : "Save"}
              </button>
            ) : (
              <button
                onClick={startEditing}
                className="se-primary flex-1 sm:flex-none flex items-center justify-center gap-2 px-6 py-2.5 text-[13px] font-bold transition-all cursor-pointer"
                id="edit-lead-btn"
              >
                <Pencil size={16} />
                Edit
              </button>
            )}
          </div>
        </div>

        {/* -- Main Content Grid ----------------------------- */}
        <div className="flex flex-col lg:flex-row gap-8 items-stretch">
          {/* -- LEFT COLUMN -------------------------------- */}
          <div className="flex-[1.2] flex flex-col gap-8 min-w-[50%]">
            {/* -- Hero Card (dark) ------------------------- */}
            <div className="se-stat-card rounded-[24px] sm:rounded-[32px] p-6 sm:p-8 flex flex-col sm:flex-row gap-6 sm:gap-8">
              {/* Left Part: White Info Card */}
              <div className="flex flex-col items-center gap-4 shrink-0 w-full sm:w-[180px]">
                <div className="bg-white rounded-[24px] sm:rounded-[28px] p-4 shadow-[0_-3px_9px_rgb(255_255_255_/_25%),0_6px_12px_rgb(0_0_0_/_45%)] flex flex-col items-center w-full">
                  <div className="relative w-24 sm:w-full aspect-square mb-4">
                    <div className="absolute inset-0 bg-black/20 rounded-[22px] blur-xl translate-y-4" />
                    <div className="relative w-full h-full rounded-[22px] overflow-hidden bg-[#E8ECF1]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/avatars/default-ghost.svg"
                        alt={leadData.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                  <h3 className="text-[#0B1215] text-[18px] font-semibold text-center leading-none mb-1.5 tracking-tight">
                    {leadData.name}
                  </h3>
                  <p className="text-gray-400 text-[12px] font-normal text-center mb-3">
                    {leadData.created_at ? formatDistanceToNow(new Date(leadData.created_at), { addSuffix: true }) : "Unknown time"}
                  </p>
                  <span className="bg-[#0EA5E9] text-white text-[10px] font-semibold px-4 py-1 rounded-full uppercase tracking-tighter shadow-sm">
                    {leadData.priority || "Medium"}
                  </span>
                </div>
                {/* Action icons */}
                <div className="flex items-center gap-4">
                  {leadData.email ? (
                    <a
                      href={`mailto:${leadData.email}`}
                      className="w-12 h-12 rounded-full bg-white flex items-center justify-center hover:bg-gray-50 transition-all shadow-[0px_4px_4px_0px_#0000004D,0px_8px_12px_6px_#00000026] border border-gray-100"
                      title={`Email ${leadData.email}`}
                    >
                      <MessageSquare size={20} className="text-[#0B1215]" />
                    </a>
                  ) : (
                    <button
                      disabled
                      className="w-12 h-12 rounded-full bg-white/50 flex items-center justify-center opacity-50 cursor-not-allowed shadow-[0px_4px_4px_0px_#0000004D,0px_8px_12px_6px_#00000026] border border-gray-100"
                      title="No email available"
                    >
                      <MessageSquare size={20} className="text-[#0B1215]" />
                    </button>
                  )}
                  {leadData.phone ? (
                    <a
                      href={`tel:${leadData.phone}`}
                      className="w-12 h-12 rounded-full bg-white flex items-center justify-center hover:bg-gray-50 transition-all shadow-[0px_4px_4px_0px_#0000004D,0px_8px_12px_6px_#00000026] border border-gray-100"
                      title={`Call ${leadData.phone}`}
                    >
                      <Phone size={20} className="text-[#0B1215]" />
                    </a>
                  ) : (
                    <button
                      disabled
                      className="w-12 h-12 rounded-full bg-white/50 flex items-center justify-center opacity-50 cursor-not-allowed shadow-[0px_4px_4px_0px_#0000004D,0px_8px_12px_6px_#00000026] border border-gray-100"
                      title="No phone available"
                    >
                      <Phone size={20} className="text-[#0B1215]" />
                    </button>
                  )}
                </div>
              </div>

              {/* Right Part: Fields & Map */}
              <div className="flex-1 flex flex-col gap-6 w-full min-w-0">
                {isEditing ? (
                  <LeadContactsSlider
                    contacts={editForm.contacts}
                    activeIndex={activeContactIndex}
                    errors={contactErrors}
                    variant="dark"
                    onActiveIndexChange={setActiveContactIndex}
                    onChange={updateContact}
                    onAdd={addContact}
                    onRemove={removeContact}
                  />
                ) : (
                  <LeadContactHeroSlider contacts={leadContacts} />
                )}
                <div className="grid grid-cols-1 min-[480px]:grid-cols-2 gap-x-6 sm:gap-x-8 gap-y-4">
                  <div className="flex flex-col">
                    <label className="text-gray-400 text-[11px] font-medium mb-1">
                      Company Name
                    </label>
                    {isEditing ? (
                      <input
                        type="text"
                        value={editForm.companyName}
                        onChange={(e) => updateField("companyName", e.target.value)}
                        className="bg-[#1A2E33] border border-[#2D454B] rounded-xl px-4 py-2 text-white text-[14px] font-semibold w-full outline-none focus:border-blue-500"
                      />
                    ) : (
                      <p className="text-white text-[16px] font-semibold truncate">
                        {leadData.company_name || "N/A"}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col">
                    <label className="text-gray-400 text-[11px] font-medium mb-1">
                      Website
                    </label>
                    {isEditing ? (
                      <input
                        type="url"
                        value={editForm.website}
                        onChange={(e) => updateField("website", e.target.value)}
                        className="bg-[#1A2E33] border border-[#2D454B] rounded-xl px-4 py-2 text-white text-[14px] font-semibold w-full outline-none focus:border-blue-500"
                      />
                    ) : leadData.website ? (
                      <a
                        href={leadData.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#7DD3FC] text-[16px] font-semibold truncate hover:underline"
                      >
                        {leadData.website}
                      </a>
                    ) : (
                      <p className="text-white text-[16px] font-semibold truncate">N/A</p>
                    )}
                  </div>

                  <div className="flex flex-col">
                    <label className="text-gray-400 text-[11px] font-medium mb-1">
                      Company Email
                    </label>
                    {isEditing ? (
                      <input
                        type="email"
                        value={editForm.companyEmail}
                        onChange={(e) => updateField("companyEmail", e.target.value)}
                        className="bg-[#1A2E33] border border-[#2D454B] rounded-xl px-4 py-2 text-white text-[14px] font-semibold w-full outline-none focus:border-blue-500"
                      />
                    ) : leadData.company_email ? (
                      <a
                        href={`mailto:${leadData.company_email}`}
                        className="text-[#7DD3FC] text-[16px] font-semibold truncate hover:underline"
                      >
                        {leadData.company_email}
                      </a>
                    ) : (
                      <p className="text-white text-[16px] font-semibold truncate">N/A</p>
                    )}
                  </div>

                  <div className="flex flex-col">
                    <label className="text-gray-400 text-[11px] font-medium mb-1">
                      Industry
                    </label>
                    {isEditing ? (
                      <IndustryCombobox
                        value={editForm.industry}
                        maxLength={LEAD_INDUSTRY_MAX_LENGTH}
                        onChange={(value) => updateField("industry", value)}
                        placeholder="Pick or type an industry"
                        inputClassName="bg-[#1A2E33] border border-[#2D454B] rounded-xl px-4 py-2 pr-9 text-white text-[14px] font-semibold w-full outline-none focus:border-blue-500"
                      />
                    ) : (
                      <p className="text-white text-[16px] font-semibold truncate">
                        {leadData.industry || "N/A"}
                      </p>
                    )}
                  </div>

                </div>
                {/* Map */}
                <div className="w-full h-[160px] sm:flex-1 rounded-[24px] overflow-hidden border border-white/10 shadow-[0_4px_14px_rgba(0,0,0,0.45)]">
                  <MapPreview name={leadData.name} location={leadDisplay.mapLocationLabel} />
                </div>
              </div>
            </div>

            {/* -- Lead Details Card ------------------------ */}
            <div className="bg-white rounded-[24px] sm:rounded-[32px] p-6 sm:p-8 shadow-[0_-3px_9px_rgb(255_255_255_/_25%),0_6px_12px_rgb(0_0_0_/_45%)] border border-gray-100 flex-1">
              <div className="flex items-center gap-4 mb-8 pb-4 border-b border-gray-100">
                <div className="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center border border-gray-100 shadow-sm">
                  <Info size={20} className="text-[#0B1215]" />
                </div>
                <h2 className="text-[18px] font-semibold text-[#0B1215]">
                  Lead Details
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 sm:gap-x-12 gap-y-6 sm:gap-y-8">
                <div className="flex flex-col gap-2">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Status
                  </label>
                  <PillDropdown
                    value={
                      statusOptions.find((o) => o.value === (isEditing ? editForm.status : leadData.status))?.label
                      ?? String((isEditing ? editForm.status : leadData.status) || "—").replace(/_/g, " ")
                    }
                    color={statusOptions.find((o) => o.value === (isEditing ? editForm.status : leadData.status))?.color || "#6B7280"}
                    options={statusOptions}
                    onChange={(label) => {
                      const option = statusOptions.find((o) => o.label === label);
                      if (!option) return;
                      if (isEditing) {
                        updateField("status", option.value as ApiLeadStatus);
                        return;
                      }
                      // Agents move a lead's stage straight from the page, as before.
                      updateLead({ leadId, payload: { status: option.value as ApiLeadStatus, company_id: companyId } });
                    }}
                    disabled={!isEditing && !isAgent}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Pipeline
                  </label>
                  {isEditing ? (
                    <SearchableSelect
                      value={editForm.pipeline_id}
                      onChange={(v) => updateField("pipeline_id", v)}
                      options={pipelineOptions}
                      className="bg-white border border-gray-100 rounded-xl px-3 py-1.5 text-[14px] min-w-40"
                    />
                  ) : (
                    <p className="text-[#0B1215] text-[16px] font-semibold truncate">
                      {leadDisplay.pipelineName}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Uploaded By
                  </label>
                  <p className="text-[#0B1215] text-[16px] font-semibold">
                    {leadDisplay.creatorName}
                  </p>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Last Interaction
                  </label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editForm.lastInteraction}
                      maxLength={255}
                      onChange={(e) => updateField("lastInteraction", e.target.value)}
                      placeholder="E.g Sent invoice"
                      className={detailInputClass}
                    />
                  ) : (
                    <p className="text-[#0B1215] text-[16px] font-semibold truncate">
                      {leadDisplay.lastInteraction}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Interaction Date
                  </label>
                  {isEditing ? (
                    <input
                      type="datetime-local"
                      value={editForm.lastInteractionAt}
                      onChange={(e) => updateField("lastInteractionAt", e.target.value)}
                      className={detailInputClass}
                    />
                  ) : (
                    <p className="text-[#0B1215] text-[16px] font-semibold truncate">
                      {leadDisplay.lastInteractionAt}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Source
                  </label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editForm.source}
                      onChange={(e) => updateField("source", e.target.value)}
                      className="bg-white border border-gray-100 rounded-xl px-4 py-1.5 text-[#0B1215] text-[14px] font-medium w-full outline-none focus:border-blue-500 shadow-sm"
                    />
                  ) : (
                    <p className="text-[#0B1215] text-[16px] font-semibold truncate">
                      {leadDisplay.source}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Assign to
                  </label>
                  {isEditing && !isAgent ? (
                    <SearchableSelect
                      value={editForm.assigned_to_user_id || ""}
                      onChange={(v) => updateField("assigned_to_user_id", v)}
                      options={assignOptions}
                      className="bg-white border border-gray-100 rounded-xl px-3 py-1.5 text-[14px] min-w-40"
                    />
                  ) : (
                    <div className="flex items-center gap-1.5 px-3 py-1 rounded-full text-white text-[11px] font-medium w-fit shadow-[0_2px_6px_rgba(0,0,0,0.18)]" style={{ backgroundColor: hasAssignee ? "#3B82F6" : "#EF4444" }}>
                      {currentAssigneeLabel}
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Next Action
                  </label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editForm.next_action}
                      onChange={(e) => updateField("next_action", e.target.value)}
                      className="bg-white border border-gray-100 rounded-xl px-4 py-1.5 text-[#0B1215] text-[14px] font-medium w-full outline-none focus:border-blue-500 shadow-sm"
                    />
                  ) : (
                    <p className="text-[#0B1215] text-[16px] font-semibold truncate">
                      {leadDisplay.nextAction}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Priority
                  </label>
                  <PillDropdown
                    value={isEditing ? (editForm.priority ? editForm.priority.charAt(0).toUpperCase() + editForm.priority.slice(1) : "Medium") : (leadData.priority ? leadData.priority.charAt(0).toUpperCase() + leadData.priority.slice(1) : "Medium")}
                    color={PRIORITY_OPTIONS.find(o => o.label.toLowerCase() === (isEditing ? editForm.priority : leadData.priority))?.color || "#3B82F6"}
                    options={PRIORITY_OPTIONS}
                    onChange={(label) => {
                      updateField("priority", label.toLowerCase() as ApiLeadPriority);
                    }}
                    disabled={!isEditing}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Budget
                  </label>
                  {isEditing ? (
                    <div className="flex gap-2">
                      <select
                        aria-label="Budget currency"
                        value={editForm.budgetCurrency}
                        onChange={(e) => updateField("budgetCurrency", e.target.value)}
                        className="bg-white border border-gray-100 rounded-xl px-2 py-1.5 text-[#0B1215] text-[14px] font-medium outline-none focus:border-blue-500 shadow-sm"
                      >
                        {budgetCurrencyOptions.map((currency) => (
                          <option key={currency.code} value={currency.code}>{currency.code}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        inputMode="decimal"
                        aria-label="Budget amount"
                        value={editForm.budgetAmount}
                        onChange={(e) => updateField("budgetAmount", e.target.value)}
                        placeholder="E.g 10000"
                        className={`${detailInputClass} min-w-0`}
                      />
                    </div>
                  ) : (
                    <p className="text-[#0B1215] text-[16px] font-semibold truncate">
                      {leadDisplay.budget}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Map Link
                  </label>
                  {isEditing ? (
                    <SearchableSelect
                      value={editForm.companyLocationId}
                      onChange={(v) => updateField("companyLocationId", v)}
                      options={mapLocationOptions}
                      className="bg-white border border-gray-100 rounded-xl px-3 py-1.5 text-[14px] min-w-40"
                    />
                  ) : (
                    <p className="text-[#0B1215] text-[16px] font-semibold truncate">
                      {leadDisplay.mapLinkState}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Created
                  </label>
                  <p className="text-[#0B1215] text-[16px] font-semibold">
                    {leadDisplay.createdAt}
                  </p>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                    Updated
                  </label>
                  <p className="text-[#0B1215] text-[16px] font-semibold">
                    {leadDisplay.updatedAt}
                  </p>
                </div>
                {leadDisplay.convertedAt ? (
                  <div className="flex flex-col gap-1">
                    <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest">
                      Converted
                    </label>
                    <p className="text-[#0B1215] text-[16px] font-semibold">
                      {leadDisplay.convertedAt}
                    </p>
                  </div>
                ) : null}
              </div>
              <div className="mt-8 border-t border-gray-100 pt-6">
                <h3 className="mb-4 text-[14px] font-semibold text-[#0B1215]">Custom fields</h3>
                <LeadCustomFieldsEditor
                  variant="detail"
                  fields={visibleCustomFields}
                  values={isEditing ? editForm.customFields : formValuesFromLead(visibleCustomFields, leadData.custom_fields)}
                  disabled={!isEditing}
                  showAdd={isEditing}
                  agentNotice={isAgent && isEditing}
                  onAddField={() => setShowFieldDialog(true)}
                  onChange={(key, value) => updateField("customFields", { ...editForm.customFields, [key]: value })}
                />
              </div>
            </div>
          </div>

          {/* -- RIGHT COLUMN: Interaction Panel ------- */}
          <LeadInteractionPanel
            leadId={leadId}
            leadName={leadData.name}
            leadEmail={leadData.email}
            companyId={companyId}
            notes={leadData.notes || []}
            activities={leadData.activities || []}
            basePath={basePath}
          />
        </div>
      </div>
      {showFieldDialog && companyId && (
        <LeadFieldDialog
          companyId={companyId}
          apiBasePath={basePath}
          canManage={!isAgent}
          isAgentContext={isAgent}
          onClose={() => setShowFieldDialog(false)}
          onCreated={(field) => {
            setSessionFieldIds((current) => current.includes(field.id) ? current : [...current, field.id]);
            updateField("customFields", {
              ...editForm.customFields,
              [field.key]: field.type === "checkbox" ? false : field.type === "multi_select" ? [] : "",
            });
            setShowFieldDialog(false);
          }}
        />
      )}
    </div>
  );
}
