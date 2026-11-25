const priceFormatter = new Intl.NumberFormat('ru-RU', {
	style: 'currency',
	currency: 'RUB',
	maximumFractionDigits: 0,
})

export default function ProductCard({ id, name, category, price, image, quantity, onAdd }) {
	return (
		<article className="product-card" aria-labelledby={`product-${id}`}>
			<div className={`product-photo product-photo--${id}`}>
				<img src={`${import.meta.env.BASE_URL}products/${image}.webp`} alt={name} width="760" height="600" />
			</div>

			<div className="product-details">
				<p className="product-category">{category}</p>
				<h3 id={`product-${id}`}>{name}</h3>
				<p className="product-price">{priceFormatter.format(price)}</p>

				<div className="product-actions">
					<button type="button" onClick={onAdd} aria-label={`Добавить в корзину: ${name}`}>
						<span aria-hidden="true">+</span> Добавить в корзину
					</button>
					<output aria-label={`В корзине: ${name}`}>{quantity}</output>
				</div>
			</div>
		</article>
	)
}
