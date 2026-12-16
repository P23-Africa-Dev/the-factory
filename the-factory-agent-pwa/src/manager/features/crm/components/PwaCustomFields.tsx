'use client';

import React, { useState } from 'react';

import { getActiveCompanyId } from '@/lib/storage/stores';
import { toast } from '@/lib/toast';
import { useCreateLeadField } from '../queries';
import { isUniversalLeadField } from '../customFields';
import type { LeadCustomFields, LeadFieldDefinition } from '../types';
import { SwipeableSheet } from '@/components/shared/SwipeableSheet';
import { UnsavedChangesDialog } from '@/components/shared/UnsavedChangesDialog';
import { useModalDismissal } from '@/components/shared/useModalDismissal';

const FIELD_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'textarea', label: 'Long text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'select', label: 'Dropdown' },
  { value: 'multi_select', label: 'Multiple options' },
  { value: 'checkbox', label: 'Yes / No' },
  { value: 'url', label: 'URL' },
  { value: 'phone', label: 'Phone' },
] as const;

const inputClass = 'w-full bg-white/[0.08] text-white text-sm border border-white/15 focus:border-[#44AFCD]/50 rounded-xl px-4 py-2.5 focus:outline-none transition-all placeholder-white/30';

export function PwaCustomFields({
  fields,
  values,
  onChange,
  disabled = false,
  errors,
  onAddField,
  agentNotice = false,
}: {
  fields: LeadFieldDefinition[];
  values: LeadCustomFields;
  onChange: (key: string, value: LeadCustomFields[string]) => void;
  disabled?: boolean;
  errors?: Record<string, string>;
  onAddField?: () => void;
  agentNotice?: boolean;
}) {
  if (fields.length === 0 && !onAddField) return null;

  return (
    <div className="flex flex-col gap-4">
      {fields.map((field) => (
        <label key={field.id} className="flex flex-col">
          <span className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-white/50">
            {field.label}
            {isUniversalLeadField(field) && field.is_required ? <span className="text-[#EF4444]">*</span> : null}
            {!field.is_universal ? (
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold tracking-wide text-white/70">
                This lead
              </span>
            ) : null}
            {field.universal_request_status === 'pending' ? (
              <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[9px] font-bold tracking-wide text-amber-200">
                Awaiting approval
              </span>
            ) : null}
          </span>
          <FieldControl field={field} value={values[field.key]} disabled={disabled} onChange={(value) => onChange(field.key, value)} />
          {errors?.[field.key] ? <span className="mt-1 text-[11px] text-[#EF4444]">{errors[field.key]}</span> : null}
        </label>
      ))}
      {onAddField && !disabled ? (
        <button type="button" onClick={onAddField} className="text-left text-xs font-semibold text-[#44AFCD]">
          Add field
        </button>
      ) : null}
      {agentNotice || onAddField ? (
        <p className="text-[11px] text-white/45">
          New fields stay on this lead unless you request universal use. Universal requests need manager approval before they appear on every form.
        </p>
      ) : null}
    </div>
  );
}

