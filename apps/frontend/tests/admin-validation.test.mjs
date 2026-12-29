import {test} from "node:test";
import assert from "node:assert/strict";
import {MutationObserver, QueryClient, QueryObserver} from "@tanstack/react-query";
import {serverFieldErrors, ValidationError} from "../src/pages/admin/form-errors.js";
import {employeeDraft, employeePayload, employeeProblems} from "../src/pages/admin/users/employee-form.js";
import {productDraft, productPayload, productProblems} from "../src/pages/admin/products/product-form.js";
import {findOption} from "../src/pages/admin/products/product-offer.js";
import {
		assertOffer,
		colorProblems,
		controlProblem,
		modelCodeConflict,
		optionNameProblem,
		sizeProblems,
} from "../src/pages/admin/products/product-validation.js";
import {catalogMutationOptions} from "../src/hooks/queries/cache-policy.js";
import {queryKeys} from "../src/hooks/queries/query-keys.js";

const filled = {...productDraft(), name: "M", model_code: "A", category: "C", short_description: "S", description: "D", heater_type: "H"};
const color = (patch) => ({key: "a", name: "Чёрный", panelName: "Белая", photos: [], ...patch});

test("product problems name every invalid field and follow the API limits", () => {
		assert.deepEqual(productProblems(filled), {});
		assert.deepEqual(Object.keys(productProblems(productDraft())).sort(), ["category", "description", "heater_type", "model_code", "name", "short_description"]);
		for (const [name, max] of [["name", 200], ["model_code", 80], ["category", 80], ["short_description", 500], ["heater_type", 120], ["material", 200], ["mount_type", 80]]) {
				assert.deepEqual(productProblems({...filled, [name]: "x".repeat(max)}), {});
				assert.ok(productProblems({...filled, [name]: "x".repeat(max + 1)})[name], name);
		}
		for (const patch of [{max_temperature: "0"}, {warranty_months: "-1"}, {power_watts: "100001"}, {max_temperature: "1.5"}]) {
				assert.deepEqual(Object.keys(productProblems({...filled, ...patch})), Object.keys(patch));
		}
		assert.throws(() => productPayload({...filled, name: " "}), (error) => error instanceof ValidationError && Boolean(error.fields.name) && /Название/.test(error.message));
});

test("option names must produce a slug that fits the catalog column", () => {
		assert.equal(optionNameProblem("Чёрный матовый", "empty"), null);
		assert.equal(optionNameProblem("  ", "empty"), "empty");
		assert.match(optionNameProblem("★", "empty"), /буквы или цифры/);
		assert.match(optionNameProblem("щ".repeat(40), "empty"), /длинное/);
});

test("duplicate colours, controls and sizes are caught before saving", () => {
		assert.deepEqual(colorProblems([color(), color({key: "b", name: " чёрный "})]), {b: {name: "Такой цвет уже добавлен."}});
		assert.deepEqual(Object.keys(colorProblems([color({name: "", panelName: ""})]).a), ["name", "panelName"]);
		assert.deepEqual(colorProblems([color({name: "", panelName: ""})], {skipBlank: true}), {});
		assert.match(controlProblem("кнопочное", ["Кнопочное"]), /уже есть/);
		assert.match(sizeProblems("400", "800", [{width: 400, height: 800}]).message, /уже есть/);
		assert.ok(sizeProblems("", "800", []).width);
		assert.equal(sizeProblems("500", "800", [{width: 400, height: 800}]), null);
});

test("an incomplete offer reports all of its problems together", () => {
		assert.throws(() => assertOffer({sizes: [], bodies: [color({name: ""})], controls: [], prices: {}}), /управления.*цвета.*размер/s);
		const offer = {sizes: [{width: 400, height: 800}], bodies: [color()], controls: ["Кнопочное"]};
		assert.throws(() => assertOffer({...offer, prices: {}}), /Не заполнены цены: 1/);
		assert.doesNotThrow(() => assertOffer({...offer, prices: {"400x800|Кнопочное|a": "100"}}));
});

test("model code conflicts mention the owner and ignore the product itself", () => {
		const products = [{id: "1", name: "Лесенка", model_code: "EN-600"}];
		assert.match(modelCodeConflict(products, "en 600"), /Лесенка/);
		assert.equal(modelCodeConflict(products, "EN-600", "1"), null);
		assert.equal(modelCodeConflict(products, "EN-601"), null);
});

test("existing options are found by name or by slug", () => {
		const list = [{id: "1", name: "Чёрный матовый", slug: "black-matt"}, {id: "2", name: "Graphite", slug: "grafit"}];
		assert.equal(findOption(list, " чёрный матовый ").id, "1");
		assert.equal(findOption(list, "Графит").id, "2");
		assert.equal(findOption(list, "Хром"), undefined);
});

test("server validation errors are translated and attached to fields", () => {
		assert.deepEqual(serverFieldErrors({code: "validation_error", details: {errors: [
				{type: "string_too_long", loc: ["body", "name"], ctx: {max_length: 200}},
				{type: "greater_than", loc: ["body", "max_temperature"], ctx: {gt: 0}},
				{type: "missing", loc: ["body", "variants", 0, "sku"]},
		]}}), {name: "Не больше 200 символов.", max_temperature: "Число больше 0."});
		assert.deepEqual(serverFieldErrors({code: "catalog_conflict"}), {});
});

test("employee problems are reported per field", () => {
		assert.deepEqual(Object.keys(employeeProblems(employeeDraft("create"), "create")), ["name", "login", "password"]);
		assert.deepEqual(employeeProblems(employeeDraft("edit"), "edit"), {});
		for (const telegram_user_id of ["", "-5", "0", "12a"]) {
				assert.ok(employeeProblems({...employeeDraft("edit"), telegram_action: "set", telegram_user_id}, "edit").telegram_user_id, telegram_user_id);
		}
		assert.throws(() => employeePayload(employeeDraft("create"), "create"), ValidationError);
});

for (const [name, error, refetches] of [["deleting", null, 0], ["a failed delete", Object.assign(new Error("offline"), {code: "network_error"}), 1]]) {
		test(`${name} refetches the open product ${refetches} times`, async (t) => {
				const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity}}});
				t.after(() => client.clear());
				const product = {id: "p", slug: "p"};
				client.setQueryData(queryKeys.adminProduct("p"), product);
				let calls = 0;
				t.after(new QueryObserver(client, {queryKey: queryKeys.adminProduct("p"), queryFn: async () => { calls += 1; return product; }}).subscribe(() => {}));
				const remove = new MutationObserver(client, {
						mutationFn: async () => { if (error) throw error; return null; },
						...catalogMutationOptions(client, {kind: "product", product, deletes: true}),
				});
				await remove.mutate(undefined).catch(() => {});
				assert.equal(calls, refetches);
		});
}
