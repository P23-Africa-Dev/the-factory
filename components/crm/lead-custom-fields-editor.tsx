"use client";

import { Plus } from "lucide-react";
import type { LeadCustomFields, LeadFieldDefinition } from "@/lib/api/crm";
import { isUniversalLeadField } from "@/lib/crm/custom-fields";
import { InlineInput } from "@/components/payroll/payroll/inline-input";
import { InlineSelect } from "@/components/payroll/payroll/inline-select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { FieldError } from "@/components/ui/field-error";

const INLINE_SURFACE_CLASS =
    "w-full rounded-xl border border-gray-200 text-[10px] placeholder:text-[10px] font-light text-[#616263] bg-white outline-none focus:border-gray-400 transition-colors shadow-[0px_1px_3px_1px_#00000026,0px_1px_2px_0px_#0000004D] disabled:bg-gray-50 disabled:cursor-not-allowed";

const DETAIL_INPUT_CLASS =
    "w-full bg-white border border-gray-100 rounded-xl px-3 py-1.5 text-[14px] text-[#0B1215] outline-none focus:border-gray-300 transition-colors";

function isCheckedValue(value: LeadCustomFields[string]): boolean {
    return value === true || value === "true" || value === "Yes" || value === 1;
}

function formatReadOnlyValue(field: LeadFieldDefinition, value: LeadCustomFields[string]): string {
    if (field.type === "checkbox") {
        return isCheckedValue(value) ? "Yes" : "No";
    }
    if (field.type === "multi_select") {
        const selected = Array.isArray(value) ? value.map(String) : [];
        if (selected.length === 0) return "—";
        const labelMap = new Map(field.options.map((opt) => [opt.value, opt.label]));
        return selected.map((v) => labelMap.get(v) ?? v).join(", ");
    }
    if (field.type === "select") {
        if (value == null || value === "") return "—";
        const str = String(value);
        return field.options.find((opt) => opt.value === str)?.label ?? str;
    }
    if (value == null || String(value).trim() === "") return "—";
    return String(value);
}