function FieldControl({
  field,
  value,
  disabled,
  onChange,
}: {
  field: LeadFieldDefinition;
  value: LeadCustomFields[string];
  disabled: boolean;
  onChange: (value: LeadCustomFields[string]) => void;
}) {
  if (field.type === 'textarea') {
    return (
      <textarea
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={`${inputClass} min-h-24`}
      />
    );
  }
  if (field.type === 'checkbox') {
    return (
      <input
        type="checkbox"
        checked={value === true || value === 'true' || value === 'Yes' || value === 1}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-1 h-4 w-4"
      />
    );
  }
  if (field.type === 'select') {
    return (
      <select
        value={value == null ? '' : String(value)}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      >
        <option value="">Select…</option>
        {(field.options ?? []).map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    );
  }
  if (field.type === 'multi_select') {
    const selected = Array.isArray(value) ? value.map(String) : [];
    return (
      <select
        multiple
        value={selected}
        disabled={disabled}
        onChange={(event) => onChange(Array.from(event.target.selectedOptions).map((option) => option.value))}
        className={`${inputClass} min-h-24`}
      >
        {(field.options ?? []).map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    );
  }
  return (
    <input
      type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : field.type === 'url' ? 'url' : field.type === 'phone' ? 'tel' : 'text'}
      value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className={inputClass}
    />
  );
}

export function PwaAddLeadFieldSheet({
  visible,
  onClose,
  onCreated,
  isAgentContext = false,
}: {
  visible: boolean;
  onClose: () => void;
  onCreated?: (field: LeadFieldDefinition) => void;
  isAgentContext?: boolean;
}) {
  const [label, setLabel] = useState('');
  const [type, setType] = useState<(typeof FIELD_TYPES)[number]['value']>('text');
  const [optionsText, setOptionsText] = useState('');
  const [makeUniversal, setMakeUniversal] = useState(false);
  const resetForm = () => {
    setLabel('');
    setType('text');
    setOptionsText('');
    setMakeUniversal(false);
  };
  const createField = useCreateLeadField({
    onSuccess: (field) => {
      resetForm();
      onCreated?.(field);
      onClose();
    },
  });

  const isDirty = label !== '' || type !== 'text' || optionsText !== '' || makeUniversal !== false;
  const dismissal = useModalDismissal({
    open: visible,
    mode: 'form',
    isDirty,
    isSubmitting: createField.isPending,
    onClose,
    onDiscard: resetForm,
  });

  if (!visible) return null;

  const submit = () => {
    const companyId = getActiveCompanyId();
    const trimmed = label.trim();
    if (!companyId) {
      toast.error('Company context is missing. Please log in again.');
      return;
    }
    if (!trimmed) {
      toast.error('Enter a field name.');
      return;
    }
    const options = optionsText.split('\n').map((line) => line.trim()).filter(Boolean);
    if ((type === 'select' || type === 'multi_select') && options.length === 0) {
      toast.error('Add at least one option, one per line.');
      return;
    }
    createField.mutate({
      company_id: companyId,
      label: trimmed,
      type,
      options: options.length > 0 ? options : undefined,
      make_universal: makeUniversal,
    });
  };

  return (
    <div className="fixed inset-0 z-[11000] flex items-end justify-center bg-black/50">
      <button type="button" className="absolute inset-0" aria-label="Close add field" onClick={dismissal.handleBackdropClick} />
      <SwipeableSheet onClose={dismissal.requestClose} dismissMode="form" interceptDismiss={isDirty} swipeDisabled={dismissal.swipeDisabled} className="relative z-10 w-full max-w-md rounded-t-3xl border-t border-white/10 bg-[#0A1D25] px-6 pb-8 pt-4">
        <div className="w-9 h-1 rounded-full bg-white/20 mx-auto mb-3" />
        <h3 className="mb-2 text-lg font-bold text-white">Add lead field</h3>
        <p className="mb-4 text-[11px] text-white/50">
          {makeUniversal && isAgentContext
            ? 'This lead keeps the field now. An owner, admin, or supervisor must approve it before it appears on every new lead form.'
            : makeUniversal
              ? 'This field will appear on every new lead form for the organization.'
              : 'By default this field is saved only on the lead you are working on.'}
        </p>
        <div className="flex flex-col gap-3">
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Field name"
            className={inputClass}
          />
          <select value={type} onChange={(event) => setType(event.target.value as typeof type)} className={inputClass}>
            {FIELD_TYPES.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          {(type === 'select' || type === 'multi_select') ? (
            <textarea
              value={optionsText}
              onChange={(event) => setOptionsText(event.target.value)}
              placeholder="One option per line"
              className={`${inputClass} min-h-24`}
            />
          ) : null}
          <label className="flex items-start gap-2 text-xs text-white/80">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={makeUniversal}
              onChange={(event) => setMakeUniversal(event.target.checked)}
            />
            <span>
              <span className="font-semibold text-white">Use on every new lead</span>
              <span className="mt-0.5 block text-white/50">
                {isAgentContext
                  ? 'Requests approval before this becomes a company-wide field.'
                  : 'Shows on add-lead for everyone in the organization.'}
              </span>
            </span>
          </label>
          <button
            type="button"
            onClick={submit}
            disabled={createField.isPending}
            className="h-12 rounded-xl bg-[#FD6046] text-sm font-semibold text-white disabled:opacity-50"
          >
            {createField.isPending ? 'Adding…' : 'Add field'}
          </button>
        </div>
      </SwipeableSheet>
      <UnsavedChangesDialog {...dismissal.unsavedDialogProps} />
    </div>
  );
}
