import clsx from "clsx";
import {Text} from "../typography/text/text";
import s from "./input.module.css";

export function Input({
		label,
		id,
		className,
		inputClassName,
		compact = false,
		error,
		...props
}) {
		return (
				<label className={clsx(s.field, compact && s.compact, className)} htmlFor={id}>
						{label && (
								<Text as="span" variant="label">
										{label}
								</Text>
						)}
						<input
								id={id}
								className={clsx(s.input, inputClassName)}
								aria-invalid={error ? true : undefined}
								{...props}
						/>
						{typeof error === "string" && <span className={s.error}>{error}</span>}
				</label>
		);
}
