import logo from "../../../assets/logo/logo.png";
import s from "./logo.module.css";
import {Picture} from "../../ui/picture/picture";

export default function Logo({withDescription = true}) {
		return (
				<a href="/" className={s.logo}>
						<Picture className={s.image} image={logo} sizes="65px" alt="ErikNar"/>
						{withDescription && (
								<span className={s.description}>
										<span>ErikNar</span>
										<span>дизайнерское тепло</span>
								</span>
						)}
				</a>
		);
}
