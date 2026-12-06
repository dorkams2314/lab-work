async function fetchApi(path, { method, body, signal, fallback }) {
	const timeout = AbortSignal.timeout(10000)
	const response = await fetch('/api/' + path, {
		method,
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
		...(body !== undefined && {
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
		}),
	})

	if (path === 'auth/session' && response.status === 401) return { user: null }

	const data = response.headers.get('Content-Type')?.includes('json') ? await response.json() : null
	if (!response.ok || data === null) throw new Error(data?.error ?? fallback)

	return data
}

export async function requestServices(signal) {
	const services = await fetchApi('services', { signal, fallback: 'Не удалось загрузить услуги.' })
	const valid = Array.isArray(services) && services.every((service) =>
		service && typeof service.id === 'string' && typeof service.name === 'string' &&
		typeof service.category === 'string' && typeof service.description === 'string' &&
		typeof service.image === 'string' && Number.isSafeInteger(service.durationMinutes) &&
		service.durationMinutes > 0 && Number.isSafeInteger(service.price) && service.price >= 0)

	if (!valid) throw new Error('Сервер вернул некорректный каталог.')
	return services
}

export async function requestAccount(action, credentials, signal) {
	const session = action === 'session'
	const { user } = await fetchApi('auth/' + action, {
		method: session ? 'GET' : 'POST',
		body: session ? undefined : credentials ?? {},
		signal,
		fallback: 'Сервис входа временно недоступен.',
	})

	return user
}
