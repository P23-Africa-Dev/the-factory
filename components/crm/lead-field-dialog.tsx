"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import type { ApiRoleBasePath, LeadFieldDefinition, LeadFieldType } from "@/lib/api/crm";
import { LEAD_FIELD_TYPE_OPTIONS, findExistingLeadField, isSelectField } from "@/lib/crm/custom-fields";
import { useCreateLeadField, useUpdateLeadField } from "@/hooks/use-crm";
import { ModalPortal } from "@/components/ui/modal-portal";
import { FieldError } from "@/components/ui/field-error";
import { FormRow } from "@/components/payroll/payroll/form-row";
import { InlineInput } from "@/components/payroll/payroll/inline-input";
import { InlineSelect } from "@/components/payroll/payroll/inline-select";
import { scrollToFirstError } from "@/lib/forms/scroll-to-first-error";
import { mapApiFieldErrors } from "@/lib/forms/api-field-errors";

export function LeadFieldDialog({
    companyId,
    apiBasePath,
    initialLabel = "",
    initialType = "text",
    title,
    submitLabel,
    field,
    canManage = false,
    isAgentContext = false,
    onClose,
    onCreated,
    onUpdated,
    existingFields,
    onUseExisting,
}: {
    companyId: number | string;
    apiBasePath: ApiRoleBasePath;
    initialLabel?: string;
    initialType?: LeadFieldType;
    title?: string;
    submitLabel?: string;
    field?: LeadFieldDefinition | null;
    canManage?: boolean;
    isAgentContext?: boolean;
    onClose: () => void;
    onCreated?: (field: LeadFieldDefinition) => void;
    onUpdated?: (field: LeadFieldDefinition) => void;
    /** Company fields; when given with onUseExisting, a taken name offers the existing field. */
    existingFields?: LeadFieldDefinition[];
    onUseExisting?: (field: LeadFieldDefinition) => void;
}) {
    const editing = Boolean(field);
    const [label, setLabel] = useState(field?.label ?? initialLabel);
    const [type, setType] = useState<LeadFieldType>(field?.type ?? initialType);
    const [optionsText, setOptionsText] = useState(
        (field?.options ?? []).map((option) => option.label).join("\n"),
    );
    const [description, setDescription] = useState(field?.description ?? "");
    const [makeUniversal, setMakeUniversal] = useState(field?.is_universal ?? false);
    const [isRequired, setIsRequired] = useState(Boolean(field?.is_required && field?.is_universal));
    const [errors, setErrors] = useState<Record<string, string>>({});
    const createField = useCreateLeadField(undefined, apiBasePath);
    const updateField = useUpdateLeadField(undefined, apiBasePath);
    const pending = createField.isPending || updateField.isPending;

    // Only one field per name per company: point to the existing one instead of a dead end.
    const existingMatch =
        !editing && onUseExisting && existingFields ? findExistingLeadField(existingFields, label) : undefined;

    const resolvedTitle = title ?? (editing ? "Edit lead field" : "Add lead field");
    const resolvedSubmit = submitLabel ?? (editing ? "Save field" : "Add field");

    const helperText = (() => {
        if (editing) {
            return makeUniversal
                ? "Universal fields appear on every new lead form and import for this company."
                : "Lead-only fields stay on leads that already use them.";
        }
        if (makeUniversal && isAgentContext) {
            return "This lead keeps the field now. An owner, admin, or supervisor must approve it before it appears on every new lead form.";
        }
        if (makeUniversal) {
            return "This field will appear on every new lead form and import for the organization.";
        }
        return "By default this field is saved only on the lead you are working on. It will not appear on later add-lead forms.";
    })();

    const submit = () => {
        const trimmed = label.trim();
        const nextErrors: Record<string, string> = {};
        if (!trimmed) nextErrors.label = "Enter a field name.";
        const options = optionsText
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean);
        if (isSelectField(type) && options.length === 0) {
            nextErrors.options = "Add at least one option, one per line.";
        }
        if (Object.keys(nextErrors).length > 0) {
            setErrors(nextErrors);
            void scrollToFirstError();
            return;
        }
        setErrors({});

        if (editing && field) {
            updateField.mutate({
                fieldId: field.id,
                payload: {
                    company_id: companyId,
                    label: trimmed,
                    description: description.trim() || null,
                    options: isSelectField(type) ? options : undefined,
                    is_universal: makeUniversal,
                    is_required: makeUniversal ? isRequired : false,
                    show_on_create: makeUniversal,
                    show_in_list: makeUniversal,
                },
            }, {
                onSuccess: (response) => {
                    toast.success("Lead field updated.");
                    onUpdated?.(response.data.field);
                    onClose();
                },
                onError: (error: unknown) => {
                    const mapped = mapApiFieldErrors(error, {
                        label: "label",
                        options: "options",
                        type: "type",
                    });
                    if (Object.keys(mapped).length > 0) {
                        setErrors(mapped as Record<string, string>);
                        void scrollToFirstError();
                    }
                    toast.error(error instanceof Error ? error.message : "Could not update that field.");
                },
            });
            return;
        }

        createField.mutate({
            company_id: companyId,
            label: trimmed,
            type,
            description: description.trim() || null,
            options: isSelectField(type) ? options : undefined,
            is_required: makeUniversal ? isRequired : false,
            make_universal: makeUniversal,
        }, {
            onSuccess: (response) => {
                const created = response.data.field;
                if (created.universal_request_status === "pending") {
                    toast.success("Field saved on this lead. Universal use is awaiting approval.");
                } else if (created.is_universal) {
                    toast.success("Universal lead field added.");
                } else {
                    toast.success("Lead field added for this lead.");
                }
                onCreated?.(created);
                onClose();
            },
            onError: (error: unknown) => {
                const mapped = mapApiFieldErrors(error, {
                    label: "label",
                    options: "options",
                    type: "type",
                });
                if (Object.keys(mapped).length > 0) {
                    setErrors(mapped as Record<string, string>);
                    void scrollToFirstError();
                }
                toast.error(error instanceof Error ? error.message : "Could not add that field.");
            },
        });
    };

    return (
        <ModalPortal>
            <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
                <button type="button" className="absolute inset-0 bg-slate-900/40 backdrop-blur-[1px]" aria-label="Close field dialog" onClick={onClose} />
                <div className="relative w-full max-w-md rounded-[28px] bg-white shadow-[0px_4px_4px_0px_#0000004D,0px_8px_12px_6px_#00000026] overflow-hidden flex flex-col max-h-[calc(100vh-48px)]">
                    <div className="bg-transparent h-18 relative overflow-hidden flex items-center px-6 shrink-0">
                        <div className="absolute top-0 right-0 w-[48%] h-full pointer-events-none">
                            <svg
                                viewBox="0 0 200 72"
                                fill="none"
                                className="w-full h-full"
                                preserveAspectRatio="none"
                                aria-hidden="true"
                            >
                                <path
                                    d="M0 0 C60 24, 20 48, 190 72 L200 92 L200 0 Z"
                                    fill="#09232D"
                                />
                            </svg>
                        </div>
                        <h3 className="text-[18px] font-bold text-[#0B1215] relative z-10 leading-tight">
                            {resolvedTitle}
                        </h3>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close"
                            className="absolute right-5 top-1/2 -translate-y-1/2 text-white/60 hover:text-white transition-colors z-10 cursor-pointer"
                        >
                            <X size={20} />
                        </button>
                    </div>

                    <div className="px-6 pb-6 pt-1 overflow-y-auto flex-1 min-h-0">
                        <p className="text-[11px] text-gray-400 leading-relaxed">{helperText}</p>
                        <div className="mt-4 space-y-4">
                            <div data-field="label">
                                <FormRow label="Field name">
                                    <InlineInput
                                        value={label}
                                        onChange={(event) => {
                                            setLabel(event.target.value);
                                            if (errors.label) setErrors((prev) => ({ ...prev, label: "" }));
                                        }}
                                        aria-label="Field name"
                                        aria-invalid={errors.label ? true : undefined}
                                        placeholder="E.g Phone Number"
                                        maxLength={80}
                                    />
                                </FormRow>
                                {existingMatch ? (
                                    <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
                                        <p>
                                            <span className="font-semibold">{existingMatch.label}</span> already exists as{" "}
                                            {existingMatch.is_universal ? "a company field" : "a lead-only field"}
                                            {existingMatch.created_by?.name ? ` (created by ${existingMatch.created_by.name}` : ""}
                                            {existingMatch.created_by?.name && existingMatch.created_at
                                                ? `, ${new Date(existingMatch.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })})`
                                                : existingMatch.created_by?.name ? ")" : ""}
                                            . Use it for this column instead of creating a new one.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onUseExisting?.(existingMatch);
                                                onClose();
                                            }}
                                            className="mt-2 rounded-[10px] bg-[#0B1215] px-3 py-1.5 text-[12px] font-semibold text-white cursor-pointer"
                                        >
                                            Use this field
                                        </button>
                                    </div>
                                ) : (
                                    <FieldError message={errors.label} />
                                )}
                            </div>

                            <div data-field="type">
                                <FormRow label="Type">
                                    <InlineSelect
                                        value={type}
                                        onChange={(next) => setType(next as LeadFieldType)}
                                        disabled={editing}
                                        options={LEAD_FIELD_TYPE_OPTIONS.map((option) => ({
                                            value: option.value,
                                            label: option.label,
                                        }))}
                                    />
                                </FormRow>
                                <FieldError message={errors.type} />
                            </div>

                            {isSelectField(type) && (
                                <div data-field="options">
                                    <FormRow label="Options" className="sm:items-start">
                                        <textarea
                                            value={optionsText}
                                            onChange={(event) => {
                                                setOptionsText(event.target.value);
                                                if (errors.options) setErrors((prev) => ({ ...prev, options: "" }));
                                            }}
                                            aria-label="Options"
                                            aria-invalid={errors.options ? true : undefined}
                                            className="w-full px-4 py-3 rounded-xl border border-gray-200 text-[10px] placeholder:text-[10px] font-light text-[#616263] bg-white outline-none focus:border-gray-400 transition-colors shadow-[0px_1px_3px_1px_#00000026,0px_1px_2px_0px_#0000004D] min-h-24 resize-y"
                                            rows={4}
                                            placeholder={"SaaS\nRetail"}
                                        />
                                    </FormRow>
                                    <FieldError message={errors.options} />
                                </div>
                            )}

                            <div>
                                <FormRow label="Description">
                                    <InlineInput
                                        value={description}
                                        onChange={(event) => setDescription(event.target.value)}
                                        aria-label="Description"
                                        placeholder="Optional helper text"
                                        maxLength={255}
                                    />
                                </FormRow>
                            </div>

                            <label className="flex items-start gap-2.5 rounded-xl border border-gray-100 bg-[#F8FAFB] px-3.5 py-2.5 text-[12px] text-gray-700 cursor-pointer">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 h-3.5 w-3.5 rounded accent-[#094B5C]"
                                    checked={makeUniversal}
                                    onChange={(event) => {
                                        const checked = event.target.checked;
                                        setMakeUniversal(checked);
                                        if (!checked) setIsRequired(false);
                                    }}
                                    disabled={editing && !canManage}
                                />
                                <span>
                                    <span className="font-semibold text-[#0B1215]">Use on every new lead</span>
                                    <span className="block text-[11px] text-gray-400 mt-0.5">
                                        {isAgentContext && !editing
                                            ? "Requests approval before this becomes a company-wide field."
                                            : "Shows on add-lead and import for everyone in the organization."}
                                    </span>
                                </span>
                            </label>
                            {makeUniversal ? (
                                <label className="flex items-center gap-2.5 px-1 text-[12px] text-gray-700 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        className="h-3.5 w-3.5 rounded accent-[#094B5C]"
                                        checked={isRequired}
                                        onChange={(event) => setIsRequired(event.target.checked)}
                                    />
                                    <span className="font-medium text-[#0B1215]">Make field required</span>
                                </label>
                            ) : null}
                        </div>

                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={onClose}
                                className="px-4 py-[8.5px] rounded-[10px] border border-gray-200 text-[13px] font-semibold text-gray-600 hover:bg-gray-50 transition-colors cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={submit}
                                disabled={pending || Boolean(existingMatch)}
                                className="px-6 py-[8.5px] rounded-[10px] bg-[#0B1215] text-[13px] font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                                {pending ? "Saving…" : resolvedSubmit}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </ModalPortal>
    );
}
