import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'

import { requestAccount } from './api.js'

export function AccountForm({ account, onSignIn, register = false }) {
	const [pending, setPending] = useState(false)
	const [error, setError] = useState('')
	const [fieldErrors, setFieldErrors] = useState({})
	const navigate = useNavigate()

	async function submit(event) {
		event.preventDefault()
		const form = event.currentTarget
		const email = form.elements.namedItem('email')
		const password = form.elements.namedItem('password')
		const errors = {}

		if (!email.value.trim()) errors.email = 'Введите электронную почту.'
		else if (!email.validity.valid) errors.email = 'Проверьте адрес электронной почты.'

		if (!password.value) errors.password = 'Введите пароль.'
		else if (password.value.length < 8 || password.value.length > 128) {
			errors.password = 'Пароль должен содержать от 8 до 128 символов.'
		}

		setFieldErrors(errors)
		setError('')

		if (errors.email || errors.password) {
			(errors.email ? email : password).focus()
			return
		}

		const credentials = { email: email.value.trim(), password: password.value }
		setPending(true)

		try {
			const user = await requestAccount(register ? 'register' : 'login', credentials)
			onSignIn(user)
			navigate('/dashboard', { replace: true })
		} catch (error) {
			setError(error instanceof SyntaxError || error instanceof TypeError || error.name === 'TimeoutError'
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
			<form className="account-form" onSubmit={submit} noValidate aria-busy={pending}>
				<label>
					Электронная почта
					<input name="email" type="email" autoComplete="username" maxLength={254} required
						aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? 'email-error' : undefined}
						onChange={() => setFieldErrors((current) => ({ ...current, email: '' }))} />
					{fieldErrors.email && <span id="email-error" className="account-field-error" role="alert">{fieldErrors.email}</span>}
				</label>
				<label>
					Пароль
					<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={8} maxLength={128} required
						aria-invalid={Boolean(fieldErrors.password)} aria-describedby={fieldErrors.password ? 'password-error' : undefined}
						onChange={() => setFieldErrors((current) => ({ ...current, password: '' }))} />
					{fieldErrors.password && <span id="password-error" className="account-field-error" role="alert">{fieldErrors.password}</span>}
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
				<p>Роль: {account.role === 'admin' ? 'администратор' : 'клиент'}</p>
				{error && <p className="account-error" role="alert">{error}</p>}
				<button className="action-button" type="button" onClick={signOut} disabled={pending}>
					{pending ? 'Выходим…' : 'Выйти'}
				</button>
			</div>
		</section>
	)
}
