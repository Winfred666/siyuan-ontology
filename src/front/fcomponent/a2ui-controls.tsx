import { useState } from "react";
import type { A2UIComponent, A2UIValue } from "../../contracts/a2ui";
import { A2UIError } from "./a2ui-error";
import { bindingPath, dataAt, evaluate, textValue } from "./a2ui-model";

export interface BoundProps {
    component: A2UIComponent;
    data: A2UIValue;
    scopePath: string;
    interactive?: boolean;
    write: (path: string, value: A2UIValue) => void;
}

function validation(component: A2UIComponent, data: A2UIValue, scope: A2UIValue): string {
    if (component["@checks"] === undefined) return "";
    const checks = component["@checks"];
    if (!Array.isArray(checks)) throw new Error("Expected @checks rules.");
    for (const check of checks as readonly A2UIValue[]) {
        if (!check || typeof check !== "object" || !("condition" in check)) throw new Error("Invalid validation rule.");
        const result = evaluate(check.condition, data, scope);
        const valid = typeof result === "boolean" ? result : result && typeof result === "object" && "valid" in result ? result.valid : undefined;
        if (typeof valid !== "boolean") throw new Error("Validation condition must return a boolean or validation result.");
        if (!valid) return typeof check.message === "string" ? check.message : result && typeof result === "object" && "message" in result && typeof result.message === "string" ? result.message : "Invalid value.";
    }
    return "";
}

export function BoundControl({ component: c, data, scopePath, interactive, write }: BoundProps) {
    const [invalid, setInvalid] = useState("");
    try {
        const scope = dataAt(data, scopePath);
        if (scope === undefined) throw new Error(`Missing template scope: ${scopePath}`);
        const path = bindingPath(c.value, scopePath);
        const value = evaluate(c.value, data, scope);
        const label = c.label === undefined ? "" : textValue(c.label, data, scope);
        const error = validation(c, data, scope);
        const disabled = !interactive;
        const common = { name: c.id, disabled,
            "aria-label": label || c.id, "aria-invalid": !!(error || invalid),
            onInvalid: (event: React.InvalidEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setInvalid(event.currentTarget.validationMessage),
            ref: (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => { element?.setCustomValidity(error); } };
        const change = (next: A2UIValue) => { if (!disabled) { setInvalid(""); write(path, next); } };
        let control;
        if (c.component === "TextField") {
            if (typeof value !== "string") throw new Error("TextField value must bind text.");
            const variant = c.variant ?? "shortText";
            if (!["shortText", "longText", "number", "obscured"].includes(String(variant))) throw new Error("Invalid TextField variant.");
            const attrs = { ...common, value, placeholder: textValue(c.placeholder ?? "", data, scope),
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(event.currentTarget.value) };
            control = variant === "longText" ? <textarea {...attrs} rows={3} /> : <input {...attrs}
                step={variant === "number" ? "any" : undefined} type={variant === "obscured" ? "password" : variant === "number" ? "number" : "text"} />;
        } else if (c.component === "CheckBox") {
            if (typeof value !== "boolean") throw new Error("CheckBox value must bind a boolean.");
            control = <input {...common} type="checkbox" checked={value} onChange={event => change(event.currentTarget.checked)} />;
        } else if (c.component === "ChoicePicker") {
            if (!Array.isArray(value) || !value.every(item => typeof item === "string") || !Array.isArray(c.options)) throw new Error("ChoicePicker needs string values and options.");
            const multiple = c.variant === "multipleSelection";
            if (c.variant !== undefined && !["multipleSelection", "mutuallyExclusive"].includes(String(c.variant))) throw new Error("Invalid ChoicePicker variant.");
            const options = (c.options as readonly A2UIValue[]).map(option => {
                if (!option || typeof option !== "object" || !("value" in option) || typeof option.value !== "string" || !("label" in option)) throw new Error("Invalid choice option.");
                return { value: option.value, label: textValue(option.label, data, scope) };
            });
            if ((!multiple && value.length > 1) || value.some(item => !options.some(option => option.value === item))) throw new Error("Invalid selected choice.");
            control = <select {...common} multiple={multiple} value={multiple ? value as string[] : value[0] as string ?? ""}
                onChange={event => change(Array.from(event.currentTarget.selectedOptions, option => option.value).filter(Boolean))}>
                {!multiple && <option value="">Select…</option>}
                {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>;
        } else {
            if (typeof value !== "number" || typeof c.max !== "number" || typeof (c.min ?? 0) !== "number") throw new Error("Slider needs numeric value, min and max.");
            const min = Number(c.min ?? 0);
            if (c.max <= min || value < min || value > c.max || (c.steps !== undefined && (typeof c.steps !== "number" || !Number.isInteger(c.steps) || c.steps < 1))) throw new Error("Invalid slider range.");
            control = <input {...common} type="range" min={min} max={c.max} step={typeof c.steps === "number" ? (c.max - min) / c.steps : "any"}
                value={value} onChange={event => change(event.currentTarget.valueAsNumber)} />;
        }
        return <label className={`okf-a2ui-field nodrag nopan nowheel${c.component === "CheckBox" ? " okf-a2ui-toggle" : ""}`}>
            <span>{label}</span>{control}{(error || invalid) && <span role="alert">{error || invalid}</span>}
        </label>;
    } catch (error) { return <A2UIError error={error} invalidControl />; }
}
