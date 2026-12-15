const MODERN_FORMATS = ["avif", "webp"];

export function Picture({image, sizes = "100vw", alt = "", ...imgProps}) {
		if (!image || typeof image === "string") return <img src={image} alt={alt} {...imgProps} />;

		const {sources, img} = image;
		const fallback = Object.keys(sources).find((format) => !MODERN_FORMATS.includes(format));

		return (
				<picture style={{display: "contents"}}>
						{MODERN_FORMATS.filter((format) => sources[format]).map((format) => (
								<source key={format} type={`image/${format}`} srcSet={sources[format]} sizes={sizes} />
						))}
						<img
								src={img.src}
								srcSet={fallback ? sources[fallback] : undefined}
								sizes={sizes}
								width={img.w}
								height={img.h}
								alt={alt}
								{...imgProps}
						/>
				</picture>
		);
}
