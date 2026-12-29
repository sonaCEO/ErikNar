// Validation shared by the admin forms. `fields` maps a field name to the text shown under it.
export class ValidationError extends Error {
		constructor(message, fields = {}) {
				super(message);
				this.name = "ValidationError";
				this.fields = fields;
		}
}

export const REQUIRED = "Заполните поле.";

export function textProblem(value, {max, required = true} = {}) {
		const text = String(value ?? "").trim();
		if (!text) return required ? REQUIRED : null;
		if (max && text.length > max) return `Не больше ${max} символов, сейчас ${text.length}.`;
		return null;
}

export function integerProblem(value, {min, max, required = true}) {
		const text = String(value ?? "").trim();
		if (!text) return required ? REQUIRED : null;
		const number = Number(text);
		if (!Number.isInteger(number)) return "Введите целое число.";
		if (number < min) return `Число не меньше ${min}.`;
		if (number > max) return `Число не больше ${max}.`;
		return null;
}

export function dropEmpty(fields) {
		return Object.fromEntries(Object.entries(fields).filter(([, problem]) => problem));
}

export function mergeErrors(errors) {
		if (errors.length === 1) return errors[0];
		return new ValidationError(
				errors.map((error) => error.message).join(" "),
				Object.assign({}, ...errors.map((error) => error.fields)),
		);
}

function describe({type, ctx = {}}) {
		if (type === "missing" || type === "string_too_short") return ctx.min_length > 1 ? `Не меньше ${ctx.min_length} символов.` : REQUIRED;
		if (type === "string_too_long") return `Не больше ${ctx.max_length} символов.`;
		if (type === "greater_than") return `Число больше ${ctx.gt}.`;
		if (type === "greater_than_equal") return `Число не меньше ${ctx.ge}.`;
		if (type === "less_than_equal") return `Число не больше ${ctx.le}.`;
		if (String(type).startsWith("int_")) return "Введите целое число.";
		return "Проверьте значение.";
}

// 422 answers carry FastAPI's own (English) messages, so they are reworded by error type.
export function serverFieldErrors(error) {
		if (error?.code !== "validation_error" || !Array.isArray(error.details?.errors)) return {};
		const fields = {};
		for (const item of error.details.errors) {
				if (item.loc?.length === 2 && item.loc[0] === "body") fields[item.loc[1]] ??= describe(item);
		}
		return fields;
}

export function focusInvalid(form) {
		// Wait until React has rendered the errors and re-enabled the fieldset.
		setTimeout(() => {
				const input = form?.querySelector('[aria-invalid="true"]');
				if (!input) return;
				input.scrollIntoView({block: "center"});
				input.focus({preventScroll: true});
		}, 0);
}
