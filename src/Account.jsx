import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { fetchApi, requestAccount } from './api.js'
import { useAction, useResource } from './requests.js'
import { formatPrice } from './shop.js'

function validContact(fields) {
	return fields.fullName.trim().length >= 2 &&
		/^[0-9+ ()-]+$/.test(fields.phone) && /^[0-9]{7,15}$/.test(fields.phone.replace(/\D/g, ''))
}

// both account forms validate locally before submitting to the API
export function AccountForm({ account, onSignIn, register = false }) {
	const action = useAction()
	const navigate = useNavigate()
	const { state } = useLocation()
	const returnTo = state?.returnTo
	const destination = returnTo === '/cart' || returnTo === '/' || /^\/services\/[\w-]+$/.test(returnTo)
		? returnTo : '/dashboard'

	function submit(event) {
		event.preventDefault()
		const fields = Object.fromEntries(new FormData(event.currentTarget))

		if (register && !validContact(fields)) {
			action.setError('Укажите полное имя и телефон с 7–15 цифрами.')
			return
		}

		void action.run(async () => {
			const user = await requestAccount(register ? 'register' : 'login', fields)
			onSignIn(user)
			navigate(destination, { replace: true })
		})
	}

	if (account) return <Navigate to={destination} replace />

	return (
		<section className="route-page account-page" aria-labelledby="account-title">
			<div className="route-heading"><h1 id="account-title">{register ? 'Регистрация' : 'Вход'}</h1></div>
			<form className="account-form" onSubmit={submit} aria-busy={action.pending}>
				{register && <label>ФИО <input name="fullName" autoComplete="name" minLength={2} maxLength={120} required /></label>}
				<label>Электронная почта <input name="email" type="email" autoComplete="username" maxLength={254} required /></label>
				<label>Пароль
					<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={8} maxLength={128} required />
				</label>
				{register && <label>Телефон <input name="phone" type="tel" autoComplete="tel" maxLength={32} placeholder="+7 900 000-00-00" required /></label>}
				{action.error && <p className="account-error" role="alert">{action.error}</p>}
				<button className="action-button" type="submit" disabled={action.pending}>
					{action.pending ? 'Подождите…' : register ? 'Создать аккаунт' : 'Войти'}
				</button>
			</form>
			<p className="account-switch">
				{register ? 'Уже есть аккаунт? ' : 'Впервые здесь? '}
				<Link to={register ? '/login' : '/register'} state={state}>{register ? 'Войти' : 'Создать аккаунт'}</Link>
			</p>
		</section>
	)
}

function ProfileForm({ account, onUpdate }) {
	const action = useAction()
	const [saved, setSaved] = useState(false)

	async function submit(event) {
		event.preventDefault()
		const fields = Object.fromEntries(new FormData(event.currentTarget))
		setSaved(false)

		if (!validContact(fields)) {
			action.setError('Укажите полное имя и телефон с 7–15 цифрами.')
			return
		}

		setSaved(await action.run(async () => {
			const result = await fetchApi('profile', { method: 'PUT', body: fields })
			onUpdate(result.user)
		}))
	}

	return (
		<form className="account-form" onSubmit={submit} onChange={() => setSaved(false)} aria-busy={action.pending}>
			<h2>Личные данные</h2>
			<label>ФИО <input name="fullName" autoComplete="name" defaultValue={account.fullName} minLength={2} maxLength={120} required /></label>
			<label>Электронная почта <input name="email" type="email" autoComplete="email" defaultValue={account.email} maxLength={254} required /></label>
			<label>Телефон <input name="phone" type="tel" autoComplete="tel" defaultValue={account.phone} maxLength={32} required /></label>
			<label>Адрес по умолчанию <input name="defaultAddress" autoComplete="street-address" defaultValue={account.defaultAddress} maxLength={300} /></label>
			{action.error && <p className="account-error" role="alert">{action.error}</p>}
			{saved && <p role="status">Данные сохранены.</p>}
			<button className="action-button" type="submit" disabled={action.pending}>{action.pending ? 'Сохраняем…' : 'Сохранить данные'}</button>
		</form>
	)
}

