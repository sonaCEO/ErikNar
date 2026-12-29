import {useState} from "react";
import {useNavigate} from "react-router";
import {Trash2} from "lucide-react";
import {Button} from "../../../components/ui/button/button";
import {DeleteProductDialog} from "./delete-product-dialog";
import s from "../admin.module.css";

export function ProductActions({product}) {
		const navigate = useNavigate();
		const [deleting, setDeleting] = useState(false);

		return (
				<>
						<div className={s.actions}>
								<Button size="compact" variant="soft" className={s.danger} onClick={() => setDeleting(true)}>
										<Trash2 size={15} /> Удалить
								</Button>
						</div>
						{deleting && (
								<DeleteProductDialog
										product={product}
										onClose={() => setDeleting(false)}
										onDeleted={() => navigate("/admin/products")}
								/>
						)}
				</>
		);
}
