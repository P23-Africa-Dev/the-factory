'use client';

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';

import { getActiveCompanyId } from '@/lib/storage/stores';
import { toast } from '@/lib/toast';
import {
  useCreateLead,
  useCrmPipelines,
  useCrmLabels,
  useCrmAssignees,
  useLeadFields,
  type LeadContact,
} from '@/manager/features/crm';
import {
  formValuesFromLead,
  serializeCustomFields,
  validateCustomFieldValues,
  visibleLeadFieldsForCreate,
} from '@/manager/features/crm/customFields';
import { PwaAddLeadFieldSheet, PwaCustomFields } from './PwaCustomFields';
import { SwipeableMotionSheet } from '@/components/shared/SwipeableSheet';
import { UnsavedChangesDialog } from '@/components/shared/UnsavedChangesDialog';
import { useModalDismissal } from '@/components/shared/useModalDismissal';
import { PwaFieldRequestsBanner } from './PwaFieldRequests';
import type { LeadCustomFields } from '@/manager/features/crm';
import { PwaProfileUrlInputs, isValidUrl, normalizeWebsite, parseProfileUrls } from './PwaProfileUrlInputs';
import PhoneNumberInput from '@/components/ui/PhoneNumberInput';

interface AddLeadModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

interface FormState {
  companyName: string;
  website: string;
  source: string;
  status: string;
  pipelineId: string;
  assignedToUserId: string;
}

const INITIAL_FORM: FormState = {
  companyName: '',
  website: '',
  source: '',
  status: '',
  pipelineId: '',
  assignedToUserId: '',
};

type ContactFieldErrors = Partial<Record<'name' | 'email' | 'phone' | 'location' | 'position' | 'profileUrls', string>>;

