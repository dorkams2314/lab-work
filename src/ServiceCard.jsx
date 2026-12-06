import { formatPrice } from './shop.js'

export default function ServiceCard({ id, name, category, description, durationMinutes, price, image, quantity, onAdd }) {
	return (
		<article className="product-card" aria-labelledby={`product-${id}`}>
			<div className="product-photo">
				<img src={`${import.meta.env.BASE_URL}services/${image}.webp`} alt="" width="800" height="600" loading="lazy" />
			</div>

			<div className="product-details">
				<p className="product-category">{category}</p>
				<h3 id={`product-${id}`}>{name}</h3>
				<p className="service-description">{description}</p>
				<div className="service-meta">
					<p className="product-price">{formatPrice(price)}</p>
					<p className="service-duration">{durationMinutes} мин.</p>
				</div>

				<div className="product-actions">
					<button type="button" onClick={onAdd} aria-label={`Добавить в корзину: ${name}`}>
						<span aria-hidden="true">+</span> В корзину
					</button>
					<output aria-label={`В корзине: ${name}`}>{quantity}</output>
				</div>
			</div>
		</article>
	)
}
