import { Fragment, useContext, useEffect, useState } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router'
import { AccountForm, Dashboard } from './Account.jsx'
import { requestAccount } from './account-api.js'
import { CartContext, ThemeContext, formatPrice } from './shop.js'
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

function Catalog() {
	const { quantities, addToCart } = useContext(CartContext)
	const navigate = useNavigate()

	return (
		<>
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
						onAdd={() => {
						addToCart(product.id)
						navigate('/cart')
					}}
					/>
				))}
			</div>
		</section>
		</>
	)
}

function CartPage() {
	const { lines, totalPrice, removeFromCart } = useContext(CartContext)

	return (
		<section className="route-page" aria-labelledby="cart-title">
			<div className="route-heading">
				<h1 id="cart-title">Корзина</h1>
				<Link to="/">Продолжить покупки ↗</Link>
			</div>

			{lines.length ? (
				<>
					<ul className="cart-list">
						{lines.map(({ id, name, image, price, quantity }) => (
							<li key={id} className="cart-line">
								<div className={`cart-photo product-photo--${id}`}>
									<img src={`${import.meta.env.BASE_URL}products/${image}.webp`} alt="" width="100" height="80" />
								</div>
								<div>
									<h2>{name}</h2>
									<p>{quantity} шт. × {formatPrice(price)}</p>
								</div>
								<strong>{formatPrice(price * quantity)}</strong>
								<button type="button" className="quiet-button" onClick={() => removeFromCart(id)} aria-label={`Удалить ${name}`}>
									Удалить
								</button>
							</li>
						))}
					</ul>
					<div className="cart-total"><span>Итого</span><strong aria-live="polite">{formatPrice(totalPrice)}</strong></div>
				</>
			) : (
				<div className="empty-cart">
					<p>В корзине пока ничего нет.</p>
					<Link className="action-button" to="/">Перейти в каталог</Link>
				</div>
			)}
		</section>
	)
}

function SiteHeader({ account }) {
	const { totalQuantity } = useContext(CartContext)
	const { theme, toggleTheme } = useContext(ThemeContext)

	return (
		<header className="masthead">
			<Link className="wordmark" to="/" aria-label="Replay, начало страницы">
				<span className="wordmark-icon" aria-hidden="true">◀◀</span>
				REPLAY
			</Link>
			<nav className="site-nav" aria-label="Основное меню">
				<NavLink to="/" end>Каталог</NavLink>
				<NavLink className="cart" to="/cart">
					Корзина <output aria-label="Всего товаров в корзине">{totalQuantity}</output>
				</NavLink>
				{account ? (
					<NavLink to="/dashboard">Кабинет</NavLink>
				) : (
					<>
						<NavLink to="/login">Вход</NavLink>
						<NavLink to="/register">Регистрация</NavLink>
					</>
				)}
			</nav>
			<button className="quiet-button theme-button" type="button" aria-pressed={theme === 'dark'} onClick={toggleTheme}>
				<span aria-hidden="true">{theme === 'dark' ? '☾' : '☀'}</span> <span>Тёмная тема</span>
			</button>
		</header>
	)
}

function Shop() {
	const [account, setAccount] = useState(undefined)
	const { pathname } = useLocation()

	useEffect(() => {
		window.scrollTo({ top: 0, behavior: 'instant' })
	}, [pathname])

	useEffect(() => {
		const controller = new AbortController()

		requestAccount('session', undefined, controller.signal)
			.then(setAccount)
			.catch(() => {
				if (!controller.signal.aborted) setAccount(null)
			})

		return () => controller.abort()
	}, [])

	return (
		<div className="shell">
			<SiteHeader account={account} />
			<main>
				<Routes>
					<Route path="/" element={<Catalog />} />
					<Route path="/cart" element={<CartPage />} />
					<Route path="/login" element={account === undefined ? <p role="status">Проверяем сеанс…</p> : <AccountForm key="login" account={account} onSignIn={setAccount} />} />
					<Route path="/register" element={account === undefined ? <p role="status">Проверяем сеанс…</p> : <AccountForm key="register" register account={account} onSignIn={setAccount} />} />
					<Route path="/dashboard" element={<Dashboard account={account} onSignOut={setAccount} />} />
					<Route path="*" element={<div className="route-page"><h1>Страница не найдена</h1><Link to="/">В каталог ↗</Link></div>} />
				</Routes>
			</main>
			<footer className="footer">
				<span>◀◀ REPLAY</span>
				<a href="#">Наверх ↑</a>
			</footer>
		</div>
	)
}

export default function App() {
	const [quantities, setQuantities] = useState({})
	const [theme, setTheme] = useState(() => {
		try {
			return localStorage.getItem('replay:theme') === 'dark' ? 'dark' : 'light'
		} catch {
			return 'light'
		}
	})

	useEffect(() => {
		document.documentElement.dataset.theme = theme

		try {
			localStorage.setItem('replay:theme', theme)
		} catch {
			// the active theme works without storage
		}
	}, [theme])

	const lines = products
		.filter(({ id }) => quantities[id] > 0)
		.map((product) => ({ ...product, quantity: quantities[product.id] }))
	const totalQuantity = lines.reduce((total, { quantity }) => total + quantity, 0)
	const totalPrice = lines.reduce((total, { price, quantity }) => total + price * quantity, 0)

	function addToCart(id) {
		setQuantities((current) => ({
			...current,
			[id]: (current[id] ?? 0) + 1,
		}))
	}

	function removeFromCart(id) {
		setQuantities(({ [id]: _removed, ...remaining }) => remaining)
	}

	return (
		<BrowserRouter>
			<ThemeContext value={{ theme, toggleTheme: () => setTheme((current) => current === 'light' ? 'dark' : 'light') }}>
				<CartContext value={{ quantities, lines, totalQuantity, totalPrice, addToCart, removeFromCart }}>
					<Shop />
				</CartContext>
			</ThemeContext>
		</BrowserRouter>
	)
}
