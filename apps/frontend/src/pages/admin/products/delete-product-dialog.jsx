import {toast} from "sonner";
import {deleteProduct} from "../../../api/admin/catalog";
import {useCatalogMutation} from "../../../hooks/queries/use-admin-catalog";
import {ConfirmDialog} from "../admin-ui";

export function DeleteProductDialog({product, onClose, onDeleted}) {
		const remove = useCatalogMutation(() => deleteProduct(product.id), {kind: "product", product, deletes: true});

		return (
				<ConfirmDialog
						title="Удалить товар?"
						confirmLabel="Удалить"
						pending={remove.isPending}
						error={remove.error}
						onClose={onClose}
						onConfirm={() => remove.mutate(undefined, {
								onSuccess: () => {
										toast.success("Товар удалён");
										onDeleted();
								},
						})}
				>
						«{product.name}» будет удалён навсегда вместе с комплектациями и фото. Заявки по нему останутся.
				</ConfirmDialog>
		);
}
