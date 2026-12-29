import {dropEmpty, integerProblem, textProblem, ValidationError} from "../form-errors.js";
import {parsePrice, priceKey, sizeKey} from "./price-grid.js";
import {slugBase} from "./product-offer.js";

const MAX_OPTION_NAME = 120;
const MAX_OPTION_SLUG = 80;
const MAX_INTEGER = 2147483647;

// Colours and controls are stored under a slug made from the name: it must exist and fit the column.
export function optionNameProblem(name, emptyMessage) {
		if (!String(name ?? "").trim()) return emptyMessage;
		const slug = slugBase(name);
		if (!slug) return "Название должно содержать буквы или цифры.";
		return textProblem(name, {max: MAX_OPTION_NAME}) ?? (slug.length > MAX_OPTION_SLUG ? "Слишком длинное название." : null);
}

export function sameOption(a, b) {
		return a.trim().toLowerCase() === b.trim().toLowerCase() || slugBase(a) === slugBase(b);
}

export function controlProblem(name, existing) {
		const problem = optionNameProblem(name, "Введите название управления.");
		if (problem) return problem;
		return existing.some((item) => sameOption(item, name)) ? "Такое управление уже есть." : null;
}

export function sizeProblems(width, height, sizes) {
		const problems = dropEmpty({
				width: integerProblem(width, {min: 1, max: MAX_INTEGER}),
				height: integerProblem(height, {min: 1, max: MAX_INTEGER}),
		});
		if (problems.width || problems.height) {
				const [name, problem] = problems.width ? ["Ширина", problems.width] : ["Высота", problems.height];
				return {...problems, message: `${name}: ${problem.charAt(0).toLowerCase()}${problem.slice(1)}`};
		}
		if (sizes.some((size) => size.width === Number(width) && size.height === Number(height))) {
				return {width: true, height: true, message: "Такой размер уже есть."};
		}
		return null;
}

function isBlank(group) {
		return !group.colorId && !group.name.trim() && !group.panelName?.trim() && !group.photos.some((photo) => photo.file);
}

export function colorProblems(groups, {skipBlank = false} = {}) {
		const result = {};
		groups.forEach((group, index) => {
				if (skipBlank && isBlank(group)) return;
				const problems = dropEmpty({
						name: optionNameProblem(group.name, "Укажите название цвета."),
						panelName: optionNameProblem(group.panelName, "Укажите цвет панели."),
				});
				if (!problems.name && groups.slice(0, index).some((other) => other.name.trim() && sameOption(other.name, group.name))) {
						problems.name = "Такой цвет уже добавлен.";
				}
				if (Object.keys(problems).length) result[group.key] = problems;
		});
		return result;
}

export function offerProblems({sizes, bodies, controls, prices}) {
		const cells = bodies.flatMap((body) => sizes.flatMap((size) => controls.map((control) => (
				prices[priceKey(sizeKey(size.width, size.height), control, body.key)]
		))));
		const empty = cells.filter((value) => !String(value ?? "").trim()).length;
		const invalid = cells.filter((value) => String(value ?? "").trim() && parsePrice(value) === null).length;
		const colors = colorProblems(bodies);
		return {
				controls: controls.length ? null : "Выберите хотя бы один тип управления.",
				colors,
				colorsMessage: bodies.length ? null : "Добавьте хотя бы один цвет корпуса.",
				sizes: sizes.length ? null : "Добавьте хотя бы один размер: укажите ширину и высоту и нажмите «Добавить размер».",
				prices: invalid ? `Некорректные цены: ${invalid}.` : empty ? `Не заполнены цены: ${empty}.` : null,
		};
}

export function assertOffer(offer) {
		const problems = offerProblems(offer);
		const messages = [
				problems.controls,
				problems.colorsMessage,
				Object.keys(problems.colors).length ? "Проверьте цвета корпуса и панели." : null,
				problems.sizes,
				problems.prices,
		].filter(Boolean);
		if (messages.length) throw new ValidationError(messages.join(" "));
}

// The code is unique in the database and is also the base of every SKU, so "EN 600" and "EN-600" clash too.
export function modelCodeConflict(products, code, ownId) {
		const taken = products.find((product) => product.id !== ownId && sameOption(product.model_code, code));
		if (!taken) return null;
		return `Код уже занят товаром «${taken.name}».`;
}
