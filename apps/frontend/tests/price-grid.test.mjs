import {test} from "node:test";
import assert from "node:assert/strict";
import {formatPrice, parseGrid, parsePrice, readPrices, samePrice} from "../src/pages/admin/products/price-grid.js";
import {buildOffer} from "../src/pages/admin/products/product-offer.js";

test("parsePrice understands typed and pasted prices", () => {
		for (const [input, expected] of [
				["12600", 1260000], ["12 600", 1260000], ["12 600 ₽", 1260000], ["12,600", 1260000],
				["12600,5", 1260050], ["14 600 руб.", 1460000], ["0", 0],
		]) assert.equal(parsePrice(input), expected, input);
		for (const input of ["", "  ", "abc", "-5", "800×400", "1.2.3"]) assert.equal(parsePrice(input), null, input);
});

test("formatPrice groups thousands and keeps kopecks only when present", () => {
		assert.equal(formatPrice(1260000), "12 600");
		assert.equal(formatPrice(1260050), "12 600,50");
		assert.equal(parsePrice(formatPrice(1260050)), 1260050);
});

test("parseGrid drops the colour header and size column of a copied price list", () => {
		const text = "Размер\tЧерный матовый\tГрафит\n800×400\t12600\t14600\n800×500\t13000\t15000\n";
		assert.deepEqual(parseGrid(text), [["12600", "14600"], ["13000", "15000"]]);
		assert.deepEqual(parseGrid("12600\t14600\r\n13000\t15000"), [["12600", "14600"], ["13000", "15000"]]);
		assert.deepEqual(parseGrid("12600\n13000\n"), [["12600"], ["13000"]]);
});

test("samePrice ignores formatting differences", () => {
		assert.ok(samePrice("12600", "12 600"));
		assert.ok(!samePrice("12600", "12 700"));
		assert.ok(samePrice("", undefined));
		assert.ok(!samePrice("abc", "12 600"));
});

test("readPrices reports empty and invalid cells", () => {
		assert.deepEqual([...readPrices(["a", "b"], {a: "1 000", b: "2000"})], [["a", 100000], ["b", 200000]]);
		assert.throws(() => readPrices(["a", "b"], {a: "1000"}), /Не заполнены цены: 1/);
		assert.throws(() => readPrices(["a"], {a: "x"}), /Некорректные цены/);
});

test("buildOffer gives every combination its own price", () => {
		const variants = buildOffer({
				modelCode: "A",
				sizes: [{width: 400, height: 800}, {width: 500, height: 800}],
				bodies: [{key: "black", name: "Чёрный", hex: "#000000", panelName: "Чёрная"}, {key: "gold", name: "Золото", hex: "#c9a14a", panelName: "Чёрная"}],
				controls: ["Электронное"],
				priceFor: ({size, body}) => (body.key === "black" ? 12600 : 14600) * 100 + size.width,
		});
		assert.deepEqual(variants.map((item) => item.price_minor), [1260400, 1460400, 1260500, 1460500]);
});
