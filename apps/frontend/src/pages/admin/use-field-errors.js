import {useState} from "react";

// Shows a field's error once the field was left or the form was submitted, then keeps it up to date.
export function useFieldErrors(problems) {
		const [submitted, setSubmitted] = useState(false);
		const [touched, setTouched] = useState({});
		const [server, setServer] = useState({});
		const errors = {
				...Object.fromEntries(Object.entries(problems).filter(([name]) => submitted || touched[name])),
				...server,
		};

		return {
				errors,
				submitted,
				touch: (name) => setTouched((current) => ({...current, [name]: true})),
				edit: (name) => setServer((current) => {
						if (!current[name]) return current;
						const next = {...current};
						delete next[name];
						return next;
				}),
				reveal: (fields = {}) => {
						setSubmitted(true);
						setServer(fields);
				},
				reset: () => {
						setSubmitted(false);
						setTouched({});
						setServer({});
				},
		};
}
