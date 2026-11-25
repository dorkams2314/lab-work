import { Fragment, useEffect, useState } from 'react'
import ProductCard from './ProductCard.jsx'
import './App.css'

const products = [
	{
		id: 'walkman',
		name: 'Sony Sports Walkman',
		category: 'Кассетный плеер',
		price: 8900,
		image: 'walkman',
	},
	{
		id: 'gameboy',
		name: 'Game Boy Color',
		category: 'Портативная консоль',
		price: 12900,
		image: 'gameboy',
	},
	{
		id: 'polaroid',
		name: 'Polaroid 600',
		category: 'Моментальная камера',
		price: 10900,
		image: 'polaroid',
	},
	{
		id: 'imac',
		name: 'Apple iMac G3',
		category: 'Персональный компьютер',
		price: 24900,
		image: 'imac',
	},
	{
		id: 'ipod',
		name: 'Apple iPod Mini',
		category: 'MP3-плеер',
		price: 7400,
		image: 'ipod',
	},
]

const featuredStorageKey = 'replay:last-featured-product'
let previousFeaturedId

try {
	previousFeaturedId = localStorage.getItem(featuredStorageKey)
} catch {
	// оно также работает если нет хранилища
}

function shuffleProducts(previousId) {
	const order = [...products]

	for (let index = order.length - 1; index > 0; index--) {
		const swapIndex = Math.floor(Math.random() * (index + 1))
		const product = order[index]
		order[index] = order[swapIndex]
		order[swapIndex] = product
	}

	if (order[0].id === previousId) {
		order.push(order.shift())
	}

	return order
}

const initialFeaturedOrder = shuffleProducts(previousFeaturedId)

function FeaturedProduct() {
	const [slide, setSlide] = useState({ order: initialFeaturedOrder, index: 0, previous: null })
	const [paused, setPaused] = useState(false)
	const product = slide.order[slide.index]
	const visibleProducts = slide.previous ? [slide.previous, product] : [product]

	useEffect(() => {
		try {
			localStorage.setItem(featuredStorageKey, product.id)
		} catch {}
	}, [product.id])

	useEffect(() => {
		if (paused) return

		const timer = window.setTimeout(() => {
			const nextIndex = slide.index + 1

			if (nextIndex < slide.order.length) {
				setSlide({ order: slide.order, index: nextIndex, previous: product })
			} else {
				setSlide({ order: shuffleProducts(product.id), index: 0, previous: product })
			}
		}, 7000)

		return () => window.clearTimeout(timer)
	}, [paused, product, slide])

	return (
		<figure className={`hero-art product-photo--${product.id}`} data-crossfade={Boolean(slide.previous)}>
			{visibleProducts.map((item) => {
				const outgoing = item !== product

				return (
					<Fragment key={item.id}>
						<div className="hero-orbit" data-outgoing={outgoing} aria-hidden="true" />
						{!outgoing && <div className="hero-scanline" aria-hidden="true" />}
						<img
							className="hero-product-image"
							src={`${import.meta.env.BASE_URL}products/${item.image}.webp`}
							alt={outgoing ? '' : item.name}
							aria-hidden={outgoing}
							width="760"
							height="600"
							fetchPriority="high"
						/>
					</Fragment>
				)
			})}

			<figcaption>
				<div className="hero-product-labels">
					{visibleProducts.map((item) => (
						<div key={item.id} className="hero-product-label" aria-hidden={item !== product}>
							<span>{item.name}</span>
							<span className="hero-product-category">{item.category}</span>
						</div>
					))}
				</div>
				<button
					className="hero-rotation"
					type="button"
					aria-label={paused ? 'Возобновить смену товаров' : 'Приостановить смену товаров'}
					onClick={() => setPaused((current) => !current)}
				>
					<span aria-hidden="true">{paused ? '▶' : 'Ⅱ'}</span>
				</button>
			</figcaption>
		</figure>
	)
}

function App() {
	const [quantities, setQuantities] = useState({})
	const totalQuantity = Object.values(quantities).reduce((total, quantity) => total + quantity, 0)

	function addToCart(id) {
		setQuantities((current) => ({
			...current,
			[id]: (current[id] ?? 0) + 1,
		}))
	}

	return (
		<div className="shell">
			<header className="masthead">
				<a className="wordmark" href="#" aria-label="Replay, начало страницы">
					<span className="wordmark-icon" aria-hidden="true">◀◀</span>
					REPLAY
				</a>
				<a className="catalog-link" href="#catalog">Каталог</a>
				<div className="cart">
					Корзина
					<output aria-label="Всего товаров в корзине">{totalQuantity}</output>
				</div>
			</header>

			<main>
				<section className="hero" aria-labelledby="hero-title">
					<div className="hero-copy">
						<p className="eyebrow"><span aria-hidden="true" /> Коллекция ретротехники</p>
						<h1 id="hero-title">REPLAY<span>.</span></h1>
						<p className="hero-description">Кассеты, картриджи и прозрачный пластик.</p>
						<a className="hero-link" href="#catalog">Смотреть каталог <span aria-hidden="true">↘</span></a>
					</div>

					<FeaturedProduct />
				</section>

				<section className="catalog" id="catalog" aria-labelledby="catalog-title">
					<div className="catalog-heading">
						<h2 id="catalog-title">Каталог</h2>
						<p>{products.length} товаров</p>
					</div>

					<div className="product-grid">
						{products.map((product) => (
							<ProductCard
								key={product.id}
								{...product}
								quantity={quantities[product.id] ?? 0}
								onAdd={() => addToCart(product.id)}
							/>
						))}
					</div>
				</section>
			</main>

			<footer className="footer">
				<span>◀◀ REPLAY</span>
				<a href="#">Наверх ↑</a>
			</footer>
		</div>
	)
}

export default App
