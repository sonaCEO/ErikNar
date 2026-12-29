import {dropEmpty, textProblem, ValidationError} from "../form-errors.js";

export function employeeDraft(mode) {
		return {
				name: "",
				login: "",
				password: "",
				role: mode === "create" ? "manager" : "",
				is_active: "",
				telegram_action: mode === "create" ? "set" : "keep",
				telegram_user_id: "",
		};
}

function telegramProblem(value, required) {
		const text = value.trim();
		if (!text) return required ? "Укажите Telegram ID или выберите «Отвязать»." : null;
		if (!/^\d+$/.test(text) || !Number(text) || !Number.isSafeInteger(Number(text))) return "Telegram ID — это положительное число, например 123456789.";
		return null;
}

function passwordProblem(password, required) {
		if (!password) return required ? "Заполните поле." : null;
		return password.length < 12 || password.length > 128 ? `Пароль должен содержать от 12 до 128 символов, сейчас ${password.length}.` : null;
}

// Same limits as CreateEmployeeCommand / UpdateEmployeeCommand in the API.
export function employeeProblems(draft, mode) {
		const creating = mode === "create";
		return dropEmpty({
				name: textProblem(draft.name, {max: 120, required: creating}),
				login: creating ? textProblem(draft.login, {max: 120}) : null,
				password: passwordProblem(draft.password, creating),
				telegram_user_id: draft.telegram_action === "set" ? telegramProblem(draft.telegram_user_id, !creating) : null,
		});
}

export function employeePayload(draft, mode) {
		const problems = employeeProblems(draft, mode);
		if (Object.keys(problems).length) throw new ValidationError("Проверьте выделенные поля.", problems);
		const body = {};
		if (mode === "create" || draft.name.trim()) body.name = draft.name.trim();
		if (mode === "create") body.login = draft.login.trim();
		if (mode === "create" || draft.password) body.password = draft.password;
		if (draft.role) body.role = draft.role;
		if (mode === "edit" && draft.is_active !== "") body.is_active = draft.is_active === "true";
		if (draft.telegram_action === "clear") body.telegram_user_id = null;
		else if (draft.telegram_action === "set" && draft.telegram_user_id.trim()) body.telegram_user_id = Number(draft.telegram_user_id.trim());
		if (!Object.keys(body).length) throw new Error("Укажите хотя бы одно изменение.");
		return body;
}