export function LeadCustomFieldsEditor({
    fields,
    values,
    errors,
    disabled = false,
    onChange,
    onAddField,
    showAdd = true,
    agentNotice = false,
    variant = "inline",
}: {
    fields: LeadFieldDefinition[];
    values: LeadCustomFields;
    errors?: Record<string, string>;
    disabled?: boolean;
    onChange: (key: string, value: LeadCustomFields[string]) => void;
    onAddField?: () => void;
    showAdd?: boolean;
    agentNotice?: boolean;
    /** "inline" matches FormRow + InlineInput/InlineSelect in AddLeadModal; "detail" matches LeadDetailsScreen grid. */
    variant?: "inline" | "detail";
}) {
    if (variant === "detail") {
        return (
            <div className="space-y-4">
                {fields.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
                        {fields.map((field) => (
                            <div key={field.id} className="flex flex-col gap-1">
                                <label className="text-gray-400 text-[12px] font-medium uppercase tracking-widest flex flex-wrap items-center gap-1.5">
                                    <span>
                                        {field.label}
                                        {isUniversalLeadField(field) && field.is_required ? (
                                            <span className="text-red-500 ml-0.5">*</span>
                                        ) : null}
                                    </span>
                                    {!field.is_universal ? (
                                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600">
                                            This lead
                                        </span>
                                    ) : null}
                                    {field.universal_request_status === "pending" ? (
                                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-700">
                                            Awaiting approval
                                        </span>
                                    ) : null}
                                </label>
                                {disabled ? (
                                    <p className="text-[#0B1215] text-[16px] font-semibold break-words">
                                        {formatReadOnlyValue(field, values[field.key])}
                                    </p>
                                ) : (
                                    <DetailFieldControl
                                        field={field}
                                        value={values[field.key]}
                                        onChange={(value) => onChange(field.key, value)}
                                    />
                                )}
                                {field.description && !disabled ? (
                                    <span className="text-[11px] text-gray-400">{field.description}</span>
                                ) : null}
                                <FieldError message={errors?.[field.key]} />
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="text-[13px] text-gray-400">No custom fields yet.</p>
                )}

                {showAdd && onAddField ? (
                    <button
                        type="button"
                        onClick={onAddField}
                        className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#094B5C] hover:text-[#0B1215] transition-colors cursor-pointer"
                    >
                        <Plus size={13} strokeWidth={2.5} aria-hidden="true" />
                        <span>Add field</span>
                    </button>
                ) : null}
                {agentNotice ? (
                    <p className="text-[11px] text-gray-400">
                        New fields stay on this lead unless you request universal use. Universal requests need manager approval before they appear on every form.
                    </p>
                ) : null}
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {fields.map((field) => {
                const isTall = field.type === "textarea" || field.type === "multi_select";
                return (
                    <div key={field.id}>
                        <div className={`flex flex-col sm:flex-row ${isTall ? "sm:items-start" : "sm:items-center"} gap-1.5 sm:gap-4`}>
                            <label
                                htmlFor={`custom-field-${field.id}`}
                                className={`text-[12px] text-gray-400 font-medium sm:shrink-0 w-full sm:w-28 ${isTall ? "sm:pt-3" : ""}`}
                            >
                                <span className="inline-flex flex-wrap items-center gap-1">
                                    <span>
                                        {field.label}
                                        {isUniversalLeadField(field) && field.is_required ? (
                                            <span className="text-red-500 ml-0.5">*</span>
                                        ) : null}
                                    </span>
                                    {!field.is_universal ? (
                                        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-600">
                                            This lead
                                        </span>
                                    ) : null}
                                    {field.universal_request_status === "pending" ? (
                                        <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-700">
                                            Awaiting approval
                                        </span>
                                    ) : null}
                                </span>
                            </label>
                            <div className="flex-1 min-w-0 w-full flex flex-col">
                                <InlineFieldControl
                                    id={`custom-field-${field.id}`}
                                    field={field}
                                    value={values[field.key]}
                                    disabled={disabled}
                                    onChange={(value) => onChange(field.key, value)}
                                />
                                {field.description ? (
                                    <span className="mt-1 block text-[10px] text-gray-400">{field.description}</span>
                                ) : null}
                            </div>
                        </div>
                        <FieldError message={errors?.[field.key]} />
                    </div>
                );
            })}

            {showAdd && onAddField ? (
                <button
                    type="button"
                    onClick={onAddField}
                    className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#094B5C] hover:text-[#0B1215] transition-colors cursor-pointer"
                >
                    <Plus size={13} strokeWidth={2.5} aria-hidden="true" />
                    <span>Add field</span>
                </button>
            ) : null}
            {agentNotice ? (
                <p className="text-[11px] text-gray-400">
                    New fields stay on this lead unless you request universal use. Universal requests need manager approval before they appear on every form.
                </p>
            ) : null}
        </div>
    );
}

function InlineFieldControl({
    id,
    field,
    value,
    disabled,
    onChange,
}: {
    id: string;
    field: LeadFieldDefinition;
    value: LeadCustomFields[string];
    disabled: boolean;
    onChange: (value: LeadCustomFields[string]) => void;
}) {
    const placeholder = field.description?.trim() || `E.g Enter ${field.label.toLowerCase()}`;

    if (field.type === "textarea") {
        return (
            <textarea
                id={id}
                value={typeof value === "string" ? value : ""}
                disabled={disabled}
                placeholder={placeholder}
                onChange={(event) => onChange(event.target.value)}
                className={`${INLINE_SURFACE_CLASS} px-4 py-3 min-h-20 resize-y`}
                rows={3}
            />
        );
    }

    if (field.type === "checkbox") {
        const checked = isCheckedValue(value);
        return (
            <label
                htmlFor={id}
                className={`${INLINE_SURFACE_CLASS} h-12.25 px-4 flex items-center gap-2.5 ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}
            >
                <input
                    id={id}
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={(event) => onChange(event.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[#094B5C]"
                />
                <span className="text-[10px] font-light text-[#616263]">
                    {checked ? "Yes" : "No"}
                </span>
            </label>
        );
    }

    if (field.type === "select") {
        return (
            <InlineSelect
                value={value == null ? "" : String(value)}
                disabled={disabled}
                placeholder="Select…"
                onChange={(next) => onChange(next)}
                options={[
                    { value: "", label: "Select…" },
                    ...field.options.map((option) => ({ value: option.value, label: option.label })),
                ]}
            />
        );
    }

    if (field.type === "multi_select") {
        const selected = Array.isArray(value) ? value.map(String) : [];
        return (
            <select
                id={id}
                multiple
                value={selected}
                disabled={disabled}
                onChange={(event) => {
                    const next = Array.from(event.target.selectedOptions).map((option) => option.value);
                    onChange(next);
                }}
                className={`${INLINE_SURFACE_CLASS} px-3 py-2 min-h-24`}
            >
                {field.options.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                ))}
            </select>
        );
    }

    const inputType = field.type === "number"
        ? "number"
        : field.type === "date"
            ? "date"
            : field.type === "url"
                ? "url"
                : field.type === "phone"
                    ? "tel"
                    : "text";

    return (
        <InlineInput
            id={id}
            type={inputType}
            value={value == null ? "" : String(value)}
            disabled={disabled}
            placeholder={inputType === "date" ? undefined : placeholder}
            onChange={(event) => onChange(event.target.value)}
            className={inputType === "date" ? "text-[11px]" : ""}
        />
    );
}

function DetailFieldControl({
    field,
    value,
    onChange,
}: {
    field: LeadFieldDefinition;
    value: LeadCustomFields[string];
    onChange: (value: LeadCustomFields[string]) => void;
}) {
    if (field.type === "textarea") {
        return (
            <textarea
                value={typeof value === "string" ? value : ""}
                onChange={(event) => onChange(event.target.value)}
                className={`${DETAIL_INPUT_CLASS} min-h-20 resize-y`}
                rows={3}
            />
        );
    }

    if (field.type === "checkbox") {
        const checked = isCheckedValue(value);
        return (
            <label className="inline-flex items-center gap-2 py-1.5 text-[14px] text-[#0B1215] cursor-pointer">
                <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => onChange(event.target.checked)}
                    className="h-4 w-4 rounded accent-[#094B5C]"
                />
                <span>{checked ? "Yes" : "No"}</span>
            </label>
        );
    }

    if (field.type === "select") {
        return (
            <SearchableSelect
                value={value == null ? "" : String(value)}
                onChange={(next) => onChange(next)}
                options={[
                    { value: "", label: "Select…" },
                    ...field.options.map((option) => ({ value: option.value, label: option.label })),
                ]}
                className="bg-white border border-gray-100 rounded-xl px-3 py-1.5 text-[14px] min-w-40"
            />
        );
    }

    if (field.type === "multi_select") {
        const selected = Array.isArray(value) ? value.map(String) : [];
        return (
            <select
                multiple
                value={selected}
                onChange={(event) => {
                    const next = Array.from(event.target.selectedOptions).map((option) => option.value);
                    onChange(next);
                }}
                className={`${DETAIL_INPUT_CLASS} min-h-24`}
            >
                {field.options.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                ))}
            </select>
        );
    }

    const inputType = field.type === "number"
        ? "number"
        : field.type === "date"
            ? "date"
            : field.type === "url"
                ? "url"
                : field.type === "phone"
                    ? "tel"
                    : "text";

    return (
        <input
            type={inputType}
            value={value == null ? "" : String(value)}
            onChange={(event) => onChange(event.target.value)}
            className={DETAIL_INPUT_CLASS}
        />
    );
}
