import {test} from "node:test";
import assert from "node:assert/strict";
import {panelNeedsSync, validatePriceEdits} from "../src/pages/admin/products/save-safety.js";

const panels = [{id: "p1", name: "Белая"}, {id: "p2", name: "Чёрная"}];
const rows = panels.map((panel, index) => ({
		body_color_id: "body", panel_color_id: panel.id, is_active: true,
		width_mm: 400, height_mm: 800, control_type_id: "control", price_minor: 10000 + index * 1000,
}));
const group = {key: "body", colorId: "body", name: "Корпус", panelName: "Белая"};

test("unchanged multi-panel body requires no destructive synchronization", () => {
		assert.equal(panelNeedsSync(group, rows, panels), false);
		assert.equal(panelNeedsSync({...group, panelName: "Чёрная"}, [...rows].reverse(), panels), false);
});
test("ambiguous panel replacement is rejected, single-panel replacement is allowed", () => {
		assert.throws(() => panelNeedsSync({...group, panelName: "Чёрная"}, rows, panels), /несколько цветов/);
		assert.equal(panelNeedsSync({...group, panelName: "Чёрная"}, rows.slice(0, 1), panels), true);
		assert.equal(panelNeedsSync({...group, colorId: undefined}, rows, panels), true);
});
test("untouched prices are preserved and ambiguous edits rejected", () => {
		assert.doesNotThrow(() => validatePriceEdits(rows, {}));
		assert.throws(() => validatePriceEdits(rows, {"400x800|control|body": "100"}), /разные цены/);
		assert.doesNotThrow(() => validatePriceEdits(rows.map((row) => ({...row, price_minor: 10000})), {"400x800|control|body": "100"}));
});
