import Lightbox from "yet-another-react-lightbox";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import Counter from "yet-another-react-lightbox/plugins/counter";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/counter.css";

export default function PhotoLightbox({items, index, onIndexChange, onClose}) {
		return (
				<Lightbox
						open
						index={index}
						close={onClose}
						slides={items.map((item) => ({src: item.url, alt: item.alt_text || ""}))}
						plugins={[Zoom, Counter]}
						on={{view: ({index: next}) => onIndexChange?.(next)}}
						carousel={{finite: true}}
						controller={{closeOnBackdropClick: true}}
						zoom={{maxZoomPixelRatio: 3, scrollToZoom: true}}
						labels={{
								Previous: "Предыдущее фото",
								Next: "Следующее фото",
								Close: "Закрыть",
								"Zoom in": "Приблизить",
								"Zoom out": "Отдалить",
								Lightbox: "Просмотр фото",
						}}
						styles={{root: {"--yarl__color_backdrop": "rgba(17, 17, 16, 0.94)"}}}
				/>
		);
}
