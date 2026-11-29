export async function requestAccount(action, credentials, signal) {
	const response = await fetch('/api/auth/' + action, {
		signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
		...(action !== 'session' && {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(credentials ?? {}),
		}),
	})

	const data = await response.json()
	if (!response.ok && !(action === 'session' && response.status === 401)) {
		throw new Error(data.error ?? 'Сервис входа временно недоступен.')
	}

	return data.user
}
