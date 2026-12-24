import {priceKey, sizeKey} from "./price-grid.js";

export function panelNeedsSync(group, rows, panels) {
		const variants = rows.filter((row) => row.is_active !== false && row.body_color_id === group.colorId);
		if (!variants.length) return true;
		const original = panels.find((panel) => panel.id === variants[0].panel_color_id)?.name;
		if (group.panelName?.trim() === original?.trim()) return false;
		if (new Set(variants.map((row) => row.panel_color_id)).size > 1) {
				throw new Error(`У корпуса «${group.name}» несколько цветов панели. Эта форма не поддерживает их массовую замену.`);
		}
		return true;
}

export function validatePriceEdits(rows, edits) {
		const prices = new Map();
		for (const row of rows.filter((item) => item.is_active !== false)) {
				const key = priceKey(sizeKey(row.width_mm, row.height_mm), row.control_type_id, row.body_color_id);
				if (!Object.hasOwn(edits, key)) continue;
				if (prices.has(key) && prices.get(key) !== row.price_minor) {
						throw new Error("У разных панелей разные цены. Эта форма не поддерживает их массовую замену.");
				}
				prices.set(key, row.price_minor);
		}
}
