import { Fragment, useContext, useEffect, useState } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router'
import { AccountForm, Dashboard } from './Account.jsx'
import { requestAccount, requestServices } from './api.js'
import { CartContext, ThemeContext } from './shop.js'
import { CartPage, CartProvider } from './Cart.jsx'
import { ServiceReviews } from './Reviews.jsx'
import ServiceCard from './ServiceCard.jsx'
import './App.css'

const featuredStorageKey = 'replay:last-featured-service'
let previousFeaturedSlug

try {
	previousFeaturedSlug = localStorage.getItem(featuredStorageKey)
} catch {
	// the showcase still works without storage
}

function shuffleServices(services, previousSlug) {
	const order = [...services]

	for (let index = order.length - 1; index > 0; index--) {
		const swapIndex = Math.floor(Math.random() * (index + 1))
		const product = order[index]
		order[index] = order[swapIndex]
		order[swapIndex] = product
	}

	if (order[0].slug === previousSlug) {
		order.push(order.shift())
	}

	return order
}

function FeaturedService({ services }) {
	const [slide, setSlide] = useState(() => ({
		order: shuffleServices(services, previousFeaturedSlug),
		index: 0,
		previous: null,
	}))
	const [paused, setPaused] = useState(false)
	const product = slide.order[slide.index]
	const visibleProducts = slide.previous ? [slide.previous, product] : [product]

	useEffect(() => {
		try {
			localStorage.setItem(featuredStorageKey, product.slug)
		} catch {}
	}, [product.slug])

	useEffect(() => {
		if (paused || services.length < 2) return

		const timer = window.setTimeout(() => {
			const nextIndex = slide.index + 1

			if (nextIndex < slide.order.length) {
				setSlide({ order: slide.order, index: nextIndex, previous: product })
			} else {
				setSlide({ order: shuffleServices(services, product.slug), index: 0, previous: product })
			}
		}, 7000)

		return () => window.clearTimeout(timer)
	}, [paused, product, services, slide])

	return (
		<figure className="hero-art" data-crossfade={Boolean(slide.previous)}>
			{visibleProducts.map((item) => {
				const outgoing = item !== product

				return (
					<Fragment key={item.slug}>
						{!outgoing && <div className="hero-scanline" aria-hidden="true" />}
						<img
							className="hero-product-image"
							src={`${import.meta.env.BASE_URL}services/${item.image}.webp`}
							alt={outgoing ? '' : item.name}
							aria-hidden={outgoing}
							width="800"
							height="600"
							fetchPriority="high"
						/>
					</Fragment>
				)
			})}

			<figcaption>
				<div className="hero-product-labels">
					{visibleProducts.map((item) => (
						<div key={item.slug} className="hero-product-label" aria-hidden={item !== product}>
							<span>{item.name}</span>
							<span className="hero-product-category">{item.category}</span>
						</div>
					))}
				</div>
				<button
					className="hero-rotation"
					type="button"
					aria-label={paused ? 'Возобновить смену услуг' : 'Приостановить смену услуг'}
					onClick={() => setPaused((current) => !current)}
				>
					<span aria-hidden="true">{paused ? '▶' : 'Ⅱ'}</span>
				</button>
			</figcaption>
		</figure>
	)
}

function Catalog({ services, error, retry, account }) {
	const [category, setCategory] = useState('')
	const categories = [...new Set(services?.map((service) => service.category))]
	const visible = category ? services?.filter((service) => service.category === category) : services

	return (
		<>
			<section className="hero" aria-labelledby="hero-title">
				<div className="hero-copy">
					<p className="eyebrow"><span aria-hidden="true" /> Мастерская ретротехники</p>
					<h1 id="hero-title">Ремонт<br />ретротехники<span>.</span></h1>
					<p className="hero-description">Диагностика, чистка и обслуживание кассетных плееров, консолей, камер и компьютеров.</p>
					<a className="hero-link" href="#catalog">Посмотреть услуги <span aria-hidden="true">↘</span></a>
				</div>
				{services?.length > 0 ? (
					<FeaturedService services={services} />
				) : <div className="hero-art" aria-hidden="true" />}
			</section>

			<section className="catalog" id="catalog" aria-labelledby="catalog-title" aria-busy={!services && !error}>
				<div className="catalog-heading">
					<h2 id="catalog-title">Услуги мастерской</h2>
					{categories.length > 0 && (
						<label className="category-filter">Категория
							<select value={category} onChange={(event) => setCategory(event.target.value)}>
								<option value="">Все услуги</option>
								{categories.map((name) => <option key={name}>{name}</option>)}
							</select>
						</label>
					)}
				</div>

				{error ? (
					<div className="catalog-status">
						<p role="alert">{error}</p>
						<button className="quiet-button" type="button" onClick={retry}>Повторить</button>
					</div>
				) : !services ? (
					<p className="catalog-status" role="status">Загружаем услуги…</p>
				) : !services.length ? (
					<p className="catalog-status">Услуг пока нет.</p>
				) : (
					<div className="product-grid">
						{visible.map((service) => <ServiceTile key={service.slug} service={service} account={account} />)}
					</div>
				)}
			</section>
		</>
	)
}

// use the public service URL and the server-owned cart across pages
function ServiceTile({ service, account, detail = false }) {
	const { cart, change, resource, action } = useContext(CartContext)
	const navigate = useNavigate()
	const { pathname } = useLocation()
	const quantity = cart?.lines.find((line) => line.slug === service.slug)?.quantity ?? 0

	async function add() {
		if (!account) {
			navigate('/login', { state: { returnTo: pathname } })
			return
		}

		if (await change('add', service.slug)) navigate('/cart')
	}

	return (
		<ServiceCard
			{...service}
			detail={detail}
			quantity={quantity}
			pending={account === undefined || Boolean(account && !cart && !resource.error) || action.pending}
			disabled={account === undefined || Boolean(account && !cart)}
			onAdd={add}
		/>
	)
}

