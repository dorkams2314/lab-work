import { Link } from 'react-router'
import { formatPrice } from './shop.js'

export default function ServiceCard({ slug, name, category, description, durationMinutes, price, image, quantity, pending, disabled, detail, onAdd }) {
	return (
		<article className="product-card" aria-labelledby={`product-${slug}`}>
			<div className="product-photo">
				<img src={`${import.meta.env.BASE_URL}services/${image}.webp`} alt="" width="800" height="600" loading="lazy" />
			</div>

			<div className="product-details">
				<p className="product-category">{category}</p>
				<h3 id={`product-${slug}`}>{detail ? name : <Link to={`/services/${slug}`}>{name}</Link>}</h3>
				<p className="service-description">{description}</p>
				<div className="service-meta">
					<p className="product-price">{formatPrice(price)}</p>
					<p className="service-duration">{durationMinutes} мин.</p>
				</div>

				<div className="product-actions">
					<button type="button" onClick={onAdd} disabled={disabled || pending} aria-label={`Добавить в корзину: ${name}`}>
						<span aria-hidden="true">+</span> {pending ? 'Обновляем…' : 'В корзину'}
					</button>
					<output aria-label={`В корзине: ${name}`}>{quantity}</output>
				</div>
				{!detail && <Link className="reviews-link" to={`/services/${slug}`}>Отзывы и детали ↗</Link>}
			</div>
		</article>
	)
}