export function AddLeadModal({ visible, onClose, onSuccess }: AddLeadModalProps): React.ReactElement | null {
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});

  const [contacts, setContacts] = useState<LeadContact[]>([
    { name: '', email: '', phone: '', location: '', position: '', profile_urls: [''] },
  ]);
  const [activeContactIndex, setActiveContactIndex] = useState(0);
  const [contactErrors, setContactErrors] = useState<ContactFieldErrors[]>([{}]);
  const [customFields, setCustomFields] = useState<LeadCustomFields>({});
  const [customFieldErrors, setCustomFieldErrors] = useState<Record<string, string>>({});
  const [showFieldDialog, setShowFieldDialog] = useState(false);
  const [sessionFieldIds, setSessionFieldIds] = useState<number[]>([]);

  const { data: pipelines = [] } = useCrmPipelines();
  const { data: labels = [] } = useCrmLabels();
  const { data: assignees = [] } = useCrmAssignees();
  const { data: leadFieldData } = useLeadFields();
  const leadFields = leadFieldData ?? [];
  const visibleFields = visibleLeadFieldsForCreate(leadFields, sessionFieldIds);

  const [previousLeadFields, setPreviousLeadFields] = useState(leadFieldData);
  if (previousLeadFields !== leadFieldData) {
    setPreviousLeadFields(leadFieldData);
    setCustomFields((current) => ({ ...formValuesFromLead(visibleFields, {}), ...current }));
  }

  const { mutate: createLead, isPending } = useCreateLead({
    onSuccess: () => {
      toast.success('Lead created');
      handleReset();
      onSuccess?.();
      onClose();
    },
  });

  const handleReset = () => {
    setForm(INITIAL_FORM);
    setErrors({});
    setContacts([{ name: '', email: '', phone: '', location: '', position: '', profile_urls: [''] }]);
    setActiveContactIndex(0);
    setContactErrors([{}]);
    setCustomFields({});
    setCustomFieldErrors({});
    setSessionFieldIds([]);
    setShowFieldDialog(false);
  };

  const validate = (): boolean => {
    const newContactErrors: ContactFieldErrors[] = contacts.map(
      (c) => {
        const errs: ContactFieldErrors = {};
        if (!c.name.trim()) {
          errs.name = 'Name is required';
        }
        if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) {
          errs.email = 'Enter a valid email';
        }
        if (parseProfileUrls(c.profile_urls ?? []).some((url) => !isValidUrl(url))) {
          errs.profileUrls = 'One or more profile URLs are invalid';
        }
        return errs;
      },
    );

    const newErrors: Partial<Record<keyof FormState, string>> = {};
    if (form.website.trim() && !isValidUrl(form.website)) {
      newErrors.website = 'Enter a valid website URL';
    }
    const nextCustomErrors = validateCustomFieldValues(visibleFields, customFields);

    setContactErrors(newContactErrors);
    setErrors(newErrors);
    setCustomFieldErrors(nextCustomErrors);

    const hasContactErrors = newContactErrors.some((e) => Object.keys(e).length > 0);
    const hasFieldErrors = Object.keys(newErrors).length > 0;
    const hasCustomErrors = Object.keys(nextCustomErrors).length > 0;

    if (hasContactErrors) {
      const errorIndex = newContactErrors.findIndex((e) => Object.keys(e).length > 0);
      if (errorIndex !== -1) {
        setActiveContactIndex(errorIndex);
      }
    }

    return !hasContactErrors && !hasFieldErrors && !hasCustomErrors;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    const companyId = getActiveCompanyId() ?? pipelines[0]?.company_id ?? 1;

    const defaultPipeline = pipelines[0];
    if (!defaultPipeline) {
      toast.error('No pipeline available. Contact your administrator.');
      return;
    }

    const pipelineId = form.pipelineId ? Number(form.pipelineId) : defaultPipeline.id;
    const defaultStatus = labels[0]?.slug ?? 'newly_lead';

    const normalizedContacts = contacts.map((contact, index) => {
      const contactProfileUrls = parseProfileUrls(contact.profile_urls ?? []);
      return {
        name: contact.name.trim(),
        email: contact.email?.trim() || null,
        phone: contact.phone?.trim() || null,
        location: contact.location?.trim() || null,
        position: contact.position?.trim() || null,
        profile_urls: contactProfileUrls.length > 0 ? contactProfileUrls : null,
        sort_order: index,
      };
    });
    const primaryContact = normalizedContacts[0];
    const resolvedLeadName = form.companyName.trim() || primaryContact.name;

    createLead({
      company_id: companyId,
      pipeline_id: pipelineId,
      name: resolvedLeadName,
      email: primaryContact.email,
      phone: primaryContact.phone,
      location: primaryContact.location,
      contacts: normalizedContacts,
      company_name: form.companyName.trim() || null,
      website: form.website.trim() ? normalizeWebsite(form.website) : null,
      position: primaryContact.position,
      profile_urls: primaryContact.profile_urls,
      source: form.source.trim() || 'manager upload',
      status: form.status || defaultStatus,
      assigned_to_user_id: form.assignedToUserId ? Number(form.assignedToUserId) : null,
      custom_fields: serializeCustomFields(visibleFields, customFields),
    });
  };

  const isDirty =
    contacts.length > 1 ||
    contacts.some(
      (c) =>
        (c.name ?? '') !== '' ||
        (c.email ?? '') !== '' ||
        (c.phone ?? '') !== '' ||
        (c.location ?? '') !== '' ||
        (c.position ?? '') !== '' ||
        (c.profile_urls ?? []).some((u) => u.trim() !== ''),
    ) ||
    form.companyName !== INITIAL_FORM.companyName ||
    form.website !== INITIAL_FORM.website ||
    form.assignedToUserId !== INITIAL_FORM.assignedToUserId ||
    form.source !== INITIAL_FORM.source ||
    form.status !== INITIAL_FORM.status ||
    Object.values(customFields).some((v) =>
      Array.isArray(v) ? v.length > 0 : typeof v === 'boolean' ? v : String(v ?? '').trim() !== '',
    );

  const dismissal = useModalDismissal({
    open: visible,
    mode: 'form',
    isDirty,
    isSubmitting: isPending,
    onClose: () => {
      handleReset();
      onClose();
    },
    onDiscard: handleReset,
  });

  const handleClose = () => {
    dismissal.requestClose();
  };

  const updateActiveContact = <K extends keyof LeadContact>(key: K, value: LeadContact[K]) => {
    setContacts((current) =>
      current.map((item, idx) => (idx === activeContactIndex ? { ...item, [key]: value } : item)),
    );
  };

  const addContact = () => {
    setContacts((current) => [
      ...current,
      { name: '', email: '', phone: '', location: '', position: '', profile_urls: [''] },
    ]);
    setContactErrors((current) => [...current, {}]);
    setActiveContactIndex(contacts.length);
  };

  const removeContact = (indexToRemove: number) => {
    if (contacts.length <= 1) return;
    setContacts((current) => current.filter((_, idx) => idx !== indexToRemove));
    setContactErrors((current) => current.filter((_, idx) => idx !== indexToRemove));
    setActiveContactIndex((prev) => Math.max(0, Math.min(prev, contacts.length - 2)));
  };

  const currentContact = contacts[activeContactIndex] ?? contacts[0];
  const currentContactErrors = contactErrors[activeContactIndex] ?? {};
  const canGoBack = activeContactIndex > 0;
  const canGoForward = activeContactIndex < contacts.length - 1;

  return (
    <AnimatePresence>
      {visible && (
        <div className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/50 font-sans">
          <div className="absolute inset-0 z-0" onClick={dismissal.handleBackdropClick} />

          <SwipeableMotionSheet
            onClose={dismissal.requestClose}
            dismissMode="form"
            interceptDismiss={isDirty}
            swipeDisabled={dismissal.swipeDisabled}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 220 }}
            className="relative z-10 w-full max-w-md bg-[#0A1D25] rounded-t-3xl border-t border-white/10 px-6 pt-3 pb-8 max-h-[90vh] overflow-y-auto flex flex-col"
          >
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-4 flex-shrink-0" />
            <h3 className="text-lg font-bold text-white mb-5">Add &amp; Assign New Lead</h3>

            <form onSubmit={handleSubmit} className="flex-1 flex flex-col gap-4 overflow-y-auto pb-4">
              {/* Assign to Agent selector */}
              {assignees.length > 0 && (
                <div className="flex flex-col">
                  <label className="text-xs font-semibold text-[#75ADAF] mb-1.5">
                    Assign to Team Member
                  </label>
                  <select
                    value={form.assignedToUserId}
                    onChange={(e) => setForm((f) => ({ ...f, assignedToUserId: e.target.value }))}
                    className="h-12 border-1.5 border-white/12 rounded-xl px-3.5 text-sm text-white bg-[#0B2330] outline-none transition-colors focus:border-[#75ADAF]"
                  >
                    <option value="">Unassigned (Company Pool)</option>
                    {assignees.map((agent) => (
                      <option key={agent.id} value={String(agent.id)}>
                        {agent.name} ({agent.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center gap-3 my-2">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-center text-xs font-semibold text-white/50 tracking-wider">
                  Lead Contact Details
                </span>
                <button
                  type="button"
                  onClick={addContact}
                  aria-label="Add another contact"
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white transition hover:border-[#75ADAF] hover:bg-white/10 active:scale-95"
                >
                  <Plus size={14} />
                </button>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2">
                <button
                  type="button"
                  aria-label="Previous contact"
                  disabled={!canGoBack}
                  onClick={() => setActiveContactIndex(activeContactIndex - 1)}
                  className="rounded-lg p-1.5 text-white/50 transition hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-20"
                >
                  <ChevronLeft size={16} />
                </button>
                <div className="text-center">
                  <p className="text-xs font-bold text-white leading-snug">
                    Contact {activeContactIndex + 1} of {contacts.length}
                  </p>
                  <p className="text-[10px] text-[#75ADAF] leading-none mt-0.5">
                    {activeContactIndex === 0 ? 'Primary contact' : 'Additional contact'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {contacts.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove contact ${activeContactIndex + 1}`}
                      onClick={() => removeContact(activeContactIndex)}
                      className="rounded-lg p-1.5 text-red-400/80 transition hover:bg-red-500/10 hover:text-red-400"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Next contact"
                    disabled={!canGoForward}
                    onClick={() => setActiveContactIndex(activeContactIndex + 1)}
                    className="rounded-lg p-1.5 text-white/50 transition hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-20"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>

              <div key={activeContactIndex} className="space-y-4">
                <div className="flex flex-col">
                  <label className="text-xs font-semibold text-[#75ADAF] mb-1.5">Name *</label>
                  <input
                    type="text"
                    value={currentContact.name}
                    onChange={(e) => updateActiveContact('name', e.target.value)}
                    className={`h-12 border-1.5 rounded-xl px-3.5 text-sm text-white bg-white/5 placeholder-white/35 outline-none transition-colors focus:border-[#75ADAF] ${
                      currentContactErrors.name ? 'border-[#EF4444]' : 'border-white/12'
                    }`}
                  />
                  {currentContactErrors.name && (
                    <span className="text-[#EF4444] text-[11px] mt-1 ml-1">{currentContactErrors.name}</span>
                  )}
                </div>

                <div className="flex flex-col">
                  <label className="text-xs font-semibold text-[#75ADAF] mb-1.5">Email</label>
                  <input
                    type="email"
                    value={currentContact.email ?? ''}
                    onChange={(e) => updateActiveContact('email', e.target.value)}
                    className={`h-12 border-1.5 rounded-xl px-3.5 text-sm text-white bg-white/5 placeholder-white/35 outline-none transition-colors focus:border-[#75ADAF] ${
                      currentContactErrors.email ? 'border-[#EF4444]' : 'border-white/12'
                    }`}
                  />
                  {currentContactErrors.email && (
                    <span className="text-[#EF4444] text-[11px] mt-1 ml-1">{currentContactErrors.email}</span>
                  )}
                </div>

                <div className="flex flex-col">
                  <label className="text-xs font-semibold text-[#75ADAF] mb-1.5 font-sans">Phone</label>
                  <PhoneNumberInput
                    value={currentContact.phone ?? ''}
                    onChange={(val) => updateActiveContact('phone', val)}
                    placeholder=""
                    defaultCountry="GB"
                  />
                </div>

                <div className="flex flex-col">
                  <label className="text-xs font-semibold text-[#75ADAF] mb-1.5">Location</label>
                  <input
                    type="text"
                    value={currentContact.location ?? ''}
                    onChange={(e) => updateActiveContact('location', e.target.value)}
                    className="h-12 border-1.5 border-white/12 rounded-xl px-3.5 text-sm text-white bg-white/5 placeholder-white/35 outline-none transition-colors focus:border-[#75ADAF]"
                  />
                </div>

                <div className="flex flex-col">
                  <label className="text-xs font-semibold text-[#75ADAF] mb-1.5">Position</label>
                  <input
                    type="text"
                    value={currentContact.position ?? ''}
                    onChange={(e) => updateActiveContact('position', e.target.value)}
                    className="h-12 border-1.5 border-white/12 rounded-xl px-3.5 text-sm text-white bg-white/5 placeholder-white/35 outline-none transition-colors focus:border-[#75ADAF]"
                  />
                </div>

                <PwaProfileUrlInputs
                  values={currentContact.profile_urls?.length ? currentContact.profile_urls : ['']}
                  onChange={(urls) => updateActiveContact('profile_urls', urls)}
                />
                {currentContactErrors.profileUrls && (
                  <span className="text-[#EF4444] text-[11px] -mt-2 ml-1">{currentContactErrors.profileUrls}</span>
                )}
              </div>

              <div className="h-px bg-white/10 my-2" />
              <p className="text-[10px] text-white/45 -mt-1">Company fields below are optional.</p>

              <div className="flex flex-col">
                <label className="text-xs font-semibold text-[#75ADAF] mb-1.5">Company Name</label>
                <input
                  type="text"
                  value={form.companyName}
                  onChange={(e) => setForm((f) => ({ ...f, companyName: e.target.value }))}
                  className="h-12 border-1.5 border-white/12 rounded-xl px-3.5 text-sm text-white bg-white/5 placeholder-white/35 outline-none transition-colors focus:border-[#75ADAF]"
                />
              </div>

              <div className="flex flex-col">
                <label className="text-xs font-semibold text-[#75ADAF] mb-1.5">Website</label>
                <input
                  type="url"
                  value={form.website}
                  onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))}
                  className={`h-12 border-1.5 rounded-xl px-3.5 text-sm text-white bg-white/5 placeholder-white/35 outline-none transition-colors focus:border-[#75ADAF] ${
                    errors.website ? 'border-[#EF4444]' : 'border-white/12'
                  }`}
                />
                {errors.website && (
                  <span className="text-[#EF4444] text-[11px] mt-1 ml-1">{errors.website}</span>
                )}
              </div>

              <div className="flex flex-col">
                <label className="text-xs font-semibold text-[#75ADAF] mb-1.5">Source</label>
                <input
                  type="text"
                  value={form.source}
                  onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))}
                  className="h-12 border-1.5 border-white/12 rounded-xl px-3.5 text-sm text-white bg-white/5 placeholder-white/35 outline-none transition-colors focus:border-[#75ADAF]"
                />
              </div>

              {labels.length > 0 && (
                <div className="flex flex-col">
                  <label className="text-xs font-semibold text-[#75ADAF] mb-1.5">Status</label>
                  <div className="flex overflow-x-auto pb-1 gap-2 scrollbar-none">
                    {labels.map((label) => {
                      const isSelected = form.status === label.slug;
                      return (
                        <button
                          key={label.slug}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, status: label.slug }))}
                          className="px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-colors outline-none focus:outline-none"
                          style={{
                            backgroundColor: isSelected ? label.color : 'rgba(255,255,255,0.08)',
                            color: isSelected ? '#FFFFFF' : 'rgba(255,255,255,0.6)',
                          }}
                        >
                          {label.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {pipelines.length > 1 && (
                <div className="flex flex-col">
                  <label className="text-xs font-semibold text-[#75ADAF] mb-1.5">Pipeline</label>
                  <div className="flex overflow-x-auto pb-1 gap-2 scrollbar-none">
                    {pipelines.map((pipeline) => {
                      const isSelected = form.pipelineId === String(pipeline.id);
                      return (
                        <button
                          key={pipeline.id}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, pipelineId: String(pipeline.id) }))}
                          className={`px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-colors outline-none focus:outline-none ${
                            isSelected ? 'bg-[#7BB6B8] text-white' : 'bg-white/8 text-white/60'
                          }`}
                        >
                          {pipeline.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="h-px bg-white/10 my-2" />
              <p className="text-[10px] text-white/45 -mt-1">New fields stay on this lead unless you make them universal.</p>
              <PwaFieldRequestsBanner fields={leadFields} />
              <PwaCustomFields
                fields={visibleFields}
                values={customFields}
                errors={customFieldErrors}
                onChange={(key, value) => {
                  setCustomFields((current) => ({ ...current, [key]: value }));
                  setCustomFieldErrors((current) => ({ ...current, [key]: '' }));
                }}
                onAddField={() => setShowFieldDialog(true)}
              />

              <div className="flex gap-3 mt-4">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isPending}
                  className="flex-1 h-12 rounded-xl bg-white/8 text-white font-semibold text-sm transition-colors hover:bg-white/12 active:scale-95 disabled:opacity-45"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="flex-1 h-12 rounded-xl bg-[#FD6046] hover:bg-[#E0533C] text-white font-semibold text-sm flex items-center justify-center transition-colors active:scale-95 disabled:opacity-50"
                >
                  {isPending ? (
                    <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  ) : (
                    'Add Lead'
                  )}
                </button>
              </div>
            </form>
          </SwipeableMotionSheet>
          <PwaAddLeadFieldSheet
            visible={showFieldDialog}
            isAgentContext={false}
            onClose={() => setShowFieldDialog(false)}
            onCreated={(field) => {
              setSessionFieldIds((current) => (current.includes(field.id) ? current : [...current, field.id]));
              setCustomFields((current) => ({
                ...current,
                [field.key]: field.type === 'checkbox' ? false : field.type === 'multi_select' ? [] : '',
              }));
            }}
          />
          <UnsavedChangesDialog {...dismissal.unsavedDialogProps} />
        </div>
      )}
    </AnimatePresence>
  );
}
