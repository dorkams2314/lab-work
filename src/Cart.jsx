import { useContext, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { CartContext, formatPrice } from './shop.js'
import { fetchApi } from './api.js'
import { useAction, useResource } from './requests.js'

// share the server snapshot with the header, catalog and cart for this account
export function CartProvider({ account, children }) {
	const resource = useResource(account ? 'cart' : null)
	const action = useAction()
	const cart = resource.data?.cart

	function change(operation, slug) {
		return action.run(async () => {
			const snapshot = await fetchApi('cart/' + operation, { method: 'POST', body: { slug } })
			resource.replace(snapshot)
		})
	}

	return (
		<CartContext value={{ resource, action, cart, change }}>
			{children}
		</CartContext>
	)
}

function CheckoutForm({ account, today, onPlaced, onCancel }) {
	const action = useAction()
	const attempt = useRef(null)
	const navigate = useNavigate()

	function submit(event) {
		event.preventDefault()
		const fields = new FormData(event.currentTarget)
		const address = fields.get('address').trim()
		const deliveryDate = fields.get('deliveryDate')

		if (address.length < 5 || !deliveryDate || deliveryDate < today) {
			action.setError('Укажите полный адрес и дату доставки не раньше сегодняшней.')
			return
		}

		// reuse the request key if the same submission is retried
		if (attempt.current?.address !== address || attempt.current?.deliveryDate !== deliveryDate) {
			attempt.current = { address, deliveryDate, requestKey: crypto.randomUUID() }
		}

		void action.run(async () => {
			const { reference } = await fetchApi('orders', { method: 'POST', body: attempt.current })
			onPlaced()
			navigate('/dashboard', { state: { reference } })
		})
	}

	return (
		<form className="account-form checkout-form" onSubmit={submit} aria-busy={action.pending}>
			<h2>Доставка</h2>
			<label>Адрес доставки
				<input name="address" autoComplete="street-address" defaultValue={account.defaultAddress} minLength={5} maxLength={300} required />
			</label>
			<label>Дата доставки
				<input name="deliveryDate" type="date" min={today} defaultValue={today} required />
			</label>
			{action.error && <p className="account-error" role="alert">{action.error}</p>}
			<div className="checkout-actions">
				<button className="action-button" type="submit" disabled={action.pending}>
					{action.pending ? 'Сохраняем заказ…' : 'Оформить заказ'}
				</button>
				<button className="quiet-button" type="button" disabled={action.pending} onClick={onCancel}>Отмена</button>
			</div>
		</form>
	)
}

function CartContents({ account, sessionError }) {
	const { resource, action, cart, change } = useContext(CartContext)
	const [checkout, setCheckout] = useState(false)

	if (sessionError) {
		return <p className="catalog-status" role="alert">Не удалось проверить сеанс. <Link to="/login">Войти ↗</Link></p>
	}

	if (account === undefined) return <p className="catalog-status" role="status">Проверяем сеанс…</p>
	if (!account) {
		return <div className="empty-cart"><p>Войдите, чтобы открыть свою корзину.</p><Link className="action-button" to="/login" state={{ returnTo: '/cart' }}>Войти</Link></div>
	}

	if (resource.error) {
		return <div className="catalog-status"><p role="alert">{resource.error}</p><button className="quiet-button" onClick={resource.retry}>Повторить</button></div>
	}

	if (!cart) return <p className="catalog-status" role="status">Загружаем корзину…</p>
	if (!cart.lines.length) {
		return <div className="empty-cart"><p>В корзине пока нет услуг.</p><Link className="action-button" to="/">Перейти в каталог</Link></div>
	}

	return (
		<>
			<ul className="cart-list" aria-busy={action.pending}>
				{cart.lines.map(({ slug, name, image, price, quantity, total }) => (
					<li key={slug} className="cart-line">
						<div className="cart-photo"><img src={`${import.meta.env.BASE_URL}services/${image}.webp`} alt="" width="100" height="80" /></div>
						<div><h2>{name}</h2><p>{quantity} шт. × {formatPrice(price)}</p></div>
						<strong>{formatPrice(total)}</strong>
						<button type="button" className="quiet-button" disabled={action.pending || checkout} onClick={() => change('remove', slug)} aria-label={`Удалить ${name}`}>
							{action.pending ? 'Обновляем…' : 'Удалить'}
						</button>
					</li>
				))}
			</ul>
			{action.error && <p role="alert" className="account-error">{action.error}</p>}
			<div className="cart-total"><span>Итого</span><strong aria-live="polite">{formatPrice(cart.totalPrice)}</strong></div>
			{checkout ? <CheckoutForm account={account} today={resource.data.today} onPlaced={resource.retry} onCancel={() => setCheckout(false)} />
				: <button type="button" className="action-button checkout-start" disabled={action.pending} onClick={() => setCheckout(true)}>Оформить заказ</button>}
		</>
	)
}

export function CartPage({ account, sessionError }) {
	return (
		<section className="route-page" aria-labelledby="cart-title">
			<div className="route-heading">
				<h1 id="cart-title">Корзина</h1>
				<Link to="/">Вернуться к услугам ↗</Link>
			</div>
			<CartContents account={account} sessionError={sessionError} />
		</section>
	)
}
