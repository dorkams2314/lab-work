import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'

import { requestAccount } from './account-api.js'

export function AccountForm({ account, onSignIn, register = false }) {
	const [pending, setPending] = useState(false)
	const [error, setError] = useState('')
	const navigate = useNavigate()

	async function submit(event) {
		event.preventDefault()
		const credentials = Object.fromEntries(new FormData(event.currentTarget))

		setPending(true)
		setError('')

		try {
			const user = await requestAccount(register ? 'register' : 'login', credentials)
			onSignIn(user)
			navigate('/dashboard', { replace: true })
		} catch (error) {
			setError(error instanceof SyntaxError || error instanceof TypeError
				? 'Сервис входа временно недоступен.'
				: error.message)
		} finally {
			setPending(false)
		}
	}

	if (account) return <Navigate to="/dashboard" replace />

	return (
		<section className="route-page account-page" aria-labelledby="account-title">
			<div className="route-heading">
				<h1 id="account-title">{register ? 'Регистрация' : 'Вход'}</h1>
			</div>
			<form className="account-form" onSubmit={submit}>
				<label>
					Электронная почта
					<input name="email" type="email" autoComplete="username" maxLength={254} required />
				</label>
				<label>
					Пароль
					<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={8} maxLength={128} required />
				</label>
				{error && <p className="account-error" role="alert">{error}</p>}
				<button className="action-button" type="submit" disabled={pending}>
					{pending ? 'Подождите…' : register ? 'Создать аккаунт' : 'Войти'}
				</button>
			</form>
			<p className="account-switch">
				{register ? 'Уже есть аккаунт? ' : 'Впервые здесь? '}
				<Link to={register ? '/login' : '/register'}>{register ? 'Войти' : 'Создать аккаунт'}</Link>
			</p>
		</section>
	)
}

export function Dashboard({ account, onSignOut }) {
	const [pending, setPending] = useState(false)
	const [error, setError] = useState('')
	const navigate = useNavigate()

	async function signOut() {
		setPending(true)
		setError('')

		try {
			await requestAccount('logout')
			onSignOut(null)
			navigate('/login', { replace: true })
		} catch {
			setError('Не удалось завершить сеанс. Попробуйте ещё раз.')
		} finally {
			setPending(false)
		}
	}

	if (account === undefined) return <p className="route-page" role="status">Проверяем сеанс…</p>
	if (!account) return <Navigate to="/login" replace />

	return (
		<section className="route-page account-page" aria-labelledby="dashboard-title">
			<div className="route-heading">
				<h1 id="dashboard-title">Личный кабинет</h1>
			</div>
			<div className="account-form">
				<p><strong>Ваш аккаунт</strong></p>
				<p>{account.email}</p>
				{error && <p className="account-error" role="alert">{error}</p>}
				<button className="action-button" type="button" onClick={signOut} disabled={pending}>
					{pending ? 'Выходим…' : 'Выйти'}
				</button>
			</div>
		</section>
	)
}