function PasswordForm() {
	const action = useAction()
	const [saved, setSaved] = useState(false)

	async function submit(event) {
		event.preventDefault()
		const form = event.currentTarget
		const { currentPassword, newPassword, confirmation } = Object.fromEntries(new FormData(form))
		setSaved(false)

		if (newPassword !== confirmation || currentPassword === newPassword) {
			action.setError('Новый пароль должен отличаться от текущего и совпадать с подтверждением.')
			return
		}

		const changed = await action.run(() => fetchApi('profile/password', {
			method: 'POST',
			body: { currentPassword, newPassword },
		}))

		if (changed) {
			form.reset()
			setSaved(true)
		}
	}

	return (
		<form className="account-form" onSubmit={submit} onChange={() => setSaved(false)} aria-busy={action.pending}>
			<h2>Смена пароля</h2>
			<label>Текущий пароль <input name="currentPassword" type="password" autoComplete="current-password" minLength={8} maxLength={128} required /></label>
			<label>Новый пароль <input name="newPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
			<label>Повторите новый пароль <input name="confirmation" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
			{action.error && <p className="account-error" role="alert">{action.error}</p>}
			{saved && <p role="status">Пароль изменён.</p>}
			<button className="action-button" type="submit" disabled={action.pending}>{action.pending ? 'Обновляем…' : 'Изменить пароль'}</button>
		</form>
	)
}

const orderDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Europe/Moscow' })
const deliveryDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' })
const orderStatuses = { received: 'Получен', confirmed: 'Подтверждён', completed: 'Выполнен', cancelled: 'Отменён' }

function Orders({ account }) {
	const orders = useResource(account ? 'orders' : null)

	return (
		<section className="workshop-panel" aria-label="История заказов">
			<h2>История заказов</h2>
			{orders.error && <div className="catalog-status"><p role="alert">{orders.error}</p><button className="quiet-button" onClick={orders.retry}>Повторить</button></div>}
			{!orders.error && !orders.data && <p role="status">Загружаем заказы…</p>}
			{orders.data?.length === 0 && <p>Здесь появятся оформленные заказы.</p>}
			{orders.data?.length > 0 && (
				<ul className="workshop-list order-list">
					{orders.data.map((order) => (
						<li key={order.reference}>
							<strong>Заказ {order.reference}</strong><span>{orderStatuses[order.status] ?? order.status}</span>
							<p>Оформлен {orderDate.format(new Date(order.createdAt))}</p>
							<p>Доставка {deliveryDate.format(new Date(order.deliveryDate))}, {order.address}</p>
							<p>{formatPrice(order.total)}</p>
						</li>
					))}
				</ul>
			)}
		</section>
	)
}

export function Dashboard({ account, onUpdate }) {
	const action = useAction()
	const navigate = useNavigate()
	const { state } = useLocation()

	function signOut() {
		void action.run(async () => {
			await requestAccount('logout')
			onUpdate(null)
			navigate('/login', { replace: true })
		})
	}

	if (account === undefined) return <p className="route-page" role="status">Проверяем сеанс…</p>
	if (!account) return <Navigate to="/login" replace />

	return (
		<section className="route-page" aria-labelledby="dashboard-title">
			<div className="route-heading">
				<h1 id="dashboard-title">Личный кабинет</h1>
				<button className="quiet-button" type="button" onClick={signOut} disabled={action.pending}>{action.pending ? 'Выходим…' : 'Выйти'}</button>
			</div>
			{action.error && <p className="account-error" role="alert">{action.error}</p>}
			{state?.reference && <p className="catalog-status" role="status">Заказ {state.reference} принят.</p>}
			<Orders account={account} />
			<div className="workshop-columns">
				<ProfileForm account={account} onUpdate={onUpdate} />
				<PasswordForm />
			</div>
		</section>
	)
}
