import {dropEmpty, integerProblem, textProblem, ValidationError} from "../form-errors.js";

export const AVAILABILITY_LABELS = {
		in_stock: "В наличии",
		made_to_order: "Под заказ",
		out_of_stock: "Нет в наличии",
		hidden: "Скрыт",
};

export const MAX_INTEGER = 2147483647;
export const MAX_ORDER_POSITION = MAX_INTEGER + 1;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export function integer(value, label, min = 0, max = MAX_INTEGER) {
		const number = Number(value);
		if (String(value).trim() === "" || !Number.isSafeInteger(number) || number < min || number > max) {
				throw new Error(`${label}: укажите целое число от ${min} до ${max}.`);
		}
		return number;
}

export function orderToPosition(order) {
		return order + 1;
}

export function positionToOrder(position) {
		return integer(position, "Порядок", 1, MAX_ORDER_POSITION) - 1;
}

export function priceToMinor(value) {
		const text = String(value).trim().replace(",", ".");
		if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error("Укажите цену без знака минус, не более двух знаков после запятой.");
		const [whole, fraction = ""] = text.split(".");
		const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
		if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Цена слишком велика.");
		return Number(amount);
}

export function minorToPrice(value) {
		return `${Math.trunc(value / 100)}.${String(value % 100).padStart(2, "0")}`;
}

export const CATEGORY_EXAMPLE = "Электрические полотенцесушители";

export function productDraft(product) {
		return {
				name: product?.name ?? "", model_code: product?.model_code ?? "",
				category: product?.category ?? "", short_description: product?.short_description ?? "",
				description: product?.description ?? "", heater_type: product?.heater_type ?? "",
				max_temperature: product?.max_temperature ?? 60, warranty_months: product?.warranty_months ?? 24,
				power_watts: product?.power_watts ?? "", material: product?.material ?? "", mount_type: product?.mount_type ?? "",
		};
}

const TEXT_FIELDS = {
		name: {label: "Название", max: 200},
		model_code: {label: "Код модели", max: 80},
		category: {label: "Категория", max: 80},
		short_description: {label: "Краткое описание", max: 500},
		description: {label: "Полное описание"},
		heater_type: {label: "Тип нагревателя", max: 120},
		material: {label: "Материал", max: 200, required: false},
		mount_type: {label: "Тип установки", max: 80, required: false},
};

const NUMBER_FIELDS = {
		max_temperature: {label: "Максимальная температура", min: 1, max: MAX_INTEGER},
		warranty_months: {label: "Гарантия", min: 0, max: MAX_INTEGER},
		power_watts: {label: "Мощность", min: 1, max: 100000, required: false},
};

// Same limits as CreateProductCommand / UpdateProductCommand in the API.
export function productProblems(draft) {
		const problems = {};
		for (const [name, rule] of Object.entries(TEXT_FIELDS)) problems[name] = textProblem(draft[name], rule);
		for (const [name, rule] of Object.entries(NUMBER_FIELDS)) problems[name] = integerProblem(draft[name], rule);
		return dropEmpty(problems);
}

export function productPayload(draft) {
		const problems = productProblems(draft);
		const invalid = Object.keys(problems);
		if (invalid.length) {
				const labels = invalid.map((name) => (TEXT_FIELDS[name] ?? NUMBER_FIELDS[name]).label);
				throw new ValidationError(`Проверьте поля: ${labels.join(", ")}.`, problems);
		}
		const body = {...draft};
		for (const name of Object.keys(TEXT_FIELDS)) body[name] = String(body[name] ?? "").trim();
		for (const name of Object.keys(NUMBER_FIELDS)) {
				const value = String(body[name] ?? "").trim();
				body[name] = value ? Number(value) : null;
		}
		delete body.sort_order;
		return body;
}

export function validateImage(file) {
		if (!file || file.size === 0) throw new Error("Выберите непустой файл изображения.");
		if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Поддерживаются только JPG, PNG и WebP.");
		if (file.size > MAX_IMAGE_BYTES) throw new Error("Изображение не должно превышать 10 МиБ.");
}

export function sameMediaScope(a, b) {
		return a.product_id === b.product_id && a.variant_id === b.variant_id && a.body_color_id === b.body_color_id;
}
