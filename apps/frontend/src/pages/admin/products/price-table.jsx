import {Fragment, useRef, useState} from "react";
import {Plus, RotateCcw, Save, X} from "lucide-react";
import {toast} from "sonner";
import {Button} from "../../../components/ui/button/button";
import {formatPrice, parseGrid, parsePrice, priceKey, samePrice} from "./price-grid";
import p from "./products.module.css";

function bySize(a, b) {
		return a.height - b.height || a.width - b.width;
}

export function PriceTable({sizes, controls, colors, values, saved, onChange, onReset, onSave, saving = false, onAddSize, onRemoveSize}) {
		const tableRef = useRef(null);
		const [newWidth, setNewWidth] = useState("");
		const [newHeight, setNewHeight] = useState("");
		const [adding, setAdding] = useState(false);
		const trackChanges = Boolean(saved);
		const orderedSizes = [...sizes].sort(bySize);
		const rows = controls.flatMap((control) => orderedSizes.map((size) => ({control, size})));

		if (!colors.length) return <p className={p.priceEmpty}>Сначала добавьте цвет корпуса.</p>;
		if (!controls.length) return <p className={p.priceEmpty}>Сначала выберите управление.</p>;

		async function addSize() {
				const width = Number(newWidth);
				const height = Number(newHeight);
				if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
						toast.error("Укажите ширину и высоту в миллиметрах.");
						return;
				}

				if (sizes.some((size) => size.width === width && size.height === height)) {
						toast.error("Такой размер уже есть.");
						return;
				}

				setAdding(true);

				try {
						const ok = await onAddSize(width, height);
						if (ok === false) return;
						setNewWidth("");
						setNewHeight("");
				} catch (err) {
						toast.error(err.message);
				} finally {
						setAdding(false);
				}
		}

		function addOnEnter(event) {
				if (event.key !== "Enter") return;

				event.preventDefault();
				void addSize();
		}

		const keyAt = (row, color) => priceKey(row.size.key, row.control.key, color.key);
		const valueOf = (key) => values[key] ?? "";
		const cells = rows.flatMap((row) => colors.map((color) => keyAt(row, color)));
		const invalid = cells.filter((key) => valueOf(key).trim() !== "" && parsePrice(valueOf(key)) === null).length;
		const changed = trackChanges ? cells.filter((key) => !samePrice(valueOf(key), saved[key])).length : 0;

		function focusCell(r, c) {
				const input = tableRef.current?.querySelector(`[data-cell="${r}:${c}"]`);

				if (!input) return;

				input.focus();
				input.select();
		}

		function onKeyDown(event, r, c) {
				const input = event.currentTarget;
				const atStart = input.selectionStart === 0;
				const atEnd = input.selectionEnd === input.value.length;

				if (event.key === "ArrowDown" || (event.key === "Enter" && !event.shiftKey)) {
						event.preventDefault();
						focusCell(r + 1, c);
				} else if (event.key === "ArrowUp" || (event.key === "Enter" && event.shiftKey)) {
						event.preventDefault();
						focusCell(r - 1, c);
				} else if (event.key === "ArrowRight" && atEnd) {
						event.preventDefault();
						focusCell(r, c + 1);
				} else if (event.key === "ArrowLeft" && atStart) {
						event.preventDefault();
						focusCell(r, c - 1);
				}
		}

		function onPaste(event, r, c) {
				const text = event.clipboardData.getData("text/plain");

				if (!/[\t\n]/.test(text.trim())) return;

				event.preventDefault();
				const grid = parseGrid(text);
				const patch = {};
				let skipped = 0;
				grid.forEach((line, dr) => line.forEach((cell, dc) => {
						const row = rows[r + dr];
						const color = colors[c + dc];

						if (!row || !color) {
								if (cell !== "") skipped += 1;
								return;
						}

						const minor = parsePrice(cell);
						patch[keyAt(row, color)] = minor === null ? cell : formatPrice(minor);
				}));
				onChange(patch);
				toast.success(`Вставлено цен: ${Object.keys(patch).length}`);

				if (skipped) toast.warning(`Не поместилось в таблицу: ${skipped}`);
		}

		function onBlur(key) {
				const value = valueOf(key);
				const minor = parsePrice(value);

				if (minor !== null && formatPrice(minor) !== value) onChange({[key]: formatPrice(minor)});
		}

		return (
				<div className={p.priceBox}>
						{onSave && rows.length > 0 && (
								<div className={p.priceToolbar}>
										<div className={p.priceActions}>
												{changed > 0 && onReset && (
														<Button size="compact" variant="soft" disabled={saving} onClick={onReset}>
																<RotateCcw size={13} /> Отменить
														</Button>
												)}
												<Button size="compact" variant="ginger" isLoading={saving} disabled={!changed || invalid > 0} onClick={onSave}>
														<Save size={14} /> {changed ? `Сохранить цены (${changed})` : "Сохранить цены"}
												</Button>
										</div>
								</div>
						)}

						<div className={p.priceScroll}>
								<table ref={tableRef} className={p.priceGrid}>
										<thead>
												<tr>
														<th className={p.priceCorner}>Размер</th>
														{colors.map((color) => (
																<th key={color.key}>
																		<div className={p.priceColor}>
																				<span className={p.swatch} style={{background: color.hex}} />
																				<span className={p.priceColorName}>{color.name}</span>
																		</div>
																</th>
														))}
												</tr>
										</thead>
										<tbody>
												{controls.map((control, controlIndex) => (
														<Fragment key={control.key}>
																{controls.length > 1 && (
																		<tr className={p.priceGroup}>
																				<th colSpan={colors.length + 1}>{control.name}</th>
																		</tr>
																)}
																{orderedSizes.map((size, sizeIndex) => {
																		const r = controlIndex * orderedSizes.length + sizeIndex;
																		const row = rows[r];
																		return (
																				<tr key={size.key}>
																						<th className={p.priceSize}>
																								<div>
																										<div>
																												<strong>{size.width} × {size.height}</strong>
																										</div>
																										{onRemoveSize && (
																												<button
																														type="button"
																														className={p.priceRemove}
																														title="Удалить размер"
																														aria-label={`Удалить размер ${size.width} × ${size.height}`}
																														onClick={() => onRemoveSize(size)}
																												>
																														<X size={14} />
																												</button>
																										)}
																								</div>
																						</th>
																						{colors.map((color, c) => {
																								const key = keyAt(row, color);
																								const value = valueOf(key);
																								const bad = value.trim() !== "" && parsePrice(value) === null;
																								const dirty = trackChanges && !samePrice(value, saved[key]);
																								return (
																										<td key={color.key}>
																												<label className={p.priceField}>
																												<input
																														className={bad ? p.priceBad : dirty ? p.priceDirty : undefined}
																														data-cell={`${r}:${c}`}
																														inputMode="decimal"
																														autoComplete="off"
																														aria-label={`${control.name}, ${size.width} × ${size.height}, ${color.name}`}
																														title={dirty && saved[key] ? `Было: ${saved[key]} ₽` : undefined}
																														value={value}
																														onChange={(event) => onChange({[key]: event.target.value})}
																														onFocus={(event) => event.target.select()}
																														onBlur={() => onBlur(key)}
																														onKeyDown={(event) => onKeyDown(event, r, c)}
																														onPaste={(event) => onPaste(event, r, c)}
																												/>
																												<span>₽</span>
																												</label>
																										</td>
																								);
																						})}
																				</tr>
																		);
																})}
														</Fragment>
												))}
										</tbody>
										{onAddSize && (
												<tfoot>
														<tr className={p.priceAddRow}>
																<th colSpan={colors.length + 1}>
																		<div>
																				<input aria-label="Ширина, мм" inputMode="numeric" placeholder="Ширина" value={newWidth} onChange={(event) => setNewWidth(event.target.value)} onKeyDown={addOnEnter} />
																				<span>×</span>
																				<input aria-label="Высота, мм" inputMode="numeric" placeholder="Высота" value={newHeight} onChange={(event) => setNewHeight(event.target.value)} onKeyDown={addOnEnter} />
																				<span>мм</span>
																				<Button size="compact" variant="soft" isLoading={adding} onClick={addSize}>
																						<Plus size={14} /> Добавить размер
																				</Button>
																		</div>
																</th>
														</tr>
												</tfoot>
										)}
								</table>
						</div>

				</div>
		);
}
