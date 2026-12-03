import {priceToMinor} from "./product-form.js";

export function sizeKey(width, height) {
		return `${width}x${height}`;
}

export function priceKey(size, control, color) {
		return `${size}|${control}|${color}`;
}

export function parsePrice(value) {
		let text = String(value ?? "").replace(/[\s\u00a0\u202f]/g, "").replace(/(\u20bd|руб\.?|р\.?)$/i, "");

		if (!text) return null;

		if (/^\d{1,3}(,\d{3})+$/.test(text)) text = text.replace(/,/g, "");
		try {
				return priceToMinor(text);
		} catch {
				return null;
		}
}

export function formatPrice(minor) {
		const whole = String(Math.trunc(minor / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
		const kopecks = minor % 100;
		return kopecks ? `${whole},${String(kopecks).padStart(2, "0")}` : whole;
}

function numeric(cell) {
		return cell !== "" && parsePrice(cell) !== null;
}

export function parseGrid(text) {
		const lines = String(text).replace(/\r/g, "").split("\n");
		while (lines.length && lines.at(-1).trim() === "") lines.pop();

		let grid = lines.map((line) => line.split("\t").map((cell) => cell.trim()));
		if (grid.length > 1 && grid[0].some((cell) => cell !== "") && !grid[0].some(numeric)) grid = grid.slice(1);

		if (
				grid.length
				&& grid.some((row) => row.length > 1)
				&& grid.some((row) => row[0] !== "")
				&& grid.every((row) => !numeric(row[0]))
		) {
				grid = grid.map((row) => row.slice(1));
		}

		return grid;
}

export function samePrice(a, b) {
		const left = a == null || a === "" ? "" : parsePrice(a) ?? `!${a}`;
		const right = b == null || b === "" ? "" : parsePrice(b) ?? `!${b}`;
		return left === right;
}

export function readPrices(keys, values) {
		const result = new Map();
		let empty = 0;
		let invalid = 0;

		for (const key of keys) {
				const value = String(values[key] ?? "").trim();

				if (!value) {
						empty += 1;
						continue;
				}

				const minor = parsePrice(value);

				if (minor === null) invalid += 1;
				else result.set(key, minor);
		}
		if (invalid) throw new Error(`Некорректные цены: ${invalid}.`);

		if (empty) throw new Error(`Не заполнены цены: ${empty}.`);
		return result;
}