function ServicePage({ services, error, retry, account, sessionError }) {
	const { slug } = useParams()
	const { action, resource } = useContext(CartContext)

	if (error) return <div className="catalog-status"><p role="alert">{error}</p><button className="quiet-button" onClick={retry}>Повторить</button></div>
	if (!services) return <p className="catalog-status" role="status">Загружаем услугу…</p>

	const service = services.find((item) => item.slug === slug)
	if (!service) return <div className="route-page"><h1>Услуга не найдена</h1><Link to="/">В каталог ↗</Link></div>

	return (
		<div className="route-page">
			<div className="route-heading"><h1>Услуга мастерской</h1><Link to="/">Вернуться в каталог ↗</Link></div>
			<div className="service-detail"><ServiceTile service={service} account={account} detail /></div>
			{action.error && <p className="account-error" role="alert">{action.error}</p>}
			{resource.error && <div className="catalog-status"><p role="alert">{resource.error}</p><button className="quiet-button" onClick={resource.retry}>Повторить загрузку корзины</button></div>}
			<ServiceReviews key={slug} slug={slug} account={account} sessionError={sessionError} />
		</div>
	)
}

function CatalogRoute({ sessionError, ...props }) {
	const { action, resource } = useContext(CartContext)

	return (
		<>
			{sessionError && <p className="catalog-status account-error" role="alert">Не удалось проверить сеанс. <Link to="/login">Войти ↗</Link></p>}
			{action.error && <p className="catalog-status account-error" role="alert">{action.error}</p>}
			{resource.error && <div className="catalog-status"><p role="alert">{resource.error}</p><button className="quiet-button" onClick={resource.retry}>Повторить загрузку корзины</button></div>}
			<Catalog {...props} />
		</>
	)
}

function SiteHeader({ account }) {
	const { cart } = useContext(CartContext)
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
					Корзина <output aria-label="Всего товаров в корзине">{cart?.totalQuantity ?? 0}</output>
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

function Shop({ services, catalogError, retryCatalog }) {
	const [account, setAccount] = useState(undefined)
	const [cartSession, setCartSession] = useState(0)
	const [sessionError, setSessionError] = useState(false)
	const [sessionAttempt, setSessionAttempt] = useState(0)
	const { pathname } = useLocation()

	useEffect(() => {
		window.scrollTo({ top: 0, behavior: 'instant' })
	}, [pathname])

	useEffect(() => {
		const controller = new AbortController()

		requestAccount('session', undefined, controller.signal)
			.then(setAccount)
			.catch(() => {
				if (!controller.signal.aborted) {
					setAccount(null)
					setSessionError(true)
				}
			})

		return () => controller.abort()
	}, [sessionAttempt])

	function signIn(user) {
		setSessionError(false)
		setCartSession((value) => value + 1)
		setAccount(user)
	}

	return (
		<CartProvider key={cartSession} account={account}>
			<div className="shell">
				<SiteHeader account={account} />
				<main>
					<Routes>
						<Route path="/" element={<CatalogRoute services={services} error={catalogError} retry={retryCatalog} account={account} sessionError={sessionError} />} />
						<Route path="/services/:slug" element={<ServicePage services={services} error={catalogError} retry={retryCatalog} account={account} sessionError={sessionError} />} />
						<Route path="/cart" element={<CartPage account={account} sessionError={sessionError} />} />
						<Route path="/login" element={account === undefined ? <p role="status">Проверяем сеанс…</p> : <AccountForm key="login" account={account} onSignIn={signIn} />} />
						<Route path="/register" element={account === undefined ? <p role="status">Проверяем сеанс…</p> : <AccountForm key="register" register account={account} onSignIn={signIn} />} />
						<Route path="/dashboard" element={sessionError && !account ? (
							<div className="route-page catalog-status">
								<p role="alert">Не удалось проверить сеанс.</p>
								<button className="quiet-button" type="button" onClick={() => {
									setSessionError(false)
									setAccount(undefined)
									setSessionAttempt((attempt) => attempt + 1)
								}}>Повторить</button>
							</div>
						) : <Dashboard account={account} onUpdate={setAccount} />} />
						<Route path="*" element={<div className="route-page"><h1>Страница не найдена</h1><Link to="/">В каталог ↗</Link></div>} />
					</Routes>
				</main>
				<footer className="footer">
					<span>◀◀ REPLAY</span>
					<a href="#">Наверх ↑</a>
				</footer>
			</div>
		</CartProvider>
	)
}

export default function App() {
	const [services, setServices] = useState(null)
	const [catalogError, setCatalogError] = useState('')
	const [catalogAttempt, setCatalogAttempt] = useState(0)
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

	useEffect(() => {
		const controller = new AbortController()

		requestServices(controller.signal)
			.then(setServices)
			.catch(() => {
				if (!controller.signal.aborted) {
					setCatalogError('Не удалось загрузить услуги. Проверьте подключение и повторите попытку.')
				}
			})

		return () => controller.abort()
	}, [catalogAttempt])

	function retryCatalog() {
		setCatalogError('')
		setCatalogAttempt((attempt) => attempt + 1)
	}

	return (
		<BrowserRouter>
			<ThemeContext value={{ theme, toggleTheme: () => setTheme((current) => current === 'light' ? 'dark' : 'light') }}>
				<Shop services={services} catalogError={catalogError} retryCatalog={retryCatalog} />
			</ThemeContext>
		</BrowserRouter>
	)
}
